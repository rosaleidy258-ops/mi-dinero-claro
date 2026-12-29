import { comparar, porcentaje, proyectarDeuda, restar } from '../../shared/dinero.ts';
import { Deuda, EditarDeuda, PagoDeuda } from '../../shared/esquemas.ts';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { campo, conflicto, noEncontrado } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { interesSugerido } from '../servicios/analisis.ts';
import { asentar, hoyDe, pagarDeuda, sincronizarRecordatorioDeuda, validarFechaMovimiento, verificarCupo } from '../servicios/dominio.ts';
import { idDe } from './util.ts';

interface Fila { id: string; saldo_inicial: string; pendiente: string; tasa_anual: string | null; cuota: string | null; fecha_vencimiento: string | null }

export function rutasDeudas(app: App, ctx: Contexto): void {
  const { bd } = ctx;
  const completar = (d: Fila, hoy: string) => ({
    ...d, progreso: porcentaje(restar(d.saldo_inicial, d.pendiente), d.saldo_inicial), saldada: comparar(d.pendiente, '0') === 0,
    vencida: !!d.fecha_vencimiento && d.fecha_vencimiento < hoy && comparar(d.pendiente, '0') > 0,
    interes_sugerido: interesSugerido(d.pendiente, d.tasa_anual), proyeccion: d.cuota && comparar(d.pendiente, '0') > 0 ? proyectarDeuda(d.pendiente, d.tasa_anual, d.cuota) : null,
  });
  const SQL = `SELECT d.id,d.acreedor,d.descripcion,d.saldo_inicial,d.saldo_registro,trim_scale(d.tasa_anual)::text tasa_anual,d.cuota,d.fecha_inicio,d.fecha_vencimiento,d.cuenta_desembolso_id,s.pendiente,s.interes_pagado,s.total_pagado
    FROM deudas d JOIN saldos_deudas s ON s.deuda_id=d.id`;

  app.get('/deudas', async (req) => {
    const { userId } = exigir(req);
    return bd.usuario(userId, async (tx) => { const hoy = await hoyDe(tx, userId, ctx.hoy); return (await filas<Fila>(tx, `${SQL} ORDER BY (s.pendiente=0), d.creado_en`)).map((d) => completar(d, hoy)); });
  });
  app.get('/deudas/:id', async (req) => {
    const { userId } = exigir(req);
    return bd.usuario(userId, async (tx) => {
      const d = await una<Fila>(tx, `${SQL} WHERE d.id=$1`, [idDe(req)]);
      if (!d) throw noEncontrado('Esa deuda');
      return { ...completar(d, await hoyDe(tx, userId, ctx.hoy)), pagos: await filas(tx, `SELECT p.id,p.fecha,p.monto,p.capital,p.interes,p.notas,c.nombre cuenta FROM pagos_deudas p JOIN cuentas c ON c.id=p.cuenta_id WHERE p.deuda_id=$1 ORDER BY p.fecha DESC, p.creado_en DESC`, [d.id]) };
    });
  });
  app.post('/deudas', async (req, res) => {
    const { userId } = exigir(req);
    const d = Deuda.parse(req.body);
    if (comparar(d.saldo_registro, d.saldo_inicial) > 0) throw campo('saldo_registro', 'Lo que debes hoy no puede superar el monto original');
    if (d.fecha_vencimiento && d.fecha_vencimiento < d.fecha_inicio) throw campo('fecha_vencimiento', 'Debe ser posterior al inicio');
    if (d.proxima_cuota && !d.cuota) throw campo('cuota', 'Indica la cuota para crear el recordatorio');
    const r = await bd.usuario(userId, async (tx) => {
      await verificarCupo(tx, userId, 'deudas', 'deudas');
      if (d.cuenta_desembolso_id) validarFechaMovimiento(d.fecha_inicio, await hoyDe(tx, userId, ctx.hoy));
      return asentar(tx, [d.cuenta_desembolso_id], true, async () => {
        const n = (await una<{ id: string }>(tx, `INSERT INTO deudas (user_id,acreedor,descripcion,saldo_inicial,saldo_registro,tasa_anual,cuota,fecha_inicio,fecha_vencimiento,cuenta_desembolso_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [userId, d.acreedor, d.descripcion, d.saldo_inicial, d.saldo_registro, d.tasa_anual, d.cuota, d.fecha_inicio, d.fecha_vencimiento, d.cuenta_desembolso_id]))!;
        if (d.proxima_cuota) await tx.query(`INSERT INTO recordatorios (user_id,nombre,tipo,monto,fecha_inicio,frecuencia,deuda_id) VALUES ($1,$2,'prestamo',$3,$4,'mensual',$5)`,
          [userId, `Cuota ${d.acreedor}`.slice(0, 80), d.cuota, d.proxima_cuota, n.id]);
        return n;
      });
    });
    return res.status(201).send(r);
  });
  app.put('/deudas/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = EditarDeuda.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const r = await tx.query('UPDATE deudas SET acreedor=$2,descripcion=$3,tasa_anual=$4,cuota=$5,fecha_vencimiento=$6 WHERE id=$1', [id, d.acreedor, d.descripcion, d.tasa_anual, d.cuota, d.fecha_vencimiento]);
      if (!r.rowCount) throw noEncontrado('Esa deuda');
      if (d.cuota) await tx.query('UPDATE recordatorios SET monto=$2 WHERE deuda_id=$1', [id, d.cuota]);
      return { id };
    });
  });
  app.delete('/deudas/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req);
    return bd.usuario(userId, async (tx) => {
      const d = await una<{ cuenta_desembolso_id: string | null }>(tx, 'SELECT cuenta_desembolso_id FROM deudas WHERE id=$1 FOR UPDATE', [id]);
      if (!d) throw noEncontrado('Esa deuda');
      if (await una(tx, 'SELECT 1 FROM pagos_deudas WHERE deuda_id=$1', [id])) throw conflicto('deuda_con_pagos', 'Esta deuda tiene pagos que afectan tus cuentas. Elimina primero los pagos si fue un error.');
      return asentar(tx, [d.cuenta_desembolso_id], (req.query as { confirmar?: string }).confirmar === '1', async () => { await tx.query('DELETE FROM deudas WHERE id=$1', [id]); return { ok: true }; });
    });
  });
  app.post('/deudas/:id/pagos', async (req, res) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = PagoDeuda.parse(req.body);
    const pago = await bd.usuario(userId, async (tx) => {
      const hoy = await hoyDe(tx, userId, ctx.hoy);
      validarFechaMovimiento(d.fecha, hoy);
      return asentar(tx, [d.cuenta_id], d.confirmar, () => pagarDeuda(tx, userId, id, d, null, hoy));
    });
    return res.status(201).send({ id: pago });
  });
  app.delete('/deudas/:id/pagos/:pago', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), pago = idDe(req, 'pago');
    return bd.usuario(userId, async (tx) => {
      const r = await tx.query('DELETE FROM pagos_deudas WHERE id=$1 AND deuda_id=$2', [pago, id]);
      if (!r.rowCount) throw noEncontrado('Ese pago');
      await sincronizarRecordatorioDeuda(tx, id);
      return { ok: true };
    });
  });
}
