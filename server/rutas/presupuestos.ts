import { z } from 'zod';
import { comparar, sumar } from '../../shared/dinero.ts';
import { Presupuesto, fecha } from '../../shared/esquemas.ts';
import { periodoDe } from '../../shared/fechas.ts';
import type { App, Contexto } from '../app.ts';
import { una } from '../db.ts';
import { campo, noEncontrado } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { presupuestoDe, proyectar } from '../servicios/analisis.ts';
import { hoyDe } from '../servicios/dominio.ts';
import { idDe } from './util.ts';

export function rutasPresupuestos(app: App, ctx: Contexto): void {
  const { bd } = ctx;
  app.get('/presupuestos', async (req) => {
    const { userId } = exigir(req);
    const q = z.object({ periodicidad: z.enum(['mensual', 'quincenal']), fecha }).parse(req.query);
    return bd.usuario(userId, async (tx) => {
      const hoy = await hoyDe(tx, userId, ctx.hoy), r = periodoDe(q.periodicidad, q.fecha);
      const presupuesto = await presupuestoDe(tx, userId, q.periodicidad, q.fecha, hoy);
      const anterior = presupuesto ? null : await una<{ inicio: string }>(tx, 'SELECT inicio FROM presupuestos WHERE periodicidad=$1 AND inicio<$2 ORDER BY inicio DESC LIMIT 1', [q.periodicidad, r.inicio]);
      return { ...r, presupuesto, anterior: anterior?.inicio ?? null, proyeccion: hoy >= r.inicio && hoy <= r.fin ? await proyectar(tx, userId, q.periodicidad, hoy) : null };
    });
  });
  app.put('/presupuestos', async (req) => {
    const { userId } = exigir(req);
    const d = Presupuesto.parse(req.body);
    if (comparar(sumar('0.00', ...d.categorias.map((c) => c.limite)), d.monto_total) > 0) throw campo('monto_total', 'La suma de los límites por categoría supera el presupuesto total');
    const r = periodoDe(d.periodicidad, d.fecha);
    return bd.usuario(userId, async (tx) => {
      const p = (await una<{ id: string }>(tx, `INSERT INTO presupuestos (user_id,periodicidad,inicio,fin,monto_total,umbral_alerta) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (user_id,periodicidad,inicio) DO UPDATE SET monto_total=EXCLUDED.monto_total, umbral_alerta=EXCLUDED.umbral_alerta RETURNING id`, [userId, d.periodicidad, r.inicio, r.fin, d.monto_total, d.umbral_alerta]))!;
      await tx.query('DELETE FROM presupuesto_categorias WHERE presupuesto_id=$1', [p.id]);
      for (const c of d.categorias) await tx.query('INSERT INTO presupuesto_categorias (presupuesto_id,user_id,categoria_id,limite) VALUES ($1,$2,$3,$4)', [p.id, userId, c.categoria_id, c.limite]);
      return p;
    });
  });
  app.post('/presupuestos/copiar', async (req) => {
    const { userId } = exigir(req);
    const d = z.object({ periodicidad: z.enum(['mensual', 'quincenal']), fecha }).parse(req.body);
    const r = periodoDe(d.periodicidad, d.fecha);
    return bd.usuario(userId, async (tx) => {
      const a = await una<{ id: string }>(tx, 'SELECT id FROM presupuestos WHERE periodicidad=$1 AND inicio<$2 ORDER BY inicio DESC LIMIT 1', [d.periodicidad, r.inicio]);
      if (!a) throw noEncontrado('El presupuesto anterior');
      const n = await una<{ id: string }>(tx, `INSERT INTO presupuestos (user_id,periodicidad,inicio,fin,monto_total,umbral_alerta)
        SELECT user_id,periodicidad,$2,$3,monto_total,umbral_alerta FROM presupuestos WHERE id=$1 ON CONFLICT DO NOTHING RETURNING id`, [a.id, r.inicio, r.fin]);
      if (n) await tx.query(`INSERT INTO presupuesto_categorias (presupuesto_id,user_id,categoria_id,limite)
        SELECT $2,pc.user_id,pc.categoria_id,pc.limite FROM presupuesto_categorias pc JOIN categorias c ON c.id=pc.categoria_id AND NOT c.archivada WHERE pc.presupuesto_id=$1`, [a.id, n.id]);
      return { ok: true };
    });
  });
  app.delete('/presupuestos/:id', async (req) => {
    const { userId } = exigir(req);
    const r = await bd.usuario(userId, (tx) => tx.query('DELETE FROM presupuestos WHERE id=$1', [idDe(req)]));
    if (!r.rowCount) throw noEncontrado('Ese presupuesto');
    return { ok: true };
  });
}
