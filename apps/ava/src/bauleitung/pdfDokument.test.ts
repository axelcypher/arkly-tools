import { describe, expect, it } from 'vitest';
import { pdfTexte } from '../__fixtures__/pdfTexte';
import { PdfDokument } from './pdfDokument';

const neu = () => PdfDokument.neu({ links: 'Büro', rechts: 'P99' }, 'Test');
const spalten = [
  { titel: 'Nr.', breite: 1 },
  { titel: 'Text', breite: 6 },
];

describe('PDF für Protokoll, Bautagebuch und Mängelliste', () => {
  it('Zeilenwechsel bleiben Zeilenwechsel (kein „?“), auch in Tabellen und Angaben', async () => {
    const d = await neu();
    d.absatz('Erste Zeile\r\nZweite Zeile');
    d.angaben([['Ort', 'Halle\nRaum 2']]);
    d.tabelle(spalten, [['1', 'Beton\nbestellt']]);
    d.absatz('Łukasz');
    const t = (await pdfTexte(await d.speichern())).flat().map((x) => x.text);
    expect(t).toEqual(expect.arrayContaining(['Erste Zeile', 'Zweite Zeile', 'Halle', 'Raum 2', 'Beton', 'bestellt', 'Lukasz']));
    expect(t.join()).not.toContain('?');
  });

  it('Text länger als eine Seite läuft weiter statt unter den Blattrand', async () => {
    const zeilen = Array.from({ length: 150 }, (_, i) => `Zeile ${i + 1}`);
    const d = await neu();
    d.tabelle(spalten, [
      ['1', zeilen.join('\n')],
      ['2', 'danach'],
    ]);
    d.angaben([['Leistung', zeilen.map((z) => `A ${z}`).join('\n')]]);
    const seiten = await pdfTexte(await d.speichern());
    const alle = seiten.flat().map((x) => x.text);
    for (const z of zeilen) expect(alle).toEqual(expect.arrayContaining([z, `A ${z}`]));
    expect(alle).toContain('danach');
    for (const s of seiten) expect(Math.max(...s.filter((x) => !x.text.startsWith('Seite ')).map((x) => x.y))).toBeLessThanOrEqual(297 - 21.9);
  });
});
