import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { VERSION_LEGAL } from '../../../shared/esquemas.ts';
import { fechaCorta } from '../../../shared/fechas.ts';
import { Logo } from '../componentes/iconos.tsx';

// Los documentos legales rigen en español. Los campos entre corchetes se completan antes de publicar.
function Documento({ titulo, children }: { titulo: string; children: ReactNode }) {
  useEffect(() => { document.title = `${titulo} · Mi Dinero Claro`; }, [titulo]);
  return <main className="legal" lang="es-DO"><Link to="/" className="marca oscura"><Logo tam={40} /><span>Mi Dinero Claro</span></Link><h1>{titulo}</h1><p className="suave">Versión del {fechaCorta(VERSION_LEGAL)}</p><p className="nota"><strong>Borrador pendiente de revisión legal.</strong> Los datos entre corchetes deben completarse, y un abogado dominicano debe revisar este texto antes del lanzamiento.</p>{children}</main>;
}
export function Privacidad() {
  return <Documento titulo="Política de privacidad">
    <h2>Quién responde por tus datos</h2><p>[RAZÓN SOCIAL], RNC [NÚMERO], con domicilio en [DIRECCIÓN], República Dominicana. Contacto de privacidad: [CORREO]. Tratamos tus datos conforme a la Ley núm. 172-13 sobre protección de datos personales.</p>
    <h2>Qué guardamos</h2><ul><li><strong>Cuenta:</strong> nombre, correo y contraseña cifrada de forma irreversible.</li><li><strong>Lo que registras:</strong> cuentas, movimientos, presupuestos, deudas, metas, recordatorios y mensajes al asistente.</li><li><strong>Técnicos:</strong> inicio de sesión, tipo de dispositivo y errores, para seguridad y soporte.</li><li><strong>Suscripción:</strong> plan, estado y comprobantes. La tarjeta la procesa el proveedor de pagos; no la vemos ni la guardamos.</li></ul>
    <h2>Lo que nunca pedimos</h2><p>Claves bancarias, números completos de cuenta o tarjeta, códigos de verificación ni acceso a tu banca en línea.</p>
    <h2>Para qué los usamos</h2><p>Para prestarte el servicio, mantenerlo seguro, enviarte los avisos que actives y cumplir obligaciones legales. No vendemos tus datos ni los usamos para publicidad de terceros.</p>
    <h2>Con quién se comparten</h2><ul><li>[PROVEEDOR DE ALOJAMIENTO], [PAÍS]: servidores y base de datos.</li><li>[PROVEEDOR DE CORREO], [PAÍS]: envío de mensajes.</li><li>[PROVEEDOR DE PAGOS], [PAÍS]: cobro de suscripciones, solo si contratas un plan.</li><li>Anthropic, Estados Unidos: respuestas del asistente con IA, solo si lo autorizas de forma expresa. Se envía un resumen financiero sin tu nombre, correo ni notas.</li></ul><p>Algunos proveedores están fuera de República Dominicana. Al autorizar esta política aceptas esa transferencia para los fines descritos.</p>
    <h2>Tus derechos</h2><p>Puedes acceder a tus datos, corregirlos, actualizarlos, oponerte a su uso y pedir que se eliminen. En la app: Perfil → «Descargar mis datos» y «Eliminar cuenta». También puedes escribir a [CORREO]; respondemos en los plazos que fija la ley. Retirar el consentimiento de la IA no afecta el resto del servicio.</p>
    <h2>Cuánto tiempo los conservamos</h2><p>Mientras tengas cuenta. Al eliminarla, tus datos se borran de inmediato de la base activa y desaparecen de las copias de seguridad en un máximo de [30] días. Los comprobantes fiscales de suscripciones pueden conservarse por el plazo que exija la ley tributaria. Las cuentas de demostración se borran a las 24 horas.</p>
    <h2>Cookies</h2><p>Usamos una sola cookie, necesaria para mantener tu sesión. No usamos cookies de publicidad ni de rastreo.</p>
    <h2>Seguridad</h2><p>Conexión cifrada, contraseñas con Argon2id, aislamiento de datos por usuario en la base de datos y registro de cambios. Si ocurriera un incidente que te afecte, te lo informaremos.</p>
    <h2>Menores de edad</h2><p>El servicio está dirigido a personas mayores de 18 años.</p><h2>Cambios</h2><p>Avisaremos dentro de la app antes de aplicar cambios importantes.</p></Documento>;
}
export function Terminos() {
  return <Documento titulo="Términos de uso">
    <h2>Qué es Mi Dinero Claro</h2><p>Una herramienta para registrar y entender tus finanzas personales, ofrecida por [RAZÓN SOCIAL], RNC [NÚMERO].</p>
    <h2>Qué no es</h2><p>No es una entidad de intermediación financiera. No recibe depósitos, no otorga préstamos, no custodia fondos y no ejecuta transferencias bancarias. Las «transferencias», «pagos» y «aportes» son anotaciones tuyas: no mueven dinero real.</p>
    <h2>Información educativa</h2><p>Las proyecciones, sugerencias y respuestas del asistente se calculan con lo que registras y con supuestos que mostramos. Son educativas, pueden equivocarse y no constituyen asesoría financiera, legal ni fiscal. Las decisiones son tuyas.</p>
    <h2>Tu cuenta</h2><p>Debes ser mayor de 18 años, dar información veraz y cuidar tu contraseña. Eres responsable de la exactitud de lo que registras.</p>
    <h2>Uso permitido</h2><p>No intentes acceder a datos de otras personas, interrumpir el servicio ni usarlo para actividades ilícitas.</p>
    <h2>Planes y pagos</h2><p>El plan gratuito no vence. Los planes de pago se cobran por mes adelantado, se renuevan automáticamente y puedes cancelarlos en cualquier momento; conservas el acceso hasta el final del período pagado. Precios en pesos dominicanos, [ITBIS INCLUIDO / NO INCLUIDO]. Los cambios de precio se avisan antes de la renovación. Reembolsos: [POLÍTICA DE REEMBOLSO CONFORME A LA LEY 358-05].</p>
    <h2>Disponibilidad y responsabilidad</h2><p>Trabajamos para que el servicio esté disponible, sin garantizar que no tenga interrupciones. Nada en estos términos limita los derechos que la ley te reconoce como consumidor.</p>
    <h2>Terminación</h2><p>Puedes eliminar tu cuenta cuando quieras. Podemos suspender cuentas que incumplan estos términos, con aviso cuando sea posible.</p>
    <h2>Ley aplicable</h2><p>Leyes de la República Dominicana. [TRIBUNALES O MECANISMO DE SOLUCIÓN DE CONFLICTOS].</p></Documento>;
}
