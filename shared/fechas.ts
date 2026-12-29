/** Fechas civiles como texto YYYY-MM-DD. La zona horaria solo interviene al preguntar "¿qué día es hoy?". */
export type Fecha = string;
export interface Rango { inicio: Fecha; fin: Fecha }

export function hoyEn(zona: string, ahora = new Date()): Fecha {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}
const partes = (f: Fecha) => f.split('-').map(Number) as [number, number, number];
const armar = (a: number, m: number, d: number): Fecha =>
  `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export function esFecha(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [a, m, d] = partes(s);
  return a >= 1900 && a <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= diasDelMes(a, m);
}
export const diasDelMes = (a: number, m: number): number => new Date(Date.UTC(a, m, 0)).getUTCDate();

export function sumarDias(f: Fecha, n: number): Fecha {
  const [a, m, d] = partes(f);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
/** Suma meses respetando `diaBase` (31 de enero + 1 mes = 28/29 de febrero, + 2 = 31 de marzo). */
export function sumarMeses(f: Fecha, n: number, diaBase?: number): Fecha {
  const [a, m, d] = partes(f);
  const t = a * 12 + (m - 1) + n;
  const na = Math.floor(t / 12), nm = (t % 12) + 1;
  return armar(na, nm, Math.min(diaBase ?? d, diasDelMes(na, nm)));
}
export function diasEntre(a: Fecha, b: Fecha): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export type TipoPeriodo = 'mensual' | 'quincenal';
/** Quincenas dominicanas: del 1 al 15 y del 16 al último día del mes. */
export function periodoDe(tipo: TipoPeriodo, f: Fecha): Rango {
  const [a, m, d] = partes(f);
  if (tipo === 'mensual') return { inicio: armar(a, m, 1), fin: armar(a, m, diasDelMes(a, m)) };
  return d <= 15 ? { inicio: armar(a, m, 1), fin: armar(a, m, 15) } : { inicio: armar(a, m, 16), fin: armar(a, m, diasDelMes(a, m)) };
}
export const periodoAnterior = (tipo: TipoPeriodo, r: Rango): Rango => periodoDe(tipo, sumarDias(r.inicio, -1));
export const periodoSiguiente = (tipo: TipoPeriodo, r: Rango): Rango => periodoDe(tipo, sumarDias(r.fin, 1));

export type Frecuencia = 'unica' | 'semanal' | 'quincenal' | 'mensual' | 'bimestral' | 'trimestral' | 'anual';
const MESES: Partial<Record<Frecuencia, number>> = { mensual: 1, bimestral: 2, trimestral: 3, anual: 12 };

/** Fechas en que vence un compromiso dentro de [desde, hasta]. */
export function ocurrencias(r: { fecha_inicio: Fecha; fecha_fin: Fecha | null; frecuencia: Frecuencia }, desde: Fecha, hasta: Fecha): Fecha[] {
  const tope = r.fecha_fin && r.fecha_fin < hasta ? r.fecha_fin : hasta;
  const out: Fecha[] = [];
  const agrega = (f: Fecha) => { if (f >= desde && f <= tope) out.push(f); };
  if (r.frecuencia === 'unica') { agrega(r.fecha_inicio); return out; }
  if (r.frecuencia === 'semanal') {
    const salto = Math.max(0, Math.ceil(diasEntre(r.fecha_inicio, desde) / 7));
    for (let f = sumarDias(r.fecha_inicio, salto * 7); f <= tope; f = sumarDias(f, 7)) agrega(f);
    return out;
  }
  if (r.frecuencia === 'quincenal') {
    // Dos veces al mes: el día D (1–15) y D+15; el 15 empareja con el último día del mes.
    const [a, m, d] = partes(r.fecha_inicio);
    const uno = d > 15 ? Math.min(d - 15, 15) : d;
    const dos = uno === 15 ? 31 : uno + 15;
    for (let i = 0; ; i++) {
      const base = sumarMeses(armar(a, m, 1), i);
      if (base > tope) break;
      for (const dia of [uno, dos]) {
        const f = sumarMeses(base, 0, dia);
        if (f >= r.fecha_inicio) agrega(f);
      }
    }
    return out;
  }
  const paso = MESES[r.frecuencia]!, dia = partes(r.fecha_inicio)[2];
  for (let i = 0; ; i += paso) {
    const f = sumarMeses(r.fecha_inicio, i, dia);
    if (f > tope) break;
    agrega(f);
  }
  return out;
}

const LOC: Record<string, string> = { es: 'es-DO', en: 'en-US' };
export function fechaLarga(f: Fecha, idioma = 'es', op: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  return new Intl.DateTimeFormat(LOC[idioma], { ...op, timeZone: 'UTC' }).format(new Date(f + 'T00:00:00Z'));
}
/** Formato corto dominicano: 05/03/2027 */
export const fechaCorta = (f: Fecha): string => f.split('-').reverse().join('/');
