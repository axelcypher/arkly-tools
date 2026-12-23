/**
 * Angaben in der Projektdatei, die an einer LV-Datei hängen (Aufmaß, Vergabe, Nachträge einer .aslv): Wird die Datei
 * umbenannt oder verschoben, zeigen sie auf einen Pfad, den es nicht mehr gibt. Hier werden solche Angaben gefunden und
 * einem anderen LV zugeordnet – nie über vorhandene Angaben dieses LV.
 */

import type { AvaProjekt } from '../avaDaten';
import { aufmassZuordnen, verwaisteAufmasse } from '../abrechnung/aufmass';
import { nachtraegeVon } from './vertrag';

const eintraege = (liste: unknown, gewerk: string): Record<string, unknown>[] =>
  (Array.isArray(liste) ? liste : []).filter((x) => !!x && typeof x === 'object' && x.gewerk === gewerk && typeof x.lv === 'string');

const verwaisteLvs = (liste: unknown, gewerk: string, vorhandeneLvs: string[]): string[] => [
  ...new Set(
    eintraege(liste, gewerk)
      .map((x) => x.lv as string)
      .filter((lv) => !vorhandeneLvs.includes(lv)),
  ),
];

/** LV-Dateien eines Gewerks, die es nicht mehr gibt, zu denen aber eine Vergabe in der Projektdatei steht */
export const verwaisteVergaben = (vergaben: unknown, gewerk: string, vorhandeneLvs: string[]): string[] => verwaisteLvs(vergaben, gewerk, vorhandeneLvs);

/** LV-Dateien eines Gewerks, die es nicht mehr gibt, zu denen aber Nachträge in der Projektdatei stehen, mit deren Anzahl */
export const verwaisteNachtraege = (nachtraege: unknown, gewerk: string, vorhandeneLvs: string[]): { lv: string; anzahl: number }[] =>
  verwaisteLvs(nachtraege, gewerk, vorhandeneLvs)
    .map((lv) => ({ lv, anzahl: nachtraegeVon(nachtraege, gewerk, lv).length }))
    .filter((x) => x.anzahl > 0);

/** Einträge einer Liste der Projektdatei einem anderen LV zuordnen – nur, wenn dieses noch keinen hat */
function zuordnen(liste: unknown[] | undefined, gewerk: string, von: string, nach: string): unknown[] | undefined {
  const betroffen = eintraege(liste, gewerk);
  if (!betroffen.some((x) => x.lv === von) || betroffen.some((x) => x.lv === nach)) return liste;
  return liste!.map((x) => (betroffen.includes(x as Record<string, unknown>) && (x as { lv: string }).lv === von ? { ...(x as object), lv: nach } : x));
}

/**
 * Alle Angaben der verschwundenen LV-Datei `von` dem LV `nach` zuordnen, je Liste nur, wenn dieses dort noch nichts hat.
 * `mitNachtraegen`: nur für .aslv ohne eigene Nachträge (eine .oalv führt ihre Nachträge selbst).
 */
export function lvAngabenZuordnen(ava: AvaProjekt, gewerk: string, von: string, nach: string, mitNachtraegen: boolean): AvaProjekt {
  const neu = { ...ava };
  if (verwaisteAufmasse(ava.aufmasse, gewerk, [nach]).some((a) => a.lv === von)) neu.aufmasse = aufmassZuordnen(ava.aufmasse, gewerk, von, nach);
  if (ava.vergaben) neu.vergaben = zuordnen(ava.vergaben, gewerk, von, nach);
  if (mitNachtraegen && ava.nachtraege) neu.nachtraege = zuordnen(ava.nachtraege, gewerk, von, nach);
  return neu;
}
