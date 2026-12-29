import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { en } from '../../web/src/lib/en.ts';

const raiz = new URL('../../web/src/', import.meta.url);
const textos = new Set<string>();
for (const f of readdirSync(raiz, { recursive: true }) as string[]) {
  if (!/\.tsx?$/.test(f) || /lib.(en|i18n)\.ts$/.test(f)) continue;
  for (const m of readFileSync(new URL(f, raiz), 'utf8').matchAll(/(?<![\w.$])t\(\s*'((?:[^'\\]|\\.)*)'/g)) textos.add(m[1]!);
}
const huecos = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();

test('cada texto de la interfaz tiene traducción al inglés y no sobra ninguna', () => {
  expect(textos.size).toBeGreaterThan(400);
  expect([...textos].filter((x) => !en[x])).toEqual([]);
  expect(Object.keys(en).filter((x) => !textos.has(x))).toEqual([]);
});
test('las traducciones conservan las variables', () => {
  expect(Object.entries(en).filter(([a, b]) => huecos(a) !== huecos(b))).toEqual([]);
});
