import { describe, expect, it } from 'vitest';
import { SpeicherDateien } from './dateien';
import type { AvaEinstellungen } from './einstellungen';
import { VORGABE } from './einstellungen';
import type { Kontext } from './abrechnung/ablauf';
import { auftragsordner } from './abrechnung/ablauf';
import { neuesLvPfad, ordnerPfad, projektLesen } from './projekt';

const P = '/server/P99';
const mit = (ablage: Partial<AvaEinstellungen['ablage']>): AvaEinstellungen => ({ ...VORGABE, ablage: { ...VORGABE.ablage, ...ablage } });
const lesen = (dateien: string[], e: AvaEinstellungen) => {
  const fs = new SpeicherDateien();
  for (const d of dateien) fs.setze(P, d, new Uint8Array([1]));
  return projektLesen(fs, P, e);
};
const namen = (l: { name: string }[]) => l.map((d) => d.name);

describe('mehrteilige Unterordner', () => {
  it('„Auftrag/Rechnungen“ und „LV/aktuell“: abgelegte Dateien werden wiedergefunden', async () => {
    const e = mit({ auftrag: '\\Auftrag\\Rechnungen\\', lv: 'LV/aktuell', korrespondenz: 'Auftrag/Post' });
    const g = 'Gewerke/G08 Fenster';
    expect(auftragsordner({ e } as Kontext, { pfad: g } as never, 'G8')).toBe(`${g}/Auftrag/Rechnungen`);
    expect(auftragsordner({ e } as Kontext, null, 'G8')).toBe('Gewerke/G08/Auftrag/Rechnungen');
    const s = await lesen(
      [
        `${g}/Auftrag/Rechnungen/P99 R002 Fenster Muster 251024 AB1.pdf`,
        `${g}/Auftrag/Rechnungen/2026/01/P99 R003 Fenster Muster 251024 AB2.pdf`,
        `${g}/Auftrag/Vertrag.pdf`,
        `${g}/LV/aktuell/LV Fenster.aslv`,
        `${g}/LV/alt/LV Alt.aslv`,
        `${g}/Auftrag/Post/Mail.eml`,
      ],
      e,
    );
    const gw = s.gewerke[0];
    expect(namen(gw.rechnungen)).toEqual(['P99 R002 Fenster Muster 251024 AB1.pdf', 'P99 R003 Fenster Muster 251024 AB2.pdf']);
    expect(namen(gw.lvs)).toEqual(['LV Fenster.aslv']);
    expect(namen(gw.korrespondenz)).toEqual(['Mail.eml']);
    expect(namen(gw.sonstige).sort()).toEqual(['LV Alt.aslv', 'Vertrag.pdf']);
  });

  it('liegt die Korrespondenz im Auftragsordner, zählt der innere Ordner', async () => {
    const s = await lesen(['Gewerke/G08/Auftrag/Post/Brief.pdf', 'Gewerke/G08/Auftrag/Auftrag.pdf'], mit({ korrespondenz: 'Auftrag/Post' }));
    expect(namen(s.gewerke[0].korrespondenz)).toEqual(['Brief.pdf']);
    expect(namen(s.gewerke[0].auftrag)).toEqual(['Auftrag.pdf']);
  });

  it('ohne Auftragsordner liegen Rechnungen direkt beim Gewerk', async () => {
    const e = mit({ auftrag: '' });
    expect(auftragsordner({ e } as Kontext, { pfad: 'Gewerke/G08' } as never, 'G8')).toBe('Gewerke/G08');
    const s = await lesen(['Gewerke/G08/P99 R002 Fenster Muster 251024 AB1.pdf', 'Gewerke/G08/Plan.pdf'], e);
    expect(namen(s.gewerke[0].rechnungen)).toHaveLength(1);
    expect(namen(s.gewerke[0].sonstige)).toEqual(['Plan.pdf']);
  });

  it('Ordner der Gewerke mit „\\“ und Mailordner mit Unterordner', async () => {
    const s = await lesen(['Bau/Gewerke/G08/LV.aslv', 'Schriftverkehr/Mails/a.eml', 'Schriftverkehr/b.eml'], mit({ gewerke: 'Bau\\Gewerke', mailOrdner: ['Schriftverkehr\\Mails'] }));
    expect(s.gewerkeOrdner).toBe('Bau/Gewerke');
    expect(namen(s.gewerke[0].lvs)).toEqual(['LV.aslv']);
    expect(namen(s.mails)).toEqual(['a.eml']);
    expect(ordnerPfad('/a\\b/', '', undefined, 'c')).toBe('a/b/c');
  });
});

describe('neue LV-Datei', () => {
  it('„Sanitär/Heizung“ legt keinen Unterordner an und erscheint in der LV-Liste', async () => {
    const pfad = neuesLvPfad(VORGABE.ablage, { pfad: 'Gewerke/G12 HLS' }, 'G12', 'P99 LV', 'Sanitär/Heizung: EG?', 'aslv');
    expect(pfad).toBe('Gewerke/G12 HLS/P99 LV Sanitär Heizung EG.aslv');
    expect(namen((await lesen([pfad], VORGABE)).gewerke[0].lvs)).toEqual(['P99 LV Sanitär Heizung EG.aslv']);
    expect(neuesLvPfad(VORGABE.ablage, null, 'G8', 'P99/A LV', '', 'oalv')).toBe('Gewerke/G08/P99 A LV.oalv');
  });
});
