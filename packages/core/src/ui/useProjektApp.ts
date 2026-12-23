import { useEffect, useRef } from 'react';
import { schliessenSchutz } from '../platform/schliessenSchutz';
import type { DateiKuerzel } from './useDateiKuerzel';
import { useDateiKuerzel } from './useDateiKuerzel';
import { useEntwurf } from './entwurf';

/** Fenstertitel: „• Projekt – APP“, der Punkt steht nur bei ungespeicherten Änderungen */
export const fensterTitel = (app: string, name?: string | null, geaendert = false): string => `${geaendert ? '• ' : ''}${name?.trim() ? `${name.trim()} – ` : ''}${app}`;

export interface ProjektAppOptionen {
  /** angezeigter Name der App (z. B. aus `APP_NAMEN`) */
  app: string;
  /** Name des offenen Projekts; ohne = nur der Name der App */
  name?: string | null;
  geaendert: boolean;
  /**
   * Schutz vor dem Schließen einrichten: wird einmal aufgerufen, bekommt eine Abfrage des aktuellen Stands und liefert
   * die Abmeldung. Vorgabe: `schliessenSchutz` (Rückfrage der Webansicht); `false` schaltet ihn ab.
   */
  schutz?: ((istGeaendert: () => boolean) => void | (() => void)) | false;
  /** Tastenkürzel, siehe `useDateiKuerzel` */
  kuerzel?: DateiKuerzel;
}

/**
 * Rahmen einer Projekt-App: Fenstertitel, Schutz vor dem Schließen und Tastenkürzel. Liefert `geaendert`
 * einschließlich einer begonnenen, noch nicht übernommenen Eingabe – für Titelleiste und Speichern-Knopf.
 */
export function useProjektApp({ app, name, geaendert, schutz = schliessenSchutz, kuerzel }: ProjektAppOptionen): boolean {
  const entwurf = useEntwurf((s) => s.offen);
  const offen = geaendert || entwurf;
  const stand = useAktuell(offen);
  useEffect(() => {
    document.title = fensterTitel(app, name, offen);
  }, [app, name, offen]);
  const einrichten = useAktuell(schutz);
  const mitSchutz = !!schutz;
  useEffect(() => {
    if (!mitSchutz) return;
    const f = einrichten.current;
    return (f && f(() => stand.current)) || undefined;
  }, [mitSchutz, einrichten, stand]);
  useDateiKuerzel(kuerzel ?? { aktiv: false });
  return offen;
}

function useAktuell<T>(wert: T) {
  const ref = useRef(wert);
  ref.current = wert;
  return ref;
}
