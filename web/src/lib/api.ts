export class ErrorApi extends Error {
  estado: number; codigo: string; campos: Record<string, string>; avisos: { codigo: string; mensaje: string }[]; referencia: string | undefined;
  constructor(estado: number, c: { error?: string; mensaje?: string; campos?: Record<string, string>; avisos?: { codigo: string; mensaje: string }[]; referencia?: string }) {
    super(c.mensaje ?? 'No se pudo completar la solicitud');
    this.estado = estado; this.codigo = c.error ?? 'desconocido'; this.campos = c.campos ?? {}; this.avisos = c.avisos ?? []; this.referencia = c.referencia;
  }
}
export type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function api<T = unknown>(metodo: Metodo, url: string, cuerpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api' + url, { method: metodo, credentials: 'same-origin', headers: { 'X-MDC': '1', ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(cuerpo !== undefined ? { body: JSON.stringify(cuerpo) } : {}) });
  } catch { throw new ErrorApi(0, { error: 'sin_conexion', mensaje: 'Sin conexión. Revisa tu internet; no se guardó nada.' }); }
  const datos = r.headers.get('content-type')?.includes('json') ? await r.json() : {};
  if (!r.ok) {
    if (r.status === 401 && datos.error === 'sin_sesion') window.dispatchEvent(new Event('mdc:sin-sesion'));
    throw new ErrorApi(r.status, datos);
  }
  return datos as T;
}

export async function descargar(url: string): Promise<void> {
  const r = await fetch('/api' + url, { credentials: 'same-origin' });
  if (!r.ok) throw new ErrorApi(r.status, await r.json().catch(() => ({})));
  const nombre = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'archivo';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob()); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
export const consulta = (o: Record<string, string | number | undefined | null>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  return p.size ? `?${p}` : '';
};
