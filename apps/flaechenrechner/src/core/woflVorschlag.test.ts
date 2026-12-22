import { describe, expect, it } from 'vitest';
import { computeProject } from '@core/calc';
import { rectPoints } from '@core/geometry';
import type { WoflAngaben } from '@core/model';
import { createProject, createRoom } from '@core/model';
import { abzugSetzen } from './abzug';
import { wohnflaecheVorschlagen } from './woflVorschlag';

/** Raum 20 m² mit Pfeiler 0,25 m² (Abzugsfläche); Wohnfläche nach „Nach Raumnamen vorschlagen“ */
function nachVorschlag(name: string, wofl: WoflAngaben) {
  const p = createProject('Haus');
  const raum = { ...createRoom(rectPoints({ x: 0, y: 0 }, { x: 5, y: 4 }), '0.01', name), wofl };
  const pfeiler = abzugSetzen({ ...createRoom(rectPoints({ x: 1, y: 1 }, { x: 1.5, y: 1.5 }), '', 'Pfeiler'), wofl }, true);
  p.storeys[0].shapes.push(raum, pfeiler);
  p.storeys[0] = wohnflaecheVorschlagen(p.storeys[0]);
  return { ergebnis: computeProject(p), pfeiler: p.storeys[0].shapes[1], raum: p.storeys[0].shapes[0] };
}

describe('„Nach Raumnamen vorschlagen“', () => {
  it('Abzugsfläche erbt weiter vom Raum: voll, Freisitz und ohne Anrechnung', () => {
    const wohnen = nachVorschlag('Wohnen', { kategorie: 'keine', wohnung: 'WE 01' });
    expect(wohnen.ergebnis.wohnungen.map((w) => w.wohnung)).toEqual(['WE 01']);
    expect(wohnen.ergebnis.total.wofl).toBeCloseTo(19.75, 6);
    expect(wohnen.pfeiler).toMatchObject({ wofl: { kategorie: 'keine', wohnung: '' } });

    const balkon = nachVorschlag('Balkon', { kategorie: 'keine', wohnung: 'WE 01' });
    expect(balkon.raum).toMatchObject({ wofl: { kategorie: 'freisitz' } });
    expect(balkon.ergebnis.total.wofl).toBeCloseTo(19.75 * 0.25, 6);

    const keller = nachVorschlag('Heizraum', { kategorie: 'voll', wohnung: 'WE 01' });
    expect(keller.raum).toMatchObject({ wofl: { kategorie: 'keine' } });
    expect(keller.ergebnis.total.wofl).toBeCloseTo(0, 6);
  });

  it('eigene Anrechnung eines Abzugs und gewählte Höhenanrechnung eines Raums bleiben', () => {
    const p = createProject('Haus');
    const wofl = { kategorie: 'hoehen' as const, wohnung: 'WE 01', anteile: { h2: 0.5, h12: 0.5, h01: 0 } };
    const raum = { ...createRoom(rectPoints({ x: 0, y: 0 }, { x: 5, y: 4 }), '0.01', 'Schlafen'), wofl };
    const abzug = { ...createRoom(rectPoints({ x: 1, y: 1 }, { x: 2, y: 2 }), '', 'Treppe'), subtract: true, wofl: { kategorie: 'voll' as const, wohnung: 'WE 01' } };
    p.storeys[0].shapes.push(raum, abzug);
    expect(wohnflaecheVorschlagen(p.storeys[0]).shapes).toEqual([raum, abzug]);
  });

  it('passt schon alles, bleibt das Geschoss dasselbe Objekt (kein Rückgängig-Schritt)', () => {
    const p = createProject('Haus');
    p.storeys[0].shapes.push(createRoom(rectPoints({ x: 0, y: 0 }, { x: 5, y: 4 }), '0.01', 'Wohnen'), createRoom(rectPoints({ x: 6, y: 0 }, { x: 8, y: 4 }), '0.02', 'Heizraum'));
    const einmal = wohnflaecheVorschlagen(p.storeys[0]);
    expect(einmal).not.toBe(p.storeys[0]); // Gegenprobe: beim ersten Mal ändert sich etwas
    expect(wohnflaecheVorschlagen(einmal)).toBe(einmal);
  });
});
