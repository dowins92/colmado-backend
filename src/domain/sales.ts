import { DomainError, Repo, Row, newId, nowMillis } from '../data/db';
import { Rates, baseCurrency, currentRate, formatRate } from './admin';
import { QTY_ONE, SETTINGS, documentNumber, moneyText, trimOrNull } from './common';
import { PaymentInput, Posted, TransferProof, cancelDocument, postDocument } from './inventory';

export type SaleMethod = 'CASH' | 'TRANSFER' | 'CARD' | 'CREDIT' | 'MIXED';

export interface SaleInput {
  locationId: string;
  lines: { productId: string; qtyMilli: number }[];
  discountCents?: number;
  method: SaleMethod;
  /** Efectivo: lo que entrega el cliente (para el cambio). Mixto: la parte en efectivo. */
  cashCents?: number | null;
  transferCode?: string | null;
  payerPhone?: string | null;
  /** Fiado: el cliente. */
  customerId?: string | null;
  /** Efectivo en otra moneda (USD, EUR…): se cobra el total al cambio vigente. */
  currencyCode?: string | null;
}

/** Recargo por pagar con transferencia (redondeo al céntimo más cercano), como BusinessSettings.transferSurcharge. */
export async function transferSurcharge(repo: Repo, amountCents: number): Promise<number> {
  const bp = Number((await repo.setting(SETTINGS.surcharge)) ?? 0);
  return Math.floor((amountCents * bp + 5_000) / 10_000);
}

export async function openCashAt(repo: Repo, locationId: string): Promise<Row | null> {
  return (await repo.sql(`SELECT * FROM "cash_session" WHERE business_id = $1 AND location_id = $2 AND closed_at IS NULL ORDER BY opened_at DESC LIMIT 1`, [repo.businessId, locationId]))[0] ?? null;
}

/** Cobra una venta en un área con la caja abierta (MostradorStore.sell): VEN-… con sus pagos y movimientos. */
export async function sell(repo: Repo, input: SaleInput, userId: string): Promise<Posted & { totalCents: number; surchargeCents: number; changeCents: number | null }> {
  const loc = await repo.one('location', input.locationId);
  if (!loc || loc['kind'] !== 'SALES_AREA') throw new DomainError('Elige un área de venta');
  const session = await openCashAt(repo, input.locationId);
  if (!session) throw new DomainError(`La caja de ${loc['name']} está cerrada. Ábrela para vender.`);
  if (input.lines.length === 0) throw new DomainError('El carrito está vacío');
  if (input.method === 'CREDIT' && !input.customerId) throw new DomainError('Para fiar, elige el cliente');
  if (input.customerId) {
    const c = await repo.one('party', input.customerId);
    if (!c || c['kind'] !== 'CUSTOMER' || c['deleted_at'] != null) throw new DomainError('El cliente no existe');
  }
  const lines = [];
  for (const l of input.lines) {
    const p = await repo.one('product', l.productId);
    if (!p || p['deleted_at'] != null || Number(p['active']) !== 1) throw new DomainError('Hay un producto que no se vende');
    if (Number(p['price_cents']) <= 0) throw new DomainError(`«${p['name']}» no tiene precio de venta`);
    lines.push({ productId: l.productId, qtyMilli: l.qtyMilli, unitPriceCents: Number(p['price_cents']), unitCostCents: Number(p['cost_cents']) });
  }
  const subtotal = lines.reduce((t, l) => t + Math.trunc((l.unitPriceCents * l.qtyMilli) / QTY_ONE), 0);
  const discount = input.discountCents ?? 0;
  if (discount < 0 || discount > subtotal) throw new DomainError('El descuento no es válido');
  const base = subtotal - discount;
  const payments: PaymentInput[] = [];
  let surcharge = 0;
  let change: number | null = null;
  const transfer = async (amount: number) => {
    surcharge = await transferSurcharge(repo, amount);
    payments.push({ method: 'TRANSFER', amountCents: amount + surcharge, surchargeCents: surcharge, reference: input.transferCode, payerPhone: input.payerPhone });
  };
  switch (input.method) {
    case 'CASH':
      if (input.currencyCode && input.currencyCode !== (await baseCurrency(repo))?.['code']) {
        const rate = await currentRate(repo, input.currencyCode);
        if (!rate) throw new DomainError(`${input.currencyCode} no tiene tasa de cambio`);
        payments.push({ method: 'CASH', amountCents: base, currencyCode: input.currencyCode, rateMicro: rate, amountCurrencyCents: Rates.fromBase(base, rate) });
      } else {
        if (input.cashCents != null && input.cashCents < base) throw new DomainError('Lo recibido no alcanza para el total');
        change = input.cashCents != null ? input.cashCents - base : null;
        payments.push({ method: 'CASH', amountCents: base, receivedCents: input.cashCents ?? null, changeCents: change });
      }
      break;
    case 'TRANSFER':
      await transfer(base);
      break;
    case 'CARD':
      payments.push({ method: 'CARD', amountCents: base });
      break;
    case 'CREDIT':
      payments.push({ method: 'CREDIT', amountCents: base });
      break;
    case 'MIXED': {
      const cash = input.cashCents ?? 0;
      if (cash <= 0 || cash >= base) throw new DomainError('En un pago mixto, el efectivo debe ser menor que el total');
      payments.push({ method: 'CASH', amountCents: cash, receivedCents: cash, changeCents: 0 });
      await transfer(base - cash);
      break;
    }
    default:
      throw new DomainError('Forma de pago no válida');
  }
  const posted = await postDocument(repo, {
    type: 'SALE', userId, lines, fromLocationId: input.locationId, discountCents: discount, payments,
    partyId: input.customerId ?? null, cashSessionId: String(session['id']),
  });
  return { ...posted, totalCents: base + surcharge, surchargeCents: surcharge, changeCents: change };
}

/** Ventas de un turno de caja (de su apertura a su cierre, aunque pase de un día a otro), con su resumen. */
export async function salesOfShift(repo: Repo, sessionId: string) {
  const s = await repo.one('cash_session', sessionId);
  if (!s) throw new DomainError('La caja no existe');
  const to = Number(s['closed_at'] ?? nowMillis()) + 1;
  const list = (await listSales(repo, Number(s['opened_at']), to, String(s['location_id']))).filter((x) => x['cash_session_id'] === sessionId);
  const returns = (await listReturns(repo, Number(s['opened_at']), to, String(s['location_id']))).filter((x) => x['cash_session_id'] === sessionId && x['status'] === 'CONFIRMED');
  return { session: s, summary: salesSummary(list), returns, sales: list };
}

/** Ventas de un período (de un área o de todas), con vendedor, área, líneas y pagos. */
export async function listSales(repo: Repo, from: number, to: number, locationId?: string | null) {
  const docs = await repo.sql(
    `SELECT d.*, u.name AS seller, l.name AS area FROM "document" d
     LEFT JOIN "app_user" u ON u.business_id = d.business_id AND u.id = d.user_id
     LEFT JOIN "location" l ON l.business_id = d.business_id AND l.id = d.location_from_id
     WHERE d.business_id = $1 AND d.type = 'SALE' AND d.created_at >= $2 AND d.created_at < $3 AND ($4::text IS NULL OR d.location_from_id = $4)
     ORDER BY d.created_at DESC`,
    [repo.businessId, from, to, locationId ?? null]);
  if (docs.length === 0) return [];
  const ids = docs.map((d) => d['id']);
  const lines = await repo.sql(
    `SELECT dl.document_id, dl.product_id, dl.qty_milli, dl.unit_price_cents, dl.total_cents, p.name AS product_name, u.abbreviation AS unit_abbr
     FROM "document_line" dl LEFT JOIN "product" p ON p.business_id = dl.business_id AND p.id = dl.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE dl.business_id = $1 AND dl.document_id = ANY($2) ORDER BY dl.line_no`, [repo.businessId, ids]);
  const payments = await repo.sql(`SELECT * FROM "payment" WHERE business_id = $1 AND document_id = ANY($2) ORDER BY created_at`, [repo.businessId, ids]);
  const out: Row[] = [];
  for (const { business_id: _b, sync_seq: _s, ...d } of docs) {
    out.push({
      ...d, displayNumber: await documentNumber(repo, d), cancelled: d['status'] === 'CANCELLED',
      lines: lines.filter((l) => l['document_id'] === d['id']),
      payments: payments.filter((p) => p['document_id'] === d['id']).map(({ business_id: _x, sync_seq: _y, ...p }) => p),
    });
  }
  return out;
}

export function salesSummary(sales: Row[]) {
  const ok = sales.filter((s) => !s['cancelled']);
  const byMethod: Record<string, number> = {};
  for (const p of ok.flatMap((s) => s['payments'] as Row[])) byMethod[p['method']] = (byMethod[p['method']] ?? 0) + Number(p['amount_cents']);
  const total = ok.reduce((t, s) => t + Number(s['total_cents']), 0);
  const top = new Map<string, Row>();
  for (const l of ok.flatMap((s) => s['lines'] as Row[])) {
    const t = top.get(l['product_id']) ?? { productId: l['product_id'], name: l['product_name'], unit: l['unit_abbr'], qtyMilli: 0, totalCents: 0 };
    t['qtyMilli'] += Number(l['qty_milli']);
    t['totalCents'] += Number(l['total_cents']);
    top.set(l['product_id'], t);
  }
  const cancelled = sales.filter((s) => s['cancelled']);
  return {
    count: ok.length, totalCents: total, averageCents: ok.length ? Math.trunc(total / ok.length) : 0, byMethod,
    discountCents: ok.reduce((t, s) => t + Number(s['discount_cents']), 0), surchargeCents: ok.reduce((t, s) => t + Number(s['surcharge_cents']), 0),
    cancelledCount: cancelled.length, cancelledCents: cancelled.reduce((t, s) => t + Number(s['total_cents']), 0),
    topProducts: [...top.values()].sort((a, b) => b['totalCents'] - a['totalCents']).slice(0, 10),
  };
}

/** Anula una venta (solo el administrador): devuelve las existencias al área. */
export async function cancelSale(repo: Repo, documentId: string, userId: string, reason: string): Promise<Posted> {
  const doc = await repo.one('document', documentId);
  if (!doc) throw new DomainError('La venta no existe');
  if (doc['type'] !== 'SALE') throw new DomainError('No es una venta');
  const user = await repo.one('app_user', userId);
  if (user?.['role'] !== 'ADMIN') throw new DomainError('Solo el administrador puede anular ventas');
  return cancelDocument(repo, documentId, userId, reason);
}

// ---------------------------------------------------------------- Devoluciones

export const RETURN_REASONS = ['Producto en mal estado', 'Producto vencido', 'El cliente se equivocó', 'Error del vendedor', 'No le gustó al cliente', 'Otro'];
const DAMAGED_SHRINKAGE = 'Devolución de cliente en mal estado';

async function returnsOf(repo: Repo, saleId: string) {
  return repo.list('document', { type: 'SALE_RETURN', related_document_id: saleId }, 'created_at');
}

export interface ReturnableLine {
  productId: string;
  name: string;
  unit: string;
  decimals: boolean;
  unitPriceCents: number;
  soldMilli: number;
  returnedMilli: number;
  availableMilli: number;
}

/** Productos de la venta con lo vendido y lo ya devuelto. */
export async function returnable(repo: Repo, saleId: string): Promise<ReturnableLine[]> {
  const returned = new Map<string, number>();
  for (const r of await returnsOf(repo, saleId)) {
    if (r['status'] === 'CANCELLED') continue;
    for (const l of await repo.list('document_line', { document_id: r['id'] })) returned.set(l['product_id'], (returned.get(l['product_id']) ?? 0) + Number(l['qty_milli']));
  }
  const lines = await repo.sql(
    `SELECT dl.product_id, dl.qty_milli, dl.unit_price_cents, p.name, u.abbreviation AS unit, u.allows_decimals FROM "document_line" dl
     LEFT JOIN "product" p ON p.business_id = dl.business_id AND p.id = dl.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE dl.business_id = $1 AND dl.document_id = $2 ORDER BY dl.line_no`, [repo.businessId, saleId]);
  const byProduct = new Map<string, Row>();
  for (const l of lines) {
    const r = byProduct.get(l['product_id']) ?? { productId: l['product_id'], name: l['name'], unit: l['unit'], decimals: Number(l['allows_decimals']) === 1, unitPriceCents: Number(l['unit_price_cents']), soldMilli: 0, returnedMilli: returned.get(l['product_id']) ?? 0 };
    r['soldMilli'] += Number(l['qty_milli']);
    byProduct.set(l['product_id'], r);
  }
  return [...byProduct.values()].map((r) => ({ ...r, availableMilli: Math.max(0, r['soldMilli'] - r['returnedMilli']) }) as ReturnableLine);
}

/** Registra una devolución (ReturnsService.register): rebaja lo fiado y el resto se paga en efectivo; lo dañado sale como merma. */
export async function registerReturn(repo: Repo, saleId: string, items: { productId: string; qtyMilli: number; damaged?: boolean }[], reason: string, notes: string | null, userId: string): Promise<Posted> {
  const sale = await repo.one('document', saleId);
  if (!sale) throw new DomainError('La venta no existe');
  if (sale['type'] !== 'SALE') throw new DomainError('Solo se devuelven productos de una venta');
  if (sale['status'] !== 'CONFIRMED') throw new DomainError('Esa venta está anulada');
  const wanted = items.filter((i) => i.qtyMilli > 0);
  if (wanted.length === 0) throw new DomainError('Indica qué productos devuelve el cliente');
  if (!reason?.trim()) throw new DomainError('Elige el motivo de la devolución');
  const lines = await returnable(repo, saleId);
  for (const i of wanted) {
    const l = lines.find((x) => x.productId === i.productId);
    if (!l) throw new DomainError('Ese producto no está en la venta');
    if (i.qtyMilli > l.availableMilli) throw new DomainError(`De «${l.name}» solo se pueden devolver ${l.availableMilli / QTY_ONE} ${l.unit}`);
  }
  const area = sale['location_from_id'];
  if (!area) throw new DomainError('La venta no tiene área');
  const gross = wanted.reduce((t, i) => t + Math.trunc((lines.find((l) => l.productId === i.productId)!.unitPriceCents * i.qtyMilli) / QTY_ONE), 0);
  const sub = Number(sale['subtotal_cents']); const disc = Number(sale['discount_cents']);
  const share = sub <= 0 || disc <= 0 ? 0 : Math.floor((gross * disc + Math.floor(sub / 2)) / sub);
  const refund = gross - share;
  const creditOf = async (docId: string) => (await repo.list('payment', { document_id: docId, method: 'CREDIT' })).reduce((t, p) => t + Number(p['amount_cents']), 0);
  let credited = await creditOf(saleId);
  for (const r of await returnsOf(repo, saleId)) if (r['status'] === 'CONFIRMED') credited -= await creditOf(String(r['id']));
  const toCredit = Math.min(refund, Math.max(0, credited));
  const toCash = refund - toCredit;
  const session = await openCashAt(repo, area);
  const docLines = [];
  for (const i of wanted) {
    const p = (await repo.one('product', i.productId))!;
    docLines.push({ productId: i.productId, qtyMilli: i.qtyMilli, unitPriceCents: lines.find((l) => l.productId === i.productId)!.unitPriceCents, unitCostCents: Number(p['cost_cents']) });
  }
  const payments: PaymentInput[] = [];
  if (toCredit > 0) payments.push({ method: 'CREDIT', amountCents: toCredit });
  if (toCash > 0) payments.push({ method: 'CASH', amountCents: toCash });
  const posted = await postDocument(repo, {
    type: 'SALE_RETURN', userId, lines: docLines, toLocationId: area, relatedDocumentId: saleId, discountCents: share, payments,
    partyId: sale['party_id'], cashSessionId: session ? String(session['id']) : null, reason: reason.trim(), notes: trimOrNull(notes),
  });
  const damaged = wanted.filter((i) => i.damaged);
  if (damaged.length) {
    let reasonRow = (await repo.list('adjustment_reason', { name: DAMAGED_SHRINKAGE }))[0];
    if (!reasonRow) reasonRow = await repo.insert('adjustment_reason', { id: newId(), name: DAMAGED_SHRINKAGE, direction: 'OUT', active: 1 });
    const shrink = [];
    for (const i of damaged) shrink.push({ productId: i.productId, qtyMilli: i.qtyMilli, unitCostCents: Number((await repo.one('product', i.productId))!['cost_cents']) });
    await postDocument(repo, { type: 'SHRINKAGE', userId, lines: shrink, fromLocationId: area, relatedDocumentId: posted.documentId, reasonId: String(reasonRow['id']), notes: `Producto devuelto en mal estado (${posted.number})` });
  }
  return posted;
}

export async function listReturns(repo: Repo, from: number, to: number, locationId?: string | null) {
  const docs = await repo.sql(
    `SELECT d.*, u.name AS user_name, l.name AS area FROM "document" d
     LEFT JOIN "app_user" u ON u.business_id = d.business_id AND u.id = d.user_id
     LEFT JOIN "location" l ON l.business_id = d.business_id AND l.id = d.location_to_id
     WHERE d.business_id = $1 AND d.type = 'SALE_RETURN' AND d.created_at >= $2 AND d.created_at < $3 AND ($4::text IS NULL OR d.location_to_id = $4)
     ORDER BY d.created_at DESC`, [repo.businessId, from, to, locationId ?? null]);
  const out: Row[] = [];
  for (const { business_id: _b, sync_seq: _s, ...d } of docs) {
    const sale = d['related_document_id'] ? await repo.one('document', d['related_document_id']) : null;
    out.push({ ...d, displayNumber: await documentNumber(repo, d), saleNumber: sale ? await documentNumber(repo, sale) : null, refundCents: d['total_cents'] });
  }
  return out;
}

// ---------------------------------------------------------------- Caja

export async function openCash(repo: Repo, locationId: string, openingCents: number, userId: string): Promise<Row> {
  if (openingCents < 0) throw new DomainError('El fondo no puede ser negativo');
  const loc = await repo.one('location', locationId);
  if (!loc || loc['kind'] !== 'SALES_AREA') throw new DomainError('Elige un área de venta');
  if (await openCashAt(repo, locationId)) throw new DomainError(`La caja de ${loc['name']} ya está abierta`);
  const now = nowMillis();
  const s = await repo.insert('cash_session', { id: newId(), location_id: locationId, user_id: userId, opened_at: now, opening_cents: openingCents, closed_at: null });
  await repo.audit(userId, 'CASH_OPENED', 'cash_session', s['id'], String(loc['name']));
  return s;
}

export async function listCashSessions(repo: Repo, limit = 60) {
  return repo.sql(
    `SELECT c.id, c.location_id, l.name AS location, c.user_id, u.name AS opened_by, c.opened_at, c.opening_cents, c.closed_at, c.expected_cents, c.counted_cents, c.notes, c.closed_by
     FROM "cash_session" c LEFT JOIN "location" l ON l.business_id = c.business_id AND l.id = c.location_id
     LEFT JOIN "app_user" u ON u.business_id = c.business_id AND u.id = c.user_id
     WHERE c.business_id = $1 ORDER BY c.opened_at DESC LIMIT $2`, [repo.businessId, limit]);
}

function parseStock(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const line of text.split('\n')) {
    const i = line.indexOf('=');
    if (i > 0 && /^-?\d+$/.test(line.slice(i + 1))) m.set(line.slice(0, i), Number(line.slice(i + 1)));
  }
  return m;
}

async function stockAt(repo: Repo, locationId: string) {
  return repo.sql<{ id: string; qty_milli: number }>(
    `SELECT p.id, s.qty_milli FROM "product" p JOIN "stock" s ON s.business_id = p.business_id AND s.product_id = p.id AND s.location_id = $2
     WHERE p.business_id = $1 AND p.deleted_at IS NULL AND p.active = 1 ORDER BY p.name`, [repo.businessId, locationId]);
}

/** Arqueo de un turno (CashService.summary). Todo en moneda base salvo [foreign]. */
export async function cashSummary(repo: Repo, sessionId: string) {
  const s = await repo.one('cash_session', sessionId);
  if (!s) throw new DomainError('La caja no existe');
  const pays = await repo.sql(
    `SELECT d.type AS doc_type, p.method, p.currency_code, COUNT(DISTINCT d.id) AS documents, COALESCE(SUM(p.amount_cents), 0) AS amount,
            COALESCE(SUM(p.amount_currency_cents), 0) AS amount_currency, COALESCE(SUM(p.surcharge_cents), 0) AS surcharge
     FROM "payment" p JOIN "document" d ON d.business_id = p.business_id AND d.id = p.document_id
     WHERE p.business_id = $1 AND d.cash_session_id = $2 AND d.status = 'CONFIRMED' GROUP BY d.type, p.method, p.currency_code`, [repo.businessId, sessionId]);
  const sales = pays.filter((p) => p['doc_type'] === 'SALE');
  const returns = pays.filter((p) => p['doc_type'] === 'SALE_RETURN');
  const sum = (rows: Row[], f: (r: Row) => boolean, k = 'amount') => rows.filter(f).reduce((t, r) => t + Number(r[k]), 0);
  const purchases = await repo.sql(`SELECT currency_code, COALESCE(SUM(amount_currency_cents), 0) AS amount_currency, COALESCE(SUM(base_cents), 0) AS base FROM "currency_purchase" WHERE business_id = $1 AND cash_session_id = $2 AND status = 'CONFIRMED' GROUP BY currency_code`, [repo.businessId, sessionId]);
  const abonos = await repo.sql(`SELECT method, COALESCE(SUM(amount_cents), 0) AS amount FROM "customer_payment" WHERE business_id = $1 AND cash_session_id = $2 AND status = 'CONFIRMED' GROUP BY method`, [repo.businessId, sessionId]);
  const sellers = await repo.sql(
    `SELECT d.user_id, u.name, COUNT(*) AS sales, COALESCE(SUM(d.total_cents), 0) AS total FROM "document" d
     LEFT JOIN "app_user" u ON u.business_id = d.business_id AND u.id = d.user_id
     WHERE d.business_id = $1 AND d.cash_session_id = $2 AND d.status = 'CONFIRMED' AND d.type = 'SALE' GROUP BY d.user_id, u.name ORDER BY total DESC`, [repo.businessId, sessionId]);
  const transfers = [
    ...(await repo.sql(
      `SELECT p.created_at AS at, 'Venta · ' || COALESCE(u.name, '') AS label, p.reference AS code, p.payer_phone AS phone, p.amount_cents FROM "payment" p
       JOIN "document" d ON d.business_id = p.business_id AND d.id = p.document_id LEFT JOIN "app_user" u ON u.business_id = d.business_id AND u.id = d.user_id
       WHERE p.business_id = $1 AND d.cash_session_id = $2 AND d.status = 'CONFIRMED' AND d.type = 'SALE' AND p.method = 'TRANSFER'`, [repo.businessId, sessionId])),
    ...(await repo.sql(
      `SELECT c.created_at AS at, 'Abono · ' || COALESCE(pa.name, '') AS label, c.reference AS code, c.payer_phone AS phone, c.amount_cents FROM "customer_payment" c
       LEFT JOIN "party" pa ON pa.business_id = c.business_id AND pa.id = c.party_id
       WHERE c.business_id = $1 AND c.cash_session_id = $2 AND c.status = 'CONFIRMED' AND c.method = 'TRANSFER'`, [repo.businessId, sessionId])),
  ].sort((a, b) => Number(a['at']) - Number(b['at']));
  const cashSales = sum(sales, (r) => r['method'] === 'CASH' && r['currency_code'] == null);
  const cashAbonos = sum(abonos, (r) => r['method'] === 'CASH');
  const refunds = sum(returns, (r) => r['method'] === 'CASH');
  const currencyPaid = purchases.reduce((t, p) => t + Number(p['base']), 0);
  const codes = [...new Set([...sales.filter((r) => r['method'] === 'CASH' && r['currency_code']).map((r) => String(r['currency_code'])), ...purchases.map((p) => String(p['currency_code']))])].sort();
  const snapshot = s['closing_stock'] ? parseStock(String(s['closing_stock'])) : new Map((await stockAt(repo, String(s['location_id']))).map((r) => [r.id, Number(r.qty_milli)]));
  const remaining: Row[] = [];
  for (const [id, qty] of snapshot) {
    const p = await repo.sql(`SELECT p.name, p.price_cents, u.abbreviation FROM "product" p LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id WHERE p.business_id = $1 AND p.id = $2`, [repo.businessId, id]);
    if (p[0]) remaining.push({ productId: id, name: p[0]['name'], unit: p[0]['abbreviation'], qtyMilli: qty, priceCents: Number(p[0]['price_cents']), valueCents: Math.trunc((qty * Number(p[0]['price_cents'])) / QTY_ONE) });
  }
  remaining.sort((a, b) => Number(a['qtyMilli'] <= 0) - Number(b['qtyMilli'] <= 0) || String(a['name']).toLowerCase().localeCompare(String(b['name']).toLowerCase()));
  // Anticipos al personal pagados con el efectivo de esta caja (personal y nómina, v15)
  const adv = await repo.sql<{ t: number }>(`SELECT COALESCE(SUM(amount_cents), 0) AS t FROM "staff_advance" WHERE business_id = $1 AND cash_session_id = $2 AND method = 'CASH' AND status <> 'CANCELLED'`, [repo.businessId, sessionId]);
  const advancesCents = Number(adv[0]?.t ?? 0);
  const expected = Number(s['opening_cents']) + cashSales + cashAbonos - refunds - currencyPaid - advancesCents;
  const loc = await repo.one('location', String(s['location_id']));
  const name = async (id: unknown) => (id ? String((await repo.one('app_user', String(id)))?.['name'] ?? '') : null);
  return {
    session: s, location: loc?.['name'] ?? '', openedBy: await name(s['user_id']), closedBy: await name(s['closed_by']), open: s['closed_at'] == null,
    salesCount: sellers.reduce((t, r) => t + Number(r['sales']), 0), salesCents: sellers.reduce((t, r) => t + Number(r['total']), 0),
    cashSalesCents: cashSales, transferCents: sum(sales, (r) => r['method'] === 'TRANSFER'), cardCents: sum(sales, (r) => r['method'] === 'CARD'),
    creditCents: sum(sales, (r) => r['method'] === 'CREDIT'), foreignSalesBaseCents: sum(sales, (r) => r['method'] === 'CASH' && r['currency_code'] != null),
    surchargeCents: sum(sales, () => true, 'surcharge'), refundsCents: refunds, creditRefundsCents: sum(returns, (r) => r['method'] === 'CREDIT'),
    returnsCount: returns.reduce((t, r) => t + Number(r['documents']), 0), currencyPaidCents: currencyPaid, advancesCents, cashAbonosCents: cashAbonos,
    otherAbonosCents: sum(abonos, (r) => r['method'] !== 'CASH'),
    foreign: codes.map((code) => {
      const fromSales = sum(sales, (r) => r['method'] === 'CASH' && r['currency_code'] === code, 'amount_currency');
      const bought = purchases.filter((p) => p['currency_code'] === code).reduce((t, p) => t + Number(p['amount_currency']), 0);
      return { code, fromSalesCents: fromSales, boughtCents: bought, totalCents: fromSales + bought };
    }),
    sellers: sellers.map((r) => ({ userId: r['user_id'], name: r['name'], sales: Number(r['sales']), totalCents: Number(r['total']) })),
    remaining, remainingValueCents: remaining.reduce((t, r) => t + r['valueCents'], 0),
    transfers, transfersTotalCents: transfers.reduce((t, r) => t + Number(r['amount_cents']), 0),
    expectedCents: expected,
    differenceCents: s['counted_cents'] != null ? Number(s['counted_cents']) - Number(s['expected_cents'] ?? expected) : null,
    changedAfterClose: s['expected_cents'] != null && Number(s['expected_cents']) !== expected,
  };
}

/** Cierra la caja con lo contado; guarda lo esperado y lo que quedó en el mostrador (CashService.close). */
export async function closeCash(repo: Repo, sessionId: string, countedCents: number, notes: string | null, userId: string) {
  if (countedCents < 0) throw new DomainError('Lo contado no puede ser negativo');
  const summary = await cashSummary(repo, sessionId);
  if (!summary.open) throw new DomainError('Esta caja ya está cerrada');
  const now = nowMillis();
  const snapshot = (await stockAt(repo, String(summary.session['location_id']))).map((r) => `${r.id}=${r.qty_milli}`).join('\n');
  await repo.update('cash_session', sessionId, { closed_at: now, expected_cents: summary.expectedCents, counted_cents: countedCents, notes: trimOrNull(notes), closed_by: userId, closing_stock: snapshot });
  await repo.audit(userId, 'CASH_CLOSED', 'cash_session', sessionId, `diferencia ${countedCents - summary.expectedCents}`);
  return cashSummary(repo, sessionId);
}

// ---------------------------------------------------------------- Clientes y fiado

async function creditOf(repo: Repo, partyId: string): Promise<number> {
  const r = await repo.sql<{ t: number }>(
    `SELECT COALESCE(SUM(CASE WHEN d.type = 'SALE' THEN p.amount_cents ELSE -p.amount_cents END), 0) AS t FROM "payment" p
     JOIN "document" d ON d.business_id = p.business_id AND d.id = p.document_id
     WHERE p.business_id = $1 AND d.party_id = $2 AND d.status = 'CONFIRMED' AND p.method = 'CREDIT'`, [repo.businessId, partyId]);
  return Number(r[0]?.t ?? 0);
}

async function paidOf(repo: Repo, partyId: string): Promise<number> {
  const r = await repo.sql<{ t: number }>(`SELECT COALESCE(SUM(amount_cents), 0) AS t FROM "customer_payment" WHERE business_id = $1 AND party_id = $2 AND status = 'CONFIRMED'`, [repo.businessId, partyId]);
  return Number(r[0]?.t ?? 0);
}

async function customer(repo: Repo, id: string): Promise<Row> {
  const p = await repo.one('party', id);
  if (!p || p['kind'] !== 'CUSTOMER' || p['deleted_at'] != null) throw new DomainError('El cliente no existe');
  return p;
}

export async function balance(repo: Repo, id: string) {
  const p = await customer(repo, id);
  const credit = await creditOf(repo, id);
  const paid = await paidOf(repo, id);
  return { party: p, creditCents: credit, paidCents: paid, debtCents: credit - paid };
}

/** Clientes con su saldo; primero los que deben más. */
export async function listCustomers(repo: Repo) {
  const out = [];
  for (const p of await repo.list('party', { kind: 'CUSTOMER', deleted_at: null })) out.push(await balance(repo, String(p['id'])));
  return out.sort((a, b) => b.debtCents - a.debtCents || String(a.party['name']).toLowerCase().localeCompare(String(b.party['name']).toLowerCase()));
}

export async function addCustomer(repo: Repo, name: string, phone: string | null, notes: string | null, userId: string): Promise<Row> {
  const n = (name ?? '').trim();
  if (!n) throw new DomainError('Indica el nombre del cliente');
  if ((await repo.list('party', { kind: 'CUSTOMER', deleted_at: null })).some((p) => String(p['name']).toLowerCase() === n.toLowerCase())) throw new DomainError('Ya hay un cliente con ese nombre');
  const p = await repo.insert('party', { id: newId(), kind: 'CUSTOMER', name: n, phone: trimOrNull(phone), email: null, tax_id: null, notes: trimOrNull(notes), deleted_at: null });
  await repo.audit(userId, 'CUSTOMER_ADDED', 'party', p['id'], n);
  return p;
}

export async function updateCustomer(repo: Repo, id: string, name: string, phone: string | null, notes: string | null, userId: string): Promise<void> {
  const n = (name ?? '').trim();
  if (!n) throw new DomainError('Indica el nombre del cliente');
  await customer(repo, id);
  if ((await repo.list('party', { kind: 'CUSTOMER', deleted_at: null })).some((p) => p['id'] !== id && String(p['name']).toLowerCase() === n.toLowerCase())) throw new DomainError('Ya hay un cliente con ese nombre');
  await repo.update('party', id, { name: n, phone: trimOrNull(phone), notes: trimOrNull(notes) });
  await repo.audit(userId, 'CUSTOMER_UPDATED', 'party', id, n);
}

export async function removeCustomer(repo: Repo, id: string, userId: string): Promise<void> {
  const b = await balance(repo, id);
  if (b.debtCents > 0) throw new DomainError(`${b.party['name']} todavía debe dinero`);
  await repo.update('party', id, { deleted_at: nowMillis() });
  await repo.audit(userId, 'CUSTOMER_REMOVED', 'party', id, null);
}

/** Registra un abono; si se cobra en un área con la caja abierta, entra en esa caja (CustomerService.pay). */
export async function payDebt(repo: Repo, partyId: string, input: { amountCents: number; method: 'CASH' | 'TRANSFER' | 'CARD'; locationId?: string | null; notes?: string | null; transferCode?: string | null; payerPhone?: string | null }, userId: string): Promise<Row> {
  const b = await balance(repo, partyId);
  if (!['CASH', 'TRANSFER', 'CARD'].includes(input.method)) throw new DomainError('Forma de pago no válida para un abono');
  if (!(input.amountCents > 0)) throw new DomainError('Indica cuánto paga');
  if (b.debtCents <= 0) throw new DomainError(`${b.party['name']} no debe nada`);
  if (input.amountCents > b.debtCents) throw new DomainError(`${b.party['name']} solo debe $${moneyText(b.debtCents)}`);
  const transfer = input.method === 'TRANSFER';
  if (transfer) {
    const e = await TransferProof.check(repo, input.transferCode, input.payerPhone);
    if (e) throw new DomainError(e);
  }
  const session = input.locationId ? await openCashAt(repo, input.locationId) : null;
  const p = await repo.insert('customer_payment', {
    id: newId(), party_id: partyId, location_id: input.locationId ?? null, cash_session_id: session?.['id'] ?? null, user_id: userId, method: input.method,
    amount_cents: input.amountCents, notes: trimOrNull(input.notes), status: 'CONFIRMED',
    reference: transfer ? TransferProof.code(input.transferCode) : null, payer_phone: transfer ? TransferProof.phone(input.payerPhone) : null,
  });
  await repo.audit(userId, 'CUSTOMER_PAID', 'customer_payment', p['id'], `${b.party['name']}: ${input.amountCents}`);
  return p;
}

export async function cancelDebtPayment(repo: Repo, paymentId: string, userId: string): Promise<void> {
  const user = await repo.one('app_user', userId);
  if (user?.['role'] !== 'ADMIN') throw new DomainError('Solo el administrador puede anular un abono');
  const p = await repo.one('customer_payment', paymentId);
  if (!p) throw new DomainError('El abono no existe');
  if (p['status'] !== 'CONFIRMED') throw new DomainError('Ese abono ya está anulado');
  await repo.update('customer_payment', paymentId, { status: 'CANCELLED' });
  await repo.audit(userId, 'CUSTOMER_PAYMENT_CANCELLED', 'customer_payment', paymentId, null);
}

/** Cuenta del cliente: compras, devoluciones y abonos, del más reciente al más antiguo. */
export async function customerHistory(repo: Repo, partyId: string) {
  await customer(repo, partyId);
  const docs = await repo.sql(`SELECT * FROM "document" WHERE business_id = $1 AND party_id = $2 AND type IN ('SALE', 'SALE_RETURN') ORDER BY created_at DESC LIMIT 100`, [repo.businessId, partyId]);
  const entries: Row[] = [];
  for (const d of docs) {
    const credit = (await repo.list('payment', { document_id: d['id'], method: 'CREDIT' })).reduce((t, p) => t + Number(p['amount_cents']), 0);
    const isSale = d['type'] === 'SALE';
    const total = Number(d['total_cents']);
    entries.push({
      at: d['created_at'], title: (isSale ? 'Compra ' : 'Devolución ') + (await documentNumber(repo, d)),
      detail: credit === 0 ? (isSale ? 'Pagada al momento' : 'Reembolso en efectivo') : isSale && credit === total ? 'Fiada' : isSale ? `Fiado $${moneyText(credit)} de $${moneyText(total)}` : 'Rebaja lo que debe',
      debtDeltaCents: d['status'] !== 'CONFIRMED' ? 0 : isSale ? credit : -credit, amountCents: total, cancelled: d['status'] === 'CANCELLED', documentId: d['id'],
    });
  }
  const labels: Record<string, string> = { CASH: 'Efectivo', TRANSFER: 'Transferencia', CARD: 'Tarjeta' };
  for (const p of await repo.list('customer_payment', { party_id: partyId }, 'created_at DESC')) {
    entries.push({
      at: p['created_at'], title: 'Abono', detail: (labels[p['method']] ?? 'Otro') + (p['notes'] ? ` · ${p['notes']}` : ''),
      debtDeltaCents: p['status'] === 'CONFIRMED' ? -Number(p['amount_cents']) : 0, amountCents: p['amount_cents'], cancelled: p['status'] !== 'CONFIRMED', paymentId: p['id'],
    });
  }
  return entries.sort((a, b) => Number(b['at']) - Number(a['at']));
}

// ---------------------------------------------------------------- Compra de divisas

/** Compra de divisas en el Mostrador: se paga en efectivo de la caja con la tasa vigente (CurrencyPurchaseService.buy). */
export async function buyCurrency(repo: Repo, code: string, amountCents: number, shownRateMicro: number, locationId: string, userId: string) {
  if (!(amountCents > 0)) throw new DomainError('Indica la cantidad que entrega el cliente');
  const c = await repo.one('currency', code);
  const rate = c && Number(c['is_base']) === 0 && Number(c['active']) === 1 ? await currentRate(repo, code) : null;
  if (!rate) throw new DomainError(`No se puede comprar ${code}: no está activa o no tiene tasa`);
  if (rate !== shownRateMicro) throw new DomainError(`La tasa de ${code} cambió a ${formatRate(rate)}. Revisa el importe y confirma de nuevo.`);
  const base = Rates.toBase(amountCents, rate);
  if (base <= 0) throw new DomainError('La cantidad es demasiado pequeña');
  // Se paga con el efectivo de la caja del área: tiene que estar abierta y tener bastante
  const session = await openCashAt(repo, locationId);
  if (!session) throw new DomainError('La caja de esta área está cerrada. Ábrela para comprar divisas.');
  const available = (await cashSummary(repo, String(session['id']))).expectedCents;
  const plainBase = (v: number) => `${Math.trunc(v / 100)}` + (v % 100 === 0 ? '' : ',' + String(v % 100).padStart(2, '0'));
  const baseCode = (await baseCurrency(repo))?.['code'] ?? '';
  if (base > available) {
    throw new DomainError(`En la caja hay ${plainBase(Math.max(0, available))} ${baseCode} en efectivo: no alcanza para pagar ${plainBase(base)} ${baseCode}. Compra una cantidad menor.`);
  }
  const row = await repo.insert('currency_purchase', {
    id: newId(), location_id: locationId, cash_session_id: session?.['id'] ?? null, user_id: userId, currency_code: code,
    amount_currency_cents: amountCents, rate_micro: rate, base_cents: base, status: 'CONFIRMED',
  });
  const plain = (v: number) => `${Math.trunc(v / 100)}` + (v % 100 === 0 ? '' : ',' + String(v % 100).padStart(2, '0'));
  await repo.audit(userId, 'CURRENCY_BOUGHT', 'currency_purchase', row['id'], `${plain(amountCents)} ${code} × ${formatRate(rate)} = ${plain(base)} ${(await baseCurrency(repo))?.['code'] ?? ''}`.trim());
  return { id: row['id'], baseCents: base };
}

export async function listCurrencyPurchases(repo: Repo, locationId: string | null, limit = 50) {
  return repo.sql(`SELECT id, location_id, cash_session_id, user_id, currency_code, amount_currency_cents, rate_micro, base_cents, status, created_at FROM "currency_purchase" WHERE business_id = $1 AND ($2::text IS NULL OR location_id = $2) ORDER BY created_at DESC LIMIT $3`, [repo.businessId, locationId, limit]);
}
