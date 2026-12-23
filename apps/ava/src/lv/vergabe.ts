/**
 * Vergabe je LV: Öffnungstermin (Niederschrift), was die Bieter angeboten haben (Eingang, Endbetrag laut Angebot,
 * Nebenangebote), die rechnerische Prüfung und der Vergabevorschlag – gespeichert im Abschnitt „ava“ der Projektdatei
 * (`vergaben`), nicht in der LV-Datei: So bleibt die LV-Datei (.aslv) unverändert lesbar für das Originalprogramm, und
 * die Angaben gelten für beide LV-Formate.
 *
 * Die Bieter werden über ihre Nummer im LV zugeordnet (sie bleibt beim Lesen und Speichern gleich).
 *
 * Rechnerische Prüfung: Die App rechnet jedes Angebot aus Einheitspreis × Menge – maßgebend ist der Einheitspreis
 * (§ 16c Abs. 2 VOB/A). Verglichen wird mit dem Endbetrag, den der Bieter genannt hat (brutto, vor Nachlass, wie er im
 * Öffnungstermin verlesen wird).
 */

import { anzahl } from '@core/format';
import type { Lv } from './modell';
import { heuteIso } from '@core/datum';
import type { Rang, Summen } from './rechnen';
import { rangfolge, rund2, summen as summenVon } from './rechnen';

export interface VergabeBieter {
  /** Nummer des Bieters im LV */
  bieterId: number;
  /** Name zur Kontrolle (der Name im LV gilt) */
  name?: string;
  /** Eingang des Angebots (JJJJ-MM-TTThh:mm) */
  eingang?: string;
  /** Endbetrag laut Angebot, brutto vor Nachlass */
  endbetrag?: number;
  /** Anzahl der Nebenangebote */
  nebenangebote?: number;
  /** Anschrift (mehrzeilig) für Niederschrift und Vergabevorschlag */
  anschrift?: string;
  email?: string;
  telefon?: string;
  /** Bemerkung für die Niederschrift (z. B. „Angebot nicht unterschrieben“) */
  bemerkung?: string;
}

export interface Oeffnungstermin {
  /** Ort; leer = Ort der Angebotsabgabe aus dem LV */
  ort?: string;
  leitung?: string;
  schriftfuehrung?: string;
  /** anwesende Bieter bzw. Vertreter (frei) */
  anwesend?: string;
  /** Angebote lagen bis zum Termin verschlossen und gekennzeichnet vor */
  verschlossen?: boolean;
}

export interface Vergabevorschlag {
  bieterId: number;
  begruendung: string;
  /** JJJJ-MM-TT */
  datum?: string;
}

export interface Vergabe {
  gewerk: string;
  /** Pfad der LV-Datei im Projektordner */
  lv: string;
  termin: Oeffnungstermin;
  bieter: VergabeBieter[];
  vorschlag?: Vergabevorschlag;
}

export const leereVergabe = (gewerk: string, lv: string): Vergabe => ({ gewerk, lv, termin: {}, bieter: [] });

const istObjekt = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown) => (typeof x === 'string' ? x : undefined);
const zahl = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const liste = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter(istObjekt) : []);

function bieterLesen(x: Record<string, unknown>): VergabeBieter | null {
  const bieterId = zahl(x.bieterId);
  if (bieterId === undefined) return null;
  const b: VergabeBieter = { bieterId };
  for (const k of ['name', 'eingang', 'anschrift', 'email', 'telefon', 'bemerkung'] as const) if (text(x[k])) b[k] = text(x[k]);
  if (zahl(x.endbetrag) !== undefined) b.endbetrag = zahl(x.endbetrag);
  if (zahl(x.nebenangebote) !== undefined) b.nebenangebote = zahl(x.nebenangebote);
  return b;
}

/** Vergabe eines LV aus der Projektdatei (nur lesbare Angaben) */
export function vergabeVon(vergaben: unknown, gewerk: string, lv: string): Vergabe {
  const v = liste(vergaben).find((x) => x.gewerk === gewerk && x.lv === lv);
  if (!v) return leereVergabe(gewerk, lv);
  const t = istObjekt(v.termin) ? v.termin : {};
  const termin: Oeffnungstermin = {};
  for (const k of ['ort', 'leitung', 'schriftfuehrung', 'anwesend'] as const) if (text(t[k])) termin[k] = text(t[k]);
  if (t.verschlossen === true) termin.verschlossen = true;
  const vs = istObjekt(v.vorschlag) && zahl(v.vorschlag.bieterId) !== undefined ? v.vorschlag : null;
  return {
    gewerk,
    lv,
    termin,
    bieter: liste(v.bieter)
      .map(bieterLesen)
      .filter((b): b is VergabeBieter => !!b),
    ...(vs ? { vorschlag: { bieterId: zahl(vs.bieterId)!, begruendung: text(vs.begruendung) ?? '', ...(text(vs.datum) ? { datum: text(vs.datum) } : {}) } } : {}),
  };
}

const TERMIN_SCHLUESSEL = ['ort', 'leitung', 'schriftfuehrung', 'anwesend', 'verschlossen'];
const BIETER_SCHLUESSEL = ['bieterId', 'name', 'eingang', 'endbetrag', 'nebenangebote', 'anschrift', 'email', 'telefon', 'bemerkung'];
const VORSCHLAG_SCHLUESSEL = ['bieterId', 'begruendung', 'datum'];
/** Schlüssel, die diese Version nicht kennt (z. B. aus einer neueren Version), aus dem alten Rohobjekt */
const fremde = (roh: unknown, bekannt: string[]) => (istObjekt(roh) ? Object.fromEntries(Object.entries(roh).filter(([k]) => !bekannt.includes(k))) : {});

/**
 * Vergabe in die Liste der Projektdatei schreiben (ersetzt die des LV; ohne Angaben = entfernen). Schlüssel, die diese
 * Version nicht kennt, bleiben erhalten – auch im Termin, je Bieter und im Vorschlag; ebenso Einträge, die sie nicht
 * lesen kann.
 */
export function vergabeSetzen(vergaben: unknown, v: Vergabe): unknown[] {
  const alle: unknown[] = Array.isArray(vergaben) ? vergaben : [];
  const i = alle.findIndex((x) => istObjekt(x) && x.gewerk === v.gewerk && x.lv === v.lv);
  const alt = i >= 0 ? (alle[i] as Record<string, unknown>) : {};
  const altBieter = liste(alt.bieter);
  const unlesbar = (Array.isArray(alt.bieter) ? alt.bieter : []).filter((x) => !istObjekt(x) || zahl(x.bieterId) === undefined);
  const bieter = [
    ...v.bieter.map((b) => ({
      ...fremde(
        altBieter.find((x) => x.bieterId === b.bieterId),
        BIETER_SCHLUESSEL,
      ),
      ...b,
    })),
    ...unlesbar,
  ];
  const termin = { ...fremde(alt.termin, TERMIN_SCHLUESSEL), ...v.termin };
  const neu: Record<string, unknown> = { ...alt, gewerk: v.gewerk, lv: v.lv, termin, bieter };
  if (v.vorschlag) neu.vorschlag = { ...fremde(alt.vorschlag, VORSCHLAG_SCHLUESSEL), ...v.vorschlag };
  else delete neu.vorschlag;
  const leer =
    !bieter.length && !v.vorschlag && !Object.values(termin).some((x) => x !== undefined && x !== '' && x !== false) && Object.keys(neu).every((k) => ['gewerk', 'lv', 'termin', 'bieter'].includes(k));
  const rest = alle.filter((_, j) => j !== i);
  return leer ? rest : i >= 0 ? alle.map((x, j) => (j === i ? neu : x)) : [...alle, neu];
}

/** Angaben eines Bieters ändern (legt den Eintrag an; leere Felder werden entfernt) */
export function vergabeBieterSetzen(v: Vergabe, bieterId: number, name: string, patch: Partial<VergabeBieter>): Vergabe {
  const alt = v.bieter.find((b) => b.bieterId === bieterId) ?? { bieterId };
  const neu: VergabeBieter = { ...alt, ...patch, bieterId, name };
  for (const k of Object.keys(neu) as (keyof VergabeBieter)[]) if (neu[k] === undefined || neu[k] === '') delete neu[k];
  const leer = Object.keys(neu).every((k) => k === 'bieterId' || k === 'name');
  const rest = v.bieter.filter((b) => b.bieterId !== bieterId);
  return { ...v, bieter: leer ? rest : [...rest, neu].sort((a, b) => a.bieterId - b.bieterId) };
}

export interface Hinweis {
  /** kurze Marke, z. B. „verspätet“ */
  kurz: string;
  /** voller Satz (Tooltip, Druck) */
  text: string;
}

export interface PruefZeile {
  id: number;
  name: string;
  angaben: VergabeBieter | undefined;
  /** nach Ablauf der Angebotsfrist eingegangen (Zugang beim Auftraggeber) */
  verspaetet: boolean;
  /** gerechnet aus Einheitspreis × Menge, brutto vor Nachlass */
  gerechnet: number;
  /** Endbetrag laut Angebot minus gerechnet; null ohne Endbetrag */
  differenz: number | null;
  /** Differenz über der Rundungstoleranz */
  abweichend: boolean;
  /** Nachlass in % (positiv) */
  nachlass: number;
  /** geprüft nach Nachlass */
  netto: number;
  brutto: number;
  /** Rang nach den verlesenen Endbeträgen (nach Nachlass, nur rechtzeitige Angebote); null ohne Endbetrag */
  rangLaut: number | null;
  /** Rang nach Prüfung (gewertete, rechtzeitige Angebote; unvollständige hinten); null = ohne Rang */
  rang: Rang | null;
  ausgeschlossen: boolean;
  hinweise: Hinweis[];
}

/** Toleranz für Rundungsdifferenzen der Bieter (Cent je Position summieren sich) */
export const TOLERANZ = 0.05;

export const VERSPAETET: Hinweis = {
  kurz: 'verspätet',
  text: 'Nach Ablauf der Angebotsfrist eingegangen – nach VOB/A nicht zu öffnen und auszuschließen (§ 14a Abs. 2, § 16 Abs. 1 Nr. 1), außer es lag nachweislich rechtzeitig beim Auftraggeber vor (§ 14a Abs. 6)',
};
export const unvollstaendig = (n: number): Hinweis => ({
  kurz: `unvollständig (${anzahl(n, 'fehlender Preis', 'fehlende Preise')})`,
  text: `${n === 1 ? 'Ein Preis fehlt' : `${n} Preise fehlen`} – nach VOB/A auszuschließen (§ 16a Abs. 2), außer bei unwesentlichen Positionen ohne Einfluss auf Wettbewerb und Rangfolge`,
});
export const ABWEICHEND: Hinweis = {
  kurz: 'Endbetrag weicht ab',
  text: 'Endbetrag laut Angebot weicht vom geprüften ab – Positionen prüfen; entspricht ein Gesamtbetrag nicht Menge × Einheitspreis, gilt der Einheitspreis (§ 16c Abs. 2 Nr. 1 VOB/A)',
};
export const andererName = (name: string): Hinweis => ({ kurz: 'Angaben prüfen', text: `Die Angaben wurden für „${name}“ erfasst – gehören sie zu diesem Bieter?` });

/** Liegt der Eingang nach der Frist? Ohne Uhrzeit (beim Eingang oder in der Frist) wird nach Tagen verglichen. */
export function nachFrist(eingang: string | undefined, frist: string | undefined): boolean {
  if (!eingang || !frist) return false;
  return eingang.length >= 16 && frist.length >= 16 ? eingang.slice(0, 16) > frist.slice(0, 16) : eingang.slice(0, 10) > frist.slice(0, 10);
}

/** Rechnerische Prüfung aller Angebote (ohne Kostenansatz) */
export function pruefung(lv: Lv, v: Vergabe, s: Summen = summenVon(lv)): PruefZeile[] {
  const faktorUst = 1 + lv.kopf.mwst / 100;
  const zeilen: PruefZeile[] = lv.bieter
    .filter((b) => b.id !== 0)
    .map((b) => {
      const sb = s.bieter.get(b.id);
      const angaben = v.bieter.find((x) => x.bieterId === b.id);
      const gerechnet = rund2((sb?.ohneNachlass ?? 0) * faktorUst);
      const differenz = angaben?.endbetrag !== undefined ? rund2(angaben.endbetrag - gerechnet) : null;
      const abweichend = differenz !== null && Math.abs(differenz) > TOLERANZ;
      const verspaetet = nachFrist(angaben?.eingang, lv.kopf.eroeffnung);
      const ohnePreis = sb?.ohnePreis ?? 0;
      const hinweise: Hinweis[] = [];
      if (angaben?.name && angaben.name !== b.name) hinweise.push(andererName(angaben.name));
      if (verspaetet) hinweise.push(VERSPAETET);
      if (ohnePreis > 0 && (sb?.mitPreis ?? 0) > 0) hinweise.push(unvollstaendig(ohnePreis));
      if (abweichend) hinweise.push(ABWEICHEND);
      return {
        id: b.id,
        name: b.name,
        angaben,
        verspaetet,
        gerechnet,
        differenz,
        abweichend,
        nachlass: -(b.nachlass ?? 0),
        netto: sb?.netto ?? 0,
        brutto: sb?.brutto ?? 0,
        rangLaut: null,
        rang: null,
        ausgeschlossen: !!b.ausgeschlossen,
        hinweise,
      };
    });
  // Rang nach Prüfung wie im Preisspiegel, aber ohne verspätete Angebote
  const verspaetet = new Set(zeilen.filter((z) => z.verspaetet).map((z) => z.id));
  const liste = rangfolge(lv, s).filter((r) => !verspaetet.has(r.id));
  const erst = liste.find((x) => !x.unvollstaendig)?.netto ?? liste[0]?.netto ?? 0;
  liste.forEach((r, i) => {
    const z = zeilen.find((x) => x.id === r.id);
    if (z) z.rang = { ...r, rang: i + 1, abstand: erst ? ((r.netto - erst) / erst) * 100 : 0 };
  });
  // Rang laut Öffnung: alle verlesenen (rechtzeitigen) Endbeträge nach Nachlass
  const laut = zeilen
    .filter((z) => z.angaben?.endbetrag !== undefined && !z.verspaetet)
    .sort((a, b) => a.angaben!.endbetrag! * (1 - a.nachlass / 100) - b.angaben!.endbetrag! * (1 - b.nachlass / 100));
  laut.forEach((z, i) => (z.rangLaut = i + 1));
  return zeilen;
}

/** Vorgeschlagener Bieter: der gewählte (wenn er einen Rang hat), sonst das günstigste vollständige, rechtzeitige Angebot */
export function vorschlagBieter(zeilen: PruefZeile[], v: Vergabe): number | null {
  if (v.vorschlag && zeilen.some((z) => z.id === v.vorschlag!.bieterId && z.rang)) return v.vorschlag.bieterId;
  const kandidaten = zeilen.filter((z) => z.rang && !z.rang.unvollstaendig).sort((a, b) => a.rang!.rang - b.rang!.rang);
  return kandidaten[0]?.id ?? null;
}

/** Vorlage für die Begründung: Die App prüft nur rechnerisch – Eignung, technische und wirtschaftliche Prüfung sind zu ergänzen */
export function begruendungVorschlag(zeilen: PruefZeile[], id: number | null): string {
  const z = zeilen.find((x) => x.id === id);
  if (!z) return '';
  return [
    `Rechnerische Prüfung: Das Angebot von ${z.name} ist nach Prüfung ${z.rang?.rang === 1 ? 'das niedrigste' : `auf Rang ${z.rang?.rang ?? '…'}`} (${z.rang?.unvollstaendig ? 'unvollständig' : 'vollständig'}).`,
    'Eignung (Fachkunde, Leistungsfähigkeit, Zuverlässigkeit): …',
    'Technische und wirtschaftliche Prüfung, Angemessenheit der Preise: …',
    'Zuschlagskriterien: … (ist der Preis das einzige Kriterium, ist das niedrigste Angebot das wirtschaftlichste)',
    z.rang?.rang === 1 ? '' : 'Nicht berücksichtigte günstigere Angebote und Gründe: …',
    `Es wird empfohlen, den Auftrag an ${z.name} zu erteilen.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** LV mit vermerkter Vergabe (im eigenen Format mit Datum; .aslv speichert kein Auftragsdatum) */
export function mitAuftrag(l: Lv, bieterId: number, nurAslv: boolean): Lv {
  return { ...l, auftrag: { bieterId, ...(nurAslv ? (l.auftrag?.datum ? { datum: l.auftrag.datum } : {}) : { datum: l.auftrag?.datum ?? heuteIso() }) } };
}
