/** Cálculos de panel, presupuestos y reportes. Todo sale de la vista `asientos`, por eso siempre cuadra con los movimientos. */
import { aCentavos, aTexto, comparar, dividir, interesMensual, participacion, porcentaje, restar, sumar, variacion } from '../../shared/dinero.ts';
import { diasEntre, periodoDe, sumarDias, type Fecha, type Rango, type TipoPeriodo } from '../../shared/fechas.ts';
import { filas, una, type Tx } from '../db.ts';
import { compromisos, perfilDe } from './dominio.ts';

const CERO = '0.00';

export interface Resumen { ingresos: string; gastos: string; ahorro: string; capital_deudas: string; aportes_metas: string }
export async function resumen(tx: Tx, userId: string, r: Rango): Promise<Resumen> {
  const f = (await una<Omit<Resumen, 'ahorro'>>(tx, `SELECT
      coalesce(sum(efecto) FILTER (WHERE tipo='ingreso'),0)::numeric(18,2) ingresos,
      coalesce(-sum(efecto) FILTER (WHERE tipo='gasto'),0)::numeric(18,2) gastos,
      coalesce(-sum(efecto) FILTER (WHERE tipo='pago_capital'),0)::numeric(18,2) capital_deudas,
      (SELECT coalesce(sum(CASE tipo WHEN 'aporte' THEN monto ELSE -monto END),0)::numeric(18,2) FROM aportes_ahorro WHERE user_id=$1 AND fecha BETWEEN $2 AND $3) aportes_metas
    FROM asientos WHERE user_id=$1 AND fecha BETWEEN $2 AND $3`, [userId, r.inicio, r.fin]))!;
  return { ...f, ahorro: restar(f.ingresos, f.gastos) };
}

export interface PorCategoria { categoria_id: string; nombre: string; icono: string; total: string; movimientos: number; porcentaje: number }
export async function porCategoria(tx: Tx, userId: string, r: Rango, tipo: 'ingreso' | 'gasto'): Promise<PorCategoria[]> {
  const f = await filas<Omit<PorCategoria, 'porcentaje'>>(tx, `SELECT c.id categoria_id, c.nombre, c.icono, abs(sum(a.efecto))::numeric(18,2) total, count(*) movimientos
     FROM asientos a JOIN categorias c ON c.id=a.categoria_id WHERE a.user_id=$1 AND a.tipo=$2 AND a.fecha BETWEEN $3 AND $4
     GROUP BY c.id ORDER BY abs(sum(a.efecto)) DESC, c.nombre`, [userId, tipo, r.inicio, r.fin]);
  const total = sumar(CERO, ...f.map((x) => x.total));
  return f.map((x) => ({ ...x, porcentaje: participacion(x.total, total) }));
}

export interface Punto { periodo: string; ingresos: string; gastos: string }
export async function evolucion(tx: Tx, userId: string, r: Rango, por: 'mes' | 'dia'): Promise<Punto[]> {
  const [paso, fmt] = por === 'mes' ? ['1 month', 'YYYY-MM'] : ['1 day', 'YYYY-MM-DD'];
  const u = por === 'mes' ? 'month' : 'day';
  return filas<Punto>(tx, `SELECT to_char(g,'${fmt}') periodo,
      coalesce(sum(a.efecto) FILTER (WHERE a.tipo='ingreso'),0)::numeric(18,2) ingresos,
      coalesce(-sum(a.efecto) FILTER (WHERE a.tipo='gasto'),0)::numeric(18,2) gastos
    FROM generate_series(date_trunc('${u}',$2::date::timestamp), $3::date::timestamp, interval '${paso}') g
    LEFT JOIN asientos a ON a.user_id=$1 AND a.fecha BETWEEN $2 AND $3 AND date_trunc('${u}',a.fecha::timestamp)=g
    GROUP BY g ORDER BY g`, [userId, r.inicio, r.fin]);
}

export interface Posicion { saldo_total: string; disponible: string; apartado: string; tarjetas: string; deudas: string; patrimonio: string }
/**
 * saldo_total = efectivo + bancos + ahorros (activos).
 * disponible  = cuentas marcadas para uso diario, menos lo apartado en metas dentro de esas mismas cuentas.
 * patrimonio  = activos − tarjetas − capital de deudas. Los apartados no restan: siguen siendo dinero de la persona.
 */
export async function posicion(tx: Tx, userId: string): Promise<Posicion> {
  const p = (await una<{ saldo_total: string; disponible: string; apartado: string; tarjetas: string; deudas: string }>(tx, `SELECT
      coalesce(sum(s.saldo) FILTER (WHERE c.tipo<>'tarjeta'),0)::numeric(18,2) saldo_total,
      coalesce(sum(s.saldo - s.apartado) FILTER (WHERE c.incluir_disponible),0)::numeric(18,2) disponible,
      coalesce(sum(s.apartado),0)::numeric(18,2) apartado,
      coalesce(sum(s.saldo) FILTER (WHERE c.tipo='tarjeta'),0)::numeric(18,2) tarjetas,
      (SELECT coalesce(sum(pendiente),0)::numeric(18,2) FROM saldos_deudas WHERE user_id=$1) deudas
    FROM cuentas c JOIN saldos_cuentas s ON s.cuenta_id=c.id WHERE c.user_id=$1`, [userId]))!;
  return { ...p, patrimonio: restar(sumar(p.saldo_total, p.tarjetas), p.deudas) };
}

export interface Proyeccion {
  fin: Fecha; disponible: string; compromisos: string; gasto_diario: string; dias_restantes: number; gasto_estimado: string;
  sin_ingresos: string; ingreso_estimado: string | null; con_ingresos: string | null;
}
/** Estimación: disponible − compromisos pendientes − gasto variable promedio de los últimos 30 días. */
export async function proyectar(tx: Tx, userId: string, tipo: TipoPeriodo, hoy: Fecha): Promise<Proyeccion> {
  const { fin } = periodoDe(tipo, hoy);
  const [pos, comp, perfil] = [await posicion(tx, userId), await compromisos(tx, userId, null, fin, hoy), await perfilDe(tx, userId)];
  const pendientes = sumar(CERO, ...comp.filter((c) => c.estado === 'pendiente' || c.estado === 'vencido').map((c) => c.monto));
  // Se excluyen los gastos que salieron de un recordatorio (ya cuentan como compromiso) y los hechos con tarjeta de crédito (no bajan el disponible hoy).
  const v = (await una<{ total: string; primero: Fecha | null }>(tx, `SELECT coalesce(sum(t.monto),0)::numeric(18,2) total, min(t.fecha) primero
     FROM transacciones t JOIN cuentas c ON c.id=t.cuenta_id
     WHERE t.user_id=$1 AND t.tipo='gasto' AND c.tipo<>'tarjeta' AND t.fecha BETWEEN $2 AND $3
       AND NOT EXISTS (SELECT 1 FROM recordatorio_pagos rp WHERE rp.transaccion_id=t.id)`, [userId, sumarDias(hoy, -29), hoy]))!;
  const dias = v.primero ? Math.max(7, diasEntre(v.primero, hoy) + 1) : 1;
  const diario = dividir(aCentavos(v.total), BigInt(dias));
  const restantes = diasEntre(hoy, fin);
  const estimado = aTexto(diario * BigInt(restantes));
  const sin = restar(restar(pos.disponible, pendientes), estimado);
  // Cobros esperados después de hoy y hasta el fin del período, según lo que la persona configuró.
  let ingreso: string | null = null;
  if (perfil.ingreso_estimado && comparar(perfil.ingreso_estimado, '0') > 0 && perfil.frecuencia_ingreso !== 'variable') {
    let n = 0;
    if (perfil.frecuencia_ingreso === 'semanal') n = Math.floor(restantes / 7);
    else for (let f = sumarDias(hoy, 1); f <= fin; f = sumarDias(f, 1)) {
      const finMes = periodoDe('mensual', f).fin;
      if (f === finMes || (perfil.frecuencia_ingreso === 'quincenal' && f.endsWith('-15'))) n++;
    }
    ingreso = aTexto(aCentavos(perfil.ingreso_estimado) * BigInt(n));
  }
  return { fin, disponible: pos.disponible, compromisos: pendientes, gasto_diario: aTexto(diario), dias_restantes: restantes, gasto_estimado: estimado,
    sin_ingresos: sin, ingreso_estimado: ingreso, con_ingresos: ingreso ? sumar(sin, ingreso) : null };
}

export type EstadoLimite = 'bien' | 'alerta' | 'excedido';
export interface PresupuestoCalc {
  id: string; periodicidad: TipoPeriodo; inicio: Fecha; fin: Fecha; monto_total: string; umbral_alerta: number; gastado: string; restante: string; porcentaje: number; estado: EstadoLimite;
  proyectado: string | null;
  categorias: { categoria_id: string; nombre: string; icono: string; limite: string; gastado: string; restante: string; porcentaje: number; estado: EstadoLimite }[];
}
export const estadoLimite = (gastado: string, limite: string, umbral: number): EstadoLimite =>
  comparar(gastado, limite) > 0 ? 'excedido' : aCentavos(gastado) * 100n >= aCentavos(limite) * BigInt(umbral) ? 'alerta' : 'bien';

export async function presupuestoDe(tx: Tx, userId: string, periodicidad: TipoPeriodo, f: Fecha, hoy: Fecha): Promise<PresupuestoCalc | null> {
  const r = periodoDe(periodicidad, f);
  const p = await una<{ id: string; monto_total: string; umbral_alerta: number }>(tx, 'SELECT id,monto_total,umbral_alerta FROM presupuestos WHERE user_id=$1 AND periodicidad=$2 AND inicio=$3', [userId, periodicidad, r.inicio]);
  if (!p) return null;
  const { gastos: gastado } = await resumen(tx, userId, r);
  const cats = await filas<{ categoria_id: string; nombre: string; icono: string; limite: string; gastado: string }>(tx, `SELECT pc.categoria_id, c.nombre, c.icono, pc.limite,
      coalesce((SELECT -sum(a.efecto) FROM asientos a WHERE a.user_id=$1 AND a.categoria_id=pc.categoria_id AND a.fecha BETWEEN $2 AND $3),0)::numeric(18,2) gastado
    FROM presupuesto_categorias pc JOIN categorias c ON c.id=pc.categoria_id WHERE pc.presupuesto_id=$4 ORDER BY pc.limite DESC, c.nombre`, [userId, r.inicio, r.fin, p.id]);
  // Ritmo de gasto extrapolado al final del período; solo tiene sentido en el período en curso.
  let proyectado: string | null = null;
  if (hoy >= r.inicio && hoy <= r.fin) {
    const van = BigInt(diasEntre(r.inicio, hoy) + 1), total = BigInt(diasEntre(r.inicio, r.fin) + 1);
    proyectado = aTexto(dividir(aCentavos(gastado) * total, van));
  }
  return { ...p, periodicidad, ...r, gastado, restante: restar(p.monto_total, gastado), porcentaje: porcentaje(gastado, p.monto_total), estado: estadoLimite(gastado, p.monto_total, p.umbral_alerta), proyectado,
    categorias: cats.map((c) => ({ ...c, restante: restar(c.limite, c.gastado), porcentaje: porcentaje(c.gastado, c.limite), estado: estadoLimite(c.gastado, c.limite, p.umbral_alerta) })) };
}

export interface MetaCalc {
  id: string; nombre: string; tipo: string; monto_objetivo: string; fecha_limite: Fecha | null; cuenta_id: string; cuenta: string; acumulado: string; faltante: string; porcentaje: number;
  sugerencia: { mensual: string; quincenal: string; quincenas: number } | null; vencida: boolean;
}
export async function metasDe(tx: Tx, userId: string, hoy: Fecha): Promise<MetaCalc[]> {
  const ms = await filas<Omit<MetaCalc, 'faltante' | 'porcentaje' | 'sugerencia' | 'vencida'>>(tx, `SELECT m.id,m.nombre,m.tipo,m.monto_objetivo,m.fecha_limite,m.cuenta_id,c.nombre cuenta,s.acumulado
     FROM metas_ahorro m JOIN saldos_metas s ON s.meta_id=m.id JOIN cuentas c ON c.id=m.cuenta_id WHERE m.user_id=$1 ORDER BY m.fecha_limite NULLS LAST, m.creado_en`, [userId]);
  return ms.map((m) => {
    const falta = comparar(m.acumulado, m.monto_objetivo) >= 0 ? CERO : restar(m.monto_objetivo, m.acumulado);
    let sugerencia: MetaCalc['sugerencia'] = null;
    if (m.fecha_limite && m.fecha_limite > hoy && falta !== CERO) {
      let quincenas = 0; // quincenas que terminan de aquí a la fecha límite
      for (let r = periodoDe('quincenal', hoy); r.fin <= m.fecha_limite && quincenas < 2400; r = periodoDe('quincenal', sumarDias(r.fin, 1))) quincenas++;
      const q = BigInt(Math.max(1, quincenas));
      const techo = (n: bigint, d: bigint) => (n + d - 1n) / d; // hacia arriba: que la suma alcance la meta
      const porQ = techo(aCentavos(falta), q);
      sugerencia = { quincenal: aTexto(porQ), mensual: aTexto(quincenas <= 1 ? porQ : porQ * 2n), quincenas: Number(q) };
    }
    return { ...m, faltante: falta, porcentaje: porcentaje(m.acumulado, m.monto_objetivo), sugerencia, vencida: !!m.fecha_limite && m.fecha_limite < hoy && falta !== CERO };
  });
}

export const interesSugerido = (pendiente: string, tasa: string | null): string => (tasa ? aTexto(interesMensual(aCentavos(pendiente), tasa)) : CERO);
export { variacion };
