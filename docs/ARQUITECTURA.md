# Arquitectura

## Vista general

```mermaid
flowchart LR
  N[Navegador<br>React] -->|HTTPS, cookie de sesión| A[API Fastify<br>Node + TypeScript]
  A -->|rol mdc_app, con RLS| P[(PostgreSQL)]
  A -->|rol mdc_sistema<br>solo acceso, webhooks y tareas| P
  A -.opcional.-> C[Correo SMTP]
  A -.opcional.-> S[Stripe]
  S -.webhook firmado.-> A
  A -.opcional, con consentimiento.-> I[API de Claude]
```

Un solo proceso sirve la API y la interfaz compilada. Los tres servicios punteados se activan al poner sus claves; sin ellas la app funciona y lo dice en pantalla.

| Carpeta | Contenido |
|---|---|
| `shared/` | Dinero, fechas y validaciones que usan servidor e interfaz |
| `server/rutas/` | Un archivo por área de la API |
| `server/servicios/` | Reglas contables (`dominio.ts`), cálculos (`analisis.ts`), exportación, asistente, pagos y tareas |
| `db/migraciones/` | Esquema, vistas, disparadores y políticas RLS |
| `web/src/` | Interfaz |
| `tests/` | Unitarias, integración, seguridad y recorrido en navegador |

## Mapa de navegación

```mermaid
flowchart TD
  B[Bienvenida] --> R[Registro] --> O[Configuración inicial] --> P
  B --> E[Iniciar sesión] --> P[Panel]
  E --> RC[Recuperar contraseña]
  B --> D[Demostración] --> P
  P --> M[Movimientos] --> ED[Editar e historial]
  P --> N[Agregar gasto, ingreso o transferencia]
  P --> PR[Presupuestos]
  P --> X[Más]
  X --> CU[Cuentas] & CA[Calendario de pagos] & DE[Deudas] & ME[Metas] & RE[Reportes] & AS[Asistente] & CT[Categorías] & PL[Planes] & PE[Perfil] & AJ[Ajustes] & SO[Soporte]
  P --> NO[Notificaciones]
  AJ --> AD[Administración, solo admin]
```

En el teléfono hay una barra inferior (Inicio, Movimientos, +, Presupuesto, Más). En escritorio, un menú lateral con todas las secciones.

## Modelo de datos

```mermaid
erDiagram
  usuarios ||--|| perfiles : tiene
  usuarios ||--o{ cuentas : ""
  usuarios ||--o{ categorias : ""
  usuarios ||--o| suscripciones : ""
  usuarios ||--o{ notificaciones : ""
  usuarios ||--o{ auditoria : ""
  cuentas ||--o{ transacciones : ""
  categorias ||--o{ transacciones : ""
  cuentas ||--o{ transferencias : "origen y destino"
  presupuestos ||--o{ presupuesto_categorias : ""
  categorias ||--o{ presupuesto_categorias : ""
  deudas ||--o{ pagos_deudas : ""
  cuentas ||--o{ pagos_deudas : ""
  cuentas ||--o{ metas_ahorro : guarda
  metas_ahorro ||--o{ aportes_ahorro : ""
  transferencias |o--o| aportes_ahorro : "si vino de otra cuenta"
  recordatorios ||--o{ recordatorio_pagos : ""
  planes ||--o{ suscripciones : ""
```

Tablas de apoyo: `monedas`, `sesiones`, `tokens_correo`, `consentimientos`, `pagos_suscripcion`, `eventos_webhook`, `asistente_mensajes`, `asistente_uso`, `solicitudes_soporte`, `registro_errores` y `eliminaciones_cuenta`.

- Las claves foráneas entre tablas de una persona incluyen `user_id`: la base de datos rechaza un movimiento que apunte a la cuenta de otra.
- El detalle de columnas, restricciones, índices y políticas está comentado en [`001_inicial.sql`](../db/migraciones/001_inicial.sql).

## Reglas contables

Los importes son `NUMERIC(18,2)` en la base, texto en la API y centavos enteros (`BigInt`) al calcular. Nunca se usan números de punto flotante para dinero.

Los saldos **no se guardan**: salen de una única vista, `asientos`. Panel, cuentas, presupuestos y reportes leen esa misma vista, así que no pueden contradecirse.

| Operación | Cuenta | ¿Ingreso o gasto? |
|---|---|---|
| Ingreso / gasto | sube / baja | Sí |
| Transferencia | baja una, sube otra | No |
| Pago de deuda | baja el total | Solo el interés es gasto; el capital reduce la deuda |
| Préstamo recibido | sube | No |
| Compra con tarjeta | aumenta lo que debes | Gasto en la fecha de la compra |
| Pago de tarjeta | transferencia a la tarjeta | No: contarlo duplicaría la compra |
| Aporte a una meta | queda apartado | No |

- **Saldo total:** efectivo, bancos y ahorros.
- **Disponible:** saldo de las cuentas marcadas como disponibles, menos lo apartado en metas.
- **Patrimonio:** saldo total menos tarjetas y deudas.
- **Quincenas:** del 1 al 15 y del 16 al último día del mes.
- **Proyección:** disponible − compromisos pendientes − gasto diario promedio de los últimos 30 días × días restantes. Los supuestos se muestran en pantalla.

**Duplicados:** cada formulario envía una clave única, así que un doble toque o un reintento no crea dos movimientos. Si alguien registra algo igual a un movimiento existente, la app avisa y pide confirmar. Cada creación, edición o eliminación queda en `auditoria`.

## Asistente

El asistente básico calcula respuestas con reglas, sin IA. Con plan Premium, clave configurada y consentimiento expreso, responde un modelo de Claude que recibe un resumen de los datos de esa persona. No tiene herramientas: no puede consultar otros datos ni crear movimientos. Hay un límite de consultas por plan y un tope mensual de gasto para todo el servicio (`IA_TOPE_USD_MES`); al alcanzarlo responde el básico.

## Crecer a otros países

- **Idioma:** los textos se escriben como `t('texto en español')`; agregar un idioma es agregar un diccionario como `web/src/lib/en.ts`. Una prueba falla si falta alguna traducción.
- **Moneda:** se agrega una fila en `monedas`. Manejar varias a la vez exigiría tasas de cambio con fecha y una moneda base; no está incluido.
- **Pagos:** otro proveedor se integra implementando la interfaz `Proveedor` de `server/servicios/pagos.ts`.
