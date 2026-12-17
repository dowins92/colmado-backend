/**
 * Prueba de las reglas de Colmado en la nube contra PostgreSQL de verdad. Necesita una base con la
 * migración aplicada en TEST_DATABASE_URL (p. ej. colmado_nube_prueba); si no está, se salta.
 * Cada ejecución usa un negocio nuevo, así que no estorba a los datos que ya haya.
 */
import { Pool } from 'pg';
import { Repo, newId } from '../data/db';
import { CloudHub, changesetFromJson, changesetToJson } from '../sync/cloud-hub';
import { RepoSyncStore } from '../sync/repo-sync-store';
import * as admin from './admin';
import * as catalog from './catalog';
import { cancelDocument, confirmPending } from './inventory';
import * as production from './production';
import * as reports from './reports';
import * as sales from './sales';
import * as staff from './staff';
import * as wh from './warehouse';

const url = process.env.TEST_DATABASE_URL;
const maybe = url ? describe : describe.skip;
const U = 1000;

maybe('reglas de Colmado en la nube', () => {
  const pool = new Pool({ connectionString: url });
  const business = 'prueba-' + newId();
  const ids = { central: newId(), area: newId(), kitchen: newId(), unit: newId(), kg: newId(), admin: newId() };
  let rice = '';
  let oil = '';

  /** Cada paso en su transacción, como en la API (si falla, no queda nada a medias). */
  async function tx<T>(fn: (repo: Repo) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await fn(new Repo(client, business));
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  beforeAll(async () => {
    // El negocio como llega del móvil de la dueña: moneda, ubicaciones, unidades y la administradora
    await tx(async (repo) => {
      await new CloudHub(business, 'CLM-NUBE', new RepoSyncStore(repo)).registerDevice('CLM-MOVIL-1', 'Móvil de la dueña');
      await repo.insert('currency', { code: 'CUP', name: 'Peso cubano', symbol: '$', is_base: 1, active: 1 });
      await repo.insert('location', { id: ids.central, name: 'Almacén central', kind: 'CENTRAL' });
      await repo.insert('location', { id: ids.area, name: 'Mostrador', kind: 'SALES_AREA' });
      await repo.insert('location', { id: ids.kitchen, name: 'Cocina', kind: 'PRODUCTION' });
      await repo.insert('unit', { id: ids.unit, name: 'Unidad', abbreviation: 'und.', allows_decimals: 0 });
      await repo.insert('unit', { id: ids.kg, name: 'Kilogramo', abbreviation: 'kg', allows_decimals: 1 });
      const salt = admin.PinHasher.newSalt();
      await repo.insert('app_user', { id: ids.admin, name: 'Dueña', role: 'ADMIN', pin_hash: admin.PinHasher.hash('1234', salt), pin_salt: salt });
      await repo.putSetting('transfer_surcharge_bp', '1000');
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  it('crea productos sin existencias y no repite códigos de barras', async () => {
    await tx(async (repo) => {
      rice = String((await catalog.createProduct(repo, { name: 'Arroz 1 kg', unitId: ids.unit, barcode: '7501', costCents: 0, priceCents: 0, minStockMilli: 5 * U }, ids.admin))['id']);
      oil = String((await catalog.createProduct(repo, { name: 'Aceite 1 L', unitId: ids.unit, costCents: 0, priceCents: 0, minStockMilli: 0 }, ids.admin))['id']);
    });
    await expect(tx((repo) => catalog.createProduct(repo, { name: 'Otro', unitId: ids.unit, barcode: '7501', costCents: 0, priceCents: 0, minStockMilli: 0 }, ids.admin))).rejects.toThrow('ya lo tiene');
    const list = await tx((repo) => catalog.listProducts(repo));
    expect(list.map((p) => p['name']).sort()).toEqual(['Aceite 1 L', 'Arroz 1 kg']);
    expect(list.every((p) => !p['has_entered'])).toBe(true);
  });

  it('las entradas suman existencias y calculan el costo promedio', async () => {
    const first = await tx((repo) => wh.postOperation(repo, { type: 'PURCHASE', toLocationId: ids.central, lines: [{ productId: rice, qtyMilli: 10 * U, unitCostCents: 10000 }, { productId: oil, qtyMilli: 10 * U, unitCostCents: 30000 }] }, ids.admin));
    expect(first.number).toMatch(/^COM-\d{2}-0001$/);
    await tx((repo) => wh.postOperation(repo, { type: 'PURCHASE', toLocationId: ids.central, lines: [{ productId: rice, qtyMilli: 10 * U, unitCostCents: 14000 }] }, ids.admin));
    await tx(async (repo) => {
      expect(await repo.stockOf(rice, ids.central)).toBe(20 * U);
      expect(Number((await repo.one('product', rice))!['cost_cents'])).toBe(12000);
      const history = await catalog.costHistory(repo, rice);
      expect(history).toHaveLength(2);
      expect(history[0]['costBeforeCents']).toBe(10000);
      expect(history[0]['costAfterCents']).toBe(12000);
    });
  });

  it('una entrada en divisas pasa el costo a moneda base con la tasa', async () => {
    await tx(async (repo) => {
      await admin.addCurrency(repo, 'USD', 'Dólar', 'US$', ids.admin);
      await admin.setRate(repo, 'USD', 300 * 1_000_000, ids.admin);
      expect(await admin.currentRate(repo, 'USD')).toBe(300_000_000);
    });
    await tx((repo) => wh.postOperation(repo, { type: 'PURCHASE', toLocationId: ids.central, currencyCode: 'USD', rateMicro: 300_000_000, lines: [{ productId: oil, qtyMilli: 10 * U, unitCostCents: 100 }] }, ids.admin));
    await tx(async (repo) => expect(Number((await repo.one('product', oil))!['cost_cents'])).toBe(30000));
  });

  it('no deja sacar más de lo que hay', async () => {
    await expect(tx((repo) => wh.postOperation(repo, { type: 'ISSUE', fromLocationId: ids.central, toLocationId: ids.area, lines: [{ productId: rice, qtyMilli: 99 * U }] }, ids.admin)))
      .rejects.toThrow('No hay suficiente «Arroz 1 kg» en Almacén central');
    await tx(async (repo) => expect(await repo.stockOf(rice, ids.central)).toBe(20 * U));
  });

  it('salida al mostrador, caja y ventas en efectivo, transferencia con recargo y fiado', async () => {
    await tx((repo) => wh.postOperation(repo, { type: 'ISSUE', fromLocationId: ids.central, toLocationId: ids.area, lines: [{ productId: rice, qtyMilli: 10 * U }, { productId: oil, qtyMilli: 5 * U }] }, ids.admin));
    await tx(async (repo) => {
      await catalog.setPrice(repo, rice, 20000, ids.admin);
      await catalog.setPrice(repo, oil, 50000, ids.admin);
    });
    await expect(tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: rice, qtyMilli: U }], method: 'CASH' }, ids.admin))).rejects.toThrow('caja');
    const session = await tx((repo) => sales.openCash(repo, ids.area, 50000, ids.admin));
    const cash = await tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: rice, qtyMilli: 2 * U }], method: 'CASH', cashCents: 50000 }, ids.admin));
    expect(cash.totalCents).toBe(40000);
    expect(cash.changeCents).toBe(10000);
    const transfer = await tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: oil, qtyMilli: U }], method: 'TRANSFER', transferCode: 'kk123456', payerPhone: '53 5123 4567' }, ids.admin));
    expect(transfer.surchargeCents).toBe(5000);
    expect(transfer.totalCents).toBe(55000);
    await expect(tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: oil, qtyMilli: U }], method: 'TRANSFER', transferCode: 'KK123456', payerPhone: '51234567' }, ids.admin))).rejects.toThrow('ya se cobró');
    const customer = await tx((repo) => sales.addCustomer(repo, 'Juana', null, null, ids.admin));
    await expect(tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: rice, qtyMilli: U }], method: 'CREDIT' }, ids.admin))).rejects.toThrow('elige el cliente');
    const credit = await tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: rice, qtyMilli: 3 * U }], method: 'CREDIT', customerId: String(customer['id']) }, ids.admin));
    expect(credit.number).toMatch(/^VEN-\d{2}-0003$/);
    await tx(async (repo) => {
      expect(await repo.stockOf(rice, ids.area)).toBe(5 * U);
      expect((await sales.balance(repo, String(customer['id']))).debtCents).toBe(60000);
      const payment = await sales.payDebt(repo, String(customer['id']), { amountCents: 20000, method: 'CASH', locationId: ids.area }, ids.admin);
      expect(payment['cash_session_id']).toBe(session['id']);
      await expect(sales.payDebt(repo, String(customer['id']), { amountCents: 999999, method: 'CASH' }, ids.admin)).rejects.toThrow('solo debe');
    });
    // Devolución de 1 arroz fiado: rebaja la deuda, no sale efectivo
    await tx((repo) => sales.registerReturn(repo, credit.documentId, [{ productId: rice, qtyMilli: U }], 'El cliente se equivocó', null, ids.admin));
    await tx(async (repo) => {
      expect((await sales.balance(repo, String(customer['id']))).debtCents).toBe(20000);
      expect(await repo.stockOf(rice, ids.area)).toBe(6 * U);
      const s = await sales.cashSummary(repo, String(session['id']));
      expect(s.cashSalesCents).toBe(40000);
      expect(s.transferCents).toBe(55000);
      expect(s.creditCents).toBe(60000);
      expect(s.cashAbonosCents).toBe(20000);
      expect(s.creditRefundsCents).toBe(20000);
      expect(s.expectedCents).toBe(50000 + 40000 + 20000);
      expect(s.transfers).toHaveLength(1);
      expect(s.transfers[0]['code']).toBe('KK123456');
      expect(s.transfers[0]['phone']).toBe('51234567');
    });
    // Anular la venta en efectivo devuelve las existencias al área
    await tx((repo) => sales.cancelSale(repo, cash.documentId, ids.admin, 'Error al cobrar'));
    await tx(async (repo) => {
      expect(await repo.stockOf(rice, ids.area)).toBe(8 * U);
      const s = await sales.cashSummary(repo, String(session['id']));
      expect(s.expectedCents).toBe(50000 + 20000);
      const closed = await sales.closeCash(repo, String(session['id']), 69000, 'faltan 10', ids.admin);
      expect(closed.differenceCents).toBe(-1000);
      expect(closed.open).toBe(false);
      const ipv = await reports.ipv(repo, String(session['id']));
      const riceRow = ipv.rows.find((r) => r['productId'] === rice)!;
      expect(riceRow['openingMilli']).toBe(10 * U);
      expect(riceRow['salesMilli']).toBe(2 * U);
      expect(riceRow['finalMilli']).toBe(8 * U);
    });
  });

  it('transferencia pendiente de confirmar y su recepción', async () => {
    const other = newId();
    await tx(async (repo) => {
      await repo.insert('location', { id: other, name: 'Almacén 2', kind: 'WAREHOUSE' });
      await catalog.updateSettings(repo, { transferRequiresConfirmation: true }, ids.admin);
    });
    const t = await tx((repo) => wh.postOperation(repo, { type: 'TRANSFER', fromLocationId: ids.central, toLocationId: other, lines: [{ productId: oil, qtyMilli: 2 * U }] }, ids.admin));
    expect(t.pending).toBe(true);
    await tx(async (repo) => expect(await repo.stockOf(oil, other)).toBe(0));
    await tx((repo) => confirmPending(repo, t.documentId, ids.admin));
    await tx(async (repo) => {
      expect(await repo.stockOf(oil, other)).toBe(2 * U);
      await expect(admin.removeLocation(repo, other, ids.admin)).rejects.toThrow('Todavía hay mercancía');
    });
  });

  it('conteo físico ajusta a lo contado', async () => {
    const countId = await tx((repo) => wh.openCount(repo, ids.central, null, ids.admin));
    await tx(async (repo) => {
      const d = await wh.countDetail(repo, countId);
      const line = d.lines.find((l) => l['product_id'] === rice)!;
      await wh.setCounted(repo, String(line['id']), 9 * U);
    });
    const adj = await tx((repo) => wh.closeCount(repo, countId, ids.admin));
    expect(adj).toMatch(/^CFI-/);
    await tx(async (repo) => expect(await repo.stockOf(rice, ids.central)).toBe(9 * U));
  });

  it('desagrega una caja en sueltos con el costo repartido', async () => {
    const box = await tx((repo) => catalog.createProduct(repo, { name: 'Refresco (caja 24)', unitId: ids.unit, costCents: 0, priceCents: 0, minStockMilli: 0 }, ids.admin));
    await tx((repo) => wh.postOperation(repo, { type: 'PURCHASE', toLocationId: ids.central, lines: [{ productId: String(box['id']), qtyMilli: 2 * U, unitCostCents: 240000 }] }, ids.admin));
    const loose = await tx((repo) => catalog.enableUnbundle(repo, String(box['id']), 24 * U, ids.admin));
    const r = await tx((repo) => wh.issueUnbundled(repo, ids.central, ids.area, [{ productId: String(box['id']), qtyMilli: U }], [String(box['id'])], ids.admin));
    expect(r.number).toMatch(/^SAL-.* y DES-/);
    await tx(async (repo) => {
      expect(await repo.stockOf(loose, ids.area)).toBe(24 * U);
      expect(await repo.stockOf(String(box['id']), ids.area)).toBe(0);
      expect(Number((await repo.one('product', loose))!['cost_cents'])).toBe(10000);
    });
  });

  it('produce con la ficha de costo en la cocina', async () => {
    const dish = await tx((repo) => catalog.createProduct(repo, { name: 'Arroz con aceite', unitId: ids.unit, costCents: 0, priceCents: 0, minStockMilli: 0 }, ids.admin));
    await tx((repo) => wh.postOperation(repo, { type: 'ISSUE', fromLocationId: ids.central, toLocationId: ids.kitchen, lines: [{ productId: rice, qtyMilli: 4 * U }, { productId: oil, qtyMilli: U }] }, ids.admin));
    const recipeId = await tx((repo) => production.saveRecipe(repo, { productId: String(dish['id']), yieldMilli: 10 * U, laborCents: 10000, energyCents: 0, otherCents: 0, marginBp: 5000, items: [{ productId: rice, qtyMilli: 2 * U }, { productId: oil, qtyMilli: 500 }] }, ids.admin));
    const sheet = await tx((repo) => production.recipe(repo, recipeId));
    expect(sheet.batchCostCents).toBe(2 * 12000 + 15000 + 10000);
    expect(sheet.unitCostCents).toBe(4900);
    const posted = await tx((repo) => production.produce(repo, recipeId, ids.kitchen, 20 * U, {}, ids.admin));
    expect(posted.number).toMatch(/^PRO-/);
    await tx(async (repo) => {
      expect(await repo.stockOf(rice, ids.kitchen)).toBe(0);
      expect(await repo.stockOf(String(dish['id']), ids.kitchen)).toBe(20 * U);
      expect(Number((await repo.one('product', String(dish['id'])))!['cost_cents'])).toBe(4900);
    });
    await expect(tx((repo) => production.produce(repo, recipeId, ids.kitchen, 10 * U, {}, ids.admin))).rejects.toThrow('Envíala primero desde el almacén');
  });

  it('anular una entrada ya vendida no deja existencias negativas', async () => {
    const entry = await tx((repo) => wh.postOperation(repo, { type: 'RECEIPT', toLocationId: ids.central, lines: [{ productId: oil, qtyMilli: U, unitCostCents: 30000 }] }, ids.admin));
    await expect(tx((repo) => wh.postOperation(repo, { type: 'SHRINKAGE', fromLocationId: ids.central, lines: [{ productId: oil, qtyMilli: U }] }, ids.admin))).rejects.toThrow('motivo');
    await tx(async (repo) => {
      const stock = await repo.stockOf(oil, ids.central);
      const r = await catalog.addReason(repo, 'Dañado', 'OUT', ids.admin);
      await wh.postOperation(repo, { type: 'SHRINKAGE', fromLocationId: ids.central, reasonId: String(r['id']), lines: [{ productId: oil, qtyMilli: stock }] }, ids.admin);
    });
    await expect(tx((repo) => cancelDocument(repo, entry.documentId, ids.admin, 'error'))).rejects.toThrow('ya salió mercancía');
  });

  it('usuarios con PIN compatible con las apps, permisos y áreas', async () => {
    await tx(async (repo) => {
      const u = await admin.createUser(repo, { name: 'Pedro', pin: '4321', role: 'SELLER', permissions: ['RETURNS', 'INVENTADO'], locationIds: [ids.area] }, ids.admin);
      const row = (await repo.one('app_user', String(u['id'])))!;
      expect(row['pin_hash']).toBe(admin.PinHasher.hash('4321', String(row['pin_salt'])));
      expect(await repo.userChildren(String(u['id']))).toEqual({ _permissions: ['RETURNS'], _locations: [ids.area] });
      await expect(admin.createUser(repo, { name: 'X', pin: '12', role: 'SELLER' }, ids.admin)).rejects.toThrow('PIN');
    });
  });

  it('lo hecho en la nube les llega a los móviles por la sincronización', async () => {
    const changes = await tx(async (repo) => new CloudHub(business, 'CLM-NUBE', new RepoSyncStore(repo)).exportChanges(0)).then((p) => p.changeset);
    const json = changesetToJson(changes);
    const back = changesetFromJson(json);
    expect(back.tables['document'].length).toBeGreaterThan(5);
    expect(back.tables['inventory_movement'].every((m) => typeof m['qty_delta_milli'] === 'number')).toBe(true);
    const user = back.tables['app_user'].find((u) => u['name'] === 'Pedro')!;
    expect(user['_permissions']).toEqual(['RETURNS']);
    // Las existencias no viajan: cada equipo las saca de los movimientos
    expect(back.tables['stock']).toBeUndefined();
    // Un equipo que recibe todo esto en otra base calcula las mismas existencias
    const other = 'copia-' + newId();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const repo = new Repo(client, other);
      await new CloudHub(other, 'CLM-NUBE', new RepoSyncStore(repo)).apply({ ...back, business: other });
      expect(await repo.stockOf(rice, ids.area)).toBe(await tx((r) => r.stockOf(rice, ids.area)));
      expect(await repo.stockOf(oil, ids.central)).toBe(0);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('reportes del período, alertas y panel', async () => {
    await tx(async (repo) => {
      const p = await reports.period(repo, 0, Date.now() + 1000);
      // Importe de las líneas (sin el recargo por transferencia, que no es venta de mercancía)
      expect(p.salesCents).toBe(50000 + 60000);
      expect(p.returnsCents).toBe(20000);
      const a = await reports.alerts(repo, '2026-12-11');
      expect(a.stock.some((s) => s['product_id'] === rice)).toBe(true);
      const d = await reports.dashboard(repo, 0, Date.now() + 1000, '2026-12-11');
      expect(d.customersDebtCents).toBe(20000);
      const k = await reports.kardex(repo, rice, ids.central);
      expect(k[0]['balanceMilli']).toBe(5 * U);
      expect((await reports.auditLog(repo, { action: 'CASH_CLOSED' })).length).toBe(1);
    });
  });

  it('personal y nómina: responsabilidad material, anticipo de la caja y nómina por turno + porciento', async () => {
    const seller = await tx(async (repo) => {
      const u = await admin.createUser(repo, { name: 'Luisa', pin: '5678', role: 'SELLER', locationIds: [ids.area] }, ids.admin);
      await staff.saveProfile(repo, String(u['id']), { fullName: 'Luisa Pérez', monthlyCents: 0, perShiftCents: 50_000, perHourCents: 0, commissionBp: 300, commissionBase: 'SHIFT_SALES', active: true }, ids.admin);
      await staff.setDeductions(repo, [{ name: 'Seguridad social', bp: 500 }], ids.admin);
      return String(u['id']);
    });
    const from = Date.now() - 3_600_000;
    const session = await tx((repo) => sales.openCash(repo, ids.area, 100_000, seller));
    await tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: rice, qtyMilli: 2 * U }], method: 'CASH', cashCents: 40_000 }, seller));
    // Venta por transferencia sin código ni teléfono: ahora son opcionales
    await tx((repo) => sales.sell(repo, { locationId: ids.area, lines: [{ productId: rice, qtyMilli: U }], method: 'TRANSFER' }, seller));
    // Anticipo pagado con el efectivo de la caja: sale del arqueo; no se puede dar más de lo que hay
    await expect(tx((repo) => staff.addAdvance(repo, seller, 999_999_00, 'CASH', ids.area, null, ids.admin))).rejects.toThrow('no alcanza');
    await tx((repo) => staff.addAdvance(repo, seller, 10_000, 'CASH', ids.area, 'adelanto', ids.admin));
    const expected = await tx(async (repo) => {
      const s = await sales.cashSummary(repo, String(session['id']));
      expect(s.advancesCents).toBe(10_000);
      return s.expectedCents;
    });
    expect(expected).toBe(100_000 + 40_000 - 10_000);
    // Faltante de 5 000 al cerrar: responsabilidad material a quien trabajó en el turno
    const closed = await tx((repo) => staff.closeWithResponsibility(repo, String(session['id']), expected - 5_000, null, null, ids.admin));
    expect(closed.open).toBe(false);
    expect(closed.charges).toHaveLength(1);
    expect(Number(closed.charges[0]['amount_cents'])).toBe(5_000);
    expect(closed.charges[0]['user_id']).toBe(seller);
    // Nómina: 1 turno × 500 + 3 % de lo vendido en el turno (400 + 200 sin recargo) − 5 % − anticipo − faltante
    const draft = await tx(async (repo) => staff.payrollDetail(repo, await staff.createDraft(repo, from, Date.now() + 3_600_000, ids.admin)));
    const line = draft.lines.find((l: Record<string, unknown>) => l['user_id'] === seller)!;
    expect(Number(line['shifts'])).toBe(1);
    expect(Number(line['sales_cents'])).toBe(60_000);
    expect(Number(line['shift_pay_cents'])).toBe(50_000);
    expect(Number(line['commission_cents'])).toBe(1_800);
    expect(Number(line['gross_cents'])).toBe(51_800);
    expect(Number(line['legal_cents'])).toBe(2_590);
    expect(Number(line['advances_cents'])).toBe(10_000);
    expect(Number(line['charges_cents'])).toBe(5_000);
    expect(Number(line['net_cents'])).toBe(51_800 - 2_590 - 10_000 - 5_000);
    await tx((repo) => staff.approve(repo, String(draft['id']), ids.admin));
    await tx(async (repo) => {
      expect((await staff.charges(repo, { userId: seller, onlyPending: true }))).toHaveLength(0);
      expect((await staff.advances(repo, { userId: seller }))[0]['status']).toBe('DEDUCTED');
      expect((await staff.payrollDetail(repo, String(draft['id'])))['status']).toBe('APPROVED');
      const shift = await sales.salesOfShift(repo, String(session['id']));
      expect(shift.sales).toHaveLength(2);
    });
  });
});
