import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { noEncontrado } from '../errores.ts';
export const idDe = (req: FastifyRequest, nombre = 'id'): string => {
  const r = z.uuid().safeParse((req.params as Record<string, string>)[nombre]);
  if (!r.success) throw noEncontrado();
  return r.data;
};
