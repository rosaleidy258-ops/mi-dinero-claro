import { comparar, formatear, sumar } from '../../shared/dinero.ts';
import { Aporte, Meta } from '../../shared/esquemas.ts';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { campo, conflicto, noEncontrado } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { metasDe } from '../servicios/analisis.ts';
import { asentar, crearTransferencia, hoyDe, validarFechaMovimiento, verificarCupo, yaCreado } from '../servicios/dominio.ts';
import { idDe } from './util.ts';

export function rutasMetas(app: App, ctx: Contexto): void {
  const { bd } = ctx;
  app.get('/metas', async (req) => {
    const { userId } = exigir(req);
    return bd.usuario(userId, async (tx) => metasDe(tx, userId, await hoyDe(tx, userId, ctx.hoy)));
  });
  app.get('/metas/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req);
    return bd.usuario(userId, async (tx) => {
      const m = (await metasDe(tx, userId, await hoyDe(tx, userId, ctx.hoy))).find((x) => x.id === id);
      if (!m) throw noEncontrado('Esa meta');
      return { ...m, aportes: await filas(tx, `SELECT a.id,a.tipo,a.monto,a.fecha, CASE a.tipo WHEN 'aporte' THEN o.nombre ELSE d.nombre END otra_cuenta
        FROM aportes_ahorro a LEFT JOIN transferencias t ON t.id=a.transferencia_id LEFT JOIN cuentas o ON o.id=t.cuenta_origen_id LEFT JOIN cuentas d ON d.id=t.cuenta_destino_id
        WHERE a.meta_id=$1 ORDER BY a.fecha DESC, a.creado_en DESC`, [id]) };
    });
  });
  const cuentaValida = async (tx: Parameters<typeof una>[0], cuenta: string) => {
    const c = await una<{ tipo: string; archivada: boolean }>(tx, 'SELECT tipo,archivada FROM cuentas WHERE id=$1', [cuenta]);
    if (!c || c.archivada || c.tipo === 'tarjeta') throw campo('cuenta_id', 'Elige una cuenta donde puedas guardar dinero');
  };
  app.post('/metas', async (req, res) => {
    const { userId } = exigir(req);
    const d = Meta.parse(req.body);
    const r = await bd.usuario(userId, async (tx) => {
      await verificarCupo(tx, userId, 'metas_ahorro', 'metas de ahorro');
      await cuentaValida(tx, d.cuenta_id);
      return una(tx, 'INSERT INTO metas_ahorro (user_id,nombre,tipo,monto_objetivo,fecha_limite,cuenta_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [userId, d.nombre, d.tipo, d.monto_objetivo, d.fecha_limite, d.cuenta_id]);
    });
    return res.status(201).send(r);
  });
  app.put('/metas/:id', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = Meta.parse(req.body);
    return bd.usuario(userId, async (tx) => {
      const m = await una<{ cuenta_id: string }>(tx, 'SELECT cuenta_id FROM metas_ahorro WHERE id=$1 FOR UPDATE', [id]);
      if (!m) throw noEncontrado('Esa meta');
      if (m.cuenta_id !== d.cuenta_id) {
        await cuentaValida(tx, d.cuenta_id);
        if (await una(tx, 'SELECT 1 FROM saldos_metas WHERE meta_id=$1 AND acumulado<>0', [id])) throw campo('cuenta_id', 'Retira lo acumulado antes de cambiar la cuenta de esta meta');
      }
      await tx.query('UPDATE metas_ahorro SET nombre=$2,tipo=$3,monto_objetivo=$4,fecha_limite=$5,cuenta_id=$6 WHERE id=$1', [id, d.nombre, d.tipo, d.monto_objetivo, d.fecha_limite, d.cuenta_id]);
      return { id };
    });
  });
  /** Eliminar la meta libera lo apartado; el dinero sigue en su cuenta y las transferencias quedan en el historial. */
  app.delete('/metas/:id', async (req) => {
    const { userId } = exigir(req);
    const r = await bd.usuario(userId, (tx) => tx.query('DELETE FROM metas_ahorro WHERE id=$1', [idDe(req)]));
    if (!r.rowCount) throw noEncontrado('Esa meta');
    return { ok: true };
  });
  app.post('/metas/:id/aportes', async (req, res) => {
    const { userId } = exigir(req);
    const id = idDe(req), d = Aporte.parse(req.body);
    const nuevo = await bd.usuario(userId, async (tx) => {
      validarFechaMovimiento(d.fecha, await hoyDe(tx, userId, ctx.hoy));
      const m = await una<{ cuenta_id: string; nombre: string }>(tx, 'SELECT cuenta_id,nombre FROM metas_ahorro WHERE id=$1 FOR UPDATE', [id]);
      if (!m) throw noEncontrado('Esa meta');
      const previo = await yaCreado(tx, 'aportes_ahorro', userId, d.clave_idempotencia);
      if (previo) return previo;
      const otra = d.otra_cuenta_id === m.cuenta_id ? null : d.otra_cuenta_id;
      return asentar(tx, [m.cuenta_id, otra], d.confirmar, async (avisar) => {
        if (d.tipo === 'retiro') {
          const { acumulado } = (await una<{ acumulado: string }>(tx, 'SELECT acumulado FROM saldos_metas WHERE meta_id=$1', [id]))!;
          if (comparar(d.monto, acumulado) > 0) throw campo('monto', `Solo hay ${formatear(acumulado)} en esta meta`);
        }
        const transf = otra ? await crearTransferencia(tx, userId, { monto: d.monto, fecha: d.fecha, notas: null,
          descripcion: `${d.tipo === 'aporte' ? 'Aporte' : 'Retiro'}: ${m.nombre}`, cuenta_origen_id: d.tipo === 'aporte' ? otra : m.cuenta_id, cuenta_destino_id: d.tipo === 'aporte' ? m.cuenta_id : otra }, avisar) : null;
        const n = await una<{ id: string }>(tx, 'INSERT INTO aportes_ahorro (user_id,meta_id,tipo,monto,fecha,transferencia_id,clave_idempotencia) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
          [userId, id, d.tipo, d.monto, d.fecha, transf, d.clave_idempotencia ?? null]);
        if (d.tipo === 'aporte') {
          const s = (await una<{ saldo: string; apartado: string }>(tx, 'SELECT saldo,apartado FROM saldos_cuentas WHERE cuenta_id=$1', [m.cuenta_id]))!;
          // No se puede apartar dinero que no existe: es una regla, no un aviso.
          if (comparar(s.apartado, s.saldo) > 0) throw campo('monto', `La cuenta de la meta tiene ${formatear(s.saldo)} y ya apartaste ${formatear(sumar(s.apartado, '-' + d.monto))}. Elige de qué cuenta sale el dinero o reduce el monto.`);
        }
        return n!;
      });
    });
    return res.status(201).send(nuevo);
  });
  app.delete('/metas/:id/aportes/:aporte', async (req) => {
    const { userId } = exigir(req);
    const id = idDe(req), ap = idDe(req, 'aporte');
    return bd.usuario(userId, async (tx) => {
      await tx.query('SELECT 1 FROM metas_ahorro WHERE id=$1 FOR UPDATE', [id]);
      const a = await una<{ tipo: string; transferencia_id: string | null; o: string | null; d: string | null }>(tx, `SELECT a.tipo,a.transferencia_id,t.cuenta_origen_id o,t.cuenta_destino_id d
        FROM aportes_ahorro a LEFT JOIN transferencias t ON t.id=a.transferencia_id WHERE a.id=$1 AND a.meta_id=$2`, [ap, id]);
      if (!a) throw noEncontrado('Ese aporte');
      return asentar(tx, [a.o, a.d], (req.query as { confirmar?: string }).confirmar === '1', async () => {
        await tx.query('DELETE FROM aportes_ahorro WHERE id=$1', [ap]);
        if (a.transferencia_id) await tx.query('DELETE FROM transferencias WHERE id=$1', [a.transferencia_id]);
        if (await una(tx, 'SELECT 1 FROM saldos_metas WHERE meta_id=$1 AND acumulado<0', [id])) throw conflicto('meta_negativa', 'No puedes eliminar este aporte porque ya retiraste ese dinero. Elimina primero el retiro.');
        return { ok: true };
      });
    });
  });
}
