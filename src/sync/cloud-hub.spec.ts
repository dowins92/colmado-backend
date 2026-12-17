import { generateKeyPairSync, sign } from 'crypto';
import { CloudHub, changesetFromJson, changesetToJson } from './cloud-hub';
import { checkLicense } from './license';
import { keyFor, open, openWithInfo, seal } from './sync-crypto';
import { canonical, encode } from './sync-json';
import { DeviceInfo, StoredRow, SyncStore } from './sync-store';

/** Almacén en memoria para probar el hub sin base de datos. */
class MemoryStore implements SyncStore {
  rows = new Map<string, StoredRow>();
  devices = new Map<string, DeviceInfo>();
  private seq = 0;

  async getRow(table: string, key: string) {
    return this.rows.get(`${table}/${key}`)?.data ?? null;
  }
  async putRow(table: string, key: string, data: Record<string, unknown>) {
    const seq = ++this.seq;
    this.rows.set(`${table}/${key}`, { table, key, data, seq });
    return seq;
  }
  async rowsSince(seq: number, limit?: number) {
    const all = [...this.rows.values()].filter((r) => r.seq > seq).sort((a, b) => a.seq - b.seq);
    return limit ? all.slice(0, limit) : all;
  }
  async allRows() {
    return this.rowsSince(-1);
  }
  async maxSeq() {
    return this.seq;
  }
  async rowsOf(table: string) {
    return [...this.rows.values()].filter((r) => r.table === table).map((r) => r.data);
  }
  async device(code: string) {
    return this.devices.get(code) ?? null;
  }
  async setReceived(code: string, seq: number) {
    const d = this.devices.get(code);
    if (d) d.receivedSeq = seq;
  }
}

const BUSINESS = 'negocio-1';

function changes(from: string, toSeq: number, tables: Record<string, Record<string, unknown>[]>) {
  return changesetToJson({ business: BUSINESS, from, toSeq, full: false, tables });
}

describe('JSON compatible con las apps', () => {
  it('escribe enteros, textos con escapes y listas como SyncJson', () => {
    expect(encode({ a: 1, b: 'x"y\\z\n', c: null, d: [true, 'ñ'], e: 1.5 })).toBe('{"a":1,"b":"x\\"y\\\\z\\n","c":null,"d":[true,"ñ"],"e":1.5}');
    expect(encode('\u0001')).toBe('"\\u0001"');
  });

  it('el texto canónico ordena las claves', () => {
    expect(canonical({ b: 2, a: 1, _permissions: ['X'] })).toBe('{"_permissions":["X"],"a":1,"b":2}');
  });
});

describe('Cifrado de los mensajes', () => {
  it('abre lo que cifra con la misma clave y rechaza otra clave', () => {
    const key = keyFor('clave-del-negocio');
    const sealed = seal(key, { device: 'CLM-1', since: 5 });
    expect(open(key, sealed)).toEqual({ device: 'CLM-1', since: 5 });
    expect(() => open(keyFor('otra'), sealed)).toThrow();
  });

  it('comprime si se pide y abre igual (con o sin compresión)', () => {
    const key = keyFor('clave-del-negocio');
    const big = { device: 'CLM-1', changes: 'x'.repeat(200_000) };
    const plain = seal(key, big), zipped = seal(key, big, true);
    expect(zipped.length).toBeLessThan(plain.length / 50);
    expect(openWithInfo(key, zipped)).toEqual({ message: big, compressed: true });
    expect(openWithInfo(key, plain).compressed).toBe(false);
  });
});

describe('Hub en la nube', () => {
  let store: MemoryStore;
  let hub: CloudHub;
  let now = 1_000;

  beforeEach(() => {
    store = new MemoryStore();
    now = 1_000;
    hub = new CloudHub(BUSINESS, 'CLM-NUBE', store, () => ++now);
    store.devices.set('CLM-DUENA', { code: 'CLM-DUENA', receivedSeq: 0 });
    store.devices.set('CLM-VENDE', { code: 'CLM-VENDE', receivedSeq: 0 });
  });

  it('registra los equipos con números cortos (la nube primero) y saluda', async () => {
    const hello = await hub.hello('CLM-DUENA', 'Móvil de Ana');
    expect(hello).toMatchObject({ business: BUSINESS, registered: true, received: 0 });
    const numbers = (await store.rowsOf('device')).map((d) => [d['code'], d['number']]);
    expect(numbers).toEqual([['CLM-NUBE', 1], ['CLM-DUENA', 2]]);
    expect(await hub.registerDevice('CLM-DUENA', 'otro nombre')).toBe(2);
  });

  it('la dueña sube su negocio y la vendedora lo recibe entero al unirse', async () => {
    await hub.hello('CLM-DUENA', 'Móvil de Ana');
    const up = await hub.sync('CLM-DUENA', changes('CLM-DUENA', 7, {
      setting: [{ key: 'business_id', value: BUSINESS, updated_at: 10 }],
      category: [
        { id: 'hija', name: 'Refrescos', parent_id: 'padre', created_at: 5, updated_at: 5 },
        { id: 'padre', name: 'Bebidas', parent_id: null, created_at: 6, updated_at: 6 },
      ],
      product: [{ id: 'p1', name: 'Cerveza', price_cents: 25_000, created_at: 20, updated_at: 20 }],
    }), 0);
    expect(up['applied']).toBe(4);
    expect(store.devices.get('CLM-DUENA')!.receivedSeq).toBe(7);

    const join = await hub.join('CLM-VENDE', 'Móvil de Luis');
    expect(join['number']).toBe(3);
    const full = changesetFromJson(join['full'] as string);
    expect(full.full).toBe(true);
    expect(Object.keys(full.tables)).toEqual(['device', 'setting', 'category', 'product']);
    // Los padres antes que los hijos
    expect(full.tables['category'].map((c) => c['id'])).toEqual(['padre', 'hija']);
  });

  it('aplica las reglas de mezcla: último cambio, solo añadir y estado de documentos', async () => {
    await hub.hello('CLM-DUENA', 'Ana');
    await hub.sync('CLM-DUENA', changes('CLM-DUENA', 1, {
      product: [{ id: 'p1', name: 'Viejo', updated_at: 100 }],
      payment: [{ id: 'pay', amount_cents: 500, created_at: 100 }],
      document: [{ id: 'd1', status: 'CANCELLED', updated_at: 100 }],
    }), 0);
    await hub.sync('CLM-DUENA', changes('CLM-DUENA', 2, {
      product: [{ id: 'p1', name: 'Más viejo', updated_at: 50 }],
      payment: [{ id: 'pay', amount_cents: 999, created_at: 200 }],
      document: [{ id: 'd1', status: 'CONFIRMED', updated_at: 300 }],
    }), 0);
    expect((await store.getRow('product', 'p1'))!['name']).toBe('Viejo');
    expect((await store.getRow('payment', 'pay'))!['amount_cents']).toBe(500);
    expect((await store.getRow('document', 'd1'))!['status']).toBe('CANCELLED');

    await hub.sync('CLM-DUENA', changes('CLM-DUENA', 3, { product: [{ id: 'p1', name: 'Nuevo', updated_at: 150 }] }), 0);
    expect((await store.getRow('product', 'p1'))!['name']).toBe('Nuevo');
  });

  it('devuelve solo lo cambiado desde el cursor del equipo', async () => {
    await hub.hello('CLM-DUENA', 'Ana');
    await hub.sync('CLM-DUENA', changes('CLM-DUENA', 1, { unit: [{ id: 'u1', name: 'Unidad', updated_at: 1 }] }), 0);
    const cursor = await store.maxSeq();
    await hub.sync('CLM-DUENA', changes('CLM-DUENA', 2, { unit: [{ id: 'u2', name: 'Libra', updated_at: 2 }] }), 0);
    const res = await hub.sync('CLM-DUENA', undefined, cursor);
    const cs = changesetFromJson(res['changes'] as string);
    expect(cs.tables['unit'].map((u) => u['id'])).toEqual(['u2']);
    expect(cs.toSeq).toBe(await store.maxSeq());
  });

  it('con páginas, entrega todo en trozos y el cursor avanza hasta la última fila enviada', async () => {
    await hub.hello('CLM-DUENA', 'Ana');
    const units = Array.from({ length: 25 }, (_, i) => ({ id: 'u' + i, name: 'U' + i, updated_at: i + 1 }));
    await hub.sync('CLM-DUENA', changes('CLM-DUENA', 1, { unit: units }), 0);
    const seen: string[] = [];
    let since = 0;
    for (let i = 0; i < 10; i++) {
      const res = await hub.sync('CLM-DUENA', undefined, since, 10);
      const cs = changesetFromJson(res['changes'] as string);
      Object.values(cs.tables).flat().forEach((r) => seen.push(String(r['id'] ?? r['code'])));
      expect(Object.values(cs.tables).flat().length).toBeLessThanOrEqual(10);
      since = cs.toSeq;
      if (!res['more']) break;
    }
    expect(since).toBe(await store.maxSeq());
    for (const u of units) expect(seen).toContain(u.id);
    // Sin páginas (apps viejas): todo de una vez
    const all = await hub.sync('CLM-DUENA', undefined, 0);
    expect(all['more']).toBe(false);
  });

  it('rechaza un equipo no unido y datos de otro negocio', async () => {
    await expect(hub.sync('CLM-X', undefined, 0)).rejects.toThrow('no está unido');
    await hub.hello('CLM-DUENA', 'Ana');
    const other = changesetToJson({ business: 'otro', from: 'CLM-DUENA', toSeq: 1, full: false, tables: {} });
    await expect(hub.sync('CLM-DUENA', other, 0)).rejects.toThrow('otro negocio');
  });
});

describe('Licencias', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const payload = Buffer.from(
    'formato=colmado-licencia\nversion=1\nserie=LIC-1\ndispositivo=CLM-ABCD-EFGH-JKMN-PQRS\nnegocio=Prueba\ncontacto=\nemitida=2026-12-01\nexpira=2027-12-01\nmodulos=Venta,Almacen\n',
  );
  const lic = `-----BEGIN COLMADO LICENSE-----\n${payload.toString('base64')}.${sign('sha256', payload, privateKey).toString('base64')}\n-----END COLMADO LICENSE-----\n`;

  it('acepta una licencia firmada del equipo y vigente', () => {
    const r = checkLicense(lic, 'clm-abcd-efgh-jkmn-pqrs', '2026-12-11', pub);
    expect(r.status).toBe('valid');
    if (r.status === 'valid') expect(r.license.modules).toEqual(['Venta', 'Almacen']);
  });

  it('rechaza otro equipo, una licencia vencida o alterada', () => {
    expect(checkLicense(lic, 'CLM-ZZZZ-ZZZZ-ZZZZ-ZZZZ', '2026-12-11', pub).status).toBe('wrong-device');
    expect(checkLicense(lic, 'CLM-ABCD-EFGH-JKMN-PQRS', '2027-12-02', pub).status).toBe('expired');
    const tampered = lic.replace(payload.toString('base64'), Buffer.from(payload.toString().replace('2027', '2099')).toString('base64'));
    expect(checkLicense(tampered, 'CLM-ABCD-EFGH-JKMN-PQRS', '2026-12-11', pub).status).toBe('bad-signature');
  });
});
