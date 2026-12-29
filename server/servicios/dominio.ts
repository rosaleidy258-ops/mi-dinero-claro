/** Reglas contables compartidas. Las rutas validan y delegan aquí. */
import { comparar, esNegativo, formatear, restar, sumar } from '../../shared/dinero.ts';
import { hoyEn, ocurrencias, type Fecha, type Frecuencia } from '../../shared/fechas.ts';
import { filas, una, type Tx } from '../db.ts';
import { campo, conflicto, ErrorApp, noEncontrado } from '../errores.ts';

export interface PerfilBD {
  user_id: string; nombre: string; pais: string; moneda: string; idioma: 'es' | 'en'; zona_horaria: string;
  frecuencia_ingreso: 'semanal' | 'quincenal' | 'mensual' | 'variable'; ingreso_estimado: string | null; onboarding_completo: boolean;
  ia_consentida_en: string | null; notif_pagos: boolean; notif_presupuesto: boolean; notif_correo: boolean;
}
export interface PlanBD {
  codigo: string; nombre: string; precio: string; moneda: string; max_cuentas: number | null; max_metas: number | null; max_deudas: number | null;
  consultas_mes: number; asistente_ia: boolean; exportar_avanzado: boolean;
}

export async function perfilDe(tx: Tx, userId: string): Promise<PerfilBD> {
  const p = await una<PerfilBD>(tx, 'SELECT * FROM perfiles WHERE user_id=$1', [userId]);
  if (!p) throw noEncontrado('El perfil');
  return p;
}
export async function hoyDe(tx: Tx, userId: string, fijo?: string): Promise<Fecha> {
  return fijo ?? hoyEn((await perfilDe(tx, userId)).zona_horaria);
}

/** Plan vigente según el estado REAL confirmado por el proveedor de pagos. Con el período vencido se vuelve al gratuito. */
export async function planDe(tx: Tx, userId: string): Promise<PlanBD> {
  return (await una<PlanBD>(tx, `SELECT p.* FROM planes p WHERE p.codigo = coalesce(
      (SELECT s.plan_codigo FROM suscripciones s WHERE s.user_id=$1 AND s.estado IN ('activa','en_prueba','pago_pendiente')
         AND s.periodo_fin + interval '3 days' > now()),
      (SELECT 'premium' FROM usuarios u WHERE u.id=$1 AND u.es_demo), 'gratuito')`, [userId]))!;
}
const TOPE = { cuentas: 'max_cuentas', metas_ahorro: 'max_metas', deudas: 'max_deudas' } as const;
export async function verificarCupo(tx: Tx, userId: string, tabla: keyof typeof TOPE, nombre: string): Promise<void> {
  // Bloqueo por persona: dos altas simultáneas no pueden saltarse el límite.
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 42))', [userId + tabla]);
  const plan = await planDe(tx, userId), max = plan[TOPE[tabla]];
  if (max === null) return;
  const n = (await una<{ n: number }>(tx, `SELECT count(*) n FROM ${tabla} WHERE user_id=$1 ${tabla === 'cuentas' ? 'AND NOT archivada' : ''}`, [userId]))!.n;
  if (n >= max) throw new ErrorApp(402, 'limite_plan', `Tu plan ${plan.nombre} permite hasta ${max} ${nombre}. Mejora tu plan para agregar más.`);
}

export function validarFechaMovimiento(f: Fecha, hoy: Fecha): void {
  if (f > hoy) throw campo('fecha', 'La fecha no puede ser futura. Para pagos por venir, crea un recordatorio.');
}

interface CuentaBloq { id: string; nombre: string; tipo: string; archivada: boolean; limite_credito: string | null; moneda: string; saldo: string }
async function leerCuentas(tx: Tx, ids: string[]): Promise<CuentaBloq[]> {
  return filas<CuentaBloq>(tx, `SELECT c.id,c.nombre,c.tipo,c.archivada,c.limite_credito,c.moneda,s.saldo
     FROM cuentas c JOIN saldos_cuentas s ON s.cuenta_id=c.id WHERE c.id = ANY($1::uuid[])`, [ids]);
}

export interface Aviso { codigo: 'saldo_insuficiente' | 'limite_credito' | 'posible_duplicado' | 'apartado'; mensaje: string }

/**
 * Ejecuta un cambio contable con las cuentas bloqueadas y compara saldos antes y después.
 * Si el cambio deja una cuenta en negativo (o hay otro aviso) y la persona no confirmó, revierte todo y pide confirmación.
 */
export async function asentar<T>(tx: Tx, cuentas: (string | null | undefined)[], confirmar: boolean, fn: (avisar: (a: Aviso) => void) => Promise<T>): Promise<T> {
  const ids = [...new Set(cuentas.filter((x): x is string => !!x))].sort();
  const n = (await tx.query('SELECT id FROM cuentas WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids])).rowCount;
  if (n !== ids.length) throw campo('cuenta_id', 'La cuenta seleccionada no existe');
  const antes = new Map((await leerCuentas(tx, ids)).map((c) => [c.id, c]));
  for (const c of antes.values()) if (c.archivada) throw campo('cuenta_id', `La cuenta ${c.nombre} está archivada`);
  const avisos: Aviso[] = [];
  const r = await fn((a) => avisos.push(a));
  for (const c of await leerCuentas(tx, ids)) {
    if (comparar(c.saldo, antes.get(c.id)!.saldo) >= 0) continue;
    if (c.tipo !== 'tarjeta' && esNegativo(c.saldo)) avisos.push({ codigo: 'saldo_insuficiente', mensaje: `${c.nombre} quedaría en ${formatear(c.saldo, c.moneda)}` });
    if (c.limite_credito && esNegativo(sumar(c.saldo, c.limite_credito))) avisos.push({ codigo: 'limite_credito', mensaje: `${c.nombre} pasaría su límite de ${formatear(c.limite_credito, c.moneda)}` });
  }
  if (avisos.length && !confirmar) throw conflicto('requiere_confirmacion', avisos.map((a) => a.mensaje).join('. '), { avisos });
  return r;
}

/** Reintento del mismo formulario (doble toque, red inestable): devuelve lo ya creado en vez de duplicarlo. */
export async function yaCreado(tx: Tx, tabla: 'transacciones' | 'transferencias' | 'pagos_deudas' | 'aportes_ahorro', userId: string, clave?: string): Promise<{ id: string } | undefined> {
  return clave ? una(tx, `SELECT id FROM ${tabla} WHERE user_id=$1 AND clave_idempotencia=$2`, [userId, clave]) : undefined;
}

export interface DatosTx {
  tipo: 'ingreso' | 'gasto'; monto: string; fecha: string; descripcion: string; categoria_id: string; cuenta_id: string;
  metodo_pago: string; notas: string | null; clave_idempotencia?: string | undefined;
}
export async function crearTransaccion(tx: Tx, userId: string, d: DatosTx, avisar: (a: Aviso) => void): Promise<string> {
  const previo = await yaCreado(tx, 'transacciones', userId, d.clave_idempotencia);
  if (previo) return previo.id;
  const cat = await una<{ archivada: boolean; tipo: string }>(tx, 'SELECT archivada,tipo FROM categorias WHERE id=$1', [d.categoria_id]);
  if (!cat || cat.archivada || cat.tipo !== d.tipo) throw campo('categoria_id', 'Elige una categoría válida para este movimiento');
  const dup = await una(tx, `SELECT 1 FROM transacciones WHERE user_id=$1 AND tipo=$2 AND monto=$3 AND fecha=$4 AND cuenta_id=$5 AND lower(descripcion)=lower($6)`,
    [userId, d.tipo, d.monto, d.fecha, d.cuenta_id, d.descripcion]);
  if (dup) avisar({ codigo: 'posible_duplicado', mensaje: 'Ya registraste un movimiento idéntico ese día' });
  return (await una<{ id: string }>(tx, `INSERT INTO transacciones (user_id,tipo,monto,fecha,descripcion,categoria_id,cuenta_id,metodo_pago,notas,clave_idempotencia)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [userId, d.tipo, d.monto, d.fecha, d.descripcion, d.categoria_id, d.cuenta_id, d.metodo_pago, d.notas, d.clave_idempotencia ?? null]))!.id;
}

export interface DatosTransf { monto: string; fecha: string; descripcion: string; cuenta_origen_id: string; cuenta_destino_id: string; notas: string | null; clave_idempotencia?: string | undefined }
export async function crearTransferencia(tx: Tx, userId: string, d: DatosTransf, avisar: (a: Aviso) => void): Promise<string> {
  const previo = await yaCreado(tx, 'transferencias', userId, d.clave_idempotencia);
  if (previo) return previo.id;
  const dup = await una(tx, `SELECT 1 FROM transferencias WHERE user_id=$1 AND monto=$2 AND fecha=$3 AND cuenta_origen_id=$4 AND cuenta_destino_id=$5 AND lower(descripcion)=lower($6)`,
    [userId, d.monto, d.fecha, d.cuenta_origen_id, d.cuenta_destino_id, d.descripcion]);
  if (dup) avisar({ codigo: 'posible_duplicado', mensaje: 'Ya registraste una transferencia idéntica ese día' });
  return (await una<{ id: string }>(tx, `INSERT INTO transferencias (user_id,monto,fecha,descripcion,cuenta_origen_id,cuenta_destino_id,notas,clave_idempotencia)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [userId, d.monto, d.fecha, d.descripcion, d.cuenta_origen_id, d.cuenta_destino_id, d.notas, d.clave_idempotencia ?? null]))!.id;
}

export interface DatosPagoDeuda { cuenta_id: string; fecha: string; monto: string; interes: string; notas: string | null; clave_idempotencia?: string | undefined }
/** `ocurrencia`: vencimiento concreto que se está pagando desde el calendario; si falta, se busca el más antiguo pendiente. */
export async function pagarDeuda(tx: Tx, userId: string, deudaId: string, d: DatosPagoDeuda, ocurrencia: { recordatorio_id: string; fecha: string } | null, hoy: Fecha): Promise<string> {
  if (!(await una(tx, 'SELECT id FROM deudas WHERE id=$1 FOR UPDATE', [deudaId]))) throw noEncontrado('Esa deuda');
  const previo = await yaCreado(tx, 'pagos_deudas', userId, d.clave_idempotencia);
  if (previo) return previo.id;
  if (comparar(d.interes, d.monto) > 0) throw campo('interes', 'El interés no puede ser mayor que el pago');
  const capital = restar(d.monto, d.interes);
  const { pendiente } = (await una<{ pendiente: string }>(tx, 'SELECT pendiente FROM saldos_deudas WHERE deuda_id=$1', [deudaId]))!;
  if (comparar(capital, pendiente) > 0) throw campo('monto', `El capital (${formatear(capital)}) supera lo que debes (${formatear(pendiente)})`);
  const cat = await una<{ id: string }>(tx, "SELECT id FROM categorias WHERE user_id=$1 AND clave='intereses'", [userId]);
  const id = (await una<{ id: string }>(tx, `INSERT INTO pagos_deudas (user_id,deuda_id,cuenta_id,fecha,monto,capital,interes,categoria_interes_id,notas,clave_idempotencia)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [userId, deudaId, d.cuenta_id, d.fecha, d.monto, capital, d.interes, cat!.id, d.notas, d.clave_idempotencia ?? null]))!.id;

  // Enlaza la cuota del calendario para no mostrarla pendiente después de pagarla.
  let occ = ocurrencia;
  if (!occ) {
    const abiertas = (await compromisos(tx, userId, null, masDias(d.fecha, 20), hoy)).filter((o) => o.deuda_id === deudaId && (o.estado === 'pendiente' || o.estado === 'vencido'));
    const p = abiertas[0];
    if (p && comparar(d.monto, p.monto) >= 0) occ = { recordatorio_id: p.recordatorio_id, fecha: p.fecha };
  }
  if (occ) await tx.query(`INSERT INTO recordatorio_pagos (user_id,recordatorio_id,fecha,estado,monto,resuelto_el,pago_deuda_id) VALUES ($1,$2,$3,'pagado',$4,$5,$6)`,
    [userId, occ.recordatorio_id, occ.fecha, d.monto, d.fecha, id]);
  await sincronizarRecordatorioDeuda(tx, deudaId);
  return id;
}
/** Una deuda saldada deja de generar cuotas; si se borra un pago, vuelven a aparecer. */
export async function sincronizarRecordatorioDeuda(tx: Tx, deudaId: string): Promise<void> {
  await tx.query('UPDATE recordatorios r SET activo = s.pendiente > 0 FROM saldos_deudas s WHERE s.deuda_id=r.deuda_id AND r.deuda_id=$1 AND r.activo <> (s.pendiente > 0)', [deudaId]);
}
const masDias = (f: Fecha, n: number) => new Date(Date.parse(f + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

export type EstadoPago = 'pendiente' | 'vencido' | 'pagado' | 'omitido';
export interface Compromiso {
  recordatorio_id: string; nombre: string; tipo: string; monto: string; fecha: Fecha; estado: EstadoPago; frecuencia: Frecuencia; dias_aviso: number; avisar: boolean;
  cuenta_id: string | null; categoria_id: string | null; deuda_id: string | null; resuelto_el: Fecha | null; con_movimiento: boolean;
}
interface RecBD { id: string; nombre: string; tipo: string; monto: string; fecha_inicio: Fecha; fecha_fin: Fecha | null; frecuencia: Frecuencia; dias_aviso: number; avisar: boolean; cuenta_id: string | null; categoria_id: string | null; deuda_id: string | null; activo: boolean }
interface ResBD { recordatorio_id: string; fecha: Fecha; estado: 'pagado' | 'omitido'; monto: string; resuelto_el: Fecha; con_movimiento: boolean }

/** `desde` nulo: incluye todo lo vencido sin resolver, sin importar su antigüedad. */
export async function compromisos(tx: Tx, userId: string, desde: Fecha | null, hasta: Fecha, hoy: Fecha): Promise<Compromiso[]> {
  const recs = await filas<RecBD>(tx, 'SELECT * FROM recordatorios WHERE user_id=$1', [userId]);
  const res = await filas<ResBD>(tx, `SELECT recordatorio_id,fecha,estado,monto,resuelto_el, num_nonnulls(transaccion_id,transferencia_id,pago_deuda_id)>0 AS con_movimiento
     FROM recordatorio_pagos WHERE user_id=$1 AND fecha <= $2 AND ($3::date IS NULL OR fecha >= $3)`, [userId, hasta, desde]);
  const resueltos = new Map(res.map((r) => [r.recordatorio_id + r.fecha, r]));
  const out: Compromiso[] = [];
  for (const r of recs) {
    const base = { recordatorio_id: r.id, nombre: r.nombre, tipo: r.tipo, frecuencia: r.frecuencia, dias_aviso: r.dias_aviso, avisar: r.avisar, cuenta_id: r.cuenta_id, categoria_id: r.categoria_id, deuda_id: r.deuda_id };
    if (r.activo) for (const f of ocurrencias(r, desde ?? r.fecha_inicio, hasta)) {
      if (resueltos.has(r.id + f)) continue;
      out.push({ ...base, monto: r.monto, fecha: f, estado: f < hoy ? 'vencido' : 'pendiente', resuelto_el: null, con_movimiento: false });
    }
    for (const x of res) if (x.recordatorio_id === r.id) out.push({ ...base, monto: x.monto, fecha: x.fecha, estado: x.estado, resuelto_el: x.resuelto_el, con_movimiento: x.con_movimiento });
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre));
}
