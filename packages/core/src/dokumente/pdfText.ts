import { BREITEN } from './schriftbreiten';

/**
 * Text für selbst geschriebene PDFs in den Standardschriften (nicht eingebettet): Zeichensatz WinAnsi, Breiten nach den
 * AFM-Dateien von Adobe (Helvetica = Arial, Times = Times New Roman, Courier = Courier New) und Zeilenumbruch. Größen
 * gelten in der Einheit, die der Aufrufer für die Schriftgröße nimmt (Punkt, Pixel, Millimeter).
 */

export type Schriftfamilie = 'Helvetica' | 'Courier' | 'Times';

export interface PdfSchrift {
  familie?: Schriftfamilie;
  fett?: boolean;
  kursiv?: boolean;
  groesse: number;
}

/** Name der Standardschrift im PDF, z. B. „Helvetica-BoldOblique“ */
export function pdfSchriftname(s: Omit<PdfSchrift, 'groesse'>): string {
  const { familie = 'Helvetica', fett, kursiv } = s;
  if (familie === 'Times') return fett && kursiv ? 'Times-BoldItalic' : fett ? 'Times-Bold' : kursiv ? 'Times-Italic' : 'Times-Roman';
  return familie + (fett && kursiv ? '-BoldOblique' : fett ? '-Bold' : kursiv ? '-Oblique' : '');
}

/** Windows-1252 für die PDF (WinAnsiEncoding) außerhalb von Latin-1 */
const SONDER: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

/** Byte in Windows-1252; undefined, wenn es das Zeichen dort nicht gibt */
export function winAnsiByte(c: string): number | undefined {
  if (SONDER[c] !== undefined) return SONDER[c];
  if (c === '\t') return 0x20;
  const k = c.codePointAt(0)!;
  return k >= 0x20 && k < 0x100 && !(k >= 0x7f && k < 0xa0) ? k : undefined;
}

/** Bytes in WinAnsi; Unbekanntes wird zu „?“ */
export const winAnsi = (s: string): number[] => [...s].map((c) => winAnsiByte(c) ?? 0x3f);

/**
 * Text, wie er in die PDF kommt: zusammengesetzte Zeichen (a + Trema → ä); Striche und Leerzeichen, die nur in der
 * Schreibweise anders sind (geschützter Bindestrich, schmales Leerzeichen), in der üblichen; Unsichtbares weg
 */
export const pdfText = (s: string): string =>
  s
    .normalize('NFC')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\u2212/g, '–')
    .replace(/[\u2000-\u200a\u202f\u205f]/g, ' ')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '');

/** Text als PDF-Zeichenkette „(…)“ in WinAnsi, Klammern und Sonderzeichen maskiert */
export function pdfZeichenkette(s: string): string {
  const innen = winAnsi(s).map((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? `\\${String.fromCharCode(b)}` : b < 0x20 || b > 0x7e ? `\\${b.toString(8).padStart(3, '0')}` : String.fromCharCode(b)));
  return `(${innen.join('')})`;
}

/** Breite eines Textes in der Einheit der Schriftgröße */
export function textBreite(s: string, schrift: PdfSchrift): number {
  const tabelle = schrift.familie === 'Courier' ? null : BREITEN[pdfSchriftname(schrift)];
  let summe = 0;
  for (const b of winAnsi(s)) summe += tabelle ? (tabelle[b - 32] ?? 0) : 600;
  return (summe / 1000) * schrift.groesse;
}

/**
 * Zeilen umbrechen wie der Browser: an Leerzeichen, zu lange Wörter an beliebiger Stelle; vorhandene Umbrüche bleiben.
 * `messen` liefert die Breite eines Textes, z. B. `(t) => textBreite(t, schrift)`.
 */
export function zeilenUmbrechen(s: string, breite: number, messen: (t: string) => number): string[] {
  const out: string[] = [];
  const passt = (t: string) => messen(t) <= breite + 0.01;
  for (const absatz of s.split(/\r\n|\r|\n/)) {
    let zeile = '';
    for (const wort of absatz.split(/(?<= )/)) {
      if (zeile && !passt((zeile + wort).trimEnd())) {
        out.push(zeile.trimEnd());
        zeile = '';
      }
      zeile += wort;
      // ein einzelnes Wort, das nicht in die Zeile passt: zeichenweise teilen (nicht mitten in einem Emoji)
      while (!passt(zeile.trimEnd())) {
        const zeichen = [...zeile];
        if (zeichen.length < 2) break;
        let n = zeichen.length - 1;
        while (n > 1 && !passt(zeichen.slice(0, n).join(''))) n--;
        out.push(zeichen.slice(0, n).join(''));
        zeile = zeichen.slice(n).join('');
      }
    }
    out.push(zeile.trimEnd());
  }
  return out;
}
