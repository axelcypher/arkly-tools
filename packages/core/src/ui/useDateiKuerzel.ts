import { useEffect, useRef } from 'react';
import { dialogOffen, eingabeAbschliessen, istEingabeZiel } from '../platform/eingabe';

/** Aktionen der Kürzel; was fehlt, bleibt ungenutzt – Strg+S, O, N und P bekommt der Browser trotzdem nie */
export interface DateiKuerzel {
  /** Strg+N */
  neu?: () => void;
  /** Strg+O */
  oeffnen?: () => void;
  /** Strg+S */
  speichern?: () => void;
  /** Strg+Umschalt+S; ohne eigene Aktion wird gespeichert */
  speichernUnter?: () => void;
  /** Strg+P */
  drucken?: () => void;
  /** Strg+Z – in einem Textfeld gehört die Taste dem Feld */
  rueckgaengig?: () => void;
  /** Strg+Y und Strg+Umschalt+Z */
  wiederholen?: () => void;
  /**
   * Verlauf auch, während der Fokus in einem Eingabefeld steht (Tabellen, die jede Eingabe sofort übernehmen).
   * `'ohneVerlassen'`: das Feld behält dabei den Fokus – wenn sein Verlassen selbst einen Schritt auslösen kann
   */
  verlaufImFeld?: boolean | 'ohneVerlassen';
  /** `false`: keine Aktion ausführen (z. B. auf der Startseite); die Browserbefehle bleiben trotzdem abgefangen */
  aktiv?: boolean;
}

/** Browserbefehle, die in den Apps nie durchkommen: Seite speichern, Datei öffnen, neues Fenster, Seite drucken */
const BROWSERBEFEHLE = ['s', 'o', 'n', 'p'];
/** nur abgefangen, nicht ausgeführt: ein zweiter Aufruf des Hooks (oder die Druckansicht) darf die Taste noch nutzen */
const nurAbgefangen = new WeakSet<Event>();

/**
 * Tastenkürzel der Dateibefehle und des Verlaufs, in allen Apps gleich. Hinter Dialogen, Druckansicht und Menüs ruhen
 * sie; Strg+S, O, N und P lösen nie die Browserbefehle aus, auch ohne Aktion in der App. Vor Dateibefehlen wird eine laufende Eingabe
 * übernommen (`eingabeAbschliessen`), damit der letzte Wert mitgespeichert wird.
 */
export function useDateiKuerzel(kuerzel: DateiKuerzel): void {
  const ref = useRef(kuerzel);
  ref.current = kuerzel;
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      const k = ref.current;
      if ((e.defaultPrevented && !nurAbgefangen.has(e)) || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.key.toLowerCase();
      if (BROWSERBEFEHLE.includes(t) && (t === 's' || !e.shiftKey)) {
        e.preventDefault();
        nurAbgefangen.add(e);
      }
      if (k.aktiv === false) return;
      const datei = t === 's' ? (e.shiftKey ? (k.speichernUnter ?? k.speichern) : k.speichern) : e.shiftKey ? undefined : t === 'o' ? k.oeffnen : t === 'n' ? k.neu : t === 'p' ? k.drucken : undefined;
      if (datei) {
        // gedrückt gehalten: einmal genügt (sonst öffnete sich ein Dateidialog je Wiederholung)
        if (e.repeat || dialogOffen()) return;
        nurAbgefangen.delete(e);
        eingabeAbschliessen();
        datei();
        return;
      }
      const verlauf = t === 'z' ? (e.shiftKey ? k.wiederholen : k.rueckgaengig) : t === 'y' && !e.shiftKey ? k.wiederholen : undefined;
      if (!verlauf || dialogOffen() || (!k.verlaufImFeld && istEingabeZiel(e.target))) return;
      e.preventDefault();
      if (k.verlaufImFeld === true) eingabeAbschliessen();
      verlauf();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);
}
