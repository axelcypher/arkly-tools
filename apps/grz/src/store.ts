import { standNachSpeichern } from '@core/platform/projektDatei';
import { create } from 'zustand';
import type { LageplanFlaeche, LageplanNutzung, MassNutzung, Project, Versiegelung } from '@core/model';
import { createLageplanFlaeche, createProject, leereMeta, newId } from '@core/model';
import { gleich } from '@core/zusammenfuehren';
import { parseProjectData } from '@core/serialize';
import type { Schritt, VerlaufStand } from '@core/verlauf';
import { leererVerlauf, verlauf, weichtAb } from '@core/verlauf';
import { logger } from '@core/platform/log';
import { zwischenspeicher, zwischenstandAutomatik, zwischenstandLaden } from '@core/platform/zwischenstand';
import { zwischenstandAnbieten } from '@core/ui/zwischenstandAnbieten';

/**
 * Zustand von TERRIO: das Projekt im gemeinsamen Format (.oap) – Gebäude und Geschosse
 * kommen aus QUADRIO bzw. der IFC, Lageplan und Festsetzungen pflegt dieses Tool.
 */

const log = logger('projekt');
const schritte = verlauf<Project>({ grenze: 100 });

/** grenze: Grundstücksgrenze zeichnen; kalibrieren/ausrichten: Unterlage an zwei Punkten einrichten */
export type Werkzeug = 'auswahl' | 'polygon' | 'rechteck' | 'grenze' | 'kalibrieren' | 'ausrichten';

interface GrzState extends VerlaufStand<Project> {
  project: Project;
  /** Dateiname beim letzten Öffnen/Speichern */
  datei: string | null;
  /** Projekt beim letzten Öffnen/Speichern – Grundlage fürs Zusammenführen mit der Datei (siehe zusammenfuehren.ts) */
  basis: Project | null;
  dirty: boolean;
  /** zählt bei jedem Laden/Neu weiter – ein Speichern, das erst danach fertig wird, gehört zum alten Dokument */
  dokument: number;
  /** zuletzt gewählte Lageplan-Fläche (Eigenschaften, Eckpunkte) */
  selected: string | null;
  /** alle gewählten Lageplan-Flächen (Mehrfachauswahl mit Umschalt) – enthält selected */
  selectedIds: string[];
  werkzeug: Werkzeug;
  /** Mitte der App: Lageplan oder 3D-Ansicht; ein Werkzeug zu wählen führt in den Lageplan */
  ansicht: 'plan' | '3d';
  /** Nutzung, mit der neue Flächen gezeichnet werden (Vorlage in der Werkzeugleiste) */
  nutzungVorlage: LageplanNutzung;
  /** Zeitpunkt des ungespeicherten Zwischenstands, der beim Start wiederhergestellt wurde (Leiste „Speichern / Verwerfen“) */
  wiederhergestellt: number | null;

  /**
   * basis: Stand der Datei, aus der das Projekt stammt (null bei IFC-Import bzw. neuem Projekt); ungespeichert: Projekt aus
   * einem IFC-Modell – es gibt noch keine Projektdatei, vor „Neu“ und „Öffnen“ wird gefragt
   */
  load: (p: Project, datei?: string | null, basis?: Project | null, ungespeichert?: boolean) => void;
  /**
   * Zwischenstand nach dem Neuladen wiederherstellen: ungespeichert, wenn er von der Datei abweicht (Vergleich der
   * Inhalte) bzw. – ohne Datei – nicht leer ist; zeit: wann er entstand
   */
  wiederherstellen: (p: Project, datei: string | null, basis: Project | null, zeit?: number) => void;
  /** wiederhergestellten Zwischenstand verwerfen: zurück auf den Stand der Datei bzw. ein leeres Projekt */
  verwerfen: () => void;
  /** zusammenfassen: aufeinanderfolgende Änderungen mit gleichem Schlüssel (z. B. Pfeiltasten) = ein Undo-Schritt */
  update: (fn: (p: Project) => Project, zusammenfassen?: string, aktion?: string) => void;
  undo: () => void;
  redo: () => void;
  /** nach dem Speichern: Datei, gespeichertes Projekt und der Stand, der gespeichert wurde */
  markSaved: (datei: string, gespeichert: Project, vorher: Project, dokument: number) => void;
  select: (id: string | null) => void;
  /** Umschalt+Klick: Fläche zur Auswahl hinzufügen bzw. daraus entfernen */
  toggleSelect: (id: string) => void;
  selectMany: (ids: string[]) => void;
  setWerkzeug: (w: Werkzeug) => void;
  setAnsicht: (a: 'plan' | '3d') => void;
  setNutzungVorlage: (n: LageplanNutzung) => void;
}

export const useGrz = create<GrzState>()((set, get) => ({
  project: createProject('Neues Projekt'),
  datei: null,
  basis: null,
  dirty: false,
  dokument: 0,
  ...leererVerlauf<Project>(),
  selected: null,
  selectedIds: [],
  werkzeug: 'auswahl',
  ansicht: 'plan',
  wiederhergestellt: null,
  nutzungVorlage: 'zufahrt',

  load: (p, datei = null, basis = null, ungespeichert = false) => {
    log.info(`Projekt geladen: ${p.name}`, { geschosse: p.storeys.length, lageplan: p.lageplan?.flaechen.length ?? 0 });
    set({
      project: p,
      datei,
      basis,
      dirty: ungespeichert,
      dokument: get().dokument + 1,
      ...leererVerlauf<Project>(),
      selected: null,
      selectedIds: [],
      werkzeug: 'auswahl',
      wiederhergestellt: null,
    });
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
    else get().load(createProject());
  },
  update: (fn, zusammenfassen, aktion) => {
    const { project } = get();
    const r = schritte.aendern(get(), project, fn(project), { aktion, zusammenfassen });
    if (!r) return;
    set({ project: r.wert, ...r.verlauf, dirty: true });
    auswahlBereinigen(set, get);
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
  select: (id) => set({ selected: id, selectedIds: id ? [id] : [] }),
  toggleSelect: (id) => {
    const ids = get().selectedIds;
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    set({ selectedIds: next, selected: next.length ? next[next.length - 1] : null });
  },
  selectMany: (ids) => set({ selectedIds: ids, selected: ids.length ? ids[ids.length - 1] : null }),
  setWerkzeug: (w) => set({ werkzeug: w, ansicht: 'plan' }),
  setAnsicht: (ansicht) => set({ ansicht }),
  setNutzungVorlage: (n) => set({ nutzungVorlage: n }),
}));

/** passende Versiegelung je Nutzung (Vorgabe beim Zeichnen, änderbar) */
export const VERSIEGELUNG_VORGABE: Record<LageplanNutzung, Versiegelung> = {
  zufahrt: 'voll',
  stellplatz: 'voll',
  garage: 'voll',
  terrasse: 'voll',
  weg: 'voll',
  nebenanlage: 'voll',
  unterirdisch: 'voll',
  garten: 'gruen',
  sonstige: 'voll',
};

/** kurzer Name je Nutzung für neue Flächen („Zufahrt 1“, „Terrasse 2“) */
export const NUTZUNG_NAME: Record<LageplanNutzung, string> = {
  zufahrt: 'Zufahrt',
  stellplatz: 'Stellplatz',
  garage: 'Garage',
  terrasse: 'Terrasse',
  weg: 'Weg',
  nebenanlage: 'Nebenanlage',
  unterirdisch: 'Unterirdische Anlage',
  garten: 'Garten',
  sonstige: 'Fläche',
};

/** neue Lageplan-Fläche mit Nutzung, passender Versiegelung und laufender Nummer je Nutzung */
export function neueFlaeche(p: Project, points: LageplanFlaeche['points'], nutzung: LageplanNutzung): LageplanFlaeche {
  const name = NUTZUNG_NAME[nutzung];
  const re = new RegExp(`^${name} (\\d+)$`);
  const nr = Math.max(0, ...(p.lageplan?.flaechen ?? []).map((f) => Number(re.exec(f.name)?.[1] ?? 0))) + 1;
  return { ...createLageplanFlaeche(points, `${name} ${nr}`), nutzung, versiegelung: VERSIEGELUNG_VORGABE[nutzung] };
}

/** Rückgängig bzw. Wiederholen: „ungespeichert“ nur, wenn der Stand von der Datei abweicht */
function schrittEinsetzen(r: Schritt<Project> | null, set: (s: Partial<GrzState>) => void, get: () => GrzState) {
  if (!r) return;
  set({ project: r.wert, ...r.verlauf, dirty: weichtAb(r.wert, get().basis) });
  auswahlBereinigen(set, get);
}

/** gewählte Flächen, die es nicht mehr gibt (gelöscht, Rückgängig), aus der Auswahl nehmen */
function auswahlBereinigen(set: (s: Partial<GrzState>) => void, get: () => GrzState) {
  const { project, selected, selectedIds } = get();
  const da = new Set((project.lageplan?.flaechen ?? []).map((f) => f.id));
  const ids = selectedIds.filter((id) => da.has(id));
  if (ids.length !== selectedIds.length || (selected && !da.has(selected))) set({ selectedIds: ids, selected: selected && da.has(selected) ? selected : (ids[ids.length - 1] ?? null) });
}

/** im Lageplan gezeichnet oder hinterlegt: Flächen, Grundstücksgrenze oder Unterlage */
export const hatLageplan = (p: Project): boolean => !!(p.lageplan?.flaechen.length || p.lageplan?.grenze?.length || p.lageplan?.unterlage);

/** leeres Projekt (wie „Neues Projekt“): ohne Gebäude, Lageplan (Flächen, Grenze, Unterlage), Festsetzungen, Stammdaten und Dateien */
export function istLeer(p: Project): boolean {
  const m = p.massNutzung;
  return !p.storeys.some((s) => s.shapes.length) && !hatLageplan(p) && (!m || Object.keys(m).length === 0) && !p.dateien?.length && gleich(p.meta, leereMeta()) && p.name === createProject().name;
}

/** weicht der Stand von der Datei ab bzw. ist er ohne Datei nicht leer? */
const ungespeichert = (p: Project, basis: Project | null) => (basis ? !gleich(p, basis) : !istLeer(p));

/* ---------- Änderungen am Projekt ---------- */

export function setMassNutzung(p: Project, patch: Partial<MassNutzung>): Project {
  const next: MassNutzung = { ...(p.massNutzung ?? {}), ...patch };
  for (const k of Object.keys(next) as (keyof MassNutzung)[]) if (next[k] === undefined) delete next[k];
  return { ...p, massNutzung: next };
}

export function mapFlaeche(p: Project, id: string, fn: (f: LageplanFlaeche) => LageplanFlaeche): Project {
  const flaechen = p.lageplan?.flaechen ?? [];
  return { ...p, lageplan: { ...p.lageplan, flaechen: flaechen.map((f) => (f.id === id ? fn(f) : f)) } };
}

export function addFlaeche(p: Project, f: LageplanFlaeche): Project {
  return { ...p, lageplan: { ...p.lageplan, flaechen: [...(p.lageplan?.flaechen ?? []), f] } };
}

export function removeFlaeche(p: Project, id: string | string[]): Project {
  const weg = new Set(Array.isArray(id) ? id : [id]);
  return { ...p, lageplan: { ...p.lageplan, flaechen: (p.lageplan?.flaechen ?? []).filter((f) => !weg.has(f.id)) } };
}

/* ---------- Zwischenstand (IndexedDB) ---------- */

/** Datenbank und Schlüssel wie seit der ersten Fassung – sonst gingen beim Update Zwischenstände verloren */
const DB = 'grz-nachweis';
const KEY = 'projekt';
const speicher = zwischenspeicher({ db: DB, stores: ['autosave'] });

/** von der App angemeldet: Rückfrage nach ungespeicherten Änderungen (true = weiter) */
let verwerfenFrage: () => Promise<boolean> = async () => !useGrz.getState().dirty;

export function verwerfenFrageAnmelden(fn: () => Promise<boolean>) {
  verwerfenFrage = fn;
}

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
      const st = useGrz.getState();
      return !st.dirty && !st.past.length && st.dokument === 0;
    },
    uebernehmen: (r) => useGrz.getState().wiederherstellen(r.project, r.datei, r.basis, r.zeit),
    abgelehnt: (r, laden) => (ungespeichert(r.project, r.basis) ? zwischenstandAnbieten({ name: r.project.name, verwerfenOk: () => verwerfenFrage(), laden }) : undefined),
  });
void zwischenstandHolen();

const zwischenstand = zwischenstandAutomatik({
  app: DB,
  schreiben: () => {
    const { project, datei, basis } = useGrz.getState();
    return speicher.schreiben(KEY, { project, datei, basis, zeit: Date.now() });
  },
});
useGrz.subscribe((s, prev) => {
  if (s.project !== prev.project || s.basis !== prev.basis) zwischenstand.planen();
});

/* ---------- Kopieren, Einfügen, Duplizieren, Pfeiltasten ---------- */

let ablage: LageplanFlaeche[] = [];

function gewaehlt(): LageplanFlaeche[] {
  const st = useGrz.getState();
  const ids = new Set(st.selectedIds.length ? st.selectedIds : st.selected ? [st.selected] : []);
  return (st.project.lageplan?.flaechen ?? []).filter((f) => ids.has(f.id));
}

/** Kopie mit neuer Kennung und ohne IFC-Herkunft, versetzt */
function kopie(f: LageplanFlaeche, d: number): LageplanFlaeche {
  const c = structuredClone(f);
  c.id = newId('lp');
  delete c.ifcId;
  delete c.ifcStand;
  c.points = c.points.map((p) => ({ x: p.x + d, y: p.y + d }));
  return c;
}

function einsetzen(neu: LageplanFlaeche[]) {
  const st = useGrz.getState();
  st.update((p) => ({ ...p, lageplan: { ...p.lageplan, flaechen: [...(p.lageplan?.flaechen ?? []), ...neu] } }), undefined, neu.length > 1 ? 'Flächen einfügen' : 'Fläche einfügen');
  st.selectMany(neu.map((f) => f.id));
}

/** Strg+C */
export function flaechenKopieren(): number {
  ablage = structuredClone(gewaehlt());
  return ablage.length;
}

/** Ist die Ablage leer? (Kontextmenü sperrt „Einfügen“ dann mit Grund) */
export function ablageLeer(): boolean {
  return ablage.length === 0;
}

/** Ablage leeren (für Tests: definierter Ausgangszustand) */
export function ablageLeeren(): void {
  ablage = [];
}

/** Strg+V: um 0,50 m versetzt (mehrfaches Einfügen staffelt weiter) */
export function flaechenEinfuegen(): number {
  if (!ablage.length) return 0;
  const neu = ablage.map((f) => kopie(f, 0.5));
  ablage = structuredClone(neu);
  einsetzen(neu);
  return neu.length;
}

/** Strg+D */
export function flaechenDuplizieren(): number {
  const g = gewaehlt();
  if (!g.length) return 0;
  einsetzen(g.map((f) => kopie(f, 0.5)));
  return g.length;
}

/** Pfeiltasten: Auswahl verschieben; zusammenhängende Schritte = ein Undo-Schritt */
export function auswahlVerschieben(dx: number, dy: number): void {
  const ids = new Set(gewaehlt().map((f) => f.id));
  if (!ids.size) return;
  useGrz
    .getState()
    .update(
      (p) => ({ ...p, lageplan: { ...p.lageplan, flaechen: (p.lageplan?.flaechen ?? []).map((f) => (ids.has(f.id) ? { ...f, points: f.points.map((q) => ({ x: q.x + dx, y: q.y + dy })) } : f)) } }),
      'pfeil',
      'Fläche verschieben',
    );
}

/** Name eines Änderungsschritts an einer Fläche aus den geänderten Feldern */
export function flaechenAktion(patch: Partial<LageplanFlaeche>): string {
  const k = Object.keys(patch);
  if (k.includes('nutzung')) return 'Nutzung ändern';
  if (k.includes('versiegelung')) return 'Versiegelung ändern';
  if (k.includes('nachbar')) return 'Nachbar ändern';
  if (k.includes('name')) return 'Bezeichnung ändern';
  if (k.includes('hoehe')) return 'Höhe ändern';
  if (k.includes('points')) return 'Fläche ändern';
  if (k.includes('variante')) return 'Variante ändern';
  return 'Fläche ändern';
}
