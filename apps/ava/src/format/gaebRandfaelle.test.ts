import { strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { APP_NAMEN } from '@core/appNamen';
import { musterLv } from '../__fixtures__/muster';
import type { Lv, Position } from '../lv/modell';
import { positionen } from '../lv/modell';
import { gaebLesen, gaebSchreiben } from './gaeb';
import { gaeb90Dekodieren, gaeb90Lesen, gaeb90Schreiben } from './gaeb90';

const enc = (s: string) => new TextEncoder().encode(s);
const mitText = (kurztext: string, text: string): Lv => {
  const lv = musterLv();
  const p = positionen(lv)[1].pos;
  Object.assign(p, { kurztext, langtext: [{ laeufe: [{ text }] }] } satisfies Partial<Position>);
  return lv;
};

describe('GAEB 90: Satzlänge', () => {
  it('„€“ und „…“ in Kurz- und Langtext, mehrzeilige Bezeichnung: jeder Satz hat 80 Zeichen, die Menge bleibt', () => {
    const lv = mitText('Fenster 100 € … Aufpreis', `${'Preisgrenze 500 € je Stück … '.repeat(8)}Ende`);
    lv.kopf.bezeichnung = 'Fensterarbeiten\r\n2. Abschnitt für 100 €';
    lv.kopf.projektName = undefined;
    const b = gaeb90Schreiben(lv, { dp: 83, jetzt: new Date(2026, 11, 2) });
    const z = gaeb90Dekodieren(b).split('\r\n').filter(Boolean);
    expect(z.filter((x) => x.length !== 80)).toEqual([]);
    expect(z.map((x) => Number(x.slice(74)))).toEqual(z.map((_, i) => i + 1));
    const p = positionen(gaeb90Lesen(b).lv)[1].pos;
    expect(p.kurztext).toBe('Fenster 100 EUR ... Aufpreis');
    expect(p.menge).toBe(6);
    expect(p.langtext.flatMap((a) => a.laeufe.map((l) => l.text)).join(' ')).toContain('500 EUR je Stück');
  });

  it('Bedarfsposition mit Gesamtbetrag (Kennzeichen M): Hinweis beim Einlesen, ohne Gesamtbetrag keiner', () => {
    const b = gaeb90Schreiben(musterLv(), { dp: 83, jetzt: new Date(2026, 11, 2) });
    expect(gaeb90Lesen(b).hinweise.join()).not.toContain('Gesamtbetrag');
    const text = gaeb90Dekodieren(b);
    const satz = text.split('\r\n').find((x) => x.startsWith('21') && x[12] === 'E')!;
    const bytes = Uint8Array.from(b);
    bytes[text.indexOf(satz) + 12] = 'M'.charCodeAt(0);
    expect(gaeb90Lesen(bytes).hinweise.join()).toContain('Bedarfsposition mit Gesamtbetrag: 02.0040');
  });
});

describe('GAEB XML: Randfälle', () => {
  it('Steuerzeichen im Text ergeben kein ungültiges XML', () => {
    const xml = strFromU8(gaebSchreiben(mitText('Fenster\u000Bneu', 'mit\u0002 Zeichen'), { dp: 83 }));
    // eslint-disable-next-line no-control-regex
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(xml).toContain('Fenster neu');
  });

  it('Bedarfsposition „WithTotal“: Hinweis, dass sie hier nicht in die Summe zählt', () => {
    const xml = strFromU8(gaebSchreiben(musterLv(), { dp: 83 }));
    expect(xml).toContain('<Provis>WithoutTotal</Provis>');
    expect(gaebLesen(enc(xml)).hinweise.join()).not.toContain('Gesamtbetrag');
    expect(gaebLesen(enc(xml.replace('WithoutTotal', 'WithTotal'))).hinweise.join()).toContain('mit Gesamtbetrag: 02.0040');
  });

  it('Nachlass und Aufschlag des Angebots: eigene Dateien, fremde nach den Summen, sonst mit Hinweis', () => {
    const lv = musterLv();
    lv.bieter[1].nachlass = 3;
    const eigen = strFromU8(gaebSchreiben(lv, { dp: 84, bieterId: 10 }));
    expect(gaebLesen(enc(eigen)).bieter?.nachlass).toBe(3);
    lv.bieter[1].nachlass = -2;
    const mitNachlass = strFromU8(gaebSchreiben(lv, { dp: 84, bieterId: 10 }));
    expect(gaebLesen(enc(mitNachlass)).bieter?.nachlass).toBe(-2);
    const fremd = (x: string) => {
      const neu = x.replace(`<ProgSystem>${APP_NAMEN.ava.name}</ProgSystem>`, '<ProgSystem>Anderes Programm</ProgSystem>');
      expect(neu).not.toBe(x);
      return enc(neu);
    };
    // positiv geschrieben, Summe danach höher: Aufschlag
    const summen = (vorher: number, prozent: number, nachher: number) =>
      fremd(eigen.replace(/<Totals>.*?<\/Totals>/, `<Totals><Total>${vorher}</Total><DiscountPcnt>${prozent}</DiscountPcnt><TotAfterDisc>${nachher}</TotAfterDisc></Totals>`));
    expect(gaebLesen(summen(1000, 3, 1030)).bieter?.nachlass).toBe(3);
    expect(gaebLesen(summen(1000, 3, 970)).bieter?.nachlass).toBe(-3);
    // ohne Summen: positiv ist der Nachlass, mit Minus bleibt es dabei – aber mit Hinweis
    expect(gaebLesen(fremd(mitNachlass)).bieter?.nachlass).toBe(-2);
    const g = gaebLesen(fremd(eigen));
    expect(g.bieter?.nachlass).toBe(-3);
    expect(g.hinweise.join()).toContain('Aufschlag');
  });
});
