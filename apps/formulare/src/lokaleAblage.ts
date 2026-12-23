/**
 * Abweichende Ablage eines Projekts, solange sie nicht in seiner Projektdatei steht (dort: Abschnitt „ablage“,
 * `projektAblage.ts` im Kern). Bis 0.67 lag sie nur auf diesem Rechner („formulare:export-projekte“, je Kürzel). Sie
 * wandert beim Öffnen des Projekts in die Projektdatei (antragStore.ts); Projekte ohne Projektdatei behalten sie hier, bis
 * es eine gibt. Der alte Eintrag bleibt stehen – der Vermerk sagt, für welche Projekte er erledigt ist.
 */

import type { ExportUeberschreibung } from './antrag';
import { ueberschreibungenAus } from './antrag';
import type { Projekt } from './projekte';
import { projektSchluessel } from './projekte';
import { lesen, schreiben } from './speicher';

const ABLAGE = 'formulare:export-projekte';
const ERLEDIGT = 'formulare:export-projekte-erledigt';

type Ort = Pick<Projekt, 'root' | 'ordner'>;
const roh = () => {
  const o = lesen<unknown>(ABLAGE, {});
  return (o && typeof o === 'object' && !Array.isArray(o) ? o : {}) as Record<string, unknown>;
};
const erledigte = (): string[] => {
  const l = lesen<unknown>(ERLEDIGT, []);
  return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
};
/** Kürzel aus dem Schlüssel `<Quelle>|<Ordner>` */
const kuerzel = (schluessel: string) => schluessel.slice(schluessel.lastIndexOf('|') + 1);

/** steht in der Projektdatei bzw. ist entschieden */
export const lokaleAblageErledigt = (p: Ort): boolean => schreiben(ERLEDIGT, [...new Set([...erledigte(), projektSchluessel(p)])]);

/** Abweichung dieses Rechners, die noch nicht in der Projektdatei steht */
export const lokaleAblage = (p: Ort): ExportUeberschreibung | undefined => (erledigte().includes(projektSchluessel(p)) ? undefined : ueberschreibungenAus(roh())[p.ordner]);

/** hier merken (null = keine), bis sie in die Projektdatei kommt; liefert, ob es gelang */
export function lokaleAblageSetzen(p: Ort, u: ExportUeberschreibung | null): boolean {
  const { [p.ordner]: _, ...rest } = roh();
  return schreiben(ABLAGE, u ? { ...rest, [p.ordner]: u } : rest) && schreiben(ERLEDIGT, erledigte().filter((k) => k !== projektSchluessel(p)));
}

/** alle noch nicht übernommenen Abweichungen je Kürzel (für die Einstellungsdatei) */
export function offeneAblagen(): Record<string, ExportUeberschreibung> {
  const fertig = new Set(erledigte().map(kuerzel));
  return Object.fromEntries(Object.entries(ueberschreibungenAus(roh())).filter(([k]) => !fertig.has(k)));
}

/** Abweichungen aus einer Einstellungsdatei: wandern beim Öffnen der Projekte in deren Projektdatei */
export function ablagenEinspielen(neu: Record<string, ExportUeberschreibung>): boolean {
  return schreiben(ABLAGE, { ...roh(), ...neu }) && schreiben(ERLEDIGT, erledigte().filter((k) => !(kuerzel(k) in neu)));
}
