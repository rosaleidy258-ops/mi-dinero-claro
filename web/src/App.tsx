import { Bell, CalendarDays, ChartColumn, House, LayoutGrid, List, MessageCircle, PiggyBank, Plus, Settings, Wallet, HandCoins, ChartPie, Sparkles } from 'lucide-react';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Logo } from './componentes/iconos.tsx';
import { ErrorCaja } from './componentes/ui.tsx';
import { clienteQuery, SincronizarIdioma, useSesion, useYo } from './lib/contexto.tsx';
import { t } from './lib/i18n.ts';
import { Bienvenida, Entrar, Recuperar, Registro, Restablecer, Verificar } from './paginas/acceso.tsx';
import { Panel } from './paginas/panel.tsx';

const de = <M extends Record<string, unknown>>(m: () => Promise<M>, n: keyof M) => lazy(async () => ({ default: (await m())[n] as () => ReactNode }));
const mov = () => import('./paginas/movimientos.tsx'), cta = () => import('./paginas/cuentas.tsx'), pla = () => import('./paginas/planificar.tsx'), deu = () => import('./paginas/deudas.tsx'), met = () => import('./paginas/metas.tsx'),
  rep = () => import('./paginas/reportes.tsx'), asi = () => import('./paginas/asistente.tsx'), aju = () => import('./paginas/ajustes.tsx'), leg = () => import('./paginas/legal.tsx'), pln = () => import('./paginas/planes.tsx');
const P = {
  Movimientos: de(mov, 'Movimientos'), Nuevo: de(mov, 'Nuevo'), Editar: de(mov, 'Editar'), Cuentas: de(cta, 'Cuentas'), Categorias: de(cta, 'Categorias'), Onboarding: de(cta, 'Onboarding'),
  Presupuestos: de(pla, 'Presupuestos'), Calendario: de(pla, 'Calendario'), Deudas: de(deu, 'Deudas'), Deuda: de(deu, 'DetalleDeuda'), Metas: de(met, 'Metas'), Meta: de(met, 'DetalleMeta'), Reportes: de(rep, 'Reportes'),
  Asistente: de(asi, 'Asistente'), Notificaciones: de(asi, 'Notificaciones'), Perfil: de(aju, 'PerfilPagina'), Ajustes: de(aju, 'Ajustes'), Soporte: de(aju, 'Soporte'), Mas: de(aju, 'Mas'), Admin: de(pln, 'Admin'), Planes: de(pln, 'Planes'),
  Privacidad: de(leg, 'Privacidad'), Terminos: de(leg, 'Terminos'),
};

function Marco() {
  const yo = useYo(), { pathname } = useLocation();
  const lateral: [string, string, ReactNode][] = [
    ['/panel', t('Inicio'), <House />], ['/movimientos', t('Movimientos'), <List />], ['/cuentas', t('Cuentas'), <Wallet />], ['/presupuestos', t('Presupuestos'), <ChartPie />], ['/calendario', t('Calendario de pagos'), <CalendarDays />],
    ['/deudas', t('Deudas'), <HandCoins />], ['/metas', t('Metas de ahorro'), <PiggyBank />], ['/reportes', t('Reportes'), <ChartColumn />], ['/asistente', t('Asistente'), <MessageCircle />], ['/planes', t('Planes'), <Sparkles />], ['/ajustes', t('Ajustes'), <Settings />]];
  return <div className="marco">
    <a className="saltar" href="#contenido">{t('Saltar al contenido')}</a>
    <nav className="lateral" aria-label={t('Principal')}>
      <Link to="/panel" className="marca"><Logo /><span>Mi Dinero<br />Claro</span></Link>
      <Link to="/nuevo/gasto" className="btn oro"><Plus size={18} />{t('Agregar movimiento')}</Link>
      <ul>{lateral.map(([a, n, i]) => <li key={a}><NavLink to={a}>{i}{n}</NavLink></li>)}</ul>
    </nav>
    <div className="columna">
      <div className="superior"><Link to="/panel" className="marca chica"><Logo tam={30} /><span>Mi Dinero Claro</span></Link>
        <Link to="/notificaciones" className="btn-icono campana" aria-label={yo.sin_leer ? t('Notificaciones, {n} sin leer', { n: yo.sin_leer }) : t('Notificaciones')}><Bell size={21} />{yo.sin_leer > 0 && <b>{yo.sin_leer > 9 ? '9+' : yo.sin_leer}</b>}</Link></div>
      {yo.usuario.es_demo && <div className="aviso-demo" role="note"><strong>{t('Datos de demostración.')}</strong> {t('Todas las cifras son ficticias y se borran en 24 horas.')} <Link to="/registro">{t('Crear mi cuenta')}</Link></div>}
      <main id="contenido" tabIndex={-1} key={pathname}><Suspense fallback={<div className="esqueletos"><div /><div /></div>}><Outlet /></Suspense></main>
    </div>
    <nav className="inferior" aria-label={t('Principal')}>
      <NavLink to="/panel"><House />{t('Inicio')}</NavLink><NavLink to="/movimientos"><List />{t('Movimientos')}</NavLink>
      <Link to="/nuevo/gasto" className="mas" aria-label={t('Agregar movimiento')}><Plus size={26} /></Link>
      <NavLink to="/presupuestos"><ChartPie />{t('Presupuesto')}</NavLink><NavLink to="/mas"><LayoutGrid />{t('Más')}</NavLink>
    </nav>
  </div>;
}
function Privado() {
  const s = useSesion().data!, { pathname } = useLocation();
  if (!s.usuario) return <Navigate to="/entrar" replace />;
  if (!s.perfil.onboarding_completo && pathname !== '/onboarding') return <Navigate to="/onboarding" replace />;
  return pathname === '/onboarding' ? <Suspense><Outlet /></Suspense> : <Marco />;
}
/** Las demos sí pueden abrir registro para crear su cuenta. */
function Publico() { const s = useSesion().data!; return s.usuario && !s.usuario.es_demo ? <Navigate to="/panel" replace /> : <Outlet />; }

export function App() {
  const q = useSesion(), { pathname } = useLocation();
  useEffect(() => { const f = () => { clienteQuery.clear(); void clienteQuery.invalidateQueries(); }; window.addEventListener('mdc:sin-sesion', f); return () => window.removeEventListener('mdc:sin-sesion', f); }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  if (q.isError && !q.data) return <main className="centro"><ErrorCaja error={q.error} reintentar={() => q.refetch()} /></main>;
  if (!q.data) return <main className="centro" role="status" aria-label={t('Cargando')}><Logo tam={56} /></main>;
  return <SincronizarIdioma><Suspense><Routes>
    <Route element={<Publico />}><Route path="/" element={<Bienvenida />} /><Route path="/registro" element={<Registro />} /><Route path="/entrar" element={<Entrar />} /><Route path="/recuperar" element={<Recuperar />} /></Route>
    <Route path="/restablecer" element={<Restablecer />} /><Route path="/verificar" element={<Verificar />} /><Route path="/privacidad" element={<P.Privacidad />} /><Route path="/terminos" element={<P.Terminos />} />
    <Route element={<Privado />}>
      <Route path="/onboarding" element={<P.Onboarding />} /><Route path="/panel" element={<Panel />} /><Route path="/movimientos" element={<P.Movimientos />} /><Route path="/nuevo/:tipo" element={<P.Nuevo />} /><Route path="/movimientos/:origen/:id" element={<P.Editar />} />
      <Route path="/cuentas" element={<P.Cuentas />} /><Route path="/categorias" element={<P.Categorias />} /><Route path="/presupuestos" element={<P.Presupuestos />} /><Route path="/calendario" element={<P.Calendario />} />
      <Route path="/deudas" element={<P.Deudas />} /><Route path="/deudas/:id" element={<P.Deuda />} /><Route path="/metas" element={<P.Metas />} /><Route path="/metas/:id" element={<P.Meta />} /><Route path="/reportes" element={<P.Reportes />} />
      <Route path="/asistente" element={<P.Asistente />} /><Route path="/notificaciones" element={<P.Notificaciones />} /><Route path="/perfil" element={<P.Perfil />} /><Route path="/ajustes" element={<P.Ajustes />} /><Route path="/soporte" element={<P.Soporte />} />
      <Route path="/mas" element={<P.Mas />} /><Route path="/planes" element={<P.Planes />} /><Route path="/admin" element={<P.Admin />} />
    </Route>
    <Route path="*" element={<main className="centro"><div className="vacio"><h1>{t('Esta página no existe')}</h1><Link className="btn" to="/">{t('Ir al inicio')}</Link></div></main>} />
  </Routes></Suspense></SincronizarIdioma>;
}
