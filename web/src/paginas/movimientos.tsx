import { Search, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { METODOS } from '../../../shared/esquemas.ts';
import { Icono } from '../componentes/iconos.tsx';
import { Area, Campo, CampoDinero, Cargar, Encabezado, Formulario, Guardar, importe, Lista, Segmentos, Vacio } from '../componentes/ui.tsx';
import { api, consulta } from '../lib/api.ts';
import { cuentaHabitual, useAccion, useDatos, useFormato, useUi, useYo } from '../lib/contexto.tsx';
import { idioma, t } from '../lib/i18n.ts';
import { nombreMetodo, nombreTipoMov } from '../lib/textos.ts';
import type { Categoria, Cuenta, Movimiento } from '../lib/tipos.ts';

const FILTROS = ['q', 'tipo', 'cuenta_id', 'categoria_id', 'metodo_pago', 'desde', 'hasta'] as const;
interface Respuesta { total: number; ingresos: string; gastos: string; movimientos: Movimiento[]; pagina: number; paginas: number }

export function Movimientos() {
  const [q, setQ] = useSearchParams(), { $, f } = useFormato();
  const v = Object.fromEntries(FILTROS.map((k) => [k, q.get(k) ?? ''])) as Record<(typeof FILTROS)[number], string>;
  const activos = FILTROS.filter((k) => k !== 'q' && v[k]).length, [abierto, setAbierto] = useState(activos > 0), [texto, setTexto] = useState(v.q);
  const poner = (k: string, x: string) => setQ((p) => { const n = new URLSearchParams(p); if (x) n.set(k, x); else n.delete(k); if (k !== 'pagina') n.delete('pagina'); return n; }, { replace: true });
  useEffect(() => { if (texto === v.q) return; const x = setTimeout(() => poner('q', texto), 300); return () => clearTimeout(x); }, [texto]);
  const d = useDatos<Respuesta>('/movimientos' + consulta({ ...v, pagina: q.get('pagina') })), cuentas = useDatos<{ cuentas: Cuenta[] }>('/cuentas').data?.cuentas ?? [], cats = useDatos<Categoria[]>('/categorias').data ?? [];
  return <>
    <Encabezado titulo={t('Movimientos')}><Link className="btn solo-grande" to="/nuevo/gasto">{t('Agregar movimiento')}</Link></Encabezado>
    <div className="buscador"><div className="busca"><Search size={18} aria-hidden="true" /><input type="search" aria-label={t('Buscar movimientos')} placeholder={t('Buscar por descripción o nota')} value={texto} onChange={(e) => setTexto(e.target.value)} /></div><button className="btn claro" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}><SlidersHorizontal size={18} />{activos ? t('Filtros ({n})', { n: activos }) : t('Filtros')}</button></div>
    {abierto && <div className="tarjeta filtros">
      <Lista etiqueta={t('Tipo')} value={v.tipo} onChange={(e) => poner('tipo', e.target.value)}><option value="">{t('Todos')}</option>{['ingreso', 'gasto', 'transferencia', 'pago_capital', 'desembolso'].map((x) => <option key={x} value={x}>{nombreTipoMov(x)}</option>)}</Lista>
      <Lista etiqueta={t('Cuenta')} value={v.cuenta_id} onChange={(e) => poner('cuenta_id', e.target.value)}><option value="">{t('Todas')}</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</Lista>
      <Lista etiqueta={t('Categoría')} value={v.categoria_id} onChange={(e) => poner('categoria_id', e.target.value)}><option value="">{t('Todas')}</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</Lista>
      <Lista etiqueta={t('Método de pago')} value={v.metodo_pago} onChange={(e) => poner('metodo_pago', e.target.value)}><option value="">{t('Todos')}</option>{METODOS.map((x) => <option key={x} value={x}>{nombreMetodo(x)}</option>)}</Lista>
      <Campo etiqueta={t('Desde')} type="date" value={v.desde} onChange={(e) => poner('desde', e.target.value)} /><Campo etiqueta={t('Hasta')} type="date" value={v.hasta} onChange={(e) => poner('hasta', e.target.value)} />
      {activos > 0 && <button className="enlace" onClick={() => { setQ(v.q ? { q: v.q } : {}); }}>{t('Quitar filtros')}</button>}
    </div>}
    <Cargar q={d}>{(x) => !x.total ? (activos || v.q ? <Vacio titulo={t('Ningún movimiento coincide')}>{t('Prueba con otras palabras o quita algún filtro.')}</Vacio> : <Vacio titulo={t('Todavía no hay movimientos')} accion={<Link className="btn" to="/nuevo/gasto">{t('Registrar mi primer movimiento')}</Link>}>{t('Empieza por lo que gastaste hoy.')}</Vacio>) : <>
      <p className="suave totales">{x.total === 1 ? t('1 movimiento') : t('{n} movimientos', { n: x.total })} · {t('Ingresos')} {$(x.ingresos)} · {t('Gastos')} {$(x.gastos)}</p>
      <div className="tarjeta dias">{[...Map.groupBy(x.movimientos, (m) => m.fecha)].map(([fecha, ms]) => <section key={fecha} className="dia"><h2>{f(fecha, { weekday: 'long', day: 'numeric', month: 'long' })}</h2><ul className="lista">{ms.map((m) => <Fila key={m.origen + m.id + m.tipo} m={m} porCuenta={!!v.cuenta_id} />)}</ul></section>)}</div>
      {x.paginas > 1 && <nav className="paginas" aria-label={t('Páginas')}><button className="btn claro" disabled={x.pagina <= 1} onClick={() => poner('pagina', String(x.pagina - 1))}>{t('Más recientes')}</button><span>{x.pagina} / {x.paginas}</span><button className="btn claro" disabled={x.pagina >= x.paginas} onClick={() => poner('pagina', String(x.pagina + 1))}>{t('Más antiguos')}</button></nav>}
    </>}</Cargar>
  </>;
}
function Fila({ m, porCuenta }: { m: Movimiento; porCuenta: boolean }) {
  const { $ } = useFormato(), esTr = m.tipo === 'transferencia', neutro = esTr && !porCuenta;
  const cuerpo = <><Icono de={m.icono ?? m.tipo} /><div className="linea-texto"><strong>{m.descripcion}</strong><small>{esTr ? (m.efecto.startsWith('-') ? `${m.cuenta} → ${m.contraparte}` : `${m.contraparte} → ${m.cuenta}`) : `${m.categoria ?? nombreTipoMov(m.tipo)} · ${m.cuenta}`}</small></div><span className={`linea-monto ${!neutro && !m.efecto.startsWith('-') ? 'entra' : ''}`}>{neutro ? $(m.monto) : `${m.efecto.startsWith('-') ? '−' : '+'}${$(m.monto)}`}</span></>;
  const a = m.origen === 'transaccion' || m.origen === 'transferencia' ? `/movimientos/${m.origen}/${m.id}` : '/deudas';
  return <li><Link className="linea" to={a}>{cuerpo}</Link></li>;
}

interface Valores { monto: string; fecha: string; descripcion: string; categoria_id: string; cuenta_id: string; cuenta_destino_id: string; metodo_pago: string; notas: string }
type Tipo = 'gasto' | 'ingreso' | 'transferencia';
function FormularioMov({ tipo, inicial, id }: { tipo: Tipo; inicial?: Valores; id?: string }) {
  const yo = useYo(), ir = useNavigate(), { $ } = useFormato(), { correr, ocupado, campos } = useAccion(), [clave] = useState(() => crypto.randomUUID());
  const qc = useDatos<{ cuentas: Cuenta[] }>('/cuentas'), qk = useDatos<Categoria[]>('/categorias');
  const [d, set] = useState<Valores>(inicial ?? { monto: '', fecha: yo.hoy, descripcion: '', categoria_id: '', cuenta_id: '', cuenta_destino_id: '', metodo_pago: '', notas: '' });
  const p = (x: Partial<Valores>) => set((a) => ({ ...a, ...x }));
  const cuentas = (qc.data?.cuentas ?? []).filter((c) => !c.archivada || c.id === inicial?.cuenta_id), cats = (qk.data ?? []).filter((c) => c.tipo === tipo && (!c.archivada || c.id === inicial?.categoria_id));
  const cuenta = d.cuenta_id || (tipo === 'gasto' ? cuentas.find((c) => c.tipo !== 'tarjeta')?.id : cuentaHabitual(cuentas)) || '', tc = cuentas.find((c) => c.id === cuenta)?.tipo;
  const metodo = d.metodo_pago || (tc === 'efectivo' ? 'efectivo' : tc === 'tarjeta' ? 'tarjeta_credito' : tipo === 'ingreso' ? 'transferencia' : 'tarjeta_debito');
  const enviar = async () => {
    const base = { monto: importe(d.monto), fecha: d.fecha, notas: d.notas, ...(id ? {} : { clave_idempotencia: clave }) };
    const [ruta, cuerpo] = tipo === 'transferencia' ? ['transferencias', { ...base, descripcion: d.descripcion || t('Transferencia entre cuentas'), cuenta_origen_id: cuenta, cuenta_destino_id: d.cuenta_destino_id }] : ['transacciones', { ...base, tipo, descripcion: d.descripcion, categoria_id: d.categoria_id, cuenta_id: cuenta, metodo_pago: metodo }];
    if (await correr((confirmar) => api(id ? 'PUT' : 'POST', `/${ruta}${id ? `/${id}` : ''}`, { ...cuerpo, confirmar }), id ? t('Cambios guardados') : t('Movimiento guardado'))) ir(id ? '/movimientos' : '/panel');
  };
  if (qc.data && !cuentas.length) return <Vacio titulo={t('Primero crea una cuenta')} accion={<Link className="btn" to="/cuentas">{t('Ir a cuentas')}</Link>} />;
  const opCuentas = cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({$(c.saldo)})</option>);
  return <Formulario enviar={enviar} className="tarjeta formulario">
    <CampoDinero grande etiqueta={t('Importe')} name="monto" requerido valor={d.monto} cambiar={(monto) => p({ monto })} error={campos['monto']} />
    <Campo etiqueta={t('Descripción')} name="descripcion" required={tipo !== 'transferencia'} maxLength={120} value={d.descripcion} onChange={(e) => p({ descripcion: e.target.value })} error={campos['descripcion']} placeholder={tipo === 'gasto' ? t('Ej.: compra en el colmado') : tipo === 'ingreso' ? t('Ej.: quincena') : t('Ej.: retiro en cajero')} />
    {tipo !== 'transferencia' && <Lista etiqueta={t('Categoría')} name="categoria_id" required value={d.categoria_id} onChange={(e) => p({ categoria_id: e.target.value })} error={campos['categoria_id']}><option value="" disabled>{t('Elige una categoría')}</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</Lista>}
    <div className="dos">
      <Lista etiqueta={tipo === 'transferencia' ? t('Desde la cuenta') : t('Cuenta')} name="cuenta_id" required value={cuenta} onChange={(e) => p({ cuenta_id: e.target.value, metodo_pago: '' })} error={campos['cuenta_id'] ?? campos['cuenta_origen_id']}>{opCuentas}</Lista>
      {tipo === 'transferencia' ? <Lista etiqueta={t('Hacia la cuenta')} name="cuenta_destino_id" required value={d.cuenta_destino_id} onChange={(e) => p({ cuenta_destino_id: e.target.value })} error={campos['cuenta_destino_id']}><option value="" disabled>{t('Elige una cuenta')}</option>{cuentas.filter((c) => c.id !== cuenta).map((c) => <option key={c.id} value={c.id}>{c.nombre} ({$(c.saldo)})</option>)}</Lista>
        : <Lista etiqueta={t('Método de pago')} name="metodo_pago" value={metodo} onChange={(e) => p({ metodo_pago: e.target.value })}>{METODOS.map((x) => <option key={x} value={x}>{nombreMetodo(x)}</option>)}</Lista>}
    </div>
    <Campo etiqueta={t('Fecha')} name="fecha" type="date" required max={yo.hoy} value={d.fecha} onChange={(e) => p({ fecha: e.target.value })} error={campos['fecha']} />
    <Area etiqueta={t('Notas (opcional)')} name="notas" maxLength={500} value={d.notas} onChange={(e) => p({ notas: e.target.value })} error={campos['notas']} />
    {tipo === 'transferencia' && <p className="suave">{t('Las transferencias mueven dinero entre tus cuentas en este registro. No cuentan como ingreso ni como gasto, y no mueven dinero en tu banco.')}</p>}
    <Guardar ocupado={ocupado}>{id ? t('Guardar cambios') : tipo === 'gasto' ? t('Guardar gasto') : tipo === 'ingreso' ? t('Guardar ingreso') : t('Guardar transferencia')}</Guardar>
  </Formulario>;
}
export function Nuevo() {
  const { tipo } = useParams(), ir = useNavigate();
  if (tipo !== 'gasto' && tipo !== 'ingreso' && tipo !== 'transferencia') return <Navigate to="/nuevo/gasto" replace />;
  return <div className="angosto"><Encabezado titulo={tipo === 'gasto' ? t('Agregar gasto') : tipo === 'ingreso' ? t('Agregar ingreso') : t('Transferir entre cuentas')} volver="/movimientos" />
    <Segmentos nombre={t('Tipo de movimiento')} valor={tipo} opciones={[['gasto', t('Gasto')], ['ingreso', t('Ingreso')], ['transferencia', t('Transferencia')]]} cambiar={(x) => ir(`/nuevo/${x}`, { replace: true })} /><FormularioMov key={tipo} tipo={tipo} /></div>;
}
export function Editar() {
  const { origen, id } = useParams(), ruta = origen === 'transferencia' ? 'transferencias' : 'transacciones', q = useDatos<Record<string, string> & { de_meta?: boolean }>(`/${ruta}/${id}`);
  const { correr, ocupado } = useAccion(), { preguntar } = useUi(), ir = useNavigate();
  const borrar = async () => { if (await preguntar({ titulo: t('¿Eliminar este movimiento?'), mensaje: t('El saldo de la cuenta se recalculará. Si pagaba un recordatorio, volverá a quedar pendiente.'), accion: t('Eliminar'), peligro: true })) await correr(async (c) => { await api('DELETE', `/${ruta}/${id}${c ? '?confirmar=1' : ''}`); ir('/movimientos'); }, t('Movimiento eliminado')); };
  return <div className="angosto"><Encabezado titulo={t('Editar movimiento')} volver="/movimientos" /><Cargar q={q}>{(m) => <>
    {m.de_meta ? <div className="tarjeta"><p>{t('Esta transferencia pertenece a un aporte de ahorro. Cámbiala desde la meta para que ambos registros coincidan.')}</p><Link className="btn" to="/metas">{t('Ir a metas')}</Link></div> : <>
      <FormularioMov id={id!} tipo={(origen === 'transferencia' ? 'transferencia' : m['tipo']) as Tipo} inicial={{ monto: m['monto']!, fecha: m['fecha']!, descripcion: m['descripcion']!, categoria_id: m['categoria_id'] ?? '', cuenta_id: m['cuenta_id'] ?? m['cuenta_origen_id']!, cuenta_destino_id: m['cuenta_destino_id'] ?? '', metodo_pago: m['metodo_pago'] ?? '', notas: m['notas'] ?? '' }} />
      <button className="btn texto-peligro ancho" disabled={ocupado} onClick={borrar}>{t('Eliminar movimiento')}</button></>}
    <Historial id={id!} /></>}</Cargar></div>;
}
export interface Cambio { id: number; accion: 'crear' | 'editar' | 'eliminar'; entidad: string; antes: Record<string, unknown> | null; despues: Record<string, unknown> | null; en: string }
export const cuando = (iso: string) => new Intl.DateTimeFormat(idioma() === 'es' ? 'es-DO' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
function Historial({ id }: { id: string }) {
  const d = useDatos<Cambio[]>(`/historial?id=${id}`).data, { $ } = useFormato();
  if (!d?.length) return null;
  const cambios = (c: Cambio) => c.accion !== 'editar' ? '' : [['monto', t('importe')], ['fecha', t('fecha')], ['descripcion', t('descripción')], ['cuenta_id', t('cuenta')], ['categoria_id', t('categoría')], ['notas', t('notas')]].filter(([k]) => c.antes?.[k!] !== c.despues?.[k!]).map(([k, n]) => k === 'monto' ? `${n}: ${$(Number(c.antes!['monto']).toFixed(2))} → ${$(Number(c.despues!['monto']).toFixed(2))}` : n).join(', ');
  return <section className="historial"><h2>{t('Historial')}</h2><ul>{d.map((c) => <li key={c.id}><span>{c.accion === 'crear' ? t('Creado') : c.accion === 'editar' ? t('Editado') : t('Eliminado')}{cambios(c) && ` · ${cambios(c)}`}</span><small>{cuando(c.en)}</small></li>)}</ul></section>;
}
