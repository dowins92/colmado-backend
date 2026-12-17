import { DomainError, Repo, Row, StockShortage, newId, nowMillis } from '../data/db';
import { QTY_ONE, allowNegativeStock, docType, documentNumber, nextNumber } from './common';

export type PaymentMethod = 'CASH' | 'TRANSFER' | 'CARD' | 'OTHER' | 'CREDIT';

export interface LineInput {
  productId: string;
  qtyMilli: number;
  unitPriceCents?: number;
  unitCostCents?: number;
  discountCents?: number;
  expiresOn?: string | null;
  foreignCostCents?: number | null;
  plannedQtyMilli?: number | null;
}

export interface PaymentInput {
  method: PaymentMethod;
  amountCents: number;
  receivedCents?: number | null;
  changeCents?: number | null;
  reference?: string | null;
  currencyCode?: string | null;
  rateMicro?: number | null;
  amountCurrencyCents?: number | null;
  surchargeCents?: number;
  payerPhone?: string | null;
}

export interface DocumentInput {
  type: string;
  userId: string;
  lines: LineInput[];
  fromLocationId?: string | null;
  toLocationId?: string | null;
  partyId?: string | null;
  cashSessionId?: string | null;
  relatedDocumentId?: string | null;
  discountCents?: number;
  payments?: PaymentInput[];
  reason?: string | null;
  reasonId?: string | null;
  notes?: string | null;
  purchaseOrderId?: string | null;
  currencyCode?: string | null;
  exchangeRateMicro?: number | null;
}

export interface Posted {
  documentId: string;
  number: string;
}

/** Comprobante de una transferencia: código del banco y móvil de quien transfirió (TransferProof). */
export const TransferProof = {
  code(text: string | null | undefined): string | null {
    const c = (text ?? '').replace(/\s+/g, '').toUpperCase();
    return c.length >= 4 && c.length <= 40 && /^[\p{L}\p{N}-]+$/u.test(c) ? c : null;
  },
  phone(text: string | null | undefined): string | null {
    let d = (text ?? '').replace(/\D/g, '');
    if (d.length === 10 && d.startsWith('53')) d = d.slice(2);
    return d.length === 8 && (d[0] === '5' || d[0] === '6') ? d : null;
  },
  async check(repo: Repo, code: string | null | undefined, phone: string | null | undefined): Promise<string | null> {
    // Opcionales (como en las apps): si se escriben, se comprueban
    if (phone && phone.trim() && !TransferProof.phone(phone)) return 'El teléfono debe ser un móvil de 8 cifras (5xxxxxxx)';
    if (!code || !code.trim()) return null;
    const c = TransferProof.code(code);
    if (!c) return 'El código de la transferencia no es válido';
    const used = await repo.sql<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM "payment" p JOIN "document" d ON d.business_id = p.business_id AND d.id = p.document_id
                WHERE p.business_id = $1 AND p.method = 'TRANSFER' AND d.status <> 'CANCELLED' AND upper(p.reference) = upper($2))
            + (SELECT COUNT(*) FROM "customer_payment" WHERE business_id = $1 AND method = 'TRANSFER' AND status = 'CONFIRMED' AND upper(reference) = upper($2)) AS n`,
      [repo.businessId, c],
    );
    if (Number(used[0]?.n ?? 0) > 0) return `Esa transferencia (${c}) ya se cobró antes`;
    return null;
  },
};

const trimOrNullLocal = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

function lineTotal(l: LineInput): number {
  return Math.trunc(((l.unitPriceCents ?? 0) * l.qtyMilli) / QTY_ONE) - (l.discountCents ?? 0);
}

async function validate(repo: Repo, input: DocumentInput): Promise<string | null> {
  if (input.lines.length === 0) return 'El documento no tiene líneas';
  if (input.lines.some((l) => l.qtyMilli === 0)) return 'Hay líneas con cantidad cero';
  const dir = docType(input.type).direction;
  if (dir !== 'SIGNED' && input.lines.some((l) => l.qtyMilli < 0)) return 'Las cantidades deben ser positivas';
  if (input.type === 'ADJUSTMENT' && !input.reasonId) return 'Elige el motivo del ajuste';
  if (input.type === 'SALE') {
    for (const p of (input.payments ?? []).filter((x) => x.method === 'TRANSFER')) {
      const e = await TransferProof.check(repo, p.reference, p.payerPhone);
      if (e) return e;
    }
  }
  switch (dir) {
    case 'OUT':
      return input.fromLocationId ? null : 'Falta la ubicación de origen';
    case 'IN':
    case 'SIGNED':
      return input.toLocationId ? null : 'Falta la ubicación de destino';
    case 'MOVE':
      if (!input.fromLocationId || !input.toLocationId) return 'Faltan las ubicaciones de origen y destino';
      return input.fromLocationId === input.toLocationId ? 'El origen y el destino deben ser distintos' : null;
  }
}

/** Un movimiento: cambia la existencia y deja constancia inmutable del cambio (como en las apps). */
export async function move(repo: Repo, docId: string, lineId: string, productId: string, locationId: string, delta: number, userId: string, now: number, allowNegative: boolean) {
  const current = await repo.stockOf(productId, locationId);
  const after = current + delta;
  if (after < 0 && !allowNegative) throw new StockShortage(productId, locationId, current, -delta);
  await repo.addStock(productId, locationId, delta);
  await repo.insert('inventory_movement', {
    id: newId(), document_id: docId, document_line_id: lineId, product_id: productId, location_id: locationId,
    qty_delta_milli: delta, balance_after_milli: after, user_id: userId, created_at: now, origin_device: repo.device,
  });
}

async function applyLine(repo: Repo, input: { type: string; userId: string; fromLocationId?: string | null; toLocationId?: string | null }, docId: string, lineId: string, productId: string, qty: number, now: number, neg: boolean) {
  switch (docType(input.type).direction) {
    case 'OUT':
      return move(repo, docId, lineId, productId, input.fromLocationId!, -qty, input.userId, now, neg);
    case 'IN':
    case 'SIGNED':
      return move(repo, docId, lineId, productId, input.toLocationId!, qty, input.userId, now, neg);
    case 'MOVE':
      await move(repo, docId, lineId, productId, input.fromLocationId!, -qty, input.userId, now, neg);
      return move(repo, docId, lineId, productId, input.toLocationId!, qty, input.userId, now, neg);
  }
}

/** Texto del error de existencia, con el nombre del producto y la ubicación. */
export async function shortageMessage(repo: Repo, s: StockShortage): Promise<string> {
  const p = await repo.one('product', s.productId);
  const l = await repo.one('location', s.locationId);
  const fmt = (m: number) => (m % QTY_ONE === 0 ? String(m / QTY_ONE) : (m / QTY_ONE).toString().replace('.', ','));
  return `No hay suficiente «${p?.['name'] ?? 'producto'}» en ${l?.['name'] ?? 'la ubicación'}: hay ${fmt(s.availableMilli)} y se necesitan ${fmt(s.requestedMilli)}`;
}

/**
 * Registra y confirma un documento: cabecera, líneas, pagos, movimientos y existencias (InventoryService.post).
 * Con [pending] (transferencias que exigen confirmación) queda como borrador sin mover existencias.
 * Corre dentro de la transacción del negocio: si algo falla, no se guarda nada.
 */
export async function postDocument(repo: Repo, input: DocumentInput, pending = false): Promise<Posted> {
  const invalid = await validate(repo, input);
  if (invalid) throw new DomainError(invalid);
  const now = nowMillis();
  const docId = newId();
  const number = await nextNumber(repo, 'document', 'type = $3', [input.type]);
  const subtotal = input.lines.reduce((t, l) => t + lineTotal(l), 0);
  const surcharge = (input.payments ?? []).reduce((t, p) => t + (p.surchargeCents ?? 0), 0);
  const discount = input.discountCents ?? 0;
  await repo.insert('document', {
    id: docId, type: input.type, number, status: pending ? 'DRAFT' : 'CONFIRMED',
    location_from_id: input.fromLocationId ?? null, location_to_id: input.toLocationId ?? null, party_id: input.partyId ?? null,
    user_id: input.userId, cash_session_id: input.cashSessionId ?? null, related_document_id: input.relatedDocumentId ?? null,
    reason: input.reason ?? null, notes: input.notes ?? null, subtotal_cents: subtotal, discount_cents: discount,
    total_cents: subtotal - discount + surcharge, confirmed_at: pending ? null : now, created_at: now, updated_at: now,
    surcharge_cents: surcharge, reason_id: input.reasonId ?? null, purchase_order_id: input.purchaseOrderId ?? null,
    currency_code: input.currencyCode ?? null, exchange_rate_micro: input.exchangeRateMicro ?? null,
  });
  const neg = await allowNegativeStock(repo);
  try {
    for (let i = 0; i < input.lines.length; i++) {
      const l = input.lines[i];
      const lineId = newId();
      await repo.insert('document_line', {
        id: lineId, document_id: docId, line_no: i + 1, product_id: l.productId, qty_milli: l.qtyMilli,
        unit_price_cents: l.unitPriceCents ?? 0, unit_cost_cents: l.unitCostCents ?? 0, discount_cents: l.discountCents ?? 0,
        total_cents: lineTotal(l), created_at: now, expires_on: l.expiresOn ?? null, planned_qty_milli: l.plannedQtyMilli ?? null,
        foreign_cost_cents: l.foreignCostCents ?? null,
      });
      if (!pending) await applyLine(repo, input, docId, lineId, l.productId, l.qtyMilli, now, neg);
    }
  } catch (e) {
    if (e instanceof StockShortage) throw new DomainError(await shortageMessage(repo, e));
    throw e;
  }
  for (const p of input.payments ?? []) {
    const transfer = p.method === 'TRANSFER';
    await repo.insert('payment', {
      id: newId(), document_id: docId, method: p.method, amount_cents: p.amountCents, received_cents: p.receivedCents ?? null,
      change_cents: p.changeCents ?? null, reference: transfer ? TransferProof.code(p.reference) ?? trimOrNullLocal(p.reference) : p.reference ?? null,
      created_at: now, currency_code: p.currencyCode ?? null, rate_micro: p.rateMicro ?? null, amount_currency_cents: p.amountCurrencyCents ?? null,
      surcharge_cents: p.surchargeCents ?? 0, payer_phone: transfer ? TransferProof.phone(p.payerPhone) ?? trimOrNullLocal(p.payerPhone) : p.payerPhone ?? null,
    });
  }
  const doc = (await repo.one('document', docId))!;
  return { documentId: docId, number: await documentNumber(repo, doc) };
}

/** Anula un documento: movimientos inversos (el historial no se toca) o descarta un borrador (InventoryService.cancel). */
export async function cancelDocument(repo: Repo, documentId: string, userId: string, reason: string): Promise<Posted> {
  const doc = await repo.one('document', documentId);
  if (!doc) throw new DomainError('El documento no existe');
  if (!reason || !reason.trim()) throw new DomainError(doc['status'] === 'DRAFT' ? 'Indica el motivo' : 'Indica el motivo de la anulación');
  const now = nowMillis();
  if (doc['status'] === 'DRAFT') {
    await repo.update('document', documentId, { status: 'CANCELLED', cancelled_at: now, cancelled_by: userId, cancel_reason: reason, updated_at: now });
    await repo.audit(userId, 'DOCUMENT_CANCELLED', 'document', documentId, reason);
    return { documentId, number: await documentNumber(repo, doc) };
  }
  if (doc['status'] !== 'CONFIRMED') throw new DomainError('Solo se pueden anular documentos confirmados');
  const neg = await allowNegativeStock(repo);
  const moves = await repo.list('inventory_movement', { document_id: documentId }, 'created_at, id');
  try {
    for (const m of moves) {
      await move(repo, documentId, String(m['document_line_id']), String(m['product_id']), String(m['location_id']), -Number(m['qty_delta_milli']), userId, now, neg);
    }
  } catch (e) {
    if (e instanceof StockShortage) throw new DomainError((await shortageMessage(repo, e)) + '. No se puede anular: ya salió mercancía de ese documento.');
    throw e;
  }
  await repo.update('document', documentId, { status: 'CANCELLED', cancelled_at: now, cancelled_by: userId, cancel_reason: reason, updated_at: now });
  await repo.audit(userId, 'DOCUMENT_CANCELLED', 'document', documentId, reason);
  return { documentId, number: await documentNumber(repo, doc) };
}

/** Confirma la recepción de un documento pendiente (transferencia): mueve ahora las existencias. */
export async function confirmPending(repo: Repo, documentId: string, userId: string): Promise<Posted> {
  const doc = await repo.one('document', documentId);
  if (!doc) throw new DomainError('El documento no existe');
  if (doc['status'] !== 'DRAFT') throw new DomainError('Este documento ya no está pendiente');
  const now = nowMillis();
  const neg = await allowNegativeStock(repo);
  const lines = await repo.list('document_line', { document_id: documentId }, 'line_no');
  try {
    for (const l of lines) {
      await applyLine(repo, { type: String(doc['type']), userId, fromLocationId: doc['location_from_id'], toLocationId: doc['location_to_id'] }, documentId, String(l['id']), String(l['product_id']), Number(l['qty_milli']), now, neg);
    }
  } catch (e) {
    if (e instanceof StockShortage) throw new DomainError(await shortageMessage(repo, e));
    throw e;
  }
  await repo.update('document', documentId, { status: 'CONFIRMED', confirmed_at: now, updated_at: now });
  await repo.audit(userId, 'DOCUMENT_RECEIVED', 'document', documentId, null);
  return { documentId, number: await documentNumber(repo, doc) };
}

/** Documento con su número visible y sus líneas (con el nombre y la unidad del producto). */
export async function documentDetail(repo: Repo, documentId: string): Promise<Row> {
  const doc = await repo.one('document', documentId);
  if (!doc) throw new DomainError('El documento no existe');
  const lines = await repo.sql(
    `SELECT l.*, p.name AS product_name, u.abbreviation AS unit_abbr FROM "document_line" l
     LEFT JOIN "product" p ON p.business_id = l.business_id AND p.id = l.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE l.business_id = $1 AND l.document_id = $2 ORDER BY l.line_no`,
    [repo.businessId, documentId],
  );
  const payments = await repo.list('payment', { document_id: documentId }, 'created_at');
  return { ...doc, displayNumber: await documentNumber(repo, doc), lines: lines.map(({ business_id: _b, sync_seq: _s, ...r }) => r), payments };
}
