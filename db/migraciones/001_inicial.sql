-- MI DINERO CLARO · esquema inicial (PostgreSQL 15+)
-- Principios:
--  * Dinero siempre en NUMERIC(18,2). Nunca coma flotante.
--  * Los saldos NO se guardan: se derivan de los asientos (vista `asientos`), así no pueden desincronizarse.
--  * Toda fila de usuario lleva user_id y las claves foráneas son compuestas (id, user_id):
--    es imposible referenciar una cuenta o categoría de otra persona, ni siquiera por error de código.
--  * RLS en todas las tablas. El rol mdc_app solo ve filas del usuario fijado en app.user_id.

CREATE FUNCTION app_usuario() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

-- ───────────── Catálogos ─────────────
CREATE TABLE monedas (
  codigo    char(3) PRIMARY KEY,
  nombre    text NOT NULL,
  simbolo   text NOT NULL,
  locale    text NOT NULL,
  activa    boolean NOT NULL DEFAULT true
);
INSERT INTO monedas VALUES
  ('DOP','Peso dominicano','RD$','es-DO',true),
  ('USD','Dólar estadounidense','US$','en-US',true),
  ('EUR','Euro','€','es-ES',true),
  ('MXN','Peso mexicano','MX$','es-MX',true),
  ('COP','Peso colombiano','COL$','es-CO',true);

CREATE TABLE planes (
  codigo       text PRIMARY KEY CHECK (codigo ~ '^[a-z_]+$'),
  nombre       text NOT NULL,
  descripcion  text NOT NULL DEFAULT '',
  precio       numeric(18,2) NOT NULL CHECK (precio >= 0),
  moneda       char(3) NOT NULL REFERENCES monedas,
  dias_prueba  int NOT NULL DEFAULT 0 CHECK (dias_prueba BETWEEN 0 AND 90),
  orden        int NOT NULL,
  activo       boolean NOT NULL DEFAULT true,
  -- límites: null = sin límite
  max_cuentas      int,
  max_metas        int,
  max_deudas       int,
  consultas_mes    int NOT NULL,
  asistente_ia     boolean NOT NULL DEFAULT false,
  exportar_avanzado boolean NOT NULL DEFAULT false
);
INSERT INTO planes (codigo,nombre,descripcion,precio,moneda,orden,max_cuentas,max_metas,max_deudas,consultas_mes,asistente_ia,exportar_avanzado) VALUES
  ('gratuito','Gratuito','Lo esencial para organizar tu dinero',0,'DOP',1,3,2,2,15,false,false),
  ('premium','Premium','Sin límites, con asistente IA y reportes en Excel y PDF',149,'DOP',2,null,null,null,60,true,true),
  ('premium_plus','Premium Plus','Todo Premium, con más consultas al asistente IA',249,'DOP',3,null,null,null,200,true,true);

-- ───────────── Identidad ─────────────
CREATE TABLE usuarios (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correo         text NOT NULL CHECK (correo = lower(correo) AND length(correo) <= 254),
  clave_hash     text NOT NULL,
  rol            text NOT NULL DEFAULT 'usuario' CHECK (rol IN ('usuario','admin')),
  correo_verificado_en timestamptz,
  intentos_fallidos int NOT NULL DEFAULT 0,
  bloqueado_hasta timestamptz,
  es_demo        boolean NOT NULL DEFAULT false,
  creado_en      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX usuarios_correo_uq ON usuarios (correo);

CREATE TABLE perfiles (
  user_id        uuid PRIMARY KEY REFERENCES usuarios ON DELETE CASCADE,
  nombre         text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
  pais           char(2) NOT NULL DEFAULT 'DO',
  moneda         char(3) NOT NULL DEFAULT 'DOP' REFERENCES monedas,
  idioma         text NOT NULL DEFAULT 'es' CHECK (idioma IN ('es','en')),
  zona_horaria   text NOT NULL DEFAULT 'America/Santo_Domingo',
  frecuencia_ingreso text NOT NULL DEFAULT 'quincenal' CHECK (frecuencia_ingreso IN ('semanal','quincenal','mensual','variable')),
  ingreso_estimado numeric(18,2) CHECK (ingreso_estimado >= 0), -- por período de cobro; solo para proyecciones
  onboarding_completo boolean NOT NULL DEFAULT false,
  ia_consentida_en timestamptz,          -- autorización expresa para enviar resúmenes al proveedor de IA
  notif_pagos       boolean NOT NULL DEFAULT true,
  notif_presupuesto boolean NOT NULL DEFAULT true,
  notif_correo      boolean NOT NULL DEFAULT false,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sesiones (
  token_hash  bytea PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  agente      text,
  creada_en   timestamptz NOT NULL DEFAULT now(),
  expira_en   timestamptz NOT NULL
);
CREATE INDEX sesiones_user_ix ON sesiones (user_id);

CREATE TABLE tokens_correo (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  tipo       text NOT NULL CHECK (tipo IN ('recuperacion','verificacion')),
  expira_en  timestamptz NOT NULL,
  usado_en   timestamptz
);
CREATE INDEX tokens_correo_user_ix ON tokens_correo (user_id);

CREATE TABLE consentimientos (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  documento text NOT NULL CHECK (documento IN ('privacidad','terminos','asistente_ia')),
  version   text NOT NULL,
  aceptado  boolean NOT NULL,
  en        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consentimientos_user_ix ON consentimientos (user_id);

-- ───────────── Dinero ─────────────
CREATE TABLE cuentas (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  nombre        text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 60),
  tipo          text NOT NULL CHECK (tipo IN ('efectivo','banco','ahorro','tarjeta')),
  institucion   text CHECK (length(institucion) <= 60),
  moneda        char(3) NOT NULL REFERENCES monedas,
  saldo_inicial numeric(18,2) NOT NULL DEFAULT 0,
  limite_credito numeric(18,2) CHECK (limite_credito > 0),
  incluir_disponible boolean NOT NULL,
  archivada     boolean NOT NULL DEFAULT false,
  creado_en     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  CHECK (tipo <> 'tarjeta' OR (NOT incluir_disponible AND saldo_inicial <= 0)),
  CHECK (tipo = 'tarjeta' OR limite_credito IS NULL)
);
CREATE INDEX cuentas_user_ix ON cuentas (user_id);
CREATE UNIQUE INDEX cuentas_nombre_uq ON cuentas (user_id, lower(nombre)) WHERE NOT archivada;

CREATE TABLE categorias (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  nombre    text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 40),
  tipo      text NOT NULL CHECK (tipo IN ('ingreso','gasto')),
  icono     text NOT NULL DEFAULT 'etiqueta',
  clave     text,            -- categorías que el sistema necesita ('intereses')
  archivada boolean NOT NULL DEFAULT false,
  UNIQUE (id, user_id),
  UNIQUE (id, user_id, tipo)
);
CREATE UNIQUE INDEX categorias_nombre_uq ON categorias (user_id, tipo, lower(nombre)) WHERE NOT archivada;
CREATE UNIQUE INDEX categorias_clave_uq ON categorias (user_id, clave) WHERE clave IS NOT NULL;

-- Solo ingresos y gastos reales. Las transferencias viven aparte: por construcción
-- no pueden sumarse como ingreso ni como gasto.
CREATE TABLE transacciones (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  tipo         text NOT NULL CHECK (tipo IN ('ingreso','gasto')),
  monto        numeric(18,2) NOT NULL CHECK (monto > 0),
  fecha        date NOT NULL,
  descripcion  text NOT NULL CHECK (length(descripcion) BETWEEN 1 AND 120),
  categoria_id uuid NOT NULL,
  cuenta_id    uuid NOT NULL,
  metodo_pago  text NOT NULL CHECK (metodo_pago IN ('efectivo','tarjeta_debito','tarjeta_credito','transferencia','cheque','pago_movil','otro')),
  notas        text CHECK (length(notas) <= 500),
  clave_idempotencia uuid,
  creado_en    timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  UNIQUE (user_id, clave_idempotencia),
  FOREIGN KEY (cuenta_id, user_id) REFERENCES cuentas (id, user_id),
  FOREIGN KEY (categoria_id, user_id, tipo) REFERENCES categorias (id, user_id, tipo)
);
CREATE INDEX transacciones_fecha_ix ON transacciones (user_id, fecha DESC);
CREATE INDEX transacciones_cuenta_ix ON transacciones (cuenta_id, user_id);
CREATE INDEX transacciones_categoria_ix ON transacciones (categoria_id, user_id, tipo);

CREATE TABLE transferencias (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  monto        numeric(18,2) NOT NULL CHECK (monto > 0),
  fecha        date NOT NULL,
  descripcion  text NOT NULL CHECK (length(descripcion) BETWEEN 1 AND 120),
  cuenta_origen_id  uuid NOT NULL,
  cuenta_destino_id uuid NOT NULL,
  notas        text CHECK (length(notas) <= 500),
  clave_idempotencia uuid,
  creado_en    timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (cuenta_origen_id <> cuenta_destino_id),
  UNIQUE (id, user_id),
  UNIQUE (user_id, clave_idempotencia),
  FOREIGN KEY (cuenta_origen_id, user_id) REFERENCES cuentas (id, user_id),
  FOREIGN KEY (cuenta_destino_id, user_id) REFERENCES cuentas (id, user_id)
);
CREATE INDEX transferencias_fecha_ix ON transferencias (user_id, fecha DESC);
CREATE INDEX transferencias_origen_ix ON transferencias (cuenta_origen_id, user_id);
CREATE INDEX transferencias_destino_ix ON transferencias (cuenta_destino_id, user_id);

-- ───────────── Presupuestos ─────────────
CREATE TABLE presupuestos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  periodicidad  text NOT NULL CHECK (periodicidad IN ('mensual','quincenal')),
  inicio        date NOT NULL,
  fin           date NOT NULL,
  monto_total   numeric(18,2) NOT NULL CHECK (monto_total > 0),
  umbral_alerta int NOT NULL DEFAULT 80 CHECK (umbral_alerta BETWEEN 1 AND 100),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  CHECK (fin >= inicio),
  UNIQUE (id, user_id),
  UNIQUE (user_id, periodicidad, inicio)
);
CREATE TABLE presupuesto_categorias (
  presupuesto_id uuid NOT NULL,
  user_id        uuid NOT NULL,
  categoria_id   uuid NOT NULL,
  tipo           text NOT NULL DEFAULT 'gasto' CHECK (tipo = 'gasto'),
  limite         numeric(18,2) NOT NULL CHECK (limite > 0),
  PRIMARY KEY (presupuesto_id, categoria_id),
  FOREIGN KEY (presupuesto_id, user_id) REFERENCES presupuestos (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (categoria_id, user_id, tipo) REFERENCES categorias (id, user_id, tipo) ON DELETE CASCADE
);
CREATE INDEX presupuesto_categorias_cat_ix ON presupuesto_categorias (categoria_id);

-- ───────────── Deudas ─────────────
CREATE TABLE deudas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  acreedor       text NOT NULL CHECK (length(acreedor) BETWEEN 1 AND 80),
  descripcion    text CHECK (length(descripcion) <= 120),
  saldo_inicial  numeric(18,2) NOT NULL CHECK (saldo_inicial > 0),       -- monto original del préstamo
  saldo_registro numeric(18,2) NOT NULL CHECK (saldo_registro > 0),      -- capital pendiente al registrarlo en la app
  tasa_anual     numeric(7,4) CHECK (tasa_anual BETWEEN 0 AND 999),
  cuota          numeric(18,2) CHECK (cuota > 0),
  fecha_inicio   date NOT NULL,
  fecha_vencimiento date,
  cuenta_desembolso_id uuid,  -- si el préstamo entró a una cuenta: aumenta el saldo SIN contarse como ingreso
  creado_en      timestamptz NOT NULL DEFAULT now(),
  CHECK (saldo_registro <= saldo_inicial),
  UNIQUE (id, user_id),
  FOREIGN KEY (cuenta_desembolso_id, user_id) REFERENCES cuentas (id, user_id)
);
CREATE INDEX deudas_user_ix ON deudas (user_id);

CREATE TABLE pagos_deudas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  deuda_id    uuid NOT NULL,
  cuenta_id   uuid NOT NULL,
  fecha       date NOT NULL,
  monto       numeric(18,2) NOT NULL CHECK (monto > 0),
  capital     numeric(18,2) NOT NULL CHECK (capital >= 0),
  interes     numeric(18,2) NOT NULL DEFAULT 0 CHECK (interes >= 0),
  categoria_interes_id uuid NOT NULL,
  notas       text CHECK (length(notas) <= 500),
  clave_idempotencia uuid,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  CHECK (capital + interes = monto),
  UNIQUE (id, user_id),
  UNIQUE (user_id, clave_idempotencia),
  FOREIGN KEY (deuda_id, user_id) REFERENCES deudas (id, user_id),
  FOREIGN KEY (cuenta_id, user_id) REFERENCES cuentas (id, user_id),
  FOREIGN KEY (categoria_interes_id, user_id) REFERENCES categorias (id, user_id)
);
CREATE INDEX pagos_deudas_deuda_ix ON pagos_deudas (deuda_id, fecha);
CREATE INDEX pagos_deudas_fecha_ix ON pagos_deudas (user_id, fecha DESC);
CREATE INDEX pagos_deudas_cuenta_ix ON pagos_deudas (cuenta_id);

-- ───────────── Ahorro ─────────────
-- Un aporte APARTA dinero dentro de la cuenta de la meta: no es un gasto y no cambia el saldo total.
-- Si el dinero viene de otra cuenta se crea además una transferencia enlazada.
CREATE TABLE metas_ahorro (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  nombre         text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 60),
  tipo           text NOT NULL DEFAULT 'otro' CHECK (tipo IN ('emergencia','vivienda','educacion','viaje','vehiculo','otro')),
  monto_objetivo numeric(18,2) NOT NULL CHECK (monto_objetivo > 0),
  fecha_limite   date,
  cuenta_id      uuid NOT NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  FOREIGN KEY (cuenta_id, user_id) REFERENCES cuentas (id, user_id)
);
CREATE INDEX metas_user_ix ON metas_ahorro (user_id);

CREATE TABLE aportes_ahorro (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  meta_id    uuid NOT NULL,
  tipo       text NOT NULL CHECK (tipo IN ('aporte','retiro')),
  monto      numeric(18,2) NOT NULL CHECK (monto > 0),
  fecha      date NOT NULL,
  transferencia_id uuid UNIQUE,
  clave_idempotencia uuid,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, clave_idempotencia),
  FOREIGN KEY (meta_id, user_id) REFERENCES metas_ahorro (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (transferencia_id, user_id) REFERENCES transferencias (id, user_id)
);
CREATE INDEX aportes_meta_ix ON aportes_ahorro (meta_id, fecha);

-- ───────────── Recordatorios ─────────────
CREATE TABLE recordatorios (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  nombre      text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
  tipo        text NOT NULL CHECK (tipo IN ('alquiler','electricidad','agua','telefono','internet','prestamo','tarjeta','suscripcion','otro')),
  monto       numeric(18,2) NOT NULL CHECK (monto > 0),
  fecha_inicio date NOT NULL,
  fecha_fin   date,
  frecuencia  text NOT NULL CHECK (frecuencia IN ('unica','semanal','quincenal','mensual','bimestral','trimestral','anual')),
  dias_aviso  int NOT NULL DEFAULT 3 CHECK (dias_aviso BETWEEN 0 AND 30),
  avisar      boolean NOT NULL DEFAULT true,
  cuenta_id   uuid,
  categoria_id uuid,
  deuda_id    uuid,
  activo      boolean NOT NULL DEFAULT true,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  FOREIGN KEY (cuenta_id, user_id) REFERENCES cuentas (id, user_id),
  FOREIGN KEY (categoria_id, user_id) REFERENCES categorias (id, user_id),
  FOREIGN KEY (deuda_id, user_id) REFERENCES deudas (id, user_id) ON DELETE CASCADE
);
CREATE INDEX recordatorios_user_ix ON recordatorios (user_id);

-- Solo se guarda lo que la persona resolvió; pendiente/vencido se calcula con la fecha de hoy.
CREATE TABLE recordatorio_pagos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  recordatorio_id uuid NOT NULL,
  fecha           date NOT NULL,
  estado          text NOT NULL CHECK (estado IN ('pagado','omitido')),
  monto           numeric(18,2) NOT NULL CHECK (monto > 0),
  resuelto_el     date NOT NULL,
  transaccion_id   uuid,
  transferencia_id uuid,
  pago_deuda_id    uuid,
  UNIQUE (recordatorio_id, fecha),
  CHECK (num_nonnulls(transaccion_id, transferencia_id, pago_deuda_id) <= 1),
  FOREIGN KEY (recordatorio_id, user_id) REFERENCES recordatorios (id, user_id) ON DELETE CASCADE,
  -- si se borra el movimiento, el compromiso vuelve a quedar pendiente
  FOREIGN KEY (transaccion_id, user_id) REFERENCES transacciones (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (transferencia_id, user_id) REFERENCES transferencias (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (pago_deuda_id, user_id) REFERENCES pagos_deudas (id, user_id) ON DELETE CASCADE
);
CREATE INDEX recordatorio_pagos_tx_ix ON recordatorio_pagos (transaccion_id);
CREATE INDEX recordatorio_pagos_tr_ix ON recordatorio_pagos (transferencia_id);
CREATE INDEX recordatorio_pagos_pd_ix ON recordatorio_pagos (pago_deuda_id);

CREATE TABLE notificaciones (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  tipo      text NOT NULL CHECK (tipo IN ('pago_proximo','pago_vencido','presupuesto','meta','suscripcion','sistema')),
  titulo    text NOT NULL,
  mensaje   text NOT NULL,
  enlace    text,
  clave     text NOT NULL,           -- evita avisos repetidos
  leida_en  timestamptz,
  correo_enviado_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, clave)
);
CREATE INDEX notificaciones_user_ix ON notificaciones (user_id, creado_en DESC);

-- ───────────── Asistente ─────────────
CREATE TABLE asistente_mensajes (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  rol       text NOT NULL CHECK (rol IN ('usuario','asistente')),
  contenido text NOT NULL,
  motor     text CHECK (motor IN ('reglas','ia')),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX asistente_mensajes_ix ON asistente_mensajes (user_id, id DESC);
-- El consumo se guarda aparte: borrar la conversación no reinicia los límites.
CREATE TABLE asistente_uso (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id   uuid REFERENCES usuarios ON DELETE SET NULL,
  motor     text NOT NULL,
  tokens_entrada int NOT NULL DEFAULT 0,
  tokens_salida  int NOT NULL DEFAULT 0,
  costo_usd numeric(12,6) NOT NULL DEFAULT 0,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX asistente_uso_ix ON asistente_uso (user_id, creado_en);
CREATE INDEX asistente_uso_fecha_ix ON asistente_uso (creado_en);

-- ───────────── Suscripciones ─────────────
CREATE TABLE suscripciones (
  user_id     uuid PRIMARY KEY REFERENCES usuarios ON DELETE CASCADE,
  plan_codigo text NOT NULL REFERENCES planes,
  estado      text NOT NULL CHECK (estado IN ('incompleta','en_prueba','activa','pago_pendiente','cancelada')),
  proveedor   text NOT NULL,
  cliente_externo_id text,
  suscripcion_externa_id text UNIQUE,
  periodo_fin timestamptz,
  prueba_fin  timestamptz,
  cancelar_al_final boolean NOT NULL DEFAULT false,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pagos_suscripcion (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  factura_externa_id text NOT NULL UNIQUE,
  monto       numeric(18,2) NOT NULL,
  moneda      char(3) NOT NULL,
  estado      text NOT NULL CHECK (estado IN ('pagado','fallido','reembolsado')),
  comprobante_url text,
  pagado_en   timestamptz NOT NULL
);
CREATE INDEX pagos_suscripcion_ix ON pagos_suscripcion (user_id, pagado_en DESC);
CREATE TABLE eventos_webhook (
  id          text PRIMARY KEY,
  proveedor   text NOT NULL,
  tipo        text NOT NULL,
  recibido_en timestamptz NOT NULL DEFAULT now()
);

-- ───────────── Trazabilidad, errores y soporte ─────────────
CREATE TABLE auditoria (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  accion     text NOT NULL,
  entidad    text NOT NULL,
  entidad_id uuid,
  antes      jsonb,
  despues    jsonb,
  en         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_entidad_ix ON auditoria (user_id, entidad_id);
CREATE INDEX auditoria_user_ix ON auditoria (user_id, id DESC);

CREATE TABLE registro_errores (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  referencia text NOT NULL,
  ruta       text NOT NULL,
  mensaje    text NOT NULL,
  pila       text,
  en         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX registro_errores_en_ix ON registro_errores (en);

CREATE TABLE solicitudes_soporte (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  asunto    text NOT NULL CHECK (length(asunto) BETWEEN 3 AND 100),
  mensaje   text NOT NULL CHECK (length(mensaje) BETWEEN 10 AND 2000),
  estado    text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','resuelta')),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX solicitudes_soporte_user_ix ON solicitudes_soporte (user_id);

-- Constancia de eliminación sin datos personales
CREATE TABLE eliminaciones_cuenta (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  en timestamptz NOT NULL DEFAULT now()
);

-- ───────────── Vistas contables ─────────────
-- Una línea por efecto sobre una cuenta. Es la ÚNICA fuente de saldos, panel, presupuestos y reportes.
CREATE VIEW asientos WITH (security_invoker = true) AS
  SELECT 'transaccion'::text AS origen, t.id, t.user_id, t.tipo, t.cuenta_id, NULL::uuid AS contraparte_id,
         CASE t.tipo WHEN 'ingreso' THEN t.monto ELSE -t.monto END AS efecto,
         t.categoria_id, t.fecha, t.descripcion, t.metodo_pago, t.notas, t.creado_en
    FROM transacciones t
  UNION ALL
  SELECT 'transferencia', x.id, x.user_id, 'transferencia', x.cuenta_origen_id, x.cuenta_destino_id, -x.monto,
         NULL, x.fecha, x.descripcion, 'transferencia', x.notas, x.creado_en FROM transferencias x
  UNION ALL
  SELECT 'transferencia', x.id, x.user_id, 'transferencia', x.cuenta_destino_id, x.cuenta_origen_id, x.monto,
         NULL, x.fecha, x.descripcion, 'transferencia', x.notas, x.creado_en FROM transferencias x
  UNION ALL -- capital: reduce la cuenta y la deuda; NO es gasto
  SELECT 'pago_deuda', p.id, p.user_id, 'pago_capital', p.cuenta_id, NULL, -p.capital,
         NULL, p.fecha, 'Pago a ' || d.acreedor || ' (capital)', 'otro', p.notas, p.creado_en
    FROM pagos_deudas p JOIN deudas d ON d.id = p.deuda_id AND d.user_id = p.user_id WHERE p.capital > 0
  UNION ALL -- interés: sí es gasto
  SELECT 'pago_deuda', p.id, p.user_id, 'gasto', p.cuenta_id, NULL, -p.interes,
         p.categoria_interes_id, p.fecha, 'Pago a ' || d.acreedor || ' (interés)', 'otro', p.notas, p.creado_en
    FROM pagos_deudas p JOIN deudas d ON d.id = p.deuda_id AND d.user_id = p.user_id WHERE p.interes > 0
  UNION ALL -- préstamo recibido: entra dinero, pero NO es ingreso
  SELECT 'desembolso', d.id, d.user_id, 'desembolso', d.cuenta_desembolso_id, NULL, d.saldo_registro,
         NULL, d.fecha_inicio, 'Préstamo recibido de ' || d.acreedor, 'otro', NULL, d.creado_en
    FROM deudas d WHERE d.cuenta_desembolso_id IS NOT NULL;

CREATE VIEW saldos_metas WITH (security_invoker = true) AS
  SELECT m.id AS meta_id, m.user_id, m.cuenta_id,
         coalesce(sum(CASE a.tipo WHEN 'aporte' THEN a.monto ELSE -a.monto END), 0)::numeric(18,2) AS acumulado
    FROM metas_ahorro m LEFT JOIN aportes_ahorro a ON a.meta_id = m.id
   GROUP BY m.id;

CREATE VIEW saldos_cuentas WITH (security_invoker = true) AS
  SELECT c.id AS cuenta_id, c.user_id,
         (c.saldo_inicial + coalesce((SELECT sum(a.efecto) FROM asientos a WHERE a.cuenta_id = c.id AND a.user_id = c.user_id), 0))::numeric(18,2) AS saldo,
         coalesce((SELECT sum(s.acumulado) FROM saldos_metas s WHERE s.cuenta_id = c.id), 0)::numeric(18,2) AS apartado
    FROM cuentas c;

CREATE VIEW saldos_deudas WITH (security_invoker = true) AS
  SELECT d.id AS deuda_id, d.user_id,
         (d.saldo_registro - coalesce(sum(p.capital), 0))::numeric(18,2) AS pendiente,
         coalesce(sum(p.interes), 0)::numeric(18,2) AS interes_pagado,
         coalesce(sum(p.monto), 0)::numeric(18,2) AS total_pagado
    FROM deudas d LEFT JOIN pagos_deudas p ON p.deuda_id = d.id GROUP BY d.id;

-- ───────────── Auditoría automática ─────────────
CREATE FUNCTION auditar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_user uuid; v_antes jsonb; v_despues jsonb;
BEGIN
  IF current_setting('app.borrando_cuenta', true) = '1' THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' THEN v_antes := to_jsonb(OLD); v_user := OLD.user_id; v_id := OLD.id; END IF;
  IF TG_OP <> 'DELETE' THEN v_despues := to_jsonb(NEW); v_user := NEW.user_id; v_id := NEW.id; END IF;
  IF v_antes IS NOT DISTINCT FROM v_despues THEN RETURN NULL; END IF;
  INSERT INTO auditoria (user_id, accion, entidad, entidad_id, antes, despues)
  VALUES (v_user, CASE TG_OP WHEN 'INSERT' THEN 'crear' WHEN 'UPDATE' THEN 'editar' ELSE 'eliminar' END,
          TG_TABLE_NAME, v_id, v_antes, v_despues);
  RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['cuentas','categorias','transacciones','transferencias','presupuestos','deudas','pagos_deudas','metas_ahorro','aportes_ahorro','recordatorios','recordatorio_pagos'] LOOP
    EXECUTE format('CREATE TRIGGER auditar_%1$s AFTER INSERT OR UPDATE OR DELETE ON %1$I FOR EACH ROW EXECUTE FUNCTION auditar()', t);
  END LOOP;
END $$;

-- ───────────── Reglas de acceso ─────────────
-- mdc_app: peticiones de usuarios (siempre filtradas por RLS).
-- mdc_sistema: autenticación, webhooks, tareas programadas y administración.
GRANT USAGE ON SCHEMA public TO mdc_app, mdc_sistema;
GRANT SELECT ON monedas, planes TO mdc_app;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['perfiles','consentimientos','cuentas','categorias','transacciones','transferencias','presupuestos','presupuesto_categorias','deudas','pagos_deudas','metas_ahorro','aportes_ahorro','recordatorios','recordatorio_pagos','notificaciones','asistente_mensajes','asistente_uso','suscripciones','pagos_suscripcion','auditoria','solicitudes_soporte','sesiones','tokens_correo'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY propietario ON %I TO mdc_app USING (user_id = app_usuario()) WITH CHECK (user_id = app_usuario())', t);
    EXECUTE format('CREATE POLICY sistema ON %I TO mdc_sistema USING (true) WITH CHECK (true)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['cuentas','categorias','transacciones','transferencias','presupuestos','presupuesto_categorias','deudas','pagos_deudas','metas_ahorro','aportes_ahorro','recordatorios','recordatorio_pagos','notificaciones'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO mdc_app', t);
  END LOOP;
END $$;
ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY propietario ON usuarios FOR SELECT TO mdc_app USING (id = app_usuario());
CREATE POLICY sistema ON usuarios TO mdc_sistema USING (true) WITH CHECK (true);
-- Tablas internas: con RLS y sin política para mdc_app, quedan inaccesibles aunque alguien otorgue permisos por error.
ALTER TABLE eventos_webhook ENABLE ROW LEVEL SECURITY;
ALTER TABLE registro_errores ENABLE ROW LEVEL SECURITY;
ALTER TABLE eliminaciones_cuenta ENABLE ROW LEVEL SECURITY;
CREATE POLICY sistema ON eventos_webhook TO mdc_sistema USING (true) WITH CHECK (true);
CREATE POLICY sistema ON registro_errores TO mdc_sistema USING (true) WITH CHECK (true);
CREATE POLICY sistema ON eliminaciones_cuenta TO mdc_sistema USING (true) WITH CHECK (true);

GRANT SELECT (id, correo, rol, correo_verificado_en, es_demo, creado_en) ON usuarios TO mdc_app; -- nunca el hash
GRANT SELECT, UPDATE ON perfiles TO mdc_app;
GRANT SELECT, INSERT ON consentimientos, solicitudes_soporte TO mdc_app;
GRANT SELECT, INSERT, DELETE ON asistente_mensajes TO mdc_app;
-- Solo lectura: la persona no puede alterar su plan, sus pagos, su consumo ni su historial.
GRANT SELECT ON suscripciones, pagos_suscripcion, auditoria, asistente_uso TO mdc_app;
GRANT SELECT ON asientos, saldos_metas, saldos_cuentas, saldos_deudas TO mdc_app, mdc_sistema;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mdc_sistema;
REVOKE UPDATE, DELETE ON auditoria FROM mdc_sistema;
REVOKE ALL ON FUNCTION auditar() FROM PUBLIC;
