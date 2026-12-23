import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfTexte } from '../__fixtures__/pdfTexte';
import type { DeckblattDaten } from './deckblatt';
import { deckblattPdf, deckblattVoranstellen } from './deckblatt';
import { neuePruefung, VORGABE_PRUEFUNG } from './pruefung';

const daten = (zahlungen: number, extra: Partial<DeckblattDaten> = {}, anmerkung?: string): DeckblattDaten => ({
  kuerzel: 'P99',
  vorhaben: 'Neubau Musterhaus',
  vorhabenAdresse: 'Musterweg 1, 12345 Musterstadt',
  empfaenger: 'Erika Muster',
  gewerk: 'G 08',
  firma: 'Fenster Muster',
  zahlungsfreigabe: 'SR 1',
  rechnungsart: 'Schlussrechnung 1',
  pruefung: {
    ...neuePruefung(VORGABE_PRUEFUNG),
    forderungNetto: 100000,
    freigabeNetto: 100000,
    bereits: Array.from({ length: zahlungen }, (_, i) => ({ text: `AB ${i + 1}`, datum: '2025-10-24', betrag: 1000 + i })),
    ...(anmerkung ? { anmerkung } : {}),
  },
  buero: 'Muster Architekten GmbH',
  bearbeiter: 'i.A. Max Muster',
  fusszeile: 'Muster Architekten GmbH\tTelefon 0123 456',
  ...extra,
});
/** unterste Textzeile über der Fußzeile */
const unten = (seite: { text: string; y: number }[]) => Math.max(...seite.filter((t) => t.y < 275 - 0.01).map((t) => t.y));
const FUSS = 275;

describe('Deckblatt: alles bleibt auf dem Blatt', () => {
  for (const n of [0, 1, 2, 3, 4, 8, 12, 40])
    it(`${n} bisherige Zahlungen: Unterschrift über der Fußzeile, jede Zahlung aufgeführt`, async () => {
      const seiten = await pdfTexte(await deckblattPdf(daten(n)));
      const eins = seiten[0];
      expect(eins.filter((t) => t.y > FUSS + 0.1 && !/Muster Architekten|Telefon/.test(t.text))).toEqual([]);
      expect(eins.find((t) => t.text === 'i.A. Max Muster')!.y).toBeLessThanOrEqual(272.5);
      expect(unten(eins)).toBeLessThanOrEqual(272.5);
      const alle = seiten.flat().map((t) => t.text);
      for (let i = 1; i <= n; i++) expect(alle).toContain(`AB ${i}`);
      expect(seiten).toHaveLength(n <= 4 ? 1 : 2);
      if (n > 4) {
        expect(eins.some((t) => t.text.includes('Einzelaufstellung auf Seite 2'))).toBe(true);
        expect(eins.some((t) => /^AB 1 bis AB \d+ \(\d+ Zahlungen\)$/.test(t.text))).toBe(true);
        expect(seiten[1].some((t) => t.text === 'Summe')).toBe(true);
      }
      // Zeilen liegen nicht aufeinander
      const ys = eins.filter((t) => /^AB \d+/.test(t.text)).map((t) => t.y);
      ys.slice(1).forEach((y, i) => expect(y - ys[i]).toBeGreaterThanOrEqual(3.9));
    });

  it('lange Anmerkung steht vollständig auf der Folgeseite, eine kurze ohne Zahlungen auf der ersten', async () => {
    const kurz = await pdfTexte(await deckblattPdf(daten(0, {}, 'Pos. 02.0010 gekürzt')));
    expect(kurz).toHaveLength(1);
    expect(kurz[0].find((t) => t.text === 'Pos. 02.0010 gekürzt')!.y).toBeLessThanOrEqual(272.5);
    const zeilen = Array.from({ length: 90 }, (_, i) => `Anmerkung Nummer ${i + 1}`);
    const lang = await pdfTexte(await deckblattPdf(daten(1, {}, zeilen.join('\n'))));
    expect(lang).toHaveLength(3);
    const alle = lang.flat().map((t) => t.text);
    for (const z of zeilen) expect(alle).toContain(z);
    expect(alle).toContain('Anmerkungen zur Prüfung: siehe Seite 2');
    for (const s of lang.slice(1)) expect(Math.max(...s.map((t) => t.y))).toBeLessThanOrEqual(272.5);
  });

  it('langer Schlusstext: Text und Unterschrift auf der Folgeseite statt außerhalb des Blatts', async () => {
    const seiten = await pdfTexte(await deckblattPdf(daten(3, { schlusstext: Array.from({ length: 20 }, (_, i) => `Absatz ${i + 1}`).join('\n') })));
    expect(seiten).toHaveLength(2);
    expect(seiten[0].some((t) => t.text === 'Fortsetzung auf Seite 2')).toBe(true);
    expect(seiten[1].map((t) => t.text)).toEqual(expect.arrayContaining(['Absatz 1', 'Absatz 20', 'i.A. Max Muster']));
  });

  it('beim Voranstellen kommen alle Seiten des Deckblatts vor den Scan', async () => {
    const scan = await PDFDocument.create();
    scan.addPage([841.68, 595.2]);
    const d = await PDFDocument.load(await deckblattVoranstellen(await deckblattPdf(daten(12)), await scan.save()));
    expect(d.getPages().map((p) => Math.round(p.getWidth()))).toEqual([595, 595, 842]);
  });
});
