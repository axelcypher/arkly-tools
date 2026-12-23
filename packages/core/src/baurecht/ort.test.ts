import { describe, expect, it } from 'vitest';
import { createProject } from '../model';
import { faktenZurLage } from './geodienste';
import { koordinatenFremd, ortGeaendert, ortVon } from './ort';

describe('Ort des Vorhabens', () => {
  it('Anschrift und Grundstück vereinheitlicht, Lage nur aus passenden Koordinaten', () => {
    const p = createProject();
    p.meta.adresse = { strasse: ' Musterweg  1', plz: '59494', ort: 'Soest' };
    const o = ortVon(p)!;
    expect(o.adresse).toBe('musterweg 1|59494|soest|||');
    expect(o.lage).toBeNull();
    expect(ortGeaendert(o, { ...o })).toBeUndefined();
    expect(ortGeaendert(o, { ...o, adresse: 'x' })).toMatch(/Anschrift/);
    expect(ortGeaendert(undefined, o)).toMatch(/ohne Ortsangabe/);
    expect(ortGeaendert(o, undefined)).toBeUndefined();
  });

  it('eine Angabe mit Beleg zu einer früheren Lage behält den Vermerk der Lage (Anzeige „frühere Lage“ statt „Bestätigen“)', () => {
    const f = faktenZurLage({ x: { wert: true, herkunft: 'manuell', sicherheit: 'sicher', bestaetigt: { von: 'TP', am: '2026-11-12', grund: 'Auskunft der Behörde', lage: '1,1' } } }, '2,2');
    expect(f.x).toMatchObject({ sicherheit: 'hinweis', lage: '1,1' });
    expect(f.x.bestaetigt).toBeUndefined();
  });
});

describe('Koordinaten einer anderen Anschrift', () => {
  const k = { epsg: 25832 as const, ost: 1, nord: 2, lat: 0, lon: 0, adresse: 'Musterweg 1, 59494 Soest', quelle: 'Test', stand: '2026-11-12' };

  it('neue Anschrift ohne Straße: nicht abfragbar, die alten Koordinaten gehören trotzdem nicht dazu', () => {
    const p = createProject();
    p.meta.koordinaten = k;
    p.meta.adresse = { strasse: 'Musterweg 1', plz: '59494', ort: 'Soest' };
    expect(koordinatenFremd(p.meta)).toBe(false);
    expect(ortVon(p)!.lage).toBe('1,2');
    p.meta.adresse = { strasse: '', plz: '48143', ort: 'Münster' };
    expect(koordinatenFremd(p.meta)).toBe(true);
    expect(ortVon(p)!.lage).toBeNull();
  });

  it('ohne Koordinaten bzw. ohne vermerkte Anschrift', () => {
    const p = createProject();
    expect(koordinatenFremd(p.meta)).toBe(false);
    p.meta.koordinaten = { ...k, adresse: undefined as unknown as string };
    expect(koordinatenFremd(p.meta)).toBe(false);
    p.meta.adresse = { strasse: 'Musterweg 1', plz: '59494', ort: 'Soest' };
    expect(koordinatenFremd(p.meta)).toBe(true);
  });
});
