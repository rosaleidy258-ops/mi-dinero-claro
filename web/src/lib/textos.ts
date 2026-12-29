import { t } from './i18n.ts';
export const nombreTipoCuenta = (x: string) => ({ efectivo: t('Efectivo'), banco: t('Cuenta de banco'), ahorro: t('Ahorros'), tarjeta: t('Tarjeta de crédito') })[x] ?? x;
export const nombreMetodo = (x: string) => ({ efectivo: t('Efectivo'), tarjeta_debito: t('Tarjeta de débito'), tarjeta_credito: t('Tarjeta de crédito'), transferencia: t('Transferencia'), cheque: t('Cheque'), pago_movil: t('Pago móvil'), otro: t('Otro') })[x] ?? x;
export const nombreFrecuencia = (x: string) => ({ unica: t('Una sola vez'), semanal: t('Cada semana'), quincenal: t('Cada quincena'), mensual: t('Cada mes'), bimestral: t('Cada 2 meses'), trimestral: t('Cada 3 meses'), anual: t('Cada año') })[x] ?? x;
export const nombreTipoRecordatorio = (x: string) => ({ alquiler: t('Alquiler'), electricidad: t('Electricidad'), agua: t('Agua'), telefono: t('Teléfono'), internet: t('Internet'), prestamo: t('Préstamo'), tarjeta: t('Tarjeta de crédito'), suscripcion: t('Suscripción'), otro: t('Otro') })[x] ?? x;
export const nombreTipoMeta = (x: string) => ({ emergencia: t('Fondo de emergencia'), vivienda: t('Vivienda'), educacion: t('Educación'), viaje: t('Viaje'), vehiculo: t('Vehículo'), otro: t('Otra meta') })[x] ?? x;
export const nombreEstado = (x: string) => ({ pendiente: t('Pendiente'), vencido: t('Vencido'), pagado: t('Pagado'), omitido: t('Omitido') })[x] ?? x;
export const nombreTipoMov = (x: string) => ({ ingreso: t('Ingreso'), gasto: t('Gasto'), transferencia: t('Transferencia'), pago_capital: t('Pago de deuda'), desembolso: t('Préstamo recibido') })[x] ?? x;
