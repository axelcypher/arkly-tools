import { useCallback, useEffect, useState } from 'react';
import { dialogOffen, eingabeAbschliessen } from '@core/platform/eingabe';
import { isTauri } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { zwischenstandAbwarten } from '@core/platform/zwischenstand';
import { ZwischenstandHinweis } from '@core/ui/Bericht';
import { useProjektdateiAusAtlas } from '@core/ui/dateiAusAtlas';
import { gespeichertMelden } from '@core/ui/gespeichertMelden';
import { hinweisF6Eigen, hinweisFokussieren } from '@core/ui/Hinweis';
import { Flaeche } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { APP_NAMEN, appMitWas } from '@core/appNamen';
import { LogDialog } from '@core/ui/LogDialog';
import { ProjektEinstieg, ProjektWahl } from '@core/ui/ProjektWahl';
import { aenderungenSpeichern, fehlerText, meldung, oeffnenFehlgeschlagen } from '@core/ui/Rueckfrage';
import { TitleBar } from '@core/ui/TitleBar';
import { useProjektApp } from '@core/ui/useProjektApp';
import { dateiname } from '@core/platform/pfade';
import { benutzerBereitstellen } from './benutzer';
import { Angaben } from './components/Angaben';
import { AmpelMarke, AMPEL_ERKLAERUNG } from './components/Ampel';
import { Detail } from './components/Detail';
import type { FolgenRechner } from './components/Dialoge';
import { FaktBestaetigenDialog, FestlegenDialog, VorfragenNeinDialog } from './components/Dialoge';
import { Kopf } from './components/Kopf';
import { Protokoll } from './components/Protokoll';
import { VerbindungDialog } from './components/Verbindung';
import { ZusammenhaengeDialog } from './components/Zusammenhaenge';
import { Vorschriften } from './components/Vorschriften';
import { lageAbfragen } from './lage';
import type { SpeicherErgebnis } from './projekt';
import { ausProjektwahl, dateiOeffnen, neuesProjekt, speichernJetzt } from './projekt';
import { auswertungMit, herabstufungen, texteLaden, usePruefstand } from './pruefung';
import { abgelegtesPaket, paketNachladen } from './regelpaket';
import type { Zustand } from './store';
import { istGeaendert, useBaurecht } from './store';
import { verwerfenFrageAnmelden } from './zwischenstand';

const log = logger('baurecht');
const APP = APP_NAMEN.baurecht.name;

/** laufendes Speichern und der Stand, den es schreibt */
let laufend: { ergebnis: Promise<boolean>; quelle: unknown; pruefung: unknown; merkmale: unknown } | null = null;

/**
 * Speichern – ohne weitere Rückfrage: wer und wann festgelegt bzw. bestätigt hat, steht schon an jedem Eintrag (gilt
 * sofort, kein Entwurf). true = gespeichert. Ein zweites Strg+S bzw. ein Doppelklick während des Speicherns startet
 * keinen zweiten Lauf; wurde inzwischen weitergearbeitet, folgt danach einer mit dem neueren Stand. `unter` fragt immer
 * nach dem Ort („Speichern unter …“).
 */
export function speichern(unter = false): Promise<boolean> {
  // eine begonnene Eingabe gehört dazu
  eingabeAbschliessen();
  const s = useBaurecht.getState();
  if (laufend) {
    if (!unter && s.quelle === laufend.quelle && ((s.pruefung === laufend.pruefung && s.merkmale === laufend.merkmale) || !istGeaendert(s))) return laufend.ergebnis;
    return laufend.ergebnis.then(() => speichern(unter));
  }
  const ergebnis = speichernLauf(unter).finally(() => {
    laufend = null;
  });
  // der Lauf hat seinen Stand schon genommen (bis zum ersten Warten läuft er sofort)
  const { quelle, pruefung, merkmale } = useBaurecht.getState();
  laufend = { ergebnis, quelle, pruefung, merkmale };
  return ergebnis;
}

async function speichernLauf(unter: boolean): Promise<boolean> {
  if (!useBaurecht.getState().quelle) return false;
  // Modulwerte, die nicht mehr gelten, nicht wieder in die Datei schreiben (eine Auswertung nur, wenn es welche gibt)
  if (Object.values(useBaurecht.getState().pruefung.fakten).some((f) => f.herkunft === 'modul')) useBaurecht.getState().veralteteModulwerteEntfernen(auswertungMit(useBaurecht.getState().pruefung.fakten).fakten);
  const s = useBaurecht.getState();
  const warGeaendert = istGeaendert(s);
  let ergebnis: SpeicherErgebnis = 'abgebrochen';
  try {
    const konflikte: string[] = [];
    ergebnis = await speichernJetzt(konflikte, unter);
    const ok = ergebnis !== 'abgebrochen';
    if (ok && konflikte.length)
      await meldung('Gleichzeitig geändert', `Diese Einträge wurden inzwischen auch an anderer Stelle (andere App-Instanz) geändert; gespeichert ist Ihr Stand:\n\n${konflikte.join('\n')}\n\nBitte prüfen, ob das so stimmt.`);
    return ok;
  } catch (e) {
    log.error('Speichern fehlgeschlagen', { fehler: fehlerText(e) });
    await meldung('Speichern fehlgeschlagen', fehlerText(e), e);
    return false;
  } finally {
    // Rückmeldung (Hinweis bzw. im offenen Prüfprotokoll) – nicht am inzwischen geöffneten anderen Projekt
    // eine neue Datei ist auch ohne Änderungen mehr als „keine Änderungen“
    const q = useBaurecht.getState().quelle;
    const neueDatei = q?.art === 'ordner' && q !== s.quelle;
    if (ergebnis === 'gespeichert') useBaurecht.setState({ gespeichertMeldung: { am: Date.now(), text: warGeaendert || neueDatei ? 'Gespeichert' : 'Gespeichert – keine Änderungen' } });
  }
}

/**
 * Satz der Rückfragen bei ungespeicherten Änderungen (docs/design.md): ungespeichert ist nur der Teil von LEXIO im
 * Projekt – Antragsmerkmale, Angaben, Bestätigungen und Festlegungen –, nicht das ganze Projekt
 */
export const UNGESPEICHERT = 'Die Baurechtsprüfung hat ungespeicherte Änderungen.';

/**
 * Knopf, Menü und Strg+S: speichern und es wie in allen Apps melden. Nicht beim Speichern aus einer Rückfrage und nicht im
 * offenen Prüfprotokoll – das liegt über den Hinweisen und meldet es selbst
 */
async function speichernVonHand(unter = false): Promise<void> {
  const vorher = useBaurecht.getState().gespeichertMeldung;
  if (await speichern(unter)) {
    const m = useBaurecht.getState().gespeichertMeldung;
    // unverändert: inzwischen ist ein anderes Projekt offen – der Text des vorigen Speicherns träfe nicht zu
    if (m && m !== vorher) gespeichertMelden(m.text);
  }
}

/**
 * „Verwerfen“ am Hinweis zum wiederhergestellten Stand: zurück zum Stand der Datei. Ein laufendes Speichern erst abwarten –
 * gelingt es, ist nichts mehr zu verwerfen; verworfen wird nur, wenn noch derselbe wiederhergestellte Stand offen ist, für den
 * die Rückfrage galt.
 */
export async function wiederhergestelltVerwerfen({ quelle, antrag, wiederhergestellt }: Pick<Zustand, 'quelle' | 'antrag' | 'wiederhergestellt'>): Promise<void> {
  while (laufend) await laufend.ergebnis;
  const s = useBaurecht.getState();
  if (s.wiederhergestellt !== null && s.wiederhergestellt === wiederhergestellt && s.quelle === quelle && s.antrag === antrag) s.antragWaehlen(antrag);
}

/** so lange wartet `verwerfenOk` höchstens auf ein laufendes Speichern – ein hängendes Netzlaufwerk sperrte sonst „Neu“ */
const SPEICHERN_ABWARTEN_MS = 5_000;

/**
 * vor allem, was das offene Projekt bzw. den Antrag ersetzt: ungespeicherte Merkmale, Bestätigungen und Festlegungen
 * speichern, verwerfen oder abbrechen; true = weiter
 */
export async function verwerfenOk(): Promise<boolean> {
  for (;;) {
    // erst wenn der Zwischenstand der letzten Sitzung gelesen und ein laufendes Speichern fertig ist, stimmt „ungespeichert“
    await zwischenstandAbwarten();
    if (laufend) await Promise.race([laufend.ergebnis, new Promise((r) => setTimeout(r, SPEICHERN_ABWARTEN_MS))]);
    eingabeAbschliessen();
    const s = useBaurecht.getState();
    if (!istGeaendert(s)) return true;
    let gespeichert = false;
    if (!(await aenderungenSpeichern(s.project?.name ?? 'Kein Projekt', async () => (gespeichert = await speichern()), UNGESPEICHERT))) return false;
    // „Nicht speichern“ – oder gespeichert: was währenddessen dazukam, steht noch nicht in der Datei
    if (!gespeichert || !istGeaendert(useBaurecht.getState())) return true;
  }
}

verwerfenFrageAnmelden(verwerfenOk);

/**
 * Bereiche für F6 und die Sprungmarken: die Werkzeugleiste und jede Karte der Fläche eine Station; zuletzt der Stapel der
 * Hinweise nach einer Aktion (core, `ui/Hinweis.tsx`) – ohne Hinweis übersprungen, F6 im Hinweis springt zur ersten Station
 */
const BEREICHE: { sel: string; sprung?: string; fokus?: () => boolean }[] = [
  { sel: '.br-kopf' },
  { sel: '.br-angaben', sprung: 'Zu den Angaben' },
  { sel: '.br-ergebnis', sprung: 'Zum Ergebnis' },
  { sel: '.br-vorschriften-liste', sprung: 'Zu den Vorschriften' },
  { sel: '.br-detail', sprung: 'Zu den Einzelheiten' },
  { sel: '.hinweise', fokus: hinweisFokussieren },
];

/**
 * in einen Bereich springen: auf den Tabstopp der Liste bzw. das erste Bedienelement; ein Bereich ohne Bedienelement,
 * der selbst fokussierbar ist (Einzelheiten ohne Auswahl, tabindex -1), bekommt den Fokus selbst. true = gesprungen.
 */
function bereichFokussieren(sel: string): boolean {
  const b = document.querySelector<HTMLElement>(sel);
  if (!b) return false;
  const ziel = b.querySelector<HTMLElement>('[data-f6-ziel]') ?? b.querySelector<HTMLElement>('[data-roving][tabindex="0"]') ?? b.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex="0"]') ?? (b.hasAttribute('tabindex') ? b : null);
  if (!ziel) return false;
  ziel.focus();
  return document.activeElement === ziel;
}

/** F6 / Umschalt+F6: zum nächsten Bereich mit Fokusziel – Bereiche ohne Ziel werden übersprungen */
export function bereichWechseln(rueckwaerts: boolean) {
  const n = BEREICHE.length;
  const i = BEREICHE.findIndex((b) => document.querySelector(b.sel)?.contains(document.activeElement));
  for (let k = 1; k <= n; k++) {
    const j = i < 0 ? (rueckwaerts ? n - k : k - 1) : (i + (rueckwaerts ? n - k : k)) % n;
    const b = BEREICHE[j];
    if (b.fokus ? b.fokus() : bereichFokussieren(b.sel)) return;
  }
}

function Start({ onWahl, onDatei, onNeu }: { onWahl: () => void; onDatei: () => void; onNeu: () => void }) {
  return (
    <ProjektEinstieg
      app="baurecht"
      als="main"
      text="Rechtsprüfung vor dem Einreichen eines Antrags: alle Vorschriften, die für das Vorhaben eine Rolle spielen – je Paragraf als Ampel, mit Begründung und dem Text in der maßgeblichen Fassung."
      onProjekte={isTauri() ? onWahl : undefined}
      onDateiOeffnen={onDatei}
      onNeu={onNeu}
      dateiHinweis="Projektdatei (.oap)"
      fussnote={`Die Angaben kommen aus der Projektdatei (.oap) – Stammdaten, Antragsmerkmale aus ${appMitWas('formulare')}, Festsetzungen aus ${appMitWas('grz')}, Geschosse aus ${appMitWas('flaechenrechner')}.`}
    >
      <dl className="br-legende">
        {(['rot', 'gelb', 'gruen'] as const).map((a) => (
          <div key={a}>
            <dt>
              <AmpelMarke ampel={a} />
            </dt>
            <dd>{AMPEL_ERKLAERUNG[a]}</dd>
          </div>
        ))}
      </dl>
    </ProjektEinstieg>
  );
}

export function App() {
  const project = useBaurecht((s) => s.project);
  const quelle = useBaurecht((s) => s.quelle);
  const dirty = useBaurecht(istGeaendert);
  const wiederhergestellt = useBaurecht((s) => s.wiederhergestellt);
  const antrag = useBaurecht((s) => s.antrag);
  const [wahl, setWahl] = useState(() => isTauri());
  const [logOffen, setLogOffen] = useState(false);
  const [verbindung, setVerbindung] = useState(false);
  const [protokoll, setProtokoll] = useState(false);
  const [lageLaeuft, setLageLaeuft] = useState(false);
  const stand = usePruefstand();
  const name = project?.name ?? 'Kein Projekt';
  const datei = !quelle ? null : quelle.art === 'ordner' ? dateiname(quelle.datei) : quelle.name;

  const neu = async () => {
    if (!(await verwerfenOk())) return;
    neuesProjekt();
    setWahl(false);
  };
  const oeffnen = async () => {
    if ((await verwerfenOk()) && (await dateiOeffnen(verwerfenOk))) setWahl(false);
  };
  useProjektdateiAusAtlas(APP, async (g) => {
    if (!(await ausProjektwahl(g, verwerfenOk))) return false;
    setWahl(false);
    return true;
  });

  const geaendert = useProjektApp({
    app: APP,
    name: project?.name,
    geaendert: dirty,
    kuerzel: {
      neu: () => void neu(),
      oeffnen: () => void oeffnen(),
      speichern: quelle ? () => void speichernVonHand() : undefined,
      speichernUnter: quelle ? () => void speichernVonHand(isTauri()) : undefined,
      drucken: project ? () => setProtokoll(true) : undefined,
    },
  });

  // Zwischenstand wiederhergestellt: gleich das Projekt zeigen, nicht die Projektwahl des Starts
  useEffect(() => {
    if (wiederhergestellt) setWahl(false);
  }, [wiederhergestellt]);

  // Name für Festlegungen und Bestätigungen aus den gemeinsamen Einstellungen
  useEffect(() => void benutzerBereitstellen(), []);

  // Regelpaket: abgelegtes (falls neuer), dann nachladen
  useEffect(() => {
    void (async () => {
      const abgelegt = await abgelegtesPaket();
      if (abgelegt) useBaurecht.getState().paketSetzen(abgelegt, `Regelpaket ${abgelegt.version} (nachgeladen)`);
      const n = await paketNachladen(useBaurecht.getState().paket);
      if (n.paket) useBaurecht.getState().paketSetzen(n.paket, n.meldung);
      else useBaurecht.setState({ paketMeldung: n.meldung });
    })();
  }, []);

  // Texte der aktiven Normen zum Stichtag
  // je geöffneter Datei, nicht je Projektobjekt: Speichern liest das Projekt neu und holte sonst jedes Mal alle Texte
  const offen = !project ? null : quelle?.art === 'ordner' ? quelle.datei : (quelle?.name ?? '');
  const modulSchluessel = stand.module.map((m) => `${m.id}@${m.version}`).join(',');
  useEffect(() => {
    if (offen === null) return;
    void texteLaden(stand.module, stand.einreichung);
  }, [offen, modulSchluessel, stand.einreichung]); // eslint-disable-line react-hooks/exhaustive-deps

  // Titelleiste (Beenden, Rahmen-App): nur „gespeichert“, wenn nichts übrig bleibt, auch nichts, was währenddessen dazukam
  const speichernMitMeldung = useCallback(async () => (await speichern()) && !istGeaendert(useBaurecht.getState()), []);

  // F6 führt LEXIO selbst (eigener Kreis mit dem Hinweis-Stapel als letzter Station), nicht zusätzlich core
  useEffect(() => {
    hinweisF6Eigen();
    return () => hinweisF6Eigen(false);
  }, []);

  // F6 / Umschalt+F6 springt zwischen Kopf, Angaben, Ergebnis, Vorschriften, Einzelheiten und Hinweisen
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'F6' || dialogOffen()) return;
      e.preventDefault();
      bereichWechseln(e.shiftKey);
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);

  const antragWechseln = async (antrag: string) => {
    if (antrag === useBaurecht.getState().antrag) return;
    if (await verwerfenOk()) useBaurecht.getState().antragWaehlen(antrag);
  };

  const lage = async () => {
    setLageLaeuft(true);
    try {
      const r = await lageAbfragen();
      if (r.fehler.length) await meldung('Lage abgefragt – mit Hinweisen', `${r.meldung}\n\n${r.fehler.join('\n')}`);
      else await meldung('Lage abgefragt', r.meldung);
    } finally {
      setLageLaeuft(false);
    }
  };

  const faktDef = (id: string) => stand.auswertung.faktDefs[id];
  // Folgen einer Angabe: Vorschau im Dialog (mit der Angabe gegenüber jetzt)
  const folgen: FolgenRechner = (id, wert, weitere) => {
    const eigene = { ...useBaurecht.getState().pruefung.fakten, ...weitere };
    if (wert) eigene[id] = wert;
    else delete eigene[id];
    const mit = auswertungMit(eigene);
    return { herab: herabstufungen(stand.auswertung, mit), nachher: mit.fakten[id] };
  };

  return (
    <div className="app br-app">
      {/* Sprungmarken als erste Tabstopps (vor der Titelleiste); sichtbar, sobald sie den Fokus haben */}
      {project && (
        <nav className="br-sprung" aria-label="Sprungmarken (auch F6)">
          {BEREICHE.filter((b) => b.sprung).map((b) => (
            <button key={b.sel} type="button" onClick={() => bereichFokussieren(b.sel)}>
              {b.sprung}
            </button>
          ))}
        </nav>
      )}
      <TitleBar app={APP} name={name} dirty={geaendert} ungespeichert={UNGESPEICHERT} zeichenflaeche={false} onOpenLog={() => setLogOffen(true)} onProjekte={() => setWahl(true)} onSpeichern={quelle ? speichernMitMeldung : undefined} />
      {project ? (
        <>
          <h1 className="unsichtbar">
            {APP} – {name}
          </h1>
          <Kopf
            stand={stand}
            geaendert={geaendert}
            onNeu={() => void neu()}
            onOeffnen={() => void oeffnen()}
            onSpeichern={() => void speichernVonHand()}
            onSpeichernUnter={() => void speichernVonHand(true)}
            onRechtsstand={() => void texteLaden(stand.module, stand.einreichung, { aktualisieren: true })}
            onVerbindung={() => setVerbindung(true)}
            onLage={() => void lage()}
            onProtokoll={() => setProtokoll(true)}
            onAntrag={(a) => void antragWechseln(a)}
            lageLaeuft={lageLaeuft}
          />
          {wiederhergestellt !== null && (
            <ZwischenstandHinweis stand={wiederhergestellt} datei={datei} onSpeichern={() => void speichernVonHand()} onVerwerfen={() => void wiederhergestelltVerwerfen({ quelle, antrag, wiederhergestellt })} />
          )}
          {!isTauri() && (
            <div className="meldung warnung bericht" role="note">
              Web-Version: Die Gesetzestexte lassen sich hier nicht abrufen. Ohne Text kann die App nicht prüfen, ob sich ein Paragraf seit der Prüfung der Regel geändert hat – deshalb bleibt, was sonst entfiele, gelb. Die volle Prüfung bietet die Desktop-App.
            </div>
          )}
          {/* Fläche mit Karten (docs/design.md „Fläche und Karten“): links Angaben, in der Mitte Ergebnis über den
              Vorschriften, rechts die Einzelheiten – jede Karte scrollt für sich, jede ist eine Station für F6 */}
          <Flaeche>
            {/* schmale Fenster: die Seitenkarten starten schmaler, damit die Mitte Platz behält */}
            <BreitenLeiste schluessel="baurecht:leiste-angaben" vorgabe={typeof window !== 'undefined' && window.innerWidth < 1200 ? 260 : 330} min={240} max={520} titel="Breite der Angaben" mitteMin={420}>
              <Angaben stand={stand} />
            </BreitenLeiste>
            <Vorschriften stand={stand} />
            <BreitenLeiste schluessel="baurecht:leiste-einzelheiten" vorgabe={typeof window === 'undefined' || window.innerWidth >= 1400 ? 420 : window.innerWidth < 1200 ? 300 : 360} min={280} max={680} seite="rechts" titel="Breite der Einzelheiten" mitteMin={420}>
              <Detail stand={stand} />
            </BreitenLeiste>
          </Flaeche>
        </>
      ) : (
        <>
          <h1 className="unsichtbar">{APP}</h1>
          <Start onWahl={() => setWahl(true)} onDatei={() => void oeffnen()} onNeu={() => void neu()} />
        </>
      )}
      {wahl && (
        <ProjektWahl
          app={APP}
          offeneDatei={quelle?.art === 'ordner' ? quelle.datei : null}
          onGewaehlt={async (g) => {
            try {
              if (!(await ausProjektwahl(g, verwerfenOk))) return false;
              setWahl(false);
            } catch (e) {
              await oeffnenFehlgeschlagen(e, g.datei);
              return false;
            }
          }}
          onSchliessen={() => setWahl(false)}
          onDateiOeffnen={() => {
            setWahl(false);
            void oeffnen();
          }}
          onNeu={() => void neu()}
          dateiHinweis="Projektdatei (.oap)"
        />
      )}
      {protokoll && project && <Protokoll stand={stand} onClose={() => setProtokoll(false)} onSpeichern={() => speichern()} />}
      <FestlegenDialog fakten={stand.auswertung.fakten} widerspruchMerkmale={stand.widerspruchMerkmale} paragrafen={stand.auswertung.paragrafen} />
      <FaktBestaetigenDialog folgen={folgen} faktDef={faktDef} />
      <VorfragenNeinDialog folgen={folgen} />
      {verbindung && <VerbindungDialog onClose={() => setVerbindung(false)} />}
      {project && <ZusammenhaengeDialog stand={stand} />}
      {logOffen && <LogDialog onClose={() => setLogOffen(false)} />}
    </div>
  );
}
