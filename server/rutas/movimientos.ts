import { FiltroMovimientos, Transaccion, Transferencia } from '../../shared/esquemas.ts';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { campo, conflicto, noEncontrado } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { asentar, crearTransaccion, crearTransferencia, hoyDe, validarFechaMovimiento } from '../servicios/dominio.ts';
import { idDe } from './util.ts';

const POR_PAGINA = 40;

export function rutasMovimientos(app: App, ctx: Contexto): void {
  const { bd } = ctx;

  app.get('/movimientos', async (req) => {
    const { userId } = exigir(req);
    const f = FiltroMovimientos.parse(req.query);
    return bd.usuario(userId, async (tx) => {
      const p: unknown[] = [userId];
      const w = ['a.user_id=$1'];
      const y = (sql: string, v: unknown) => { p.push(v); w.push(sql.replaceAll('?', `$${p.length}`)); };
      if (f.desde) y('a.fecha>=?', f.desde);
      if (f.hasta) y('a.fecha<=?', f.hasta);
      if (f.tipo) y('a.tipo=?', f.tipo);
      if (f.categoria_id) y('a.categoria_id=?', f.categoria_id);
      if (f.metodo_pago) y('a.metodo_pago=?', f.metodo_pago);
      if (f.q) y("(a.descripcion ILIKE ? OR a.notas ILIKE ?)", `%${f.q.replace(/[\\%_]/g, '\\$&')}%`);
      // Una transferencia son dos asientos; sin filtro de cuenta se muestra una sola vez (lado de salida).
      if (f.cuenta_id) y('a.cuenta_id=?', f.cuenta_id); else w.push("NOT (a.origen='transferencia' AND a.efecto>0)");
      const donde = w.join(' AND ');
      const t = (await una<{ total: number; ingresos: string; gastos: string }>(tx, `SELECT count(*) total,
          coalesce(sum(efecto) FILTER (WHERE tipo='ingreso'),0)::numeric(18,2) ingresos, coalesce(-sum(efecto) FILTER (WHERE tipo='gasto'),0)::numeric(18,2) gastos
        FROM asientos a WHERE ${donde}`, p))!;
      const movimientos = await filas(tx, `SELECT a.origen,a.id,a.tipo,a.fecha,a.descripcion,a.efecto::numeric(18,2) efecto,abs(a.efecto)::numeric(18,2) monto,a.metodo_pago,a.notas,
          a.cuenta_id,c.nombre cuenta,a.contraparte_id,k.nombre contraparte,a.categoria_id,g.nombre categoria,g.icono
        FROM asientos a JOIN cuentas c ON c.id=a.cuenta_id LEFT JOIN cuentas k ON k.id=a.contraparte_id LEFT JOIN categorias g ON g.id=a.categoria_id
        WHERE ${donde} ORDER BY a.fecha DESC, a.creado_en DESC, a.id, a.tipo LIMIT ${POR_PAGINA} OFFSET ${(f.pagina - 1) * POR_PAGINA}`, p);
      return { ...t, movimientos, pagina: f.pagina, paginas: Math.max(1, Math.ceil(t.total / POR_PAGINA)) };
    });
  });

  app.post('/transacciones', async (req, res) => {
    const { userId } = exigir(req);
    const d = Transaccion.parse(req.body);
    const id = await bd.usuario(userId, async (tx) => {
      validarFechaMovimiento(d.fecha, await hoyDe(tx, userId, ctx.hoy));
      return asentar(tx, [d.cuenta_id], d.confirmar, (a) => crearTransaccion(tx, userId, d, a));
    });
    return res.status(201).send({ id });
  });
  app.get('/transacciones/:id', async (req) => {
    const { userId } = exigir(req);
    const r = await bd.usuario(userId, (tx) => una(tx, 'SELECT id,tipo,monto,fecha,descripcion,categoria_id,cuenta_id,metodo_pago,notas FROM transacciones WHERE id=$1', [idDe(req)]));
    if (!r) throw noEncontrado('Ese movimiento');
    return r;
  });
  app.put('/transacciones/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = Transaccion.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      validarFechaMovimiento(d.fecha, await hoyDe(tx, userId, ctx.hoy));
      const v = await una<{ cuenta_id: string; categoria_id: string }>(tx, 'SELECT cuenta_id,categoria_id FROM transacciones WHERE id=$1', [id]);
      if (!v) throw noEncontrado('Ese movimiento');
      return asentar(tx, [v.cuenta_id, d.cuenta_id], d.confirmar, async () => {
        const cat = await una<{ tipo: string; archivada: boolean }>(tx, 'SELECT tipo,archivada FROM categorias WHERE id=$1', [d.categoria_id]);
        if (!cat || cat.tipo !== d.tipo || (cat.archivada && d.categoria_id !== v.categoria_id)) throw campo('categoria_id', 'Elige una categoría válida para este movimiento');
        if (d.tipo === 'ingreso' && (await una(tx, 'SELECT 1 FROM recordatorio_pagos WHERE transaccion_id=$1', [id]))) throw campo('tipo', 'Este gasto paga un recordatorio y no puede convertirse en ingreso');
        const r = await tx.query('UPDATE transacciones SET tipo=$2,monto=$3,fecha=$4,descripcion=$5,categoria_id=$6,cuenta_id=$7,metodo_pago=$8,notas=$9,actualizado_en=now() WHERE id=$1',
          [id, d.tipo, d.monto, d.fecha, d.descripcion, d.categoria_id, d.cuenta_id, d.metodo_pago, d.notas]);
        if (!r.rowCount) throw noEncontrado('Ese movimiento');
        await tx.query('UPDATE recordatorio_pagos SET monto=$2, resuelto_el=$3 WHERE transaccion_id=$1', [id, d.monto, d.fecha]);
        return { id };
      });
    });
  });
  app.delete('/transacciones/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), confirmar = (req.query as { confirmar?: string }).confirmar === '1';
    return bd.usuario(userId, async (tx) => {
      const v = await una<{ cuenta_id: string }>(tx, 'SELECT cuenta_id FROM transacciones WHERE id=$1', [id]);
      if (!v) throw noEncontrado('Ese movimiento');
      return asentar(tx, [v.cuenta_id], confirmar, async () => { await tx.query('DELETE FROM transacciones WHERE id=$1', [id]); return { ok: true }; });
    });
  });

  app.post('/transferencias', async (req, res) => {
    const { userId } = exigir(req);
    const d = Transferencia.parse(req.body);
    const id = await bd.usuario(userId, async (tx) => {
      validarFechaMovimiento(d.fecha, await hoyDe(tx, userId, ctx.hoy));
      return asentar(tx, [d.cuenta_origen_id, d.cuenta_destino_id], d.confirmar, (a) => crearTransferencia(tx, userId, d, a));
    });
    return res.status(201).send({ id });
  });
  app.get('/transferencias/:id', async (req) => {
    const { userId } = exigir(req);
    const r = await bd.usuario(userId, (tx) => una(tx, `SELECT t.id,t.monto,t.fecha,t.descripcion,t.cuenta_origen_id,t.cuenta_destino_id,t.notas,
        EXISTS(SELECT 1 FROM aportes_ahorro a WHERE a.transferencia_id=t.id) de_meta FROM transferencias t WHERE id=$1`, [idDe(req)]));
    if (!r) throw noEncontrado('Esa transferencia');
    return r;
  });
  const deMeta = conflicto('transferencia_de_meta', 'Esta transferencia pertenece a un aporte de ahorro. Modifícala desde la meta para que ambos registros coincidan.');
  app.put('/transferencias/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = Transferencia.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      validarFechaMovimiento(d.fecha, await hoyDe(tx, userId, ctx.hoy));
      const v = await una<{ cuenta_origen_id: string; cuenta_destino_id: string }>(tx, 'SELECT cuenta_origen_id,cuenta_destino_id FROM transferencias WHERE id=$1', [id]);
      if (!v) throw noEncontrado('Esa transferencia');
      return asentar(tx, [v.cuenta_origen_id, v.cuenta_destino_id, d.cuenta_origen_id, d.cuenta_destino_id], d.confirmar, async () => {
        if (await una(tx, 'SELECT 1 FROM aportes_ahorro WHERE transferencia_id=$1', [id])) throw deMeta;
        await tx.query('UPDATE transferencias SET monto=$2,fecha=$3,descripcion=$4,cuenta_origen_id=$5,cuenta_destino_id=$6,notas=$7,actualizado_en=now() WHERE id=$1',
          [id, d.monto, d.fecha, d.descripcion, d.cuenta_origen_id, d.cuenta_destino_id, d.notas]);
        await tx.query('UPDATE recordatorio_pagos SET monto=$2, resuelto_el=$3 WHERE transferencia_id=$1', [id, d.monto, d.fecha]);
        return { id };
      });
    });
  });
  app.delete('/transferencias/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), confirmar = (req.query as { confirmar?: string }).confirmar === '1';
    return bd.usuario(userId, async (tx) => {
      const v = await una<{ cuenta_origen_id: string; cuenta_destino_id: string }>(tx, 'SELECT cuenta_origen_id,cuenta_destino_id FROM transferencias WHERE id=$1', [id]);
      if (!v) throw noEncontrado('Esa transferencia');
      return asentar(tx, [v.cuenta_origen_id, v.cuenta_destino_id], confirmar, async () => {
        if (await una(tx, 'SELECT 1 FROM aportes_ahorro WHERE transferencia_id=$1', [id])) throw deMeta;
        await tx.query('DELETE FROM transferencias WHERE id=$1', [id]);
        return { ok: true };
      });
    });
  });
}
