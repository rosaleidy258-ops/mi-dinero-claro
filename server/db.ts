import pg from 'pg';
import type { Config } from './config.ts';

pg.types.setTypeParser(1082, (v) => v);          // DATE → 'YYYY-MM-DD'
pg.types.setTypeParser(1700, (v) => v);          // NUMERIC → texto exacto
pg.types.setTypeParser(20, (v) => Number(v));    // BIGINT solo se usa en ids y conteos

export type Tx = pg.PoolClient;
export interface BD {
  /** Transacción limitada por RLS a los datos de una persona. */
  usuario<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Transacción del sistema: autenticación, webhooks, tareas y administración. */
  sistema<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  cerrar(): Promise<void>;
}

export function opcionesPool(url: string, c: Pick<Config, 'BD_SSL' | 'BD_CA'>): pg.PoolConfig {
  return { connectionString: url, ssl: c.BD_SSL ? { rejectUnauthorized: true, ...(c.BD_CA ? { ca: c.BD_CA } : {}) } : undefined };
}

export function crearBD(c: Config): BD {
  const base = { max: 10, statement_timeout: 15000, idle_in_transaction_session_timeout: 30000, connectionTimeoutMillis: 8000 };
  const app = new pg.Pool({ ...opcionesPool(c.DATABASE_URL_APP, c), ...base });
  const sis = new pg.Pool({ ...opcionesPool(c.DATABASE_URL_SISTEMA, c), ...base });
  for (const p of [app, sis]) p.on('error', (e) => console.error('Conexión de base de datos perdida:', e.message));

  async function tx<T>(pool: pg.Pool, userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const cli = await pool.connect();
    let roto = false;
    try {
      await cli.query('BEGIN');
      if (userId) await cli.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const r = await fn(cli);
      await cli.query('COMMIT');
      return r;
    } catch (e) {
      await cli.query('ROLLBACK').catch(() => { roto = true; });
      throw e;
    } finally { cli.release(roto); }
  }
  return {
    usuario: (id, fn) => tx(app, id, fn),
    sistema: (fn) => tx(sis, null, fn),
    cerrar: async () => { await Promise.all([app.end(), sis.end()]); },
  };
}

export async function filas<T>(tx: Tx, sql: string, p: unknown[] = []): Promise<T[]> { return (await tx.query(sql, p)).rows as T[]; }
export async function una<T>(tx: Tx, sql: string, p: unknown[] = []): Promise<T | undefined> { return (await tx.query(sql, p)).rows[0] as T | undefined; }
