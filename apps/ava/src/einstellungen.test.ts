import { describe, expect, it } from 'vitest';
import type { AvaEinstellungen } from './einstellungen';
import { einstellungenAus, fuerDatei, VORGABE } from './einstellungen';

describe('Einstellungen lesen', () => {
  it('falsche Typen fallen auf die Vorgabe zurück, Listen behalten die lesbaren Einträge', () => {
    const e = einstellungenAus({
      ablage: { gewerke: 5, auftrag: null, archive: ['Alt', 3], mailOrdner: 'Post' },
      pruefung: { mwstProzent: '19', einbehaltProzent: 5, sicherheitMaengelProzent: 'x' },
      rechnungen: { muster: [], arten: [null, { kuerzel: 'AZ' }, { name: 'ohne Kürzel' }] },
      mail: { vorlagen: [null, { name: 'Alt', betreff: 'B' }] },
      deckblatt: { buero: ['x'] },
      lv: { neuesFormat: 'doc' },
    });
    expect(e.ablage).toMatchObject({ gewerke: 'Gewerke', auftrag: 'Auftrag', archive: ['Alt'], mailOrdner: VORGABE.ablage.mailOrdner });
    expect(e.pruefung).toEqual({ ...VORGABE.pruefung, einbehaltProzent: 5 });
    expect(e.rechnungen.muster).toEqual(VORGABE.rechnungen.muster);
    expect(e.rechnungen.arten).toEqual([{ kuerzel: 'AZ', name: 'AZ' }]);
    expect(e.mail.vorlagen).toEqual([{ id: 'vorlage2', name: 'Alt', an: '', cc: '', betreff: 'B', text: '' }].map((v) => ({ ...v, id: 'vorlage1' })));
    expect(e.deckblatt.buero).toBe('');
    expect(e.lv.neuesFormat).toBe('aslv');
  });
});

describe('Einstellungen speichern', () => {
  const roh = {
    zukunft: { an: true },
    scan: { ordner: 'S:/Scans', aufloesung: 300 },
    lvDruck: { stil: 'kompakt', logo: 'L.png' },
    rechnungen: { arten: [{ kuerzel: 'AB', name: 'Abschlag', abschlag: true, farbe: 'rot' }] },
  };

  it('Bereiche, Angaben und Werte einer neueren Version bleiben stehen', () => {
    const e = einstellungenAus(roh);
    expect(e.lvDruck.stil).toBe('klassisch');
    const datei = fuerDatei({ ...e, scan: { ...e.scan, ordner: 'T:/Neu' }, lvDruck: { ...e.lvDruck, logo: 'M.png' } }, roh);
    expect(datei).toMatchObject({ zukunft: { an: true }, scan: { ordner: 'T:/Neu', aufloesung: 300 }, lvDruck: { stil: 'kompakt', logo: 'M.png' }, rechnungen: roh.rechnungen });
  });

  it('eine geänderte Angabe ersetzt den Wert, eine entfernte verschwindet', () => {
    const alt = { lvDruck: { stil: 'kompakt' }, pruefung: { sicherheitMaengelProzent: 5 } };
    const e = einstellungenAus(alt);
    const { sicherheitMaengelProzent: _s, ...pruefung } = e.pruefung;
    const neu: AvaEinstellungen = { ...e, lvDruck: { ...e.lvDruck, stil: 'modern' }, pruefung };
    const datei = fuerDatei(neu, alt) as unknown as AvaEinstellungen;
    expect(datei.lvDruck.stil).toBe('modern');
    expect(datei.pruefung).not.toHaveProperty('sicherheitMaengelProzent');
    expect(einstellungenAus(datei)).toEqual(neu);
  });
});
