import { standNachSpeichern } from '@core/platform/projektDatei';
import type { ExportDialogStart } from '@core/excel/direktExport';
import { create } from 'zustand';
import type { Point } from '@core/geometry';
import type { Project, Shape, ShapeKind, Storey } from '@core/model';
import { createProject, createStorey, leereMeta, newId } from '@core/model';
import { parseProject, parseProjectData } from '@core/serialize';
import { gleich } from '@core/zusammenfuehren';
import type { Schritt, VerlaufStand } from '@core/verlauf';
import { leererVerlauf, verlauf, weichtAb } from '@core/verlauf';
import { lokalLesen, lokalLoeschen, lokalSchreiben, lokalText } from '@core/platform/lokal';
import { logger } from '@core/platform/log';
import { zwischenspeicher, zwischenstandAutomatik, zwischenstandLaden } from '@core/platform/zwischenstand';
import { zwischenstandAnbieten } from '@core/ui/zwischenstandAnbieten';
import type { KopieOptionen, Lage } from '../core/geschosse';
import { geschossNameVorschlag, kopieAnpassen, naechsteRaumnummer, neueKote, raumNummernPraefix } from '../core/geschosse';

const log = logger('autosave');

export type Tool = 'select' | 'polygon' | 'rect' | 'detect' | 'measure' | 'calibrate' | 'kontrolle';

/** Importiertes IFC-Modell zur Anzeige in der 3D-Ansicht (nur für die Sitzung, nicht im Projekt gespeichert) */
export type { IfcReference } from '@core/platform/ifc';
import type { IfcReference } from '@core/platform/ifc';

export interface DetectSettings {
  /** größte zu schließende Öffnung in m (Türbreite) */
  gap: number;
  /** Bögen/Kreise aus DXF ignorieren (Türaufschläge) */
  skipArcs: boolean;
  /** Helligkeitsschwelle 0–255 für Rasterpläne */
  threshold: number;
  /** dünne Linien in Rasterplänen (Türaufschläge, Möbel) ignorieren, sofern der Raum geschlossen bleibt */
  ignoreThin: boolean;
}

export interface ViewOptions {
  showOutlines: boolean;
  showRooms: boolean;
  showBackground: boolean;
  showGhost: boolean;
  showDimensions: boolean;
  snapGrid: boolean;
  snapVertices: boolean;
  /** Hilfslinien: Verlängerung bestehender Kanten und Gebäudeachsen */
  snapGuides: boolean;
  /** Dachflächen und Höhenlinien 1 m / 2 m lichte Höhe unter Dachformen (F-12) */
  showHoehenlinien: boolean;
}

const DETECT_KEY = 'arch-flaechen-tool:detect';
const schritte = verlauf<Project>({ grenze: 200 });

interface EditorState extends VerlaufStand<Project> {
  project: Project;
  /** Projekt beim letzten Öffnen/Speichern – Grundlage fürs Zusammenführen mit der Datei (siehe zusammenfuehren.ts) */
  basis: Project | null;
  /** Pfad (Desktop) bzw. Name (Browser) der geöffneten/zuletzt gespeicherten Projektdatei */
  datei: string | null;
  /** true, wenn seit dem letzten Speichern geändert */
  dirty: boolean;
  /** zählt bei jedem Laden/Neu weiter – ein Speichern, das erst danach fertig wird, gehört zum alten Dokument */
  dokument: number;
  /** mit „Neu“ begonnen: die (noch leere) Zeichenfläche statt des Einstiegs zeigen */
  begonnen: boolean;
  /** Zeitpunkt des ungespeicherten Zwischenstands, der beim Start wiederhergestellt wurde – bis zum Speichern oder Verwerfen */
  wiederhergestellt: number | null;
  activeStoreyId: string;
  /** zuletzt gewählte Fläche (Eigenschaften, Eckpunkte) */
  selectedShapeId: string | null;
  /** alle gewählten Flächen des aktiven Geschosses (Mehrfachauswahl mit Umschalt) – enthält selectedShapeId */
  selectedIds: string[];
  tool: Tool;
  drawKind: ShapeKind;
  view: ViewOptions;
  /** Zähler, um der Zeichenfläche "Zoom auf alles" zu signalisieren */
  fitRequest: number;
  reportOpen: boolean;
  /** Export-Dialog offen (Excel bzw. PDF, ggf. mit Grund oder Hinweisen vom Direktexport) */
  excelOpen: ExportDialogStart | null;
  /** IFC-Import-Dialog offen (Werkzeugleiste, Einstieg auf der leeren Zeichenfläche) */
  ifcOpen: boolean;
  /** Zeichenfläche hat einen Entwurf (Punkte, Messung, Kalibrierstrecke): Rückgängig nimmt zuerst dort zurück */
  entwurf: boolean;
  detect: DetectSettings;
  mainView: '2d' | '3d';
  ifcModel: IfcReference | null;

  /**
   * Änderung mit Undo-Schritt; ohne inhaltliche Änderung geschieht nichts. `aktion` benennt ihn („Rückgängig: Raum löschen“); schnelle Folgen mit demselben
   * Schlüssel `zusammenfassen` ergeben einen Schritt.
   */
  update: (fn: (p: Project) => Project, aktion?: string, zusammenfassen?: string) => void;
  /** Änderung ohne Undo-Schritt (z. B. während Ziehen – vorher checkpoint() aufrufen) */
  updateSilent: (fn: (p: Project) => Project) => void;
  checkpoint: (aktion?: string) => void;
  undo: () => void;
  redo: () => void;

  /** basis: Stand der Datei, aus der das Projekt stammt (null bei neuem Projekt); datei: deren Pfad bzw. Name */
  loadProject: (p: Project, basis?: Project | null, datei?: string | null) => void;
  /**
   * Zwischenstand nach einem Neustart übernehmen: wie loadProject, aber ungespeichert, wenn er von der Datei
   * (basis) abweicht bzw. – ohne Datei – nicht leer ist. So fragen Öffnen/Neu/Schließen vor dem Verwerfen nach.
   */
  wiederherstellen: (p: Project, basis: Project | null, datei: string | null, zeit?: number) => void;
  /** wiederhergestellten Zwischenstand verwerfen: zurück zum Stand der Datei bzw. zum leeren Projekt */
  verwerfen: () => void;
  newProject: () => void;
  /** aus einem IFC-Modell neu angelegtes Projekt: hat noch keine Datei und gilt deshalb als ungespeichert */
  importiertesLaden: (p: Project) => void;
  /** nach dem Speichern: Datei und das gespeicherte (ggf. mit der Datei zusammengeführte) Projekt */
  markSaved: (gespeichert: Project, datei: string, vorher: Project, dokument: number) => void;

  setActiveStorey: (id: string) => void;
  select: (id: string | null) => void;
  /** Umschalt+Klick: Fläche zur Auswahl hinzufügen bzw. daraus entfernen */
  toggleSelect: (id: string) => void;
  /** Mehrfachauswahl setzen (z. B. Rahmen, Strg+A) */
  selectMany: (ids: string[]) => void;
  setTool: (t: Tool) => void;
  setDrawKind: (k: ShapeKind) => void;
  setView: (v: Partial<ViewOptions>) => void;
  requestFit: () => void;
  setReportOpen: (open: boolean) => void;
  setExcelOpen: (start: ExportDialogStart | null) => void;
  setIfcOpen: (open: boolean) => void;
  setEntwurf: (aktiv: boolean) => void;
  setMainView: (v: '2d' | '3d') => void;
  setIfcModel: (m: IfcReference | null) => void;
  setDetect: (d: Partial<DetectSettings>) => void;
}

export const useEditor = create<EditorState>((set, get) => {
  const initial = createProject();
  return {
    project: initial,
    basis: null,
    datei: null,
    ...leererVerlauf<Project>(),
    dirty: false,
    dokument: 0,
    begonnen: false,
    wiederhergestellt: null,
    activeStoreyId: initial.storeys[0].id,
    selectedShapeId: null,
    selectedIds: [],
    tool: 'select',
    drawKind: 'outline',
    view: {
      showOutlines: true,
      showRooms: true,
      showBackground: true,
      showGhost: false,
      showDimensions: true,
      snapGrid: true,
      snapVertices: true,
      snapGuides: true,
      showHoehenlinien: true,
    },
    fitRequest: 1,
    reportOpen: false,
    excelOpen: null,
    ifcOpen: false,
    entwurf: false,
    detect: erkennenLaden(),
    mainView: '2d',
    ifcModel: null,

    update: (fn, aktion, zusammenfassen) => {
      const { project } = get();
      const neu = fn(project);
      // inhaltlich unverändert (derselbe Wert noch einmal gewählt): weder ein Schritt noch „ungespeichert“
      if (gleich(neu, project)) return;
      const r = schritte.aendern(get(), project, neu, { aktion, zusammenfassen });
      if (!r) return;
      set({ project: r.wert, ...r.verlauf, dirty: true });
      fixSelection(set, get);
    },
    updateSilent: (fn) => {
      const next = fn(get().project);
      set({ project: next, dirty: true });
    },
    checkpoint: (aktion) => set(schritte.festhalten(get(), get().project, aktion)),
    undo: () => schrittEinsetzen(schritte.rueckgaengig(get(), get().project), set, get),
    redo: () => schrittEinsetzen(schritte.wiederholen(get(), get().project), set, get),

    loadProject: (p, basis = null, datei = null) => {
      set({
        project: p,
        basis,
        datei,
        ...leererVerlauf<Project>(),
        dirty: false,
        dokument: get().dokument + 1,
        begonnen: false,
        wiederhergestellt: null,
        activeStoreyId: p.storeys[0].id,
        selectedShapeId: null,
        selectedIds: [],
        tool: 'select',
        // ein neues bzw. anderes Projekt beginnt mit dem BGF-Umriss, nicht mit der Zeichenart des vorigen (F-24)
        drawKind: 'outline',
        fitRequest: get().fitRequest + 1,
        ifcModel: null,
      });
    },
    wiederherstellen: (p, basis, datei, zeit) => {
      get().loadProject(p, basis, datei);
      const dirty = ungespeichert(p, basis);
      if (dirty) log.info('Ungespeicherter Zwischenstand wiederhergestellt', { datei });
      set({ dirty, wiederhergestellt: dirty ? (zeit ?? Date.now()) : null });
    },
    verwerfen: () => {
      const { basis, datei } = get();
      if (basis) {
        get().loadProject(basis, basis, datei);
        void restoreIfcModel(basis);
      } else get().loadProject(createProject());
    },
    newProject: () => {
      get().loadProject(createProject());
      set({ begonnen: true });
    },
    importiertesLaden: (p) => {
      get().loadProject(p);
      set({ dirty: true });
    },
    markSaved: (gespeichert, datei, vorher, dokument) => {
      // inzwischen ein anderes Projekt geladen: Ergebnis nicht auf das neue Dokument übertragen
      if (dokument !== get().dokument) {
        log.info('Speichern beendet, inzwischen anderes Projekt geöffnet – Ergebnis gehört zum vorigen', { datei });
        return;
      }
      // Änderungen anderer Apps aus der Datei übernommen: neuer Ausgangspunkt, alte Schritte passen nicht mehr;
      // während des Speicherns weitergearbeitet: Änderungen aus der Datei in den aktuellen Stand übernehmen
      const n = standNachSpeichern(get().project, vorher, gespeichert);
      if (n.verlaufVerwerfen) set(leererVerlauf<Project>());
      set({ project: n.project, basis: gespeichert, datei, dirty: n.dirty, wiederhergestellt: null });
      fixSelection(set, get);
    },

    setActiveStorey: (id) => set({ activeStoreyId: id, selectedShapeId: null, selectedIds: [] }),
    select: (id) => set({ selectedShapeId: id, selectedIds: id ? [id] : [] }),
    toggleSelect: (id) => {
      const ids = get().selectedIds;
      const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
      set({ selectedIds: next, selectedShapeId: next.length ? next[next.length - 1] : null });
    },
    selectMany: (ids) => set({ selectedIds: ids, selectedShapeId: ids.length ? ids[ids.length - 1] : null }),
    setTool: (t) => set({ tool: t }),
    setDrawKind: (k) => set({ drawKind: k }),
    setView: (v) => set({ view: { ...get().view, ...v } }),
    requestFit: () => set({ fitRequest: get().fitRequest + 1 }),
    setReportOpen: (open) => set({ reportOpen: open }),
    setExcelOpen: (start) => set({ excelOpen: start }),
    setIfcOpen: (open) => set({ ifcOpen: open }),
    setEntwurf: (aktiv) => set({ entwurf: aktiv }),
    setMainView: (v) => set({ mainView: v }),
    setIfcModel: (m) => set({ ifcModel: m }),
    setDetect: (d) => {
      const detect = { ...get().detect, ...d };
      set({ detect });
      lokalSchreiben(DETECT_KEY, detect);
    },
  };
});

/**
 * Rückgängig bzw. Wiederholen: „ungespeichert“ nur, wenn der Stand von der Datei abweicht – ohne Datei, solange noch
 * etwas zurückzunehmen ist oder das Projekt etwas enthält
 */
function schrittEinsetzen(r: Schritt<Project> | null, set: (s: Partial<EditorState>) => void, get: () => EditorState) {
  if (!r) return;
  const { basis } = get();
  set({ project: r.wert, ...r.verlauf, dirty: basis ? weichtAb(r.wert, basis) : r.verlauf.past.length > 0 || !projektLeer(r.wert) });
  fixSelection(set, get);
}

function fixSelection(set: (s: Partial<EditorState>) => void, get: () => EditorState) {
  const { project, activeStoreyId, selectedShapeId, selectedIds } = get();
  const storey = project.storeys.find((s) => s.id === activeStoreyId) ?? project.storeys[0];
  const patch: Partial<EditorState> = {};
  if (storey.id !== activeStoreyId) patch.activeStoreyId = storey.id;
  const vorhanden = new Set(storey.shapes.map((s) => s.id));
  const ids = selectedIds.filter((id) => vorhanden.has(id));
  if (ids.length !== selectedIds.length) patch.selectedIds = ids;
  if (selectedShapeId && !vorhanden.has(selectedShapeId)) patch.selectedShapeId = ids.length ? ids[ids.length - 1] : null;
  if (Object.keys(patch).length) set(patch);
}

/* ---------- Selektoren ---------- */

export function useActiveStorey(): Storey {
  return useEditor((s) => s.project.storeys.find((st) => st.id === s.activeStoreyId) ?? s.project.storeys[0]);
}

/** alle gewählten Flächen des aktiven Geschosses */
export function useSelectedShapes(): Shape[] {
  const project = useEditor((s) => s.project);
  const activeStoreyId = useEditor((s) => s.activeStoreyId);
  const ids = useEditor((s) => s.selectedIds);
  const st = project.storeys.find((x) => x.id === activeStoreyId);
  return st ? st.shapes.filter((sh) => ids.includes(sh.id)) : [];
}

export function useSelectedShape(): Shape | null {
  return useEditor((s) => {
    const st = s.project.storeys.find((x) => x.id === s.activeStoreyId);
    return st?.shapes.find((sh) => sh.id === s.selectedShapeId) ?? null;
  });
}

/** noch kein Projekt geöffnet, begonnen oder wiederhergestellt: der gemeinsame Einstieg statt der Zeichenfläche */
export const useEinstieg = (): boolean => useEditor((s) => !s.datei && !s.begonnen && !s.dirty && !s.past.length && projektLeer(s.project));

/* ---------- Reine Projekt-Transformationen ---------- */

/** Geschoss ändern; ohne Änderung (oder unbekanntes Geschoss) bleibt das Projekt dasselbe Objekt – kein Undo-Schritt */
export function mapStorey(p: Project, storeyId: string, fn: (s: Storey) => Storey): Project {
  let geaendert = false;
  const storeys = p.storeys.map((s) => {
    if (s.id !== storeyId) return s;
    const n = fn(s);
    if (n !== s) geaendert = true;
    return n;
  });
  return geaendert ? { ...p, storeys } : p;
}

export function mapShape(p: Project, storeyId: string, shapeId: string, fn: (s: Shape) => Shape): Project {
  return mapStorey(p, storeyId, (st) => {
    let geaendert = false;
    const shapes = st.shapes.map((sh) => {
      if (sh.id !== shapeId) return sh;
      const n = fn(sh);
      if (n !== sh) geaendert = true;
      return n;
    });
    return geaendert ? { ...st, shapes } : st;
  });
}

export function setShapePoints(p: Project, storeyId: string, shapeId: string, points: Point[]): Project {
  return mapShape(p, storeyId, shapeId, (s) => ({ ...s, points }));
}

/**
 * Neues Geschoss. Ohne Bezug ganz oben; mit Bezug darüber bzw. darunter (Höhe wie das Bezugsgeschoss, Kote aus
 * dessen Fußboden – darunter ausdrücklich, damit die Geschosse darüber ihre Höhenlage behalten). Ohne Namen ein
 * Vorschlag nach der Lage (KG, EG, 1. OG …).
 */
export function addStorey(p: Project, name?: string, bezugId?: string, lage: Lage = 'darueber'): { project: Project; id: string } {
  const idx = bezugId ? p.storeys.findIndex((s) => s.id === bezugId) : p.storeys.length - 1;
  const bezug = p.storeys[idx];
  if (!bezug) {
    const st = createStorey(name ?? 'EG', 3);
    return { project: { ...p, storeys: [...p.storeys, st] }, id: st.id };
  }
  const st = createStorey(name ?? geschossNameVorschlag(p, bezug, lage), bezug.hoehe);
  if (lage === 'darunter') st.elevation = neueKote(p, bezug, lage, st.hoehe);
  const storeys = [...p.storeys];
  storeys.splice(lage === 'darueber' ? idx + 1 : idx, 0, st);
  return { project: { ...p, storeys }, id: st.id };
}

/**
 * Kopiert ein Geschoss inkl. aller Flächen (neue IDs), z. B. für Regelgeschosse. Die Kopie ist kein Element des
 * IFC-Modells: ohne GlobalId und Vergleichsstand – sonst hielte ein späterer Abgleich sie für das Original.
 * `ziel`: Name und Lage (über bzw. unter dem Original); ohne Angabe darüber mit Namen nach der Lage.
 */
export function duplicateStorey(
  p: Project,
  storeyId: string,
  o: KopieOptionen = { nummernAnpassen: false, wohnung: null },
  ziel: { name?: string; lage?: Lage } = {},
): { project: Project; id: string } {
  const lage = ziel.lage ?? 'darueber';
  const idx = p.storeys.findIndex((s) => s.id === storeyId);
  if (idx < 0) return { project: p, id: storeyId };
  const src = p.storeys[idx];
  // Name nach der Lage (über dem EG „1. OG“) statt „EG (Kopie)“; eigenes Nummernpräfix entfällt (gilt fürs Original)
  const copy: Storey = {
    ...structuredClone(src),
    id: newId('st'),
    name: ziel.name?.trim() || geschossNameVorschlag(p, src, lage),
  };
  delete copy.ifcId;
  delete copy.ifcStand;
  delete copy.nummernPraefix;
  delete copy.elevation;
  // darunter: Fußbodenhöhe aus der Höhe der Kopie (wie „Geschoss …“ unter einem Geschoss)
  if (lage === 'darunter') copy.elevation = neueKote(p, src, lage, copy.hoehe);
  copy.shapes = copy.shapes.map((s) => {
    const { ifcId: _id, ifcStand: _stand, ...rest } = s;
    void _id;
    void _stand;
    return { ...rest, id: newId('sh') } as Shape;
  });
  const storeys = [...p.storeys];
  storeys.splice(lage === 'darueber' ? idx + 1 : idx, 0, copy);
  const project = { ...p, storeys };
  copy.shapes = kopieAnpassen(copy.shapes, raumNummernPraefix(project, copy), [], o);
  return { project, id: copy.id };
}

export function removeStorey(p: Project, storeyId: string): Project {
  if (p.storeys.length <= 1) return p;
  return { ...p, storeys: p.storeys.filter((s) => s.id !== storeyId) };
}

export function moveStorey(p: Project, storeyId: string, delta: -1 | 1): Project {
  const i = p.storeys.findIndex((s) => s.id === storeyId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= p.storeys.length) return p;
  const storeys = [...p.storeys];
  [storeys[i], storeys[j]] = [storeys[j], storeys[i]];
  return { ...p, storeys };
}

/** Nächste Raumnummer im Geschoss, z. B. "0.03" – höchste vorhandene + 1 (siehe core/geschosse.ts) */
export const nextRoomNumber = naechsteRaumnummer;

/* ---------- Einstellungen und Zwischenstand ---------- */

/** Werte des Erkennens: Sache des Bildschirms und des Plans, nicht des Büros – bleiben im Browser-Speicher */
function erkennenLaden(): DetectSettings {
  const d: DetectSettings = { gap: 1.1, skipArcs: true, threshold: 200, ignoreThin: true };
  return lokalLesen(DETECT_KEY, (roh) => ({ ...d, ...(roh && typeof roh === 'object' ? (roh as Partial<DetectSettings>) : {}) }));
}

/** Mitgespeichertes IFC-Modell im Hintergrund wieder für die 3D-Ansicht aufbereiten */
export async function restoreIfcModel(p: Project) {
  const ifc = p.dateien?.filter((d) => d.art === 'ifc').pop();
  if (!ifc) return;
  try {
    const { loadIfc, ifcReference } = await import('@core/platform/ifc');
    const x = await loadIfc(ifc.daten.slice());
    if (useEditor.getState().project === p) useEditor.getState().setIfcModel(ifcReference(x, ifc.name));
  } catch {
    // nur Anzeige – das Projekt selbst ist vollständig geladen
  }
}

/** weicht der Zwischenstand von der Datei ab bzw. enthält er – ohne Datei – etwas? */
const ungespeichert = (p: Project, basis: Project | null): boolean => (basis ? weichtAb(p, basis) : !projektLeer(p));

/** leeres Projekt wie nach „Neu“: keine Flächen, kein Plan, nur ein Geschoss, ohne Name und Stammdaten */
export function projektLeer(p: Project): boolean {
  return p.storeys.length <= 1 && !p.storeys.some((s) => s.shapes.length || s.background) && !p.dateien?.length && p.name === createProject().name && gleich(p.meta, leereMeta());
}

/**
 * Datenbank, Store und Schlüssel wie seit der ersten Fassung – sonst gingen beim Update Zwischenstände verloren. Unter
 * demselben Schlüssel lag er bis 0.1 im localStorage.
 */
const DB = 'arch-flaechen-tool';
const KEY = 'arch-flaechen-tool:autosave';
const speicher = zwischenspeicher({ db: DB, stores: ['autosave'] });

/**
 * Zwischenstand lesen. Formate: bis 0.2 JSON-Text, bis 0.10 das Projekt, seither { project, basis, datei } fürs
 * Zusammenführen, inzwischen mit `zeit`. Wirft, wenn er nicht brauchbar ist.
 */
function zwischenstandLesen(roh: unknown): { project: Project; basis: Project | null; datei: string | null; zeit?: number } {
  if (typeof roh === 'string') return { project: parseProject(roh), basis: null, datei: null };
  if (typeof roh !== 'object' || roh === null || !('project' in roh)) return { project: parseProjectData(roh), basis: null, datei: null };
  const r = roh as { project: unknown; basis?: unknown; datei?: unknown; zeit?: unknown };
  return {
    project: parseProjectData(r.project),
    basis: r.basis ? parseProjectData(r.basis) : null,
    datei: typeof r.datei === 'string' ? r.datei : null,
    zeit: typeof r.zeit === 'number' ? r.zeit : undefined,
  };
}

/** von der Werkzeugleiste angemeldet: Rückfrage nach ungespeicherten Änderungen (true = weiter) */
let verwerfenFrage: () => Promise<boolean> = async () => !useEditor.getState().dirty;

export function verwerfenFrageAnmelden(fn: () => Promise<boolean>) {
  verwerfenFrage = fn;
}

/**
 * Zwischenstand beim Start übernehmen – nur, solange weder bearbeitet noch ein anderes Projekt geöffnet wurde (ein
 * langsames Lesen überschreibt sonst das gewählte Projekt). Ein ungespeicherter Stand, der deshalb nicht geladen wird,
 * geht nicht verloren, sondern wird angeboten. Liefert, ob übernommen wurde.
 */
export const zwischenstandHolen = (): Promise<boolean> =>
  zwischenstandLaden({
    app: DB,
    lesen: async () => (await speicher.lesen(KEY)) ?? lokalText(KEY),
    pruefen: zwischenstandLesen,
    darf: () => {
      const st = useEditor.getState();
      return !st.past.length && !st.dirty && st.dokument === 0 && !st.begonnen;
    },
    uebernehmen: (r) => {
      useEditor.getState().wiederherstellen(r.project, r.basis, r.datei, r.zeit);
      void restoreIfcModel(r.project);
    },
    abgelehnt: (r, laden) => (ungespeichert(r.project, r.basis) ? zwischenstandAnbieten({ name: r.project.name, verwerfenOk: () => verwerfenFrage(), laden }) : undefined),
  });
void zwischenstandHolen();

const zwischenstand = zwischenstandAutomatik({
  app: DB,
  schreiben: async () => {
    const { project, basis, datei } = useEditor.getState();
    await speicher.schreiben(KEY, { project, basis, datei, zeit: Date.now() });
    // erst wenn der Stand sicher in der Datenbank liegt: der Altbestand im localStorage hat ausgedient
    if (lokalText(KEY) !== null) lokalLoeschen(KEY);
  },
});
/** ausstehenden Zwischenstand sofort schreiben und abwarten; `false`, wenn er nicht gesichert ist */
export const zwischenstandSichern = zwischenstand.jetzt;

useEditor.subscribe((s, prev) => {
  if (s.project !== prev.project || s.basis !== prev.basis || s.datei !== prev.datei) zwischenstand.planen();
});
// Entwicklung (Vite-HMR): die alte Fassung abmelden, sonst bleibt sie angemeldet
import.meta.hot?.dispose(zwischenstand.beenden);

/* ---------- Kopieren, Einfügen, Duplizieren, mit Pfeiltasten verschieben ---------- */

/** Zwischenablage für Flächen (innerhalb der App; Geschoss der Quelle, um beim Einfügen zu versetzen) */
let ablage: { storeyId: string; shapes: Shape[] } | null = null;

function gewaehlteFlaechen(): { storey: Storey; shapes: Shape[] } {
  const st = useEditor.getState();
  const storey = st.project.storeys.find((s) => s.id === st.activeStoreyId) ?? st.project.storeys[0];
  const ids = st.selectedIds.length ? st.selectedIds : st.selectedShapeId ? [st.selectedShapeId] : [];
  return { storey, shapes: storey.shapes.filter((s) => ids.includes(s.id)) };
}

/** Name eines Schritts: „Fläche löschen“ bzw. „3 Flächen löschen“ */
export const flaechenText = (n: number, was: string): string => `${n === 1 ? 'Fläche' : `${n} Flächen`} ${was}`;

/** Kopie mit neuer Kennung, ohne IFC-Herkunft (eine Kopie ist kein Element des Modells), optional versetzt */
function kopie(s: Shape, dx = 0, dy = 0): Shape {
  const c = structuredClone(s);
  c.id = newId(s.kind === 'room' ? 'room' : 'ol');
  delete c.ifcId;
  delete c.ifcStand;
  c.points = c.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  if (c.stempel) c.stempel = { x: c.stempel.x + dx, y: c.stempel.y + dy };
  return c;
}

/** Gewählte Flächen in die Zwischenablage (Strg+C); liefert die Anzahl */
export function flaechenKopieren(): number {
  const { storey, shapes } = gewaehlteFlaechen();
  if (!shapes.length) return 0;
  ablage = { storeyId: storey.id, shapes: structuredClone(shapes) };
  return shapes.length;
}

/** Liegt etwas zum Einfügen bereit? Rückfrage nötig: Räume, die in ein anderes Geschoss eingefügt würden (F-02) */
export function ablageStatus(): { leer: boolean; rueckfrage: boolean } {
  if (!ablage?.shapes.length) return { leer: true, rueckfrage: false };
  const st = useEditor.getState();
  const anderes = ablage.storeyId !== st.activeStoreyId;
  return { leer: false, rueckfrage: anderes && ablage.shapes.some((s) => s.kind === 'room') };
}

/**
 * Ablage ins aktive Geschoss einfügen (Strg+V): in ein anderes Geschoss deckungsgleich, ins selbe um 0,50 m versetzt.
 * In ein anderes Geschoss mit Optionen (Nummern anpassen, Wohnung); ins selbe Geschoss bleiben die Nummern.
 */
export function flaechenEinfuegen(o?: KopieOptionen): number {
  if (!ablage?.shapes.length) return 0;
  const st = useEditor.getState();
  const storey = st.project.storeys.find((s) => s.id === st.activeStoreyId) ?? st.project.storeys[0];
  const d = storey.id === ablage.storeyId ? 0.5 : 0;
  let neu = ablage.shapes.map((s) => kopie(s, d, d));
  if (o && !d) neu = kopieAnpassen(neu, raumNummernPraefix(st.project, storey), storey.shapes, o);
  // mehrfaches Einfügen ins selbe Geschoss staffelt weiter
  if (d) ablage = { storeyId: storey.id, shapes: neu.map((s) => structuredClone(s)) };
  st.update((p) => mapStorey(p, storey.id, (s) => ({ ...s, shapes: [...s.shapes, ...neu] })), flaechenText(neu.length, 'einfügen'));
  st.selectMany(neu.map((s) => s.id));
  return neu.length;
}

/** Gewählte Flächen duplizieren (Strg+D), um 0,50 m versetzt */
export function flaechenDuplizieren(): number {
  const { storey, shapes } = gewaehlteFlaechen();
  if (!shapes.length) return 0;
  const neu = shapes.map((s) => kopie(s, 0.5, 0.5));
  const st = useEditor.getState();
  st.update((p) => mapStorey(p, storey.id, (s) => ({ ...s, shapes: [...s.shapes, ...neu] })), flaechenText(neu.length, 'duplizieren'));
  st.selectMany(neu.map((s) => s.id));
  return neu.length;
}

/** Gewählte Flächen des aktiven Geschosses löschen (Entf, Kontextmenü); liefert die Anzahl */
export function flaechenLoeschen(): number {
  const { storey, shapes } = gewaehlteFlaechen();
  if (!shapes.length) return 0;
  const ids = new Set(shapes.map((s) => s.id));
  const st = useEditor.getState();
  st.update((p) => mapStorey(p, storey.id, (s) => ({ ...s, shapes: s.shapes.filter((x) => !ids.has(x.id)) })), flaechenText(shapes.length, 'löschen'));
  st.select(null);
  return shapes.length;
}

/** Zwischenablage leeren (für Tests; Kopieren zwischen Projekten bleibt möglich) */
export function ablageLeeren() {
  ablage = null;
}

/** Gewählte Flächen verschieben (Pfeiltasten) – kurz aufeinanderfolgende Schritte ergeben einen Undo-Schritt */
export function auswahlVerschieben(dx: number, dy: number): void {
  const { storey, shapes } = gewaehlteFlaechen();
  if (!shapes.length) return;
  const ids = new Set(shapes.map((s) => s.id));
  useEditor.getState().update(
    (p) =>
      mapStorey(p, storey.id, (s) => ({
        ...s,
        shapes: s.shapes.map((x) =>
          ids.has(x.id) ? { ...x, points: x.points.map((q) => ({ x: q.x + dx, y: q.y + dy })), ...(x.stempel ? { stempel: { x: x.stempel.x + dx, y: x.stempel.y + dy } } : {}) } : x,
        ),
      })),
    flaechenText(shapes.length, 'verschieben'),
    `verschieben:${[...ids].join()}`,
  );
}

/** von der Zeichenfläche angemeldet: nimmt den letzten Entwurfsschritt zurück; false, wenn kein Entwurf läuft */
let entwurfZurueck: (() => boolean) | null = null;

export function entwurfZuruecknehmenAnmelden(fn: (() => boolean) | null) {
  entwurfZurueck = fn;
}

/** Strg+Z bzw. ↶: zuerst den laufenden Entwurf (letzter Punkt), erst danach den letzten fertigen Schritt */
export function rueckgaengig() {
  // nur, wenn die Zeichenfläche sichtbar ist – in der 3D-Ansicht wirkt Rückgängig auf das Projekt
  if (useEditor.getState().mainView === '2d' && entwurfZurueck?.()) return;
  useEditor.getState().undo();
}
