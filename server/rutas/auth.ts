import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { App, Contexto } from '../app.ts';
import { clave, correo, Login, Registro } from '../../shared/esquemas.ts';
import { hoyEn } from '../../shared/fechas.ts';
import { una, type Tx } from '../db.ts';
import { campo, ErrorApp } from '../errores.ts';
import { ipCliente, abrirSesion, cifrarClave, exigir, HASH_SENUELO, huella, nombreCookie, nuevoToken, verificarClave } from '../seguridad.ts';
import { crearUsuario } from '../servicios/alta.ts';
import { crearDemo } from '../servicios/demo.ts';

interface UsuarioBD { id: string; correo: string; clave_hash: string; intentos_fallidos: number; bloqueado: boolean }

export function rutasAuth(app: App, ctx: Contexto): void {
  const { bd, config: c } = ctx;
  const limite = (max: number, ventana = '15 minutes') => ({ config: { rateLimit: { max: c.NODE_ENV === 'test' ? 100000 : max, timeWindow: ventana, keyGenerator: (r: FastifyRequest) => ipCliente(c, r) } } }); // siempre por IP: aquí cambiar de sesión no debe reiniciar la cuenta

  async function mandarEnlace(tx: Tx, userId: string, para: string, tipo: 'recuperacion' | 'verificacion'): Promise<() => Promise<void>> {
    const token = nuevoToken();
    await tx.query('DELETE FROM tokens_correo WHERE user_id=$1 AND tipo=$2', [userId, tipo]);
    await tx.query('INSERT INTO tokens_correo (token_hash,user_id,tipo,expira_en) VALUES ($1,$2,$3, now() + $4::interval)', [huella(token), userId, tipo, tipo === 'recuperacion' ? '1 hour' : '3 days']);
    // El token va en el fragmento (#): no llega a registros de servidores ni a la cabecera Referer.
    const [ruta, asunto, texto] = tipo === 'recuperacion'
      ? ['restablecer', 'Restablece tu contraseña', 'Recibimos una solicitud para cambiar tu contraseña. El enlace vence en 1 hora. Si no fuiste tú, ignora este correo.']
      : ['verificar', 'Confirma tu correo', 'Confirma que este correo es tuyo para poder recuperar tu cuenta y recibir avisos.'];
    return () => ctx.cartero.enviar({ para, asunto: `${asunto} · Mi Dinero Claro`, texto: `${texto}\n\n${c.APP_URL}/${ruta}#${token}\n\nNunca te pediremos tu contraseña ni datos de tu banco por correo.` });
  }

  app.post('/auth/registro', limite(30), async (req, res) => {
    const d = Registro.parse(req.body);
    const hash = await cifrarClave(d.clave);
    const enviar = await bd.sistema(async (tx) => {
      if (await una(tx, 'SELECT 1 FROM usuarios WHERE correo=$1', [d.correo])) throw new ErrorApp(409, 'correo_en_uso', 'Ya existe una cuenta con ese correo', { campos: { correo: 'Ya existe una cuenta con ese correo. ¿Quieres iniciar sesión?' } });
      const id = await crearUsuario(tx, { correo: d.correo, hash, nombre: d.nombre });
      await abrirSesion(tx, c, req, res, id);
      return mandarEnlace(tx, id, d.correo, 'verificacion');
    });
    await enviar().catch((e) => req.log.warn({ err: e }, 'no se pudo enviar la verificación'));
    return res.status(201).send({ ok: true });
  });

  app.post('/auth/login', limite(60), async (req, res) => {
    const d = Login.parse(req.body);
    const u = await bd.sistema((tx) => una<UsuarioBD>(tx, 'SELECT id,correo,clave_hash,intentos_fallidos, coalesce(bloqueado_hasta > now(), false) bloqueado FROM usuarios WHERE correo=$1 AND NOT es_demo', [d.correo]));
    const ok = await verificarClave(u?.clave_hash ?? HASH_SENUELO, d.clave);
    // Mismo mensaje para correo inexistente, clave errada y bloqueo: no se revela qué correos existen.
    const mal = new ErrorApp(401, 'credenciales', 'Correo o contraseña incorrectos. Tras 8 intentos fallidos, la cuenta se bloquea 15 minutos.');
    if (!u || u.bloqueado) throw mal;
    if (!ok) {
      await bd.sistema((tx) => tx.query(`UPDATE usuarios SET bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= 8 THEN now() + interval '15 minutes' ELSE bloqueado_hasta END,
        intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= 8 THEN 0 ELSE intentos_fallidos + 1 END WHERE id=$1`, [u.id]));
      throw mal;
    }
    await bd.sistema(async (tx) => {
      await tx.query('UPDATE usuarios SET intentos_fallidos=0, bloqueado_hasta=NULL WHERE id=$1', [u.id]);
      await abrirSesion(tx, c, req, res, u.id);
    });
    return { ok: true };
  });

  app.post('/auth/logout', async (req, res) => {
    const s = req.sesion;
    if (s) await bd.sistema((tx) => tx.query('DELETE FROM sesiones WHERE token_hash=$1', [s.hash]));
    res.clearCookie(nombreCookie(c), { path: '/', secure: c.NODE_ENV === 'production' });
    return { ok: true };
  });

  app.post('/auth/demo', limite(20, '1 hour'), async (req, res) => {
    if (!c.DEMO_HABILITADO) throw new ErrorApp(404, 'no_disponible', 'La demostración no está disponible');
    const id = await crearDemo(bd, ctx.hoy ?? hoyEn('America/Santo_Domingo'));
    await bd.sistema((tx) => abrirSesion(tx, c, req, res, id));
    return res.status(201).send({ ok: true });
  });

  app.post('/auth/recuperar', limite(20), async (req) => {
    const d = z.object({ correo }).parse(req.body);
    if (!ctx.cartero.configurado && c.NODE_ENV === 'production') throw new ErrorApp(503, 'correo_no_configurado', 'La recuperación por correo todavía no está habilitada en este servidor');
    const enviar = await bd.sistema(async (tx) => {
      const u = await una<{ id: string }>(tx, `SELECT id FROM usuarios u WHERE correo=$1 AND NOT es_demo
        AND NOT EXISTS (SELECT 1 FROM tokens_correo t WHERE t.user_id=u.id AND t.tipo='recuperacion' AND t.usado_en IS NULL AND t.expira_en > now() + interval '58 minutes')`, [d.correo]); // un correo cada 2 minutos por cuenta
      return u ? mandarEnlace(tx, u.id, d.correo, 'recuperacion') : null;
    });
    if (enviar) void enviar().catch((e) => req.log.error({ err: e }, 'no se pudo enviar la recuperación'));
    return { ok: true }; // misma respuesta exista o no la cuenta
  });

  async function consumir(tx: Tx, token: string, tipo: string): Promise<string> {
    const t = await una<{ user_id: string }>(tx, 'UPDATE tokens_correo SET usado_en=now() WHERE token_hash=$1 AND tipo=$2 AND usado_en IS NULL AND expira_en > now() RETURNING user_id', [huella(token), tipo]);
    if (!t) throw new ErrorApp(400, 'enlace_vencido', 'El enlace venció o ya fue usado. Solicita uno nuevo.');
    return t.user_id;
  }
  app.post('/auth/restablecer', limite(10), async (req) => {
    const d = z.object({ token: z.string().max(100), clave }).parse(req.body);
    const hash = await cifrarClave(d.clave);
    await bd.sistema(async (tx) => {
      const id = await consumir(tx, d.token, 'recuperacion');
      await tx.query('UPDATE usuarios SET clave_hash=$2, intentos_fallidos=0, bloqueado_hasta=NULL, correo_verificado_en=coalesce(correo_verificado_en, now()) WHERE id=$1', [id, hash]);
      await tx.query('DELETE FROM sesiones WHERE user_id=$1', [id]);
    });
    return { ok: true };
  });
  app.post('/auth/verificar', limite(10), async (req) => {
    const d = z.object({ token: z.string().max(100) }).parse(req.body);
    await bd.sistema(async (tx) => { const id = await consumir(tx, d.token, 'verificacion'); await tx.query('UPDATE usuarios SET correo_verificado_en=now() WHERE id=$1', [id]); });
    return { ok: true };
  });
  app.post('/auth/reenviar-verificacion', limite(3), async (req) => {
    const s = exigir(req);
    if (!ctx.cartero.configurado && c.NODE_ENV === 'production') throw new ErrorApp(503, 'correo_no_configurado', 'El envío de correos todavía no está habilitado');
    const enviar = await bd.sistema(async (tx) => {
      const u = await una<{ correo: string }>(tx, 'SELECT correo FROM usuarios WHERE id=$1 AND correo_verificado_en IS NULL AND NOT es_demo', [s.userId]);
      return u ? mandarEnlace(tx, s.userId, u.correo, 'verificacion') : null;
    });
    await enviar?.();
    return { ok: true };
  });

  app.post('/auth/cambiar-clave', limite(10), async (req) => {
    const s = exigir(req);
    const d = z.object({ actual: z.string().max(128), nueva: clave }).parse(req.body);
    const u = await bd.sistema((tx) => una<{ clave_hash: string }>(tx, 'SELECT clave_hash FROM usuarios WHERE id=$1', [s.userId]));
    if (!u || !(await verificarClave(u.clave_hash, d.actual))) throw campo('actual', 'La contraseña actual no es correcta');
    const hash = await cifrarClave(d.nueva);
    await bd.sistema(async (tx) => {
      await tx.query('UPDATE usuarios SET clave_hash=$2 WHERE id=$1', [s.userId, hash]);
      await tx.query('DELETE FROM sesiones WHERE user_id=$1 AND token_hash<>$2', [s.userId, s.hash]); // cierra los demás dispositivos
    });
    return { ok: true };
  });
}
