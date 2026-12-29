/**
 * El texto en español es la clave: t('Hola {n}', { n }). Para otro idioma se agrega un diccionario.
 * tests/unit/i18n.test.ts comprueba que ningún texto de la interfaz quede sin traducir.
 */
import { en } from './en.ts';
export type Idioma = 'es' | 'en';
let actual: Idioma = 'es';
try { if (localStorage.getItem('mdc-idioma') === 'en') actual = 'en'; } catch { /* almacenamiento bloqueado */ }

export const idioma = () => actual;
export function fijarIdioma(i: Idioma): void {
  actual = i;
  document.documentElement.lang = i === 'es' ? 'es-DO' : 'en';
  try { localStorage.setItem('mdc-idioma', i); } catch { /* sin persistencia */ }
}
export function t(texto: string, v?: Record<string, string | number>): string {
  const s = actual === 'en' ? (en[texto] ?? texto) : texto;
  return v ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? `{${k}}`)) : s;
}
