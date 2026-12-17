import { DomainError, Repo, Row, newId, nowMillis } from '../data/db';
import { QTY_ONE, formatNumber, moneyText, putSetting, trimOrNull } from './common';
import { cashSummary, closeCash, openCashAt } from './sales';

/**
 * Personal y nómina (StaffService en las apps): fichas con la forma de pago de cada negocio,
 * asistencia, responsabilidad material (faltantes que se descuentan del salario), anticipos y nóminas.
 *
 * Nómina de una persona = fijo mensual (prorrateado) + pago por turno × turnos + pago por hora × horas
 * + porciento de ventas + bonificación − descuentos legales − anticipos − faltantes. Lo pendiente que
 * no cabe en el neto queda para la siguiente.
 */

export const KEY_DEDUCTIONS = 'payroll_deductions';
export const KEY_PERIOD = 'payroll_period';
export const PERIODS = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'];
const HOUR = 3_600_000;
const DAY = 86_400_000;

export interface PayDeduction {
  name: string;
  bp: number;
}

export interface StaffInput {
  fullName?: string | null;
  idCard?: string | null;
  phone?: string | null;
  jobTitle?: string | null;
  hiredOn?: string | null;
  leftOn?: string | null;
  payAccount?: string | null;
  monthlyCents: number;
  perShiftCents: number;
  perHourCents: number;
  commissionBp: number;
  /** SHIFT_SALES: de lo vendido en sus turnos; OWN_SALES: de lo que vendió él. */
  commissionBase: 'SHIFT_SALES' | 'OWN_SALES';
  active: boolean;
  notes?: string | null;
}

const percentText = (bp: number) => {
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return `${Math.trunc(bp / 100)}${frac ? ',' + frac : ''} %`;
};

// ------------------------------------------------------------------ Ajustes

export async function deductions(repo: Repo): Promise<PayDeduction[]> {
  return ((await repo.setting(KEY_DEDUCTIONS)) ?? '').split('\n').flatMap((line) => {
    const i = line.lastIndexOf('=');
    const bp = Number(line.slice(i + 1));
    return i > 0 && Number.isFinite(bp) ? [{ name: line.slice(0, i).trim(), bp }] : [];
  });
}

export async function setDeductions(repo: Repo, list: PayDeduction[], userId: string): Promise<void> {
  if (list.some((d) => !d.name?.trim())) throw new DomainError('Cada descuento necesita un nombre');
  if (list.some((d) => !(d.bp >= 0 && d.bp <= 10_000))) throw new DomainError('Cada porciento debe estar entre 0 y 100');
  await repo.putSetting(KEY_DEDUCTIONS, list.map((d) => `${d.name.trim().replace(/=/g, '-')}=${Math.round(d.bp)}`).join('\n'));
  await repo.audit(userId, 'PAYROLL_DEDUCTIONS_SET', 'setting', KEY_DEDUCTIONS, list.map((d) => `${d.name} ${percentText(d.bp)}`).join(', '));
}

export async function periodKind(repo: Repo): Promise<string> {
  const k = await repo.setting(KEY_PERIOD);
  return k && PERIODS.includes(k) ? k : 'MONTHLY';
}

export async function setPeriodKind(repo: Repo, kind: string, userId: string): Promise<void> {
  if (!PERIODS.includes(kind)) throw new DomainError('Período no válido');
  await repo.putSetting(KEY_PERIOD, kind);
  await repo.audit(userId, 'PAYROLL_PERIOD_SET', 'setting', KEY_PERIOD, kind);
}

// ------------------------------------------------------------------ Fichas

export function payText(p: { monthly_cents: number; per_shift_cents: number; per_hour_cents: number; commission_bp: number; commission_base: string }): string {
  const parts = [
    p.monthly_cents > 0 ? `$${moneyText(p.monthly_cents)} al mes` : null,
    p.per_shift_cents > 0 ? `$${moneyText(p.per_shift_cents)} por turno` : null,
    p.per_hour_cents > 0 ? `$${moneyText(p.per_hour_cents)} por hora` : null,
    p.commission_bp > 0 ? `${percentText(p.commission_bp)} de ${p.commission_base === 'OWN_SALES' ? 'sus ventas' : 'las ventas del turno'}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' + ') : 'Sin forma de pago';
}

export async function profileOf(repo: Repo, userId: string): Promise<Row | null> {
  return (await repo.list('staff_profile', { user_id: userId }))[0] ?? null;
}

export async function userName(repo: Repo, userId: string): Promise<string> {
  const p = await profileOf(repo, userId);
  if (p?.['full_name']) return String(p['full_name']);
  return String((await repo.one('app_user', userId))?.['name'] ?? '—');
}

/** Usuarios con su ficha (si la tiene) y lo que tienen pendiente de faltantes y anticipos. */
export async function members(repo: Repo) {
  const users = await repo.sql(`SELECT id, name, role, active FROM "app_user" WHERE business_id = $1 AND deleted_at IS NULL ORDER BY name`, [repo.businessId]);
  const out: Row[] = [];
  for (const u of users) {
    const p = await profileOf(repo, String(u['id']));
    const pending = await repo.sql<{ c: number; a: number }>(
      `SELECT (SELECT COALESCE(SUM(remaining_cents), 0) FROM "staff_charge" WHERE business_id = $1 AND user_id = $2 AND status = 'PENDING') AS c,
              (SELECT COALESCE(SUM(remaining_cents), 0) FROM "staff_advance" WHERE business_id = $1 AND user_id = $2 AND status = 'PENDING') AS a`,
      [repo.businessId, u['id']]);
    out.push({
      user: u, profile: p, name: p?.['full_name'] || u['name'], payText: p ? payText(p as never) : null,
      pendingChargesCents: Number(pending[0]?.c ?? 0), pendingAdvancesCents: Number(pending[0]?.a ?? 0),
    });
  }
  return out.sort((a, b) => Number(b['profile']?.['active'] === 1) - Number(a['profile']?.['active'] === 1) || String(a['name']).localeCompare(String(b['name'])));
}

export async function saveProfile(repo: Repo, userId: string, input: StaffInput, adminId: string): Promise<Row> {
  if (![input.monthlyCents, input.perShiftCents, input.perHourCents].every((v) => Number.isInteger(v) && v >= 0)) throw new DomainError('Los importes no pueden ser negativos');
  if (!(input.commissionBp >= 0 && input.commissionBp <= 10_000)) throw new DomainError('El porciento debe estar entre 0 y 100');
  if (!['SHIFT_SALES', 'OWN_SALES'].includes(input.commissionBase)) throw new DomainError('Base del porciento no válida');
  if (!(await repo.one('app_user', userId))) throw new DomainError('El usuario no existe');
  const values = {
    full_name: trimOrNull(input.fullName), id_card: trimOrNull(input.idCard), phone: trimOrNull(input.phone), job_title: trimOrNull(input.jobTitle),
    hired_on: trimOrNull(input.hiredOn), left_on: trimOrNull(input.leftOn), pay_account: trimOrNull(input.payAccount),
    monthly_cents: input.monthlyCents, per_shift_cents: input.perShiftCents, per_hour_cents: input.perHourCents,
    commission_bp: input.commissionBp, commission_base: input.commissionBase, active: input.active ? 1 : 0, notes: trimOrNull(input.notes),
  };
  const current = await profileOf(repo, userId);
  const row = current ? await repo.update('staff_profile', String(current['id']), values) : await repo.insert('staff_profile', { id: newId(), user_id: userId, ...values });
  await repo.audit(adminId, 'STAFF_PROFILE_SAVED', 'staff_profile', userId, payText(row as never));
  return row;
}

// ------------------------------------------------------------------ Asistencia

export async function toggleAttendance(repo: Repo, userId: string, locationId: string | null): Promise<string> {
  const open = (await repo.sql(`SELECT * FROM "staff_attendance" WHERE business_id = $1 AND user_id = $2 AND check_out IS NULL ORDER BY check_in DESC LIMIT 1`, [repo.businessId, userId]))[0];
  const now = nowMillis();
  if (!open) {
    await repo.insert('staff_attendance', { id: newId(), user_id: userId, location_id: locationId, check_in: now, check_out: null });
    return 'Entrada registrada';
  }
  await repo.update('staff_attendance', String(open['id']), { check_out: now });
  return `Salida registrada: ${((now - Number(open['check_in'])) / HOUR).toFixed(2).replace('.', ',')} h`;
}

export async function attendance(repo: Repo, userId: string, from: number, to: number) {
  return repo.sql(`SELECT id, user_id, location_id, check_in, check_out FROM "staff_attendance" WHERE business_id = $1 AND user_id = $2 AND check_in >= $3 AND check_in < $4 ORDER BY check_in`, [repo.businessId, userId, from, to]);
}

// ------------------------------------------------------------------ Faltantes (responsabilidad material)

/** Quiénes trabajaron en un turno (lo abrió o vendió en él). */
export async function sessionWorkers(repo: Repo, sessionId: string) {
  return repo.sql(
    `SELECT DISTINCT u.id, u.name FROM "app_user" u WHERE u.business_id = $1 AND u.deleted_at IS NULL AND (
       u.id = (SELECT user_id FROM "cash_session" WHERE business_id = $1 AND id = $2)
       OR u.id IN (SELECT user_id FROM "document" WHERE business_id = $1 AND cash_session_id = $2 AND type = 'SALE'))
     ORDER BY u.name`, [repo.businessId, sessionId]);
}

export function splitEqually(total: number, userIds: string[]): Record<string, number> {
  if (!userIds.length) return {};
  const each = Math.floor(total / userIds.length);
  const rest = total - each * userIds.length;
  return Object.fromEntries(userIds.map((id, i) => [id, each + (i < rest ? 1 : 0)]));
}

export async function charges(repo: Repo, opts: { userId?: string; sessionId?: string; onlyPending?: boolean } = {}) {
  return repo.sql(
    `SELECT * FROM "staff_charge" WHERE business_id = $1 AND ($2::text IS NULL OR user_id = $2) AND ($3::text IS NULL OR cash_session_id = $3)
       AND ($4::boolean IS NOT TRUE OR status = 'PENDING') ORDER BY created_at DESC LIMIT 500`,
    [repo.businessId, opts.userId ?? null, opts.sessionId ?? null, opts.onlyPending ?? false]);
}

export async function applyCashShortage(repo: Repo, sessionId: string, shortageCents: number, split: Record<string, number>, adminId: string): Promise<void> {
  if (!(shortageCents > 0)) throw new DomainError('No hay faltante');
  const parts = Object.entries(split).filter(([, c]) => c > 0);
  if (!parts.length) throw new DomainError('Elige a quién se le aplica');
  if (parts.reduce((t, [, c]) => t + c, 0) !== shortageCents) throw new DomainError(`El reparto debe sumar $${moneyText(shortageCents)}`);
  const s = await repo.one('cash_session', sessionId);
  if (!s) throw new DomainError('La caja no existe');
  const area = String((await repo.one('location', String(s['location_id'])))?.['name'] ?? '');
  const day = new Date(Number(s['opened_at'])).toISOString().slice(0, 10).split('-').reverse().join('/');
  for (const [userId, cents] of parts) {
    const id = newId();
    await repo.insert('staff_charge', {
      id, user_id: userId, kind: 'CASH_SHORTAGE', cash_session_id: sessionId, document_id: null, amount_cents: cents, remaining_cents: cents,
      description: `Faltante de caja · ${area} · turno del ${day}`, status: 'PENDING', payroll_id: null, created_by: adminId,
    });
    await repo.audit(adminId, 'MATERIAL_RESPONSIBILITY_APPLIED', 'staff_charge', id, `${await userName(repo, userId)}: $${moneyText(cents)}`);
  }
}

export async function addCharge(repo: Repo, userId: string, kind: string, amountCents: number, description: string | null, adminId: string): Promise<Row> {
  if (!(amountCents > 0)) throw new DomainError('Indica el importe');
  if (!['CASH_SHORTAGE', 'STOCK_SHORTAGE', 'OTHER'].includes(kind)) throw new DomainError('Tipo no válido');
  const id = newId();
  const row = await repo.insert('staff_charge', {
    id, user_id: userId, kind, cash_session_id: null, document_id: null, amount_cents: amountCents, remaining_cents: amountCents,
    description: trimOrNull(description), status: 'PENDING', payroll_id: null, created_by: adminId,
  });
  await repo.audit(adminId, 'MATERIAL_RESPONSIBILITY_APPLIED', 'staff_charge', id, `${await userName(repo, userId)}: $${moneyText(amountCents)}`);
  return row;
}

export async function forgiveCharge(repo: Repo, id: string, adminId: string): Promise<void> {
  const c = await repo.one('staff_charge', id);
  if (!c) throw new DomainError('El faltante no existe');
  if (c['status'] !== 'PENDING') throw new DomainError('Este faltante ya no está pendiente');
  await repo.update('staff_charge', id, { remaining_cents: 0, status: 'FORGIVEN' });
  await repo.audit(adminId, 'MATERIAL_RESPONSIBILITY_FORGIVEN', 'staff_charge', id, `${await userName(repo, String(c['user_id']))}: $${moneyText(Number(c['remaining_cents']))}`);
}

/**
 * «Aplicar responsabilidad material»: cierra la caja con lo contado y carga el faltante a quienes trabajaron
 * en el turno ([split] usuario → céntimos; si no se da, a partes iguales entre ellos).
 */
export async function closeWithResponsibility(repo: Repo, sessionId: string, countedCents: number, notes: string | null, split: Record<string, number> | null, adminId: string) {
  const before = await cashSummary(repo, sessionId);
  const shortage = before.expectedCents - countedCents;
  if (!(shortage > 0)) throw new DomainError('No hay faltante: cierra la caja normalmente');
  const parts = split && Object.keys(split).length ? split : splitEqually(shortage, (await sessionWorkers(repo, sessionId)).map((w) => String(w['id'])));
  const closed = await closeCash(repo, sessionId, countedCents, notes, adminId);
  await applyCashShortage(repo, sessionId, shortage, parts, adminId);
  return { ...closed, charges: await charges(repo, { sessionId }) };
}

// ------------------------------------------------------------------ Anticipos

export async function advances(repo: Repo, opts: { userId?: string } = {}) {
  return repo.sql(`SELECT * FROM "staff_advance" WHERE business_id = $1 AND ($2::text IS NULL OR user_id = $2) ORDER BY created_at DESC LIMIT 500`, [repo.businessId, opts.userId ?? null]);
}

/** Anticipo; en efectivo sale de la caja abierta de [locationId] (y de su arqueo): tiene que alcanzar. */
export async function addAdvance(repo: Repo, userId: string, amountCents: number, method: string, locationId: string | null, notes: string | null, adminId: string): Promise<Row> {
  if (!(amountCents > 0)) throw new DomainError('Indica el importe');
  if (!['CASH', 'TRANSFER', 'OTHER'].includes(method)) throw new DomainError('Forma de pago no válida');
  let sessionId: string | null = null;
  if (method === 'CASH' && locationId) {
    const session = await openCashAt(repo, locationId);
    if (!session) throw new DomainError('La caja de esa área está cerrada. Ábrela o paga el anticipo por otra vía.');
    const available = (await cashSummary(repo, String(session['id']))).expectedCents;
    if (amountCents > available) throw new DomainError(`En la caja hay $${moneyText(Math.max(0, available))}: no alcanza para el anticipo`);
    sessionId = String(session['id']);
  }
  const id = newId();
  const row = await repo.insert('staff_advance', {
    id, user_id: userId, amount_cents: amountCents, remaining_cents: amountCents, method, cash_session_id: sessionId,
    notes: trimOrNull(notes), status: 'PENDING', payroll_id: null, created_by: adminId,
  });
  await repo.audit(adminId, 'STAFF_ADVANCE_GIVEN', 'staff_advance', id, `${await userName(repo, userId)}: $${moneyText(amountCents)}`);
  return row;
}

export async function cancelAdvance(repo: Repo, id: string, adminId: string): Promise<void> {
  const a = await repo.one('staff_advance', id);
  if (!a) throw new DomainError('El anticipo no existe');
  if (a['status'] !== 'PENDING' || Number(a['remaining_cents']) !== Number(a['amount_cents'])) throw new DomainError('Ya se descontó (todo o en parte) en una nómina');
  await repo.update('staff_advance', id, { remaining_cents: 0, status: 'CANCELLED', payroll_id: null });
  await repo.audit(adminId, 'STAFF_ADVANCE_CANCELLED', 'staff_advance', id, `${await userName(repo, String(a['user_id']))}: $${moneyText(Number(a['amount_cents']))}`);
}

/** Efectivo de la caja pagado en anticipos durante un turno (sale del arqueo). */
export async function sessionCashAdvances(repo: Repo, sessionId: string): Promise<number> {
  const r = await repo.sql<{ t: number }>(`SELECT COALESCE(SUM(amount_cents), 0) AS t FROM "staff_advance" WHERE business_id = $1 AND cash_session_id = $2 AND method = 'CASH' AND status <> 'CANCELLED'`, [repo.businessId, sessionId]);
  return Number(r[0]?.t ?? 0);
}

// ------------------------------------------------------------------ Nómina

export interface PayCalc {
  userId: string;
  shifts: number;
  hoursMilli: number;
  salesCents: number;
  fixedCents: number;
  shiftPayCents: number;
  hourPayCents: number;
  commissionCents: number;
  bonusCents: number;
  legal: [string, number][];
  advancesCents: number;
  chargesCents: number;
  grossCents: number;
  legalCents: number;
  netCents: number;
}

const pendingOf = (repo: Repo, table: 'staff_advance' | 'staff_charge', userId: string, before: number) =>
  repo.sql(`SELECT * FROM "${table}" WHERE business_id = $1 AND user_id = $2 AND status = 'PENDING' AND created_at < $3 ORDER BY created_at`, [repo.businessId, userId, before]);

/** Turnos de caja en que trabajó alguien en [from, to): los abrió, los cerró o vendió en ellos. */
async function shiftsOf(repo: Repo, userId: string, from: number, to: number) {
  return repo.sql(
    `SELECT c.* FROM "cash_session" c WHERE c.business_id = $1 AND c.opened_at >= $2 AND c.opened_at < $3
       AND (c.user_id = $4 OR c.closed_by = $4 OR EXISTS (SELECT 1 FROM "document" d WHERE d.business_id = c.business_id AND d.cash_session_id = c.id
            AND d.user_id = $4 AND d.type = 'SALE' AND d.status = 'CONFIRMED'))
     ORDER BY c.opened_at`, [repo.businessId, from, to, userId]);
}

export async function calculate(repo: Repo, userId: string, from: number, to: number, bonusCents = 0): Promise<PayCalc | null> {
  const p = await profileOf(repo, userId);
  if (!p) return null;
  const shifts = await shiftsOf(repo, userId, from, to);
  const att = await attendance(repo, userId, from, to);
  const hoursMilli = Math.trunc((att.reduce((t, a) => t + Math.max(0, Number(a['check_out'] ?? a['check_in']) - Number(a['check_in'])), 0) * QTY_ONE) / HOUR);
  let sales = 0;
  if (p['commission_base'] === 'OWN_SALES') {
    const r = await repo.sql<{ t: number }>(`SELECT COALESCE(SUM(total_cents - surcharge_cents), 0) AS t FROM "document" WHERE business_id = $1 AND type = 'SALE' AND status = 'CONFIRMED' AND user_id = $2 AND created_at >= $3 AND created_at < $4`, [repo.businessId, userId, from, to]);
    sales = Number(r[0]?.t ?? 0);
  } else {
    for (const s of shifts) {
      const r = await repo.sql<{ t: number }>(`SELECT COALESCE(SUM(total_cents - surcharge_cents), 0) AS t FROM "document" WHERE business_id = $1 AND type = 'SALE' AND status = 'CONFIRMED' AND cash_session_id = $2`, [repo.businessId, s['id']]);
      sales += Number(r[0]?.t ?? 0);
    }
  }
  const days = Math.max(1, Math.floor((to - from + DAY / 2) / DAY));
  const monthly = Number(p['monthly_cents']);
  const fixed = days >= 28 ? monthly : Math.floor((monthly * days + 15) / 30);
  const shiftPay = Number(p['per_shift_cents']) * shifts.length;
  const hourPay = Math.trunc((Number(p['per_hour_cents']) * hoursMilli) / QTY_ONE);
  const commission = Math.floor((sales * Number(p['commission_bp']) + 5_000) / 10_000);
  const gross = fixed + shiftPay + hourPay + commission + bonusCents;
  const legal: [string, number][] = (await deductions(repo)).map((d) => [d.name, Math.floor((gross * d.bp + 5_000) / 10_000)]);
  const legalCents = legal.reduce((t, [, c]) => t + c, 0);
  let available = Math.max(0, gross - legalCents);
  const adv = Math.min((await pendingOf(repo, 'staff_advance', userId, to)).reduce((t, a) => t + Number(a['remaining_cents']), 0), available);
  available -= adv;
  const ch = Math.min((await pendingOf(repo, 'staff_charge', userId, to)).reduce((t, c) => t + Number(c['remaining_cents']), 0), available);
  return {
    userId, shifts: shifts.length, hoursMilli, salesCents: sales, fixedCents: fixed, shiftPayCents: shiftPay, hourPayCents: hourPay, commissionCents: commission,
    bonusCents, legal, advancesCents: adv, chargesCents: ch, grossCents: gross, legalCents, netCents: gross - legalCents - adv - ch,
  };
}

const legalText = (legal: [string, number][]) => (legal.length ? legal.map(([n, c]) => `${n}=${c}`).join('\n') : null);

export function legalOf(line: Row): [string, number][] {
  return String(line['legal_detail'] ?? '').split('\n').flatMap((l) => {
    const i = l.lastIndexOf('=');
    return i > 0 ? [[l.slice(0, i), Number(l.slice(i + 1))] as [string, number]] : [];
  });
}

export async function payrollNumber(repo: Repo, p: Row): Promise<string> {
  const d = await repo.one('device', String(p['origin_device']));
  return formatNumber('NOM', Number(p['number']), d ? Number(d['number']) : null);
}

export async function payrolls(repo: Repo) {
  const rows = await repo.sql(`SELECT * FROM "payroll" WHERE business_id = $1 ORDER BY period_from DESC, created_at DESC LIMIT 100`, [repo.businessId]);
  const out: Row[] = [];
  for (const { business_id: _b, sync_seq: _s, ...p } of rows) out.push({ ...p, displayNumber: await payrollNumber(repo, p) });
  return out;
}

export async function payrollDetail(repo: Repo, id: string) {
  const p = await repo.one('payroll', id);
  if (!p) throw new DomainError('La nómina no existe');
  const lines = await repo.list('payroll_line', { payroll_id: id }, 'created_at');
  const out: Row[] = [];
  for (const l of lines) {
    const prof = await profileOf(repo, String(l['user_id']));
    out.push({ ...l, name: await userName(repo, String(l['user_id'])), jobTitle: prof?.['job_title'] ?? null, legal: legalOf(l) });
  }
  return { ...p, displayNumber: await payrollNumber(repo, p), lines: out };
}

async function refreshTotals(repo: Repo, payrollId: string) {
  const ls = await repo.list('payroll_line', { payroll_id: payrollId });
  const sum = (k: string) => ls.reduce((t, l) => t + Number(l[k]), 0);
  await repo.update('payroll', payrollId, {
    gross_cents: sum('gross_cents'), deductions_cents: sum('legal_cents') + sum('advances_cents') + sum('charges_cents'), net_cents: sum('net_cents'),
  });
}

/** Nómina en borrador del período [from, to), con una línea por cada persona con ficha activa. */
export async function createDraft(repo: Repo, from: number, to: number, adminId: string, notes?: string | null): Promise<string> {
  if (!(to > from)) throw new DomainError('El período no es válido');
  const staff = (await repo.list('staff_profile', { active: 1 }));
  if (!staff.length) throw new DomainError('No hay personal con ficha activa. Crea las fichas en la pestaña Personal.');
  const id = newId();
  const n = await repo.sql<{ m: number | null }>(`SELECT MAX(number) AS m FROM "payroll" WHERE business_id = $1 AND origin_device = $2`, [repo.businessId, repo.device]);
  await repo.insert('payroll', {
    id, number: Number(n[0]?.m ?? 0) + 1, period_from: from, period_to: to, status: 'DRAFT', gross_cents: 0, deductions_cents: 0, net_cents: 0,
    notes: trimOrNull(notes), created_by: adminId, approved_by: null, approved_at: null, paid_at: null,
  });
  for (const p of staff) {
    const c = await calculate(repo, String(p['user_id']), from, to);
    if (!c) continue;
    await repo.insert('payroll_line', {
      id: newId(), payroll_id: id, user_id: c.userId, shifts: c.shifts, hours_milli: c.hoursMilli, sales_cents: c.salesCents, fixed_cents: c.fixedCents,
      shift_pay_cents: c.shiftPayCents, hour_pay_cents: c.hourPayCents, commission_cents: c.commissionCents, bonus_cents: c.bonusCents,
      gross_cents: c.grossCents, legal_cents: c.legalCents, legal_detail: legalText(c.legal), advances_cents: c.advancesCents,
      charges_cents: c.chargesCents, net_cents: c.netCents, notes: null,
    });
  }
  await refreshTotals(repo, id);
  await repo.audit(adminId, 'PAYROLL_CREATED', 'payroll', id, `${new Date(from).toISOString().slice(0, 10)} – ${new Date(to - 1).toISOString().slice(0, 10)}`);
  return id;
}

async function recalcLine(repo: Repo, lineId: string, bonusCents?: number, notes?: string | null): Promise<void> {
  const line = await repo.one('payroll_line', lineId);
  if (!line) throw new DomainError('La línea no existe');
  const p = (await repo.one('payroll', String(line['payroll_id'])))!;
  if (p['status'] !== 'DRAFT') throw new DomainError('La nómina ya está aprobada');
  const c = await calculate(repo, String(line['user_id']), Number(p['period_from']), Number(p['period_to']), bonusCents ?? Number(line['bonus_cents']));
  if (!c) throw new DomainError('La persona ya no tiene ficha');
  await repo.update('payroll_line', lineId, {
    shifts: c.shifts, hours_milli: c.hoursMilli, sales_cents: c.salesCents, fixed_cents: c.fixedCents, shift_pay_cents: c.shiftPayCents,
    hour_pay_cents: c.hourPayCents, commission_cents: c.commissionCents, bonus_cents: c.bonusCents, gross_cents: c.grossCents,
    legal_cents: c.legalCents, legal_detail: legalText(c.legal), advances_cents: c.advancesCents, charges_cents: c.chargesCents,
    net_cents: c.netCents, notes: notes === undefined ? line['notes'] : trimOrNull(notes),
  });
  await refreshTotals(repo, String(p['id']));
}

export async function setBonus(repo: Repo, lineId: string, bonusCents: number, notes?: string | null): Promise<void> {
  if (!(bonusCents >= 0)) throw new DomainError('La bonificación no puede ser negativa');
  await recalcLine(repo, lineId, bonusCents, notes);
}

export async function recalculate(repo: Repo, payrollId: string): Promise<void> {
  const p = await repo.one('payroll', payrollId);
  if (!p) throw new DomainError('La nómina no existe');
  if (p['status'] !== 'DRAFT') throw new DomainError('La nómina ya está aprobada');
  for (const l of await repo.list('payroll_line', { payroll_id: payrollId })) await recalcLine(repo, String(l['id']));
}

/** Aprueba: se recalcula y se descuentan los anticipos y faltantes (lo que cabía en el neto). Ya no cambia. */
export async function approve(repo: Repo, payrollId: string, adminId: string): Promise<void> {
  await recalculate(repo, payrollId);
  const p = (await repo.one('payroll', payrollId))!;
  const to = Number(p['period_to']);
  for (const line of await repo.list('payroll_line', { payroll_id: payrollId })) {
    for (const [table, field] of [['staff_advance', 'advances_cents'], ['staff_charge', 'charges_cents']] as const) {
      let left = Number(line[field]);
      for (const item of await pendingOf(repo, table, String(line['user_id']), to)) {
        if (left <= 0) break;
        const take = Math.min(left, Number(item['remaining_cents']));
        left -= take;
        const remaining = Number(item['remaining_cents']) - take;
        await repo.update(table, String(item['id']), { remaining_cents: remaining, status: remaining === 0 ? 'DEDUCTED' : 'PENDING', payroll_id: payrollId });
      }
    }
  }
  const now = nowMillis();
  await repo.update('payroll', payrollId, { status: 'APPROVED', approved_by: adminId, approved_at: now });
  await repo.audit(adminId, 'PAYROLL_APPROVED', 'payroll', payrollId, `${await payrollNumber(repo, p)} · neto $${moneyText(Number(p['net_cents']))}`);
}

export async function markPaid(repo: Repo, payrollId: string, adminId: string): Promise<void> {
  const p = await repo.one('payroll', payrollId);
  if (!p) throw new DomainError('La nómina no existe');
  if (p['status'] !== 'APPROVED') throw new DomainError('Primero aprueba la nómina');
  await repo.update('payroll', payrollId, { status: 'PAID', paid_at: nowMillis() });
  await repo.audit(adminId, 'PAYROLL_PAID', 'payroll', payrollId, await payrollNumber(repo, p));
}

export async function cancelPayroll(repo: Repo, payrollId: string, adminId: string): Promise<void> {
  const p = await repo.one('payroll', payrollId);
  if (!p) throw new DomainError('La nómina no existe');
  if (p['status'] !== 'DRAFT') throw new DomainError('Solo se puede cancelar una nómina en borrador');
  await repo.update('payroll', payrollId, { status: 'CANCELLED' });
  await repo.audit(adminId, 'PAYROLL_CANCELLED', 'payroll', payrollId, await payrollNumber(repo, p));
}

export { putSetting };
