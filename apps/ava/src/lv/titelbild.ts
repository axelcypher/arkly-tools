/**
 * Bild auf dem Deckblatt der LV-PDF (Stil „Modern“): eine Angabe je Projekt in der Projektdatei (`ava.lvTitelbild`),
 * damit es für alle im Büro gilt – nicht in der LV-Datei, deren Format es nicht kennt. Liegt das Bild im Projektordner,
 * steht der Pfad relativ dazu (auf jedem Rechner gleich), sonst vollständig. Ein leerer Text heißt „ohne Bild gewählt“.
 *
 * Früher stand der Pfad nur auf dem Rechner (localStorage); er wird übernommen, solange im Projekt nichts gewählt ist.
 */

import { lokalText } from '@core/platform/lokal';
import { istPfad, relativ, verbinde } from '@core/platform/pfade';
import type { AvaProjekt } from '../avaDaten';

/** früherer Schlüssel je Projektordner – nur noch gelesen */
const ALT = 'fabrio:lv-pdf-bild:';

const absolut = (pfad: string) => /^([a-z]:[\\/]|[\\/])/i.test(pfad);

/** Angabe für die Projektdatei: im Projektordner relativ („/“ getrennt) */
export const titelbildAngabe = (ordner: string, pfad: string): string => (ordner && istPfad(pfad) && relativ(ordner, pfad)) || pfad;

/** vollständiger Pfad zum Lesen; '' = ohne Bild */
export function titelbildPfad(ordner: string, ava: Pick<AvaProjekt, 'lvTitelbild'>): string {
  const wert = ava.lvTitelbild ?? titelbildAlt(ordner) ?? '';
  return !wert || absolut(wert) || !ordner ? wert : verbinde(ordner, wert);
}

/** auf diesem Rechner gemerktes Bild der früheren Fassung */
export const titelbildAlt = (ordner: string): string | undefined => (ordner && lokalText(ALT + ordner)) || undefined;

/** Angabe setzen; ohne Pfad bleibt „ohne Bild“ vermerkt, sonst gälte der frühere Wert wieder */
export const mitTitelbild = (a: AvaProjekt, ordner: string, pfad: string): AvaProjekt => ({ ...a, lvTitelbild: titelbildAngabe(ordner, pfad) });

/** früheren Wert übernehmen – nur, wenn im (frisch gelesenen) Projekt noch nichts gewählt ist */
export const mitAltemTitelbild = (a: AvaProjekt, ordner: string): AvaProjekt => {
  const alt = titelbildAlt(ordner);
  return a.lvTitelbild === undefined && alt ? mitTitelbild(a, ordner, alt) : a;
};
