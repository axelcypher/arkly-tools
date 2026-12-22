import type { Shape, Storey } from '@core/model';
import { raumNutzung, woflArt } from '@core/norms';

/**
 * „Nach Raumnamen vorschlagen“: Anrechnung nach WoFlV für alle Räume eines Geschosses. Die Wohnung bleibt, wie sie ist –
 * nie automatisch „Wohnung = Geschoss“ (WoFlV: Wohnfläche je Wohnung). Abzugsflächen bleiben unverändert: ohne eigene
 * Anrechnung erben sie Kategorie, Faktor und Wohnung des Raums, in dem sie liegen (`effektiveWofl`), eine eigene ist
 * bewusst gewählt.
 */
export function wohnflaecheVorschlagen(storey: Storey): Storey {
  const vorschlag = (sh: Shape): Shape => {
    if (sh.kind !== 'room' || sh.subtract) return sh;
    const art = woflArt(sh.name, storey, raumNutzung(sh));
    if (art === 'keine') return { ...sh, wofl: { ...sh.wofl, kategorie: 'keine' } };
    if (art === 'freisitz') return { ...sh, wofl: { ...sh.wofl, kategorie: 'freisitz' } };
    return sh.wofl.kategorie === 'keine' || sh.wofl.kategorie === 'freisitz' ? { ...sh, wofl: { ...sh.wofl, kategorie: 'voll' } } : sh;
  };
  return { ...storey, shapes: storey.shapes.map(vorschlag) };
}
