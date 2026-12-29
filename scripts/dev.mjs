import { spawn } from 'node:child_process';
const hijos = [['npm', ['run', 'dev:api']], ['npm', ['run', 'dev:web']]].map(([c, a]) => spawn(c, a, { stdio: 'inherit', shell: process.platform === 'win32' }));
const parar = () => hijos.forEach((h) => h.kill('SIGTERM'));
hijos.forEach((h) => h.on('exit', parar)); process.on('SIGINT', parar); process.on('SIGTERM', parar);
