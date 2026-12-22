import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { DirektExportKnopf, exportUntermenue, useDirektExport } from '@core/ui/DirektExportKnopf';
import type { ExportDialogStart } from '@core/excel/direktExport';
import { excel } from './export/anbindung';
import { APP_NAMEN, appMitWas } from '@core/appNamen';
import { Symbol } from '@core/ui/Symbol';
import { eingabeAbschliessen } from '@core/platform/eingabe';
import { ifcAktualisierenAblauf } from '@core/platform/ifcAktualisieren';
import { useEffect, useState } from 'react';
import type { Project } from '@core/model';
import { isTauri } from '@core/platform/files';
import { gleicheDatei } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { istPfad } from '@core/platform/pfade';
import { zwischenstandAbwarten } from '@core/platform/zwischenstand';
import { LogDialog } from '@core/ui/LogDialog';
import { TitleBar } from '@core/ui/TitleBar';
import { gespeichertMelden } from '@core/ui/gespeichertMelden';
import type { GewaehltesProjekt } from '@core/ui/ProjektWahl';
import { ProjektEinstieg, ProjektWahl } from '@core/ui/ProjektWahl';
import { useProjektdateiAusAtlas } from '@core/ui/dateiAusAtlas';
import { aenderungenSpeichern, meldung, oeffnenFehlgeschlagen } from '@core/ui/Rueckfrage';
import { Bericht, ZwischenstandHinweis } from '@core/ui/Bericht';
import { dateiTeil, speichernTeil, statusTeil, verlaufTeil } from '@core/ui/dateiMenue';
import { useProjektApp } from '@core/ui/useProjektApp';
import { ExcelDialog } from '@core/ui/ExcelDialog';
import { KatalogDialog } from './components/KatalogDialog';
import { KostenDruck } from './components/KostenDruck';
import { KostenView } from './components/KostenView';
import { MengenView } from './components/MengenView';
import { bauteileAusModell, bauteileLaden } from './bauteile';
import { IFC_OPTIONEN, oeffnen, speichern } from './datei';
import type { MengenBezug } from './mengen';
import { katalogUebernehmen } from './katalogSpeicher';
import { neuesProjekt, useKosten, verwerfenFrageAnmelden, vorgabeAbwarten } from './store';

const log = logger('app');

/** Zeilen des IFC-Berichts, die auf ein Problem hinweisen (die übrigen sind Erfolgsmeldungen) */
const istWarnung = (z: string) => /keine|nicht|fehlt|ohne|Abweichung|prüfen|übersprungen|falsch|Fehler/i.test(z) && !/Abweichung zum Modell 0,0 %/.test(z);

/** letztes Speichern samt Übernahme ins Projekt (markSaved) – endet immer, auch nach einem Fehler */
let letztesSpeichern: Promise<unknown> = Promise.resolve();

/**
 * Projekt speichern; true, wenn gespeichert wurde. Immer der Reihe nach: Strg+S während eines Speicherns schreibt danach
 * den dann aktuellen Stand. Wurde inzwischen ein anderes Dokument geöffnet, entfällt es (false).
 */
function projektSpeichern(unter = false): Promise<boolean> {
  eingabeAbschliessen();
  const { dokument } = useKosten.getState();
  const lauf = letztesSpeichern.then(() => useKosten.getState().dokument === dokument && jetztSpeichern(unter));
  letztesSpeichern = lauf;
  return lauf;
}

async function jetztSpeichern(unter: boolean): Promise<boolean> {
  const { project, datei, basis, dokument } = useKosten.getState();
  try {
    const r = await speichern(project, datei, basis, unter);
    // während des Speicherns weitergearbeitet? Dann bleibt der neue Stand ungespeichert (mit den Änderungen aus der Datei).
    if (!r) return false;
    useKosten.getState().markSaved(r.datei, r.project, project, dokument);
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
    const { dirty, project } = useKosten.getState();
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
  const { dokument } = useKosten.getState();
  await letztesSpeichern;
  const s = useKosten.getState();
  if (s.dokument === dokument && s.wiederhergestellt !== null) s.verwerfen();
}

verwerfenFrageAnmelden(verwerfenOk);

/**
 * Gelesene Projektdatei öffnen. `vorher`: Stand der App, bevor nach ungespeicherten Änderungen gefragt wurde. Wurde dieselbe
 * Datei seitdem gespeichert, ist `p` der ältere Stand – dann bleibt das offene Projekt.
 */
function gelesenesOeffnen(p: Project, datei: string, vorher: { basis: Project | null; dokument: number }) {
  const jetzt = useKosten.getState();
  const gespeichert = jetzt.dokument === vorher.dokument && jetzt.basis !== vorher.basis;
  if (!gespeichert || !gleicheDatei(jetzt.datei, datei)) jetzt.load(p, datei, p);
  // nach dem Speichern weitergearbeitet und „Nicht speichern“ gewählt: zurück zum gespeicherten Stand
  else if (jetzt.dirty) jetzt.verwerfen();
}

export function App() {
  const name = useKosten((s) => s.project.name);
  const dirty = useKosten((s) => s.dirty);
  const hatGebaeude = useKosten((s) => s.project.storeys.some((st) => st.shapes.some((x) => x.kind === 'outline')));
  const hatPositionen = useKosten((s) => (s.project.kosten?.positionen.length ?? 0) > 0);
  const canUndo = useKosten((s) => s.past.length > 0);
  const canRedo = useKosten((s) => s.future.length > 0);
  const undoName = useKosten((s) => s.pastAktionen[s.pastAktionen.length - 1]);
  const redoName = useKosten((s) => s.futureAktionen[0]);
  const dateien = useKosten((s) => s.project.dateien);
  const [logOpen, setLogOpen] = useState(false);
  const datei = useKosten((s) => s.datei);
  const wiederhergestellt = useKosten((s) => s.wiederhergestellt);
  const hatBasis = useKosten((s) => !!s.basis);
  // Desktop: beim Start die Projektübersicht (das zuletzt bearbeitete Projekt bleibt über „Zurück zu …“ erreichbar)
  const [projekteOffen, setProjekteOffen] = useState(() => isTauri());
  const [excelOpen, setExcelOpen] = useState<ExportDialogStart | null>(null);
  const direktExport = useDirektExport({
    auftrag: () => excel.auftrag(useKosten.getState()),
    dialogOeffnen: setExcelOpen,
    deaktiviert: !hatPositionen,
    hinweisDeaktiviert: 'Erst Positionen anlegen',
    hinweisKurz: 'Erst Positionen anlegen',
  });
  // Tooltip des Direktexports nennt den Berechnungsordner – hängt an den Stammdaten
  useKosten((s) => s.project.meta);
  const [druckOpen, setDruckOpen] = useState(false);
  const [katalogOpen, setKatalogOpen] = useState(false);
  const [ansicht, setAnsicht] = useState<'kosten' | 'mengen'>('kosten');
  const [menge, setMenge] = useState<MengenBezug>('bgf');
  const [busy, setBusy] = useState<string | null>(null);
  const [bericht, setBericht] = useState<string[]>([]);
  // Name der gelesenen IFC-Datei (die zuletzt dem Projekt hinzugefügte), nicht der Projektdatei
  const berichtDatei = useKosten((s) => (bericht.length ? (s.project.dateien?.filter((d) => d.art === 'ifc').pop()?.name ?? null) : null));

  // Kennwertkatalog, der früher nur auf diesem Rechner lag, ins Büro übernehmen
  useEffect(() => void katalogUebernehmen(), []);

  // Wände des mitgespeicherten IFC-Modells für die Innenwandfläche
  useEffect(() => {
    void bauteileLaden(useKosten.getState().project);
  }, [dateien]);

  // „Neues Projekt“: leeres Projekt (z. B. nur Lageplan bzw. Mengen von Hand); verwirft auch den Zwischenstand
  const [begonnen, setBegonnen] = useState(false);
  /** Projekt aus der Projektübersicht bzw. aus dem Projektbrowser von ATLAS übernehmen – false, wenn abgebrochen */
  const projektGewaehlt = async (g: GewaehltesProjekt) => {
    // erst den Zwischenstand der letzten Sitzung lesen lassen: er bringt seinen eigenen Dateistand mit
    await zwischenstandAbwarten();
    const vorher = useKosten.getState();
    if (!(await verwerfenOk())) return false;
    gelesenesOeffnen(g.project, g.datei, vorher);
    setBericht([]);
    setBegonnen(true);
    setProjekteOffen(false);
    return true;
  };
  useProjektdateiAusAtlas(APP_NAMEN.kosten.name, projektGewaehlt);
  const onNeu = async () => {
    if (!(await verwerfenOk())) return;
    const { dokument, project } = useKosten.getState();
    await vorgabeAbwarten();
    // beim Warten weitergearbeitet: erst nach Rückfrage ersetzen
    const jetzt = useKosten.getState();
    if ((jetzt.dokument !== dokument || jetzt.project !== project) && !(await verwerfenOk())) return;
    useKosten.getState().load(neuesProjekt());
    setBericht([]);
    setBegonnen(true);
    setProjekteOffen(false);
  };

  // Startbildschirm: nur der Einstieg, bis ein Projekt geöffnet oder neu begonnen ist
  const einstieg = !hatGebaeude && !hatPositionen && !begonnen && !dirty && !datei;

  const onOpen = async () => {
    if (!(await verwerfenOk())) return;
    const vorher = useKosten.getState();
    try {
      const r = await oeffnen(setBusy, vorher.datei);
      if (r) {
        // während der Dateiwahl bzw. des Lesens weitergearbeitet: erst nach Rückfrage ersetzen
        const jetzt = useKosten.getState();
        if ((jetzt.dokument !== vorher.dokument || jetzt.project !== vorher.project) && !(await verwerfenOk())) return;
        // Wände des neuen Modells erst jetzt: nach „Abbrechen“ bleibt das offene Projekt mit seinen eigenen
        if (r.extract) bauteileAusModell(r.project, r.extract);
        // aus einem IFC-Modell (ohne Dateistand): noch nirgends gespeichert. Ohne Pfad (Browser) sagt der Name nicht, ob es dieselbe Datei ist
        if (r.basis && istPfad(r.datei)) gelesenesOeffnen(r.project, r.datei, vorher);
        else useKosten.getState().load(r.project, r.datei, r.basis, !r.basis);
        setBericht(r.bericht);
        setBegonnen(true);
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
      stand: useKosten.getState,
      uebernehmen: (r) => {
        useKosten.getState().update(() => r.project, 'IFC aktualisieren');
        bauteileAusModell(r.project, r.extract);
        setBericht(r.bericht);
      },
      fortschritt: setBusy,
    });

  const geaendert = useProjektApp({
    app: APP_NAMEN.kosten.name,
    name,
    geaendert: dirty,
    kuerzel: {
      neu: busy ? undefined : () => void onNeu(),
      oeffnen: busy ? undefined : () => void onOpen(),
      // auf dem Startbildschirm gibt es nichts zu speichern (wie der gesperrte Knopf)
      speichern: einstieg ? undefined : () => void projektSpeichern(),
      speichernUnter: einstieg ? undefined : () => void projektSpeichern(true),
      drucken: hatPositionen ? () => setDruckOpen(true) : undefined,
      rueckgaengig: () => useKosten.getState().undo(),
      wiederholen: () => useKosten.getState().redo(),
    },
  });

  const kostenAktiv = !einstieg && (ansicht === 'kosten' || !hatGebaeude);
  const mengenAktiv = ansicht === 'mengen' && hatGebaeude;
  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.kosten.name}
        name={name}
        dirty={geaendert}
        onOpenLog={() => setLogOpen(true)}
        regeln="kosten"
        onProjekte={() => setProjekteOffen(true)}
        onSpeichern={() => projektSpeichern()}
      />
      <Werkzeugleiste
        name="Werkzeugleiste"
        teile={[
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
                titel: 'Neuen Export desselben IFC-Modells übernehmen: Räume über die IFC-GlobalId abgleichen, Änderungen von Hand bleiben',
              },
            ],
            exportieren: exportUntermenue({ dialogOeffnen: setExcelOpen, deaktiviert: !hatPositionen, hinweis: 'Erst Positionen anlegen' }),
            drucken: { aktion: () => setDruckOpen(true), gesperrt: !hatPositionen && 'Erst Positionen anlegen', titel: 'Druckbare Kostenermittlung – über den Druckdialog auch als PDF' },
            beschaeftigt: !!busy,
          }),
          speichernTeil({ geaendert, aktion: () => void projektSpeichern(), gesperrt: einstieg && 'Erst Projekt öffnen oder neu beginnen' }),
          verlaufTeil({
            zurueck: () => useKosten.getState().undo(),
            vor: () => useKosten.getState().redo(),
            kannZurueck: canUndo,
            kannVor: canRedo,
            zurueckName: undoName,
            vorName: redoName,
          }),
          {
            // Haupt-Umschalter der App: bleibt immer sichtbar
            id: 'ansicht',
            inhalt: (
              <div className="segment" role="group" aria-label="Ansicht">
                <button
                  aria-pressed={kostenAktiv}
                  onClick={() => setAnsicht('kosten')}
                  disabled={einstieg}
                  title={einstieg ? 'Erst Projekt öffnen oder neu beginnen' : 'Grundlagen, Positionen und Kostenübersicht'}
                >
                  Kosten
                </button>
                <button
                  aria-pressed={mengenAktiv}
                  onClick={() => setAnsicht('mengen')}
                  disabled={!hatGebaeude}
                  title={hatGebaeude ? 'Zeigt im Grundriss und im 3D-Modell, aus welchen Flächen sich jede Menge zusammensetzt' : 'Erst ein Projekt mit Gebäude oder ein IFC-Modell öffnen'}
                >
                  Mengen prüfen
                </button>
              </div>
            ),
          },
          ...statusTeil(busy),
          { abstand: true },
          {
            id: 'export',
            rang: 1,
            inhalt: <DirektExportKnopf {...direktExport} />,
            menue: direktExport.menue,
          },
          {
            // Hauptknopf: bleibt immer sichtbar
            id: 'drucken',
            inhalt: (
              <button
                className="primary"
                onClick={() => setDruckOpen(true)}
                disabled={!hatPositionen}
                aria-label="Kosten drucken …"
                title={hatPositionen ? 'Druckbare Kostenermittlung – über den Druckdialog auch als PDF (Strg+P)' : 'Erst Positionen anlegen'}
              >
                <Symbol name="drucken" /> <span className="tb-text">Kosten drucken …</span>
              </button>
            ),
          },
        ]}
      />
      {wiederhergestellt !== null && dirty && (
        <ZwischenstandHinweis stand={wiederhergestellt} datei={hatBasis ? (datei ?? '') : null} onSpeichern={() => void projektSpeichern()} onVerwerfen={() => void zwischenstandVerwerfen()} />
      )}
      {bericht.length > 0 && (
        <Bericht
          titel={`IFC-Import${berichtDatei ? ` „${berichtDatei}“` : ''}`}
          zeilen={bericht.map((z) => ({ text: z, art: istWarnung(z) ? 'warnung' : 'muted' }))}
          warnung={bericht.some(istWarnung)}
          onSchliessen={() => setBericht([])}
        >
          <p className="muted small-text">Flächen, Geschosse und Dächer werden in QUADRIO (Flächenrechner) bearbeitet; NUMIO übernimmt sie beim nächsten Öffnen.</p>
        </Bericht>
      )}
      {einstieg ? (
        <ProjektEinstieg
          app="kosten"
          als="main"
          text={`Kosten nach DIN 276 aus einem Projekt von ${appMitWas('flaechenrechner')} oder einem IFC-Modell – oder mit Mengen von Hand („Neues Projekt“).`}
          onProjekte={isTauri() ? () => setProjekteOffen(true) : undefined}
          onDateiOeffnen={() => void onOpen()}
          dateiHinweis="Projektdatei (.oap) oder IFC-Modell"
          onNeu={() => void onNeu()}
        />
      ) : ansicht === 'mengen' && hatGebaeude ? (
        <MengenView bezug={menge} onBezug={setMenge} />
      ) : (
        <KostenView
          onKatalog={() => setKatalogOpen(true)}
          onMenge={
            hatGebaeude
              ? (b) => {
                  setMenge(b);
                  setAnsicht('mengen');
                }
              : undefined
          }
        />
      )}
      {druckOpen && <KostenDruck onClose={() => setDruckOpen(false)} />}
      {excelOpen && <Export start={excelOpen} onClose={() => setExcelOpen(null)} />}
      {katalogOpen && <KatalogDialog onClose={() => setKatalogOpen(false)} />}
      {projekteOffen && (
        <ProjektWahl
          app={APP_NAMEN.kosten.name}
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
  const project = useKosten((s) => s.project);
  const datei = useKosten((s) => s.datei);
  return <ExcelDialog {...excel.dialog({ project, datei, start, onClose, update: (fn) => useKosten.getState().update(fn, 'Excel-Vorlage ändern') })} />;
}
