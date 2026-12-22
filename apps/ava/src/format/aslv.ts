/**
 * LV-Dateien des Originalprogramms (.aslv): zlib-komprimiertes XML (UTF-8 mit BOM, CRLF), Wurzel
 * `<AVAPLANStudio T="LV">`. Fast alle Angaben stehen als `<Parameter Name="…" Value="…"/>` in ParameterListen.
 *
 * Gelesen wird das LV-Modell der App (Kopf, OZ-Maske, Bieter, Gliederung, Preise, Auftrag). Geschrieben wird,
 * indem die Datei frisch gelesen und nur das geändert wird, was im Modell anders ist – Parameter, Texte,
 * Summen, neue und entfernte Elemente. Alles, was die App nicht kennt (Abrechnung, Druckeinstellungen,
 * Mengenermittlung …), bleibt Byte für Byte erhalten; eine unveränderte Datei wird unverändert zurückgegeben.
 *
 * Bedeutung der Parameter (aus echten Dateien abgeleitet): OZ, EH (Einheit), ME (Menge), EP (Einheitspreis),
 * GB (Gesamtbetrag), GBoA (Gesamtbetrag ohne Auf-/Abschlag), AUF (Auf-/Abschlag in %, −2 = 2 % Nachlass),
 * GBMwSt, GBBrutto, KostGr (Kostengruppe DIN 276), EV=1 (Bedarfsposition), CONo (Nachtragsnummer),
 * Text1 (Kurztext, RTF), Text2 (Langtext, RTF), LVOrderBidderID (beauftragter Bieter, −1 = keiner).
 */

import { unzlibSync, zlibSync } from 'fflate';
import type { Abschnitt, Bieter, Einbehalt, Hinweis, Lv, LvElement, LvKopf, Nachtrag, OzMaske, Position, Preis } from '../lv/modell';
import { durchlaufen, neueId, positionen, STANDARD_OZ_MASKE } from '../lv/modell';
import type { Summen } from '../lv/rechnen';
import { brutto, rund2, summen } from '../lv/rechnen';
import type { Formattext } from './rtf';
import { absatzText, alsText, ersteZeile, gleicherText, istRtf, kurztextRtf, rtfLesen, rtfNichtGefuehrt, rtfSchreiben } from './rtf';
import type { XDokument, XElement } from './xmlDom';
import { attr, attrSetzen, elemente, erstes, kinderSetzen, kopie, neuesElement, tiefeVon, xmlParsen, xmlSchreiben } from './xmlDom';
import { xmlSauber } from './xmlText';

export const ASLV_ENDUNG = 'aslv';

/** Kennung des Gesamtauftrags (alle Nachträge) in den Order-Listen */
const ORDER_GESAMT = '2147483647';

export class AslvFehler extends Error {}

/**
 * Angaben des LV-Modells, die eine LV-Datei (.aslv) nicht aufnimmt: Für sie ist im Format der Datei kein
 * bekanntes Feld vorhanden. Sie gehen beim Speichern als .aslv verloren; die Oberfläche sperrt bzw. kennzeichnet
 * die Felder (nur im eigenen Format .oalv speicherbar). Schlüssel → Bezeichnung für Hinweise.
 */
export const ASLV_NICHT_GESPEICHERT = {
  auftragDatum: 'Auftragsdatum',
  auftragBemerkung: 'Bemerkung zum Auftrag',
  bieterStatus: 'Bieter gewertet/ausgeschlossen',
  bieterAngebotsdatum: 'Angebotsdatum',
  bieterAnschrift: 'Anschrift des Bieters',
  bieterSkonto: 'Skonto',
  bieterBemerkung: 'Bemerkung zum Bieter',
  bieterKontakt: 'Kontakt des Bieters',
  preisanteile: 'Preisanteile',
  positionsart: 'Grund-, Wahl- und Zulagepositionen',
  bezug: 'Bezug von Wahl- und Zulagepositionen',
  pauschal: 'Pauschalpreise',
  preisBemerkung: 'Bemerkung zu Preisen',
  epAnteile: 'Aufteilung der Einheitspreise',
  kurztextZeilen: 'weitere Zeilen geleerter Kurztexte',
  textInhalt: 'Bilder, Tabellen, Hoch-/Tiefstellung und Durchstreichungen in bearbeiteten Texten',
} as const;

export type AslvNichtGespeichert = keyof typeof ASLV_NICHT_GESPEICHERT;

/**
 * Welche der nicht speicherbaren Angaben (siehe ASLV_NICHT_GESPEICHERT) hat sich gegenüber dem Stand der Datei
 * geändert? Leere Liste = Speichern als .aslv verliert nichts. `bytes`: Inhalt der Datei – damit werden auch Texte
 * erkannt, deren Bilder, Tabellen oder Hochstellung beim Bearbeiten entfielen.
 */
export function aslvVerluste(datei: Lv, lv: Lv, bytes?: Uint8Array): AslvNichtGespeichert[] {
  const out = new Set<AslvNichtGespeichert>();
  const j = (x: unknown) => JSON.stringify(x ?? null);
  // Nachträge stehen in der Projektdatei (store: lvSpeichern)
  if ((datei.auftrag?.datum ?? '') !== (lv.auftrag?.datum ?? '')) out.add('auftragDatum');
  if ((datei.auftrag?.bemerkung ?? '') !== (lv.auftrag?.bemerkung ?? '')) out.add('auftragBemerkung');
  if (j(datei.preisanteile) !== j(lv.preisanteile)) out.add('preisanteile');
  for (const b of lv.bieter) {
    const a = datei.bieter.find((x) => x.id === b.id);
    if (!!a?.ausgeschlossen !== !!b.ausgeschlossen) out.add('bieterStatus');
    if ((a?.angebotsdatum ?? '') !== (b.angebotsdatum ?? '')) out.add('bieterAngebotsdatum');
    if ((a?.anschrift ?? '') !== (b.anschrift ?? '')) out.add('bieterAnschrift');
    if ((a?.skonto ?? null) !== (b.skonto ?? null) || (a?.skontoTage ?? null) !== (b.skontoTage ?? null)) out.add('bieterSkonto');
    if ((a?.bemerkung ?? '') !== (b.bemerkung ?? '')) out.add('bieterBemerkung');
    if (j(a?.kontakt) !== j(b.kontakt)) out.add('bieterKontakt');
  }
  // Was an Positionen und Preisen hängt, liest die Datei nie: steht es im LV, ginge es verloren
  for (const { pos } of positionen(lv)) {
    if (pos.positionsart !== 'normal' && pos.positionsart !== 'bedarf') out.add('positionsart');
    if (pos.bezug) out.add('bezug');
    for (const p of Object.values(pos.preise)) {
      if (p.pauschal != null) out.add('pauschal');
      if (p.bemerkung) out.add('preisBemerkung');
      if (p.anteile?.some((a) => a !== null && a !== undefined)) out.add('epAnteile');
    }
  }
  // Beim Schreiben eines bearbeiteten Texts entsteht sein RTF neu – was der Editor nicht führt, fiele dabei weg
  if (bytes) for (const v of textVerlust(bytes, datei, lv)) out.add(v);
  return [...out];
}

/** Was fällt weg, weil ein Kurz- oder Langtext bearbeitet wurde: Inhalte, die der Editor nicht führt, weitere Zeilen eines geleerten Kurztexts */
function textVerlust(bytes: Uint8Array, datei: Lv, lv: Lv): AslvNichtGespeichert[] {
  // über die Kennung in der Datei zuordnen – die des Modells vergibt jedes Öffnen neu, ein wiederhergestellter Zwischenstand
  // trägt noch die alten
  const nachModell = new Map([...durchlaufen(datei.elemente)].map(({ el }) => [el.id, el]));
  const nachDatei = new Map([...durchlaufen(datei.elemente)].filter(({ el }) => el.xmlId !== undefined).map(({ el }) => [`${el.xmlId}|${el.xmlNr ?? 0}`, el]));
  const bearbeitet = [...durchlaufen(lv.elemente)].flatMap(({ el }) => {
    if (el.xmlId === undefined) return [];
    const a = nachDatei.get(`${el.xmlId}|${el.xmlNr ?? 0}`) ?? nachModell.get(el.id);
    if (!a || a === el) return [];
    return [{ el, kurz: a.kurztext.trim() !== el.kurztext.trim(), lang: !gleicherText(a.langtext, el.langtext) }].filter((x) => x.kurz || x.lang);
  });
  if (!bearbeitet.length) return [];
  const nachId = nachKennung(erstes(aslvDokument(bytes).wurzel, 'LV')!);
  const aus = new Set<AslvNichtGespeichert>();
  for (const { el, kurz, lang } of bearbeitet) {
    const x = nachId.get(el.xmlId!)?.[el.xmlNr ?? 0];
    if ((kurz && rtfNichtGefuehrt(param(x, 'Text1'))) || (lang && rtfNichtGefuehrt(param(x, 'Text2')))) aus.add('textInhalt');
    if (kurz && !el.kurztext.trim() && textZeilen(param(x, 'Text1')) > 1) aus.add('kurztextZeilen');
  }
  return [...aus];
}

/** Zahl der beschriebenen Zeilen eines RTF-Texts */
const textZeilen = (rtf: string | undefined) =>
  istRtf(rtf)
    ? alsText(rtfLesen(rtf!))
        .split('\n')
        .filter((z) => z.trim()).length
    : 0;

/* ---------- Datei ---------- */

export function aslvEntpacken(bytes: Uint8Array): string {
  let roh: Uint8Array;
  try {
    roh = unzlibSync(bytes);
  } catch {
    throw new AslvFehler('Keine LV-Datei (.aslv): Der Inhalt lässt sich nicht entpacken.');
  }
  // BOM behalten, damit die Datei unverändert zurückgeschrieben werden kann
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(roh);
}

export function aslvPacken(xml: string): Uint8Array {
  return zlibSync(new TextEncoder().encode(xml), { level: 6 });
}

export function aslvDokument(bytes: Uint8Array): XDokument {
  const xml = aslvEntpacken(bytes);
  const d = xmlParsen(xml);
  if (d.wurzel.name !== 'AVAPLANStudio' || !erstes(d.wurzel, 'LV')) throw new AslvFehler('Keine LV-Datei (.aslv): Das Leistungsverzeichnis fehlt.');
  return d;
}

/* ---------- Parameter ---------- */

const paramListe = (el: XElement | undefined) => erstes(el, 'ParameterList');

export function param(el: XElement | undefined, name: string): string | undefined {
  for (const p of elemente(paramListe(el), 'Parameter')) if (attr(p, 'Name') === name) return attr(p, 'Value');
  return undefined;
}

export function params(el: XElement | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of elemente(paramListe(el), 'Parameter')) m.set(attr(p, 'Name') ?? '', attr(p, 'Value') ?? '');
  return m;
}

const zahl = (s: string | undefined): number | null => {
  if (s === undefined || s.trim() === '') return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/* ---------- Datum ---------- */

/** „2025-04-10T00:00:01“ oder „01.12.2025 00:00:01“ → „2025-04-10“ */
export function datumLesen(s: string | undefined): string | undefined {
  if (!s) return undefined;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

/** mit Uhrzeit, wenn sie nicht die Platzhalterzeit 00:00:01 ist: „2025-04-28T12:00“ */
function zeitpunktLesen(s: string | undefined): string | undefined {
  const d = datumLesen(s);
  if (!d || !s) return d;
  const t = /[T ](\d{2}):(\d{2})/.exec(s);
  return t && !(t[1] === '00' && t[2] === '00') ? `${d}T${t[1]}:${t[2]}` : d;
}

/** Datum im Format des bisherigen Werts schreiben (ISO bzw. deutsch, Zeit 00:00:01 wie im Original) */
function datumSchreiben(iso: string, vorher: string | undefined): string {
  const [d, zeit] = iso.split('T');
  const [j, mo, t] = d.split('-');
  const uhr = zeit ? `${zeit}:00` : '00:00:01';
  if (vorher && /^\d{1,2}\.\d{1,2}\.\d{4}/.test(vorher)) return `${t}.${mo}.${j} ${uhr}`;
  return `${j}-${mo}-${t}T${uhr}`;
}

export function jetztText(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}

/* ---------- Lesen ---------- */

const text1 = (el: XElement) => {
  const t = param(el, 'Text1') ?? '';
  return istRtf(t) ? ersteZeile(rtfLesen(t)) : t.trim();
};
const text2 = (el: XElement): Formattext => rtfLesen(param(el, 'Text2') ?? '');

function kopfLesen(lv: XElement): LvKopf {
  const p = params(lv);
  const rtfOderText = (s: string | undefined) => (s === undefined ? undefined : istRtf(s) ? alsText(rtfLesen(s)) : s);
  const mwst = zahl(p.get('LVMwSt'));
  return {
    bezeichnung: p.get('Text1') && istRtf(p.get('Text1')) ? ersteZeile(rtfLesen(p.get('Text1')!)) : (p.get('Text1') ?? '').trim(),
    nummer: p.get('LVNr') || undefined,
    datum: datumLesen(p.get('LVDate')),
    eroeffnung: zeitpunktLesen(p.get('LVDateOffen')),
    bindefrist: datumLesen(p.get('LVDateFrist')),
    ausfuehrungVon: datumLesen(p.get('LVDateBegin')),
    ausfuehrungBis: datumLesen(p.get('LVDateEnde')),
    vergabeart: p.get('LVVergabeArt') || undefined,
    projekt: rtfOderText(p.get('LVPrBez'))?.trim() || undefined,
    projektName: p.get('LVPrName')?.trim() || undefined,
    auftraggeber: rtfOderText(p.get('LVAGAdr'))?.trim() || undefined,
    ersteller: rtfOderText(p.get('LVErsteller'))?.trim() || undefined,
    abgabeort: rtfOderText(p.get('LVAdrOffen'))?.trim() || undefined,
    waehrung: p.get('LVWaehrung') || 'EUR',
    mwst: mwst ?? 19,
    kostengliederung: p.get('KGRTyp') || undefined,
  };
}

function ozMaskeLesen(lv: XElement): OzMaske {
  const m = erstes(lv, 'OZMask');
  if (!m) return structuredClone(STANDARD_OZ_MASKE);
  const ebene = (n: string) => {
    const e = erstes(m, n);
    return { name: attr(e, 'Name') ?? '', stellen: Number(attr(e, 'Count') ?? 2), schritt: Number(attr(e, 'Step') ?? 1), aktiv: attr(e, 'Enabled') === 'true' };
  };
  const p = ebene('OZP');
  return { ebenen: ['OZ1', 'OZ2', 'OZ3', 'OZ4'].map(ebene), position: { stellen: p.stellen || 4, schritt: p.schritt || 10 } };
}

function bieterLesen(lv: XElement): Bieter[] {
  const out: Bieter[] = [];
  for (const b of elemente(erstes(lv, 'BieterList'), 'Bieter')) {
    const id = Number(attr(b, 'BieterID'));
    const p = params(b);
    const adresse = params(erstes(erstes(b, 'CTR'), 'Address'));
    const anschrift = ['Name2', 'Name3', 'Street', 'Strasse', 'ZipCity', 'Ort']
      .map((k) => adresse.get(k))
      .filter(Boolean)
      .join('\n');
    const auf = zahl(p.get('AUF'));
    out.push({
      id,
      name: p.get('Name') ?? adresse.get('Name1') ?? (id === 0 ? 'Kostenansatz' : `Bieter ${id}`),
      ...(anschrift ? { anschrift } : {}),
      ...(auf !== null && auf !== 0 ? { nachlass: auf } : {}),
    });
  }
  if (!out.some((b) => b.id === 0)) out.unshift({ id: 0, name: 'Kostenansatz LV' });
  return out.sort((a, b) => a.id - b.id);
}

function preiseLesen(el: XElement, lvMenge: number | null): Record<string, Preis> {
  const out: Record<string, Preis> = {};
  for (const b of elemente(erstes(el, 'BieterList'), 'Bieter')) {
    const p = params(b);
    const ep = zahl(p.get('EP'));
    if (ep === null && !p.has('GB')) continue;
    const menge = zahl(p.get('ME'));
    out[attr(b, 'BieterID') ?? '0'] = { ep, ...(menge !== null && menge !== lvMenge ? { menge } : {}) };
  }
  return out;
}

const ELEMENT_TAGS = ['Folder', 'Point', 'Hint', 'PreHint'];

/**
 * Elemente des LV je Kennung in der Reihenfolge der Datei. Meist ist es eines; trägt eine Datei dieselbe Kennung
 * mehrfach, unterscheidet die Stelle in dieser Liste die Elemente (`xmlNr` im Modell).
 */
function nachKennung(lvEl: XElement): Map<number, XElement[]> {
  const m = new Map<number, XElement[]>();
  const sammle = (el: XElement) => {
    for (const k of elemente(el)) {
      const id = ELEMENT_TAGS.includes(k.name) ? zahl(attr(k, 'ID')) : null;
      if (id !== null) m.set(id, [...(m.get(id) ?? []), k]);
      sammle(k);
    }
  };
  sammle(lvEl);
  return m;
}

/** beim Lesen: Elemente je Kennung, und welches Modell-Element zu welchem Element der Datei gehört */
interface Zuordnung {
  nachId: Map<number, XElement[]>;
  modell: Map<XElement, LvElement>;
}

function elementLesen(el: XElement, zu: Zuordnung): LvElement | null {
  const gelesen = elementAus(el, zu);
  if (gelesen) zu.modell.set(el, gelesen);
  return gelesen;
}

function elementAus(el: XElement, zu: Zuordnung): LvElement | null {
  const xmlId = zahl(attr(el, 'ID')) ?? undefined;
  const xmlNr = xmlId === undefined ? 0 : (zu.nachId.get(xmlId)?.indexOf(el) ?? 0);
  const nachtrag = zahl(param(el, 'CONo')) ?? 0;
  const basis = { id: neueId(), xmlId, ...(xmlNr > 0 ? { xmlNr } : {}), kurztext: text1(el), langtext: text2(el), ...(nachtrag ? { nachtrag } : {}) };
  switch (el.name) {
    case 'Folder':
      return { ...basis, art: 'abschnitt', oz: param(el, 'OZ') ?? '', kinder: elemente(erstes(el, 'ItemList')).map((k) => elementLesen(k, zu)).filter((x): x is LvElement => !!x) } satisfies Abschnitt;
    case 'Point': {
      // Die LV-Menge steht meist beim Kostenansatz (Bieter 0), seltener an der Position selbst
      const menge = zahl(param(el, 'ME')) ?? zahl(param(bieterIn(el, 0), 'ME'));
      const kg = param(el, 'KostGr');
      const einheit = param(el, 'EH') ?? '';
      return {
        ...basis,
        art: 'position',
        oz: param(el, 'OZ') ?? '',
        einheit,
        menge,
        positionsart: param(el, 'EV') === '1' ? 'bedarf' : 'normal',
        ...(kg ? { kostengruppe: kg } : {}),
        preise: preiseLesen(el, menge),
        ...(/^(h|std\.?|stunden?)$/i.test(einheit.trim()) ? { stundenlohn: true } : {}),
      } satisfies Position;
    }
    case 'Hint':
      return { ...basis, art: 'hinweis' } satisfies Hinweis;
    case 'PreHint':
      return { ...basis, art: 'hinweis', vorbemerkung: true } satisfies Hinweis;
  }
  return null;
}

function einbehalteLesen(lv: XElement): Einbehalt[] {
  return elemente(erstes(erstes(lv, 'Contract'), 'HoldList'), 'Hold').map((h) => {
    const p = params(h);
    const typ = p.get('HoldType');
    const prozent = zahl(p.get('HoldPercent') ?? p.get('Percent'));
    return {
      text: p.get('Text1') ?? '',
      art: typ === 'htCO' ? 'vertragserfuellung' : typ === 'htWY' ? 'gewaehrleistung' : 'sonstig',
      brutto: p.get('HoldBrutto') !== 'False',
      ...(prozent !== null ? { prozent } : {}),
    } satisfies Einbehalt;
  });
}

export interface AslvGelesen {
  lv: Lv;
  /** Summen, wie sie in der Datei stehen (Bieter-ID → netto nach Nachlass) – zum Abgleich */
  dateiSummen: Map<number, number>;
  /** Version des Programms, das die Datei zuletzt geschrieben hat */
  programmVersion?: string;
}

export function aslvLesen(bytes: Uint8Array): AslvGelesen {
  const d = aslvDokument(bytes);
  return dokumentLesen(d, { nachId: nachKennung(erstes(d.wurzel, 'LV')!), modell: new Map() });
}

function dokumentLesen(d: XDokument, zu: Zuordnung): AslvGelesen {
  const lv = erstes(d.wurzel, 'LV')!;
  const auftragBieter = zahl(param(lv, 'LVOrderBidderID'));
  const dateiSummen = new Map<number, number>();
  for (const b of elemente(erstes(lv, 'BieterList'), 'Bieter')) {
    const gb = zahl(param(b, 'GB'));
    if (gb !== null) dateiSummen.set(Number(attr(b, 'BieterID')), gb);
  }
  const preisanteile = elemente(erstes(lv, 'Preisanteile'))
    .filter((e) => /^PA\d$/.test(e.name))
    .map((e) => e.kinder.map((k) => (k.typ === 'text' ? k.roh : '')).join('').trim())
    .filter(Boolean);
  const order0 = elemente(erstes(erstes(lv, 'Ordering'), 'OrderList'), 'Order').find((o) => attr(o, 'OrderID') === '0');
  const auftragSumme = zahl(param(order0, 'GB'));
  return {
    lv: {
      kopf: kopfLesen(lv),
      ozMaske: ozMaskeLesen(lv),
      preisanteile: preisanteile.length ? preisanteile : ['Löhne', 'Stoffe', 'Geräte', 'Sonstige'],
      bieter: bieterLesen(lv),
      elemente: elemente(erstes(lv, 'ItemList')).map((k) => elementLesen(k, zu)).filter((x): x is LvElement => !!x),
      einbehalte: einbehalteLesen(lv),
      auftrag: auftragBieter !== null && auftragBieter >= 0 ? { bieterId: auftragBieter, ...(auftragSumme !== null ? { summeNetto: auftragSumme } : {}) } : null,
      nachtraege: [],
    },
    dateiSummen,
    programmVersion: attr(lv, 'APS-Version'),
  };
}

/** Beträge des Hauptauftrags und des Gesamtauftrags mit allen Nachträgen (netto), wie sie in der Datei stehen */
export interface Auftragssummen {
  haupt: number | null;
  gesamt: number | null;
}

export function auftragssummen(bytes: Uint8Array): Auftragssummen {
  const orders = elemente(erstes(erstes(erstes(aslvDokument(bytes).wurzel, 'LV'), 'Ordering'), 'OrderList'), 'Order');
  const betrag = (id: string) =>
    zahl(
      param(
        orders.find((o) => attr(o, 'OrderID') === id),
        'GB',
      ),
    );
  return { haupt: betrag('0'), gesamt: betrag(ORDER_GESAMT) };
}

/**
 * Lesen sich zwei Fassungen einer LV-Datei gleich? Dann hat sich nur geändert, was die App nicht führt (etwa der
 * Gesamtauftrag, weil ein Kollege einen Nachtrag beauftragt hat) – ein geändertes LV lässt sich auf beide schreiben.
 */
export function gleicherLvInhalt(a: Uint8Array, b: Uint8Array): boolean {
  // die Kennungen der Elemente (Text) vergibt jedes Lesen neu, die der Bieter (Zahl) stehen in der Datei
  const inhalt = (x: Uint8Array) => JSON.stringify(aslvLesen(x).lv, (k, v: unknown) => (k === 'id' && typeof v === 'string' ? undefined : v));
  return inhalt(a) === inhalt(b);
}

/* ---------- Schreiben ---------- */

interface Schreiber {
  d: XDokument;
  jetzt: string;
  naechsteId: number;
  /** Elemente nach Kennung, die es in der Datei schon gibt (mehrere bei doppelter Kennung) */
  nachId: Map<number, XElement[]>;
  /** schon einem Element des Modells zugeordnet (dieselbe Kennung noch einmal im Modell: neu anlegen) */
  vergeben: Set<XElement>;
  /** Tiefe eines Elements für die Einrückung */
  tiefe: (el: XElement) => number;
  /** das LV, wie es in der Datei steht (XML-Element → Element) – Summen werden nur geschrieben, wo sich etwas geändert hat */
  basis: Map<XElement, LvElement>;
  basisSummen: Summen | null;
  /** das LV der Datei; null beim Anlegen einer neuen Datei – dann wird alles geschrieben */
  basisLv: Lv | null;
}

/** Zahl so, wie das Originalprogramm sie schreibt: Punkt, ohne überflüssige Nullen */
export const zahlText = (n: number) => String(Number(n.toFixed(6)));

/** Parameter setzen (null = entfernen); ändert nur, was anders ist. true, wenn geändert wurde. */
function paramSetzen(s: Schreiber, el: XElement, name: string, neu: string | null): boolean {
  const wert = neu === null ? null : xmlSauber(neu);
  let liste = paramListe(el);
  const vorhanden = elemente(liste, 'Parameter').find((p) => attr(p, 'Name') === name);
  if (wert === null) {
    if (!vorhanden || !liste) return false;
    kinderSetzen(liste, elemente(liste).filter((e) => e !== vorhanden), s.tiefe(liste), s.d.zeilenende);
    return true;
  }
  if (vorhanden) return attrSetzen(vorhanden, 'Value', wert);
  if (!liste) {
    liste = neuesElement('ParameterList');
    kinderSetzen(el, [liste, ...elemente(el)], s.tiefe(el), s.d.zeilenende);
  }
  kinderSetzen(liste, [...elemente(liste), neuesElement('Parameter', [['Name', name], ['Value', wert]])], s.tiefe(liste), s.d.zeilenende);
  return true;
}

/** Zahlparameter: nur schreiben, wenn sich der Wert ändert (nicht bloß die Schreibweise) */
function zahlSetzen(s: Schreiber, el: XElement, name: string, n: number | null): boolean {
  const alt = zahl(param(el, name));
  if (n === null) return alt === null ? false : paramSetzen(s, el, name, null);
  if (alt !== null && Math.abs(alt - n) < 1e-9) return false;
  return paramSetzen(s, el, name, zahlText(n));
}

function textSetzen(s: Schreiber, el: XElement, name: string, t: string | undefined): boolean {
  const alt = param(el, name);
  const neu = t ?? '';
  if ((alt ?? '') === neu) return false;
  if (alt === undefined && !neu) return false;
  return paramSetzen(s, el, name, neu);
}

/** Text, der in der Datei als RTF stehen kann: nur ersetzen, wenn sich der lesbare Inhalt ändert */
function rtfTextSetzen(s: Schreiber, el: XElement, name: string, t: string | undefined): boolean {
  const alt = param(el, name);
  const neu = (t ?? '').trim();
  const altText = alt === undefined ? '' : istRtf(alt) ? alsText(rtfLesen(alt)).trim() : alt.trim();
  if (altText === neu) return false;
  return paramSetzen(s, el, name, istRtf(alt) || neu.includes('\n') ? rtfSchreiben(neu.split('\n').map((z) => ({ laeufe: z ? [{ text: z }] : [] })), alt) : neu);
}

/** erste beschriebene Zeile ersetzen, alles andere bleibt */
function ersteZeileErsetzen(text: Formattext, neu: string): Formattext {
  const i = text.findIndex((a) => absatzText(a).trim());
  const [, ...rest] = absatzText(text[i]).trimStart().split('\n');
  const zeile: Formattext = [neu.trim().replace(/\s*\n\s*/g, ' '), ...rest].map((z) => ({ laeufe: [{ text: z }] }));
  return [...text.slice(0, i), ...zeile, ...text.slice(i + 1)];
}

function kurztextSetzen(s: Schreiber, el: XElement, kurztext: string): boolean {
  const alt = param(el, 'Text1');
  const altText = alt === undefined ? '' : istRtf(alt) ? ersteZeile(rtfLesen(alt)) : alt.trim();
  if (altText === kurztext.trim()) return false;
  // Die App führt nur die erste Zeile: weitere Zeilen der Datei bleiben stehen. Geleert wird der ganze Text – sonst rückte
  // die zweite Zeile als Kurztext nach (`aslvVerluste` warnt davor)
  if (alt !== undefined && kurztext.trim() && textZeilen(alt) > 1) return paramSetzen(s, el, 'Text1', rtfSchreiben(ersteZeileErsetzen(rtfLesen(alt), kurztext), alt));
  return paramSetzen(s, el, 'Text1', istRtf(alt) || alt === undefined ? kurztextRtf(kurztext, alt) : kurztext);
}

function langtextSetzen(s: Schreiber, el: XElement, langtext: Formattext): boolean {
  const alt = param(el, 'Text2');
  if (gleicherText(rtfLesen(alt ?? ''), langtext)) return false;
  if (!langtext.length && alt === undefined) return false;
  return paramSetzen(s, el, 'Text2', rtfSchreiben(langtext, alt));
}

function geaendert(s: Schreiber, el: XElement) {
  attrSetzen(el, 'ChangeDate', s.jetzt);
}

/** zufällige Kennung im Stil des Originalprogramms („APNSBVTNVFOUTUCD“) */
function gaebId(): string {
  let s = 'AP';
  for (let i = 0; i < 14; i++) s += String.fromCharCode(65 + Math.floor(Math.random() * 26));
  return s;
}

function zeitAttr(s: Schreiber): [string, string][] {
  return [
    ['CreateDate', s.jetzt],
    ['ChangeDate', s.jetzt],
  ];
}

function orderElement(s: Schreiber, id: string): XElement {
  return neuesElement('Order', [...zeitAttr(s), ['OrderID', id], ['Mirrored', 'true']], [neuesElement('ParameterList')]);
}

/** neues Element in der Form des Originalprogramms (Aufbau aus echten Dateien) */
function neuesItem(s: Schreiber, el: LvElement): XElement {
  const id = String(s.naechsteId++);
  const basis: [string, string][] = [...zeitAttr(s), ['ID', id]];
  const billing = () => neuesElement('Billing', zeitAttr(s), [neuesElement('BillList')]);
  const pl = neuesElement('ParameterList');
  if (el.art === 'abschnitt') {
    return neuesElement('Folder', basis, [
      pl,
      neuesElement('BieterList'),
      neuesElement('ItemList'),
      neuesElement('Ordering', zeitAttr(s), [neuesElement('OrderList', [], [orderElement(s, '0'), orderElement(s, ORDER_GESAMT)])]),
      billing(),
    ]);
  }
  if (el.art === 'position') return neuesElement('Point', basis, [pl, neuesElement('BieterList'), neuesElement('ItemList'), billing(), orderElement(s, '0')]);
  if (el.vorbemerkung) return neuesElement('PreHint', basis, [pl, neuesElement('ItemList')]);
  return neuesElement('Hint', basis, [pl, neuesElement('ItemList'), neuesElement('BieterList')]);
}

/** Einrückung für ein frisch angelegtes Element und alles darin */
function einruecken(s: Schreiber, el: XElement, tiefe: number) {
  const kinder = elemente(el);
  if (!kinder.length || el.kinder.some((k) => k.typ === 'text')) return;
  el.kinder = [];
  el.kurz = true;
  kinderSetzen(el, kinder, tiefe, s.d.zeilenende);
  for (const k of kinder) einruecken(s, k, tiefe + 1);
}

const TAG: Record<string, string> = { abschnitt: 'Folder', position: 'Point', hinweis: 'Hint' };

/** XML-Element zum Modell-Element: vorhandenes (gleiche ID und Art) oder neues */
function xmlFuer(s: Schreiber, el: LvElement): XElement {
  const tag = el.art === 'hinweis' && el.vorbemerkung ? 'PreHint' : TAG[el.art];
  const vorhanden = el.xmlId !== undefined ? s.nachId.get(el.xmlId)?.[el.xmlNr ?? 0] : undefined;
  if (vorhanden && vorhanden.name === tag && !s.vergeben.has(vorhanden)) {
    s.vergeben.add(vorhanden);
    return vorhanden;
  }
  const neu = neuesItem(s, el);
  paramSetzenNeu(neu, 'ApsGAEBItemID', gaebId());
  paramSetzenNeu(neu, 'MELinked', '');
  if (el.art !== 'abschnitt') {
    paramSetzenNeu(neu, 'CONo', String(el.nachtrag ?? 0));
    paramSetzenNeu(neu, 'CreatedCONo', String(el.nachtrag ?? 0));
  }
  return neu;
}

/** Parameter in einem neuen (noch nicht eingerückten) Element */
function paramSetzenNeu(el: XElement, name: string, wert: string) {
  const pl = erstes(el, 'ParameterList')!;
  pl.kinder.push(neuesElement('Parameter', [['Name', name], ['Value', wert]]));
  pl.kurz = false;
}

function bieterIn(el: XElement, id: number): XElement | undefined {
  return elemente(erstes(el, 'BieterList'), 'Bieter').find((b) => attr(b, 'BieterID') === String(id));
}

function bieterAnlegen(s: Schreiber, el: XElement, id: number, mirrored: string): XElement {
  let liste = erstes(el, 'BieterList');
  if (!liste) {
    liste = neuesElement('BieterList');
    const pl = paramListe(el);
    const kinder = elemente(el);
    const i = pl ? kinder.indexOf(pl) + 1 : 0;
    kinder.splice(i, 0, liste);
    kinderSetzen(el, kinder, s.tiefe(el), s.d.zeilenende);
  }
  const b = neuesElement('Bieter', [...zeitAttr(s), ['BieterID', String(id)], ['Mirrored', mirrored]], [neuesElement('ParameterList')]);
  const alle = [...elemente(liste, 'Bieter'), b].sort((x, y) => Number(attr(x, 'BieterID')) - Number(attr(y, 'BieterID')));
  kinderSetzen(liste, alle, s.tiefe(liste), s.d.zeilenende);
  einruecken(s, b, s.tiefe(b));
  return b;
}

function positionSchreiben(s: Schreiber, x: XElement, pos: Position, bieterIds: number[]) {
  let a = false;
  a = textSetzen(s, x, 'OZ', pos.oz) || a;
  a = kurztextSetzen(s, x, pos.kurztext) || a;
  a = langtextSetzen(s, x, pos.langtext) || a;
  a = textSetzen(s, x, 'EH', pos.einheit) || a;
  // Menge: an der Position, wenn sie dort geführt wird, und beim Kostenansatz (Bieter 0) – dort steht sie meist
  const vorherPos = s.basis.get(x);
  const altPos = vorherPos?.art === 'position' ? vorherPos : undefined;
  const mengeNeu = !altPos || altPos.menge !== pos.menge;
  // weicht die Menge des Kostenansatzes von der LV-Menge ab, muss die LV-Menge an der Position stehen
  const eigeneMenge = pos.preise['0']?.menge != null && pos.preise['0'].menge !== pos.menge;
  if (mengeNeu || eigeneMenge) if (param(x, 'ME') !== undefined || eigeneMenge) a = zahlSetzen(s, x, 'ME', pos.menge) || a;
  const mengeK = pos.preise['0']?.menge ?? pos.menge;
  const mengeAlt = altPos ? (altPos.preise['0']?.menge ?? altPos.menge) : undefined;
  if (mengeAlt === undefined || mengeAlt !== mengeK) {
    let b0 = bieterIn(x, 0);
    if (!b0 && mengeK !== null) b0 = bieterAnlegen(s, x, 0, 'false');
    if (b0 && zahlSetzen(s, b0, 'ME', mengeK)) {
      geaendert(s, b0);
      a = true;
    }
  }
  if (altPos && (altPos.nachtrag ?? 0) !== (pos.nachtrag ?? 0)) a = zahlSetzen(s, x, 'CONo', pos.nachtrag ?? 0) || a;
  // nur bei einer Änderung: leere Kostengruppe und andere EV-Werte des Originalprogramms bleiben sonst stehen
  if (!altPos || (altPos.kostengruppe ?? '') !== (pos.kostengruppe ?? '')) a = (pos.kostengruppe ? textSetzen(s, x, 'KostGr', pos.kostengruppe) : paramSetzen(s, x, 'KostGr', null)) || a;
  if (!altPos || (altPos.positionsart === 'bedarf') !== (pos.positionsart === 'bedarf')) a = (pos.positionsart === 'bedarf' ? textSetzen(s, x, 'EV', '1') : paramSetzen(s, x, 'EV', null)) || a;
  for (const id of bieterIds) {
    const preis = pos.preise[String(id)];
    let b = bieterIn(x, id);
    const ep = preis?.ep ?? null;
    if (altPos && b && gleicherPreis(altPos, pos, id)) continue;
    // Menge des Bieters nachführen – bliebe die alte stehen, gälte sie beim nächsten Lesen als abweichende Bietermenge
    if (id !== 0 && b && (param(b, 'ME') !== undefined || preis?.menge != null) && zahlSetzen(s, b, 'ME', preis?.menge ?? pos.menge)) {
      geaendert(s, b);
      a = true;
    }
    if (ep === null) {
      // ohne Preis war der Bieter schon vorher: ein Gesamtbetrag ohne Einheitspreis bleibt stehen
      if (b && altPos && (altPos.preise[String(id)]?.ep ?? null) === null) continue;
      if (b) {
        a = paramSetzen(s, b, 'EP', null) || a;
        a = paramSetzen(s, b, 'GB', null) || a;
        a = paramSetzen(s, b, 'GBoA', null) || a;
      }
      continue;
    }
    if (!b) {
      b = bieterAnlegen(s, x, id, 'false');
      a = true;
    }
    const menge = preis?.menge ?? pos.menge ?? 0;
    const gb = rund2(preis?.pauschal ?? menge * ep);
    let ba = zahlSetzen(s, b, 'EP', ep);
    ba = zahlSetzen(s, b, 'GBoA', gb) || ba;
    ba = zahlSetzen(s, b, 'GB', gb) || ba;
    if (id !== 0 && preis?.menge != null) ba = zahlSetzen(s, b, 'ME', preis.menge) || ba;
    if (ba) geaendert(s, b);
    a = ba || a;
  }
  if (a) geaendert(s, x);
}

/** gleiche Menge und gleicher Preis wie in der Datei? */
function gleicherPreis(alt: Position, neu: Position, id: number): boolean {
  const a = alt.preise[String(id)];
  const n = neu.preise[String(id)];
  if (alt.menge !== neu.menge) return false;
  return (a?.ep ?? null) === (n?.ep ?? null) && (a?.menge ?? null) === (n?.menge ?? null) && (a?.pauschal ?? null) === (n?.pauschal ?? null);
}

function folderSummenSchreiben(s: Schreiber, x: XElement, abschnittSummen: Map<number, number>, bieterIds: number[]) {
  let a = false;
  const alt = s.basis.get(x);
  const altSummen = alt && s.basisSummen ? s.basisSummen.abschnitte.get(alt.id) : undefined;
  for (const id of bieterIds) {
    const summe = rund2(abschnittSummen.get(id) ?? 0);
    if (altSummen && Math.abs((altSummen.get(id) ?? 0) - summe) < 0.005) continue;
    let b = bieterIn(x, id);
    if (!b) {
      if (!summe) continue;
      b = bieterAnlegen(s, x, id, 'false');
    }
    let ba = zahlSetzen(s, b, 'GBoA', summe);
    ba = zahlSetzen(s, b, 'GB', summe) || ba;
    if (ba) geaendert(s, b);
    a = ba || a;
  }
  if (a) geaendert(s, x);
}

/** Elemente, die die App nicht kennt (andere Tags), bleiben hinter ihrem bisherigen Vorgänger (ohne ihn: am Anfang) */
function mitFremden(alt: XElement[], neu: XElement[]): XElement[] {
  const out = [...neu];
  const bleiben = new Set(neu);
  let davor: XElement | undefined;
  for (const e of alt) {
    if (ELEMENT_TAGS.includes(e.name)) {
      if (bleiben.has(e)) davor = e;
      continue;
    }
    out.splice(davor ? out.indexOf(davor) + 1 : 0, 0, e);
    davor = e;
  }
  return out;
}

function elementeSchreiben(s: Schreiber, liste: XElement, model: LvElement[], lv: Lv, sums: ReturnType<typeof summen>, bieterIds: number[]) {
  const neu: XElement[] = [];
  const angelegt: XElement[] = [];
  for (const el of model) {
    const x = xmlFuer(s, el);
    if (!s.vergeben.has(x)) angelegt.push(x);
    neu.push(x);
  }
  kinderSetzen(liste, mitFremden(elemente(liste), neu), s.tiefe(liste), s.d.zeilenende);
  for (const x of angelegt) einruecken(s, x, s.tiefe(x));
  model.forEach((el, i) => {
    const x = neu[i];
    if (el.art === 'position') positionSchreiben(s, x, el, bieterIds);
    else {
      let a = kurztextSetzen(s, x, el.kurztext);
      a = langtextSetzen(s, x, el.langtext) || a;
      if (el.art === 'abschnitt') {
        a = textSetzen(s, x, 'OZ', el.oz) || a;
        if (a) geaendert(s, x);
        let kinderListe = erstes(x, 'ItemList');
        if (!kinderListe && el.kinder.length) {
          kinderListe = neuesElement('ItemList');
          const k = elemente(x);
          k.splice(2, 0, kinderListe);
          kinderSetzen(x, k, s.tiefe(x), s.d.zeilenende);
        }
        if (kinderListe) elementeSchreiben(s, kinderListe, el.kinder, lv, sums, bieterIds);
        folderSummenSchreiben(s, x, sums.abschnitte.get(el.id) ?? new Map(), bieterIds);
      } else if (a) geaendert(s, x);
    }
  });
}

function kopfSchreiben(s: Schreiber, lvEl: XElement, k: LvKopf) {
  const p = params(lvEl);
  let a = false;
  // nur schreiben, was sich gegenüber dem gelesenen Stand ändert – Vorgaben für fehlende Angaben kommen so nicht in die Datei
  const alt = s.basisLv?.kopf;
  const neu = (feld: keyof LvKopf) => !alt || (alt[feld] ?? '') !== (k[feld] ?? '');
  // Bezeichnung kann als RTF in der Datei stehen: dann nur ersetzen, wenn sich der lesbare Text ändert
  if (neu('bezeichnung')) a = (istRtf(p.get('Text1')) ? kurztextSetzen(s, lvEl, k.bezeichnung) : textSetzen(s, lvEl, 'Text1', k.bezeichnung)) || a;
  a = textSetzen(s, lvEl, 'LVNr', k.nummer) || a;
  const datum = (name: string, wert: string | undefined) => {
    const roh = p.get(name);
    const altWert = name === 'LVDateOffen' ? zeitpunktLesen(roh) : datumLesen(roh);
    if ((altWert ?? '') === (wert ?? '')) return false;
    return paramSetzen(s, lvEl, name, wert ? datumSchreiben(wert, roh) : '');
  };
  a = datum('LVDate', k.datum) || a;
  a = datum('LVDateOffen', k.eroeffnung) || a;
  a = datum('LVDateFrist', k.bindefrist) || a;
  a = datum('LVDateBegin', k.ausfuehrungVon) || a;
  a = datum('LVDateEnde', k.ausfuehrungBis) || a;
  a = textSetzen(s, lvEl, 'LVVergabeArt', k.vergabeart) || a;
  a = rtfTextSetzen(s, lvEl, 'LVPrBez', k.projekt) || a;
  if (neu('projektName')) a = textSetzen(s, lvEl, 'LVPrName', k.projektName) || a;
  a = rtfTextSetzen(s, lvEl, 'LVAGAdr', k.auftraggeber) || a;
  a = rtfTextSetzen(s, lvEl, 'LVErsteller', k.ersteller) || a;
  a = rtfTextSetzen(s, lvEl, 'LVAdrOffen', k.abgabeort) || a;
  if (neu('waehrung')) a = textSetzen(s, lvEl, 'LVWaehrung', k.waehrung) || a;
  if (neu('mwst')) a = zahlSetzen(s, lvEl, 'LVMwSt', k.mwst) || a;
  a = textSetzen(s, lvEl, 'KGRTyp', k.kostengliederung) || a;
  if (a) geaendert(s, lvEl);
}

/** OZ-Maske schreiben: nur Angaben, die von der gelesenen Maske abweichen (`alt` = null: alle) */
function ozMaskeSchreiben(lvEl: XElement, m: OzMaske, alt: OzMaske | null) {
  const maske = erstes(lvEl, 'OZMask');
  if (!maske) return;
  const setzen = (e: XElement, name: string, vorher: string | number | boolean | undefined, wert: string | number | boolean) => {
    if (vorher !== wert) attrSetzen(e, name, String(wert));
  };
  ['OZ1', 'OZ2', 'OZ3', 'OZ4'].forEach((n, i) => {
    const e = erstes(maske, n);
    const ebene = m.ebenen[i];
    if (!e || !ebene) return;
    const v = alt?.ebenen[i];
    setzen(e, 'Name', v?.name, xmlSauber(ebene.name));
    setzen(e, 'Count', v?.stellen, ebene.stellen);
    setzen(e, 'Step', v?.schritt, ebene.schritt);
    setzen(e, 'Enabled', v?.aktiv, ebene.aktiv);
  });
  const p = erstes(maske, 'OZP');
  if (p) {
    setzen(p, 'Count', alt?.position.stellen, m.position.stellen);
    setzen(p, 'Step', alt?.position.schritt, m.position.schritt);
  }
  const aktiv = (x: OzMaske) => x.ebenen.filter((e) => e.aktiv).length;
  setzen(maske, 'Count', alt ? aktiv(alt) : undefined, aktiv(m));
}

function bieterSchreiben(s: Schreiber, lvEl: XElement, lv: Lv, sums: ReturnType<typeof summen>) {
  const liste = erstes(lvEl, 'BieterList');
  const ids = new Set(lv.bieter.map((b) => b.id));
  // entfernte Bieter: in der Liste und in allen Positionen und Abschnitten
  const alle = (el: XElement): XElement[] => [el, ...elemente(el).flatMap(alle)];
  for (const el of alle(lvEl)) {
    const bl = erstes(el, 'BieterList');
    if (!bl) continue;
    const bleiben = elemente(bl).filter((b) => b.name !== 'Bieter' || ids.has(Number(attr(b, 'BieterID'))));
    if (bleiben.length !== elemente(bl).length) kinderSetzen(bl, bleiben, s.tiefe(bl), s.d.zeilenende);
  }
  for (const b of lv.bieter) {
    let x = liste ? bieterIn(lvEl, b.id) : undefined;
    const sum = sums.bieter.get(b.id);
    const altSumme = s.basisSummen?.bieter.get(b.id);
    const altBieter = s.basisLv?.bieter.find((y) => y.id === b.id);
    const unveraendert =
      !!altSumme && !!sum && !!s.basisLv && Math.abs(altSumme.ohneNachlass - sum.ohneNachlass) < 0.005 && (altBieter?.nachlass ?? 0) === (b.nachlass ?? 0) && s.basisLv.kopf.mwst === lv.kopf.mwst;
    // Bieter, den die Datei nicht führt (der Kostenansatz wird beim Lesen ergänzt): nur anlegen, wenn er etwas trägt
    if (!x && unveraendert && altBieter?.name === b.name) continue;
    const neu = !x;
    if (!x) {
      x = bieterAnlegen(s, lvEl, b.id, b.id === 0 ? 'false' : 'true');
      const ctr = neuesElement('CTR', zeitAttr(s), [neuesElement('ParameterList'), neuesElement('Address', zeitAttr(s), [neuesElement('ParameterList')])]);
      kinderSetzen(x, [...elemente(x), ctr], s.tiefe(x), s.d.zeilenende);
      einruecken(s, ctr, s.tiefe(ctr));
    }
    const nameNeu = neu || altBieter?.name !== b.name;
    let a = nameNeu && textSetzen(s, x, 'Name', b.name);
    const adresse = erstes(erstes(x, 'CTR'), 'Address');
    if (adresse && nameNeu) {
      const aa = textSetzen(s, adresse, 'Name1', b.name);
      if (aa) geaendert(s, adresse);
    }
    if ((altBieter?.nachlass ?? 0) !== (b.nachlass ?? 0)) a = zahlSetzen(s, x, 'AUF', b.nachlass ? b.nachlass : param(x, 'AUF') !== undefined ? 0 : null) || a;
    if (sum && !unveraendert) {
      a = zahlSetzen(s, x, 'GBoA', sum.ohneNachlass) || a;
      a = zahlSetzen(s, x, 'GB', sum.netto) || a;
      a = zahlSetzen(s, x, 'GBMwSt', sum.mwst) || a;
      a = zahlSetzen(s, x, 'GBBrutto', sum.brutto) || a;
    }
    if (a) geaendert(s, x);
  }
}

/**
 * Auftragssummen: Hauptauftrag (Order 0) und Gesamtauftrag mit allen Nachträgen. Welche Nachträge des Originalprogramms
 * im Gesamtauftrag stecken, steht nicht im Modell – deshalb wird der Betrag der Datei nur um das geändert, was sich in
 * der App geändert hat (`vorherNachtraege`: Nachträge der App beim letzten Speichern), nicht neu gebildet.
 */
function auftragSchreiben(s: Schreiber, lvEl: XElement, lv: Lv, sums: Summen, vorherNachtraege: Nachtrag[]) {
  const alt = zahl(param(lvEl, 'LVOrderBidderID'));
  const neu = lv.auftrag ? lv.auftrag.bieterId : -1;
  if (neu === -1 && (alt === null || alt < 0)) return;
  let a = zahlSetzen(s, lvEl, 'LVOrderBidderID', neu);
  if (lv.auftrag) {
    /** Hauptauftrag, Nachträge der App (beauftragt) und Positionen mit Nachtragsnummern, die die App nicht führt */
    const betraege = (l: Lv, sm: Summen, liste: Nachtrag[]) => {
      const haupt = l.auftrag?.summeNetto ?? sm.bieter.get(l.auftrag?.bieterId ?? -1)?.netto ?? 0;
      const fremde = [...sm.nachtraege].filter(([nr]) => !liste.some((n) => n.nr === nr));
      const eigene = liste.filter((n) => n.status === 'beauftragt').reduce((x, n) => x + (n.betrag ?? sm.nachtraege.get(n.nr) ?? 0), 0);
      return { haupt: rund2(haupt), gesamt: rund2(haupt + eigene + fremde.reduce((x, [, b]) => x + b, 0)), fremde: fremde.length };
    };
    const jetzt = betraege(lv, sums, lv.nachtraege);
    // gleicher Auftragnehmer wie in der Datei: Änderungen fortschreiben, sonst neu bilden
    const vorher = s.basisLv?.auftrag?.bieterId === neu && s.basisSummen ? betraege(s.basisLv, s.basisSummen, vorherNachtraege) : null;
    const ustNeu = !vorher || s.basisLv?.kopf.mwst !== lv.kopf.mwst;
    for (const o of elemente(erstes(erstes(lvEl, 'Ordering'), 'OrderList'), 'Order')) {
      const id = attr(o, 'OrderID');
      if (id !== '0' && id !== ORDER_GESAMT) continue;
      const teil = id === '0' ? 'haupt' : 'gesamt';
      const differenz = vorher ? rund2(jetzt[teil] - vorher[teil]) : 0;
      // alle fremden Nachträge jetzt in der App geführt: der Gesamtauftrag ist vollständig bekannt
      const uebernommen = teil === 'gesamt' && !!vorher?.fremde && !jetzt.fremde;
      if (!ustNeu && !differenz && !uebernommen) continue;
      const inDatei = zahl(param(o, 'GB'));
      const n = vorher && inDatei !== null && !uebernommen ? rund2(inDatei + differenz) : jetzt[teil];
      let oa = zahlSetzen(s, o, 'GB', n);
      oa = zahlSetzen(s, o, 'GBBrutto', brutto(n, lv.kopf.mwst)) || oa;
      if (oa) geaendert(s, o);
      a = oa || a;
    }
  }
  if (a) geaendert(s, lvEl);
}

/**
 * Schreibt das LV in die vorhandene Datei: liest `bytes` frisch und ändert nur, was im Modell anders ist.
 * Ohne Änderung kommt `bytes` unverändert zurück. `vorherNachtraege`: Nachträge der App, wie sie beim letzten Speichern
 * galten (sie stehen in der Projektdatei, nicht in der .aslv) – Grundlage für die Fortschreibung des Gesamtauftrags.
 */
export function aslvSchreiben(bytes: Uint8Array, lv: Lv, jetzt = new Date(), vorherNachtraege: Nachtrag[] = []): Uint8Array {
  return schreiben(bytes, lv, jetzt, vorherNachtraege, false);
}

function schreiben(bytes: Uint8Array, lv: Lv, jetzt: Date, vorherNachtraege: Nachtrag[], neueDatei: boolean): Uint8Array {
  const d = aslvDokument(bytes);
  const vorher = xmlSchreiben(d);
  const lvEl = erstes(d.wurzel, 'LV')!;
  const nachId = nachKennung(lvEl);
  const maxId = [...nachId.keys()].reduce((a, b) => Math.max(a, b), Number(attr(lvEl, 'ID') ?? 0) || 0);
  const tiefen = new Map<XElement, number>();
  const basis = new Map<XElement, LvElement>();
  const basisLv = dokumentLesen(d, { nachId, modell: basis }).lv;
  const s: Schreiber = {
    d,
    jetzt: jetztText(jetzt),
    naechsteId: maxId + 1,
    nachId,
    basis,
    vergeben: new Set(),
    basisSummen: neueDatei ? null : summen(basisLv),
    basisLv: neueDatei ? null : basisLv,
    tiefe: (el) => {
      let t = tiefen.get(el);
      if (t === undefined) {
        t = tiefeVon(d.wurzel, el);
        if (t < 0) t = 0;
        tiefen.set(el, t);
      }
      return t;
    },
  };
  const sums = summen(lv);
  const bieterIds = lv.bieter.map((b) => b.id);
  kopfSchreiben(s, lvEl, lv.kopf);
  ozMaskeSchreiben(lvEl, lv.ozMaske, s.basisLv?.ozMaske ?? null);
  bieterSchreiben(s, lvEl, lv, sums);
  tiefen.clear();
  let liste = erstes(lvEl, 'ItemList');
  if (!liste && lv.elemente.length) {
    liste = neuesElement('ItemList');
    const k = elemente(lvEl);
    const nachBieter = k.findIndex((e) => e.name === 'BieterList');
    k.splice(nachBieter >= 0 ? nachBieter + 1 : k.length, 0, liste);
    kinderSetzen(lvEl, k, 1, d.zeilenende);
  }
  if (liste) elementeSchreiben(s, liste, lv.elemente, lv, sums, bieterIds);
  tiefen.clear();
  auftragSchreiben(s, lvEl, lv, sums, vorherNachtraege);
  const nachher = xmlSchreiben(d);
  if (nachher === vorher) return bytes;
  return aslvPacken(nachher);
}

/** Neue LV-Datei aus dem Modell (z. B. „Als LV-Datei speichern“): aus einer leeren Vorlage im Originalaufbau */
export function aslvNeu(lv: Lv, jetzt = new Date()): Uint8Array {
  const t = jetztText(jetzt);
  const z = (_: string) => `CreateDate="${t}" ChangeDate="${t}"`;
  const xml =
    '﻿<?xml version="1.0" encoding="UTF-8"?>\r\n' +
    `<AVAPLANStudio V="V1.0" T="LV">\r\n` +
    `  <LV ${z('lv')} ID="1" Data-Version="1">\r\n` +
    '    <GRGen ID="0"/>\r\n    <TEGen ID="0"/>\r\n' +
    `    <Preisanteile>\r\n      <Count>${lv.preisanteile.length}</Count>\r\n` +
    [1, 2, 3, 4, 5, 6].map((i) => `      <PA${i}>${xmlSauber(lv.preisanteile[i - 1] ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</PA${i}>\r\n`).join('') +
    '    </Preisanteile>\r\n' +
    `    <OZMask Count="2">\r\n      <OZL Name="" Count="1" Step="1" Enabled="true"/>\r\n      <OZ1 Name="Abschnitt" Count="2" Step="1" Enabled="true"/>\r\n      <OZ2 Name="Titel" Count="2" Step="1" Enabled="false"/>\r\n      <OZ3 Name="" Count="2" Step="1" Enabled="false"/>\r\n      <OZ4 Name="" Count="2" Step="1" Enabled="false"/>\r\n      <OZP Name="" Count="4" Step="10" Enabled="true"/>\r\n    </OZMask>\r\n` +
    '    <ParameterList/>\r\n' +
    '    <BieterList/>\r\n' +
    '    <ItemList/>\r\n' +
    `    <Billing ${z('b')}>\r\n      <BillList/>\r\n    </Billing>\r\n` +
    `    <Ordering ${z('o')}>\r\n      <OrderList>\r\n        <Order ${z('o0')} OrderID="0" Mirrored="true">\r\n          <ParameterList/>\r\n        </Order>\r\n        <Order ${z('om')} OrderID="${ORDER_GESAMT}" Mirrored="true">\r\n          <ParameterList/>\r\n        </Order>\r\n      </OrderList>\r\n    </Ordering>\r\n` +
    `    <Contract ${z('c')}>\r\n      <ParameterList/>\r\n      <HoldList/>\r\n    </Contract>\r\n` +
    `    <Paying ${z('p')}>\r\n      <PayList/>\r\n    </Paying>\r\n` +
    `    <Summary ${z('s')}>\r\n      <ParameterList/>\r\n    </Summary>\r\n` +
    '  </LV>\r\n</AVAPLANStudio>\r\n';
  // Einbehalte wie im Original
  const leer = aslvPacken(xml);
  const d = aslvDokument(leer);
  const lvEl = erstes(d.wurzel, 'LV')!;
  const holds = erstes(erstes(lvEl, 'Contract'), 'HoldList')!;
  const s: Schreiber = { d, jetzt: t, naechsteId: 2, nachId: new Map(), vergeben: new Set(), tiefe: (el) => Math.max(0, tiefeVon(d.wurzel, el)), basis: new Map(), basisSummen: null, basisLv: null };
  const neu = lv.einbehalte.map((e) => {
    const h = neuesElement('Hold', zeitAttr(s), [neuesElement('ParameterList')]);
    paramSetzenNeu(h, 'Text1', e.text);
    paramSetzenNeu(h, 'HoldType', e.art === 'vertragserfuellung' ? 'htCO' : e.art === 'gewaehrleistung' ? 'htWY' : 'htOT');
    paramSetzenNeu(h, 'HoldBrutto', e.brutto ? 'True' : 'False');
    return h;
  });
  kinderSetzen(holds, neu, s.tiefe(holds), d.zeilenende);
  for (const h of neu) einruecken(s, h, s.tiefe(h));
  // die OZ-Maske des Modells, dann alles Weitere über den gewöhnlichen Weg
  const ohneIds: Lv = { ...lv, elemente: ohneXmlIds(lv.elemente) };
  return schreiben(aslvPacken(xmlSchreiben(d)), ohneIds, jetzt, [], true);
}

function ohneXmlIds(el: LvElement[]): LvElement[] {
  return el.map((e) => (e.art === 'abschnitt' ? { ...e, xmlId: undefined, xmlNr: undefined, kinder: ohneXmlIds(e.kinder) } : { ...e, xmlId: undefined, xmlNr: undefined }));
}

/** kopiert ein XML-Element (für Tests und Vorlagen) */
export const elementKopie = kopie;
