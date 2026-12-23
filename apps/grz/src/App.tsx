import { APP_NAMEN, appMitWas } from '@core/appNamen';
import { Symbol } from '@core/ui/Symbol';
import { eingabeAbschliessen } from '@core/platform/eingabe';
import { ifcAktualisierenAblauf } from '@core/platform/ifcAktualisieren';
import { useState } from 'react';
import { isTauri } from '@core/platform/files';
import { gleicheDatei } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { istPfad } from '@core/platform/pfade';
import { zwischenstandAbwarten } from '@core/platform/zwischenstand';
import { LogDialog } from '@core/ui/LogDialog';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { DirektExportKnopf, exportUntermenue, useDirektExport } from '@core/ui/DirektExportKnopf';
import type { ExportDialogStart } from '@core/excel/direktExport';
import { excel } from './export/anbindung';
import { TitleBar } from '@core/ui/TitleBar';
import { gespeichertMelden } from '@core/ui/gespeichertMelden';
import type { GewaehltesProjekt } from '@core/ui/ProjektWahl';
import { ProjektEinstieg, ProjektWahl } from '@core/ui/ProjektWahl';
import { useProjektdateiAusAtlas } from '@core/ui/dateiAusAtlas';
import type { Project } from '@core/model';
import { createProject } from '@core/model';
import { aenderungenSpeichern, meldung, oeffnenFehlgeschlagen } from '@core/ui/Rueckfrage';
import { Bericht, ZwischenstandHinweis } from '@core/ui/Bericht';
import { dateiTeil, speichernTeil, statusTeil, verlaufTeil } from '@core/ui/dateiMenue';
import { useProjektApp } from '@core/ui/useProjektApp';
import { ExcelDialog } from '@core/ui/ExcelDialog';
import { GrzGfzView } from './components/GrzGfzView';
import { NachweisDruck } from './components/NachweisDruck';
import type { IfcBericht } from './datei';
import { IFC_OPTIONEN, ifcBericht, oeffnen, speichern } from './datei';
import { useWerkzeugTeile } from './components/Werkzeuge';
import { hatLageplan, useGrz, verwerfenFrageAnmelden } from './store';

const log = logger('app');

/** letztes Speichern samt Übernahme ins Projekt (markSaved) – endet immer, auch nach einem Fehler */
let letztesSpeichern: Promise<unknown> = Promise.resolve();

/**
 * Projekt speichern; true, wenn gespeichert wurde. Immer der Reihe nach: Strg+S während eines Speicherns schreibt danach
 * den dann aktuellen Stand. Wurde inzwischen ein anderes Dokument geöffnet, entfällt es (false).
 */
function projektSpeichern(unter = false): Promise<boolean> {
  eingabeAbschliessen();
  const { dokument } = useGrz.getState();
  const lauf = letztesSpeichern.then(() => useGrz.getState().dokument === dokument && jetztSpeichern(unter));
  letztesSpeichern = lauf;
  return lauf;
}

async function jetztSpeichern(unter: boolean): Promise<boolean> {
  const { project, datei, basis, dokument } = useGrz.getState();
  try {
    const r = await speichern(project, datei, basis, unter);
    // während des Speicherns weitergearbeitet? Dann bleibt der neue Stand ungespeichert (mit den Änderungen aus der Datei).
    if (!r) return false;
    useGrz.getState().markSaved(r.datei, r.project, project, dokument);
    gespeichertMelden();
    return true;
  } catch (e) {
    log.error('Speichern fehlgeschlagen', e instanceof Error ? e.message : String(e));
    await meldung('Speichern fehlgeschlagen', 'Das Projekt ließ sich nicht speichern. Die Änderungen bleiben in der App erhalten.', e);
    return false;
  }
}

/** vor Öffnen/Neu: ungespeicherte Änderungen speichern, verwerfen oder abbrechen */
async function verwerfenOk(): Promise<boolean> {
  // erst wenn der Zwischenstand der letzten Sitzung gelesen ist, stimmt „ungespeichert“
  await zwischenstandAbwarten();
  for (;;) {
    // ein laufendes Speichern entscheidet erst am Ende, was noch ungespeichert ist
    await letztesSpeichern;
    eingabeAbschliessen();
    const { dirty, project } = useGrz.getState();
    if (!dirty) return true;
    let gespeichert = false;
    const weiter = await aenderungenSpeichern(project.name, async () => (gespeichert = await projektSpeichern()));
    if (!weiter) return false;
    // „Nicht speichern“; nach „Speichern“ erneut prüfen – währenddessen kann weitergearbeitet worden sein
    if (!gespeichert) return true;
  }
}

/** „Verwerfen“ des wiederhergestellten Stands: ein laufendes Speichern abwarten – ist er danach gespeichert, gibt es nichts zu verwerfen */
async function zwischenstandVerwerfen(): Promise<void> {
  const { dokument } = useGrz.getState();
  await letztesSpeichern;
  const s = useGrz.getState();
  if (s.dokument === dokument && s.wiederhergestellt !== null) s.verwerfen();
}

verwerfenFrageAnmelden(verwerfenOk);

/**
 * Gelesene Projektdatei öffnen. `vorher`: Stand der App, bevor nach ungespeicherten Änderungen gefragt wurde. Wurde dieselbe
 * Datei seitdem gespeichert, ist `p` der ältere Stand – dann bleibt das offene Projekt.
 */
function gelesenesOeffnen(p: Project, datei: string, vorher: { basis: Project | null; dokument: number }) {
  const jetzt = useGrz.getState();
  const gespeichert = jetzt.dokument === vorher.dokument && jetzt.basis !== vorher.basis;
  if (!gespeichert || !gleicheDatei(jetzt.datei, datei)) jetzt.load(p, datei, p);
  // nach dem Speichern weitergearbeitet und „Nicht speichern“ gewählt: zurück zum gespeicherten Stand
  else if (jetzt.dirty) jetzt.verwerfen();
}

export function App() {
  const name = useGrz((s) => s.project.name);
  const dirty = useGrz((s) => s.dirty);
  const hatGebaeude = useGrz((s) => s.project.storeys.some((st) => st.shapes.some((x) => x.kind === 'outline')));
  const mitLageplan = useGrz((s) => hatLageplan(s.project));
  /** Grund für gesperrte Knöpfe */
  const gesperrt = 'Erst ein Gebäude öffnen: Projekt (.oap) oder IFC-Modell';
  const canUndo = useGrz((s) => s.past.length > 0);
  const canRedo = useGrz((s) => s.future.length > 0);
  const undoName = useGrz((s) => s.pastAktionen[s.pastAktionen.length - 1]);
  const redoName = useGrz((s) => s.futureAktionen[0]);
  const [logOpen, setLogOpen] = useState(false);
  const datei = useGrz((s) => s.datei);
  const wiederhergestellt = useGrz((s) => s.wiederhergestellt);
  const hatBasis = useGrz((s) => !!s.basis);
  // Desktop: beim Start die Projektübersicht (das zuletzt bearbeitete Projekt bleibt über „Zurück zu …“ erreichbar)
  const [projekteOffen, setProjekteOffen] = useState(() => isTauri());
  const [excelOpen, setExcelOpen] = useState<ExportDialogStart | null>(null);
  const direktExport = useDirektExport({
    auftrag: () => excel.auftrag(useGrz.getState()),
    dialogOeffnen: setExcelOpen,
    deaktiviert: !hatGebaeude,
    hinweisDeaktiviert: gesperrt,
    hinweisKurz: 'Erst Gebäude öffnen',
  });
  // Tooltip des Direktexports nennt den Berechnungsordner – hängt an den Stammdaten
  useGrz((s) => s.project.meta);
  const [druckOpen, setDruckOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [bericht, setBericht] = useState<IfcBericht | null>(null);

  // Ansicht statt Einstieg: nach „Neues Projekt“ und nach jedem Öffnen – auch bei einem Projekt ohne Gebäude und Flächen
  const [neuBegonnen, setNeuBegonnen] = useState(false);
  // Einstiegskarte statt Ansicht: noch nichts geöffnet oder begonnen – ein nach dem Neustart offenes Projekt (datei) und ein wiederhergestellter ungespeicherter Stand bleibt sichtbar
  const einstieg = !hatGebaeude && !mitLageplan && !neuBegonnen && !dirty && !datei;
  const werkzeuge = useWerkzeugTeile(einstieg ? 'Erst Projekt öffnen oder neu beginnen' : undefined);
  /** Projekt aus der Projektübersicht bzw. aus dem Projektbrowser von ATLAS übernehmen – false, wenn abgebrochen */
  const projektGewaehlt = async (g: GewaehltesProjekt) => {
    // erst den Zwischenstand der letzten Sitzung lesen lassen: er bringt seinen eigenen Dateistand mit
    await zwischenstandAbwarten();
    const vorher = useGrz.getState();
    if (!(await verwerfenOk())) return false;
    gelesenesOeffnen(g.project, g.datei, vorher);
    setBericht(null);
    setNeuBegonnen(true);
    setProjekteOffen(false);
    return true;
  };
  useProjektdateiAusAtlas(APP_NAMEN.grz.name, projektGewaehlt);
  const onNeu = async () => {
    if (!(await verwerfenOk())) return;
    useGrz.getState().load(createProject());
    setBericht(null);
    setNeuBegonnen(true);
    setProjekteOffen(false);
  };

  const onOpen = async () => {
    if (!(await verwerfenOk())) return;
    const vorher = useGrz.getState();
    try {
      const r = await oeffnen(setBusy, vorher.datei);
      if (r) {
        // während der Dateiwahl bzw. des Lesens weitergearbeitet: erst nach Rückfrage ersetzen
        const jetzt = useGrz.getState();
        if ((jetzt.dokument !== vorher.dokument || jetzt.project !== vorher.project) && !(await verwerfenOk())) return;
        // aus einem IFC-Modell (ohne Dateistand): noch nirgends gespeichert. Ohne Pfad (Browser) sagt der Name nicht, ob es dieselbe Datei ist
        if (r.basis && istPfad(r.datei)) gelesenesOeffnen(r.project, r.datei, vorher);
        else useGrz.getState().load(r.project, r.datei, r.basis, !r.basis);
        setBericht(r.basis === null ? ifcBericht(r.project, r.bericht, 'import') : null);
        setNeuBegonnen(true);
      }
    } catch (e) {
      log.error('Öffnen fehlgeschlagen', e instanceof Error ? e.message : String(e));
      await oeffnenFehlgeschlagen(e);
    } finally {
      setBusy(null);
    }
  };

  const onIfcAktualisieren = () =>
    ifcAktualisierenAblauf({
      optionen: IFC_OPTIONEN,
      stand: useGrz.getState,
      uebernehmen: (r) => {
        useGrz.getState().update(() => r.project, undefined, 'IFC aktualisieren');
        setBericht(ifcBericht(r.project, r.bericht, 'abgleich'));
      },
      fortschritt: setBusy,
    });

  const geaendert = useProjektApp({
    app: APP_NAMEN.grz.name,
    name,
    geaendert: dirty,
    kuerzel: {
      neu: busy ? undefined : () => void onNeu(),
      oeffnen: busy ? undefined : () => void onOpen(),
      // auf dem Startbildschirm gibt es nichts zu speichern (wie der gesperrte Knopf)
      speichern: einstieg ? undefined : () => void projektSpeichern(),
      speichernUnter: einstieg ? undefined : () => void projektSpeichern(true),
      drucken: hatGebaeude ? () => setDruckOpen(true) : undefined,
      rueckgaengig: () => useGrz.getState().undo(),
      wiederholen: () => useGrz.getState().redo(),
    },
  });

  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.grz.name}
        name={name}
        dirty={geaendert}
        onOpenLog={() => setLogOpen(true)}
        regeln="grz"
        onProjekte={() => setProjekteOffen(true)}
        onSpeichern={() => projektSpeichern()}
      />
      <Werkzeugleiste
        name="Werkzeugleiste"
        teile={[
          // links „Datei“ und „Speichern“, dann Rückgängig/Wiederholen, rechts der Hauptknopf, zuletzt „Mehr“ (docs/design.md, „Kopf- und Werkzeugleisten“)
          dateiTeil({
            neu: { aktion: () => void onNeu(), titel: 'Neues, leeres Projekt (fragt bei ungespeicherten Änderungen nach)' },
            oeffnen: { aktion: () => void onOpen(), titel: 'Projekt (.oap) oder IFC-Modell öffnen' },
            speichernUnter: { aktion: () => void projektSpeichern(true), gesperrt: einstieg && 'Erst Projekt öffnen oder neu beginnen' },
            eigene: [
              {
                text: 'IFC aktualisieren …',
                symbol: 'neuLaden',
                aktion: () => void onIfcAktualisieren(),
                deaktiviert: !hatGebaeude || !!busy,
                hinweis: !hatGebaeude ? 'Erst Gebäude öffnen' : busy ? 'Vorgang läuft' : undefined,
                titel: hatGebaeude ? 'Neuen Export desselben IFC-Modells übernehmen: Räume über die IFC-GlobalId abgleichen, Ihre Änderungen bleiben' : gesperrt,
              },
            ],
            exportieren: exportUntermenue({ dialogOeffnen: setExcelOpen, deaktiviert: !hatGebaeude, hinweis: 'Erst Gebäude öffnen' }),
            drucken: { aktion: () => setDruckOpen(true), gesperrt: !hatGebaeude && 'Erst Gebäude öffnen', titel: 'Druckbarer Nachweis – über den Druckdialog auch als PDF' },
            beschaeftigt: !!busy,
          }),
          speichernTeil({ geaendert, aktion: () => void projektSpeichern(), gesperrt: einstieg && 'Erst Projekt öffnen oder neu beginnen' }),
          verlaufTeil({
            zurueck: () => useGrz.getState().undo(),
            vor: () => useGrz.getState().redo(),
            kannZurueck: canUndo,
            kannVor: canRedo,
            zurueckName: undoName,
            vorName: redoName,
          }),
          ...werkzeuge,
          ...statusTeil(busy),
          { abstand: true },
          {
            id: 'export',
            rang: 1,
            inhalt: <DirektExportKnopf {...direktExport} />,
            menue: direktExport.menue,
          },
          {
            id: 'drucken',
            inhalt: (
              <button
                className="primary"
                onClick={() => setDruckOpen(true)}
                disabled={!hatGebaeude}
                aria-label="Nachweis drucken …"
                title={hatGebaeude ? 'Druckbarer Nachweis – über den Druckdialog auch als PDF (Strg+P)' : gesperrt}
              >
                <Symbol name="drucken" /> <span className="tb-text">Nachweis drucken …</span>
              </button>
            ),
          },
        ]}
      />
      {wiederhergestellt !== null && dirty && (
        <ZwischenstandHinweis stand={wiederhergestellt} datei={hatBasis ? (datei ?? '') : null} onSpeichern={() => void projektSpeichern()} onVerwerfen={() => void zwischenstandVerwerfen()} />
      )}
      {bericht && <Bericht titel={bericht.titel} zusammenfassung={bericht.zusammenfassung} zeilen={bericht.zeilen} warnung={bericht.zeilen.length > 0} onSchliessen={() => setBericht(null)} />}
      {!einstieg && !hatGebaeude && (
        <div className="meldung bericht" role="status">
          Das Projekt enthält noch keinen Gebäudeumriss. Gebäude in {appMitWas('flaechenrechner')} zeichnen oder ein IFC-Modell öffnen; Lageplan und Festsetzungen lassen sich schon pflegen.
        </div>
      )}
      {einstieg ? (
        <ProjektEinstieg
          app="grz"
          als="main"
          text={`Ein Projekt aus ${appMitWas('flaechenrechner')} oder ein IFC-Modell öffnen. Gebäude und Geschosse kommen von dort, der Lageplan entsteht hier. Gespeichert wird in dieselbe Projektdatei.`}
          onProjekte={isTauri() ? () => setProjekteOffen(true) : undefined}
          onDateiOeffnen={() => void onOpen()}
          dateiHinweis="Projektdatei (.oap) oder IFC-Modell"
          onNeu={() => void onNeu()}
        />
      ) : (
        <GrzGfzView />
      )}
      {druckOpen && <NachweisDruck onClose={() => setDruckOpen(false)} />}
      {excelOpen && <Export start={excelOpen} onClose={() => setExcelOpen(null)} />}
      {projekteOffen && (
        <ProjektWahl
          app={APP_NAMEN.grz.name}
          offeneDatei={datei}
          onGewaehlt={projektGewaehlt}
          onSchliessen={() => setProjekteOffen(false)}
          onDateiOeffnen={() => {
            setProjekteOffen(false);
            void onOpen();
          }}
          onNeu={() => void onNeu()}
          dateiHinweis="Projektdatei (.oap) oder IFC-Modell"
        />
      )}
      {logOpen && <LogDialog onClose={() => setLogOpen(false)} />}
    </div>
  );
}

/** Export-Dialog (Excel bzw. PDF): Standardlayout oder eigene Vorlage (.xlsx mit Platzhaltern) */
function Export({ start, onClose }: { start: ExportDialogStart; onClose: () => void }) {
  const project = useGrz((s) => s.project);
  const datei = useGrz((s) => s.datei);
  return <ExcelDialog {...excel.dialog({ project, datei, start, onClose, update: (fn) => useGrz.getState().update(fn, undefined, 'Excel-Vorlage ändern') })} />;
}
