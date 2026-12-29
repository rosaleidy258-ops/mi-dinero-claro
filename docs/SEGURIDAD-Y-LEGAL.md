# Seguridad, privacidad y pendientes legales

## Qué está implementado

| Riesgo | Protección |
|---|---|
| Ver datos de otra persona | Seguridad por fila (RLS) en la base, con un rol que solo ve al usuario de la sesión, y claves foráneas que incluyen al dueño. Probado con intentos cruzados |
| Robo de contraseñas | Argon2id, mínimo 10 caracteres, bloqueo de 15 minutos tras 8 fallos, mismo mensaje exista o no el correo |
| Robo de sesión | Cookie `HttpOnly`, `Secure` y `SameSite=Lax`; en la base solo se guarda la huella del token. Cambiar la contraseña cierra las demás sesiones |
| Peticiones desde otro sitio | Cabecera propia obligatoria y verificación de origen en toda escritura |
| Código inyectado | Consultas parametrizadas, política de contenido (CSP) sin scripts externos; la respuesta de la IA nunca se inserta como HTML |
| Fórmulas maliciosas en CSV y Excel | Los textos exportados se neutralizan |
| Abuso | Límite de peticiones por persona, y por IP en acceso y registro |
| Pagos falsos | Webhook con firma verificada, sin repetición, y consulta del estado real al proveedor. Volver de la página de pago no activa ningún plan |
| Filtración por registros | Cookies fuera de los logs; el registro de errores no guarda direcciones con búsquedas |
| Pérdida de datos | Copias cifradas con `scripts/respaldo.sh`; la restauración se probó |

La aplicación no pide ni guarda credenciales bancarias ni tarjetas.

**No incluido:** verificación en dos pasos, auditoría externa ni prueba de penetración. Recomiendo contratar la segunda y la tercera antes de abrir al público.

## Ley 172-13

El diseño cubre estos puntos. No equivale a una certificación de cumplimiento.

- Consentimiento separado para términos, privacidad e IA, con versión y fecha, y retiro del de IA desde Ajustes.
- Acceso y portabilidad: Perfil → «Descargar mis datos».
- Rectificación: todo es editable. Eliminación: Perfil → «Eliminar cuenta», inmediata en la base activa.
- Las copias de seguridad se borran a los 30 días. Si restauras una, vuelve a eliminar las cuentas que se borraron después de esa copia: el log del servidor las registra como «cuenta eliminada», con un identificador y sin datos personales. Conserva ese log al menos 30 días.

## Antes de lanzar, con un abogado dominicano

1. Completar los campos entre corchetes en `web/src/paginas/legal.tsx` y quitar el aviso de borrador.
2. Confirmar los plazos legales de respuesta a solicitudes, y las condiciones para enviar datos fuera del país (alojamiento, pagos, correo e IA).
3. Revisar el estado de la reforma de la Ley 172-13. En 2026 había al menos un proyecto en discusión en el Congreso.
4. Confirmar que el servicio no requiere autorización de la Superintendencia de Bancos ni de otro regulador, dado que no capta, presta ni mueve fondos.
5. ITBIS y comprobantes fiscales electrónicos (DGII) para las suscripciones. **La app no emite comprobantes fiscales**, solo enlaza el recibo del proveedor de pagos.
6. Reembolsos y renovación automática según la Ley 358-05 de protección al consumidor.
7. Registrar la marca en ONAPI.
