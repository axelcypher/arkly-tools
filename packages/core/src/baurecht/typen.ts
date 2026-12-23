/**
 * Baurecht: Datenformat der Module und Regeldateien (Regelpaket `packages/baurecht-regeln`) und der Ergebnisse.
 * Konzept: docs/baurecht-konzept.md, Abschnitte 6 und 7.
 */

import type { QuellenRef } from '../recht/typen';

export type Ampel = 'rot' | 'gelb' | 'gruen';
export type Ebene = 'bund' | 'land' | 'kreis' | 'gemeinde';
export type Wahrheit = 'ja' | 'nein' | 'offen';

export const EBENEN: { id: Ebene; titel: string }[] = [
  { id: 'bund', titel: 'Bund' },
  { id: 'land', titel: 'Land' },
  { id: 'kreis', titel: 'Kreis' },
  { id: 'gemeinde', titel: 'Gemeinde' },
];

export type Thema = 'planungsrecht' | 'bauordnung' | 'brandschutz' | 'verfahren' | 'energie' | 'natur' | 'wasser' | 'boden' | 'denkmal' | 'gestaltung' | 'stellplaetze' | 'immission' | 'arbeitsschutz' | 'sonstiges';

export const THEMEN: { id: Thema; titel: string }[] = [
  { id: 'planungsrecht', titel: 'Planungsrecht' },
  { id: 'verfahren', titel: 'Verfahren und Bauvorlagen' },
  { id: 'bauordnung', titel: 'Bauordnung' },
  { id: 'brandschutz', titel: 'Brandschutz' },
  { id: 'gestaltung', titel: 'Gestaltung' },
  { id: 'stellplaetze', titel: 'Stellplätze' },
  { id: 'energie', titel: 'Energie' },
  { id: 'natur', titel: 'Natur und Landschaft' },
  { id: 'wasser', titel: 'Wasser' },
  { id: 'boden', titel: 'Boden und Altlasten' },
  { id: 'denkmal', titel: 'Denkmal' },
  { id: 'immission', titel: 'Immissionsschutz' },
  { id: 'arbeitsschutz', titel: 'Arbeitsschutz' },
  { id: 'sonstiges', titel: 'Sonstiges' },
];

/**
 * Bedingungen in Kurzform (Abschnitt 6.5). Dreiwertig ausgewertet: Unbekanntes ist offen (gelb), nie „trifft nicht
 * zu“.
 */
export type Kurz =
  /** Antragsmerkmal hat einen der Werte (`in`) bzw. keinen davon (`nicht`) */
  | { m: string; in?: string[]; nicht?: string[] }
  /** Fakt: gleich (`ist`), einer von (`in`), Zahl im Bereich (`min`/`max`, einschließlich), überhaupt bekannt */
  | { f: string; ist?: string | number | boolean; in?: (string | number)[]; min?: number; max?: number; bekannt?: boolean }
  /** Stichtag: Einreichung oder heute ab bzw. vor einem Datum */
  | { tag: 'einreichung' | 'heute'; ab?: string; vor?: string }
  /** Ampel eines anderen Paragrafen (`modul/norm/§`) */
  | { n: string; ampel: Ampel[] }
  /** Baustein aus einem Modul */
  | { $: string }
  | { und: Kurz[] }
  | { oder: Kurz[] }
  | { nicht: Kurz }
  | { immer: true }
  | { nie: true };

/** Regel eines Paragrafen (Abschnitt 7.2): Tatbestand, Ausnahmen, Einzelfall */
export interface ParagrafRegel {
  /** Titel, falls der Text (noch) nicht vorliegt */
  titel?: string;
  /** Tatbestand; fehlt = gilt immer, sobald die Norm gilt */
  gilt?: Kurz;
  /** Ausnahmen: ja → grün */
  entfaellt?: Kurz;
  /**
   * Einzelfall/Ermessen. Ohne `wenn`: Hinweis bei Rot („im Einzelfall prüfen“). Mit `wenn`: trifft zu oder offen →
   * aus Grün wird Gelb, bei Rot Hinweis.
   */
  pruefen?: { grund: string; wenn?: Kurz };
  /** nie automatisch grün */
  gruenNurVonHand?: boolean;
  /** Begründung in einem Satz */
  grund: string;
  /** Fundstellen „42a/1“ (Paragraf/Absatz) bzw. „42a“ */
  fundstellen?: string[];
  /** prüft die Bauaufsicht? (§§ 63–65 BauO NRW) – sonst eigene Verantwortung */
  behoerde?: Kurz;
  /** womit es im Antrag nachgewiesen wird */
  nachweis?: string[];
  /** Hinweis an der Ampel (z. B. Vorrang des Ortsrechts) */
  hinweis?: string;
  /** verwandte Paragrafen (`modul/norm/§`) */
  verweise?: string[];
  /** Prüfsumme je Fundstelle in der Fassung, an der die Regel geprüft ist */
  stand?: Record<string, string>;
}

export interface Regeldatei {
  format: 1;
  modul: string;
  norm: string;
  /** Fassung, an der die Regeln geprüft sind (gültig ab, JJJJ-MM-TT) */
  fassung: string;
  /** Version dieser Regeldatei */
  version: number;
  /** Anwendungsbereich der Norm; nein → alle Paragrafen grün */
  geltung?: Kurz;
  /** Begründung der Geltung (in Worten) */
  geltungGrund?: string;
  paragrafen: Record<string, ParagrafRegel>;
}

export interface NormDef {
  kurz: string;
  titel: string;
  quelle: QuellenRef;
  thema: Thema;
  /** erlassen von (wenn nicht das Gebiet des Moduls selbst), z. B. „Bezirksregierung Arnsberg“ */
  erlassen?: string;
  /** Annahme des Büros, die an jeder Ampel steht (z. B. „gilt als in Kraft“) */
  annahme?: string;
  /** Lizenz- bzw. Quellenhinweis */
  lizenz?: string;
  /** Text der Norm wird nur als Verweis geführt (Privatrecht, Erläuterung) */
  nurHinweis?: boolean;
}

export type FaktTyp = 'janein' | 'zahl' | 'wahl' | 'text';

export type FaktGruppe = 'lage' | 'planung' | 'schutz' | 'vorhaben' | 'gebaeude' | 'technik' | 'grundstueck' | 'antrag' | 'zustaendig' | 'ortsrecht';

export const FAKT_GRUPPEN: { id: FaktGruppe; titel: string }[] = [
  { id: 'lage', titel: 'Lage' },
  { id: 'planung', titel: 'Planungsrecht' },
  { id: 'schutz', titel: 'Schutzgebiete und Denkmal' },
  { id: 'vorhaben', titel: 'Vorhaben' },
  { id: 'gebaeude', titel: 'Gebäude' },
  { id: 'technik', titel: 'Technik' },
  { id: 'grundstueck', titel: 'Grundstück und Umfeld' },
  { id: 'ortsrecht', titel: 'Ortsrecht' },
  { id: 'zustaendig', titel: 'Zuständigkeit' },
  { id: 'antrag', titel: 'Antrag' },
];

/** Abfrage eines Geodienstes für einen Fakt (Abschnitt 5.4) */
export interface GeodienstDef {
  art: 'wms' | 'arcgis' | 'wfs';
  url: string;
  /** Ebene(n) */
  ebene: string;
  /** amtlich und vollständig für das Gebiet: nur dann kann „kein Treffer“ grün machen */
  vollstaendig: boolean;
  /** Puffer in m (mindestens 25) */
  puffer?: number;
  /** Ebenen der Vorstufen (vorläufig gesichert, geplant …), die ebenfalls ohne Treffer sein müssen */
  vorstufen?: string[];
  /** Attribut, dessen Wert der Fakt bekommt (sonst ja/nein) */
  attribut?: string;
  quelle: string;
  lizenz?: string;
}

export interface FaktDef {
  titel: string;
  /** kurzer Name (höchstens 40 Zeichen), überall statt des Titels; der Titel steht dann als Erläuterung darunter */
  kurz?: string;
  gruppe: FaktGruppe;
  typ: FaktTyp;
  werte?: string[];
  einheit?: string;
  hilfe?: string;
  /** Frage an die Bearbeitung (sonst Titel) */
  frage?: string;
  /** fester Wert, den das Modul setzt */
  wert?: string | number | boolean;
  /** Wert nach einem anderen Fakt (z. B. Gemeindeschlüssel → Landschaftsplan) */
  /** Wert nach einer Tabelle über einen anderen Fakt; `hinweis`: hängt zusätzlich von der Lage ab – nur Hinweis */
  nach?: { fakt: string; tabelle: Record<string, string | number | boolean>; sonst?: string | number | boolean; hinweis?: boolean };
  geodienst?: GeodienstDef;
  /** Vorschlag aus einem anderen Fakt (nur Hinweis) */
  vorschlag?: string;
  /** nur fragen, wenn … */
  wenn?: Kurz;
  /**
   * Wert, der gilt, wenn die Frage nicht gestellt wird (der Auslöser in `wenn` trifft nicht zu) – z. B. „Allee betroffen:
   * nein“ ohne Bäume. Eine Antwort mit genau diesem Wert gilt unabhängig vom Auslöser und trägt dessen Hinweis bzw.
   * Widerspruch nicht (ueberHinweis, auswertung.ts). Nur, wenn das fachlich zwingend folgt
   */
  ohneAusloeser?: string | number | boolean;
  /**
   * Einzelfrage zu einer Vorfrage (fragen.ts, vorfragenAnwenden): Ist die Vorfrage `fakt` (ja/nein) sicher „nein“, gilt
   * diese Angabe als `sonst` (abgeleitet, mit der Vorfrage als Quelle) und wird nicht gefragt. Ein anderer Wert als
   * `sonst` macht die Vorfrage zu „ja“ (bzw. zum Widerspruch gegen ihr „nein“). Nur, wenn die Angabe fachlich ganz im
   * Anwendungsbereich der Vorfrage liegt – aus „nein“ in der Vorfrage muss `sonst` zwingend folgen
   */
  vorfrage?: { fakt: string; sonst: string | number | boolean };
  /**
   * Wert, der sich zwingend aus anderen Angaben ergibt (fragen.ts, ableitungenAnwenden): Trifft `wenn` gesichert zu, gilt
   * `wert` (abgeleitet, Quelle `grund`) und die Frage wird nicht gestellt. Die erste zutreffende Zeile gilt. Eine andere
   * Antwort bleibt stehen und wird zum Widerspruch – außer sie ist mit Beleg angegeben (überstimmt). Nur, wo der Wert
   * fachlich zwingend folgt
   */
  folgt?: { wenn: Kurz; wert: string | number | boolean; grund: string }[];
  /**
   * Frage, die nicht mehr gestellt wird, weil sie eine rechtliche Einordnung verlangte (z. B. „Wohnungsbau nach § 246e“):
   * Der Wert ergibt sich jetzt aus Tatsachenfragen (`folgt`, Pflicht). Eine gespeicherte Antwort aus einer älteren Datei
   * gilt weiter und bleibt als Frage sichtbar, bis sie zurückgenommen wird; ergeben die Tatsachen etwas anderes, wird sie
   * zum Widerspruch (Hinweis, nichts wird überschrieben). Ohne eigene Antwort fehlt die Angabe nie (fragen.ts, frageStand)
   */
  ersetzt?: true;
}

export interface Hinweis {
  titel: string;
  text: string;
  url?: string;
  wenn?: Kurz;
}

export interface Modul {
  format: 1;
  id: string;
  name: string;
  ebene: Ebene;
  /** Gemeindeschlüssel bzw. sein Anfang: Land „05“, Kreis „05974“, Gemeinde „05974040“; Bund ohne */
  schluessel?: string;
  /** Postleitzahlen der Gemeinde (Vorschlag, solange der Gemeindeschlüssel fehlt) */
  plz?: string[];
  ueber?: string;
  /** Version des Moduls (Datum) */
  version: string;
  hosts?: string[];
  normen: Record<string, NormDef>;
  fakten?: Record<string, FaktDef>;
  bausteine?: Record<string, Kurz>;
  /** Übersichtsseiten, deren Links beobachtet werden */
  listen?: string[];
  sperrliste?: string[];
  hinweise?: Hinweis[];
}

/**
 * Angaben, die an der Lage des Grundstücks hängen: Lage, Schutzgebiete, Planungsrecht (Pläne, Satzungen, Sperren),
 * Grundstück (Straßen, Gewässer, Zufahrten), Ortsrecht, Zuständigkeit sowie alles aus Geodiensten. Angaben von Hand
 * dazu gelten nur für die Lage, an der sie gemacht wurden. Nicht ortsgebunden: Vorhaben, Gebäude, Technik, Antrag.
 */
export const ORTSGEBUNDENE_GRUPPEN: readonly FaktGruppe[] = ['lage', 'schutz', 'planung', 'grundstueck', 'ortsrecht', 'zustaendig'];
export function ortsgebunden(def: Pick<FaktDef, 'gruppe' | 'geodienst'> | undefined, wert?: Pick<FaktWert, 'herkunft'>): boolean {
  return (!!def && (ORTSGEBUNDENE_GRUPPEN.includes(def.gruppe) || !!def.geodienst)) || wert?.herkunft === 'geodienst';
}

/** Name einer Angabe für die Anzeige: der kurze Name, sonst der Titel */
export function faktName(def: Pick<FaktDef, 'titel' | 'kurz'> | undefined, id = ''): string {
  return def?.kurz ?? def?.titel ?? id;
}

/** wie gesichert ein Fakt ist: sicher (auch bestätigt), nur Hinweis, widersprüchlich */
export type FaktStatus = 'sicher' | 'hinweis' | 'widerspruch';

/**
 * Status eines Fakts für Festlegungen und Anzeige – eine Antwort auf eine nur über einen Hinweis bzw. Widerspruch
 * gestellte Frage (ueberHinweis, ueberWiderspruch) ist so gesichert wie ihr Auslöser, nicht mehr
 */
export function faktStatus(f: FaktWert | undefined): FaktStatus {
  if (!f) return 'hinweis';
  if (f.widerspruch || f.ueberWiderspruch?.length) return 'widerspruch';
  return (f.sicherheit === 'hinweis' && !f.bestaetigt) || !!f.ueberHinweis?.length ? 'hinweis' : 'sicher';
}

/** Wert eines Fakts im Projekt (Abschnitt 5.1) */
export interface FaktWert {
  wert: string | number | boolean | null;
  herkunft: 'stammdaten' | 'merkmal' | 'flaechen' | 'grz' | 'geodienst' | 'modul' | 'abgeleitet' | 'manuell';
  quelle?: string;
  stand?: string;
  sicherheit: 'sicher' | 'hinweis';
  /** warum nur Hinweis */
  grund?: string;
  /** von Hand bestätigt: wer, wann (worauf gestützt nur aus älteren Dateien); bei Geodaten die Lage, für die es gilt */
  bestaetigt?: { von: string; am: string; grund?: string; lage?: string };
  /** Lage (Koordinaten), an der ein Geodienst abgefragt wurde */
  lage?: string;
  /**
   * nur in der Auswertung: Die Frage zu dieser Angabe wird nur wegen dieser Hinweise gestellt (z. B. „Altbau verfahrensfrei“,
   * weil der Umfang der Beseitigung nur Hinweis ist). Die Antwort bleibt, wie sie ist; Regeln, die sie verwenden, zählen
   * dafür die auslösenden Hinweise als unsicher – bestätigt wird der Auslöser, nicht die Antwort.
   */
  ueberHinweis?: string[];
  /** nur in der Auswertung: wie `ueberHinweis`, die Frage wird nur wegen dieser widersprüchlichen Angaben gestellt */
  ueberWiderspruch?: string[];
  /** nur in der Auswertung: Wert folgt aus dem „nein“ dieser Vorfrage (FaktDef.vorfrage) – die Einzelfrage entfällt */
  ausVorfrage?: string;
  /** nur in der Auswertung: Wert ergibt sich aus anderen Angaben (FaktDef.folgt, der Grund in Worten) – die Frage entfällt */
  ausFolge?: string;
  /** nur in der Auswertung: diese Angabe weicht von dem Wert ab, der sich aus anderen ergibt (FaktDef.folgt) – Widerspruch, überstimmen mit Beleg */
  gegenFolge?: string;
  /** widersprechende Angabe (z. B. Treffer im Geodienst gegen „nein“ von Hand) – macht Grün gelb */
  widerspruch?: string;
  /** bei Angaben von Hand: das letzte Ergebnis des Dienstes – daraus wird der Widerspruch bei jedem Setzen neu bestimmt */
  dienst?: { wert: string | number | boolean | null; quelle?: string; stand?: string; sicherheit: 'sicher' | 'hinweis'; /** Lage, an der der Dienst gefragt wurde (fehlt in älteren Dateien) */ lage?: string };
}

/** Festlegung von Hand (Abschnitt 8) */
/** Ort einer Festlegung: Anschrift/Grundstück (vereinheitlicht) und Lage aus gültigen Koordinaten (null = keine) */
export interface Ort {
  adresse: string;
  lage: string | null;
  /** nur beim Planungsrecht: der Wert des Merkmals, der für diesen Ort bestätigt ist */
  wert?: string;
  /** Anschrift zum Anzeigen („Musterweg 1, 59494 Soest“) – zählt beim Vergleich nicht */
  anzeige?: string;
  /** nur beim Planungsrecht: wer es wann für diesen Ort bestätigt hat (Protokoll) */
  von?: string;
  am?: string;
}

export interface Festlegung {
  ampel: Ampel;
  /** Begründung – nur noch aus älteren Dateien (früher Pflicht); neue Festlegungen haben keine */
  grund?: string;
  von: string;
  am: string;
  /** automatische Ampel beim Festlegen */
  automatisch: Ampel;
  /** Fakten (Werte), an denen die Regel beim Festlegen hing */
  fakten?: Record<string, string | number | boolean | null>;
  /** wie gesichert diese Fakten beim Festlegen waren – verliert einer seine Sicherheit, ist die Festlegung überholt */
  sicherheit?: Record<string, FaktStatus>;
  /** Prüfsummen der Fundstellen beim Festlegen */
  stand?: Record<string, string>;
  /** seit wann sie gilt (ISO, beim Festlegen gesetzt) – fehlt nur bei Einträgen aus älteren Dateien (früher: Entwurf bis zur zweiten Bestätigung) */
  bestaetigt?: string;
  /** Ort beim Festlegen – eine Festlegung gilt nur für diesen Ort */
  ort?: Ort;
}

export interface ParagrafErgebnis {
  /** `modul/norm/§` */
  id: string;
  /** die Regel als Regelteile (Geltung, Tatbestand, Ausnahme, Einzelfall) – „Regel im Einzelnen“ zeigt sie als Baum */
  regelteile?: { titel: string; kurz: Kurz }[];
  modul: string;
  norm: string;
  paragraf: string;
  titel: string;
  ampel: Ampel;
  /** Ampel ohne Festlegung */
  automatisch: Ampel;
  /** Begründung in Worten (erste Zeile = Hauptgrund) */
  gruende: string[];
  hinweise: string[];
  /** Fakten bzw. Merkmale, die fehlen (machen gelb) */
  offen: string[];
  /** Fakten, die nur Hinweis sind */
  unsicher: string[];
  /** Absätze, die sich seit der Prüfung der Regel geändert haben */
  geaendert: string[];
  /** Fakten (und `merkmal:…`), an denen die Ampel hängt – für „Festlegung überholt“ */
  verwendet: string[];
  behoerde?: Wahrheit;
  nachweis?: string[];
  fundstellen: string[];
  verweise?: string[];
  festlegung?: Festlegung;
  /** die fehlenden Angaben, deren Antwort hier etwas ändert (so zählen „Klärt am meisten“ und das Protokoll) */
  klaerend?: string[];
  /** gelb allein wegen dieser nicht gesicherten Angabe – ihre Bestätigung entschiede („bestätigen klärt“) */
  bestaetigend?: string;
  /** Festlegung überholt: warum */
  ueberholt?: string;
  /**
   * Festlegung „entfällt“ (noch) nicht wirksam, weil der Systemstand fehlt (Text nicht verfügbar, Rechtsstand nicht
   * aktuell, neue Fassung zum Stichtag) – kein Fehler der Festlegung, erneutes Festlegen hilft dagegen nicht
   */
  unwirksam?: string;
  /** warum ein von Hand festgelegtes „entfällt“ hier jetzt noch nicht wirksam wäre (Text fehlt, Rechtsstand alt …) – sonst leer */
  entfaelltVorbehalt?: string;
  /** Regeldatei */
  regel?: { datei: string; version: number; fassung: string };
  /** Annahme des Büros */
  annahme?: string;
}

export interface NormErgebnis {
  /** `modul/norm` */
  id: string;
  modul: string;
  norm: string;
  def: NormDef;
  ebene: Ebene;
  /** Geltung der Norm */
  geltung: Wahrheit;
  geltungGrund?: string;
  paragrafen: ParagrafErgebnis[];
  zaehler: Record<Ampel, number>;
  /** Fassung des Texts, die verwendet wurde */
  fassung?: { gueltigAb: string; /** Quelle ohne Datum: `gueltigAb` ist nur der Tag des ersten Abrufs */ datumUnbekannt?: true; /** `gueltigAb` ist nur der Tag, an dem die Quelle die Datei erzeugt hat */ dateistand?: true; text: string; url: string; abgerufen: string; texterkennung?: boolean };
  /** Text fehlt (nicht abrufbar, Web-Version) */
  ohneText?: boolean;
  /** Regeldatei fehlt für diese Norm */
  ohneRegel?: boolean;
  fehler?: string;
  kuenftige?: { gueltigAb: string; url: string }[];
  /** eine Datei der Quelle von diesem Tag (nach dem Stichtag) hat einen anderen Text – seit wann er gilt, ist offen */
  geaendertInDatei?: string;
  /** letzte erfolgreiche Prüfung des Texts an der Quelle */
  geprueft?: string;
}

/**
 * Bezeichnung einer Einheit: „§ 6“ für Paragrafen (Nummer, auch „42a“), sonst der Name selbst – Satzungen,
 * Landschaftspläne und Verordnungslisten gliedern auch nach „C.1“, „SO-060“ oder „Art. 3“.
 */
export function paragrafName(nr: string): string {
  return /^\d/.test(nr) ? `§ ${nr}` : nr;
}

/**
 * Wert einer Angabe für die Anzeige: ja/nein, Zahlen deutsch mit Einheit, Anzahlen (Zahl ohne Einheit) ganzzahlig
 */
/** Einheiten, die Anzahlen zählen (Stellplätze …): ganzzahlig wie Zahlen ohne Einheit */
export const zaehlEinheit = (e?: string): boolean => !e || /plätze|stück|wohnungen|betten|geschosse/i.test(e);

/** Zähleinheit in der Einzahl bei genau 1 („1 Stellplatz“, nicht „1 Stellplätze“) */
const EINZAHL: Record<string, string> = { Stellplätze: 'Stellplatz', Wohnungen: 'Wohnung', Betten: 'Bett', Geschosse: 'Geschoss', Plätze: 'Platz' };
export const einheitZu = (n: number, e: string): string => (n === 1 ? (EINZAHL[e] ?? e) : e);

export function wertAnzeige(w: FaktWert['wert'] | undefined, def?: Pick<FaktDef, 'typ' | 'einheit'>): string {
  if (w == null) return '–';
  if (w === true) return 'ja';
  if (w === false) return 'nein';
  if (typeof w === 'number') {
    const anzahl = def?.typ === 'zahl' && zaehlEinheit(def.einheit) && Number.isInteger(w);
    // wie in den Eingabefeldern: mit Einheit zwei Nachkommastellen, wenn es welche gibt („2,90 m“, „40 m²“)
    const stellen = anzahl || Number.isInteger(w) ? { maximumFractionDigits: 0 } : def?.einheit && !zaehlEinheit(def.einheit) ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 };
    return `${w.toLocaleString('de-DE', stellen)}${def?.einheit ? ` ${einheitZu(w, def.einheit)}` : ''}`;
  }
  return w;
}

const vergleichbar = (s: string) => s.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/[^a-z0-9]/g, '');

/**
 * Paragraf bzw. benannte Einheit (Satzungsteil, Liste, Gebiet) mit Titel – ohne Doppelung: „SO-060“ mit Titel
 * „SO-060 Standortübungsplatz …“ nur einmal, ein Schlüssel wie „Massnahmenplan“ nicht neben „Maßnahmenplan“.
 * `nr` ist leer bei benannten Einheiten, die im Titel stehen.
 */
export function einheitName(nr: string, titel?: string): { nr: string; titel: string } {
  if (/^\d/.test(nr)) return { nr: `§ ${nr}`, titel: titel ?? '' };
  if (!titel) return { nr: '', titel: nr };
  const k = vergleichbar(nr);
  if (vergleichbar(titel).startsWith(k)) return { nr: '', titel };
  // Schlüssel in der Klammer am Ende („Naturschutzgebiete (Festsetzungen C.1)“): Klammer weg, Schlüssel vorn
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(titel);
  if (m && k.length >= 2 && vergleichbar(m[2]).includes(k)) return { nr: '', titel: `${nr} – ${m[1]}` };
  // längerer Schlüssel steckt schon im Titel („Sperre“ in „Veränderungssperre (§ 14 BauGB)“): nur der Titel
  if (k.length >= 4 && vergleichbar(titel).includes(k)) return { nr: '', titel };
  return { nr: '', titel: `${nr} – ${titel}` };
}

/** Einheit mit Titel in einer Zeile: „§ 5 Zugänge“, „SO-060 Standortübungsplatz …“ */
export function einheitVoll(nr: string, titel?: string): string {
  const e = einheitName(nr, titel);
  return [e.nr, e.titel].filter(Boolean).join(' ');
}

/** Verweis mit Norm vor dem Titel: „§ 144 BauGB – Genehmigungspflichtige Vorhaben …“, „Gestaltungssatzung – Werbeanlagen“ */
export function verweisName(nr: string, titel: string | undefined, normKurz: string): string {
  const e = einheitName(nr, titel);
  const s = e.nr ? `${e.nr} ${normKurz}${e.titel ? ` – ${e.titel}` : ''}` : `${normKurz} – ${e.titel}`;
  return s.replace(/\s+/g, ' ').trim();
}

/** Titel einer Norm ohne angehängte Kurzform, wenn die schon im Titel steht („Landeswassergesetz (LWG)“ → „Landeswassergesetz“) */
export function normTitel(def: { kurz: string; titel: string }): string {
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(def.titel);
  if (!m) return def.titel;
  const [k, inner] = [vergleichbar(def.kurz), vergleichbar(m[2])];
  return k && (inner.includes(k) || k.includes(inner)) ? m[1] : def.titel;
}

/** Titel mit Kurzform genau einmal: „Denkmalschutzgesetz (DSchG NRW)“ */
export function normVoll(def: { kurz: string; titel: string }): string {
  const t = normTitel(def);
  if (vergleichbar(t).includes(vergleichbar(def.kurz))) return t;
  // schon eine Klammer am Ende („Gebäudeenergiegesetz (amtlich seit 2026: GModG)“): Kurzform hinein statt zweiter Klammer
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(t);
  return m ? `${m[1]} (${def.kurz}; ${m[2]})` : `${t} (${def.kurz})`;
}

/** Fundstelle in Worten: „6/1“ → „§ 6 Abs. 1“ */
export function fundstelleName(fs: string): string {
  const [nr, abs] = fs.split('/');
  return abs ? `${paragrafName(nr)} Abs. ${abs}` : paragrafName(nr);
}

/* ---------- Zusammenhänge (Normenpfade zu einer Frage, docs/baurecht.md „Zusammenhänge“) ---------- */

/** wie verbindlich eine Quelle ist – in dieser Rangfolge */
export type Verbindlichkeit = 'gesetz' | 'verordnung' | 'verwaltungsvorschrift' | 'norm' | 'leitfaden' | 'rechtsprechung' | 'fachmeinung';

export const VERBINDLICHKEITEN: { id: Verbindlichkeit; titel: string }[] = [
  { id: 'gesetz', titel: 'Gesetz' },
  { id: 'verordnung', titel: 'Verordnung' },
  { id: 'verwaltungsvorschrift', titel: 'Verwaltungsvorschrift' },
  { id: 'norm', titel: 'Norm' },
  { id: 'leitfaden', titel: 'Leitfaden' },
  { id: 'rechtsprechung', titel: 'Rechtsprechung' },
  { id: 'fachmeinung', titel: 'Fachmeinung' },
];

/** Art einer Kante: so steht sie zwischen den Karten („verweist auf“ …); `zweig` = Abzweig nach einer Bedingung */
export type KantenArt = 'verweist' | 'definiert' | 'ersetzt' | 'schraenkt-ein' | 'ergaenzt' | 'ergibt' | 'zweig';

export const KANTEN_ARTEN: { id: KantenArt; titel: string }[] = [
  { id: 'verweist', titel: 'verweist auf' },
  { id: 'definiert', titel: 'Begriff bestimmt in' },
  { id: 'ersetzt', titel: 'gilt an Stelle davon' },
  { id: 'schraenkt-ein', titel: 'eingeschränkt durch' },
  { id: 'ergaenzt', titel: 'ergänzt durch' },
  { id: 'ergibt', titel: 'ergibt' },
  { id: 'zweig', titel: 'wenn' },
];

export type ZusammenhangKnoten =
  /** Ausgangslage („Gebäude der Gebäudeklasse 4“) */
  | { art: 'ausgang'; text: string }
  /** Paragraf einer Norm im Paket – braucht keine eigene Regel; der Text kommt aus der geladenen Fassung */
  | {
      art: 'paragraf';
      /** `modul/norm/§` */
      ref: string;
      /** Fundstelle „63/6“ (Paragraf/Absatz) bzw. „63“ – wie in den Regeldateien */
      fundstelle: string;
      /** genauer als der Absatz, nur zur Anzeige: „Satz 2“, „Nr. 2“ */
      genauer?: string;
      /** die Aussage in einem Satz, in eigenen Worten */
      aussage: string;
      /** wörtlich aus dem Gesetz (amtliches Werk), damit der Pfad auch ohne geladenen Text belegt ist */
      zitat?: string;
      /** Prüfsumme der Fundstelle in der Fassung, an der der Zusammenhang geprüft ist (npm run stand) */
      stand?: Record<string, string>;
    }
  /** Quelle außerhalb des Pakets: Norm (über einen Leitfaden), Verwaltungsvorschrift, Urteil, Fachliteratur */
  | {
      art: 'quelle';
      titel: string;
      verbindlichkeit: Verbindlichkeit;
      /** Fundstelle in der Quelle („Abschnitt 6.1 e)“, „Rn. 12“) */
      fundstelle: string;
      /** wer es frei zur Verfügung stellt (bei Normen: der Leitfaden bzw. Auszug, nicht die Norm) */
      herausgeber?: string;
      url?: string;
      /** die Aussage in eigenen Worten – Normtexte werden nicht wiedergegeben */
      aussage: string;
    }
  /** Antwort am Ende eines Zweigs */
  | { art: 'ergebnis'; text: string };

export interface ZusammenhangKante {
  von: string;
  nach: string;
  art: KantenArt;
  /** bei `zweig`: Name des Zweigs („Genehmigungsfreistellung“) */
  titel?: string;
  /** bei `zweig`: wann dieser Zweig gilt – gegen die Angaben des Projekts ausgewertet */
  wenn?: Kurz;
  /** warum die Kante besteht (ein Satz) */
  grund?: string;
}

/** ein Zusammenhang: eine Frage und der Pfad durch die Normen als Baum vom Start aus */
export interface Zusammenhang {
  frage: string;
  thema: Thema;
  start: string;
  knoten: Record<string, ZusammenhangKnoten>;
  kanten: ZusammenhangKante[];
}

/** `module/<modul>/zusammenhaenge.json` – ältere App-Versionen übergehen die Datei beim Laden */
export interface ZusammenhangDatei {
  format: 1;
  modul: string;
  /** Stand der Datei (Datum) */
  version: string;
  zusammenhaenge: Record<string, Zusammenhang>;
}
