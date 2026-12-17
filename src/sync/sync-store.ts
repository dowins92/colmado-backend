/** Una fila guardada en la nube con su número de cambio. */
export interface StoredRow {
  table: string;
  key: string;
  data: Record<string, unknown>;
  seq: number;
}

/** Datos de un equipo del negocio guardados en la nube. */
export interface DeviceInfo {
  code: string;
  receivedSeq: number;
}

/**
 * Lo que el hub necesita de la base, dentro de una transacción del negocio (con su bloqueo, para que
 * dos equipos que sincronizan a la vez no se pisen).
 */
export interface SyncStore {
  getRow(table: string, key: string): Promise<Record<string, unknown> | null>;
  /** Guarda (o reemplaza) la fila con un número de cambio nuevo y lo devuelve. */
  putRow(table: string, key: string, data: Record<string, unknown>): Promise<number>;
  /** Filas con número de cambio mayor que [seq], en orden; como mucho [limit] si se indica. */
  rowsSince(seq: number, limit?: number): Promise<StoredRow[]>;
  allRows(): Promise<StoredRow[]>;
  /** Último número de cambio del negocio (0 si no hay). */
  maxSeq(): Promise<number>;
  rowsOf(table: string): Promise<Record<string, unknown>[]>;
  device(code: string): Promise<DeviceInfo | null>;
  setReceived(code: string, seq: number): Promise<void>;
}
