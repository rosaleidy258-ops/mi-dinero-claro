import { z } from 'zod';
import { sumar } from '../../shared/dinero.ts';
import { fecha } from '../../shared/esquemas.ts';
import { periodoAnterior, periodoDe, sumarDias, sumarMeses } from '../../shared/fechas.ts';
import type { App, Contexto } from '../app.ts';
import { exigir } from '../seguridad.ts';
import { evolucion, metasDe, porCategoria, posicion, presupuestoDe, proyectar, resumen } from '../servicios/analisis.ts';
import { compromisos, hoyDe } from '../servicios/dominio.ts';

export function rutasPanel(app: App, ctx: Contexto): void {
  app.get('/panel', async (req) => {
    const { userId } = exigir(req);
    const q = z.object({ periodo: z.enum(['mensual', 'quincenal']).default('mensual'), fecha: fecha.optional() }).parse(req.query);
    return ctx.bd.usuario(userId, async (tx) => {
      const hoy = await hoyDe(tx, userId, ctx.hoy), r = periodoDe(q.periodo, q.fecha ?? hoy), actual = hoy >= r.inicio && hoy <= r.fin;
      const abiertos = (await compromisos(tx, userId, null, sumarDias(hoy, 31), hoy)).filter((c) => c.estado === 'pendiente' || c.estado === 'vencido');
      // "Pendiente en el período": lo que vence hasta su fin, incluyendo lo atrasado.
      const delPeriodo = r.fin >= hoy ? (await compromisos(tx, userId, null, r.fin, hoy)).filter((c) => c.estado === 'pendiente' || c.estado === 'vencido') : [];
      const mes = periodoDe('mensual', r.inicio);
      return {
        hoy, periodo: { tipo: q.periodo, ...r, actual },
        posicion: await posicion(tx, userId), resumen: await resumen(tx, userId, r), anterior: await resumen(tx, userId, periodoAnterior(q.periodo, r)),
        compromisos: { total: sumar('0.00', ...delPeriodo.map((c) => c.monto)), cantidad: delPeriodo.length, lista: delPeriodo, vencidos: abiertos.filter((c) => c.estado === 'vencido').length },
        proximos: abiertos.slice(0, 5), evolucion: await evolucion(tx, userId, { inicio: sumarMeses(mes.inicio, -5), fin: mes.fin }, 'mes'),
        categorias: (await porCategoria(tx, userId, r, 'gasto')).slice(0, 5),
        presupuesto: await presupuestoDe(tx, userId, q.periodo, r.inicio, hoy), proyeccion: actual ? await proyectar(tx, userId, q.periodo, hoy) : null,
        metas: (await metasDe(tx, userId, hoy)).slice(0, 3),
      };
    });
  });
}
