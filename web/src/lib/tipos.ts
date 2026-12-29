export interface Sesion {
  usuario: { id: string; correo: string; rol: 'usuario' | 'admin'; es_demo: boolean; verificado: boolean; creado_en: string } | null;
  perfil: Perfil; plan: Plan; hoy: string; sin_leer: number;
}
export interface Perfil {
  nombre: string; pais: string; moneda: string; idioma: 'es' | 'en'; zona_horaria: string; frecuencia_ingreso: 'semanal' | 'quincenal' | 'mensual' | 'variable'; ingreso_estimado: string | null;
  onboarding_completo: boolean; ia_consentida_en: string | null; notif_pagos: boolean; notif_presupuesto: boolean; notif_correo: boolean;
}
export interface Plan { codigo: string; nombre: string; descripcion: string; precio: string; moneda: string; dias_prueba: number; activo: boolean; max_cuentas: number | null; max_metas: number | null; max_deudas: number | null; consultas_mes: number; asistente_ia: boolean; exportar_avanzado: boolean }
export interface ConfigApp { demo: boolean; correo: boolean; pagos: boolean; ia: boolean; soporte: string | null; monedas: { codigo: string; nombre: string; simbolo: string }[] }
export type TipoCuenta = 'efectivo' | 'banco' | 'ahorro' | 'tarjeta';
export interface Cuenta { id: string; nombre: string; tipo: TipoCuenta; institucion: string | null; moneda: string; saldo_inicial: string; limite_credito: string | null; incluir_disponible: boolean; archivada: boolean; saldo: string; apartado: string }
export interface Posicion { saldo_total: string; disponible: string; apartado: string; tarjetas: string; deudas: string; patrimonio: string }
export interface Categoria { id: string; nombre: string; tipo: 'ingreso' | 'gasto'; icono: string; clave: string | null; archivada: boolean; usos: number }
export interface Movimiento { origen: 'transaccion' | 'transferencia' | 'pago_deuda' | 'desembolso'; id: string; tipo: 'ingreso' | 'gasto' | 'transferencia' | 'pago_capital' | 'desembolso'; fecha: string; descripcion: string; efecto: string; monto: string; metodo_pago: string; notas: string | null; cuenta_id: string; cuenta: string; contraparte: string | null; categoria: string | null; icono: string | null }
export interface Resumen { ingresos: string; gastos: string; ahorro: string; capital_deudas: string; aportes_metas: string }
export interface PorCategoria { categoria_id: string; nombre: string; icono: string; total: string; movimientos: number; porcentaje: number }
export interface Punto { periodo: string; ingresos: string; gastos: string }
export type EstadoLimite = 'bien' | 'alerta' | 'excedido';
export interface Presupuesto { id: string; inicio: string; fin: string; monto_total: string; umbral_alerta: number; gastado: string; restante: string; porcentaje: number; estado: EstadoLimite; proyectado: string | null; categorias: { categoria_id: string; nombre: string; icono: string; limite: string; gastado: string; restante: string; porcentaje: number; estado: EstadoLimite }[] }
export interface Proyeccion { fin: string; disponible: string; compromisos: string; gasto_diario: string; dias_restantes: number; gasto_estimado: string; sin_ingresos: string; ingreso_estimado: string | null; con_ingresos: string | null }
export interface Compromiso { recordatorio_id: string; nombre: string; tipo: string; monto: string; fecha: string; estado: 'pendiente' | 'vencido' | 'pagado' | 'omitido'; frecuencia: string; cuenta_id: string | null; categoria_id: string | null; deuda_id: string | null; resuelto_el: string | null; con_movimiento: boolean }
export interface Recordatorio { id: string; nombre: string; tipo: string; monto: string; fecha_inicio: string; fecha_fin: string | null; frecuencia: string; dias_aviso: number; avisar: boolean; cuenta_id: string | null; categoria_id: string | null; deuda_id: string | null; activo: boolean }
export interface Meta { id: string; nombre: string; tipo: string; monto_objetivo: string; fecha_limite: string | null; cuenta_id: string; cuenta: string; acumulado: string; faltante: string; porcentaje: number; sugerencia: { mensual: string; quincenal: string; quincenas: number } | null; vencida: boolean; aportes?: { id: string; tipo: 'aporte' | 'retiro'; monto: string; fecha: string; otra_cuenta: string | null }[] }
export interface Deuda { id: string; acreedor: string; descripcion: string | null; saldo_inicial: string; saldo_registro: string; tasa_anual: string | null; cuota: string | null; fecha_inicio: string; fecha_vencimiento: string | null; pendiente: string; interes_pagado: string; total_pagado: string; progreso: number; saldada: boolean; vencida: boolean; interes_sugerido: string; proyeccion: { posible: boolean; cuotas: number; interesTotal: string; motivo?: string } | null; pagos?: { id: string; fecha: string; monto: string; capital: string; interes: string; notas: string | null; cuenta: string }[] }
export interface Panel {
  hoy: string; periodo: { tipo: 'mensual' | 'quincenal'; inicio: string; fin: string; actual: boolean }; posicion: Posicion; resumen: Resumen; anterior: Resumen; compromisos: { total: string; cantidad: number; lista: Compromiso[]; vencidos: number };
  proximos: Compromiso[]; evolucion: Punto[]; categorias: PorCategoria[]; presupuesto: Presupuesto | null; proyeccion: Proyeccion | null; metas: Meta[];
}
