import { lazy, Suspense, useEffect, useState } from 'react';
import { APP_NAMEN } from '@core/appNamen';
import { Canvas } from './components/Canvas';
import { ExcelDialog } from '@core/ui/ExcelDialog';
import { Properties } from './components/Properties';
import { Report } from './components/Report';
import { Sidebar } from './components/Sidebar';
import { KopieDialogHost } from './components/KopieDialog';
import { PlanLadenHost } from './components/BackgroundPanel';
import { katalogLaden } from './core/katalog';
import { LogDialog } from '@core/ui/LogDialog';
import { TitleBar } from '@core/ui/TitleBar';
import { projektDateiOeffnen, projektNeu, projektSpeichernAktion, projektSpeichernBefehl, projektUebernehmen, Toolbar, zwischenstandVerwerfen } from './components/Toolbar';
import { isTauri } from '@core/platform/files';
import type { GewaehltesProjekt } from '@core/ui/ProjektWahl';
import { ProjektEinstieg, ProjektWahl } from '@core/ui/ProjektWahl';
import { ZwischenstandHinweis } from '@core/ui/Bericht';
import { useProjektApp } from '@core/ui/useProjektApp';
import type { ExportDialogStart } from '@core/excel/direktExport';
import { excelExport } from './platform/excelExport';
import { useProjektdateiAusAtlas } from '@core/ui/dateiAusAtlas';
import { rueckgaengig, useEditor, useEinstieg } from './store/store';
import { Flaeche, ZeichenKarte } from '@core/ui/Karte';

const View3D = lazy(() => import('./components/View3D'));

/** Bedienung der 3D-Ansicht – steht in der Fußzeile der Zeichenkarte statt des Grundriss-Hinweises */
const BEDIENUNG_3D = 'Klick wählt den Raum, ein zweiter Klick den Umriss · linke Maus: drehen · rechte Maus: verschieben · Rad: zoomen';

export function App() {
  const reportOpen = useEditor((s) => s.reportOpen);
  const excelOpen = useEditor((s) => s.excelOpen);
  const mainView = useEditor((s) => s.mainView);
  const setMainView = useEditor((s) => s.setMainView);
  const name = useEditor((s) => s.project.name);
  const dirty = useEditor((s) => s.dirty);
  const wiederhergestellt = useEditor((s) => s.wiederhergestellt);
  const hatBasis = useEditor((s) => !!s.basis);
  const einstieg = useEinstieg();
  const [logOpen, setLogOpen] = useState(false);
  const datei = useEditor((s) => s.datei);
  // Desktop: beim Start die Projektübersicht (das zuletzt bearbeitete Projekt bleibt über „Zurück zu …“ erreichbar)
  const [projekteOffen, setProjekteOffen] = useState(() => isTauri());

  /** Projekt aus der Projektübersicht bzw. aus dem Projektbrowser von ATLAS übernehmen – false, wenn abgebrochen */
  const projektGewaehlt = async (g: GewaehltesProjekt) => {
    if (!(await projektUebernehmen(g.project, g.datei))) return false;
    setProjekteOffen(false);
    return true;
  };
  useProjektdateiAusAtlas(APP_NAMEN.flaechenrechner.name, projektGewaehlt);

  // Raumkatalog und Nutzungsarten aus dem Konfigurationsordner (F-11, F-14)
  useEffect(() => void katalogLaden(), []);

  const geaendert = useProjektApp({
    app: APP_NAMEN.flaechenrechner.name,
    name,
    geaendert: dirty,
    kuerzel: {
      neu: () => void projektNeu(),
      oeffnen: () => void projektDateiOeffnen(),
      // auf dem Einstieg gibt es nichts zu speichern oder zu drucken (wie die gesperrten Knöpfe)
      speichern: einstieg ? undefined : () => void projektSpeichernBefehl(),
      speichernUnter: einstieg ? undefined : () => void projektSpeichernBefehl(true),
      drucken: einstieg ? undefined : () => useEditor.getState().setReportOpen(true),
      rueckgaengig,
      wiederholen: () => useEditor.getState().redo(),
    },
  });

  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.flaechenrechner.name}
        name={name}
        dirty={geaendert}
        onOpenLog={() => setLogOpen(true)}
        regeln="flaechen"
        onProjekte={() => setProjekteOffen(true)}
        onSpeichern={() => projektSpeichernAktion()}
      />
      <Toolbar geaendert={geaendert} />
      {wiederhergestellt !== null && dirty && (
        <ZwischenstandHinweis stand={wiederhergestellt} datei={hatBasis ? (datei ?? '') : null} onSpeichern={() => void projektSpeichernBefehl()} onVerwerfen={() => void zwischenstandVerwerfen()} />
      )}
      {/* Kartenlayout (docs/design.md „Fläche und Karten“): links Projekt, Mitte Zeichenfläche, rechts Geschoss und Auswertung */}
      {einstieg ? (
        <ProjektEinstieg
          app="flaechenrechner"
          als="main"
          text="Ein Projekt öffnen oder neu beginnen. Grundriss als Plan laden und nachzeichnen oder ein IFC-Modell übernehmen; daraus entstehen Flächen und Rauminhalte nach DIN 277 und die Wohnfläche nach WoFlV."
          onProjekte={isTauri() ? () => setProjekteOffen(true) : undefined}
          onDateiOeffnen={() => void projektDateiOeffnen()}
          onNeu={() => void projektNeu()}
        />
      ) : (
        <Flaeche className="qu-flaeche">
          <Sidebar />
          <ZeichenKarte
            ariaLabel={mainView === '2d' ? 'Grundriss' : '3D-Ansicht'}
            className="qu-zeichen-karte"
            als="main"
            fuss={
              mainView === '3d' && (
                <span className="qu-fuss-text" title={BEDIENUNG_3D}>
                  {BEDIENUNG_3D}
                </span>
              )
            }
          >
            <div className="segment view-switch" role="group" aria-label="Ansicht">
              <button aria-pressed={mainView === '2d'} onClick={() => setMainView('2d')}>
                Grundriss
              </button>
              <button aria-pressed={mainView === '3d'} onClick={() => setMainView('3d')}>
                3D
              </button>
            </div>
            <div className={mainView === '2d' ? 'view-pane' : 'view-pane hidden'}>
              <Canvas />
            </div>
            {mainView === '3d' && (
              <div className="view-pane">
                <Suspense fallback={<p className="busy view-loading">3D-Ansicht wird geladen …</p>}>
                  <View3D />
                </Suspense>
              </div>
            )}
          </ZeichenKarte>
          <Properties />
        </Flaeche>
      )}
      {reportOpen && <Report />}
      {excelOpen && <Export start={excelOpen} />}
      {projekteOffen && (
        <ProjektWahl
          app={APP_NAMEN.flaechenrechner.name}
          offeneDatei={datei}
          onGewaehlt={projektGewaehlt}
          onSchliessen={() => setProjekteOffen(false)}
          onDateiOeffnen={() => {
            setProjekteOffen(false);
            void projektDateiOeffnen();
          }}
          onNeu={async () => {
            if (await projektNeu()) setProjekteOffen(false);
          }}
        />
      )}
      {logOpen && <LogDialog onClose={() => setLogOpen(false)} />}
      <KopieDialogHost />
      {/* außerhalb der Ansichten: die PDF-Seitenwahl ist auch aus der 3D-Ansicht sichtbar */}
      <PlanLadenHost />
    </div>
  );
}

/** Export-Dialog (Excel bzw. PDF): Standardlayout oder eigene Vorlage (.xlsx mit Platzhaltern) */
function Export({ start }: { start: ExportDialogStart }) {
  const project = useEditor((s) => s.project);
  const datei = useEditor((s) => s.datei);
  const { setExcelOpen, update } = useEditor.getState();
  return <ExcelDialog {...excelExport.dialog({ project, datei, start, onClose: () => setExcelOpen(null), update: (fn) => update(fn, 'Excel-Vorlage ändern') })} />;
}
