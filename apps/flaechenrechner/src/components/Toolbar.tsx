import { eingabeAbschliessen } from '@core/platform/eingabe';
import { APP_NAMEN } from '@core/appNamen';
import { computeProject } from '@core/calc';
import { projectToCsv } from '../core/export';
import { readProjectFile } from '@core/archive';
import { saveTextFile } from '@core/platform/files';
import { exportDateiname, exportOrdner, projektDateiWaehlen, projektSpeichern, speichernAbwarten, speichernLaeuft } from '@core/platform/projektDatei';
import { EXPORT_ZUSATZ, excelExport, vorlage } from '../platform/excelExport';
import type { Project } from '@core/model';
import type { Tool } from '../store/store';
import { restoreIfcModel, rueckgaengig, useEditor, useEinstieg, verwerfenFrageAnmelden } from '../store/store';
import { planLaden } from './BackgroundPanel';
import { IfcImportDialog } from './IfcImportDialog';
import type { SymbolName } from '@core/ui/Symbol';
import { Symbol } from '@core/ui/Symbol';
import { dateiTeil, speichernTeil, verlaufTeil } from '@core/ui/dateiMenue';
import { naechsterSchritt, naechsteWiederholung } from '@core/verlauf';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { DirektExportKnopf, exportUntermenue, useDirektExport } from '@core/ui/DirektExportKnopf';
import { logger } from '@core/platform/log';
import { mitDatei } from '@core/platform/dateiFehler';
import { gleicheDatei } from '@core/platform/konfig';
import { zwischenstandAbwarten } from '@core/platform/zwischenstand';
import { gespeichertMelden } from '@core/ui/gespeichertMelden';
import { zeigeHinweis } from '@core/ui/Hinweis';
import { aenderungenSpeichern, meldung, oeffnenFehlgeschlagen } from '@core/ui/Rueckfrage';

const log = logger('datei');

/** Projekt speichern (Strg+S, „Speichern unter“, Rückfrage vor Öffnen/Beenden); true, wenn gespeichert wurde */
export async function projektSpeichernAktion(unter = false): Promise<boolean> {
  eingabeAbschliessen();
  const gemeint = useEditor.getState().dokument;
  // Strg+S während eines Speicherns: danach den aktuellen Stand speichern (warten mehrere, eines nach dem anderen)
  while (speichernLaeuft()) await speichernAbwarten();
  const { project: p, basis, datei, dokument } = useEditor.getState();
  // inzwischen ein anderes Projekt geöffnet: das nicht ungefragt speichern
  if (dokument !== gemeint) return false;
  try {
    const r = await projektSpeichern({ project: p, basis, datei, unter, app: `${APP_NAMEN.flaechenrechner.name} ${__APP_VERSION__}`, fuerDatei: vorlage.mit });
    // während des Speicherns weitergezeichnet? Dann bleibt der neue Stand ungespeichert (mit den Änderungen aus der Datei).
    if (r) useEditor.getState().markSaved(r.project, r.datei, p, dokument);
    return !!r;
  } catch (e) {
    log.error('Speichern fehlgeschlagen', e);
    await meldung('Speichern fehlgeschlagen', 'Das Projekt ließ sich nicht speichern. Die Änderungen bleiben in der App erhalten.', e);
    return false;
  }
}

/** „Speichern“ bzw. „Speichern unter …“ auf ausdrücklichen Befehl: mit Rückmeldung */
export async function projektSpeichernBefehl(unter = false): Promise<void> {
  if (await projektSpeichernAktion(unter)) gespeichertMelden();
}

/** vor Öffnen/Neu: ungespeicherte Änderungen speichern, verwerfen oder abbrechen; true = weiter */
export async function verwerfenOk(): Promise<boolean> {
  // erst wenn der Zwischenstand der letzten Sitzung gelesen ist, stimmt „ungespeichert“
  await zwischenstandAbwarten();
  for (;;) {
    // ein laufendes Speichern entscheidet erst am Ende, was noch ungespeichert ist
    while (speichernLaeuft()) await speichernAbwarten();
    eingabeAbschliessen();
    if (!useEditor.getState().dirty) return true;
    let gespeichert = false;
    const weiter = await aenderungenSpeichern(useEditor.getState().project.name, async () => (gespeichert = await projektSpeichernAktion()));
    // „Nicht speichern“ bzw. Abbrechen; nach „Speichern“ erneut prüfen: während des Schreibens kann etwas dazugekommen sein
    if (!weiter || !gespeichert) return weiter;
  }
}

verwerfenFrageAnmelden(verwerfenOk);

/** „Verwerfen“ des wiederhergestellten Stands: ein laufendes Speichern abwarten – ist er danach gespeichert, gibt es nichts zu verwerfen */
export async function zwischenstandVerwerfen(): Promise<void> {
  const { dokument } = useEditor.getState();
  while (speichernLaeuft()) await speichernAbwarten();
  const s = useEditor.getState();
  if (s.dokument === dokument && s.wiederhergestellt !== null) s.verwerfen();
}

/**
 * Gelesenes Projekt öffnen. `vorher`: Stand der App, bevor `p` gelesen bzw. die Rückfrage gestellt wurde. Wurde dieselbe
 * Datei seitdem gespeichert, ist `p` der ältere Stand – das offene Projekt bleibt.
 */
function geleseneDateiOeffnen(p: Project, datei: string, vorher: { basis: Project | null; dokument: number }) {
  const jetzt = useEditor.getState();
  if (gleicheDatei(jetzt.datei, datei) && jetzt.dokument === vorher.dokument && jetzt.basis !== vorher.basis) {
    // nach dem Speichern weitergearbeitet und „Nicht speichern“ gewählt: zurück zum gespeicherten Stand
    if (jetzt.dirty) jetzt.verwerfen();
    return;
  }
  jetzt.loadProject(p, p, datei);
  void restoreIfcModel(p);
}

/** Projektdatei über den Dateidialog öffnen (Strg+O, auch aus der Projektübersicht) */
export async function projektDateiOeffnen() {
  if (!(await verwerfenOk())) return;
  const vorher = useEditor.getState();
  let name = '';
  try {
    const f = await projektDateiWaehlen({ datei: vorher.datei });
    if (!f) return;
    name = f.pfad ?? f.name;
    const done = log.time(`Öffnen: ${name}`);
    const p = mitDatei(f.name, () => readProjectFile(f.bytes));
    // während des Dialogs kam etwas dazu (weitergearbeitet, Zwischenstand geladen): erneut fragen, sonst ginge es verloren
    if (useEditor.getState().project !== vorher.project && !(await verwerfenOk())) return;
    // ohne Pfad (Browser) sagt der Name nicht, ob es dieselbe Datei ist: dann immer das Gelesene
    geleseneDateiOeffnen(p, name, f.pfad ? vorher : useEditor.getState());
    done({ bytes: f.bytes.byteLength, geschosse: p.storeys.length, dateien: p.dateien?.length ?? 0 });
  } catch (e) {
    log.error(`Öffnen fehlgeschlagen: ${name}`, e);
    await oeffnenFehlgeschlagen(e, name);
  }
}

/** Neues, leeres Projekt beginnen (Strg+N, Einstieg, Projektübersicht); false, wenn abgebrochen */
export async function projektNeu(): Promise<boolean> {
  if (!(await verwerfenOk())) return false;
  useEditor.getState().newProject();
  return true;
}

/** Projekt aus der Projektübersicht übernehmen; false, wenn abgebrochen wurde (ungespeicherte Änderungen) */
export async function projektUebernehmen(p: Project, datei: string): Promise<boolean> {
  // erst den Zwischenstand der letzten Sitzung lesen lassen: er bringt seinen eigenen Dateistand mit
  await zwischenstandAbwarten();
  const vorher = useEditor.getState();
  if (!(await verwerfenOk())) return false;
  geleseneDateiOeffnen(p, datei, vorher);
  return true;
}

// Symbole aus dem gemeinsamen Satz (SVG statt Emoji/Schriftzeichen); Tooltips sagen, was das Werkzeug tut
const TOOLS: { id: Tool; label: string; symbol: SymbolName; title: string }[] = [
  { id: 'select', label: 'Auswählen', symbol: 'auswahl', title: 'Auswählen und bearbeiten (V)' },
  { id: 'polygon', label: 'Polygon', symbol: 'polygon', title: 'Polygon zeichnen – Punkt für Punkt, Längen eintippbar (P)' },
  { id: 'rect', label: 'Rechteck', symbol: 'rechteck', title: 'Rechteck zeichnen – zwei Ecken oder Maß, z. B. 4,5x3 (R)' },
  { id: 'detect', label: 'Erkennen', symbol: 'erkennen', title: 'Fläche per Klick aus dem Plan erkennen (E)' },
  { id: 'measure', label: 'Messen', symbol: 'lineal', title: 'Strecken und Flächen messen – zählt nicht zur Auswertung (M)' },
];

/** Grund für gesperrte Befehle, solange der Einstieg offen ist */
export const EINSTIEG_GRUND = 'Erst Projekt öffnen oder neu beginnen';

async function csvExportieren() {
  const { project: p, datei } = useEditor.getState();
  try {
    const ok = await saveTextFile({
      defaultName: exportDateiname({ datei, projektName: p.name, zusatz: EXPORT_ZUSATZ, endung: 'csv' }),
      defaultDir: exportOrdner(datei),
      contents: projectToCsv(p, computeProject(p)),
      filterName: 'CSV (Excel)',
      extension: 'csv',
      mime: 'text/csv;charset=utf-8',
    });
    if (ok) zeigeHinweis({ id: 'export', text: 'Flächenaufstellung als CSV exportiert.' });
  } catch (e) {
    log.error('CSV-Export fehlgeschlagen', e);
    await meldung('Export fehlgeschlagen', 'Die CSV-Datei ließ sich nicht schreiben.', e);
  }
}

/** Kopfleiste. `geaendert`: ungespeicherte Änderungen einschließlich einer begonnenen Eingabe (useProjektApp) */
export function Toolbar({ geaendert }: { geaendert: boolean }) {
  const tool = useEditor((s) => s.tool);
  const drawKind = useEditor((s) => s.drawKind);
  // Entwurf auf der Zeichenfläche: Rückgängig nimmt zuerst den letzten Punkt zurück
  const entwurf = useEditor((s) => s.entwurf && s.mainView === '2d');
  const zurueckName = useEditor(naechsterSchritt);
  const vorName = useEditor(naechsteWiederholung);
  const einstieg = useEinstieg();
  const gesperrt = einstieg && EINSTIEG_GRUND;
  // Tooltip des Direktexports nennt den Berechnungsordner – hängt an Projektdatei und Stammdaten
  useEditor((s) => s.datei);
  useEditor((s) => s.project.meta);
  // Kalibrieren braucht einen Plan im aktiven Geschoss
  const hatPlan = useEditor((s) => !!(s.project.storeys.find((x) => x.id === s.activeStoreyId) ?? s.project.storeys[0]).background);
  const st = useEditor.getState();
  const ifcOpen = useEditor((s) => s.ifcOpen);
  const aktivesGeschoss = () => {
    const s = useEditor.getState();
    return (s.project.storeys.find((x) => x.id === s.activeStoreyId) ?? s.project.storeys[0]).id;
  };
  const direktExport = useDirektExport({
    auftrag: () => excelExport.auftrag(useEditor.getState()),
    dialogOeffnen: st.setExcelOpen,
    deaktiviert: einstieg,
    hinweisDeaktiviert: EINSTIEG_GRUND,
    hinweisKurz: EINSTIEG_GRUND,
  });
  const kalibrierenAktiv = tool === 'calibrate' || tool === 'kontrolle';

  return (
    <>
      <Werkzeugleiste
        name="Werkzeugleiste"
        teile={[
          dateiTeil({
            neu: { aktion: () => void projektNeu(), titel: 'Neues, leeres Projekt (fragt bei ungespeicherten Änderungen nach)' },
            oeffnen: { aktion: () => void projektDateiOeffnen() },
            speichernUnter: { aktion: () => void projektSpeichernBefehl(true), gesperrt },
            eigene: [
              {
                text: hatPlan ? 'Plan ersetzen …' : 'Plan laden …',
                symbol: 'bild',
                titel: hatPlan ? 'Plan des Geschosses durch einen anderen ersetzen (PDF, DXF, Bild)' : 'Grundriss als PDF, DXF oder Bild laden – zum Nachzeichnen und Erkennen',
                aktion: () => void planLaden(aktivesGeschoss()),
              },
              { text: 'IFC importieren …', symbol: 'stapel', titel: 'Gebäudemodell als IFC-Datei aus dem CAD-Programm importieren', aktion: () => st.setIfcOpen(true) },
            ],
            exportieren: exportUntermenue({ dialogOeffnen: st.setExcelOpen, csv: () => void csvExportieren(), deaktiviert: einstieg, hinweis: EINSTIEG_GRUND }),
            drucken: { aktion: () => st.setReportOpen(true), gesperrt, titel: 'Flächenaufstellung zum Prüfen, Drucken und als PDF' },
          }),
          speichernTeil({ geaendert, aktion: () => void projektSpeichernBefehl(), gesperrt }),
          verlaufTeil({
            zurueck: rueckgaengig,
            vor: st.redo,
            kannZurueck: entwurf || zurueckName !== null,
            kannVor: vorName !== null,
            zurueckName: entwurf ? 'letzter Punkt' : (zurueckName ?? undefined),
            vorName: vorName ?? undefined,
          }),
          {
            id: 'werkzeuge',
            gruppe: true,
            inhalt: (
              <div className="tb-werkzeuge" role="group" aria-label="Werkzeuge">
                {TOOLS.map((t) => (
                  <button
                    key={t.id}
                    className={tool === t.id && !einstieg ? 'active' : ''}
                    aria-pressed={tool === t.id && !einstieg}
                    aria-label={t.label}
                    disabled={einstieg}
                    onClick={() => st.setTool(t.id)}
                    title={gesperrt || t.title}
                  >
                    <Symbol name={t.symbol} /> <span className="tb-text">{t.label}</span>
                  </button>
                ))}
                <button
                  className={kalibrierenAktiv ? 'active' : ''}
                  aria-pressed={kalibrierenAktiv}
                  aria-label="Kalibrieren"
                  disabled={!hatPlan && tool !== 'calibrate'}
                  onClick={() => st.setTool('calibrate')}
                  title={hatPlan ? 'Plan kalibrieren – zwei Punkte mit bekanntem Abstand (K)' : 'Erst einen Plan laden (Datei → Plan laden …)'}
                >
                  <Symbol name="kalibrieren" /> <span className="tb-text">Kalibrieren</span>
                </button>
              </div>
            ),
          },
          {
            id: 'art',
            inhalt: (
              // Haupt-Umschalter: Art der neu gezeichneten Fläche
              <div className="segment" role="group" aria-label="Neue Flächen zeichnen als" title={gesperrt || 'Neue Flächen zeichnen als BGF-Umriss oder Raum'}>
                <button
                  className={drawKind === 'outline' ? 'active kind-outline' : ''}
                  aria-pressed={drawKind === 'outline'}
                  disabled={einstieg}
                  onClick={() => st.setDrawKind('outline')}
                  title={gesperrt || 'Neue Flächen als BGF-Umriss (B)'}
                >
                  BGF-Umriss
                </button>
                <button
                  className={drawKind === 'room' ? 'active kind-room' : ''}
                  aria-pressed={drawKind === 'room'}
                  disabled={einstieg}
                  onClick={() => st.setDrawKind('room')}
                  title={gesperrt || 'Neue Flächen als Raum / NRF (N)'}
                >
                  Raum
                </button>
              </div>
            ),
          },
          { abstand: true },
          {
            id: 'export',
            rang: 1,
            inhalt: <DirektExportKnopf {...direktExport} />,
            menue: direktExport.menue,
          },
          {
            id: 'haupt',
            inhalt: (
              <button
                className="primary"
                aria-label="Flächenaufstellung …"
                disabled={einstieg}
                onClick={() => st.setReportOpen(true)}
                title={gesperrt || 'Flächenaufstellung zum Prüfen, Drucken und als PDF (Strg+P)'}
              >
                <Symbol name="drucken" /> <span className="tb-text">Flächenaufstellung …</span>
              </button>
            ),
          },
        ]}
      />
      {ifcOpen && <IfcImportDialog onClose={() => st.setIfcOpen(false)} />}
    </>
  );
}
