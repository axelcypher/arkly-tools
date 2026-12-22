import { useEffect, useMemo, useState } from 'react';
import { readProjectFile } from '../archive';
import { heuteIso } from '../datum';
import type { Project, ProjectMeta } from '../model';
import { createProject, leereMeta } from '../model';
import { allgemeinAendern, angeheftetLesen, anheftenUmschalten, gleicherPfad, zuletztMerken } from '../platform/konfig';
import { konfigBereichNeuLesen, useAllgemein } from '../platform/konfigHooks';
import { logger } from '../platform/log';
import { projektAnlegenMoeglich, projektAnlegenStarten } from '../platform/rahmen';
import type { ProjektordnerZugriff } from '../platform/projektordner';
import { hatOrdnerzugriff, ordnerName, ordnerWaehlen, ordnerZeigen, projektdateiAnlegen, projektdateiFinden, projektdateiKopf, tauriProjektordner, verbinde } from '../platform/projektordner';
import { projektdateiPfad } from '../projektdatei';
import { ausOrdnernameMit, useProjektordnerListe } from './projektListe';
import type { KontextEintrag, UebersichtProjekt } from './ProjektUebersicht';
import { ProjektUebersicht } from './ProjektUebersicht';
import { StammdatenDialog } from './Stammdaten';
import './projektwahl.css';
import { useEscSchliessen } from './Dialog';
import { Symbol } from './Symbol';
import { Flaeche, Karte } from './Karte';
import type { AppKennung } from '../appNamen';
import { APP_NAMEN, appKennungZu, appMitWas } from '../appNamen';

const log = logger('projektwahl');

/** Ergebnis der Projektwahl: das Projekt aus der Projektdatei des gewählten Projektordners */
export interface GewaehltesProjekt {
  project: Project;
  /** vollständiger Pfad der Projektdatei (.oap) – „Speichern“ schreibt dorthin */
  datei: string;
  /** vollständiger Pfad des Projektordners */
  ordner: string;
  /** die Projektdatei wurde eben erst angelegt (Stammdaten-Dialog) */
  neu: boolean;
}

const fehlerAus = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Projektwahl für Apps, die mit der Projektdatei arbeiten (QUADRIO, TERRIO, NUMIO …): die
 * gemeinsame Projektübersicht über das ganze Fenster unter der Titelleiste. Ein Klick öffnet die Projektdatei des
 * Projektordners. Hat der Ordner noch keine, ist das kein Fehler: Der Stammdaten-Dialog erfasst die Stammdaten,
 * und die Projektdatei wird am eingestellten Ort angelegt (gemeinsame Einstellung „Projektdatei in neuen
 * Projekten“). Die Stammordner kommen aus den gemeinsamen Einstellungen. Datei direkt öffnen bleibt möglich.
 */
export function ProjektWahl({
  app,
  offeneDatei,
  onGewaehlt,
  onSchliessen,
  onDateiOeffnen,
  onNeu,
  dateiHinweis,
  fs: fsVorgabe,
  nurOrdner = false,
}: {
  /** Name der App – für „Zuletzt geöffnet“ und das Manifest neuer Projektdateien */
  app: string;
  /** Projektdatei des geöffneten Projekts (vollständiger Pfad) – ihr Projektordner wird hervorgehoben */
  offeneDatei?: string | null;
  /** `false`: nicht übernommen (abgebrochen oder gescheitert) – gilt dann nicht als „Zuletzt geöffnet“ */
  onGewaehlt: (g: GewaehltesProjekt) => boolean | void | Promise<boolean | void>;
  /** zurück zum geöffneten Projekt */
  onSchliessen?: () => void;
  /** Projektdatei über den Dateidialog öffnen (wie bisher) */
  onDateiOeffnen?: () => void;
  /** neues, leeres Projekt beginnen */
  onNeu?: () => void;
  /** was „Datei öffnen …“ öffnet (Hinweis am Knopf), z. B. „Projektdatei (.oap) oder IFC-Modell“ */
  dateiHinweis?: string;
  /** Ordnerzugriff (Tests); Vorgabe: die gemeinsamen Befehle der Desktop-App */
  fs?: ProjektordnerZugriff;
  /**
   * nur den Projektordner wählen (z. B. RECTIO): Die Projektdatei muss es geben (sonst wird sie angelegt),
   * gelesen werden aber nur Name und Stammdaten – nicht Pläne und Modelle.
   */
  nurOrdner?: boolean;
}) {
  const fs = fsVorgabe ?? (hatOrdnerzugriff() ? tauriProjektordner : null);
  // folgt Änderungen aus dem Einstellungsdialog, anderen Tabs und von anderen Rechnern
  const einstellungen = useAllgemein();
  const allgemein = einstellungen.geladen ? einstellungen.wert : null;
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState<string | null>(null);
  useEscSchliessen(onSchliessen);
  const [dialog, setDialog] = useState<{ ordner: string; meta: ProjectMeta } | null>(null);
  const [angeheftet, setAngeheftet] = useState<string[]>([]);

  useEffect(() => {
    let aktuell = true;
    void angeheftetLesen().then(
      (a) => aktuell && setAngeheftet(a),
      (e) => log.warn('Angeheftete Projekte nicht lesbar', e),
    );
    return () => {
      aktuell = false;
    };
  }, []);

  // Nummer und Kurzname aus dem Ordnernamen – nach dem Schema der Struktur (gemeinsame Einstellung), wie im Projektordner
  const ausName = useMemo(() => ausOrdnernameMit(allgemein?.ordnerSchema), [allgemein?.ordnerSchema]);
  const liste = useProjektordnerListe(fs, allgemein?.projekte ?? [], ausName);
  const aktiv = useMemo(() => {
    if (!offeneDatei) return null;
    const d = offeneDatei.toLowerCase().replace(/\\/g, '/');
    return liste.ordner.find((o) => d.startsWith(`${o.pfad.toLowerCase().replace(/\\/g, '/')}/`))?.pfad ?? null;
  }, [offeneDatei, liste.ordner]);

  const geladen = async (ordner: string, pfad: string, neu: boolean) => {
    if (!fs) return;
    let project: Project;
    if (nurOrdner) {
      const kopf = await projektdateiKopf(fs, ordner, pfad);
      if (!kopf) throw new Error(`${pfad}: nicht gefunden`);
      project = { ...createProject(kopf.name), meta: kopf.meta };
    } else {
      const r = await fs.liesMitStand(ordner, pfad);
      if (!r) throw new Error(`${pfad}: nicht gefunden`);
      project = readProjectFile(r.daten);
    }
    // erst merken, wenn die App das Projekt übernommen hat – scheitert sie, gilt es nicht als geöffnet
    if ((await onGewaehlt({ project, datei: verbinde(ordner, pfad), ordner, neu })) === false) return;
    log.info(`Projekt geöffnet: ${verbinde(ordner, pfad)}`, { neu });
    void zuletztMerken(ordner, app).catch((e) => log.warn('„Zuletzt geöffnet“ nicht gespeichert', e));
  };

  const oeffnen = async (ordner: string) => {
    if (!fs) return;
    setFehler(null);
    setLaeuft('Projekt wird geöffnet …');
    try {
      const datei = await projektdateiFinden(fs, ordner);
      if (datei) await geladen(ordner, datei.pfad, false);
      else {
        // ohne Projektdatei: Stammdaten erfassen, Nummer und Kurzname aus dem Ordnernamen vorschlagen
        const n = ausName(ordnerName(ordner));
        setDialog({ ordner, meta: { ...leereMeta(), projektcode: n.nummer ?? '', ...(n.kurzname ? { kurzname: n.kurzname } : {}) } });
      }
    } catch (e) {
      setFehler(fehlerAus(e));
    } finally {
      setLaeuft(null);
    }
  };

  const anlegen = async (ordner: string, meta: ProjectMeta) => {
    if (!fs || !allgemein) return;
    const pfad = projektdateiPfad(allgemein.oapPfad, { nummer: meta.projektcode, kurzname: meta.kurzname, vorhaben: meta.vorhaben });
    const p = createProject(meta.vorhaben || meta.kurzname || meta.projektcode || ordnerName(ordner));
    p.meta = { ...meta, angelegt: heuteIso() };
    if (!(await projektdateiAnlegen(fs, ordner, pfad, p, app))) throw new Error(`Es gibt schon eine Datei ${pfad} – bitte das Projekt neu öffnen.`);
    log.info(`Projektdatei angelegt: ${verbinde(ordner, pfad)}`);
    setDialog(null);
    // der Dialog ist zu: ein Fehler beim Öffnen steht in der Übersicht
    try {
      await geladen(ordner, pfad, true);
    } catch (e) {
      setFehler(fehlerAus(e));
    }
  };

  /** Kontextmenü je Projekt: öffnen, Projektordner im Dateimanager öffnen, anheften bzw. lösen */
  const kontextMenue = (p: UebersichtProjekt): KontextEintrag[] => {
    const dran = angeheftet.some((a) => a.toLowerCase() === p.schluessel.toLowerCase());
    return [
      { label: 'Öffnen', symbol: 'ordnerOffen', aktion: () => void oeffnen(p.schluessel) },
      { label: 'Projektordner öffnen', symbol: 'ordnerOffen', aktion: () => void ordnerZeigen(p.schluessel).catch((e) => setFehler(fehlerAus(e))) },
      {
        label: dran ? 'Lösen' : 'Anheften',
        symbol: 'stern',
        titel: 'Angeheftete Projekte stehen vorne – in allen Apps',
        aktion: () => void anheftenUmschalten(p.schluessel).then(setAngeheftet, (e) => setFehler(`Nicht gespeichert: ${fehlerAus(e)}`)),
      },
    ];
  };

  const stammordnerWaehlen = async () => {
    try {
      const p = await ordnerWaehlen('Stammordner mit den Projektordnern wählen');
      // vom frisch gelesenen Stand aus: ein anderer Rechner kann inzwischen einen eingetragen haben
      if (p) await allgemeinAendern((a) => ({ projekte: a.projekte.some((x) => gleicherPfad(x, p)) ? a.projekte : [...a.projekte, p] }));
    } catch (e) {
      setFehler(`Stammordner nicht gespeichert: ${fehlerAus(e)}`);
    }
  };

  /** Reihenfolge ändern: nur, was es noch gibt; anderswo Ergänztes bleibt (hinten) */
  const stammordnerOrdnen = (neu: string[]) =>
    void allgemeinAendern((a) => ({
      projekte: [...neu.filter((x) => a.projekte.some((y) => gleicherPfad(x, y))), ...a.projekte.filter((x) => !neu.some((y) => gleicherPfad(x, y)))],
    })).catch((e) => setFehler(`Reihenfolge nicht gespeichert: ${fehlerAus(e)}`));

  if (!fs) {
    return (
      <div className="pw-ebene">
        <ProjektEinstieg
          app={app}
          text="Projektdatei öffnen oder ein neues Projekt beginnen."
          fussnote="Die Projektübersicht mit den Projektordnern und „zuletzt geöffnet“ gibt es in der Desktop-App."
          onAnlegen={projektAnlegenMoeglich() ? () => projektAnlegenStarten(false) : undefined}
          onDateiOeffnen={onDateiOeffnen}
          dateiHinweis={dateiHinweis}
          onNeu={onNeu}
          onSchliessen={onSchliessen}
        />
      </div>
    );
  }

  if (!allgemein) {
    return (
      <div className="pw-ebene">
        <Flaeche>
          <Karte className="pa" titel="Projekte">
            <p className={einstellungen.fehler ? 'warning' : 'busy'} role={einstellungen.fehler ? 'alert' : 'status'}>
              {einstellungen.fehler ? `Einstellungen nicht lesbar: ${einstellungen.fehler}` : 'Einstellungen werden gelesen …'}
            </p>
            {einstellungen.fehler && <button onClick={() => void konfigBereichNeuLesen('allgemein')}>Erneut lesen</button>}
          </Karte>
        </Flaeche>
      </div>
    );
  }

  // ohne Rahmen-App ist „Neues Projekt“ das leere Projekt; mit Rahmen-App legt der Hauptknopf über den Assistenten an
  const rahmenAnlegen = projektAnlegenMoeglich();
  return (
    <div className="pw-ebene">
      <Flaeche>
        <ProjektUebersicht
          titel="Projekte"
          gruppen={liste.gruppen}
          projekte={liste.projekte}
          zuletzt={liste.zuletzt}
          aktiv={aktiv}
          sucht={liste.sucht}
          fehler={liste.fehler}
          meldung={fehler || laeuft ? { text: fehler ?? laeuft ?? '', fehler: !!fehler } : undefined}
          onOeffnen={(p) => {
            if (p.schluessel === aktiv && onSchliessen) onSchliessen();
            else void oeffnen(p.schluessel);
          }}
          onZurueck={onSchliessen}
          onSchliessen={onSchliessen}
          onNeuLaden={liste.neuLaden}
          marken={liste.marken}
          angeheftet={angeheftet}
          kontextMenue={kontextMenue}
          // ein mit dem Assistenten von ATLAS angelegtes Projekt gleich öffnen
          onAngelegt={(ordner) => void oeffnen(ordner)}
          // Stammordner per Ziehen umsortieren – gilt für alle Apps (gemeinsame Einstellung); der erste nimmt neue Projekte auf
          onGruppenOrdnen={stammordnerOrdnen}
          neu={onNeu && !rahmenAnlegen ? { text: 'Neues Projekt', aktion: onNeu, titel: 'Neues, leeres Projekt – gespeichert wird später als Datei' } : undefined}
          weitere={onNeu && rahmenAnlegen ? [{ text: 'Leeres Projekt', titel: 'Neues, leeres Projekt ohne Projektordner – gespeichert wird später als Datei', aktion: onNeu }] : undefined}
          dateiOeffnen={onDateiOeffnen ? { aktion: onDateiOeffnen, titel: `${dateiHinweis ?? 'Projektdatei'} über den Dateidialog öffnen (Strg+O)` } : undefined}
          leer={
            <ProjektEinstieg
              app={app}
              meldung={fehler || laeuft ? { text: fehler ?? laeuft ?? '', fehler: !!fehler } : undefined}
              onAnlegen={rahmenAnlegen ? () => projektAnlegenStarten(true) : undefined}
              text="Noch kein Stammordner eingestellt – der Ordner, in dem die Projektordner liegen. Er gilt für alle Apps."
              onStammordner={() => void stammordnerWaehlen()}
              onDateiOeffnen={onDateiOeffnen}
              dateiHinweis={dateiHinweis}
              onNeu={onNeu}
              onSchliessen={onSchliessen}
            />
          }
        />
      </Flaeche>
      {dialog && (
        <StammdatenDialog
          titel="Projektdatei anlegen"
          text={`Im Projektordner „${ordnerName(dialog.ordner)}“ liegt noch keine Projektdatei. Mit diesen Stammdaten wird sie angelegt (${projektdateiPfad(allgemein?.oapPfad ?? '', { nummer: dialog.meta.projektcode || '…', kurzname: dialog.meta.kurzname, vorhaben: dialog.meta.vorhaben })}) und geöffnet.`}
          meta={dialog.meta}
          onSpeichern={(m) => anlegen(dialog.ordner, m)}
          onAbbrechen={() => setDialog(null)}
        />
      )}
    </div>
  );
}

/**
 * Einheitlicher Einstieg aller Apps ohne geöffnetes Projekt und Leerzustand der Projektübersicht: eine Karte mittig
 * auf der Fläche. Titel ist immer der Name der App, darunter wofür sie da ist (aus `APP_NAMEN`), dann ein Satz der App
 * (`text`). Die Knöpfe stehen in fester Reihenfolge wie im Kopf der Übersicht – „Schließen“ links, der Hauptknopf rechts
 * außen; Hauptknopf ist der erste vorhandene aus Stammordner wählen, Neues Projekt anlegen (Assistent), Projekt wählen,
 * Datei öffnen, Neues Projekt. App-eigene Ergänzungen nur in `children` (unter den Knöpfen) und `fussnote`.
 */
export function ProjektEinstieg({
  app,
  text,
  onAnlegen,
  onProjekte,
  onStammordner,
  stammordnerText = 'Stammordner wählen …',
  onDateiOeffnen,
  dateiHinweis,
  onNeu,
  onSchliessen,
  fussnote,
  als,
  meldung,
  children,
}: {
  /** die App (Kennung wie `grz` oder Name wie „TERRIO“) – liefert Titel und „wofür“ */
  app: string;
  text: React.ReactNode;
  /** Nebensache unter den Knöpfen (z. B. was es nur in der Desktop-App gibt) */
  fussnote?: React.ReactNode;
  /** neues Projekt mit dem Assistenten von ATLAS anlegen (in der Rahmen-App) */
  onAnlegen?: () => void;
  /** Projektübersicht öffnen (Desktop: Projektordner, zuletzt geöffnet) */
  onProjekte?: () => void;
  onStammordner?: () => void;
  /** Beschriftung des Knopfs für `onStammordner` (Vorgabe „Stammordner wählen …“) */
  stammordnerText?: string;
  onDateiOeffnen?: () => void;
  dateiHinweis?: string;
  /** neues, leeres Projekt (wirkt sofort) */
  onNeu?: () => void;
  onSchliessen?: () => void;
  /** `main`, wenn der Einstieg der Hauptbereich der App ist */
  als?: 'section' | 'main';
  /** Meldung über dem Text (z. B. „Projekt wird geöffnet …“ oder ein Fehler) */
  meldung?: { text: string; fehler?: boolean };
  /** unter den Knöpfen (z. B. eine Legende) */
  children?: React.ReactNode;
}) {
  const kennung = app in APP_NAMEN ? (app as AppKennung) : appKennungZu(app);
  const name = kennung ? APP_NAMEN[kennung].name : app;
  const was = kennung ? APP_NAMEN[kennung].was : undefined;
  // Reihenfolge von links nach rechts; der Hauptknopf (höchste Priorität) wandert nach rechts außen
  const knoepfe = [
    onSchliessen && {
      id: 'schliessen',
      el: (k: string) => (
        <button key="s" className={k} onClick={onSchliessen}>
          Schließen
        </button>
      ),
    },
    onNeu && {
      id: 'neu',
      el: (k: string) => (
        <button key="n" className={k} onClick={onNeu}>
          Neues Projekt
        </button>
      ),
    },
    onDateiOeffnen && {
      id: 'datei',
      el: (k: string) => (
        <button key="d" className={k} onClick={onDateiOeffnen} title={`${dateiHinweis ?? 'Projektdatei (.oap)'} über den Dateidialog öffnen (Strg+O)`}>
          Datei öffnen …
        </button>
      ),
    },
    onProjekte && {
      id: 'projekte',
      el: (k: string) => (
        <button key="p" className={k} onClick={onProjekte} title="Projektübersicht: Projektordner, zuletzt geöffnet">
          Projekt wählen …
        </button>
      ),
    },
    onStammordner && {
      id: 'stammordner',
      el: (k: string) => (
        <button key="o" className={k} onClick={onStammordner}>
          {stammordnerText}
        </button>
      ),
    },
    onAnlegen && {
      id: 'anlegen',
      el: (k: string) => (
        <button key="a" className={`${k} pa-anlegen`.trim()} onClick={onAnlegen} title={`Neues Projekt mit dem Assistenten von ${appMitWas('ordner')} anlegen`}>
          <Symbol name="plus" /> Neues Projekt anlegen …
        </button>
      ),
    },
  ].filter((k): k is { id: string; el: (k: string) => React.ReactElement } => !!k);
  const haupt = ['stammordner', 'anlegen', 'projekte', 'datei', 'neu'].find((id) => knoepfe.some((k) => k.id === id));
  const reihe = [...knoepfe.filter((k) => k.id !== haupt), ...knoepfe.filter((k) => k.id === haupt)];
  return (
    <div className="pw-einstieg-ort">
      <Karte className="pw-einstieg" titel={name} als={als}>
        {was && <p className="pw-einstieg-was">{was}</p>}
        {meldung && (
          <p className={meldung.fehler ? 'warning' : 'busy'} role={meldung.fehler ? 'alert' : 'status'}>
            {meldung.text}
          </p>
        )}
        <p>{text}</p>
        <div className="button-row pw-aktionen">{reihe.map((k) => k.el(k.id === haupt ? 'primary' : ''))}</div>
        {children}
        {fussnote && <p className="muted small-text pw-fussnote">{fussnote}</p>}
      </Karte>
    </div>
  );
}
