/**
 * Dinero exacto. Internamente todo son centavos en BigInt; nunca `number`.
 * En la API y la base de datos viaja como texto decimal ("1234.50").
 */
export type Centavos = bigint;

export function aCentavos(valor: string): Centavos {
  const m = /^(-?)(\d{1,16})(?:\.(\d{1,2}))?$/.exec(valor);
  if (!m) throw new RangeError(`Importe no válido: ${valor}`);
  const abs = BigInt(m[2]!) * 100n + BigInt((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -abs : abs;
}

export function aTexto(c: Centavos): string {
  const abs = c < 0n ? -c : c;
  return `${c < 0n ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

export const sumar = (...v: string[]): string => aTexto(v.reduce((s, x) => s + aCentavos(x), 0n));
export const restar = (a: string, b: string): string => aTexto(aCentavos(a) - aCentavos(b));
export const comparar = (a: string, b: string): number => {
  const d = aCentavos(a) - aCentavos(b);
  return d < 0n ? -1 : d > 0n ? 1 : 0;
};
export const esNegativo = (a: string): boolean => aCentavos(a) < 0n;

/** División entera con redondeo a la mitad, alejándose de cero. */
export function dividir(n: bigint, d: bigint): bigint {
  const neg = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n, ad = d < 0n ? -d : d;
  const q = (an * 2n + ad) / (ad * 2n);
  return neg ? -q : q;
}

/** parte / total en porcentaje entero, hacia abajo (99.9 % no se muestra como 100 %). */
export function porcentaje(parte: string, total: string): number {
  const t = aCentavos(total);
  if (t <= 0n) return 0;
  const p = aCentavos(parte);
  return p <= 0n ? 0 : Number((p * 100n) / t);
}
/** Participación en un total, redondeada: para repartos por categoría. */
export function participacion(parte: string, total: string): number {
  const t = aCentavos(total), p = aCentavos(parte);
  return t <= 0n || p <= 0n ? 0 : Number((p * 200n + t) / (t * 2n));
}

/** Variación porcentual con un decimal, o null si no hay base de comparación. */
export function variacion(actual: string, anterior: string): number | null {
  const b = aCentavos(anterior);
  if (b <= 0n) return null;
  return Number(dividir((aCentavos(actual) - b) * 1000n, b)) / 10;
}

/** Interés de un mes sobre saldo insoluto. `tasaAnual` en %, hasta 4 decimales. */
export function interesMensual(saldo: Centavos, tasaAnual: string): Centavos {
  const m = /^(\d+)(?:\.(\d{1,4}))?$/.exec(tasaAnual);
  if (!m) throw new RangeError('Tasa no válida');
  const tasa = BigInt(m[1]!) * 10000n + BigInt((m[2] ?? '').padEnd(4, '0'));
  return dividir(saldo * tasa, 12n * 100n * 10000n);
}

export interface ProyeccionDeuda { posible: boolean; cuotas: number; interesTotal: string; motivo?: string }

/** Estimación con cuota y tasa constantes. No es una promesa: cargos, mora o cambios de tasa la alteran. */
export function proyectarDeuda(pendiente: string, tasaAnual: string | null, cuota: string): ProyeccionDeuda {
  let saldo = aCentavos(pendiente);
  const c = aCentavos(cuota);
  let interes = 0n, n = 0;
  while (saldo > 0n) {
    const i = tasaAnual ? interesMensual(saldo, tasaAnual) : 0n;
    if (c <= i) return { posible: false, cuotas: 0, interesTotal: '0.00', motivo: 'La cuota no cubre los intereses del mes' };
    if (++n > 600) return { posible: false, cuotas: 0, interesTotal: '0.00', motivo: 'Tomaría más de 50 años' };
    interes += i;
    saldo = saldo + i - c;
  }
  return { posible: true, cuotas: n, interesTotal: aTexto(interes) };
}

/** Convierte lo que escribe una persona ("1,234.5", "RD$ 1,200") a texto decimal, o null. */
export function leerImporte(entrada: string): string | null {
  const s = entrada.replace(/[^\d.,-]/g, '').replace(/,/g, '');
  return /^-?\d{1,16}(\.\d{0,2})?$/.test(s) ? aTexto(aCentavos(s.replace(/\.$/, ''))) : null;
}

const SIMBOLOS: Record<string, string> = { DOP: 'RD$', USD: 'US$', EUR: '€', MXN: 'MX$', COP: 'COL$' };
/** Formato dominicano: RD$1,234.50. Sin pasar por Number, así que es exacto a cualquier escala. */
export function formatear(valor: string, moneda = 'DOP', opciones: { centavos?: boolean } = {}): string {
  const t = aTexto(aCentavos(valor));
  const neg = t.startsWith('-');
  const [ent, dec] = t.replace('-', '').split('.') as [string, string];
  const miles = ent.replace(/\B(?=(\d{3})+$)/g, ',');
  return `${neg ? '−' : ''}${SIMBOLOS[moneda] ?? moneda + ' '}${miles}${opciones.centavos === false ? '' : '.' + dec}`;
}
