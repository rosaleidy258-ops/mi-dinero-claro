import { periodoAnterior, periodoDe, sumarDias, sumarMeses, type Fecha } from '../../shared/fechas.ts';
import { filas, type Tx } from '../db.ts';
import { evolucion, metasDe, porCategoria, posicion, presupuestoDe, proyectar, resumen } from './analisis.ts';
import { compromisos, perfilDe } from './dominio.ts';

/** Todo lo que el asistente puede ver: solo datos de esta persona (RLS), ya calculados, sin correo, nombre ni notas. */
export async function contextoAsistente(tx: Tx, userId: string, hoy: Fecha) {
  const p = await perfilDe(tx, userId), mes = periodoDe('mensual', hoy), q = periodoDe('quincenal', hoy), ant = periodoAnterior('mensual', mes);
  return {
    hoy, moneda: p.moneda, frecuencia_ingreso: p.frecuencia_ingreso, ingreso_estimado_por_cobro: p.ingreso_estimado,
    posicion: await posicion(tx, userId),
    mes_actual: { ...mes, ...(await resumen(tx, userId, mes)), gastos_por_categoria: await porCategoria(tx, userId, mes, 'gasto') },
    mes_anterior: { ...ant, ...(await resumen(tx, userId, ant)), gastos_por_categoria: await porCategoria(tx, userId, ant, 'gasto') },
    quincena_actual: { ...q, ...(await resumen(tx, userId, q)) },
    ultimos_6_meses: await evolucion(tx, userId, { inicio: sumarMeses(mes.inicio, -5), fin: hoy }, 'mes'),
    proyeccion_quincena: await proyectar(tx, userId, 'quincenal', hoy), proyeccion_mes: await proyectar(tx, userId, 'mensual', hoy),
    presupuesto_mensual: await presupuestoDe(tx, userId, 'mensual', hoy, hoy), presupuesto_quincenal: await presupuestoDe(tx, userId, 'quincenal', hoy, hoy),
    deudas: await filas<{ acreedor: string; pendiente: string; tasa_anual: string | null; cuota: string | null; fecha_vencimiento: string | null }>(tx,
      'SELECT d.acreedor,s.pendiente,trim_scale(d.tasa_anual)::text tasa_anual,d.cuota,d.fecha_vencimiento FROM deudas d JOIN saldos_deudas s ON s.deuda_id=d.id WHERE s.pendiente>0 ORDER BY d.tasa_anual DESC NULLS LAST'),
    metas: (await metasDe(tx, userId, hoy)).map(({ nombre, monto_objetivo, acumulado, faltante, porcentaje, fecha_limite, sugerencia }) => ({ nombre, monto_objetivo, acumulado, faltante, porcentaje, fecha_limite, sugerencia })),
    compromisos_30_dias: (await compromisos(tx, userId, null, sumarDias(hoy, 30), hoy)).filter((c) => c.estado === 'pendiente' || c.estado === 'vencido').map(({ nombre, monto, fecha, estado }) => ({ nombre, monto, fecha, estado })),
    movimientos_recientes: await filas<{ fecha: string; tipo: string; descripcion: string; categoria: string | null; monto: string }>(tx, `SELECT a.fecha,a.tipo,a.descripcion,g.nombre categoria,abs(a.efecto)::numeric(18,2) monto
      FROM asientos a LEFT JOIN categorias g ON g.id=a.categoria_id WHERE a.user_id=$1 AND a.fecha>=$2 AND NOT (a.origen='transferencia' AND a.efecto>0) ORDER BY a.fecha DESC, a.creado_en DESC LIMIT 120`, [userId, sumarDias(hoy, -60)]),
  };
}
export type ContextoAsistente = Awaited<ReturnType<typeof contextoAsistente>>;
