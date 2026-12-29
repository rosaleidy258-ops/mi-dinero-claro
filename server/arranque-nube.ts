/**
 * Arranque para plataformas administradas (Render y similares): aplica migraciones y después inicia la app.
 * Necesita DATABASE_URL_DUENO, CLAVE_BD_APP y CLAVE_BD_SISTEMA; con ellas forma las direcciones de los dos usuarios limitados.
 */
import pg from 'pg';
import { migrar } from './migrar.ts';

const e = process.env, { DATABASE_URL_DUENO: dueno, CLAVE_BD_APP, CLAVE_BD_SISTEMA } = e;
if (!dueno || !CLAVE_BD_APP || !CLAVE_BD_SISTEMA) { console.error('Define DATABASE_URL_DUENO, CLAVE_BD_APP y CLAVE_BD_SISTEMA'); process.exit(1); }
const como = (usuario: string, clave: string) => { const u = new URL(dueno); u.username = usuario; u.password = encodeURIComponent(clave); return u.href; };
e.DATABASE_URL_APP = como('mdc_app', CLAVE_BD_APP);
e.DATABASE_URL_SISTEMA = como('mdc_sistema', CLAVE_BD_SISTEMA);
e.APP_URL ||= e.RENDER_EXTERNAL_URL;
if (e.PORT) e.PUERTO ||= e.PORT;
const ssl = e.BD_SSL === 'true' ? { rejectUnauthorized: true, ...(e.BD_CA ? { ca: e.BD_CA } : {}) } : undefined;

const hechas = await migrar(dueno, e.DATABASE_URL_APP, e.DATABASE_URL_SISTEMA, ssl);
console.log(hechas.length ? `Migraciones aplicadas: ${hechas.join(', ')}` : 'La base de datos ya estaba al día.');

// Sin terminal en el plan gratuito: ADMIN_CORREO da el rol de administrador a una cuenta que ya exista.
if (e.ADMIN_CORREO) {
  const cli = new pg.Client({ connectionString: e.DATABASE_URL_SISTEMA, ssl });
  await cli.connect();
  const n = (await cli.query("UPDATE usuarios SET rol='admin' WHERE correo=$1 AND NOT es_demo", [e.ADMIN_CORREO.trim().toLowerCase()])).rowCount;
  await cli.end();
  console.log(n ? 'ADMIN_CORREO: cuenta con rol de administrador.' : 'ADMIN_CORREO: todavía no existe esa cuenta. Regístrate y vuelve a desplegar.');
}
// La app no necesita la credencial del dueño.
delete e.DATABASE_URL_DUENO; delete e.CLAVE_BD_APP; delete e.CLAVE_BD_SISTEMA;
await import('./index.ts');
