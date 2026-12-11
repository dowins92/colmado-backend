/** Secreto de los tokens: obligatorio en producción. */
export function jwtSecret(): string {
  const s = process.env.JWT_SECRET;
  if (!s && process.env.NODE_ENV === 'production') throw new Error('Falta JWT_SECRET');
  return s ?? 'solo-para-desarrollo';
}
