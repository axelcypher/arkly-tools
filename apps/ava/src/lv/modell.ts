/**
 * Das Leistungsverzeichnis der App – unabhängig vom Dateiformat. Gelesen und geschrieben wird es als LV-Datei
 * des Originalprogramms (.aslv) oder im eigenen Format (.oalv); die App rechnet und zeigt immer dieses Modell.
 *
 * Gliederung: Abschnitte (Lose, Titel, Untertitel – so viele Ebenen wie die OZ-Maske hat) enthalten Positionen,
 * Hinweise und weitere Abschnitte; Vorbemerkungen stehen vor der ersten Gliederungsebene.
 */

import { heuteIso } from '@core/datum';
import type { Formattext } from '../format/rtf';

/** Art der Position – wie sie in die Summen eingeht */
export type PositionsArt =
  /** gewöhnliche Position */
  | 'normal'
  /** Bedarfsposition (Eventualposition): mit Einheitspreis, ohne Gesamtbetrag */
  | 'bedarf'
  /** Wahlposition (Alternative zu einer Grundposition): ohne Gesamtbetrag */
  | 'wahl'
  /** Grundposition, zu der es Wahlpositionen gibt */
  | 'grund'
  /** Zulageposition: Zuschlag auf eine andere Position */
  | 'zulage';

export const POSITIONSARTEN: { id: PositionsArt; name: string; text: string; nurEigen?: boolean }[] = [
  { id: 'normal', name: 'Normalposition', text: 'geht mit Menge × Einheitspreis in die Summe ein' },
  { id: 'bedarf', name: 'Bedarfsposition', text: 'Eventualposition: Einheitspreis wird angeboten, ohne Gesamtbetrag' },
  { id: 'grund', name: 'Grundposition', text: 'hat Wahlpositionen als Alternative; geht in die Summe ein', nurEigen: true },
  { id: 'wahl', name: 'Wahlposition', text: 'Alternative zu einer Grundposition, ohne Gesamtbetrag', nurEigen: true },
  { id: 'zulage', name: 'Zulageposition', text: 'Zuschlag zu einer anderen Position, geht in die Summe ein', nurEigen: true },
];

/** zählt die Position in die Summe? */
export const zaehltInSumme = (a: PositionsArt) => a === 'normal' || a === 'grund' || a === 'zulage';

/** Preis eines Bieters für eine Position */
export interface Preis {
  /** Einheitspreis netto; null = nicht angeboten */
  ep: number | null;
  /** Menge des Bieters, wenn abweichend (z. B. Kostenansatz) */
  menge?: number | null;
  /** Anteile des Einheitspreises (Lohn, Stoffe, Geräte, Sonstige) */
  anteile?: (number | null)[];
  /** Pauschalpreis statt Menge × EP (z. B. „psch“) */
  pauschal?: number | null;
  /** Bemerkung der Prüfung („rechnerisch berichtigt“, „Nebenangebot“ …) */
  bemerkung?: string;
}

interface Element {
  /** Kennung in der App (bleibt beim Speichern) */
  id: string;
  /** Kennung in der LV-Datei des Originalprogramms (Attribut ID) */
  xmlId?: number;
  /** Stelle unter den Elementen gleicher Kennung (ab 1 beim zweiten) – nur bei doppelter Kennung in der LV-Datei */
  xmlNr?: number;
  /** Kurztext (eine Zeile) */
  kurztext: string;
  /** Langtext */
  langtext: Formattext;
  /** Nachtrag, mit dem das Element dazukam (0 = Hauptauftrag) */
  nachtrag?: number;
}

export interface Abschnitt extends Element {
  art: 'abschnitt';
  /** OZ dieser Ebene, z. B. „01“ */
  oz: string;
  kinder: LvElement[];
}

export interface Position extends Element {
  art: 'position';
  /** OZ der Position innerhalb ihres Abschnitts, z. B. „0010“ */
  oz: string;
  einheit: string;
  /** LV-Menge; null = ohne Menge */
  menge: number | null;
  positionsart: PositionsArt;
  /** Kostengruppe nach DIN 276 (z. B. „345“) */
  kostengruppe?: string;
  /** Preise je Bieter (Schlüssel: Bieter-ID, 0 = Kostenansatz) */
  preise: Record<string, Preis>;
  /** Bezug für Wahl- und Zulagepositionen (id der Grund- bzw. Hauptposition) */
  bezug?: string;
  /** Stundenlohnarbeiten */
  stundenlohn?: boolean;
}

export interface Hinweis extends Element {
  art: 'hinweis';
  /** Vorbemerkung (vor der Gliederung) statt Hinweis im Abschnitt */
  vorbemerkung?: boolean;
}

export type LvElement = Abschnitt | Position | Hinweis;

export interface Bieter {
  /** 0 = Kostenansatz (vom Planer bepreistes LV), ab 1 die Bieter */
  id: number;
  name: string;
  /** Anschrift (mehrzeilig) */
  anschrift?: string;
  /** Nachlass in % (negativ = Abzug, wie im Originalprogramm: −2 = 2 % Nachlass) */
  nachlass?: number;
  /** Skonto in % bei Zahlung innerhalb der Frist */
  skonto?: number;
  skontoTage?: number;
  /** Datum des Angebots (JJJJ-MM-TT) */
  angebotsdatum?: string;
  /** Angebot geht nicht in den Preisspiegel ein (ausgeschlossen, zurückgezogen) */
  ausgeschlossen?: boolean;
  bemerkung?: string;
  kontakt?: { email?: string; telefon?: string };
}

/** Ebene der Ordnungszahl */
export interface OzEbene {
  name: string;
  /** Stellen */
  stellen: number;
  /** Schrittweite neuer Nummern */
  schritt: number;
  aktiv: boolean;
}

export interface OzMaske {
  /** Ebenen über den Positionen (Los, Abschnitt, Titel, Untertitel …) – nur aktive zählen */
  ebenen: OzEbene[];
  /** Positionsnummer */
  position: { stellen: number; schritt: number };
}

export interface Einbehalt {
  text: string;
  art: 'vertragserfuellung' | 'gewaehrleistung' | 'sonstig';
  /** in % der Auftrags- bzw. Abrechnungssumme */
  prozent?: number;
  /** vom Bruttobetrag */
  brutto: boolean;
}

export interface Nachtrag {
  nr: number;
  titel: string;
  datum?: string;
  status: 'angeboten' | 'beauftragt' | 'abgelehnt';
  /** Betrag netto (ohne Positionen von Hand; sonst Summe der Positionen mit diesem Nachtrag) */
  betrag?: number;
  bemerkung?: string;
}

export interface Auftrag {
  /** Bieter, der den Auftrag bekommen hat */
  bieterId: number;
  datum?: string;
  /** Auftragssumme netto, wenn abweichend vom Angebot (Verhandlung) */
  summeNetto?: number;
  bemerkung?: string;
}

export interface LvKopf {
  /** Bezeichnung, z. B. „G13 Fliesenarbeiten“ */
  bezeichnung: string;
  /** LV-Nummer */
  nummer?: string;
  /** Datum des LV (JJJJ-MM-TT) */
  datum?: string;
  /** Angebotsabgabe / Submission (JJJJ-MM-TTThh:mm) */
  eroeffnung?: string;
  /** Bindefrist (JJJJ-MM-TT) */
  bindefrist?: string;
  ausfuehrungVon?: string;
  ausfuehrungBis?: string;
  vergabeart?: string;
  /** Projektbezeichnung im LV (mehrzeilig) */
  projekt?: string;
  projektName?: string;
  auftraggeber?: string;
  ersteller?: string;
  /** Ort der Angebotsabgabe */
  abgabeort?: string;
  waehrung: string;
  /** Umsatzsteuer in % */
  mwst: number;
  /** Kennung der Kostengliederung im Format der LV-Datei (KGRTyp), z. B. „din276-08“ – eine Formatkennung des Originalprogramms; die Kostengruppen selbst folgen der geltenden DIN 276 */
  kostengliederung?: string;
}

export interface Lv {
  kopf: LvKopf;
  ozMaske: OzMaske;
  /** Namen der Preisanteile (Löhne, Stoffe, Geräte, Sonstige) */
  preisanteile: string[];
  bieter: Bieter[];
  elemente: LvElement[];
  einbehalte: Einbehalt[];
  auftrag: Auftrag | null;
  nachtraege: Nachtrag[];
}

/* ---------- Helfer ---------- */

let zaehler = 0;
export const neueId = (praefix = 'e') => `${praefix}${Date.now().toString(36)}${(zaehler++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const STANDARD_OZ_MASKE: OzMaske = {
  ebenen: [
    { name: 'Abschnitt', stellen: 2, schritt: 1, aktiv: true },
    { name: 'Titel', stellen: 2, schritt: 1, aktiv: true },
  ],
  position: { stellen: 4, schritt: 10 },
};

/** `mwst`: beim Anlegen die Vorgabe des Büros (`umsatzsteuerVorgabe`); beim Lesen von Dateien ohne Angabe bleibt es bei 19 % */
export function leeresLv(bezeichnung = 'Neues Leistungsverzeichnis', mwst = 19): Lv {
  return {
    kopf: { bezeichnung, waehrung: 'EUR', mwst, kostengliederung: 'din276-08', datum: heuteIso() },
    ozMaske: structuredClone(STANDARD_OZ_MASKE),
    preisanteile: ['Löhne', 'Stoffe', 'Geräte', 'Sonstige'],
    bieter: [{ id: 0, name: 'Kostenansatz LV' }],
    elemente: [],
    einbehalte: [
      { text: 'Vertragserfüllung (Sicherheit)', art: 'vertragserfuellung', brutto: true },
      { text: 'Gewährleistung (Mängelansprüche)', art: 'gewaehrleistung', brutto: true },
    ],
    auftrag: null,
    nachtraege: [],
  };
}

/** alle Elemente in Lesereihenfolge mit ihrem Pfad (Abschnitte darüber) */
export function* durchlaufen(elemente: LvElement[], pfad: Abschnitt[] = []): Generator<{ el: LvElement; pfad: Abschnitt[] }> {
  for (const el of elemente) {
    yield { el, pfad };
    if (el.art === 'abschnitt') yield* durchlaufen(el.kinder, [...pfad, el]);
  }
}

export function positionen(lv: Lv): { pos: Position; pfad: Abschnitt[] }[] {
  const out: { pos: Position; pfad: Abschnitt[] }[] = [];
  for (const { el, pfad } of durchlaufen(lv.elemente)) if (el.art === 'position') out.push({ pos: el, pfad });
  return out;
}

export function finde(elemente: LvElement[], id: string): { el: LvElement; eltern: LvElement[]; index: number; pfad: Abschnitt[] } | null {
  const suche = (liste: LvElement[], pfad: Abschnitt[]): ReturnType<typeof finde> => {
    for (let i = 0; i < liste.length; i++) {
      const el = liste[i];
      if (el.id === id) return { el, eltern: liste, index: i, pfad };
      if (el.art === 'abschnitt') {
        const r = suche(el.kinder, [...pfad, el]);
        if (r) return r;
      }
    }
    return null;
  };
  return suche(elemente, []);
}

/** vollständige OZ, z. B. „01.02.0010“ */
export function ozVoll(pfad: Abschnitt[], el: LvElement): string {
  const teile = pfad.map((a) => a.oz);
  if (el.art !== 'hinweis') teile.push(el.oz);
  return teile.filter(Boolean).join('.');
}

/** OZ auf die Stellen der Maske bringen (führende Nullen) */
export function ozFormat(oz: string, stellen: number): string {
  return /^\d+$/.test(oz) && oz.length < stellen ? oz.padStart(stellen, '0') : oz;
}

/** Elementliste unveränderlich ändern: Element mit `id` durch das Ergebnis von `f` ersetzen */
export function aendereElement(elemente: LvElement[], id: string, f: (el: LvElement) => LvElement): LvElement[] {
  let gefunden = false;
  const rek = (liste: LvElement[]): LvElement[] =>
    liste.map((el) => {
      if (gefunden) return el;
      if (el.id === id) {
        gefunden = true;
        return f(el);
      }
      if (el.art === 'abschnitt') {
        const kinder = rek(el.kinder);
        return kinder === el.kinder || !gefunden ? el : { ...el, kinder };
      }
      return el;
    });
  return rek(elemente);
}

export function entferneElement(elemente: LvElement[], id: string): LvElement[] {
  const rek = (liste: LvElement[]): LvElement[] => liste.filter((el) => el.id !== id).map((el) => (el.art === 'abschnitt' ? { ...el, kinder: rek(el.kinder) } : el));
  return rek(elemente);
}

/** Element einfügen: in den Abschnitt `in` (null = oberste Ebene) an Stelle `index` (Ende, wenn nicht angegeben) */
export function fuegeEin(elemente: LvElement[], el: LvElement, inId: string | null, index?: number): LvElement[] {
  if (inId === null) {
    const neu = [...elemente];
    neu.splice(index ?? neu.length, 0, el);
    return neu;
  }
  return aendereElement(elemente, inId, (a) => {
    if (a.art !== 'abschnitt') return a;
    const kinder = [...a.kinder];
    kinder.splice(index ?? kinder.length, 0, el);
    return { ...a, kinder };
  });
}

/**
 * Ort für eine neue Position. GAEB trennt Ebenen mit Abschnitten von Ebenen mit Positionen: Läge die Position in einer
 * Liste mit Abschnitten hinter einem Abschnitt, kommt sie stattdessen ans Ende dieses Abschnitts (bzw. seines letzten
 * Unterabschnitts). Vor dem ersten Abschnitt bleibt sie, wo sie ist.
 */
export function positionsOrt(elemente: LvElement[], inId: string | null, index?: number): { in: string | null; index?: number; geschwister: LvElement[]; tiefe: number } {
  const f = inId === null ? null : finde(elemente, inId);
  const liste = f && f.el.art === 'abschnitt' ? f.el.kinder : elemente;
  let tiefe = f ? f.pfad.length + 1 : 0;
  const vorher = [...liste.slice(0, index ?? liste.length)].reverse().find((e): e is Abschnitt => e.art === 'abschnitt');
  if (!vorher) return { in: inId, index, geschwister: liste, tiefe };
  let ziel = vorher;
  tiefe++;
  for (let unter = letzterAbschnitt(ziel.kinder); unter; unter = letzterAbschnitt(ziel.kinder)) {
    ziel = unter;
    tiefe++;
  }
  return { in: ziel.id, geschwister: ziel.kinder, tiefe };
}

const letzterAbschnitt = (liste: LvElement[]) => [...liste].reverse().find((e): e is Abschnitt => e.art === 'abschnitt');

/** nächste freie OZ in einer Liste (Abschnitte bzw. Positionen) nach der Maske */
export function naechsteOz(geschwister: LvElement[], art: 'abschnitt' | 'position', stellen: number, schritt: number): string {
  const nummern = geschwister.filter((g) => g.art === art).map((g) => Number((g as Abschnitt | Position).oz)).filter((n) => Number.isFinite(n));
  const n = nummern.length ? Math.max(...nummern) + schritt : schritt;
  return String(n).padStart(stellen, '0');
}

/** Positionen in einer Elementliste neu durchnummerieren (je Abschnitt bei Schritt beginnend) */
export function neuNummerieren(elemente: LvElement[], maske: OzMaske, tiefe = 0): LvElement[] {
  const ebene = maske.ebenen.filter((e) => e.aktiv)[tiefe];
  let a = 0;
  let p = 0;
  return elemente.map((el) => {
    if (el.art === 'abschnitt') {
      a += ebene?.schritt ?? 1;
      return { ...el, oz: String(a).padStart(ebene?.stellen ?? 2, '0'), kinder: neuNummerieren(el.kinder, maske, tiefe + 1) };
    }
    if (el.art === 'position') {
      p += maske.position.schritt;
      return { ...el, oz: String(p).padStart(maske.position.stellen, '0') };
    }
    return el;
  });
}

/**
 * Nach dem Speichern einer LV-Datei: die Kennungen der Datei (xmlId) aus dem frisch gelesenen LV in das Modell
 * übernehmen – zugeordnet über die Reihenfolge, die beim Schreiben dieselbe ist. Sonst legte das nächste Speichern
 * neu angelegte Elemente noch einmal an.
 */
export function xmlIdsUebernehmen(modell: Lv, gespeichert: Lv, gelesen: Lv): Lv {
  const ids = new Map<string, Pick<LvElement, 'xmlId' | 'xmlNr'>>();
  const parallel = (a: LvElement[], b: LvElement[]) => {
    a.forEach((e, i) => {
      const x = b[i];
      if (!x || x.art !== e.art) return;
      if (x.xmlId !== undefined) ids.set(e.id, x);
      if (e.art === 'abschnitt' && x.art === 'abschnitt') parallel(e.kinder, x.kinder);
    });
  };
  parallel(gespeichert.elemente, gelesen.elemente);
  const inDatei = new Set([...durchlaufen(gespeichert.elemente)].map(({ el }) => el.id));
  let geaendert = false;
  const setze = (liste: LvElement[]): LvElement[] =>
    liste.map((e) => {
      // im gespeicherten LV nicht (mehr) enthalten: die alte Kennung kann inzwischen ein anderes Element tragen
      const k = ids.get(e.id) ?? (inDatei.has(e.id) ? e : {});
      const kinder = e.art === 'abschnitt' ? setze(e.kinder) : undefined;
      if (k.xmlId === e.xmlId && k.xmlNr === e.xmlNr && (!kinder || kinder === (e as Abschnitt).kinder)) return e;
      geaendert = true;
      const { xmlId: _i, xmlNr: _n, ...rest } = e;
      return { ...rest, ...(k.xmlId !== undefined ? { xmlId: k.xmlId } : {}), ...(k.xmlNr ? { xmlNr: k.xmlNr } : {}), ...(kinder ? { kinder } : {}) } as LvElement;
    });
  const elemente = setze(modell.elemente);
  return geaendert ? { ...modell, elemente } : modell;
}

/** Kopie eines Elements mit neuen Kennungen (ohne Bezug zur Datei) */
export function elementKopie(el: LvElement): LvElement {
  const basis = { ...structuredClone(el), id: neueId(), xmlId: undefined, xmlNr: undefined };
  if (basis.art === 'abschnitt') basis.kinder = el.art === 'abschnitt' ? el.kinder.map(elementKopie) : [];
  return basis;
}

/**
 * Doppelte Ordnungszahlen: vollständige OZ (ohne führende Nullen verglichen) → alle Positionen bzw. Abschnitte mit
 * dieser OZ. Leer = keine Dubletten. Vor GAEB-Export und Angebotsübernahme prüfen – sonst werden Preise falsch
 * zugeordnet.
 */
export function ozDubletten(lv: Lv): { oz: string; ids: string[] }[] {
  const norm = (oz: string) =>
    oz
      .split('.')
      .map((t) => t.replace(/^0+(?=\d)/, ''))
      .join('.');
  const nachOz = new Map<string, { oz: string; ids: string[] }>();
  for (const { el, pfad } of durchlaufen(lv.elemente)) {
    if (el.art === 'hinweis') continue;
    const oz = ozVoll(pfad, el);
    if (!oz) continue;
    const k = `${el.art}:${norm(oz)}`;
    const e = nachOz.get(k) ?? { oz, ids: [] };
    e.ids.push(el.id);
    nachOz.set(k, e);
  }
  return [...nachOz.values()].filter((e) => e.ids.length > 1);
}

/* ---------- Ordnungszahlen nachführen ---------- */

/** Nummer einer OZ-Stufe („0010“ → 10); null, wenn sie keine reine Zahl ist („A“, „1a“) */
const ozNummer = (oz: string): number | null => (/^\d+$/.test(oz) ? Number(oz) : null);

/** Sind alle Abschnitte und Positionen schon so nummeriert, wie „Neu nummerieren“ es täte (führende Nullen egal)? */
export function istFortlaufend(elemente: LvElement[], maske: OzMaske): boolean {
  const soll = neuNummerieren(elemente, maske);
  const gleich = (a: LvElement[], b: LvElement[]): boolean =>
    a.every((e, i) => {
      const s = b[i];
      if (e.art === 'hinweis' || s.art === 'hinweis') return true;
      if (ozNummer(e.oz) !== ozNummer(s.oz) || ozNummer(e.oz) === null) return false;
      return e.art !== 'abschnitt' || gleich(e.kinder, (s as Abschnitt).kinder);
    });
  return gleich(elemente, soll);
}

/**
 * Warum die OZ nicht mehr automatisch nachgeführt werden: Sobald Bieter eingetragen sind (das LV ist verschickt; die
 * Angebote werden über die OZ zugeordnet), Angebote, ein Auftrag oder Nachträge da sind, hängen Preise und
 * Schriftverkehr an den Ordnungszahlen. null = nachführen erlaubt.
 */
export function ozFestGrund(lv: Lv): string | null {
  if (lv.auftrag) return 'Auftrag erteilt – die OZ bleiben fest';
  if (lv.bieter.some((b) => b.id !== 0)) return 'Bieter eingetragen – die OZ bleiben fest';
  if (lv.nachtraege.length || positionen(lv).some((p) => p.pos.nachtrag)) return 'Nachträge vorhanden – die OZ bleiben fest';
  if (positionen(lv).some((p) => Object.keys(p.pos.preise).some((b) => b !== '0'))) return 'Angebote erfasst – die OZ bleiben fest';
  return null;
}

/**
 * OZ für ein Element, das an Stelle `index` in `geschwister` (Liste vor dem Einfügen) hinzukommt: zwischen die
 * Nachbarn derselben Art, wenn dort Platz ist (zwischen 0010 und 0020 → 0015), sonst hinter die höchste OZ.
 */
export function zwischenOz(geschwister: LvElement[], index: number | undefined, art: 'abschnitt' | 'position', stellen: number, schritt: number): string {
  const ende = naechsteOz(geschwister, art, stellen, schritt);
  if (index === undefined || index >= geschwister.length) return ende;
  const nummer = (e: LvElement | undefined) => (e && e.art === art ? ozNummer(e.oz) : null);
  const davor = geschwister
    .slice(0, index)
    .reverse()
    .find((e) => e.art === art);
  const danach = geschwister.slice(index).find((e) => e.art === art);
  const n2 = nummer(danach);
  if (n2 === null) return ende;
  const n1 = davor ? nummer(davor) : 0;
  if (n1 === null) return ende;
  const mitte = n1 + Math.floor((n2 - n1) / 2);
  if (mitte <= n1 || mitte >= n2) return ende;
  return String(mitte).padStart(stellen, '0');
}

/**
 * Probleme der Ordnungszahlen fürs Auge des Planers: doppelte OZ (Preise würden falsch zugeordnet) und OZ, die
 * innerhalb ihres Abschnitts nicht aufsteigen (die Reihenfolge im LV widerspricht der Nummer). Lücken und eine
 * andere Schrittweite sind kein Problem.
 */
export function ozProbleme(lv: Lv): { dubletten: string[]; ungeordnet: string[] } {
  const dubletten = ozDubletten(lv).flatMap((d) => d.ids);
  const ungeordnet: string[] = [];
  const pruefe = (liste: LvElement[]) => {
    for (const art of ['abschnitt', 'position'] as const) {
      let vorher: number | null = null;
      for (const e of liste) {
        if (e.art !== art) continue;
        const n = ozNummer(e.oz);
        if (n === null) continue;
        if (vorher !== null && n < vorher) ungeordnet.push(e.id);
        vorher = n;
      }
    }
    for (const e of liste) if (e.art === 'abschnitt') pruefe(e.kinder);
  };
  pruefe(lv.elemente);
  return { dubletten, ungeordnet };
}

/** Inhalt eines Abschnitts neu nummerieren (der Abschnitt selbst behält seine OZ) */
export function abschnittNeuNummerieren(lv: Lv, id: string): Lv {
  const f = finde(lv.elemente, id);
  if (!f || f.el.art !== 'abschnitt') return lv;
  const tiefe = f.pfad.length + 1;
  return { ...lv, elemente: aendereElement(lv.elemente, id, (a) => ({ ...(a as Abschnitt), kinder: neuNummerieren((a as Abschnitt).kinder, lv.ozMaske, tiefe) })) };
}
