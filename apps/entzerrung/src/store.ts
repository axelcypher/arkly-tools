import { create } from 'zustand';
import type { DateiStand } from '@core/platform/projektordner';
import { leererVerlauf, naechsterSchritt, verlauf, weichtAb } from '@core/verlauf';
import { gleich } from '@core/zusammenfuehren';
import type { Schritt, VerlaufStand } from '@core/verlauf';
import type { Pt } from './geo/mat';
import { neueEbene, neuesFoto } from './model';
import type { Dokument, Ebene, Foto } from './model';
import type { Format } from './export/export';
import { entzerrung } from './geo/ebene';

export type Ansicht = 'foto' | 'entzerrt';

export type Werkzeug =
  | 'auswahl'
  // Fotoansicht
  | 'hilfslinie'
  | 'ecken'
  | 'passpunkt'
  | 'waagerecht'
  | 'senkrecht'
  | 'mass'
  // entzerrte Ansicht
  | 'strecke'
  | 'linienzug'
  | 'flaeche'
  | 'ausschnitt';

export const FOTO_WERKZEUGE: Werkzeug[] = ['auswahl', 'hilfslinie', 'ecken', 'passpunkt', 'waagerecht', 'senkrecht', 'mass'];
/** Werkzeuge, die nur in der entzerrten Ebene etwas setzen */
export const MESSWERKZEUGE: Werkzeug[] = ['strecke', 'linienzug', 'flaeche', 'ausschnitt'];
export const ENTZERRT_WERKZEUGE: Werkzeug[] = ['auswahl', ...MESSWERKZEUGE];

/** Ausgewähltes Element; `index` = Punkt innerhalb des Elements */
export interface Auswahl {
  art: 'hilfslinie' | 'ecke' | 'passpunkt' | 'waagerecht' | 'senkrecht' | 'mass' | 'messung';
  id: string;
  index?: number;
}

interface Zustand extends VerlaufStand<Dokument> {
  doc: Dokument;
  /** Stand der Datei, von dem `dirty` abhängt; null = unbekannt (wiederhergestellter, ungespeicherter Zwischenstand) */
  basis: Dokument | null;
  /** Originaldaten der Fotos (nicht im Rückgängig-Verlauf) */
  bilder: Record<string, Uint8Array>;
  dateiname: string | null;
  /**
   * Stand der Datei `dateiname` beim Öffnen bzw. letzten Speichern (nur Desktop). Beim Speichern ohne Dialog muss die
   * Datei noch so sein, sonst wurde sie von außen geändert. `null` = sie darf es noch nicht geben; fehlt = keine Prüfung.
   */
  dateiStand?: DateiStand | null;
  dirty: boolean;
  fotoId: string | null;
  ebeneId: string | null;
  ansicht: Ansicht;
  werkzeug: Werkzeug;
  auswahl: Auswahl | null;
  /** Punkte des gerade gezeichneten Elements (Fotopixel) */
  entwurf: Pt[];
  /** Fotoansicht mit korrigierter Verzeichnung */
  korrigiert: boolean;
  /** Zeitpunkt eines nach dem Start wiederhergestellten, ungespeicherten Stands (Hinweis über der Fläche); null = keiner */
  wiederhergestellt: string | null;
  /** Projekt (Nummer · Vorhaben), aus dem das Foto geöffnet wurde, für den Plankopf im PDF; nicht in der .entz, jedes andere Dokument beginnt ohne */
  projekt: string | null;
  /** Id eines eben gesetzten Passpunkts bzw. Maßes, dessen Eingabefeld den Fokus bekommen soll */
  fokus: string | null;
  /** „Datei → Exportieren“: Exportdialog mit diesem Format öffnen (die Karte „Bild“ greift das auf) */
  exportWunsch: Format | null;

  /** Dokument ändern, ohne inhaltliche Änderung geschieht nichts; `aktion` benennt den Schritt für Rückgängig („Ecke gesetzt“); `schritt: false` für Zwischenschritte beim Ziehen (vorher `merken()`) */
  aendern: (f: (d: Dokument) => Dokument, o?: { aktion?: string; schritt?: boolean }) => void;
  merken: (aktion?: string) => void;
  /** beim Zeichnen den letzten Punkt zurücknehmen, sonst den letzten fertigen Schritt */
  rueckgaengig: () => void;
  wiederholen: () => void;
  setze: (p: Partial<Pick<Zustand, 'ansicht' | 'werkzeug' | 'auswahl' | 'entwurf' | 'korrigiert' | 'fokus' | 'exportWunsch'>>) => void;
  waehleFoto: (id: string | null) => void;
  waehleEbene: (id: string) => void;
  fotoHinzufuegen: (id: string, name: string, mime: string, breite: number, hoehe: number, daten: Uint8Array) => void;
  laden: (doc: Dokument, bilder: Record<string, Uint8Array>, dateiname: string | null, dirty?: boolean, dateiStand?: DateiStand | null, herkunft?: { basis?: Dokument | null; zeit?: string; projekt?: string | null }) => void;
  /** nach dem Speichern: `doc` = der gespeicherte Stand; hat er sich inzwischen geändert, bleibt `dirty` */
  gespeichert: (dateiname: string, doc?: Dokument, dateiStand?: DateiStand | null) => void;
}

const v = verlauf<Dokument>({ grenze: 100 });
const LEER: Dokument = { fotos: [] };

export const useEntz = create<Zustand>((set, get) => ({
  doc: LEER,
  basis: LEER,
  bilder: {},
  dateiname: null,
  dirty: false,
  fotoId: null,
  ebeneId: null,
  ansicht: 'foto',
  werkzeug: 'auswahl',
  auswahl: null,
  entwurf: [],
  exportWunsch: null,
  korrigiert: true,
  ...leererVerlauf<Dokument>(),
  wiederhergestellt: null,
  projekt: null,
  fokus: null,

  aendern: (f, { aktion, schritt = true } = {}) =>
    set((s) => {
      const doc = f(s.doc);
      if (!schritt) return doc === s.doc ? {} : { doc, dirty: true };
      // derselbe Wert noch einmal gewählt: weder ein Schritt noch „ungespeichert“
      if (gleich(doc, s.doc)) return {};
      const r = v.aendern(s, s.doc, doc, { aktion });
      return r ? { ...r.verlauf, doc: r.wert, dirty: true } : {};
    }),
  merken: (aktion) => set((s) => v.festhalten(s, s.doc, aktion)),
  rueckgaengig: () => set((s) => (s.entwurf.length ? { entwurf: s.entwurf.slice(0, -1) } : nachSchritt(s, v.rueckgaengig(s, s.doc)))),
  wiederholen: () => set((s) => nachSchritt(s, v.wiederholen(s, s.doc))),
  setze: (p) => set(p),
  waehleFoto: (id) => {
    const f = get().doc.fotos.find((x) => x.id === id);
    set({ fotoId: f?.id ?? null, ebeneId: f?.ebenen[0]?.id ?? null, auswahl: null, entwurf: [], ansicht: 'foto', werkzeug: 'auswahl' });
  },
  waehleEbene: (id) =>
    set((s) => {
      const { foto, ebene } = aktuell({ ...s, ebeneId: id });
      // ohne gültige Referenz erscheint das Foto statt der entzerrten Ebene: ein Messwerkzeug setzte dort unsichtbare Messungen
      const messbar = !!foto && !!ebene && entzerrung(foto, ebene).ok;
      return { ebeneId: id, auswahl: null, entwurf: [], ...(!messbar && MESSWERKZEUGE.includes(s.werkzeug) ? { werkzeug: 'auswahl' as const } : {}) };
    }),
  fotoHinzufuegen: (id, name, mime, breite, hoehe, daten) => {
    const foto = neuesFoto(id, name, mime, breite, hoehe);
    set((s) => ({ bilder: { ...s.bilder, [id]: daten } }));
    get().aendern((d) => ({ fotos: [...d.fotos, foto] }), { aktion: 'Foto hinzugefügt' });
    get().waehleFoto(id);
  },
  laden: (doc, bilder, dateiname, dirty = false, dateiStand, herkunft) => {
    const wiederhergestellt = (dirty && herkunft?.zeit) || null;
    set({ doc, basis: dirty ? (herkunft?.basis ?? null) : doc, wiederhergestellt, bilder, dateiname, dateiStand, dirty, projekt: herkunft?.projekt ?? null, ...leererVerlauf<Dokument>() });
    get().waehleFoto(doc.fotos[0]?.id ?? null);
  },
  gespeichert: (dateiname, doc, dateiStand) =>
    set((s) => {
      const basis = doc ?? s.doc;
      return { dateiname, dateiStand, basis, wiederhergestellt: null, dirty: weichtAb(s.doc, basis) };
    }),
}));

/** Rückgängig bzw. Wiederholen übernehmen; „wieder wie gespeichert“ ist keine Änderung */
function nachSchritt(s: Zustand, r: Schritt<Dokument> | null): Partial<Zustand> {
  return r ? { ...r.verlauf, doc: r.wert, dirty: weichtAb(r.wert, s.basis), ...gueltigeAuswahl(r.wert, s) } : {};
}

/** Name des Schritts, den Rückgängig als Nächstes zurücknimmt: beim Zeichnen der letzte Punkt */
export const rueckgaengigName = (s: Zustand): string | null => (s.entwurf.length ? 'letzter Punkt' : naechsterSchritt(s));

/** nach Rückgängig bzw. Wiederholen: Auswahl von Foto und Ebene gültig halten; ein Entwurf bleibt, solange beide bleiben */
function gueltigeAuswahl(doc: Dokument, s: Zustand): Partial<Zustand> {
  const foto = doc.fotos.find((f) => f.id === s.fotoId) ?? doc.fotos[0];
  const ebene = foto?.ebenen.find((e) => e.id === s.ebeneId) ?? foto?.ebenen[0];
  const dieselbe = !!foto && !!ebene && foto.id === s.fotoId && ebene.id === s.ebeneId;
  return { fotoId: foto?.id ?? null, ebeneId: ebene?.id ?? null, auswahl: null, ...(dieselbe ? {} : { entwurf: [] }) };
}

// ---------- Hilfen für unveränderliche Änderungen ----------

export function mitFoto(fotoId: string, f: (foto: Foto) => Foto) {
  return (d: Dokument): Dokument => ({ fotos: d.fotos.map((x) => (x.id === fotoId ? f(x) : x)) });
}

export function mitEbene(fotoId: string, ebeneId: string, f: (e: Ebene) => Ebene) {
  return mitFoto(fotoId, (foto) => ({ ...foto, ebenen: foto.ebenen.map((e) => (e.id === ebeneId ? f(e) : e)) }));
}

export function aktuell(s: Pick<Zustand, 'doc' | 'fotoId' | 'ebeneId'>): { foto: Foto | null; ebene: Ebene | null } {
  const foto = s.doc.fotos.find((f) => f.id === s.fotoId) ?? null;
  const ebene = foto?.ebenen.find((e) => e.id === s.ebeneId) ?? null;
  return { foto, ebene };
}

export function ebeneHinzufuegen(fotoId: string) {
  const s = useEntz.getState();
  const foto = s.doc.fotos.find((f) => f.id === fotoId);
  if (!foto) return;
  const e = neueEbene(foto.ebenen.length + 1);
  s.aendern(mitFoto(fotoId, (f) => ({ ...f, ebenen: [...f.ebenen, e] })), { aktion: 'Ebene hinzugefügt' });
  s.waehleEbene(e.id);
  s.setze({ ansicht: 'foto', werkzeug: 'ecken' });
}
