export class ErrorApp extends Error {
  estado: number; codigo: string; extra: Record<string, unknown> | undefined;
  constructor(estado: number, codigo: string, mensaje: string, extra?: Record<string, unknown>) {
    super(mensaje); this.estado = estado; this.codigo = codigo; this.extra = extra;
  }
}
export const noEncontrado = (que = 'Ese registro') => new ErrorApp(404, 'no_encontrado', `${que} no existe o fue eliminado`);
export const conflicto = (codigo: string, msg: string, extra?: Record<string, unknown>) => new ErrorApp(409, codigo, msg, extra);
export const campo = (nombre: string, msg: string) => new ErrorApp(400, 'validacion', msg, { campos: { [nombre]: msg } });
