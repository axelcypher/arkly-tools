import { ARCHIV_ENDUNG, readProjectFile, writeArchive } from '../archive';
import type { Project } from '../model';
import { ProjectFormatError } from '../serialize';
import { gleich, gleichesProjekt, zusammenfuehren } from '../zusammenfuehren';
import type { GewaehlteDatei } from './files';
import { dateiname, istPfad, ohneEndung, openFileWithPath, ordnerVon, saveMergedFile } from './files';
import { logger } from './log';
import { sichererName } from './pfade';

const log = logger('datei');

/**
 * Projektdatei der Apps (QUADRIO, TERRIO, NUMIO): Öffnen, Speichern und
 * Speichern unter, Dateinamen für Exporte.
 *
 * `datei` ist auf dem Desktop der vollständige Pfad der geöffneten bzw. zuletzt gespeicherten Datei –
 * „Speichern“ schreibt dann ohne Rückfrage dorthin. Im Browser ist es nur der Dateiname (Download).
 */

export interface ProjektGespeichert {
  /** vollständiger Pfad (Desktop) bzw. Dateiname (Browser) */
  datei: string;
  /** das gespeicherte Projekt – mit den Änderungen, die eine andere App inzwischen in der Datei gespeichert hat */
  project: Project;
  /** true, wenn Änderungen aus der Datei übernommen wurden */
  zusammengefuehrt: boolean;
}

/**
 * Stand nach dem Speichern. `vorher` ist das Projekt, das gespeichert wurde, `gespeichert` das tatsächlich
 * geschriebene (ggf. mit Änderungen anderer Apps), `aktuell` der Stand jetzt. Wurde während des Speicherns
 * (Dialog, Schreiben) weitergearbeitet, werden die Änderungen aus der Datei in den aktuellen Stand übernommen –
 * sonst würde das nächste Speichern sie mit dem älteren eigenen Stand wieder überschreiben.
 */
export function standNachSpeichern(aktuell: Project, vorher: Project, gespeichert: Project): { project: Project; dirty: boolean; verlaufVerwerfen: boolean } {
  if (aktuell === vorher) return { project: gespeichert, dirty: false, verlaufVerwerfen: gespeichert !== aktuell };
  if (gespeichert === vorher) return { project: aktuell, dirty: true, verlaufVerwerfen: false };
  const project = zusammenfuehren(vorher, aktuell, gespeichert);
  const neu = !gleich(project, aktuell);
  return { project: neu ? project : aktuell, dirty: true, verlaufVerwerfen: neu };
}

let speichertGerade = false;
let laufend: Promise<unknown> = Promise.resolve();

/** Läuft gerade ein Speichervorgang? */
export function speichernLaeuft(): boolean {
  return speichertGerade;
}

/**
 * Wartet, bis ein laufendes Speichern fertig ist. Die Apps rufen das vor dem Speichern auf: Ein zweites Strg+S
 * während des ersten speichert danach den dann aktuellen Stand (statt verworfen zu werden).
 */
export async function speichernAbwarten(): Promise<void> {
  while (speichertGerade) await laufend.catch(() => undefined);
}

export function safeFileName(name: string) {
  return sichererName(name, { leer: 'Projekt' });
}

/** Projektdatei bzw. IFC-Modell öffnen (Desktop: nativer Dialog mit Pfad) */
export function projektDateiWaehlen(o: { mitIfc?: boolean; datei?: string | null } = {}): Promise<GewaehlteDatei | null> {
  return openFileWithPath({
    filterName: o.mitIfc ? 'Projekt oder IFC-Modell' : 'Projekt',
    extensions: [ARCHIV_ENDUNG, 'json', ...(o.mitIfc ? ['ifc'] : [])],
    defaultDir: ordnerVon(o.datei),
  });
}

/** Ergänzungen eines Projekts nur für die Datei; `vorbereiten` läuft einmal vor dem Schreiben (z. B. Einstellungen lesen) */
export interface FuerDatei {
  (p: Project): Project;
  vorbereiten?: (p: Project) => Promise<void>;
}

/**
 * Speichert das Projekt als Archiv (.oap). Mit bekanntem Pfad, Basis und ohne `unter` direkt in diese Datei,
 * sonst über den Speichern-Dialog (Vorschlag: bisheriger Dateiname im bisherigen Ordner, sonst der
 * Projektname). Steht in der Zieldatei bereits dasselbe Projekt, werden Änderungen anderer Apps
 * übernommen statt überschrieben (siehe zusammenfuehren.ts). `basis` ist das Projekt, wie es zuletzt
 * geöffnet bzw. gespeichert wurde; ohne Basis wird die Datei ersetzt.
 *
 * Steht in der geöffneten Datei inzwischen etwas, das sich nicht übernehmen lässt (beschädigt, von einer neueren
 * Fassung, ein anderes Projekt), wird sie nicht still ersetzt: Rückfrage mit „Speichern unter …“, „Ersetzen“ (mit
 * Sicherungskopie im App-Ordner) und „Abbrechen“ (liefert null).
 */
export async function projektSpeichern(o: {
  project: Project;
  basis: Project | null;
  /** Pfad bzw. Name der geöffneten/zuletzt gespeicherten Datei */
  datei?: string | null;
  /** „Speichern unter …“: immer den Dialog zeigen */
  unter?: boolean;
  /** App und Version fürs Manifest */
  app: string;
  filterName?: string;
  /** Ergänzungen nur für die Datei (z. B. die für das Büro hinterlegte Excel-Vorlage) */
  fuerDatei?: FuerDatei;
  /** Rückfrage, wenn sich der Inhalt der geöffneten Datei nicht übernehmen lässt (Vorgabe: Dialog der App) */
  nachfragen?: (g: ErsetzenGrund) => Promise<'ersetzen' | 'unter' | null>;
}): Promise<ProjektGespeichert | null> {
  // zweites Speichern während des ersten (Strg+S doppelt): würde die halb geschriebene Datei lesen
  if (speichertGerade) {
    log.info('Speichern läuft bereits – ignoriert');
    return null;
  }
  speichertGerade = true;
  const p = speichernIntern(o);
  laufend = p;
  try {
    return await p;
  } finally {
    speichertGerade = false;
  }
}

/** Warum sich der Inhalt der geöffneten Datei nicht mit dem Projekt zusammenführen lässt */
export interface ErsetzenGrund {
  art: 'unlesbar' | 'fremd';
  datei: string;
  /** Fehler beim Lesen (nur `unlesbar`) */
  fehler?: unknown;
}

/** bricht das Schreiben in `build` ab – die Datei bleibt unverändert, die Rückfrage folgt */
class NichtUebernehmbar extends Error {
  constructor(readonly grund: Omit<ErsetzenGrund, 'datei'>) {
    super(`Inhalt der Projektdatei nicht übernehmbar (${grund.art})`);
  }
}

async function ersetzenFragen(g: ErsetzenGrund): Promise<'ersetzen' | 'unter' | null> {
  const { fragen } = await import('../ui/Rueckfrage');
  const text =
    g.art === 'unlesbar'
      ? 'Die Projektdatei wurde seit dem Öffnen verändert und lässt sich hier nicht mehr lesen – sie ist beschädigt oder stammt aus einer neueren Programmfassung.'
      : 'In der Projektdatei steht inzwischen ein anderes Projekt. Die Änderungen lassen sich nicht zusammenführen.';
  const a = await fragen<'abbrechen' | 'unter' | 'ersetzen'>({
    titel: `‚${dateiname(g.datei)}‘ ersetzen?`,
    text: `${text} Beim Ersetzen geht der Inhalt der Datei verloren; eine Sicherungskopie kommt in den App-Ordner.`,
    ...(g.fehler ? { details: g.fehler instanceof ProjectFormatError ? [g.fehler.message, g.fehler.technisch].filter(Boolean).join('\n') : String(g.fehler) } : {}),
    knoepfe: [
      { id: 'abbrechen', label: 'Abbrechen' },
      { id: 'ersetzen', label: 'Ersetzen', art: 'danger' },
      { id: 'unter', label: 'Speichern unter …', art: 'primary' },
    ],
  });
  return a === 'ersetzen' || a === 'unter' ? a : null;
}

async function speichernIntern(o: Parameters<typeof projektSpeichern>[0]): Promise<ProjektGespeichert | null> {
  await o.fuerDatei?.vorbereiten?.(o.project);
  try {
    return await schreiben(o, false);
  } catch (e) {
    if (!(e instanceof NichtUebernehmbar)) throw e;
    const grund = { ...e.grund, datei: o.datei! };
    log.warn(`Projektdatei nicht ersetzt: ${e.message}`, { datei: grund.datei, fehler: grund.fehler });
    const a = await (o.nachfragen ?? ersetzenFragen)(grund);
    if (a === 'unter') return schreiben({ ...o, unter: true }, false);
    return a === 'ersetzen' ? schreiben(o, true) : null;
  }
}

/** `ersetzen`: eine nicht übernehmbare Datei am bekannten Pfad ersetzen (nach Rückfrage), mit Sicherungskopie */
async function schreiben(o: Parameters<typeof projektSpeichern>[0], ersetzen: boolean): Promise<ProjektGespeichert | null> {
  // Dateien, die erst fuerDatei ergänzt (z. B. die globale Excel-Vorlage) – nicht Teil des Projekts in der App.
  // Gleich heißt: gleiche Art, gleicher Name, gleicher Inhalt; eine andere Vorlage (etwa die projektbezogene eines
  // Kollegen) ist eine echte Änderung und bleibt erhalten.
  const eigeneIds = new Set((o.project.dateien ?? []).map((d) => d.id));
  const zusatz = ((o.fuerDatei ? o.fuerDatei(o.project) : o.project).dateien ?? []).filter((d) => !eigeneIds.has(d.id));
  const istZusatz = (d: NonNullable<Project['dateien']>[number]) => !eigeneIds.has(d.id) && zusatz.some((z) => z.art === d.art && z.name === d.name && gleich(z.daten, d.daten));
  const ohneZusatz = (p: Project): Project => {
    if (!zusatz.length) return p;
    const dateien = (p.dateien ?? []).filter((d) => !istZusatz(d));
    const { dateien: _weg, ...rest } = p;
    void _weg;
    return dateien.length ? { ...rest, dateien } : (rest as Project);
  };
  const bisher = o.datei && /\.oap$/i.test(o.datei) ? o.datei : null;
  const vorschlag = bisher ? dateiname(bisher) : `${safeFileName(o.datei ? ohneEndung(dateiname(o.datei)) : o.project.name)}.${ARCHIV_ENDUNG}`;
  let project = o.project;
  let zusammengefuehrt = false;
  // ohne Rückfrage nur in eine Datei, aus der das Projekt stammt (basis) – ein neues Projekt (z. B. aus
  // einer IFC übernommen) könnte sonst eine fremde Datei gleichen Namens überschreiben
  const pfad = !o.unter && o.basis && bisher && istPfad(bisher) ? bisher : null;
  let uebernommen = true;
  /** am bekannten Pfad hat niemand das Ersetzen bestätigt, im Dialog schon (dort nur Sicherungskopie) */
  const nichtUebernehmbar = (grund: Omit<ErsetzenGrund, 'datei'>) => {
    if (pfad && !ersetzen) throw new NichtUebernehmbar(grund);
    log.warn('Vorhandene Datei wird ersetzt', grund);
  };
  const datei = await saveMergedFile({
    defaultName: vorschlag,
    defaultDir: ordnerVon(o.datei),
    pfad,
    filterName: o.filterName ?? 'Projekt',
    extension: ARCHIV_ENDUNG,
    mime: 'application/zip',
    sicherung: () => !uebernommen,
    // läuft erneut, wenn jemand zwischen Lesen und Schreiben gespeichert hat – jedes Mal vom eigenen Stand aus
    build: (vorhanden) => {
      project = o.project;
      zusammengefuehrt = false;
      uebernommen = !vorhanden;
      if (vorhanden && o.basis) {
        let aufPlatte: Project | null = null;
        try {
          aufPlatte = readProjectFile(vorhanden);
        } catch (e) {
          nichtUebernehmbar({ art: 'unlesbar', fehler: e });
        }
        if (aufPlatte) {
          if (gleichesProjekt(o.basis, aufPlatte)) {
            uebernommen = true;
            project = zusammenfuehren(o.basis, o.project, aufPlatte);
            // nur Ergänzungen für die Datei (z. B. die globale Excel-Vorlage aus dem letzten Speichern) zählen nicht
            // als Änderung – sonst ginge nach jedem Speichern der Verlauf (Rückgängig) verloren
            zusammengefuehrt = !gleich(ohneZusatz(project), ohneZusatz(o.project));
            if (!zusammengefuehrt) project = o.project;
            if (zusammengefuehrt) log.info('Änderungen anderer Apps aus der Datei übernommen', { name: o.project.name });
          } else nichtUebernehmbar({ art: 'fremd' });
        }
      }
      return writeArchive(o.fuerDatei ? o.fuerDatei(project) : project, { app: o.app });
    },
  });
  if (datei) log.info('Projekt gespeichert', { datei, zusammengefuehrt });
  return datei ? { datei, project, zusammengefuehrt } : null;
}

/**
 * Vorschlag für Exportdateien: „<Dateiname des Projekts> <Zusatz>.<Endung>“, z. B.
 * „Haus Müller WoFl+BGF+BRI.xlsx“. Ohne gespeicherte Projektdatei gilt der Projektname.
 */
export function exportDateiname(o: { datei?: string | null; projektName: string; zusatz: string; endung: string }): string {
  const basis = o.datei ? ohneEndung(dateiname(o.datei)) : o.projektName;
  return `${safeFileName(basis)} ${o.zusatz}.${o.endung}`.replace(/\s+/g, ' ');
}

/** Ordner, in dem Export-Dialoge starten: der Ordner der Projektdatei (nur Desktop) */
export function exportOrdner(datei?: string | null): string | null {
  return ordnerVon(datei);
}

/**
 * Drucken bzw. „Als PDF speichern“: Der Druckdialog schlägt den Dokumenttitel als Dateinamen vor –
 * für die Dauer des Drucks wird er auf den Exportnamen gesetzt (ohne Endung).
 */
export function druckenAls(o: { datei?: string | null; projektName: string; zusatz: string }) {
  const vorher = document.title;
  document.title = ohneEndung(exportDateiname({ ...o, endung: 'pdf' }));
  const zurueck = () => {
    document.title = vorher;
    window.removeEventListener('afterprint', zurueck);
  };
  window.addEventListener('afterprint', zurueck);
  window.print();
  // Browser ohne afterprint-Ereignis: spätestens nach dem (blockierenden) Druckaufruf zurücksetzen
  setTimeout(zurueck, 1000);
}
