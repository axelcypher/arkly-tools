import { useEffect, useRef } from 'react';

/**
 * Rückfrage des Browsers bzw. der Webansicht, bevor eine Seite mit ungespeicherten Änderungen neu geladen oder
 * geschlossen wird. Die eigenen Rückfragen der Apps (× der Titelleiste, Arkly) laufen davor und sind davon unabhängig.
 */

/** Schutz einrichten; `istGeaendert` wird erst beim Verlassen gefragt. Liefert die Abmeldung. */
export function schliessenSchutz(istGeaendert: () => boolean): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const pruefen = (e: BeforeUnloadEvent) => {
    if (istGeaendert()) e.preventDefault();
  };
  window.addEventListener('beforeunload', pruefen);
  return () => window.removeEventListener('beforeunload', pruefen);
}

/** Schutz, solange `geaendert` gilt – für die oberste Komponente einer App */
export function useSchliessenSchutz(geaendert: boolean): void {
  const stand = useRef(geaendert);
  stand.current = geaendert;
  useEffect(() => schliessenSchutz(() => stand.current), []);
}
