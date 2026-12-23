import { base64ToBytes, bytesToBase64, isTauri } from '@core/platform/files';
import type { DateiStand, ProjektordnerZugriff } from '@core/platform/projektordner';
import { tauriProjektordner } from '@core/platform/projektordner';
import { cp1252Lesen, cp1252Schreiben } from './forma/cp1252';
import type { Projektkarte } from './forma/projektkarte';
import type { SperrProbe } from './forma/sperre';
import { sperrPfad } from './forma/sperre';
import { bytesGleich as gleich } from './speicher';

/**
 * Zugriff auf die FORMA-Projektordner. In der Desktop-App über eigene Befehle der Tauri-Hülle, die nur
 * vorhandene Formulare ersetzen (atomar), nur Sperrdateien anlegen oder löschen und in der Projektkarte nur
 * vorhandene Einträge ändern – sonst wird nichts geschrieben. Im Browser gibt es keinen Ordnerzugriff: Dort wird
 * ein einzelnes Formular geöffnet und die geänderte Fassung heruntergeladen.
 *
 * Pfade sind relativ zum Projektordner (dem Ordner, in dem die FORMA-Projekte liegen), mit „/“ getrennt.
 */

export interface Eintrag {
  pfad: string;
  ordner: boolean;
  groesse: number;
  /** letzte Änderung (ms seit 1970); 0 oder fehlend, wenn unbekannt */
  geaendert?: number;
}

/**
 * Früher: Angaben der App zum Projekt (Antragsumfang, aktive Antragsfassung) im FORMA-Projektordner. Sie stehen
 * jetzt im Abschnitt „formulare“ der Projektdatei (.oap); die alte Datei wird nur noch gelesen und übernommen.
 */
export const ALTE_PROJEKTDATEI = 'formulare.json';

export interface Rechner {
  benutzer: string;
  computer: string;
  prozess: number;
}

/**
 * Änderung eines Projektkarten-Eintrags; geschrieben wird nur, wenn er noch `alt` enthält. Texte ändern den
 * Text (Typ 1/2), Auswahl und Kästchen die Nummer der Wahl (Typ 4/8/16) – deren Möglichkeiten bleiben unverändert.
 */
export type PkAenderung = { gruppe: number; id: number; typ: number } & (
  /** `altRoh`: der alte Text als Bytes der Datei, wenn er kein UTF-8 war (siehe `PkEintrag.textRoh`) */
  | { spalte: 'texte'; alt: string; altRoh?: number[]; neu: string }
  | { spalte: 'ganzzahl'; alt: number | null; neu: number | null }
);

export interface Dateisystem {
  /** gemeinsamer Zugriff auf die Projektordner (packages/core): Projektdatei (.oap) lesen, gezielt ändern, anlegen */
  readonly projektordner: ProjektordnerZugriff;
  /** Ordner und Dateien unter `root` bis zur Tiefe `tiefe` (1 = nur direkt enthaltene) */
  liste(root: string, tiefe: number): Promise<Eintrag[]>;
  /** Inhalt der Datei oder `null`, wenn es sie nicht gibt */
  lies(root: string, pfad: string): Promise<Uint8Array | null>;
  /** Ersetzt ein vorhandenes Formular (.frmsjf) atomar */
  ersetze(root: string, pfad: string, daten: Uint8Array): Promise<void>;
  /** Legt eine Sperrdatei (.frmtmp) an; `false`, wenn es schon eine gibt */
  sperreSetzen(root: string, pfad: string, daten: Uint8Array): Promise<boolean>;
  /**
   * Löscht die Sperrdatei, aber nur wenn sie noch genau `daten` enthält – die eigene beim Schließen oder eine
   * verwaiste, die ausdrücklich aufgehoben wird. Fehler, wenn ein Programm sie gerade offen hält.
   */
  sperreLoesen(root: string, pfad: string, daten: Uint8Array): Promise<boolean>;
  /** Zustand einer Sperrdatei (Inhalt, offen gehalten, von dieser App, Alter); `null`, wenn es keine gibt */
  sperrePruefen(root: string, pfad: string): Promise<SperrProbe | null>;
  /** Name des Programms mit dieser Prozessnummer auf diesem Rechner; `null`, wenn keins läuft */
  prozess(pid: number): Promise<string | null>;
  /**
   * Vorhandenes Dokument (PDF, Excel, Word, Projektdatei .oap) ersetzen – mit Sicherungskopie; abgelehnt, wenn in Office
   * geöffnet oder nicht mehr im Stand `stand` (`projektordner.liesMitStand`): dann hat es inzwischen jemand geändert
   */
  dokumentErsetzen(root: string, pfad: string, daten: Uint8Array, stand: DateiStand): Promise<void>;
  /** Ist das Dokument gerade in Excel oder Word geöffnet? */
  inOffice(root: string, pfad: string): Promise<boolean>;
  /** Neues Dokument anlegen (Ordner wird angelegt); vorhandene werden nie überschrieben */
  dokumentAnlegen(root: string, pfad: string, daten: Uint8Array): Promise<void>;
  /** Ordner anlegen (samt fehlender darüber) */
  ordnerAnlegen(root: string, pfad: string): Promise<void>;
  /** Neues Formular (.frmsjf) anlegen; vorhandene werden nie überschrieben */
  formularAnlegen(root: string, pfad: string, daten: Uint8Array): Promise<void>;
  /** Datei kopieren; das Ziel wird nie überschrieben */
  kopieren(root: string, von: string, nach: string): Promise<void>;
  /** Datei umbenennen bzw. verschieben; das Ziel wird nie überschrieben (nicht für Dateien von FORMA) */
  umbenennen(root: string, von: string, nach: string): Promise<void>;
  /**
   * Formular (.frmsjf) im selben Ordner umbenennen – nur, wenn daneben keine fremde Sperrdatei liegt; währenddessen
   * liegt `sperre` als eigene Sperrdatei daneben (FORMA öffnet es nicht genau dann). Eine Sperrdatei mit genau diesem
   * Inhalt gilt als eigene (am alten wie am neuen Namen). Das Ziel wird nie überschrieben.
   */
  formularUmbenennen(root: string, von: string, nach: string, sperre: Uint8Array): Promise<void>;
  /** Datei löschen – vorher mit Sicherungskopie (Formulare nur, wenn nicht geöffnet; Sperr-, Projektkarten- und INI-Dateien nie) */
  loeschen(root: string, pfad: string): Promise<void>;
  /** Projektkarte (`sj_prokarte.sdb`) lesen; `null`, wenn es keine gibt */
  projektkarteLesen(root: string, pfad: string): Promise<Projektkarte | null>;
  /** Einträge der Projektkarte ändern – alle oder keiner; Fehler, wenn einer inzwischen anders lautet */
  projektkarteSchreiben(root: string, pfad: string, aenderungen: PkAenderung[]): Promise<void>;
  rechner(): Promise<Rechner>;
}

async function invoke<T>(befehl: string, args: Record<string, unknown> = {}): Promise<T> {
  const api = await import('@tauri-apps/api/core');
  return api.invoke<T>(befehl, args);
}

interface PkRoh {
  gruppen: { id: number; typ: number; text: number[] }[];
  inhalte: { gruppe: number; id: number; typ: number; ganzzahl: number | null; titel: number[]; texte: number[] }[];
}

/**
 * Text aus der Projektkarte: FORMA speichert UTF-8 (`PRAGMA encoding`). Ungültige Bytes – etwa aus einer
 * älteren Fassung in Windows-1252 – werden als Windows-1252 gelesen statt verworfen.
 */
export function pkText(b: number[] | Uint8Array): string {
  const bytes = b instanceof Uint8Array ? b : new Uint8Array(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return cp1252Lesen(bytes);
  }
}

/**
 * Text für die Projektkarte (UTF-8). Zeichen, die es in Windows-1252 nicht gibt (z. B. Emojis), werden
 * abgelehnt: FORMA zeigt in seinen Formularen nur diesen Zeichensatz zuverlässig an.
 */
export function pkBytes(s: string): number[] {
  if (cp1252Lesen(cp1252Schreiben(s)) !== s) {
    const falsch = [...s].filter((c) => cp1252Lesen(cp1252Schreiben(c)) !== c);
    throw new Error(`Diese Zeichen lassen sich im Formular nicht speichern: ${[...new Set(falsch)].join(' ')}`);
  }
  return [...new TextEncoder().encode(s)];
}

const text = pkText;

/** Sind die Bytes gültiges UTF-8? (sonst liest `pkText` sie als Windows-1252) */
function istUtf8(b: number[]): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(b));
    return true;
  } catch {
    return false;
  }
}

export const tauriDateisystem: Dateisystem = {
  projektordner: tauriProjektordner,
  liste: (root, tiefe) => invoke<Eintrag[]>('fs_list', { root, tiefe }),
  lies: async (root, pfad) => {
    const b64 = await invoke<string | null>('fs_read', { root, pfad });
    return b64 == null ? null : base64ToBytes(b64);
  },
  ersetze: (root, pfad, daten) => invoke<void>('fs_replace', { root, pfad, contentsBase64: bytesToBase64(daten) }),
  sperreSetzen: (root, pfad, daten) => invoke<boolean>('lock_create', { root, pfad, contentsBase64: bytesToBase64(daten) }),
  sperreLoesen: (root, pfad, daten) => invoke<boolean>('lock_release', { root, pfad, contentsBase64: bytesToBase64(daten) }),
  projektkarteLesen: async (root, pfad) => {
    const roh = await invoke<PkRoh | null>('prokarte_read', { root, pfad });
    if (!roh) return null;
    return {
      gruppen: roh.gruppen.map((g) => ({ id: g.id, typ: g.typ, text: text(g.text) })),
      eintraege: roh.inhalte.map((e) => ({
        gruppe: e.gruppe,
        id: e.id,
        typ: e.typ,
        titel: text(e.titel),
        text: text(e.texte),
        zahl: e.ganzzahl ?? null,
        ...(istUtf8(e.texte) ? {} : { textRoh: [...e.texte] }),
      })),
    };
  },
  projektkarteSchreiben: (root, pfad, aenderungen) =>
    invoke<void>('prokarte_write', {
      root,
      pfad,
      aenderungen: aenderungen.map((a) => {
        if (a.spalte !== 'texte') return a;
        const { altRoh, ...rest } = a;
        // die Hülle vergleicht Bytes: ein in Windows-1252 gelesener Text steht so in der Datei, nicht als UTF-8
        return { ...rest, alt: altRoh && pkText(altRoh) === a.alt ? altRoh : [...new TextEncoder().encode(a.alt)], neu: pkBytes(a.neu) };
      }),
    }),
  sperrePruefen: async (root, pfad) => {
    const p = await invoke<{ inhalt: string; offen: boolean; eigen: boolean; geaendert: number } | null>('lock_probe', { root, pfad });
    return p && { ...p, inhalt: base64ToBytes(p.inhalt) };
  },
  prozess: (pid) => invoke<string | null>('process_info', { pid }),
  dokumentErsetzen: (root, pfad, daten, stand) => invoke<void>('doc_replace', { root, pfad, contentsBase64: bytesToBase64(daten), stand }),
  inOffice: (root, pfad) => invoke<boolean>('doc_in_office', { root, pfad }),
  dokumentAnlegen: (root, pfad, daten) => invoke<void>('doc_create', { root, pfad, contentsBase64: bytesToBase64(daten) }),
  ordnerAnlegen: (root, pfad) => invoke<void>('dir_create', { root, pfad }),
  formularAnlegen: (root, pfad, daten) => invoke<void>('form_create', { root, pfad, contentsBase64: bytesToBase64(daten) }),
  kopieren: (root, von, nach) => invoke<void>('doc_copy', { root, von, nach }),
  umbenennen: (root, von, nach) => invoke<void>('doc_rename', { root, von, nach }),
  formularUmbenennen: (root, von, nach, sperre) => invoke<void>('form_rename', { root, von, nach, sperreBase64: bytesToBase64(sperre) }),
  loeschen: (root, pfad) => invoke<void>('doc_delete', { root, pfad }),
  rechner: () => invoke<Rechner>('machine_info'),
};

export const hatDateisystem = () => isTauri();

export async function waehleOrdner(titel: string): Promise<string | null> {
  return invoke<string | null>('pick_folder', { title: titel });
}

/** Zeigt einen Ordner im Explorer bzw. öffnet eine Datei mit dem zugehörigen Programm */
export async function oeffnePfad(pfad: string): Promise<void> {
  await invoke<void>('open_path', { pfad });
}

/** Dateien von FORMA, die nur FORMA selbst anlegt oder umbenennt */
export const istFormaDatei = (pfad: string) => /\.(frmsjf|frmtmp|sdb|ini)$/i.test(pfad);

/** Dateien von FORMA, die auch von Hand nicht gelöscht werden (Formulare dürfen, wenn sie nicht geöffnet sind) */
export const nurFormaLoescht = (pfad: string) => /\.(frmtmp|sdb|ini)$/i.test(pfad);

/* ---------- im Speicher (Tests) ---------- */

/** Gemeinsamer Projektordner-Zugriff auf demselben Speicher (Stand = Größe und Änderungszeit) */
class SpeicherProjektordner implements ProjektordnerZugriff {
  constructor(private readonly ds: SpeicherDateisystem) {}
  private voll(root: string, rel: string) {
    return `${root.replace(/[\\/]+$/, '').replace(/\\/g, '/')}/${rel}`;
  }
  liste(root: string, tiefe: number) {
    return this.ds.liste(root, tiefe);
  }
  async lies(root: string, pfad: string) {
    const d = await this.ds.lies(root, pfad);
    if (!d) throw new Error(`${pfad}: nicht gefunden`);
    return d;
  }
  async liesMitStand(root: string, pfad: string) {
    const d = await this.ds.lies(root, pfad);
    return d ? { daten: d, stand: { groesse: d.length, geaendert: this.ds.geaendert.get(this.voll(root, pfad)) ?? 0 } } : null;
  }
  async ordnerAnlegen(root: string, pfad: string) {
    const v = this.voll(root, pfad);
    const da = this.ds.ordner.has(v) || [...this.ds.dateien.keys()].some((k) => k.startsWith(`${v}/`));
    await this.ds.ordnerAnlegen(root, pfad);
    return !da;
  }
  async dateiAnlegen(root: string, pfad: string, daten: Uint8Array) {
    const v = this.voll(root, pfad);
    if (this.ds.dateien.has(v)) return false;
    this.ds.dateien.set(v, daten);
    this.ds.beruehren(v);
    this.ds.schreibvorgaenge.push(`neu ${pfad}`);
    return true;
  }
  async projektdateiErsetzen(root: string, pfad: string, daten: Uint8Array, stand: DateiStand) {
    if (!/\.oap$/i.test(pfad)) throw new Error(`${pfad}: nur Projektdateien (.oap) dürfen ersetzt werden`);
    const v = this.voll(root, pfad);
    const alt = this.ds.dateien.get(v);
    if (!alt) throw new Error(`${pfad}: nicht gefunden`);
    if (alt.length !== stand.groesse || (this.ds.geaendert.get(v) ?? 0) !== stand.geaendert) throw new Error(`${pfad}: wurde inzwischen geändert – bitte erneut versuchen`);
    this.ds.papierkorb.set(`${v}.sicherung`, alt);
    this.ds.dateien.set(v, daten);
    this.ds.beruehren(v);
    this.ds.schreibvorgaenge.push(`oap ${pfad}`);
  }
}

/** Dateisystem im Speicher: Schlüssel sind vollständige Pfade mit „/“; Ordner entstehen implizit */
export class SpeicherDateisystem implements Dateisystem {
  readonly projektordner: ProjektordnerZugriff = new SpeicherProjektordner(this);
  readonly dateien = new Map<string, Uint8Array>();
  /** Projektkarten je vollständigem Pfad der .sdb (die Datei selbst muss in `dateien` stehen) */
  readonly projektkarten = new Map<string, Projektkarte>();
  /** Protokoll der schreibenden Aufrufe */
  readonly schreibvorgaenge: string[] = [];
  /** Sperrdateien, die ein anderes Programm offen hält (vollständige Pfade) */
  readonly offeneSperren = new Set<string>();
  /** laufende Programme auf diesem Rechner: Prozessnummer → Name */
  readonly prozesse = new Map<number, string>();
  /** Änderungszeit von Dateien (ms), sonst „jetzt“ */
  readonly geaendert = new Map<string, number>();
  /** von „dieser App“ angelegte und offen gehaltene Sperren */
  private readonly eigene = new Set<string>();
  /** leere Ordner (vollständige Pfade) */
  readonly ordner = new Set<string>();
  /** gelöschte Dateien (Sicherungen) */
  readonly papierkorb = new Map<string, Uint8Array>();
  private uhr = 0;

  /** Änderungszeit setzen – streng steigend, damit die Reihenfolge von Schreibvorgängen eindeutig ist */
  beruehren(pfad: string) {
    this.uhr = Math.max(Date.now(), this.uhr + 1);
    this.geaendert.set(pfad, this.uhr);
  }

  constructor(readonly rechnerInfo: Rechner = { benutzer: 'test', computer: 'TEST-PC', prozess: 4242 }) {}

  private pfad(root: string, rel: string) {
    return `${root.replace(/[\\/]+$/, '').replace(/\\/g, '/')}/${rel}`;
  }

  async liste(root: string, tiefe: number): Promise<Eintrag[]> {
    const basis = `${root.replace(/[\\/]+$/, '').replace(/\\/g, '/')}/`;
    const out = new Map<string, Eintrag>();
    const alle: [string, Uint8Array | null][] = [...this.dateien, ...[...this.ordner].map((o): [string, null] => [`${o}/`, null])];
    for (const [p, v] of alle) {
      if (!p.startsWith(basis)) continue;
      const teile = p.slice(basis.length).split('/');
      for (let i = 1; i <= Math.min(teile.length, tiefe); i++) {
        const rel = teile.slice(0, i).join('/');
        if (!rel) continue;
        const ordner = i < teile.length;
        if (!out.has(rel)) out.set(rel, { pfad: rel, ordner, groesse: ordner || !v ? 0 : v.length, geaendert: this.geaendert.get(basis + rel) ?? 0 });
      }
    }
    return [...out.values()].sort((a, b) => a.pfad.toLowerCase().localeCompare(b.pfad.toLowerCase()));
  }

  async lies(root: string, pfad: string): Promise<Uint8Array | null> {
    return this.dateien.get(this.pfad(root, pfad)) ?? null;
  }

  async ersetze(root: string, pfad: string, daten: Uint8Array): Promise<void> {
    const p = this.pfad(root, pfad);
    if (!pfad.toLowerCase().endsWith('.frmsjf')) throw new Error(`${pfad}: nur Formulare dürfen ersetzt werden`);
    if (!this.dateien.has(p)) throw new Error(`${pfad}: nicht gefunden`);
    this.dateien.set(p, daten);
    this.beruehren(p);
    this.schreibvorgaenge.push(`ersetze ${pfad}`);
  }

  async sperreSetzen(root: string, pfad: string, daten: Uint8Array): Promise<boolean> {
    const p = this.pfad(root, pfad);
    if (this.dateien.has(p)) return false;
    this.dateien.set(p, daten);
    this.eigene.add(p);
    this.schreibvorgaenge.push(`sperre ${pfad}`);
    return true;
  }

  async sperreLoesen(root: string, pfad: string, daten: Uint8Array): Promise<boolean> {
    const p = this.pfad(root, pfad);
    const vorhanden = this.dateien.get(p);
    this.eigene.delete(p);
    if (!vorhanden || !gleich(vorhanden, daten)) return false;
    if (this.offeneSperren.has(p)) throw new Error(`${pfad}: Die Sperre wird gerade von einem anderen Programm benutzt`);
    this.dateien.delete(p);
    this.schreibvorgaenge.push(`entsperre ${pfad}`);
    return true;
  }

  async sperrePruefen(root: string, pfad: string): Promise<SperrProbe | null> {
    const p = this.pfad(root, pfad);
    const inhalt = this.dateien.get(p);
    if (!inhalt) return null;
    return { inhalt, offen: this.offeneSperren.has(p) || this.eigene.has(p), eigen: this.eigene.has(p), geaendert: this.geaendert.get(p) ?? Date.now() };
  }

  async prozess(pid: number): Promise<string | null> {
    return this.prozesse.get(pid) ?? null;
  }

  async inOffice(root: string, pfad: string): Promise<boolean> {
    const p = this.pfad(root, pfad);
    const ordner = p.slice(0, p.lastIndexOf('/') + 1);
    const name = p.slice(ordner.length);
    return this.dateien.has(`${ordner}~$${name}`) || this.dateien.has(`${ordner}~$${name.slice(2)}`);
  }

  async dokumentAnlegen(root: string, pfad: string, daten: Uint8Array): Promise<void> {
    const p = this.pfad(root, pfad);
    // dieselben Endungen wie die Hülle (DOKUMENTE in src-tauri/src/befehle.rs)
    if (!/\.(pdf|xlsx|xlsm|docx|oap)$/i.test(pfad)) throw new Error(`${pfad}: Nur PDF-, Excel-, Word- und Projektdateien dürfen hier gespeichert werden`);
    if (this.dateien.has(p)) throw new Error(`${pfad}: Die Datei gibt es schon`);
    this.dateien.set(p, daten);
    this.beruehren(p);
    this.schreibvorgaenge.push(`neu ${pfad}`);
  }

  async dokumentErsetzen(root: string, pfad: string, daten: Uint8Array, stand: DateiStand): Promise<void> {
    const p = this.pfad(root, pfad);
    if (!/\.(pdf|xlsx|xlsm|docx|oap)$/i.test(pfad)) throw new Error(`${pfad}: Nur PDF-, Excel-, Word- und Projektdateien dürfen hier gespeichert werden`);
    if (!this.dateien.has(p)) throw new Error(`${pfad}: Datei nicht gefunden`);
    if (await this.inOffice(root, pfad)) throw new Error(`${pfad}: Die Datei ist gerade in Excel bzw. Word geöffnet – bitte dort schließen`);
    if (this.dateien.get(p)!.length !== stand.groesse || (this.geaendert.get(p) ?? 0) !== stand.geaendert) throw new Error(`${pfad}: wurde inzwischen geändert – bitte neu laden`);
    this.dateien.set(p, daten);
    this.beruehren(p);
    this.schreibvorgaenge.push(`dokument ${pfad}`);
  }

  async ordnerAnlegen(root: string, pfad: string): Promise<void> {
    this.ordner.add(this.pfad(root, pfad));
    this.schreibvorgaenge.push(`ordner ${pfad}`);
  }

  async formularAnlegen(root: string, pfad: string, daten: Uint8Array): Promise<void> {
    const p = this.pfad(root, pfad);
    if (!/\.frmsjf$/i.test(pfad)) throw new Error(`${pfad}: Nur Formulare (.frmsjf) dürfen hier angelegt werden`);
    if (this.dateien.has(p)) throw new Error(`${pfad}: Das Formular gibt es schon`);
    this.dateien.set(p, daten);
    this.beruehren(p);
    this.schreibvorgaenge.push(`formular ${pfad}`);
  }

  async kopieren(root: string, von: string, nach: string): Promise<void> {
    const q = this.dateien.get(this.pfad(root, von));
    if (!q) throw new Error(`${von}: Datei nicht gefunden`);
    if (this.dateien.has(this.pfad(root, nach))) throw new Error(`${nach}: Die Datei gibt es schon`);
    this.dateien.set(this.pfad(root, nach), q.slice());
    this.beruehren(this.pfad(root, nach));
    this.schreibvorgaenge.push(`kopiere ${von} → ${nach}`);
  }

  async umbenennen(root: string, von: string, nach: string): Promise<void> {
    if (istFormaDatei(von) || istFormaDatei(nach)) throw new Error(`${von}: Projektkarte, Sperrdateien und Projekttitel werden hier nicht umbenannt`);
    const q = this.dateien.get(this.pfad(root, von));
    if (!q) throw new Error(`${von}: Datei nicht gefunden`);
    if (await this.inOffice(root, von)) throw new Error(`${von}: Die Datei ist gerade in Excel bzw. Word geöffnet – bitte dort schließen`);
    if (this.dateien.has(this.pfad(root, nach)) && von.toLowerCase() !== nach.toLowerCase()) throw new Error(`${nach}: Die Datei gibt es schon`);
    this.dateien.delete(this.pfad(root, von));
    this.dateien.set(this.pfad(root, nach), q);
    this.geaendert.set(this.pfad(root, nach), this.geaendert.get(this.pfad(root, von)) ?? 0);
    this.schreibvorgaenge.push(`umbenennen ${von} → ${nach}`);
  }

  async formularUmbenennen(root: string, von: string, nach: string, sperre: Uint8Array): Promise<void> {
    const ordner = (p: string) => p.slice(0, p.lastIndexOf('/'));
    if (!/\.frmsjf$/i.test(von) || !/\.frmsjf$/i.test(nach)) throw new Error(`${von}: Nur Formulare (.frmsjf) werden hier umbenannt`);
    if (ordner(von) !== ordner(nach)) throw new Error(`${von}: Formulare werden nur im selben Ordner umbenannt`);
    const q = this.dateien.get(this.pfad(root, von));
    if (!q) throw new Error(`${von}: Formular nicht gefunden`);
    // wie die Hülle: eine Sperrdatei mit genau diesem Inhalt gehört der App
    const eigen = (p: string) => {
      const d = this.dateien.get(this.pfad(root, p));
      return !!d && d.length === sperre.length && d.every((b, i) => b === sperre[i]);
    };
    const gleich = von.toLowerCase() === nach.toLowerCase();
    if (!gleich && (this.dateien.has(this.pfad(root, nach)) || (this.dateien.has(this.pfad(root, sperrPfad(nach))) && !eigen(sperrPfad(nach)))))
      throw new Error(`${nach}: Das Formular gibt es schon`);
    if (this.dateien.has(this.pfad(root, sperrPfad(von))) && !eigen(sperrPfad(von))) throw new Error(`${von}: Das Formular ist gerade geöffnet (Sperrdatei vorhanden) – bitte erst dort schließen`);
    this.dateien.delete(this.pfad(root, von));
    this.dateien.set(this.pfad(root, nach), q);
    this.geaendert.set(this.pfad(root, nach), this.geaendert.get(this.pfad(root, von)) ?? 0);
    this.schreibvorgaenge.push(`formular umbenennen ${von} → ${nach}`);
  }

  async loeschen(root: string, pfad: string): Promise<void> {
    if (nurFormaLoescht(pfad)) throw new Error(`${pfad}: Projektkarte, Sperrdateien und Projekttitel werden hier nicht gelöscht`);
    if (/\.frmsjf$/i.test(pfad) && this.dateien.has(this.pfad(root, sperrPfad(pfad)))) throw new Error(`${pfad}: Das Formular ist gerade geöffnet (Sperrdatei vorhanden) – bitte erst dort schließen`);
    const p = this.pfad(root, pfad);
    const q = this.dateien.get(p);
    if (!q) throw new Error(`${pfad}: Datei nicht gefunden`);
    if (await this.inOffice(root, pfad)) throw new Error(`${pfad}: Die Datei ist gerade in Excel bzw. Word geöffnet – bitte dort schließen`);
    this.papierkorb.set(p, q);
    this.dateien.delete(p);
    this.schreibvorgaenge.push(`lösche ${pfad}`);
  }

  async projektkarteLesen(root: string, pfad: string): Promise<Projektkarte | null> {
    const pk = this.projektkarten.get(this.pfad(root, pfad));
    return pk ? structuredClone(pk) : null;
  }

  async projektkarteSchreiben(root: string, pfad: string, aenderungen: PkAenderung[]): Promise<void> {
    const pk = this.projektkarten.get(this.pfad(root, pfad));
    if (!pk) throw new Error(`${pfad}: nicht gefunden`);
    const ziele = aenderungen.map((a) => {
      const e = pk.eintraege.find((x) => x.gruppe === a.gruppe && x.id === a.id && x.typ === a.typ);
      if (!e) throw new Error(`Eintrag ${a.gruppe}/${a.id} gibt es nicht`);
      if (a.spalte === 'texte') {
        pkBytes(a.neu);
        if (e.typ !== 1 && e.typ !== 2) throw new Error(`Eintrag ${a.gruppe}/${a.id} ist kein Text`);
        if (e.text !== a.alt) throw new Error(`Die Projektdaten wurden inzwischen geändert (${e.titel})`);
      } else {
        if (![4, 8, 16].includes(e.typ)) throw new Error(`Eintrag ${a.gruppe}/${a.id} ist keine Auswahl`);
        if (e.zahl !== a.alt) throw new Error(`Die Projektdaten wurden inzwischen geändert (${e.titel})`);
      }
      return { e, a };
    });
    for (const { e, a } of ziele) {
      if (a.spalte === 'texte') e.text = a.neu;
      else e.zahl = a.neu;
    }
    this.schreibvorgaenge.push(`projektkarte ${pfad} (${aenderungen.length})`);
  }

  async rechner(): Promise<Rechner> {
    return this.rechnerInfo;
  }

}
