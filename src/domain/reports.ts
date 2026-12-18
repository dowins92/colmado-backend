import { Repo, Row } from '../data/db';
import { lowMargins } from './catalog';
import { QTY_ONE, documentNumber } from './common';
import { cashSummary } from './sales';
import { listOrders } from './warehouse';

const cost = (qty: number, unit: number) => Math.trunc((Math.abs(qty) * unit) / QTY_ONE);

/** Inventario de una ubicación (o de todas): solo lo que ha llegado alguna vez, como en las apps. */
export async function inventory(repo: Repo, locationId?: string | null) {
  return repo.sql(
    `SELECT s.location_id, l.name AS location, s.product_id, p.name, c.name AS category, u.abbreviation AS unit, s.qty_milli,
            p.min_stock_milli, p.cost_cents, p.price_cents, (s.qty_milli * p.cost_cents / 1000) AS value_cost_cents,
            (s.qty_milli * p.price_cents / 1000) AS value_price_cents, (s.qty_milli <= p.min_stock_milli) AS below_min
     FROM "stock" s JOIN "product" p ON p.business_id = s.business_id AND p.id = s.product_id
     JOIN "location" l ON l.business_id = s.business_id AND l.id = s.location_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     LEFT JOIN "category" c ON c.business_id = p.business_id AND c.id = p.category_id
     WHERE s.business_id = $1 AND p.deleted_at IS NULL AND l.deleted_at IS NULL AND ($2::text IS NULL OR s.location_id = $2)
     ORDER BY l.kind, l.name, lower(p.name)`, [repo.businessId, locationId ?? null]);
}

/** Kardex: cada movimiento de un producto en una ubicación con el saldo que dejó. */
export async function kardex(repo: Repo, productId: string, locationId: string, limit = 200) {
  const rows = await repo.sql(
    `SELECT m.created_at, m.qty_delta_milli, m.balance_after_milli, m.user_id, u.name AS user_name, d.id AS document_id, d.type, d.number, d.origin_device, d.status
     FROM "inventory_movement" m JOIN "document" d ON d.business_id = m.business_id AND d.id = m.document_id
     LEFT JOIN "app_user" u ON u.business_id = m.business_id AND u.id = m.user_id
     WHERE m.business_id = $1 AND m.product_id = $2 AND m.location_id = $3 ORDER BY m.created_at DESC, m.id DESC LIMIT $4`,
    [repo.businessId, productId, locationId, limit]);
  const out: Row[] = [];
  for (const m of rows) {
    out.push({ at: m['created_at'], document: await documentNumber(repo, m), documentId: m['document_id'], type: m['type'], deltaMilli: m['qty_delta_milli'], balanceMilli: m['balance_after_milli'], user: m['user_name'], cancelled: m['status'] === 'CANCELLED' });
  }
  return out;
}

/** Totales de un período: ventas y ganancia bruta, entradas, salidas, pérdidas, más y menos vendidos (ReportsService.period). */
export async function period(repo: Repo, from: number, to: number) {
  const lines = await repo.sql(
    `SELECT d.type, dl.product_id, dl.qty_milli, dl.unit_cost_cents, dl.total_cents FROM "document_line" dl
     JOIN "document" d ON d.business_id = dl.business_id AND d.id = dl.document_id
     WHERE dl.business_id = $1 AND d.status = 'CONFIRMED' AND d.deleted_at IS NULL AND d.created_at >= $2 AND d.created_at < $3`, [repo.businessId, from, to]);
  const products = new Map((await repo.sql(
    `SELECT p.id, p.name, p.active, u.abbreviation AS unit FROM "product" p LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id WHERE p.business_id = $1 AND p.deleted_at IS NULL`, [repo.businessId])).map((p) => [p['id'], p]));
  const of = (...types: string[]) => lines.filter((l) => types.includes(l['type']));
  const figures = (src: Row[], amount: (l: Row) => number) => {
    const m = new Map<string, Row>();
    for (const l of src) {
      const p = products.get(l['product_id']);
      if (!p) continue;
      const f = m.get(l['product_id']) ?? { productId: l['product_id'], name: p['name'], unit: p['unit'], qtyMilli: 0, amountCents: 0 };
      f['qtyMilli'] += Math.abs(Number(l['qty_milli']));
      f['amountCents'] += amount(l);
      m.set(l['product_id'], f);
    }
    return [...m.values()];
  };
  const sales = of('SALE');
  const counts = of('PHYSICAL_COUNT', 'ADJUSTMENT');
  const shrink = of('SHRINKAGE');
  const lc = (l: Row) => cost(Number(l['qty_milli']), Number(l['unit_cost_cents']));
  const sold = figures(sales, (l) => Number(l['total_cents'])).sort((a, b) => b['amountCents'] - a['amountCents']);
  const stocked = new Set((await repo.sql(`SELECT DISTINCT product_id FROM "stock" WHERE business_id = $1 AND qty_milli > 0`, [repo.businessId])).map((r) => r['product_id']));
  const soldById = new Map(sold.map((f) => [f['productId'], f]));
  const least = [...products.values()].filter((p) => Number(p['active']) === 1 && stocked.has(p['id']))
    .map((p) => soldById.get(p['id']) ?? { productId: p['id'], name: p['name'], unit: p['unit'], qtyMilli: 0, amountCents: 0 })
    .sort((a, b) => a['qtyMilli'] - b['qtyMilli'] || String(a['name']).localeCompare(String(b['name']))).slice(0, 10);
  const lossMap = new Map<string, Row>();
  for (const f of [...figures(shrink, lc), ...figures(counts.filter((l) => Number(l['qty_milli']) < 0), lc)]) {
    const e = lossMap.get(f['productId']);
    if (e) { e['qtyMilli'] += f['qtyMilli']; e['amountCents'] += f['amountCents']; } else lossMap.set(f['productId'], { ...f });
  }
  const sum = (src: Row[], f: (l: Row) => number) => src.reduce((t, l) => t + f(l), 0);
  const salesCents = sum(sales, (l) => Number(l['total_cents']));
  const costOfSales = sum(sales, lc);
  const shrinkage = sum(shrink, lc);
  const countLoss = sum(counts.filter((l) => Number(l['qty_milli']) < 0), lc);
  const countGain = sum(counts.filter((l) => Number(l['qty_milli']) > 0), lc);
  return {
    salesCents, costOfSalesCents: costOfSales, grossProfitCents: salesCents - costOfSales,
    entriesCents: sum(of('PURCHASE', 'RECEIPT'), lc), exitsCents: sum(of('INTERNAL_USE', 'SHRINKAGE', 'SUPPLIER_RETURN'), lc),
    shrinkageCents: shrinkage, countLossCents: countLoss, countGainCents: countGain, totalLossCents: shrinkage + countLoss - countGain,
    returnsCents: sum(of('SALE_RETURN'), (l) => Number(l['total_cents'])),
    topSold: sold.slice(0, 10), leastSold: least, losses: [...lossMap.values()].sort((a, b) => b['amountCents'] - a['amountCents']).slice(0, 10),
  };
}

function epochDay(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000) : null;
}

/** Lotes que vencen pronto (o ya vencieron) y de los que probablemente aún queda (lo último que entró es lo que queda). */
export async function expiring(repo: Repo, todayIso: string, withinDays = 30) {
  const today = epochDay(todayIso);
  if (today == null) return [];
  const entries = await repo.sql(
    `SELECT dl.product_id, dl.qty_milli, dl.expires_on, p.name, u.abbreviation AS unit FROM "document_line" dl
     JOIN "document" d ON d.business_id = dl.business_id AND d.id = dl.document_id
     JOIN "product" p ON p.business_id = dl.business_id AND p.id = dl.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE dl.business_id = $1 AND d.status = 'CONFIRMED' AND d.type IN ('PURCHASE', 'RECEIPT') AND dl.qty_milli > 0 AND p.deleted_at IS NULL
       AND dl.product_id IN (SELECT DISTINCT product_id FROM "document_line" WHERE business_id = $1 AND expires_on IS NOT NULL)
     ORDER BY dl.product_id, d.created_at DESC, dl.line_no DESC`, [repo.businessId]);
  const alerts: Row[] = [];
  const left = new Map<string, number>();
  for (const e of entries) {
    if (!left.has(e['product_id'])) left.set(e['product_id'], await repo.totalStock(e['product_id']));
    const l = left.get(e['product_id'])!;
    if (l <= 0) continue;
    const fromLot = Math.min(l, Number(e['qty_milli']));
    left.set(e['product_id'], l - fromLot);
    const d = e['expires_on'] ? epochDay(String(e['expires_on'])) : null;
    if (d == null) continue;
    const days = d - today;
    if (days <= withinDays) alerts.push({ productId: e['product_id'], name: e['name'], unit: e['unit'], expiresOn: e['expires_on'], qtyMilli: fromLot, daysLeft: days, expired: days < 0 });
  }
  return alerts.sort((a, b) => a['daysLeft'] - b['daysLeft']);
}

/** Alertas de Almacén: mínimos, agotados, margen bajo, transferencias y órdenes pendientes, vencimientos. */
export async function alerts(repo: Repo, todayIso: string) {
  const stock = await repo.sql(
    `SELECT p.id AS product_id, p.name, u.abbreviation AS unit, l.name AS location, s.qty_milli, p.min_stock_milli, (s.qty_milli <= 0) AS sold_out
     FROM "stock" s JOIN "product" p ON p.business_id = s.business_id AND p.id = s.product_id
     JOIN "location" l ON l.business_id = s.business_id AND l.id = s.location_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE s.business_id = $1 AND p.deleted_at IS NULL AND p.active = 1 AND l.deleted_at IS NULL AND s.qty_milli <= p.min_stock_milli
     ORDER BY (s.qty_milli <= 0) DESC, l.name, p.name`, [repo.businessId]);
  const pending = await repo.sql(`SELECT * FROM "document" WHERE business_id = $1 AND status = 'DRAFT' AND type = 'TRANSFER' AND deleted_at IS NULL ORDER BY created_at`, [repo.businessId]);
  const transfers: Row[] = [];
  for (const { business_id: _b, sync_seq: _s, ...d } of pending) transfers.push({ ...d, displayNumber: await documentNumber(repo, d) });
  const orders = (await listOrders(repo, 500)).filter((o) => o['status'] === 'OPEN' || o['status'] === 'PARTIAL');
  const margins = await lowMargins(repo);
  const exp = await expiring(repo, todayIso, 30);
  return { stock, lowMargins: margins, pendingTransfers: transfers, pendingOrders: orders, expiring: exp, count: stock.length + margins.length + transfers.length + orders.length + exp.length };
}

/** IPV de un turno: inicial + entradas − ventas + otros = final, con los movimientos del área (IpvService.of). */
export async function ipv(repo: Repo, sessionId: string) {
  const summary = await cashSummary(repo, sessionId);
  const s = summary.session;
  const area = String(s['location_id']);
  const now = new Map((await repo.sql(`SELECT product_id, qty_milli FROM "stock" WHERE business_id = $1 AND location_id = $2`, [repo.businessId, area])).map((r) => [String(r['product_id']), Number(r['qty_milli'])]));
  const moves = await repo.sql(
    `SELECT m.product_id, m.qty_delta_milli, m.created_at, d.type, dl.unit_price_cents FROM "inventory_movement" m JOIN "document" d ON d.business_id = m.business_id AND d.id = m.document_id
     LEFT JOIN "document_line" dl ON dl.business_id = m.business_id AND dl.id = m.document_line_id
     WHERE m.business_id = $1 AND m.location_id = $2 AND m.created_at >= $3`, [repo.businessId, area, s['opened_at']]);
  const end = s['closed_at'] ?? Number.MAX_SAFE_INTEGER;
  const receiving = ['ISSUE', 'TRANSFER', 'RECEIPT', 'PURCHASE', 'UNBUNDLE'];
  const ids = new Set([...now.keys(), ...moves.map((m) => String(m['product_id']))]);
  const products = new Map((await repo.sql(`SELECT p.id, p.name, p.price_cents, u.abbreviation AS unit FROM "product" p LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id WHERE p.business_id = $1`, [repo.businessId])).map((p) => [p['id'], p]));
  const rows: Row[] = [];
  for (const id of ids) {
    const all = moves.filter((m) => m['product_id'] === id);
    const turn = all.filter((m) => Number(m['created_at']) < end);
    const opening = (now.get(id) ?? 0) - all.reduce((t, m) => t + Number(m['qty_delta_milli']), 0);
    const entries = turn.filter((m) => Number(m['qty_delta_milli']) > 0 && receiving.includes(m['type'])).reduce((t, m) => t + Number(m['qty_delta_milli']), 0);
    const sales = -turn.filter((m) => m['type'] === 'SALE' || m['type'] === 'SALE_RETURN').reduce((t, m) => t + Number(m['qty_delta_milli']), 0);
    const final = opening + turn.reduce((t, m) => t + Number(m['qty_delta_milli']), 0);
    if (opening === 0 && entries === 0 && sales === 0 && final === 0) continue;
    const p = products.get(id);
    const current = Number(p?.['price_cents'] ?? 0);
    // Ventas (menos devoluciones) agrupadas por el precio al que se cobraron: si el precio cambió en el turno, una línea por precio
    const byPrice = new Map<number, number>();
    for (const m of turn.filter((x) => x['type'] === 'SALE' || x['type'] === 'SALE_RETURN')) {
      const pr = m['unit_price_cents'] != null ? Number(m['unit_price_cents']) : current;
      byPrice.set(pr, (byPrice.get(pr) ?? 0) - Number(m['qty_delta_milli']));
    }
    const prices = [...byPrice.entries()].filter(([, q]) => q !== 0).map(([priceCents, salesMilli]) => ({ priceCents, salesMilli, amountCents: Math.trunc((salesMilli * priceCents) / QTY_ONE) }));
    const price = prices.length === 1 ? prices[0].priceCents : current;
    const amountCents = prices.length ? prices.reduce((t, x) => t + x.amountCents, 0) : Math.trunc((sales * price) / QTY_ONE);
    rows.push({ productId: id, name: p?.['name'] ?? 'Producto', unit: p?.['unit'] ?? '', priceCents: price, openingMilli: opening, entriesMilli: entries, salesMilli: sales, otherMilli: final - (opening + entries - sales), finalMilli: final, totalMilli: opening + entries, prices, priceChanged: prices.length > 1, amountCents });
  }
  rows.sort((a, b) => String(a['name']).toLowerCase().localeCompare(String(b['name']).toLowerCase()));
  const amount = rows.reduce((t, r) => t + r['amountCents'], 0);
  return {
    area: summary.location, openedBy: summary.openedBy, openedAt: s['opened_at'], closedBy: summary.closedBy, closedAt: s['closed_at'],
    rows, amountCents: amount, cashSalesCents: summary.salesCents, differenceCents: summary.salesCents - amount,
  };
}

/**
 * Lo que salió del área en un turno sin venderse: mermas, consumo, devoluciones a proveedor, envíos a otra
 * ubicación, ajustes y conteos que restan, cajas desagregadas (ShiftGoods.exits en las apps).
 */
export async function shiftExits(repo: Repo, sessionId: string) {
  const s = await repo.one('cash_session', sessionId);
  if (!s) return [];
  const end = s['closed_at'] ?? Number.MAX_SAFE_INTEGER;
  const moves = await repo.sql(
    `SELECT m.product_id, m.qty_delta_milli, m.created_at, d.id AS document_id, d.type, d.number, d.origin_device, d.location_to_id, d.reason, d.reason_id, d.notes,
            d.user_id, u.name AS user_name, p.name AS product_name, un.abbreviation AS unit, r.name AS reason_name, lt.name AS to_name
     FROM "inventory_movement" m JOIN "document" d ON d.business_id = m.business_id AND d.id = m.document_id
     LEFT JOIN "app_user" u ON u.business_id = d.business_id AND u.id = d.user_id
     LEFT JOIN "product" p ON p.business_id = m.business_id AND p.id = m.product_id
     LEFT JOIN "unit" un ON un.business_id = p.business_id AND un.id = p.unit_id
     LEFT JOIN "adjustment_reason" r ON r.business_id = d.business_id AND r.id = d.reason_id
     LEFT JOIN "location" lt ON lt.business_id = d.business_id AND lt.id = d.location_to_id
     WHERE m.business_id = $1 AND m.location_id = $2 AND m.created_at >= $3 AND m.created_at < $4 AND m.qty_delta_milli < 0
       AND d.type NOT IN ('SALE', 'SALE_RETURN') ORDER BY m.created_at`,
    [repo.businessId, s['location_id'], s['opened_at'], end]);
  const kinds: Record<string, string> = {
    SHRINKAGE: 'Merma', INTERNAL_USE: 'Consumo interno', SUPPLIER_RETURN: 'Devolución a proveedor', ISSUE: 'Salida a otra área',
    TRANSFER: 'Transferencia enviada', ADJUSTMENT: 'Ajuste', PHYSICAL_COUNT: 'Conteo físico', UNBUNDLE: 'Cajas desagregadas',
  };
  const docs = new Map<string, Row>();
  for (const m of moves) {
    let d = docs.get(m['document_id']);
    if (!d) {
      const toward = m['type'] === 'ISSUE' || m['type'] === 'TRANSFER' ? `Hacia ${m['to_name'] ?? '—'}` : m['type'] === 'SUPPLIER_RETURN' ? 'Al proveedor' : m['reason_name'] ?? m['reason'] ?? m['notes'] ?? '';
      d = { documentId: m['document_id'], number: await documentNumber(repo, { type: m['type'], number: m['number'], origin_device: m['origin_device'] }), kind: kinds[m['type']] ?? 'Salida', toward, by: m['user_name'], at: Number(m['created_at']), lines: [] as Row[] };
      docs.set(m['document_id'], d);
    }
    const lines = d['lines'] as Row[];
    const l = lines.find((x) => x['productId'] === m['product_id']);
    if (l) l['qtyMilli'] += -Number(m['qty_delta_milli']);
    else lines.push({ productId: m['product_id'], name: m['product_name'], unit: m['unit'], qtyMilli: -Number(m['qty_delta_milli']) });
  }
  return [...docs.values()];
}

/** Registro de auditoría: quién hizo qué y cuándo (lo más reciente primero). */
export async function auditLog(repo: Repo, opts: { from?: number; to?: number; userId?: string; action?: string; limit?: number }) {
  return repo.sql(
    `SELECT a.id, a.at, a.user_id, u.name AS user_name, a.action, a.entity, a.entity_id, a.details, a.origin_device, dv.name AS device_name
     FROM "audit_log" a LEFT JOIN "app_user" u ON u.business_id = a.business_id AND u.id = a.user_id
     LEFT JOIN "device" dv ON dv.business_id = a.business_id AND dv.code = a.origin_device
     WHERE a.business_id = $1 AND ($2::bigint IS NULL OR a.at >= $2) AND ($3::bigint IS NULL OR a.at < $3)
       AND ($4::text IS NULL OR a.user_id = $4) AND ($5::text IS NULL OR a.action = $5)
     ORDER BY a.at DESC LIMIT $6`,
    [repo.businessId, opts.from ?? null, opts.to ?? null, opts.userId ?? null, opts.action ?? null, Math.min(opts.limit ?? 200, 1000)]);
}

/** Panel de inicio: lo de hoy, cajas abiertas, valor del inventario, deudas y alertas. */
export async function dashboard(repo: Repo, from: number, to: number, todayIso: string) {
  const one = async (sql: string, params: unknown[] = []) => Number((await repo.sql<{ v: number }>(sql, [repo.businessId, ...params]))[0]?.v ?? 0);
  const sales = await one(`SELECT COALESCE(SUM(total_cents), 0) AS v FROM "document" WHERE business_id = $1 AND type = 'SALE' AND status = 'CONFIRMED' AND created_at >= $2 AND created_at < $3`, [from, to]);
  const count = await one(`SELECT COUNT(*) AS v FROM "document" WHERE business_id = $1 AND type = 'SALE' AND status = 'CONFIRMED' AND created_at >= $2 AND created_at < $3`, [from, to]);
  const credit = await one(`SELECT COALESCE(SUM(CASE WHEN d.type = 'SALE' THEN p.amount_cents ELSE -p.amount_cents END), 0) AS v FROM "payment" p JOIN "document" d ON d.business_id = p.business_id AND d.id = p.document_id WHERE p.business_id = $1 AND d.status = 'CONFIRMED' AND p.method = 'CREDIT'`);
  const paid = await one(`SELECT COALESCE(SUM(amount_cents), 0) AS v FROM "customer_payment" WHERE business_id = $1 AND status = 'CONFIRMED'`);
  const value = (await repo.sql(`SELECT COALESCE(SUM(s.qty_milli * p.cost_cents / 1000), 0) AS cost, COALESCE(SUM(s.qty_milli * p.price_cents / 1000), 0) AS price FROM "stock" s JOIN "product" p ON p.business_id = s.business_id AND p.id = s.product_id WHERE s.business_id = $1 AND s.qty_milli > 0 AND p.deleted_at IS NULL`, [repo.businessId]))[0];
  const open = await repo.sql(`SELECT c.id, c.location_id, l.name AS location, c.opened_at, c.opening_cents FROM "cash_session" c JOIN "location" l ON l.business_id = c.business_id AND l.id = c.location_id WHERE c.business_id = $1 AND c.closed_at IS NULL ORDER BY l.name`, [repo.businessId]);
  const a = await alerts(repo, todayIso);
  return {
    today: { salesCents: sales, salesCount: count }, openCash: open, inventoryCostCents: Number(value?.['cost'] ?? 0), inventoryPriceCents: Number(value?.['price'] ?? 0),
    customersDebtCents: credit - paid, alertsCount: a.count, products: await one(`SELECT COUNT(*) AS v FROM "product" WHERE business_id = $1 AND deleted_at IS NULL AND active = 1`),
    lastChange: await one(`SELECT COALESCE(MAX(at), 0) AS v FROM "audit_log" WHERE business_id = $1`),
  };
}

const LABELS: Record<string, string> = {
  SALE: 'Venta', SALE_RETURN: 'Devolución de venta', PURCHASE: 'Compra a proveedor', RECEIPT: 'Recepción de mercancía',
  ISSUE: 'Salida a venta o elaboración', INTERNAL_USE: 'Consumo interno', SHRINKAGE: 'Merma / dañado', SUPPLIER_RETURN: 'Devolución a proveedor',
  TRANSFER: 'Transferencia', ADJUSTMENT: 'Ajuste', PHYSICAL_COUNT: 'Conteo físico', PRODUCTION: 'Producción', UNBUNDLE: 'Desagregación',
};
const PAY: Record<string, string> = { CASH: 'Efectivo', TRANSFER: 'Transferencia', CARD: 'Tarjeta', CREDIT: 'Fiado', OTHER: 'Otro' };

/** Productos que se han movido alguna vez en el área (para elegir el del historial). */
export async function productsOfArea(repo: Repo, locationId: string) {
  return repo.sql(
    `SELECT p.id, p.name, u.abbreviation AS unit FROM "product" p LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE p.business_id = $1 AND p.deleted_at IS NULL AND EXISTS (
       SELECT 1 FROM "inventory_movement" m WHERE m.business_id = p.business_id AND m.product_id = p.id AND m.location_id = $2)
     ORDER BY lower(p.name)`, [repo.businessId, locationId]);
}

/**
 * Historial de un producto en un área entre [from] y [to] (ProductHistoryService en las apps): lo que había
 * al empezar, lo que llegó, lo vendido, lo devuelto, el resto de salidas y lo que quedó, con cada movimiento
 * (vendedor, precio, forma de pago). Inicial + Entradas − Vendido + Devuelto ± Otros = Final.
 */
export async function productHistory(repo: Repo, productId: string, locationId: string, from: number, to: number) {
  const p = (await repo.sql(`SELECT p.id, p.name, p.price_cents, u.abbreviation AS unit FROM "product" p LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id WHERE p.business_id = $1 AND p.id = $2`, [repo.businessId, productId]))[0];
  if (!p) return null;
  const now = Number((await repo.sql(`SELECT qty_milli FROM "stock" WHERE business_id = $1 AND product_id = $2 AND location_id = $3`, [repo.businessId, productId, locationId]))[0]?.['qty_milli'] ?? 0);
  const since = await repo.sql(
    `SELECT m.qty_delta_milli, m.created_at, m.user_id, d.id AS document_id, d.type, d.number, d.origin_device, d.status, dl.unit_price_cents, u.name AS user_name
     FROM "inventory_movement" m JOIN "document" d ON d.business_id = m.business_id AND d.id = m.document_id
     LEFT JOIN "document_line" dl ON dl.business_id = m.business_id AND dl.id = m.document_line_id
     LEFT JOIN "app_user" u ON u.business_id = m.business_id AND u.id = m.user_id
     WHERE m.business_id = $1 AND m.product_id = $2 AND m.location_id = $3 AND m.created_at >= $4
     ORDER BY m.created_at, m.id`, [repo.businessId, productId, locationId, from]);
  const inRange = since.filter((m) => Number(m['created_at']) < to);
  const sum = (l: Row[]) => l.reduce((t, m) => t + Number(m['qty_delta_milli']), 0);
  const receiving = ['ISSUE', 'TRANSFER', 'RECEIPT', 'PURCHASE', 'UNBUNDLE'];
  const opening = now - sum(since);
  const final = opening + sum(inRange);
  const entries = sum(inRange.filter((m) => Number(m['qty_delta_milli']) > 0 && receiving.includes(m['type'])));
  const sold = -sum(inRange.filter((m) => m['type'] === 'SALE'));
  const returned = sum(inRange.filter((m) => m['type'] === 'SALE_RETURN'));
  const payments = new Map<string, string[]>();
  for (const id of new Set(inRange.filter((m) => m['type'] === 'SALE').map((m) => String(m['document_id'])))) {
    const rows = await repo.sql(`SELECT DISTINCT method FROM "payment" WHERE business_id = $1 AND document_id = $2`, [repo.businessId, id]);
    payments.set(id, rows.map((r) => PAY[String(r['method'])] ?? String(r['method'])));
  }
  const numbers = new Map<string, string>();
  const moves = [];
  for (const m of inRange) {
    const docId = String(m['document_id']);
    if (!numbers.has(docId)) numbers.set(docId, await documentNumber(repo, m));
    const delta = Number(m['qty_delta_milli']);
    const isSale = m['type'] === 'SALE';
    const isReturn = m['type'] === 'SALE_RETURN';
    const price = m['unit_price_cents'] != null ? Number(m['unit_price_cents']) : isSale ? Number(p['price_cents']) : null;
    const label = isSale && delta > 0 ? 'Anulación de venta'
      : m['type'] === 'TRANSFER' ? (delta > 0 ? 'Transferencia recibida' : 'Transferencia enviada')
      : m['type'] === 'ISSUE' && delta > 0 ? 'Recibido del almacén' : LABELS[m['type']] ?? m['type'];
    moves.push({
      at: Number(m['created_at']), documentId: docId, number: numbers.get(docId), type: m['type'], label, user: m['user_name'] ?? '—',
      deltaMilli: delta, unitPriceCents: isSale || isReturn ? price : null, methods: payments.get(docId) ?? [],
      cancelled: m['status'] === 'CANCELLED', amountCents: (isSale || isReturn) && price != null ? Math.trunc((-delta * price) / QTY_ONE) : 0,
    });
  }
  return {
    productId, name: p['name'], unit: p['unit'] ?? '', from, to, openingMilli: opening, entriesMilli: entries, soldMilli: sold, returnedMilli: returned,
    otherMilli: final - (opening + entries - sold + returned), finalMilli: final, moves,
    salesCents: moves.reduce((t, m) => t + m.amountCents, 0),
    salesCount: new Set(moves.filter((m) => m.type === 'SALE' && m.deltaMilli < 0).map((m) => m.documentId)).size,
  };
}
