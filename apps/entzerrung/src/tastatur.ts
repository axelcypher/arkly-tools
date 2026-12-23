import { dialogOffen } from '@core/platform/eingabe';

/**
 * Wann die Tasten der Zeichenfläche greifen dürfen, die auch ein Bedienelement für sich braucht (Entf, Enter, Leertaste,
 * Rücktaste, Pos1): nicht, solange ein Dialog offen ist oder der Fokus auf einem Bedienelement liegt.
 */

/** Fokus in einem Eingabe- oder Bedienelement */
export function aufBedienelement(ziel: EventTarget | null): boolean {
  if (!(ziel instanceof Element)) return false;
  return !!ziel.closest('input, textarea, select, button, a[href], summary, [contenteditable="true"], [role="separator"], [role="button"], [tabindex]:not(.ef-overlay)');
}

export const kuerzelErlaubt = (e: KeyboardEvent) => !dialogOffen() && !aufBedienelement(e.target);
