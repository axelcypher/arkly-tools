/** Beträge, Zahlen und Tage für Anzeige und Berichte – Schreibweise aus dem Kern; ohne Wert ein leerer Text */

import { datumText } from '@core/datum';
import { zahlText } from '@core/format';

const vorhanden = (n: number | null | undefined): n is number => n !== null && n !== undefined && Number.isFinite(n);

/** „1.234,50 €“ */
export const euro = (n: number | null | undefined): string => (vorhanden(n) ? `${zahlText(n)} €` : '');

/** Zahl mit festen Nachkommastellen, ohne Angabe so viele wie nötig (höchstens vier) */
export const zahlDE = (n: number | null | undefined, stellen?: number): string => (vorhanden(n) ? (stellen === undefined ? zahlText(n, 4, 0) : zahlText(n, stellen)) : '');

/** Tag einer Angabe JJJJ-MM-TT (auch mit Uhrzeit): „01.07.2026“; kein Datum: leer */
export const datumDE = (iso: string | undefined): string => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? datumText(iso.slice(0, 10)) : '');
