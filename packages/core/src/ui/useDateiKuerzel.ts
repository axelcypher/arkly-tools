import { useEffect, useRef } from 'react';
import { dialogOffen, eingabeAbschliessen, istEingabeZiel } from '../platform/eingabe';

/** Aktionen der Kürzel; was fehlt, bleibt ungenutzt (der Browser bekommt es trotzdem nicht, siehe unten) */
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
  /** Kürzel ganz abschalten (z. B. auf der Startseite) */
  aktiv?: boolean;
}

/**
 * Tastenkürzel der Dateibefehle und des Verlaufs, in allen Apps gleich. Hinter Dialogen, Druckansicht und Menüs ruhen
 * sie; Strg+S, O, N und P lösen dort auch nicht die Browserbefehle aus. Vor Dateibefehlen wird eine laufende Eingabe
 * übernommen (`eingabeAbschliessen`), damit der letzte Wert mitgespeichert wird.
 */
export function useDateiKuerzel(kuerzel: DateiKuerzel): void {
  const ref = useRef(kuerzel);
  ref.current = kuerzel;
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      const k = ref.current;
      if (k.aktiv === false || e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.key.toLowerCase();
      const datei = t === 's' ? (e.shiftKey ? (k.speichernUnter ?? k.speichern) : k.speichern) : e.shiftKey ? undefined : t === 'o' ? k.oeffnen : t === 'n' ? k.neu : t === 'p' ? k.drucken : undefined;
      if (datei || t === 's') {
        e.preventDefault();
        // gedrückt gehalten: einmal genügt (sonst öffnete sich ein Dateidialog je Wiederholung)
        if (!datei || e.repeat || dialogOffen()) return;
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
