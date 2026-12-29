/** Asistente básico: responde con cálculos directos sobre los registros. No usa IA ni envía datos a terceros. */
import { aCentavos, aTexto, comparar, dividir, esNegativo, formatear, proyectarDeuda, sumar, variacion } from '../../shared/dinero.ts';
import { fechaLarga } from '../../shared/fechas.ts';
import { una, type Tx } from '../db.ts';
import type { ContextoAsistente } from './contexto-asistente.ts';

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export async function responderConReglas(tx: Tx, userId: string, pregunta: string, c: ContextoAsistente): Promise<string> {
  const q = normal(pregunta), $ = (v: string) => formatear(v, c.moneda), f = (d: string) => fechaLarga(d, 'es', { day: 'numeric', month: 'long' });
  const sinDatos = c.ultimos_6_meses.every((m) => m.ingresos === '0.00' && m.gastos === '0.00');

  if (/invert|inversion|acciones|cripto|bitcoin|dolar.*(subir|bajar)/.test(q))
    return 'No puedo recomendarte inversiones ni predecir precios. Puedo ayudarte con lo que está en tus registros: gastos, presupuesto, deudas, metas y la proyección de tu quincena. Para invertir, consulta a un intermediario autorizado por la Superintendencia del Mercado de Valores.';

  if (/proyec|alcanz|llego|fin de (mes|quincena)|quincena|me queda|proximo cobro/.test(q)) {
    const esMes = /\bmes\b/.test(q) && !/quincena/.test(q), p = esMes ? c.proyeccion_mes : c.proyeccion_quincena;
    return [`**Proyección al ${f(p.fin)}**`, `- Disponible hoy: ${$(p.disponible)}`, `- Compromisos pendientes: ${$(p.compromisos)}`, `- Gasto diario estimado: ${$(p.gasto_diario)} × ${p.dias_restantes} días = ${$(p.gasto_estimado)}`,
      `- **Te quedarían ${$(p.sin_ingresos)}** sin contar nuevos ingresos`, ...(p.con_ingresos && p.ingreso_estimado !== '0.00' ? [`- Con tus cobros esperados (${$(p.ingreso_estimado!)}): ${$(p.con_ingresos)}`] : []), '',
      esNegativo(p.sin_ingresos) ? 'La proyección es negativa: revisa qué compromisos o gastos puedes mover antes de esa fecha.' : 'Si gastas menos que tu promedio diario, terminarás mejor que esta estimación.', '',
      'Supuestos: tu gasto diario se calcula con los últimos 30 días y no incluye compras con tarjeta de crédito. Es una estimación, no una garantía.'].join('\n');
  }

  if (/presupuest/.test(q)) {
    const p = c.presupuesto_mensual;
    if (p && !/suger|crear|hacer|recomiend|propon/.test(q)) {
      const alerta = p.categorias.filter((x) => x.estado !== 'bien');
      return [`**Tu presupuesto del mes: ${$(p.gastado)} de ${$(p.monto_total)} (${p.porcentaje} %)**`, ...p.categorias.map((x) => `- ${x.nombre}: ${$(x.gastado)} de ${$(x.limite)} (${x.porcentaje} %)`), '',
        alerta.length ? `Atención con: ${alerta.map((x) => x.nombre).join(', ')}.` : 'Todas tus categorías están dentro del límite.', ...(p.proyectado ? [`A este ritmo cerrarías el mes con ${$(p.proyectado)} en gastos.`] : [])].join('\n');
    }
    const base = c.mes_anterior.gastos_por_categoria;
    if (!base.length) return 'Para sugerirte un presupuesto necesito al menos un mes completo de gastos registrados. Mientras tanto, puedes crear uno a mano en Presupuestos.';
    const ing = c.mes_anterior.ingresos;
    return [`**Punto de partida para tu presupuesto mensual**`, `Basado en lo que gastaste el mes pasado (${$(c.mes_anterior.gastos)}):`, ...base.slice(0, 8).map((x) => `- ${x.nombre}: ${$(x.total)}`), '',
      comparar(ing, c.mes_anterior.gastos) > 0 ? `Tus ingresos fueron ${$(ing)}, así que te quedaron ${$(c.mes_anterior.ahorro)}. Puedes apartar una parte como meta de ahorro.` : `Gastaste más de lo que ingresó (${$(ing)}). Empieza reduciendo la categoría en la que tengas más control.`, '',
      'Supuesto: el mes pasado fue un mes típico. Ajusta los montos si hubo gastos extraordinarios.'].join('\n');
  }

  if (/deuda|prestamo|debo|cooperativa/.test(q)) {
    if (!c.deudas.length) return 'No tienes deudas pendientes registradas. Si debes algo, agrégalo en Deudas para ver cuánto falta y proyectar los pagos.';
    const total = sumar('0.00', ...c.deudas.map((d) => d.pendiente));
    return [`**Debes ${$(total)} en capital**`, ...c.deudas.map((d) => {
      const p = d.cuota ? proyectarDeuda(d.pendiente, d.tasa_anual, d.cuota) : null;
      return `- ${d.acreedor}: ${$(d.pendiente)}${d.tasa_anual ? ` al ${d.tasa_anual} % anual` : ''}${p?.posible ? `. Con cuotas de ${$(d.cuota!)}: unos ${p.cuotas} pagos y ${$(p.interesTotal)} en intereses` : p ? `. ${p.motivo}` : ''}`;
    }), '', c.deudas.length > 1 && c.deudas[0]!.tasa_anual ? `Si tienes dinero extra, abonarlo a la deuda de mayor tasa (${c.deudas[0]!.acreedor}) suele ahorrar más intereses.` : 'Los abonos extra a capital reducen los intereses futuros. Confirma con tu acreedor si aplica penalidad.', '',
      'Supuestos: tasa y cuota constantes, sin cargos por mora ni seguros.'].join('\n');
  }

  if (/meta|ahorr/.test(q)) {
    const cab = `Este mes: ingresos ${$(c.mes_actual.ingresos)}, gastos ${$(c.mes_actual.gastos)}, ahorro ${$(c.mes_actual.ahorro)}.`;
    if (!c.metas.length) return `${cab}\n\nTodavía no tienes metas de ahorro. Un buen comienzo es un fondo de emergencia; créalo en Metas.`;
    return [cab, '', '**Tus metas**', ...c.metas.map((m) => `- ${m.nombre}: ${$(m.acumulado)} de ${$(m.monto_objetivo)} (${m.porcentaje} %)${m.sugerencia ? `. Para llegar a tiempo, aparta ${$(m.sugerencia.quincenal)} por quincena` : ''}`)].join('\n');
  }

  if (/compar|mes pasado|mes anterior|aument|subi|baj/.test(q)) {
    const v = variacion(c.mes_actual.gastos, c.mes_anterior.gastos);
    const antes = new Map(c.mes_anterior.gastos_por_categoria.map((x) => [x.nombre, x.total]));
    const dif = c.mes_actual.gastos_por_categoria.map((x) => ({ n: x.nombre, d: aCentavos(x.total) - aCentavos(antes.get(x.nombre) ?? '0') })).filter((x) => x.d > 0n).sort((a, b) => (b.d > a.d ? 1 : -1)).slice(0, 4);
    return [`**Este mes contra el anterior**`, `- Ingresos: ${$(c.mes_actual.ingresos)} (antes ${$(c.mes_anterior.ingresos)})`, `- Gastos: ${$(c.mes_actual.gastos)} (antes ${$(c.mes_anterior.gastos)})${v === null ? '' : `, ${v > 0 ? '+' : ''}${v} %`}`,
      ...(dif.length ? ['', 'Donde más subió:', ...dif.map((x) => `- ${x.n}: +${$(aTexto(x.d))}`)] : []), '', `Ten en cuenta que este mes va hasta el ${f(c.hoy)} y el anterior está completo.`].join('\n');
  }

  if (/pagos?\b|vence|recordator|compromiso|pendiente/.test(q)) {
    if (!c.compromisos_30_dias.length) return 'No tienes pagos pendientes en los próximos 30 días, según tus recordatorios.';
    return [`**Tienes ${$(sumar('0.00', ...c.compromisos_30_dias.map((x) => x.monto)))} por pagar en 30 días**`, ...c.compromisos_30_dias.map((x) => `- ${f(x.fecha)}: ${x.nombre}, ${$(x.monto)}${x.estado === 'vencido' ? ' (vencido)' : ''}`)].join('\n');
  }

  // "¿Cuánto gasté en X?": busca en categorías y descripciones del mes.
  const m = /(?:en|de|para)\s+(?:el |la |los |las )?([a-z0-9ñ ]{3,40}?)\s*(?:este mes|esta quincena|\?|$)/.exec(q);
  if (/gast|cuanto/.test(q) && m && !/^(este|esta|total|dinero|mes)/.test(m[1]!)) {
    const r = (await una<{ total: string; n: number }>(tx, `SELECT coalesce(sum(abs(a.efecto)),0)::numeric(18,2) total, count(*) n FROM asientos a LEFT JOIN categorias g ON g.id=a.categoria_id
      WHERE a.user_id=$1 AND a.tipo='gasto' AND a.fecha BETWEEN $2 AND $3 AND (translate(lower(a.descripcion),'áéíóúü','aeiouu') LIKE $4 OR translate(lower(g.nombre),'áéíóúü','aeiouu') LIKE $4)`, [userId, c.mes_actual.inicio, c.hoy, `%${m[1]!.trim()}%`]))!;
    return r.n ? `Este mes llevas **${$(r.total)}** en gastos relacionados con “${m[1]!.trim()}”, en ${r.n} movimiento${r.n === 1 ? '' : 's'}.` : `No encontré gastos este mes que mencionen “${m[1]!.trim()}” en la descripción o la categoría.`;
  }

  if (/gast|en que se (me )?va|categoria/.test(q)) {
    const g = c.mes_actual.gastos_por_categoria;
    if (!g.length) return 'Todavía no hay gastos registrados este mes.';
    const dias = BigInt(Number(c.hoy.slice(8)));
    return [`**Este mes has gastado ${$(c.mes_actual.gastos)}**`, ...g.slice(0, 6).map((x) => `- ${x.nombre}: ${$(x.total)} (${x.porcentaje} %)`), '', `Es un promedio de ${$(aTexto(dividir(aCentavos(c.mes_actual.gastos), dias)))} por día. No incluye transferencias entre tus cuentas ni el capital de tus deudas.`].join('\n');
  }

  if (/saldo|disponible|tengo|patrimonio|dinero/.test(q)) {
    const p = c.posicion;
    return [`**Tienes ${$(p.disponible)} disponibles**`, `- Saldo total en tus cuentas: ${$(p.saldo_total)}`, `- Apartado en metas: ${$(p.apartado)}`, `- Tarjetas de crédito: ${$(p.tarjetas)}`, `- Deudas (capital): ${$(p.deudas)}`, `- Patrimonio: ${$(p.patrimonio)}`].join('\n');
  }

  return `${sinDatos ? 'Aún tienes pocos movimientos registrados; mientras más registres, más útil seré.\n\n' : ''}Puedo responder sobre tus propios registros. Prueba con:\n- ¿En qué se me va el dinero?\n- ¿Cuánto gasté en transporte?\n- ¿Me alcanza para la quincena?\n- Sugiéreme un presupuesto\n- ¿Cómo van mis deudas?\n- Compara este mes con el anterior`;
}
