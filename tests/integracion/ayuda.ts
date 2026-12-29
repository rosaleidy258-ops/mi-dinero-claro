import Stripe from 'stripe';
import type { InjectOptions } from 'fastify';
import { crearApp, type Contexto } from '../../server/app.ts';
import { leerConfig } from '../../server/config.ts';
import type { Correo } from '../../server/correo.ts';
import { crearBD, filas } from '../../server/db.ts';
import { crearStripe, type EstadoSuscripcion } from '../../server/servicios/pagos.ts';

export const HOY = '2027-03-10';
export const SECRETO = 'whsec_pruebas';

export async function montar(extra: Partial<Contexto> = {}) {
  const config = leerConfig({ ...process.env, NODE_ENV: 'test', APP_URL: 'http://localhost:5173' });
  const bd = crearBD(config);
  const correos: Correo[] = [];
  const estados = new Map<string, EstadoSuscripcion>();
  const canceladas: string[] = [];
  // Firma real de Stripe; solo las llamadas de red se sustituyen por un estado controlado.
  const real = crearStripe({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: SECRETO })!;
  const pagos = { ...real, consultar: async (id: string) => estados.get(id)!, cancelarYa: async (id: string) => { canceladas.push(id); }, iniciarPago: async () => 'https://checkout.stripe.com/prueba',
    cancelarAlFinal: async (id: string, v: boolean) => { estados.get(id)!.cancelarAlFinal = v; } };
  const ctx: Contexto = { bd, config, cartero: { configurado: true, enviar: async (c) => { correos.push(c); } }, pagos, ia: null, hoy: HOY, ...extra };
  const app = await crearApp(ctx);
  return { app, bd, correos, estados, canceladas, ctx, cerrar: async () => { await app.close(); await bd.cerrar(); } };
}
export type Entorno = Awaited<ReturnType<typeof montar>>;
export const firmar = (cuerpo: string, secreto = SECRETO) => new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload: cuerpo, secret: secreto });

let n = 0;
export class Persona {
  e: Entorno; cookie = ''; correo: string; id = '';
  constructor(e: Entorno) { this.e = e; this.correo = `persona${++n}-${process.pid}-${Math.random().toString(36).slice(2, 7)}@ejemplo.com`; }
  async pedir(method: InjectOptions['method'], url: string, body?: unknown, cabeceras: Record<string, string> = {}) {
    const r = await this.e.app.inject({ method: method!, url: '/api' + url, headers: { 'x-mdc': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...cabeceras }, ...(body !== undefined ? { payload: body as object } : {}) });
    const sc = r.headers['set-cookie'];
    if (sc) this.cookie = String(Array.isArray(sc) ? sc[0] : sc).split(';')[0]!;
    return { estado: r.statusCode, cuerpo: (r.headers['content-type']?.includes('json') ? r.json() : r.rawPayload) as any, cabeceras: r.headers };
  }
  /** Exige éxito y devuelve el cuerpo. */
  async ok(method: InjectOptions['method'], url: string, body?: unknown) {
    const r = await this.pedir(method, url, body);
    if (r.estado >= 300) throw new Error(`${method} ${url} → ${r.estado} ${JSON.stringify(r.cuerpo)}`);
    return r.cuerpo;
  }
  async registrar() {
    await this.ok('POST', '/auth/registro', { nombre: 'Ana', correo: this.correo, clave: 'clave-segura-123', acepta_terminos: true, acepta_privacidad: true });
    this.id = (await this.ok('GET', '/sesion')).usuario.id;
    return this;
  }
  cats = new Map<string, string>();
  async lista() {
    await this.registrar();
    await this.ok('POST', '/perfil/onboarding', { moneda: 'DOP', frecuencia_ingreso: 'quincenal', ingreso_estimado: '20000', cuentas: [{ nombre: 'Banco', tipo: 'banco', saldo_inicial: '10000' }, { nombre: 'Efectivo', tipo: 'efectivo', saldo_inicial: '500.50' }] });
    for (const c of await this.ok('GET', '/categorias')) this.cats.set(c.nombre, c.id);
    return this;
  }
  async premium() { await this.e.bd.sistema((tx) => tx.query("INSERT INTO suscripciones (user_id,plan_codigo,estado,proveedor,periodo_fin) VALUES ($1,'premium','activa','prueba',now()+interval '30 days') ON CONFLICT (user_id) DO UPDATE SET estado='activa'", [this.id])); return this; }
  async cuenta(nombre: string) { return (await this.ok('GET', '/cuentas')).cuentas.find((c: any) => c.nombre === nombre); }
  async saldo(nombre: string): Promise<string> { return (await this.cuenta(nombre)).saldo; }
  async tx(tipo: 'ingreso' | 'gasto', monto: string, extra: Record<string, unknown> = {}) {
    return { tipo, monto, fecha: HOY, descripcion: `mov ${Math.random()}`, categoria_id: this.cats.get(tipo === 'ingreso' ? 'Salario' : 'Supermercado'), cuenta_id: (await this.cuenta('Banco')).id, metodo_pago: 'transferencia', ...extra };
  }
  sql<T = any>(q: string, p: unknown[] = []) { return this.e.bd.usuario(this.id, (tx) => filas<T>(tx, q, p)); }
}
