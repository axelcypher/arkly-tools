// Wächter gegen Drift: Jede App hat in drift/<app>.json Obergrenzen für das, was sie noch am gemeinsamen Bausatz vorbei
// baut (docs/design.md, „Drift-Prüfung“). Die Grenzen sinken nur: mehr Funde als erlaubt schlagen fehl, weniger auch –
// dann die Grenze senken (von Hand oder mit DRIFT_SENKEN=1). DRIFT_LISTE=<app> zeigt alle Fundstellen.
import { readdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { codeFunde, codeWoerter, cssFunde, cssKlassen, cssRegeln, cssVariablen, grenzenPruefen, ohneAusnahmen, quellenIn, REGELN, type Fund, type Grenzen, type Regel } from './drift/pruefer';

const hier = dirname(fileURLToPath(import.meta.url));
const wurzel = join(hier, '../../../..');
const kernSrc = join(wurzel, 'packages/core/src');
const appSrc = (app: string) => join(wurzel, 'apps', app, 'src');
const APPS = readdirSync(join(wurzel, 'apps'), { withFileTypes: true })
  .filter((e) => e.isDirectory() && quellenIn(appSrc(e.name), /^main\.tsx$/).length)
  .map((e) => e.name);

const kernCss = quellenIn(kernSrc, /\.css$/);
const kernCode = quellenIn(kernSrc, /\.tsx?$/);
const kernKlassen = new Set(kernCss.flatMap((q) => [...cssKlassen(q.text)]));
const kernVariablen = new Set(kernCss.flatMap((q) => [...cssVariablen(q.text)]));

function funde(app: string): Fund[] {
  const kern = app === 'core';
  const css = kern ? kernCss : quellenIn(appSrc(app), /\.css$/);
  const code = kern ? kernCode : quellenIn(appSrc(app), /\.tsx?$/);
  const verwendet = codeWoerter([...kernCode, ...(kern ? APPS.flatMap((a) => quellenIn(appSrc(a), /\.tsx?$/)) : code)].map((q) => q.text));
  const umfeld = kern ? { verwendet } : { verwendet, kernKlassen, kernVariablen };
  return [...css.flatMap((q) => cssFunde(q.text, q.datei, umfeld)), ...code.flatMap((q) => codeFunde(q.text, q.datei))];
}

describe('Drift je App', () => {
  it.each(['core', ...APPS])('%s hält seine Grenzen', (app) => {
    const pfad = join(hier, 'drift', `${app}.json`);
    const stand = JSON.parse(readFileSync(pfad, 'utf8')) as Grenzen;
    expect(
      Object.keys(stand.grenzen).filter((r) => !(r in REGELN)),
      'unbekannte Regeln',
    ).toEqual([]);
    for (const a of stand.ausnahmen) expect(a.grund?.trim().length ?? 0, `Ausnahme ohne Begründung: ${a.regel} ${a.muster}`).toBeGreaterThan(15);
    const { funde: offen, unbenutzt } = ohneAusnahmen(funde(app), stand.ausnahmen);
    if (process.env.DRIFT_LISTE === app) writeSync(1, `${offen.map((f) => `${f.regel}  ${f.datei}:${f.zeile}  ${f.text}`).join('\n')}\n`);
    if (process.env.DRIFT_SENKEN) {
      // nur senken: eine höhere Zahl bleibt ein Fehler
      for (const regel of Object.keys(REGELN) as Regel[]) stand.grenzen[regel] = Math.min(stand.grenzen[regel] ?? 0, offen.filter((f) => f.regel === regel).length);
      writeFileSync(pfad, `${JSON.stringify(stand, null, 2)}\n`);
    }
    expect(unbenutzt, 'Ausnahmen, die auf nichts mehr zutreffen – entfernen').toEqual([]);
    const fehler = grenzenPruefen(offen, stand.grenzen);
    expect(fehler, `\n${fehler.join('\n')}\n`).toEqual([]);
  });
});

describe('Drift-Prüfer', () => {
  const umfeld = { verwendet: codeWoerter(['<div className="eigen kern modal entfaellt zieht" /> `art-${x}`']), kernKlassen: new Set(['kern', 'modal']), kernVariablen: new Set(['--accent']) };
  const css = (text: string) => cssFunde(text, 'a.css', umfeld).map((f) => f.regel);

  it('liest verschachtelte Regeln, Kommentare und Zeilen', () => {
    const r = cssRegeln("/* { */\n.a,\n.b:is(.c, .d) {\n  color: red;\n  content: '}';\n}\n@media print {\n  .e { gap: 1px }\n}");
    expect(r.map((x) => [x.selektoren, x.in, x.zeile])).toEqual([
      [['.a', '.b:is(.c, .d)'], [], 2],
      [['.e'], ['@media print'], 8],
    ]);
    expect(r[0].deklarationen).toEqual([
      { name: 'color', wert: 'red', zeile: 4 },
      { name: 'content', wert: "'}'", zeile: 5 },
    ]);
  });

  it('Schriftgrade und Abstände: Variablen, Ersatzwerte und Werte bis 3px sind erlaubt', () => {
    expect(css('.eigen { font-size: 12px; padding: 4px; margin: 0 -8px }')).toEqual(['schriftgrade', 'abstaende', 'abstaende']);
    expect(css('.eigen { font-size: var(--fs-s); padding: var(--s1, 4px) 3px; gap: calc(-1 * var(--s2)); width: 40px }')).toEqual([]);
    expect(css('@media print { .eigen { font-size: 9pt } }')).toEqual([]);
  });

  it('Skalenwerte umrechnen: Schriftgrad nie, Abstand nur ganze Vielfache und Summen', () => {
    expect(css('.eigen { font-size: calc(var(--fs-xl) * 1.5); padding: calc(var(--s2) * 1.5); gap: calc(0.5 * var(--s3)) }')).toEqual(['skalenRechnung', 'skalenRechnung', 'skalenRechnung']);
    expect(css('.eigen { margin: calc(-1 * var(--s3)); padding: calc(var(--s2) + 1px) calc(2 * var(--s3)); width: calc(var(--s4) * 1.5) }')).toEqual([]);
  });

  it('Deckkraft unter 0,7: Text ja; gesperrt, gezogen, Symbole, Formen und Keyframes nein', () => {
    expect(css('.eigen { opacity: 0.6 } .eigen.entfaellt { opacity: .5 }')).toEqual(['deckkraft', 'deckkraft']);
    expect(css('.eigen { opacity: 0.7 } .eigen { opacity: 0 } .eigen:disabled { opacity: 0.4 } .eigen svg { opacity: 0.4 } .eigen.zieht { opacity: 0.4 }')).toEqual([]);
    expect(css('@keyframes x { from { opacity: 0.2 } }')).toEqual([]);
  });

  it('Überschriften in Dialogen: jede Regel, die auch fremde Dialoge trifft', () => {
    expect(css('.modal h3 { top: 0 } .modal .kern > h2:first-child { top: 0 } .modal:not(.eigen) h4 { top: 0 }')).toEqual(['dialogUeberschriften', 'dialogUeberschriften', 'dialogUeberschriften']);
    expect(css('.modal.eigen h3 { top: 0 } .modal h3.eigen { top: 0 } .eigen h2 { top: 0 }')).toEqual([]);
  });

  it('Felder: Kästchen oder Beschriftung in einem Label mit eigener Klasse', () => {
    const regeln = (code: string) => codeFunde(code, 'A.tsx').map((f) => f.regel);
    expect(regeln('<label className="eigen">\n  <input type="checkbox" checked /> Text</label>')).toEqual(['felder']);
    expect(regeln('<label className="eigen"><span className="field-label">Text</span></label>')).toEqual(['felder']);
    expect(
      regeln('<label className="toggle eigen"><input type="checkbox" /></label><label className="field"><span className="field-label">x</span></label><label><input type="radio" /></label>'),
    ).toEqual([]);
  });

  it('Farben: feste Werte und neu gesetzte Kernvariablen; eigene Variablen dürfen Farben festlegen', () => {
    expect(css('.eigen { color: #fff; background: rgba(0, 0, 0, 0.1); border: 1px solid black; --accent: #123456; --eigene: #123456 }')).toEqual(['farben', 'farben', 'farben', 'farben']);
    expect(css('.eigen { color: var(--text, #000); background: transparent }')).toEqual([]);
  });

  it('tote Klassen einmal je Name; zusammengesetzte Klassen gelten als verwendet', () => {
    expect(css('.eigen .weg {} .eigen .weg:hover {} .art-rot {}')).toEqual(['toteKlassen']);
  });

  it('reine Kern-Überschreibungen je Selektor; eigene Klasse, :root und Keyframes zählen nicht', () => {
    expect(css('.kern .kern, textarea { top: 0 } .eigen .kern { top: 0 } :root[data-theme="dunkel"] { top: 0 } @keyframes x { from { top: 0 } }')).toEqual([
      'baseUeberschreibungen',
      'baseUeberschreibungen',
    ]);
  });

  it('Code: Speicher, Menü, Tasten, Dialoge, Druck, Titel – nicht in Kommentaren', () => {
    const code = `
      // localStorage nur im Kommentar
      localStorage.setItem('a', '#fff');
      if (e.ctrlKey && e.key === 's') speichern();
      document.querySelector('.modal-backdrop, [role="dialog"]');
      document.title = 'x'; if (document.title === 'anders') {}
      window.addEventListener('beforeunload', f);
      const a = <MenueKnopf punkte={p}>Datei</MenueKnopf>;
      const b = <div className="report-backdrop" />;`;
    expect(codeFunde(code, 'A.tsx').map((f) => f.regel)).toEqual(['farbenCode', 'speicher', 'dateiMenues', 'dateiKuerzel', 'dialogSelektoren', 'druckHuellen', 'titel', 'schliessen']);
    expect(codeFunde("const s = teil === 's';", 'a.ts')).toEqual([]);
  });

  it('Ratsche: mehr und weniger als die Grenze schlagen fehl; Ausnahmen müssen zutreffen', () => {
    const f: Fund = { regel: 'titel', datei: 'App.tsx', zeile: 1, text: 'document.title = x' };
    expect(grenzenPruefen([f], { titel: 1 })).toEqual([]);
    expect(grenzenPruefen([f], {})[0]).toContain('1 statt höchstens 0');
    expect(grenzenPruefen([f], { titel: 3 })[0]).toContain('Grenze auf 1 senken');
    const a = (datei: string) => ohneAusnahmen([f], [{ regel: 'titel', datei, muster: 'title', grund: 'Beispiel' }]);
    expect(a('App.tsx')).toEqual({ funde: [], unbenutzt: [] });
    expect(a('Andere.tsx').unbenutzt).toHaveLength(1);
  });
});
