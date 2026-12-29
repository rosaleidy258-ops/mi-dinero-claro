import { z } from 'zod';
import { fecha, Recordatorio, ResolverPago } from '../../shared/esquemas.ts';
import { ocurrencias, sumarMeses } from '../../shared/fechas.ts';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { campo, conflicto, noEncontrado } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { asentar, compromisos, crearTransaccion, crearTransferencia, hoyDe, pagarDeuda, sincronizarRecordatorioDeuda, validarFechaMovimiento } from '../servicios/dominio.ts';
import { generarNotificaciones } from '../servicios/tareas.ts';
import { idDe } from './util.ts';

export function rutasRecordatorios(app: App, ctx: Contexto): void {
  const { bd } = ctx;
  app.get('/recordatorios', async (req) => {
    const { userId } = exigir(req);
    return bd.usuario(userId, (tx) => filas(tx, 'SELECT id,nombre,tipo,monto,fecha_inicio,fecha_fin,frecuencia,dias_aviso,avisar,cuenta_id,categoria_id,deuda_id,activo FROM recordatorios ORDER BY activo DESC, nombre'));
  });
  app.get('/calendario', async (req) => {
    const { userId } = exigir(req);
    const q = z.object({ desde: fecha, hasta: fecha }).refine((x) => x.hasta >= x.desde && x.hasta <= sumarMeses(x.desde, 13), 'Rango no válido').parse(req.query);
    return bd.usuario(userId, async (tx) => compromisos(tx, userId, q.desde, q.hasta, await hoyDe(tx, userId, ctx.hoy)));
  });
  const vincular = async (tx: Parameters<typeof una>[0], d: z.output<typeof Recordatorio>) => {
    if (d.categoria_id && !(await una(tx, "SELECT 1 FROM categorias WHERE id=$1 AND tipo='gasto'", [d.categoria_id]))) throw campo('categoria_id', 'Elige una categoría de gasto');
  };
  app.post('/recordatorios', async (req, res) => {
    const { userId } = exigir(req);
    const d = Recordatorio.parse(req.body);
    const r = await bd.usuario(userId, async (tx) => {
      await vincular(tx, d);
      return una(tx, `INSERT INTO recordatorios (user_id,nombre,tipo,monto,fecha_inicio,fecha_fin,frecuencia,dias_aviso,avisar,cuenta_id,categoria_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [userId, d.nombre, d.tipo, d.monto, d.fecha_inicio, d.fecha_fin, d.frecuencia, d.dias_aviso, d.avisar, d.cuenta_id, d.categoria_id]);
    });
    return res.status(201).send(r);
  });
  app.put('/recordatorios/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = Recordatorio.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      await vincular(tx, d);
      const r = await tx.query('UPDATE recordatorios SET nombre=$2,tipo=$3,monto=$4,fecha_inicio=$5,fecha_fin=$6,frecuencia=$7,dias_aviso=$8,avisar=$9,cuenta_id=$10,categoria_id=$11 WHERE id=$1',
        [id, d.nombre, d.tipo, d.monto, d.fecha_inicio, d.fecha_fin, d.frecuencia, d.dias_aviso, d.avisar, d.cuenta_id, d.categoria_id]);
      if (!r.rowCount) throw noEncontrado('Ese recordatorio');
      return { id };
    });
  });
  app.delete('/recordatorios/:id', async (req) => {
    const { userId } = exigir(req);
    const r = await bd.usuario(userId, (tx) => tx.query('DELETE FROM recordatorios WHERE id=$1', [idDe(req)]));
    if (!r.rowCount) throw noEncontrado('Ese recordatorio');
    return { ok: true };
  });

  app.post('/recordatorios/:id/resolver', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = ResolverPago.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const r = await una<{ nombre: string; monto: string; fecha_inicio: string; fecha_fin: string | null; frecuencia: 'unica'; deuda_id: string | null }>(tx, 'SELECT nombre,monto,fecha_inicio,fecha_fin,frecuencia,deuda_id FROM recordatorios WHERE id=$1 FOR UPDATE', [id]);
      if (!r) throw noEncontrado('Ese recordatorio');
      if (!ocurrencias(r, d.fecha, d.fecha).length) throw campo('fecha', 'Ese recordatorio no vence en esa fecha');
      if (await una(tx, 'SELECT 1 FROM recordatorio_pagos WHERE recordatorio_id=$1 AND fecha=$2', [id, d.fecha])) throw conflicto('ya_resuelto', 'Este pago ya estaba marcado');
      const hoy = await hoyDe(tx, userId, ctx.hoy), el = d.pagado_el ?? hoy, monto = d.monto ?? r.monto;
      validarFechaMovimiento(el, hoy);
      if (d.modo === 'deuda') {
        if (!r.deuda_id) throw campo('modo', 'Este recordatorio no está vinculado a una deuda');
        if (!d.cuenta_id) throw campo('cuenta_id', 'Elige la cuenta desde la que pagaste');
        await asentar(tx, [d.cuenta_id], d.confirmar, () => pagarDeuda(tx, userId, r.deuda_id!, { cuenta_id: d.cuenta_id!, fecha: el, monto, interes: d.interes, notas: null }, { recordatorio_id: id, fecha: d.fecha }, hoy));
        return { ok: true };
      }
      if (r.deuda_id && (d.modo === 'gasto' || d.modo === 'transferencia')) throw campo('modo', 'Registra este pago como abono a la deuda');
      let gasto: string | null = null, transf: string | null = null;
      if (d.modo === 'gasto') {
        if (!d.cuenta_id) throw campo('cuenta_id', 'Elige la cuenta desde la que pagaste');
        if (!d.categoria_id) throw campo('categoria_id', 'Elige una categoría');
        gasto = await asentar(tx, [d.cuenta_id], d.confirmar, (a) => crearTransaccion(tx, userId, { tipo: 'gasto', monto, fecha: el, descripcion: r.nombre, categoria_id: d.categoria_id!, cuenta_id: d.cuenta_id!, metodo_pago: d.metodo_pago, notas: null }, a));
      } else if (d.modo === 'transferencia') {
        if (!d.cuenta_id) throw campo('cuenta_id', 'Elige la cuenta de origen');
        if (!d.cuenta_destino_id || d.cuenta_destino_id === d.cuenta_id) throw campo('cuenta_destino_id', 'Elige la tarjeta o cuenta que estás pagando');
        transf = await asentar(tx, [d.cuenta_id, d.cuenta_destino_id], d.confirmar, (a) => crearTransferencia(tx, userId, { monto, fecha: el, descripcion: r.nombre, cuenta_origen_id: d.cuenta_id!, cuenta_destino_id: d.cuenta_destino_id!, notas: null }, a));
      }
      await tx.query('INSERT INTO recordatorio_pagos (user_id,recordatorio_id,fecha,estado,monto,resuelto_el,transaccion_id,transferencia_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [userId, id, d.fecha, d.modo === 'omitir' ? 'omitido' : 'pagado', monto, el, gasto, transf]);
      return { ok: true };
    });
  });
  /** Deshacer también elimina el movimiento que se creó al pagar, para que el saldo vuelva a cuadrar. */
  app.post('/recordatorios/:id/deshacer', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = z.object({ fecha }).parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const p = await una<{ transaccion_id: string | null; transferencia_id: string | null; pago_deuda_id: string | null }>(tx, 'DELETE FROM recordatorio_pagos WHERE recordatorio_id=$1 AND fecha=$2 RETURNING transaccion_id,transferencia_id,pago_deuda_id', [id, d.fecha]);
      if (!p) throw noEncontrado('Ese pago');
      if (p.transaccion_id) await tx.query('DELETE FROM transacciones WHERE id=$1', [p.transaccion_id]);
      if (p.transferencia_id) await tx.query('DELETE FROM transferencias WHERE id=$1', [p.transferencia_id]);
      if (p.pago_deuda_id) { const q = await una<{ deuda_id: string }>(tx, 'DELETE FROM pagos_deudas WHERE id=$1 RETURNING deuda_id', [p.pago_deuda_id]); if (q) await sincronizarRecordatorioDeuda(tx, q.deuda_id); }
      return { ok: true };
    });
  });

  app.get('/notificaciones', async (req) => {
    const { userId } = exigir(req);
    return bd.usuario(userId, async (tx) => {
      await generarNotificaciones(tx, userId, await hoyDe(tx, userId, ctx.hoy));
      return filas(tx, 'SELECT id,tipo,titulo,mensaje,enlace,leida_en,creado_en FROM notificaciones ORDER BY creado_en DESC, id LIMIT 100');
    });
  });
  app.post('/notificaciones/leer', async (req) => {
    const { userId } = exigir(req);
    const { id } = z.object({ id: z.uuid().optional() }).parse(req.body ?? {});
    await bd.usuario(userId, (tx) => tx.query('UPDATE notificaciones SET leida_en=now() WHERE leida_en IS NULL AND ($1::uuid IS NULL OR id=$1)', [id ?? null]));
    return { ok: true };
  });
}
