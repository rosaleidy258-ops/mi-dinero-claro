/**
 * Recorrido en navegador contra un servidor en marcha.
 *   npm run test:e2e                     prueba http://localhost:3000
 *   CAPTURAS=.capturas npm run test:e2e   además guarda capturas y el mapa de enlaces del prototipo
 */
import { AxeBuilder } from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const URL_ = process.env.URL_APP ?? 'http://localhost:3000', DIR = process.env.CAPTURAS;
const fallos = [], ok = (c, m) => { if (!c) { fallos.push(m); console.log('  ✗', m); } };
const nav = await chromium.launch();
const vigilar = (p, donde) => { p.on('pageerror', (e) => ok(false, `${donde}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/status of 409/.test(m.text())) ok(false, `${donde} consola: ${m.text()}`); }); };
const asentar = async (p) => { await p.waitForLoadState('networkidle'); await p.waitForFunction(() => !document.querySelector('.esqueletos')); await p.evaluate(() => document.fonts.ready); };

async function usuarioReal() {
  const cx = await nav.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-DO', acceptDownloads: true }), p = await cx.newPage();
  vigilar(p, 'recorrido'); p.setDefaultTimeout(8000);
  const saldo = async (n) => (await p.locator('.cuenta', { hasText: n }).locator('.cuenta-saldo').innerText()).trim();
  const ir = async (r) => { await p.goto(URL_ + r); await asentar(p); };
  const igual = (a, b, m) => ok(a.replace(/\s/g, ' ') === b, `${m}: se esperaba ${b} y salió ${a}`);
  const hoja = p.locator('dialog[open]');
  try {
    await ir('/');
    await p.getByRole('link', { name: 'Crear mi cuenta gratis' }).click();
    await p.getByLabel('Nombre').fill('Rosa Prueba');
    const correo = `e2e-${Date.now()}@ejemplo.com`;
    await p.getByLabel('Correo electrónico').fill(correo);
    await p.getByLabel('Contraseña').fill('una-clave-larga-1');
    await p.getByRole('checkbox').first().check(); await p.getByRole('checkbox').nth(1).check();
    await p.getByRole('button', { name: 'Crear cuenta' }).click();
    await p.getByLabel(/Cuánto recibes/).fill('25,000');
    await p.getByRole('button', { name: 'Continuar' }).click();
    await p.getByLabel('Saldo en el banco').fill('10,000.50'); await p.getByLabel('Efectivo que tienes').fill('1500');
    await p.getByRole('button', { name: 'Empezar' }).click();
    await p.waitForURL('**/panel'); await asentar(p);
    igual(await p.locator('.heroe-monto').innerText(), 'RD$11,500.50', 'disponible inicial');

    await ir('/nuevo/gasto');
    await p.getByLabel('Importe').fill('350.25'); await p.getByLabel('Descripción').fill('Compra en el colmado'); await p.getByLabel('Cuenta', { exact: true }).selectOption({ index: 1 });
    await p.getByLabel('Categoría').selectOption({ label: 'Supermercado' });
    await p.getByRole('button', { name: 'Guardar gasto' }).click(); await p.waitForURL('**/panel');
    await ir('/nuevo/ingreso');
    await p.getByLabel('Importe').fill('5000'); await p.getByLabel('Descripción').fill('Trabajo extra'); await p.getByLabel('Categoría').selectOption({ label: 'Negocio propio' });
    await p.getByRole('button', { name: 'Guardar ingreso' }).click(); await p.waitForURL('**/panel');
    await ir('/nuevo/transferencia');
    await p.getByLabel('Importe').fill('2000'); await p.getByLabel('Hacia la cuenta').selectOption({ index: 1 });
    await p.getByRole('button', { name: 'Guardar transferencia' }).click(); await p.waitForURL('**/panel');
    await ir('/cuentas');
    igual(await saldo('Cuenta de banco'), 'RD$12,650.25', 'saldo del banco'); igual(await saldo('Efectivo'), 'RD$3,500.00', 'saldo en efectivo');
    await ir('/panel');
    const cifras = (await p.locator('.cifras').innerText()).replace(/\s+/g, ' ');
    ok(cifras.includes('RD$5,000.00') && cifras.includes('RD$350.25'), `la transferencia no cuenta como ingreso ni gasto (${cifras})`);

    // Duplicado: el servidor avisa y la persona decide.
    await ir('/nuevo/gasto');
    await p.getByLabel('Importe').fill('350.25'); await p.getByLabel('Descripción').fill('Compra en el colmado'); await p.getByLabel('Cuenta', { exact: true }).selectOption({ index: 1 }); await p.getByLabel('Categoría').selectOption({ label: 'Supermercado' });
    await p.getByRole('button', { name: 'Guardar gasto' }).click();
    await hoja.getByText('Revisa antes de guardar').waitFor(); await hoja.getByRole('button', { name: 'Cancelar' }).click();

    // Editar y eliminar.
    await ir('/movimientos?q=colmado'); ok(await p.locator('.linea').count() === 1, 'la búsqueda encuentra un solo gasto');
    await p.locator('.linea').first().click(); await p.getByLabel('Importe').fill('400'); await p.getByRole('button', { name: 'Guardar cambios' }).click(); await p.waitForURL('**/movimientos');
    await ir('/cuentas'); igual(await saldo('Cuenta de banco'), 'RD$12,600.50', 'saldo tras editar');
    await ir('/movimientos?q=colmado'); await p.locator('.linea').first().click(); await p.locator('.historial').getByText(/Editado/).waitFor();
    await p.getByRole('button', { name: 'Eliminar movimiento' }).click(); await hoja.getByRole('button', { name: 'Eliminar' }).click(); await p.waitForURL('**/movimientos');
    await ir('/cuentas'); igual(await saldo('Cuenta de banco'), 'RD$13,000.50', 'saldo tras eliminar');

    // Presupuesto.
    await ir('/presupuestos?p=quincenal'); await p.getByRole('button', { name: 'Crear presupuesto' }).click();
    await hoja.getByLabel(/en total/).fill('8000'); await hoja.getByLabel('Transporte').fill('1000'); await hoja.getByRole('button', { name: 'Guardar presupuesto' }).click(); await p.locator('.limites').getByText('Transporte').waitFor();

    // Recordatorio → pago → gasto.
    await ir('/calendario'); await p.getByRole('button', { name: 'Agregar pago' }).click();
    await hoja.getByLabel('Tipo de pago').selectOption('electricidad'); await hoja.getByLabel('Importe').fill('1200'); await hoja.getByRole('button', { name: 'Guardar recordatorio' }).click();
    await p.getByRole('button', { name: 'Pagar Electricidad' }).click(); await hoja.getByLabel('Categoría').selectOption({ label: 'Electricidad y agua' }); await hoja.getByRole('button', { name: 'Registrar pago' }).click();
    await p.locator('.etiqueta.pagado').waitFor();

    // Deuda con interés: solo el interés es gasto.
    await ir('/deudas'); await p.getByRole('button', { name: 'Agregar deuda' }).click();
    await hoja.getByLabel('¿A quién le debes?').fill('Cooperativa'); await hoja.getByLabel('Monto original').fill('10000'); await hoja.getByLabel(/Tasa de interés/).fill('24'); await hoja.getByLabel(/Cuota mensual/).fill('1000');
    await hoja.getByRole('button', { name: 'Guardar deuda' }).click(); await p.getByRole('heading', { name: 'Cooperativa' }).click();
    await p.getByRole('button', { name: 'Registrar pago' }).click(); await hoja.getByLabel('De ese pago, interés').fill('200'); await hoja.getByText(/RD\$800.00 bajan tu deuda/).waitFor(); await hoja.getByRole('button', { name: 'Guardar pago' }).click();
    await p.locator('.lista small', { hasText: 'RD$800.00' }).waitFor(); igual(await p.locator('.cifra-media').innerText(), 'RD$9,200.00', 'capital pendiente');

    // Meta: aportar aparta, no gasta.
    await ir('/metas'); await p.getByRole('button', { name: 'Crear mi primera meta' }).click();
    await hoja.getByLabel('¿Cuánto necesitas?').fill('20000'); await hoja.getByRole('button', { name: 'Guardar meta' }).click(); await p.getByRole('heading', { name: 'Fondo de emergencia' }).click();
    await p.getByRole('button', { name: 'Aportar' }).click(); await hoja.getByLabel('Importe').fill('3000'); await hoja.getByRole('button', { name: 'Guardar aporte' }).click(); await p.locator('.linea-monto', { hasText: '3,000.00' }).waitFor();
    await ir('/panel');
    // 13,000.50 − 1,200 − 1,000 = 10,800.50 en el banco; 3,500 en efectivo; 3,000 apartados.
    igual(await p.locator('.heroe-monto').innerText(), 'RD$11,300.50', 'disponible final'); ok((await p.locator('.heroe-datos').innerText()).includes('RD$14,300.50'), 'saldo total final');

    // Reportes iguales a los movimientos, y archivo real.
    await ir('/reportes'); const rep = (await p.locator('.cifras').innerText()).replace(/\s+/g, ' '); ok(rep.includes('RD$1,400.00') && rep.includes('RD$800.00'), `reporte: gastos 1,400 y capital 800 (${rep})`);
    const [des] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'CSV' }).click()]); ok(/\.csv$/.test(des.suggestedFilename()), 'descarga CSV');
    ok(await p.getByRole('button', { name: 'Excel' }).isDisabled(), 'Excel bloqueado en el plan gratuito');
    await ir('/asistente'); await p.getByRole('button', { name: '¿Cómo van mis deudas?' }).click(); await p.locator('.burbuja.asistente', { hasText: '9,200.00' }).waitFor();
    await ir('/planes'); ok(await p.getByRole('button', { name: /Elegir|Probar/ }).first().isDisabled(), 'sin proveedor configurado no se puede «pagar»');

    // Idioma.
    await ir('/ajustes'); await p.getByLabel('Idioma').selectOption('en'); await p.getByRole('button', { name: 'Guardar cambios' }).click(); await p.getByRole('heading', { name: 'Settings' }).waitFor(); await p.getByLabel('Language').selectOption('es'); await p.getByRole('button', { name: 'Save changes' }).click(); await p.getByRole('heading', { name: 'Ajustes' }).waitFor();

    // Salir, entrar y borrar la cuenta.
    await ir('/mas'); await p.getByRole('button', { name: 'Cerrar sesión' }).click(); await p.getByRole('heading', { name: /Tu dinero/ }).waitFor(); await ir('/panel'); ok(p.url().endsWith('/entrar'), 'sin sesión no se ve el panel');
    await p.getByLabel('Correo electrónico').fill(correo); await p.getByLabel('Contraseña').fill('una-clave-larga-1'); await p.getByRole('button', { name: 'Entrar' }).click(); await p.waitForURL('**/panel');
    await ir('/perfil'); await p.getByLabel('Tu contraseña').fill('una-clave-larga-1'); await p.getByLabel(/Escribe ELIMINAR/).fill('ELIMINAR'); await p.getByRole('button', { name: 'Eliminar mi cuenta' }).click(); await hoja.getByRole('button', { name: 'Eliminar mi cuenta' }).click(); await p.getByRole('heading', { name: /Tu dinero/ }).waitFor();
    console.log('✓ recorrido completo de una persona nueva');
  } catch (e) { ok(false, `recorrido en ${p.url()}: ${e.message.slice(0, 700)}`); if (DIR ?? process.env.DEPURAR) await p.screenshot({ path: `${process.env.DEPURAR ?? DIR}/fallo.png` }); }
  await cx.close();
}

const LEER = () => { const raiz = document.querySelector('dialog[open]') ?? document; return [...raiz.querySelectorAll('a[href^="/"], button')].map((a) => { const r = a.getBoundingClientRect(); return { ...(a.href ? { a: a.getAttribute('href').split('?')[0] } : { b: a.getAttribute('aria-label') ?? a.innerText.trim() }), x: r.x, y: r.y, w: r.width, h: r.height, fijo: !!a.closest('.inferior, .lateral') }; }).filter((r) => r.w > 0 && r.h > 0); };
const mapa = {};
async function pantallas(nombre, opciones) {
  const cx = await nav.newContext({ locale: 'es-DO', reducedMotion: 'reduce', ...opciones }), p = await cx.newPage(); vigilar(p, nombre); p.setDefaultTimeout(8000);
  const ver = async (id, ruta, antes) => {
    try {
      if (ruta) await p.goto(URL_ + ruta); await asentar(p); if (antes) { await antes(); await asentar(p); }
      const sobra = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(sobra <= 0, `${nombre} ${id}: se desborda ${sobra}px a lo ancho`);
      const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of violations) ok(false, `${nombre} ${id}: ${v.id} — ${v.nodes.slice(0, 2).map((n) => n.target + ' ' + (n.any[0]?.message ?? '')).join(' | ')}`);
      if (!DIR) return;
      mkdirSync(`${DIR}/${nombre}`, { recursive: true });
      // Se agranda la ventana en vez de usar fullPage: así las barras fijas quedan en su sitio.
      const v = p.viewportSize(), alto = await p.locator('dialog[open]').count() ? v.height : await p.evaluate(() => document.documentElement.scrollHeight);
      await p.setViewportSize({ width: v.width, height: Math.max(v.height, alto) }); await p.screenshot({ path: `${DIR}/${nombre}/${id}.png` });
      const enlaces = await p.evaluate(LEER); await p.setViewportSize(v);
      (mapa[nombre] ??= {})[id] = { ruta: await p.evaluate(() => location.pathname), alto, enlaces };
    } catch (e) { ok(false, `${nombre} ${id}: ${e.message.slice(0, 300)}`); }
  };
  await ver('01-bienvenida', '/'); await ver('02-registro', '/registro'); await ver('03-entrar', '/entrar'); await ver('04-recuperar', '/recuperar'); await ver('05-privacidad', '/privacidad'); await ver('06-terminos', '/terminos');
  await p.goto(URL_); await p.getByRole('button', { name: 'Explorar con datos de ejemplo' }).click(); await p.waitForURL('**/panel', { timeout: 20000 });
  const boton = (n) => () => p.getByRole('button', { name: n }).first().click();
  await ver('10-panel'); await ver('11-panel-quincena', '/panel?p=quincenal');
  await ver('12-movimientos', '/movimientos'); await ver('13-filtros', '/movimientos', boton('Filtros')); await ver('14-gasto', '/nuevo/gasto'); await ver('15-ingreso', '/nuevo/ingreso'); await ver('16-transferencia', '/nuevo/transferencia');
  await ver('17-editar', '/movimientos?tipo=gasto', async () => { await p.locator('.dia .linea').first().click(); await p.waitForURL('**/movimientos/trans*/**'); });
  await ver('18-cuentas', '/cuentas'); await ver('19-cuenta-nueva', '/cuentas', boton('Agregar cuenta')); await ver('20-categorias', '/categorias'); await ver('21-categoria-nueva', '/categorias', boton('Agregar'));
  await ver('22-presupuestos', '/presupuestos'); await ver('23-presupuesto-editar', '/presupuestos', boton('Editar')); await ver('24-calendario', '/calendario'); await ver('25-recordatorio', '/calendario?nuevo=1'); await ver('26-recordatorios', '/calendario', boton('Mis recordatorios'));
  await ver('27-deudas', '/deudas'); await ver('28-deuda', '/deudas', async () => { await p.locator('.tarjeta-enlace').first().click(); await p.waitForURL('**/deudas/*'); }); await ver('29-deuda-pago', null, boton('Registrar pago'));
  await ver('30-metas', '/metas'); await ver('31-meta', '/metas', async () => { await p.locator('.tarjeta-enlace').first().click(); await p.waitForURL('**/metas/*'); }); await ver('32-aporte', null, boton('Aportar'));
  await ver('33-reportes', '/reportes?r=seis'); await ver('34-asistente', '/asistente', async () => { await p.getByRole('button', { name: '¿Me alcanza para la quincena?' }).click(); await p.locator('.burbuja.asistente small').waitFor(); });
  await ver('35-notificaciones', '/notificaciones'); await ver('36-mas', '/mas'); await ver('37-perfil', '/perfil'); await ver('38-ajustes', '/ajustes'); await ver('39-planes', '/planes'); await ver('40-soporte', '/soporte');
  await cx.close(); console.log(`✓ pantallas ${nombre} revisadas`);
}
const inicio = Date.now();
await Promise.all([usuarioReal(), pantallas('movil', { viewport: { width: 390, height: 844 }, deviceScaleFactor: DIR ? 2 : 1, isMobile: true, hasTouch: true }), pantallas('escritorio', { viewport: { width: 1366, height: 860 }, deviceScaleFactor: DIR ? 1.5 : 1 })]);
if (DIR) writeFileSync(`${DIR}/mapa.json`, JSON.stringify(mapa));
await nav.close();
console.log(fallos.length ? `${fallos.length} problemas` : 'Todo en orden', `· ${Math.round((Date.now() - inicio) / 1000)} s`);
process.exit(fallos.length ? 1 : 0);
