import { z } from 'zod';
import { esFecha } from './fechas.ts';

export const VERSION_LEGAL = '2026-12-29';

export const TIPOS_CUENTA = ['efectivo', 'banco', 'ahorro', 'tarjeta'] as const;
export const METODOS = ['efectivo', 'tarjeta_debito', 'tarjeta_credito', 'transferencia', 'cheque', 'pago_movil', 'otro'] as const;
export const TIPOS_META = ['emergencia', 'vivienda', 'educacion', 'viaje', 'vehiculo', 'otro'] as const;
export const TIPOS_RECORDATORIO = ['alquiler', 'electricidad', 'agua', 'telefono', 'internet', 'prestamo', 'tarjeta', 'suscripcion', 'otro'] as const;
export const FRECUENCIAS = ['unica', 'semanal', 'quincenal', 'mensual', 'bimestral', 'trimestral', 'anual'] as const;
export const ICONOS = ['salario', 'negocio', 'regalo', 'comida', 'casa', 'transporte', 'salud', 'educacion', 'ropa', 'ocio', 'servicios', 'telefono', 'familia', 'mascota', 'viaje', 'banco', 'etiqueta'] as const;

const importe = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, 'Escribe un importe válido, por ejemplo 1500.00');
export const monto = importe.refine((v) => /[1-9]/.test(v), 'El importe debe ser mayor que cero');
const importeConSigno = z.string().regex(/^-?\d{1,13}(\.\d{1,2})?$/, 'Escribe un importe válido');
export const fecha = z.string().refine(esFecha, 'Fecha no válida');
const id = z.uuid('Selecciona una opción');
const texto = (max: number, msg = 'Este campo es obligatorio') => z.string().trim().min(1, msg).max(max, `Máximo ${max} caracteres`);
const opcional = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`).nullish().transform((v) => v || null);
const claveIdem = z.uuid().optional();
const confirmar = z.boolean().default(false);

export const correo = z.string().trim().toLowerCase().max(254).pipe(z.email('Escribe un correo válido'));
export const clave = z.string().min(10, 'Usa al menos 10 caracteres').max(128, 'Máximo 128 caracteres')
  .refine((v) => new Set(v).size >= 5, 'Usa una contraseña menos repetitiva');

export const Registro = z.object({
  nombre: texto(80), correo, clave,
  acepta_terminos: z.literal(true, 'Debes aceptar los términos'),
  acepta_privacidad: z.literal(true, 'Debes autorizar el tratamiento de tus datos'),
});
export const Login = z.object({ correo, clave: z.string().min(1, 'Escribe tu contraseña').max(128) });

export const Perfil = z.object({
  nombre: texto(80), idioma: z.enum(['es', 'en']), pais: z.string().regex(/^[A-Z]{2}$/),
  zona_horaria: z.string().max(60).refine((z) => { try { new Intl.DateTimeFormat('es', { timeZone: z }); return true; } catch { return false; } }, 'Zona horaria no válida'),
  moneda: z.string().regex(/^[A-Z]{3}$/),
  frecuencia_ingreso: z.enum(['semanal', 'quincenal', 'mensual', 'variable']),
  ingreso_estimado: importe.nullable(),
  notif_pagos: z.boolean(), notif_presupuesto: z.boolean(), notif_correo: z.boolean(),
}).partial();

export const Cuenta = z.object({
  nombre: texto(60), tipo: z.enum(TIPOS_CUENTA), institucion: opcional(60),
  saldo_inicial: importeConSigno.default('0'),
  limite_credito: monto.nullish().transform((v) => v ?? null),
  incluir_disponible: z.boolean().optional(),
}).transform((c) => ({
  ...c,
  incluir_disponible: c.tipo === 'tarjeta' ? false : (c.incluir_disponible ?? c.tipo !== 'ahorro'),
  limite_credito: c.tipo === 'tarjeta' ? c.limite_credito : null,
})).refine((c) => c.tipo !== 'tarjeta' || c.saldo_inicial.startsWith('-') || /^[0.]+$/.test(c.saldo_inicial), { path: ['saldo_inicial'], message: 'En una tarjeta, lo que debes se registra como saldo negativo' });

export const Onboarding = z.object({
  moneda: z.string().regex(/^[A-Z]{3}$/), frecuencia_ingreso: z.enum(['semanal', 'quincenal', 'mensual', 'variable']),
  ingreso_estimado: importe.nullable(), cuentas: z.array(Cuenta).min(1, 'Agrega al menos una cuenta').max(3),
});

export const Categoria = z.object({ nombre: texto(40), tipo: z.enum(['ingreso', 'gasto']), icono: z.enum(ICONOS).default('etiqueta') });

export const Transaccion = z.object({
  tipo: z.enum(['ingreso', 'gasto']), monto, fecha, descripcion: texto(120), categoria_id: id, cuenta_id: id,
  metodo_pago: z.enum(METODOS), notas: opcional(500), clave_idempotencia: claveIdem, confirmar,
});
export const Transferencia = z.object({
  monto, fecha, descripcion: texto(120), cuenta_origen_id: id, cuenta_destino_id: id, notas: opcional(500),
  clave_idempotencia: claveIdem, confirmar,
}).refine((t) => t.cuenta_origen_id !== t.cuenta_destino_id, { path: ['cuenta_destino_id'], message: 'Elige una cuenta distinta a la de origen' });

export const FiltroMovimientos = z.object({
  desde: fecha.optional(), hasta: fecha.optional(), q: z.string().trim().max(100).optional(),
  tipo: z.enum(['ingreso', 'gasto', 'transferencia', 'pago_capital', 'desembolso']).optional(),
  cuenta_id: id.optional(), categoria_id: id.optional(), metodo_pago: z.enum(METODOS).optional(),
  pagina: z.coerce.number().int().min(1).max(10000).default(1),
});

export const Presupuesto = z.object({
  periodicidad: z.enum(['mensual', 'quincenal']), fecha, monto_total: monto,
  umbral_alerta: z.number().int().min(1).max(100).default(80),
  categorias: z.array(z.object({ categoria_id: id, limite: monto })).max(60)
    .refine((l) => new Set(l.map((x) => x.categoria_id)).size === l.length, 'Hay categorías repetidas'),
});

const tasa = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, 'Tasa no válida, por ejemplo 18.5').nullish().transform((v) => v ?? null);
export const Deuda = z.object({
  acreedor: texto(80), descripcion: opcional(120), saldo_inicial: monto, saldo_registro: monto, tasa_anual: tasa,
  cuota: monto.nullish().transform((v) => v ?? null), fecha_inicio: fecha, fecha_vencimiento: fecha.nullish().transform((v) => v ?? null),
  cuenta_desembolso_id: id.nullish().transform((v) => v ?? null),
  proxima_cuota: fecha.nullish().transform((v) => v ?? null),
});
export const EditarDeuda = z.object({
  acreedor: texto(80), descripcion: opcional(120), tasa_anual: tasa, cuota: monto.nullish().transform((v) => v ?? null),
  fecha_vencimiento: fecha.nullish().transform((v) => v ?? null),
});
export const PagoDeuda = z.object({
  cuenta_id: id, fecha, monto, interes: importe.default('0'), notas: opcional(500), clave_idempotencia: claveIdem, confirmar,
});

export const Meta = z.object({
  nombre: texto(60), tipo: z.enum(TIPOS_META), monto_objetivo: monto,
  fecha_limite: fecha.nullish().transform((v) => v ?? null), cuenta_id: id,
});
export const Aporte = z.object({
  tipo: z.enum(['aporte', 'retiro']), monto, fecha,
  /** Otra cuenta de donde sale (aporte) o a donde va (retiro) el dinero. Nulo: se queda en la cuenta de la meta. */
  otra_cuenta_id: id.nullish().transform((v) => v ?? null), clave_idempotencia: claveIdem, confirmar,
});

export const Recordatorio = z.object({
  nombre: texto(80), tipo: z.enum(TIPOS_RECORDATORIO), monto, fecha_inicio: fecha,
  fecha_fin: fecha.nullish().transform((v) => v ?? null), frecuencia: z.enum(FRECUENCIAS),
  dias_aviso: z.number().int().min(0).max(30).default(3), avisar: z.boolean().default(true),
  cuenta_id: id.nullish().transform((v) => v ?? null), categoria_id: id.nullish().transform((v) => v ?? null),
}).refine((r) => !r.fecha_fin || r.fecha_fin >= r.fecha_inicio, { path: ['fecha_fin'], message: 'Debe ser posterior al inicio' });

export const ResolverPago = z.object({
  fecha, // fecha de vencimiento de la ocurrencia
  modo: z.enum(['gasto', 'transferencia', 'deuda', 'solo_marcar', 'omitir']),
  pagado_el: fecha.optional(), monto: monto.optional(), interes: importe.default('0'),
  cuenta_id: id.optional(), categoria_id: id.optional(), cuenta_destino_id: id.optional(),
  metodo_pago: z.enum(METODOS).default('transferencia'), confirmar,
});

export const Pregunta = z.object({ pregunta: texto(500, 'Escribe tu pregunta') });
export const Soporte = z.object({ asunto: z.string().trim().min(3, 'Mínimo 3 caracteres').max(100), mensaje: z.string().trim().min(10, 'Cuéntanos un poco más').max(2000) });
export const PlanAdmin = z.object({
  nombre: texto(40), descripcion: z.string().trim().max(200), precio: importe, dias_prueba: z.number().int().min(0).max(90), activo: z.boolean(),
  consultas_mes: z.number().int().min(0).max(10000),
});
