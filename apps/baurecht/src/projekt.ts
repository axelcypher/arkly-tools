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
import type { Projektquelle } from './store';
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

/** Projekt aus der Projektwahl bzw. aus ATLAS (Desktop) öffnen */
export async function ausProjektwahl(g: Pick<GewaehltesProjekt, 'ordner' | 'datei'>): Promise<void> {
  const quelle = amOrt(g.datei, g.ordner);
  const r = await tauriProjektordner.liesMitStand(quelle.root, quelle.pfad);
  if (!r) throw new Error(`${g.datei}: nicht gefunden`);
  uebernehmen(quelle, r.daten);
  log.info('Projekt geöffnet', { datei: g.datei });
}

/**
 * Projektdatei über den Dateidialog öffnen. `weiter` fragt nach ungespeicherten Änderungen, falls während der Dateiwahl
 * weitergearbeitet wurde. Ist die Datei nicht lesbar, sagt es eine Meldung und das offene Projekt bleibt.
 */
export async function dateiOeffnen(weiter: () => Promise<boolean> = async () => true): Promise<boolean> {
  const vorher = useBaurecht.getState();
  let name: string | undefined;
  try {
    const d = await projektDateiWaehlen({ datei: vorher.quelle?.art === 'ordner' ? vorher.quelle.datei : null });
    if (!d) return false;
    name = d.name;
    // unlesbar? Dann nicht erst nach dem offenen Projekt fragen
    readProjectFile(d.bytes);
    const jetzt = useBaurecht.getState();
    if ((jetzt.quelle !== vorher.quelle || jetzt.pruefung !== vorher.pruefung || jetzt.merkmale !== vorher.merkmale) && !(await weiter())) return false;
    uebernehmen(d.pfad ? amOrt(d.pfad) : { art: 'datei', name: d.name, bytes: d.bytes }, d.bytes);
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
 * zusammengeführt). Einträge, die inzwischen auch eine andere Instanz geändert hat, landen in `konflikte`.
 */
export function aenderungenAnwenden(roh: Record<string, unknown>, konflikte: string[] = []): Record<string, unknown> {
  const s = useBaurecht.getState();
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

/** Stand bei Beginn des Speicherns: was sich währenddessen ändert, bleibt danach erhalten (gespeichert(…, seit)) */
const standJetzt = () => {
  const { pruefung, merkmale } = useBaurecht.getState();
  return { pruefung: structuredClone(pruefung), merkmale: { ...merkmale } };
};

/**
 * Speichern; true, wenn gespeichert wurde. `konflikte` sammelt Einträge, die gleichzeitig anderswo geändert wurden.
 * `unter`: immer den Speichern-Dialog zeigen; ihn bekommt auf dem Desktop auch ein Projekt, das noch keinen Ort hat.
 */
export async function speichernJetzt(konflikte: string[] = [], unter = false): Promise<boolean> {
  const q = useBaurecht.getState().quelle;
  if (!q) return false;
  if (unter || q.art === 'datei') return inNeueDatei(q, konflikte, unter);
  const seit = standJetzt();
  let neu: Record<string, unknown> | null = null;
  const geschrieben = await projektdateiSchreiben(tauriProjektordner, q.root, q.pfad, (roh) => {
    konflikte.length = 0;
    return (neu = aenderungenAnwenden(roh, konflikte));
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
  if (roh) useBaurecht.getState().gespeichert(roh, undefined, seit, project);
  log.info(geschrieben ? 'Gespeichert' : 'Nichts zu speichern – Datei unverändert', { datei: q.datei, konflikte: konflikte.length });
  return true;
}

/** Inhalt der offenen Projektdatei; fehlt sie inzwischen, entsteht er aus dem offenen Projekt neu */
async function ausgangsstand(q: Projektquelle): Promise<Uint8Array> {
  if (q.art === 'datei') return q.bytes;
  const r = await tauriProjektordner.liesMitStand(q.root, q.pfad);
  return r?.daten ?? writeArchive(useBaurecht.getState().project!, { app: APP });
}

/** Desktop: Ziel im Speichern-Dialog wählen (null = abgebrochen) – vorab, damit bekannt ist, ob es die offene Datei selbst ist */
async function zielWaehlen(defaultName: string, defaultDir: string | null): Promise<string | null> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string | null>('pick_save_path', { defaultName, defaultDir, filterName: DATEITYP.filterName, extensions: [DATEITYP.extension] });
}

/** derselbe Pfad unter Windows: Groß-/Kleinschreibung und Schreibweise der Trenner zählen nicht */
const gleicherPfad = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** Desktop: Ziel im Speichern-Dialog wählen, danach ist es die offene Datei. Web: Datei herunterladen. */
async function inNeueDatei(q: Projektquelle, konflikte: string[], unter: boolean): Promise<boolean> {
  const name = q.art === 'ordner' ? dateiname(q.datei) : q.name;
  const ziel = isTauri() ? await zielWaehlen(name, q.art === 'ordner' ? ordnerVon(q.datei) : null) : null;
  if (isTauri() && !ziel) return false;
  // erst nach der Wahl lesen: bei offenem Dialog kann eine andere App gespeichert haben
  const basis = await ausgangsstand(q);
  const seit = standJetzt();
  const zusammengefuehrt = (stand: Uint8Array) => {
    konflikte.length = 0;
    return projektdateiAendern(stand, (roh) => aenderungenAnwenden(roh, konflikte)) ?? stand;
  };
  let bytes = zusammengefuehrt(basis);
  if (!ziel) {
    const ok = await saveBinaryFile({ data: bytes, defaultName: name, ...DATEITYP });
    if (ok) useBaurecht.getState().gespeichert(projektdateiRoh(bytes), { art: 'datei', name, bytes }, seit);
    return ok;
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
  if (!pfad) return false;
  useBaurecht.getState().gespeichert(projektdateiRoh(bytes), amOrt(pfad), seit, readProjectFile(bytes));
  log.info(unter ? 'Unter neuem Namen gespeichert' : 'Gespeichert', { datei: pfad, konflikte: konflikte.length });
  return true;
}
