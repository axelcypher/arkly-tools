import { useEffect, useRef, useState } from 'react';
import { APP_NAMEN } from '@core/appNamen';
import { LogDialog } from '@core/ui/LogDialog';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { TitleBar } from '@core/ui/TitleBar';
import { dateiTeil, speichernTeil, type DateiMenueOptionen } from '@core/ui/dateiMenue';
import { zeigeHinweis } from '@core/ui/Hinweis';
import { useProjektApp } from '@core/ui/useProjektApp';
import { MenueKnopf, type MenuePunkt } from '@core/ui/Menue';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { einstellungenOeffnen } from '@core/ui/Einstellungen';
import { zuletztMerken } from '@core/platform/konfig';
import { eingabeAbschliessen } from '@core/platform/eingabe';
import { logger } from '@core/platform/log';
import { schliessenSchutz } from '@core/platform/schliessenSchutz';
import { Flaeche } from '@core/ui/Karte';
import { ProjektEinstieg } from '@core/ui/ProjektWahl';
import { Symbol } from '@core/ui/Symbol';
import { atlasSeiteAnmelden } from './components/AtlasEinstellungen';
import { AssistentView, ladeProjektordner } from './components/AssistentView';
import { ProjektBrowser } from './components/ProjektBrowser';
import { ProjektStart } from './components/ProjektStart';
import type { CsvAusgabe } from './components/PruefView';
import type { SammelZeile } from './sammel';
import { PruefView } from './components/PruefView';
import { StrukturView } from './components/StrukturView';
import { VorlagenView } from './components/VorlagenView';
import { KatasterEinstellungen } from './components/KatasterEinstellungen';
import { MailView } from './components/MailView';
import { ASSISTENT_NEU, vomRahmen } from '@core/platform/rahmen';
import type { Auftrag } from './components/AssistentView';
import type { GeladenerOrdner } from './projekt';
import { hatDateisystem, tauriDateisystem, waehleOrdner, waehleOrdnerImBrowser } from './dateisystem';
import { useOrdner } from './store';
import { ordnerAlsText } from './struktur';
import { ABGLEICH_ANGABEN, ASSISTENT_ANGABEN, MAIL_ANGABEN, ORDNERSTRUKTUR, satzUngespeichert } from './ungespeichert';

const log = logger('atlas');

type Ansicht = 'start' | 'neu' | 'browser' | 'abgleich' | 'pruefen' | 'mails' | 'struktur' | 'vorlagen' | 'kataster';

/**
 * Ansichten der App. Die Startseite ist die Projektübersicht; ein Klick öffnet das Projekt, und alles Weitere gilt
 * diesem **aktiven Projekt** (es steht in der Titelleiste): Projektbrowser, Abgleich, „Ordner prüfen“ und Mails – ohne
 * erneute Projektwahl. Der Assistent ist nur für neue Projekte da („Neues Projekt“). Die Einrichtung des Büros (Struktur,
 * Vorlagen, Katasterpläne) steht im Menü „Einrichtung“ (design.md, „Kopf- und Werkzeugleisten“).
 */
const ANSICHTEN: { id: Ansicht; label: string; title: string; einrichtung?: true; projekt?: true }[] = [
  { id: 'browser', label: 'Projektbrowser', title: 'Den Projektordner durchsehen – Doppelklick öffnet Dateien im passenden Programm', projekt: true },
  { id: 'abgleich', label: 'Abgleich', title: 'Fehlende Ordner und Vorlagen ergänzen, Stammdaten in der Projektdatei nachtragen – vorhandene Dateien bleiben unverändert', projekt: true },
  { id: 'pruefen', label: 'Ordner prüfen', title: 'Den Projektordner mit der Struktur vergleichen – es wird nichts verschoben', projekt: true },
  { id: 'mails', label: 'Mails', title: 'Mails (.msg) im Projektordner prüfen und nach dem Schema benennen: Projektcode von|an Name JJMMTT Thema', projekt: true },
  { id: 'struktur', label: 'Struktur', title: 'Ordnerbaum des Büros zum Klicken – mit Bausteinen für wiederkehrende Unterordner (z. B. Gewerke) – und Namensschemata', einrichtung: true },
  { id: 'vorlagen', label: 'Vorlagen', title: 'Vorlagenordner, Dateinamen und Presets: welche Vorlage wohin kommt und wie sie dort heißt', einrichtung: true },
  { id: 'kataster', label: 'Katasterpläne', title: 'QGIS-Vorlage, Katasterauszüge und DXF-Pläne einstellen – exportiert wird je Projekt über die Startseite', einrichtung: true },
];

export function App() {
  const struktur = useOrdner((s) => s.struktur);
  const vorlagenordner = useOrdner((s) => s.vorlagenordner);
  const konflikt = useOrdner((s) => s.konflikt);
  const strukturFehler = useOrdner((s) => s.strukturFehler);
  const konfliktLaeuft = useOrdner((s) => s.konfliktLaeuft);
  const allgemein = useOrdner((s) => s.allgemein);
  const entwurf = useOrdner((s) => s.stamm);
  const entwurfText = [entwurf.nummer, entwurf.kurzname].filter((x) => x.trim()).join(' ');
  const [ansicht, setAnsicht] = useState<Ansicht>('start');
  const desktop = hatDateisystem();
  /** das aktive Projekt – einmal gewählt, gilt es für Projektbrowser, Abgleich, Prüfen und Mails */
  const [projekt, setProjekt] = useState<GeladenerOrdner | null>(null);
  /** der Projektordner wird gerade gelesen (beim Öffnen bzw. neu) */
  const [liest, setLiest] = useState<string | null>(null);
  const [startFehler, setStartFehler] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  /** Assistent neu beginnen (key) */
  const [neustart, setNeustart] = useState(0);
  /** Abgleich neu beginnen (key) – etwa nach „Verwerfen“ oder beim Wechsel des Projekts */
  const [abgleichNr, setAbgleichNr] = useState(0);
  /** Bericht aus „Ordner prüfen“, der sich als CSV ausgeben lässt (für „Datei → Exportieren“) */
  const [csv, setCsv] = useState<CsvAusgabe | null>(null);
  /** „Alle Projekte prüfen“: die Übersicht bleibt, wenn man daraus ein Projekt öffnet */
  const [uebersicht, setUebersicht] = useState<SammelZeile[] | null>(null);
  // „Neues Projekt anlegen“ aus einer anderen App (Rahmen-App): Assistent für ein neues Projekt
  const [auftrag, setAuftrag] = useState<(Auftrag & { nr: number }) | null>(null);
  /** was im Assistenten bzw. im Abgleich noch nicht angelegt ist (melden die beiden) – vor einem Neustart fragen */
  const neuOffen = useRef<string | null>(null);
  const abgleichOffen = useRef<string | null>(null);
  /** in „Mails“ noch nicht Abgelegtes bzw. Umbenanntes – geht mit dem Projektwechsel verloren */
  const mailsOffen = useRef<string | null>(null);
  const [mailsOffenText, setMailsOffenText] = useState<string | null>(null);
  /** „Mails“ wurde für dieses Projekt schon geöffnet: danach bleibt die Ansicht eingehängt (vorher liest sie nichts) */
  const [mailsBei, setMailsBei] = useState<string | null>(null);
  /** dasselbe als Zustand – für die Meldung „ungespeicherte Änderungen“ an Titelleiste und Rahmen */
  const [neuOffenText, setNeuOffenText] = useState<string | null>(null);
  const [abgleichOffenText, setAbgleichOffenText] = useState<string | null>(null);
  /** `neustart` ohne offene Eingaben sofort, sonst erst nach Rückfrage (Verwerfen/Abbrechen) – `was`: Assistent bzw. Wechsel des Projekts (Abgleich, Mails) */
  const nachRueckfrage = (was: 'neu' | 'projekt', neustart: () => void) => {
    const mails = was === 'projekt' ? mailsOffen.current : null;
    const angaben = was === 'neu' ? neuOffen.current : abgleichOffen.current;
    if (!angaben && !mails) return neustart();
    const offen = [...(angaben ? [mails ? `im Abgleich ${angaben}` : angaben] : []), ...(mails ? [`unter „Mails“ ${mails}`] : [])].join('; ');
    // design.md: Titel als Frage, darunter eine kurze Aussage; Gefahr-Knopf, Erstfokus und Enter nicht auf ihm
    void bestaetigen(
      was === 'neu' ? 'Assistent neu beginnen?' : !mails ? 'Abgleich verwerfen?' : angaben ? 'Abgleich und Mails verwerfen?' : 'Mails verwerfen?',
      `Noch nicht übernommen: ${offen}.`,
      was === 'neu' ? 'Verwerfen und neu beginnen' : 'Verwerfen',
      true,
    ).then((ok) => ok && neustart());
  };

  /** Projekt öffnen (vollständiger Pfad) und zur Ansicht `ziel` – ein offener Abgleich des bisherigen fragt vorher */
  // Laufkennung des Einlesens: es gilt nur das zuletzt begonnene (Öffnen wie Neueinlesen) – sonst gewänne bei zwei
  // schnellen Klicks das zuletzt fertige statt des zuletzt gewählten Projekts
  const lesung = useRef(0);
  // war die Ansicht zuletzt der Projektbrowser? (beim Hineinwechseln liest er neu ein – nicht nach frischem Öffnen)
  const warBrowser = useRef(false);
  const projektOeffnen = (pfad: string, ziel: Ansicht = 'browser') => {
    const gleich = !!projekt && projekt.pfad.toLowerCase() === pfad.toLowerCase();
    if (gleich) {
      // ein noch laufendes Einlesen eines anderen Projekts gilt nicht mehr
      if (liest) {
        ++lesung.current;
        setLiest(null);
      }
      return setAnsicht(ziel);
    }
    nachRueckfrage('projekt', () => {
      setStartFehler(null);
      setLiest('Projektordner wird gelesen …');
      const nr = ++lesung.current;
      void ladeProjektordner(pfad).then(
        (o) => {
          if (nr !== lesung.current) return;
          // frisch gelesen: der Projektbrowser liest beim Hineinwechseln nicht gleich noch einmal
          if (ziel === 'browser') warBrowser.current = true;
          setProjekt(o);
          setAbgleichNr((n) => n + 1);
          setAnsicht(ziel);
          setLiest(null);
          log.info(`Projekt geöffnet: ${pfad}`);
          // „Zuletzt geöffnet“ – je Benutzer, gemeinsam für alle Apps
          void zuletztMerken(pfad, APP_NAMEN.ordner.name).catch(() => undefined);
        },
        (e) => {
          if (nr !== lesung.current) return;
          setLiest(null);
          setStartFehler(`Der Projektordner ließ sich nicht lesen: ${e instanceof Error ? e.message : String(e)}`);
          setAnsicht('start');
        },
      );
    });
  };
  /** Projektordner außerhalb der Stammordner wählen (im Browser: einlesen, nur lesend) */
  const andererOrdner = async (ziel: Ansicht = 'browser') => {
    if (desktop) {
      const p = await waehleOrdner('Projektordner wählen');
      if (p) projektOeffnen(p, ziel);
      return;
    }
    const o = await waehleOrdnerImBrowser();
    if (o)
      nachRueckfrage('projekt', () => {
        setProjekt({ pfad: '', name: o.name, eintraege: o.eintraege, lies: o.lies });
        setAbgleichNr((n) => n + 1);
        setAnsicht(ziel);
      });
  };
  /** das aktive Projekt frisch einlesen (Projektbrowser, nach dem Abgleich) – der Stand bleibt, bis das Lesen fertig ist */
  const projektNeuLesen = () => {
    const p = projekt;
    if (!p?.pfad) return;
    const nr = ++lesung.current;
    setLiest('Projektordner wird gelesen …');
    void ladeProjektordner(p.pfad).then(
      (o) => {
        if (nr !== lesung.current) return;
        setProjekt((alt) => (alt && alt.pfad === p.pfad ? o : alt));
        setLiest(null);
      },
      (e) => {
        if (nr !== lesung.current) return;
        setLiest(null);
        void meldung('Projektordner nicht lesbar', e instanceof Error ? e.message : String(e));
      },
    );
  };

  /**
   * Ungespeicherte Änderungen (Titelleiste: Punkt, Rückfrage beim Beenden und vor einem Update; Rahmen-App Arkly:
   * Rückfrage beim Schließen, Beenden, Herauslösen, Andocken und Update) – nur, was beim Beenden wirklich verloren ginge:
   * offene Eingaben im Assistenten (nicht der Entwurf eines neuen Projekts: der liegt im lokalen Speicher und übersteht
   * auch ein Beenden), der nicht übernommene Text der Ordnerliste (Struktur, Textansicht) und eigene Änderungen an der
   * Struktur, die wegen eines Konflikts mit einem anderen Rechner oder eines gescheiterten Schreibens (z. B. Laufwerk
   * nicht erreichbar) nicht gespeichert sind, dazu bereitgestellte Mails und von Hand geänderte Mailnamen. Alles Übrige
   * speichert ATLAS sofort (Einstellungen, Vorlagen, Kataster) oder es entsteht neu aus dem Projektordner (Prüfen).
   */
  const strukturEntwurf = useOrdner((s) => s.ordnerEntwurf !== null);
  const strukturKonflikt = useOrdner((s) => s.konflikt !== null);
  // das Schreiben der Struktur ist gescheitert (z. B. Netzlaufwerk weg): bis zum nächsten gelungenen Schreiben offen
  const schreibenGescheitert = useOrdner((s) => s.strukturNichtGeschrieben !== null);
  const strukturUngespeichert = strukturEntwurf || strukturKonflikt || schreibenGescheitert;
  const dirty = !!neuOffenText || !!abgleichOffenText || !!mailsOffenText || strukturUngespeichert;
  // Satz für die Rückfragen (Titelleiste, Rahmen): was ungespeichert ist, in Nutzersprache – „Das Projekt …“ träfe nicht zu
  const ungespeichert = satzUngespeichert([
    ...(strukturUngespeichert ? [ORDNERSTRUKTUR] : []),
    ...(neuOffenText ? [ASSISTENT_ANGABEN] : []),
    ...(abgleichOffenText ? [ABGLEICH_ANGABEN] : []),
    ...(mailsOffenText ? [MAIL_ANGABEN] : []),
  ]);

  /**
   * Speichern auf Anfrage (Rückfrage der Titelleiste bzw. des Rahmens, Knopf „Speichern“): gespeichert wird nur, was
   * ohne weitere Entscheidung geht – der Text der Ordnerliste wird übernommen wie mit „Übernehmen“ (vorher gesichert,
   * mit „Rückgängig“), wenn er gültig ist und vom aktuellen Stand ausgeht. Nicht still ausgeführt wird, was eine
   * eigene Entscheidung braucht: Im Assistenten hieße „Speichern“, den Projektordner anzulegen bzw. die Projektdatei
   * zu schreiben; ein Konflikt verlangt „Neu laden“ oder „Meine Fassung trotzdem speichern“; ein Text, der von einem
   * älteren Stand ausgeht, überschriebe ungesehen die neuere Struktur. Dann liefert es false („nicht gespeichert“):
   * Beenden, Herauslösen, Andocken bzw. Update unterbleiben, und eine Meldung in ATLAS sagt, was noch offen ist.
   */
  const speichernAufAnfrage = async (): Promise<boolean> => {
    eingabeAbschliessen();
    const offen: string[] = [];
    const s = useOrdner.getState();
    // im Konflikt bzw. bei unlesbarer Struktur nicht übernehmen: das hieße, die Entscheidung still vorwegzunehmen
    // (den Konflikt samt dem Text nennt die Meldung unten)
    if (s.ordnerEntwurf && !s.konflikt) {
      if (s.strukturFehler) offen.push('der Text der Ordnerliste – die Struktur ist nicht lesbar und deshalb gesperrt');
      else if (s.ordnerEntwurf.basis !== ordnerAlsText(s.struktur.ordner))
        offen.push('der Text der Ordnerliste – er geht von einem älteren Stand aus; bitte unter „Einrichtung → Struktur“ prüfen und übernehmen oder verwerfen');
      else {
        try {
          const grund = await s.ordnerEntwurfUebernehmen();
          if (grund) offen.push(`der Text der Ordnerliste: ${grund}`);
        } catch (e) {
          offen.push(`der Text der Ordnerliste (${e instanceof Error ? e.message : String(e)})`);
        }
      }
    }
    // ausstehendes Schreiben der Struktur jetzt, nicht erst nach der Wartezeit, und ein gescheitertes erneut – sonst
    // wäre „gespeichert“ nicht wahr
    await useOrdner.getState().strukturSchreiben();
    const n = useOrdner.getState();
    if (n.konflikt)
      offen.push(
        `Ihre Änderungen an der Struktur${n.ordnerEntwurf ? ' samt dem Text der Ordnerliste' : ''} – ein anderer Rechner hat sie inzwischen geändert; bitte „Neu laden“ oder „Meine Fassung trotzdem speichern“ wählen`,
      );
    else if (n.strukturNichtGeschrieben) offen.push(`Ihre Änderungen an der Struktur – das Schreiben ist erneut gescheitert (${n.strukturNichtGeschrieben})`);
    if (neuOffen.current) offen.push(`im Assistenten ${neuOffen.current} – „Speichern“ hieße, den Projektordner anzulegen; das geschieht nur im Assistenten selbst`);
    if (abgleichOffen.current)
      offen.push(`im Abgleich ${abgleichOffen.current} – „Speichern“ hieße, Ordner anzulegen und die Projektdatei zu schreiben; das geschieht nur im Abgleich selbst („Abgleichen“)`);
    if (mailsOffen.current) offen.push(`unter „Mails“ ${mailsOffen.current} – abgelegt bzw. umbenannt wird nur dort auf Klick`);
    if (!offen.length) return true;
    // nicht abwarten: die Rückfrage, die das Speichern angefordert hat, soll sofort „nicht gespeichert“ erfahren
    void meldung('Nicht alles gespeichert', `Noch offen: ${offen.join('; ')}. Bitte dort abschließen oder die Änderungen bewusst verwerfen („Nicht speichern“).`);
    return false;
  };

  /** Knopf „Speichern“ und Strg+S: gelungen sagt es ein Hinweis, sonst die Meldung, was noch offen ist */
  const speichernVonHand = async () => {
    if (await speichernAufAnfrage()) zeigeHinweis({ id: 'gespeichert', text: 'Gespeichert' });
  };

  useEffect(
    () =>
      vomRahmen(ASSISTENT_NEU, (n) => {
        nachRueckfrage('neu', () => {
          setAuftrag((a) => ({ von: n.von ?? null, ...(n.vonName ? { vonName: n.vonName } : {}), kannOeffnen: !!n.kannOeffnen, nr: (a?.nr ?? 0) + 1 }));
          setAnsicht('neu');
        });
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Seite „ATLAS“ im zentralen Einstellungsdialog
  useEffect(() => atlasSeiteAnmelden(), []);
  // gemeinsame Einstellungen aus dem Konfigurationsordner
  useEffect(() => {
    void useOrdner.getState().konfigLaden();
  }, []);

  // Struktur beim Wechsel in Struktur bzw. Vorlagen frisch lesen – ein anderer Rechner kann sie geändert haben
  useEffect(() => {
    if (ansicht === 'struktur' || ansicht === 'vorlagen') void useOrdner.getState().neuLesen();
  }, [ansicht]);

  // Vorlagenordner beim Start und bei jedem Wechsel der Ansicht frisch einlesen – Vorlagen ändern sich nebenher
  useEffect(() => {
    void useOrdner.getState().ladeVorlagen();
  }, [ansicht, vorlagenordner]);

  // zurück in den Projektbrowser: den Projektordner frisch lesen – ein Kollege oder eine andere App kann etwas abgelegt haben
  useEffect(() => {
    if (ansicht === 'browser' && !warBrowser.current && projekt) projektNeuLesen();
    warBrowser.current = ansicht === 'browser';
  }, [ansicht]); // eslint-disable-line react-hooks/exhaustive-deps

  const projektSchluessel = projekt ? `${projekt.pfad}-${projekt.name}` : null;
  // „Mails“ zum ersten Mal für dieses Projekt geöffnet: ab jetzt eingehängt, bis ein anderes Projekt gewählt ist
  if (ansicht === 'mails' && projektSchluessel && mailsBei !== projektSchluessel) setMailsBei(projektSchluessel);

  // Menü „Einrichtung“: die aktive Ansicht ist gewählt; „Struktur“ nennt die geladene Struktur des Büros
  const einrichtungAktiv = ANSICHTEN.find((a) => a.einrichtung && a.id === ansicht);
  const einrichtungPunkte = (): MenuePunkt[] =>
    ANSICHTEN.filter((a) => a.einrichtung).map((a) => ({
      text: a.label,
      gewaehlt: ansicht === a.id,
      titel: a.title,
      ...(a.id === 'struktur' && struktur.name ? { hinweis: struktur.name } : {}),
      aktion: () => setAnsicht(a.id),
    }));

  /** Entwurf verwerfen und ein neues Projekt mit leerem Formular beginnen (erst Rückfrage, wenn im Assistenten etwas offen ist) */
  const leerNeu = () =>
    nachRueckfrage('neu', () => {
      useOrdner.getState().neuesProjekt();
      setAuftrag(null);
      setNeustart((n) => n + 1);
      setAnsicht('neu');
    });

  // wie in den anderen Apps: das aktive Projekt; im Assistenten das neue
  const name = ansicht === 'neu' ? 'Neues Projekt' : (projekt?.name ?? '');
  const offen = useProjektApp({
    app: APP_NAMEN.ordner.name,
    name,
    geaendert: dirty,
    // beim Verlassen der Seite auch ein verzögertes Schreiben der Struktur anstoßen
    schutz: (istGeaendert) =>
      schliessenSchutz(() => {
        void useOrdner.getState().speichernJetzt();
        return istGeaendert();
      }),
    kuerzel: { neu: () => setAnsicht('neu'), oeffnen: () => setAnsicht('start'), speichern: () => void speichernVonHand() },
  });

  const datei = (): DateiMenueOptionen => ({
    neu: { titel: 'Assistent für ein neues Projekt: Stammdaten, Umfang, Vorlagen, Anlegen', aktion: () => setAnsicht('neu') },
    oeffnen: { titel: 'Zur Projektübersicht', aktion: () => setAnsicht('start') },
    zusatz: [
      { text: desktop ? 'Anderen Ordner öffnen …' : 'Projektordner einlesen …', symbol: 'ordner', titel: 'Einen Projektordner an beliebiger Stelle öffnen', aktion: () => void andererOrdner() },
    ],
    // eigenes Untermenü statt exportUntermenue: ATLAS gibt nur den Bericht aus „Ordner prüfen“ aus, als CSV
    exportieren: {
      text: 'Exportieren',
      symbol: 'export',
      unter: [{ text: 'CSV …', symbol: 'export', titel: csv?.titel, aktion: () => csv?.aktion() }],
      deaktiviert: !csv,
      hinweis: csv ? undefined : 'Erst Ordner prüfen',
    },
  });

  /** Knöpfe der Ansichten des aktiven Projekts – ohne Projekt gesperrt, mit Grund */
  const projektKnoepfe = ANSICHTEN.filter((a) => a.projekt).map((a) => (
    <button
      key={a.id}
      className={ansicht === a.id ? 'active' : ''}
      aria-pressed={ansicht === a.id}
      aria-disabled={!projekt || undefined}
      title={projekt ? a.title : `${a.label}: Erst Projekt öffnen`}
      onClick={() => projekt && setAnsicht(a.id)}
    >
      {a.label}
    </button>
  ));

  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.ordner.name}
        name={name}
        dirty={offen}
        ungespeichert={ungespeichert}
        onSpeichern={speichernAufAnfrage}
        onOpenLog={() => setLogOpen(true)}
        zeichenflaeche={false}
        // wie in den anderen Apps: „Projekte“ führt zur Startseite mit der gemeinsamen Projektübersicht
        onProjekte={() => setAnsicht('start')}
      />
      <Werkzeugleiste
        name="Ansichten"
        teile={[
          dateiTeil(datei),
          // gespeichert wird in den gemeinsamen Einstellungen, auch im Browser – nie als Download
          speichernTeil({ geaendert: offen, aktion: () => void speichernVonHand(), gegenstand: 'Ordnerstruktur', herunterladen: false }),
          {
            id: 'neu',
            inhalt: (
              <button
                className={ansicht === 'neu' ? 'active' : ''}
                aria-pressed={ansicht === 'neu'}
                title="Assistent für ein neues Projekt: Stammdaten, Umfang, Vorlagen, Anlegen"
                onClick={() => setAnsicht('neu')}
              >
                <Symbol name="plus" /> Neues Projekt
              </button>
            ),
          },
          { id: 'ansichten', gruppe: true, inhalt: projektKnoepfe },
          {
            id: 'einrichtung',
            rang: 1,
            inhalt: (
              <MenueKnopf
                className={einrichtungAktiv ? 'active' : undefined}
                punkte={einrichtungPunkte}
                name="Einrichtung"
                ariaLabel={einrichtungAktiv ? `Einrichtung: ${einrichtungAktiv.label}` : 'Einrichtung'}
                title={einrichtungAktiv ? `Einrichtung: ${einrichtungAktiv.label}` : 'Einrichtung des Büros: Struktur, Vorlagen, Katasterpläne, Einstellungen'}
              >
                {einrichtungAktiv ? `Einrichtung: ${einrichtungAktiv.label}` : 'Einrichtung'}
              </MenueKnopf>
            ),
            menue: { text: einrichtungAktiv ? `Einrichtung: ${einrichtungAktiv.label}` : 'Einrichtung', unter: einrichtungPunkte() },
          },
        ]}
      />
      {strukturFehler && ansicht !== 'struktur' && ansicht !== 'vorlagen' && (
        <div className="meldung warnung bericht po-konflikt" role="alert">
          Die Bürostruktur ist nicht lesbar – bis zur Klärung gilt die Standardstruktur von ATLAS; neue Projekte entstehen nach ihr.
          <button className="small" onClick={() => setAnsicht('struktur')}>
            Zur Struktur
          </button>
        </div>
      )}
      {konflikt && (
        <div className="meldung warnung bericht po-konflikt" role="alert">
          Die Struktur wurde inzwischen von einem anderen Rechner geändert – neu laden? Ihre Änderungen sind noch nicht gespeichert.
          <button className="small" disabled={konfliktLaeuft} onClick={() => void useOrdner.getState().konfliktLoesen('neu-laden')}>
            Neu laden
          </button>
          <button
            className="small"
            disabled={konfliktLaeuft}
            title="Ihre Fassung speichern – die des anderen Rechners kommt vorher in die Sicherungen (unter „Einrichtung → Struktur“)"
            onClick={() =>
              void useOrdner
                .getState()
                .konfliktLoesen('meine')
                .catch((e) => meldung('Nicht gespeichert', e instanceof Error ? e.message : String(e)))
            }
          >
            Meine Fassung trotzdem speichern
          </button>
          {/* solange gesichert und gespeichert wird: Knöpfe gesperrt, der Grund sichtbar */}
          {konfliktLaeuft && <span className="muted small-text">Speichert …</span>}
        </div>
      )}
      {/* jede Ansicht bringt ihre Fläche mit Karten mit; das <main> ist darin die Hauptkarte */}
      {/* Startseite, Assistent, Abgleich und (einmal geöffnet) Mails bleiben beim Wechsel der Ansicht eingehängt (nur ausgeblendet): Liste, Schritt und Eingaben bleiben erhalten */}
      <div className="po-assistent-huelle" data-ansicht="start" hidden={ansicht !== 'start'}>
        {desktop && allgemein.projekte.length > 0 ? (
          <Flaeche>
            <ProjektStart
              hinweis={startFehler || liest ? { text: startFehler ?? liest ?? '', fehler: !!startFehler } : undefined}
              fs={tauriDateisystem}
              sichtbar={ansicht === 'start'}
              entwurf={entwurfText}
              onNeu={() => setAnsicht('neu')}
              onLeerNeu={leerNeu}
              onOeffnen={(pfad) => projektOeffnen(pfad)}
              onAbgleich={(pfad) => projektOeffnen(pfad, 'abgleich')}
              onAndererOrdner={() => void andererOrdner()}
              onEinstellungen={() => einstellungenOeffnen('pfade', 'projekt.stammordner')}
              onPruefen={(pfad) => projektOeffnen(pfad, 'pruefen')}
              onKatasterEinstellungen={() => setAnsicht('kataster')}
              onMails={(pfad) => projektOeffnen(pfad, 'mails')}
            />
          </Flaeche>
        ) : (
          <StartKarten
            desktop={desktop}
            entwurf={entwurfText}
            liest={liest}
            fehler={startFehler}
            onNeu={() => setAnsicht('neu')}
            onLeerNeu={leerNeu}
            onWaehlen={() => void andererOrdner()}
            onEinstellungen={() => einstellungenOeffnen('pfade', 'projekt.stammordner')}
          />
        )}
      </div>
      <div className="po-assistent-huelle" data-ansicht="neu" hidden={ansicht !== 'neu'}>
        <AssistentView
          key={`neu-${neustart}-${auftrag?.nr ?? 0}`}
          sichtbar={ansicht === 'neu'}
          auftrag={auftrag}
          onProjektOeffnen={(pfad, abgleichen) => projektOeffnen(pfad, abgleichen ? 'abgleich' : 'browser')}
          onOffen={(was) => {
            neuOffen.current = was;
            setNeuOffenText(was);
          }}
        />
      </div>
      {projekt && (
        <div className="po-assistent-huelle" data-ansicht="abgleich" hidden={ansicht !== 'abgleich'}>
          <AssistentView
            key={`abgleich-${projekt.pfad}-${projekt.name}-${abgleichNr}`}
            sichtbar={ansicht === 'abgleich'}
            abgleich={projekt}
            onAbgeglichen={projektNeuLesen}
            onOffen={(was) => {
              abgleichOffen.current = was;
              setAbgleichOffenText(was);
            }}
          />
        </div>
      )}
      {ansicht === 'browser' && projekt && <ProjektBrowser projekt={projekt} liest={!!liest} onNeuLesen={projektNeuLesen} />}
      {ansicht === 'pruefen' && projekt && (
        <PruefView
          onCsv={setCsv}
          key={`${projekt.pfad}-${projekt.name}`}
          projekt={projekt}
          onMails={() => setAnsicht('mails')}
          onAbgleich={() => setAnsicht('abgleich')}
          onOeffnen={(pfad) => projektOeffnen(pfad, 'pruefen')}
          onGeaendert={projektNeuLesen}
          liest={!!liest}
          uebersicht={uebersicht}
          onUebersicht={setUebersicht}
        />
      )}
      {ansicht === 'vorlagen' && <VorlagenView />}
      {ansicht === 'kataster' && <KatasterEinstellungen />}
      {projekt && mailsBei === projektSchluessel && (
        <div className="po-assistent-huelle" data-ansicht="mails" hidden={ansicht !== 'mails'}>
          <MailView
            key={projektSchluessel}
            projekt={projekt}
            sichtbar={ansicht === 'mails'}
            onGeaendert={projektNeuLesen}
            onOffen={(was) => {
              mailsOffen.current = was;
              setMailsOffenText(was);
            }}
          />
        </div>
      )}
      {ansicht === 'struktur' && <StrukturView />}
      {logOpen && <LogDialog onClose={() => setLogOpen(false)} />}
    </div>
  );
}

/** Startseite ohne Stammordner (oder im Browser): der gemeinsame Einstieg – neues Projekt bzw. einen Projektordner öffnen */
function StartKarten({
  desktop,
  entwurf,
  liest,
  fehler,
  onNeu,
  onLeerNeu,
  onWaehlen,
  onEinstellungen,
}: {
  desktop: boolean;
  entwurf: string;
  liest: string | null;
  fehler: string | null;
  onNeu: () => void;
  onLeerNeu: () => void;
  onWaehlen: () => void;
  onEinstellungen: () => void;
}) {
  return (
    <Flaeche>
      <ProjektEinstieg
        app="ordner"
        als="main"
        text="Ein neues Projekt mit dem Assistenten anlegen oder einen vorhandenen Projektordner öffnen – durchsehen, abgleichen, prüfen und die Mails benennen."
        meldung={fehler ? { text: fehler, fehler: true } : liest ? { text: liest } : undefined}
        // mit Entwurf beginnt „Neues Projekt“ leer – fortgesetzt wird er mit „Weiter mit …“ darunter
        onNeu={entwurf ? onLeerNeu : onNeu}
        onProjekte={() => !liest && onWaehlen()}
        fussnote={
          desktop ? (
            <>
              Mit eingestelltem Stammordner stehen hier alle Projektordner zur Auswahl.{' '}
              <button className="link" onClick={onEinstellungen}>
                Stammordner einstellen …
              </button>
            </>
          ) : (
            'Im Browser wird der Projektordner nur gelesen; anlegen und öffnen kann die Desktop-App.'
          )
        }
      >
        {entwurf && (
          <p className="po-entwurf">
            Angefangen: <strong>{entwurf}</strong>{' '}
            <button className="small" onClick={onNeu}>
              Weiter mit {entwurf}
            </button>{' '}
            <span className="muted small-text">– „Neues Projekt“ verwirft den Entwurf und beginnt leer.</span>
          </p>
        )}
      </ProjektEinstieg>
    </Flaeche>
  );
}
