import { crearApp } from './app.ts';
import { leerConfig } from './config.ts';
import { crearCartero } from './correo.ts';
import { crearBD } from './db.ts';
import { crearIA } from './servicios/ia.ts';
import { crearStripe } from './servicios/pagos.ts';
import { programarTareas } from './servicios/tareas.ts';

const config = leerConfig();
const bd = crearBD(config);
const ctx = { bd, config, cartero: crearCartero(config), pagos: crearStripe(config), ia: crearIA(config) };
const app = await crearApp(ctx);
const parar = programarTareas(ctx, app.log);
await app.listen({ port: config.PUERTO, host: config.HOST });
app.log.info({ correo: ctx.cartero.configurado, pagos: !!ctx.pagos, ia: !!ctx.ia }, 'servicios externos configurados');

for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, async () => { parar(); await app.close(); await bd.cerrar(); process.exit(0); });
