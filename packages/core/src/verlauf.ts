import { gleich } from './zusammenfuehren';

/**
 * Rückgängig/Wiederholen für den Zustand einer App – unabhängig vom Store (Vorbild TERRIO): benannte Schritte
 * („Rückgängig: IFC aktualisieren“), schnelle Folgen derselben Eingabe zu einem Schritt zusammengefasst, und
 * „ungespeichert“ nur, wenn der Stand wirklich von der Datei abweicht (`weichtAb`).
 *
 *   const v = verlauf<Project>({ grenze: 100 });
 *   update: (fn, zusammenfassen, aktion) => {
 *     const r = v.aendern(get(), get().project, fn(get().project), { aktion, zusammenfassen });
 *     if (r) set({ ...r.verlauf, project: r.wert, dirty: true });
 *   },
 *   undo: () => {
 *     const r = v.rueckgaengig(get(), get().project);
 *     if (r) set({ ...r.verlauf, project: r.wert, dirty: weichtAb(r.wert, get().basis) });
 *   },
 *
 * Die Feldnamen entsprechen denen der bestehenden Stores, `...r.verlauf` lässt sich direkt übernehmen.
 */

export interface VerlaufStand<T> {
  /** frühere Stände, der jüngste zuletzt */
  past: T[];
  /** zurückgenommene Stände, der nächste zuerst */
  future: T[];
  /** Name des Schritts, der von `past[i]` wegführte */
  pastAktionen: string[];
  futureAktionen: string[];
}

export const leererVerlauf = <T>(): VerlaufStand<T> => ({ past: [], future: [], pastAktionen: [], futureAktionen: [] });

export interface Schritt<T> {
  wert: T;
  verlauf: VerlaufStand<T>;
}

export interface Verlauf<T> {
  /** neuen Wert als Schritt aufnehmen; null, wenn sich nichts geändert hat (derselbe Wert) */
  aendern(stand: VerlaufStand<T>, bisher: T, neu: T, o?: { aktion?: string; zusammenfassen?: string }): Schritt<T> | null;
  /** aktuellen Wert als Schritt festhalten, bevor er laufend geändert wird (z. B. Ziehen mit der Maus) */
  festhalten(stand: VerlaufStand<T>, wert: T, aktion?: string): VerlaufStand<T>;
  rueckgaengig(stand: VerlaufStand<T>, wert: T): Schritt<T> | null;
  wiederholen(stand: VerlaufStand<T>, wert: T): Schritt<T> | null;
}

const AKTION = 'Änderung';
/** so schnell müssen Änderungen mit demselben Schlüssel aufeinander folgen, um ein Schritt zu sein */
const ZUSAMMEN_MS = 800;

export function verlauf<T>(o: { grenze?: number; zusammenMs?: number } = {}): Verlauf<T> {
  const { grenze = 100, zusammenMs = ZUSAMMEN_MS } = o;
  let letzte: { schluessel?: string; zeit: number; ergebnis?: T } = { zeit: 0 };
  /** Namen zu den Ständen – auch, wenn ein Store sie (noch) nicht führt */
  const namen = (n: number, a: readonly string[] | undefined): string[] => Array.from({ length: n }, (_, i) => a?.[i] ?? AKTION);
  const dazu = (stand: VerlaufStand<T>, wert: T, aktion: string): VerlaufStand<T> => ({
    past: [...stand.past, wert].slice(-grenze),
    pastAktionen: [...namen(stand.past.length, stand.pastAktionen), aktion].slice(-grenze),
    future: [],
    futureAktionen: [],
  });
  return {
    aendern(stand, bisher, neu, { aktion = AKTION, zusammenfassen } = {}) {
      if (neu === bisher) return null;
      const jetzt = Date.now();
      // zusammenhängend nur, wenn seitdem nichts anderes geschah (auch kein Rückgängig)
      const anschluss = zusammenfassen !== undefined && letzte.schluessel === zusammenfassen && jetzt - letzte.zeit < zusammenMs && letzte.ergebnis === bisher && stand.past.length > 0;
      letzte = { schluessel: zusammenfassen, zeit: jetzt, ergebnis: neu };
      return {
        wert: neu,
        verlauf: anschluss ? { past: stand.past, pastAktionen: namen(stand.past.length, stand.pastAktionen), future: [], futureAktionen: [] } : dazu(stand, bisher, aktion),
      };
    },
    festhalten: (stand, wert, aktion = AKTION) => dazu(stand, wert, aktion),
    rueckgaengig(stand, wert) {
      const n = stand.past.length;
      if (!n) return null;
      const aktionen = namen(n, stand.pastAktionen);
      return {
        wert: stand.past[n - 1],
        verlauf: {
          past: stand.past.slice(0, -1),
          pastAktionen: aktionen.slice(0, -1),
          future: [wert, ...stand.future],
          futureAktionen: [aktionen[n - 1], ...namen(stand.future.length, stand.futureAktionen)],
        },
      };
    },
    wiederholen(stand, wert) {
      const n = stand.future.length;
      if (!n) return null;
      const aktionen = namen(n, stand.futureAktionen);
      return {
        wert: stand.future[0],
        verlauf: {
          past: [...stand.past, wert],
          pastAktionen: [...namen(stand.past.length, stand.pastAktionen), aktionen[0]],
          future: stand.future.slice(1),
          futureAktionen: aktionen.slice(1),
        },
      };
    },
  };
}

/** Name des Schritts, den Rückgängig zurücknimmt bzw. Wiederholen wieder ausführt – für Tooltip und Menü; null, wenn es keinen gibt */
export const naechsterSchritt = (s: Pick<VerlaufStand<unknown>, 'past' | 'pastAktionen'>): string | null => (s.past.length ? (s.pastAktionen[s.past.length - 1] ?? AKTION) : null);
export const naechsteWiederholung = (s: Pick<VerlaufStand<unknown>, 'future' | 'futureAktionen'>): string | null => (s.future.length ? (s.futureAktionen[0] ?? AKTION) : null);

/**
 * Weicht der Stand vom gespeicherten ab? „Wieder wie gespeichert“ (Rückgängig, zurückgetippt) ist keine Änderung. Ohne
 * gespeicherten Stand (neues Projekt) gilt jeder als geändert – auch Rückgängig bis zum leeren Projekt.
 */
export const weichtAb = <T>(wert: T, gespeichert: T | null): boolean => gespeichert === null || (wert !== gespeichert && !gleich(wert, gespeichert));
