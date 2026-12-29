/**
 * Aufmaßzeilen bei neuen Ordnungszahlen mitführen: Die Zeilen stehen in der Projektdatei und hängen an der OZ der
 * gespeicherten LV-Datei. Ändern sich im offenen LV die OZ (Nachführen, „Neu nummerieren“, Verschieben, von Hand),
 * gehören sie weiter zu ihrer Position – nicht zu der, die jetzt die alte OZ trägt.
 *
 * Bis zum Speichern des LV wird nur umgerechnet (`aufmassMitfuehren` vom gespeicherten auf den offenen Stand); so
 * stimmt es auch nach Rückgängig und wenn das LV ohne Speichern geschlossen wird. Das Speichern schreibt die neuen OZ
 * in die Projektdatei, mit einem Vermerk (`OzVermerk`) für den Fall, dass die LV-Datei danach nicht geschrieben wird.
 */

import type { Lv, Position } from '../lv/modell';
import { ozVoll, positionen } from '../lv/modell';
import type { Aufmass, AufmassZeile } from './aufmass';
import { ozSchluessel } from './aufmass';

/** Zusatz an der OZ einer Zeile, deren Position es nicht mehr gibt – ohne ihn bekäme sie die nächste Position mit dieser OZ */
export const OHNE_POSITION = ' (ohne Position)';

/** Zeile (Id) → Position (Id), die im gespeicherten LV fehlt: Bringt Rückgängig sie zurück, gehören die Zeilen wieder ihr */
export type GeloesteZeilen = Record<string, string>;

interface Eintrag {
  id: string;
  /** Kennung in der LV-Datei – ein wiederhergestellter Zwischenstand (.aslv) hat andere Ids */
  xml: string | null;
  oz: string;
  schluessel: string;
}

const xmlKennung = (p: Position) => (p.xmlId === undefined ? null : `${p.xmlId}/${p.xmlNr ?? 0}`);
const eintraege = (lv: Lv): Eintrag[] =>
  positionen(lv).map(({ pos, pfad }) => {
    const oz = ozVoll(pfad, pos);
    return { id: pos.id, xml: xmlKennung(pos), oz, schluessel: ozSchluessel(oz) };
  });

/** Suche nach derselben Position in einem anderen Stand des LV */
function sucheIn(liste: Eintrag[]): (e: Pick<Eintrag, 'id' | 'xml'>) => Eintrag | undefined {
  const nachId = new Map(liste.map((e) => [e.id, e]));
  const nachXml = new Map(liste.filter((e) => e.xml !== null).map((e) => [e.xml, e]));
  return (e) => nachId.get(e.id) ?? (e.xml === null ? undefined : nachXml.get(e.xml));
}

/** Haben beide Stände dieselben Positionen mit denselben OZ? */
export function gleicheOz(a: Lv, b: Lv): boolean {
  if (a === b || a.elemente === b.elemente) return true;
  const alt = eintraege(a);
  const neu = eintraege(b);
  const finde = sucheIn(neu);
  return alt.length === neu.length && alt.every((e) => finde(e)?.schluessel === e.schluessel);
}

/** Zeilen vom LV-Stand `von`, zu dem ihre OZ gehören, auf den Stand `nach` umrechnen */
export function aufmassMitfuehren(a: Aufmass, von: Lv, nach: Lv, geloest: GeloesteZeilen = {}): { aufmass: Aufmass; geloest: GeloesteZeilen } {
  if (!a.zeilen.length || gleicheOz(von, nach)) return { aufmass: a, geloest };
  const alt = new Map<string, Eintrag[]>();
  for (const e of eintraege(von)) alt.set(e.schluessel, [...(alt.get(e.schluessel) ?? []), e]);
  const neu = eintraege(nach);
  const finde = sucheIn(neu);
  const vergeben = new Set(neu.map((e) => e.schluessel));
  const nochGeloest: GeloesteZeilen = {};
  let geaendert = false;
  const mitOz = (z: AufmassZeile, oz: string): AufmassZeile => {
    if (z.oz === oz) return z;
    geaendert = true;
    return { ...z, oz };
  };
  const zeilen = a.zeilen.map((z) => {
    const k = ozSchluessel(z.oz);
    const quellen = alt.get(k);
    if (quellen) {
      // bei doppelter OZ gehört die Zeile zu mehreren Positionen: zu der, die sie behält, sonst zur ersten
      const ziele = quellen.map(finde).filter((e): e is Eintrag => !!e);
      const ziel = ziele.find((e) => e.schluessel === k) ?? ziele[0];
      if (ziel) return ziel.schluessel === k ? z : mitOz(z, ziel.oz);
      nochGeloest[z.id] = quellen[0].id;
      return mitOz(z, z.oz + OHNE_POSITION);
    }
    // schon vorher ohne Position: bleibt es, auch wenn die Nummerierung ihre OZ jetzt vergibt
    if (!z.oz.endsWith(OHNE_POSITION)) return vergeben.has(k) ? mitOz(z, z.oz + OHNE_POSITION) : z;
    const id = geloest[z.id];
    const zurueck = id === undefined ? undefined : finde({ id, xml: null });
    if (zurueck) return mitOz(z, zurueck.oz);
    if (id !== undefined) nochGeloest[z.id] = id;
    return z;
  });
  return { aufmass: geaendert ? { ...a, zeilen } : a, geloest: nochGeloest };
}

/**
 * Vermerk am Aufmaß: Das Speichern schreibt erst die neuen OZ in die Projektdatei, dann die LV-Datei. Wer die LV-Datei
 * noch mit dem Inhalt von vorher vor sich hat (Schreiben gescheitert, Absturz, anderer Rechner), liest die alten OZ.
 */
export interface OzVermerk {
  /** Kennzeichen des Inhalts der LV-Datei vor dem Speichern */
  datei: string;
  /** geänderte Zeilen (Id) mit alter und neuer OZ */
  zeilen: Record<string, { alt: string; neu: string }>;
}

/** Aufmaß mit neuen OZ und dem Vermerk, wie sie zur LV-Datei `datei` waren */
export function mitVermerk(vorher: Aufmass, neu: Aufmass, datei: string): Aufmass {
  const alt = new Map(vorher.zeilen.map((z) => [z.id, z.oz]));
  const zeilen = Object.fromEntries(neu.zeilen.filter((z) => alt.has(z.id) && alt.get(z.id) !== z.oz).map((z) => [z.id, { alt: alt.get(z.id)!, neu: z.oz }]));
  return { ...neu, ozVermerk: { datei, zeilen } };
}

/** Aufmaß, wie es zur LV-Datei mit dem Kennzeichen `datei` gehört; von Hand inzwischen geänderte Zeilen bleiben */
export function aufmassZurDatei(a: Aufmass, datei: string): Aufmass {
  if (a.ozVermerk?.datei !== datei) return a;
  const { ozVermerk, ...rest } = a;
  const alt = ozVermerk.zeilen ?? {};
  return { ...rest, zeilen: a.zeilen.map((z) => (alt[z.id]?.neu === z.oz ? { ...z, oz: alt[z.id].alt } : z)) };
}

/**
 * Aufmaßzeilen mit den OZ der LV-Datei `datei` ändern. Steht zu ihr ein Vermerk, schreibt vielleicht gerade ein anderer
 * Rechner das LV: Er bleibt stehen, sonst gälten danach überall die alten OZ. Eine neue oder umgehängte Zeile kennt die
 * künftige OZ ihrer Position nicht – mit dem neuen LV steht sie sichtbar ohne Position da statt bei einer falschen.
 */
export function aufmassAendernZurDatei(a: Aufmass, datei: string, f: (x: Aufmass) => Aufmass): Aufmass {
  if (a.ozVermerk?.datei !== datei) return f(a);
  const vorher = aufmassZurDatei(a, datei);
  const ozAlt = new Map(vorher.zeilen.map((z) => [z.id, z.oz]));
  const ozNeu = new Map(a.zeilen.map((z) => [z.id, z.oz]));
  const geaendert = f(vorher);
  const kuenftig = geaendert.zeilen.map((z) => ({ ...z, oz: ozAlt.get(z.id) === z.oz ? ozNeu.get(z.id)! : z.oz.endsWith(OHNE_POSITION) ? z.oz : z.oz + OHNE_POSITION }));
  return mitVermerk(geaendert, { ...geaendert, zeilen: kuenftig }, datei);
}

/**
 * Aufmaß für das Speichern des LV: vom Stand `von` (Datei `dateiAlt`) auf `nach` (Datei `dateiNeu`). Liefert dasselbe
 * Objekt, wenn die Projektdatei so bleiben kann.
 */
export function aufmassFuerSpeichern(a: Aufmass, von: Lv, nach: Lv, geloest: GeloesteZeilen | undefined, dateiAlt: string, dateiNeu: string): { aufmass: Aufmass; geloest: GeloesteZeilen } {
  const gueltig = aufmassZurDatei(a, dateiAlt);
  const r = aufmassMitfuehren(gueltig, von, nach, geloest);
  if (r.aufmass !== gueltig) return { aufmass: mitVermerk(gueltig, r.aufmass, dateiAlt), geloest: r.geloest };
  // ein alter Vermerk zu genau dem Inhalt, der jetzt geschrieben wird, gälte sonst wieder
  if (gueltig.ozVermerk?.datei === dateiNeu) return { aufmass: { ...gueltig, ozVermerk: undefined }, geloest: r.geloest };
  return { aufmass: gueltig, geloest: r.geloest };
}
