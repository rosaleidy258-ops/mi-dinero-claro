import { z } from 'zod';

const bool = (d: boolean) => z.enum(['true', 'false']).default(d ? 'true' : 'false').transform((v) => v === 'true');
const opc = z.string().optional().transform((v) => v || undefined);
const num = (d: number) => z.string().optional().transform((v) => (v ? Number(v) : d)).pipe(z.number().nonnegative());

const Entorno = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PUERTO: num(3000), HOST: z.string().default('0.0.0.0'),
  APP_URL: z.url().default('http://localhost:5173'),
  DATABASE_URL_APP: z.string().min(1), DATABASE_URL_SISTEMA: z.string().min(1),
  BD_SSL: bool(false), BD_CA: opc,
  PROXY_CONFIABLE: bool(false), IP_CABECERA: opc,
  DEMO_HABILITADO: bool(true), CORREO_SOPORTE: opc,
  SMTP_URL: opc, CORREO_REMITENTE: opc,
  STRIPE_SECRET_KEY: opc, STRIPE_WEBHOOK_SECRET: opc,
  ANTHROPIC_API_KEY: opc, IA_MODELO: z.string().default('claude-opus-5-6'),
  IA_USD_ENTRADA_MTOK: num(4), IA_USD_SALIDA_MTOK: num(20), IA_TOPE_USD_MES: num(25),
}).superRefine((e, ctx) => {
  if (e.NODE_ENV !== 'production') return;
  if (!e.APP_URL.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['APP_URL'], message: 'En producción debe ser https://' });
  if (!!e.STRIPE_SECRET_KEY !== !!e.STRIPE_WEBHOOK_SECRET) ctx.addIssue({ code: 'custom', path: ['STRIPE_WEBHOOK_SECRET'], message: 'Configura las dos claves de Stripe o ninguna' });
});

export type Config = z.output<typeof Entorno>;
export function leerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = Entorno.safeParse(env);
  // Solo nombres de variables: nunca se imprimen valores.
  if (!r.success) throw new Error('Configuración no válida:\n' + r.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'));
  return r.data;
}
