import { createContext, Fragment, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { create } from 'zustand';
import { APP_NAMEN, type AppKennung } from '../appNamen';
import { allgemeinAendern, benutzerAendern, gleicherPfad, VORGABE_UMSATZSTEUER, type AllgemeineEinstellungen, type Benutzer } from '../platform/konfig';
import { konfigBereichNeuLesen, useAllgemein, useBenutzer } from '../platform/konfigHooks';
import { isTauri, openFileWithPath } from '../platform/files';
import { ordnerWaehlen } from '../platform/projektordner';
import { logger } from '../platform/log';
import { EINSTELLUNGEN_OEFFNEN, vomRahmen } from '../platform/rahmen';
import { ersetzen, globaleWerte, modernisieren, veraltetePlatzhalter, type Wert } from '../platzhalter';
import { sichererDateiname } from '../projektdatei';
import { bezugText, elternVon, kinderVon, vollerOrt, vorfahren } from '../einstellungen/baum';
import { PFAD_EINSTELLUNGEN } from '../einstellungen/eintraege';
import { wirksamAus } from '../einstellungen/gemeinsam';
import { bueroProfilUebernehmen } from '../einstellungen/bueroprofil';
import { lokaleUebernahmeEntscheiden, useLokaleAbweichungen } from '../einstellungen/lokaleUebernahme';
import { pfadEinstellung, pfadSpeichern, usePfadWerteStand, type PfadWerte } from '../einstellungen/pfade';
import { abweichungEntschieden, pfadeUebernehmen, type Abweichung } from '../einstellungen/uebernahme';
import { PFAD_THEMEN, gleicherWert, hatFehler, istAbsolut, pfadPruefen, type PfadEinstellung, type PfadWert } from '../einstellungen/verzeichnis';
import { Modal } from './Dialog';
import { dialogVerhaltenEinrichten } from './dialoge';
import './einstellungen.css';
import type { MenuePunkt } from './Menue';
import { NamensschemaEintrag, SCHEMA_APPS, schemaEntwurf } from './NamensschemaEinstellungen';
import { inFeldEinfuegen, PlatzhalterChips } from './Platzhalter';
import { aenderungenVerwerfen, fehlerText } from './Rueckfrage';
import { SpeicherortZeile, useKonfigOrt } from './Speicherort';
import { Symbol, type SymbolName } from './Symbol';

/**
 * Zentraler Einstellungsdialog aller Apps – in jeder App und in Arkly derselbe (docs/design.md, „Einstellungen“). Links
 * die Seiten als senkrechte Registerleiste, rechts der Inhalt. Geöffnet über `einstellungenOeffnen(seite?)` (Menü
 * „Datei → Einstellungen …“ der Apps, in Arkly „Einstellungen und Hilfe“, Strg+,).
 *
 * Änderungen gelten erst mit „Übernehmen“, für alle Seiten zugleich; Abbrechen, Esc und Klick daneben fragen bei
 * Änderungen nach. Im Notbetrieb (Netzlaufwerk nicht erreichbar) sind Felder und „Übernehmen“ gesperrt.
 *
 * Erweiterungspunkt: Apps hängen eigene Seiten mit `einstellungsSeiteAnmelden` an. Eine Seite mit eigenem Entwurf
 * liefert `entwurf` (geändert?, Fehler, übernehmen, verwerfen) und meldet Änderungen mit `einstellungenEntwurfMelden()`;
 * Felder sperrt sie, solange `useEinstellungenGesperrt()` einen Grund liefert.
 */

const log = logger('einstellungen');

/* ---------- Seiten und Erweiterungspunkt ---------- */

/** Entwurf einer Seite: Änderungen gelten erst mit „Übernehmen“ */
export interface SeitenEntwurf {
  geaendert: () => boolean;
  /** Fehler, der „Übernehmen“ sperrt (null = keiner) */
  fehler?: () => string | null;
  uebernehmen: () => Promise<void>;
  verwerfen: () => void;
}

export interface EinstellungsSeite {
  /** Kennung, z. B. „allgemein“, „pfade“ oder die Kennung einer App („formulare“) */
  id: string;
  titel: string;
  /** kurze Zeile unter dem Titel in der Navigation */
  text: string;
  symbol: SymbolName;
  /** App, zu der die Seite gehört (fehlt = alle Apps) */
  app?: AppKennung;
  /** Inhalt der Seite; `fokus` = Kennung eines Eintrags, der beim Öffnen gezeigt werden soll */
  inhalt: (o: { fokus?: string }) => ReactNode;
  entwurf?: SeitenEntwurf;
}

let angemeldet: EinstellungsSeite[] = [];
const seitenHoerer = new Set<() => void>();
const seitenAbo = (f: () => void) => {
  seitenHoerer.add(f);
  return () => void seitenHoerer.delete(f);
};
const seitenStand = () => angemeldet;

/**
 * Erweiterungspunkt: Seite einer App anhängen (z. B. beim Start der App). Gleiche Kennung ersetzt die alte. App-Seiten
 * stehen hinter den gemeinsamen, nach dem Namen der App sortiert. Liefert das Abmelden.
 */
export function einstellungsSeiteAnmelden(seite: EinstellungsSeite): () => void {
  angemeldet = [...angemeldet.filter((s) => s.id !== seite.id), seite];
  seitenHoerer.forEach((f) => f());
  return () => {
    angemeldet = angemeldet.filter((s) => s !== seite);
    seitenHoerer.forEach((f) => f());
  };
}

/** Seiten in fester Reihenfolge: Allgemein, Pfade und Benennung, dann die der Apps alphabetisch nach App-Namen */
export function seitenReihenfolge(eigene: EinstellungsSeite[]): EinstellungsSeite[] {
  const name = (s: EinstellungsSeite) => (s.app ? APP_NAMEN[s.app].name : s.titel);
  return [...GEMEINSAM, ...[...eigene].sort((a, b) => name(a).localeCompare(name(b), 'de') || a.titel.localeCompare(b.titel, 'de'))];
}

/* ---------- Öffnen ---------- */

interface EinstellungenState {
  offen: boolean;
  seite: string;
  fokus?: string;
  /** Startseite ohne Angabe (die Seite der öffnenden App, sonst „allgemein“) */
  start: string;
  /** Zähler der Entwürfe – jede Änderung rendert den Dialog neu (Knopf „Übernehmen“) */
  stand: number;
  oeffnen: (seite?: string, fokus?: string) => void;
  schliessen: () => void;
}

export const useEinstellungen = create<EinstellungenState>((set, get) => ({
  offen: false,
  seite: 'allgemein',
  start: 'allgemein',
  stand: 0,
  oeffnen: (seite, fokus) => set({ offen: true, seite: seite ?? (get().offen ? get().seite : get().start), fokus }),
  schliessen: () => set({ offen: false, fokus: undefined }),
}));

/** Einstellungen öffnen, optional auf einer Seite („allgemein“, „pfade“ oder die einer App) und bei einem Eintrag */
export function einstellungenOeffnen(seite?: string, fokus?: string): void {
  useEinstellungen.getState().oeffnen(seite, fokus);
}

/** Startseite ohne Angabe festlegen – die App mit eigener Seite nennt ihre Kennung */
export function einstellungenStartseite(seite: string): void {
  useEinstellungen.setState({ start: seite });
}

/** eine Seite hat ihren Entwurf geändert – der Dialog prüft „Übernehmen“ neu */
export function einstellungenEntwurfMelden(): void {
  useEinstellungen.setState((s) => ({ stand: s.stand + 1 }));
}

/** Tastenkürzel des Dialogs (Schreibweise der Menüs) */
export const EINSTELLUNGEN_TASTEN = 'Strg+,';

/** Menüpunkt „Einstellungen …“ – letzter Punkt von „Datei“ (hinter einem Trenner), in Arkly im Menü „Einstellungen und Hilfe“ */
export function einstellungenPunkt(seite?: string): Exclude<MenuePunkt, { trenner: true }> {
  return { text: 'Einstellungen …', symbol: 'zahnrad', tasten: EINSTELLUNGEN_TASTEN, titel: 'Einstellungen aller Apps: Allgemein, Pfade und Benennung', aktion: () => einstellungenOeffnen(seite) };
}

/** Verweis aus einem App-Dialog auf die zentrale Seite – ersetzt dort die Felder zu Pfaden und Benennung */
export function PfadeVerweis({ fokus, seite = 'pfade', text = 'Pfade und Benennung …', erklaerung }: { fokus?: string; seite?: string; text?: string; erklaerung?: ReactNode }) {
  return (
    <div className="einst-verweis">
      {erklaerung && <p className="muted small-text">{erklaerung}</p>}
      <button type="button" onClick={() => einstellungenOeffnen(seite, fokus)} title="Zentrale Einstellungen aller Apps öffnen">
        <Symbol name="zahnrad" /> {text}
      </button>
    </div>
  );
}

/**
 * Dialog, solange geöffnet – steckt in der Titelleiste jeder App und im Rahmen. Hört auf Strg+, (einmal je Fenster
 * wirksam, auch wenn mehrere Hosts eingehängt sind).
 */
export function EinstellungenHost() {
  const offen = useEinstellungen((s) => s.offen);
  useEffect(() => tastenAnmelden(), []);
  // im Tab von Arkly: der Rahmen bittet um den Dialog (sein „Einstellungen …“ bzw. Strg+, bei aktivem Tab); ohne BEREIT,
  // der Rahmen schickt diese Nachricht ohne Warteschlange (`vomRahmen`)
  useEffect(() => vomRahmen(EINSTELLUNGEN_OEFFNEN, () => einstellungenOeffnen(), { bereit: false }), []);
  // Erstfokus, Fokusfalle und Rückkehr des Fokus (auch im Rahmen Arkly, der keine Titelleiste der Apps hat)
  useEffect(() => dialogVerhaltenEinrichten(), []);
  return offen ? <EinstellungenDialog /> : null;
}

let tastenZaehler = 0;
function tastenAnmelden(): () => void {
  if (tastenZaehler++ === 0) window.addEventListener('keydown', tastenkuerzel);
  return () => {
    if (--tastenZaehler === 0) window.removeEventListener('keydown', tastenkuerzel);
  };
}
function tastenkuerzel(e: globalThis.KeyboardEvent) {
  // `defaultPrevented`: der Rahmen Arkly hat das Kürzel schon an den aktiven App-Tab weitergegeben
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === ',' && !e.defaultPrevented && !useEinstellungen.getState().offen) {
    e.preventDefault();
    einstellungenOeffnen();
  }
}

/* ---------- Sperre im Notbetrieb ---------- */

const Gesperrt = createContext<string | null>(null);
/** Grund, warum Felder gesperrt sind (Notbetrieb), sonst null – für Seiten der Apps */
export const useEinstellungenGesperrt = (): string | null => useContext(Gesperrt);

const NOTBETRIEB = 'Das Netzlaufwerk mit den Einstellungen ist nicht erreichbar – die Einstellungen sind nur lesbar.';
const ORT_UNLESBAR = 'Der Speicherort der Einstellungen ist nicht lesbar – er lässt sich unter „Allgemein“ neu festlegen.';

/* ---------- Dialog ---------- */

export function EinstellungenDialog() {
  const { seite, fokus, oeffnen, schliessen } = useEinstellungen();
  useEinstellungen((s) => s.stand);
  const eigene = useSyncExternalStore(seitenAbo, seitenStand);
  const seiten = useMemo(() => seitenReihenfolge(eigene), [eigene]);
  const aktiv = seiten.find((s) => s.id === seite) ?? seiten[0];
  const basis = useId();
  const kopfId = `${basis}-kopf`;
  const navRef = useRef<HTMLDivElement>(null);
  const ort = useKonfigOrt();
  const gesperrt = ort === 'fehler' ? ORT_UNLESBAR : ort?.notbetrieb ? NOTBETRIEB : null;
  const abweichungen = useLokaleAbweichungen().length;
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  // Entwürfe beginnen bei jedem Öffnen frisch
  useEffect(() => {
    for (const s of seiten) s.entwurf?.verwerfen();
    // alte Angaben (dieser Rechner, FABRIO) übernehmen; Abweichungen zeigt „Allgemein“
    void bueroProfilUebernehmen();
  }, []);

  const geaendert = seiten.some((s) => s.entwurf?.geaendert());
  const sperrgrund = gesperrt ?? seiten.map((s) => s.entwurf?.fehler?.()).find(Boolean) ?? null;

  const schliessenFragen = async () => {
    if (laeuft) return;
    if (geaendert && !(await aenderungenVerwerfen('Einstellungen', 'Die Änderungen an den Einstellungen gehen verloren.', 'schließen'))) return;
    for (const s of seiten) s.entwurf?.verwerfen();
    schliessen();
  };

  const uebernehmen = async () => {
    if (sperrgrund || laeuft) return;
    setLaeuft(true);
    setFehler(null);
    try {
      for (const s of seiten) if (s.entwurf?.geaendert()) await s.entwurf.uebernehmen();
      schliessen();
    } catch (e) {
      log.error('Einstellungen nicht übernommen', e);
      setFehler(fehlerText(e));
    } finally {
      setLaeuft(false);
    }
  };

  /** zum ersten fehlerhaften Feld auf der Seite, deren Entwurf den Fehler hat */
  const zumFehler = () => {
    const s = seiten.find((x) => x.entwurf?.fehler?.());
    if (s) oeffnen(s.id);
    requestAnimationFrame(() => {
      const feld = document.querySelector<HTMLElement>('.einst-inhalt [aria-invalid="true"], .einst-inhalt .einst-kuerzel-neu input');
      feld?.scrollIntoView?.({ block: 'center' });
      feld?.focus();
    });
  };

  /** senkrechte Registerleiste: ↑/↓, Pos1/Ende wechseln sofort (docs/design.md, „Umschalter“) */
  const tasten = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = seiten.findIndex((s) => s.id === aktiv.id);
    const ziel = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? seiten.length - 1 : null;
    if (ziel === null) return;
    e.preventDefault();
    const s = seiten[(ziel + seiten.length) % seiten.length];
    oeffnen(s.id);
    requestAnimationFrame(() => navRef.current?.querySelector<HTMLButtonElement>(`[data-seite="${s.id}"]`)?.focus());
  };

  return (
    <Modal titel="Einstellungen" className="einst" tabelle onClose={() => void schliessenFragen()}>
      <form
        className="einst-form"
        onSubmit={(e) => {
          e.preventDefault();
          void uebernehmen();
        }}
      >
        <div className="einst-rumpf">
          <nav className="einst-nav" aria-labelledby={kopfId}>
            <h3 className="einst-nav-kopf" id={kopfId}>
              Einstellungen
            </h3>
            <div ref={navRef} className="einst-nav-liste" role="tablist" aria-orientation="vertical" aria-label="Seiten" onKeyDown={tasten}>
              {seiten.map((s) => {
                const gewaehlt = s.id === aktiv.id;
                const mitAenderung = !!s.entwurf?.geaendert();
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    id={`${basis}-tab-${s.id}`}
                    data-seite={s.id}
                    aria-selected={gewaehlt}
                    aria-controls={`${basis}-seite`}
                    tabIndex={gewaehlt ? 0 : -1}
                    // im Notbetrieb sind die Felder gesperrt: der Fokus beginnt auf der gewählten Seite
                    data-startfokus={gewaehlt && gesperrt ? '' : undefined}
                    className="einst-nav-eintrag"
                    onClick={() => oeffnen(s.id)}
                  >
                    <Symbol name={s.symbol} />
                    <span>
                      <span className="einst-nav-titel">
                        {s.titel}
                        {mitAenderung && (
                          <span className="einst-geaendert" title="Geändert – gilt mit „Übernehmen“">
                            <span aria-hidden> ●</span>
                            <span className="unsichtbar"> – geändert</span>
                          </span>
                        )}
                      </span>
                      {/* die App nennen, wenn die Seite nicht schon so heißt (Seite „PERMIO“ der App PERMIO) */}
                      <span className="einst-nav-text">
                        {s.id === 'allgemein' && abweichungen
                          ? `${abweichungen === 1 ? 'Eine Angabe' : `${abweichungen} Angaben`} zu klären`
                          : s.app && s.titel !== APP_NAMEN[s.app].name
                            ? `${APP_NAMEN[s.app].name} · ${s.text}`
                            : s.text}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
          <section className="einst-inhalt" role="tabpanel" id={`${basis}-seite`} aria-labelledby={`${basis}-tab-${aktiv.id}`} key={aktiv.id}>
            {gesperrt && (
              <p className="meldung warnung" role="status">
                {gesperrt}
                {ort !== 'fehler' && ' Ändern geht wieder, sobald es erreichbar ist.'}
              </p>
            )}
            <Gesperrt.Provider value={gesperrt}>{aktiv.inhalt({ fokus })}</Gesperrt.Provider>
          </section>
        </div>
        {fehler && (
          <p className="meldung fehler einst-fehler" role="alert">
            Nicht übernommen: {fehler}
          </p>
        )}
        <div className="dialog-buttons">
          {/* warum „Übernehmen“ gesperrt ist – sichtbar, mit Sprung zum Feld (im Notbetrieb steht es oben) */}
          {sperrgrund && !gesperrt && (
            <p className="einst-sperrgrund small-text" role="status">
              {sperrgrund}{' '}
              <button type="button" className="small" onClick={zumFehler}>
                Zum Feld
              </button>
            </p>
          )}
          <span className="tb-spacer" />
          <button type="button" onClick={() => void schliessenFragen()} disabled={laeuft}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!!sperrgrund || laeuft} title={sperrgrund ?? (geaendert ? 'Änderungen aller Seiten übernehmen' : 'Keine Änderungen')}>
            Übernehmen
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Seite „Allgemein“: Speicherort, Büro, Person, Vorgaben ---------- */

/** Felder der Seite als Text; nur geänderte werden geschrieben */
interface AllgemeinFelder {
  buero: string;
  mitarbeiter: string;
  anschrift: string;
  logo: string;
  briefbogen: string;
  fusszeile: string;
  umsatzsteuer: string;
  kuerzel: string;
  name: string;
}
const allgemeinStore = create<{ gespeichert: AllgemeinFelder | null; entwurf: Partial<AllgemeinFelder>; entscheidungen: Record<string, 'alt' | 'gemeinsam'> }>(() => ({
  gespeichert: null,
  entwurf: {},
  entscheidungen: {},
}));
const mitarbeiterAus = (t: string) => [
  ...new Set(
    t
      .split(/[,;\n]/)
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
/** Fußzeile: Spalten sind mit Tab getrennt, im Feld steht dafür „||“ (wie bisher in FABRIO) */
const fussAlsText = (t: string) => t.replace(/\t/g, ' || ');
const fussAusText = (t: string) => t.replace(/[^\S\n]*\|\|[^\S\n]*/g, '\t').trim();
const prozentText = (n: number | undefined) => (n === undefined ? '' : String(n).replace('.', ','));
/** Prozentsatz aus dem Feld; leer = Vorgabe (`undefined`), `null` = ungültig */
function prozentAus(t: string): number | undefined | null {
  const x = t.trim().replace(/\s*%$/, '');
  if (!x) return undefined;
  const n = /^\d{1,3}([.,]\d{1,2})?$/.test(x) ? Number(x.replace(',', '.')) : NaN;
  return n >= 0 && n <= 100 ? n : null;
}

const felderAus = (a: AllgemeineEinstellungen, b: Benutzer): AllgemeinFelder => ({
  buero: a.buero ?? '',
  mitarbeiter: (a.mitarbeiter ?? []).join(', '),
  anschrift: a.bueroProfil?.anschrift ?? '',
  logo: a.bueroProfil?.logo ?? '',
  briefbogen: a.bueroProfil?.briefbogen ?? '',
  fusszeile: fussAlsText(a.bueroProfil?.fusszeile ?? ''),
  umsatzsteuer: prozentText(a.umsatzsteuer),
  kuerzel: b.kuerzel,
  name: b.name,
});
/** Schreibweise zum Vergleichen: „TP; AK“ und „TP, AK“ sind dasselbe */
const normiert = (k: keyof AllgemeinFelder, t: string): string => {
  if (k === 'mitarbeiter') return mitarbeiterAus(t).join(', ');
  if (k === 'fusszeile') return fussAusText(t);
  if (k === 'umsatzsteuer') return prozentAus(t) === null ? t : prozentText(prozentAus(t) ?? undefined);
  return t.trim();
};
const allgemeinGeaendert = (): (keyof AllgemeinFelder)[] => {
  const { gespeichert, entwurf } = allgemeinStore.getState();
  if (!gespeichert) return [];
  return (Object.keys(entwurf) as (keyof AllgemeinFelder)[]).filter((k) => normiert(k, entwurf[k] ?? '') !== normiert(k, gespeichert[k]));
};
const PROFIL = ['anschrift', 'logo', 'briefbogen', 'fusszeile'] as const;
const UST_FEHLER = 'Prozentsatz von 0 bis 100 angeben, z. B. 19 oder 7,5.';

const allgemeinEntwurf: SeitenEntwurf = {
  geaendert: () => allgemeinGeaendert().length > 0 || Object.keys(allgemeinStore.getState().entscheidungen).length > 0,
  fehler: () => (prozentAus(allgemeinStore.getState().entwurf.umsatzsteuer ?? '') === null ? `Umsatzsteuer: ${UST_FEHLER}` : null),
  uebernehmen: async () => {
    const { entwurf, entscheidungen } = allgemeinStore.getState();
    const neu = Object.fromEntries(allgemeinGeaendert().map((k) => [k, normiert(k, entwurf[k] ?? '')])) as Partial<AllgemeinFelder>;
    // erst die Entscheidungen über alte Werte – was hier eingetragen wurde, geht vor
    for (const [id, wahl] of Object.entries(entscheidungen)) await lokaleUebernahmeEntscheiden(id, wahl);
    const patch: Partial<AllgemeineEinstellungen> = {};
    if (neu.buero !== undefined) patch.buero = neu.buero;
    if (neu.mitarbeiter !== undefined) patch.mitarbeiter = mitarbeiterAus(neu.mitarbeiter);
    if (neu.umsatzsteuer !== undefined) patch.umsatzsteuer = prozentAus(neu.umsatzsteuer) ?? undefined;
    const profil = PROFIL.filter((k) => neu[k] !== undefined);
    if (profil.length) patch.bueroProfil = Object.fromEntries(profil.map((k) => [k, neu[k]]));
    if (Object.keys(patch).length) await allgemeinAendern(patch);
    if (neu.kuerzel !== undefined || neu.name !== undefined) await benutzerAendern({ ...(neu.kuerzel !== undefined && { kuerzel: neu.kuerzel }), ...(neu.name !== undefined && { name: neu.name }) });
    allgemeinEntwurf.verwerfen();
  },
  verwerfen: () => allgemeinStore.setState({ entwurf: {}, entscheidungen: {} }),
};

/** Einstellungen eines Bereichs nicht lesbar: sagen, statt Vorgaben als „eingestellt“ zu zeigen */
function LeseFehler({ fehler, onErneut }: { fehler: string; onErneut: () => void }) {
  return (
    <div className="meldung fehler einst-lesefehler" role="alert">
      <p>Einstellungen nicht lesbar: {fehler}</p>
      <button type="button" className="small" onClick={onErneut}>
        Erneut lesen
      </button>
    </div>
  );
}

/** alte Angaben, die von den gemeinsamen abweichen: Der Nutzer wählt, gültig mit „Übernehmen“ */
function UebernahmeFragen({ gesperrt }: { gesperrt: string | null }) {
  const offen = useLokaleAbweichungen();
  const { entscheidungen } = allgemeinStore();
  const waehlen = (id: string, wahl: 'alt' | 'gemeinsam') => {
    allgemeinStore.setState((s) => ({ entscheidungen: { ...s.entscheidungen, [id]: wahl } }));
    einstellungenEntwurfMelden();
  };
  return offen.map((a) => (
    <div key={a.id} className="meldung warnung einst-abweichung" role="group" aria-label={a.titel}>
      <p>
        <strong>{a.titel}</strong>: Bisher war {a.herkunft} <code>{a.alt}</code> eingestellt, gemeinsam gilt <code>{a.gemeinsam}</code>. Welche Angabe soll gelten?
      </p>
      <div className="button-row">
        <button type="button" disabled={!!gesperrt} aria-pressed={entscheidungen[a.id] === 'alt'} onClick={() => waehlen(a.id, 'alt')}>
          Bisherige Angabe
        </button>
        <button type="button" disabled={!!gesperrt} aria-pressed={entscheidungen[a.id] === 'gemeinsam'} onClick={() => waehlen(a.id, 'gemeinsam')}>
          Gemeinsame behalten
        </button>
      </div>
    </div>
  ));
}

function SeiteAllgemein() {
  const { gespeichert, entwurf } = allgemeinStore();
  const gesperrt = useEinstellungenGesperrt();
  const allgemein = useAllgemein();
  const benutzer = useBenutzer();
  const ustId = useId();
  const listeId = useId();
  const lesbar = allgemein.geladen && benutzer.geladen;
  useEffect(() => {
    if (!lesbar) return;
    allgemeinStore.setState({ gespeichert: felderAus(allgemein.wert, benutzer.wert) });
    einstellungenEntwurfMelden();
  }, [lesbar, allgemein.wert, benutzer.wert]);
  const wert = (k: keyof AllgemeinFelder) => entwurf[k] ?? gespeichert?.[k] ?? '';
  const setze = (k: keyof AllgemeinFelder, v: string) => {
    if (!gespeichert) return;
    allgemeinStore.setState((s) => ({ entwurf: { ...s.entwurf, [k]: v } }));
    einstellungenEntwurfMelden();
  };
  // bis die Einstellungen gelesen sind nur lesbar, nicht gesperrt (Erstfokus)
  const feld = (k: keyof AllgemeinFelder) => ({
    value: wert(k),
    readOnly: !gespeichert,
    disabled: !!gesperrt,
    title: gesperrt ?? undefined,
    onChange: (e: { target: { value: string } }) => setze(k, e.target.value),
  });
  const datei = (k: 'logo' | 'briefbogen', bezeichnung: string, hinweis: string, filterName: string, extensions: string[]) => (
    <label className="field">
      <span className="field-label">{bezeichnung}</span>
      <span className="einst-datei">
        <input {...feld(k)} spellCheck={false} />
        {isTauri() && (
          <button
            type="button"
            disabled={!!gesperrt || !gespeichert}
            aria-label={`${bezeichnung} wählen`}
            onClick={async (e) => {
              e.preventDefault();
              const d = await openFileWithPath({ filterName, extensions });
              if (d?.pfad) setze(k, d.pfad);
            }}
          >
            Datei wählen …
          </button>
        )}
      </span>
      <span className="field-hint">{hinweis}</span>
    </label>
  );
  const ustFalsch = prozentAus(wert('umsatzsteuer')) === null;
  const lesefehler = allgemein.fehler ?? benutzer.fehler;
  const kuerzelListe = mitarbeiterAus(wert('mitarbeiter'));
  return (
    <>
      <h3>Allgemein</h3>
      <p className="einst-einleitung">Gilt für alle Apps und Arkly. Was nur eine App betrifft, steht in ihr auf einer eigenen Seite (ATLAS, PERMIO, FABRIO).</p>
      {lesefehler && (
        <LeseFehler
          fehler={lesefehler}
          onErneut={() => {
            void konfigBereichNeuLesen('allgemein');
            void konfigBereichNeuLesen('benutzer');
          }}
        />
      )}
      <UebernahmeFragen gesperrt={gesperrt} />
      <section className="einst-gruppe" aria-labelledby="einst-speicherort">
        <h4 id="einst-speicherort">Speicherort der Einstellungen</h4>
        <SpeicherortZeile />
        <p className="muted small-text">Einzelplatz oder Netzwerkinstallation – für alle Apps auf einmal. Der Wechsel gilt sofort, unabhängig von „Übernehmen“.</p>
      </section>
      <section className="einst-gruppe" aria-labelledby="einst-buero">
        <h4 id="einst-buero">Büro</h4>
        <label className="field">
          <span className="field-label">Name des Büros</span>
          {/* Erstfokus (docs/design.md): das erste Feld */}
          <input {...feld('buero')} data-startfokus="" />
          <span className="field-hint">Im Kopf der Ausdrucke und Excel-Dateien; leer = ohne.</span>
        </label>
        <label className="field">
          <span className="field-label">Kürzel der Mitarbeiter</span>
          <input {...feld('mitarbeiter')} />
          <span className="field-hint">Durch Komma getrennt; Vorschläge für „Bearbeitung“ in den Stammdaten.</span>
        </label>
        <label className="field">
          <span className="field-label">Anschrift und Kontakt</span>
          <textarea {...feld('anschrift')} rows={3} />
          <span className="field-hint">Ohne den Namen; auf Deckblättern und Leistungsverzeichnissen.</span>
        </label>
        {datei('logo', 'Logo', 'PNG oder JPG, vollständiger Pfad – für alle Rechner erreichbar ablegen.', 'Bild', ['png', 'jpg', 'jpeg'])}
        {datei('briefbogen', 'Briefbogen', 'PDF, vollständiger Pfad; die erste Seite wird Hintergrund.', 'PDF', ['pdf'])}
        <label className="field">
          <span className="field-label">Fußzeile</span>
          <textarea {...feld('fusszeile')} rows={3} />
          <span className="field-hint">Spalten mit || trennen; gilt ohne Briefbogen.</span>
        </label>
      </section>
      <section className="einst-gruppe" aria-labelledby="einst-person">
        <h4 id="einst-person">Dieser Arbeitsplatz</h4>
        <label className="field">
          <span className="field-label">Ihr Kürzel</span>
          <input {...feld('kuerzel')} className="einst-kurz" list={kuerzelListe.length ? listeId : undefined} />
          <span className="field-hint">Nur auf diesem Rechner; Vorschlag, wo die Apps nach Ihnen fragen.</span>
        </label>
        <datalist id={listeId}>
          {kuerzelListe.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        <label className="field">
          <span className="field-label">Ihr Name</span>
          <input {...feld('name')} />
        </label>
      </section>
      <section className="einst-gruppe" aria-labelledby="einst-vorgaben">
        <h4 id="einst-vorgaben">Vorgaben für Neues</h4>
        <label className="field">
          <span className="field-label">Umsatzsteuer in %</span>
          <input
            {...feld('umsatzsteuer')}
            className={`einst-kurz${ustFalsch ? ' feld-fehler' : ''}`}
            inputMode="decimal"
            placeholder={String(VORGABE_UMSATZSTEUER)}
            aria-invalid={ustFalsch || undefined}
            aria-describedby={ustFalsch ? ustId : undefined}
          />
          <span className="field-hint">Für neue Kostenermittlungen, Leistungsverzeichnisse und Rechnungsprüfungen; Bestehendes behält seinen Satz.</span>
        </label>
        {ustFalsch && (
          <p className="feld-meldung" id={ustId} role="alert">
            {UST_FEHLER}
          </p>
        )}
      </section>
    </>
  );
}

/* ---------- Seite „Pfade und Benennung“ ---------- */

/**
 * Entwurf: Text je Einstellung (Listen je Zeile); null = Vorgabe wiederherstellen. `getippt`: Ordner im Feld einer Liste,
 * noch nicht hinzugefügt – „Übernehmen“ nimmt ihn mit, statt ihn still zu verlieren.
 */
const pfadStore = create<{ entwurf: Record<string, string | boolean | null>; gespeichert: PfadWerte | null; abweichungen: Abweichung[]; entschieden: Abweichung[]; getippt: Record<string, string> }>(
  () => ({
    entwurf: {},
    getippt: {},
    gespeichert: null,
    abweichungen: [],
    entschieden: [],
  }),
);

/** Wert als Text im Feld: Listen je Zeile */
const alsText = (w: PfadWert) => (Array.isArray(w) ? w.join('\n') : String(w));
const alsListe = (t: string) =>
  t
    .split('\n')
    .map((z) => z.trim())
    .filter(Boolean);
/** Text des Felds als Wert der Einstellung */
const wertAusText = (e: PfadEinstellung, t: string | boolean): PfadWert => (typeof t === 'boolean' ? t : e.art === 'liste' ? alsListe(t) : t.trim());

/** was gilt bzw. nach „Übernehmen“ gelten wird */
function wirksam(e: PfadEinstellung, gespeichert: PfadWerte, entwurf: Record<string, string | boolean | null>): PfadWert {
  if (e.id in entwurf) {
    const t = entwurf[e.id];
    return t === null ? e.vorgabe : wertAusText(e, t);
  }
  return gespeichert[e.id] ?? e.vorgabe;
}

/** geänderte Einträge des Entwurfs (gegenüber dem Gespeicherten) */
function aenderungen(): { e: PfadEinstellung; wert: PfadWert | undefined }[] {
  const { entwurf, gespeichert } = pfadStore.getState();
  if (!gespeichert) return [];
  return Object.keys(entwurf).flatMap((id) => {
    const e = pfadEinstellung(id);
    const neu = wirksam(e, gespeichert, entwurf);
    return gleicherWert(neu, gespeichert[id] ?? e.vorgabe) ? [] : [{ e, wert: entwurf[id] === null ? undefined : neu }];
  });
}

/** Ordner einer Liste, wie sie jetzt im Dialog steht */
const ordnerJetzt = (id: string): string[] => {
  const { entwurf, gespeichert } = pfadStore.getState();
  return alsListe(alsText(wirksam(pfadEinstellung(id), gespeichert ?? {}, entwurf)));
};
/** warum sich ein getippter Ordner nicht in die Liste aufnehmen lässt */
function ordnerFehler(getippt: string, ordner: string[]): string | null {
  const p = getippt.trim();
  if (!p) return null;
  if (!istAbsolut(p)) return 'Vollständigen Ordner angeben – mit Laufwerk (Z:\\Projekte) oder als Netzwerkpfad (\\\\server\\Projekte).';
  return ordner.some((x) => gleicherPfad(x, p)) ? 'Dieser Ordner steht schon in der Liste.' : null;
}
const getippteOrdner = () => Object.entries(pfadStore.getState().getippt).filter(([, t]) => t.trim());

const pfadEntwurf: SeitenEntwurf = {
  geaendert: () => aenderungen().length > 0 || pfadStore.getState().entschieden.length > 0 || getippteOrdner().length > 0 || schemaEntwurf.geaendert(),
  fehler: () => {
    const { entwurf } = pfadStore.getState();
    const getippt = getippteOrdner().find(([id, t]) => ordnerFehler(t, ordnerJetzt(id)));
    if (getippt) return `„${pfadEinstellung(getippt[0]).bezeichnung}“: ${ordnerFehler(getippt[1], ordnerJetzt(getippt[0]))}`;
    const falsch = Object.entries(entwurf).find(([id, t]) => typeof t === 'string' && hatFehler(pfadPruefen(pfadEinstellung(id), t)));
    return falsch ? `Bitte zuerst „${pfadEinstellung(falsch[0]).bezeichnung}“ berichtigen.` : schemaEntwurf.fehler();
  },
  uebernehmen: async () => {
    // zuerst: Bei einer Änderung an anderer Stelle bricht es ab, bevor etwas geschrieben ist
    await schemaEntwurf.uebernehmen();
    for (const [id, t] of getippteOrdner()) pfadStore.setState((s) => ({ entwurf: { ...s.entwurf, [id]: [...ordnerJetzt(id), t.trim()].join('\n') } }));
    for (const { e, wert } of aenderungen()) await pfadSpeichern(e.id, wert);
    for (const a of pfadStore.getState().entschieden) abweichungEntschieden(a);
    pfadStore.setState({ entwurf: {}, entschieden: [], getippt: {} });
  },
  verwerfen: () => {
    schemaEntwurf.verwerfen();
    pfadStore.setState({ entwurf: {}, entschieden: [], getippt: {} });
  },
};

const GEMEINSAM: EinstellungsSeite[] = [
  { id: 'allgemein', titel: 'Allgemein', text: 'Speicherort, Büro, Arbeitsplatz', symbol: 'zahnrad', inhalt: () => <SeiteAllgemein />, entwurf: allgemeinEntwurf },
  { id: 'pfade', titel: 'Pfade und Benennung', text: 'Ordner, Datei- und Ordnernamen aller Apps', symbol: 'ordner', inhalt: ({ fokus }) => <SeitePfade fokus={fokus} />, entwurf: pfadEntwurf },
];

/** Beispielwerte der globalen Platzhalter für die Vorschau (erfunden) */
export const BEISPIEL_QUELLE = {
  projektcode: 'BS9',
  kurzname: 'EFH Musterweg',
  vorhaben: 'Neubau eines Einfamilienhauses',
  bearbeiter: 'TP',
  phase: { kuerzel: 'GP', name: 'Genehmigungsplanung', lph: 4 },
};

/** Vorschau eines Werts mit Beispielwerten; Pfade mit „/“ gegliedert, Namen bereinigt */
export function pfadVorschau(e: PfadEinstellung, wert: string, datum = new Date()): string {
  const werte: Record<string, Wert> = { ...globaleWerte({ ...BEISPIEL_QUELLE, datum }), ...(e.beispiel ?? {}) };
  const ersetzt = e.variablen ? ersetzen(wert, e.variablen, werte, { saeubern: sichererDateiname }) : wert;
  if (e.art === 'ordner') return ersetzt;
  const pfad = e.art === 'pfad' || (e.art === 'liste' && e.zeilen === 'pfad');
  const teile = pfad
    ? ersetzt
        .split(/[\\/]+/)
        .map(sichererDateiname)
        .filter(Boolean)
    : [sichererDateiname(ersetzt)];
  const text = teile.join(pfad ? ' / ' : '');
  return text ? `${text}${e.endung ?? ''}` : '';
}

/**
 * Vollständige Vorschau mit den Eltern-Einträgen (Baum, `vollerOrt` in `einstellungen/baum.ts` – dieselbe Auflösung wie in
 * den Abgleichstests): „Projektordner / Gewerke / G08 Fenster / Auftrag“ – mit dem, was jeweils gilt bzw. nach
 * „Übernehmen“ gelten wird (Änderungen der Eltern wirken sofort). `roh`: eigener Wert (bei Listen die erste Zeile).
 * Suchende, anderswo festgelegte und absolute Einträge zeigen nur ihren eigenen Wert (`pfadVorschau`).
 */
export function vorschauVoll(e: PfadEinstellung, roh: string, gespeichert: PfadWerte, entwurf: Record<string, string | boolean | null>): string {
  const eigen = pfadVorschau(e, roh);
  const b = e.bezug.art;
  if (b !== 'projekt' && b !== 'eintrag') return eigen;
  if (!eigen && !(b === 'eintrag' && e.art === 'pfad')) return eigen;
  const text = (x: PfadEinstellung) => (x === e ? roh : (alsText(wirksam(x, gespeichert, entwurf)).split('\n')[0] ?? '').trim());
  const ort = vollerOrt(
    e,
    (id) => {
      const x = pfadEinstellung(id);
      // ein leerer vollständiger Ordner (z. B. kein Stammordner): der Name des Eintrags
      return text(x) || (x.art === 'ordner' || (x.art === 'liste' && x.zeilen === 'ordner') ? `‹${x.bezeichnung}›` : '');
    },
    (z) => z.beispiel,
  );
  if (!ort) return eigen;
  const teile = ort.teile.map((t, i) => {
    const q = ort.quellen[i];
    const x = q ? pfadEinstellung(q) : null;
    // je Teil mit Beispielwerten; vollständige Ordner und Laufwerke („Z:“) wörtlich
    return !x || x.art === 'ordner' || (x.art === 'liste' && x.zeilen === 'ordner') || /^[a-z]:$/i.test(t) ? t : pfadVorschau(x, t);
  });
  return [...(ort.von === 'projekt' ? ['Projektordner'] : []), ...teile].filter(Boolean).join(' / ');
}

/**
 * absolut gespeichertes Kind: gilt nicht relativ zu seinem Eltern-Eintrag und löst sich aus dem Baum. Nur nach dem
 * gespeicherten Wert – beim Tippen bleibt die Karte an ihrem Platz (Fokus), Fehler und Bezugszeile stehen dort.
 */
const losgeloest = (e: PfadEinstellung, gespeichert: PfadWerte) => e.art === 'pfad' && e.bezug.art === 'eintrag' && istAbsolut(alsText(gespeichert[e.id] ?? e.vorgabe).trim());

/** als Satz (mit Punkt am Ende) – Bezugszeile und Erklärung werden zusammen vorgelesen */
const satz = (t: string) => (/[.!?…]$/.test(t) ? t : `${t}.`);

const appsText = (e: PfadEinstellung) => e.apps.map((a) => APP_NAMEN[a].name).join(', ');

function SeitePfade({ fokus }: { fokus?: string }) {
  const { werte, fehler: lesefehler, neuLesen } = usePfadWerteStand();
  const { abweichungen } = pfadStore();
  const [app, setApp] = useState<AppKennung | ''>('');
  // Sprungziel: aus dem Aufruf bzw. nach „Alle Apps zeigen“ der Eintrag, von dem aus es kam
  const [ziel, setZiel] = useState<{ id: string } | null>(null);
  // das Ziel des Aufrufs gilt einmal (beim ersten Lesen der Werte), nicht bei jeder späteren Änderung
  const aufrufErledigt = useRef<string | null>(null);
  const appsMitEintrag = useMemo(() => (Object.keys(APP_NAMEN) as AppKennung[]).filter((a) => PFAD_EINSTELLUNGEN.some((e) => e.apps.includes(a))), []);
  const entwurf = pfadStore((s) => s.entwurf);
  const gesperrt = useEinstellungenGesperrt();
  const fuerApp = (e: PfadEinstellung) => !app || e.apps.includes(app);
  const los = (e: PfadEinstellung) => !!werte && losgeloest(e, werte);
  // mit App-Filter: die Einträge der App und, zur Orientierung, ihre Eltern
  // übernommene Ausnahmen nur, solange sie gesetzt sind (bzw. gerade bearbeitet werden)
  const gesetzt = (e: PfadEinstellung) => !e.nurWennGesetzt || e.id in entwurf || alsText(werte?.[e.id] ?? e.vorgabe).trim() !== '';
  const zeigen = new Set(PFAD_EINSTELLUNGEN.filter((e) => fuerApp(e) && gesetzt(e)).flatMap((e) => [e, ...(los(e) ? [] : vorfahren(e))]));
  /** ein Eintrag mit den Einträgen, die von ihm abhängen, eingerückt darunter */
  const knoten = (e: PfadEinstellung, w: PfadWerte): ReactNode => {
    const kinder = kinderVon(e.id).filter((k) => !k.abweichungVon && zeigen.has(k) && !los(k));
    const nurOrdner = kinder.every((k) => k.art === 'pfad');
    const nurNamen = kinder.every((k) => k.art === 'name' || (k.art === 'liste' && k.zeilen !== 'pfad'));
    return (
      <Fragment key={e.id}>
        {fuerApp(e) ? (
          <PfadFeld e={e} werte={w} losVon={los(e) ? elternVon(e) : undefined} app={app} fokus={fokus} />
        ) : (
          <PfadBezugsZeile
            e={e}
            werte={w}
            onAlle={() => {
              setApp('');
              setZiel({ id: e.id });
            }}
          />
        )}
        {kinder.length > 0 && (
          <div className="einst-baum" role="group" aria-label={`${nurOrdner ? 'Unterordner von' : nurNamen ? 'Dateien in' : 'Abhängig von'} „${e.bezeichnung}“`}>
            {kinder.map((k) => knoten(k, w))}
          </div>
        )}
      </Fragment>
    );
  };

  useEffect(() => {
    if (werte) pfadStore.setState({ gespeichert: werte });
  }, [werte]);

  // alte Werte dieses Rechners übernehmen bzw. Abweichungen zeigen
  useEffect(() => {
    let aktiv = true;
    void pfadeUebernehmen().then(
      (a) => aktiv && pfadStore.setState({ abweichungen: a }),
      (e) => log.warn('Übernahme alter Werte nicht möglich', e),
    );
    return () => {
      aktiv = false;
    };
  }, []);

  // Sprung zu einem Eintrag: Feld fokussieren; ein eingeklappter Bereich (Abweichungen je App) öffnet sich erst im
  // nächsten Bild – dann noch einmal. Liefert das Aufräumen.
  const springen = (id: string) => {
    const hin = () => {
      const el = document.getElementById(`einst-${id}`);
      el?.scrollIntoView?.({ block: 'start' });
      el?.querySelector<HTMLInputElement>('input, textarea')?.focus();
    };
    hin();
    const bild = requestAnimationFrame(() => document.activeElement?.closest(`#einst-${CSS.escape(id)}`) || hin());
    return () => cancelAnimationFrame(bild);
  };

  useEffect(() => {
    if (!fokus || !werte || aufrufErledigt.current === fokus) return;
    aufrufErledigt.current = fokus;
    return springen(fokus);
  }, [fokus, werte]);

  // nach „Alle Apps zeigen“: zum Eintrag, von dem es kam (jedes Mal ein neues Ziel)
  useEffect(() => (ziel ? springen(ziel.id) : undefined), [ziel]);

  const entscheiden = (a: Abweichung, lokal: boolean) => {
    const s = pfadStore.getState();
    pfadStore.setState({
      abweichungen: s.abweichungen.filter((x) => x !== a),
      entschieden: [...s.entschieden, a],
      ...(lokal ? { entwurf: { ...s.entwurf, [a.id]: alsText(a.neu) } } : {}),
    });
    einstellungenEntwurfMelden();
  };

  return (
    <>
      <h3>Pfade und Benennung</h3>
      <p className="einst-einleitung">
        Alle Pfadvorgaben und Benennungsschemata der Apps an einer Stelle. Die erste Zeile jedes Eintrags sagt, wovon er abhängt; was von einem anderen Eintrag abhängt, steht eingerückt darunter.
        Platzhalter wie <code>{'{PROJEKT_KUERZEL}'}</code> setzen die Angaben des Projekts ein; die Vorschau zeigt den vollständigen Pfad mit Beispielwerten.
      </p>
      {lesefehler && <LeseFehler fehler={lesefehler} onErneut={neuLesen} />}
      {abweichungen.map((a) => {
        // der alte Zielordner war ein vollständiger Pfad – er betrifft den Zielordner, ob im Antragsordner oder außerhalb
        const e = pfadEinstellung(a.id === 'plaene.permio.zielpfad' ? 'plaene.permio.zielordner' : a.id);
        return (
          <div key={a.id} className="meldung warnung einst-abweichung" role="status">
            <p>
              <strong>{e.bezeichnung}</strong> ({appsText(e)}): Auf diesem Rechner war bisher <code>{alsText(a.lokal).replace(/\n/g, ' · ')}</code> eingestellt, gemeinsam gilt{' '}
              <code>{alsText(a.gemeinsam).replace(/\n/g, ' · ') || '(leer)'}</code>. Welcher Wert soll gelten?
            </p>
            <div className="button-row">
              <button type="button" disabled={!!gesperrt} onClick={() => entscheiden(a, true)}>
                {Array.isArray(a.lokal) ? 'Lokalen Ordner ergänzen' : 'Wert dieses Rechners'}
              </button>
              <button type="button" disabled={!!gesperrt} onClick={() => entscheiden(a, false)}>
                Gemeinsamen Wert behalten
              </button>
            </div>
          </div>
        );
      })}
      <div className="einst-filter">
        <label className="field">
          <span className="field-label">App</span>
          <select value={app} data-startfokus="" onChange={(e) => setApp(e.target.value as AppKennung | '')}>
            <option value="">Alle Apps</option>
            {appsMitEintrag.map((a) => (
              <option key={a} value={a}>
                {APP_NAMEN[a].name} ({APP_NAMEN[a].was})
              </option>
            ))}
          </select>
        </label>
      </div>
      {!werte
        ? !lesefehler && <p className="muted">Einstellungen werden gelesen …</p>
        : PFAD_THEMEN.map((t) => {
            const liste = PFAD_EINSTELLUNGEN.filter((e) => !e.abweichungVon && e.thema === t.id && zeigen.has(e) && (e.bezug.art !== 'eintrag' || los(e)));
            const mitSchema = t.id === 'plaene' && (!app || SCHEMA_APPS.includes(app));
            if (!liste.length && !mitSchema) return null;
            return (
              <section key={t.id} className="einst-gruppe" aria-labelledby={`einst-thema-${t.id}`}>
                <h4 id={`einst-thema-${t.id}`}>{t.titel}</h4>
                <p className="muted small-text einst-gruppe-text">{t.text}</p>
                {mitSchema && <NamensschemaEintrag dateischema={alsText(wirksam(pfadEinstellung('plaene.dateischema'), werte, entwurf))} gesperrt={gesperrt} onEntwurf={einstellungenEntwurfMelden} />}
                {liste.map((e) => knoten(e, werte))}
              </section>
            );
          })}
    </>
  );
}

/** Abweichungen einer gemeinsamen Angabe je App (`abweichungVon`) */
const abweichungenVon = (id: string) => PFAD_EINSTELLUNGEN.filter((x) => x.abweichungVon?.id === id);

/** Text, der für eine Abweichung gilt – nach derselben Regel wie beim Export (`wirksamAus`) */
const wirksamerText = (a: PfadEinstellung, werte: PfadWerte, entwurf: Record<string, string | boolean | null>): string =>
  wirksamAus(a.abweichungVon!.art, alsText(wirksam(pfadEinstellung(a.abweichungVon!.id), werte, entwurf)).trim(), alsText(wirksam(a, werte, entwurf)).trim());

/** was je App gilt (Vorschau); `null`, wenn es keine Abweichungen gibt oder für alle dasselbe gilt – dann bleibt die Vorschau */
function jeAppTexte(basis: PfadEinstellung, werte: PfadWerte, entwurf: Record<string, string | boolean | null>): { a: PfadEinstellung; text: string }[] | null {
  const alle = abweichungenVon(basis.id);
  const texte = alle.map((a) => ({ a, text: pfadVorschau({ ...a, art: basis.art }, wirksamerText(a, werte, entwurf)) }));
  return !alle.length || texte.every((t) => t.text === texte[0].text) ? null : texte;
}

/**
 * Was je App gilt – unter Feld und Vorschau der gemeinsamen Angabe, nur wenn sich etwas unterscheidet (sonst gilt für
 * alle dasselbe, die Vorschau sagt es). Mit App-Filter nur die App.
 */
function WirksamJeApp({ basis, werte, app, id: listeId }: { basis: PfadEinstellung; werte: PfadWerte; app: AppKennung | ''; id: string }) {
  const entwurf = pfadStore((s) => s.entwurf);
  const id = useId();
  const texte = jeAppTexte(basis, werte, entwurf);
  if (!texte) return null;
  return (
    <div className="einst-wirksam small-text">
      <span className="muted" id={id}>
        Gilt je App:
      </span>
      <ul aria-labelledby={id} id={listeId}>
        {texte
          .filter(({ a }) => !app || a.apps.includes(app))
          .map(({ a, text }) => (
            <li key={a.id}>
              <span className="marke info pille">{APP_NAMEN[a.apps[0]].name}</span> {text ? <code>{text}</code> : <span className="muted">direkt im Projektordner</span>}
            </li>
          ))}
      </ul>
    </div>
  );
}

/**
 * Abweichungen je App in der Karte der gemeinsamen Angabe: hinter „Je App abweichend“ (bei Ordnern „Unterordner je App“),
 * mit der Zahl der gesetzten. Offen, wenn eine gesetzt ist oder ein Sprung ein Feld darin ansteuert; mit App-Filter nur
 * die der App.
 */
function Abweichungen({ basis, werte, app, fokus }: { basis: PfadEinstellung; werte: PfadWerte; app: AppKennung | ''; fokus?: string }) {
  const entwurf = pfadStore((s) => s.entwurf);
  const liste = abweichungenVon(basis.id).filter((a) => !app || a.apps.includes(app));
  const gesetzt = liste.filter((a) => alsText(wirksam(a, werte, entwurf)).trim() !== '').length;
  const geaendert = liste.some((a) => !gleicherWert(wirksam(a, werte, entwurf), werte[a.id] ?? a.vorgabe));
  const [offen, setOffen] = useState(gesetzt > 0 || liste.some((a) => a.id === fokus));
  const angesteuert = liste.some((a) => a.id === fokus);
  useEffect(() => {
    if (angesteuert) setOffen(true);
  }, [angesteuert, fokus]);
  const id = useId();
  if (!liste.length) return null;
  const unterordner = basis.art === 'pfad';
  const titel = unterordner ? 'Unterordner je App' : 'Je App abweichend';
  return (
    <div className="einst-abweichungen">
      <button type="button" className="small einst-aufklappen" aria-expanded={offen} aria-controls={id} onClick={() => setOffen(!offen)}>
        <Symbol name={offen ? 'pfeilUnten' : 'pfeilRechts'} />
        {titel}
        {gesetzt > 0 && <span className="muted"> ({gesetzt})</span>}
        {!offen && geaendert && <span className="einst-aufklappen-geaendert"> · geändert</span>}
      </button>
      <div className="einst-unter" id={id} role="group" aria-label={`${titel}: ${basis.bezeichnung}`} hidden={!offen}>
        {liste.map((a) => (
          <PfadFeld key={a.id} e={a} werte={werte} />
        ))}
      </div>
    </div>
  );
}

/** eine Einstellung: Feld, Platzhalter, Vorschau, Prüfung, „Vorgabe wiederherstellen“ */
function PfadFeld({ e, werte, losVon, app = '', fokus }: { e: PfadEinstellung; werte: PfadWerte; losVon?: PfadEinstellung; app?: AppKennung | ''; fokus?: string }) {
  const entwurf = pfadStore((s) => s.entwurf);
  // absolut angegeben (gespeichert: losgelöst; im Entwurf: bleibt an seinem Platz, mit Fehler am Feld)
  const absolutVon = losVon ?? (e.art === 'pfad' && e.bezug.art === 'eintrag' && istAbsolut(alsText(wirksam(e, werte, entwurf)).trim()) ? elternVon(e) : undefined);
  // ersetzt durch einen anderen Eintrag (z. B. einen übernommenen Zielordner außerhalb des Antragsordners)
  const ersetztDurch = e.giltNichtWenn && alsText(wirksam(pfadEinstellung(e.giltNichtWenn), werte, entwurf)).trim() ? pfadEinstellung(e.giltNichtWenn) : undefined;
  const gesperrt = useEinstellungenGesperrt();
  const gilt = wirksam(e, werte, entwurf);
  const gespeichert = werte[e.id] ?? e.vorgabe;
  const istVorgabe = gleicherWert(gilt, e.vorgabe);
  const geaendert = !gleicherWert(gilt, gespeichert);
  const feldId = useId();
  const hinweisId = `${feldId}-hinweis`;
  const vorgabeText = e.art === 'schalter' ? (e.vorgabe ? 'ja' : 'nein') : alsText(e.vorgabe).replace(/\n/g, ' · ') || '(leer)';

  const setze = (t: string | boolean | null) => {
    pfadStore.setState((s) => ({ entwurf: { ...s.entwurf, [e.id]: t } }));
    einstellungenEntwurfMelden();
  };

  return (
    <div className={`einst-eintrag${geaendert ? ' geaendert' : ''}`} id={`einst-${e.id}`}>
      <div className="einst-eintrag-kopf">
        {e.art === 'schalter' ? (
          <label className="toggle einst-eintrag-titel">
            <input type="checkbox" checked={gilt === true} disabled={!!gesperrt} title={gesperrt ?? undefined} aria-describedby={hinweisId} onChange={(ev) => setze(ev.target.checked)} />
            {e.bezeichnung}
          </label>
        ) : (
          <label className="einst-eintrag-titel" htmlFor={feldId}>
            {e.bezeichnung}
            {e.pflicht && (
              <span className="pflicht" title="Pflichtangabe" aria-hidden>
                {' '}
                *
              </span>
            )}
          </label>
        )}
        <span className="einst-apps" title={`genutzt von ${appsText(e)}`}>
          {e.apps.map((a) => (
            <span key={a} className="marke info pille">
              {APP_NAMEN[a].name}
            </span>
          ))}
        </span>
      </div>
      <p className="muted small-text einst-erklaerung" id={hinweisId}>
        <span className={`einst-bezug${absolutVon || ersetztDurch ? ' los' : ''}`}>
          {absolutVon
            ? `Absolut angegeben – gehört unter „${absolutVon.bezeichnung}“ und gilt nur relativ dazu.`
            : ersetztDurch
              ? `${satz(bezugText(e))} Gilt nicht, solange „${ersetztDurch.bezeichnung}“ gesetzt ist.`
              : satz(bezugText(e))}
        </span>{' '}
        {e.erklaerung}
      </p>
      {e.projektwert && (
        <p className="small-text einst-projekt">
          <span className="einst-projekt-marke">Je Projekt</span> {e.projektwert} Hier steht die Vorgabe des Büros.
        </p>
      )}
      {e.art !== 'schalter' && (
        <TextEinstellung
          e={e}
          werte={werte}
          ersetzt={!!ersetztDurch}
          feldId={feldId}
          hinweisId={hinweisId}
          text={typeof entwurf[e.id] === 'string' ? (entwurf[e.id] as string) : alsText(gilt)}
          gesperrt={gesperrt}
          onText={setze}
        />
      )}
      {/* gemeinsame Angabe: statt einer Vorschau, was je App gilt */}
      <WirksamJeApp basis={e} werte={werte} app={app} id={`${feldId}-jeapp`} />
      <div className="einst-eintrag-fuss">
        <span className="muted small-text">
          {geaendert ? 'Geändert – gilt mit „Übernehmen“' : istVorgabe ? 'Vorgabe' : 'Eigener Wert'}
          {!istVorgabe && (
            <>
              {' '}
              · Vorgabe: <code>{vorgabeText}</code>
            </>
          )}
        </span>
        {/* nur bei eigenem Wert – sonst gibt es nichts wiederherzustellen */}
        {!istVorgabe && (
          <button type="button" className="small" disabled={!!gesperrt} onClick={() => setze(null)} title={gesperrt ?? `Vorgabe wiederherstellen: ${vorgabeText}`}>
            Vorgabe wiederherstellen
          </button>
        )}
      </div>
      {!e.abweichungVon && <Abweichungen basis={e} werte={werte} app={app} fokus={fokus} />}
    </div>
  );
}

/**
 * Eltern-Eintrag, den die gewählte App nicht selbst nutzt: abgeblendet, ohne Feld – nur zur Orientierung, wovon die
 * Einträge darunter abhängen. Bearbeiten geht unter „Alle Apps“.
 */
export function PfadBezugsZeile({ e, werte, onAlle }: { e: PfadEinstellung; werte: PfadWerte; onAlle: () => void }) {
  const entwurf = pfadStore((s) => s.entwurf);
  const w = alsText(wirksam(e, werte, entwurf));
  const erster = (w.split('\n')[0] ?? '').trim();
  const vorschau = e.art === 'ordner' || (e.art === 'liste' && e.zeilen === 'ordner') ? erster : vorschauVoll(e, erster, werte, entwurf);
  return (
    <div className="einst-eintrag einst-bezugseintrag" id={`einst-${e.id}`}>
      <div className="einst-eintrag-kopf">
        <span className="einst-eintrag-titel">{e.bezeichnung}</span>
        <span className="einst-apps" title={`genutzt von ${appsText(e)}`}>
          {e.apps.map((a) => (
            <span key={a} className="marke info pille">
              {APP_NAMEN[a].name}
            </span>
          ))}
        </span>
      </div>
      <p className="small-text einst-vorschau">
        <span className="muted">Gilt: </span>
        <code>{vorschau || '(leer)'}</code>
      </p>
      <div className="einst-eintrag-fuss">
        <span className="muted small-text">Bezug für die Einträge darunter</span>
        <button type="button" className="small" onClick={onAlle}>
          Alle Apps zeigen
        </button>
      </div>
    </div>
  );
}

/** Textfeld einer Einstellung: jede Eingabe geht in den Entwurf; Fehler stehen am Feld und sperren „Übernehmen“ */
function TextEinstellung({
  e,
  feldId,
  hinweisId,
  werte,
  ersetzt = false,
  text,
  gesperrt,
  onText,
}: {
  e: PfadEinstellung;
  werte: PfadWerte;
  /** ersetzt durch einen anderen Eintrag (`giltNichtWenn`): keine Vorschau – die Bezugszeile sagt es */
  ersetzt?: boolean;
  feldId: string;
  hinweisId: string;
  text: string;
  gesperrt: string | null;
  onText: (t: string) => void;
}) {
  const feld = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const textRef = useRef(text);
  textRef.current = text;
  const meldungen = pfadPruefen(e, text, elternVon(e)?.bezeichnung);
  const fehlerhaft = hatFehler(meldungen);
  const liste = e.art === 'liste';
  const ordnerListe = liste && e.zeilen === 'ordner';
  // Liste: Vorschau des ersten Eintrags (bei Mustern gilt es für neue Dateien); absolute Ordner ohne Vorschau
  const entwurfJetzt = pfadStore((s) => s.entwurf);
  // gemeinsame Angabe, die je App Verschiedenes ergibt: statt der Vorschau „Gilt je App“ darunter (`WirksamJeApp`, dieselbe Quelle `werte`)
  const jeApp = jeAppTexte(e, werte, entwurfJetzt);
  // sonst die vollständige Vorschau mit den Eltern-Einträgen (Baum)
  const vorschau = e.art === 'ordner' || ordnerListe || jeApp || ersetzt ? '' : vorschauVoll(e, liste ? (alsListe(text)[0] ?? '') : text, werte, entwurfJetzt);
  // Abweichung, die den gemeinsamen Wert ersetzt: leer gilt der gemeinsame – er steht als Platzhalter im Feld
  const platzhalter = e.abweichungVon?.art === 'ersetzt' ? alsText(wirksam(pfadEinstellung(e.abweichungVon.id), werte, entwurfJetzt)) : undefined;
  const alt = e.variablen ? veraltetePlatzhalter(text, e.variablen) : [];
  const meldungId = `${feldId}-pruefung`;
  const vorschauId = `${feldId}-vorschau`;
  const feldProps = {
    ref: feld,
    id: feldId,
    className: fehlerhaft ? 'feld-fehler einst-feld' : 'einst-feld',
    value: text,
    disabled: !!gesperrt,
    title: gesperrt ?? undefined,
    spellCheck: false,
    'aria-invalid': fehlerhaft || undefined,
    'aria-required': e.pflicht || undefined,
    placeholder: platzhalter,
    'aria-describedby': [hinweisId, meldungen.length ? meldungId : '', vorschau ? vorschauId : '', jeApp ? `${feldId}-jeapp` : ''].filter(Boolean).join(' '),
    onChange: (ev: { target: { value: string } }) => onText(ev.target.value),
  };

  if (ordnerListe) return <OrdnerListeFeld e={e} feldId={feldId} hinweisId={hinweisId} ordner={alsListe(text)} gesperrt={gesperrt} onListe={(l) => onText(l.join('\n'))} />;

  return (
    <>
      <div className="einst-feldzeile">
        {liste ? <textarea {...feldProps} rows={Math.max(2, Math.min(6, text.split('\n').length))} /> : <input {...feldProps} />}
        {e.art === 'ordner' && isTauri() && (
          <button
            type="button"
            disabled={!!gesperrt}
            onClick={async () => {
              const p = await ordnerWaehlen(e.bezeichnung);
              if (p) onText(p);
            }}
          >
            Ordner wählen …
          </button>
        )}
      </div>
      {e.variablen && e.variablen.length > 0 && !gesperrt && (
        <PlatzhalterChips
          variablen={e.variablen}
          label={e.bezeichnung}
          onEinfuegen={(p) =>
            inFeldEinfuegen(feld.current, textRef.current, p, (neu) => {
              textRef.current = neu;
              onText(neu);
            })
          }
        />
      )}
      {vorschau && (
        <p className="einst-vorschau small-text" id={vorschauId}>
          <span className="muted">{liste && e.zeilen !== 'pfad' ? 'Vorschau (erstes Muster): ' : 'Vorschau: '}</span>
          <code>{vorschau}</code>
        </p>
      )}
      {meldungen.length > 0 && (
        <ul className="einst-meldungen" id={meldungId}>
          {meldungen.map((m) => (
            <li key={m.text} className={m.art === 'fehler' ? 'feld-meldung' : 'muted small-text'} role={m.art === 'fehler' ? 'alert' : undefined}>
              {m.text}
            </li>
          ))}
        </ul>
      )}
      {alt.length > 0 && (
        <span className="ph-veraltet">
          Alte Schreibweise (funktioniert weiter): {alt.map((a) => `${a.alt} → ${a.neu}`).join(', ')}
          <button type="button" className="small" disabled={!!gesperrt} onClick={() => onText(modernisieren(text, e.variablen ?? []))}>
            Auf neue Namen umstellen
          </button>
        </span>
      )}
    </>
  );
}

/**
 * Liste vollständiger Ordner (z. B. Stammordner der Projekte): Reihenfolge zählt – bei den Stammordnern entstehen im ersten neue Projekte. Je Zeile
 * „Nach oben“, „Nach unten“ und „Entfernen“ (Tastatur: Tab und Enter; der Fokus bleibt am verschobenen Ordner), darunter
 * ein Feld zum Eintragen und – in der Desktop-App – „Ordner wählen …“.
 */
function OrdnerListeFeld({
  e,
  feldId,
  hinweisId,
  ordner,
  gesperrt,
  onListe,
}: {
  e: PfadEinstellung;
  feldId: string;
  hinweisId: string;
  ordner: string[];
  gesperrt: string | null;
  onListe: (liste: string[]) => void;
}) {
  const neu = pfadStore((s) => s.getippt[e.id] ?? '');
  const setNeu = (t: string) => {
    pfadStore.setState((s) => ({ getippt: { ...s.getippt, [e.id]: t } }));
    einstellungenEntwurfMelden();
  };
  const fehler = ordnerFehler(neu, ordner);
  // nur bei den Stammordnern der Projekte entscheidet die Reihenfolge, wo Neues entsteht
  const neueImErsten = e.id === 'projekt.stammordner';
  const listeRef = useRef<HTMLUListElement>(null);
  const fehlerId = `${feldId}-fehler`;

  /** nach dem Verschieben den Fokus auf denselben Knopf des verschobenen Ordners (sonst auf den Knopf daneben) */
  const fokussieren = (i: number, knopf: string) =>
    requestAnimationFrame(() => {
      const zeile = listeRef.current?.children[i];
      const ziel = zeile?.querySelector<HTMLButtonElement>(`[data-knopf="${knopf}"]:not(:disabled)`) ?? zeile?.querySelector<HTMLButtonElement>('button:not(:disabled)');
      ziel?.focus();
    });
  const verschieben = (von: number, nach: number, knopf: string) => {
    const l = [...ordner];
    const [x] = l.splice(von, 1);
    l.splice(nach, 0, x);
    onListe(l);
    fokussieren(nach, knopf);
  };
  const entfernen = (i: number) => {
    onListe(ordner.filter((_, n) => n !== i));
    requestAnimationFrame(() => {
      const zeilen = listeRef.current?.children;
      const ziel = zeilen?.length ? zeilen[Math.min(i, zeilen.length - 1)].querySelector<HTMLButtonElement>('[data-knopf="entfernen"]') : document.getElementById(feldId);
      ziel?.focus();
    });
  };
  const hinzufuegen = (pfad: string) => {
    const p = pfad.trim();
    if (!p) return;
    // nicht aufnehmbar: bleibt mit der Meldung im Feld stehen
    if (ordnerFehler(p, ordner)) return setNeu(p);
    onListe([...ordner, p]);
    setNeu('');
  };

  return (
    <>
      {ordner.length ? (
        <ul className="einst-ordnerliste" ref={listeRef} aria-label={e.bezeichnung} aria-describedby={hinweisId}>
          {ordner.map((p, i) => (
            <li key={p} className={istAbsolut(p) ? undefined : 'einst-ordner-falsch'}>
              <code title={p}>{p}</code>
              {/* ungültig aus älteren Daten: kennzeichnen, damit klar ist, was „Übernehmen“ sperrt */}
              {!istAbsolut(p) && <span className="feld-meldung">nicht vollständig – entfernen</span>}
              {i === 0 && neueImErsten && <span className="einst-ordner-erster small-text">neue Projekte</span>}
              <button
                type="button"
                className="icon"
                data-knopf="hoch"
                disabled={!!gesperrt || i === 0}
                title={gesperrt ?? 'Nach oben'}
                aria-label={`${p} nach oben`}
                onClick={() => verschieben(i, i - 1, 'hoch')}
              >
                <Symbol name="nachOben" />
              </button>
              <button
                type="button"
                className="icon"
                data-knopf="runter"
                disabled={!!gesperrt || i === ordner.length - 1}
                title={gesperrt ?? 'Nach unten'}
                aria-label={`${p} nach unten`}
                onClick={() => verschieben(i, i + 1, 'runter')}
              >
                <Symbol name="nachUnten" />
              </button>
              <button
                type="button"
                className="icon"
                data-knopf="entfernen"
                disabled={!!gesperrt}
                title={gesperrt ?? 'Aus der Liste entfernen (der Ordner selbst bleibt unverändert)'}
                aria-label={`${p} entfernen`}
                onClick={() => entfernen(i)}
              >
                <Symbol name="schliessen" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small-text">{isTauri() ? 'Ordner eintragen oder mit „Ordner wählen …“ wählen' : 'Ordner eintragen'}
          {neueImErsten && ' – im ersten entstehen neue Projekte'}.
        </p>
      )}
      <div className="einst-feldzeile">
        <input
          id={feldId}
          className={fehler ? 'feld-fehler einst-feld' : 'einst-feld'}
          value={neu}
          placeholder={'Z:\\Projekte'}
          aria-label={`${e.bezeichnung}: Ordner eintragen`}
          disabled={!!gesperrt}
          title={gesperrt ?? undefined}
          spellCheck={false}
          aria-invalid={!!fehler || undefined}
          aria-describedby={[hinweisId, fehler ? fehlerId : ''].filter(Boolean).join(' ')}
          onChange={(ev) => setNeu(ev.target.value)}
          onKeyDown={(ev) => {
            // Enter trägt den Ordner ein, statt den Dialog zu übernehmen
            if (ev.key !== 'Enter') return;
            ev.preventDefault();
            hinzufuegen(neu);
          }}
        />
        <button type="button" disabled={!!gesperrt || !neu.trim()} onClick={() => hinzufuegen(neu)}>
          <Symbol name="plus" /> Ordner hinzufügen
        </button>
        {isTauri() && (
          <button
            type="button"
            disabled={!!gesperrt}
            onClick={async () => {
              const p = await ordnerWaehlen(e.bezeichnung);
              if (p) hinzufuegen(p);
            }}
          >
            Ordner wählen …
          </button>
        )}
      </div>
      {fehler && (
        <p className="feld-meldung" id={fehlerId} role="alert">
          {fehler}
        </p>
      )}
    </>
  );
}
