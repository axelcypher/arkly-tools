import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Lokaler Speicher (localStorage) für alles, was am Rechner bzw. am Bildschirm hängt: Leistenbreiten, Farbschema,
 * Filter, Entwürfe. Ein Helfer statt vieler eigener `try { localStorage … }`:
 *
 *  - tolerant: ohne Speicher (gesperrt, voll) bzw. bei unbrauchbarem Inhalt gilt die Vorgabe, nie ein Fehler
 *  - alte Schlüssel (`alt`) werden gelesen, solange unter dem neuen nichts steht; geschrieben wird nur der neue
 *  - `useLokal` folgt Änderungen in anderen Komponenten, Fenstern und Tabs
 *
 * Schlüssel neuer Werte: `lokalSchluessel(app, name)` → „arch-tools:<app>:<name>“. Vorhandene Schlüssel nicht umbenennen.
 * Was fachlich gilt bzw. fürs Büro, gehört nicht hierher, sondern in den Einstellungsspeicher (`konfig.ts`). Dieses
 * Modul bindet kein Protokoll ein – `log.ts` nutzt es selbst.
 */

export interface LokalOptionen {
  /** frühere Schlüssel desselben Werts, neueste zuerst – nur gelesen */
  alt?: readonly string[];
}

/** einheitlicher Schlüssel für neue Werte */
export const lokalSchluessel = (app: string, name: string) => `arch-tools:${app}:${name}`;

const EREIGNIS = 'arch-tools:lokal';

function melden(schluessel: string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EREIGNIS, { detail: schluessel }));
}

/** Rohtext eines Werts; `null`, wenn es ihn weder unter dem Schlüssel noch unter einem alten gibt */
export function lokalText(schluessel: string, o: LokalOptionen = {}): string | null {
  try {
    for (const k of [schluessel, ...(o.alt ?? [])]) {
      const v = localStorage.getItem(k);
      if (v !== null) return v;
    }
  } catch {
    // ohne Speicher gilt die Vorgabe
  }
  return null;
}

/** Rohtext schreiben; false, wenn der Speicher gesperrt oder voll ist (dann gilt der Wert nur für diese Sitzung) */
export function lokalTextSchreiben(schluessel: string, text: string): boolean {
  try {
    localStorage.setItem(schluessel, text);
  } catch {
    return false;
  }
  melden(schluessel);
  return true;
}

/**
 * JSON-Wert lesen: `aus` prüft den Inhalt und liefert für `null` (nichts gespeichert oder kein gültiges JSON) die
 * Vorgabe. Wirft `aus` bei unerwartetem Inhalt, gilt ebenfalls die Vorgabe.
 */
export function lokalLesen<T>(schluessel: string, aus: (roh: unknown) => T, o: LokalOptionen = {}): T {
  const text = lokalText(schluessel, o);
  if (text === null) return aus(null);
  try {
    return aus(JSON.parse(text) as unknown);
  } catch {
    return aus(null);
  }
}

/** Wert als JSON schreiben; false, wenn der Speicher gesperrt oder voll ist */
export function lokalSchreiben(schluessel: string, wert: unknown): boolean {
  return lokalTextSchreiben(schluessel, JSON.stringify(wert));
}

/** Wert entfernen, auch unter den alten Schlüsseln – sonst gälte der alte Wert wieder */
export function lokalLoeschen(schluessel: string, o: LokalOptionen = {}): void {
  try {
    for (const k of [schluessel, ...(o.alt ?? [])]) localStorage.removeItem(k);
  } catch {
    // ohne Speicher gibt es nichts zu entfernen
  }
  melden(schluessel);
}

/** Änderungen eines Schlüssels verfolgen (dieses Fenster, andere Fenster und Tabs); liefert das Abmelden */
export function lokalBeobachten(schluessel: string, f: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const hier = (e: Event) => {
    if ((e as CustomEvent<string>).detail === schluessel) f();
  };
  // key === null: der Speicher wurde ganz geleert
  const anderswo = (e: StorageEvent) => {
    if (e.key === null || e.key === schluessel) f();
  };
  window.addEventListener(EREIGNIS, hier);
  window.addEventListener('storage', anderswo);
  return () => {
    window.removeEventListener(EREIGNIS, hier);
    window.removeEventListener('storage', anderswo);
  };
}

/**
 * JSON-Wert im Render mit Setzer (`null` entfernt ihn). Ohne Speicher gilt die Wahl bis zum Schließen. `aus` wie bei
 * `lokalLesen`; es darf bei jedem Render neu entstehen.
 */
export function useLokal<T>(schluessel: string, aus: (roh: unknown) => T, o: LokalOptionen = {}): [T, (wert: T | null) => void] {
  const jetzt = useRef({ aus, o });
  jetzt.current = { aus, o };
  const lesen = () => lokalLesen(schluessel, jetzt.current.aus, jetzt.current.o);
  const [stand, setStand] = useState(() => ({ schluessel, wert: lesen() }));
  // anderer Schlüssel: sofort dessen Wert, nicht erst nach dem nächsten Zeichnen
  const gilt = stand.schluessel === schluessel ? stand.wert : lesen();
  useEffect(() => {
    const neu = () => setStand({ schluessel, wert: lokalLesen(schluessel, jetzt.current.aus, jetzt.current.o) });
    neu();
    return lokalBeobachten(schluessel, neu);
  }, [schluessel]);
  const setzen = useCallback(
    (wert: T | null) => {
      if (wert === null) lokalLoeschen(schluessel, jetzt.current.o);
      else lokalSchreiben(schluessel, wert);
      // auch ohne Speicher sofort zeigen
      setStand({ schluessel, wert: wert === null ? jetzt.current.aus(null) : wert });
    },
    [schluessel],
  );
  return [gilt, setzen];
}
