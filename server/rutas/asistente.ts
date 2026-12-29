import type { App, Contexto } from '../app.ts';
import { Pregunta } from '../../shared/esquemas.ts';
import { filas, una, type Tx } from '../db.ts';
import { ErrorApp } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { contextoAsistente } from '../servicios/contexto-asistente.ts';
import { hoyDe, perfilDe, planDe } from '../servicios/dominio.ts';
import type { Turno } from '../servicios/ia.ts';
import { responderConReglas } from '../servicios/reglas.ts';

export function rutasAsistente(app: App, ctx: Contexto): void {
  const { bd, config: c } = ctx;
  async function estado(tx: Tx, userId: string, esDemo: boolean) {
    const [plan, p, hoy] = [await planDe(tx, userId), await perfilDe(tx, userId), await hoyDe(tx, userId, ctx.hoy)];
    const usadas = (await una<{ n: number }>(tx, "SELECT count(*) n FROM asistente_uso WHERE user_id=$1 AND creado_en >= date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2", [userId, p.zona_horaria]))!.n;
    // La demo nunca gasta IA: es anónima y sería una puerta abierta a costos.
    const motivo = esDemo ? 'demo' : !ctx.ia ? 'no_configurada' : !plan.asistente_ia ? 'plan' : !p.ia_consentida_en ? 'consentimiento' : null;
    return { hoy, limite: plan.consultas_mes, usadas, ia: motivo === null, motivo };
  }
  app.get('/asistente', async (req) => {
    const s = exigir(req);
    return bd.usuario(s.userId, async (tx) => ({ ...(await estado(tx, s.userId, s.esDemo)),
      mensajes: (await filas(tx, 'SELECT id,rol,contenido,motor,creado_en FROM asistente_mensajes ORDER BY id DESC LIMIT 60')).reverse() }));
  });
  app.delete('/asistente', async (req) => {
    const s = exigir(req);
    await bd.usuario(s.userId, (tx) => tx.query('DELETE FROM asistente_mensajes WHERE user_id=$1', [s.userId]));
    return { ok: true };
  });

  app.post('/asistente', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const s = exigir(req);
    const { pregunta } = Pregunta.parse(req.body);
    const { e, datos, historial } = await bd.usuario(s.userId, async (tx) => {
      const e = await estado(tx, s.userId, s.esDemo);
      const h = e.ia ? (await filas<Turno>(tx, 'SELECT rol,contenido FROM asistente_mensajes ORDER BY id DESC LIMIT 6')).reverse() : [];
      return { e, datos: await contextoAsistente(tx, s.userId, e.hoy), historial: h };
    });
    // Reserva la consulta ANTES de llamar al modelo y con bloqueo: varias peticiones a la vez no superan el límite.
    const reserva = await bd.sistema(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 7))', [s.userId]);
      const zona = (await perfilDe(tx, s.userId)).zona_horaria;
      const n = (await una<{ n: number }>(tx, "SELECT count(*) n FROM asistente_uso WHERE user_id=$1 AND creado_en >= date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2", [s.userId, zona]))!.n;
      if (n >= e.limite) throw new ErrorApp(402, 'limite_consultas', `Usaste tus ${e.limite} consultas de este mes. Se renuevan el día 1.`);
      const gasto = e.ia ? (await una<{ x: boolean }>(tx, "SELECT coalesce(sum(costo_usd),0) >= $1::numeric x FROM asistente_uso WHERE creado_en >= date_trunc('month', now())", [c.IA_TOPE_USD_MES]))!.x : false;
      const motor = e.ia && !gasto ? 'ia' : 'reglas';
      const { id } = (await una<{ id: number }>(tx, 'INSERT INTO asistente_uso (user_id,motor) VALUES ($1,$2) RETURNING id', [s.userId, motor]))!;
      return { id, motor, tope: gasto };
    });
    let texto: string;
    if (reserva.motor === 'ia') {
      try {
        const r = await ctx.ia!.responder(pregunta, historial, datos);
        texto = r.texto;
        // Costo en micro-USD con enteros: tokens × precio por millón.
        const micro = Math.ceil(r.entrada * c.IA_USD_ENTRADA_MTOK + r.salida * c.IA_USD_SALIDA_MTOK);
        await bd.sistema((tx) => tx.query('UPDATE asistente_uso SET tokens_entrada=$2,tokens_salida=$3,costo_usd=$4::numeric/1000000 WHERE id=$1', [reserva.id, r.entrada, r.salida, micro]));
      } catch (err) { // una falla del proveedor no consume la cuota de la persona
        await bd.sistema((tx) => tx.query('DELETE FROM asistente_uso WHERE id=$1', [reserva.id]));
        throw err;
      }
    } else texto = await bd.usuario(s.userId, (tx) => responderConReglas(tx, s.userId, pregunta, datos));
    await bd.usuario(s.userId, (tx) => tx.query("INSERT INTO asistente_mensajes (user_id,rol,contenido,motor) VALUES ($1,'usuario',$2,NULL),($1,'asistente',$3,$4)", [s.userId, pregunta, texto, reserva.motor]));
    return { respuesta: texto, motor: reserva.motor };
  });
}
