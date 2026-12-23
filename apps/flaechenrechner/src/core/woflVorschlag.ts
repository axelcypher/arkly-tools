import type { Shape, Storey } from '@core/model';
import { raumNutzung, woflArt } from '@core/norms';

/**
 * „Nach Raumnamen vorschlagen“: Anrechnung nach WoFlV für alle Räume eines Geschosses. Die Wohnung bleibt, wie sie ist –
 * nie automatisch „Wohnung = Geschoss“ (WoFlV: Wohnfläche je Wohnung). Abzugsflächen bleiben unverändert: ohne eigene
 * Anrechnung erben sie Kategorie, Faktor und Wohnung des Raums, in dem sie liegen (`effektiveWofl`), eine eigene ist
 * bewusst gewählt. Passt schon alles, bleibt das Geschoss dasselbe Objekt – kein Rückgängig-Schritt.
 */
export function wohnflaecheVorschlagen(storey: Storey): Storey {
  const vorschlag = (sh: Shape): Shape => {
    if (sh.kind !== 'room' || sh.subtract) return sh;
    const art = woflArt(sh.name, storey, raumNutzung(sh));
    const { kategorie } = sh.wofl;
    // „voll“, „Raumteile nach lichter Höhe“ und „individuell“ rechnen den Raum schon an: gewählt ist gewählt
    const neu = art === 'keine' || art === 'freisitz' ? art : kategorie === 'keine' || kategorie === 'freisitz' ? 'voll' : kategorie;
    return neu === kategorie ? sh : { ...sh, wofl: { ...sh.wofl, kategorie: neu } };
  };
  const shapes = storey.shapes.map(vorschlag);
  return shapes.some((sh, i) => sh !== storey.shapes[i]) ? { ...storey, shapes } : storey;
}
