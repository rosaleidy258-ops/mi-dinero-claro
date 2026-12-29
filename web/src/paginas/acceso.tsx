import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Logo } from '../componentes/iconos.tsx';
import { Campo, Casilla, Encabezado, Formulario } from '../componentes/ui.tsx';
import { api, ErrorApi } from '../lib/api.ts';
import { clienteQuery, useAccion, useConfig } from '../lib/contexto.tsx';
import { fijarIdioma, idioma, t } from '../lib/i18n.ts';

/** Al cambiar de persona se vacía la caché: nunca se muestran datos de la sesión anterior. */
export async function refrescarSesion() { clienteQuery.clear(); await clienteQuery.fetchQuery({ queryKey: ['sesion'], queryFn: () => api('GET', '/sesion') }); }

export function CambioIdioma() {
  return <button className="enlace" onClick={() => { fijarIdioma(idioma() === 'es' ? 'en' : 'es'); location.reload(); }}>{idioma() === 'es' ? 'English' : 'Español'}</button>;
}
function BotonDemo({ clase }: { clase: string }) {
  const { correr, ocupado } = useAccion(), ir = useNavigate(), c = useConfig().data;
  if (!c?.demo) return null;
  return <button className={clase} disabled={ocupado} onClick={async () => { if (await correr(() => api('POST', '/auth/demo', {}))) { await refrescarSesion(); ir('/panel'); } }}>{ocupado ? t('Preparando el ejemplo…') : t('Explorar con datos de ejemplo')}</button>;
}

export function Bienvenida() {
  useEffect(() => { document.title = 'Mi Dinero Claro · Organiza. Ahorra. Avanza.'; }, []);
  return <div className="portada">
    <header><span className="marca"><Logo tam={40} /><span>Mi Dinero Claro</span></span><CambioIdioma /></header>
    <main>
      <section className="portada-inicio">
        <h1>{t('Tu dinero, tus decisiones, tu tranquilidad')}</h1>
        <p>{t('Sabe cuánto tienes, cuánto debes y si llegas a la quincena. En pesos dominicanos y sin conectar tu banco.')}</p>
        <div className="acciones"><Link to="/registro" className="btn oro grande">{t('Crear mi cuenta gratis')}</Link><BotonDemo clase="btn contorno grande" /></div>
        <p className="portada-entrar">{t('¿Ya tienes cuenta?')} <Link to="/entrar">{t('Iniciar sesión')}</Link></p>
      </section>
      <section className="portada-pasos" aria-label={t('Organiza. Ahorra. Avanza.')}>
        <div><h2>{t('Organiza')}</h2><p>{t('Efectivo, bancos y tarjetas en un solo saldo. Un presupuesto para cada quincena y avisos antes de que venza la luz.')}</p></div>
        <div><h2>{t('Ahorra')}</h2><p>{t('Aparta para tu fondo de emergencia o tu viaje, y mira cuánto necesitas guardar por quincena para llegar a tiempo.')}</p></div>
        <div><h2>{t('Avanza')}</h2><p>{t('Ve bajar tus deudas, capital e intereses por separado, y compara un mes con otro.')}</p></div>
      </section>
    </main>
    <footer><p>{t('Mi Dinero Claro es una herramienta de organización. No es un banco: no recibe depósitos, no presta ni mueve dinero.')}</p><Link to="/privacidad">{t('Privacidad')}</Link><Link to="/terminos">{t('Términos')}</Link></footer>
  </div>;
}

export function Acceso({ titulo, children, pie }: { titulo: string; children: ReactNode; pie?: ReactNode }) {
  return <main className="acceso"><Link to="/" className="marca oscura"><Logo tam={44} /><span>Mi Dinero Claro</span></Link><div className="tarjeta"><Encabezado titulo={titulo} />{children}</div>{pie && <p className="acceso-pie">{pie}</p>}</main>;
}

export function Registro() {
  const [d, set] = useState({ nombre: '', correo: '', clave: '', acepta_terminos: false, acepta_privacidad: false });
  const { correr, ocupado, campos } = useAccion(), ir = useNavigate();
  return <Acceso titulo={t('Crea tu cuenta')} pie={<>{t('¿Ya tienes cuenta?')} <Link to="/entrar">{t('Iniciar sesión')}</Link></>}>
    <Formulario enviar={async () => { if (await correr(() => api('POST', '/auth/registro', d))) { await refrescarSesion(); ir('/onboarding'); } }}>
      <Campo etiqueta={t('Nombre')} name="nombre" autoComplete="given-name" required maxLength={80} value={d.nombre} onChange={(e) => set({ ...d, nombre: e.target.value })} error={campos['nombre']} />
      <Campo etiqueta={t('Correo electrónico')} name="correo" type="email" autoComplete="email" required value={d.correo} onChange={(e) => set({ ...d, correo: e.target.value })} error={campos['correo']} />
      <Campo etiqueta={t('Contraseña')} name="clave" type="password" autoComplete="new-password" required minLength={10} value={d.clave} onChange={(e) => set({ ...d, clave: e.target.value })} error={campos['clave']} ayuda={t('Al menos 10 caracteres. No uses la clave de tu banco.')} />
      <Casilla name="acepta_terminos" required checked={d.acepta_terminos} onChange={(e) => set({ ...d, acepta_terminos: e.target.checked })}>{t('Acepto los')} <Link to="/terminos" target="_blank">{t('términos de uso')}</Link></Casilla>
      <Casilla name="acepta_privacidad" required checked={d.acepta_privacidad} onChange={(e) => set({ ...d, acepta_privacidad: e.target.checked })}>{t('Autorizo el tratamiento de mis datos según la')} <Link to="/privacidad" target="_blank">{t('política de privacidad')}</Link></Casilla>
      <button className="btn ancho" disabled={ocupado}>{t('Crear cuenta')}</button>
    </Formulario>
  </Acceso>;
}

export function Entrar() {
  const [d, set] = useState({ correo: '', clave: '' }), { correr, ocupado, campos } = useAccion(), ir = useNavigate();
  return <Acceso titulo={t('Inicia sesión')} pie={<>{t('¿Primera vez aquí?')} <Link to="/registro">{t('Crear mi cuenta')}</Link></>}>
    <Formulario enviar={async () => { if (await correr(() => api('POST', '/auth/login', d))) { await refrescarSesion(); ir('/panel'); } }}>
      <Campo etiqueta={t('Correo electrónico')} name="correo" type="email" autoComplete="email" required value={d.correo} onChange={(e) => set({ ...d, correo: e.target.value })} error={campos['correo']} />
      <Campo etiqueta={t('Contraseña')} name="clave" type="password" autoComplete="current-password" required value={d.clave} onChange={(e) => set({ ...d, clave: e.target.value })} error={campos['clave']} />
      <button className="btn ancho" disabled={ocupado}>{t('Entrar')}</button>
      <Link to="/recuperar">{t('Olvidé mi contraseña')}</Link>
    </Formulario>
  </Acceso>;
}

export function Recuperar() {
  const [correo, set] = useState(''), [listo, setListo] = useState(false), { correr, ocupado, campos } = useAccion(), c = useConfig().data;
  return <Acceso titulo={t('Recupera tu acceso')} pie={<Link to="/entrar">{t('Volver a iniciar sesión')}</Link>}>
    {c && !c.correo ? <p>{t('El envío de correos todavía no está habilitado en este servidor, así que no podemos mandarte un enlace.')}{c.soporte && <> {t('Escríbenos a')} <a href={`mailto:${c.soporte}`}>{c.soporte}</a>.</>}</p>
      : listo ? <p role="status">{t('Si ese correo tiene una cuenta, en unos minutos recibirás un enlace para cambiar tu contraseña. Vence en 1 hora.')}</p>
      : <Formulario enviar={async () => { if (await correr(() => api('POST', '/auth/recuperar', { correo }))) setListo(true); }}>
        <Campo etiqueta={t('Correo electrónico')} name="correo" type="email" autoComplete="email" required value={correo} onChange={(e) => set(e.target.value)} error={campos['correo']} />
        <button className="btn ancho" disabled={ocupado}>{t('Enviarme el enlace')}</button>
      </Formulario>}
  </Acceso>;
}
/** El token viaja en el fragmento y se quita de la barra de direcciones apenas se lee. */
const leerToken = () => { const x = location.hash.slice(1); if (x) history.replaceState(history.state, '', location.pathname); return x; };

export function Restablecer() {
  const [token] = useState(leerToken), [clave, set] = useState(''), { correr, ocupado, campos } = useAccion(), ir = useNavigate();
  return <Acceso titulo={t('Elige una contraseña nueva')}>
    {!token ? <p>{t('El enlace está incompleto.')} <Link to="/recuperar">{t('Pedir otro enlace')}</Link></p> : <Formulario enviar={async () => { if (await correr(() => api('POST', '/auth/restablecer', { token, clave }), t('Contraseña cambiada. Ya puedes entrar.'))) { await refrescarSesion(); ir('/entrar'); } }}>
      <Campo etiqueta={t('Contraseña nueva')} name="clave" type="password" autoComplete="new-password" required minLength={10} value={clave} onChange={(e) => set(e.target.value)} error={campos['clave']} ayuda={t('Al menos 10 caracteres. No uses la clave de tu banco.')} />
      <button className="btn ancho" disabled={ocupado}>{t('Cambiar contraseña')}</button>
    </Formulario>}
  </Acceso>;
}
export function Verificar() {
  const [token] = useState(leerToken), [r, setR] = useState<'espera' | 'bien' | string>(token ? 'espera' : t('El enlace está incompleto.')), ya = useRef(false);
  useEffect(() => { if (!token || ya.current) return; ya.current = true; api('POST', '/auth/verificar', { token }).then(() => { setR('bien'); void clienteQuery.invalidateQueries(); }, (e: ErrorApi) => setR(e.message)); }, [token]);
  return <Acceso titulo={t('Confirmación de correo')}><p role="status">{r === 'espera' ? t('Confirmando…') : r === 'bien' ? t('Tu correo quedó confirmado.') : r}</p><Link className="btn ancho" to="/panel">{t('Ir al inicio')}</Link></Acceso>;
}
