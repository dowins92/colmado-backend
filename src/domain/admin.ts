import { pbkdf2Sync, randomBytes } from 'crypto';
import { DomainError, Repo, Row, newId, nowMillis } from '../data/db';
import { QTY_ONE } from './common';

export const ONE_MICRO = 1_000_000;
export const SELLER_PERMISSIONS = ['APPLY_DISCOUNT', 'SUSPEND_SALE', 'FOREIGN_CURRENCY', 'BUY_CURRENCY', 'RETURNS', 'SELL_ON_CREDIT'];

const sameName = (a: unknown, b: string) => String(a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

// ---------------------------------------------------------------- Ubicaciones

export async function listLocations(repo: Repo): Promise<Row[]> {
  return repo.sql(
    `SELECT * FROM "location" WHERE business_id = $1 AND deleted_at IS NULL AND active = 1 ORDER BY kind, lower(name)`,
    [repo.businessId],
  ).then((rows) => rows.map(({ business_id: _b, sync_seq: _s, ...r }) => r));
}

/** [kind]: SALES_AREA, WAREHOUSE o PRODUCTION; el almacén central ya existe y es único. */
export async function addLocation(repo: Repo, name: string, kind: string, userId: string): Promise<Row> {
  if (!name || !name.trim()) throw new DomainError('El nombre es obligatorio');
  if (!['SALES_AREA', 'WAREHOUSE', 'PRODUCTION'].includes(kind)) throw new DomainError('Tipo de ubicación no válido');
  if ((await listLocations(repo)).some((l) => sameName(l['name'], name))) throw new DomainError('Ya existe una ubicación con ese nombre');
  const l = await repo.insert('location', { id: newId(), name: name.trim(), kind, active: 1, deleted_at: null });
  await repo.audit(userId, 'LOCATION_ADDED', 'location', l['id'], l['name']);
  return l;
}

export async function renameLocation(repo: Repo, id: string, name: string, userId: string): Promise<void> {
  if (!name || !name.trim()) throw new DomainError('El nombre es obligatorio');
  await repo.update('location', id, { name: name.trim() });
  await repo.audit(userId, 'LOCATION_RENAMED', 'location', id, name.trim());
}

/** Elimina una ubicación vacía y sin nada pendiente (LocationService.remove). */
export async function removeLocation(repo: Repo, id: string, userId: string): Promise<void> {
  const loc = await repo.one('location', id);
  if (!loc || loc['deleted_at'] != null) throw new DomainError('Esa ubicación ya no existe');
  const n = async (sql: string) => Number((await repo.sql<{ n: number }>(sql, [repo.businessId, id]))[0]?.n ?? 0);
  if (loc['kind'] === 'CENTRAL') throw new DomainError('El almacén central no se puede eliminar');
  if (loc['kind'] === 'SALES_AREA' && (await listLocations(repo)).filter((l) => l['kind'] === 'SALES_AREA').length <= 1) throw new DomainError('Debe quedar al menos un área de venta');
  if ((await n(`SELECT COUNT(*) AS n FROM "stock" WHERE business_id = $1 AND location_id = $2 AND qty_milli <> 0`)) > 0) {
    throw new DomainError(`Todavía hay mercancía en «${loc['name']}». Pásala a otra ubicación con una transferencia o una salida, o ajústala, y vuelve a intentarlo.`);
  }
  if ((await n(`SELECT COUNT(*) AS n FROM "cash_session" WHERE business_id = $1 AND location_id = $2 AND closed_at IS NULL`)) > 0) {
    throw new DomainError(`La caja de «${loc['name']}» está abierta. Ciérrala antes de eliminar el área.`);
  }
  if ((await n(`SELECT COUNT(*) AS n FROM "document" WHERE business_id = $1 AND status = 'DRAFT' AND deleted_at IS NULL AND (location_from_id = $2 OR location_to_id = $2)`)) > 0) {
    throw new DomainError(`Hay transferencias pendientes de recibir en «${loc['name']}». Recíbelas o anúlalas primero.`);
  }
  if ((await n(`SELECT COUNT(*) AS n FROM "supply_request" WHERE business_id = $1 AND status = 'PENDING' AND location_id = $2`)) > 0) {
    throw new DomainError(`Hay pedidos de materias primas pendientes de «${loc['name']}». Atiéndelos o recházalos primero.`);
  }
  const users = await repo.sql<{ user_id: string }>(`SELECT user_id FROM "user_location" WHERE business_id = $1 AND location_id = $2`, [repo.businessId, id]);
  for (const u of users) {
    const kids = await repo.userChildren(u.user_id);
    await repo.setUserChildren(u.user_id, undefined, kids._locations.filter((l) => l !== id));
    await repo.update('app_user', u.user_id, {});
  }
  await repo.update('location', id, { deleted_at: nowMillis() });
  await repo.audit(userId, 'LOCATION_REMOVED', 'location', id, String(loc['name']));
}

// ---------------------------------------------------------------- Monedas y tasas

export async function baseCurrency(repo: Repo): Promise<Row | null> {
  return (await repo.list('currency', { is_base: 1 }))[0] ?? null;
}

/** Unidades de moneda base por 1 unidad de [code], en millonésimas; la base vale 1. */
export async function currentRate(repo: Repo, code: string): Promise<number | null> {
  if ((await baseCurrency(repo))?.['code'] === code) return ONE_MICRO;
  const r = await repo.sql<{ rate_micro: number }>(
    `SELECT rate_micro FROM "exchange_rate" WHERE business_id = $1 AND currency_code = $2 ORDER BY created_at DESC, id DESC LIMIT 1`, [repo.businessId, code]);
  return r[0] ? Number(r[0].rate_micro) : null;
}

export const Rates = {
  toBase: (amountCents: number, rateMicro: number) => Math.floor((amountCents * rateMicro + ONE_MICRO / 2) / ONE_MICRO),
  fromBase: (baseCents: number, rateMicro: number) => Math.floor((baseCents * ONE_MICRO + rateMicro - 1) / rateMicro),
};

export async function listCurrencies(repo: Repo) {
  const rows = await repo.list('currency', {}, 'is_base DESC, code');
  const out: Row[] = [];
  for (const c of rows) out.push({ ...c, rateMicro: await currentRate(repo, String(c['code'])) });
  return out;
}

export async function rateHistory(repo: Repo, code: string, limit = 20) {
  return repo.sql(`SELECT id, currency_code, rate_micro, user_id, created_at FROM "exchange_rate" WHERE business_id = $1 AND currency_code = $2 ORDER BY created_at DESC, id DESC LIMIT $3`, [repo.businessId, code, limit]);
}

export async function addCurrency(repo: Repo, code: string, name: string, symbol: string, userId: string): Promise<void> {
  const c = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) throw new DomainError('El código debe tener 3 letras (p. ej. USD)');
  if (!name?.trim() || !symbol?.trim()) throw new DomainError('Indica el nombre y el símbolo');
  if (await repo.one('currency', c)) throw new DomainError(`La moneda ${c} ya existe`);
  await repo.insert('currency', { code: c, name: name.trim(), symbol: symbol.trim(), is_base: 0, active: 1 });
  await repo.audit(userId, 'CURRENCY_ADDED', 'currency', null, c);
}

export async function updateCurrency(repo: Repo, code: string, name: string, symbol: string, userId: string): Promise<void> {
  if (!name?.trim() || !symbol?.trim()) throw new DomainError('Indica el nombre y el símbolo');
  await repo.update('currency', code, { name: name.trim(), symbol: symbol.trim() });
  await repo.audit(userId, 'CURRENCY_UPDATED', 'currency', null, code);
}

export async function setCurrencyActive(repo: Repo, code: string, active: boolean, userId: string): Promise<void> {
  await repo.update('currency', code, { active: active ? 1 : 0 });
  await repo.audit(userId, active ? 'CURRENCY_ENABLED' : 'CURRENCY_DISABLED', 'currency', null, code);
}

export function formatRate(rateMicro: number): string {
  const int = Math.floor(rateMicro / ONE_MICRO);
  const frac = String(rateMicro % ONE_MICRO).padStart(6, '0').replace(/0+$/, '');
  return frac ? `${int},${frac}` : `${int}`;
}

/** Registra una tasa nueva (el historial se conserva). */
export async function setRate(repo: Repo, code: string, rateMicro: number, userId: string): Promise<void> {
  if ((await baseCurrency(repo))?.['code'] === code) throw new DomainError('La moneda base siempre vale 1');
  if (rateMicro <= 0) throw new DomainError('La tasa debe ser mayor que cero');
  if (!(await repo.one('currency', code))) throw new DomainError(`La moneda ${code} no existe`);
  await repo.insert('exchange_rate', { id: newId(), currency_code: code, rate_micro: rateMicro, user_id: userId, created_at: nowMillis() });
  await repo.audit(userId, 'EXCHANGE_RATE_SET', 'currency', null, `${code} = ${formatRate(rateMicro)}`);
}

// ---------------------------------------------------------------- Usuarios (PIN como en las apps: PBKDF2-HMAC-SHA256, 60 000 vueltas)

export const PinHasher = {
  newSalt: () => randomBytes(16).toString('hex'),
  hash: (pin: string, salt: string) => pbkdf2Sync(Buffer.from(pin, 'utf8'), Buffer.from(salt, 'utf8'), 60_000, 32, 'sha256').toString('hex'),
};

function validatePin(pin: string) {
  if (!/^\d{4,6}$/.test(pin ?? '')) throw new DomainError('El PIN debe tener entre 4 y 6 dígitos');
}

/** Usuarios con sus permisos y áreas (sin PIN) y su último acceso. */
export async function listUsers(repo: Repo) {
  const users = await repo.sql(`SELECT * FROM "app_user" WHERE business_id = $1 AND deleted_at IS NULL ORDER BY role, lower(name)`, [repo.businessId]);
  const out: Row[] = [];
  for (const u of users) {
    const last = await repo.sql<{ at: number | null }>(`SELECT MAX(at) AS at FROM "audit_log" WHERE business_id = $1 AND user_id = $2 AND action = 'LOGIN'`, [repo.businessId, u['id']]);
    const kids = await repo.userChildren(String(u['id']));
    out.push({
      id: u['id'], name: u['name'], role: u['role'], active: Number(u['active']) === 1, createdAt: u['created_at'],
      permissions: u['role'] === 'ADMIN' ? SELLER_PERMISSIONS : kids._permissions, locationIds: kids._locations, lastLogin: last[0]?.at ?? null,
    });
  }
  return out;
}

export async function adminOf(repo: Repo): Promise<Row> {
  const a = (await repo.sql(`SELECT * FROM "app_user" WHERE business_id = $1 AND role = 'ADMIN' AND deleted_at IS NULL ORDER BY created_at LIMIT 1`, [repo.businessId]))[0];
  if (!a) throw new DomainError('El negocio aún no tiene datos en la nube: sincroniza primero desde la app de la dueña');
  return a;
}

/** Crea un vendedor (SELLER) o elaborador (PRODUCER) con su PIN, permisos y áreas. */
export async function createUser(repo: Repo, input: { name: string; pin: string; role: 'SELLER' | 'PRODUCER'; permissions?: string[]; locationIds?: string[] }, userId: string): Promise<Row> {
  if (!input.name?.trim()) throw new DomainError('El nombre es obligatorio');
  validatePin(input.pin);
  if (!['SELLER', 'PRODUCER'].includes(input.role)) throw new DomainError('El rol debe ser SELLER (vendedor) o PRODUCER (elaborador)');
  const perms = input.role === 'PRODUCER' ? [] : (input.permissions ?? ['SUSPEND_SALE']).filter((p) => SELLER_PERMISSIONS.includes(p));
  const salt = PinHasher.newSalt();
  const u = await repo.insert('app_user', { id: newId(), name: input.name.trim(), role: input.role, pin_hash: PinHasher.hash(input.pin, salt), pin_salt: salt, active: 1, deleted_at: null });
  await repo.setUserChildren(String(u['id']), perms, input.locationIds ?? []);
  await repo.audit(userId, input.role === 'PRODUCER' ? 'PRODUCER_CREATED' : 'SELLER_CREATED', 'app_user', null, input.name.trim());
  return { id: u['id'], name: u['name'], role: u['role'] };
}

async function nonAdmin(repo: Repo, id: string): Promise<Row> {
  const u = await repo.one('app_user', id);
  if (!u || u['deleted_at'] != null) throw new DomainError('El usuario no existe');
  return u;
}

export async function renameUser(repo: Repo, id: string, name: string, adminId: string): Promise<void> {
  if (!name?.trim()) throw new DomainError('El nombre es obligatorio');
  await nonAdmin(repo, id);
  await repo.update('app_user', id, { name: name.trim() });
  await repo.audit(adminId, 'USER_RENAMED', 'app_user', id, name.trim());
}

export async function setPermissions(repo: Repo, id: string, permissions: string[], adminId: string): Promise<void> {
  const u = await nonAdmin(repo, id);
  if (u['role'] === 'ADMIN') throw new DomainError('El administrador tiene todos los permisos');
  const wanted = permissions.filter((p) => SELLER_PERMISSIONS.includes(p));
  await repo.setUserChildren(id, wanted, undefined);
  await repo.update('app_user', id, {});
  await repo.audit(adminId, 'PERMISSIONS_CHANGED', 'app_user', id, [...wanted].sort().join(','));
}

export async function setUserLocations(repo: Repo, id: string, locationIds: string[], adminId: string): Promise<void> {
  await nonAdmin(repo, id);
  await repo.setUserChildren(id, undefined, locationIds);
  await repo.update('app_user', id, {});
  await repo.audit(adminId, 'AREAS_CHANGED', 'app_user', id, String(new Set(locationIds).size));
}

export async function resetPin(repo: Repo, id: string, pin: string, adminId: string): Promise<void> {
  validatePin(pin);
  await nonAdmin(repo, id);
  const salt = PinHasher.newSalt();
  await repo.update('app_user', id, { pin_hash: PinHasher.hash(pin, salt), pin_salt: salt });
  await repo.audit(adminId, 'PIN_RESET', 'app_user', id, null);
}

/** Desactivar no borra: el usuario no puede entrar, pero su historial se conserva. */
export async function setUserActive(repo: Repo, id: string, active: boolean, adminId: string): Promise<void> {
  const u = await nonAdmin(repo, id);
  if (u['role'] === 'ADMIN') throw new DomainError('El administrador no se puede desactivar');
  await repo.update('app_user', id, { active: active ? 1 : 0 });
  await repo.audit(adminId, active ? 'USER_ENABLED' : 'USER_DISABLED', 'app_user', id, null);
}

export { QTY_ONE };
