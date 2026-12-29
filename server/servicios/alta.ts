import type { Tx } from '../db.ts';
import { filas } from '../db.ts';
import { VERSION_LEGAL } from '../../shared/esquemas.ts';

const CATEGORIAS: [string, 'ingreso' | 'gasto', string, string?][] = [
  ['Salario', 'ingreso', 'salario'], ['Negocio propio', 'ingreso', 'negocio'], ['Remesas', 'ingreso', 'familia'], ['Regalía y bonos', 'ingreso', 'regalo'], ['Otros ingresos', 'ingreso', 'etiqueta'],
  ['Supermercado', 'gasto', 'comida'], ['Comida fuera', 'gasto', 'ocio'], ['Vivienda', 'gasto', 'casa'], ['Electricidad y agua', 'gasto', 'servicios'], ['Teléfono e internet', 'gasto', 'telefono'],
  ['Transporte', 'gasto', 'transporte'], ['Salud', 'gasto', 'salud'], ['Educación', 'gasto', 'educacion'], ['Ropa y cuidado personal', 'gasto', 'ropa'], ['Entretenimiento', 'gasto', 'ocio'],
  ['Familia', 'gasto', 'familia'], ['Intereses y cargos', 'gasto', 'banco', 'intereses'], ['Otros gastos', 'gasto', 'etiqueta'],
];

export async function crearUsuario(tx: Tx, u: { correo: string; hash: string; nombre: string; demo?: boolean }): Promise<string> {
  const id = (await filas<{ id: string }>(tx, 'INSERT INTO usuarios (correo,clave_hash,es_demo) VALUES ($1,$2,$3) RETURNING id', [u.correo, u.hash, !!u.demo]))[0]!.id;
  await tx.query('INSERT INTO perfiles (user_id,nombre) VALUES ($1,$2)', [id, u.nombre]);
  await tx.query(`INSERT INTO categorias (user_id,nombre,tipo,icono,clave) SELECT $1, * FROM unnest($2::text[],$3::text[],$4::text[],$5::text[])`,
    [id, CATEGORIAS.map((c) => c[0]), CATEGORIAS.map((c) => c[1]), CATEGORIAS.map((c) => c[2]), CATEGORIAS.map((c) => c[3] ?? null)]);
  if (!u.demo) await tx.query("INSERT INTO consentimientos (user_id,documento,version,aceptado) VALUES ($1,'terminos',$2,true),($1,'privacidad',$2,true)", [id, VERSION_LEGAL]);
  return id;
}

/** Borrado total en cascada. La bandera evita que la auditoría copie los datos que se están eliminando. */
export async function borrarUsuario(tx: Tx, id: string): Promise<void> {
  await tx.query("SELECT set_config('app.borrando_cuenta','1',true)");
  // Espera a las escrituras en curso de esta persona e impide nuevas: sin esto, un movimiento simultáneo haría fallar el borrado.
  await tx.query('SELECT 1 FROM usuarios WHERE id=$1 FOR UPDATE', [id]);
  // El orden respeta las claves foráneas entre tablas hermanas.
  for (const t of ['recordatorio_pagos', 'recordatorios', 'aportes_ahorro', 'metas_ahorro', 'pagos_deudas', 'deudas', 'transferencias', 'transacciones', 'presupuestos', 'categorias', 'cuentas'])
    await tx.query(`DELETE FROM ${t} WHERE user_id=$1`, [id]);
  await tx.query('DELETE FROM usuarios WHERE id=$1', [id]);
  await tx.query("SELECT set_config('app.borrando_cuenta','',true)");
}
