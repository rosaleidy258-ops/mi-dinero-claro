import { useState } from 'react';
import { aCentavos } from '../../../shared/dinero.ts';
import { useFormato } from '../lib/contexto.tsx';
import { t } from '../lib/i18n.ts';
import type { Compromiso, PorCategoria, Punto } from '../lib/tipos.ts';
import { Icono } from './iconos.tsx';

/** Solo para dibujar: las cifras visibles siempre salen del texto decimal exacto. */
const n = (v: string) => Number(aCentavos(v)) / 100;
function techo(max: number): number { if (max <= 0) return 1000; const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= max)!; }
const corto = (v: number) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v));

export function IngresosGastos({ datos }: { datos: Punto[] }) {
  const { $, f } = useFormato();
  const [sel, setSel] = useState<number | null>(null), [tabla, setTabla] = useState(false);
  const dia = datos[0]?.periodo.length === 10;
  const nombre = (p: string, largo = false) => f(dia ? p : `${p}-01`, dia ? { day: 'numeric', month: largo ? 'long' : 'short' } : { month: largo ? 'long' : 'short', ...(largo ? { year: 'numeric' as const } : {}) }).replace('.', '');
  const W = 640, H = 220, izq = 44, base = H - 26, alto = base - 12, max = techo(Math.max(...datos.flatMap((d) => [n(d.ingresos), n(d.gastos)])));
  const paso = (W - izq) / datos.length, ancho = Math.min(22, Math.max(2, paso * 0.32)), cada = Math.ceil(datos.length / 8);
  const barra = (x: number, v: number) => { const h = (v / max) * alto; if (h <= 0) return ''; const r = Math.min(4, h, ancho / 2); return `M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${ancho - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`; };
  const s = sel === null ? null : datos[sel];
  return <figure className="grafico">
    <figcaption><span className="leyenda"><i className="c-ingreso" />{t('Ingresos')}</span><span className="leyenda"><i className="c-gasto" />{t('Gastos')}</span><button className="enlace" onClick={() => setTabla(!tabla)} aria-pressed={tabla}>{tabla ? t('Ver gráfico') : t('Ver tabla')}</button></figcaption>
    {tabla ? <div className="tabla-scroll"><table><thead><tr><th>{t('Período')}</th><th className="num">{t('Ingresos')}</th><th className="num">{t('Gastos')}</th></tr></thead><tbody>{datos.map((d) => <tr key={d.periodo}><td>{nombre(d.periodo, true)}</td><td className="num">{$(d.ingresos)}</td><td className="num">{$(d.gastos)}</td></tr>)}</tbody></table></div>
      : <div className="grafico-area" onMouseLeave={() => setSel(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={t('Ingresos y gastos por período')}>
          {[0, 0.5, 1].map((k) => <g key={k}><line x1={izq} x2={W} y1={base - alto * k} y2={base - alto * k} className="rejilla" /><text x={izq - 8} y={base - alto * k + 4} textAnchor="end">{corto(max * k)}</text></g>)}
          {datos.map((d, i) => { const c = izq + paso * (i + 0.5); return <g key={d.periodo} className={sel === i ? 'activo' : ''}>
            <path d={barra(c - ancho - 1, n(d.ingresos))} className="b-ingreso" /><path d={barra(c + 1, n(d.gastos))} className="b-gasto" />
            {i % cada === 0 && <text x={c} y={H - 6} textAnchor="middle">{nombre(d.periodo)}</text>}
            <rect x={izq + paso * i} y={0} width={paso} height={H} fill="transparent" tabIndex={0} role="img" aria-label={`${nombre(d.periodo, true)}: ${t('Ingresos')} ${$(d.ingresos)}, ${t('Gastos')} ${$(d.gastos)}`}
              onMouseEnter={() => setSel(i)} onFocus={() => setSel(i)} onBlur={() => setSel(null)} onClick={() => setSel(i)} /></g>; })}
        </svg>
        {s && <div className="globo" style={{ left: `clamp(0px, calc(${((izq + paso * (sel! + 0.5)) / W) * 100}% - 95px), calc(100% - 190px))` }} aria-hidden="true"><strong>{nombre(s.periodo, true)}</strong><span><i className="c-ingreso" />{$(s.ingresos)}</span><span><i className="c-gasto" />{$(s.gastos)}</span></div>}
      </div>}
  </figure>;
}

export function BarrasCategorias({ datos }: { datos: PorCategoria[] }) {
  const { $ } = useFormato(), max = Math.max(...datos.map((d) => n(d.total)), 1);
  return <ul className="barras">{datos.map((d) => <li key={d.categoria_id}><Icono de={d.icono} tam={18} /><div><div className="fila"><span>{d.nombre}</span><strong>{$(d.total)}</strong></div><div className="barra"><div style={{ width: `calc((100% - 52px) * ${n(d.total) / max})` }} /><small>{d.porcentaje} %</small></div></div></li>)}</ul>;
}

/** La quincena (o el mes) como una regla de días: por dónde vas hoy y qué pagos te quedan. */
export function LineaPeriodo({ inicio, fin, hoy, pagos }: { inicio: string; fin: string; hoy: string; pagos: Compromiso[] }) {
  const { $, f } = useFormato(), a = Number(inicio.slice(8)), b = Number(fin.slice(8)), total = b - a || 1;
  const pos = (d: string) => ((Math.min(Math.max(d < inicio ? a : Number(d.slice(8)), a), b) - a) / total) * 100;
  const dentro = pagos.filter((p) => p.fecha >= inicio && p.fecha <= fin && p.fecha >= hoy);
  return <div className="regla"><div className="regla-via"><div className="regla-ida" style={{ width: `${pos(hoy)}%` }} />{dentro.map((p) => <i key={p.recordatorio_id + p.fecha} style={{ left: `${pos(p.fecha)}%` }} title={`${p.nombre}, ${f(p.fecha)}: ${$(p.monto)}`} />)}<b style={{ left: `${pos(hoy)}%` }} /></div>
    <div className="regla-pie"><span>{a}</span><span>{dentro.length ? dentro.length === 1 ? t('1 pago por delante') : t('{n} pagos por delante', { n: dentro.length }) : t('Sin pagos por delante')}</span><span>{b}</span></div></div>;
}
