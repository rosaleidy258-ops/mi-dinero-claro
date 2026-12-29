/** Cuenta de demostración: datos ficticios, siempre en un usuario aparte marcado `es_demo`, que se borra a las 24 h. */
import { randomBytes, randomUUID } from 'node:crypto';
import { aCentavos, aTexto } from '../../shared/dinero.ts';
import { diasDelMes, periodoDe, sumarDias, sumarMeses, type Fecha } from '../../shared/fechas.ts';
import { filas, una, type BD } from '../db.ts';
import { cifrarClave } from '../seguridad.ts';
import { crearUsuario } from './alta.ts';
import { compromisos, crearTransaccion, crearTransferencia, pagarDeuda } from './dominio.ts';

export async function crearDemo(bd: BD, hoy: Fecha): Promise<string> {
  const hash = await cifrarClave(randomBytes(24).toString('hex'));
  const id = await bd.sistema((tx) => crearUsuario(tx, { correo: `demo-${randomUUID()}@demo.invalid`, hash, nombre: 'Persona de ejemplo', demo: true }));
  await bd.usuario(id, async (tx) => {
    const nada = () => {};
    await tx.query("UPDATE perfiles SET onboarding_completo=true, ingreso_estimado='32500.00', frecuencia_ingreso='quincenal' WHERE user_id=$1", [id]);
    const cuenta = async (n: string, t: string, inst: string | null, s: string, disp: boolean, lim: string | null = null) =>
      (await una<{ id: string }>(tx, 'INSERT INTO cuentas (user_id,nombre,tipo,institucion,moneda,saldo_inicial,incluir_disponible,limite_credito) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [id, n, t, inst, 'DOP', s, disp, lim]))!.id;
    const nomina = await cuenta('Cuenta de nómina', 'banco', 'Banco de ejemplo', '18500.00', true);
    const efectivo = await cuenta('Efectivo', 'efectivo', null, '4200.00', true);
    const ahorro = await cuenta('Ahorros', 'ahorro', 'Cooperativa de ejemplo', '35000.00', false);
    const tarjeta = await cuenta('Tarjeta de crédito', 'tarjeta', 'Banco de ejemplo', '-6400.00', false, '60000.00');
    const cat = new Map((await filas<{ id: string; nombre: string }>(tx, 'SELECT id,nombre FROM categorias WHERE user_id=$1', [id])).map((c) => [c.nombre, c.id]));

    const inicio = sumarMeses(periodoDe('mensual', hoy).inicio, -5);
    let semilla = 7;
    const azar = (a: number, b: number) => { semilla = (semilla * 48271) % 2147483647; return a + (semilla % (b - a + 1)); };
    const mov = (tipo: 'ingreso' | 'gasto', f: Fecha, pesos: number, d: string, c: string, cu: string, m: string) => f > hoy ? Promise.resolve('') :
      crearTransaccion(tx, id, { tipo, monto: aTexto(BigInt(pesos) * 100n), fecha: f, descripcion: d, categoria_id: cat.get(c)!, cuenta_id: cu, metodo_pago: m, notas: null }, nada);

    const rec = async (n: string, t: string, m: string, f: Fecha, c: string) =>
      (await una<{ id: string }>(tx, "INSERT INTO recordatorios (user_id,nombre,tipo,monto,fecha_inicio,frecuencia,cuenta_id,categoria_id) VALUES ($1,$2,$3,$4,$5,'mensual',$6,$7) RETURNING id", [id, n, t, m, f, nomina, cat.get(c)]))!.id;
    const dia = (n: number) => sumarDias(inicio, n - 1);
    await rec('Alquiler', 'alquiler', '14500.00', dia(5), 'Vivienda');
    await rec('Electricidad', 'electricidad', '2850.00', dia(12), 'Electricidad y agua');
    await rec('Agua', 'agua', '450.00', dia(18), 'Electricidad y agua');
    await rec('Teléfono e internet', 'telefono', '2195.00', dia(22), 'Teléfono e internet');

    const deuda = (await una<{ id: string }>(tx, `INSERT INTO deudas (user_id,acreedor,descripcion,saldo_inicial,saldo_registro,tasa_anual,cuota,fecha_inicio,fecha_vencimiento)
      VALUES ($1,'Cooperativa de ejemplo','Préstamo para arreglos de la casa','120000.00','84000.00','18','5200.00',$2,$3) RETURNING id`, [id, inicio, sumarMeses(inicio, 22)]))!.id;
    await tx.query("INSERT INTO recordatorios (user_id,nombre,tipo,monto,fecha_inicio,frecuencia,deuda_id,cuenta_id) VALUES ($1,'Cuota Cooperativa de ejemplo','prestamo','5200.00',$2,'mensual',$3,$4)", [id, dia(27), deuda, nomina]);

    const metaE = (await una<{ id: string }>(tx, "INSERT INTO metas_ahorro (user_id,nombre,tipo,monto_objetivo,fecha_limite,cuenta_id) VALUES ($1,'Fondo de emergencia','emergencia','90000.00',$2,$3) RETURNING id", [id, sumarMeses(hoy, 14), ahorro]))!.id;
    const metaV = (await una<{ id: string }>(tx, "INSERT INTO metas_ahorro (user_id,nombre,tipo,monto_objetivo,fecha_limite,cuenta_id) VALUES ($1,'Viaje a Samaná','viaje','25000.00',$2,$3) RETURNING id", [id, sumarMeses(hoy, 5), ahorro]))!.id;
    await tx.query("INSERT INTO aportes_ahorro (user_id,meta_id,tipo,monto,fecha) VALUES ($1,$2,'aporte','28000.00',$3)", [id, metaE, inicio]);

    for (let i = 0; i < 6; i++) {
      const m = sumarMeses(inicio, i), [a, mm] = m.split('-').map(Number) as [number, number, number];
      const d = (n: number) => sumarDias(m, Math.min(n, diasDelMes(a, mm)) - 1);
      await mov('ingreso', d(1), 32500, 'Quincena', 'Salario', nomina, 'transferencia');
      await mov('ingreso', d(15), 32500, 'Quincena', 'Salario', nomina, 'transferencia');
      if (i % 2) await mov('ingreso', d(9), azar(3, 7) * 1000, 'Trabajo por cuenta propia', 'Negocio propio', efectivo, 'efectivo');
      for (const n of [3, 10, 17, 24]) await mov('gasto', d(n), azar(2100, 3600), 'Compra en el supermercado', 'Supermercado', nomina, 'tarjeta_debito');
      for (const n of [2, 6, 11, 16, 20, 26]) await mov('gasto', d(n), azar(250, 700), ['Carro público y metro', 'Combustible', 'Viaje en aplicación'][azar(0, 2)]!, 'Transporte', efectivo, 'efectivo');
      for (const n of [7, 14, 21, 28]) await mov('gasto', d(n), azar(650, 1900), ['Almuerzo', 'Cena en familia', 'Colmado'][azar(0, 2)]!, 'Comida fuera', tarjeta, 'tarjeta_credito');
      await mov('gasto', d(19), azar(600, 2400), 'Farmacia', 'Salud', nomina, 'tarjeta_debito');
      await mov('gasto', d(23), azar(900, 2600), 'Salida del fin de semana', 'Entretenimiento', tarjeta, 'tarjeta_credito');
      const tr = (f: Fecha, pesos: number, de: string, a2: string, t: string) => f > hoy ? Promise.resolve(null) :
        crearTransferencia(tx, id, { monto: aTexto(BigInt(pesos) * 100n), fecha: f, descripcion: t, cuenta_origen_id: de, cuenta_destino_id: a2, notas: null }, nada);
      await tr(d(1), 4000, nomina, efectivo, 'Retiro en cajero');
      await tr(d(25), 6500, nomina, tarjeta, 'Pago de tarjeta');
      for (const [f, meta, pesos] of [[d(16), metaE, 3000], [d(2), metaV, 2000]] as const) {
        const t = await tr(f, pesos, nomina, ahorro, meta === metaE ? 'Aporte: Fondo de emergencia' : 'Aporte: Viaje a Samaná');
        if (t) await tx.query("INSERT INTO aportes_ahorro (user_id,meta_id,tipo,monto,fecha,transferencia_id) VALUES ($1,$2,'aporte',$3,$4,$5)", [id, meta, aTexto(BigInt(pesos) * 100n), f, t]);
      }
    }
    // Compromisos ya vencidos: se pagan de verdad (generan su gasto o su abono a capital), salvo los de los últimos 3 días.
    for (const c of await compromisos(tx, id, null, sumarDias(hoy, -3), hoy)) {
      if (c.deuda_id) {
        const { pendiente } = (await una<{ pendiente: string }>(tx, 'SELECT pendiente FROM saldos_deudas WHERE deuda_id=$1', [deuda]))!;
        const interes = aTexto((aCentavos(pendiente) * 15n) / 1000n);
        await pagarDeuda(tx, id, deuda, { cuenta_id: nomina, fecha: c.fecha, monto: c.monto, interes, notas: null }, { recordatorio_id: c.recordatorio_id, fecha: c.fecha }, hoy);
      } else {
        const t = await crearTransaccion(tx, id, { tipo: 'gasto', monto: c.monto, fecha: c.fecha, descripcion: c.nombre, categoria_id: c.categoria_id!, cuenta_id: nomina, metodo_pago: 'transferencia', notas: null }, nada);
        await tx.query("INSERT INTO recordatorio_pagos (user_id,recordatorio_id,fecha,estado,monto,resuelto_el,transaccion_id) VALUES ($1,$2,$3,'pagado',$4,$3,$5)", [id, c.recordatorio_id, c.fecha, c.monto, t]);
      }
    }
    for (const [tipo, total, cats] of [
      ['mensual', '52000.00', [['Supermercado', '12000.00'], ['Vivienda', '14500.00'], ['Transporte', '3500.00'], ['Comida fuera', '4500.00'], ['Electricidad y agua', '3500.00'], ['Entretenimiento', '2500.00']]],
      ['quincenal', '26000.00', [['Supermercado', '6000.00'], ['Transporte', '1800.00'], ['Comida fuera', '2300.00']]],
    ] as [('mensual' | 'quincenal'), string, [string, string][]][]) {
      const r = periodoDe(tipo, hoy);
      const p = (await una<{ id: string }>(tx, 'INSERT INTO presupuestos (user_id,periodicidad,inicio,fin,monto_total) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, tipo, r.inicio, r.fin, total]))!.id;
      for (const [n, l] of cats) await tx.query('INSERT INTO presupuesto_categorias (presupuesto_id,user_id,categoria_id,limite) VALUES ($1,$2,$3,$4)', [p, id, cat.get(n), l]);
    }
  });
  return id;
}
