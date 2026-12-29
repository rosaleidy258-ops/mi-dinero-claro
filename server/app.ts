import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import estaticos from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { Config } from './config.ts';
import type { Cartero } from './correo.ts';
import type { BD } from './db.ts';
import { ErrorApp } from './errores.ts';
import { ipCliente, leerSesion } from './seguridad.ts';
import type { Proveedor } from './servicios/pagos.ts';
import type { MotorIA } from './servicios/ia.ts';
import { rutasAuth } from './rutas/auth.ts';
import { rutasPerfil } from './rutas/perfil.ts';
import { rutasCuentas } from './rutas/cuentas.ts';
import { rutasMovimientos } from './rutas/movimientos.ts';
import { rutasPresupuestos } from './rutas/presupuestos.ts';
import { rutasDeudas } from './rutas/deudas.ts';
import { rutasMetas } from './rutas/metas.ts';
import { rutasRecordatorios } from './rutas/recordatorios.ts';
import { rutasPanel } from './rutas/panel.ts';
import { rutasReportes } from './rutas/reportes.ts';
import { rutasAsistente } from './rutas/asistente.ts';
import { rutasPlanes } from './rutas/planes.ts';
import { rutasAdmin } from './rutas/admin.ts';

export interface Contexto { bd: BD; config: Config; cartero: Cartero; pagos: Proveedor | null; ia: MotorIA | null; hoy?: string }
export type App = FastifyInstance;

export async function crearApp(ctx: Contexto): Promise<App> {
  const { config: c, bd } = ctx;
  const app = Fastify({
    logger: c.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'] },
    trustProxy: c.PROXY_CONFIABLE, bodyLimit: 128 * 1024, genReqId: () => randomUUID().slice(0, 8),
  });

  // Fuera de producción se acepta también el propio servidor local: el proxy de Codespaces reescribe Origin a localhost.
  const origenes = new Set([new URL(c.APP_URL).origin, ...(c.NODE_ENV === 'production' ? [] : [`http://localhost:${c.PUERTO}`, `https://localhost:${c.PUERTO}`])]);
  await app.register(helmet, {
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'"],
      connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"],
      upgradeInsecureRequests: c.NODE_ENV === 'production' ? [] : null,
    } },
    hsts: c.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'same-origin' },
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true, max: c.NODE_ENV === 'test' ? 100000 : 300, timeWindow: '1 minute',
    // Después de leer la sesión, para contar por persona: en redes móviles muchas personas comparten una misma IP.
    hook: 'preHandler', keyGenerator: (r) => r.sesion?.userId ?? ipCliente(c, r), allowList: (r) => !r.url.startsWith('/api/'),
    errorResponseBuilder: (_r, x) => new ErrorApp(429, 'demasiadas_solicitudes', `Demasiados intentos. Prueba de nuevo en ${x.after}.`),
  });

  app.decorateRequest('sesion', null);
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/') || req.url.startsWith('/api/webhooks/')) return;
    // CSRF: además de SameSite=Lax, toda escritura exige una cabecera que otro sitio no puede enviar sin CORS.
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origen = req.headers.origin;
      if (req.headers['x-mdc'] !== '1' || (origen && !origenes.has(origen))) throw new ErrorApp(403, 'origen_no_valido', 'Solicitud rechazada');
    }
    req.sesion = await leerSesion(bd, c, req);
  });
  app.addHook('onSend', async (req, res) => { if (req.url.startsWith('/api/')) res.header('Cache-Control', 'no-store'); });

  app.setErrorHandler(async (e: Error & { statusCode?: number; code?: string; constraint?: string }, req, res) => {
    if (e instanceof ErrorApp) return res.status(e.estado).send({ error: e.codigo, mensaje: e.message, ...e.extra });
    if (e instanceof ZodError) {
      const campos: Record<string, string> = {};
      for (const i of e.issues) campos[i.path.join('.') || '_'] ??= i.message.startsWith('Invalid') || i.message.startsWith('Unrecognized') || i.message.startsWith('Too ') ? 'Este campo es obligatorio o no es válido' : i.message;
      return res.status(400).send({ error: 'validacion', mensaje: Object.values(campos)[0], campos });
    }
    if (e.code === '23503') return res.status(400).send({ error: 'referencia', mensaje: 'La cuenta, categoría o registro seleccionado no existe' });
    if (e.code === '23505' && e.constraint?.includes('nombre_uq')) return res.status(409).send({ error: 'duplicado', mensaje: 'Ya existe uno con ese nombre', campos: { nombre: 'Ya existe uno con ese nombre' } });
    if (e.code === '23514' || e.code === '22003') return res.status(400).send({ error: 'validacion', mensaje: 'Los datos no cumplen las reglas de la cuenta' });
    if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).send({ error: 'solicitud', mensaje: 'La solicitud no es válida' });
    req.log.error({ err: e }, 'error no controlado');
    // Se registra la plantilla de la ruta, no la URL: así no se guardan búsquedas ni identificadores.
    await bd.sistema((tx) => tx.query('INSERT INTO registro_errores (referencia,ruta,mensaje,pila) VALUES ($1,$2,$3,$4)',
      [req.id, `${req.method} ${req.routeOptions.url ?? '?'}`, e.message.slice(0, 500), e.stack?.slice(0, 4000)])).catch(() => {});
    return res.status(500).send({ error: 'interno', mensaje: 'Algo falló de nuestro lado. Inténtalo de nuevo.', referencia: req.id });
  });

  app.get('/api/salud', async () => { await bd.sistema((tx) => tx.query('SELECT 1')); return { ok: true }; });
  app.get('/api/config', async () => ({
    demo: c.DEMO_HABILITADO, correo: ctx.cartero.configurado || c.NODE_ENV !== 'production', pagos: !!ctx.pagos, ia: !!ctx.ia, soporte: c.CORREO_SOPORTE ?? null,
    monedas: await bd.sistema(async (tx) => (await tx.query('SELECT codigo,nombre,simbolo FROM monedas WHERE activa ORDER BY codigo<>\'DOP\', nombre')).rows),
  }));

  for (const r of [rutasAuth, rutasPerfil, rutasCuentas, rutasMovimientos, rutasPresupuestos, rutasDeudas, rutasMetas, rutasRecordatorios,
    rutasPanel, rutasReportes, rutasAsistente, rutasPlanes, rutasAdmin]) await app.register(async (i) => r(i, ctx), { prefix: '/api' });

  const web = fileURLToPath(new URL('../web/dist/', import.meta.url));
  const hayWeb = existsSync(web + 'index.html');
  if (hayWeb) await app.register(estaticos, { root: web, setHeaders: (r, ruta) => { r.header('Cache-Control', ruta.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'); }, cacheControl: false });
  app.setNotFoundHandler((req, res) => {
    if (hayWeb && req.method === 'GET' && !req.url.startsWith('/api/') && !/\.\w+$/.test(req.url.split('?')[0]!)) return res.sendFile('index.html');
    return res.status(404).send({ error: 'no_encontrado', mensaje: 'No encontramos lo que buscas' });
  });
  return app;
}
