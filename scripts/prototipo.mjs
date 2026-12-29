/** Genera docs/pantallas (imágenes) y docs/prototipo.html (un solo archivo navegable) a partir de capturas reales.
 *  Uso, con la app en marcha: CAPTURAS=.capturas npm run test:e2e && node scripts/prototipo.mjs */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const ORIGEN = '.capturas', DEST = 'docs/pantallas', imagenes = {};
const mapa = JSON.parse(readFileSync(`${ORIGEN}/mapa.json`, 'utf8'));
rmSync(DEST, { recursive: true, force: true }); for (const t of ['movil', 'escritorio']) mkdirSync(`${DEST}/${t}`, { recursive: true });

const NOMBRES = { '01-bienvenida': 'Bienvenida', '02-registro': 'Registro', '03-entrar': 'Iniciar sesión', '04-recuperar': 'Recuperar acceso', '05-privacidad': 'Privacidad', '06-terminos': 'Términos', '10-panel': 'Panel principal', '11-panel-quincena': 'Panel por quincena', '12-movimientos': 'Movimientos', '13-filtros': 'Filtros', '14-gasto': 'Agregar gasto', '15-ingreso': 'Agregar ingreso', '16-transferencia': 'Transferencia', '17-editar': 'Editar movimiento', '18-cuentas': 'Cuentas', '19-cuenta-nueva': 'Agregar cuenta', '20-categorias': 'Categorías', '21-categoria-nueva': 'Nueva categoría', '22-presupuestos': 'Presupuestos', '23-presupuesto-editar': 'Editar presupuesto', '24-calendario': 'Calendario de pagos', '25-recordatorio': 'Agregar pago', '26-recordatorios': 'Mis recordatorios', '27-deudas': 'Deudas', '28-deuda': 'Detalle de deuda', '29-deuda-pago': 'Pago de deuda', '30-metas': 'Metas de ahorro', '31-meta': 'Detalle de meta', '32-aporte': 'Aportar a meta', '33-reportes': 'Reportes', '34-asistente': 'Asistente', '35-notificaciones': 'Notificaciones', '36-mas': 'Más', '37-perfil': 'Perfil', '38-ajustes': 'Ajustes', '39-planes': 'Planes', '40-soporte': 'Soporte' };
const RUTAS = { '/': '01', '/registro': '02', '/entrar': '03', '/recuperar': '04', '/privacidad': '05', '/terminos': '06', '/panel': '10', '/movimientos': '12', '/nuevo/gasto': '14', '/nuevo/ingreso': '15', '/nuevo/transferencia': '16', '/cuentas': '18', '/categorias': '20', '/presupuestos': '22', '/calendario': '24', '/deudas': '27', '/metas': '30', '/reportes': '33', '/asistente': '34', '/notificaciones': '35', '/mas': '36', '/perfil': '37', '/ajustes': '38', '/planes': '39', '/soporte': '40' };
const BOTONES = { 'Explorar con datos de ejemplo': '10', Entrar: '10', Filtros: '13', Ingreso: '15', Gasto: '14', Transferencia: '16', 'Agregar cuenta': '19', 'Agregar': '21', 'Agregar pago': '25', 'Mis recordatorios': '26', Calendario: '24', 'Registrar pago': '29', Aportar: '32', Cerrar: 'atras', Volver: 'atras', 'Cerrar sesión': '01' };
const ids = Object.keys(NOMBRES), por = (n) => ids.find((i) => i.startsWith(n));
function destino(e, id) {
  if (e.a) return por(RUTAS[e.a] ?? (/^\/deudas\/./.test(e.a) ? '28' : /^\/metas\/./.test(e.a) ? '31' : /^\/movimientos\/./.test(e.a) ? '17' : '??'));
  if (e.b === 'Editar' && id.startsWith('22')) return por('23');
  if (e.b === 'Quincena' && id.startsWith('10')) return por('11');
  if (e.b === 'Mes' && id.startsWith('11')) return por('10');
  return BOTONES[e.b] === 'atras' ? 'atras' : BOTONES[e.b] && por(BOTONES[e.b]);
}
const datos = {}, nav = await chromium.launch();
await Promise.all(['movil', 'escritorio'].map(async (tipo) => {
  datos[tipo] = {}; const p = await nav.newPage();
  for (const id of ids) {
    const m = mapa[tipo][id], b64 = readFileSync(`${ORIGEN}/${tipo}/${id}.png`).toString('base64');
    const r = await p.evaluate(async ({ b64, tipo }) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const k = tipo === 'movil' ? 780 / i.width : 1366 / i.width, c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height); return { d: c.toDataURL('image/webp', 0.82).split(',')[1], w: i.width, h: i.height }; }, { b64, tipo });
    writeFileSync(`${DEST}/${tipo}/${id}.webp`, Buffer.from(r.d, 'base64')); imagenes[`${tipo}-${id}`] = `data:image/webp;base64,${r.d}`;
    const ancho = tipo === 'movil' ? 390 : 1366, alto = (r.h * ancho) / r.w, pc = (a, b) => Math.round((a / b) * 1e4) / 100;
    datos[tipo][id] = { r: `${ancho}/${Math.round(alto)}`, z: m.enlaces.map((e) => [destino(e, id), e]).filter(([d]) => d && d !== id).map(([d, e]) => [d, pc(e.x, ancho), pc(e.y, alto), pc(e.w, ancho), pc(e.h, alto)]) };
  }
}));
await nav.close();
writeFileSync('docs/prototipo.html', `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prototipo de Mi Dinero Claro</title>
<meta name="claude:search" content="Prototipo navegable de la aplicación de finanzas personales Mi Dinero Claro. Se recorre tocando los enlaces y botones de cada pantalla, en versión móvil y de escritorio. Verde bosque, dorado y crema, con datos de demostración ficticios. Mockup, demo de pantallas.">
<style>
body{color-scheme:light;margin:0;background:#fff9ed;color:#17241d;font:16px/1.5 system-ui,sans-serif}*{box-sizing:border-box;min-width:0}
header{background:#064e35;color:#fff;padding:18px 20px;display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center}h1{font-size:1.35rem;margin:0;line-height:1.2}.t{flex:1 1 260px}header p{margin:4px 0 0;font-size:.92rem;color:#d5e4db;font-weight:400}
.ctl{display:flex;flex-wrap:wrap;gap:8px}button,select{font:inherit;font-size:16px;min-height:44px;border-radius:10px;border:1.5px solid #ffffff80;background:transparent;color:#fff;padding:6px 14px;cursor:pointer}select{background:#fff;color:#17241d;max-width:100%}button[aria-pressed=true]{background:#d6ae52;color:#241a00;border-color:#d6ae52}button:disabled{opacity:.45}
:focus-visible{outline:3px solid #c08a1e;outline-offset:2px}
main{padding:20px 16px 60px;display:grid;justify-items:center;grid-template-columns:minmax(0,1fr)}
.p{position:relative;width:100%;border:1px solid #d9ceb4;border-radius:14px;overflow:hidden;background:#fff}.movil{max-width:390px}.escritorio{max-width:1240px}.p img{display:block;width:100%;height:auto}.p a{position:absolute;border-radius:8px}.p a:hover{background:#d6ae5240}.ver a{box-shadow:inset 0 0 0 2px #c08a1e;background:#d6ae5233}
</style></head><body>
<header><div class="t"><h1>Mi Dinero Claro</h1><p>Toca los enlaces de cada pantalla para navegar. Son capturas de la app con datos ficticios.</p></div>
<div class="ctl"><button id="atras">Atrás</button><select id="lista" aria-label="Pantalla"></select><button id="movil" aria-pressed="true">Móvil</button><button id="escritorio" aria-pressed="false">Escritorio</button><button id="zonas" aria-pressed="false">Ver zonas</button></div></header>
<main><div id="p" class="p movil"></div></main>
<script>{
const N=${JSON.stringify(NOMBRES)};
const D=${JSON.stringify(datos)};
const I=${JSON.stringify(imagenes, null, 0).replaceAll('","', '",\n"')};
const $=i=>document.getElementById(i),hist=[];let tipo='movil',id=N[location.hash.slice(1)]?location.hash.slice(1):'01-bienvenida',ver=false;
$('lista').innerHTML=Object.entries(N).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
const pinta=()=>{const s=D[tipo][id],p=$('p');p.className='p '+tipo+(ver?' ver':'');p.innerHTML='<img src="'+I[tipo+'-'+id]+'" style="aspect-ratio:'+s.r+'" alt="Pantalla: '+N[id]+'">'+s.z.map(z=>'<a href="#'+(z[0]==='atras'?'':z[0])+'" data-d="'+z[0]+'" aria-label="'+(z[0]==='atras'?'Volver':'Ir a '+N[z[0]])+'" style="left:'+z[1]+'%;top:'+z[2]+'%;width:'+z[3]+'%;height:'+z[4]+'%"></a>').join('');$('lista').value=id;$('atras').disabled=!hist.length;for(const t of['movil','escritorio'])$(t).setAttribute('aria-pressed',t===tipo);$('zonas').setAttribute('aria-pressed',ver)};
const ir=d=>{if(d==='atras'){if(!hist.length)return;id=hist.pop()}else{if(d===id)return;hist.push(id);id=d}history.replaceState(null,'','#'+id);pinta();scrollTo(0,0)};
$('p').onclick=e=>{const a=e.target.closest('a');if(a){e.preventDefault();ir(a.dataset.d)}};$('atras').onclick=()=>ir('atras');$('lista').onchange=e=>ir(e.target.value);$('movil').onclick=()=>{tipo='movil';pinta()};$('escritorio').onclick=()=>{tipo='escritorio';pinta()};$('zonas').onclick=()=>{ver=!ver;pinta()};pinta();
}</script></body></html>
`);
console.log('Prototipo en docs/prototipo.html');
