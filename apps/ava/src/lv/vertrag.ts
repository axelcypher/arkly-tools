/**
 * Auftrags-LV und Nachträge.
 *
 * Mit der Vergabe ist das LV festgeschrieben: Positionen des Auftrags und beauftragter Nachträge behalten Text, Menge,
 * Einheit, Art und den Preis des Auftragnehmers, der Nachlass des Auftragnehmers bleibt. Neue Leistungen kommen über
 * einen Nachtrag hinzu (Positionen mit der Nummer des Nachtrags, in einem eigenen Abschnitt am Ende des LV). Für eine
 * Korrektur lässt sich die Festschreibung für die Sitzung aufheben; die Vergabe zurückzunehmen hebt sie ebenfalls auf.
 *
 * Für Nachtragspositionen gilt der Kostenansatz als geprüfter Preis: Er steht dem Preis des Nachtragsangebots
 * (Preis des Auftragnehmers) gegenüber.
 */

import type { Abschnitt, Lv, LvElement, Nachtrag, Position } from './modell';
import { fuegeEin, neueId, ozVoll, positionen, zaehltInSumme } from './modell';
import { gesamtbetrag, rund2 } from './rechnen';
import type { Auftragssummen } from '../format/aslv';
import { auftragssummen } from '../format/aslv';

/** Ids der Positionen, die zum Vertrag gehören (Auftrag und beauftragte Nachträge) */
export function vertragsPositionen(lv: Lv): Set<string> {
  if (!lv.auftrag) return new Set();
  const beauftragt = new Set(lv.nachtraege.filter((n) => n.status === 'beauftragt').map((n) => n.nr));
  return new Set(
    positionen(lv)
      .filter(({ pos }) => !pos.nachtrag || beauftragt.has(pos.nachtrag))
      .map(({ pos }) => pos.id),
  );
}

const gleich = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Verletzt die Änderung von `alt` nach `neu` das festgeschriebene Auftrags-LV? Liefert den Grund oder null. Eine
 * Rücknahme der Vergabe (oder ein anderer Auftragnehmer) ist ein bewusster Schritt und keine Verletzung.
 */
export function vertragsAenderung(alt: Lv, neu: Lv): string | null {
  if (!alt.auftrag || !neu.auftrag || alt.auftrag.bieterId !== neu.auftrag.bieterId) return null;
  const id = String(alt.auftrag.bieterId);
  const vertrag = vertragsPositionen(alt);
  const neuePos = new Map(positionen(neu).map((p) => [p.pos.id, p]));
  for (const { pos, pfad } of positionen(alt)) {
    if (!vertrag.has(pos.id)) continue;
    const oz = ozVoll(pfad, pos);
    const neuP = neuePos.get(pos.id);
    if (!neuP) return `Position ${oz} gehört zum Auftrag und lässt sich nicht entfernen`;
    const n = neuP.pos;
    if (ozVoll(neuP.pfad, n) !== oz) return `Die Ordnungszahl der Position ${oz} gehört zum Auftrag`;
    // unverändert übernommen (gleiche Referenz): nichts zu vergleichen
    if (n === pos) continue;
    const felder: [string, unknown, unknown, string?][] = [
      ['Der Kurztext', pos.kurztext, n.kurztext],
      ['Der Langtext', pos.langtext, n.langtext],
      ['Die LV-Menge (Vordersatz)', pos.menge, n.menge, ' – abweichende Mengen werden im Aufmaß abgerechnet (§ 2 Abs. 3 VOB/B)'],
      ['Die Einheit', pos.einheit, n.einheit],
      ['Die Art', pos.positionsart, n.positionsart],
      ['Die Nachtragsnummer', pos.nachtrag, n.nachtrag],
      ['Der Preis des Auftragnehmers', pos.preise[id], n.preise[id]],
    ];
    const f = felder.find(([, a, b]) => !gleich(a, b));
    if (f) return `${f[0]} der Position ${oz} gehört zum Auftrag${f[3] ?? ''}`;
  }
  const altIds = new Set(positionen(alt).map((p) => p.pos.id));
  const zusatz = positionen(neu).find(({ pos }) => !altIds.has(pos.id) && !pos.nachtrag);
  if (zusatz) return 'Neue Leistungen kommen über einen Nachtrag hinzu';
  const nachlass = (l: Lv) => l.bieter.find((b) => b.id === alt.auftrag!.bieterId)?.nachlass;
  if (!gleich(nachlass(alt), nachlass(neu))) return 'Der Nachlass des Auftragnehmers gehört zum Auftrag';
  return null;
}

export const VERTRAG_HINWEIS = 'Das Auftrags-LV ist mit der Vergabe festgeschrieben. Neue oder geänderte Leistungen kommen über einen Nachtrag hinzu.';

/** Kurztext des Abschnitts eines Nachtrags */
export const nachtragAbschnittText = (n: Pick<Nachtrag, 'nr' | 'titel'>) => (n.titel && n.titel !== `Nachtrag ${n.nr}` ? `Nachtrag ${n.nr}: ${n.titel}` : `Nachtrag ${n.nr}`);
const istNachtragAbschnitt = (e: LvElement, nr: number): e is Abschnitt => e.art === 'abschnitt' && (e.kurztext === `Nachtrag ${nr}` || e.kurztext.startsWith(`Nachtrag ${nr}:`));

/**
 * Neue Position eines Nachtrags: in den Abschnitt des Nachtrags am Ende des LV (wird angelegt, wenn es ihn nicht gibt).
 * Liefert das geänderte LV und die Id der neuen Position.
 */
export function nachtragPositionNeu(lv: Lv, nachtrag: Pick<Nachtrag, 'nr' | 'titel'>): { lv: Lv; id: string } {
  const pos: Position = { id: neueId(), art: 'position', oz: '', kurztext: 'Neue Position', langtext: [], einheit: 'Stck', menge: null, positionsart: 'normal', nachtrag: nachtrag.nr, preise: {} };
  const naechste = (liste: LvElement[], art: 'abschnitt' | 'position', stellen: number, schritt: number) => {
    const max = Math.max(0, ...liste.filter((e) => e.art === art).map((e) => Number((e as Abschnitt | Position).oz) || 0));
    return String(Math.floor(max / schritt) * schritt + schritt).padStart(stellen, '0');
  };
  const { stellen, schritt } = lv.ozMaske.position;
  // ohne Abschnitte im LV: die Position ans Ende
  if (!lv.elemente.some((e) => e.art === 'abschnitt')) {
    const el = { ...pos, oz: naechste(lv.elemente, 'position', stellen, schritt) };
    return { lv: { ...lv, elemente: fuegeEin(lv.elemente, el, null) }, id: el.id };
  }
  let abschnitt = lv.elemente.find((e) => istNachtragAbschnitt(e, nachtrag.nr)) as Abschnitt | undefined;
  let elemente = lv.elemente;
  if (!abschnitt) {
    const ebene = lv.ozMaske.ebenen[0];
    abschnitt = {
      id: neueId(),
      art: 'abschnitt',
      oz: naechste(lv.elemente, 'abschnitt', ebene?.stellen ?? 2, ebene?.schritt ?? 1),
      kurztext: nachtragAbschnittText(nachtrag),
      langtext: [],
      kinder: [],
    };
    elemente = fuegeEin(elemente, abschnitt, null);
  }
  const el = { ...pos, oz: naechste(abschnitt.kinder, 'position', stellen, schritt) };
  return { lv: { ...lv, elemente: fuegeEin(elemente, el, abschnitt.id) }, id: el.id };
}

export interface NachtragPruefZeile {
  pos: Position;
  oz: string;
  /** Preis des Nachtragsangebots (Auftragnehmer) */
  epAngebot: number | null;
  gbAngebot: number | null;
  /** geprüfter Preis (Kostenansatz der Nachtragsposition) */
  epGeprueft: number | null;
  gbGeprueft: number | null;
}

export interface NachtragPruefung {
  zeilen: NachtragPruefZeile[];
  /** Summen netto (zählende Positionen) */
  angebot: number;
  geprueft: number;
  /** Positionen ohne geprüften Preis */
  ohnePruefung: number;
}

/** Nachtragsangebot gegen die geprüften Preise (Kostenansatz der Nachtragspositionen) */
export function nachtragPruefung(lv: Lv, nr: number): NachtragPruefung {
  const auftrag = lv.auftrag?.bieterId;
  const zeilen = positionen(lv)
    .filter(({ pos }) => pos.nachtrag === nr)
    .map(({ pos, pfad }) => ({
      pos,
      oz: ozVoll(pfad, pos),
      epAngebot: auftrag !== undefined ? (pos.preise[String(auftrag)]?.ep ?? null) : null,
      gbAngebot: auftrag !== undefined ? gesamtbetrag(pos, auftrag) : null,
      epGeprueft: pos.preise['0']?.ep ?? null,
      gbGeprueft: gesamtbetrag(pos, 0),
    }));
  const zaehlend = zeilen.filter((z) => zaehltInSumme(z.pos.positionsart));
  return {
    zeilen,
    angebot: rund2(zaehlend.reduce((s, z) => s + (z.gbAngebot ?? 0), 0)),
    geprueft: rund2(zaehlend.reduce((s, z) => s + (z.gbGeprueft ?? 0), 0)),
    ohnePruefung: zaehlend.filter((z) => z.epGeprueft === null && z.pos.preise['0']?.pauschal == null).length,
  };
}

/* ---------- Nachträge einer .aslv in der Projektdatei ---------- */

/** Nachträge je LV-Datei in der Projektdatei (`ava.nachtraege`) – die .aslv kann sie nicht halten */
export interface NachtraegeEintrag {
  gewerk: string;
  lv: string;
  nachtraege: Nachtrag[];
  /**
   * Speichern begonnen, die LV-Datei noch nicht geschrieben: `vorher` sind die Nachträge, die in ihrem Gesamtauftrag
   * stecken, `datei` ist das Kennzeichen des Inhalts, der geschrieben werden sollte, `summen` die Auftragssummen der Datei
   * davor und danach (fehlt in Vermerken älterer Versionen). Nach dem Schreiben entfällt der Vermerk.
   */
  schwebend?: { vorher: Nachtrag[]; datei: string; summen?: { vorher: Auftragssummen; nachher: Auftragssummen } };
}

const istNachtrag = (x: unknown): x is Nachtrag => {
  const n = x as Nachtrag;
  return !!n && typeof n === 'object' && typeof n.nr === 'number' && Number.isFinite(n.nr) && typeof n.titel === 'string' && ['angeboten', 'beauftragt', 'abgelehnt'].includes(n.status);
};

export function nachtraegeVon(liste: unknown, gewerk: string, lv: string): Nachtrag[] {
  const e = (Array.isArray(liste) ? liste : []).find((x) => x && typeof x === 'object' && x.gewerk === gewerk && x.lv === lv) as Record<string, unknown> | undefined;
  return Array.isArray(e?.nachtraege) ? e.nachtraege.filter(istNachtrag) : [];
}

/** Eintrag eines LV, wie er in der Projektdatei steht */
export const nachtraegeEintrag = (liste: unknown, gewerk: string, lv: string) =>
  (Array.isArray(liste) ? liste : []).find((x) => x && typeof x === 'object' && x.gewerk === gewerk && x.lv === lv) as Partial<NachtraegeEintrag> | undefined;

/** Kennzeichen des Inhalts einer LV-Datei (Länge und FNV-1a) – erkennt nur, ob es derselbe Inhalt ist */
export function inhaltKennzeichen(daten: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const b of daten) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return `${daten.length}-${h.toString(16)}`;
}

/** steht am Eintrag noch ein Vermerk über ein begonnenes Speichern? */
export const nachtraegeSchwebend = (liste: unknown, gewerk: string, lv: string): boolean => nachtraegeEintrag(liste, gewerk, lv)?.schwebend !== undefined;

/** Anteil der Nachträge am Gesamtauftrag – bleibt gleich, wenn ein anderes Programm nur den Hauptauftrag ändert */
const nachtragsAnteil = (x: Partial<Auftragssummen> | null | undefined) => rund2((x?.gesamt ?? 0) - (x?.haupt ?? 0));

/**
 * Stecken die Nachträge eines Vermerks schon in der LV-Datei? Ja, wenn sie den geschriebenen Inhalt trägt – oder, wenn ein
 * anderes Programm sie danach noch einmal gespeichert hat, die Auftragssummen von danach.
 */
function vermerkErledigt(s: NonNullable<NachtraegeEintrag['schwebend']>, daten: Uint8Array): boolean {
  if (s.datei === inhaltKennzeichen(daten)) return true;
  if (!s.summen) return false;
  const nachher = nachtragsAnteil(s.summen.nachher);
  if (nachher === nachtragsAnteil(s.summen.vorher)) return false;
  try {
    return nachtragsAnteil(auftragssummen(daten)) === nachher;
  } catch {
    return false;
  }
}

/** Vermerk, dessen Nachträge in der LV-Datei `daten` noch fehlen – sonst undefined */
export function nachtraegeAusstehend(liste: unknown, gewerk: string, lv: string, daten: Uint8Array): NachtraegeEintrag['schwebend'] {
  const s = nachtraegeEintrag(liste, gewerk, lv)?.schwebend;
  return s && typeof s === 'object' && Array.isArray(s.vorher) && !vermerkErledigt(s, daten) ? s : undefined;
}

/**
 * Nachträge, die im Gesamtauftrag der LV-Datei `daten` schon stecken: die der Projektdatei – außer das letzte Speichern
 * kam nur bis zur Projektdatei. Dann gilt für die LV-Datei noch der Stand davor.
 */
export function nachtraegeInDatei(liste: unknown, gewerk: string, lv: string, daten: Uint8Array): Nachtrag[] {
  const s = nachtraegeAusstehend(liste, gewerk, lv, daten);
  return s ? s.vorher.filter(istNachtrag) : nachtraegeVon(liste, gewerk, lv);
}

/**
 * Nachträge eines LV in die Liste schreiben (leer und ohne Vermerk = Eintrag entfernen); andere Einträge bleiben
 * unverändert. `schwebend`: Die LV-Datei wird erst danach geschrieben.
 */
export function nachtraegeSetzen(liste: unknown, gewerk: string, lv: string, nachtraege: Nachtrag[], schwebend?: NachtraegeEintrag['schwebend']): unknown[] {
  const alle: unknown[] = Array.isArray(liste) ? liste : [];
  const i = alle.findIndex((x) => !!x && typeof x === 'object' && (x as NachtraegeEintrag).gewerk === gewerk && (x as NachtraegeEintrag).lv === lv);
  const { schwebend: _s, ...alt } = (i >= 0 ? alle[i] : {}) as Partial<NachtraegeEintrag>;
  const neu = { ...alt, gewerk, lv, nachtraege, ...(schwebend ? { schwebend } : {}) };
  if (!nachtraege.length && !schwebend) return alle.filter((_, j) => j !== i);
  return i >= 0 ? alle.map((x, j) => (j === i ? neu : x)) : [...alle, neu];
}

/** Vermerk eines abgeschlossenen Speicherns entfernen – nur den eigenen (`datei`); Nachträge und andere Vermerke bleiben, wie sie sind */
export function nachtraegeVermerkEntfernen(liste: unknown, gewerk: string, lv: string, datei: string): unknown[] {
  const e = nachtraegeEintrag(liste, gewerk, lv);
  if (e?.schwebend?.datei !== datei) return Array.isArray(liste) ? liste : [];
  return nachtraegeSetzen(liste, gewerk, lv, nachtraegeVon(liste, gewerk, lv));
}

/* ---------- Nachträge auf zwei Rechnern ---------- */

/** Inhalt zum Vergleichen: ohne Rücksicht auf die Reihenfolge der Angaben, leere Angaben zählen nicht */
const inhaltVon = (liste: Nachtrag[]) =>
  JSON.stringify(
    liste.map((n) =>
      Object.entries(n)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  );
export const gleicheNachtraege = (a: Nachtrag[], b: Nachtrag[]): boolean => a === b || inhaltVon(a) === inhaltVon(b);

export interface NachtragAbgleich {
  /** eigene und fremde Änderungen zusammengeführt; bei strittigen Nummern der eigene Stand */
  ergebnis: Nachtrag[];
  /** dasselbe mit dem Stand der Projektdatei bei strittigen Nummern */
  fremd: Nachtrag[];
  /** Grundlage für den nächsten Abgleich: der frische Stand, strittige Nummern behalten die alte */
  basis: Nachtrag[];
  /** Nummern, die beide Seiten verschieden geändert haben */
  konflikte: number[];
}

/**
 * Nachträge je Nummer mit dem Stand der Projektdatei abgleichen (ein Kollege kann sie dort geändert haben, ohne dass sich
 * die LV-Datei ändert): Nur hier geändert gilt `eigen`, nur dort geändert gilt `frisch`. `basis` ist der Stand der
 * Projektdatei, auf dem `eigen` aufbaut. Ein Nachtrag gilt als Ganzes: Betrag und Status gehören zusammen – ein Betrag vom
 * einen und eine Beauftragung vom anderen Rechner ergeben keinen gültigen Nachtrag.
 */
export function nachtraegeAbgleichen(basis: Nachtrag[], eigen: Nachtrag[], frisch: Nachtrag[]): NachtragAbgleich {
  const konflikte: number[] = [];
  const aus = { ergebnis: [] as Nachtrag[], fremd: [] as Nachtrag[], basis: [] as Nachtrag[] };
  for (const nr of new Set([...frisch, ...eigen, ...basis].map((n) => n.nr))) {
    const [b, e, f] = [basis, eigen, frisch].map((l) => l.filter((n) => n.nr === nr));
    const strittig = !gleicheNachtraege(b, e) && !gleicheNachtraege(e, f) && !gleicheNachtraege(b, f);
    if (strittig) konflikte.push(nr);
    const nurEigen = !strittig && gleicheNachtraege(b, f);
    aus.ergebnis.push(...(strittig || nurEigen ? e : f));
    aus.fremd.push(...(nurEigen ? e : f));
    aus.basis.push(...(strittig ? b : f));
  }
  // inhaltlich unverändert: dieselbe Liste, damit das LV nicht als geändert gilt
  if (gleicheNachtraege(aus.ergebnis, eigen)) aus.ergebnis = eigen;
  return { ...aus, konflikte };
}

/** Dieselben Nachträge wurden auf einem anderen Rechner anders geändert – nichts gespeichert */
export class NachtragKonflikt extends Error {
  constructor(nummern: number[]) {
    const wer = nummern.length === 1 ? `Nachtrag ${nummern[0]} wurde` : `Die Nachträge ${nummern.join(', ')} wurden`;
    super(
      `${wer} inzwischen auf einem anderen Rechner geändert. Gespeichert ist noch nichts. Das LV zeigt dafür jetzt den Stand des anderen Rechners; „Rückgängig“ holt die eigenen Angaben zurück. Bitte prüfen und erneut speichern.`,
    );
    this.name = 'NachtragKonflikt';
  }
}
