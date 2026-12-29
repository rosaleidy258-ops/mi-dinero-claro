/**
 * Suscripciones mediante un proveedor externo. La app nunca ve datos de tarjetas y nunca da por hecho un pago:
 * el plan solo cambia cuando el proveedor lo confirma (webhook firmado + consulta del estado real).
 */
import Stripe from 'stripe';
import type { Config } from '../config.ts';
import { una, type BD, type Tx } from '../db.ts';

export interface EstadoSuscripcion {
  externaId: string; clienteId: string; userId: string | null; planCodigo: string | null; estado: 'incompleta' | 'en_prueba' | 'activa' | 'pago_pendiente' | 'cancelada';
  periodoFin: Date | null; pruebaFin: Date | null; cancelarAlFinal: boolean;
}
export interface PagoFactura { facturaId: string; monto: string; moneda: string; estado: 'pagado' | 'fallido'; url: string | null; en: Date }
export interface Evento { id: string; tipo: string; suscripcionId: string | null; factura: PagoFactura | null }
export interface Proveedor {
  nombre: string;
  iniciarPago(d: { userId: string; correo: string; clienteId: string | null; plan: { codigo: string; nombre: string; precio: string; moneda: string }; diasPrueba: number; exito: string; cancelar: string }): Promise<string>;
  portal(clienteId: string, volver: string): Promise<string>;
  cancelarAlFinal(id: string, cancelar: boolean): Promise<void>;
  cancelarYa(id: string): Promise<void>;
  consultar(id: string): Promise<EstadoSuscripcion>;
  /** Lanza si la firma no es válida. */
  verificarWebhook(cuerpo: Buffer, firma: string): Evento;
}

const ESTADO: Record<string, EstadoSuscripcion['estado']> = { trialing: 'en_prueba', active: 'activa', past_due: 'pago_pendiente', incomplete: 'incompleta', unpaid: 'cancelada', paused: 'cancelada', canceled: 'cancelada', incomplete_expired: 'cancelada' };
const idDe = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : x?.id ?? null);
/** Unidades menores → texto decimal, sin flotantes. Las monedas admitidas usan 2 decimales. */
const deMenores = (n: number) => { const s = String(Math.abs(n)).padStart(3, '0'); return `${n < 0 ? '-' : ''}${s.slice(0, -2)}.${s.slice(-2)}`; };

export function crearStripe(c: Pick<Config, 'STRIPE_SECRET_KEY' | 'STRIPE_WEBHOOK_SECRET'>): Proveedor | null {
  if (!c.STRIPE_SECRET_KEY || !c.STRIPE_WEBHOOK_SECRET) return null;
  const s = new Stripe(c.STRIPE_SECRET_KEY, { timeout: 20000, maxNetworkRetries: 2 }), secreto = c.STRIPE_WEBHOOK_SECRET;
  return {
    nombre: 'stripe',
    async iniciarPago(d) {
      const ses = await s.checkout.sessions.create({
        mode: 'subscription', locale: 'es', client_reference_id: d.userId, success_url: d.exito, cancel_url: d.cancelar,
        ...(d.clienteId ? { customer: d.clienteId } : { customer_email: d.correo }),
        // El precio sale de la tabla `planes`: cambiarlo allí afecta solo a suscripciones nuevas.
        line_items: [{ quantity: 1, price_data: { currency: d.plan.moneda.toLowerCase(), unit_amount: Number(d.plan.precio.replace('.', '')), recurring: { interval: 'month' }, product_data: { name: `Mi Dinero Claro · ${d.plan.nombre}` } } }],
        subscription_data: { metadata: { user_id: d.userId, plan: d.plan.codigo }, ...(d.diasPrueba ? { trial_period_days: d.diasPrueba } : {}) },
      });
      if (!ses.url) throw new Error('El proveedor no devolvió la página de pago');
      return ses.url;
    },
    portal: async (cliente, volver) => (await s.billingPortal.sessions.create({ customer: cliente, return_url: volver })).url,
    cancelarAlFinal: async (id, v) => { await s.subscriptions.update(id, { cancel_at_period_end: v }); },
    cancelarYa: async (id) => { await s.subscriptions.cancel(id); },
    async consultar(id) {
      const x = await s.subscriptions.retrieve(id);
      const fin = x.items.data[0]?.current_period_end;
      return { externaId: x.id, clienteId: idDe(x.customer)!, userId: x.metadata['user_id'] ?? null, planCodigo: x.metadata['plan'] ?? null, estado: ESTADO[x.status] ?? 'incompleta',
        periodoFin: fin ? new Date(fin * 1000) : null, pruebaFin: x.trial_end ? new Date(x.trial_end * 1000) : null, cancelarAlFinal: x.cancel_at_period_end || !!x.cancel_at };
    },
    verificarWebhook(cuerpo, firma) {
      const e = s.webhooks.constructEvent(cuerpo, firma, secreto);
      if (e.type.startsWith('customer.subscription.')) return { id: e.id, tipo: e.type, suscripcionId: (e.data.object as Stripe.Subscription).id, factura: null };
      if (e.type === 'checkout.session.completed') return { id: e.id, tipo: e.type, suscripcionId: idDe((e.data.object as Stripe.Checkout.Session).subscription), factura: null };
      if (e.type === 'invoice.paid' || e.type === 'invoice.payment_failed') {
        const f = e.data.object as Stripe.Invoice, ok = e.type === 'invoice.paid';
        return { id: e.id, tipo: e.type, suscripcionId: idDe(f.parent?.subscription_details?.subscription),
          factura: { facturaId: f.id!, monto: deMenores(ok ? f.amount_paid : f.amount_due), moneda: f.currency.toUpperCase(), estado: ok ? 'pagado' : 'fallido', url: f.hosted_invoice_url ?? null, en: new Date(e.created * 1000) } };
      }
      return { id: e.id, tipo: e.type, suscripcionId: null, factura: null };
    },
  };
}

export async function guardarSuscripcion(tx: Tx, proveedor: string, x: EstadoSuscripcion): Promise<string | null> {
  if (!x.userId || !x.planCodigo) return null;
  if (!(await una(tx, 'SELECT 1 FROM usuarios WHERE id::text=$1', [x.userId])) || !(await una(tx, 'SELECT 1 FROM planes WHERE codigo=$1', [x.planCodigo]))) return null;
  // Un aviso tardío de una suscripción vieja cancelada no debe pisar a la vigente.
  await tx.query(`INSERT INTO suscripciones (user_id,plan_codigo,estado,proveedor,cliente_externo_id,suscripcion_externa_id,periodo_fin,prueba_fin,cancelar_al_final)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (user_id) DO UPDATE SET plan_codigo=EXCLUDED.plan_codigo, estado=EXCLUDED.estado, proveedor=EXCLUDED.proveedor, cliente_externo_id=EXCLUDED.cliente_externo_id,
      suscripcion_externa_id=EXCLUDED.suscripcion_externa_id, periodo_fin=EXCLUDED.periodo_fin, prueba_fin=EXCLUDED.prueba_fin, cancelar_al_final=EXCLUDED.cancelar_al_final, actualizado_en=now()
    WHERE suscripciones.suscripcion_externa_id = EXCLUDED.suscripcion_externa_id OR EXCLUDED.estado NOT IN ('cancelada','incompleta') OR suscripciones.estado IN ('cancelada','incompleta')`,
    [x.userId, x.planCodigo, x.estado, proveedor, x.clienteId, x.externaId, x.periodoFin, x.pruebaFin, x.cancelarAlFinal]);
  return x.userId;
}

/** Idempotente: el proveedor puede reenviar o desordenar eventos, por eso siempre se guarda el estado consultado y no el del evento. */
export async function procesarEvento(bd: BD, p: Proveedor, e: Evento): Promise<'procesado' | 'repetido' | 'ignorado'> {
  if (!e.suscripcionId) return 'ignorado';
  const yaEsta = await bd.sistema((tx) => una(tx, 'SELECT 1 FROM eventos_webhook WHERE id=$1', [e.id]));
  if (yaEsta) return 'repetido';
  return bd.sistema(async (tx) => {
    // Se consulta con el bloqueo tomado: dos eventos simultáneos no pueden guardar un estado viejo encima de uno nuevo.
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 9))', [e.suscripcionId]);
    const n = await tx.query('INSERT INTO eventos_webhook (id,proveedor,tipo) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [e.id, p.nombre, e.tipo]);
    if (!n.rowCount) return 'repetido';
    const user = await guardarSuscripcion(tx, p.nombre, await p.consultar(e.suscripcionId!));
    if (user && e.factura && e.factura.monto !== '0.00') {
      await tx.query(`INSERT INTO pagos_suscripcion (user_id,factura_externa_id,monto,moneda,estado,comprobante_url,pagado_en) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (factura_externa_id) DO UPDATE SET estado=EXCLUDED.estado, monto=EXCLUDED.monto, comprobante_url=EXCLUDED.comprobante_url, pagado_en=EXCLUDED.pagado_en WHERE pagos_suscripcion.estado<>'pagado'`,
        [user, e.factura.facturaId, e.factura.monto, e.factura.moneda, e.factura.estado, e.factura.url, e.factura.en]);
      if (e.factura.estado === 'fallido') await tx.query(`INSERT INTO notificaciones (user_id,tipo,titulo,mensaje,enlace,clave) VALUES ($1,'suscripcion','No se pudo cobrar tu suscripción','Actualiza tu método de pago para conservar tu plan.','/planes',$2) ON CONFLICT DO NOTHING`, [user, `fallo:${e.factura.facturaId}`]);
    }
    return 'procesado';
  });
}
