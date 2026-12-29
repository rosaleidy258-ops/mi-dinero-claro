import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { formatear } from '../../../shared/dinero.ts';
import { fechaCorta, fechaLarga } from '../../../shared/fechas.ts';
import { api, ErrorApi } from './api.ts';
import { fijarIdioma, idioma, t } from './i18n.ts';
import type { ConfigApp, Sesion } from './tipos.ts';

export const clienteQuery = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: (n, e) => n < 2 && !(e instanceof ErrorApi && e.estado >= 400 && e.estado < 500) } } });

export const useSesion = () => useQuery({ queryKey: ['sesion'], queryFn: () => api<Sesion>('GET', '/sesion') });
export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: () => api<ConfigApp>('GET', '/config'), staleTime: Infinity });
/** Dentro de las rutas privadas la sesión siempre está cargada. */
export const useYo = () => useSesion().data as Sesion & { usuario: NonNullable<Sesion['usuario']> };
export function useDatos<T>(url: string | null) { return useQuery({ queryKey: [url], queryFn: () => api<T>('GET', url!), enabled: !!url }); }
export function useFormato() {
  const moneda = useYo()?.perfil?.moneda ?? 'DOP';
  return { moneda, $: (v: string, centavos = true) => formatear(v, moneda, { centavos }), f: (d: string, op?: Intl.DateTimeFormatOptions) => fechaLarga(d, idioma(), op), fc: fechaCorta };
}

interface Pregunta { titulo: string; mensaje?: ReactNode; accion: string; peligro?: boolean }
interface Ui { avisar: (texto: string, tipo?: 'bien' | 'error') => void; preguntar: (p: Pregunta) => Promise<boolean> }
const Contexto = createContext<Ui>(null!);
export const useUi = () => useContext(Contexto);

export function ProveedorUi({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ texto: string; tipo: 'bien' | 'error'; n: number } | null>(null);
  const [preg, setPreg] = useState<(Pregunta & { listo: (v: boolean) => void }) | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const avisar = useCallback<Ui['avisar']>((texto, tipo = 'bien') => setToast({ texto, tipo, n: Date.now() }), []);
  const preguntar = useCallback<Ui['preguntar']>((p) => new Promise((listo) => setPreg({ ...p, listo })), []);
  useEffect(() => { if (!toast) return; const x = setTimeout(() => setToast(null), toast.tipo === 'error' ? 7000 : 3500); return () => clearTimeout(x); }, [toast]);
  useEffect(() => { if (preg) ref.current?.showModal(); }, [preg]);
  const cerrar = (v: boolean) => { preg?.listo(v); ref.current?.close(); setPreg(null); };
  const [ui] = useState<Ui>({ avisar, preguntar });
  return (
    <Contexto value={ui}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{toast && <div key={toast.n} className={`toast ${toast.tipo}`}>{toast.texto}</div>}</div>
      <dialog ref={ref} className="hoja chica" aria-labelledby="preg-t" onCancel={(e) => { e.preventDefault(); cerrar(false); }}>
        {preg && <div className="hoja-cuerpo">
          <h2 id="preg-t">{preg.titulo}</h2>
          {preg.mensaje && <div className="suave">{preg.mensaje}</div>}
          <div className="acciones"><button className="btn claro" onClick={() => cerrar(false)} autoFocus>{t('Cancelar')}</button><button className={`btn ${preg.peligro ? 'peligro' : ''}`} onClick={() => cerrar(true)}>{preg.accion}</button></div>
        </div>}
      </dialog>
    </Contexto>
  );
}

/** Ejecuta una escritura: refresca datos, muestra errores y pide confirmación cuando el servidor lo exige. */
export function useAccion() {
  const qc = useQueryClient(), { avisar, preguntar } = useUi();
  const [ocupado, setOcupado] = useState(false);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const enCurso = useRef(false);
  const correr = useCallback(async <T,>(fn: (confirmar: boolean) => Promise<T>, exito?: string): Promise<T | undefined> => {
    if (enCurso.current) return undefined; // doble toque
    enCurso.current = true; setOcupado(true); setCampos({});
    try {
      let r: T;
      try { r = await fn(false); } catch (e) {
        if (!(e instanceof ErrorApi) || e.codigo !== 'requiere_confirmacion') throw e;
        if (!(await preguntar({ titulo: t('Revisa antes de guardar'), mensaje: <ul className="avisos">{e.avisos.map((a) => <li key={a.mensaje}>{a.mensaje}</li>)}</ul>, accion: t('Continuar de todos modos') }))) return undefined;
        r = await fn(true);
      }
      await new Promise((ok) => setTimeout(ok)); // deja desmontar la pantalla si la acción navegó
      await qc.invalidateQueries();
      if (exito) avisar(exito);
      return r;
    } catch (e) {
      const x = e instanceof ErrorApi ? e : new ErrorApi(0, { mensaje: t('Ocurrió un error inesperado') });
      setCampos(x.campos);
      avisar(x.message + (x.referencia ? ` (${t('ref.')} ${x.referencia})` : ''), 'error');
      const primero = Object.keys(x.campos)[0];
      if (primero) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[name="${CSS.escape(primero)}"]`)?.focus());
      return undefined;
    } finally { enCurso.current = false; setOcupado(false); }
  }, [qc, avisar, preguntar]);
  return { correr, ocupado, campos };
}

export function SincronizarIdioma({ children }: { children: ReactNode }) {
  const s = useSesion().data;
  const i = s?.usuario ? s.perfil.idioma : idioma();
  if (i !== idioma()) fijarIdioma(i);
  return <div key={i} className="todo">{children}</div>;
}

/** Cuenta que se propone de entrada para cobros, pagos y ahorro: el banco si existe. Siempre se puede cambiar. */
export const cuentaHabitual = (cs: { id: string; tipo: string }[]) => (cs.find((c) => c.tipo === 'banco') ?? cs.find((c) => c.tipo !== 'tarjeta'))?.id;
