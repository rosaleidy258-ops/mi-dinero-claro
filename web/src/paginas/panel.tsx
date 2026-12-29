import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { comparar, esNegativo, restar } from '../../../shared/dinero.ts';
import type { TipoPeriodo } from '../../../shared/fechas.ts';
import { BarrasCategorias, IngresosGastos, LineaPeriodo } from '../componentes/graficos.tsx';
import { Icono } from '../componentes/iconos.tsx';
import { Cargar, Dato, Encabezado, Progreso, SelectorPeriodo, Vacio } from '../componentes/ui.tsx';
import { consulta } from '../lib/api.ts';
import { useDatos, useFormato, useYo } from '../lib/contexto.tsx';
import { t } from '../lib/i18n.ts';
import type { Compromiso, Panel as TPanel } from '../lib/tipos.ts';

export function FilaPago({ p, children }: { p: Compromiso; children?: React.ReactNode }) {
  const { $, f } = useFormato();
  return <li className={`linea ${children ? 'con-accion' : ''}`}><Icono de={p.tipo} /><div className="linea-texto"><strong>{p.nombre}</strong><small className={p.estado === 'vencido' ? 'mal' : ''}>{p.estado === 'vencido' ? t('Venció el {f}', { f: f(p.fecha, { day: 'numeric', month: 'short' }) }) : p.estado === 'pendiente' ? t('Vence el {f}', { f: f(p.fecha, { day: 'numeric', month: 'short' }) }) : f(p.fecha, { day: 'numeric', month: 'short' })}</small></div><span className="linea-monto">{$(p.monto)}</span>{children}</li>;
}

export function Panel() {
  const [q, setQ] = useSearchParams(), { $, f } = useFormato(), yo = useYo();
  const tipo = (q.get('p') === 'quincenal' ? 'quincenal' : 'mensual') as TipoPeriodo;
  const d = useDatos<TPanel>('/panel' + consulta({ periodo: tipo, fecha: q.get('f') }));
  return <>
    <Encabezado titulo={t('Hola, {n}', { n: yo.perfil.nombre.split(' ')[0]! })} />
    <Cargar q={d}>{(x) => {
      const nuevo = x.evolucion.every((e) => e.ingresos === '0.00' && e.gastos === '0.00');
      const vs = (a: string, b: string) => { const c = comparar(a, b); return b === '0.00' ? null : c === 0 ? t('Igual que el período anterior') : c > 0 ? t('{m} más que el período anterior', { m: $(restar(a, b), false) }) : t('{m} menos que el período anterior', { m: $(restar(b, a), false) }); };
      return <>
        <section className="heroe" aria-label={t('Tu posición hoy')}>
          <div><span className="heroe-titulo">{t('Disponible')}</span><strong className="heroe-monto">{$(x.posicion.disponible)}</strong>
            <dl className="heroe-datos"><div><dt>{t('Saldo total')}</dt><dd>{$(x.posicion.saldo_total)}</dd></div><div><dt>{t('Apartado en metas')}</dt><dd>{$(x.posicion.apartado)}</dd></div><div><dt>{t('Patrimonio')}</dt><dd>{$(x.posicion.patrimonio)}</dd></div></dl></div>
          {x.proyeccion && <div className="heroe-regla"><LineaPeriodo inicio={x.periodo.inicio} fin={x.periodo.fin} hoy={x.hoy} pagos={x.compromisos.lista} />
            <p>{esNegativo(x.proyeccion.sin_ingresos) ? t('A tu ritmo te faltarían {m} al {f}, sin contar nuevos ingresos.', { m: $(x.proyeccion.sin_ingresos.slice(1), false), f: f(x.proyeccion.fin, { day: 'numeric', month: 'long' }) }) : t('A tu ritmo te quedarían {m} al {f}, sin contar nuevos ingresos.', { m: $(x.proyeccion.sin_ingresos, false), f: f(x.proyeccion.fin, { day: 'numeric', month: 'long' }) })}</p></div>}
        </section>
        <nav className="rapidas" aria-label={t('Agregar')}><Link to="/nuevo/gasto"><ArrowUpRight size={20} />{t('Gasto')}</Link><Link to="/nuevo/ingreso"><ArrowDownLeft size={20} />{t('Ingreso')}</Link><Link to="/nuevo/transferencia"><ArrowLeftRight size={20} />{t('Transferencia')}</Link></nav>
        <SelectorPeriodo tipo={tipo} rango={x.periodo} cambiar={(p, fe) => setQ({ p, f: fe }, { replace: true })} />
        <dl className="cifras">
          <Dato nombre={t('Ingresos')} nota={vs(x.resumen.ingresos, x.anterior.ingresos)}>{$(x.resumen.ingresos)}</Dato>
          <Dato nombre={t('Gastos')} nota={vs(x.resumen.gastos, x.anterior.gastos)}>{$(x.resumen.gastos)}</Dato>
          <Dato nombre={t('Ahorro')} nota={t('{m} aportados a metas', { m: $(x.resumen.aportes_metas, false) })}>{$(x.resumen.ahorro)}</Dato>
          <Dato nombre={t('Compromisos pendientes')} nota={x.compromisos.vencidos ? <span className="mal">{t('Vencidos: {n}', { n: x.compromisos.vencidos })}</span> : t('Pagos: {n}', { n: x.compromisos.cantidad })}>{$(x.compromisos.total)}</Dato>
        </dl>
        <div className="rejilla2">
          <section className="tarjeta"><div className="tarjeta-titulo"><h2>{t('Ingresos y gastos')}</h2><Link to="/reportes">{t('Ver reportes')}</Link></div>{nuevo ? <Vacio titulo={t('Aquí verás tu evolución')} accion={<Link className="btn" to="/nuevo/gasto">{t('Registrar mi primer movimiento')}</Link>}>{t('Registra ingresos y gastos para comparar un mes con otro.')}</Vacio> : <IngresosGastos datos={x.evolucion} />}</section>
          <section className="tarjeta"><div className="tarjeta-titulo"><h2>{t('Próximos pagos')}</h2><Link to="/calendario">{t('Ver calendario')}</Link></div>
            {x.proximos.length ? <ul className="lista">{x.proximos.map((p) => <FilaPago key={p.recordatorio_id + p.fecha} p={p} />)}</ul> : <Vacio titulo={t('Nada por pagar')} accion={<Link className="btn claro" to="/calendario?nuevo=1">{t('Crear recordatorio')}</Link>}>{t('Agrega el alquiler, la luz o tus préstamos para no olvidarlos.')}</Vacio>}</section>
          <section className="tarjeta"><div className="tarjeta-titulo"><h2>{t('Presupuesto')}</h2><Link to={`/presupuestos?p=${tipo}&f=${x.periodo.inicio}`}>{t('Ver detalle')}</Link></div>
            {x.presupuesto ? <><div className="fila"><strong>{$(x.presupuesto.gastado)}</strong><span className="suave">{t('de {m}', { m: $(x.presupuesto.monto_total) })}</span></div><Progreso valor={x.presupuesto.porcentaje} estado={x.presupuesto.estado} etiqueta={t('Presupuesto usado')} />
              <ul className="mini">{x.presupuesto.categorias.slice(0, 4).map((c) => <li key={c.categoria_id}><span>{c.nombre}</span><span className={c.estado === 'excedido' ? 'mal' : c.estado === 'alerta' ? 'ojo' : ''}>{c.porcentaje} %</span></li>)}</ul></>
              : <Vacio titulo={t('Sin presupuesto para este período')} accion={<Link className="btn claro" to={`/presupuestos?p=${tipo}&f=${x.periodo.inicio}`}>{t('Crear presupuesto')}</Link>} />}</section>
          <section className="tarjeta"><div className="tarjeta-titulo"><h2>{t('En qué se va')}</h2></div>{x.categorias.length ? <BarrasCategorias datos={x.categorias} /> : <Vacio titulo={t('Sin gastos en este período')} />}</section>
          {x.metas.length > 0 && <section className="tarjeta"><div className="tarjeta-titulo"><h2>{t('Metas de ahorro')}</h2><Link to="/metas">{t('Ver todas')}</Link></div><ul className="metas-mini">{x.metas.map((m) => <li key={m.id}><Link to={`/metas/${m.id}`}><div className="fila"><strong>{m.nombre}</strong><span>{m.porcentaje} %</span></div><Progreso valor={m.porcentaje} estado="meta" etiqueta={m.nombre} /><small>{t('{a} de {b}', { a: $(m.acumulado), b: $(m.monto_objetivo) })}</small></Link></li>)}</ul></section>}
        </div>
      </>;
    }}</Cargar>
  </>;
}
