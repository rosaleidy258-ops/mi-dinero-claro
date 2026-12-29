/** Aplica migraciones pendientes y crea los dos roles limitados que usa la aplicación. */
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

const dir = new URL('../db/migraciones/', import.meta.url);

export async function migrar(urlDueno: string, urlApp: string, urlSistema: string, ssl?: pg.ClientConfig['ssl']): Promise<string[]> {
  const cli = new pg.Client({ connectionString: urlDueno, ssl });
  await cli.connect();
  const hechas: string[] = [];
  try {
    await cli.query('SELECT pg_advisory_lock(727001)');
    for (const [rol, url] of [['mdc_app', urlApp], ['mdc_sistema', urlSistema]] as const) {
      const u = new URL(url);
      if (decodeURIComponent(u.username).split('.')[0] !== rol) throw new Error(`La URL de ${rol} debe usar el usuario ${rol}`);
      const clave = decodeURIComponent(u.password);
      if (!clave) throw new Error(`Falta la contraseña de ${rol} en su URL`);
      const existe = (await cli.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [rol])).rowCount;
      await cli.query(`${existe ? 'ALTER' : 'CREATE'} ROLE ${rol} LOGIN PASSWORD ${cli.escapeLiteral(clave)}`);
    }
    await cli.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await cli.query('CREATE TABLE IF NOT EXISTS migraciones (nombre text PRIMARY KEY, en timestamptz NOT NULL DEFAULT now())');
    const previas = new Set((await cli.query('SELECT nombre FROM migraciones')).rows.map((r) => r.nombre));
    for (const f of (await readdir(dir)).filter((x) => x.endsWith('.sql')).sort()) {
      if (previas.has(f)) continue;
      await cli.query('BEGIN');
      try {
        await cli.query(await readFile(new URL(f, dir), 'utf8'));
        await cli.query('INSERT INTO migraciones (nombre) VALUES ($1)', [f]);
        await cli.query('COMMIT');
        hechas.push(f);
      } catch (e) { await cli.query('ROLLBACK'); throw e; }
    }
    return hechas;
  } finally { await cli.end(); }
}

if (import.meta.main ?? process.argv[1]?.endsWith('migrar.ts')) {
  const { DATABASE_URL_DUENO: d, DATABASE_URL_APP: a, DATABASE_URL_SISTEMA: s, BD_SSL, BD_CA } = process.env;
  if (!d || !a || !s) { console.error('Define DATABASE_URL_DUENO, DATABASE_URL_APP y DATABASE_URL_SISTEMA'); process.exit(1); }
  const ssl = BD_SSL === 'true' ? { rejectUnauthorized: true, ...(BD_CA ? { ca: BD_CA } : {}) } : undefined;
  const h = await migrar(d, a, s, ssl);
  console.log(h.length ? `Migraciones aplicadas: ${h.join(', ')}` : 'La base de datos ya estaba al día.');
}
