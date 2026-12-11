import { DomainError, Repo, Row, newId, nowMillis } from '../data/db';
import { Rates } from './admin';
import { unbundleInfo } from './catalog';
import { ENTRY_TYPES, EXIT_TYPES, QTY_ONE, SETTINGS, documentNumber, formatNumber, nextNumber, trimOrNull } from './common';
import { LineInput, Posted, cancelDocument, confirmPending, postDocument } from './inventory';

export interface OperationLine {
  productId: string;
  qtyMilli: number;
  /** En entradas: costo unitario en moneda base (o en la moneda de la compra, ver [currencyCode]). */
  unitCostCents?: number;
  expiresOn?: string | null;
}

export interface OperationInput {
  type: string;
  lines: OperationLine[];
  fromLocationId?: string | null;
  toLocationId?: string | null;
  partyId?: string | null;
  reasonId?: string | null;
  notes?: string | null;
  /** Entrada pagada en otra moneda: los costos de las líneas vienen en esa moneda y se pasan con la tasa. */
  currencyCode?: string | null;
  rateMicro?: number | null;
  purchaseOrderId?: string | null;
}

/** Costo nuevo del producto al entrar mercancía: promedio ponderado o último costo (Operations.newCost). */
export async function newCost(repo: Repo, productId: string, qtyMilli: number, unitCostCents: number): Promise<number> {
  const p = await repo.one('product', productId);
  if (!p) throw new DomainError('El producto no existe');
  if ((await repo.setting(SETTINGS.costing)) === 'LAST') return unitCostCents;
  const before = Math.max(0, await repo.totalStock(productId));
  const total = before + qtyMilli;
  const cost = Number(p['cost_cents']);
  if (before === 0 || cost === 0) return unitCostCents;
  return Math.floor((before * cost + qtyMilli * unitCostCents + Math.floor(total / 2)) / total);
}

/**
 * Registra una entrada, salida o transferencia (OperationsService.post). En las entradas actualiza
 * el costo de cada producto y deja su rastro en el historial del costo; las transferencias quedan
 * pendientes si el negocio exige confirmar la recepción.
 */
export async function postOperation(repo: Repo, input: OperationInput, userId: string): Promise<Posted & { pending: boolean }> {
  if (input.lines.length === 0) throw new DomainError('Añade al menos un producto');
  if (input.lines.some((l) => !(l.qtyMilli > 0))) throw new DomainError('Todas las cantidades deben ser mayores que cero');
  if (input.type === 'SHRINKAGE' && !input.reasonId) throw new DomainError('Elige el motivo de la merma');
  if (![...ENTRY_TYPES, ...EXIT_TYPES, 'TRANSFER', 'ADJUSTMENT'].includes(input.type)) throw new DomainError('Tipo de operación no válido');
  const isEntry = ENTRY_TYPES.includes(input.type);
  const pending = input.type === 'TRANSFER' && (await repo.setting(SETTINGS.transferConfirm)) === '1';
  const foreign = isEntry && input.currencyCode && input.rateMicro ? input.rateMicro : null;
  if (isEntry && input.currencyCode && !(input.rateMicro && input.rateMicro > 0)) throw new DomainError(`Revisa la tasa de ${input.currencyCode}`);

  // Costo en moneda base de cada línea y costo nuevo de cada producto (con las existencias de antes)
  const lines: LineInput[] = [];
  const costs = new Map<string, { before: number; stockBefore: number; after: number; qty: number; unit: number }>();
  for (const l of input.lines) {
    const p = await repo.one('product', l.productId);
    if (!p || p['deleted_at'] != null) throw new DomainError('Hay un producto que no existe');
    const typed = l.unitCostCents ?? 0;
    const unitCost = isEntry ? (foreign ? Rates.toBase(typed, foreign) : typed) : Number(p['cost_cents']);
    if (isEntry && unitCost > 0 && !costs.has(l.productId)) {
      costs.set(l.productId, { before: Number(p['cost_cents']), stockBefore: Math.max(0, await repo.totalStock(l.productId)), after: await newCost(repo, l.productId, l.qtyMilli, unitCost), qty: 0, unit: unitCost });
    }
    if (costs.has(l.productId)) costs.get(l.productId)!.qty += l.qtyMilli;
    lines.push({
      productId: l.productId, qtyMilli: input.type === 'ADJUSTMENT' ? l.qtyMilli : l.qtyMilli, unitPriceCents: isEntry ? unitCost : 0, unitCostCents: unitCost,
      expiresOn: isEntry ? l.expiresOn ?? null : null, foreignCostCents: foreign ? typed : null,
    });
  }
  const posted = await postDocument(repo, {
    type: input.type, userId, lines, fromLocationId: input.fromLocationId, toLocationId: input.toLocationId, partyId: input.partyId,
    reasonId: input.reasonId, notes: trimOrNull(input.notes), purchaseOrderId: input.purchaseOrderId,
    currencyCode: foreign ? input.currencyCode : null, exchangeRateMicro: foreign,
  }, pending);
  const method = (await repo.setting(SETTINGS.costing)) === 'LAST' ? 'LAST' : 'AVERAGE';
  for (const [productId, c] of costs) {
    await repo.update('product', productId, { cost_cents: c.after });
    await repo.insert('cost_change', {
      id: newId(), product_id: productId, document_id: posted.documentId, qty_milli: c.qty, purchase_cost_cents: c.unit, cost_before_cents: c.before,
      cost_after_cents: c.after, stock_before_milli: c.stockBefore, method, user_id: userId, created_at: nowMillis(),
    });
  }
  return { ...posted, pending };
}

export const cancelOperation = cancelDocument;
export const receiveTransfer = confirmPending;

/** Documentos de un grupo (entradas, salidas —con las desagregaciones— o transferencias), los más recientes primero. */
export async function listDocuments(repo: Repo, kind: 'entries' | 'exits' | 'transfers' | 'all', limit = 100, from?: number, to?: number): Promise<Row[]> {
  const types = kind === 'entries' ? ENTRY_TYPES : kind === 'exits' ? [...EXIT_TYPES, 'UNBUNDLE'] : kind === 'transfers' ? ['TRANSFER'] : null;
  const params: unknown[] = [repo.businessId, limit];
  let where = 'business_id = $1';
  if (types) {
    params.push(types);
    where += ` AND type = ANY($${params.length})`;
  }
  if (from !== undefined) {
    params.push(from);
    where += ` AND created_at >= $${params.length}`;
  }
  if (to !== undefined) {
    params.push(to);
    where += ` AND created_at < $${params.length}`;
  }
  const docs = await repo.sql(`SELECT * FROM "document" WHERE ${where} ORDER BY created_at DESC LIMIT $2`, params);
  const out: Row[] = [];
  for (const { business_id: _b, sync_seq: _s, ...d } of docs) out.push({ ...d, displayNumber: await documentNumber(repo, d) });
  return out;
}

// ---------------------------------------------------------------- Proveedores

export async function listSuppliers(repo: Repo) {
  return repo.list('party', { kind: 'SUPPLIER', deleted_at: null }, 'lower(name)');
}

export async function addSupplier(repo: Repo, name: string, phone: string | null, notes: string | null, userId: string): Promise<Row> {
  const n = (name ?? '').trim();
  if (!n) throw new DomainError('Indica el nombre del proveedor');
  if ((await listSuppliers(repo)).some((s) => String(s['name']).toLowerCase() === n.toLowerCase())) throw new DomainError('Ese proveedor ya existe');
  const s = await repo.insert('party', { id: newId(), kind: 'SUPPLIER', name: n, phone: trimOrNull(phone), email: null, tax_id: null, notes: trimOrNull(notes), deleted_at: null });
  await repo.audit(userId, 'SUPPLIER_ADDED', 'party', s['id'], n);
  return s;
}

export async function updateSupplier(repo: Repo, id: string, name: string, phone: string | null, notes: string | null, userId: string): Promise<void> {
  const n = (name ?? '').trim();
  if (!n) throw new DomainError('Indica el nombre del proveedor');
  if ((await listSuppliers(repo)).some((s) => s['id'] !== id && String(s['name']).toLowerCase() === n.toLowerCase())) throw new DomainError('Ese proveedor ya existe');
  await repo.update('party', id, { name: n, phone: trimOrNull(phone), notes: trimOrNull(notes) });
  await repo.audit(userId, 'SUPPLIER_UPDATED', 'party', id, n);
}

export async function removeSupplier(repo: Repo, id: string, userId: string): Promise<void> {
  await repo.update('party', id, { deleted_at: nowMillis() });
  await repo.audit(userId, 'SUPPLIER_REMOVED', 'party', id, null);
}

// ---------------------------------------------------------------- Órdenes de compra

async function orderNumber(repo: Repo, o: Row): Promise<string> {
  const d = await repo.one('device', String(o['origin_device']));
  return formatNumber('OC', Number(o['number']), d ? Number(d['number']) : null);
}

export async function listOrders(repo: Repo, limit = 100) {
  const orders = await repo.sql(`SELECT * FROM "purchase_order" WHERE business_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT $2`, [repo.businessId, limit]);
  const out: Row[] = [];
  for (const { business_id: _b, sync_seq: _s, ...o } of orders) {
    const total = await repo.sql<{ t: number | null }>(`SELECT SUM(qty_milli * unit_cost_cents / 1000) AS t FROM "purchase_order_line" WHERE business_id = $1 AND order_id = $2`, [repo.businessId, o['id']]);
    out.push({ ...o, displayNumber: await orderNumber(repo, o), totalCents: Number(total[0]?.t ?? 0) });
  }
  return out;
}

export async function orderDetail(repo: Repo, id: string) {
  const o = await repo.one('purchase_order', id);
  if (!o) throw new DomainError('La orden no existe');
  const lines = await repo.sql(
    `SELECT l.*, p.name AS product_name, u.abbreviation AS unit_abbr FROM "purchase_order_line" l
     LEFT JOIN "product" p ON p.business_id = l.business_id AND p.id = l.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE l.business_id = $1 AND l.order_id = $2 ORDER BY l.line_no`, [repo.businessId, id]);
  const receptions = await repo.list('document', { purchase_order_id: id }, 'created_at');
  return { ...o, displayNumber: await orderNumber(repo, o), lines: lines.map(({ business_id: _b, sync_seq: _s, ...l }) => l), receptions };
}

export async function createOrder(repo: Repo, input: { supplierId?: string | null; locationId: string; expectedOn?: string | null; notes?: string | null; lines: { productId: string; qtyMilli: number; unitCostCents: number }[] }, userId: string): Promise<Row> {
  if (input.lines.length === 0) throw new DomainError('Añade al menos un producto');
  if (input.lines.some((l) => !(l.qtyMilli > 0))) throw new DomainError('Todas las cantidades deben ser mayores que cero');
  const now = nowMillis();
  const number = await nextNumber(repo, 'purchase_order', '', []);
  const o = await repo.insert('purchase_order', {
    id: newId(), number, supplier_id: input.supplierId ?? null, location_id: input.locationId, status: 'OPEN', expected_on: input.expectedOn ?? null,
    notes: trimOrNull(input.notes), user_id: userId, created_at: now, updated_at: now, deleted_at: null,
  });
  for (let i = 0; i < input.lines.length; i++) {
    const l = input.lines[i];
    await repo.insert('purchase_order_line', { id: newId(), order_id: o['id'], line_no: i + 1, product_id: l.productId, qty_milli: l.qtyMilli, unit_cost_cents: l.unitCostCents ?? 0, received_milli: 0 });
  }
  await repo.audit(userId, 'PURCHASE_ORDER_CREATED', 'purchase_order', o['id'], null);
  return { ...o, displayNumber: await orderNumber(repo, o) };
}

/** Recibe mercancía de una orden: una entrada (compra) al almacén con los costos de la orden. */
export async function receiveOrder(repo: Repo, orderId: string, received: Record<string, number>, userId: string) {
  const order = await repo.one('purchase_order', orderId);
  if (!order) throw new DomainError('La orden no existe');
  if (order['status'] === 'RECEIVED' || order['status'] === 'CANCELLED') throw new DomainError('Esta orden ya está cerrada');
  const lines = (await orderDetail(repo, orderId)).lines;
  const now = Object.entries(received).filter(([, q]) => q > 0);
  if (now.length === 0) throw new DomainError('Indica lo que llegó');
  for (const [lineId, qty] of now) {
    const l = lines.find((x) => x['id'] === lineId);
    if (!l) throw new DomainError('Línea desconocida');
    const pending = Number(l['qty_milli']) - Number(l['received_milli']);
    if (qty > pending) throw new DomainError(`De «${l['product_name']}» faltan por recibir ${pending / QTY_ONE} ${l['unit_abbr']}`);
  }
  const r = await postOperation(repo, {
    type: 'PURCHASE', toLocationId: order['location_id'], partyId: order['supplier_id'], purchaseOrderId: orderId,
    notes: `Recepción de la orden ${await orderNumber(repo, order)}`,
    lines: now.map(([lineId, qty]) => { const l = lines.find((x) => x['id'] === lineId)!; return { productId: String(l['product_id']), qtyMilli: qty, unitCostCents: Number(l['unit_cost_cents']) }; }),
  }, userId);
  for (const [lineId, qty] of now) {
    const l = lines.find((x) => x['id'] === lineId)!;
    await repo.update('purchase_order_line', lineId, { received_milli: Number(l['received_milli']) + qty });
  }
  const after = (await orderDetail(repo, orderId)).lines;
  const complete = after.every((l) => Number(l['received_milli']) >= Number(l['qty_milli']));
  await repo.update('purchase_order', orderId, { status: complete ? 'RECEIVED' : 'PARTIAL' });
  await repo.audit(userId, 'PURCHASE_ORDER_RECEIVED', 'purchase_order', orderId, r.number);
  return r;
}

export async function cancelOrder(repo: Repo, orderId: string, userId: string): Promise<void> {
  const order = await repo.one('purchase_order', orderId);
  if (!order) throw new DomainError('La orden no existe');
  if (order['status'] === 'RECEIVED' || order['status'] === 'CANCELLED') throw new DomainError('Esta orden ya está cerrada');
  await repo.update('purchase_order', orderId, { status: 'CANCELLED' });
  await repo.audit(userId, 'PURCHASE_ORDER_CANCELLED', 'purchase_order', orderId, null);
}

// ---------------------------------------------------------------- Desagregación

/** Desagrega cajas en una ubicación (DES-…): baja de cajas y alta de sueltos al costo repartido (UnbundleService.unbundle). */
export async function unbundle(repo: Repo, locationId: string, boxId: string, boxesMilli: number, userId: string, notes?: string | null): Promise<Posted> {
  const info = await unbundleInfo(repo, boxId);
  if (!info) throw new DomainError('Ese producto no se desagrega');
  if (boxesMilli <= 0 || boxesMilli % QTY_ONE !== 0) throw new DomainError('Indica cuántas cajas enteras se desagregan');
  if (!(await repo.one('location', locationId))) throw new DomainError('Elige dónde se desagrega');
  const box = (await repo.one('product', boxId))!;
  const looseQty = Math.trunc((boxesMilli * info.unitsMilli) / QTY_ONE);
  const looseCost = Math.trunc((Number(box['cost_cents']) * QTY_ONE) / info.unitsMilli);
  const loose = (await repo.one('product', info.looseId))!;
  const costBefore = Number(loose['cost_cents']);
  const stockBefore = Math.max(0, await repo.totalStock(info.looseId));
  const cost = await newCost(repo, info.looseId, looseQty, looseCost);
  const posted = await postDocument(repo, {
    type: 'UNBUNDLE', userId, toLocationId: locationId,
    lines: [
      { productId: boxId, qtyMilli: -boxesMilli, unitCostCents: Number(box['cost_cents']) },
      { productId: info.looseId, qtyMilli: looseQty, unitPriceCents: looseCost, unitCostCents: looseCost },
    ],
    notes: trimOrNull(notes) ?? `${boxesMilli / QTY_ONE} ${info.boxUnit} → ${looseQty / QTY_ONE} ${info.looseUnit}`,
  });
  await repo.update('product', info.looseId, { cost_cents: cost });
  await repo.insert('cost_change', {
    id: newId(), product_id: info.looseId, document_id: posted.documentId, qty_milli: looseQty, purchase_cost_cents: looseCost, cost_before_cents: costBefore,
    cost_after_cents: cost, stock_before_milli: stockBefore, method: (await repo.setting(SETTINGS.costing)) === 'LAST' ? 'LAST' : 'AVERAGE', user_id: userId, created_at: nowMillis(),
  });
  return posted;
}

/** Salida al área con algunas cajas desagregadas: SAL-… y, en la misma operación, DES-… en el destino. */
export async function issueUnbundled(repo: Repo, fromId: string, toId: string, lines: OperationLine[], unbundled: string[], userId: string, notes?: string | null) {
  const sal = await postOperation(repo, { type: 'ISSUE', lines, fromLocationId: fromId, toLocationId: toId, notes }, userId);
  const des: string[] = [];
  for (const l of lines.filter((x) => unbundled.includes(x.productId))) {
    des.push((await unbundle(repo, toId, l.productId, l.qtyMilli, userId, `Desagregado al recibir ${sal.number}`)).number);
  }
  return { documentId: sal.documentId, number: [sal.number, ...des].join(' y ') };
}

// ---------------------------------------------------------------- Pedidos de materias primas (elaboración)

async function requestNumber(repo: Repo, r: Row): Promise<string> {
  const d = await repo.one('device', String(r['origin_device']));
  return formatNumber('PED', Number(r['number']), d ? Number(d['number']) : null);
}

export async function listRequests(repo: Repo, locationId?: string) {
  const rows = await repo.sql(
    `SELECT * FROM "supply_request" WHERE business_id = $1 AND ($2::text IS NULL OR location_id = $2) ORDER BY (status = 'PENDING') DESC, created_at DESC LIMIT 200`,
    [repo.businessId, locationId ?? null]);
  const out: Row[] = [];
  for (const { business_id: _b, sync_seq: _s, ...r } of rows) {
    const lines = await repo.sql(
      `SELECT l.id, l.product_id, l.qty_milli, p.name AS product_name, u.abbreviation AS unit_abbr FROM "supply_request_line" l
       LEFT JOIN "product" p ON p.business_id = l.business_id AND p.id = l.product_id
       LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
       WHERE l.business_id = $1 AND l.request_id = $2 ORDER BY l.line_no`, [repo.businessId, r['id']]);
    out.push({ ...r, displayNumber: await requestNumber(repo, r), lines });
  }
  return out;
}

/** Atiende un pedido con una salida desde [fromLocationId] (SupplyRequestService.serve). */
export async function serveRequest(repo: Repo, requestId: string, fromLocationId: string, quantities: Record<string, number>, userId: string) {
  const r = await repo.one('supply_request', requestId);
  if (!r) throw new DomainError('El pedido no existe');
  if (r['status'] !== 'PENDING') throw new DomainError('Este pedido ya está cerrado');
  if (fromLocationId === r['location_id']) throw new DomainError('Elige el almacén desde el que se envía');
  const lines = await repo.list('supply_request_line', { request_id: requestId }, 'line_no');
  const sent = lines.map((l) => ({ productId: String(l['product_id']), qtyMilli: quantities[String(l['id'])] ?? Number(l['qty_milli']) })).filter((l) => l.qtyMilli > 0);
  if (sent.length === 0) throw new DomainError('Indica lo que se envía');
  const posted = await postOperation(repo, { type: 'ISSUE', lines: sent, fromLocationId, toLocationId: String(r['location_id']), notes: `Pedido ${await requestNumber(repo, r)}` }, userId);
  const now = nowMillis();
  await repo.update('supply_request', requestId, { status: 'SERVED', answered_by: userId, answered_at: now, answer: null, document_id: posted.documentId, updated_at: now });
  await repo.audit(userId, 'SUPPLY_SERVED', 'supply_request', requestId, posted.number);
  return posted;
}

export async function rejectRequest(repo: Repo, requestId: string, reason: string, userId: string): Promise<void> {
  const r = await repo.one('supply_request', requestId);
  if (!r) throw new DomainError('El pedido no existe');
  if (r['status'] !== 'PENDING') throw new DomainError('Este pedido ya está cerrado');
  if (!reason?.trim()) throw new DomainError('Indica el motivo');
  const now = nowMillis();
  await repo.update('supply_request', requestId, { status: 'REJECTED', answered_by: userId, answered_at: now, answer: reason.trim(), updated_at: now });
  await repo.audit(userId, 'SUPPLY_REJECTED', 'supply_request', requestId, reason.trim());
}

// ---------------------------------------------------------------- Conteo físico

export async function listCounts(repo: Repo, limit = 50) {
  return repo.sql(`SELECT * FROM "stock_count" WHERE business_id = $1 ORDER BY created_at DESC LIMIT $2`, [repo.businessId, limit]);
}

export async function countDetail(repo: Repo, countId: string) {
  const c = await repo.one('stock_count', countId);
  if (!c) throw new DomainError('El conteo no existe');
  const lines = await repo.sql(
    `SELECT l.id, l.product_id, l.system_milli, l.counted_milli, p.name AS product_name, p.cost_cents, u.abbreviation AS unit_abbr
     FROM "stock_count_line" l
     LEFT JOIN "product" p ON p.business_id = l.business_id AND p.id = l.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE l.business_id = $1 AND l.count_id = $2 ORDER BY lower(p.name)`, [repo.businessId, countId]);
  let shortage = 0; let surplus = 0; let diffs = 0;
  for (const l of lines) {
    if (l['counted_milli'] == null) continue;
    const delta = Number(l['counted_milli']) - Number(l['system_milli']);
    if (delta !== 0) diffs++;
    if (delta < 0) shortage += Math.trunc((-delta * Number(l['cost_cents'])) / QTY_ONE);
    else surplus += Math.trunc((delta * Number(l['cost_cents'])) / QTY_ONE);
  }
  return { ...c, lines, summary: { total: lines.length, counted: lines.filter((l) => l['counted_milli'] != null).length, differences: diffs, shortageCents: shortage, surplusCents: surplus } };
}

/** Abre un conteo (o devuelve el que ya está abierto en esa ubicación). */
export async function openCount(repo: Repo, locationId: string, notes: string | null, userId: string): Promise<string> {
  const open = (await repo.list('stock_count', { location_id: locationId, status: 'OPEN' }))[0];
  if (open) return String(open['id']);
  const now = nowMillis();
  const c = await repo.insert('stock_count', { id: newId(), location_id: locationId, status: 'OPEN', document_id: null, notes: trimOrNull(notes), user_id: userId, created_at: now, updated_at: now, closed_at: null });
  const stock = await repo.sql(
    `SELECT s.product_id, s.qty_milli FROM "stock" s JOIN "product" p ON p.business_id = s.business_id AND p.id = s.product_id
     WHERE s.business_id = $1 AND s.location_id = $2 AND p.deleted_at IS NULL AND p.active = 1`, [repo.businessId, locationId]);
  for (const s of stock) await repo.insert('stock_count_line', { id: newId(), count_id: c['id'], product_id: s['product_id'], system_milli: Number(s['qty_milli']), counted_milli: null });
  const loc = await repo.one('location', locationId);
  await repo.audit(userId, 'COUNT_OPENED', 'stock_count', c['id'], String(loc?.['name'] ?? ''));
  return String(c['id']);
}

export async function setCounted(repo: Repo, lineId: string, countedMilli: number | null): Promise<void> {
  if (countedMilli != null && countedMilli < 0) throw new DomainError('La cantidad contada no puede ser negativa');
  await repo.update('stock_count_line', lineId, { counted_milli: countedMilli });
}

/** Cierra el conteo: ajusta cada producto contado a lo contado (StockCountService.close). */
export async function closeCount(repo: Repo, countId: string, userId: string): Promise<string | null> {
  const count = await repo.one('stock_count', countId);
  if (!count) throw new DomainError('El conteo no existe');
  if (count['status'] !== 'OPEN') throw new DomainError('Este conteo ya está cerrado');
  const detail = await countDetail(repo, countId);
  const adjustments: LineInput[] = [];
  for (const l of detail.lines) {
    if (l['counted_milli'] == null) continue;
    const delta = Number(l['counted_milli']) - (await repo.stockOf(String(l['product_id']), String(count['location_id'])));
    if (delta !== 0) adjustments.push({ productId: String(l['product_id']), qtyMilli: delta, unitCostCents: Number(l['cost_cents']) });
  }
  let number: string | null = null;
  let documentId: string | null = null;
  if (adjustments.length) {
    // El conteo ajusta a lo contado aunque quede en negativo
    const neg = await repo.setting(SETTINGS.negativeStock);
    await repo.putSetting(SETTINGS.negativeStock, '1');
    try {
      const r = await postDocument(repo, { type: 'PHYSICAL_COUNT', userId, lines: adjustments, toLocationId: String(count['location_id']), notes: 'Conteo físico' });
      number = r.number;
      documentId = r.documentId;
    } finally {
      await repo.putSetting(SETTINGS.negativeStock, neg ?? '0');
    }
  }
  const now = nowMillis();
  await repo.update('stock_count', countId, { status: 'CLOSED', document_id: documentId, closed_at: now });
  await repo.audit(userId, 'COUNT_CLOSED', 'stock_count', countId, number ?? 'sin diferencias');
  return number;
}

export async function cancelCount(repo: Repo, countId: string, userId: string): Promise<void> {
  await repo.update('stock_count', countId, { status: 'CANCELLED' });
  await repo.audit(userId, 'COUNT_CANCELLED', 'stock_count', countId, null);
}
