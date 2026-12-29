/** Crea una base de datos nueva para las pruebas de integración y la elimina al terminar. */
import pg from 'pg';
import { migrar } from '../server/migrar.ts';

export default async function () {
  const base = process.env['PRUEBAS_BD_URL'] ?? 'postgres://postgres@127.0.0.1:5433/postgres';
  const nombre = `mdc_pruebas_${process.pid}`;
  const cli = new pg.Client({ connectionString: base });
  try { await cli.connect(); } catch { throw new Error('Las pruebas necesitan PostgreSQL. Ejecuta scripts/bd-local.sh o define PRUEBAS_BD_URL.'); }
  await cli.query(`CREATE DATABASE ${nombre}`);
  const u = (user?: string) => { const x = new URL(base); x.pathname = '/' + nombre; if (user) { x.username = user; x.password = 'solo-pruebas-locales'; } return x.toString(); };
  Object.assign(process.env, { BD_DUENO: u(), DATABASE_URL_APP: u('mdc_app'), DATABASE_URL_SISTEMA: u('mdc_sistema') });
  await migrar(u(), u('mdc_app'), u('mdc_sistema'));
  return async () => { await cli.query(`DROP DATABASE ${nombre} WITH (FORCE)`); await cli.end(); };
}
