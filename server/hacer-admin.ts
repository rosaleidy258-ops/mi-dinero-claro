/** Uso: npm run admin -- correo@ejemplo.com */
import { leerConfig } from './config.ts';
import { crearBD } from './db.ts';
const correo = process.argv[2]?.toLowerCase();
if (!correo) { console.error('Uso: npm run admin -- correo@ejemplo.com'); process.exit(1); }
const bd = crearBD(leerConfig());
const n = await bd.sistema(async (tx) => (await tx.query("UPDATE usuarios SET rol='admin' WHERE correo=$1 AND NOT es_demo", [correo])).rowCount);
console.log(n ? `${correo} ahora es administrador.` : 'No existe un usuario con ese correo.');
await bd.cerrar();
