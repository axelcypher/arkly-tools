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
import { formulareKonfigNeuLaden, useFormulareKonfig } from './formulareKonfig';
import { AktualisierenDialog, UnterlagenDialog } from './components/AktualisierenDialog';
import { GesetzModal } from './components/GesetzModal';
import { FORMULARPROJEKTE, permioSeiteAnmelden } from './components/Einstellungen';
import { AdressbuchDialog, adressbuchOeffnen } from './components/AdressbuchDialog';
import { einstellungenOeffnen } from '@core/ui/Einstellungen';
import { gespeichertMelden } from '@core/ui/gespeichertMelden';
import { schliesseHinweis, zeigeHinweis } from '@core/ui/Hinweis';
import { dateiTeil, speichernTeil, statusTeil, verlaufTeil } from '@core/ui/dateiMenue';
import type { DateiMenueOptionen } from '@core/ui/dateiMenue';
import { useProjektApp } from '@core/ui/useProjektApp';
import { dialogOffen } from '@core/platform/eingabe';
import { schliessenSchutz } from '@core/platform/schliessenSchutz';
import { uhrzeit } from '@core/datum';
import { ExportDialog, useExportDialog } from './components/ExportDialog';
import { FormularHinzufuegenDialog, useHinzufuegenDialog } from './components/FormularHinzufuegen';
import { NeuesDokumentDialog } from './components/NeuesDokument';
import { useNeuesDokument } from './neuesDokument';
import type { MenuePunkt } from '@core/ui/Menue';
import { MenueKnopf } from '@core/ui/Menue';
import type { LeistenTeil } from '@core/ui/Werkzeugleiste';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { SPERR_HANDLUNG, antragSperre, useAntrag } from './antragStore';
import { DateiAnsicht } from './components/dokumente/DateiAnsicht';
import { Symbol } from '@core/ui/Symbol';
import { ZoomWahl, zoomPunkte } from '@core/ui/ZoomWahl';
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
import { anzahl } from '@core/format';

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

/** dasselbe kurz, als Handlung – steht neben gesperrten Menüpunkten */
function sperrHandlung(o: OffenesFormular): string {
  if (o.nurLesen) return 'Nur mit einem Formular, das sich bearbeiten lässt';
  return bearbeitungGesperrt(o) ? SPERR_HANDLUNG : 'Erst die Sperre aufheben';
}

/** „Speichern“ im gezeigten Dokument (PDF, Excel, Word): die Ansicht selbst schreibt */
const dokumentSpeichern = () => window.dispatchEvent(new Event('formulare:datei-speichern'));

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
  const { setAnsicht, setZoom, setMeldung, speichern, speichernUnter, neuLaden, dateiOeffnen, projekteLaden, rueckgaengig, wiederholen, setVerlaufOffen, setGliederungOffen, karteSpeichern, karteVerwerfen, karteRueckgaengig, karteWiederholen, sperreNeuPruefen, sperreAufheben } =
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

  // Titel, Schließschutz und Kürzel des Kerns; Strg+Z/Y gelten auch im Eingabefeld: der eigene Verlauf kennt die
  // Feldwechsel, das Rückgängig des Browsers nicht
  const ungesichert = useProjektApp({
    app: APP_NAMEN.formulare.name,
    name,
    // auch Bearbeitungen in Dokumenten (PDF, Excel, Word) – wie die Titelleiste (dirty)
    geaendert: geaendert || dokGeaendert,
    // Formular und Projektkarte sind als Entwurf gesichert; verloren gingen nur die Bearbeitungen in Dokumenten
    schutz: () => schliessenSchutz(() => dokumenteMitBearbeitung(useFormulare.getState()) > 0),
    kuerzel: {
      oeffnen: () => (ds ? useFormulare.getState().setHaupt('projekte') : void dateiOeffnen()),
      speichern: () => {
        if (haupt === 'datei') dokumentSpeichern();
        else void (haupt === 'projektkarte' ? karteSpeichern() : speichern());
      },
      speichernUnter: formularSichtbar && offen.projekt ? () => void speichernUnter() : undefined,
      drucken: formularSichtbar ? () => void drucken() : undefined,
      verlaufImFeld: 'ohneVerlassen',
      rueckgaengig: haupt === 'projektkarte' && karte ? () => zeigeKarte(karteRueckgaengig()) : formularSichtbar ? () => zeige(rueckgaengig()) : undefined,
      wiederholen: haupt === 'projektkarte' && karte ? () => zeigeKarte(karteWiederholen()) : formularSichtbar ? () => zeige(wiederholen()) : undefined,
    },
  });

  // Erfolge als Hinweis unten rechts (Kern); was danach kommt, ersetzt oder schließt ihn
  useEffect(
    () =>
      useFormulare.subscribe((s, vorher) => {
        if (s.meldung === vorher.meldung) return;
        // „Gespeichert“ hat im Kern einen eigenen Hinweis – immer nur einer von beiden
        if (s.meldung?.gespeichert) gespeichertMelden(s.meldung.text);
        else schliesseHinweis('gespeichert');
        if (s.meldung?.art === 'ok' && !s.meldung.gespeichert) zeigeHinweis({ id: 'formulare', text: s.meldung.text });
        else schliesseHinweis('formulare');
      }),
    [],
  );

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
      // Einstellungen zuletzt nicht lesbar: neuer Versuch, sonst blieben sie gesperrt
      if (useFormulareKonfig.getState().fehler) void formulareKonfigNeuLaden();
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

  // eigene Tastenkürzel: F8, Strg+K, Strg+E – die übrigen führt useProjektApp aus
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
      // im Dialog gelten die Kürzel nicht der Ansicht dahinter – und lösen auch nichts im Browser aus
      if (dialogOffen()) {
        if (['k', 'e'].includes(taste)) e.preventDefault();
        return;
      }
      if (taste === 'k') {
        e.preventDefault();
        setDialog('schnellwahl');
      } else if (taste === 'e' && s.offen?.projekt && s.haupt === 'formular') {
        e.preventDefault();
        useExportDialog.getState().oeffnen(s.offen.pfad);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Werkzeugleiste nach design.md „Kopf- und Werkzeugleisten“: sichtbar nur, was man ständig braucht (Datei, Speichern
  // mit Rückgängig/Wiederholen, Umschalter Formular | Felder, Zoom, Hauptknopf PDF); Seltenes in „Ansicht“ und „Mehr“
  const nurAnsehen = grund && offen ? { hinweis: sperrHandlung(offen), titel: grund } : {};
  const aktualisierbar = !!(formularSichtbar && ds && projekt && zugeordnet > 0);
  /** Menü „Datei“: Reihenfolge und Namen aus dem Kern (docs/design.md), hier nur, was PERMIO dazu beiträgt */
  const datenAktualisieren = (): MenuePunkt[] =>
    aktualisierbar
      ? [
          {
            text: 'Daten aktualisieren …',
            symbol: 'neuLaden',
            titel: `${anzahl(zugeordnet, 'Feld', 'Felder')} dieses Formulars aus den Projektdaten (Projektkarte)`,
            deaktiviert: !!grund,
            ...nurAnsehen,
            aktion: () => useAktualisieren.getState().dialogOeffnen(),
          },
        ]
      : [];
  const dateiOptionen = (): DateiMenueOptionen => ({
    oeffnen: ds
      ? { titel: 'Zur Projektübersicht – dort Projekt und Formular wählen', aktion: () => useFormulare.getState().setHaupt('projekte') }
      : { titel: 'Ein Formular (.frmsjf) öffnen', aktion: () => void dateiOeffnen() },
    ...(formularSichtbar && offen.projekt
      ? { speichernUnter: { titel: 'Formular (.frmsjf) unter anderem Namen oder an anderer Stelle speichern', aktion: () => void speichernUnter() } }
      : {}),
    eigene: [
      ...datenAktualisieren(),
      // Word- oder Excel-Dokument aus dem Vorlagenordner in den Projektordner (wie „Neues Dokument aus Vorlage“ im Projektordner der Seitenleiste)
      ...(ds && projekt && mitProjektordner
        ? [{ text: 'Neues Dokument aus Vorlage …', symbol: 'plus' as const, titel: 'Word oder Excel aus dem Vorlagenordner, mit den Projektdaten gefüllt', aktion: () => useNeuesDokument.getState().oeffnen() }]
        : []),
    ],
    // Ausgaben mit Dialog stehen in jeder App unter „Datei → Exportieren“ – auch wenn dieselbe Ausgabe der Hauptknopf ist
    // (bewusste Ausnahme von „Doppelte Einstiege vermeiden“, design.md „Kopf- und Werkzeugleisten“)
    ...(formularSichtbar && offen.projekt
      ? {
          exportieren: {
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
        }
      : {}),
    ...(formularSichtbar ? { drucken: { titel: 'Formular in Originalgröße drucken – auch zum Speichern als PDF', aktion: () => void drucken() } } : {}),
  });
  const ansichtPunkte = (): MenuePunkt[] => [
    { text: 'Gliederung', haken: gliederungSichtbar, aktion: () => (einrichten ? useEinrichten.getState().setBaumOffen(!einrichtenBaum) : setGliederungOffen(!gliederungOffen)) },
    { text: 'Verlauf der Eingaben', haken: verlaufOffen, aktion: () => setVerlaufOffen(!verlaufOffen) },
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
            ...(geaendert ? {} : { hinweis: 'Erst etwas ändern' }),
            titel: 'Alle ungespeicherten Änderungen der Projektdaten zurücknehmen (Strg+Z holt sie zurück)',
            aktion: karteVerwerfen,
          },
        ]
      : []),
  ];
  const leistenTeile: LeistenTeil[] = [dateiTeil(dateiOptionen)];
  if (formularSichtbar)
    leistenTeile.push(
      speichernTeil({
        geaendert,
        aktion: () => void speichern(),
        gegenstand: 'Formular',
        herunterladen: !ds,
        gesperrt: grund ?? (konflikt && 'Erst neu laden – die Datei wurde außerhalb geändert'),
        danach: konflikt && (
          <button title="Datei neu einlesen; die Eingaben werden wieder eingetragen" onClick={() => void neuLaden()}>
            Neu laden
          </button>
        ),
      }),
      verlaufTeil({ zurueck: () => zeige(rueckgaengig()), vor: () => zeige(wiederholen()), kannZurueck: kannZurueck(offen) && !grund, kannVor: kannVor(offen) && !grund }),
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
              menue: { text: 'Zoom', unter: zoomPunkte(zoom, setZoom, ZOOMSTUFEN) },
              inhalt: <ZoomWahl zoom={zoom} onZoom={setZoom} stufen={ZOOMSTUFEN} />,
            },
          ]
        : []),
      { id: 'ansicht', rang: 1, menue: { text: 'Ansicht', unter: ansichtPunkte() }, inhalt: <MenueKnopf punkte={ansichtPunkte}>Ansicht</MenueKnopf> },
    );
  if (kartenansicht && karte)
    leistenTeile.push(
      speichernTeil({ geaendert, aktion: () => void karteSpeichern(), gegenstand: 'Projektdaten', herunterladen: false }),
      verlaufTeil({
        zurueck: () => zeigeKarte(karteRueckgaengig()),
        vor: () => zeigeKarte(karteWiederholen()),
        kannZurueck: kannRueckgaengig(karte.verlauf),
        kannVor: kannWiederholen(karte.verlauf),
      }),
    );
  if (haupt === 'datei' && datei && datei.art !== 'bild')
    leistenTeile.push(
      speichernTeil({
        geaendert: dokumentSichtbar,
        aktion: dokumentSpeichern,
        gegenstand: 'Dokument',
        herunterladen: false,
        gesperrt: datei.inOffice && `Erst das Dokument in ${datei.art === 'excel' ? 'Excel' : 'Word'} schließen und hier neu laden`,
      }),
    );
  leistenTeile.push({ abstand: true });
  // das Wichtigste zuerst: die Änderungen; bei knapper Breite kürzt die Ellipse das Übrige
  const gesichert = (ms: number | null | undefined) => geaendert && ms && `lokal gesichert ${uhrzeit(ms)}`;
  if (kartenansicht && karte)
    leistenTeile.push(
      ...statusTeil(geaendert ? [`${anzahl(Object.keys(karte.aenderungen).length, 'Eintrag', 'Einträge')} geändert`, gesichert(karte.gesichert)].filter(Boolean).join(' · ') : 'Alles gespeichert'),
    );
  if (formularSichtbar)
    leistenTeile.push(
      ...statusTeil(
        [
          geaendert && `${anzahl(Object.keys(offen.aenderungen).length, 'Feld', 'Felder')} geändert`,
          kennung(offen.formular),
          stand(offen.formular) && `Stand ${stand(offen.formular)}`,
          gesichert(offen.gesichert),
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    );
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
          <Symbol name="formular" /> Als PDF exportieren …
        </button>
      ),
    });

  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.formulare.name}
        name={name}
        dirty={ungesichert}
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
      {((meldung && meldung.art !== 'ok') || (formularSichtbar && grund)) && (
        <>
          {meldung && meldung.art !== 'ok' && (
            // Fehler werden sofort angesagt (alert), Hinweise höflich (status) – je Meldung ein eigenes Element, denn ein
            // Rollenwechsel am selben Element wird nicht zuverlässig angesagt
            <div key={`${meldung.art}|${meldung.text}`} className={`meldung fo-meldung ${meldung.art === 'fehler' ? 'fehler' : 'info'}`} role={meldung.art === 'fehler' ? 'alert' : 'status'}>
              <span>{meldung.text}</span>
              <button className="icon" title="Meldung schließen" aria-label="Meldung schließen" onClick={() => setMeldung(null)}>
                <Symbol name="schliessen" />
              </button>
            </div>
          )}
          {formularSichtbar && grund && (
            <div className="meldung fo-meldung warnung" role="status">
              <span>
                {offen.sperre.art === 'fremd' && <ZustandMarke art={offen.sperre.bewertung.art} />} {grund}
              </span>
              {offen.sperre.art !== 'fremd' && antragGesperrt && (
                <span className="fo-meldung-knoepfe">
                  <button className="small" title="Status des Antrags ansehen oder zum Nachreichen ändern, Nachtrag anlegen" onClick={() => useFormulare.getState().setHaupt('antrag')}>
                    Antragsdaten
                  </button>
                </span>
              )}
              {offen.sperre.art === 'fremd' && (
                <span className="fo-meldung-knoepfe">
                  <button className="small" title="Sperrdatei erneut prüfen; ist sie weg, wird das Formular zum Bearbeiten geöffnet" onClick={() => void sperreNeuPruefen()}>
                    Erneut prüfen
                  </button>
                  {offen.sperre.bewertung.aufhebbar && (
                    <button className="small" onClick={() => setDialog('aufheben')}>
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
          <ProjektUebersicht onEinstellungen={() => einstellungenOeffnen('pfade', FORMULARPROJEKTE)} />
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
          <Leer desktop={!!ds} onEinstellungen={() => einstellungenOeffnen('pfade', FORMULARPROJEKTE)} />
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
