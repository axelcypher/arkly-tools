import { useEffect, useState } from 'react';
import { bereichName, konfigAendern, konfigBeobachten, konfigGeaendertMelden, konfigLesen, konfigNeuLesen } from '../platform/konfig';
import { logger } from '../platform/log';
import { verbinde } from '../platform/projektordner';
import { ersetzen, globaleWerte, type GlobaleQuelle } from '../platzhalter';
import { sichererDateiname } from '../projektdatei';
import { gleicherWert, mitSchluessel, type PfadEinstellung, type PfadWert } from './verzeichnis';
import { PFAD_EINSTELLUNGEN } from './eintraege';
import { abweichungId, EXPORT_APPS, gemeinsamId, wirksamAus, type ExportApp, type ExportGruppe } from './gemeinsam';
import { EXPORT_VARIABLEN } from './variablen';

/**
 * Zugriff der Apps auf die zentralen Pfad- und Namenseinstellungen (Verzeichnis in `eintraege.ts`). Gelesen wird aus
 * dem gemeinsamen Einstellungsspeicher; die Werte liegen danach im Zwischenspeicher dieses Fensters (`pfadWert` liest
 * synchron, `usePfadWert` folgt Änderungen). Ändert ein Fenster eine Einstellung, lesen alle anderen neu.
 *
 * Ein Bereich, der sich nicht lesen lässt (gesperrt, beschädigt), ist nicht „nichts eingestellt“: Wer die Werte braucht,
 * um zu exportieren, zu übernehmen oder zu bearbeiten, bekommt den Fehler; der Zwischenspeicher behält die zuletzt
 * gelesenen Werte dieses Bereichs.
 */

const log = logger('einstellungen');

const nachId = new Map(PFAD_EINSTELLUNGEN.map((e) => [e.id, e]));

/** Beschreibung einer Einstellung nach Kennung */
export function pfadEinstellung(id: string): PfadEinstellung {
  const e = nachId.get(id);
  if (!e) throw new Error(`Unbekannte Pfadeinstellung ${id}`);
  return e;
}

/** gespeicherte Werte (ohne Vorgaben) nach Kennung */
export type PfadWerte = Record<string, PfadWert | undefined>;

const bereiche = () => [...new Set(PFAD_EINSTELLUNGEN.map((e) => e.speicher.bereich))];
const objekt = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

let zwischen: PfadWerte = {};
/** Lesefehler je Bereich beim letzten Lesen */
let leseFehler = new Map<string, unknown>();
let geladen: Promise<PfadWerte> | null = null;
const hoerer = new Set<() => void>();
const melden = () => hoerer.forEach((f) => f());

/** gespeicherte Werte aus Rohdaten je Bereich – auch für Tests der Übernahme alter Schlüssel */
export function pfadWerteAus(roh: Record<string, unknown>): PfadWerte {
  const out: PfadWerte = {};
  for (const e of PFAD_EINSTELLUNGEN) {
    const w = e.speicher.lesen(objekt(roh[e.speicher.bereich]));
    if (w !== undefined) out[e.id] = w;
  }
  return out;
}

interface Gelesen {
  werte: PfadWerte;
  fehler: Map<string, unknown>;
}

let laeufe = 0;
/** alle Bereiche frisch lesen (je Bereich einmal) und den Zwischenspeicher füllen; Lesefehler je Bereich im Ergebnis */
async function lesen(): Promise<Gelesen> {
  const lauf = ++laeufe;
  const roh: Record<string, unknown> = {};
  const fehler = new Map<string, unknown>();
  await Promise.all(
    bereiche().map(async (b) => {
      try {
        roh[b] = await konfigLesen(b);
      } catch (e) {
        fehler.set(b, e);
      }
    }),
  );
  const werte = pfadWerteAus(roh);
  // unlesbarer Bereich: was zuletzt galt, gilt weiter
  for (const e of PFAD_EINSTELLUNGEN) if (fehler.has(e.speicher.bereich) && zwischen[e.id] !== undefined) werte[e.id] = zwischen[e.id];
  // nur das Ergebnis des letzten Laufs gilt – ein älterer überholt keinen neueren und kein Speichern dazwischen
  if (lauf === laeufe) {
    for (const [b, e] of fehler) if (!leseFehler.has(b)) log.warn(`Einstellungen „${bereichName(b)}“ nicht lesbar`, e);
    zwischen = werte;
    leseFehler = fehler;
    melden();
  }
  return { werte, fehler };
}

const fehlertext = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** wirft, wenn einer der Bereiche nicht lesbar war */
function verlangen(g: Gelesen, noetig: Iterable<string>): PfadWerte {
  for (const b of noetig) if (g.fehler.has(b)) throw new Error(`Einstellungen nicht lesbar (${bereichName(b)}): ${fehlertext(g.fehler.get(b))}`);
  return g.werte;
}

/** nach einem Lesefehler liest der nächste Zugriff frühestens nach dieser Zeit erneut – sonst läse jedes Zeichnen neu */
const ERNEUT_MS = 10_000;
let gescheitert: number | null = null;

/** frisch lesen; `geladen` steht danach für diesen Lauf */
function neuLaden(noetig?: Iterable<string>): Promise<PfadWerte> {
  const g = lesen();
  const alle = g.then((x) => verlangen(x, bereiche()));
  geladen = alle;
  gescheitert = null;
  alle.catch(() => {
    if (geladen === alle) gescheitert = Date.now();
  });
  return noetig ? g.then((x) => verlangen(x, noetig)) : alle;
}

/** alle Werte frisch lesen (je Bereich einmal) und den Zwischenspeicher füllen; wirft, wenn ein Bereich nicht lesbar ist */
export const pfadWerteLaden = (): Promise<PfadWerte> => neuLaden();

/** einmal laden; danach der Zwischenspeicher (frisch nach jeder gemeldeten Änderung) */
const sicherGeladen = () => (geladen && (gescheitert === null || Date.now() - gescheitert < ERNEUT_MS) ? geladen : pfadWerteLaden());

/** gilt: gespeicherter Wert, sonst Vorgabe; Text, wo ein Text erwartet wird */
const gilt = (e: PfadEinstellung, werte: PfadWerte): PfadWert => werte[e.id] ?? e.vorgabe;

/** Wert einer Einstellung aus dem Zwischenspeicher (sonst die Vorgabe) – synchron, z. B. beim Zeichnen */
export function pfadWert(id: string): PfadWert {
  void sicherGeladen().catch(() => undefined);
  return gilt(pfadEinstellung(id), zwischen);
}

/** Wert einer Einstellung, frisch gelesen; wirft, wenn ihr Bereich nicht lesbar ist (nicht als „nichts eingestellt“ deuten) */
export async function pfadWertLesen(id: string): Promise<PfadWert> {
  const e = pfadEinstellung(id);
  return gilt(e, await neuLaden([e.speicher.bereich]));
}

/** Text einer Einstellung (Vorlage) */
export const pfadText = (id: string): string => {
  const w = pfadWert(id);
  return Array.isArray(w) ? w.join('\n') : String(w);
};

/** gespeicherte Werte sind in Kraft? (für die Anzeige „Vorgabe“ bzw. „Eigener Wert“) */
export const istVorgabe = (e: PfadEinstellung, werte: PfadWerte): boolean => werte[e.id] === undefined || gleicherWert(werte[e.id], e.vorgabe);

/** Änderungen des Zwischenspeichers verfolgen (z. B. eine App, die einen Wert in ihren Zustand übernimmt); liefert das Abmelden */
export function pfadeAbonnieren(f: () => void): () => void {
  hoerer.add(f);
  void sicherGeladen().catch(() => undefined);
  return () => void hoerer.delete(f);
}

/**
 * Einstellung speichern; `undefined` stellt die Vorgabe wieder her (der Schlüssel entfällt). Schreibt in ihren Bereich
 * (frisch gelesen, nur dieser Wert ersetzt) und meldet die Änderung allen Fenstern.
 */
export async function pfadSpeichern(id: string, wert: PfadWert | undefined): Promise<void> {
  const e = pfadEinstellung(id);
  const neu = typeof wert === 'string' ? wert.trim() : Array.isArray(wert) ? wert.map((x) => x.trim()).filter(Boolean) : wert;
  // gleich der Vorgabe: als Vorgabe speichern – neue Einstellungen folgen so späteren Vorgaben
  const speichern = neu === undefined || (typeof neu === 'string' && !neu && e.pflicht) || gleicherWert(neu, e.vorgabe) ? undefined : neu;
  const gelesen = e.speicher.lesen(objekt(await konfigAendern(e.speicher.bereich, (roh) => e.speicher.schreiben(objekt(roh), speichern), { still: true })));
  // scheitert der Spiegel, ist der Wert trotzdem gespeichert: erst übernehmen und melden, dann den Fehler werfen
  let spiegelFehler: { ursache: unknown } | null = null;
  if (e.auch) {
    const { bereich, schluessel } = e.auch;
    try {
      await konfigAendern(bereich, (roh) => mitSchluessel(objekt(roh), schluessel, gelesen ?? e.vorgabe), { still: true });
    } catch (ursache) {
      spiegelFehler = { ursache };
    }
  }
  laeufe++; // ein laufendes Lesen von vorher übernimmt seinen älteren Stand nicht mehr
  zwischen = { ...zwischen };
  if (gelesen === undefined) delete zwischen[id];
  else zwischen[id] = gelesen;
  melden();
  // gesammelt für beide Bereiche, wenn alles geschrieben ist
  konfigGeaendertMelden([e.speicher.bereich, ...(e.auch ? [e.auch.bereich] : [])]);
  if (spiegelFehler) throw spiegelFehler.ursache;
}

/** Wert einer Einstellung im Render – folgt Änderungen (auch aus anderen Fenstern) */
export function usePfadWert(id: string): PfadWert {
  const [, setStand] = useState(0);
  useEffect(() => {
    const f = () => setStand((n) => n + 1);
    hoerer.add(f);
    void sicherGeladen().catch(() => undefined);
    return () => void hoerer.delete(f);
  }, []);
  return gilt(pfadEinstellung(id), zwischen);
}

export interface PfadWerteStand {
  /** gespeicherte Werte; `null`, solange sie gelesen werden bzw. wenn sie nicht lesbar sind */
  werte: PfadWerte | null;
  /** Lesefehler – die Werte sind dann unbekannt, nicht leer */
  fehler: string | null;
  neuLesen: () => void;
}

/** alle gespeicherten Werte im Render mit Lesefehler (für den Einstellungsdialog) */
export function usePfadWerteStand(): PfadWerteStand {
  const [stand, setStand] = useState<Pick<PfadWerteStand, 'werte' | 'fehler'>>({ werte: null, fehler: null });
  useEffect(() => {
    let gelesen = false;
    const f = () => {
      gelesen = true;
      const [erster] = leseFehler;
      setStand(erster ? { werte: null, fehler: `${bereichName(erster[0])}: ${fehlertext(erster[1])}` } : { werte: { ...zwischen }, fehler: null });
    };
    let aktiv = true;
    // Meldungen vor dem ersten eigenen Lesen zählen mit – jede stammt von einem abgeschlossenen Lesen bzw. Speichern
    const ab = () => aktiv && f();
    hoerer.add(ab);
    void pfadWerteLaden().then(ab, () => aktiv && !gelesen && f());
    return () => {
      aktiv = false;
      hoerer.delete(ab);
    };
  }, []);
  return { ...stand, neuLesen: () => void pfadWerteLaden().catch(() => undefined) };
}

/** alle gespeicherten Werte im Render; `null`, solange sie gelesen werden bzw. nicht lesbar sind */
export const usePfadWerte = (): PfadWerte | null => usePfadWerteStand().werte;

/** auf jeden Fall: Änderungen anderer Fenster und Wechsel des Speicherorts lesen neu */
for (const b of bereiche()) konfigBeobachten(b, () => void (geladen ? pfadWerteLaden().catch(() => undefined) : undefined));
konfigNeuLesen(() => void (geladen ? pfadWerteLaden().catch(() => undefined) : undefined));

/* ---------- Export in den Berechnungsordner (QUADRIO, TERRIO, NUMIO) ---------- */

export type { ExportApp } from './gemeinsam';

export interface ExportPfade {
  /** Berechnungsordner als Vorlage relativ zum Projektordner */
  berechnungsordner: string;
  /** Dateinamen-Vorlagen ohne Endung */
  dateinameExcel: string;
  dateinamePdf: string;
  /** beim direkten Export das PDF mitspeichern */
  pdfMitspeichern: boolean;
}

/** Export-Einstellungen einer App: gemeinsame Angaben mit ihrer Abweichung (`gemeinsam.ts`) */
const exportAus = (app: ExportApp, w: (id: string) => PfadWert): ExportPfade => {
  const gilt = (g: ExportGruppe) => wirksamAus(g === 'ordner' ? 'unterordner' : 'ersetzt', String(w(gemeinsamId(g))), String(w(abweichungId(g, app))));
  return { berechnungsordner: gilt('ordner'), dateinameExcel: gilt('excel'), dateinamePdf: gilt('pdf'), pdfMitspeichern: w('export.pdfMitspeichern') !== false };
};

/** Export-Einstellungen einer App aus beliebigen Werten (für Tests des Abgleichs mit dem Baum) */
export const exportAusWerten = exportAus;

/** Export-Einstellungen einer App aus dem Zwischenspeicher (sonst Vorgaben) – synchron */
export const exportPfade = (app: ExportApp): ExportPfade => exportAus(app, pfadWert);

/** Export-Einstellungen einer App, frisch gelesen (vor dem Export); wirft, wenn sie nicht lesbar sind – sonst landete der Export unbemerkt am Vorgabeort */
export async function exportPfadeLaden(app: ExportApp): Promise<ExportPfade> {
  const werte = await neuLaden([pfadEinstellung('export.pdfMitspeichern').speicher.bereich, pfadEinstellung(gemeinsamId('ordner')).speicher.bereich]);
  return exportAus(app, (id) => gilt(pfadEinstellung(id), werte));
}

/** Pfad relativ zum Projektordner aus einer Vorlage: Platzhalter ersetzt, Teile bereinigt, leere Teile entfallen */
export function relativerPfad(vorlage: string, werte: GlobaleQuelle, lokal: Record<string, string> = {}): string {
  const ersetzt = ersetzen(vorlage, EXPORT_VARIABLEN, { ...globaleWerte(werte), ...lokal }, { saeubern: sichererDateiname });
  return ersetzt
    .split(/[\\/]+/)
    .map((t) => sichererDateiname(t))
    .filter((t) => t && t !== '.' && t !== '..')
    .join('/');
}

/** absoluter Berechnungsordner aus der Vorlage; `null` ohne Projektordner */
export function berechnungsordnerPfad(muster: string, projektordner: string | null, werte: GlobaleQuelle): string | null {
  if (!projektordner) return null;
  const rel = relativerPfad(muster, werte);
  return rel ? verbinde(projektordner, rel) : projektordner;
}

/** Dateiname mit Endung aus einer Vorlage: Platzhalter ersetzt, unzulässige Zeichen bereinigt; nie leer */
export function exportDateinameAusMuster(muster: string, o: { werte: GlobaleQuelle; inhalt: string; endung: 'xlsx' | 'pdf' }): string {
  const name = sichererDateiname(ersetzen(muster, EXPORT_VARIABLEN, { ...globaleWerte(o.werte), Inhalt: o.inhalt }, { saeubern: sichererDateiname }));
  return `${name || sichererDateiname(o.inhalt) || 'Export'}.${o.endung}`;
}

/* ---------- PERMIO: wo Berechnungen als Antragsdokumente gesucht werden ---------- */

/**
 * Vorlagen der Ordner, in denen PERMIO externe Antragsdokumente (Berechnungen, Nachweise) sucht: die Berechnungsordner
 * von QUADRIO, TERRIO und NUMIO und die zusätzlich eingestellten – relativ zum Projektordner, ohne doppelte, Platzhalter
 * noch nicht ersetzt (das geschieht im Projekt, `relativerPfad` mit dessen Angaben).
 */
export function berechnungenSuchvorlagen(w: (id: string) => PfadWert = pfadWert): string[] {
  const extra = w('ablage.permio.berechnungsordner');
  const vorlagen = [...EXPORT_APPS.map((a) => exportAus(a, w).berechnungsordner), ...(Array.isArray(extra) ? extra : [])];
  const out: string[] = [];
  const norm = (v: string) =>
    v
      .replace(/[\\/]+/g, '/')
      .replace(/^\/|\/$/g, '')
      .trim();
  for (const v of vorlagen.map(norm)) if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  return out;
}

/** die Suchordner eines Projekts: die Vorlagen mit dessen Angaben, ohne doppelte */
export function berechnungenSuchordner(werte: GlobaleQuelle = {}, w: (id: string) => PfadWert = pfadWert): string[] {
  const out: string[] = [];
  for (const v of berechnungenSuchvorlagen(w)) {
    const rel = relativerPfad(v, werte);
    if (rel && !out.some((x) => x.toLowerCase() === rel.toLowerCase())) out.push(rel);
  }
  return out;
}
