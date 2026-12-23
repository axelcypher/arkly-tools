import { describe, expect, it } from 'vitest';
import type { AvaProjekt } from '../avaDaten';
import { leeresAvaProjekt } from '../avaDaten';
import { lvAngabenZuordnen, verwaisteNachtraege, verwaisteVergaben } from './verwaist';

const ava = (): AvaProjekt => ({
  ...leeresAvaProjekt(),
  aufmasse: [{ gewerk: 'G8', lv: 'alt.aslv', staende: [], zeilen: [{ id: 'm1', oz: '01.0010', stand: 0, ansatz: '1' }] }],
  vergaben: [{ gewerk: 'G8', lv: 'alt.aslv', termin: { ort: 'Büro' }, bieter: [], neuerSchluessel: 1 }, { gewerk: 'G4', lv: 'alt.aslv', termin: {}, bieter: [] }, 'unlesbar'],
  nachtraege: [{ gewerk: 'G8', lv: 'alt.aslv', nachtraege: [{ nr: 1, titel: 'Mehr', status: 'beauftragt' }] }],
});

describe('Angaben einer umbenannten LV-Datei', () => {
  it('werden gefunden, solange es die Datei nicht gibt', () => {
    const a = ava();
    expect(verwaisteVergaben(a.vergaben, 'G8', ['neu.aslv'])).toEqual(['alt.aslv']);
    expect(verwaisteVergaben(a.vergaben, 'G8', ['alt.aslv'])).toEqual([]);
    expect(verwaisteNachtraege(a.nachtraege, 'G8', ['neu.aslv'])).toEqual([{ lv: 'alt.aslv', anzahl: 1 }]);
    expect(verwaisteNachtraege(undefined, 'G8', [])).toEqual([]);
  });

  it('lassen sich zuordnen: alle drei Listen, unbekannte Schlüssel und andere Gewerke bleiben', () => {
    const n = lvAngabenZuordnen(ava(), 'G8', 'alt.aslv', 'neu.aslv', true);
    expect(n.aufmasse![0].lv).toBe('neu.aslv');
    expect(n.vergaben).toEqual([{ gewerk: 'G8', lv: 'neu.aslv', termin: { ort: 'Büro' }, bieter: [], neuerSchluessel: 1 }, { gewerk: 'G4', lv: 'alt.aslv', termin: {}, bieter: [] }, 'unlesbar']);
    expect(n.nachtraege).toMatchObject([{ lv: 'neu.aslv' }]);
  });

  it('nie über vorhandene Angaben des Ziels; Nachträge nur auf Wunsch', () => {
    const a = ava();
    a.vergaben!.push({ gewerk: 'G8', lv: 'neu.aslv', termin: { ort: 'Rathaus' }, bieter: [] });
    const n = lvAngabenZuordnen(a, 'G8', 'alt.aslv', 'neu.aslv', false);
    expect(n.vergaben).toEqual(a.vergaben);
    expect(n.nachtraege).toEqual(a.nachtraege);
    expect(n.aufmasse![0].lv).toBe('neu.aslv');
  });
});
