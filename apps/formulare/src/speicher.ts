/**
 * Kleine gemeinsame Helfer: Werte je Rechner im lokalen Speicher (über `platform/lokal` des Kerns) und Byte-Vergleich.
 * Was fürs Büro gilt, steht nicht hier, sondern im gemeinsamen Einstellungsspeicher (`formulareKonfig.ts`).
 */

import { lokalLesen, lokalLoeschen, lokalSchreiben } from '@core/platform/lokal';

/** Wert aus dem lokalen Speicher (JSON, ungeprüft); fehlt er oder ist er unlesbar: `vorgabe` */
export const lesen = <T>(schluessel: string, vorgabe: T): T => lokalLesen(schluessel, (roh) => (roh === null ? vorgabe : (roh as T)));

/** Wert in den lokalen Speicher (JSON); liefert, ob es gelang (voller oder fehlender Speicher: false) */
export const schreiben = lokalSchreiben;

/** Wert aus dem lokalen Speicher nehmen (ohne Speicher gibt es nichts zu löschen) */
export const entfernen = (schluessel: string): void => lokalLoeschen(schluessel);

/** Gleicher Inhalt Byte für Byte? */
export const bytesGleich = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
