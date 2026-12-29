import { ChevronLeft, ChevronRight, CircleAlert, X } from 'lucide-react';
import { useEffect, useId, useRef, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { UseQueryResult } from '@tanstack/react-query';
import { leerImporte } from '../../../shared/dinero.ts';
import { periodoAnterior, periodoSiguiente, type Rango, type TipoPeriodo } from '../../../shared/fechas.ts';
import { ErrorApi } from '../lib/api.ts';
import { useFormato } from '../lib/contexto.tsx';
import { t } from '../lib/i18n.ts';
import type { EstadoLimite } from '../lib/tipos.ts';

export function Encabezado({ titulo, volver, children }: { titulo: string; volver?: string; children?: ReactNode }) {
  useEffect(() => { document.title = `${titulo} · Mi Dinero Claro`; }, [titulo]);
  return <header className="encabezado">{volver && <Link to={volver} className="btn-icono" aria-label={t('Volver')}><ChevronLeft size={22} /></Link>}<h1>{titulo}</h1>{children && <div className="encabezado-acciones">{children}</div>}</header>;
}

/** Carga, error con reintento, o contenido: ninguna pantalla se queda en blanco. */
export function Cargar<T>({ q, children }: { q: UseQueryResult<T>; children: (d: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.isError) return <ErrorCaja error={q.error} reintentar={() => q.refetch()} />;
  return <div className="esqueletos" role="status" aria-label={t('Cargando')}><div /><div /><div /></div>;
}
export function ErrorCaja({ error, reintentar }: { error: unknown; reintentar?: () => void }) {
  return <div className="vacio" role="alert"><CircleAlert size={30} aria-hidden="true" /><h2>{t('No pudimos cargar esto')}</h2><p>{error instanceof ErrorApi ? error.message : t('Ocurrió un error inesperado')}</p>{reintentar && <button className="btn" onClick={reintentar}>{t('Reintentar')}</button>}</div>;
}
export function Vacio({ titulo, children, accion }: { titulo: string; children?: ReactNode; accion?: ReactNode }) {
  return <div className="vacio"><h2>{titulo}</h2>{children && <p>{children}</p>}{accion}</div>;
}

type PropsCampo = { etiqueta: string; error?: string | undefined; ayuda?: ReactNode };
function Marco({ etiqueta, error, ayuda, id, children }: PropsCampo & { id: string; children: ReactNode }) {
  return <div className={`campo ${error ? 'con-error' : ''}`}><label htmlFor={id}>{etiqueta}</label>{children}{ayuda && !error && <small id={`${id}-a`}>{ayuda}</small>}{error && <small id={`${id}-e`} className="error">{error}</small>}</div>;
}
const aria = (id: string, p: PropsCampo) => ({ id, 'aria-invalid': !!p.error, 'aria-describedby': p.error ? `${id}-e` : p.ayuda ? `${id}-a` : undefined });
export function Campo({ etiqueta, error, ayuda, ...p }: PropsCampo & ComponentProps<'input'>) {
  const id = useId();
  return <Marco {...{ etiqueta, error, ayuda, id }}><input {...p} {...aria(id, { etiqueta, error, ayuda })} /></Marco>;
}
export function Area({ etiqueta, error, ayuda, ...p }: PropsCampo & ComponentProps<'textarea'>) {
  const id = useId();
  return <Marco {...{ etiqueta, error, ayuda, id }}><textarea rows={3} {...p} {...aria(id, { etiqueta, error, ayuda })} /></Marco>;
}
export function Lista({ etiqueta, error, ayuda, children, ...p }: PropsCampo & ComponentProps<'select'>) {
  const id = useId();
  return <Marco {...{ etiqueta, error, ayuda, id }}><select {...p} {...aria(id, { etiqueta, error, ayuda })}>{children}</select></Marco>;
}
/** Acepta "1,500" o "1500.5" y lo muestra con formato al salir del campo. */
export function CampoDinero({ valor, cambiar, grande, etiqueta, error, ayuda, name, requerido, simbolo }: PropsCampo & { valor: string; cambiar: (v: string) => void; grande?: boolean; name: string; requerido?: boolean; simbolo?: string }) {
  const id = useId(), { $ } = useFormato();
  return <Marco {...{ etiqueta, error, ayuda, id }}><div className={`dinero-campo ${grande ? 'grande' : ''}`}><span aria-hidden="true">{simbolo ?? $('0').replace(/[\d.,]/g, '')}</span>
    <input {...aria(id, { etiqueta, error, ayuda })} name={name} inputMode="decimal" autoComplete="off" placeholder="0.00" required={requerido} value={valor}
      onChange={(e) => cambiar(e.target.value.replace(/[^\d.,-]/g, ''))} onBlur={() => { const v = leerImporte(valor); if (v) cambiar(v.replace(/\B(?=(\d{3})+(?=\.))/g, ',')); }} /></div></Marco>;
}
/** Valor para enviar: decimal exacto; si no se entiende, se manda tal cual para que el servidor explique el error. */
export const importe = (v: string): string => leerImporte(v) ?? v;
export const importeOpc = (v: string): string | null => (v.trim() ? importe(v) : null);

export function Casilla({ children, ...p }: ComponentProps<'input'> & { children: ReactNode }) {
  return <label className="casilla"><input type="checkbox" {...p} /><span>{children}</span></label>;
}
export function Segmentos<T extends string>({ valor, opciones, cambiar, nombre }: { valor: T; opciones: [T, string][]; cambiar: (v: T) => void; nombre: string }) {
  return <div className="segmentos" role="group" aria-label={nombre}>{opciones.map(([v, n]) => <button key={v} type="button" aria-pressed={v === valor} onClick={() => cambiar(v)}>{n}</button>)}</div>;
}
export function Formulario({ enviar, children, ...p }: { enviar: () => unknown; children: ReactNode } & Omit<ComponentProps<'form'>, 'onSubmit'>) {
  return <form {...p} onSubmit={(e: FormEvent) => { e.preventDefault(); void enviar(); }}>{children}</form>;
}
export function Guardar({ ocupado, children }: { ocupado: boolean; children: ReactNode }) { return <button className="btn ancho" type="submit" disabled={ocupado} aria-busy={ocupado}>{ocupado ? t('Guardando…') : children}</button>; }

export function Hoja({ titulo, cerrar, children }: { titulo: string; cerrar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className="hoja" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); cerrar(); }}><div className="hoja-cuerpo"><div className="hoja-titulo"><h2 id={id}>{titulo}</h2><button className="btn-icono" type="button" onClick={cerrar} aria-label={t('Cerrar')}><X size={20} /></button></div>{children}</div></dialog>;
}

export function Progreso({ valor, estado = 'bien', etiqueta }: { valor: number; estado?: EstadoLimite | 'meta'; etiqueta: string }) {
  return <div className={`progreso ${estado}`} role="progressbar" aria-label={etiqueta} aria-valuenow={Math.min(valor, 100)} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${valor} %`}><div style={{ width: `${Math.min(valor, 100)}%` }} /></div>;
}

export function SelectorPeriodo({ tipo, rango, cambiar }: { tipo: TipoPeriodo; rango: Rango; cambiar: (tipo: TipoPeriodo, fecha: string) => void }) {
  const { f } = useFormato();
  const nombre = tipo === 'mensual' ? f(rango.inicio, { month: 'long', year: 'numeric' }) : `${Number(rango.inicio.slice(8))}–${Number(rango.fin.slice(8))} ${f(rango.inicio, { month: 'short', year: 'numeric' })}`;
  return <div className="periodo">
    <Segmentos nombre={t('Tipo de período')} valor={tipo} opciones={[['mensual', t('Mes')], ['quincenal', t('Quincena')]]} cambiar={(x) => cambiar(x, x === 'quincenal' ? rango.fin : rango.inicio)} />
    <div className="periodo-nav"><button className="btn-icono" onClick={() => cambiar(tipo, periodoAnterior(tipo, rango).inicio)} aria-label={t('Período anterior')}><ChevronLeft size={20} /></button><strong aria-live="polite">{nombre}</strong><button className="btn-icono" onClick={() => cambiar(tipo, periodoSiguiente(tipo, rango).inicio)} aria-label={t('Período siguiente')}><ChevronRight size={20} /></button></div>
  </div>;
}
export function Dato({ nombre, children, nota }: { nombre: string; children: ReactNode; nota?: ReactNode }) { return <div className="dato"><dt>{nombre}</dt><dd>{children}{nota && <small>{nota}</small>}</dd></div>; }
