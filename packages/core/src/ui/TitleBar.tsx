import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { appNameSetzen } from './appName';
import { appKennungZu } from '../appNamen';
import { isTauri } from '../platform/files';
import { andocken, anRahmenMelden, rahmenApp, rahmenModus, schliessenVorbereiten, speichernAnfragenBeantworten, ungespeichertSatz, vorbereitenAnfragenBeantworten } from '../platform/rahmen';
import { getEntries, logger, logVersion, subscribe } from '../platform/log';
import { useTheme } from '../platform/theme';
import type { ThemeWahl } from '../platform/theme';
import { UpdateKnopf, updatePunkt } from './UpdateKnopf';
import type { RegelApp } from '../regeln/regelwerk';
import { Nachschlagewerk, useHilfe } from './Nachschlagewerk';
import { dialogVerhaltenEinrichten } from './dialoge';
import { aenderungenSpeichern, aenderungenVerwerfen, RueckfrageHost } from './Rueckfrage';
import { HinweisHost } from './Hinweis';
import { MenueHost, MenueKnopf } from './Menue';
import type { MenuePunkt } from './Menue';
import { Symbol } from './Symbol';
import { useBuero } from './DruckKopf';
import { SpeicherortAnzeige, SpeicherortHost, useKonfigOrt } from './Speicherort';
import { einstellungenOeffnen, EinstellungenHost } from './Einstellungen';
import { umzugBestaetigen } from './umzug';
import { schreibenAbwarten } from './vorbereiten';

const log = logger('fenster');

type AppWindow = import('@tauri-apps/api/window').Window;

/**
 * Eigene Titelleiste (die Windows-Titelleiste ist ausgeblendet, decorations: false):
 * Ziehen zum Verschieben, Doppelklick maximiert, rechts Version/Update, Schema, Protokoll und Fensterknöpfe.
 * Im Browser ohne Update- und Fensterknöpfe.
 */
export interface TitleBarProps {
  /** Name der Anwendung, z. B. „QUADRIO“ */
  app: string;
  /** Name des geöffneten Projekts */
  name: string;
  /** ungespeicherte Änderungen */
  dirty: boolean;
  /**
   * Satz für die Rückfragen bei ungespeicherten Änderungen (Rahmen-App, eigenes Schließen, Andocken) – genauer als der
   * allgemeine, z. B. „Das LV hat ungespeicherte Änderungen.“; ein kurzer Satz, höchstens UNGESPEICHERT_MAX Zeichen
   * (sonst gilt der allgemeine „Das Projekt hat ungespeicherte Änderungen.“)
   */
  ungespeichert?: string;
  onOpenLog: () => void;
  /** Nachschlagewerk der Berechnungsregeln dieser App anbieten */
  regeln?: RegelApp;
  /** Knopf „Projekte“: die gemeinsame Projektübersicht öffnen */
  onProjekte?: () => void;
  /** die App hat eine Zeichenfläche: Option „Zeichenfläche abdunkeln“ im Farbmenü anbieten (Standard ja) */
  zeichenflaeche?: boolean;
  /** Speichern vor dem Beenden („Änderungen speichern?“); liefert false, wenn nicht gespeichert wurde */
  onSpeichern?: () => Promise<boolean | void>;
}

export function TitleBar({ app, name, dirty, ungespeichert, onOpenLog, regeln, onProjekte, zeichenflaeche = true, onSpeichern }: TitleBarProps) {
  // in der Rahmen-App: als Tab ohne eigene Fensterknöpfe, herausgelöst mit „Andocken“; Updates macht der Rahmen
  const rahmen = rahmenModus();
  const desktop = isTauri() && rahmen !== 'tab';
  const ziehen = rahmen === 'tab' ? {} : { 'data-tauri-drag-region': true };

  // Name der App für Stellen, die allen Apps gehören (z. B. gespeichertes Protokoll)
  appNameSetzen(app);
  // App-Farbe aus dem Iconset (base.css, „App-Farbe“): Kachelfarbe der Titelleiste und ggf. Akzent
  useLayoutEffect(() => {
    const kennung = appKennungZu(app);
    if (!kennung || kennung === 'suite') return;
    document.documentElement.dataset.app = kennung;
    return () => {
      if (document.documentElement.dataset.app === kennung) delete document.documentElement.dataset.app;
    };
  }, [app]);
  // im Tab: Name und ungespeicherte Änderungen an den Rahmen melden (Tab-Beschriftung, Rückfrage beim Schließen) – ohne
  // onSpeichern bietet der Rahmen kein „Speichern“ an, nur Verwerfen
  useEffect(() => anRahmenMelden(app, name, dirty, ungespeichert, !!onSpeichern), [app, name, dirty, ungespeichert, !!onSpeichern]);
  // im Tab: „Speichern“ aus der Rückfrage des Rahmens beim Schließen
  const speichernRef = useRef(onSpeichern);
  speichernRef.current = onSpeichern;
  useEffect(() => speichernAnfragenBeantworten(onSpeichern ? () => speichernRef.current!() : undefined), [!!onSpeichern]); // eslint-disable-line react-hooks/exhaustive-deps
  // im Tab bzw. herausgelösten Fenster: ausstehendes Schreiben auf Anfrage des Rahmens abwarten (vorDemSchliessen)
  useEffect(() => vorbereitenAnfragenBeantworten(), []);
  const [win, setWin] = useState<AppWindow | null>(null);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    let off: (() => void) | undefined;
    let alive = true;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const w = getCurrentWindow();
      if (!alive) return;
      setWin(w);
      setMaximized(await w.isMaximized());
      off = await w.onResized(async () => setMaximized(await w.isMaximized()));
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [desktop]);

  // Büroname für Druck- und Excel-Köpfe einmal lesen
  useBuero();

  // Dialoge: aria-modal, Fokus hinein und zurück, Tab bleibt im Dialog (einmal je App)
  useEffect(() => dialogVerhaltenEinrichten(), []);

  // F1: Nachschlagewerk
  useEffect(() => {
    if (!regeln) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F1') return;
      e.preventDefault();
      useHilfe.getState().oeffnen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [regeln]);

  // Fehler seit dem letzten Öffnen des Protokolls
  const version = useSyncExternalStore(subscribe, logVersion);
  const [seen, setSeen] = useState(0);
  const errors = getEntries().filter((e) => e.level === 'error' && e.id > seen).length;
  void version;

  /** Ungespeicherte Änderungen vor dem Beenden bzw. Neustart klären: speichern, verwerfen oder abbrechen (false) */
  const aenderungenKlaeren = async (wann: string, verb: string): Promise<boolean> => {
    if (!dirty) return true;
    if (onSpeichern) return aenderungenSpeichern(name, onSpeichern, ungespeichertSatz(ungespeichert));
    return aenderungenVerwerfen(`${app}${name ? ` – ${name}` : ''}`, `Die Änderungen gehen ${wann} verloren.`, verb);
  };

  // Schließen mit Rückfrage – über × und ebenso über das System (Alt+F4, Taskleiste): `destroy` danach löst kein
  // weiteres Schließen-Ereignis aus; `schliesst` verhindert eine zweite Rückfrage, solange die erste offen ist
  const schliesst = useRef(false);
  const close = async () => {
    if (schliesst.current) return;
    schliesst.current = true;
    try {
      if (!(await aenderungenKlaeren('beim Beenden', 'beenden'))) return;
      // ausstehendes Schreiben (vorDemSchliessen) abwarten
      if (!(await schreibenAbwarten(app, () => schliessenVorbereiten(), 'schließen'))) return;
      log.info('Fenster wird geschlossen');
      await win?.destroy();
    } finally {
      schliesst.current = false;
    }
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!win) return;
    let aus: (() => void) | undefined;
    let lebt = true;
    void win
      .onCloseRequested((e) => {
        e.preventDefault();
        void closeRef.current();
      })
      .then((u) => (lebt ? (aus = u) : u()));
    return () => {
      lebt = false;
      aus?.();
    };
  }, [win]);

  // Andocken startet die App als Tab neu – bei ungespeicherten Änderungen vorher fragen (wie beim Herauslösen)
  const dockt = useRef(false);
  const andockenFragen = async () => {
    // ein zweiter Klick, während Rückfrage oder Warten offen sind, tut nichts
    if (dockt.current) return;
    dockt.current = true;
    try {
      if (dirty && !(await umzugBestaetigen(rahmenApp(), app, name, 'andocken', onSpeichern, ungespeichert))) return;
      if (!(await schreibenAbwarten(app, () => schliessenVorbereiten(), 'andocken'))) return;
      await andocken();
    } finally {
      dockt.current = false;
    }
  };

  const ort = useKonfigOrt();
  const protokollOeffnen = () => {
    setSeen(getEntries().at(-1)?.id ?? 0);
    onOpenLog();
  };
  const neueFehler = errors === 1 ? 'ein neuer Fehler' : `${errors} neue Fehler`;
  /** Name des Menüknopfs – mit neuen Fehlern im Protokoll */
  const menueName = errors > 0 ? `Darstellung und Hilfe – ${neueFehler} im Fehlerprotokoll` : 'Darstellung und Hilfe';
  /**
   * Menü der Titelleiste („Darstellung und Hilfe“): seltene Befehle, in allen Apps gleich (docs/design.md, „Titelleiste“).
   * „Einstellungen …“ steht in „Datei“, der Speicherort im Einstellungsdialog (Seite „Allgemein“).
   */
  const mehrPunkte = (): MenuePunkt[] => {
    // nur wo der UpdateKnopf steht (Desktop, eigenständig) und solange ein Update vorliegt
    const update = desktop && !rahmen ? updatePunkt() : null;
    return [
      ...(update ? [update, { trenner: true } as const] : []),
      farbschemaPunkt(zeichenflaeche),
      ...(rahmen === 'fenster' && isTauri()
        ? [{ text: 'Andocken', titel: 'Wieder als Tab in das Hauptfenster', aktion: () => void andockenFragen().catch((e) => log.error('Andocken fehlgeschlagen', e)) }]
        : []),
      { trenner: true },
      ...(regeln ? [{ text: 'Berechnungsregeln …', tasten: 'F1', titel: 'Berechnungsregeln nachschlagen – mit Quellen und Suche', aktion: () => useHilfe.getState().oeffnen() }] : []),
      { text: 'Fehlerprotokoll …', hinweis: errors > 0 ? (errors === 1 ? '1 neuer' : `${errors} neue`) : undefined, titel: 'Meldungen der App für die Fehlersuche', aktion: protokollOeffnen },
    ];
  };

  return (
    <>
      <header className={`titlebar${rahmen === 'tab' ? ' titlebar-im-rahmen' : ''}`} {...ziehen}>
        <img className="titlebar-icon" src="./favicon.svg" alt="" {...ziehen} />
        <span className="titlebar-app" {...ziehen}>
          {app}
        </span>
        {onProjekte && (
          <button className="titlebar-btn titlebar-projekte" title="Projektübersicht – Projekt aus den Projektordnern öffnen" onClick={onProjekte}>
            Projekte
          </button>
        )}
        <span className="titlebar-sep" {...ziehen}>
          ·
        </span>
        <span className="titlebar-project" {...ziehen} title={name}>
          {name}
          {dirty && (
            <span className="titlebar-dirty" title="Ungespeicherte Änderungen">
              <span aria-hidden="true"> ●</span>
              <span className="titlebar-unsichtbar"> – ungespeicherte Änderungen</span>
            </span>
          )}
        </span>
        <span className="titlebar-drag" {...ziehen} />
        {desktop && !rahmen && <UpdateKnopf app={app} dirty={dirty} vorInstallation={() => aenderungenKlaeren('beim Neustart', 'neu starten')} />}
        {/* sichtbar nur im Notbetrieb; öffnet den Einstellungsdialog auf „Allgemein“ (dort steht der Speicherort; im Tab warnt der Rahmen) */}
        {rahmen !== 'tab' && <SpeicherortAnzeige ort={ort} nurWarnung onOeffnen={() => einstellungenOeffnen('allgemein')} />}
        {regeln && <Nachschlagewerk app={regeln} />}
        {/* Menü der Titelleiste: neue Fehler zählt die Marke am Knopf, das Protokoll selbst steht im Menü */}
        <MenueKnopf className="titlebar-btn titlebar-menue" punkte={mehrPunkte} ariaLabel={menueName} title={menueName} name="Darstellung und Hilfe" pfeil={false}>
          <Symbol name="menue" />
          {errors > 0 && (
            <span className="titlebar-badge" aria-hidden>
              {errors}
            </span>
          )}
        </MenueKnopf>
        {desktop && win && (
          <div className="window-controls">
            <button className="wc-btn" title="Minimieren" aria-label="Minimieren" onClick={() => void win.minimize()}>
              <svg viewBox="0 0 10 10" aria-hidden>
                <path d="M0 5.5h10" />
              </svg>
            </button>
            <button className="wc-btn" title={maximized ? 'Wiederherstellen' : 'Maximieren'} aria-label={maximized ? 'Wiederherstellen' : 'Maximieren'} onClick={() => void win.toggleMaximize()}>
              {maximized ? (
                <svg viewBox="0 0 10 10" aria-hidden>
                  <path d="M2.5 0.5h7v7M0.5 2.5h7v7h-7z" />
                </svg>
              ) : (
                <svg viewBox="0 0 10 10" aria-hidden>
                  <path d="M0.5 0.5h9v9h-9z" />
                </svg>
              )}
            </button>
            <button className="wc-btn wc-close" title="Schließen" aria-label="Schließen" onClick={() => void close()}>
              <svg viewBox="0 0 10 10" aria-hidden>
                <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />
              </svg>
            </button>
          </div>
        )}
      </header>
      <SpeicherortHost />
      <EinstellungenHost />
      <HinweisHost />
      <RueckfrageHost />
      <MenueHost />
    </>
  );
}

/**
 * Untermenü „Farbschema“ (Menü „Darstellung und Hilfe“ der Titelleiste bzw. „Einstellungen und Hilfe“ der Rahmen-App): Einfachauswahl Auto/Hell/Dunkel,
 * mit Zeichenfläche dazu der Schalter „Zeichenfläche im dunklen Schema abdunkeln“. Liest den Stand beim Öffnen.
 */
export function farbschemaPunkte(zeichenflaeche = true): MenuePunkt[] {
  const { wahl, setWahl, canvasDunkel, setCanvasDunkel } = useTheme.getState();
  return [
    ...WAHL.map((w) => ({ text: w.label, gewaehlt: wahl === w.id, aktion: () => setWahl(w.id) })),
    ...(zeichenflaeche ? [{ trenner: true } as const, { text: 'Zeichenfläche im dunklen Schema abdunkeln', haken: canvasDunkel, aktion: () => setCanvasDunkel(!canvasDunkel) }] : []),
  ];
}

/** Punkt „Farbschema“ mit der aktuellen Wahl als Hinweis und dem Untermenü (`farbschemaPunkte`) – Titelleiste und Rahmen-App */
export function farbschemaPunkt(zeichenflaeche = true): Exclude<MenuePunkt, { trenner: true }> {
  const wahl = WAHL.find((w) => w.id === useTheme.getState().wahl);
  return { text: 'Farbschema', hinweis: wahl?.kurz, unter: farbschemaPunkte(zeichenflaeche) };
}

const WAHL: { id: ThemeWahl; label: string; kurz: string }[] = [
  { id: 'system', label: 'Auto (wie System)', kurz: 'Auto' },
  { id: 'hell', label: 'Hell', kurz: 'Hell' },
  { id: 'dunkel', label: 'Dunkel', kurz: 'Dunkel' },
];
