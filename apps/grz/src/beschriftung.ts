import type { Point } from '@core/geometry';
import { bounds, centroid, labelPoint, polygonArea } from '@core/geometry';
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

/** geschätzte Textbreite in der Einheit der Schriftgröße (0,48 em je Zeichen, gemessen an Ziffern und Nutzungsnamen im Plan) */
export const textBreite = (text: string, schrift: number): number => text.length * schrift * 0.48;

/** Rechteck b × h um p */
const kasten = (p: Point, b: number, h: number): Point[] => [
  { x: p.x - b / 2, y: p.y - h / 2 },
  { x: p.x + b / 2, y: p.y - h / 2 },
  { x: p.x + b / 2, y: p.y + h / 2 },
  { x: p.x - b / 2, y: p.y + h / 2 },
];

/**
 * Maßtext einer Teilfläche des Gebäudes: in ihrer Mitte, bei einer Lageplanfläche im Gebäude im freien Rest (`frei`) –
 * sonst stünde der Text auf deren Nummer und Muster. Der ganze Text (breite × hoehe in Metern) soll dort Platz haben; geht
 * das nirgends, bleibt er wenigstens waagerecht in der Teilfläche. Ganz überdeckt: in der Mitte.
 */
export function teilBeschriftung(teil: readonly Point[], belegt: MultiPolygon, { breite = 0, hoehe = 0 }: { breite?: number; hoehe?: number } = {}): { p: Point; frei: boolean } {
  const mp = unionAll([teil]);
  if (areaMP(intersectMP(mp, belegt)) < 0.01) return { p: centroid([...teil]), frei: true };
  const rest = diffMP(mp, belegt);
  const p = beschriftungsPunkt(rest, teil);
  const b = bounds([...teil]);
  // waagerecht in der Teilfläche halten; breiter als sie: in ihre Mitte
  const xMin = b.minX + breite / 2;
  const xMax = b.maxX - breite / 2;
  const halten = (x: number) => (xMin > xMax ? (b.minX + b.maxX) / 2 : Math.min(xMax, Math.max(xMin, x)));
  const passt = (q: Point) => areaMP(diffMP(unionAll([kasten(q, breite, hoehe)]), rest)) < 1e-6;
  if (breite > 0 && hoehe > 0 && xMin <= xMax && !passt(p)) {
    // Stelle mit Platz für den ganzen Text, möglichst nah am Punkt
    const N = 16;
    const stellen: Point[] = [];
    for (let i = 0; i <= N; i++)
      for (const x of [halten(p.x), ...Array.from({ length: N + 1 }, (_, j) => xMin + ((xMax - xMin) * j) / N)]) stellen.push({ x, y: b.minY + hoehe / 2 + ((b.maxY - b.minY - hoehe) * i) / N });
    const weit = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y);
    const q = stellen.sort((u, v) => weit(u) - weit(v)).find(passt);
    if (q) return { p: q, frei: false };
  }
  return { p: { x: halten(p.x), y: p.y }, frei: false };
}

/** Beschriftungen, die sich in voller Länge überschneiden würden (ids) – sie zeigen nur ihre Nummer. Maße in Metern, Textbreite geschätzt. */
export function zuEng(texte: readonly { id: string; p: Point; text: string }[], schrift: number): Set<string> {
  const out = new Set<string>();
  texte.forEach((a, i) =>
    texte.slice(i + 1).forEach((b) => {
      if (Math.abs(a.p.x - b.p.x) >= (textBreite(a.text, schrift) + textBreite(b.text, schrift)) / 2 || Math.abs(a.p.y - b.p.y) >= schrift * 1.2) return;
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
