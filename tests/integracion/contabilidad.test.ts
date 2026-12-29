import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sumar } from '../../shared/dinero.ts';
import { HOY, montar, Persona, type Entorno } from './ayuda.ts';

let e: Entorno;
beforeAll(async () => { e = await montar(); });
afterAll(() => e.cerrar());
const nueva = () => new Persona(e).lista();
const MES = 'desde=2027-03-01&hasta=2027-03-31';

describe('balances y movimientos', () => {
  it('ingresos y gastos mueven el saldo; editar y borrar lo recalculan', async () => {
    const p = await nueva();
    await p.ok('POST', '/transacciones', await p.tx('ingreso', '20000.10'));
    const g = await p.ok('POST', '/transacciones', await p.tx('gasto', '3500.35'));
    expect(await p.saldo('Banco')).toBe('26499.75');
    const ef = await p.cuenta('Efectivo');
    await p.ok('PUT', `/transacciones/${g.id}`, await p.tx('gasto', '100.50', { cuenta_id: ef.id }));
    expect([await p.saldo('Banco'), await p.saldo('Efectivo')]).toEqual(['30000.10', '400.00']);
    await p.ok('DELETE', `/transacciones/${g.id}`);
    expect(await p.saldo('Efectivo')).toBe('500.50');
    const h = await p.ok('GET', `/historial?id=${g.id}`);
    expect(h.map((x: any) => x.accion)).toEqual(['eliminar', 'editar', 'crear']);
    expect(h[1].antes.monto).toBe(3500.35);
  });

  it('una transferencia mueve dinero entre cuentas sin contar como ingreso ni gasto', async () => {
    const p = await nueva(), [b, ef] = [await p.cuenta('Banco'), await p.cuenta('Efectivo')];
    const antes = (await p.ok('GET', '/panel')).posicion.saldo_total;
    const t = await p.ok('POST', '/transferencias', { monto: '2500', fecha: HOY, descripcion: 'Cajero', cuenta_origen_id: b.id, cuenta_destino_id: ef.id });
    expect([await p.saldo('Banco'), await p.saldo('Efectivo')]).toEqual(['7500.00', '3000.50']);
    const panel = await p.ok('GET', '/panel');
    expect(panel.posicion.saldo_total).toBe(antes);
    expect([panel.resumen.ingresos, panel.resumen.gastos]).toEqual(['0.00', '0.00']);
    expect((await p.ok('GET', '/movimientos')).total).toBe(1);
    expect((await p.ok('GET', `/movimientos?cuenta_id=${ef.id}`)).movimientos[0].efecto).toBe('2500.00');
    await p.ok('DELETE', `/transferencias/${t.id}`);
    expect(await p.saldo('Banco')).toBe('10000.00');
    expect((await p.pedir('POST', '/transferencias', { monto: '1', fecha: HOY, descripcion: 'x', cuenta_origen_id: b.id, cuenta_destino_id: b.id })).estado).toBe(400);
  });

  it('avisa antes de dejar una cuenta en negativo y no guarda nada hasta confirmar', async () => {
    const p = await nueva(), d = await p.tx('gasto', '10000.01');
    const r = await p.pedir('POST', '/transacciones', d);
    expect([r.estado, r.cuerpo.avisos[0].codigo]).toEqual([409, 'saldo_insuficiente']);
    expect(await p.saldo('Banco')).toBe('10000.00');
    await p.ok('POST', '/transacciones', { ...d, confirmar: true });
    expect(await p.saldo('Banco')).toBe('-0.01');
  });

  it('un doble envío no duplica y un movimiento idéntico pide confirmación', async () => {
    const p = await nueva(), d = await p.tx('gasto', '50', { clave_idempotencia: crypto.randomUUID() });
    const r = await Promise.all([1, 2, 3, 4].map(() => p.ok('POST', '/transacciones', d)));
    expect(new Set(r.map((x) => x.id)).size).toBe(1);
    expect(await p.saldo('Banco')).toBe('9950.00');
    const dup = await p.pedir('POST', '/transacciones', { ...d, clave_idempotencia: crypto.randomUUID() });
    expect(dup.cuerpo.avisos[0].codigo).toBe('posible_duplicado');
  });

  it('gastos simultáneos no burlan el control de saldo', async () => {
    const p = await nueva();
    const r = await Promise.all((await Promise.all(Array.from({ length: 6 }, () => p.tx('gasto', '4000')))).map((d) => p.pedir('POST', '/transacciones', d)));
    expect(r.filter((x) => x.estado === 201)).toHaveLength(2);
    expect(await p.saldo('Banco')).toBe('2000.00');
  });

  it('rechaza fechas futuras, categorías de otro tipo e importes inválidos', async () => {
    const p = await nueva();
    expect((await p.pedir('POST', '/transacciones', await p.tx('gasto', '5', { fecha: '2027-03-11' }))).cuerpo.campos.fecha).toMatch(/futura/);
    expect((await p.pedir('POST', '/transacciones', await p.tx('gasto', '5', { categoria_id: p.cats.get('Salario') }))).estado).toBe(400);
    expect((await p.pedir('POST', '/transacciones', await p.tx('gasto', '5.001'))).estado).toBe(400);
  });

  it('busca texto con comodines literales y filtra', async () => {
    const p = await nueva();
    await p.ok('POST', '/transacciones', await p.tx('gasto', '10', { descripcion: 'Colmado 100% criollo' }));
    await p.ok('POST', '/transacciones', await p.tx('gasto', '20', { descripcion: 'Farmacia' }));
    expect((await p.ok('GET', '/movimientos?q=' + encodeURIComponent('%'))).total).toBe(1);
    expect((await p.ok('GET', '/movimientos?q=farm&tipo=gasto')).gastos).toBe('20.00');
    expect((await p.ok('GET', '/movimientos?hasta=2027-03-09')).total).toBe(0);
  });

  it('comprar con tarjeta es gasto; pagarla es transferencia (sin doble conteo)', async () => {
    const p = await nueva();
    const t = await p.ok('POST', '/cuentas', { nombre: 'Visa', tipo: 'tarjeta', limite_credito: '3000' });
    await p.ok('POST', '/transacciones', await p.tx('gasto', '1200', { cuenta_id: t.id, metodo_pago: 'tarjeta_credito' }));
    await p.ok('POST', '/transferencias', { monto: '1200', fecha: HOY, descripcion: 'Pago Visa', cuenta_origen_id: (await p.cuenta('Banco')).id, cuenta_destino_id: t.id });
    const x = await p.ok('GET', '/panel');
    expect([x.resumen.gastos, x.posicion.tarjetas, x.posicion.saldo_total, x.posicion.patrimonio]).toEqual(['1200.00', '0.00', '9300.50', '9300.50']);
    expect((await p.pedir('POST', '/transacciones', await p.tx('gasto', '3000.01', { cuenta_id: t.id }))).cuerpo.avisos[0].codigo).toBe('limite_credito');
  });

  it('no permite borrar ni archivar cuentas que alterarían los totales', async () => {
    const p = await nueva(), b = await p.cuenta('Banco');
    expect((await p.pedir('POST', `/cuentas/${b.id}/archivar`)).cuerpo.error).toBe('cuenta_con_saldo');
    await p.ok('POST', '/transacciones', await p.tx('gasto', '1'));
    expect((await p.pedir('DELETE', `/cuentas/${b.id}`)).cuerpo.error).toBe('cuenta_en_uso');
  });
});

describe('deudas', () => {
  it('separa capital e interés: solo el interés es gasto', async () => {
    const p = await nueva(), b = await p.cuenta('Banco');
    const d = await p.ok('POST', '/deudas', { acreedor: 'Coop', saldo_inicial: '8000', saldo_registro: '6000', tasa_anual: '24', cuota: '1000', fecha_inicio: '2026-01-10', proxima_cuota: '2027-03-15' });
    expect((await p.ok('GET', `/deudas/${d.id}`)).interes_sugerido).toBe('120.00');
    const g = await p.ok('POST', `/deudas/${d.id}/pagos`, { cuenta_id: b.id, fecha: HOY, monto: '1000', interes: '120' });
    const x = await p.ok('GET', `/deudas/${d.id}`), panel = await p.ok('GET', '/panel');
    expect([x.pendiente, x.progreso, x.interes_pagado]).toEqual(['5120.00', 36, '120.00']);
    expect(await p.saldo('Banco')).toBe('9000.00');
    expect([panel.resumen.gastos, panel.resumen.capital_deudas, panel.posicion.patrimonio]).toEqual(['120.00', '880.00', '4380.50']);
    const cal = await p.ok('GET', '/calendario?desde=2027-03-01&hasta=2027-04-30');
    expect(cal.map((c: any) => [c.fecha, c.estado])).toEqual([['2027-03-15', 'pagado'], ['2027-04-15', 'pendiente']]);
    await p.ok('DELETE', `/deudas/${d.id}/pagos/${g.id}`);
    expect([await p.saldo('Banco'), (await p.ok('GET', `/deudas/${d.id}`)).pendiente]).toEqual(['10000.00', '6000.00']);
    expect((await p.ok('GET', '/calendario?desde=2027-03-01&hasta=2027-03-31'))[0].estado).toBe('pendiente');
  });
  it('acepta pagos parciales, rechaza sobrepagos y cierra las cuotas al saldar', async () => {
    const p = await nueva(), b = await p.cuenta('Banco');
    const d = await p.ok('POST', '/deudas', { acreedor: 'Tía', saldo_inicial: '3000', saldo_registro: '3000', cuota: '1000', fecha_inicio: HOY, proxima_cuota: '2027-03-20' });
    await p.ok('POST', `/deudas/${d.id}/pagos`, { cuenta_id: b.id, fecha: HOY, monto: '400' });
    expect((await p.ok('GET', '/calendario?desde=2027-03-01&hasta=2027-03-31'))[0].estado).toBe('pendiente');
    expect((await p.pedir('POST', `/deudas/${d.id}/pagos`, { cuenta_id: b.id, fecha: HOY, monto: '2600.01' })).estado).toBe(400);
    expect((await p.pedir('POST', `/deudas/${d.id}/pagos`, { cuenta_id: b.id, fecha: HOY, monto: '10', interes: '11' })).estado).toBe(400);
    await p.ok('POST', `/deudas/${d.id}/pagos`, { cuenta_id: b.id, fecha: HOY, monto: '2600' });
    expect((await p.ok('GET', `/deudas/${d.id}`)).saldada).toBe(true);
    expect((await p.ok('GET', '/calendario?desde=2027-03-01&hasta=2027-12-31')).filter((c: any) => c.estado === 'pendiente')).toHaveLength(0);
  });
  it('un préstamo recibido aumenta la cuenta, no los ingresos ni el patrimonio', async () => {
    const p = await nueva(), b = await p.cuenta('Banco');
    await p.ok('POST', '/deudas', { acreedor: 'Banco X', saldo_inicial: '5000', saldo_registro: '5000', fecha_inicio: HOY, cuenta_desembolso_id: b.id });
    const x = await p.ok('GET', '/panel');
    expect([await p.saldo('Banco'), x.resumen.ingresos, x.posicion.patrimonio]).toEqual(['15000.00', '0.00', '10500.50']);
  });
});

describe('metas de ahorro', () => {
  it('apartar reduce el disponible, no el saldo ni el patrimonio', async () => {
    const p = await nueva(), b = await p.cuenta('Banco');
    const m = await p.ok('POST', '/metas', { nombre: 'Fondo', tipo: 'emergencia', monto_objetivo: '6000', fecha_limite: '2027-04-30', cuenta_id: b.id });
    await p.ok('POST', `/metas/${m.id}/aportes`, { tipo: 'aporte', monto: '1500', fecha: HOY });
    const x = await p.ok('GET', '/panel');
    expect([x.posicion.saldo_total, x.posicion.disponible, x.posicion.patrimonio, x.resumen.gastos, x.resumen.aportes_metas]).toEqual(['10500.50', '9000.50', '10500.50', '0.00', '1500.00']);
    const g = await p.ok('GET', `/metas/${m.id}`);
    expect([g.porcentaje, g.faltante]).toEqual([25, '4500.00']);
    expect(g.sugerencia).toEqual({ quincenas: 4, quincenal: '1125.00', mensual: '2250.00' });
    expect((await p.pedir('POST', `/metas/${m.id}/aportes`, { tipo: 'aporte', monto: '9000', fecha: HOY })).estado).toBe(400);
    expect((await p.pedir('POST', `/metas/${m.id}/aportes`, { tipo: 'retiro', monto: '1500.01', fecha: HOY })).estado).toBe(400);
  });
  it('aportar desde otra cuenta crea una transferencia enlazada que solo se cambia desde la meta', async () => {
    const p = await nueva(), b = await p.cuenta('Banco');
    const a = await p.ok('POST', '/cuentas', { nombre: 'Ahorro', tipo: 'ahorro' });
    const m = await p.ok('POST', '/metas', { nombre: 'Viaje', tipo: 'viaje', monto_objetivo: '5000', cuenta_id: a.id });
    const ap = await p.ok('POST', `/metas/${m.id}/aportes`, { tipo: 'aporte', monto: '2000', fecha: HOY, otra_cuenta_id: b.id });
    const x = await p.ok('GET', '/panel');
    expect([await p.saldo('Banco'), await p.saldo('Ahorro'), x.posicion.disponible, x.posicion.saldo_total]).toEqual(['8000.00', '2000.00', '8500.50', '10500.50']);
    const t = (await p.ok('GET', '/movimientos?tipo=transferencia')).movimientos[0];
    expect((await p.pedir('DELETE', `/transferencias/${t.id}`)).cuerpo.error).toBe('transferencia_de_meta');
    await p.ok('DELETE', `/metas/${m.id}/aportes/${ap.id}`);
    expect([await p.saldo('Banco'), await p.saldo('Ahorro')]).toEqual(['10000.00', '0.00']);
  });
});

describe('presupuestos, recordatorios y avisos', () => {
  it('calcula uso, estados y copia al período siguiente', async () => {
    const p = await nueva(), sup = p.cats.get('Supermercado')!, tra = p.cats.get('Transporte')!;
    await p.ok('PUT', '/presupuestos', { periodicidad: 'quincenal', fecha: HOY, monto_total: '5000', categorias: [{ categoria_id: sup, limite: '1000' }, { categoria_id: tra, limite: '500' }] });
    await p.ok('POST', '/transacciones', await p.tx('gasto', '800', { fecha: '2027-03-01' }));
    await p.ok('POST', '/transacciones', await p.tx('gasto', '500.01', { categoria_id: tra, fecha: '2027-03-05' }));
    await p.ok('POST', '/transacciones', await p.tx('gasto', '999', { fecha: '2027-02-28' }));
    const { presupuesto: b } = await p.ok('GET', `/presupuestos?periodicidad=quincenal&fecha=${HOY}`);
    expect([b.gastado, b.restante, b.porcentaje, b.estado, b.proyectado]).toEqual(['1300.01', '3699.99', 26, 'bien', '1950.02']);
    expect(Object.fromEntries(b.categorias.map((c: any) => [c.nombre, [c.porcentaje, c.estado]]))).toEqual({ Supermercado: [80, 'alerta'], Transporte: [100, 'excedido'] });
    expect((await p.pedir('PUT', '/presupuestos', { periodicidad: 'mensual', fecha: HOY, monto_total: '100', categorias: [{ categoria_id: sup, limite: '101' }] })).estado).toBe(400);
    await p.ok('POST', '/presupuestos/copiar', { periodicidad: 'quincenal', fecha: '2027-03-16' });
    expect((await p.ok('GET', '/presupuestos?periodicidad=quincenal&fecha=2027-03-20')).presupuesto).toMatchObject({ inicio: '2027-03-16', fin: '2027-03-31', gastado: '0.00', monto_total: '5000.00' });
    const n1 = await p.ok('GET', '/notificaciones'), n2 = await p.ok('GET', '/notificaciones');
    expect(n1.filter((x: any) => x.tipo === 'presupuesto')).toHaveLength(2);
    expect(n2).toHaveLength(n1.length);
  });
  it('pagar un recordatorio crea su gasto, deshacer lo revierte, y vencido se calcula solo', async () => {
    const p = await nueva(), b = await p.cuenta('Banco');
    const r = await p.ok('POST', '/recordatorios', { nombre: 'Alquiler', tipo: 'alquiler', monto: '3000', fecha_inicio: '2027-02-05', frecuencia: 'mensual' });
    const cal = () => p.ok('GET', '/calendario?desde=2027-02-01&hasta=2027-04-30').then((l: any[]) => l.map((c) => c.estado));
    expect(await cal()).toEqual(['vencido', 'vencido', 'pendiente']);
    const pagar = { fecha: '2027-03-05', modo: 'gasto', cuenta_id: b.id, categoria_id: p.cats.get('Vivienda') };
    await p.ok('POST', `/recordatorios/${r.id}/resolver`, pagar);
    expect((await p.pedir('POST', `/recordatorios/${r.id}/resolver`, pagar)).cuerpo.error).toBe('ya_resuelto');
    expect((await p.pedir('POST', `/recordatorios/${r.id}/resolver`, { ...pagar, fecha: '2027-03-06' })).estado).toBe(400);
    expect([await cal(), await p.saldo('Banco')]).toEqual([['vencido', 'pagado', 'pendiente'], '7000.00']);
    await p.ok('POST', `/recordatorios/${r.id}/deshacer`, { fecha: '2027-03-05' });
    expect([await cal(), await p.saldo('Banco')]).toEqual([['vencido', 'vencido', 'pendiente'], '10000.00']);
    // Al borrar el movimiento desde la lista, el compromiso vuelve a pendiente
    await p.ok('POST', `/recordatorios/${r.id}/resolver`, pagar);
    await p.ok('DELETE', `/transacciones/${(await p.ok('GET', '/movimientos?q=Alquiler')).movimientos[0].id}`);
    expect(await cal()).toEqual(['vencido', 'vencido', 'pendiente']);
    expect((await p.ok('GET', '/panel?periodo=mensual')).compromisos).toMatchObject({ total: '6000.00', cantidad: 2, vencidos: 2 });
  });
  it('la proyección descuenta compromisos y gasto promedio, y separa los ingresos esperados', async () => {
    const p = await nueva();
    await p.ok('POST', '/recordatorios', { nombre: 'Luz', tipo: 'electricidad', monto: '1000', fecha_inicio: '2027-03-12', frecuencia: 'unica' });
    await p.ok('POST', '/transacciones', await p.tx('gasto', '1000', { fecha: '2027-03-01' }));
    // 10 días de historia → 100/día × 5 días restantes; un cobro de 20,000 el día 15
    expect((await p.ok('GET', '/panel?periodo=quincenal')).proyeccion).toMatchObject({ fin: '2027-03-15', disponible: '9500.50', compromisos: '1000.00', gasto_diario: '100.00', gasto_estimado: '500.00', sin_ingresos: '8000.50', con_ingresos: '28000.50' });
  });
});

describe('reportes', () => {
  it('coinciden con los movimientos en pantalla, CSV, Excel y PDF', async () => {
    const p = await (await nueva()).premium(), b = await p.cuenta('Banco'), ef = await p.cuenta('Efectivo');
    await p.ok('POST', '/transacciones', await p.tx('ingreso', '20000', { fecha: '2027-03-01' }));
    await p.ok('POST', '/transacciones', await p.tx('gasto', '1234.56', { descripcion: '=SUMA(A1), "raro"' }));
    await p.ok('POST', '/transacciones', await p.tx('gasto', '765.44', { categoria_id: p.cats.get('Salud'), fecha: '2027-03-31' > HOY ? HOY : '2027-03-31' }));
    await p.ok('POST', '/transacciones', await p.tx('gasto', '1000', { fecha: '2027-02-28' }));
    await p.ok('POST', '/transferencias', { monto: '300', fecha: HOY, descripcion: 'Cajero', cuenta_origen_id: b.id, cuenta_destino_id: ef.id });
    const d = await p.ok('POST', '/deudas', { acreedor: 'Coop', saldo_inicial: '5000', saldo_registro: '5000', fecha_inicio: '2027-01-01' });
    await p.ok('POST', `/deudas/${d.id}/pagos`, { cuenta_id: b.id, fecha: HOY, monto: '600', interes: '100' });
    const r = await p.ok('GET', `/reportes?${MES}`);
    expect(r.resumen).toEqual({ ingresos: '20000.00', gastos: '2100.00', ahorro: '17900.00', capital_deudas: '500.00', aportes_metas: '0.00' });
    expect(r.anterior).toMatchObject({ inicio: '2027-02-01', fin: '2027-02-28', resumen: { gastos: '1000.00' } });
    expect(r.variacion.gastos).toBe(110);
    expect(sumar(...r.gastos.map((c: any) => c.total))).toBe(r.resumen.gastos);
    expect(sumar(...r.evolucion.map((c: any) => c.gastos))).toBe(r.resumen.gastos);
    // Suma independiente desde la lista de movimientos
    const m = await p.ok('GET', `/movimientos?${MES}`);
    expect(sumar(...m.movimientos.filter((x: any) => x.tipo === 'gasto').map((x: any) => x.monto))).toBe('2100.00');
    const csv = (await p.pedir('GET', `/reportes/exportar?${MES}&formato=csv`)).cuerpo.toString('utf8') as string;
    expect(csv).toContain(`"'=SUMA(A1), ""raro"""`);
    expect(csv.trim().split('\r\n')).toHaveLength(1 + m.total);
    const x = unzipSync(new Uint8Array((await p.pedir('GET', `/reportes/exportar?${MES}&formato=xlsx`)).cuerpo));
    expect(strFromU8(x['xl/worksheets/sheet1.xml']!)).toContain('<v>2100.00</v>');
    expect((await p.pedir('GET', `/reportes/exportar?${MES}&formato=pdf`)).cuerpo.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('demostración', () => {
  it('es una cuenta aparte, marcada, coherente y con saldo positivo', async () => {
    const p = new Persona(e);
    await p.ok('POST', '/auth/demo', {});
    expect((await p.ok('GET', '/sesion')).usuario.es_demo).toBe(true);
    const { cuentas, posicion } = await p.ok('GET', '/cuentas');
    for (const c of cuentas) if (c.tipo !== 'tarjeta') expect(Number(c.saldo), c.nombre).toBeGreaterThan(0);
    expect(Number(posicion.disponible)).toBeGreaterThan(0);
    const r = await p.ok('GET', '/reportes?desde=2026-10-01&hasta=2027-03-31');
    expect(sumar(...r.gastos.map((c: any) => c.total))).toBe(r.resumen.gastos);
  });
});
