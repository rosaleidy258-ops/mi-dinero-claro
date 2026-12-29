import { describe, expect, it } from 'vitest';
import { aCentavos, aTexto, dividir, formatear, interesMensual, leerImporte, participacion, porcentaje, proyectarDeuda, sumar, variacion } from '../../shared/dinero.ts';
import { diasDelMes, esFecha, hoyEn, ocurrencias, periodoAnterior, periodoDe, periodoSiguiente, sumarMeses } from '../../shared/fechas.ts';
import { clave, Transaccion, Cuenta } from '../../shared/esquemas.ts';

describe('dinero', () => {
  it('suma sin errores de coma flotante', () => {
    expect(sumar('0.10', '0.20')).toBe('0.30');
    expect(sumar(...Array(1000).fill('0.01'))).toBe('10.00');
    expect(sumar('9999999999999.99', '0.01')).toBe('10000000000000.00');
  });
  it('convierte ida y vuelta, incluidos negativos menores que 1', () => { for (const v of ['0.00', '-0.05', '1234.50', '-99.99']) expect(aTexto(aCentavos(v))).toBe(v); });
  it('rechaza importes ambiguos', () => { for (const v of ['', 'abc', '1.234', '1e5', '1,000', 'NaN']) expect(() => aCentavos(v)).toThrow(); });
  it('redondea a la mitad alejándose de cero', () => { expect(dividir(5n, 2n)).toBe(3n); expect(dividir(-5n, 2n)).toBe(-3n); expect(dividir(4n, 3n)).toBe(1n); });
  it('formatea en estilo dominicano', () => { expect(formatear('1234567.5')).toBe('RD$1,234,567.50'); expect(formatear('-50')).toBe('−RD$50.00'); expect(formatear('100', 'USD')).toBe('US$100.00'); expect(formatear('999.99')).toBe('RD$999.99'); });
  it('entiende lo que escribe la persona', () => { expect(leerImporte('RD$ 1,500.5')).toBe('1500.50'); expect(leerImporte('1500.')).toBe('1500.00'); expect(leerImporte('1.555')).toBeNull(); expect(leerImporte('')).toBeNull(); });
  it('porcentajes y variaciones', () => { expect(porcentaje('99.99', '100')).toBe(99); expect(porcentaje('5', '0')).toBe(0); expect(variacion('150', '100')).toBe(50); expect(variacion('10', '0')).toBeNull(); });
  it('interés mensual y amortización', () => {
    expect(interesMensual(aCentavos('84000'), '18')).toBe(126000n);
    // 1000 al 12 % con cuotas de 500: 10.00 + 5.10 + 0.15 de interés en 3 pagos
    expect(proyectarDeuda('1000', '12', '500')).toEqual({ posible: true, cuotas: 3, interesTotal: '15.25' });
    expect(proyectarDeuda('1000', null, '300')).toEqual({ posible: true, cuotas: 4, interesTotal: '0.00' });
    expect(proyectarDeuda('100000', '60', '1000').posible).toBe(false);
  });
});

describe('fechas', () => {
  it('quincenas dominicanas', () => {
    expect(periodoDe('quincenal', '2027-02-15')).toEqual({ inicio: '2027-02-01', fin: '2027-02-15' });
    expect(periodoDe('quincenal', '2028-02-16')).toEqual({ inicio: '2028-02-16', fin: '2028-02-29' });
    expect(periodoAnterior('quincenal', periodoDe('quincenal', '2027-01-03'))).toEqual({ inicio: '2026-12-16', fin: '2026-12-31' });
    expect(periodoSiguiente('mensual', periodoDe('mensual', '2026-12-31'))).toEqual({ inicio: '2027-01-01', fin: '2027-01-31' });
  });
  it('"hoy" depende de la zona: 2 a. m. UTC todavía es el día anterior en Santo Domingo', () => {
    const t = new Date('2027-03-01T02:00:00Z');
    expect(hoyEn('America/Santo_Domingo', t)).toBe('2027-02-28'); expect(hoyEn('UTC', t)).toBe('2027-03-01');
  });
  it('valida fechas reales', () => { expect(esFecha('2027-02-29')).toBe(false); expect(esFecha('2028-02-29')).toBe(true); expect(esFecha('2027-13-01')).toBe(false); expect(diasDelMes(2027, 4)).toBe(30); });
  it('el día 31 no se pierde al pasar por febrero', () => {
    expect(sumarMeses('2027-01-31', 1)).toBe('2027-02-28');
    expect(ocurrencias({ fecha_inicio: '2027-01-31', fecha_fin: null, frecuencia: 'mensual' }, '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });
  it('recurrencias', () => {
    const r = (frecuencia: any, fecha_inicio: string, d: string, h: string, fecha_fin: string | null = null) => ocurrencias({ fecha_inicio, fecha_fin, frecuencia }, d, h);
    expect(r('quincenal', '2027-01-15', '2027-01-01', '2027-02-28')).toEqual(['2027-01-15', '2027-01-31', '2027-02-15', '2027-02-28']);
    expect(r('quincenal', '2027-01-30', '2027-01-01', '2027-02-28')).toEqual(['2027-01-31', '2027-02-15', '2027-02-28']);
    expect(r('semanal', '2027-01-01', '2027-02-01', '2027-02-15')).toEqual(['2027-02-05', '2027-02-12']);
    expect(r('unica', '2027-01-10', '2027-01-10', '2027-01-10')).toEqual(['2027-01-10']);
    expect(r('anual', '2028-02-29', '2028-01-01', '2029-12-31')).toEqual(['2028-02-29', '2029-02-28']);
    expect(r('mensual', '2027-01-05', '2027-01-01', '2027-12-31', '2027-03-04')).toEqual(['2027-01-05', '2027-02-05']);
  });
});

describe('validaciones', () => {
  it('contraseñas', () => { expect(clave.safeParse('corta').success).toBe(false); expect(clave.safeParse('aaaaaaaaaaaa').success).toBe(false); expect(clave.safeParse('mi perro come pan').success).toBe(true); });
  it('importes: positivos, texto, máximo dos decimales', () => {
    const base = { tipo: 'gasto', fecha: '2027-01-01', descripcion: 'x', categoria_id: crypto.randomUUID(), cuenta_id: crypto.randomUUID(), metodo_pago: 'efectivo' };
    for (const m of ['0', '-5', '1.999', 5, '0.00', '1e3']) expect(Transaccion.safeParse({ ...base, monto: m }).success).toBe(false);
    expect(Transaccion.safeParse({ ...base, monto: '0.01' }).success).toBe(true);
  });
  it('una tarjeta nunca suma al disponible y su deuda es negativa', () => {
    expect(Cuenta.parse({ nombre: 'T', tipo: 'tarjeta', incluir_disponible: true, saldo_inicial: '-100' }).incluir_disponible).toBe(false);
    expect(Cuenta.safeParse({ nombre: 'T', tipo: 'tarjeta', saldo_inicial: '100' }).success).toBe(false);
  });
});

it('la participación redondea y el porcentaje de un límite no', () => {
  expect(participacion('2.00', '3.00')).toBe(67); expect(porcentaje('2.00', '3.00')).toBe(66);
  expect(participacion('0.00', '3.00')).toBe(0); expect(participacion('1.00', '0.00')).toBe(0);
});
