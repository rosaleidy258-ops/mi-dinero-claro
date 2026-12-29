# Despliegue y publicación

## Servicios por contratar

| Servicio | ¿Obligatorio? | Para qué | Qué configurar |
|---|---|---|---|
| Servidor con Docker (2 GB de RAM o más) | Sí | Aplicación y base de datos | `docker-compose.yml` |
| Dominio | Sí | Dirección pública y HTTPS | `DOMINIO` |
| Almacenamiento externo para copias | Sí | No perder datos si falla el servidor | Destino de `scripts/respaldo.sh` |
| Correo SMTP transaccional | Sí, para abrir al público | Recuperar contraseña, verificar correo, avisos | `SMTP_URL`, `CORREO_REMITENTE` |
| Proveedor de pagos | Para cobrar | Suscripciones | Ver «Pagos» |
| Cuenta de la API de Claude | Para la IA | Asistente en planes de pago | `ANTHROPIC_API_KEY` |

**Pagos: decisión pendiente.** Lo integrado es Stripe. Hasta donde sé, Stripe no abre cuentas de comercio a empresas dominicanas y haría falta una entidad en un país admitido; confírmalo en stripe.com/global. La alternativa local es una pasarela como AZUL o CardNET. AZUL documenta tokenización y cobros recurrentes por webservice (DataVault), pero **esa integración no está hecha**: hay que implementar la interfaz `Proveedor` con sus credenciales de pruebas y programar los cobros mensuales, porque esa parte hoy la hace Stripe.

**IA.** Usa `claude-opus-5-6`, que exige retención de datos de 30 días en Anthropic; menciónalo en la política de privacidad. Si el modelo rechaza una consulta por seguridad, la API la reintenta con otro modelo de Anthropic (opción *fallbacks*, activada). Puedes elegir uno más económico con `IA_MODELO` y ajustar sus precios en `IA_USD_ENTRADA_MTOK` e `IA_USD_SALIDA_MTOK`.

## Publicar en un servidor

1. Apunta el dominio a la IP del servidor y abre los puertos 80 y 443.
2. Copia el proyecto y crea `.env.produccion`. Genera cada clave con `openssl rand -hex 24`; usa solo letras y números, porque van dentro de una dirección.

```
DOMINIO=tudominio.do
CLAVE_BD_DUENO=…
CLAVE_BD_APP=…
CLAVE_BD_SISTEMA=…
CORREO_SOPORTE=soporte@tudominio.do
SMTP_URL=smtps://usuario:clave@servidor:465
CORREO_REMITENTE=Mi Dinero Claro <avisos@tudominio.do>
```

3. Arranca. Se crea la base, se aplican las migraciones y se obtiene el certificado HTTPS:

```bash
docker compose --env-file .env.produccion up -d --build
```

4. Comprueba que responde `{"ok":true}`:

```bash
curl https://tudominio.do/api/salud
```

5. Regístrate en la web y hazte administrador:

```bash
docker compose --env-file .env.produccion exec app node server/hacer-admin.ts tu-correo@ejemplo.com
```

Para actualizar, repite el paso 3 con el código nuevo. Haz una copia antes.

**Base administrada** (Supabase, Neon, RDS): usa PostgreSQL 15 o superior, `BD_SSL=true` y conexión directa o un *pooler* en modo sesión o transacción. Ejecuta `npm run migrar` con el usuario dueño. Solo se ha probado con PostgreSQL 16 propio. En Supabase, desactiva la API de datos para el esquema `public`: la app no la usa.

## Stripe

1. Pon `STRIPE_SECRET_KEY` de **modo de prueba**.
2. Crea un webhook a `https://tudominio.do/api/webhooks/stripe` con `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` e `invoice.payment_failed`, y copia su secreto en `STRIPE_WEBHOOK_SECRET`.
3. Activa el portal del cliente en el panel de Stripe.
4. Prueba alta, pago rechazado, renovación y cancelación con tarjetas de prueba antes de usar claves reales.

Los precios y los días de prueba se cambian en Administración. Un precio nuevo solo afecta a suscripciones nuevas.

## Copias de seguridad

Programa una diaria y envíala fuera del servidor. Guarda `CLAVE_RESPALDO` en otro lugar: sin ella la copia no se puede abrir. El script necesita `pg_dump`, `openssl` y acceso a la base; con el compose, publica el puerto solo en local (`127.0.0.1:5432:5432`).

```bash
DATABASE_URL_DUENO=postgres://… CLAVE_RESPALDO=… scripts/respaldo.sh /ruta/copias
```

Para restaurar en un servidor nuevo, crea una base vacía y los dos usuarios (`CREATE ROLE mdc_app LOGIN; CREATE ROLE mdc_sistema LOGIN;`), restaura y ejecuta `npm run migrar` para fijar sus contraseñas:

```bash
DATABASE_URL_DESTINO=postgres://… CLAVE_RESPALDO=… scripts/restaurar.sh archivo.dump.enc
```

Ensaya una restauración cada mes.

## Antes de abrir al público

- [ ] Textos legales completos y revisados ([lista](SEGURIDAD-Y-LEGAL.md))
- [ ] Correo real: probar recuperación de contraseña de principio a fin (configura SPF, DKIM y DMARC)
- [ ] Copia diaria programada y una restauración ensayada
- [ ] Monitor externo sobre `/api/salud`
- [ ] Proveedor de pagos decidido y probado, o lanzar solo con el plan gratuito
- [ ] Piloto con un grupo pequeño

## Teléfonos

Desde el navegador se puede agregar a la pantalla de inicio. Publicar en App Store o Google Play exige un proyecto aparte que la empaquete, cuentas de desarrollador y revisar sus reglas de pago dentro de la app.
