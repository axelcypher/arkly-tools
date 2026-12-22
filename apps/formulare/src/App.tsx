import { useEffect, useMemo, useState } from 'react';
import { APP_NAMEN } from '@core/appNamen';
import { LogDialog } from '@core/ui/LogDialog';
import { StammdatenDialog } from '@core/ui/Stammdaten';
import { ProjektEinstieg } from '@core/ui/ProjektWahl';
import { TitleBar } from '@core/ui/TitleBar';
import { Flaeche, FlaechenSpalte, Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { autofillFelder } from './autofill';
import { ignoriert, ignorierenSetzen, useAktualisieren } from './aktualisieren';
import { auffrischen } from './dateiAktionen';
import { AktualisierenDialog, UnterlagenDialog } from './components/AktualisierenDialog';
import { GesetzModal } from './components/GesetzModal';
import { permioSeiteAnmelden } from './components/Einstellungen';
import { AdressbuchDialog, adressbuchOeffnen } from './components/AdressbuchDialog';
import { einstellungenOeffnen, einstellungenPunkt } from '@core/ui/Einstellungen';
import { ExportDialog, useExportDialog } from './components/ExportDialog';
import { FormularHinzufuegenDialog, useHinzufuegenDialog } from './components/FormularHinzufuegen';
import { NeuesDokumentDialog } from './components/NeuesDokument';
import { useNeuesDokument } from './neuesDokument';
import type { MenuePunkt } from '@core/ui/Menue';
import { MenueKnopf } from '@core/ui/Menue';
import type { LeistenTeil } from '@core/ui/Werkzeugleiste';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { antragSperre, useAntrag } from './antragStore';
import { DateiAnsicht } from './components/dokumente/DateiAnsicht';
import { Symbol } from '@core/ui/Symbol';
import { FelderAnsicht } from './components/FelderAnsicht';
import { Gliederung } from './components/Gliederung';
import { EinrichtenPanel } from './components/Einrichten';
import { useEinrichten } from './einrichten';
import { ProjektkarteAnsicht } from './components/ProjektkarteAnsicht';
import { AntragsdatenAnsicht } from './components/Antrag';
import { ProjektUebersicht } from './components/ProjektUebersicht';
import { ProjektordnerDialog } from './components/ProjektordnerDialog';
import { Schnellwahl } from './components/Schnellwahl';
import { SeitenAnsicht } from './components/SeitenAnsicht';
import { zeigeEintrag } from './components/ProjektkarteAnsicht';
import { Seitenleiste } from './components/Seitenleiste';
import { SperreAufhebenDialog, SperrenDialog, ZustandMarke, wer } from './components/Sperren';
import { VerlaufLeiste } from './components/VerlaufLeiste';
import { kennung, stand } from './forma/formular';
import { springeZuFeld } from './navigation';
import { zurNaechstenOffenen } from './pruefen';
import { useVorbelegung } from './merkmalAbgleich';
import type { Ansicht, OffenesFormular } from './store';
import { ZOOMSTUFEN, bearbeitungGesperrt, dokumenteMitBearbeitung, gezeigtesDokumentBearbeitet, istGeaendert, kannVor, kannZurueck, karteGeaendert, ungespeichertText, useFormulare, ablageVon } from './store';
import { kannRueckgaengig, kannWiederholen } from './verlauf';
import { anzahl } from './text';

const ANSICHTEN: { id: Ansicht; label: string; title: string }[] = [
  { id: 'seite', label: 'Formular', title: 'Die Seiten wie auf Papier – so werden sie gedruckt' },
  { id: 'felder', label: 'Felder', title: 'Die Felder im Aufbau des Formulars, groß und durchsuchbar' },
];

/** Warum nicht bearbeitet werden kann – sonst null */
function sperrgrund(o: OffenesFormular): string | null {
  const g = bearbeitungGesperrt(o);
  if (g) return g;
  if (o.sperre.art !== 'fremd') return null;
  const s = o.sperre.sperre;
  return `Nur ansehen: Das Formular ist bei ${wer(s)} geöffnet${s.angemeldet ? ` (seit ${s.angemeldet})` : ''}. ${o.sperre.bewertung.grund}`;
}

const uhrzeit = (ms: number) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Formular drucken (auch als PDF): immer die Formularansicht, in Originalgröße */
async function drucken() {
  const { ansicht, setAnsicht } = useFormulare.getState();
  if (ansicht !== 'seite') {
    setAnsicht('seite');
    await new Promise((r) => setTimeout(r, 100));
  }
  window.print();
  if (ansicht !== 'seite') setAnsicht(ansicht);
}

/** Liegt ein Dialog über der Ansicht? */
const dialogOffen = () => !!document.querySelector('[aria-modal="true"]');

/** Feld nach Rückgängig/Wiederholen zeigen */
const zeige = (schluessel: string | null) => schluessel && requestAnimationFrame(() => springeZuFeld(schluessel));

/** Eintrag der Projektkarte zeigen – liegt er in einer anderen Gruppe, wechselt die Ansicht dorthin */
const zeigeKarte = (schluessel: string | null) =>
  schluessel && requestAnimationFrame(() => zeigeEintrag(schluessel) || window.dispatchEvent(new CustomEvent('formulare:pk-sprung', { detail: schluessel })));

export function App() {
  const ds = useFormulare((s) => s.ds);
  const offen = useFormulare((s) => s.offen);
  const projekt = useFormulare((s) => s.projekt);
  const haupt = useFormulare((s) => s.haupt);
  const ansicht = useFormulare((s) => s.ansicht);
  const zoom = useFormulare((s) => s.zoom);
  const verlaufOffen = useFormulare((s) => s.verlaufOffen);
  const gliederungOffen = useFormulare((s) => s.gliederungOffen);
  const einrichten = useEinrichten((s) => s.aktiv);
  // im Einrichten-Modus zeigt die Gliederung den Aufbau als Baum – einklappbar, damit bei knapper Breite das Papier Platz hat
  const einrichtenBaum = useEinrichten((s) => s.baumOffen);
  const gliederungSichtbar = einrichten ? einrichtenBaum : gliederungOffen;
  const karte = useFormulare((s) => s.karte);
  const datei = useFormulare((s) => s.datei);
  const meldung = useFormulare((s) => s.meldung);
  const konflikt = useFormulare((s) => s.konflikt);
  const stammdaten = useFormulare((s) => s.stammdatenDialog);
  const ordnerDialog = useFormulare((s) => s.ordnerDialog);
  const { setAnsicht, setZoom, setMeldung, speichern, neuLaden, dateiOeffnen, projekteLaden, rueckgaengig, wiederholen, setVerlaufOffen, setGliederungOffen, karteSpeichern, karteVerwerfen, karteRueckgaengig, karteWiederholen, sperreNeuPruefen, sperreAufheben } =
    useFormulare.getState();
  const [dialog, setDialog] = useState<'log' | 'schnellwahl' | 'aufheben' | 'sperren' | null>(null);
  const aktualisierenOffen = useAktualisieren((s) => s.dialog);
  useAntrag((s) => s.projektdatei); // für den Haken „Manuelle Überschreibungen ignorieren“ und die Sperre eingereichter Anträge
  const antragGesperrt = useAntrag((s) => !!antragSperre(s, projekt));
  const kartenansicht = haupt === 'projektkarte' && !!projekt;
  const geaendert = kartenansicht ? karteGeaendert(karte) : istGeaendert(offen);
  // Bearbeitungen in Dokumenten (PDF, Excel, Word) gelten nur für diese Sitzung – anders als Formular und Projektkarte,
  // deren Eingaben als Entwurf einen Neustart überstehen. Beim Beenden bzw. Update wird deshalb nach ihnen gefragt.
  const dokEntwuerfe = useFormulare(dokumenteMitBearbeitung);
  const dokGeaendert = dokEntwuerfe > 0;
  const dokumentSichtbar = useFormulare(gezeigtesDokumentBearbeitet);
  const grund = offen ? sperrgrund(offen) : null;
  const name =
    ds && (!projekt || haupt === 'projekte') ? 'Projekte' : haupt === 'projektkarte' && projekt ? `Projektdaten ${projekt.ordner}` : haupt === 'antrag' && projekt ? `Antragsdaten ${projekt.ordner}` : haupt === 'datei' && datei ? datei.name : (offen?.name ?? (projekt ? projekt.ordner : 'Kein Formular geöffnet'));
  const zugeordnet = useMemo(() => (offen ? autofillFelder(offen.formular, offen.felder).size : 0), [offen?.formular]); // eslint-disable-line react-hooks/exhaustive-deps
  const formularSichtbar = !!offen && haupt === 'formular';
  // leere Kästchen (Gebäudeklasse) aus den Antragsmerkmalen vorbelegen (U-05)
  useVorbelegung(offen);
  const exportPfad = useExportDialog((s) => s.pfad);
  const hinzufuegen = useHinzufuegenDialog((s) => s.offen);
  const neuesDokument = useNeuesDokument();
  const mitProjektordner = useFormulare((s) => !!ablageVon(s, s.projekt));
  // Export-Dialog gehört zum Projekt
  useEffect(() => {
    useExportDialog.getState().schliessen();
  }, [projekt]);
  // Einrichten: auf dem Papier (dort lassen sich Felder anklicken); ein anderes Formular beginnt ohne Auswahl
  useEffect(() => {
    if (einrichten && ansicht !== 'seite') setAnsicht('seite');
  }, [einrichten, ansicht, setAnsicht]);
  useEffect(() => {
    useEinrichten.getState().setAuswahl([]);
  }, [offen?.pfad, offen?.projekt]);
  useEffect(() => {
    if (!offen && einrichten) useEinrichten.getState().setAktiv(false);
  }, [offen, einrichten]);

  useEffect(() => {
    // ungespeichert auch bei Bearbeitungen in Dokumenten (PDF, Excel, Word) – wie die Titelleiste (dirty)
    document.title = `${geaendert || dokGeaendert ? '● ' : ''}${name} – ${APP_NAMEN.formulare.name}`;
  }, [name, geaendert, dokGeaendert]);

  // Seite „PERMIO“ im zentralen Einstellungsdialog
  useEffect(() => permioSeiteAnmelden(), []);

  useEffect(() => {
    // erst die gemeinsamen Einstellungen (Stammordner der Projekte), dann suchen
    void useFormulare
      .getState()
      .gemeinsamLaden()
      .then(() => projekteLaden());
  }, [projekteLaden]);

  // von außen geänderte Dateien übernehmen: beim Zurückkommen ins Fenster und alle 15 s, solange es sichtbar ist
  useEffect(() => {
    const sichtbar = () => document.visibilityState !== 'hidden';
    const zurueck = () => {
      if (!sichtbar()) return;
      void auffrischen(true);
      // das Namensschema des Büros kann in ATLAS (Projektordner) geändert worden sein
      void useFormulare.getState().namensschemaNeuLesen();
    };
    const takt = setInterval(() => sichtbar() && void auffrischen(), 15_000);
    window.addEventListener('focus', zurueck);
    document.addEventListener('visibilitychange', zurueck);
    return () => {
      clearInterval(takt);
      window.removeEventListener('focus', zurueck);
      document.removeEventListener('visibilitychange', zurueck);
    };
  }, []);

  // Tastenkürzel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // F8: zur nächsten offenen Angabe (Prüfliste)
      if (e.key === 'F8' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (dialogOffen()) return;
        const s = useFormulare.getState();
        if (s.offen && s.haupt === 'formular' && !useEinrichten.getState().aktiv) {
          e.preventDefault();
          zurNaechstenOffenen();
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const s = useFormulare.getState();
      const taste = e.key.toLowerCase();
      // im Dialog gelten die Kürzel nicht der Ansicht dahinter: Strg+Z/Y gehört dort dem Eingabefeld, die übrigen tun
      // nichts (auch nicht „Seite speichern“ bzw. „Seite drucken“ des Browsers)
      if (dialogOffen()) {
        if (['s', 'k', 'p', 'e'].includes(taste)) e.preventDefault();
        return;
      }
      if (taste === 's') {
        e.preventDefault();
        if (s.haupt === 'datei') window.dispatchEvent(new Event('formulare:datei-speichern'));
        else void (s.haupt === 'projektkarte' ? s.karteSpeichern() : s.speichern());
      } else if (taste === 'k') {
        e.preventDefault();
        setDialog('schnellwahl');
      } else if (taste === 'p' && s.offen && s.haupt === 'formular') {
        e.preventDefault();
        void drucken();
      } else if (taste === 'e' && s.offen?.projekt && s.haupt === 'formular') {
        e.preventDefault();
        useExportDialog.getState().oeffnen(s.offen.pfad);
      } else if (taste === 'z' || taste === 'y') {
        // eigener Verlauf statt des Rückgängig der Eingabefelder (das kennt die Feldwechsel nicht)
        const zurueck = taste === 'z' && !e.shiftKey;
        if (s.haupt === 'projektkarte' && s.karte) {
          e.preventDefault();
          zeigeKarte(zurueck ? s.karteRueckgaengig() : s.karteWiederholen());
        } else if (s.offen && s.haupt === 'formular') {
          e.preventDefault();
          zeige(zurueck ? s.rueckgaengig() : s.wiederholen());
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const zoomStufe = (richtung: 1 | -1) => {
    const aktuell = zoom || 1;
    const i = ZOOMSTUFEN.findIndex((z) => z >= aktuell);
    const n = Math.max(0, Math.min(ZOOMSTUFEN.length - 1, (i < 0 ? ZOOMSTUFEN.length - 1 : i) + richtung));
    setZoom(ZOOMSTUFEN[n]);
  };

  // Werkzeugleiste nach design.md „Kopf- und Werkzeugleisten“: sichtbar nur, was man ständig braucht (Datei, Speichern
  // mit Rückgängig/Wiederholen, Umschalter Formular | Felder, Zoom, Hauptknopf PDF); Seltenes in „Ansicht“ und „Mehr“
  const nurAnsehen = grund ? { hinweis: 'nur ansehen', titel: grund } : {};
  const aktualisierbar = !!(formularSichtbar && ds && projekt && zugeordnet > 0);
  const dateiPunkte = (): MenuePunkt[] => [
    ...(!ds ? [{ text: 'Formular öffnen …', symbol: 'ordnerOffen' as const, aktion: () => void dateiOeffnen() }] : []),
    ...(aktualisierbar
      ? [
          {
            text: 'Daten aktualisieren …',
            symbol: 'neuLaden' as const,
            titel: `${zugeordnet} Felder dieses Formulars kommen aus den Projektdaten (Projektkarte)`,
            deaktiviert: !!grund,
            ...nurAnsehen,
            aktion: () => useAktualisieren.getState().dialogOeffnen(),
          },
        ]
      : []),
    ...(formularSichtbar && offen.projekt ? [{ text: 'Speichern unter …', symbol: 'datei' as const, aktion: () => void useAntrag.getState().speichernUnter(offen.pfad) }] : []),
    // Word- oder Excel-Dokument aus dem Vorlagenordner in den Projektordner (wie „Neues Dokument aus Vorlage“ im Projektordner der Seitenleiste)
    ...(ds && projekt && mitProjektordner
      ? [{ text: 'Neues Dokument aus Vorlage …', symbol: 'plus' as const, titel: 'Word oder Excel aus dem Vorlagenordner, mit den Projektdaten gefüllt', aktion: () => useNeuesDokument.getState().oeffnen() }]
      : []),
    // Ausgaben mit Dialog stehen in jeder App unter „Datei → Exportieren“ – auch wenn dieselbe Ausgabe der Hauptknopf ist
    // (bewusste Ausnahme von „Doppelte Einstiege vermeiden“, design.md „Kopf- und Werkzeugleisten“): „PDF …“ öffnet
    // denselben Dialog wie „Als PDF exportieren …“; Strg+E bleibt am Hauptknopf und steht hier zusätzlich
    ...(formularSichtbar && offen.projekt
      ? [
          {
            text: 'Exportieren',
            symbol: 'export' as const,
            unter: [
              {
                text: 'PDF …',
                symbol: 'formular' as const,
                tasten: 'Strg+E',
                titel: 'Als PDF in den Antragsordner oder anderswo ins Projekt speichern',
                aktion: () => useExportDialog.getState().oeffnen(offen.pfad),
              },
            ],
          },
        ]
      : []),
    ...(formularSichtbar ? [{ text: 'Drucken …', symbol: 'drucken' as const, tasten: 'Strg+P', aktion: () => void drucken() }] : []),
  ];
  // nur „Formular öffnen …“ (Web-Version ohne Formular): als eigener Knopf sichtbar, nicht zusätzlich im Menü
  const oeffnenKnopf = !ds && dateiPunkte().length < 2;
  /** Menü „Datei“: die Dateibefehle, als letzter Punkt die zentralen Einstellungen aller Apps (docs/design.md) */
  const dateiMenue = (): MenuePunkt[] => {
    const befehle = oeffnenKnopf ? [] : dateiPunkte();
    return [...befehle, ...(befehle.length ? [{ trenner: true } as const] : []), einstellungenPunkt()];
  };
  const ansichtPunkte = (): MenuePunkt[] => [
    { text: 'Gliederung', haken: gliederungSichtbar, aktion: () => (einrichten ? useEinrichten.getState().setBaumOffen(!einrichtenBaum) : setGliederungOffen(!gliederungOffen)) },
    { text: 'Verlauf der Eingaben', haken: verlaufOffen, aktion: () => setVerlaufOffen(!verlaufOffen) },
  ];
  const zoomPunkte = (): MenuePunkt[] => [
    { text: 'Seitenbreite', gewaehlt: zoom === 0, aktion: () => setZoom(0) },
    ...ZOOMSTUFEN.map((z) => ({ text: `${Math.round(z * 100)} %`, gewaehlt: zoom === z, aktion: () => setZoom(z) })),
  ];
  const mehrPunkte = (): MenuePunkt[] => [
    ...(formularSichtbar
      ? [
          {
            text: 'Formular einrichten',
            symbol: 'stift' as const,
            haken: einrichten,
            titel: 'Titel, Füllstand, Gruppen und Bedingungen – Felder im Formular anklicken',
            aktion: () => useEinrichten.getState().setAktiv(!einrichten),
          },
        ]
      : []),
    ...(aktualisierbar
      ? [
          {
            text: 'Manuelle Überschreibungen ignorieren',
            haken: !!offen && ignoriert(offen.pfad),
            deaktiviert: !!grund,
            ...nurAnsehen,
            aktion: () => offen && ignorierenSetzen(!ignoriert(offen.pfad)),
          },
        ]
      : []),
    ...(ds ? [{ text: 'Adressbuch …', symbol: 'adressen' as const, titel: 'Adressen aus den Projektdaten aller Projekte und eigene', aktion: adressbuchOeffnen }] : []),
    ...(kartenansicht && karte
      ? [
          { trenner: true } as const,
          {
            text: 'Änderungen verwerfen',
            gefahr: true,
            deaktiviert: !geaendert,
            ...(geaendert ? {} : { hinweis: 'nichts geändert' }),
            titel: 'Alle ungespeicherten Änderungen der Projektdaten zurücknehmen (Strg+Z holt sie zurück)',
            aktion: karteVerwerfen,
          },
        ]
      : []),
  ];
  const speichernTitel = (text: string) => (geaendert ? `${text} – ungespeicherte Änderungen` : text);
  const leistenTeile: LeistenTeil[] = [];
  // „Datei“ links außen (docs/design.md, „Aufbau“), daneben ggf. „Formular öffnen …“
  leistenTeile.push({ id: 'datei', inhalt: <MenueKnopf punkte={dateiMenue}>Datei</MenueKnopf> });
  if (oeffnenKnopf) leistenTeile.push({ id: 'oeffnen', inhalt: <button onClick={() => void dateiOeffnen()}>Formular öffnen …</button> });
  if (formularSichtbar)
    leistenTeile.push(
      {
        id: 'speichern',
        gruppe: true,
        inhalt: (
          <>
            <button
              className={geaendert ? 'ungespeichert' : ''}
              disabled={!geaendert || !!grund || konflikt}
              title={speichernTitel(ds ? 'In die Formulardatei speichern (Strg+S)' : 'Als Datei herunterladen (Strg+S)')}
              aria-label={speichernTitel(ds ? 'Speichern' : 'Herunterladen')}
              onClick={() => void speichern()}
            >
              <Symbol name="speichern" /> {ds ? 'Speichern' : 'Herunterladen'}
            </button>
            <button className="icon" disabled={!kannZurueck(offen) || !!grund} title="Rückgängig (Strg+Z)" aria-label="Rückgängig" onClick={() => zeige(rueckgaengig())}>
              <Symbol name="rueckgaengig" />
            </button>
            <button className="icon" disabled={!kannVor(offen) || !!grund} title="Wiederholen (Strg+Y)" aria-label="Wiederholen" onClick={() => zeige(wiederholen())}>
              <Symbol name="wiederholen" />
            </button>
            {konflikt && (
              <button title="Datei neu einlesen; deine Eingaben werden wieder eingetragen" onClick={() => void neuLaden()}>
                Neu laden
              </button>
            )}
          </>
        ),
      },
      {
        id: 'umschalter',
        gruppe: true,
        inhalt: (
          <div className="segment" role="group" aria-label="Darstellung">
            {ANSICHTEN.map((a) => (
              <button key={a.id} aria-pressed={ansicht === a.id} title={a.title} onClick={() => setAnsicht(a.id)}>
                {a.label}
              </button>
            ))}
          </div>
        ),
      },
      ...(ansicht === 'seite'
        ? [
            {
              id: 'zoom',
              gruppe: true,
              rang: 2,
              menue: { text: 'Zoom', unter: zoomPunkte() },
              inhalt: (
                <>
                  <button className="icon" title="Ansicht verkleinern" aria-label="Ansicht verkleinern" onClick={() => zoomStufe(-1)}>
                    <Symbol name="strich" />
                  </button>
                  <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom">
                    <option value={0}>Seitenbreite</option>
                    {ZOOMSTUFEN.map((z) => (
                      <option key={z} value={z}>
                        {Math.round(z * 100)} %
                      </option>
                    ))}
                  </select>
                  <button className="icon" title="Ansicht vergrößern" aria-label="Ansicht vergrößern" onClick={() => zoomStufe(1)}>
                    <Symbol name="plus" />
                  </button>
                </>
              ),
            },
          ]
        : []),
      { id: 'ansicht', rang: 1, menue: { text: 'Ansicht', unter: ansichtPunkte() }, inhalt: <MenueKnopf punkte={ansichtPunkte}>Ansicht</MenueKnopf> },
    );
  if (kartenansicht && karte)
    leistenTeile.push({
      id: 'karte-speichern',
      gruppe: true,
      inhalt: (
        <>
          <button
            className={geaendert ? 'ungespeichert' : ''}
            disabled={!geaendert}
            title={speichernTitel('Projektdaten in die Projektkarte des Projekts speichern (Strg+S)')}
            aria-label={speichernTitel('Projektdaten speichern')}
            onClick={() => void karteSpeichern()}
          >
            <Symbol name="speichern" /> Projektdaten speichern
          </button>
          <button className="icon" disabled={!kannRueckgaengig(karte.verlauf)} title="Rückgängig (Strg+Z)" aria-label="Rückgängig" onClick={() => zeigeKarte(karteRueckgaengig())}>
            <Symbol name="rueckgaengig" />
          </button>
          <button className="icon" disabled={!kannWiederholen(karte.verlauf)} title="Wiederholen (Strg+Y)" aria-label="Wiederholen" onClick={() => zeigeKarte(karteWiederholen())}>
            <Symbol name="wiederholen" />
          </button>
        </>
      ),
    });
  leistenTeile.push({ abstand: true });
  if (kartenansicht && karte)
    leistenTeile.push({
      id: 'status',
      kuerzbar: true,
      inhalt: (
        <span
          className="muted small-text fo-status"
          title={[
            geaendert ? `${anzahl(Object.keys(karte.aenderungen).length, 'Eintrag', 'Einträge')} geändert` : 'Alles gespeichert',
            geaendert && karte.gesichert && `lokal gesichert ${uhrzeit(karte.gesichert)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          {geaendert ? `${anzahl(Object.keys(karte.aenderungen).length, 'Eintrag', 'Einträge')} geändert` : 'Alles gespeichert'}
        </span>
      ),
    });
  if (formularSichtbar)
    leistenTeile.push({
      id: 'status',
      kuerzbar: true,
      inhalt: (
        <span
          className="muted small-text fo-status"
          title={[
            geaendert && `${anzahl(Object.keys(offen.aenderungen).length, 'Feld', 'Felder')} geändert`,
            geaendert && offen.gesichert && `lokal gesichert ${uhrzeit(offen.gesichert)}`,
            kennung(offen.formular),
            stand(offen.formular) && `Stand ${stand(offen.formular)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          {/* das Wichtigste zuerst: die Änderungen; bei knapper Breite kürzt die Ellipse Kennung und Stand */}
          {[geaendert && `${anzahl(Object.keys(offen.aenderungen).length, 'Feld', 'Felder')} geändert`, kennung(offen.formular), stand(offen.formular) && `Stand ${stand(offen.formular)}`]
            .filter(Boolean)
            .join(' · ')}
        </span>
      ),
    });
  if (ds)
    leistenTeile.push({
      id: 'suchen',
      rang: 3,
      menue: { text: 'Suchen …', symbol: 'suche', tasten: 'Strg+K', aktion: () => setDialog('schnellwahl') },
      inhalt: (
        <button title="Projekt oder Formular suchen (Strg+K)" onClick={() => setDialog('schnellwahl')}>
          <Symbol name="suche" /> Suchen …
        </button>
      ),
    });
  if (formularSichtbar && offen.projekt)
    leistenTeile.push({
      id: 'pdf',
      inhalt: (
        <button
          className="primary"
          title="Als PDF exportieren – in den Antragsordner oder anderswo ins Projekt (Strg+E)"
          aria-keyshortcuts="Control+E"
          onClick={() => useExportDialog.getState().oeffnen(offen.pfad)}
        >
          <Symbol name="export" /> Als PDF exportieren …
        </button>
      ),
    });

  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.formulare.name}
        name={name}
        dirty={geaendert || dokGeaendert}
        // derselbe Satz wie in den eigenen Rückfragen: was ungespeichert ist (Formular bzw. Projektdaten, das gezeigte, ein Dokument bzw. die Dokumente)
        ungespeichert={ungespeichertText({ formular: geaendert && !kartenansicht, projektdaten: geaendert && kartenansicht, dokumente: dokEntwuerfe, dokumentSichtbar })}
        onOpenLog={() => setDialog('log')}
        zeichenflaeche={false}
        onProjekte={ds ? () => useFormulare.getState().setHaupt('projekte') : undefined}
        onSpeichern={
          // „Speichern“ beim Beenden speichert nur das Formular – mit offenen Dokument-Bearbeitungen deshalb „Verwerfen?“
          offen && haupt === 'formular' && !dokGeaendert && !bearbeitungGesperrt(offen) && offen.sperre.art !== 'fremd'
            ? async () => {
                await speichern();
                return !istGeaendert(useFormulare.getState().offen);
              }
            : undefined
        }
      />
      <Werkzeugleiste name="Werkzeugleiste" teile={leistenTeile} mehr={mehrPunkte} />
      {(meldung || (formularSichtbar && grund)) && (
        <>
          {meldung && (
            // Fehler werden sofort angesagt (alert), Hinweise höflich (status) – je Meldung ein eigenes Element, denn ein
            // Rollenwechsel am selben Element wird nicht zuverlässig angesagt
            <div key={`${meldung.art}|${meldung.text}`} className={`fo-meldung ${meldung.art === 'fehler' ? 'fehler' : 'info'}`} role={meldung.art === 'fehler' ? 'alert' : 'status'}>
              <span>{meldung.text}</span>
              <button className="icon" title="Meldung schließen" aria-label="Meldung schließen" onClick={() => setMeldung(null)}>
                <Symbol name="schliessen" />
              </button>
            </div>
          )}
          {formularSichtbar && grund && (
            <div className="fo-meldung warnung" role="status">
              <span>
                {offen.sperre.art === 'fremd' && <ZustandMarke art={offen.sperre.bewertung.art} />} {grund}
              </span>
              {offen.sperre.art !== 'fremd' && antragGesperrt && (
                <span className="fo-meldung-knoepfe">
                  <button className="fo-klein" title="Status des Antrags ansehen oder zum Nachreichen ändern, Nachtrag anlegen" onClick={() => useFormulare.getState().setHaupt('antrag')}>
                    Antragsdaten
                  </button>
                </span>
              )}
              {offen.sperre.art === 'fremd' && (
                <span className="fo-meldung-knoepfe">
                  <button className="fo-klein" title="Sperrdatei erneut prüfen; ist sie weg, wird das Formular zum Bearbeiten geöffnet" onClick={() => void sperreNeuPruefen()}>
                    Erneut prüfen
                  </button>
                  {offen.sperre.bewertung.aufhebbar && (
                    <button className="fo-klein" onClick={() => setDialog('aufheben')}>
                      Sperre aufheben …
                    </button>
                  )}
                </span>
              )}
            </div>
          )}
        </>
      )}
      <Flaeche className="fo-main">
        {ds && projekt && haupt !== 'projekte' && (
          <BreitenLeiste schluessel="formulare:breite:navigation" vorgabe={300} min={220} max={600} titel="Breite der Navigation">
            <Seitenleiste onProjekte={() => useFormulare.getState().setHaupt('projekte')} onSperren={() => setDialog('sperren')} />
          </BreitenLeiste>
        )}
        {formularSichtbar && gliederungSichtbar && (
          <BreitenLeiste schluessel="formulare:breite:gliederung" vorgabe={260} titel="Breite der Gliederung">
            <Gliederung offen={offen} />
          </BreitenLeiste>
        )}
        {ds && (!projekt || haupt === 'projekte') ? (
          <ProjektUebersicht onEinstellungen={() => einstellungenOeffnen('formulare', 'formularprojekte')} />
        ) : haupt === 'projektkarte' && projekt ? (
          <ProjektkarteAnsicht />
        ) : haupt === 'antrag' && projekt ? (
          <AntragsdatenAnsicht />
        ) : haupt === 'datei' && datei ? (
          <Karte ariaLabel={datei.name} buendig>
            <DateiAnsicht />
          </Karte>
        ) : offen ? (
          // Formular und Felder stehen direkt auf der Fläche: das Papier bzw. jeder Abschnitt ist selbst die Karte
          <FlaechenSpalte wachsend rollend className="fo-inhalt">
            {ansicht === 'felder' ? <FelderAnsicht offen={offen} gesperrt={!!grund} /> : <SeitenAnsicht offen={offen} gesperrt={!!grund} />}
          </FlaechenSpalte>
        ) : (
          <Leer desktop={!!ds} onEinstellungen={() => einstellungenOeffnen('formulare', 'formularprojekte')} />
        )}
        {formularSichtbar && (einrichten || verlaufOffen) && (
          <BreitenLeiste
            // je Karte eine eigene Leiste: die Breite wird beim Anlegen gelesen und unter dem eigenen Schlüssel gemerkt
            key={einrichten ? 'einrichten' : 'verlauf'}
            seite="rechts"
            schluessel={einrichten ? 'formulare:breite:einrichten' : 'formulare:breite:verlauf'}
            vorgabe={einrichten ? 340 : 280}
            min={einrichten ? 280 : 220}
            titel={einrichten ? 'Breite von „Formular einrichten“' : 'Breite des Verlaufs'}
          >
            {einrichten ? <EinrichtenPanel offen={offen} /> : <VerlaufLeiste offen={offen} />}
          </BreitenLeiste>
        )}
      </Flaeche>
      {exportPfad && <ExportDialog formularPfad={exportPfad} onClose={() => useExportDialog.getState().schliessen()} />}
      {hinzufuegen && projekt && <FormularHinzufuegenDialog onClose={() => useHinzufuegenDialog.getState().setOffen(false)} />}
      {neuesDokument.offen && projekt && <NeuesDokumentDialog kontext={neuesDokument.ordner} onClose={() => useNeuesDokument.getState().schliessen()} />}
      {ordnerDialog && projekt && <ProjektordnerDialog grund={ordnerDialog.grund} />}
      {stammdaten && projekt && (
        <StammdatenDialog
          titel={`Projektdatei für ${projekt.ordner} anlegen`}
          text={stammdaten.grund}
          meta={stammdaten.meta}
          onSpeichern={(meta) => useFormulare.getState().projektdateiAnlegen(meta)}
          onAbbrechen={() => useFormulare.getState().stammdatenAbbrechen()}
        />
      )}
      <AdressbuchDialog />
      {dialog === 'log' && <LogDialog onClose={() => setDialog(null)} />}
      <GesetzModal />
      {dialog === 'schnellwahl' && <Schnellwahl onClose={() => setDialog(null)} />}
      {aktualisierenOffen && offen && <AktualisierenDialog offen={offen} onClose={() => useAktualisieren.getState().dialogSchliessen()} />}
      <UnterlagenDialog />
      {dialog === 'sperren' && <SperrenDialog onClose={() => setDialog(null)} />}
      {dialog === 'aufheben' && offen?.sperre.art === 'fremd' && (
        <SperreAufhebenDialog name={offen.name} sperre={offen.sperre.sperre} bewertung={offen.sperre.bewertung} oeffnen onAufheben={sperreAufheben} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function Leer({ desktop, onEinstellungen }: { desktop: boolean; onEinstellungen: () => void }) {
  const ordner = useFormulare((s) => s.projektordner.length);
  const projekt = useFormulare((s) => s.projekt);
  // gleicher Einstieg wie in den anderen Apps; was PERMIO ergänzt, steht nur in den Slots
  return (
    <ProjektEinstieg
      app="formulare"
      text={
        !desktop ? (
          'In der Web-Version lässt sich ein einzelnes Formular (.frmsjf) öffnen; die geänderte Fassung wird heruntergeladen. Projektordner, Sperrdateien und direktes Speichern gibt es nur in der Desktop-App.'
        ) : projekt ? (
          'Links ein Formular oder die Projektdaten wählen.'
        ) : ordner ? (
          <>
            Bauantragsformulare ausfüllen – links oder über „Projekte“ ein Projekt wählen, oder mit <kbd>Strg</kbd>+<kbd>K</kbd> nach Kürzel oder Titel suchen.
          </>
        ) : (
          'Zuerst einstellen, wo die Formularprojekte liegen – danach erscheinen sie hier.'
        )
      }
      onStammordner={desktop && !ordner ? onEinstellungen : undefined}
      stammordnerText="Ordner einstellen …"
      onProjekte={desktop && ordner > 0 && !projekt ? () => useFormulare.getState().setHaupt('projekte') : undefined}
      onDateiOeffnen={desktop ? undefined : () => void useFormulare.getState().dateiOeffnen()}
      dateiHinweis="Formular (.frmsjf)"
      fussnote={
        <>
          Jede Eingabe wird sofort lokal gesichert, mit Verlauf (<kbd>Strg</kbd>+<kbd>Z</kbd> / <kbd>Strg</kbd>+<kbd>Y</kbd>). In die Formulardatei kommt sie mit „Speichern“ (<kbd>Strg</kbd>+
          <kbd>S</kbd>) – geändert wird nur der Inhalt der Felder, Layout und alles andere bleiben Byte für Byte erhalten. Ist ein Formular in einem anderen Programm geöffnet, lässt es sich hier nur
          ansehen.
        </>
      }
    />
  );
}
