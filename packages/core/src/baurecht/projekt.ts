/**
 * Baurecht und Projektdatei: Fakten aus Stammdaten, Festsetzungen (GRZ-Nachweis) und Flächenrechner ableiten;
 * Gebäudeklasse aus dem Modell mit dem Merkmal abgleichen; den Abschnitt `baurecht` (je Antrag) und die
 * Antragsmerkmale (Abschnitt `formulare`, eine Quelle mit der App Formulare) lesen und schreiben.
 */

import { APP_NAMEN, appMitWas } from '../appNamen';
import { computeProject } from '../calc';
import type { Project } from '../model';
import { istKellergeschoss, storeyElevations } from '../model';
import { heuteIso } from '../datum';
import { gleich } from '../zusammenfuehren';
import type { Ampel, FaktWert, Festlegung, Ort } from './typen';

/* ---------- Abschnitt „baurecht“ ---------- */

export interface Protokoll {
  am: string;
  von: string;
  paket: string;
  einreichung: string;
  /** verwendete Fassungen je `modul/norm` (Gültig ab) */
  fassungen: Record<string, string>;
  zaehler: Record<Ampel, number>;
  /** Ampel je Paragraf zum Zeitpunkt des Abschlusses */
  ampeln: Record<string, Ampel>;
  /** gelbe Punkte beim Abschluss */
  offen: number;
  /** Prüfsumme über Angaben, Merkmale und Festlegungen beim Abschluss (fehlt in älteren Protokollen) */
  inhalt?: string;
}

/** JSON mit sortierten Schlüsseln – gleicher Inhalt, gleicher Text */
const sortiert = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (istObjekt(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));

/**
 * Prüfsumme über das, worauf eine Prüfung beruht: Angaben (Wert, wie gesichert, von wem bestätigt), Antragsmerkmale und
 * Festlegungen. Das Abfragedatum zählt nicht – sonst wäre derselbe Stand am nächsten Tag ein anderer.
 */
export function inhaltKennung(fakten: Record<string, FaktWert>, merkmale: Record<string, string>, festlegungen: Record<string, Festlegung>): string {
  const angaben = Object.fromEntries(Object.entries(fakten).map(([id, f]) => [id, [f.wert, f.herkunft, f.sicherheit, f.bestaetigt ?? null, f.widerspruch ?? null]]));
  // FNV-1a mit 64 Bit: nur zum Vergleichen (kein Schutz vor Fälschung), dafür sofort – SHA-256 gibt es im Browser nur asynchron
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(sortiert([angaben, merkmale, festlegungen]))) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n);
  return h.toString(16).padStart(16, '0');
}

/** ein abgelegtes Protokoll aus der Datei – nur vollständige Einträge (ein halber ließe die Anzeige abstürzen) */
function protokollGueltig(x: unknown): x is Protokoll {
  if (!istObjekt(x)) return false;
  const zahl = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const z = x.zaehler;
  return (
    typeof x.am === 'string' &&
    typeof x.von === 'string' &&
    typeof x.paket === 'string' &&
    typeof x.einreichung === 'string' &&
    istObjekt(x.fassungen) &&
    istObjekt(x.ampeln) &&
    istObjekt(z) &&
    zahl(z.rot) &&
    zahl(z.gelb) &&
    zahl(z.gruen) &&
    zahl(x.offen)
  );
}

export interface BaurechtPruefung {
  /** geplantes Einreichungsdatum (JJJJ-MM-TT) */
  einreichung?: string;
  fakten: Record<string, FaktWert>;
  festlegungen: Record<string, Festlegung>;
  protokolle: Protokoll[];
  /** Ort, zu dem das Merkmal „Planungsrecht“ zuletzt in Baurecht gesetzt bzw. bestätigt wurde */
  planungsrechtOrt?: Ort;
}

export interface BaurechtAbschnitt {
  pruefungen: Record<string, BaurechtPruefung>;
}

export const leerePruefung = (): BaurechtPruefung => ({ fakten: {}, festlegungen: {}, protokolle: [] });

const istObjekt = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const AMPELN = new Set(['rot', 'gelb', 'gruen']);
const HERKUNFT = new Set(['stammdaten', 'merkmal', 'flaechen', 'grz', 'geodienst', 'modul', 'abgeleitet', 'manuell']);

function faktAus(roh: unknown): FaktWert | null {
  if (!istObjekt(roh)) return null;
  const w = roh.wert;
  if (!(w === null || typeof w === 'string' || typeof w === 'number' || typeof w === 'boolean')) return null;
  const herkunft = HERKUNFT.has(String(roh.herkunft)) ? (roh.herkunft as FaktWert['herkunft']) : 'manuell';
  // fehlt die Angabe zur Sicherheit, gilt der Wert nur als Hinweis (zur sicheren Seite)
  const f: FaktWert = { wert: w, herkunft, sicherheit: roh.sicherheit === 'sicher' ? 'sicher' : 'hinweis' };
  for (const k of ['quelle', 'stand', 'grund'] as const) if (typeof roh[k] === 'string') f[k] = roh[k] as string;
  if (istObjekt(roh.bestaetigt) && typeof roh.bestaetigt.von === 'string' && typeof roh.bestaetigt.am === 'string') {
    f.bestaetigt = { von: roh.bestaetigt.von, am: roh.bestaetigt.am };
    if (typeof roh.bestaetigt.grund === 'string') f.bestaetigt.grund = roh.bestaetigt.grund;
    if (typeof roh.bestaetigt.lage === 'string') f.bestaetigt.lage = roh.bestaetigt.lage;
  }
  if (typeof roh.lage === 'string') f.lage = roh.lage;
  if (typeof roh.widerspruch === 'string') f.widerspruch = roh.widerspruch;
  if (istObjekt(roh.dienst) && ['string', 'number', 'boolean'].includes(typeof roh.dienst.wert)) {
    const d = roh.dienst;
    f.dienst = { wert: d.wert as string | number | boolean, sicherheit: d.sicherheit === 'sicher' ? 'sicher' : 'hinweis', ...(typeof d.quelle === 'string' ? { quelle: d.quelle } : {}), ...(typeof d.stand === 'string' ? { stand: d.stand } : {}), ...(typeof d.lage === 'string' ? { lage: d.lage } : {}) };
  }
  return f;
}

function festlegungAus(roh: unknown): Festlegung | null {
  // Mindestinhalt: Ampel, wer und wann; die Begründung ist freiwillig (früher Pflicht) – aus älteren Dateien bleibt sie
  if (!istObjekt(roh) || !AMPELN.has(String(roh.ampel)) || typeof roh.von !== 'string' || typeof roh.am !== 'string') return null;
  const f: Festlegung = {
    ampel: roh.ampel as Ampel,
    ...(typeof roh.grund === 'string' && roh.grund.trim() ? { grund: roh.grund } : {}),
    von: roh.von,
    am: roh.am,
    automatisch: AMPELN.has(String(roh.automatisch)) ? (roh.automatisch as Ampel) : 'gelb',
  };
  if (istObjekt(roh.fakten)) f.fakten = Object.fromEntries(Object.entries(roh.fakten).filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v))) as Festlegung['fakten'];
  if (istObjekt(roh.stand)) f.stand = Object.fromEntries(Object.entries(roh.stand).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  if (istObjekt(roh.sicherheit)) f.sicherheit = Object.fromEntries(Object.entries(roh.sicherheit).filter(([, v]) => v === 'sicher' || v === 'hinweis' || v === 'widerspruch')) as Festlegung['sicherheit'];
  if (typeof roh.bestaetigt === 'string') f.bestaetigt = roh.bestaetigt;
  const o = ortAus(roh.ort);
  if (o) f.ort = o;
  return f;
}

function ortAus(roh: unknown): Ort | undefined {
  if (!istObjekt(roh) || typeof roh.adresse !== 'string' || !(roh.lage === null || typeof roh.lage === 'string')) return undefined;
  const text = (k: string) => (typeof roh[k] === 'string' ? { [k]: roh[k] as string } : {});
  return { adresse: roh.adresse, lage: roh.lage, ...text('wert'), ...text('anzeige'), ...text('von'), ...text('am') };
}

/** Abschnitt prüfen; Unbekanntes fällt weg, Gültiges bleibt */
export function baurechtAus(roh: unknown): BaurechtAbschnitt {
  const out: BaurechtAbschnitt = { pruefungen: {} };
  if (!istObjekt(roh) || !istObjekt(roh.pruefungen)) return out;
  for (const [antrag, p] of Object.entries(roh.pruefungen)) {
    if (!istObjekt(p)) continue;
    const pr = leerePruefung();
    if (typeof p.einreichung === 'string' && /^\d{4}-\d\d-\d\d$/.test(p.einreichung)) pr.einreichung = p.einreichung;
    if (istObjekt(p.fakten))
      for (const [k, v] of Object.entries(p.fakten)) {
        const f = faktAus(v);
        if (f) pr.fakten[k] = f;
      }
    if (istObjekt(p.festlegungen))
      for (const [k, v] of Object.entries(p.festlegungen)) {
        const f = festlegungAus(v);
        if (f) pr.festlegungen[k] = f;
      }
    const po = ortAus(p.planungsrechtOrt);
    if (po) pr.planungsrechtOrt = po;
    if (Array.isArray(p.protokolle)) pr.protokolle = p.protokolle.filter(protokollGueltig);
    out.pruefungen[antrag] = pr;
  }
  return out;
}

/** Abschnitt „baurecht“ aus `projekt.json` (eigener Schlüssel oder unter `erweiterungen`) */
export function baurechtAusRoh(roh: Record<string, unknown>): BaurechtAbschnitt {
  return baurechtAus(roh.baurecht ?? (istObjekt(roh.erweiterungen) ? roh.erweiterungen.baurecht : undefined));
}

/** Abschnitt „baurecht“ roh (für das Zusammenführen: unbekannte Felder neuerer Versionen bleiben erhalten) */
function baurechtRoh(roh: Record<string, unknown>): Record<string, unknown> {
  const b = roh.baurecht ?? (istObjekt(roh.erweiterungen) ? roh.erweiterungen.baurecht : undefined);
  return istObjekt(b) ? structuredClone(b) : {};
}

/**
 * Prüfung eines Antrags in `projekt.json` schreiben, zusammengeführt mit dem, was inzwischen in der Datei steht:
 * Übernommen wird nur, was sich gegenüber `basis` (dem Stand beim Öffnen bzw. letzten Speichern) geändert hat – je
 * Fakt, je Festlegung, neue Protokolle. Gleichzeitige Änderungen einer anderen Instanz an anderen Einträgen bleiben;
 * unbekannte Felder (neuerer App-Versionen) ebenso.
 */
export function pruefungSetzen(roh: Record<string, unknown>, antrag: string, pruefung: BaurechtPruefung, basis: BaurechtPruefung = leerePruefung(), o: { konflikte?: string[] } = {}): Record<string, unknown> {
  const abschnitt = baurechtRoh(roh);
  const pruefungen = istObjekt(abschnitt.pruefungen) ? abschnitt.pruefungen : {};
  const datei = istObjekt(pruefungen[antrag]) ? (pruefungen[antrag] as Record<string, unknown>) : {};
  const gelesen = baurechtAus({ pruefungen: { [antrag]: datei } }).pruefungen[antrag] ?? leerePruefung();
  /**
   * je Eintrag zusammenführen: unberührte Einträge bleiben roh, wie sie in der Datei stehen (auch Felder neuerer
   * App-Versionen); geänderte werden gesetzt bzw. entfernt. Hat inzwischen auch jemand anderes denselben Eintrag
   * geändert, gilt dieser Stand – und der Konflikt wird gemeldet.
   */
  const zusammen = <T>(art: string, dateiRoh: unknown, dateiWerte: Record<string, T>, alt: Record<string, T>, neu: Record<string, T>): Record<string, unknown> => {
    const out: Record<string, unknown> = istObjekt(dateiRoh) ? { ...dateiRoh } : {};
    for (const k of new Set([...Object.keys(alt), ...Object.keys(neu)])) {
      if (gleich(alt[k], neu[k])) continue;
      if (!gleich(dateiWerte[k], alt[k]) && !gleich(dateiWerte[k], neu[k])) o.konflikte?.push(`${art} ${k}`);
      if (neu[k] === undefined) delete out[k];
      else out[k] = neu[k];
    }
    return out;
  };
  const ziel: Record<string, unknown> = { ...datei };
  if (pruefung.einreichung !== basis.einreichung) {
    if (gelesen.einreichung !== basis.einreichung && gelesen.einreichung !== pruefung.einreichung) o.konflikte?.push('Einreichung');
    if (pruefung.einreichung) ziel.einreichung = pruefung.einreichung;
    else delete ziel.einreichung;
  }
  if (!gleich(pruefung.planungsrechtOrt, basis.planungsrechtOrt)) {
    // wie bei der Einreichung: hat inzwischen jemand anderes den Ort des Planungsrechts geändert, wird das gemeldet
    if (!gleich(gelesen.planungsrechtOrt, basis.planungsrechtOrt) && !gleich(gelesen.planungsrechtOrt, pruefung.planungsrechtOrt)) o.konflikte?.push('Ort des Planungsrechts');
    if (pruefung.planungsrechtOrt) ziel.planungsrechtOrt = pruefung.planungsrechtOrt;
    else delete ziel.planungsrechtOrt;
  }
  ziel.fakten = zusammen('Angabe', datei.fakten, gelesen.fakten, basis.fakten, pruefung.fakten);
  ziel.festlegungen = zusammen('Festlegung', datei.festlegungen, gelesen.festlegungen, basis.festlegungen, pruefung.festlegungen);
  const neueProtokolle = pruefung.protokolle.filter((p) => !basis.protokolle.some((b) => b.am === p.am));
  const protokolleRoh = Array.isArray(datei.protokolle) ? (datei.protokolle as unknown[]) : [];
  ziel.protokolle = [...protokolleRoh, ...neueProtokolle.filter((p) => !gelesen.protokolle.some((g) => g.am === p.am))];
  pruefungen[antrag] = ziel;
  abschnitt.pruefungen = pruefungen;
  const out: Record<string, unknown> = { ...roh, baurecht: abschnitt };
  if (istObjekt(out.erweiterungen) && 'baurecht' in out.erweiterungen) {
    const { baurecht: _alt, ...rest } = out.erweiterungen;
    out.erweiterungen = rest;
  }
  return out;
}

/* ---------- Antrag und Merkmale (Abschnitt „formulare“) ---------- */

/** Der aktive Antrag: wie Formulare ihn führt; ohne Formulare „Projekt“ */
export function aktiverAntrag(roh: Record<string, unknown>): string {
  const f = istObjekt(roh.formulare) ? roh.formulare : istObjekt(roh.erweiterungen) && istObjekt(roh.erweiterungen.formulare) ? roh.erweiterungen.formulare : null;
  if (f && typeof f.aktiveFassung === 'string' && f.aktiveFassung.trim()) return f.aktiveFassung;
  const meta = istObjekt(roh.meta) ? roh.meta : null;
  if (meta && istObjekt(meta.antrag) && typeof meta.antrag.name === 'string') return meta.antrag.name;
  if (f && istObjekt(f.antraege)) {
    const namen = Object.keys(f.antraege);
    // die höchste Nummer („BAUA 10“ nach „BAUA 9“)
    if (namen.length) return namen.sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).pop()!;
  }
  return 'Projekt';
}

/** Antragsmerkmale des Antrags (Formulare); früher projektweit unter `meta.merkmale` */
export function merkmaleAusRoh(roh: Record<string, unknown>, antrag: string): Record<string, string> {
  const f = istObjekt(roh.formulare) ? roh.formulare : istObjekt(roh.erweiterungen) && istObjekt(roh.erweiterungen.formulare) ? roh.erweiterungen.formulare : null;
  const a = f && istObjekt(f.antraege) && istObjekt(f.antraege[antrag]) ? f.antraege[antrag] : null;
  const m = a && istObjekt(a.merkmale) ? a.merkmale : istObjekt(roh.meta) && istObjekt(roh.meta.merkmale) ? roh.meta.merkmale : {};
  return Object.fromEntries(Object.entries(m).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]));
}

/** Merkmal im Antrag setzen (leer = entfernen) – im Abschnitt „formulare“, den auch die App Formulare liest */
export function merkmalSetzen(roh: Record<string, unknown>, antrag: string, name: string, wert: string): Record<string, unknown> {
  const out = structuredClone(roh);
  const ziel = istObjekt(out.formulare) ? out.formulare : istObjekt(out.erweiterungen) && istObjekt(out.erweiterungen.formulare) ? out.erweiterungen.formulare : (out.formulare = {} as Record<string, unknown>);
  if (!istObjekt(ziel.antraege)) ziel.antraege = {};
  const antraege = ziel.antraege as Record<string, unknown>;
  if (!istObjekt(antraege[antrag])) antraege[antrag] = { angelegt: heuteIso() };
  const a = antraege[antrag] as Record<string, unknown>;
  // ohne eigene Merkmale galten die projektweiten (ältere Datei, `meta.merkmale`) – sie gehen mit, sonst verdeckte der
  // erste gesetzte Wert alle anderen
  const m: Record<string, unknown> = istObjekt(a.merkmale) ? { ...a.merkmale } : merkmaleAusRoh(roh, antrag);
  if (wert) m[name] = wert;
  else delete m[name];
  a.merkmale = m;
  if (!ziel.aktiveFassung) ziel.aktiveFassung = antrag;
  return out;
}

/* ---------- Fakten aus dem Projekt ---------- */

const runde = (n: number, stellen = 2) => Math.round(n * 10 ** stellen) / 10 ** stellen;

/**
 * BauNVO-Fassung nach einem Datum (Stichtage der Änderungen; der Bebauungsplan verweist statisch auf seine Fassung). Maßgeblich ist das Datum der öffentlichen Auslegung des
 * Plans (§§ 25c ff. BauNVO) – aus dem Plandatum abgeleitet ist das nur ein Hinweis.
 */
export function baunvoNachDatum(datum: string): '1962' | '1968' | '1977' | '1990' | '2013' | '2017' | '2021' | 'aktuell' {
  if (datum < '1969-01-01') return '1962';
  if (datum < '1977-10-01') return '1968';
  if (datum < '1990-01-27') return '1977';
  if (datum < '2013-09-20') return '1990';
  if (datum < '2017-05-13') return '2013';
  if (datum < '2021-06-23') return '2017';
  if (datum < '2023-07-07') return '2021';
  return 'aktuell';
}

export interface GebaeudeklasseAbleitung {
  /** mögliche Gebäudeklassen nach dem Modell */
  klassen: string[];
  hoehe?: number;
  gruende: string[];
  /** Ableitung unsicher (z. B. Gelände nicht festgelegt) */
  hinweis: boolean;
}

/**
 * Gebäudeklasse aus dem Modell (§ 2 Abs. 3 BauO NRW): Höhe = Fußboden des höchsten Geschosses mit möglichem
 * Aufenthaltsraum über der mittleren Geländeoberfläche; Nutzungseinheiten = Wohnungen; ihre Grundfläche nach oben
 * begrenzt durch die BGF ohne Kellergeschosse. Liefert die möglichen Klassen – nie eine einzige, wo das Modell es
 * nicht hergibt (freistehend, Fläche je Nutzungseinheit).
 */
export function gebaeudeklasseAbleiten(p: Project, o: { freistehend?: boolean | null; landwirtschaft?: boolean | null } = {}): GebaeudeklasseAbleitung | null {
  const mitFlaechen = p.storeys.filter((s) => s.shapes.length);
  if (!mitFlaechen.length) return null;
  const elev = storeyElevations(p);
  const gruende: string[] = [];
  const gelaende = p.massNutzung?.gelaende;
  const hinweis = gelaende === undefined;
  // höchstes Geschoss, in dem ein Aufenthaltsraum möglich ist: oberstes Geschoss mit Räumen, ohne Kellergeschosse
  const kandidaten = p.storeys.map((s, i) => ({ s, z: elev[i] ?? 0 })).filter(({ s }) => !istKellergeschoss(s) && s.shapes.some((x) => x.kind === 'room'));
  if (!kandidaten.length) return null;
  const oben = kandidaten.reduce((a, b) => (b.z > a.z ? b : a));
  const hoehe = runde(oben.z - (gelaende ?? 0));
  gruende.push(`Höhe ${hoehe.toLocaleString('de-DE')} m: Fußboden „${oben.s.name}“ über ${gelaende === undefined ? '±0,00 (Geländeoberfläche nicht festgelegt)' : `Gelände ${gelaende.toLocaleString('de-DE')} m`}`);
  const r = computeProject(p);
  const wohnungen = r.wohnungen.filter((w) => w.wohnung.trim()).length;
  const bgfOhneKeller = r.storeys.filter((_, i) => !istKellergeschoss(p.storeys[i])).reduce((s, x) => s + x.bgf.total, 0);
  const groessteGeschossBgf = Math.max(0, ...r.storeys.filter((_, i) => !istKellergeschoss(p.storeys[i])).map((x) => x.bgf.total));
  gruende.push(`${wohnungen} Nutzungseinheit(en) (Wohnungen), BGF ohne Keller ${runde(bgfOhneKeller, 0).toLocaleString('de-DE')} m²`);
  if (o.landwirtschaft) return { klassen: ['1'], hoehe, gruende: [...gruende, 'land- oder forstwirtschaftlich genutzt oder vergleichbare Nutzung (Gebäudeklasse 1 b)'], hinweis };
  let klassen: string[];
  if (hoehe <= 7) {
    if (wohnungen <= 2 && wohnungen > 0 && bgfOhneKeller <= 400) klassen = o.freistehend === true ? ['1'] : o.freistehend === false ? ['2'] : ['1', '2'];
    else if (wohnungen <= 2 && wohnungen > 0) klassen = o.freistehend === false ? ['2', '3'] : ['1', '2', '3'];
    else if (wohnungen === 0) klassen = ['1', '2', '3'];
    else klassen = ['3'];
  } else if (hoehe <= 13) klassen = groessteGeschossBgf <= 400 ? ['4'] : ['4', '5'];
  else klassen = ['5'];
  return { klassen, hoehe, gruende, hinweis };
}

/** Fakten aus der Projektdatei (Stammdaten, Festsetzungen, Flächenrechner) */
export function projektFakten(p: Project, heute = heuteIso()): Record<string, FaktWert> {
  const f: Record<string, FaktWert> = {};
  const setze = (id: string, wert: FaktWert['wert'], herkunft: FaktWert['herkunft'], quelle: string, sicherheit: FaktWert['sicherheit'] = 'sicher', grund?: string) => {
    if (wert === undefined || wert === null || wert === '') return;
    f[id] = { wert, herkunft, quelle, stand: heute, sicherheit, ...(grund ? { grund } : {}) };
  };
  setze('lage.gemeinde', p.meta.adresse.ort.trim(), 'stammdaten', 'Stammdaten');
  if (p.meta.bebauungsplan?.nummer) setze('planung.bplan_nr', p.meta.bebauungsplan.nummer, 'stammdaten', 'Stammdaten');
  const mn = p.massNutzung;
  if (mn?.gebietsart) setze('planung.gebietsart', mn.gebietsart, 'grz', 'Festsetzungen');
  if (mn?.planDatum) {
    setze('planung.bplan_datum', mn.planDatum, 'grz', 'Festsetzungen');
    // der GRZ-Nachweis fasst 1968/1977 zusammen – für die Regeln zählt die genaue Fassung nach dem Plandatum
    const nachDatum = baunvoNachDatum(mn.planDatum);
    const fassung = !mn.baunvo ? nachDatum : mn.baunvo === '1968' && nachDatum === '1977' ? '1977' : mn.baunvo;
    setze('planung.baunvo', fassung, 'grz', 'Plandatum', 'hinweis', 'aus dem Plandatum abgeleitet – maßgeblich ist die Fassung zum Zeitpunkt der öffentlichen Auslegung (§§ 25c ff. BauNVO); bitte im Plan prüfen');
  }
  if (p.storeys.some((s) => s.shapes.length)) {
    // Werte aus dem Modell sind nur so gut wie das Modell: Hinweis, bis bestätigt ist, dass es vollständig ist
    const MODELL = `aus dem Modell in ${APP_NAMEN.flaechenrechner.name} – bitte bestätigen, dass das Modell vollständig ist`;
    const r = computeProject(p);
    if (r.total.bgf.total > 0) setze('gebaeude.bgf', runde(r.total.bgf.total), 'flaechen', 'Modell', 'hinweis', MODELL);
    if (r.total.bri.total > 0) setze('gebaeude.bri', runde(r.total.bri.total), 'flaechen', 'Modell', 'hinweis', MODELL);
    if (r.total.nuf.total > 0) setze('gebaeude.nutzflaeche', runde(r.total.nuf.total), 'flaechen', 'NUF nach DIN 277', 'hinweis', MODELL);
    const wohnungen = r.wohnungen.filter((w) => w.wohnung.trim()).length;
    if (wohnungen) setze('gebaeude.wohnungen', wohnungen, 'flaechen', 'Wohnungen der Räume', 'hinweis', MODELL);
    const gk = gebaeudeklasseAbleiten(p);
    if (gk?.hoehe !== undefined) setze('gebaeude.hoehe', gk.hoehe, 'abgeleitet', `Geschosskoten in ${appMitWas('flaechenrechner')}`, 'hinweis', gk.hinweis ? `Geländeoberfläche nicht festgelegt (±0,00 angenommen); ${MODELL}` : `Fußboden des obersten Geschosses mit Räumen – § 2 Abs. 3 BauO NRW meint das oberste Geschoss, in dem ein Aufenthaltsraum möglich ist; ${MODELL}`);
    const garagen = (p.lageplan?.flaechen ?? []).filter((x) => x.nutzung === 'garage' && !x.nachbar);
    if (garagen.length) {
      const flaeche = garagen.reduce((s, g) => s + Math.abs(polygonFlaeche(g.points)), 0);
      setze('gebaeude.garage_nutzflaeche', runde(flaeche), 'grz', 'Lageplan (Garagen, Grundfläche als Näherung)', 'hinweis', 'Grundfläche der Garagen im Lageplan, nicht die Nutzfläche');
    }
  }
  return f;
}

function polygonFlaeche(pts: { x: number; y: number }[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Gebäudearten mit Wohnungen (Merkmal „Gebäudeart“) – gleiche Werte wie der Baustein `wohnnutzung` im Bundesmodul */
const WOHNGEBAEUDE = ['Einfamilienhaus', 'Zweifamilienhaus', 'Mehrfamilienhaus', 'Wohn- und Geschäftshaus'];

/**
 * Merkmale, deren festgelegter Wert der Ableitung aus dem Modell, den Geodaten oder anderen Merkmalen widerspricht
 * (Plausibilität, z. B. ein neues Wohngebäude als „verfahrensfrei“) – mit dem Satz für die Anzeige und je Satz dem
 * Merkmal, um das es geht (`zu`, gleiche Reihenfolge – für den Sprung zum Merkmal)
 */
export function widersprueche(merkmale: Record<string, string>, gk: GebaeudeklasseAbleitung | null, fakten: Record<string, FaktWert> = {}): { merkmale: Set<string>; texte: string[]; zu: string[] } {
  const out = new Set<string>();
  const texte: string[] = [];
  const zu: string[] = [];
  const melde = (merkmal: string, satz: string) => {
    out.add(merkmal);
    texte.push(satz);
    zu.push(merkmal);
  };
  // Planungsrecht gegen Geodaten und Stammdaten: die Grenze Innen-/Außenbereich ist die typische Fehleinordnung
  const pr = merkmale['Planungsrecht'];
  // „ja“ auch, wenn nur ein Dienst „ja“ meldet und die Angabe von Hand dagegen steht – der Widerspruch darf den Abgleich
  // nicht aufheben
  const ja = (id: string) => fakten[id]?.wert === true || fakten[id]?.dienst?.wert === true;
  const bplan = [fakten['planung.bplan_nr']?.wert, fakten['soest.bplan']?.wert].find((w) => (typeof w === 'string' && w.trim()) || typeof w === 'number');
  if ((pr === 'Innenbereich' || pr === 'Außenbereich') && bplan) {
    melde('Planungsrecht', `Planungsrecht „${pr}“ festgelegt, für das Grundstück ist aber ein Bebauungsplan angegeben (${String(bplan)}) – bitte klären`);
  }
  if ((pr === 'Innenbereich' || pr === 'Bebauungsplan') && (ja('schutz.landschaftsplan') || ja('schutz.lsg'))) {
    melde('Planungsrecht', `Planungsrecht „${pr}“ festgelegt, die Geodaten melden aber einen Landschaftsplan bzw. ein Landschaftsschutzgebiet – Grenze Innen-/Außenbereich prüfen`);
  }
  // Wohngebäude neu (Errichtung oder Ersatzbau) als „verfahrensfrei“: § 62 Abs. 1 nennt keine Wohngebäude. Nötig ist im
  // qualifizierten oder vorhabenbezogenen Bebauungsplan mindestens die Genehmigungsfreistellung (§ 63 Abs. 2 Nr. 1, mit
  // § 74 Abs. 7, 8 und 9 Satz 1–2 nach § 63 Abs. 6 Satz 3), sonst mindestens das vereinfachte Verfahren (§ 64);
  // „verfahrensfrei“ darf dann kein Grün tragen. Der Umfang zählt auch als Hinweis (Warnung, zur sicheren Seite)
  const ersatzbau = merkmale['Vorhaben'] === 'Beseitigung' && fakten['vorhaben.beseitigung_umfang']?.wert === 'Abbruch mit Ersatzbau';
  if (merkmale['Verfahren'] === 'verfahrensfrei' && WOHNGEBAEUDE.includes(merkmale['Gebäudeart'] ?? '') && (merkmale['Vorhaben'] === 'Errichtung' || ersatzbau)) {
    const pr = merkmale['Planungsrecht'];
    const mindestens =
      pr === 'Bebauungsplan'
        ? 'mindestens Genehmigungsfreistellung (§ 63)'
        : pr
          ? 'mindestens vereinfachtes Baugenehmigungsverfahren (§ 64)'
          : 'Genehmigungsfreistellung (§ 63) nur im Bebauungsplan, sonst mindestens vereinfachtes Baugenehmigungsverfahren (§ 64)';
    melde('Verfahren', `Verfahren „verfahrensfrei“ festgelegt, ${ersatzbau ? 'ein Ersatzbau für ein Wohngebäude' : 'ein neues Wohngebäude'} (${merkmale['Gebäudeart']}) ist aber nicht verfahrensfrei (§ 62 Abs. 1 BauO NRW) – ${mindestens}, bitte klären`);
  }
  const m = merkmale['Gebäudeklasse'];
  if (m && gk && !gk.klassen.includes(m)) {
    melde('Gebäudeklasse', `Gebäudeklasse ${m} festgelegt, nach dem Modell ${gk.klassen.length > 1 ? `${gk.klassen.slice(0, -1).join(', ')} oder ${gk.klassen.at(-1)}` : gk.klassen[0]} (${gk.gruende.join('; ')})`);
  }
  return { merkmale: out, texte, zu };
}
