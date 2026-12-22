import type { MultiPolygon } from '@core/polygon';
import { intersectMP, unionMP } from '@core/polygon';

/** Baukörper eines Geschosses: Grundriss mp vom Fußboden e an h Meter hoch */
export interface Koerper {
  id: string;
  e: number;
  h: number;
  mp: MultiPolygon;
  /** sicher angerechneter Teil von mp – nur ihn dürfen spätere Körper als schon gezählt abziehen */
  belegt: MultiPolygon;
  /** kennzeichnet `belegt` für den Zwischenspeicher der Schnitte (Geschoss und gezählte Räume) */
  schluessel: string;
  /** angerechnete Fläche innerhalb von mp (Schnitt mit den Körpern `schnitt`, leer: der ganze Grundriss) */
  flaeche: (mp: MultiPolygon, schnitt: string) => number;
}

/** Höhen gelten bis zu diesem Unterschied als gleich [m] (Rundung auf cm) */
const GLEICH = 0.02;

/**
 * Rauminhalt je Körper [m³], jede Stelle einmal: Was ein Körper in Grundriss und Höhe mit dem angerechneten Teil der vorigen
 * teilt (Galerie in der Halle), zählt nur beim ersten. Die Summe ist der Inhalt der vereinigten Körper.
 */
export function baumassen(koerper: readonly Koerper[]): Map<string, number> {
  const out = new Map<string, number>();
  koerper.forEach((k, i) => {
    let v = k.h * k.flaeche(k.mp, '');
    const vorige = koerper.slice(0, i).filter((x) => x.belegt.length && Math.min(x.e + x.h, k.e + k.h) - Math.max(x.e, k.e) > GLEICH);
    // waagerechte Schichten, in denen sich die Menge der gleich hoch liegenden Körper nicht ändert
    const grenzen = [k.e, k.e + k.h, ...vorige.flatMap((x) => [x.e, x.e + x.h])].filter((z) => z >= k.e && z <= k.e + k.h).sort((a, b) => a - b);
    for (let j = 1; j < grenzen.length; j++) {
      const [von, bis] = [grenzen[j - 1], grenzen[j]];
      const mitte = (von + bis) / 2;
      const hier = vorige.filter((x) => x.e < mitte && x.e + x.h > mitte);
      if (bis - von < 1e-9 || !hier.length) continue;
      v -= k.flaeche(intersectMP(k.mp, unionMP(...hier.map((x) => x.belegt))), hier.map((x) => x.schluessel).join(';')) * (bis - von);
    }
    out.set(k.id, Math.max(0, v));
  });
  return out;
}
