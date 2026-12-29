/**
 * Mengenermittlung und Aufmaß je LV – gespeichert im Abschnitt „ava“ der Projektdatei, nicht in der LV-Datei: So
 * bleibt die LV-Datei (.aslv) unverändert lesbar für das Originalprogramm, und das Aufmaß gilt für beide LV-Formate.
 *
 * Zeilen gehören über die Ordnungszahl zu ihrer Position (wie im Aufmaßblatt nach REB 23.003). Die OZ sind fest,
 * sobald Bieter, Angebote oder ein Auftrag da sind (`ozFestGrund`). Ändern sie sich vorher, gehen die Zeilen mit ihrer
 * Position mit (aufmassMitfuehren.ts); nur die Zeilen entfernter Positionen erscheinen als „ohne Position“ und lassen
 * sich neu zuordnen.
 *
 * Stände: 0 = Mengenermittlung fürs LV (vor der Vergabe; Ergebnis lässt sich als LV-Menge übernehmen),
 * ab 1 die Abrechnungsstände (Abschlags-, Schlussrechnung). Mengen und Beträge der Abrechnung sind kumuliert:
 * Stand n umfasst alle Zeilen der Stände 1 bis n.
 */

import type { Abschnitt, Lv, Position, PositionsArt } from '../lv/modell';
import { ozVoll, positionen, zaehltInSumme } from '../lv/modell';
import { rechenausdruck } from '@core/ui/rechenausdruck';
import { rund2 } from '../lv/rechnen';
import type { OzVermerk } from './aufmassMitfuehren';

export interface AufmassZeile {
  id: string;
  /** volle OZ der Position, z. B. „01.02.0010“ */
  oz: string;
  /** 0 = Mengenermittlung fürs LV, ab 1 Abrechnungsstand */
  stand: number;
  /** Ort, Bauteil, Achse, Raum – frei */
  text?: string;
  /** Rechenansatz wie getippt, z. B. „2 × 3,50 × 2,75“ oder „-1,01*2,135“ (Abzug) */
  ansatz: string;
}

export interface AufmassStand {
  nr: number;
  /** z. B. „1. Abschlagsrechnung“ */
  bezeichnung: string;
  /** Datum des Aufmaßes (JJJJ-MM-TT) */
  datum?: string;
  /** Schlussrechnung: dann zählen auch Mindermengen über 10 % (vorher ist weniger als die LV-Menge normal) */
  schluss?: boolean;
}

export interface Aufmass {
  gewerk: string;
  /** LV-Datei, relativ zum Projektordner */
  lv: string;
  staende: AufmassStand[];
  zeilen: AufmassZeile[];
  /** begonnenes Speichern neuer OZ (aufmassMitfuehren.ts) */
  ozVermerk?: OzVermerk;
}

/** Bezeichnung des Stands 0 */
export const MENGENERMITTLUNG = 'Mengenermittlung fürs LV';

/** Ab dieser Abweichung von der LV-Menge kann jede Seite einen neuen Einheitspreis verlangen (§ 2 Abs. 3 VOB/B) */
export const MENGEN_SCHWELLE = 0.1;

export const leeresAufmass = (gewerk: string, lv: string): Aufmass => ({ gewerk, lv, staende: [], zeilen: [] });

const istZeile = (z: unknown): z is AufmassZeile => {
  const x = z as AufmassZeile | null;
  return !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.oz === 'string' && typeof x.ansatz === 'string' && typeof x.stand === 'number';
};
const istStand = (s: unknown): s is AufmassStand => {
  const x = s as AufmassStand | null;
  return !!x && typeof x === 'object' && typeof x.nr === 'number' && x.nr >= 1 && typeof x.bezeichnung === 'string';
};
const liste = (aufmasse: unknown) => (Array.isArray(aufmasse) ? (aufmasse as Aufmass[]) : []).filter((x) => x && typeof x === 'object');
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/** Aufmaß eines LV aus dem Abschnitt „ava“ – nur gültige Zeilen und Stände (der Rest bleibt beim Schreiben erhalten) */
export function aufmassVon(aufmasse: unknown, gewerk: string, lv: string): Aufmass {
  const a = liste(aufmasse).find((x) => x.gewerk === gewerk && x.lv === lv);
  if (!a) return leeresAufmass(gewerk, lv);
  return { ...a, staende: arr(a.staende).filter(istStand), zeilen: arr(a.zeilen).filter(istZeile) };
}

/**
 * Aufmaß in die Liste der Projektdatei schreiben (ersetzt das des LV; leer = entfernen). Einträge, die diese Version
 * nicht lesen kann (von Hand geändert, neuere Version), bleiben unverändert stehen.
 */
export function aufmassSetzen(aufmasse: unknown, a: Aufmass): Aufmass[] {
  const alle = liste(aufmasse);
  const alt = alle.find((x) => x.gewerk === a.gewerk && x.lv === a.lv);
  const fremdeZeilen = arr(alt?.zeilen).filter((z) => !istZeile(z)) as AufmassZeile[];
  const fremdeStaende = arr(alt?.staende).filter((s) => !istStand(s)) as AufmassStand[];
  const neu = { ...a, staende: [...a.staende, ...fremdeStaende], zeilen: [...a.zeilen, ...fremdeZeilen] };
  const rest = alle.filter((x) => x !== alt);
  return neu.zeilen.length || neu.staende.length ? [...rest, neu] : rest;
}

/** Aufmaße eines Gewerks, deren LV-Datei es nicht mehr gibt (umbenannt, verschoben, gelöscht) */
export function verwaisteAufmasse(aufmasse: unknown, gewerk: string, vorhandeneLvs: string[]): Aufmass[] {
  return liste(aufmasse)
    .filter((x) => x.gewerk === gewerk && typeof x.lv === 'string' && !vorhandeneLvs.includes(x.lv))
    .map((x) => aufmassVon([x], gewerk, x.lv))
    .filter((x) => x.zeilen.length || x.staende.length);
}

/** Aufmaß einer anderen (verschwundenen) LV-Datei diesem LV zuordnen – nur, wenn dieses noch keins hat */
export function aufmassZuordnen(aufmasse: unknown, gewerk: string, vonLv: string, nachLv: string): Aufmass[] {
  const alle = liste(aufmasse);
  if (alle.some((x) => x.gewerk === gewerk && x.lv === nachLv)) return alle;
  return alle.map((x) => (x.gewerk === gewerk && x.lv === vonLv ? { ...x, lv: nachLv } : x));
}

/** OZ zum Vergleich: ohne führende Nullen je Stufe („01.02.0010“ = „1.2.10“) */
export const ozSchluessel = (oz: string) =>
  oz
    .trim()
    .split('.')
    .map((t) => t.replace(/^0+(?=\d)/, ''))
    .join('.');

/** auf drei Stellen runden, wie Mengen im LV */
const rund3 = (x: number) => Math.round((x + Math.sign(x) * 1e-9) * 1000) / 1000;

/** Ergebnis einer Zeile, auf drei Nachkommastellen gerundet (wie im Aufmaßblatt); null = leer oder kein gültiger Ansatz */
export function zeilenMenge(ansatz: string): number | null {
  const n = ansatz.trim() ? rechenausdruck(ansatz) : null;
  return n === null ? null : rund3(n);
}

/** Summe der Zeilen je OZ für die Stände, die `welche` zulässt */
export function mengenJeOz(a: Aufmass, welche: (stand: number) => boolean): Map<string, number> {
  const m = new Map<string, number>();
  for (const z of a.zeilen) {
    if (!welche(z.stand)) continue;
    const n = zeilenMenge(z.ansatz);
    if (n === null) continue;
    const k = ozSchluessel(z.oz);
    m.set(k, rund3((m.get(k) ?? 0) + n));
  }
  return m;
}

export interface AbrechnungsZeile {
  pos: Position;
  pfad: Abschnitt[];
  oz: string;
  /** LV-Menge (Vertragsmenge) */
  lvMenge: number | null;
  /** Mengenermittlung (Stand 0) */
  ermittelt: number | null;
  /** Menge aus den Ständen vor dem gewählten */
  bisher: number;
  /** Menge des gewählten Stands */
  dieser: number;
  /** bisher + dieser */
  gesamt: number;
  /** Einheitspreis des Auftragnehmers (bzw. Kostenansatz ohne Auftrag) */
  ep: number | null;
  /** Pauschalpreis statt Menge × EP */
  pauschal: number | null;
  /** Betrag kumuliert bis einschließlich des gewählten Stands, netto ohne Nachlass; null = ohne Preis */
  betrag: number | null;
  /** Betrag bis zum Stand davor */
  betragBisher: number | null;
  /** Abweichung gesamt gegenüber der LV-Menge (0,12 = 12 % mehr); null ohne LV-Menge */
  abweichung: number | null;
  /**
   * Abweichung über 10 % (§ 2 Abs. 3 VOB/B): Mehrmengen immer, Mindermengen nur in der Schlussrechnung und nur bei
   * Positionen, die in die Summe zählen. Nicht bei Pauschalen (§ 2 Abs. 7) und nicht bei einer Grundposition, deren
   * Wahlposition abgerechnet wird.
   */
  ueberSchwelle: boolean;
  /** Pauschale mit mehr als der LV-Menge aufgemessen – abgerechnet wird höchstens die Pauschale */
  ueberPauschale: boolean;
  /** Schlussrechnung: Pauschale nicht voll abgerechnet (Teilleistung entfallen?) */
  pauschaleOffen: boolean;
  art: PositionsArt;
  /** Zeilen der Position (alle Stände) */
  zeilenZahl: number;
}

/**
 * Betrag für eine Menge: Menge × EP; bei Pauschalen der Leistungsstand anteilig zur LV-Menge, höchstens die Pauschale
 * (die Vergütung bleibt unverändert, § 2 Abs. 7 VOB/B)
 */
function betragFuer(menge: number, ep: number | null, pauschal: number | null, lvMenge: number | null): number | null {
  if (pauschal !== null) return lvMenge ? rund2((pauschal * Math.min(menge, lvMenge)) / lvMenge) : menge ? rund2(pauschal) : 0;
  if (ep === null) return null;
  return rund2(menge * ep);
}

/** Preisgeber der Abrechnung: der Auftragnehmer, ohne Auftrag der Kostenansatz */
export const preisBieter = (lv: Lv) => lv.auftrag?.bieterId ?? 0;

/**
 * Abrechnung je Position bis zum Stand `stand` (kumuliert). Für Stand 0 (Mengenermittlung) sind bisher/dieser/gesamt
 * die ermittelten Mengen und es gibt keinen Betrag.
 */
export function abrechnung(lv: Lv, a: Aufmass, stand: number): AbrechnungsZeile[] {
  const ermittelt = mengenJeOz(a, (s) => s === 0);
  const bisher = mengenJeOz(a, (s) => s >= 1 && s < stand);
  const dieser = mengenJeOz(a, (s) => s === stand);
  const zahl = new Map<string, number>();
  for (const z of a.zeilen) zahl.set(ozSchluessel(z.oz), (zahl.get(ozSchluessel(z.oz)) ?? 0) + 1);
  const bieter = String(preisBieter(lv));
  const schluss = !!a.staende.find((s) => s.nr === stand)?.schluss;
  const alle = positionen(lv);
  // Grundpositionen, deren Wahlposition abgerechnet wird: die Grundposition entfällt, keine Mindermenge
  const gewaehlteGrund = new Set(
    alle
      .filter(({ pos }) => pos.positionsart === 'wahl' && pos.bezug)
      .filter(({ pos, pfad }) => (stand === 0 ? false : (bisher.get(ozSchluessel(ozVoll(pfad, pos))) ?? 0) + (dieser.get(ozSchluessel(ozVoll(pfad, pos))) ?? 0) !== 0))
      .map(({ pos }) => pos.bezug!),
  );
  return alle.map(({ pos, pfad }) => {
    const oz = ozVoll(pfad, pos);
    const k = ozSchluessel(oz);
    const preis = pos.preise[bieter];
    const ep = preis?.ep ?? null;
    const pauschal = preis?.pauschal ?? null;
    const b = stand === 0 ? 0 : (bisher.get(k) ?? 0);
    const d = stand === 0 ? (ermittelt.get(k) ?? 0) : (dieser.get(k) ?? 0);
    const gesamt = rund3(b + d);
    const lvMenge = pos.menge;
    const abweichung = lvMenge ? (gesamt - lvMenge) / lvMenge : null;
    return {
      pos,
      pfad,
      oz,
      lvMenge,
      ermittelt: ermittelt.has(k) ? ermittelt.get(k)! : null,
      bisher: b,
      dieser: d,
      gesamt,
      ep,
      pauschal,
      betrag: stand === 0 ? null : betragFuer(gesamt, ep, pauschal, lvMenge),
      betragBisher: stand === 0 ? null : betragFuer(b, ep, pauschal, lvMenge),
      abweichung,
      ueberSchwelle:
        stand !== 0 &&
        pauschal === null &&
        abweichung !== null &&
        (abweichung > MENGEN_SCHWELLE + 1e-9 || (schluss && zaehltInSumme(pos.positionsart) && !gewaehlteGrund.has(pos.id) && abweichung < -MENGEN_SCHWELLE - 1e-9)),
      ueberPauschale: stand !== 0 && pauschal !== null && !!lvMenge && gesamt > lvMenge + 1e-9,
      pauschaleOffen: stand !== 0 && schluss && pauschal !== null && !!lvMenge && gesamt < lvMenge - 1e-9,
      art: pos.positionsart,
      zeilenZahl: zahl.get(k) ?? 0,
    };
  });
}

export interface AbrechnungsSumme {
  /** kumuliert bis einschließlich des Stands, netto ohne Nachlass */
  gesamt: number;
  /** bis zum Stand davor */
  bisher: number;
  /** Leistung dieses Stands */
  dieser: number;
  /** Positionen mit Aufmaß, aber ohne Preis des Auftragnehmers */
  ohnePreis: number;
  /** Positionen über der 10-%-Schwelle */
  ueberSchwelle: number;
  /** gemessene Bedarfs- oder Wahlpositionen (nur abrechnen, wenn angeordnet bzw. gewählt) */
  bedarfOderWahl: number;
  /** Pauschalen über der LV-Menge aufgemessen bzw. in der Schlussrechnung nicht voll abgerechnet */
  pauschalen: number;
}

export function abrechnungsSumme(zeilen: AbrechnungsZeile[]): AbrechnungsSumme {
  let gesamt = 0;
  let bisher = 0;
  let ohnePreis = 0;
  let ueberSchwelle = 0;
  let bedarfOderWahl = 0;
  let pauschalen = 0;
  for (const z of zeilen) {
    if (z.ueberPauschale || z.pauschaleOffen) pauschalen++;
    if (z.gesamt && z.betrag === null) ohnePreis++;
    gesamt += z.betrag ?? 0;
    bisher += z.betragBisher ?? 0;
    if (z.ueberSchwelle) ueberSchwelle++;
    if (z.gesamt && (z.art === 'bedarf' || z.art === 'wahl')) bedarfOderWahl++;
  }
  return { gesamt: rund2(gesamt), bisher: rund2(bisher), dieser: rund2(gesamt - bisher), ohnePreis, ueberSchwelle, bedarfOderWahl, pauschalen };
}

/** Zeilen, deren OZ zu keiner Position des LV passt (z. B. weil sie entfernt wurde) */
export function zeilenOhnePosition(lv: Lv, a: Aufmass): AufmassZeile[] {
  const da = new Set(positionen(lv).map(({ pos, pfad }) => ozSchluessel(ozVoll(pfad, pos))));
  return a.zeilen.filter((z) => !da.has(ozSchluessel(z.oz)));
}

/** Mengenermittlung (Stand 0) als LV-Mengen übernehmen; nur Positionen mit gültigen Zeilen. Liefert das LV und die Zahl geänderter Positionen. */
export function mengenUebernehmen(lv: Lv, a: Aufmass): { lv: Lv; anzahl: number } {
  const m = mengenJeOz(a, (s) => s === 0);
  let anzahl = 0;
  const rek = (liste: Lv['elemente'], pfad: Abschnitt[]): Lv['elemente'] => {
    let geaendert = false;
    const neu = liste.map((el) => {
      if (el.art === 'abschnitt') {
        const kinder = rek(el.kinder, [...pfad, el]);
        if (kinder === el.kinder) return el;
        geaendert = true;
        return { ...el, kinder };
      }
      if (el.art !== 'position') return el;
      const menge = m.get(ozSchluessel(ozVoll(pfad, el)));
      if (menge === undefined || menge === el.menge) return el;
      anzahl++;
      geaendert = true;
      return { ...el, menge };
    });
    return geaendert ? neu : liste;
  };
  const elemente = rek(lv.elemente, []);
  return { lv: elemente === lv.elemente ? lv : { ...lv, elemente }, anzahl };
}

export interface PruefVorschlag {
  stand: AufmassStand;
  netto: number;
  nachlassProzent?: number;
  summe: AbrechnungsSumme;
  /** Schlussrechnung geprüft, der Stand ist aber nicht als Schlussrechnung gekennzeichnet (Mindermengen fehlen) */
  schlussOhneKennzeichen: boolean;
  /** Teilschlussrechnung: die Summe umfasst das ganze LV, nicht nur den abgeschlossenen Teil (§ 16 Abs. 4 VOB/B) */
  teilschluss: boolean;
}

/**
 * Vorschlag für die Rechnungsprüfung: kumulierte Nettosumme des passenden Abrechnungsstands und der Nachlass des
 * Auftragnehmers. Der Stand folgt der geprüften Rechnung: Schlussrechnung → der als Schlussrechnung gekennzeichnete
 * (sonst der letzte), Abschlagsrechnung Nr. n → Stand n, wenn es ihn gibt, sonst der letzte.
 */
export function pruefVorschlagAusAufmass(lv: Lv, a: Aufmass, rechnung: { typ?: 'abschlag' | 'schluss' | 'teilschluss' | 'einzel'; lfd?: number | null } = {}): PruefVorschlag | null {
  const staende = [...a.staende].filter((s) => s.nr >= 1).sort((x, y) => x.nr - y.nr);
  if (!staende.length || !lv.auftrag) return null;
  const letzter = staende[staende.length - 1];
  const schluss = rechnung.typ === 'schluss' || rechnung.typ === 'teilschluss';
  const stand = schluss ? (staende.find((s) => s.schluss) ?? letzter) : rechnung.typ === 'abschlag' && rechnung.lfd ? (staende.find((s) => s.nr === rechnung.lfd) ?? letzter) : letzter;
  const summe = abrechnungsSumme(abrechnung(lv, a, stand.nr));
  if (!summe.gesamt) return null;
  const nachlass = lv.bieter.find((b) => b.id === lv.auftrag!.bieterId)?.nachlass;
  // im LV: −2 = 2 % Nachlass; in der Prüfung: 2 = 2 % Nachlass
  return {
    stand,
    netto: summe.gesamt,
    ...(nachlass ? { nachlassProzent: -nachlass } : {}),
    summe,
    schlussOhneKennzeichen: rechnung.typ === 'schluss' && !stand.schluss,
    teilschluss: rechnung.typ === 'teilschluss',
  };
}
