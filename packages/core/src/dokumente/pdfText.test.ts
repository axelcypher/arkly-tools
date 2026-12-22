import { describe, expect, it } from 'vitest';
import { pdfSchriftname, pdfText, pdfZeichenkette, textBreite, winAnsi, zeilenUmbrechen } from './pdfText';

describe('Text für PDFs in Standardschriften', () => {
  it('WinAnsi, Maskierung, Schreibweisen', () => {
    expect(winAnsi('ä€–ł\u0085')).toEqual([0xe4, 0x80, 0x96, 0x3f, 0x3f]);
    expect(pdfZeichenkette('(a\\b) ü')).toBe('(\\(a\\\\b\\) \\374)');
    expect(pdfText('a\u0308\u2011x\u202fy\u200b\u2212')).toBe('ä-x y–');
  });

  it('Breiten nach den AFM-Dateien', () => {
    expect(textBreite('Wi', { groesse: 10 })).toBeCloseTo((944 + 222) / 100, 6);
    expect(textBreite('Wi', { groesse: 10, familie: 'Courier' })).toBe(12);
    expect(pdfSchriftname({ familie: 'Times', kursiv: true })).toBe('Times-Italic');
    expect(pdfSchriftname({ fett: true, kursiv: true })).toBe('Helvetica-BoldOblique');
  });

  it('Umbruch an Leerzeichen, zu lange Wörter zeichenweise, leere Zeilen bleiben', () => {
    const je1 = (t: string) => t.length;
    expect(zeilenUmbrechen('eins zwei drei\n\nvier', 9, je1)).toEqual(['eins zwei', 'drei', '', 'vier']);
    expect(zeilenUmbrechen('ab Donaudampf x', 5, je1)).toEqual(['ab', 'Donau', 'dampf', 'x']);
    // schmaler als ein Zeichen: endet trotzdem
    expect(zeilenUmbrechen('abc', 0.5, je1)).toEqual(['a', 'b', 'c']);
  });
});
