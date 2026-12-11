import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { decode, encode } from './sync-json';

/**
 * Cifrado de los mensajes, igual que SyncProtocol/SyncCrypto en las apps:
 * clave = SHA-256("colmado-sync:" + clave del negocio); AES-256-GCM; mensaje = IV (12) + cifrado + etiqueta (16).
 */
export function keyFor(token: string): Buffer {
  return createHash('sha256').update(`colmado-sync:${token}`, 'utf8').digest();
}

export function seal(key: Buffer, message: Record<string, unknown>): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(Buffer.from(encode(message), 'utf8')), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]);
}

/** Descifra y lee el mensaje; lanza un error si la clave no es la del negocio o se alteró. */
export function open(key: Buffer, sealed: Buffer): Record<string, unknown> {
  if (sealed.length <= 12 + 16) throw new Error('Mensaje demasiado corto');
  const iv = sealed.subarray(0, 12);
  const tag = sealed.subarray(sealed.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(sealed.subarray(12, sealed.length - 16)), decipher.final()]);
  const value = decode(plain.toString('utf8'));
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Mensaje no válido');
  return value as Record<string, unknown>;
}
