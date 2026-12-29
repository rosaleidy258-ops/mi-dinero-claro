# Mi Dinero Claro

**Tu dinero, tus decisiones, tu tranquilidad.** Organiza. Ahorra. Avanza.

Aplicación web de finanzas personales para República Dominicana: cuentas, movimientos, presupuestos por mes y quincena, deudas, metas, calendario de pagos, reportes y un asistente. En español, con traducción al inglés, y en RD$ por defecto.

No conecta bancos, no recibe depósitos y no mueve dinero: todo es un registro de la persona.

## Probarla sin instalar nada

[![Abrir en GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/rosaleidy258-ops/mi-dinero-claro?quickstart=1)

1. Pulsa el botón, inicia sesión en GitHub y crea el codespace. La primera vez tarda varios minutos.
2. Cuando esté lista, la app se abre en una pestaña nueva. Si el navegador la bloquea, usa la dirección que aparece en la terminal, o la pestaña **Puertos** → «Mi Dinero Claro» → icono del globo.

Solo tú puedes abrir esa dirección mientras el puerto siga en privado. Es para probar: usa datos ficticios. El codespace se apaga por inactividad; al reabrirlo conserva los datos, y al borrarlo se pierden. Consume la cuota de Codespaces de tu cuenta, así que detenlo o bórralo en https://github.com/codespaces cuando termines.

## Instalar en tu computadora

Necesitas Node 22.18 o superior y PostgreSQL 15 o superior (se probó con Node 22.24 y PostgreSQL 16).

```bash
npm ci
```

```bash
cp .env.example .env
```

Cambia en `.env` las dos contraseñas de ejemplo. Si no tienes una base de datos en marcha y usas Linux con PostgreSQL instalado, este comando crea una local en el puerto 5433:

```bash
npm run bd
```

Si ya tienes PostgreSQL, crea una base vacía y pon su dirección en las tres variables `DATABASE_URL_…`. Después:

```bash
npm run migrar
```

```bash
npm run dev
```

Abre http://localhost:5173. «Explorar con datos de ejemplo» crea una cuenta de demostración marcada como ficticia, que se borra a las 24 horas. Sin SMTP configurado, los correos de desarrollo se guardan como archivos en `.correos/`.

Para ver el panel de administración (precios, soporte, errores), regístrate y luego ejecuta:

```bash
npm run admin -- tu-correo@ejemplo.com
```

## Comprobar que todo funciona

| Comando | Qué revisa |
|---|---|
| `npm run tipos` | Tipos de TypeScript |
| `npm test` | Cálculos, contabilidad, aislamiento entre usuarios, webhooks, permisos y traducciones. Usa una base temporal que se borra sola |
| `npm run test:e2e` | Recorrido en Chromium con la app en marcha (`npm run build` y `npm start`): 37 pantallas en móvil y escritorio, con control automático de accesibilidad (WCAG A y AA). Antes: `npm i -D playwright` y `npx playwright install chromium` |

## Documentación

- [Arquitectura, modelo de datos, navegación y reglas contables](docs/ARQUITECTURA.md)
- [Seguridad, privacidad y pendientes legales](docs/SEGURIDAD-Y-LEGAL.md)
- [Despliegue, servicios por contratar y publicación](docs/DESPLIEGUE.md)
- Diseño: `docs/pantallas/` y prototipo navegable en `docs/prototipo.html` (ábrelo en el navegador)

## Límites de esta versión

- **Pagos:** la integración con Stripe está escrita y probada con webhooks firmados simulados, pero nunca se ha conectado a una cuenta real. Sin claves, los botones de compra están desactivados.
- **Correo y asistente con IA:** igual, sin probar contra un servicio real. Sin clave de IA funciona el asistente básico, que solo calcula.
- **Una moneda por persona.** Se elige al empezar entre DOP, USD, EUR, MXN y COP. No hay conversión entre monedas.
- **Avisos** dentro de la app y por correo. No hay notificaciones push.
- **Requiere conexión.** Se puede agregar a la pantalla de inicio, pero no funciona sin internet.
- En inglés, los mensajes que genera el servidor (errores, avisos y asistente) siguen en español.
