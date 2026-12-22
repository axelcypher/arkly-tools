// Fallstricke in styles.css, die man erst im Bild sähe
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const lies = (datei: string) => readFileSync(path.resolve(__dirname, datei), 'utf8');
const css = lies('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
const regeln = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selektoren: m[1].split(',').map((s) => s.trim()), rumpf: m[2] }));

describe('styles.css', () => {
  it('ein Stern-Selektor setzt keine Linie: ohne eigenen Rahmen wäre sie 3px breit an jedem Element darin', () => {
    expect(
      regeln.filter((r) => r.selektoren.some((s) => s.endsWith(' *')) && /\bborder(-[a-z]+)*-style:|\bborder(-left|-right|-top|-bottom)?:(?!\s*(0|none))/.test(r.rumpf)).map((r) => r.selektoren),
    ).toEqual([]);
    // „nicht erforderlich“: gestrichelt ist nur die Linie der Zeile
    expect(regeln.find((r) => r.selektoren.join() === '.pu-zeile.entfaellt')?.rumpf).toContain('border-left-style: dashed');
  });

  it('Projektdaten | Antragsdaten: die Tönung beim Überfahren ist so genau wie `button:hover` im Kern, sonst gälte dessen hellere', () => {
    const ueberfahren = regeln.flatMap((r) => r.selektoren).filter((s) => /^\.fo-eintrag-karte.*:hover/.test(s));
    expect(ueberfahren.length).toBeGreaterThan(0);
    expect(ueberfahren.filter((s) => !s.includes(":not(:disabled):not([aria-disabled='true'])"))).toEqual([]);
  });

  it('schmale Navigation: der Projektname bekommt die volle Breite – genauer als die spätere Grundregel `flex: 1`', () => {
    expect(css).toMatch(/@container navigation \(max-width: 293px\) \{\s*\.fo-projektkopf > \.fo-projektkopf-text \{\s*flex-basis: 100%/);
  });

  it('vorgemerkte Texte einer PDF liegen im hellen Blatt – auch ihr Fokusrahmen nimmt dessen Farben', () => {
    expect(lies('components/dokumente/PdfAnsicht.tsx')).toContain('`pdf-seite-rahmen papier-hell');
  });
});
