import { z } from 'zod';
import type { App, Contexto } from '../app.ts';
import { Onboarding, Perfil, Soporte, VERSION_LEGAL } from '../../shared/esquemas.ts';
import { filas, una } from '../db.ts';
import { campo, conflicto, ErrorApp } from '../errores.ts';
import { exigir, nombreCookie, verificarClave } from '../seguridad.ts';
import { borrarUsuario } from '../servicios/alta.ts';
import { hoyDe, perfilDe, planDe } from '../servicios/dominio.ts';

export function rutasPerfil(app: App, ctx: Contexto): void {
  const { bd, config: c } = ctx;

  app.get('/sesion', async (req) => {
    if (!req.sesion) return { usuario: null };
    const { userId } = req.sesion;
    return bd.usuario(userId, async (tx) => ({
      usuario: await una(tx, 'SELECT id,correo,rol,es_demo,correo_verificado_en IS NOT NULL verificado,creado_en FROM usuarios'),
      perfil: await perfilDe(tx, userId), plan: await planDe(tx, userId), hoy: await hoyDe(tx, userId, ctx.hoy),
      sin_leer: (await una<{ n: number }>(tx, 'SELECT count(*) n FROM notificaciones WHERE leida_en IS NULL'))!.n,
    }));
  });

  app.patch('/perfil', async (req) => {
    const { userId } = exigir(req);
    const d = Perfil.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const p = await perfilDe(tx, userId);
      if (d.moneda && d.moneda !== p.moneda) {
        if (!(await una(tx, 'SELECT 1 FROM monedas WHERE codigo=$1 AND activa', [d.moneda]))) throw campo('moneda', 'Moneda no disponible');
        if (await una(tx, 'SELECT 1 FROM cuentas LIMIT 1')) throw conflicto('moneda_en_uso', 'No se puede cambiar la moneda después de crear cuentas: tus importes no se convierten.', { campos: { moneda: 'Ya tienes cuentas en otra moneda' } });
      }
      const cols = Object.entries(d).filter(([, v]) => v !== undefined); // claves limitadas por el esquema
      if (cols.length) await tx.query(`UPDATE perfiles SET ${cols.map(([k], i) => `${k}=$${i + 2}`).join(',')}, actualizado_en=now() WHERE user_id=$1`, [userId, ...cols.map(([, v]) => v)]);
      return perfilDe(tx, userId);
    });
  });

  app.post('/perfil/onboarding', async (req) => {
    const { userId } = exigir(req);
    const d = Onboarding.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const p = (await una<{ onboarding_completo: boolean }>(tx, 'SELECT onboarding_completo FROM perfiles WHERE user_id=$1 FOR UPDATE', [userId]))!;
      if (p.onboarding_completo) return { ok: true };
      if (!(await una(tx, 'SELECT 1 FROM monedas WHERE codigo=$1 AND activa', [d.moneda]))) throw campo('moneda', 'Moneda no disponible');
      await tx.query('UPDATE perfiles SET moneda=$2, frecuencia_ingreso=$3, ingreso_estimado=$4, onboarding_completo=true, actualizado_en=now() WHERE user_id=$1', [userId, d.moneda, d.frecuencia_ingreso, d.ingreso_estimado]);
      for (const q of d.cuentas) await tx.query('INSERT INTO cuentas (user_id,nombre,tipo,institucion,moneda,saldo_inicial,limite_credito,incluir_disponible) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [userId, q.nombre, q.tipo, q.institucion, d.moneda, q.saldo_inicial, q.limite_credito, q.incluir_disponible]);
      return { ok: true };
    });
  });

  app.post('/perfil/consentimiento-ia', async (req) => {
    const { userId } = exigir(req);
    const { aceptado } = z.object({ aceptado: z.boolean() }).parse(req.body);
    return bd.usuario(userId, async (tx) => {
      await tx.query("INSERT INTO consentimientos (user_id,documento,version,aceptado) VALUES ($1,'asistente_ia',$2,$3)", [userId, VERSION_LEGAL, aceptado]);
      await tx.query('UPDATE perfiles SET ia_consentida_en = CASE WHEN $2 THEN now() END WHERE user_id=$1', [userId, aceptado]);
      return { ok: true };
    });
  });

  /** Derecho de acceso (Ley 172-13): copia completa y legible por máquina de los datos de la persona. */
  app.get('/perfil/mis-datos', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, res) => {
    const { userId } = exigir(req);
    const datos = await bd.usuario(userId, async (tx) => {
      const out: Record<string, unknown> = { generado: new Date().toISOString(), usuario: await una(tx, 'SELECT id,correo,creado_en FROM usuarios') };
      for (const t of ['perfiles', 'consentimientos', 'cuentas', 'categorias', 'transacciones', 'transferencias', 'presupuestos', 'presupuesto_categorias', 'deudas', 'pagos_deudas', 'metas_ahorro',
        'aportes_ahorro', 'recordatorios', 'recordatorio_pagos', 'notificaciones', 'asistente_mensajes', 'suscripciones', 'pagos_suscripcion', 'solicitudes_soporte', 'auditoria']) out[t] = await filas(tx, `SELECT * FROM ${t}`);
      return out;
    });
    return res.header('Content-Disposition', 'attachment; filename="mis-datos-mi-dinero-claro.json"').type('application/json').send(JSON.stringify(datos, null, 2));
  });

  app.post('/perfil/eliminar', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, res) => {
    const s = exigir(req);
    const d = z.object({ clave: z.string().max(128).default(''), confirmacion: z.literal('ELIMINAR', 'Escribe ELIMINAR para confirmar') }).parse(req.body);
    const u = (await bd.sistema((tx) => una<{ clave_hash: string }>(tx, 'SELECT clave_hash FROM usuarios WHERE id=$1', [s.userId])))!;
    if (!s.esDemo && !(await verificarClave(u.clave_hash, d.clave))) throw campo('clave', 'Contraseña incorrecta');
    // Primero se detiene el cobro. Si el proveedor falla no se borra nada, para no dejar una suscripción cobrando sin dueño.
    const sus = await bd.sistema((tx) => una<{ suscripcion_externa_id: string }>(tx, "SELECT suscripcion_externa_id FROM suscripciones WHERE user_id=$1 AND estado IN ('activa','en_prueba','pago_pendiente') AND suscripcion_externa_id IS NOT NULL", [s.userId]));
    if (sus) {
      if (!ctx.pagos) throw new ErrorApp(503, 'pagos_no_configurados', 'No pudimos cancelar tu suscripción. Escríbenos a soporte antes de eliminar la cuenta.');
      await ctx.pagos.cancelarYa(sus.suscripcion_externa_id);
    }
    await bd.sistema(async (tx) => { await borrarUsuario(tx, s.userId); await tx.query('INSERT INTO eliminaciones_cuenta DEFAULT VALUES'); });
    req.log.info({ cuenta: s.userId }, 'cuenta eliminada'); // fuera de la base: permite repetir el borrado si se restaura una copia anterior
    res.clearCookie(nombreCookie(c), { path: '/', secure: c.NODE_ENV === 'production' });
    return { ok: true };
  });

  app.get('/perfil/sesiones', async (req) => {
    const s = exigir(req);
    return bd.sistema((tx) => filas(tx, 'SELECT agente, creada_en, token_hash=$2 actual FROM sesiones WHERE user_id=$1 AND expira_en>now() ORDER BY creada_en DESC', [s.userId, s.hash]));
  });
  app.post('/perfil/cerrar-otras-sesiones', async (req) => {
    const s = exigir(req);
    await bd.sistema((tx) => tx.query('DELETE FROM sesiones WHERE user_id=$1 AND token_hash<>$2', [s.userId, s.hash]));
    return { ok: true };
  });

  app.post('/soporte', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (req, res) => {
    const { userId } = exigir(req);
    const d = Soporte.parse(req.body);
    await bd.usuario(userId, (tx) => tx.query('INSERT INTO solicitudes_soporte (user_id,asunto,mensaje) VALUES ($1,$2,$3)', [userId, d.asunto, d.mensaje]));
    return res.status(201).send({ ok: true });
  });

  /** Historial de cambios: de un registro, o la actividad reciente completa. */
  app.get('/historial', async (req) => {
    const { userId } = exigir(req);
    const { id } = z.object({ id: z.uuid().optional() }).parse(req.query);
    return bd.usuario(userId, (tx) => filas(tx, 'SELECT id,accion,entidad,entidad_id,antes,despues,en FROM auditoria WHERE ($1::uuid IS NULL OR entidad_id=$1) ORDER BY id DESC LIMIT 100', [id ?? null]));
  });
}
