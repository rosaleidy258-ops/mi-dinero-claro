import { borrarUsuario } from '../../server/servicios/alta.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../../server/app.ts';
import { leerConfig } from '../../server/config.ts';
import { crearBD, filas } from '../../server/db.ts';
import { ejecutarTareas } from '../../server/servicios/tareas.ts';
import type { MotorIA } from '../../server/servicios/ia.ts';
import { firmar, HOY, montar, Persona, type Entorno } from './ayuda.ts';

let e: Entorno;
beforeAll(async () => { e = await montar(); });
afterAll(() => e.cerrar());
const nueva = () => new Persona(e).lista();

describe('aislamiento entre personas', () => {
  it('nadie puede leer, usar ni modificar registros ajenos por la API', async () => {
    const [a, b] = [await nueva(), await nueva()];
    const ca = await a.cuenta('Banco');
    const t = await a.ok('POST', '/transacciones', await a.tx('gasto', '100'));
    const m = await a.ok('POST', '/metas', { nombre: 'M', tipo: 'otro', monto_objetivo: '100', cuenta_id: ca.id });
    const d = await a.ok('POST', '/deudas', { acreedor: 'X', saldo_inicial: '100', saldo_registro: '100', fecha_inicio: HOY });
    const r = await a.ok('POST', '/recordatorios', { nombre: 'R', tipo: 'agua', monto: '10', fecha_inicio: HOY, frecuencia: 'unica' });
    for (const [met, url, body] of [
      ['GET', `/transacciones/${t.id}`], ['PUT', `/transacciones/${t.id}`, await b.tx('gasto', '1')], ['DELETE', `/transacciones/${t.id}`], ['DELETE', `/cuentas/${ca.id}`], ['POST', `/cuentas/${ca.id}/archivar`],
      ['GET', `/metas/${m.id}`], ['DELETE', `/metas/${m.id}`], ['POST', `/metas/${m.id}/aportes`, { tipo: 'aporte', monto: '1', fecha: HOY }], ['GET', `/deudas/${d.id}`], ['DELETE', `/deudas/${d.id}`],
      ['POST', `/deudas/${d.id}/pagos`, { cuenta_id: (await b.cuenta('Banco')).id, fecha: HOY, monto: '1' }], ['DELETE', `/recordatorios/${r.id}`], ['POST', `/recordatorios/${r.id}/resolver`, { fecha: HOY, modo: 'omitir' }],
      ['DELETE', `/categorias/${a.cats.get('Salud')}`],
    ] as [any, string, any?][]) expect((await b.pedir(met, url, body)).estado, `${met} ${url}`).toBe(404);
    // Usar una cuenta o categoría ajena dentro de un registro propio
    expect((await b.pedir('POST', '/transacciones', await b.tx('gasto', '1', { cuenta_id: ca.id }))).estado).toBe(400);
    expect((await b.pedir('POST', '/transacciones', await b.tx('gasto', '1', { categoria_id: a.cats.get('Salud') }))).estado).toBe(400);
    expect((await b.pedir('POST', '/transferencias', { monto: '1', fecha: HOY, descripcion: 'x', cuenta_origen_id: ca.id, cuenta_destino_id: (await b.cuenta('Banco')).id })).estado).toBe(400);
    expect((await b.ok('GET', `/historial?id=${t.id}`))).toEqual([]);
    expect(await a.saldo('Banco')).toBe('9900.00');
  });

  it('RLS protege aunque el código olvide filtrar, en todas las tablas con dueño', async () => {
    const [a, b] = [await nueva(), await nueva()];
    await a.ok('POST', '/transacciones', await a.tx('gasto', '100'));
    const tablas = await e.bd.sistema((tx) => filas<{ t: string; rls: boolean }>(tx, `SELECT c.relname t, c.relrowsecurity rls FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname NOT IN ('monedas','planes','migraciones')`));
    expect(tablas.filter((x) => !x.rls)).toEqual([]);
    for (const v of ['asientos', 'saldos_cuentas', 'saldos_metas', 'saldos_deudas', 'transacciones', 'cuentas', 'perfiles', 'auditoria', 'categorias'])
      expect((await b.sql(`SELECT DISTINCT user_id FROM ${v}`)).filter((x) => x.user_id !== b.id), v).toEqual([]);
    // Sin usuario fijado no se ve nada
    expect(await e.bd.usuario('' as string, (tx) => filas(tx, 'SELECT 1 FROM cuentas'))).toEqual([]);
    await expect(b.sql('INSERT INTO notificaciones (user_id,tipo,titulo,mensaje,clave) VALUES ($1,$2,$3,$4,$5)', [a.id, 'sistema', 'x', 'x', 'x'])).rejects.toThrow(/row-level security/);
    // La clave foránea compuesta impide enlazar una cuenta ajena incluso con SQL directo
    await expect(b.sql("INSERT INTO metas_ahorro (user_id,nombre,monto_objetivo,cuenta_id) VALUES ($1,'x',1,$2)", [b.id, (await a.cuenta('Banco')).id])).rejects.toThrow(/foreign key/);
  });

  it('el rol de la aplicación no puede leer hashes, regalarse un plan ni borrar su historial', async () => {
    const p = await nueva();
    for (const q of ['SELECT clave_hash FROM usuarios', "UPDATE usuarios SET rol='admin'", "INSERT INTO suscripciones (user_id,plan_codigo,estado,proveedor) VALUES (app_usuario(),'premium','activa','x')",
      'DELETE FROM auditoria', 'DELETE FROM asistente_uso', 'UPDATE planes SET precio=0', 'SELECT * FROM registro_errores', 'SELECT * FROM eventos_webhook', 'CREATE TABLE x (i int)'])
      await expect(p.sql(q), q).rejects.toThrow(/permission denied/);
    await expect(e.bd.sistema((tx) => tx.query('DELETE FROM auditoria'))).rejects.toThrow(/permission denied/);
  });
});

describe('autenticación', () => {
  it('exige sesión y cabecera anti-CSRF', async () => {
    const anon = new Persona(e);
    for (const u of ['/panel', '/cuentas', '/movimientos', '/perfil/mis-datos', '/admin', '/reportes/exportar?desde=2027-01-01&hasta=2027-01-31&formato=csv']) expect((await anon.pedir('GET', u)).estado, u).toBe(401);
    const p = await nueva();
    expect((await p.pedir('POST', '/auth/logout', {}, { 'x-mdc': '' })).estado).toBe(403);
    expect((await p.pedir('POST', '/auth/logout', {}, { origin: 'https://malicioso.example' })).estado).toBe(403);
    expect((await p.pedir('GET', '/admin')).estado).toBe(403);
  });
  it('el origen local solo se acepta fuera de producción', async () => {
    const base = { ...process.env, APP_URL: 'https://app.example' }, cab = { 'x-mdc': '1', origin: 'http://localhost:3000' };
    for (const [modo, estado] of [['development', 200], ['production', 403]] as const) {
      const config = leerConfig({ ...base, NODE_ENV: modo }), bd = crearBD(config);
      const app = await crearApp({ bd, config, cartero: { configurado: false, enviar: async () => {} }, pagos: null, ia: null });
      expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: cab, payload: {} })).statusCode, modo).toBe(estado);
      expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...cab, origin: 'https://malicioso.example' }, payload: {} })).statusCode).toBe(403);
      await app.close(); await bd.cerrar();
    }
  });
  it('la cookie no es accesible por JavaScript y la sesión muere al salir', async () => {
    const p = await nueva(), vieja = p.cookie;
    const l = await p.pedir('POST', '/auth/login', { correo: p.correo.toUpperCase(), clave: 'clave-segura-123' });
    expect(String(l.cabeceras['set-cookie'])).toMatch(/HttpOnly/i);
    p.cookie = vieja; await p.ok('POST', '/auth/logout', {}); p.cookie = vieja;
    expect((await p.pedir('GET', '/panel')).estado).toBe(401);
  });
  it('no revela qué correos existen y bloquea tras 8 intentos', async () => {
    const p = await nueva(), otro = new Persona(e);
    const mal = await otro.pedir('POST', '/auth/login', { correo: p.correo, clave: 'incorrecta-1' }), nadie = await otro.pedir('POST', '/auth/login', { correo: 'nadie@ejemplo.com', clave: 'incorrecta-1' });
    expect(mal.cuerpo).toEqual(nadie.cuerpo);
    expect((await otro.pedir('POST', '/auth/recuperar', { correo: p.correo })).cuerpo).toEqual((await otro.pedir('POST', '/auth/recuperar', { correo: 'nadie@ejemplo.com' })).cuerpo);
    for (let i = 0; i < 7; i++) await otro.pedir('POST', '/auth/login', { correo: p.correo, clave: 'incorrecta-1' });
    expect((await otro.pedir('POST', '/auth/login', { correo: p.correo, clave: 'clave-segura-123' })).estado).toBe(401);
  });
  it('recupera la contraseña con un enlace de un solo uso que cierra las sesiones', async () => {
    const p = await nueva();
    await p.ok('POST', '/auth/recuperar', { correo: p.correo });
    await new Promise((r) => setTimeout(r, 50));
    const token = e.correos.findLast((c) => c.para === p.correo && c.texto.includes('/restablecer#'))!.texto.match(/#([\w-]+)/)![1];
    await p.ok('POST', '/auth/restablecer', { token, clave: 'otra-clave-456' });
    expect((await p.pedir('GET', '/panel')).estado).toBe(401);
    expect((await p.pedir('POST', '/auth/restablecer', { token, clave: 'tercera-clave-789' })).estado).toBe(400);
    await p.ok('POST', '/auth/login', { correo: p.correo, clave: 'otra-clave-456' });
    const g = await e.bd.sistema((tx) => filas<{ h: string }>(tx, "SELECT encode(token_hash,'hex') h FROM tokens_correo"));
    expect(g.every((x) => x.h !== token && x.h.length === 64)).toBe(true);
  });
  it('exige consentimiento y contraseña fuerte al registrarse', async () => {
    const r = await new Persona(e).pedir('POST', '/auth/registro', { nombre: 'X', correo: 'x@ejemplo.com', clave: 'corta', acepta_terminos: true, acepta_privacidad: false });
    expect(Object.keys(r.cuerpo.campos).sort()).toEqual(['acepta_privacidad', 'clave']);
  });
});

describe('datos personales', () => {
  it('entrega una copia de los datos y elimina todo sin dejar rastro', async () => {
    const p = await (await nueva()).premium(), b = await p.cuenta('Banco');
    await e.bd.sistema((tx) => tx.query("UPDATE suscripciones SET suscripcion_externa_id='sub_borrar' WHERE user_id=$1", [p.id]));
    const d = await p.ok('POST', '/deudas', { acreedor: 'X', saldo_inicial: '100', saldo_registro: '100', cuota: '10', fecha_inicio: HOY, proxima_cuota: HOY });
    await p.ok('POST', `/deudas/${d.id}/pagos`, { cuenta_id: b.id, fecha: HOY, monto: '10' });
    const m = await p.ok('POST', '/metas', { nombre: 'M', tipo: 'otro', monto_objetivo: '100', cuenta_id: (await p.cuenta('Efectivo')).id });
    await p.ok('POST', `/metas/${m.id}/aportes`, { tipo: 'aporte', monto: '5', fecha: HOY, otra_cuenta_id: b.id });
    await p.ok('PUT', '/presupuestos', { periodicidad: 'mensual', fecha: HOY, monto_total: '10', categorias: [{ categoria_id: p.cats.get('Salud'), limite: '5' }] });
    const copia = await p.ok('GET', '/perfil/mis-datos');
    expect(copia.pagos_deudas).toHaveLength(1); expect(JSON.stringify(copia)).not.toContain('argon2');
    expect((await p.pedir('POST', '/perfil/eliminar', { clave: 'mala', confirmacion: 'ELIMINAR' })).estado).toBe(400);
    await p.ok('POST', '/perfil/eliminar', { clave: 'clave-segura-123', confirmacion: 'ELIMINAR' });
    expect(e.canceladas).toContain('sub_borrar');
    const tablas = await e.bd.sistema((tx) => filas<{ t: string }>(tx, "SELECT table_name t FROM information_schema.columns c JOIN information_schema.tables USING (table_schema,table_name) WHERE c.table_schema='public' AND column_name='user_id' AND table_type='BASE TABLE'"));
    for (const { t } of tablas) expect(await e.bd.sistema((tx) => filas(tx, `SELECT 1 FROM ${t} WHERE user_id=$1`, [p.id])), t).toEqual([]);
  });
});

describe('planes y pagos', () => {
  const evento = (id: string, type: string, object: object) => JSON.stringify({ id, object: 'event', type, created: 1800000000, data: { object } });
  const mandar = (cuerpo: string, firma = firmar(cuerpo)) => e.app.inject({ method: 'POST', url: '/api/webhooks/stripe', headers: { 'content-type': 'application/json', 'stripe-signature': firma }, payload: cuerpo });

  it('aplica los límites del plan gratuito, también con altas simultáneas', async () => {
    const p = await nueva();
    const r = await Promise.all([1, 2, 3].map((i) => p.pedir('POST', '/cuentas', { nombre: `C${i}`, tipo: 'banco' })));
    expect(r.map((x) => x.estado).sort()).toEqual([201, 402, 402]);
    expect((await p.pedir('GET', '/reportes/exportar?desde=2027-03-01&hasta=2027-03-31&formato=pdf')).estado).toBe(402);
  });
  it('iniciar el pago no activa nada; solo un webhook firmado cambia el plan', async () => {
    const p = await nueva(), plan = async () => (await p.ok('GET', '/planes')).plan_actual;
    expect((await p.ok('POST', '/suscripcion/pagar', { plan: 'premium' })).url).toMatch(/^https:/);
    expect(await plan()).toBe('gratuito');
    const sub = `sub_${p.id.slice(0, 8)}`;
    e.estados.set(sub, { externaId: sub, clienteId: 'cus_1', userId: p.id, planCodigo: 'premium', estado: 'activa', periodoFin: new Date(Date.now() + 30 * 864e5), pruebaFin: null, cancelarAlFinal: false });
    const factura = evento(`evt_${sub}`, 'invoice.paid', { id: `in_${sub}`, currency: 'dop', amount_paid: 14900, hosted_invoice_url: 'https://invoice.stripe.com/x', parent: { subscription_details: { subscription: sub } } });
    expect((await mandar(factura, firmar(factura, 'whsec_falso'))).statusCode).toBe(400);
    expect((await mandar(factura + ' ', firmar(factura))).statusCode).toBe(400);
    expect(await plan()).toBe('gratuito');
    expect((await mandar(factura)).json()).toEqual({ resultado: 'procesado' });
    expect((await mandar(factura)).json()).toEqual({ resultado: 'repetido' });
    const x = await p.ok('GET', '/planes');
    expect([x.plan_actual, x.pagos.length, x.pagos[0].monto, x.pagos[0].estado]).toEqual(['premium', 1, '149.00', 'pagado']);
    expect((await p.pedir('POST', '/suscripcion/pagar', { plan: 'premium_plus' })).cuerpo.error).toBe('ya_suscrito');
    await p.ok('POST', '/suscripcion/cancelar', {});
    expect((await p.ok('GET', '/planes')).suscripcion.cancelar_al_final).toBe(true);
    expect(await plan()).toBe('premium'); // conserva lo pagado hasta el fin del período
    e.estados.get(sub)!.estado = 'cancelada';
    await mandar(evento(`evt2_${sub}`, 'customer.subscription.deleted', { id: sub }));
    expect(await plan()).toBe('gratuito');
  });
  it('un período vencido no conserva el plan aunque falle un webhook', async () => {
    const p = await (await nueva()).premium();
    await e.bd.sistema((tx) => tx.query("UPDATE suscripciones SET periodo_fin=now()-interval '4 days' WHERE user_id=$1", [p.id]));
    expect((await p.ok('GET', '/planes')).plan_actual).toBe('gratuito');
  });
  it('sin proveedor configurado lo dice y no cobra ni simula', async () => {
    const x = await montar({ pagos: null });
    const p = await new Persona(x).registrar();
    expect((await p.pedir('POST', '/suscripcion/pagar', { plan: 'premium' })).cuerpo.error).toBe('pagos_no_configurados');
    await x.cerrar();
  });
  it('administración: precios editables, sin acceso a finanzas', async () => {
    const p = await nueva();
    await e.bd.sistema((tx) => tx.query("UPDATE usuarios SET rol='admin' WHERE id=$1", [p.id]));
    const a = await p.ok('GET', '/admin');
    expect(Object.keys(a).sort()).toEqual(['conteos', 'errores', 'planes', 'soporte', 'tope_ia_usd']);
    const plus = a.planes.find((x: any) => x.codigo === 'premium_plus');
    await p.ok('PUT', '/admin/planes/premium_plus', { ...plus, precio: '259.00' });
    expect((await p.ok('GET', '/planes')).planes.find((x: any) => x.codigo === 'premium_plus').precio).toBe('259.00');
    expect((await p.pedir('PUT', '/admin/planes/gratuito', { ...plus, precio: '5' })).estado).toBe(400);
  });
});

describe('asistente', () => {
  it('sin IA responde con cálculos sobre los datos propios y respeta el límite mensual', async () => {
    const p = await nueva();
    await p.ok('POST', '/transacciones', await p.tx('gasto', '750', { descripcion: 'Café del Conde' }));
    const r = await p.ok('POST', '/asistente', { pregunta: '¿Cuánto gasté en café?' });
    expect(r.motor).toBe('reglas'); expect(r.respuesta).toContain('RD$750.00');
    expect((await p.ok('POST', '/asistente', { pregunta: '¿Me alcanza para la quincena?' })).respuesta).toContain('Supuestos');
    await e.bd.sistema((tx) => tx.query("INSERT INTO asistente_uso (user_id,motor) SELECT $1,'reglas' FROM generate_series(1,13)", [p.id]));
    await p.ok('DELETE', '/asistente');
    expect((await p.pedir('POST', '/asistente', { pregunta: 'hola' })).cuerpo.error).toBe('limite_consultas');
  });
  it('con IA: exige plan y consentimiento, no envía identidad, registra costo y respeta el tope global', async () => {
    const vistos: string[] = [];
    let falla = false;
    const ia: MotorIA = { responder: async (q, h, d) => { if (falla) throw new Error('caída'); vistos.push(JSON.stringify([q, h, d])); return { texto: 'Respuesta', entrada: 1000, salida: 500 }; } };
    const x = await montar({ ia }), p = await new Persona(x).lista();
    const preguntar = () => p.ok('POST', '/asistente', { pregunta: 'mis gastos' }).then((r: any) => r.motor);
    expect(await preguntar()).toBe('reglas');
    await p.premium(); expect(await preguntar()).toBe('reglas');
    await p.ok('POST', '/perfil/consentimiento-ia', { aceptado: true }); expect(await preguntar()).toBe('ia');
    expect(vistos[0]).not.toContain(p.correo); expect(vistos[0]).not.toContain(p.id); expect(vistos[0]).not.toContain('"Ana"');
    const uso = () => p.sql('SELECT motor,costo_usd FROM asistente_uso ORDER BY id');
    expect((await uso()).at(-1)).toEqual({ motor: 'ia', costo_usd: '0.014000' });
    const n = (await uso()).length; falla = true;
    expect((await p.pedir('POST', '/asistente', { pregunta: 'hola' })).estado).toBe(500);
    expect(await uso()).toHaveLength(n); falla = false;
    await x.bd.sistema((tx) => tx.query("INSERT INTO asistente_uso (motor,costo_usd) VALUES ('ia',25)"));
    expect(await preguntar()).toBe('reglas');
    await x.bd.sistema((tx) => tx.query('DELETE FROM asistente_uso WHERE user_id IS NULL'));
    await x.cerrar();
  });
});

describe('tareas programadas', () => {
  it('envían un solo resumen por correo y limpian demostraciones viejas', async () => {
    const p = await nueva(), demo = new Persona(e);
    await demo.ok('POST', '/auth/demo', {});
    const idDemo = (await demo.ok('GET', '/sesion')).usuario.id;
    await e.bd.sistema((tx) => tx.query("UPDATE usuarios SET creado_en=now()-interval '25 hours' WHERE id=$1", [idDemo]));
    await e.bd.sistema((tx) => tx.query('UPDATE usuarios SET correo_verificado_en=now() WHERE id=$1', [p.id]));
    await p.ok('PATCH', '/perfil', { notif_correo: true });
    await p.ok('POST', '/recordatorios', { nombre: 'Agua', tipo: 'agua', monto: '300', fecha_inicio: '2027-03-12', frecuencia: 'mensual' });
    await ejecutarTareas(e.ctx); await ejecutarTareas(e.ctx);
    const m = e.correos.filter((c) => c.para === p.correo && c.asunto.startsWith('Tus avisos'));
    expect(m).toHaveLength(1); expect(m[0]!.texto).toContain('Agua vence en 2 días');
    expect((await demo.pedir('GET', '/panel')).estado).toBe(401);
  });
  it('el borrado de una cuenta espera a las escrituras simultáneas', async () => {
    const p = await nueva(), mov = await p.tx('gasto', '10.00');
    let borrado: Promise<void> | undefined;
    await e.bd.usuario(p.id, async (tx) => {
      await tx.query("INSERT INTO transacciones (user_id,cuenta_id,categoria_id,tipo,monto,fecha,descripcion,metodo_pago) VALUES ($1,$2,$3,'gasto','10.00',$4,'simultáneo','efectivo')", [p.id, mov.cuenta_id, mov.categoria_id, mov.fecha]);
      borrado = e.bd.sistema((t) => borrarUsuario(t, p.id));
      await new Promise((r) => setTimeout(r, 300));
    });
    await borrado;
    expect(await e.bd.sistema(async (tx) => (await tx.query('SELECT 1 FROM usuarios WHERE id=$1', [p.id])).rowCount)).toBe(0);
  });
});
