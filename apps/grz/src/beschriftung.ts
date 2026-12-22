import type { Point } from '@core/geometry';
import { centroid, labelPoint, polygonArea } from '@core/geometry';
import type { MultiPolygon } from '@core/polygon';
import { areaMP, diffMP, intersectMP, polygoneOf, unionAll } from '@core/polygon';

/**
 * Beschriftung im Lageplan: Punkt im eindeutigen Anteil einer Fläche – nicht unter dem Gebäude oder unter Flächen, die
 * sie überlagern; bei mehreren Teilstücken im größten. Ohne eindeutigen Anteil (ganz überdeckt) im Umriss selbst.
 */
export function beschriftungsPunkt(eindeutig: MultiPolygon, umriss: readonly Point[]): Point {
  let best: { aussen: Point[]; loecher: Point[][]; a: number } | null = null;
  for (const p of polygoneOf(eindeutig)) {
    const a = polygonArea(p.aussen) - p.loecher.reduce((s, h) => s + polygonArea(h), 0);
    if (a > 1e-6 && (!best || a > best.a)) best = { ...p, a };
  }
  return best ? labelPoint(best.aussen, best.loecher) : labelPoint(umriss);
}

/**
 * Maßtext einer Teilfläche des Gebäudes: in ihrer Mitte, bei einer Lageplanfläche im Gebäude im freien Rest (`frei`) –
 * sonst stünde der Text auf deren Nummer und Muster. Ganz überdeckt: in der Mitte.
 */
export function teilBeschriftung(teil: readonly Point[], belegt: MultiPolygon): { p: Point; frei: boolean } {
  const mp = unionAll([teil]);
  if (areaMP(intersectMP(mp, belegt)) < 0.01) return { p: centroid([...teil]), frei: true };
  return { p: beschriftungsPunkt(diffMP(mp, belegt), teil), frei: false };
}

/** Beschriftungen, die sich in voller Länge überschneiden würden (ids) – sie zeigen nur ihre Nummer. Maße in Metern, Textbreite geschätzt. */
export function zuEng(texte: readonly { id: string; p: Point; text: string }[], schrift: number): Set<string> {
  const breite = (t: string) => t.length * schrift * 0.55;
  const out = new Set<string>();
  texte.forEach((a, i) =>
    texte.slice(i + 1).forEach((b) => {
      if (Math.abs(a.p.x - b.p.x) >= (breite(a.text) + breite(b.text)) / 2 || Math.abs(a.p.y - b.p.y) >= schrift * 1.2) return;
      out.add(a.id).add(b.id);
    }),
  );
  return out;
}

/** Länge der Maßstabsleiste: runde Länge (1, 2, 5, 10, 20, 50 … m), etwa ein Fünftel der Planbreite */
export function massstabLaenge(breite: number): number {
  const ziel = breite / 5;
  const stufen = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
  let best = stufen[0];
  for (const s of stufen) if (s <= ziel) best = s;
  return best;
}

/** Punkte 1 pt = 4/3 px (CSS) */
export const PT = 4 / 3;
