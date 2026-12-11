import { DomainError, Repo, Row, newId, nowMillis } from '../data/db';
import { QTY_ONE, SETTINGS, trimOrNull } from './common';
import { postDocument } from './inventory';
import { newCost, postOperation } from './warehouse';

export interface RecipeInput {
  productId: string;
  yieldMilli: number;
  laborCents: number;
  energyCents: number;
  otherCents: number;
  marginBp: number;
  notes?: string | null;
  items: { productId: string; qtyMilli: number }[];
}

/** Ficha de costo con sus cálculos (RecipeSheet): costo del lote, costo unitario y precio sugerido. */
async function sheetOf(repo: Repo, r: Row) {
  const p = await repo.sql(`SELECT p.name, p.price_cents, u.abbreviation FROM "product" p LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id WHERE p.business_id = $1 AND p.id = $2`, [repo.businessId, r['product_id']]);
  const items = await repo.sql(
    `SELECT l.product_id, l.qty_milli, p.name, p.cost_cents, u.abbreviation AS unit FROM "recipe_line" l
     LEFT JOIN "product" p ON p.business_id = l.business_id AND p.id = l.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE l.business_id = $1 AND l.recipe_id = $2 AND l.deleted_at IS NULL ORDER BY lower(p.name)`, [repo.businessId, r['id']]);
  const lines = items.map((i) => ({ productId: i['product_id'], name: i['name'], unit: i['unit'], qtyMilli: Number(i['qty_milli']), unitCostCents: Number(i['cost_cents']), costCents: Math.trunc((Number(i['qty_milli']) * Number(i['cost_cents'])) / QTY_ONE) }));
  const materials = lines.reduce((t, l) => t + l.costCents, 0);
  const expenses = Number(r['labor_cents']) + Number(r['energy_cents']) + Number(r['other_cents']);
  const y = Number(r['yield_milli']);
  const unitCost = y <= 0 ? 0 : Math.floor(((materials + expenses) * QTY_ONE + Math.floor(y / 2)) / y);
  const price = Number(p[0]?.['price_cents'] ?? 0);
  return {
    id: r['id'], productId: r['product_id'], productName: p[0]?.['name'] ?? '', unit: p[0]?.['abbreviation'] ?? '', priceCents: price,
    yieldMilli: y, laborCents: Number(r['labor_cents']), energyCents: Number(r['energy_cents']), otherCents: Number(r['other_cents']),
    marginBp: Number(r['margin_bp']), notes: r['notes'], items: lines, materialsCents: materials, expensesCents: expenses,
    batchCostCents: materials + expenses, unitCostCents: unitCost,
    suggestedPriceCents: unitCost + Math.floor((unitCost * Number(r['margin_bp']) + 5_000) / 10_000),
    currentMarginBp: unitCost <= 0 ? null : Math.trunc(((price - unitCost) * 10_000) / unitCost),
  };
}

export async function listRecipes(repo: Repo) {
  const out = [];
  for (const r of await repo.list('recipe', { active: 1 })) out.push(await sheetOf(repo, r));
  return out.sort((a, b) => String(a.productName).toLowerCase().localeCompare(String(b.productName).toLowerCase()));
}

export async function recipe(repo: Repo, id: string) {
  const r = await repo.one('recipe', id);
  if (!r || Number(r['active']) !== 1) throw new DomainError('La ficha no existe');
  return sheetOf(repo, r);
}

/** Guarda la ficha (nueva o cambiada); las materias primas se reemplazan (ProductionService.save). */
export async function saveRecipe(repo: Repo, input: RecipeInput, userId: string, id?: string): Promise<string> {
  if (!(input.yieldMilli > 0)) throw new DomainError('Indica cuánto rinde un lote');
  if (input.items.length === 0) throw new DomainError('Añade al menos una materia prima');
  if (input.items.some((i) => i.productId === input.productId)) throw new DomainError('Un producto no puede ser materia prima de sí mismo');
  if (input.items.some((i) => !(i.qtyMilli > 0))) throw new DomainError('Todas las cantidades deben ser mayores que cero');
  if (new Set(input.items.map((i) => i.productId)).size !== input.items.length) throw new DomainError('Hay una materia prima repetida');
  const product = await repo.one('product', input.productId);
  if (!product) throw new DomainError('El producto no existe');
  const existing = id ? await repo.one('recipe', id) : (await repo.list('recipe', { product_id: input.productId, active: 1 }))[0];
  const now = nowMillis();
  let recipeId: string;
  const values = { yield_milli: input.yieldMilli, labor_cents: input.laborCents, energy_cents: input.energyCents, other_cents: input.otherCents, margin_bp: input.marginBp, notes: trimOrNull(input.notes) };
  if (!existing) {
    recipeId = String((await repo.insert('recipe', { id: newId(), product_id: input.productId, active: 1, ...values }))['id']);
  } else {
    recipeId = String(existing['id']);
    await repo.update('recipe', recipeId, { ...values, active: 1 });
    for (const l of await repo.list('recipe_line', { recipe_id: recipeId, deleted_at: null })) await repo.update('recipe_line', String(l['id']), { deleted_at: now });
  }
  for (const i of input.items) await repo.insert('recipe_line', { id: newId(), recipe_id: recipeId, product_id: i.productId, qty_milli: i.qtyMilli, deleted_at: null });
  await repo.audit(userId, existing ? 'RECIPE_UPDATED' : 'RECIPE_CREATED', 'recipe', recipeId, String(product['name']));
  return recipeId;
}

export async function removeRecipe(repo: Repo, id: string, userId: string): Promise<void> {
  await repo.update('recipe', id, { active: 0 });
  await repo.audit(userId, 'RECIPE_REMOVED', 'recipe', id, null);
}

export async function applyRecipePrice(repo: Repo, id: string, userId: string): Promise<void> {
  const s = await recipe(repo, id);
  const p = (await repo.one('product', String(s.productId)))!;
  await repo.update('product', String(s.productId), { price_cents: s.suggestedPriceCents });
  await repo.audit(userId, 'PRICE_FROM_RECIPE', 'product', String(s.productId), `${p['price_cents']} → ${s.suggestedPriceCents}`);
}

const planned = (lineMilli: number, qtyMilli: number, yieldMilli: number) => Math.floor((lineMilli * qtyMilli + Math.floor(yieldMilli / 2)) / yieldMilli);

/** Lo que pide la ficha para producir [qtyMilli] y lo que hay en el área. */
export async function needs(repo: Repo, recipeId: string, qtyMilli: number, locationId: string) {
  const s = await recipe(repo, recipeId);
  const out = [];
  for (const i of s.items) {
    const p = planned(i.qtyMilli, qtyMilli, s.yieldMilli);
    const available = await repo.stockOf(String(i.productId), locationId);
    out.push({ productId: i.productId, name: i.name, unit: i.unit, plannedMilli: p, availableMilli: available, unitCostCents: i.unitCostCents, enough: available >= p });
  }
  return out;
}

/** Registra una producción (PRO-…) en un área de elaboración, con el costo real (ProductionService.produce). */
export async function produce(repo: Repo, recipeId: string, locationId: string, qtyMilli: number, consumed: Record<string, number>, userId: string, notes?: string | null) {
  const s = await recipe(repo, recipeId);
  if (!(qtyMilli > 0)) throw new DomainError('Indica cuánto se produjo');
  const loc = await repo.one('location', locationId);
  if (!loc || loc['deleted_at'] != null) throw new DomainError('Elige el área de elaboración');
  if (loc['kind'] !== 'PRODUCTION') throw new DomainError('La producción se registra en un área de elaboración');
  const n = await needs(repo, recipeId, qtyMilli, locationId);
  const used = new Map(n.map((x) => [String(x.productId), consumed[String(x.productId)] ?? x.plannedMilli]));
  if ([...used.values()].some((v) => v < 0)) throw new DomainError('Las cantidades consumidas no pueden ser negativas');
  const materials = n.reduce((t, x) => t + Math.trunc((used.get(String(x.productId))! * x.unitCostCents) / QTY_ONE), 0);
  const expenses = Math.floor((s.expensesCents * qtyMilli + Math.floor(s.yieldMilli / 2)) / s.yieldMilli);
  const unitCost = Math.floor(((materials + expenses) * QTY_ONE + Math.floor(qtyMilli / 2)) / qtyMilli);
  const product = (await repo.one('product', String(s.productId)))!;
  const costBefore = Number(product['cost_cents']);
  const stockBefore = Math.max(0, await repo.totalStock(String(s.productId)));
  const cost = await newCost(repo, String(s.productId), qtyMilli, unitCost);
  const plannedOf = new Map(n.map((x) => [String(x.productId), x.plannedMilli]));
  const lines = [
    ...n.filter((x) => used.get(String(x.productId))! > 0).map((x) => ({ productId: String(x.productId), qtyMilli: -used.get(String(x.productId))!, unitCostCents: x.unitCostCents, plannedQtyMilli: plannedOf.get(String(x.productId)) ?? null })),
    { productId: String(s.productId), qtyMilli, unitPriceCents: unitCost, unitCostCents: unitCost, plannedQtyMilli: qtyMilli },
  ];
  let posted;
  try {
    posted = await postDocument(repo, { type: 'PRODUCTION', userId, lines, toLocationId: locationId, notes: trimOrNull(notes) ?? `Ficha: ${s.productName}` });
  } catch (e) {
    if (e instanceof DomainError && e.message.startsWith('No hay suficiente')) throw new DomainError(`${e.message}. Envíala primero desde el almacén.`);
    throw e;
  }
  await repo.update('product', String(s.productId), { cost_cents: cost });
  await repo.insert('cost_change', {
    id: newId(), product_id: s.productId, document_id: posted.documentId, qty_milli: qtyMilli, purchase_cost_cents: unitCost, cost_before_cents: costBefore,
    cost_after_cents: cost, stock_before_milli: stockBefore, method: (await repo.setting(SETTINGS.costing)) === 'LAST' ? 'LAST' : 'AVERAGE', user_id: userId, created_at: nowMillis(),
  });
  return posted;
}

/** Envía lo elaborado de un área de elaboración a un área de venta (una salida SAL-…). */
export async function sendToSale(repo: Repo, fromId: string, toId: string, lines: { productId: string; qtyMilli: number }[], userId: string, notes?: string | null) {
  const from = await repo.one('location', fromId);
  if (!from || from['kind'] !== 'PRODUCTION') throw new DomainError('Se envía desde un área de elaboración');
  const to = await repo.one('location', toId);
  if (!to || to['kind'] !== 'SALES_AREA') throw new DomainError('Se envía a un área de venta');
  const sent = lines.filter((l) => l.qtyMilli > 0);
  if (sent.length === 0) throw new DomainError('Indica qué se envía');
  return postOperation(repo, { type: 'ISSUE', lines: sent, fromLocationId: fromId, toLocationId: toId, notes }, userId);
}

async function productionLines(repo: Repo, from: number, to: number) {
  return repo.sql(
    `SELECT dl.document_id, dl.product_id, dl.qty_milli, dl.unit_cost_cents, dl.planned_qty_milli, d.created_at, d.location_to_id, d.user_id, d.status,
            p.name AS product_name, u.abbreviation AS unit_abbr
     FROM "document_line" dl JOIN "document" d ON d.business_id = dl.business_id AND d.id = dl.document_id
     LEFT JOIN "product" p ON p.business_id = dl.business_id AND p.id = dl.product_id
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     WHERE dl.business_id = $1 AND d.type = 'PRODUCTION' AND d.created_at >= $2 AND d.created_at < $3 ORDER BY d.created_at DESC, dl.line_no`,
    [repo.businessId, from, to]);
}

/** Lo producido y lo consumido (según ficha y real) en un período (ProductionService.report). */
export async function productionReport(repo: Repo, from: number, to: number) {
  const lines = (await productionLines(repo, from, to)).filter((l) => l['status'] === 'CONFIRMED');
  const group = (f: (l: Row) => boolean) => {
    const m = new Map<string, Row[]>();
    for (const l of lines.filter(f)) m.set(l['product_id'], [...(m.get(l['product_id']) ?? []), l]);
    return [...m.entries()];
  };
  const produced = group((l) => Number(l['qty_milli']) > 0).map(([id, l]) => {
    const qty = l.reduce((t, x) => t + Number(x['qty_milli']), 0);
    const cost = l.reduce((t, x) => t + Math.trunc((Number(x['qty_milli']) * Number(x['unit_cost_cents'])) / QTY_ONE), 0);
    return { productId: id, name: l[0]['product_name'], unit: l[0]['unit_abbr'], qtyMilli: qty, costCents: cost, batches: new Set(l.map((x) => x['document_id'])).size, unitCostCents: qty ? Math.trunc((cost * QTY_ONE) / qty) : 0 };
  }).sort((a, b) => b.costCents - a.costCents);
  const consumption = group((l) => Number(l['qty_milli']) < 0).map(([id, l]) => {
    const plannedMilli = l.reduce((t, x) => t + Number(x['planned_qty_milli'] ?? -Number(x['qty_milli'])), 0);
    const actual = l.reduce((t, x) => t - Number(x['qty_milli']), 0);
    const cost = l.reduce((t, x) => t + Math.trunc((-Number(x['qty_milli']) * Number(x['unit_cost_cents'])) / QTY_ONE), 0);
    return { productId: id, name: l[0]['product_name'], unit: l[0]['unit_abbr'], plannedMilli, actualMilli: actual, actualCostCents: cost, differenceMilli: actual - plannedMilli, differenceCostCents: actual === 0 ? 0 : Math.trunc((cost * (actual - plannedMilli)) / actual) };
  }).sort((a, b) => Math.abs(b.differenceCostCents) - Math.abs(a.differenceCostCents));
  const docs = new Map<string, Row>();
  for (const l of (await productionLines(repo, from, to)).filter((x) => Number(x['qty_milli']) > 0)) if (!docs.has(l['document_id'])) docs.set(l['document_id'], l);
  return {
    productions: [...docs.values()].map((l) => ({ documentId: l['document_id'], at: l['created_at'], locationId: l['location_to_id'], userId: l['user_id'], productName: l['product_name'], unit: l['unit_abbr'], qtyMilli: l['qty_milli'], unitCostCents: l['unit_cost_cents'], cancelled: l['status'] === 'CANCELLED' })),
    produced, consumption,
    producedCostCents: produced.reduce((t, p) => t + p.costCents, 0), differenceCostCents: consumption.reduce((t, c) => t + c.differenceCostCents, 0),
  };
}
