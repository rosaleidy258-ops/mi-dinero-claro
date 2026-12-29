import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ICONOS } from '../../../shared/esquemas.ts';
import { esNegativo } from '../../../shared/dinero.ts';
import { Icono, Logo } from '../componentes/iconos.tsx';
import { Campo, CampoDinero, Cargar, Casilla, Dato, Encabezado, Formulario, Guardar, Hoja, importe, importeOpc, Lista, Segmentos, Vacio } from '../componentes/ui.tsx';
import { api } from '../lib/api.ts';
import { useAccion, useConfig, useDatos, useFormato, useUi } from '../lib/contexto.tsx';
import { t } from '../lib/i18n.ts';
import { nombreTipoCuenta } from '../lib/textos.ts';
import type { Categoria, Cuenta, Posicion, TipoCuenta } from '../lib/tipos.ts';

const deuda = (v: string) => { const x = importe(v || '0'); return /[1-9]/.test(x) && !x.startsWith('-') ? `-${x}` : x; };
export function Cuentas() {
  const q = useDatos<{ cuentas: Cuenta[]; posicion: Posicion }>('/cuentas'), { $ } = useFormato(), [edita, setEdita] = useState<Cuenta | 'nueva' | null>(null);
  return <><Encabezado titulo={t('Cuentas')}><button className="btn" onClick={() => setEdita('nueva')}>{t('Agregar cuenta')}</button></Encabezado>
    <Cargar q={q}>{({ cuentas, posicion: p }) => <>
      <dl className="cifras tres"><Dato nombre={t('Saldo total')} nota={t('Efectivo, bancos y ahorros')}>{$(p.saldo_total)}</Dato><Dato nombre={t('Disponible')} nota={t('Sin ahorros ni lo apartado')}>{$(p.disponible)}</Dato><Dato nombre={t('Patrimonio')} nota={t('Saldo total menos tarjetas y deudas')}>{$(p.patrimonio)}</Dato></dl>
      {!cuentas.length && <Vacio titulo={t('Agrega tu primera cuenta')}>{t('Puede ser el efectivo de tu cartera o tu cuenta de nómina.')}</Vacio>}
      <div className="cuentas">{cuentas.map((c) => <article key={c.id} className={`tarjeta cuenta ${c.archivada ? 'apagada' : ''}`}><Icono de={c.tipo} tam={22} /><div className="linea-texto"><h2>{c.nombre}</h2><small>{c.institucion ?? nombreTipoCuenta(c.tipo)}{c.archivada && ` · ${t('Archivada')}`}{!c.incluir_disponible && c.tipo !== 'tarjeta' && ` · ${t('No cuenta como disponible')}`}</small></div>
        <button className="btn-icono" onClick={() => setEdita(c)} aria-label={t('Editar {n}', { n: c.nombre })}><Pencil size={18} /></button>
        <strong className={`cuenta-saldo ${esNegativo(c.saldo) ? 'mal' : ''}`}>{$(c.saldo)}</strong>
        <div className="cuenta-pie">{c.apartado !== '0.00' && <small>{t('{m} apartados en metas', { m: $(c.apartado) })}</small>}{c.limite_credito && <small>{t('Límite {m}', { m: $(c.limite_credito) })}</small>}<Link to={`/movimientos?cuenta_id=${c.id}`}>{t('Ver movimientos')}</Link></div></article>)}</div>
    </>}</Cargar>
    {edita && <FormCuenta c={edita === 'nueva' ? null : edita} cerrar={() => setEdita(null)} />}</>;
}
function FormCuenta({ c, cerrar }: { c: Cuenta | null; cerrar: () => void }) {
  const [d, set] = useState({ nombre: c?.nombre ?? '', tipo: (c?.tipo ?? 'banco') as TipoCuenta, institucion: c?.institucion ?? '', saldo: c ? c.saldo_inicial.replace(c.tipo === 'tarjeta' ? '-' : '', '') : '', limite: c?.limite_credito ?? '', disp: c?.incluir_disponible ?? true });
  const { correr, ocupado, campos } = useAccion(), { preguntar } = useUi(), tar = d.tipo === 'tarjeta';
  const enviar = async () => { if (await correr(() => api(c ? 'PUT' : 'POST', `/cuentas${c ? `/${c.id}` : ''}`, { nombre: d.nombre, tipo: d.tipo, institucion: d.institucion, saldo_inicial: tar ? deuda(d.saldo) : importe(d.saldo || '0'), limite_credito: tar ? importeOpc(d.limite) : null, incluir_disponible: d.disp }), t('Cuenta guardada'))) cerrar(); };
  const borrar = async () => { if (await preguntar({ titulo: t('¿Eliminar {n}?', { n: c!.nombre }), mensaje: t('Solo se pueden eliminar cuentas sin movimientos.'), accion: t('Eliminar'), peligro: true })) if (await correr(() => api('DELETE', `/cuentas/${c!.id}`), t('Cuenta eliminada'))) cerrar(); };
  return <Hoja titulo={c ? t('Editar cuenta') : t('Agregar cuenta')} cerrar={cerrar}><Formulario enviar={enviar}>
    <Lista etiqueta={t('Tipo')} name="tipo" value={d.tipo} onChange={(e) => { const tipo = e.target.value as TipoCuenta; set({ ...d, tipo, disp: tipo !== 'ahorro' }); }} error={campos['tipo']}>{(['efectivo', 'banco', 'ahorro', 'tarjeta'] as const).map((x) => <option key={x} value={x} disabled={!!c && (c.tipo === 'tarjeta') !== (x === 'tarjeta')}>{nombreTipoCuenta(x)}</option>)}</Lista>
    <Campo etiqueta={t('Nombre')} name="nombre" required maxLength={60} value={d.nombre} onChange={(e) => set({ ...d, nombre: e.target.value })} error={campos['nombre']} placeholder={t('Ej.: cuenta de nómina')} />
    {d.tipo !== 'efectivo' && <Campo etiqueta={t('Institución (opcional)')} name="institucion" maxLength={60} value={d.institucion} onChange={(e) => set({ ...d, institucion: e.target.value })} ayuda={t('Solo el nombre. Nunca escribas aquí tu número de cuenta ni tus claves.')} />}
    <CampoDinero etiqueta={tar ? t('Lo que debías al empezar') : t('Saldo inicial')} name="saldo_inicial" valor={d.saldo} cambiar={(saldo) => set({ ...d, saldo })} error={campos['saldo_inicial']} ayuda={c ? t('Cambiarlo ajusta el saldo actual. El cambio queda en el historial.') : t('Lo que hay hoy, antes de registrar movimientos.')} />
    {tar && <CampoDinero etiqueta={t('Límite de crédito (opcional)')} name="limite_credito" valor={d.limite} cambiar={(limite) => set({ ...d, limite })} error={campos['limite_credito']} />}
    {tar ? <p className="suave">{t('Registra las compras como gastos con esta tarjeta y los pagos como transferencias hacia ella. No la agregues también en Deudas.')}</p> : <Casilla checked={d.disp} onChange={(e) => set({ ...d, disp: e.target.checked })}>{t('Contar como dinero disponible')}</Casilla>}
    <Guardar ocupado={ocupado}>{t('Guardar cuenta')}</Guardar>
    {c && <div className="acciones"><button type="button" className="btn claro" onClick={async () => { if (await correr(() => api('POST', `/cuentas/${c.id}/archivar`, {}), c.archivada ? t('Cuenta restaurada') : t('Cuenta archivada'))) cerrar(); }}>{c.archivada ? t('Restaurar') : t('Archivar')}</button><button type="button" className="btn texto-peligro" onClick={borrar}>{t('Eliminar')}</button></div>}
  </Formulario></Hoja>;
}

export function Categorias() {
  const q = useDatos<Categoria[]>('/categorias'), [tipo, setTipo] = useState<'gasto' | 'ingreso'>('gasto'), [edita, setEdita] = useState<Categoria | 'nueva' | null>(null);
  return <div className="angosto"><Encabezado titulo={t('Categorías')} volver="/ajustes"><button className="btn" onClick={() => setEdita('nueva')}>{t('Agregar')}</button></Encabezado><Segmentos nombre={t('Tipo')} valor={tipo} opciones={[['gasto', t('Gastos')], ['ingreso', t('Ingresos')]]} cambiar={setTipo} />
    <Cargar q={q}>{(cs) => <ul className="tarjeta lista">{cs.filter((c) => c.tipo === tipo).map((c) => <li key={c.id}><button className={`linea ${c.archivada ? 'apagada' : ''}`} onClick={() => setEdita(c)}><Icono de={c.icono} /><div className="linea-texto"><strong>{c.nombre}</strong><small>{c.archivada ? t('Archivada') : c.usos === 1 ? t('1 movimiento') : t('{n} movimientos', { n: c.usos })}</small></div><Pencil size={16} aria-hidden="true" /></button></li>)}</ul>}</Cargar>
    {edita && <FormCategoria c={edita === 'nueva' ? null : edita} tipo={tipo} cerrar={() => setEdita(null)} />}</div>;
}
function FormCategoria({ c, tipo, cerrar }: { c: Categoria | null; tipo: 'gasto' | 'ingreso'; cerrar: () => void }) {
  const [d, set] = useState({ nombre: c?.nombre ?? '', icono: c?.icono ?? 'etiqueta' }), { correr, ocupado, campos } = useAccion();
  return <Hoja titulo={c ? t('Editar categoría') : tipo === 'gasto' ? t('Nueva categoría de gasto') : t('Nueva categoría de ingreso')} cerrar={cerrar}><Formulario enviar={async () => { if (await correr(() => api(c ? 'PUT' : 'POST', `/categorias${c ? `/${c.id}` : ''}`, { ...d, tipo: c?.tipo ?? tipo }), t('Categoría guardada'))) cerrar(); }}>
    <Campo etiqueta={t('Nombre')} name="nombre" required maxLength={40} value={d.nombre} onChange={(e) => set({ ...d, nombre: e.target.value })} error={campos['nombre']} />
    <fieldset className="iconos"><legend>{t('Icono')}</legend>{ICONOS.map((i) => <label key={i}><input type="radio" name="icono" checked={d.icono === i} onChange={() => set({ ...d, icono: i })} aria-label={i} /><Icono de={i} /></label>)}</fieldset>
    <Guardar ocupado={ocupado}>{t('Guardar categoría')}</Guardar>
    {c && !c.clave && <button type="button" className="btn texto-peligro ancho" onClick={async () => { if (await correr(() => api('DELETE', `/categorias/${c.id}`), c.archivada ? t('Categoría restaurada') : c.usos ? t('Categoría archivada') : t('Categoría eliminada'))) cerrar(); }}>{c.archivada ? t('Restaurar') : c.usos ? t('Archivar (tiene historial)') : t('Eliminar')}</button>}
  </Formulario></Hoja>;
}

export function Onboarding() {
  const ir = useNavigate(), c = useConfig().data, { correr, ocupado, campos } = useAccion(), [paso, setPaso] = useState(1);
  const [d, set] = useState({ moneda: 'DOP', frec: 'quincenal', ingreso: '', banco: '', nombreBanco: t('Cuenta de banco'), efectivo: '' });
  const simbolo = c?.monedas.find((m) => m.codigo === d.moneda)?.simbolo ?? 'RD$';
  const enviar = async () => {
    if (paso === 1) return setPaso(2);
    if (await correr(() => api('POST', '/perfil/onboarding', { moneda: d.moneda, frecuencia_ingreso: d.frec, ingreso_estimado: d.frec === 'variable' ? null : importeOpc(d.ingreso), cuentas: [{ nombre: d.nombreBanco, tipo: 'banco', saldo_inicial: importe(d.banco || '0') }, { nombre: t('Efectivo'), tipo: 'efectivo', saldo_inicial: importe(d.efectivo || '0') }] }), t('Todo listo'))) ir('/panel');
  };
  return <main className="acceso"><div className="marca oscura"><Logo tam={44} /><span>Mi Dinero Claro</span></div><div className="tarjeta"><Encabezado titulo={paso === 1 ? t('¿Cómo recibes tu dinero?') : t('¿Cuánto tienes hoy?')} /><p className="suave">{t('Paso {n} de 2', { n: paso })}. {paso === 1 ? t('Lo usamos para organizar tus períodos y proyectar tu quincena.') : t('Con esto calculamos tu saldo. Puedes agregar más cuentas después.')}</p>
    <Formulario key={paso} enviar={enviar}>{paso === 1 ? <>
      <Lista etiqueta={t('Frecuencia de cobro')} name="frecuencia_ingreso" value={d.frec} onChange={(e) => set({ ...d, frec: e.target.value })}><option value="quincenal">{t('Cada quincena')}</option><option value="mensual">{t('Cada mes')}</option><option value="semanal">{t('Cada semana')}</option><option value="variable">{t('Es variable')}</option></Lista>
      {d.frec !== 'variable' && <CampoDinero etiqueta={t('¿Cuánto recibes en cada cobro? (opcional)')} name="ingreso_estimado" simbolo={simbolo} valor={d.ingreso} cambiar={(ingreso) => set({ ...d, ingreso })} error={campos['ingreso_estimado']} ayuda={t('Solo se usa para proyectar. No se registra como ingreso.')} />}
      <Lista etiqueta={t('Moneda')} name="moneda" value={d.moneda} onChange={(e) => set({ ...d, moneda: e.target.value })} ayuda={t('No podrás cambiarla después de crear tus cuentas.')}>{(c?.monedas ?? []).map((m) => <option key={m.codigo} value={m.codigo}>{m.nombre} ({m.simbolo})</option>)}</Lista>
      <button className="btn ancho">{t('Continuar')}</button></> : <>
      <Campo etiqueta={t('Nombre de tu cuenta principal')} name="nombre" required maxLength={60} value={d.nombreBanco} onChange={(e) => set({ ...d, nombreBanco: e.target.value })} error={campos['cuentas.0.nombre']} />
      <CampoDinero etiqueta={t('Saldo en el banco')} name="banco" simbolo={simbolo} valor={d.banco} cambiar={(banco) => set({ ...d, banco })} error={campos['cuentas.0.saldo_inicial']} />
      <CampoDinero etiqueta={t('Efectivo que tienes')} name="efectivo" simbolo={simbolo} valor={d.efectivo} cambiar={(efectivo) => set({ ...d, efectivo })} error={campos['cuentas.1.saldo_inicial']} />
      <div className="acciones"><button type="button" className="btn claro" onClick={() => setPaso(1)}>{t('Atrás')}</button><button className="btn" disabled={ocupado}>{t('Empezar')}</button></div></>}
    </Formulario></div></main>;
}
