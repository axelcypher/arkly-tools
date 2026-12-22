import { standNachSpeichern } from '@core/platform/projektDatei';
import { create } from 'zustand';
import type { Kosten, KostenPosition, Project } from '@core/model';
import { createProject, leereMeta } from '@core/model';
import { gleich } from '@core/zusammenfuehren';
import { parseProjectData } from '@core/serialize';
import type { Schritt, VerlaufStand } from '@core/verlauf';
import { leererVerlauf, verlauf, weichtAb } from '@core/verlauf';
import { allgemeinLaden, umsatzsteuerVorgabe } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { zwischenspeicher, zwischenstandAutomatik, zwischenstandLaden } from '@core/platform/zwischenstand';
import { zwischenstandAnbieten } from '@core/ui/zwischenstandAnbieten';

/**
 * Zustand von NUMIO: das Projekt im gemeinsamen Format (.oap) – Gebäude, Geschosse und
 * Flächen kommen aus QUADRIO bzw. der IFC, Kostenpositionen und Kostenstände pflegt dieses Tool.
 */

const log = logger('projekt');
const schritte = verlauf<Project>({ grenze: 100 });

interface KostenState extends VerlaufStand<Project> {
  project: Project;
  /** Dateiname beim letzten Öffnen/Speichern */
  datei: string | null;
  /** Projekt beim letzten Öffnen/Speichern – Grundlage fürs Zusammenführen mit der Datei (siehe zusammenfuehren.ts) */
  basis: Project | null;
  dirty: boolean;
  /** zählt bei jedem Laden/Neu weiter – ein Speichern, das erst danach fertig wird, gehört zum alten Dokument */
  dokument: number;
  /** Zeitpunkt des ungespeicherten Zwischenstands, der beim Start wiederhergestellt wurde (Leiste „Speichern / Verwerfen“) */
  wiederhergestellt: number | null;

  /**
   * basis: Stand der Datei, aus der das Projekt stammt (null bei IFC-Import bzw. neuem Projekt); ungespeichert: Projekt aus
   * einem IFC-Modell – es gibt noch keine Projektdatei, vor „Neu“ und „Öffnen“ wird gefragt
   */
  load: (p: Project, datei?: string | null, basis?: Project | null, ungespeichert?: boolean) => void;
  /**
   * Zwischenstand nach dem Neuladen wiederherstellen: ungespeichert, wenn er von der Datei abweicht (bzw. ohne Datei
   * nicht leer ist) – sonst ginge er beim nächsten Öffnen ohne Rückfrage verloren
   */
  wiederherstellen: (p: Project, datei: string | null, basis: Project | null, zeit?: number) => void;
  /** wiederhergestellten Zwischenstand verwerfen: zurück auf den Stand der Datei bzw. ein leeres Projekt */
  verwerfen: () => void;
  /** aktion: Name des Schritts für „Rückgängig: …“; zusammenfassen: aufeinanderfolgende Änderungen mit gleichem Schlüssel = ein Schritt */
  update: (fn: (p: Project) => Project, aktion?: string, zusammenfassen?: string) => void;
  undo: () => void;
  redo: () => void;
  /** nach dem Speichern: Datei, gespeichertes Projekt und der Stand, der gespeichert wurde */
  markSaved: (datei: string, gespeichert: Project, vorher: Project, dokument: number) => void;
}

export const useKosten = create<KostenState>()((set, get) => ({
  project: createProject('Neues Projekt'),
  datei: null,
  basis: null,
  dirty: false,
  dokument: 0,
  ...leererVerlauf<Project>(),
  wiederhergestellt: null,

  load: (p, datei = null, basis = null, ungespeichert = false) => {
    log.info(`Projekt geladen: ${p.name}`, { geschosse: p.storeys.length, positionen: p.kosten?.positionen.length ?? 0 });
    set({ project: p, datei, basis, dirty: ungespeichert, dokument: get().dokument + 1, ...leererVerlauf<Project>(), wiederhergestellt: null });
  },
  wiederherstellen: (p, datei, basis, zeit) => {
    get().load(p, datei, basis);
    const dirty = ungespeichert(p, basis);
    if (dirty) log.info('Ungespeicherter Zwischenstand wiederhergestellt', { datei, zeit });
    set({ dirty, wiederhergestellt: dirty ? (zeit ?? Date.now()) : null });
  },
  verwerfen: () => {
    const { basis, datei } = get();
    if (basis) get().load(basis, datei, basis);
    else get().load(neuesProjekt());
  },
  update: (fn, aktion, zusammenfassen) => {
    const { project } = get();
    const r = schritte.aendern(get(), project, fn(project), { aktion, zusammenfassen });
    if (r) set({ project: r.wert, ...r.verlauf, dirty: true });
  },
  undo: () => schrittEinsetzen(schritte.rueckgaengig(get(), get().project), set, get),
  redo: () => schrittEinsetzen(schritte.wiederholen(get(), get().project), set, get),
  markSaved: (datei, gespeichert, vorher, dokument) => {
    // inzwischen ein anderes Projekt geladen: Ergebnis nicht auf das neue Dokument übertragen
    if (dokument !== get().dokument) {
      log.info('Speichern beendet, inzwischen anderes Projekt geöffnet – Ergebnis gehört zum vorigen', { datei });
      return;
    }
    // Änderungen anderer Apps aus der Datei übernommen: neuer Ausgangspunkt, alte Schritte passen nicht mehr
    const n = standNachSpeichern(get().project, vorher, gespeichert);
    if (n.verlaufVerwerfen) set(leererVerlauf<Project>());
    set({ project: n.project, dirty: n.dirty, datei, basis: gespeichert, wiederhergestellt: null });
  },
}));

/** Rückgängig bzw. Wiederholen: „ungespeichert“ nur, wenn der Stand von der Datei abweicht */
function schrittEinsetzen(r: Schritt<Project> | null, set: (s: Partial<KostenState>) => void, get: () => KostenState) {
  if (r) set({ project: r.wert, ...r.verlauf, dirty: weichtAb(r.wert, get().basis) });
}

/**
 * Umsatzsteuersatz des Büros in eine neue Kostenermittlung schreiben: bei „Neu“ und IFC-Import und beim ersten Eintrag in
 * einem Projekt ohne Kosten (setKosten). Vorhandene Kosten bleiben, wie sie sind; ohne Angabe nimmt der Rechenkern dort
 * weiter 19 % (MWST_STANDARD).
 */
export const mitUmsatzsteuer = (p: Project): Project => (p.kosten ? p : { ...p, kosten: { positionen: [], mwst: umsatzsteuerVorgabe() } });

/** neues, leeres Projekt */
export const neuesProjekt = (): Project => mitUmsatzsteuer(createProject());

/**
 * Kosten wie beim Anlegen: ohne Positionen, nur mit einem Umsatzsteuersatz. Welcher das ist, zählt nicht – die Vorgabe des
 * Büros ist beim Start womöglich noch nicht gelesen oder inzwischen eine andere
 */
const kostenUnberuehrt = (k: Kosten | undefined) => !k || gleich({ ...k, mwst: undefined }, { positionen: [], mwst: undefined });

/** leeres Projekt (wie „Neues Projekt“) – ein solcher Zwischenstand gilt nicht als ungespeichert */
export function istLeer(p: Project): boolean {
  return !p.storeys.some((s) => s.shapes.length) && kostenUnberuehrt(p.kosten) && !p.dateien?.length && gleich(p.meta, leereMeta()) && p.name === createProject().name;
}

/** weicht der Stand von der Datei ab bzw. ist er ohne Datei nicht leer? */
const ungespeichert = (p: Project, basis: Project | null) => (basis ? !gleich(p, basis) : !istLeer(p));

/* ---------- Änderungen am Projekt ---------- */

export function setKosten(p: Project, patch: Partial<Kosten>): Project {
  const next: Kosten = { ...mitUmsatzsteuer(p).kosten!, ...patch };
  for (const k of Object.keys(next) as (keyof Kosten)[]) if (next[k] === undefined) delete next[k];
  return { ...p, kosten: next };
}

/** nach Kostengruppe geordnet, gleiche in ihrer Reihenfolge */
const nachKg = (alle: KostenPosition[]) =>
  alle
    .map((x, i) => ({ x, i }))
    .sort((a, b) => a.x.kg.localeCompare(b.x.kg) || a.i - b.i)
    .map(({ x }) => x);

/** Position ändern; mit einer neuen Kostengruppe wandert sie an ihre Stelle */
export function mapPosition(p: Project, id: string, fn: (x: KostenPosition) => KostenPosition): Project {
  const vorher = p.kosten?.positionen ?? [];
  const positionen = vorher.map((x) => (x.id === id ? fn(x) : x));
  return setKosten(p, { positionen: positionen.some((x, i) => x.kg !== vorher[i].kg) ? nachKg(positionen) : positionen });
}

/** Positionen anhängen; nach Kostengruppe einsortiert (stabil) */
export function addPositionen(p: Project, neu: KostenPosition[]): Project {
  return setKosten(p, { positionen: nachKg([...(p.kosten?.positionen ?? []), ...neu]) });
}

export function removePosition(p: Project, id: string): Project {
  return setKosten(p, { positionen: (p.kosten?.positionen ?? []).filter((x) => x.id !== id) });
}

/* ---------- Zwischenstand (IndexedDB) ---------- */

/** Datenbank und Schlüssel wie seit der ersten Fassung – sonst gingen beim Update Zwischenstände verloren */
const DB = 'kostenermittlung';
const KEY = 'projekt';
const speicher = zwischenspeicher({ db: DB, stores: ['autosave'] });

/** von der App angemeldet: Rückfrage nach ungespeicherten Änderungen (true = weiter) */
let verwerfenFrage: () => Promise<boolean> = async () => !useKosten.getState().dirty;

export function verwerfenFrageAnmelden(fn: () => Promise<boolean>) {
  verwerfenFrage = fn;
}

// Umsatzsteuersatz des Büros für neue Kostenermittlungen – unabhängig vom Zwischenstand: der Ordner des Büros kann langsam sein
const vorgabeGelesen = allgemeinLaden().then(
  () => undefined,
  (e: unknown) => log.warn('Einstellungen des Büros nicht gelesen', e instanceof Error ? e.message : String(e)),
);

/** vor „Neu“ und IFC-Import: Vorgaben des Büros abwarten, höchstens `ms` – ein hängender Ordner sperrt nichts */
export const vorgabeAbwarten = (ms = 3_000): Promise<void> => Promise.race([vorgabeGelesen, new Promise<void>((r) => setTimeout(r, ms))]);

/**
 * Zwischenstand beim Start übernehmen – nie über ein inzwischen geöffnetes oder bearbeitetes Projekt; ein ungespeicherter
 * Stand, der deshalb nicht geladen wird, wird angeboten. Liefert, ob übernommen wurde
 */
export const zwischenstandHolen = (): Promise<boolean> =>
  zwischenstandLaden({
    app: DB,
    lesen: () => speicher.lesen(KEY),
    pruefen: (roh) => {
      const r = roh as { project: unknown; datei: string | null; basis?: unknown; zeit?: number };
      return {
        project: parseProjectData(r.project),
        datei: r.datei,
        basis: r.basis ? parseProjectData(r.basis) : null,
        zeit: typeof r.zeit === 'number' ? r.zeit : undefined,
      };
    },
    darf: () => {
      const st = useKosten.getState();
      return !st.dirty && !st.past.length && st.dokument === 0;
    },
    uebernehmen: (r) => useKosten.getState().wiederherstellen(r.project, r.datei, r.basis, r.zeit),
    abgelehnt: (r, laden) => (ungespeichert(r.project, r.basis) ? zwischenstandAnbieten({ name: r.project.name, verwerfenOk: () => verwerfenFrage(), laden }) : undefined),
  });
void zwischenstandHolen();

const zwischenstand = zwischenstandAutomatik({
  app: DB,
  schreiben: () => {
    const { project, datei, basis } = useKosten.getState();
    return speicher.schreiben(KEY, { project, datei, basis, zeit: Date.now() });
  },
});
useKosten.subscribe((s, prev) => {
  if (s.project !== prev.project || s.basis !== prev.basis) zwischenstand.planen();
});
