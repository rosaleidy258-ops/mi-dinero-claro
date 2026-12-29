import { Send } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Cargar, Encabezado, Formulario, Vacio } from '../componentes/ui.tsx';
import { api } from '../lib/api.ts';
import { useAccion, useDatos, useUi } from '../lib/contexto.tsx';
import { t } from '../lib/i18n.ts';
import { cuando } from './movimientos.tsx';

interface Estado { limite: number; usadas: number; ia: boolean; motivo: 'demo' | 'no_configurada' | 'plan' | 'consentimiento' | null; mensajes: { id: number; rol: 'usuario' | 'asistente'; contenido: string; motor: 'reglas' | 'ia' | null }[] }
/** Formato mínimo (negritas y listas) construido como nodos de React: el texto del modelo nunca se inserta como HTML. */
function Texto({ de }: { de: string }) {
  const linea = (s: string): ReactNode[] => s.split(/(\*\*[^*]+\*\*)/).map((x, i) => (x.startsWith('**') && x.endsWith('**') ? <strong key={i}>{x.slice(2, -2)}</strong> : x));
  const out: ReactNode[] = []; let lista: ReactNode[] = [];
  const cierra = () => { if (lista.length) { out.push(<ul key={`u${out.length}`}>{lista}</ul>); lista = []; } };
  de.split('\n').forEach((l, i) => { if (/^\s*[-•] /.test(l)) lista.push(<li key={i}>{linea(l.replace(/^\s*[-•] /, ''))}</li>); else { cierra(); if (l.trim()) out.push(<p key={i}>{linea(l)}</p>); } });
  cierra(); return <>{out}</>;
}
export function Asistente() {
  const q = useDatos<Estado>('/asistente'), [texto, setTexto] = useState(''), [enviando, setEnviando] = useState<string | null>(null), { correr } = useAccion(), { preguntar } = useUi(), fin = useRef<HTMLDivElement>(null);
  const n = q.data?.mensajes.length ?? 0;
  useEffect(() => { if (n || enviando) fin.current?.scrollIntoView({ block: 'end' }); }, [n, enviando]);
  const enviar = async (p: string) => { if (!p.trim() || enviando) return; setEnviando(p); setTexto(''); if (!(await correr(() => api('POST', '/asistente', { pregunta: p })))) setTexto(p); setEnviando(null); };
  const ideas = [t('¿Me alcanza para la quincena?'), t('¿En qué se me va el dinero?'), t('Sugiéreme un presupuesto'), t('¿Cómo van mis deudas?'), t('Compara este mes con el anterior')];
  return <div className="angosto chat"><Encabezado titulo={t('Asistente')}>{n > 0 && <button className="enlace" onClick={async () => { if (await preguntar({ titulo: t('¿Borrar la conversación?'), accion: t('Borrar'), peligro: true })) await correr(() => api('DELETE', '/asistente'), t('Conversación borrada')); }}>{t('Borrar conversación')}</button>}</Encabezado>
    <Cargar q={q}>{(e) => <>
      <p className="nota">{t('Responde solo con tus registros y no puede mover dinero ni crear movimientos. Sus sugerencias son educativas, no asesoría financiera profesional.')} {t('Consultas este mes: {a} de {b}.', { a: e.usadas, b: e.limite })}</p>
      {e.motivo === 'consentimiento' && <div className="tarjeta"><h2>{t('Activa las respuestas con IA')}</h2><p>{t('Para responder preguntas abiertas, enviaremos a Anthropic (Estados Unidos) un resumen de tus finanzas: saldos, totales, presupuestos, deudas, metas y movimientos de los últimos 60 días con su descripción. No enviamos tu nombre, correo ni notas. Puedes retirarlo cuando quieras en Ajustes.')}</p><button className="btn" onClick={() => correr(() => api('POST', '/perfil/consentimiento-ia', { aceptado: true }), t('Asistente con IA activado'))}>{t('Autorizar y activar')}</button></div>}
      {!e.ia && e.motivo !== 'consentimiento' && <p className="suave">{t('Estás usando el asistente básico: calcula sobre tus datos sin inteligencia artificial.')} {e.motivo === 'plan' ? <Link to="/planes">{t('El asistente con IA viene con Premium')}</Link> : e.motivo === 'no_configurada' ? t('La IA todavía no está configurada en este servidor.') : t('La demostración no usa IA.')}</p>}
      <div className="mensajes" role="log" aria-live="polite">{e.mensajes.map((m) => <div key={m.id} className={`burbuja ${m.rol}`}><Texto de={m.contenido} />{m.motor && <small>{m.motor === 'ia' ? t('Generado con IA. Verifica las cifras importantes.') : t('Calculado con tus registros')}</small>}</div>)}{enviando && <><div className="burbuja usuario"><p>{enviando}</p></div><div className="burbuja asistente"><p className="suave">{t('Revisando tus registros…')}</p></div></>}</div>
      {!n && !enviando && <ul className="ideas">{ideas.map((i) => <li key={i}><button onClick={() => enviar(i)}>{i}</button></li>)}</ul>}<div ref={fin} className="ancla" />
      <Formulario enviar={() => enviar(texto)} className="preguntar"><input aria-label={t('Tu pregunta')} placeholder={t('Pregunta sobre tu dinero')} maxLength={500} value={texto} onChange={(x) => setTexto(x.target.value)} /><button className="btn" disabled={!!enviando || !texto.trim()} aria-label={t('Enviar')}><Send size={18} /></button></Formulario>
    </>}</Cargar></div>;
}

interface Noti { id: string; tipo: string; titulo: string; mensaje: string; enlace: string | null; leida_en: string | null; creado_en: string }
export function Notificaciones() {
  const q = useDatos<Noti[]>('/notificaciones'), { correr } = useAccion();
  return <div className="angosto"><Encabezado titulo={t('Notificaciones')}>{q.data?.some((n) => !n.leida_en) && <button className="enlace" onClick={() => correr(() => api('POST', '/notificaciones/leer', {}))}>{t('Marcar todas como leídas')}</button>}</Encabezado>
    <Cargar q={q}>{(ns) => ns.length ? <ul className="tarjeta lista">{ns.map((n) => <li key={n.id}><Link to={n.enlace ?? '/panel'} className={`linea noti ${n.leida_en ? '' : 'nueva'}`} onClick={() => { if (!n.leida_en) void correr(() => api('POST', '/notificaciones/leer', { id: n.id })); }}><div className="linea-texto"><strong>{n.titulo}{!n.leida_en && <span className="oculto"> ({t('sin leer')})</span>}</strong><span>{n.mensaje}</span><small>{cuando(n.creado_en)}</small></div></Link></li>)}</ul> : <Vacio titulo={t('Estás al día')}>{t('Aquí verás los pagos por vencer y los límites de tu presupuesto.')}</Vacio>}</Cargar>
    <p className="suave">{t('Elige qué avisos recibir en')} <Link to="/ajustes">{t('Ajustes')}</Link>.</p></div>;
}
