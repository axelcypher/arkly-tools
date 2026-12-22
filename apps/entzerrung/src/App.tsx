import { useEffect, useMemo, useState } from 'react';
import { APP_NAMEN } from '@core/appNamen';
import { usePfadWert } from '@core/einstellungen/pfade';
import { zeichenKuerzelErlaubt } from '@core/platform/eingabe';
import { isTauri } from '@core/platform/files';
import { dateiname as dateinameAus, relativ } from '@core/platform/pfade';
import { tauriProjektordner, verbinde } from '@core/platform/projektordner';
import { ZwischenstandHinweis } from '@core/ui/Bericht';
import { dateiTeil, speichernTeil, verlaufTeil } from '@core/ui/dateiMenue';
import { Flaeche } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { LogDialog } from '@core/ui/LogDialog';
import { MenueKnopf } from '@core/ui/Menue';
import type { MenuePunkt } from '@core/ui/Menue';
import { ProjektEinstieg, ProjektWahl } from '@core/ui/ProjektWahl';
import { Symbol } from '@core/ui/Symbol';
import { TitleBar } from '@core/ui/TitleBar';
import { useProjektApp } from '@core/ui/useProjektApp';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { naechsteWiederholung } from '@core/verlauf';
import { abbrechen, abschliessen, ansichtUmschalten, auswahlLoeschen, einpassen, letztenPunktEntfernen } from './aktionen';
import { Arbeitsflaeche } from './components/Arbeitsflaeche';
import { Eigenschaften, WerkzeugKnopf } from './components/Eigenschaften';
import { FotoLeiste } from './components/FotoLeiste';
import { FotoWahl } from './components/FotoWahl';
import type { Format } from './export/export';
import { entzerrung } from './geo/ebene';
import { ablegen, fotoImProjektOeffnen, fotosHinzufuegen, neu, oeffnen, speichern, speichernBefehl, zwischenspeicherStarten, zwischenstandVerwerfen } from './projekt';
import { aktuell, rueckgaengigName, useEntz } from './store';
import { kuerzelErlaubt } from './tastatur';
import { werkzeugPerTaste } from './werkzeuge';

const rueckgaengig = () => useEntz.getState().rueckgaengig();
const wiederholen = () => useEntz.getState().wiederholen();

export function App() {
  const doc = useEntz((s) => s.doc);
  const fotoId = useEntz((s) => s.fotoId);
  const ebeneId = useEntz((s) => s.ebeneId);
  const dirty = useEntz((s) => s.dirty);
  const dateiname = useEntz((s) => s.dateiname);
  const ansicht = useEntz((s) => s.ansicht);
  const zurueckName = useEntz(rueckgaengigName);
  const vorName = useEntz(naechsteWiederholung);
  const wiederhergestellt = useEntz((s) => s.wiederhergestellt);
  const mitBasis = useEntz((s) => !!s.basis?.fotos.length);
  const [logOpen, setLogOpen] = useState(false);
  // Desktop: beim Start Projekt wählen, dann seine Fotos (Fotoordner aus den gemeinsamen Einstellungen)
  const [wahl, setWahl] = useState<'projekt' | 'fotos' | null>(() => (isTauri() ? 'projekt' : null));
  const [projekt, setProjekt] = useState<{ ordner: string; name: string | null } | null>(null);
  const projektordner = projekt?.ordner ?? null;
  const fotoordner = String(usePfadWert('ablage.fotoordner'));
  const [ziehtDatei, setZiehtDatei] = useState(false);
  const { foto, ebene } = aktuell({ doc, fotoId, ebeneId });
  const entzerrbar = useMemo(() => (foto && ebene ? entzerrung(foto, ebene).ok : false), [foto, ebene]);
  const entzerrt = ansicht === 'entzerrt' && entzerrbar;
  const name = (dateiname && dateinameAus(dateiname).replace(/\.entz$/i, '')) ?? (doc.fotos[0]?.name || 'Neues Projekt');

  const einstieg = !doc.fotos.length;
  const ohneFoto = einstieg && 'Erst ein Foto hinzufügen';
  const geaendert = useProjektApp({
    app: APP_NAMEN.entzerrung.name,
    name,
    geaendert: dirty,
    kuerzel: {
      neu: () => void neu(),
      oeffnen: () => void oeffnen(),
      speichern: () => void speichernBefehl(),
      // im Browser lädt „Speichern“ schon jedes Mal eine Datei herunter
      speichernUnter: isTauri() ? () => void speichernBefehl(true) : undefined,
      rueckgaengig,
      wiederholen,
    },
  });

  useEffect(() => {
    let ende: (() => void) | undefined;
    let aktiv = true;
    void zwischenspeicherStarten().then((f) => (aktiv ? (ende = f) : f()));
    return () => {
      aktiv = false;
      ende?.();
    };
  }, []);

  // Tasten der Zeichenfläche; Dateibefehle und Verlauf führt useProjektApp aus
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !zeichenKuerzelErlaubt(e)) return;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') abbrechen();
      else if (k === 'f') einpassen();
      else if (k === 'e') ansichtUmschalten();
      else if (!e.repeat && !e.shiftKey && k.length === 1 && werkzeugPerTaste(k)) return;
      if (!kuerzelErlaubt(e)) return;
      if (e.key === 'Enter') abschliessen();
      else if (e.key === 'Backspace') {
        e.preventDefault();
        if (useEntz.getState().entwurf.length) letztenPunktEntfernen();
        else auswahlLoeschen();
      } else if (e.key === 'Delete') auswahlLoeschen();
      else if (e.key === 'Home') einpassen();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);

  const ansichtWechseln = (a: 'foto' | 'entzerrt') => useEntz.getState().setze({ ansicht: a, werkzeug: 'auswahl', entwurf: [], auswahl: null });
  const [linksZu, setLinksZu] = useState(false);

  // „Datei → Exportieren“: öffnet den Exportdialog der entzerrten Ebene mit dem gewählten Format
  const exportieren = (format: Format) => useEntz.getState().setze({ ansicht: 'entzerrt', werkzeug: 'auswahl', entwurf: [], auswahl: null, exportWunsch: format });
  const ohneReferenz = ohneFoto || (!entzerrbar && 'Erst die Referenz vervollständigen');
  const exportPunkte: MenuePunkt[] = [
    { text: 'PNG …', symbol: 'bild', aktion: () => exportieren('png') },
    { text: 'JPEG …', symbol: 'bild', aktion: () => exportieren('jpeg') },
    { text: 'PDF …', symbol: 'formular', aktion: () => exportieren('pdf') },
  ];
  // Menü „Ansicht“: Schalter der Darstellung, dann „Einpassen“
  const ansichtPunkte = (): MenuePunkt[] => [
    { text: 'Fotos und Ebenen', haken: !linksZu, aktion: () => setLinksZu((z) => !z), deaktiviert: einstieg, hinweis: ohneFoto || undefined },
    { trenner: true },
    { text: 'Einpassen', symbol: 'einpassen', tasten: 'F', aktion: einpassen, deaktiviert: einstieg, hinweis: ohneFoto || undefined },
  ];
  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setZiehtDatei(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setZiehtDatei(false)}
      onDrop={(e) => {
        e.preventDefault();
        setZiehtDatei(false);
        void ablegen([...e.dataTransfer.files]);
      }}
    >
      <TitleBar
        app={APP_NAMEN.entzerrung.name}
        name={name}
        dirty={geaendert}
        onOpenLog={() => setLogOpen(true)}
        onProjekte={() => setWahl(projektordner ? 'fotos' : 'projekt')}
        onSpeichern={() => speichern()}
      />
      <Werkzeugleiste
        name="Werkzeugleiste"
        teile={[
          // Fotos hinzufügen steht zusätzlich im Kopf der Fotoleiste und im Einstieg
          dateiTeil({
            neu: { aktion: () => void neu(), titel: 'Neue, leere Entzerrung beginnen' },
            oeffnen: { aktion: () => void oeffnen(), titel: 'Entzerrung (.entz) öffnen' },
            speichernUnter: { aktion: () => void speichernBefehl(true), gesperrt: ohneFoto },
            eigene: [
              { text: 'Fotos hinzufügen …', symbol: 'plus', aktion: () => void fotosHinzufuegen() },
              ...(isTauri() ? [{ text: 'Fotos des Projekts …', symbol: 'bild' as const, aktion: () => setWahl(projektordner ? 'fotos' : 'projekt') }] : []),
            ],
            exportieren: { text: 'Exportieren', symbol: 'export', unter: exportPunkte, deaktiviert: !!ohneReferenz, hinweis: ohneReferenz || undefined },
          }),
          speichernTeil({ geaendert, aktion: () => void speichernBefehl(), gesperrt: ohneFoto, gegenstand: 'Entzerrung mit Fotos' }),
          verlaufTeil({ zurueck: rueckgaengig, vor: wiederholen, kannZurueck: zurueckName !== null, kannVor: vorName !== null, zurueckName: zurueckName ?? undefined, vorName: vorName ?? undefined }),
          // in der Mitte der Haupt-Umschalter und die Werkzeuge der Zeichenfläche
          {
            id: 'ansichtWahl',
            gruppe: true,
            inhalt: (
              <div className="segment" role="group" aria-label="Ansicht">
                <button disabled={!foto} onClick={() => ansichtWechseln('foto')} title={ohneFoto || 'Foto mit Referenz und Hilfslinien (Taste E wechselt)'} aria-pressed={!entzerrt}>
                  Foto
                </button>
                <button disabled={!entzerrbar} onClick={() => ansichtWechseln('entzerrt')} title={ohneReferenz || 'Entzerrte Ebene zum Messen (Taste E wechselt)'} aria-pressed={entzerrt}>
                  Entzerrt
                </button>
              </div>
            ),
          },
          ...(foto ? [{ id: 'auswahl', gruppe: true, inhalt: <WerkzeugKnopf w="auswahl" leiste title="Auswählen, Punkte ziehen, Ansicht verschieben; Werkzeuge stehen rechts" /> }] : []),
          // in schmalen Fenstern wandert „Ansicht“ ins Menü „Mehr“
          { id: 'ansicht', rang: 1, inhalt: <MenueKnopf punkte={ansichtPunkte}>Ansicht</MenueKnopf>, menue: { text: 'Ansicht', unter: ansichtPunkte() } },
          { abstand: true },
          {
            id: 'export',
            inhalt: (
              <button
                className="primary"
                disabled={!!ohneReferenz}
                onClick={() => exportieren('png')}
                aria-label="Exportieren …"
                title={ohneReferenz || 'Entzerrte Ebene als Bild (PNG, JPEG) oder als PDF im Maßstab ausgeben'}
              >
                <Symbol name="export" /> <span className="tb-text">Exportieren …</span>
              </button>
            ),
          },
        ]}
      />
      {wiederhergestellt && dirty && (
        <ZwischenstandHinweis
          stand={wiederhergestellt}
          datei={mitBasis && dateiname ? dateinameAus(dateiname) : null}
          onSpeichern={() => void speichernBefehl()}
          onVerwerfen={() => void zwischenstandVerwerfen()}
        />
      )}
      <Flaeche className="ef-arbeit">
        {einstieg ? (
          <ProjektEinstieg
            app="entzerrung"
            als="main"
            text="Fotos einer ebenen Fläche (Fassade, Wand, Boden, abfotografierter Plan) hinzufügen oder ins Fenster ziehen – oder eine vorhandene Entzerrung öffnen."
            onProjekte={isTauri() ? () => setWahl(projektordner ? 'fotos' : 'projekt') : undefined}
            onDateiOeffnen={() => void oeffnen()}
            dateiHinweis="Entzerrung (.entz)"
          >
            <div className="button-row">
              <button onClick={() => void fotosHinzufuegen()}>
                <Symbol name="plus" /> Fotos hinzufügen …
              </button>
            </div>
            <SoGehtEs />
          </ProjektEinstieg>
        ) : (
          <>
            {!linksZu && (
              <BreitenLeiste schluessel="entzerrung:breite:links" vorgabe={260} min={190} max={420}>
                <FotoLeiste />
              </BreitenLeiste>
            )}
            <Arbeitsflaeche />
            <BreitenLeiste schluessel="entzerrung:breite:rechts" vorgabe={310} min={250} max={480} seite="rechts">
              <Eigenschaften />
            </BreitenLeiste>
          </>
        )}
        {ziehtDatei && <div className="ef-ablegen">Fotos oder Entzerrung (.entz) hier ablegen</div>}
      </Flaeche>
      {wahl === 'projekt' && (
        <ProjektWahl
          app={APP_NAMEN.entzerrung.name}
          nurOrdner
          onGewaehlt={(g) => {
            // in den Plankopf kommt es erst mit einem Foto daraus – das offene Dokument kann zu einem anderen Projekt gehören
            setProjekt({ ordner: g.ordner, name: [g.project.meta.projektcode, g.project.meta.vorhaben?.trim() || g.project.name].filter((x) => x?.trim()).join(' · ') || null });
            setWahl('fotos');
          }}
          onSchliessen={() => setWahl(null)}
          onDateiOeffnen={() => {
            setWahl(null);
            void oeffnen();
          }}
        />
      )}
      {wahl === 'fotos' && projektordner && (
        <FotoWahl
          key={projektordner}
          fs={tauriProjektordner}
          projektordner={projektordner}
          fotoordner={fotoordner}
          onFoto={(root, pfad) => {
            setWahl(null);
            // über „Anderer Ordner …“ kann das Foto außerhalb des Projekts liegen
            const imProjekt = relativ(projektordner, verbinde(root, pfad)) !== null;
            void fotoImProjektOeffnen(tauriProjektordner, root, pfad, imProjekt ? projekt?.name : null);
          }}
          onAnderesProjekt={() => setWahl('projekt')}
          onSchliessen={() => setWahl(null)}
        />
      )}
      {logOpen && <LogDialog onClose={() => setLogOpen(false)} />}
    </div>
  );
}

/** Schrittfolge im Einstieg */
function SoGehtEs() {
  return (
    <ol className="ef-schritte small-text" aria-label="So geht es">
      <li>
        <strong>Foto</strong> hinzufügen.
      </li>
      <li>
        <strong>Referenz</strong> festlegen: ein bekanntes Rechteck, Passpunkte aus dem Aufmaß oder Fluchtlinien mit zwei Maßen.
      </li>
      <li>
        <strong>Entzerrt</strong> ansehen und Strecken, Linienzüge und Flächen messen.
      </li>
      <li>
        <strong>Exportieren</strong> als Bild oder als PDF im Maßstab.
      </li>
    </ol>
  );
}
