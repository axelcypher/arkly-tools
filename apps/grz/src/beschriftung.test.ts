import { describe, expect, it } from 'vitest';
import { pointInPolygon, rectPoints } from '@core/geometry';
import { areaMP, diffMP, intersectMP, unionAll } from '@core/polygon';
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

  it('Maßtext bleibt im Gebäude und im freien Streifen (Fläche 4 m breit unten in der Mitte bzw. zwei Flächen an den Seiten)', () => {
    const teil = rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 });
    const mass = { breite: 5, hoehe: 0.6 };
    const ecken = (p: { x: number; y: number }) => rectPoints({ x: p.x - mass.breite / 2, y: p.y - mass.hoehe / 2 }, { x: p.x + mass.breite / 2, y: p.y + mass.hoehe / 2 });
    const mitte = [rectPoints({ x: 3, y: 0 }, { x: 7, y: 7 })];
    const seiten = [rectPoints({ x: 0, y: 1 }, { x: 3, y: 8 }), rectPoints({ x: 7, y: 1 }, { x: 10, y: 8 })];
    for (const flaechen of [mitte, seiten]) {
      const kasten = unionAll([ecken(teilBeschriftung(teil, unionAll(flaechen), mass).p)]);
      expect(areaMP(diffMP(kasten, unionAll([teil])))).toBeCloseTo(0, 6);
      expect(areaMP(intersectMP(kasten, unionAll(flaechen)))).toBeCloseTo(0, 6);
    }
    // nirgends genug Platz (ringsum schmaler Rest): wenigstens waagerecht im Gebäude
    const p = teilBeschriftung(teil, unionAll([rectPoints({ x: 0.5, y: 0.2 }, { x: 10, y: 7.8 })]), mass).p;
    expect(p.x).toBeGreaterThanOrEqual(2.5);
    expect(p.x).toBeLessThanOrEqual(7.5);
  });

  it('Texte mit wenig Abstand bleiben in voller Länge stehen (Breite nicht zu groß geschätzt)', () => {
    // Demoprojekt bei 1440 × 900: 162 und 120 px breit, 15 px Abstand (31 und 23 Zeichen, Schrift 11 px)
    const texte = [
      { id: 'a', p: { x: 0, y: 0 }, text: '1 · Garage / Carport · 30,00 m²' },
      { id: 'b', p: { x: (162 + 120) / 2 + 15, y: 0 }, text: '3 · Terrasse · 16,00 m²' },
    ];
    expect(zuEng(texte, 11).size).toBe(0);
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
