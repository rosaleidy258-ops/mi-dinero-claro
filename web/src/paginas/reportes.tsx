import { Download } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { periodoDe, sumarMeses } from '../../../shared/fechas.ts';
import { BarrasCategorias, IngresosGastos } from '../componentes/graficos.tsx';
import { Campo, Cargar, Dato, Encabezado, Lista, Vacio } from '../componentes/ui.tsx';
import { consulta, descargar } from '../lib/api.ts';
import { useAccion, useDatos, useFormato, useYo } from '../lib/contexto.tsx';
import { t } from '../lib/i18n.ts';
import type { PorCategoria, Punto, Resumen } from '../lib/tipos.ts';

interface Rep { inicio: string; fin: string; resumen: Resumen; anterior: { inicio: string; fin: string; resumen: Resumen }; variacion: Record<'ingresos' | 'gastos' | 'ahorro', number | null>; gastos: PorCategoria[]; gastos_anterior: PorCategoria[]; ingresos: PorCategoria[]; evolucion: Punto[] }
export function Reportes() {
  const yo = useYo(), { $, f } = useFormato(), [q, setQ] = useSearchParams(), { correr, ocupado } = useAccion();
  const mes = periodoDe('mensual', yo.hoy), quin = periodoDe('quincenal', yo.hoy), ant = periodoDe('mensual', sumarMeses(mes.inicio, -1));
  const rangos: Record<string, [string, string, string]> = { mes: [t('Este mes'), mes.inicio, mes.fin], quincena: [t('Esta quincena'), quin.inicio, quin.fin], anterior: [t('Mes pasado'), ant.inicio, ant.fin], seis: [t('Últimos 6 meses'), sumarMeses(mes.inicio, -5), mes.fin], ano: [t('Este año'), `${yo.hoy.slice(0, 4)}-01-01`, `${yo.hoy.slice(0, 4)}-12-31`] };
  const elegido = q.get('r') ?? 'mes', libre = !rangos[elegido], desde = libre ? q.get('desde') ?? mes.inicio : rangos[elegido]![1], hasta = libre ? q.get('hasta') ?? mes.fin : rangos[elegido]![2];
  const [compara, setCompara] = useState(true), d = useDatos<Rep>('/reportes' + consulta({ desde, hasta }));
  const cambio = (v: number | null) => (v === null ? null : t('{s}{v} % frente al período anterior', { s: v > 0 ? '+' : '', v }));
  return <><Encabezado titulo={t('Reportes')} />
    <div className="tarjeta filtros"><Lista etiqueta={t('Período')} value={libre ? 'libre' : elegido} onChange={(e) => setQ(e.target.value === 'libre' ? { r: 'libre', desde, hasta } : { r: e.target.value }, { replace: true })}>{Object.entries(rangos).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}<option value="libre">{t('Elegir fechas')}</option></Lista>
      {libre && <><Campo etiqueta={t('Desde')} type="date" value={desde} onChange={(e) => e.target.value && setQ({ r: 'libre', desde: e.target.value, hasta }, { replace: true })} /><Campo etiqueta={t('Hasta')} type="date" value={hasta} onChange={(e) => e.target.value && setQ({ r: 'libre', desde, hasta: e.target.value }, { replace: true })} /></>}
      <div className="exportar" role="group" aria-label={t('Exportar')}>{(['csv', 'xlsx', 'pdf'] as const).map((x) => <button key={x} className="btn claro" disabled={ocupado || (x !== 'csv' && !yo.plan.exportar_avanzado)} onClick={() => correr(() => descargar('/reportes/exportar' + consulta({ desde, hasta, formato: x })), t('Archivo descargado'))}><Download size={16} />{x === 'xlsx' ? 'Excel' : x.toUpperCase()}</button>)}</div>
      {!yo.plan.exportar_avanzado && <p className="suave">{t('Excel y PDF están en los planes Premium.')} <Link to="/planes">{t('Ver planes')}</Link></p>}</div>
    <Cargar q={d}>{(r) => { const previo = new Map(r.gastos_anterior.map((c) => [c.categoria_id, c.total])); return <>
      <dl className="cifras"><Dato nombre={t('Ingresos')} nota={cambio(r.variacion.ingresos)}>{$(r.resumen.ingresos)}</Dato><Dato nombre={t('Gastos')} nota={cambio(r.variacion.gastos)}>{$(r.resumen.gastos)}</Dato><Dato nombre={t('Ahorro')} nota={cambio(r.variacion.ahorro) ?? t('Ingresos menos gastos')}>{$(r.resumen.ahorro)}</Dato><Dato nombre={t('Capital pagado a deudas')} nota={t('No se cuenta como gasto')}>{$(r.resumen.capital_deudas)}</Dato></dl>
      <section className="tarjeta"><h2>{t('Evolución')}</h2><IngresosGastos datos={r.evolucion} /></section>
      <div className="rejilla2"><section className="tarjeta"><h2>{t('Gastos por categoría')}</h2>{r.gastos.length ? <BarrasCategorias datos={r.gastos} /> : <Vacio titulo={t('Sin gastos en este período')} />}</section><section className="tarjeta"><h2>{t('Ingresos por categoría')}</h2>{r.ingresos.length ? <BarrasCategorias datos={r.ingresos} /> : <Vacio titulo={t('Sin ingresos en este período')} />}</section></div>
      <section className="tarjeta"><div className="tarjeta-titulo"><h2>{t('Comparación con {a} – {b}', { a: f(r.anterior.inicio, { day: 'numeric', month: 'short' }), b: f(r.anterior.fin) })}</h2><button className="enlace" aria-expanded={compara} onClick={() => setCompara(!compara)}>{compara ? t('Ocultar') : t('Mostrar')}</button></div>
        {compara && <div className="tabla-scroll"><table><thead><tr><th>{t('Concepto')}</th><th className="num">{t('Anterior')}</th><th className="num">{t('Este período')}</th></tr></thead><tbody>
          <tr><td><strong>{t('Ingresos')}</strong></td><td className="num">{$(r.anterior.resumen.ingresos)}</td><td className="num">{$(r.resumen.ingresos)}</td></tr><tr><td><strong>{t('Gastos')}</strong></td><td className="num">{$(r.anterior.resumen.gastos)}</td><td className="num">{$(r.resumen.gastos)}</td></tr>
          {[...r.gastos, ...r.gastos_anterior.filter((c) => !r.gastos.some((x) => x.categoria_id === c.categoria_id)).map((c) => ({ ...c, total: '0.00' }))].map((c) => <tr key={c.categoria_id}><td className="sangria">{c.nombre}</td><td className="num">{$(previo.get(c.categoria_id) ?? '0.00')}</td><td className="num">{$(c.total)}</td></tr>)}
          <tr className="total"><td><strong>{t('Ahorro')}</strong></td><td className="num">{$(r.anterior.resumen.ahorro)}</td><td className="num">{$(r.resumen.ahorro)}</td></tr></tbody></table></div>}</section></>; }}</Cargar></>;
}
