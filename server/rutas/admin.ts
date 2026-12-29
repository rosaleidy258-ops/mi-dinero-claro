import { PlanAdmin } from '../../shared/esquemas.ts';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { ErrorApp, noEncontrado } from '../errores.ts';
import { exigirAdmin } from '../seguridad.ts';
import { idDe } from './util.ts';

/** Administración sin acceso a las finanzas de nadie: solo conteos, planes, errores técnicos y soporte. */
export function rutasAdmin(app: App, ctx: Contexto): void {
  const { bd } = ctx;
  app.get('/admin', async (req) => {
    exigirAdmin(req);
    return bd.sistema(async (tx) => ({
      conteos: await una(tx, `SELECT (SELECT count(*) FROM usuarios WHERE NOT es_demo) usuarios, (SELECT count(*) FROM usuarios WHERE NOT es_demo AND creado_en > now()-interval '30 days') nuevos,
        (SELECT count(*) FROM suscripciones WHERE estado IN ('activa','en_prueba')) suscripciones, (SELECT coalesce(sum(costo_usd),0)::numeric(12,2) FROM asistente_uso WHERE creado_en >= date_trunc('month', now())) costo_ia_usd`),
      tope_ia_usd: ctx.config.IA_TOPE_USD_MES, planes: await filas(tx, 'SELECT * FROM planes ORDER BY orden'),
      errores: await filas(tx, 'SELECT id,referencia,ruta,mensaje,en FROM registro_errores ORDER BY id DESC LIMIT 50'),
      soporte: await filas(tx, "SELECT s.id,s.asunto,s.mensaje,s.creado_en,u.correo FROM solicitudes_soporte s JOIN usuarios u ON u.id=s.user_id WHERE s.estado='abierta' ORDER BY s.creado_en LIMIT 50"),
    }));
  });
  app.put('/admin/planes/:codigo', async (req) => {
    exigirAdmin(req);
    const d = PlanAdmin.parse(req.body), codigo = (req.params as { codigo: string }).codigo;
    if (codigo === 'gratuito' && (!d.activo || /[1-9]/.test(d.precio))) throw new ErrorApp(400, 'validacion', 'El plan gratuito debe seguir activo y en cero');
    const r = await bd.sistema((tx) => tx.query('UPDATE planes SET nombre=$2,descripcion=$3,precio=$4,dias_prueba=$5,activo=$6,consultas_mes=$7 WHERE codigo=$1', [codigo, d.nombre, d.descripcion, d.precio, d.dias_prueba, d.activo, d.consultas_mes]));
    if (!r.rowCount) throw noEncontrado('Ese plan');
    return { ok: true };
  });
  app.post('/admin/soporte/:id/resolver', async (req) => {
    exigirAdmin(req);
    await bd.sistema((tx) => tx.query("UPDATE solicitudes_soporte SET estado='resuelta' WHERE id=$1", [idDe(req)]));
    return { ok: true };
  });
}
