import { useMemo, useSyncExternalStore } from 'react';
import type { AllgemeineEinstellungen, Benutzer } from './konfig';
import { allgemeinAus, benutzerAus, konfigBeobachten, konfigLesen, konfigNeuLesen, konfigStand } from './konfig';

/**
 * Einstellungsbereiche im Render: einmal je Fenster gelesen und gemeinsam gehalten. Sie folgen jeder Änderung – aus
 * diesem Fenster, anderen Tabs, nach dem Zurückkehren auch von anderen Rechnern – und einem Wechsel des Speicherorts.
 */

export interface BereichStand<T> {
  /** abgeleiteter Wert; solange nichts gelesen ist, aus `null` (die Vorgaben) */
  wert: T;
  /** wenigstens einmal gelesen */
  geladen: boolean;
  /** letzter Lesefehler; `wert` ist dann der zuletzt gelesene Stand bzw. die Vorgabe – nicht als „nichts eingestellt“ deuten */
  fehler: string | null;
}

interface Roh {
  roh: unknown;
  geladen: boolean;
  fehler: string | null;
}
interface Eintrag {
  stand: Roh;
  hoerer: Set<() => void>;
  abonnieren: (f: () => void) => () => void;
  lesen: () => Promise<void>;
}

const eintraege = new Map<string, Eintrag>();

function eintragZu(bereich: string): Eintrag {
  const da = eintraege.get(bereich);
  if (da) return da;
  let lauf = 0;
  const setzen = (stand: Roh) => {
    const alt = e.stand;
    // unverändert: dieselben Rohdaten behalten, damit nichts neu zeichnet
    if (alt.geladen === stand.geladen && alt.fehler === stand.fehler && konfigStand(alt.roh) === konfigStand(stand.roh)) return;
    e.stand = stand;
    e.hoerer.forEach((f) => f());
  };
  const e: Eintrag = {
    stand: { roh: null, geladen: false, fehler: null },
    hoerer: new Set(),
    lesen: async () => {
      const nr = ++lauf;
      try {
        const roh = await konfigLesen(bereich);
        // nur das letzte Lesen gilt – ein älteres überholt kein neueres
        if (nr === lauf) setzen({ roh, geladen: true, fehler: null });
      } catch (x) {
        if (nr === lauf) setzen({ ...e.stand, fehler: x instanceof Error ? x.message : String(x) });
      }
    },
    abonnieren: (f) => {
      // der erste Leser nach einer Pause: frisch lesen
      if (!e.hoerer.size) void e.lesen();
      e.hoerer.add(f);
      return () => void e.hoerer.delete(f);
    },
  };
  const neu = () => {
    if (e.hoerer.size) void e.lesen();
  };
  konfigBeobachten(bereich, neu);
  konfigNeuLesen(neu);
  eintraege.set(bereich, e);
  return e;
}

/**
 * Bereich im Render. `aus` leitet den Wert aus den Rohdaten ab (für `null` die Vorgaben) und muss eine feste Funktion
 * sein (auf Modulebene), nicht je Render neu.
 */
export function useKonfigBereich<T>(bereich: string, aus: (roh: unknown) => T): BereichStand<T> {
  const e = eintragZu(bereich);
  const stand = useSyncExternalStore(e.abonnieren, () => e.stand);
  const wert = useMemo(() => aus(stand.roh), [aus, stand.roh]);
  return useMemo(() => ({ wert, geladen: stand.geladen, fehler: stand.fehler }), [wert, stand]);
}

/** Bereich im Hintergrund neu lesen (z. B. „Erneut versuchen“ nach einem Lesefehler) */
export const konfigBereichNeuLesen = (bereich: string): Promise<void> => eintragZu(bereich).lesen();

/** gemeinsame Einstellungen aller Apps im Render */
export const useAllgemein = (): BereichStand<AllgemeineEinstellungen> => useKonfigBereich('allgemein', allgemeinAus);

/** Benutzer dieses Rechners im Render */
export const useBenutzer = (): BereichStand<Benutzer> => useKonfigBereich('benutzer', benutzerAus);
