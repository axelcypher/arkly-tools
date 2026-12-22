import type { Namensschema } from '../namensschema';
import { namensschemaAus } from '../namensschema';
import { VORGABE_OAP_PFAD } from '../projektdatei';
import { base64ToBytes, bytesToBase64, isTauri } from './files';
import { verbinde } from './projektordner';
import { APP_NAMEN } from '../appNamen';
import { logger } from './log';
import { vorDemSchliessen } from './rahmen';

const log = logger('konfig');

/**
 * Gemeinsame Einstellungen aller Apps in einem Konfigurationsordner, je Bereich eine JSON-Datei:
 *
 *   allgemein.json     Einstellungen aller Apps: Stammordner der Projekte, Ort neuer Projektdateien, Fotoordner
 *   <app>.json         Einstellungen einer App (z. B. projektordner.json: Struktur und Vorlagen-Presets)
 *
 * Zwei Arten der Installation, je Benutzer gewählt (Zeiger in %APPDATA%\arch-tools\konfig.json – derselbe Ort für
 * alle Apps, nie auf dem Netzlaufwerk):
 *
 *   Einzelplatz          Der Konfigurationsordner ist der lokale Ordner %APPDATA%\arch-tools selbst.
 *   Netzwerkinstallation Der Konfigurationsordner liegt auf einem Netzlaufwerk (NAS, Server); alle Rechner, die ihn
 *                        wählen, haben denselben Stand. Jede gelesene Datei wird lokal gespiegelt (netz-kopie). Ist das
 *                        Netzlaufwerk nicht erreichbar, lesen die Apps diese Kopie (Notbetrieb) und speichern keine
 *                        gemeinsamen Einstellungen – so überschreibt später niemand die Änderungen anderer.
 *
 * Was nur dem Benutzer gehört (z. B. „Zuletzt geöffnet“, angeheftete Projekte), liegt mit `{ lokal: true }` immer im
 * lokalen Ordner, nie im gemeinsamen (siehe `LOKALE_BEREICHE`). Fenster, Hell/Dunkel und Leistenbreiten speichern die
 * Apps ohnehin je Rechner im Browser-Speicher. Im Browser (ohne Dateizugriff) liegen alle Bereiche im lokalen Speicher.
 *
 * Mehrere Rechner: Ändern heißt frisch lesen, ändern und nur schreiben, wenn die Datei seitdem unverändert ist
 * (Vergleich und Ersetzen unter einer Sperrdatei, Rust `konfig_schreiben_wenn`); sonst von vorn.
 *
 * Änderungen meldet der Speicher selbst: Nach jedem Schreiben, das den Inhalt ändert, erfahren es alle Beobachter des
 * Bereichs (`konfigBeobachten`) in diesem Fenster und in den anderen Fenstern und Tabs desselben Programms. Andere
 * Rechner und eine Einzel-App neben Arkly erreicht das nicht – dafür liest das Fenster beobachtete Bereiche beim
 * Zurückkehren (Fokus) nach. Im Render: `useAllgemein`, `useKonfigBereich` (`konfigHooks.ts`).
 */

/** Büroangaben für Briefe, Deckblätter und LV; leer bzw. fehlend = nicht eingetragen */
export interface BueroProfil {
  /** Anschrift und Kontakt, mehrzeilig, ohne den Namen (der steht in `buero`) */
  anschrift?: string;
  /** Logo als Bilddatei (vollständiger Pfad) */
  logo?: string;
  /** Briefbogen als PDF (vollständiger Pfad) */
  briefbogen?: string;
  /** Fußzeile der Ausdrucke */
  fusszeile?: string;
}
const PROFIL_FELDER = ['anschrift', 'logo', 'briefbogen', 'fusszeile'] as const;

export interface AllgemeineEinstellungen {
  /** Stammordner, in denen die Projektordner liegen; der erste ist der Standard */
  projekte: string[];
  /** Ort einer neuen Projektdatei im Projektordner – Platzhalter {nummer}, {kurzname}, {jahr} */
  oapPfad: string;
  /** Ordner der Fotos im Projektordner (Entzerrung); wird rekursiv durchsucht */
  fotoordner: string;
  /** Name des Büros für den Kopf der Ausdrucke und Excel-Dateien (leer = ohne) */
  buero?: string;
  /** Kürzel der Mitarbeiter – Vorschläge für „Bearbeitung“ in den Stammdaten (leer = keine) */
  mitarbeiter?: string[];
  /**
   * Schema der Projektordner-Namen aus der Struktur der App „Projekt“, z. B. „{nummer} {kurzname}“ – damit alle
   * Apps Nummer und Kurzname gleich aus dem Ordnernamen ableiten (fehlt = bis zum ersten Leerzeichen die Nummer)
   */
  ordnerSchema?: string;
  /** Namensschema des Büros (Kürzel, Stellen im Dateinamen, Indizes) – Vorgabe für neue Projektdateien und Projekte ohne eigenes */
  namensschema?: Namensschema;
  /** Büroprofil: Anschrift, Logo, Briefbogen, Fußzeile (fehlt = nichts eingetragen) */
  bueroProfil?: BueroProfil;
  /** Umsatzsteuer in Prozent – Vorgabe nur für Neues (fehlt = `VORGABE_UMSATZSTEUER`) */
  umsatzsteuer?: number;
}

/** Umsatzsteuersatz in Prozent, solange das Büro nichts anderes einstellt (§ 12 Abs. 1 UStG) */
export const VORGABE_UMSATZSTEUER = 19;

export const VORGABE_ALLGEMEIN: AllgemeineEinstellungen = { projekte: [], oapPfad: VORGABE_OAP_PFAD, fotoordner: '09 Fotos' };

const ZEIGER = 'konfig';
const KOPIE = 'netz-kopie';
/** Bereiche, die immer je Benutzer im lokalen Ordner liegen – sie ziehen beim Wechsel nicht mit */
export const LOKALE_BEREICHE: readonly string[] = [ZEIGER, 'zuletzt', 'angeheftet', 'benutzer', 'rechner'];
const SPEICHER = (bereich: string) => `arch-tools:konfig:${bereich}`;
/** Nachricht an die anderen Fenster und Tabs: Der Ort hat sich geändert (Ereignis `storage`) */
const SIGNAL = 'arch-tools:konfig-ort';

export type KonfigModus = 'einzelplatz' | 'netzwerk';

export interface KonfigOrt {
  /** der Konfigurationsordner (bei einer Netzwerkinstallation der Ordner auf dem Netzlaufwerk) */
  ordner: string;
  /** der lokale Ordner mit dem Zeiger (%APPDATA%\arch-tools) */
  basis: string;
  modus: KonfigModus;
  /** Netzwerkinstallation, aber das Netzlaufwerk ist nicht erreichbar: gelesen wird die lokale Kopie, gespeichert nichts */
  notbetrieb: boolean;
  /** zuletzt gewählter Ordner einer Netzwerkinstallation (Vorschlag beim Wechsel; leer = keiner) */
  netzordner: string;
  /** true bei einer Netzwerkinstallation (ältere Bezeichnung) */
  gewaehlt: boolean;
}

/** Fehler beim Speichern, weil das Netzlaufwerk mit den Einstellungen nicht erreichbar ist */
export class KonfigNichtErreichbar extends Error {
  constructor(ordner: string) {
    super(`Das Netzlaufwerk mit den Einstellungen (${ordner}) ist nicht erreichbar – die Einstellungen sind nur lesbar, die Änderung wurde nicht gespeichert.`);
    this.name = 'KonfigNichtErreichbar';
  }
}

/** Der Zeiger auf den Speicherort ist da, lässt sich aber nicht lesen – welcher Ort gilt, ist unbekannt */
export class KonfigZeigerUnlesbar extends Error {
  constructor(grund: unknown) {
    super(`Der Speicherort der Einstellungen lässt sich nicht lesen (${grund instanceof Error ? grund.message : String(grund)}).`);
    this.name = 'KonfigZeigerUnlesbar';
  }
}

async function invoke<T>(befehl: string, args: Record<string, unknown> = {}): Promise<T> {
  const api = await import('@tauri-apps/api/core');
  return api.invoke<T>(befehl, args);
}

/** Inhalt einer Einstellungsdatei: Rohdaten (Base64, zum Vergleich vor dem Schreiben) und gelesener Wert */
interface Roh {
  b64: string;
  wert: unknown;
}

async function rohLesen(pfad: string): Promise<Roh | null> {
  const b64 = await invoke<string | null>('read_binary_file', { path: pfad });
  if (b64 == null) return null;
  try {
    return { b64, wert: JSON.parse(new TextDecoder('utf-8').decode(base64ToBytes(b64))) as unknown };
  } catch {
    throw new Error(`${pfad}: keine gültige Einstellungsdatei`);
  }
}

const kodiert = (wert: unknown) => bytesToBase64(new TextEncoder().encode(`${JSON.stringify(wert, null, 2)}\n`));

const datei = (ordner: string, bereich: string) => verbinde(ordner, `${bereich}.json`);
const istLokal = (bereich: string, o: KonfigOptionen) => !!o.lokal || LOKALE_BEREICHE.includes(bereich);

/* ---------- Ort und Zustand ---------- */

/** Rohinhalte zuletzt gelesener bzw. geschriebener Bereiche, aus denen es synchronen Zugriff gibt (`bueroName`, `benutzer`) */
const ALLGEMEIN = 'allgemein';
const BENUTZER = 'benutzer';
/** `undefined` = noch nicht gelesen, `null` = gibt es nicht */
let allgemeinRoh: unknown;
let benutzerRoh: unknown;

let ort: Promise<KonfigOrt | null> | null = null;
let zustand: KonfigOrt | null = null;
const beobachter = new Set<(o: KonfigOrt | null) => void>();
const nachWechsel = new Set<() => void>();
/** zuletzt gemeldeter Zustand – jede Änderung wird genau einmal gemeldet */
let gemeldet: string | undefined;
function melden() {
  const jetzt = JSON.stringify(zustand);
  if (jetzt === gemeldet) return;
  const erstes = gemeldet === undefined;
  gemeldet = jetzt;
  beobachteterStand.clear();
  beobachter.forEach((f) => f(zustand));
  if (!erstes) nachWechsel.forEach((f) => f());
}

/** Zeiger aus Rohdaten; ältere Fassungen kennen nur `ordner` (gesetzt = Netzwerkinstallation) */
export function zeigerAus(roh: unknown): { modus: KonfigModus; ordner: string; netzordner: string } {
  const z = (roh && typeof roh === 'object' ? roh : {}) as Record<string, unknown>;
  const ordner = typeof z.ordner === 'string' ? z.ordner.trim() : '';
  const netzordner = typeof z.netzordner === 'string' ? z.netzordner.trim() : '';
  const modus: KonfigModus = z.modus === 'einzelplatz' ? 'einzelplatz' : ordner ? 'netzwerk' : 'einzelplatz';
  return modus === 'netzwerk' && ordner ? { modus, ordner, netzordner: ordner } : { modus: 'einzelplatz', ordner: '', netzordner: netzordner || ordner };
}

/** Ordner erreichbar? (Rust mit Zeitlimit – ein getrenntes Netzlaufwerk darf die App nicht aufhalten) */
const erreichbar = (pfad: string) => invoke<boolean>('ordner_erreichbar', { pfad }).catch(() => false);

const ZEIGER_VERSUCHE = 3;
const ZEIGER_PAUSE_MS = 150;
/**
 * Zeiger lesen. Nur „gibt es nicht“ heißt Einzelplatz: Ist die Datei kurz gesperrt, hilft ein neuer Versuch; bleibt sie
 * unlesbar, ist der Ort unbekannt – sonst landeten Änderungen einen Tag lang still auf diesem Rechner statt im Netzordner.
 */
async function zeigerLesen(basis: string): Promise<unknown> {
  for (let versuch = 1; ; versuch++) {
    try {
      const wert = (await rohLesen(datei(basis, ZEIGER)))?.wert ?? null;
      if (wert !== null && (typeof wert !== 'object' || Array.isArray(wert))) throw new Error(`${datei(basis, ZEIGER)}: keine gültige Einstellungsdatei`);
      return wert;
    } catch (e) {
      if (versuch >= ZEIGER_VERSUCHE) throw new KonfigZeigerUnlesbar(e);
      await new Promise((r) => setTimeout(r, ZEIGER_PAUSE_MS));
    }
  }
}

let fensterGebunden = false;
function fensterBinden() {
  if (fensterGebunden || typeof window === 'undefined') return;
  fensterGebunden = true;
  // ein anderes Fenster oder ein anderer Tab hat den Ort gewechselt
  window.addEventListener('storage', (e) => {
    if (e.key !== SIGNAL) return;
    ort = null;
    gespiegelt.clear();
    herkunft = null;
    void konfigOrt().catch(() => undefined);
  });
}

/** Wo die Einstellungen liegen; `null` im Browser */
export function konfigOrt(): Promise<KonfigOrt | null> {
  if (!isTauri()) return Promise.resolve(null);
  fensterBinden();
  ort ??= (async () => {
    const basis = await invoke<string>('konfig_basis');
    const z = zeigerAus(await zeigerLesen(basis));
    const netz = z.modus === 'netzwerk';
    const notbetrieb = netz && !(await erreichbar(z.ordner));
    const o: KonfigOrt = { ordner: netz ? z.ordner : basis, basis, modus: z.modus, notbetrieb, netzordner: z.netzordner, gewaehlt: netz };
    zustand = o;
    if (netz && !notbetrieb) void kopieAuffrischen(o);
    melden();
    return o;
  })();
  ort.catch(() => {
    ort = null;
  });
  return ort;
}

/** Änderungen des Orts bzw. Zustands (Wechsel, Notbetrieb, wieder erreichbar) verfolgen; liefert das Abmelden */
export function konfigOrtBeobachten(f: (o: KonfigOrt | null) => void): () => void {
  beobachter.add(f);
  return () => beobachter.delete(f);
}

/**
 * Nach einem Wechsel des Orts (auch in einem anderen Fenster), beim Wegfall des Netzlaufwerks und wenn es wieder
 * erreichbar ist: zwischengespeicherte Einstellungen neu lesen. Nicht beim ersten Lesen des Orts. Liefert das Abmelden.
 */
export function konfigNeuLesen(f: () => void): () => void {
  nachWechsel.add(f);
  return () => nachWechsel.delete(f);
}

/* ---------- Änderungen einzelner Bereiche melden (alle Fenster und Tabs) ---------- */

/** Nachricht an die anderen Fenster und Tabs: Bereiche wurden geändert (Ereignis `storage`) */
const AENDERUNG = 'arch-tools:konfig-geaendert';
const bereichBeobachter = new Map<string, Set<() => void>>();
let aenderungGebunden = false;

/**
 * Inhalt je Bereich, den die Beobachter kennen (Rohtext; null = gibt es nicht): der erste gelesene Stand nach der
 * letzten Meldung. Weicht er beim Nachlesen ab, hat ein anderer Rechner bzw. eine andere App geschrieben.
 */
const beobachteterStand = new Map<string, string | null>();
/**
 * Bereiche, deren letztes Lesen gescheitert ist (Datei kurz gesperrt, Netz weg): Ihre Leser stehen noch auf den Vorgaben,
 * einen Stand zum Vergleichen gibt es nicht. Das nächste gelungene Lesen (spätestens beim Zurückkehren) meldet es ihnen;
 * nur in diesem Fenster – die anderen hatten den Lesefehler nicht.
 */
const gescheitert = new Set<string>();

function bereicheMelden(bereiche: readonly string[]) {
  for (const b of new Set(bereiche)) {
    beobachteterStand.delete(b);
    // ein Fehler in einem Beobachter darf ein gelungenes Schreiben nicht scheitern lassen
    for (const f of [...(bereichBeobachter.get(b) ?? [])]) {
      try {
        f();
      } catch (e) {
        log.error(`Beobachter der Einstellungen „${b}“ fehlgeschlagen`, e);
      }
    }
  }
}

/** höchstens so oft liest ein Fenster beim Zurückkehren nach (Netzlaufwerk) */
export const NACHLESEN_ABSTAND_MS = 30_000;
let nachgelesen = Date.now();

/** beobachtete Bereiche nachlesen und melden, was ein anderer Rechner bzw. eine andere App geändert hat */
async function nachlesen(): Promise<void> {
  if (Date.now() - nachgelesen < NACHLESEN_ABSTAND_MS) return;
  nachgelesen = Date.now();
  const o = await konfigOrt();
  // im Notbetrieb gilt die Kopie; ist das Laufwerk wieder da, wird ohnehin alles neu gelesen
  if (o?.notbetrieb) return;
  const geaendert: string[] = [];
  for (const [b, f] of bereichBeobachter) {
    if (!f.size || !(beobachteterStand.has(b) || gescheitert.has(b))) continue;
    try {
      if (gescheitert.has(b)) {
        await konfigLesen(b);
        continue;
      }
      const neu = o ? ((await lesenMitOrt(o, b, {}))?.b64 ?? null) : browserText(b, {});
      if (beobachteterStand.has(b) && neu !== beobachteterStand.get(b)) geaendert.push(b);
    } catch (e) {
      // ein unlesbarer Bereich hält die anderen nicht auf; seine Leser melden den Fehler selbst
      log.debug(`Einstellungen „${b}“ nicht nachgelesen`, e);
    }
  }
  if (geaendert.length) konfigGeaendertMelden(geaendert);
}
const beimZurueckkehren = () => {
  if (document.visibilityState === 'hidden') return;
  void nachlesen().catch((e) => log.debug('Einstellungen nicht nachgelesen', e));
};

function aenderungBinden() {
  if (aenderungGebunden || typeof window === 'undefined') return;
  aenderungGebunden = true;
  window.addEventListener('focus', beimZurueckkehren);
  document.addEventListener('visibilitychange', beimZurueckkehren);
  window.addEventListener('storage', (e) => {
    if (e.key !== AENDERUNG || !e.newValue) return;
    let b: unknown;
    try {
      b = (JSON.parse(e.newValue) as { bereiche?: unknown }).bereiche;
    } catch {
      return; // fremde Nachricht – nichts zu tun
    }
    if (Array.isArray(b)) bereicheMelden(b.filter((x): x is string => typeof x === 'string'));
  });
}

/**
 * Änderungen eines Bereichs verfolgen: nach jedem Schreiben, das ihn ändert (in diesem Fenster, einem anderen Fenster
 * oder Tab), und wenn das Nachlesen beim Zurückkehren eine Änderung von anderswo findet. Der Beobachter liest den Bereich
 * dann neu. Er schreibt ihn nicht zurück – täte er es, meldet erst ein geänderter Inhalt wieder. Liefert das Abmelden.
 */
export function konfigBeobachten(bereich: string, f: () => void): () => void {
  aenderungBinden();
  let s = bereichBeobachter.get(bereich);
  if (!s) bereichBeobachter.set(bereich, (s = new Set()));
  s.add(f);
  return () => s.delete(f);
}

/**
 * Bereiche als geändert melden: in diesem Fenster sofort, in den anderen über den Browser-Speicher. Das Schreiben meldet
 * selbst – von Hand nur nach Schreibvorgängen mit `still`.
 */
export function konfigGeaendertMelden(bereiche: readonly string[]): void {
  bereicheMelden(bereiche);
  try {
    localStorage.setItem(AENDERUNG, JSON.stringify({ bereiche, zeit: Date.now(), zufall: Math.random() }));
  } catch {
    // ohne Speicher erfahren es nur die Beobachter dieses Fensters
  }
}

/** Netzlaufwerk erneut prüfen (nach „Erneut versuchen“) */
export async function konfigOrtNeuPruefen(): Promise<KonfigOrt | null> {
  ort = null;
  return konfigOrt();
}

/** Netzlaufwerk während der Arbeit weggefallen: auf die lokale Kopie umschalten (nur, wenn `o` noch gilt) */
function inNotbetrieb(o: KonfigOrt) {
  if (!zustand || zustand.notbetrieb || zustand.modus !== o.modus || !gleicherPfad(zustand.ordner, o.ordner)) return;
  zustand = { ...o, notbetrieb: true };
  ort = Promise.resolve(zustand);
  melden();
}

/* ---------- Lokale Kopie einer Netzwerkinstallation ---------- */

/**
 * Herkunft der Kopie (`netz-kopie/.herkunft.json`): aus welchem Netzordner sie stammt und welche Bereiche darin von
 * dort sind. Nach einem Wechsel des Netzordners gilt eine Kopie anderer Herkunft im Notbetrieb nicht – sonst läsen die
 * Apps fremde, veraltete Einstellungen. Gelöscht wird dafür nichts.
 */
interface Herkunft {
  ordner: string;
  bereiche: string[];
}
const HERKUNFT = '.herkunft';

const gespiegelt = new Map<string, string>();
let herkunft: Herkunft | null = null;
let spiegelKette: Promise<unknown> = Promise.resolve();

async function herkunftLesen(basis: string): Promise<Herkunft | null> {
  const roh = (await rohLesen(datei(verbinde(basis, KOPIE), HERKUNFT)).catch(() => null))?.wert as Partial<Herkunft> | undefined;
  return roh && typeof roh.ordner === 'string' && Array.isArray(roh.bereiche) ? { ordner: roh.ordner, bereiche: roh.bereiche.filter((b): b is string => typeof b === 'string') } : null;
}

/** einen gelesenen Bereich lokal spiegeln (nacheinander, damit die Herkunft stimmt) */
function spiegeln(o: KonfigOrt, bereich: string, b64: string): Promise<void> {
  if (o.modus !== 'netzwerk' || gespiegelt.get(bereich) === b64) return Promise.resolve();
  const p = spiegelKette.then(async () => {
    const kopie = verbinde(o.basis, KOPIE);
    herkunft ??= await herkunftLesen(o.basis);
    if (!herkunft || !gleicherPfad(herkunft.ordner, o.ordner)) {
      // neue Herkunft: erst vermerken, dann gelten die alten Dateien nicht mehr
      herkunft = { ordner: o.ordner, bereiche: [] };
      await invoke<void>('write_binary_file', { path: datei(kopie, HERKUNFT), contentsBase64: kodiert(herkunft) });
    }
    await invoke<void>('write_binary_file', { path: datei(kopie, bereich), contentsBase64: b64 });
    gespiegelt.set(bereich, b64);
    if (!herkunft.bereiche.includes(bereich)) {
      // frisch lesen und vereinigen: ein anderes Fenster kann inzwischen eigene Bereiche eingetragen haben
      const aufPlatte = await herkunftLesen(o.basis);
      const dazu = aufPlatte && gleicherPfad(aufPlatte.ordner, o.ordner) ? aufPlatte.bereiche : [];
      herkunft = { ordner: o.ordner, bereiche: [...new Set([...herkunft.bereiche, ...dazu, bereich])] };
      await invoke<void>('write_binary_file', { path: datei(kopie, HERKUNFT), contentsBase64: kodiert(herkunft) });
    }
  });
  // die Kopie ist nur für den Notbetrieb; misslingt sie, bleibt der vorige Stand
  spiegelKette = p.catch(() => undefined);
  return p.catch(() => undefined);
}

/** Bereich aus der lokalen Kopie (Notbetrieb) – nur, wenn er vom gewählten Netzordner stammt */
async function kopieLesen(o: KonfigOrt, bereich: string): Promise<Roh | null> {
  const h = herkunft ?? (await herkunftLesen(o.basis));
  if (!h || !gleicherPfad(h.ordner, o.ordner) || !h.bereiche.includes(bereich)) return null;
  return rohLesen(datei(verbinde(o.basis, KOPIE), bereich));
}

/** alle gemeinsamen Bereiche des Netzlaufwerks lokal spiegeln (einmal je Sitzung im Hintergrund) */
async function kopieAuffrischen(o: KonfigOrt): Promise<void> {
  try {
    for (const name of await invoke<string[]>('konfig_dateien', { ordner: o.ordner })) {
      const bereich = name.replace(/\.json$/, '');
      if (LOKALE_BEREICHE.includes(bereich)) continue;
      const b64 = await invoke<string | null>('read_binary_file', { path: verbinde(o.ordner, name) });
      if (b64 != null) await spiegeln(o, bereich, b64);
    }
  } catch {
    // nächster Versuch beim nächsten Start; einzelne Bereiche spiegelt schon das Lesen
  }
}

/* ---------- Lesen und Schreiben ---------- */

export interface KonfigOptionen {
  /** nur für diesen Benutzer auf diesem Rechner (%APPDATA%\arch-tools), nicht im gemeinsamen Ordner */
  lokal?: boolean;
  /** die Änderung nicht melden – etwa beim Übernehmen alter Werte vor dem ersten Lesen oder wenn danach gesammelt gemeldet wird */
  still?: boolean;
}

/**
 * Nummer des zuletzt begonnenen Lesens bzw. beendeten Schreibens und je Bereich die des gemerkten Stands: Ein vor einer
 * Änderung begonnenes, langsames Lesen (Netzlaufwerk) überholt den neueren Stand nicht.
 */
let vorgaenge = 0;
const gemerkt = new Map<string, number>();

/** Rohtext gelesen bzw. geschrieben: Stand für das Nachlesen und für `bueroName` & Co. (immer derselbe Inhalt) */
function standMerken(bereich: string, optionen: KonfigOptionen, text: string | null, wert: unknown, nr: number) {
  if (optionen.lokal && !LOKALE_BEREICHE.includes(bereich)) return;
  // wer noch auf dem Lesefehler steht, liest jetzt neu – gleich, welcher Aufrufer den Bereich wieder lesen konnte
  if (gescheitert.delete(bereich)) queueMicrotask(() => bereicheMelden([bereich]));
  if (nr < (gemerkt.get(bereich) ?? 0)) return;
  gemerkt.set(bereich, nr);
  if (!beobachteterStand.has(bereich)) beobachteterStand.set(bereich, text);
  if (bereich === ALLGEMEIN) allgemeinRoh = wert;
  else if (bereich === BENUTZER) benutzerRoh = wert;
}

/** nach dem Schreiben: melden, wenn sich der Inhalt geändert hat (gleicher Inhalt meldet nicht – so entstehen keine Schleifen) */
function nachSchreiben(bereich: string, optionen: KonfigOptionen, vorher: unknown, nachher: unknown) {
  if (optionen.lokal && !LOKALE_BEREICHE.includes(bereich)) return;
  if (!optionen.still && konfigStand(vorher) !== konfigStand(nachher)) konfigGeaendertMelden([bereich]);
}

const schluessel = (bereich: string, o: KonfigOptionen) => (istLokal(bereich, o) ? `arch-tools:lokal:${bereich}` : SPEICHER(bereich));

function browserText(bereich: string, optionen: KonfigOptionen): string | null {
  try {
    return localStorage.getItem(schluessel(bereich, optionen)) || null;
  } catch {
    return null;
  }
}

function browserLesen(bereich: string, optionen: KonfigOptionen): unknown {
  const nr = ++vorgaenge;
  const text = browserText(bereich, optionen);
  let wert: unknown = null;
  try {
    wert = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    // unbrauchbarer Inhalt zählt im Browser wie keiner
  }
  standMerken(bereich, optionen, text, wert, nr);
  return wert;
}

/** Rohinhalt eines Bereichs mit Ort (Desktop) */
async function lesenMitOrt(o: KonfigOrt, bereich: string, optionen: KonfigOptionen): Promise<Roh | null> {
  const nr = ++vorgaenge;
  const r = await lesenVonPlatte(o, bereich, optionen);
  standMerken(bereich, optionen, r?.b64 ?? null, r?.wert ?? null, nr);
  return r;
}

async function lesenVonPlatte(o: KonfigOrt, bereich: string, optionen: KonfigOptionen): Promise<Roh | null> {
  if (istLokal(bereich, optionen)) return rohLesen(datei(o.basis, bereich));
  if (o.notbetrieb) return kopieLesen(o, bereich);
  let r: Roh | null;
  try {
    r = await rohLesen(datei(o.ordner, bereich));
  } catch (e) {
    if (o.modus !== 'netzwerk' || (await erreichbar(o.ordner))) throw e;
    inNotbetrieb(o);
    return kopieLesen(o, bereich);
  }
  if (r) {
    void spiegeln(o, bereich, r.b64);
    return r;
  }
  // „gibt es nicht“ kann bei einem getrennten Laufwerk auch „Pfad nicht gefunden“ heißen – dann nicht die Vorgaben
  if (o.modus === 'netzwerk' && !(await erreichbar(o.ordner))) {
    inNotbetrieb(o);
    return kopieLesen(o, bereich);
  }
  return null;
}

/** Ziel einer Schreibung (Desktop); im Notbetrieb nicht für gemeinsame Bereiche */
function schreibziel(o: KonfigOrt, bereich: string, optionen: KonfigOptionen): string {
  if (istLokal(bereich, optionen)) return datei(o.basis, bereich);
  if (o.notbetrieb) throw new KonfigNichtErreichbar(o.ordner);
  return datei(o.ordner, bereich);
}

/** Schreibfehler auf dem Netzlaufwerk: Ist es weg, Notbetrieb und klare Meldung */
async function schreibfehler(o: KonfigOrt, bereich: string, optionen: KonfigOptionen, e: unknown): Promise<never> {
  if (!istLokal(bereich, optionen) && o.modus === 'netzwerk' && !(await erreichbar(o.ordner))) {
    inNotbetrieb(o);
    throw new KonfigNichtErreichbar(o.ordner);
  }
  throw e;
}

/** Rohinhalt eines Bereichs; `null`, wenn es ihn (noch) nicht gibt */
export async function konfigLesen(bereich: string, optionen: KonfigOptionen = {}): Promise<unknown> {
  try {
    const o = await konfigOrt();
    if (!o) return browserLesen(bereich, optionen);
    return (await lesenMitOrt(o, bereich, optionen))?.wert ?? null;
  } catch (e) {
    if (!optionen.lokal || LOKALE_BEREICHE.includes(bereich)) gescheitert.add(bereich);
    throw e;
  }
}

/**
 * Schreiben nacheinander: Zwei Änderungen kurz hintereinander (Lesen, Ändern, Schreiben) dürfen sich nicht
 * überholen – sonst ginge die erste verloren.
 */
let kette: Promise<unknown> = Promise.resolve();
function nacheinander<T>(f: () => Promise<T>): Promise<T> {
  const p = kette.then(f, f);
  kette = p.catch(() => undefined);
  return p;
}

/**
 * laufende Schreibvorgänge der Einstellungen vor Schließen, Andocken und Update-Neustart abwarten (für alle Apps). Meldet
 * nie „nicht gespeichert“: Ein gescheiterter Schreibvorgang wird schon seinem Aufrufer gemeldet, „Erneut versuchen“
 * würde ihn nicht wiederholen, und ein gemerkter Fehler blockierte jedes spätere Schließen.
 */
export async function konfigSchreibenAbwarten(): Promise<void> {
  // so lange, bis keine neuen Schreibvorgänge mehr dazukommen (etwa aus der Vorbereitung einer App)
  let k: Promise<unknown>;
  do {
    k = kette;
    await k;
  } while (k !== kette);
}
vorDemSchliessen(konfigSchreibenAbwarten);

/** Bereich schreiben (ganz ersetzen) */
export function konfigSchreiben(bereich: string, wert: unknown, optionen: KonfigOptionen = {}): Promise<void> {
  return nacheinander(() => schreibenJetzt(bereich, wert, optionen));
}

function browserSchreiben(bereich: string, optionen: KonfigOptionen, wert: unknown) {
  // ganz ohne Browser-Speicher (Skripte, Tests in Node) gibt es nichts zu speichern
  if (typeof localStorage === 'undefined') return;
  const text = JSON.stringify(wert);
  try {
    localStorage.setItem(schluessel(bereich, optionen), text);
  } catch (e) {
    // voll oder gesperrt: melden wie auf dem Desktop – sonst hielte der Aufrufer die Änderung für gespeichert
    log.warn(`Einstellungen „${bereich}“ nicht gespeichert`, e);
    throw new Error('Die Einstellungen ließen sich nicht speichern: Der Speicher des Browsers ist voll oder gesperrt.', { cause: e });
  }
  standMerken(bereich, optionen, text, wert, ++vorgaenge);
}

async function schreibenJetzt(bereich: string, wert: unknown, optionen: KonfigOptionen = {}): Promise<void> {
  const o = await konfigOrt();
  if (!o) {
    const vorher = browserLesen(bereich, optionen);
    browserSchreiben(bereich, optionen, wert);
    nachSchreiben(bereich, optionen, vorher, wert);
    return;
  }
  // auch das Ersetzen unter der Sperre: Es darf eine laufende Änderung eines anderen Rechners nicht überholen
  for (let i = 0; i < VERSUCHE; i++) {
    schreibziel(o, bereich, optionen);
    const roh = await lesenMitOrt(o, bereich, optionen);
    if (await schreibenWenn(o, bereich, optionen, roh, wert)) {
      nachSchreiben(bereich, optionen, roh?.wert ?? null, wert);
      return;
    }
  }
  throw new Error(`Einstellungen „${bereich}“ werden gerade von mehreren Rechnern zugleich geändert – bitte erneut versuchen.`);
}

/** Schreiben, wenn die Datei noch `erwartet` enthält (Desktop); false, wenn ein anderer Rechner dazwischen schrieb */
async function schreibenWenn(o: KonfigOrt, bereich: string, optionen: KonfigOptionen, erwartet: Roh | null, wert: unknown): Promise<boolean> {
  const pfad = schreibziel(o, bereich, optionen);
  const b64 = kodiert(wert);
  let ok = false;
  try {
    ok = await invoke<boolean>('konfig_schreiben_wenn', { pfad, erwartetBase64: erwartet?.b64 ?? null, contentsBase64: b64 });
  } catch (e) {
    await schreibfehler(o, bereich, optionen, e);
  }
  if (ok) standMerken(bereich, optionen, b64, wert, ++vorgaenge);
  if (ok && !istLokal(bereich, optionen)) void spiegeln(o, bereich, b64);
  return ok;
}

/** so oft wird eine Änderung neu angesetzt, wenn andere Rechner dazwischen schreiben */
const VERSUCHE = 5;

/**
 * Bereich gezielt ändern: frisch lesen, `aendern` anwenden, schreiben – nacheinander mit anderen Änderungen dieses
 * Fensters. Hat ein anderer Rechner die Datei inzwischen geändert, wird neu gelesen und `aendern` erneut angewandt
 * (`aendern` muss deshalb ohne Nebenwirkungen sein). Wirft `aendern`, wird nichts geschrieben. Die Änderung wird
 * gemeldet (`konfigBeobachten`), außer mit `still`.
 */
export function konfigAendern<T>(bereich: string, aendern: (roh: unknown) => T, optionen: KonfigOptionen = {}): Promise<T> {
  return nacheinander(async () => {
    const o = await konfigOrt();
    if (!o) {
      const vorher = browserLesen(bereich, optionen);
      const neu = aendern(vorher);
      browserSchreiben(bereich, optionen, neu);
      nachSchreiben(bereich, optionen, vorher, neu);
      return neu;
    }
    for (let i = 0; i < VERSUCHE; i++) {
      const roh = await lesenMitOrt(o, bereich, optionen);
      const neu = aendern(roh?.wert ?? null);
      if (await schreibenWenn(o, bereich, optionen, roh, neu)) {
        nachSchreiben(bereich, optionen, roh?.wert ?? null, neu);
        return neu;
      }
    }
    throw new Error(`Einstellungen „${bereich}“ werden gerade von mehreren Rechnern zugleich geändert – bitte erneut versuchen.`);
  });
}

/** Stand eines Bereichs zum Vergleich vor dem Schreiben: sein Inhalt als JSON-Text; null, wenn es ihn nicht gibt */
export const konfigStand = (roh: unknown): string | null => (roh == null ? null : JSON.stringify(roh));

export type KonfigSchreibErgebnis = { ok: true; stand: string | null } | { ok: false; aktuell: unknown };

/**
 * Bereich nur schreiben, wenn er seit dem Lesen unverändert ist (`stand` aus `konfigStand`) – sonst nichts schreiben
 * und den aktuellen Inhalt liefern. Verhindert, dass zwei Rechner mit offener App sich gegenseitig Änderungen
 * überschreiben („letzter Schreiber gewinnt“). Liefert beim Gelingen den neuen Stand.
 */
export function konfigSchreibenWennUnveraendert(bereich: string, wert: unknown, stand: string | null, optionen: KonfigOptionen = {}): Promise<KonfigSchreibErgebnis> {
  return nacheinander(async () => {
    const o = await konfigOrt();
    if (!o) {
      const aktuell = browserLesen(bereich, optionen);
      if (konfigStand(aktuell) !== stand) return { ok: false, aktuell };
      browserSchreiben(bereich, optionen, wert);
      nachSchreiben(bereich, optionen, aktuell, wert);
      return { ok: true, stand: konfigStand(wert) };
    }
    const roh = await lesenMitOrt(o, bereich, optionen);
    if (konfigStand(roh?.wert ?? null) !== stand || !(await schreibenWenn(o, bereich, optionen, roh, wert))) {
      return { ok: false, aktuell: (await lesenMitOrt(o, bereich, optionen))?.wert ?? null };
    }
    nachSchreiben(bereich, optionen, roh?.wert ?? null, wert);
    return { ok: true, stand: konfigStand(wert) };
  });
}

/* ---------- Wechsel zwischen Einzelplatz und Netzwerkinstallation ---------- */

export interface KonfigZiel {
  modus: KonfigModus;
  /** Ordner auf dem Netzlaufwerk (nur bei einer Netzwerkinstallation) */
  ordner?: string;
}

export interface KonfigZielPruefung {
  /** der Ordner, in den die Einstellungen kämen */
  ordner: string;
  /** ist der Ordner erreichbar? */
  erreichbar: boolean;
  /** derselbe Ordner wie jetzt – es zieht nichts um */
  gleich: boolean;
  /** gemeinsame Bereiche, die dort schon liegen */
  vorhanden: string[];
}

const bereicheIn = async (ordner: string) => (await invoke<string[]>('konfig_dateien', { ordner })).map((n) => n.replace(/\.json$/, '')).filter((b) => !LOKALE_BEREICHE.includes(b));

/** derselbe Ordner? (Windows: ohne Rücksicht auf Groß-/Kleinschreibung und Schrägstrich am Ende) */
export const gleicherPfad = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

/** dieselbe Datei? Schreibweise und Art des Trenners zählen nicht (Windows); null: noch keine Datei */
export const gleicheDatei = (a: string | null, b: string): boolean => a !== null && gleicherPfad(a.replace(/\\/g, '/'), b.replace(/\\/g, '/'));

function zielOrdner(o: Pick<KonfigOrt, 'basis'>, ziel: KonfigZiel): string {
  if (ziel.modus === 'einzelplatz') return o.basis;
  const p = ziel.ordner?.trim() ?? '';
  if (!p) throw new Error('Für die Netzwerkinstallation bitte einen Ordner auf dem Netzlaufwerk wählen.');
  if (gleicherPfad(p, o.basis) || gleicherPfad(p, verbinde(o.basis, KOPIE))) throw new Error('Dieser Ordner liegt auf diesem Rechner – dafür „Einzelplatz“ wählen.');
  return p;
}

/** Vor dem Wechsel: Wohin, erreichbar, was liegt dort schon? `null` im Browser */
export async function konfigZielPruefen(ziel: KonfigZiel): Promise<KonfigZielPruefung | null> {
  const o = await konfigOrt();
  if (!o) return null;
  const ordner = zielOrdner(o, ziel);
  const gleich = gleicherPfad(ordner, o.ordner) && ziel.modus === o.modus;
  if (!(await erreichbar(ordner))) return { ordner, erreichbar: false, gleich, vorhanden: [] };
  return { ordner, erreichbar: true, gleich, vorhanden: gleich ? [] : await bereicheIn(ordner) };
}

/** Was mit Einstellungen geschieht, die am Ziel schon liegen */
export type KonfigUmzug = 'uebernehmen' | 'ersetzen';

export interface KonfigWechselErgebnis {
  /** Bereiche, die mitgenommen wurden */
  kopiert: string[];
  /** Bereiche am Ziel, die vor dem Ersetzen gesichert wurden (`<bereich>.json.vor-umzug-JJJJ-MM-TT-hhmmss`) */
  gesichert: string[];
}

const vorWechsel = new Set<() => Promise<void> | void>();
/** Vor einem Wechsel ausführen (z. B. ausstehende Änderungen speichern); liefert das Abmelden */
export function konfigVorWechsel(f: () => Promise<void> | void): () => void {
  vorWechsel.add(f);
  return () => vorWechsel.delete(f);
}

const zweistellig = (n: number) => String(n).padStart(2, '0');
const zeitstempel = (d: Date) =>
  `${d.getFullYear()}-${zweistellig(d.getMonth() + 1)}-${zweistellig(d.getDate())}-${zweistellig(d.getHours())}${zweistellig(d.getMinutes())}${zweistellig(d.getSeconds())}`;

/**
 * Zwischen Einzelplatz und Netzwerkinstallation wechseln bzw. einen anderen Netzordner wählen. Die gemeinsamen
 * Bereiche ziehen mit (im Notbetrieb aus der lokalen Kopie): Was am Ziel fehlt, wird immer hinübergenommen; was dort
 * schon liegt, gilt bei „uebernehmen“ und wird bei „ersetzen“ nach einer Sicherung überschrieben. Gelöscht wird
 * nichts – auch der bisherige Ordner bleibt, wie er ist. Danach gilt der neue Ort in allen Fenstern.
 */
export async function konfigOrtWechseln(ziel: KonfigZiel, umzug: KonfigUmzug): Promise<KonfigWechselErgebnis> {
  for (const f of vorWechsel) await f();
  return nacheinander(async () => {
    const o = await konfigOrt();
    if (!o) return { kopiert: [], gesichert: [] };
    const nach = zielOrdner(o, ziel);
    const ergebnis: KonfigWechselErgebnis = { kopiert: [], gesichert: [] };
    if (!gleicherPfad(nach, o.ordner)) {
      if (!(await erreichbar(nach))) throw new Error(`${nach} ist nicht erreichbar – es wurde nichts geändert.`);
      const von = o.notbetrieb ? verbinde(o.basis, KOPIE) : o.ordner;
      const dort = new Set(await bereicheIn(nach));
      const stempel = zeitstempel(new Date());
      // im Notbetrieb nur, was in der Kopie wirklich vom gewählten Netzordner stammt
      const h = o.notbetrieb ? await herkunftLesen(o.basis) : null;
      const quelle = o.notbetrieb ? (h && gleicherPfad(h.ordner, o.ordner) ? h.bereiche.filter((b) => !LOKALE_BEREICHE.includes(b)) : []) : await bereicheIn(von);
      for (const b of quelle) {
        if (dort.has(b) && umzug === 'uebernehmen') continue;
        const inhalt = await invoke<string | null>('read_binary_file', { path: datei(von, b) });
        if (inhalt == null) continue;
        // unter der Sperre und nur auf den gesicherten Stand: Am Ziel arbeiten womöglich schon andere Rechner
        for (let versuch = 1; ; versuch++) {
          const alt = await invoke<string | null>('read_binary_file', { path: datei(nach, b) });
          if (alt === inhalt || (alt != null && umzug === 'uebernehmen')) break;
          if (alt != null) {
            // nie eine frühere Sicherung überschreiben (zweites Ersetzen in derselben Sekunde: mit Zähler)
            let sicherung = verbinde(nach, `${b}.json.vor-umzug-${stempel}`);
            for (let n = 2; (await invoke<string | null>('read_binary_file', { path: sicherung })) != null; n++) sicherung = verbinde(nach, `${b}.json.vor-umzug-${stempel}-${n}`);
            await invoke<void>('write_binary_file', { path: sicherung, contentsBase64: alt });
            if (!ergebnis.gesichert.includes(b)) ergebnis.gesichert.push(b);
          }
          if (await invoke<boolean>('konfig_schreiben_wenn', { pfad: datei(nach, b), erwartetBase64: alt, contentsBase64: inhalt })) {
            ergebnis.kopiert.push(b);
            break;
          }
          if (versuch >= VERSUCHE) throw new Error(`„${bereichName(b)}“ wird am neuen Ort gerade von einem anderen Rechner geändert – bitte erneut versuchen. Der Speicherort ist unverändert.`);
        }
      }
    }
    const zeiger = ziel.modus === 'netzwerk' ? { modus: 'netzwerk', ordner: nach } : { modus: 'einzelplatz', ordner: '', netzordner: o.modus === 'netzwerk' ? o.ordner : o.netzordner };
    await invoke<void>('write_binary_file', { path: datei(o.basis, ZEIGER), contentsBase64: kodiert(zeiger) });
    await neuerOrtGilt();
    return ergebnis;
  });
}

/** nach dem Schreiben des Zeigers: Ort neu lesen und den anderen Fenstern melden */
async function neuerOrtGilt() {
  gespiegelt.clear();
  herkunft = null;
  ort = null;
  await konfigOrt();
  try {
    localStorage.setItem(SIGNAL, String(Date.now()));
  } catch {
    // ohne Speicher erfahren andere Fenster den Wechsel beim nächsten Start
  }
}

/**
 * Speicherort neu festlegen, wenn der Zeiger unlesbar ist (`KonfigZeigerUnlesbar`): Er wird gesichert
 * (`konfig.json.defekt-…`) und neu geschrieben. Einstellungen werden dabei nicht kopiert und nicht verändert – es gilt,
 * was am gewählten Ort liegt. Ist der Zeiger inzwischen wieder lesbar, geschieht nichts (`false`).
 */
export async function konfigZeigerNeu(ziel: KonfigZiel): Promise<boolean> {
  return nacheinander(async () => {
    if (!isTauri()) return false;
    ort = null;
    try {
      await konfigOrt();
      return false;
    } catch (e) {
      if (!(e instanceof KonfigZeigerUnlesbar)) throw e;
    }
    const basis = await invoke<string>('konfig_basis');
    const ordner = zielOrdner({ basis }, ziel);
    if (ziel.modus === 'netzwerk' && !(await erreichbar(ordner))) throw new Error(`${ordner} ist nicht erreichbar – es wurde nichts geändert.`);
    const alt = await invoke<string | null>('read_binary_file', { path: datei(basis, ZEIGER) });
    if (alt != null) await invoke<void>('write_binary_file', { path: verbinde(basis, `${ZEIGER}.json.defekt-${zeitstempel(new Date())}`), contentsBase64: alt });
    await invoke<void>('write_binary_file', { path: datei(basis, ZEIGER), contentsBase64: kodiert(ziel.modus === 'netzwerk' ? { modus: 'netzwerk', ordner } : { modus: 'einzelplatz', ordner: '' }) });
    await neuerOrtGilt();
    return true;
  });
}

const texte = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()))] : []);

/* ---------- Gemeinsame Einstellungen aller Apps ---------- */

/** aus Rohdaten je Inhalt einmal ableiten (die Rohdaten selbst sind je Lesen ein neues Objekt) */
function abgeleitet<T>(roh: () => unknown, aus: (roh: unknown) => T): () => T {
  let zuletzt: { roh: unknown; wert: T } | null = null;
  return () => {
    const r = roh();
    if (!zuletzt || zuletzt.roh !== r) zuletzt = { roh: r, wert: aus(r) };
    return zuletzt.wert;
  };
}

/**
 * Gemeinsame Einstellungen, wie sie dieses Fenster zuletzt gelesen oder geschrieben hat – synchron, für Stellen ohne
 * Hook (Excel, Dateinamen). Vor dem ersten Lesen die Vorgaben. Druckkopf (`useAllgemein`) und Excel nutzen so denselben Stand.
 */
export const allgemeinZuletzt = abgeleitet(() => allgemeinRoh, allgemeinAus);
/** zuletzt gelesener Büroname (für den Kopf der Excel-Dateien; leer, solange die Einstellungen nicht gelesen sind) */
export const bueroName = (): string => allgemeinZuletzt().buero ?? '';
/** zuletzt gelesenes Büroprofil (leer, solange die Einstellungen nicht gelesen sind) */
export const bueroProfil = (): BueroProfil => allgemeinZuletzt().bueroProfil ?? {};
/** zuletzt gelesenes Namensschema des Büros (undefined, solange die Einstellungen nicht gelesen sind oder keins da ist) */
export const bueroNamensschema = (): Namensschema | undefined => allgemeinZuletzt().namensschema;
/**
 * Umsatzsteuer in Prozent als Vorgabe für Neues (Kostenermittlung, LV, Rechnungsprüfung). Beim Anlegen in Projekt bzw. LV
 * schreiben – nie beim Rechnen einsetzen: Bestehendes darf sich durch die Einstellung nicht ändern.
 */
export const umsatzsteuerVorgabe = (): number => allgemeinZuletzt().umsatzsteuer ?? VORGABE_UMSATZSTEUER;

const objektAus = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function profilAus(roh: unknown): BueroProfil | undefined {
  const o = objektAus(roh);
  const p: BueroProfil = {};
  for (const k of PROFIL_FELDER) if (typeof o[k] === 'string' && (o[k] as string).trim()) p[k] = (o[k] as string).trim();
  return Object.keys(p).length ? p : undefined;
}

/** Gemeinsame Einstellungen aus Rohdaten; Fehlendes aus der Vorgabe */
export function allgemeinAus(roh: unknown): AllgemeineEinstellungen {
  const o = (roh && typeof roh === 'object' ? roh : {}) as Record<string, unknown>;
  const text = (v: unknown, vorgabe: string) => (typeof v === 'string' ? v.trim() : vorgabe);
  const a: AllgemeineEinstellungen = {
    projekte: texte(o.projekte),
    oapPfad: text(o.oapPfad, VORGABE_ALLGEMEIN.oapPfad) || VORGABE_ALLGEMEIN.oapPfad,
    fotoordner: text(o.fotoordner, VORGABE_ALLGEMEIN.fotoordner),
  };
  if (text(o.buero, '')) a.buero = text(o.buero, '');
  if (texte(o.mitarbeiter).length) a.mitarbeiter = texte(o.mitarbeiter);
  if (text(o.ordnerSchema, '')) a.ordnerSchema = text(o.ordnerSchema, '');
  const schema = namensschemaAus(o.namensschema);
  if (schema) a.namensschema = schema;
  const profil = profilAus(o.bueroProfil);
  if (profil) a.bueroProfil = profil;
  if (typeof o.umsatzsteuer === 'number' && Number.isFinite(o.umsatzsteuer) && o.umsatzsteuer >= 0 && o.umsatzsteuer <= 100) a.umsatzsteuer = o.umsatzsteuer;
  return a;
}

export async function allgemeinLaden(): Promise<AllgemeineEinstellungen> {
  return allgemeinAus(await konfigLesen(ALLGEMEIN));
}

/**
 * Gemeinsame Einstellungen ändern: frisch lesen, nur die übergebenen Angaben ersetzen (andere Apps schreiben mit). Hängt
 * die Änderung vom bisherigen Wert ab (Listen), als Funktion übergeben – sie bekommt den frisch gelesenen Stand. Vom
 * Büroprofil werden nur die übergebenen Felder ersetzt.
 */
export function allgemeinAendern(aenderung: Partial<AllgemeineEinstellungen> | ((aktuell: AllgemeineEinstellungen) => Partial<AllgemeineEinstellungen>), o: Pick<KonfigOptionen, 'still'> = {}): Promise<AllgemeineEinstellungen> {
  return konfigAendern(
    ALLGEMEIN,
    (roh) => {
      const patch = typeof aenderung === 'function' ? aenderung(allgemeinAus(roh)) : aenderung;
      const alt = objektAus(roh);
      return { ...alt, ...patch, ...(patch.bueroProfil ? { bueroProfil: { ...objektAus(alt.bueroProfil), ...patch.bueroProfil } } : {}) };
    },
    o,
  ).then(allgemeinAus);
}

/* ---------- Je Benutzer bzw. je Rechner (immer lokal) ---------- */

/** wer an diesem Rechner arbeitet – Vorgabe für Bearbeiter, „i. A.“ und Festlegungen; leer = nicht eingetragen */
export interface Benutzer {
  /** Kürzel, z. B. „AB“ */
  kuerzel: string;
  name: string;
}

const textAus = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const benutzerAus = (roh: unknown): Benutzer => ({ kuerzel: textAus(objektAus(roh).kuerzel), name: textAus(objektAus(roh).name) });
/** zuletzt gelesener Benutzer – synchron; leer, solange nicht gelesen (`benutzerLaden`) */
export const benutzer = abgeleitet(() => benutzerRoh, benutzerAus);
export const benutzerLaden = async (): Promise<Benutzer> => benutzerAus(await konfigLesen(BENUTZER, { lokal: true }));
export const benutzerAendern = (patch: Partial<Benutzer>): Promise<Benutzer> => konfigAendern(BENUTZER, (roh) => ({ ...objektAus(roh), ...patch }), { lokal: true }).then(benutzerAus);

/** Angaben, die an der Installation dieses Rechners hängen */
export interface Rechner {
  /** Pfad zu `qgis_process`; leer = selbst suchen */
  qgis: string;
}

const RECHNER = 'rechner';
export const rechnerAus = (roh: unknown): Rechner => ({ qgis: textAus(objektAus(roh).qgis) });
export const rechnerLaden = async (): Promise<Rechner> => rechnerAus(await konfigLesen(RECHNER, { lokal: true }));
export const rechnerAendern = (patch: Partial<Rechner>): Promise<Rechner> => konfigAendern(RECHNER, (roh) => ({ ...objektAus(roh), ...patch }), { lokal: true }).then(rechnerAus);

/* ---------- Zuletzt geöffnet: je Benutzer, gemeinsam für alle Apps ---------- */

export interface ZuletztEintrag {
  /** vollständiger Pfad des Projektordners (bzw. der Datei) – der Schlüssel */
  pfad: string;
  /** zuletzt geöffnet (ms seit 1970) */
  zeit: number;
  /** in welcher App */
  app?: string;
}

const ZULETZT = 'zuletzt';
const ZULETZT_MAX = 50;

const zuletztAus = (roh: unknown): ZuletztEintrag[] =>
  (Array.isArray((roh as { eintraege?: unknown })?.eintraege) ? (roh as { eintraege: unknown[] }).eintraege : [])
    .filter((e): e is ZuletztEintrag => !!e && typeof e === 'object' && typeof (e as ZuletztEintrag).pfad === 'string' && typeof (e as ZuletztEintrag).zeit === 'number')
    .map((e) => ({ pfad: e.pfad, zeit: e.zeit, ...(typeof e.app === 'string' ? { app: e.app } : {}) }));

/** Zuletzt geöffnete Projekte dieses Benutzers (aller Apps), neueste zuerst */
export async function zuletztLesen(): Promise<ZuletztEintrag[]> {
  return zuletztAus(await konfigLesen(ZULETZT, { lokal: true }).catch(() => null)).sort((a, b) => b.zeit - a.zeit);
}

/** Projekt als zuletzt geöffnet vermerken (gleicher Pfad ohne Rücksicht auf Groß-/Kleinschreibung zählt einmal) */
export async function zuletztMerken(pfad: string, app?: string, zeit = Date.now()): Promise<ZuletztEintrag[]> {
  return konfigAendern(
    ZULETZT,
    (roh) => ({ eintraege: [{ pfad, zeit, ...(app ? { app } : {}) }, ...zuletztAus(roh).filter((e) => e.pfad.toLowerCase() !== pfad.toLowerCase())].slice(0, ZULETZT_MAX) }),
    { lokal: true },
  ).then((r) => r.eintraege);
}

/* ---------- Angeheftete Projekte: je Benutzer, gemeinsam für alle Apps ---------- */

const ANGEHEFTET = 'angeheftet';
const pfadeAus = (roh: unknown): string[] => texte((roh as { pfade?: unknown } | null)?.pfade);

/** angeheftete Projektordner dieses Benutzers (vollständige Pfade), in der Reihenfolge des Anheftens */
export async function angeheftetLesen(): Promise<string[]> {
  return pfadeAus(await konfigLesen(ANGEHEFTET, { lokal: true }).catch(() => null));
}

/** Projekt anheften bzw. lösen (Groß-/Kleinschreibung egal); liefert die neue Liste */
export async function anheftenUmschalten(pfad: string): Promise<string[]> {
  return konfigAendern(
    ANGEHEFTET,
    (roh) => {
      const alt = pfadeAus(roh);
      const da = alt.some((p) => p.toLowerCase() === pfad.toLowerCase());
      return { pfade: da ? alt.filter((p) => p.toLowerCase() !== pfad.toLowerCase()) : [...alt, pfad] };
    },
    { lokal: true },
  ).then((r) => r.pfade);
}

/** Eintrag aus „Zuletzt geöffnet“ nehmen – am Projekt selbst ändert sich nichts */
export async function zuletztVergessen(pfad: string): Promise<ZuletztEintrag[]> {
  return konfigAendern(ZULETZT, (roh) => ({ eintraege: zuletztAus(roh).filter((e) => e.pfad.toLowerCase() !== pfad.toLowerCase()) }), { lokal: true }).then((r) => r.eintraege);
}

/* ---------- Bezeichnung der Bereiche (Anzeige beim Wechsel) ---------- */

const BEREICH_NAMEN: Record<string, string> = {
  allgemein: 'Gemeinsame Einstellungen aller Apps',
  projektordner: `${APP_NAMEN.ordner.name}: Ordnerstruktur und Vorlagen`,
  'projektordner-sicherungen': `${APP_NAMEN.ordner.name}: Sicherungen der Ordnerstruktur`,
  mails: `${APP_NAMEN.ordner.name}: Mails`,
  kataster: `${APP_NAMEN.ordner.name}: Kataster`,
  formulare: `${APP_NAMEN.formulare.name}: Adressen und Einstellungen`,
  raumkatalog: `${APP_NAMEN.flaechenrechner.name}: Raumkatalog`,
  nutzungsarten: `${APP_NAMEN.flaechenrechner.name}: Nutzungsarten`,
  ava: `${APP_NAMEN.ava.name}: Einstellungen`,
  'ava-texte': `${APP_NAMEN.ava.name}: Textbibliothek`,
  kostenkatalog: `${APP_NAMEN.kosten.name}: Kennwertkatalog`,
  'excel-vorlagen': `Excel-Vorlagen (${APP_NAMEN.flaechenrechner.name}, ${APP_NAMEN.grz.name}, ${APP_NAMEN.kosten.name})`,
  benutzer: 'Angaben zum Benutzer dieses Rechners',
  rechner: 'Angaben zu diesem Rechner',
  zuletzt: 'Zuletzt geöffnete Projekte',
  angeheftet: 'Angeheftete Projekte',
};

/** lesbarer Name eines Bereichs, z. B. „ATLAS: Ordnerstruktur und Vorlagen“; unbekannte als Dateiname */
export const bereichName = (bereich: string): string => BEREICH_NAMEN[bereich] ?? `${bereich}.json`;

/*
 * Der synchrone Zugriff (`bueroName`, `benutzer` …) folgt Änderungen aus anderen Fenstern und einem Wechsel des
 * Speicherorts – einmal gelesen, wird dann nachgelesen, auch wenn in diesem Fenster gerade niemand beobachtet.
 */
for (const [bereich, gelesen] of [
  [ALLGEMEIN, () => allgemeinRoh],
  [BENUTZER, () => benutzerRoh],
] as const) {
  const neu = () => void (gelesen() !== undefined ? konfigLesen(bereich).catch(() => undefined) : undefined);
  konfigBeobachten(bereich, neu);
  konfigNeuLesen(neu);
}
