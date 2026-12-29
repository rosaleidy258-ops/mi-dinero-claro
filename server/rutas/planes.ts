import { z } from 'zod';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { conflicto, ErrorApp, noEncontrado } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { planDe } from '../servicios/dominio.ts';
import { guardarSuscripcion, procesarEvento, type Evento, type Proveedor } from '../servicios/pagos.ts';

interface Sus { plan_codigo: string; estado: string; cliente_externo_id: string | null; suscripcion_externa_id: string | null }
const VIGENTE = ['activa', 'en_prueba', 'pago_pendiente'];

export function rutasPlanes(app: App, ctx: Contexto): void {
  const { bd, config: c } = ctx;
  const proveedor = (): Proveedor => {
    if (!ctx.pagos) throw new ErrorApp(503, 'pagos_no_configurados', 'Los pagos todavía no están habilitados. No se realizó ningún cobro.');
    return ctx.pagos;
  };
  app.get('/planes', async (req) => {
    const s = req.sesion;
    return bd.sistema(async (tx) => ({
      pagos_habilitados: !!ctx.pagos, planes: await filas(tx, 'SELECT * FROM planes WHERE activo ORDER BY orden'),
      plan_actual: s ? (await planDe(tx, s.userId)).codigo : null,
      suscripcion: s ? (await una(tx, 'SELECT plan_codigo,estado,periodo_fin,prueba_fin,cancelar_al_final FROM suscripciones WHERE user_id=$1', [s.userId])) ?? null : null,
      pagos: s ? await filas(tx, 'SELECT id,monto,moneda,estado,comprobante_url,pagado_en FROM pagos_suscripcion WHERE user_id=$1 ORDER BY pagado_en DESC LIMIT 36', [s.userId]) : [],
    }));
  });
  const mia = (userId: string) => bd.usuario(userId, (tx) => una<Sus>(tx, 'SELECT plan_codigo,estado,cliente_externo_id,suscripcion_externa_id FROM suscripciones'));

  app.post('/suscripcion/pagar', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const s = exigir(req), p = proveedor();
    if (s.esDemo) throw new ErrorApp(403, 'demo', 'Crea tu cuenta para suscribirte');
    const { plan: codigo } = z.object({ plan: z.string().max(40) }).parse(req.body);
    const previa = await mia(s.userId);
    if (previa && VIGENTE.includes(previa.estado)) throw conflicto('ya_suscrito', 'Ya tienes una suscripción. Cambia de plan desde “Administrar suscripción” para no pagar dos veces.');
    const { plan, correo } = await bd.sistema(async (tx) => ({
      plan: await una<{ codigo: string; nombre: string; precio: string; moneda: string; dias_prueba: number }>(tx, 'SELECT * FROM planes WHERE codigo=$1 AND activo AND precio>0', [codigo]),
      correo: (await una<{ correo: string }>(tx, 'SELECT correo FROM usuarios WHERE id=$1', [s.userId]))!.correo,
    }));
    if (!plan) throw noEncontrado('Ese plan');
    return { url: await p.iniciarPago({ userId: s.userId, correo, clienteId: previa?.cliente_externo_id ?? null, plan, diasPrueba: previa ? 0 : plan.dias_prueba, exito: `${c.APP_URL}/planes?pago=proceso`, cancelar: `${c.APP_URL}/planes?pago=cancelado` }) };
  });
  app.post('/suscripcion/portal', async (req) => {
    const s = exigir(req), p = proveedor(), m = await mia(s.userId);
    if (!m?.cliente_externo_id) throw noEncontrado('La suscripción');
    return { url: await p.portal(m.cliente_externo_id, `${c.APP_URL}/planes`) };
  });
  app.post('/suscripcion/cancelar', async (req) => {
    const s = exigir(req), p = proveedor(), m = await mia(s.userId);
    const { reanudar } = z.object({ reanudar: z.boolean().default(false) }).parse(req.body ?? {});
    if (!m?.suscripcion_externa_id || !VIGENTE.includes(m.estado)) throw noEncontrado('Una suscripción activa');
    await p.cancelarAlFinal(m.suscripcion_externa_id, !reanudar);
    const real = await p.consultar(m.suscripcion_externa_id);
    await bd.sistema((tx) => guardarSuscripcion(tx, p.nombre, real));
    return { ok: true };
  });

  // El webhook necesita el cuerpo crudo para comprobar la firma.
  app.register(async (w) => {
    w.removeAllContentTypeParsers();
    w.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 1024 * 1024 }, (_r, b, ok) => ok(null, b));
    w.post('/webhooks/stripe', async (req, res) => {
      const p = proveedor();
      let e: Evento;
      try { e = p.verificarWebhook(req.body as Buffer, String(req.headers['stripe-signature'] ?? '')); }
      catch { req.log.warn('webhook con firma no válida'); return res.status(400).send({ error: 'firma_no_valida' }); }
      return { resultado: await procesarEvento(bd, p, e) }; // si falla responde 500 y el proveedor reintenta
    });
  });
}
