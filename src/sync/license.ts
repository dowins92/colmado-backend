import { createPublicKey, verify } from 'crypto';

/**
 * Licencias de Colmado (archivo .lic): «contenido.firma» en Base64 entre las líneas BEGIN/END. El
 * contenido son líneas «clave=valor»; la firma es ECDSA P-256 con SHA-256 hecha con la clave privada
 * del generador de licencias. Esta es la clave pública que llevan las apps (LicensePublicKey).
 */
export const LICENSE_PUBLIC_KEY =
  process.env.LICENSE_PUBLIC_KEY ??
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAELOz9Bh0Y5/nEw4gwtzWlT25JMQJfxh4IrMx5sBhliFS42jgNbaqzNRc4FuUdLevGMc45gw8gYNEDWUvNgsDoNg==';

const HEADER = '-----BEGIN COLMADO LICENSE-----';
const FOOTER = '-----END COLMADO LICENSE-----';

export interface License {
  serial: string;
  deviceCode: string;
  business: string;
  issuedOn: string;
  expiresOn: string;
  modules: string[];
}

export type LicenseCheck =
  | { status: 'valid'; license: License }
  | { status: 'expired'; license: License }
  | { status: 'wrong-device'; license: License }
  | { status: 'bad-signature' }
  | { status: 'invalid' };

/**
 * Forma comparable de un código de dispositivo, tolerante como DeviceCode.normalize en las apps:
 * mayúsculas, O → 0, I y L → 1, y sin espacios ni guiones.
 */
export function normalizeDeviceCode(code: string): string {
  return code.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^A-Z0-9]/g, '');
}

export function parsePayload(payload: Buffer): License | null {
  const fields = new Map<string, string>();
  for (const line of payload.toString('utf8').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) fields.set(line.slice(0, i), line.slice(i + 1));
  }
  if (fields.get('formato') !== 'colmado-licencia') return null;
  const serial = fields.get('serie');
  const deviceCode = fields.get('dispositivo');
  const business = fields.get('negocio');
  const issuedOn = fields.get('emitida');
  const expiresOn = fields.get('expira');
  if (!serial || !deviceCode || business === undefined || !issuedOn || !expiresOn) return null;
  const modules = (fields.get('modulos') ?? '').split(',').filter((m) => m.trim() !== '');
  return { serial, deviceCode, business, issuedOn, expiresOn, modules };
}

/**
 * Comprueba la licencia de un equipo: firma, que sea de ese equipo y que no haya vencido
 * ([today] en «AAAA-MM-DD»; vale hasta el final del día de vencimiento).
 */
export function checkLicense(text: string, deviceCode: string, today: string, publicKey = LICENSE_PUBLIC_KEY): LicenseCheck {
  const body = text.replace(HEADER, '').replace(FOOTER, '').replace(/\s+/g, '');
  const parts = body.split('.');
  if (parts.length !== 2) return { status: 'invalid' };
  let payload: Buffer;
  let signature: Buffer;
  try {
    payload = Buffer.from(parts[0], 'base64');
    signature = Buffer.from(parts[1], 'base64');
  } catch {
    return { status: 'invalid' };
  }
  let ok = false;
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    ok = verify('sha256', payload, key, signature);
  } catch {
    ok = false;
  }
  if (!ok) return { status: 'bad-signature' };
  const license = parsePayload(payload);
  if (!license) return { status: 'invalid' };
  if (normalizeDeviceCode(license.deviceCode) !== normalizeDeviceCode(deviceCode)) return { status: 'wrong-device', license };
  if (today > license.expiresOn) return { status: 'expired', license };
  return { status: 'valid', license };
}

export function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}
