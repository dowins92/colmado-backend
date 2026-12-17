import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { gunzipSync, gzipSync } from 'zlib';
import { decode, encode } from './sync-json';

/**
 * Cifrado de los mensajes, igual que SyncProtocol/SyncCrypto en las apps:
 * clave = SHA-256("colmado-sync:" + clave del negocio); AES-256-GCM; mensaje = IV (12) + cifrado + etiqueta (16).
 */
export function keyFor(token: string): Buffer {
  return createHash('sha256').update(`colmado-sync:${token}`, 'utf8').digest();
}

/**
 * [compress]: el texto va comprimido con gzip dentro del cifrado (las apps nuevas lo piden comprimiendo su
 * mensaje); así los paquetes grandes caben en los límites del servidor. Las apps viejas no lo usan.
 */
export function seal(key: Buffer, message: Record<string, unknown>, compress = false): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const text = Buffer.from(encode(message), 'utf8');
  const body = Buffer.concat([cipher.update(compress ? gzipSync(text) : text), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]);
}

/** El texto descifrado viene comprimido con gzip (empieza por 1f 8b; un JSON nunca empieza así). */
export function isGzip(b: Buffer): boolean {
  return b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
}

/** Descifra y lee el mensaje; lanza un error si la clave no es la del negocio o se alteró. */
export function open(key: Buffer, sealed: Buffer): Record<string, unknown> {
  return openWithInfo(key, sealed).message;
}

/** Como [open], y dice si venía comprimido (para responder igual). */
export function openWithInfo(key: Buffer, sealed: Buffer): { message: Record<string, unknown>; compressed: boolean } {
  if (sealed.length <= 12 + 16) throw new Error('Mensaje demasiado corto');
  const iv = sealed.subarray(0, 12);
  const tag = sealed.subarray(sealed.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(sealed.subarray(12, sealed.length - 16)), decipher.final()]);
  const compressed = isGzip(plain);
  const value = decode((compressed ? gunzipSync(plain) : plain).toString('utf8'));
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Mensaje no válido');
  return { message: value as Record<string, unknown>, compressed };
}
