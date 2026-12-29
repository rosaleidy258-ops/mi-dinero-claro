import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from './config.ts';
import { una, type BD, type Tx } from './db.ts';
import { ErrorApp } from './errores.ts';

const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 }; // argon2id, parámetros OWASP
export const cifrarClave = (c: string) => hash(c, ARGON);
export const verificarClave = (h: string, c: string) => verify(h, c);
/** Hash señuelo: el login tarda lo mismo exista o no el correo. */
export const HASH_SENUELO = await cifrarClave(randomBytes(16).toString('hex'));

export const nuevoToken = () => randomBytes(32).toString('base64url');
export const huella = (t: string) => createHash('sha256').update(t).digest();

export const DIAS_SESION = 30;
export const nombreCookie = (c: Config) => (c.NODE_ENV === 'production' ? '__Host-mdc' : 'mdc');

export interface Sesion { userId: string; rol: 'usuario' | 'admin'; esDemo: boolean; hash: Buffer }
declare module 'fastify' { interface FastifyRequest { sesion: Sesion | null } }

export async function abrirSesion(tx: Tx, c: Config, req: FastifyRequest, res: FastifyReply, userId: string): Promise<void> {
  const token = nuevoToken();
  await tx.query("INSERT INTO sesiones (token_hash,user_id,agente,expira_en) VALUES ($1,$2,$3, now() + make_interval(days => $4))",
    [huella(token), userId, String(req.headers['user-agent'] ?? '').slice(0, 200), DIAS_SESION]);
  ponerCookie(c, res, token);
}
export function ponerCookie(c: Config, res: FastifyReply, token: string): void {
  res.setCookie(nombreCookie(c), token, { httpOnly: true, sameSite: 'lax', secure: c.NODE_ENV === 'production', path: '/', maxAge: DIAS_SESION * 86400 });
}
export async function leerSesion(bd: BD, c: Config, req: FastifyRequest): Promise<Sesion | null> {
  const token = req.cookies[nombreCookie(c)];
  if (!token || token.length > 100) return null;
  const h = huella(token);
  return bd.sistema(async (tx) => {
    const s = await una<{ user_id: string; rol: 'usuario' | 'admin'; es_demo: boolean }>(tx,
      'SELECT s.user_id, u.rol, u.es_demo FROM sesiones s JOIN usuarios u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expira_en > now()', [h]);
    return s ? { userId: s.user_id, rol: s.rol, esDemo: s.es_demo, hash: h } : null;
  });
}
/** IP para los límites. IP_CABECERA: cabecera que la plataforma siempre sobrescribe (p. ej. cf-connecting-ip en Render). */
export const ipCliente = (c: Config, req: FastifyRequest): string => {
  const v = c.IP_CABECERA ? req.headers[c.IP_CABECERA.toLowerCase()] : undefined;
  return typeof v === 'string' && v ? v : req.ip;
};
export function exigir(req: FastifyRequest): Sesion {
  if (!req.sesion) throw new ErrorApp(401, 'sin_sesion', 'Inicia sesión para continuar');
  return req.sesion;
}
export function exigirAdmin(req: FastifyRequest): Sesion {
  const s = exigir(req);
  if (s.rol !== 'admin') throw new ErrorApp(403, 'sin_permiso', 'No tienes permiso para esto');
  return s;
}
