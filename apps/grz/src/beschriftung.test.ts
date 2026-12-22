import { describe, expect, it } from 'vitest';
import { pointInPolygon, rectPoints } from '@core/geometry';
import { unionAll } from '@core/polygon';
import { teilBeschriftung, zuEng } from './beschriftung';

describe('Beschriftung im Lageplan', () => {
  it('Maßtext einer Gebäude-Teilfläche steht neben einer Lageplanfläche im Gebäude; sonst in der Mitte', () => {
    const teil = rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 });
    const innen = rectPoints({ x: 2, y: 2 }, { x: 6, y: 6 });
    const r = teilBeschriftung(teil, unionAll([innen]));
    expect(pointInPolygon(r.p, innen)).toBe(false);
    expect(pointInPolygon(r.p, teil)).toBe(true);
    for (const belegt of [[], unionAll([rectPoints({ x: 10, y: 0 }, { x: 14, y: 8 })])]) {
      const m = teilBeschriftung(teil, belegt);
      expect(m.frei).toBe(true);
      expect(m.p.x).toBeCloseTo(5, 6);
      expect(m.p.y).toBeCloseTo(4, 6);
    }
  });

  it('nur überschneidende Texte werden auf die Nummer gekürzt', () => {
    const texte = [
      { id: 'a', p: { x: 0, y: 0 }, text: '1 · Garage / Carport · 30,00 m²' },
      { id: 'b', p: { x: 5, y: 0.2 }, text: '3 · Terrasse · 16,00 m²' },
      { id: 'c', p: { x: 0, y: 5 }, text: '2 · Zufahrt · 30,00 m²' },
    ];
    expect([...zuEng(texte, 0.5)].sort()).toEqual(['a', 'b']);
    // hineingezoomt (kleinere Schrift in Metern) passen alle
    expect(zuEng(texte, 0.1).size).toBe(0);
  });
});
