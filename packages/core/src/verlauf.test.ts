import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerlaufStand } from './verlauf';
import { leererVerlauf, naechsterSchritt, naechsteWiederholung, verlauf, weichtAb } from './verlauf';

type P = { name: string; n?: number };

describe('Verlauf (Rückgängig/Wiederholen)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** kleiner Store wie in den Apps */
  const store = (grenze?: number) => {
    const v = verlauf<P>({ grenze });
    const s = {
      wert: { name: 'A' } as P,
      stand: leererVerlauf<P>() as VerlaufStand<P>,
      aendern: (neu: P, aktion?: string, zusammenfassen?: string) => uebernehmen(v.aendern(s.stand, s.wert, neu, { aktion, zusammenfassen })),
      zurueck: () => uebernehmen(v.rueckgaengig(s.stand, s.wert)),
      vor: () => uebernehmen(v.wiederholen(s.stand, s.wert)),
      festhalten: () => (s.stand = v.festhalten(s.stand, s.wert)),
    };
    const uebernehmen = (r: { wert: P; verlauf: VerlaufStand<P> } | null) => {
      if (r) [s.wert, s.stand] = [r.wert, r.verlauf];
      return !!r;
    };
    return s;
  };

  it('nennt den Schritt und nimmt ihn mit zurück und wieder vor', () => {
    const s = store();
    s.aendern({ name: 'B' }, 'Umbenennen');
    s.aendern({ name: 'C' }, 'IFC aktualisieren');
    expect(naechsterSchritt(s.stand)).toBe('IFC aktualisieren');
    s.zurueck();
    expect([s.wert.name, naechsterSchritt(s.stand), naechsteWiederholung(s.stand)]).toEqual(['B', 'Umbenennen', 'IFC aktualisieren']);
    s.zurueck();
    expect([s.zurueck(), naechsterSchritt(s.stand)]).toEqual([false, null]);
    s.vor();
    s.vor();
    expect([s.wert.name, s.vor(), naechsterSchritt(s.stand)]).toEqual(['C', false, 'IFC aktualisieren']);
    s.zurueck();
    s.aendern({ name: 'D' });
    expect(s.stand.future).toEqual([]);
    expect(s.stand.pastAktionen).toEqual(['Umbenennen', 'Änderung']);
  });

  it('fasst schnelle Folgen derselben Eingabe zusammen – nicht nach einer Pause, anderem Feld oder Rückgängig', () => {
    const s = store();
    s.aendern({ name: 'AB' }, 'Name', 'name');
    s.aendern({ name: 'ABC' }, 'Name', 'name');
    expect(s.stand.past).toEqual([{ name: 'A' }]);
    vi.advanceTimersByTime(1000);
    s.aendern({ name: 'ABCD' }, 'Name', 'name');
    s.aendern({ name: 'ABCD', n: 1 }, 'Zahl', 'zahl');
    expect(s.stand.past).toHaveLength(3);
    s.zurueck();
    s.aendern({ name: 'ABCD', n: 2 }, 'Zahl', 'zahl');
    expect(s.stand.past).toHaveLength(3);
  });

  it('Grenze, unveränderter Wert, Festhalten vor dem Ziehen', () => {
    const s = store(2);
    for (const name of ['B', 'C', 'D']) s.aendern({ name });
    expect(s.stand.past.map((p) => p.name)).toEqual(['B', 'C']);
    expect(s.stand.pastAktionen).toHaveLength(2);
    expect(s.aendern(s.wert)).toBe(false);
    s.festhalten();
    s.wert = { name: 'gezogen' };
    s.zurueck();
    expect(s.wert.name).toBe('D');
  });

  it('„wieder wie gespeichert“ ist keine Änderung', () => {
    const basis = { name: 'A' };
    expect([weichtAb(basis, basis), weichtAb({ name: 'A' }, basis), weichtAb({ name: 'B' }, basis), weichtAb(basis, null)]).toEqual([false, false, true, true]);
  });
});
