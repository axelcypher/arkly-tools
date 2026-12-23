// .papier-hell wiederholt die hellen Farben (CSS kann sie nicht erben, sobald das dunkle Schema gilt) – hier gleich gehalten.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./base.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const variablen = (selektor: string): Record<string, string> => {
  const i = css.indexOf(`\n${selektor} {`);
  if (i < 0) return {};
  return Object.fromEntries([...css.slice(css.indexOf('{', i), css.indexOf('}', i)).matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const hell = variablen(':root');
const dunkel = variablen(":root[data-theme='dunkel']");
const papier = variablen('.papier-hell');
const APPS = ['flaechenrechner', 'entzerrung', 'ava', 'baurecht', 'grz', 'kosten', 'formulare', 'ordner'];

describe('.papier-hell', () => {
  it('hat die Werte des hellen Schemas', () => {
    for (const [name, wert] of Object.entries(papier)) expect(wert, name).toBe(hell[name]);
  });
  it('deckt alle Farben ab, die das dunkle Schema ändert (außer Leiste, Schatten, Hintergrund und App-eigenes)', () => {
    const ausgenommen = /^--(karte-schatten|schatten-|backdrop|titlebar|ausgabe|room-|sel$)/;
    expect(Object.keys(dunkel).filter((n) => !(n in papier) && !ausgenommen.test(n))).toEqual([]);
  });
  it('trägt den hellen Akzent jeder App', () => {
    for (const app of APPS) {
      const akzent = Object.fromEntries(Object.entries(variablen(`:root[data-app='${app}']`)).filter(([n]) => n.startsWith('--accent')));
      expect(variablen(`:root[data-app='${app}'] .papier-hell`), app).toEqual(akzent);
    }
  });
});
