import { describe, expect, it } from 'vitest';
import { pdfMassstab, pdfOeffnen, pdfSchliessen } from './pdfjs';

/** kleinstes gültiges PDF mit einer Seite von 200 × 100 pt */
function pdf(): Uint8Array {
  const teile = ['1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n', '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n', '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\n'];
  let s = '%PDF-1.4\n';
  const orte = teile.map((t) => {
    const ort = s.length;
    s += t;
    return ort;
  });
  const xref = s.length;
  s += `xref\n0 4\n0000000000 65535 f \n${orte.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 4/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(s);
}

describe('pdf.js gemeinsam', () => {
  it('öffnet und schließt; die Bytes des Aufrufers bleiben erhalten', async () => {
    const bytes = pdf();
    const laenge = bytes.length;
    for (const eingabe of [bytes, bytes.buffer as ArrayBuffer]) {
      const doc = await pdfOeffnen(eingabe);
      expect(doc.numPages).toBe(1);
      expect((await doc.getPage(1)).getViewport({ scale: 1 })).toMatchObject({ width: 200, height: 100 });
      await pdfSchliessen(doc);
    }
    expect(bytes.length).toBe(laenge);
  });

  it('Maßstab: höchstens 300 dpi, große Pläne auf die Kantenlänge begrenzt', () => {
    expect(pdfMassstab(595, 842, 7000)).toBeCloseTo(300 / 72, 6);
    expect(pdfMassstab(2384, 3370, 7000) * 3370).toBeCloseTo(7000, 6);
  });
});
