import { mkdir, writeFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';
import type { Config } from './config.ts';

export interface Correo { para: string; asunto: string; texto: string }
export interface Cartero { configurado: boolean; enviar(c: Correo): Promise<void> }

export function crearCartero(c: Config): Cartero {
  if (c.SMTP_URL) {
    const t = nodemailer.createTransport(c.SMTP_URL);
    const from = c.CORREO_REMITENTE ?? 'Mi Dinero Claro <no-responder@localhost>';
    return { configurado: true, enviar: async (m) => { await t.sendMail({ from, to: m.para, subject: m.asunto, text: m.texto }); } };
  }
  return {
    configurado: false,
    enviar: async (m) => {
      if (c.NODE_ENV === 'production') throw new Error('SMTP no configurado: el correo no se envió');
      // En desarrollo los correos quedan como archivos para poder probar los enlaces.
      await mkdir('.correos', { recursive: true });
      await writeFile(`.correos/${Date.now()}-${m.para.replace(/[^a-z0-9.@-]/g, '_')}.txt`, `Para: ${m.para}\nAsunto: ${m.asunto}\n\n${m.texto}\n`);
    },
  };
}
