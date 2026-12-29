import type { FastifyBaseLogger } from 'fastify';
import { formatear } from '../../shared/dinero.ts';
import { diasEntre, hoyEn, sumarDias, type Fecha } from '../../shared/fechas.ts';
import type { Contexto } from '../app.ts';
import { filas, type Tx } from '../db.ts';
import { borrarUsuario } from './alta.ts';
import { metasDe, presupuestoDe } from './analisis.ts';
import { compromisos, perfilDe } from './dominio.ts';

/** Crea los avisos que falten. La clave única hace que cada aviso exista una sola vez, sin importar cuántas veces se ejecute. */
export async function generarNotificaciones(tx: Tx, userId: string, hoy: Fecha): Promise<void> {
  const p = await perfilDe(tx, userId), $ = (v: string) => formatear(v, p.moneda);
  const avisar = (tipo: string, titulo: string, mensaje: string, enlace: string, clave: string) =>
    tx.query('INSERT INTO notificaciones (user_id,tipo,titulo,mensaje,enlace,clave) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id,clave) DO NOTHING', [userId, tipo, titulo, mensaje, enlace, clave]);
  if (p.notif_pagos) for (const c of await compromisos(tx, userId, sumarDias(hoy, -60), sumarDias(hoy, 30), hoy)) {
    if (!c.avisar) continue;
    const d = diasEntre(hoy, c.fecha);
    if (c.estado === 'vencido') await avisar('pago_vencido', `${c.nombre} está vencido`, `Venció hace ${-d} día${d === -1 ? '' : 's'}: ${$(c.monto)}.`, '/calendario', `vencido:${c.recordatorio_id}:${c.fecha}`);
    else if (c.estado === 'pendiente' && d <= c.dias_aviso) await avisar('pago_proximo', `${c.nombre} vence ${d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`}`, `Monto: ${$(c.monto)}.`, '/calendario', `proximo:${c.recordatorio_id}:${c.fecha}`);
  }
  if (p.notif_presupuesto) for (const per of ['mensual', 'quincenal'] as const) {
    const b = await presupuestoDe(tx, userId, per, hoy, hoy);
    if (!b) continue;
    const nombre = per === 'mensual' ? 'del mes' : 'de la quincena';
    for (const x of [{ ...b, id: 'total', nombre: `Tu presupuesto ${nombre}`, limite: b.monto_total }, ...b.categorias.map((c) => ({ ...c, id: c.categoria_id }))]) {
      if (x.estado === 'bien') continue;
      await avisar('presupuesto', x.estado === 'excedido' ? `${x.nombre}: pasaste el límite` : `${x.nombre}: vas por ${x.porcentaje} %`, `${$(x.gastado)} de ${$(x.limite)} en el presupuesto ${nombre}.`, `/presupuestos?p=${per}`, `presupuesto:${b.id}:${x.id}:${x.estado}`);
    }
  }
  for (const m of await metasDe(tx, userId, hoy)) if (m.faltante === '0.00') await avisar('meta', `¡Completaste tu meta ${m.nombre}!`, `Reuniste ${$(m.acumulado)}.`, `/metas/${m.id}`, `meta:${m.id}:${m.monto_objetivo}`);
}

export async function ejecutarTareas(ctx: Contexto, log?: FastifyBaseLogger): Promise<void> {
  const { bd } = ctx;
  await bd.sistema(async (tx) => {
    await tx.query('DELETE FROM sesiones WHERE expira_en < now()');
    await tx.query("DELETE FROM tokens_correo WHERE expira_en < now() - interval '1 day'");
    await tx.query("DELETE FROM registro_errores WHERE en < now() - interval '90 days'");
    for (const d of await filas<{ id: string }>(tx, "SELECT id FROM usuarios WHERE es_demo AND creado_en < now() - interval '24 hours' LIMIT 50")) await borrarUsuario(tx, d.id);
  });
  const usuarios = await bd.sistema((tx) => filas<{ user_id: string; zona_horaria: string }>(tx, 'SELECT p.user_id,p.zona_horaria FROM perfiles p JOIN usuarios u ON u.id=p.user_id WHERE NOT u.es_demo AND p.onboarding_completo'));
  for (const u of usuarios) {
    try { await bd.usuario(u.user_id, (tx) => generarNotificaciones(tx, u.user_id, ctx.hoy ?? hoyEn(u.zona_horaria))); }
    catch (e) { log?.error({ err: e }, 'no se pudieron generar avisos'); }
  }
  if (!ctx.cartero.configurado) return;
  // Solo a correos verificados que lo activaron. Un resumen por persona, no un correo por aviso.
  // Se marcan como enviados antes de enviar: con varias instancias, cada aviso sale una sola vez.
  const pend = await bd.sistema((tx) => filas<{ correo: string; ids: string[]; texto: string }>(tx, `WITH tomados AS (
      UPDATE notificaciones n SET correo_enviado_en=now() FROM usuarios u, perfiles p WHERE u.id=n.user_id AND p.user_id=n.user_id
        AND p.notif_correo AND u.correo_verificado_en IS NOT NULL AND n.correo_enviado_en IS NULL AND n.leida_en IS NULL AND n.creado_en > now()-interval '2 days'
      RETURNING n.id, n.titulo, n.mensaje, n.creado_en, u.correo)
    SELECT correo, array_agg(id) ids, string_agg('• '||titulo||' — '||mensaje, E'\\n' ORDER BY creado_en) texto FROM tomados GROUP BY correo`));
  for (const x of pend) {
    try {
      await ctx.cartero.enviar({ para: x.correo, asunto: 'Tus avisos · Mi Dinero Claro', texto: `${x.texto}\n\nVer en la app: ${ctx.config.APP_URL}/notificaciones\nPuedes desactivar estos correos en Ajustes.` });
    } catch (e) {
      log?.error({ err: e }, 'no se pudo enviar el resumen por correo');
      await bd.sistema((tx) => tx.query('UPDATE notificaciones SET correo_enviado_en=NULL WHERE id=ANY($1::uuid[])', [x.ids]));
    }
  }
}

export function programarTareas(ctx: Contexto, log: FastifyBaseLogger): () => void {
  const correr = async () => {
    try {
      await ejecutarTareas(ctx, log);
    } catch (e) { log.error({ err: e }, 'falló una tarea programada'); }
  };
  const primero = setTimeout(correr, 15_000), t = setInterval(correr, 30 * 60_000);
  return () => { clearTimeout(primero); clearInterval(t); };
}
