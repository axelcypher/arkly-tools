/**
 * Datum und Uhrzeit für Anzeige und Projektdaten – überall im lokalen Kalender. Bewusst ohne Umweg über UTC:
 * `new Date('2026-07-01')` gilt als Mitternacht UTC und ergäbe westlich von Greenwich den Vortag, `toISOString()` kurz
 * nach Mitternacht deutscher Zeit ebenfalls.
 *
 * Datum in Dateinamen (Namensschema, FORMA) und in Austauschformaten (GAEB, IFC, .frmsjf) folgt deren eigenen Regeln
 * und gehört nicht hierher.
 */

const zwei = (n: number) => String(n).padStart(2, '0');
const TAG = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Tag im lokalen Kalender als JJJJ-MM-TT; ohne Angabe heute */
export function heuteIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

/** Date, Zeitstempel (ms) oder ISO-Text als Date; ein reiner Tag ist Mitternacht Ortszeit. Ungültig: null */
export function alsDatum(d: Date | string | number): Date | null {
  // nur ISO-Texte: „Juli 2026“ ist kein Tag, auch wenn Date daraus den 1. Juli machte
  if (typeof d === 'string' && !/^\d{4}-\d{2}-\d{2}(T|$)/.test(d.trim())) return null;
  const tag = typeof d === 'string' ? TAG.exec(d.trim()) : null;
  const x = tag ? new Date(Number(tag[1]), Number(tag[2]) - 1, Number(tag[3])) : new Date(d);
  // „2026-02-31“ rechnete Date stillschweigend in den März um
  if (tag && x.getDate() !== Number(tag[3])) return null;
  return Number.isNaN(x.getTime()) ? null : x;
}

const anzeige = (d: Date | string | number, f: (x: Date) => string): string => {
  const x = alsDatum(d);
  return x ? f(x) : typeof d === 'string' ? d : '';
};

/** „01.07.2026“ (zweistellig, wie im Druckkopf); kein Datum: der Text unverändert */
export const datumText = (d: Date | string | number): string => anzeige(d, (x) => `${zwei(x.getDate())}.${zwei(x.getMonth() + 1)}.${x.getFullYear()}`);

/** „14:05“ */
export const uhrzeit = (d: Date | string | number): string => anzeige(d, (x) => `${zwei(x.getHours())}:${zwei(x.getMinutes())}`);

/** „01.07.2026, 14:05“ */
export const datumZeit = (d: Date | string | number): string => anzeige(d, (x) => `${datumText(x)}, ${uhrzeit(x)}`);

/** Zeitpunkt für Listen: heute „14:05“, sonst „01.07.2026, 14:05“ */
export const zeitpunkt = (d: Date | string | number, jetzt: Date = new Date()): string => anzeige(d, (x) => (heuteIso(x) === heuteIso(jetzt) ? `heute ${uhrzeit(x)}` : datumZeit(x)));

/** „260701“ (JJMMTT); kein Datum: '' */
export function jjmmtt(d: Date | string | number = new Date()): string {
  const x = alsDatum(d);
  return x ? `${zwei(x.getFullYear() % 100)}${zwei(x.getMonth() + 1)}${zwei(x.getDate())}` : '';
}
