import { z } from 'zod';
import { fecha } from '../../shared/esquemas.ts';
import { diasEntre, sumarDias } from '../../shared/fechas.ts';
import type { App, Contexto } from '../app.ts';
import { filas, una } from '../db.ts';
import { ErrorApp } from '../errores.ts';
import { exigir } from '../seguridad.ts';
import { evolucion, porCategoria, resumen, variacion } from '../servicios/analisis.ts';
import { hoyDe, perfilDe, planDe } from '../servicios/dominio.ts';
import { aCSV, aPDF, aXLSX, type DatosReporte, type FilaExport } from '../servicios/exportar.ts';

const Rango = z.object({ desde: fecha, hasta: fecha }).refine((r) => r.hasta >= r.desde, { path: ['hasta'], message: 'La fecha final debe ser posterior a la inicial' }).refine((r) => diasEntre(r.desde, r.hasta) <= 1830, { path: ['hasta'], message: 'El período máximo es de 5 años' });

export function rutasReportes(app: App, ctx: Contexto): void {
  const { bd } = ctx;
  app.get('/reportes', async (req) => {
    const { userId } = exigir(req);
    const q = Rango.parse(req.query), r = { inicio: q.desde, fin: q.hasta };
    const dias = diasEntre(r.inicio, r.fin) + 1;
    const mesesCompletos = r.inicio.endsWith('-01') && sumarDias(r.fin, 1).endsWith('-01');
    const n = mesesCompletos ? (+r.fin.slice(0, 4) - +r.inicio.slice(0, 4)) * 12 + +r.fin.slice(5, 7) - +r.inicio.slice(5, 7) + 1 : 0;
    // Meses completos se comparan con meses completos; otro rango, con la misma cantidad de días anteriores.
    const ini = mesesCompletos ? (() => { const t = +r.inicio.slice(0, 4) * 12 + +r.inicio.slice(5, 7) - 1 - n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`; })() : sumarDias(r.inicio, -dias);
    const ant = { inicio: ini, fin: sumarDias(r.inicio, -1) };
    return bd.usuario(userId, async (tx) => {
      const [a, b] = [await resumen(tx, userId, r), await resumen(tx, userId, ant)];
      return {
        ...r, resumen: a, anterior: { ...ant, resumen: b }, variacion: { ingresos: variacion(a.ingresos, b.ingresos), gastos: variacion(a.gastos, b.gastos), ahorro: variacion(a.ahorro, b.ahorro) },
        gastos: await porCategoria(tx, userId, r, 'gasto'), gastos_anterior: await porCategoria(tx, userId, ant, 'gasto'), ingresos: await porCategoria(tx, userId, r, 'ingreso'),
        evolucion: await evolucion(tx, userId, r, dias > 45 ? 'mes' : 'dia'), agrupado: dias > 45 ? 'mes' : 'dia',
      };
    });
  });

  app.get('/reportes/exportar', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, res) => {
    const { userId, esDemo } = exigir(req);
    const q = Rango.parse(req.query);
    const { formato } = z.object({ formato: z.enum(['csv', 'xlsx', 'pdf']) }).parse(req.query);
    const d = await bd.usuario(userId, async (tx): Promise<DatosReporte> => {
      const plan = await planDe(tx, userId);
      if (formato !== 'csv' && !plan.exportar_avanzado) throw new ErrorApp(402, 'limite_plan', 'La exportación a Excel y PDF está incluida en los planes Premium. El CSV es gratuito.');
      const r = { inicio: q.desde, fin: q.hasta }, p = await perfilDe(tx, userId);
      const n = (await una<{ n: number }>(tx, 'SELECT count(*) n FROM asientos WHERE user_id=$1 AND fecha BETWEEN $2 AND $3', [userId, r.inicio, r.fin]))!.n;
      if (n > (formato === 'pdf' ? 5000 : 50000)) throw new ErrorApp(413, 'reporte_grande', 'Hay demasiados movimientos para un solo archivo. Elige un período más corto.');
      return {
        nombre: p.nombre, demo: esDemo, moneda: p.moneda, ...r, generado: await hoyDe(tx, userId, ctx.hoy), resumen: await resumen(tx, userId, r),
        gastos: await porCategoria(tx, userId, r, 'gasto'), ingresos: await porCategoria(tx, userId, r, 'ingreso'),
        filas: await filas<FilaExport>(tx, `SELECT a.fecha,a.tipo,a.descripcion,g.nombre categoria,c.nombre cuenta,k.nombre contraparte,a.metodo_pago,a.efecto::numeric(18,2) efecto,a.notas
          FROM asientos a JOIN cuentas c ON c.id=a.cuenta_id LEFT JOIN cuentas k ON k.id=a.contraparte_id LEFT JOIN categorias g ON g.id=a.categoria_id
          WHERE a.user_id=$1 AND a.fecha BETWEEN $2 AND $3 AND NOT (a.origen='transferencia' AND a.efecto>0) ORDER BY a.fecha, a.creado_en, a.id, a.tipo`, [userId, r.inicio, r.fin]),
      };
    });
    const [cuerpo, mime] = formato === 'csv' ? [aCSV(d), 'text/csv; charset=utf-8'] : formato === 'xlsx' ? [aXLSX(d), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] : [await aPDF(d), 'application/pdf'];
    return res.header('Content-Disposition', `attachment; filename="mi-dinero-claro_${q.desde}_${q.hasta}.${formato}"`).type(mime).send(cuerpo);
  });
}
