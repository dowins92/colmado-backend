/**
 * JSON de los paquetes de sincronización, compatible con SyncJson de las apps (Kotlin).
 *
 * Las apps solo guardan enteros (milésimas, céntimos, milisegundos) y textos, así que los números se
 * escriben siempre como enteros. La codificación de los textos es la misma que en Kotlin, porque el
 * texto canónico de una fila decide los empates entre dispositivos y debe salir igual en todos.
 */
export type SyncValue = null | string | number | boolean | SyncValue[] | { [key: string]: SyncValue };
export type SyncRow = Record<string, SyncValue>;

export function encode(value: unknown): string {
  const out: string[] = [];
  write(out, value);
  return out.join('');
}

export function decode(text: string): unknown {
  return JSON.parse(text);
}

function write(out: string[], v: unknown): void {
  if (v === null || v === undefined) {
    out.push('null');
  } else if (typeof v === 'string') {
    str(out, v);
  } else if (typeof v === 'boolean') {
    out.push(v ? 'true' : 'false');
  } else if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`Número no válido: ${v}`);
    out.push(Number.isInteger(v) ? String(v) : kotlinDouble(v));
  } else if (typeof v === 'bigint') {
    out.push(v.toString());
  } else if (Array.isArray(v)) {
    out.push('[');
    v.forEach((item, i) => {
      if (i > 0) out.push(',');
      write(out, item);
    });
    out.push(']');
  } else if (typeof v === 'object') {
    out.push('{');
    Object.entries(v as Record<string, unknown>).forEach(([k, item], i) => {
      if (i > 0) out.push(',');
      str(out, k);
      out.push(':');
      write(out, item);
    });
    out.push('}');
  } else {
    throw new Error(`Tipo no admitido en JSON: ${typeof v}`);
  }
}

function kotlinDouble(v: number): string {
  const s = String(v);
  return s.includes('.') || s.includes('e') || s.includes('E') ? s : `${s}.0`;
}

function str(out: string[], s: string): void {
  let r = '"';
  for (const c of s) {
    const code = c.charCodeAt(0);
    if (c === '"') r += '\\"';
    else if (c === '\\') r += '\\\\';
    else if (c === '\n') r += '\\n';
    else if (c === '\r') r += '\\r';
    else if (c === '\t') r += '\\t';
    else if (code < 0x20) r += '\\u' + code.toString(16).padStart(4, '0');
    else r += c;
  }
  out.push(r + '"');
}

/** Texto fijo de una fila (claves de primer nivel ordenadas), como canonical() en SyncEngine. */
export function canonical(row: Record<string, unknown>): string {
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(row).sort(compareUtf16)) sorted[k] = row[k];
  return encode(sorted);
}

/** Comparación de textos como String.compareTo de Kotlin (unidades UTF-16). */
export function compareUtf16(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
