/**
 * Projektdatei anlegen, öffnen und speichern. Desktop: Projektdatei im Projektordner, gezielt ersetzt (nur `projekt.json`
 * ändert sich; bei gleichzeitigen Änderungen anderer Apps wird neu gelesen und zusammengeführt). Web: Datei aus dem
 * Dateidialog, Speichern lädt die geänderte Datei herunter.
 */

import { ARCHIV_ENDUNG, readProjectFile, writeArchive } from '@core/archive';
import { APP_NAMEN } from '@core/appNamen';
import { merkmaleAusRoh, merkmalSetzen, pruefungSetzen } from '@core/baurecht/projekt';
import type { Project } from '@core/model';
import { createProject } from '@core/model';
import { isTauri, saveBinaryFile, saveMergedFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { dateiname, ohneEndung, ordnerVon, relativ } from '@core/platform/pfade';
import { projektDateiWaehlen } from '@core/platform/projektDatei';
import { projektdateiSchreiben, tauriProjektordner } from '@core/platform/projektordner';
import { projektdateiAendern, projektdateiRoh } from '@core/projektdatei';
import type { GewaehltesProjekt } from '@core/ui/ProjektWahl';
import { oeffnenFehlgeschlagen } from '@core/ui/Rueckfrage';
import { gleich } from '@core/zusammenfuehren';
import type { Projektquelle, Zustand } from './store';
import { useBaurecht } from './store';

const log = logger('baurecht');
const APP = APP_NAMEN.baurecht.name;
const DATEITYP = { filterName: 'Projektdatei', extension: ARCHIV_ENDUNG, mime: 'application/zip' };

/** Projektdatei auf dem Rechner bzw. Netzlaufwerk: „Speichern“ ersetzt sie gezielt */
function amOrt(datei: string, ordner?: string): Extract<Projektquelle, { art: 'ordner' }> {
  const pfad = ordner ? relativ(ordner, datei) : null;
  return pfad ? { art: 'ordner', root: ordner!, pfad, datei } : { art: 'ordner', root: ordnerVon(datei) ?? '', pfad: dateiname(datei), datei };
}

/** Projektdatei übernehmen. Eine ältere JSON-Fassung wird zum Archiv und braucht beim Speichern einen neuen Ort – das Original bleibt. */
function uebernehmen(quelle: Projektquelle, bytes: Uint8Array): void {
  const project = readProjectFile(bytes);
  // Archive sind ZIP-Dateien („PK“)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    useBaurecht.getState().projektSetzen(quelle.art === 'datei' ? { ...quelle, bytes } : quelle, project, projektdateiRoh(bytes));
    return;
  }
  const archiv = writeArchive(project, { app: APP });
  const name = `${ohneEndung(quelle.art === 'ordner' ? dateiname(quelle.datei) : quelle.name)}.${ARCHIV_ENDUNG}`;
  useBaurecht.getState().projektSetzen({ art: 'datei', name, bytes: archiv }, project, projektdateiRoh(archiv));
}

/** neues, leeres Projekt – einen Ort bekommt es beim ersten Speichern */
export function neuesProjekt(): void {
  const project = createProject();
  uebernehmen({ art: 'datei', name: `${project.name}.${ARCHIV_ENDUNG}`, bytes: new Uint8Array() }, writeArchive(project, { app: APP }));
}

/** Rückfrage nach ungespeicherten Änderungen; true = weiter */
type Weiter = () => Promise<boolean>;

type Offen = Pick<Zustand, 'quelle' | 'antrag' | 'pruefung' | 'merkmale'>;
/** noch derselbe Stand offen: nichts geöffnet, wiederhergestellt oder bearbeitet */
const unveraendert = (a: Offen, b: Offen) => a.quelle === b.quelle && a.antrag === b.antrag && a.pruefung === b.pruefung && a.merkmale === b.merkmale;

/**
 * Projekt aus der Projektwahl bzw. aus ATLAS (Desktop) öffnen; false, wenn abgebrochen. `weiter` wird vor dem Lesen
 * gefragt (danach steht auch ein eben gespeicherter Stand darin) und erneut, wenn sich während des Lesens etwas geändert
 * hat – auch der Zwischenstand der letzten Sitzung kann dabei erst wiederhergestellt worden sein.
 */
export async function ausProjektwahl(g: Pick<GewaehltesProjekt, 'ordner' | 'datei'>, weiter: Weiter = async () => true): Promise<boolean> {
  const quelle = amOrt(g.datei, g.ordner);
  for (;;) {
    if (!(await weiter())) return false;
    const vorher = useBaurecht.getState();
    const r = await tauriProjektordner.liesMitStand(quelle.root, quelle.pfad);
    if (!r) throw new Error(`${g.datei}: nicht gefunden`);
    if (!unveraendert(vorher, useBaurecht.getState())) continue;
    uebernehmen(quelle, r.daten);
    log.info('Projekt geöffnet', { datei: g.datei });
    return true;
  }
}

/**
 * Projektdatei über den Dateidialog öffnen. `weiter` fragt nach ungespeicherten Änderungen, falls während der Dateiwahl
 * weitergearbeitet wurde. Ist die Datei nicht lesbar, sagt es eine Meldung und das offene Projekt bleibt.
 */
export async function dateiOeffnen(weiter: Weiter = async () => true): Promise<boolean> {
  let vorher = useBaurecht.getState();
  let name: string | undefined;
  try {
    const d = await projektDateiWaehlen({ datei: vorher.quelle?.art === 'ordner' ? vorher.quelle.datei : null });
    if (!d) return false;
    name = d.name;
    // unlesbar? Dann nicht erst nach dem offenen Projekt fragen
    readProjectFile(d.bytes);
    const quelle: Projektquelle = d.pfad ? amOrt(d.pfad) : { art: 'datei', name: d.name, bytes: d.bytes };
    let bytes = d.bytes;
    while (!unveraendert(vorher, useBaurecht.getState())) {
      if (!(await weiter())) return false;
      vorher = useBaurecht.getState();
      // dabei kann dieselbe Datei gespeichert worden sein
      if (quelle.art === 'ordner') bytes = (await tauriProjektordner.liesMitStand(quelle.root, quelle.pfad))?.daten ?? bytes;
    }
    uebernehmen(quelle, bytes);
    log.info('Projekt geöffnet', { datei: d.pfad ?? d.name });
    return true;
  } catch (e) {
    log.warn('Datei nicht geöffnet', e);
    await oeffnenFehlgeschlagen(e, name);
    return false;
  }
}

/**
 * die Änderungen dieser App auf `projekt.json` anwenden: geänderte Merkmale und die Prüfung des Antrags (je Eintrag
 * zusammengeführt). Einträge, die inzwischen auch eine andere Instanz geändert hat, landen in `konflikte`. `s` ist der Stand,
 * der geschrieben wird: beim Speichern der von seinem Beginn – nach dem Warten kann ein anderes Projekt offen sein.
 */
export function aenderungenAnwenden(
  roh: Record<string, unknown>,
  konflikte: string[] = [],
  s: Pick<Zustand, 'antrag' | 'merkmale' | 'merkmaleDatei' | 'pruefung' | 'pruefungDatei'> = useBaurecht.getState(),
): Record<string, unknown> {
  let out = roh;
  const namen = new Set([...Object.keys(s.merkmale), ...Object.keys(s.merkmaleDatei)]);
  const inDatei = merkmaleAusRoh(roh, s.antrag);
  for (const n of namen)
    if ((s.merkmale[n] ?? '') !== (s.merkmaleDatei[n] ?? '')) {
      // auch Formulare kann das Merkmal inzwischen geändert haben
      if ((inDatei[n] ?? '') !== (s.merkmaleDatei[n] ?? '') && (inDatei[n] ?? '') !== (s.merkmale[n] ?? '')) konflikte.push(`Merkmal ${n}`);
      out = merkmalSetzen(out, s.antrag, n, s.merkmale[n] ?? '');
    }
  return pruefungSetzen(out, s.antrag, s.pruefung, s.pruefungDatei, { konflikte });
}

/** `gewechselt`: gespeichert, aber inzwischen ist ein anderes Projekt offen – es bleibt unberührt */
export type SpeicherErgebnis = 'abgebrochen' | 'gespeichert' | 'gewechselt';

/** Stand der Datei übernehmen – nur, wenn noch das Projekt offen ist, das gespeichert wurde (`seit`: Stand bei Beginn) */
function gespeichertUebernehmen(seit: Zustand, roh: Record<string, unknown>, quelle?: Projektquelle, project?: Project): SpeicherErgebnis {
  const s = useBaurecht.getState();
  if (s.quelle !== seit.quelle) {
    log.info('Nach dem Speichern ist ein anderes Projekt offen – es bleibt, wie es ist');
    return 'gewechselt';
  }
  s.gespeichert(roh, quelle, seit, project);
  return 'gespeichert';
}

/**
 * Speichern. `konflikte` sammelt Einträge, die gleichzeitig anderswo geändert wurden. Was sich währenddessen ändert,
 * bleibt danach erhalten (ungespeichert). `unter`: immer den Speichern-Dialog zeigen; ihn bekommt auf dem Desktop auch
 * ein Projekt, das noch keinen Ort hat.
 */
export async function speichernJetzt(konflikte: string[] = [], unter = false): Promise<SpeicherErgebnis> {
  // der Store ersetzt seine Teile immer, er verändert sie nie: dieser Stand bleibt, wie er ist
  const seit = useBaurecht.getState();
  const q = seit.quelle;
  if (!q) return 'abgebrochen';
  if (unter || q.art === 'datei') return inNeueDatei(seit, q, konflikte, unter);
  let neu: Record<string, unknown> | null = null;
  const geschrieben = await projektdateiSchreiben(tauriProjektordner, q.root, q.pfad, (roh) => {
    konflikte.length = 0;
    return (neu = aenderungenAnwenden(roh, konflikte, seit));
  });
  // frisch lesen: so steht in der App genau, was in der Datei steht (auch Änderungen anderer Apps)
  const r = await tauriProjektordner.liesMitStand(q.root, q.pfad);
  const roh = r ? projektdateiRoh(r.daten) : neu;
  let project: Project | undefined;
  try {
    project = r ? readProjectFile(r.daten) : undefined;
  } catch {
    project = undefined;
  }
  log.info(geschrieben ? 'Gespeichert' : 'Nichts zu speichern – Datei unverändert', { datei: q.datei, konflikte: konflikte.length });
  return roh ? gespeichertUebernehmen(seit, roh, undefined, project) : 'gespeichert';
}

/** Inhalt der offenen Projektdatei; fehlt sie inzwischen, entsteht er aus dem offenen Projekt neu */
async function ausgangsstand(q: Projektquelle, project: Project): Promise<Uint8Array> {
  if (q.art === 'datei') return q.bytes;
  const r = await tauriProjektordner.liesMitStand(q.root, q.pfad);
  return r?.daten ?? writeArchive(project, { app: APP });
}

/** Desktop: Ziel im Speichern-Dialog wählen (null = abgebrochen) – vorab, damit bekannt ist, ob es die offene Datei selbst ist */
async function zielWaehlen(defaultName: string, defaultDir: string | null): Promise<string | null> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string | null>('pick_save_path', { defaultName, defaultDir, filterName: DATEITYP.filterName, extensions: [DATEITYP.extension] });
}

/** derselbe Pfad unter Windows: Groß-/Kleinschreibung und Schreibweise der Trenner zählen nicht */
const gleicherPfad = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** Desktop: Ziel im Speichern-Dialog wählen, danach ist es die offene Datei. Web: Datei herunterladen. */
async function inNeueDatei(beginn: Zustand, q: Projektquelle, konflikte: string[], unter: boolean): Promise<SpeicherErgebnis> {
  const name = q.art === 'ordner' ? dateiname(q.datei) : q.name;
  const ziel = isTauri() ? await zielWaehlen(name, q.art === 'ordner' ? ordnerVon(q.datei) : null) : null;
  if (isTauri() && !ziel) return 'abgebrochen';
  // bei offenem Dialog weitergearbeitet: der neuere Stand; ein anderes Projekt geöffnet: der, für den der Ort gewählt wurde
  const jetzt = useBaurecht.getState();
  const seit = jetzt.quelle === q ? jetzt : beginn;
  // erst nach der Wahl lesen: bei offenem Dialog kann eine andere App gespeichert haben
  const basis = await ausgangsstand(q, seit.project!);
  const zusammengefuehrt = (stand: Uint8Array) => {
    konflikte.length = 0;
    return projektdateiAendern(stand, (roh) => aenderungenAnwenden(roh, konflikte, seit)) ?? stand;
  };
  let bytes = zusammengefuehrt(basis);
  if (!ziel) {
    const ok = await saveBinaryFile({ data: bytes, defaultName: name, ...DATEITYP });
    return ok ? gespeichertUebernehmen(seit, projektdateiRoh(bytes), { art: 'datei', name, bytes }) : 'abgebrochen';
  }
  // die offene Datei selbst gewählt: wie „Speichern“ mit ihrem jetzigen Inhalt zusammenführen, nicht ersetzen
  const dieselbe = q.art === 'ordner' && gleicherPfad(ziel, q.datei);
  let ersetzt = false;
  const pfad = await saveMergedFile({
    pfad: ziel,
    defaultName: name,
    ...DATEITYP,
    // eine andere Datei zu ersetzen hat der Dialog bestätigen lassen; ihr Inhalt kommt vorher in den App-Ordner
    sicherung: () => ersetzt,
    build: (vorhanden) => {
      if (dieselbe && vorhanden) return (bytes = zusammengefuehrt(vorhanden));
      ersetzt = !!vorhanden && !gleich(vorhanden, basis);
      return bytes;
    },
  });
  if (!pfad) return 'abgebrochen';
  log.info(unter ? 'Unter neuem Namen gespeichert' : 'Gespeichert', { datei: pfad, konflikte: konflikte.length });
  return gespeichertUebernehmen(seit, projektdateiRoh(bytes), amOrt(pfad), readProjectFile(bytes));
}
