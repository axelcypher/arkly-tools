import type { PDFRawStream } from 'pdf-lib';
import { decodePDFRawStream, PDFArray, PDFDocument } from 'pdf-lib';

/** Texte je Seite mit ihrer Grundlinie in mm von oben – für Tests der mit pdf-lib erzeugten Dokumente (Standardschriften) */
export async function pdfTexte(pdf: Uint8Array): Promise<{ text: string; y: number }[][]> {
  const d = await PDFDocument.load(pdf);
  const lateinisch = new TextDecoder('latin1');
  return d.getPages().map((p) => {
    const c = p.node.Contents()!;
    const stroeme = c instanceof PDFArray ? c.asArray().map((r) => d.context.lookup(r)) : [c];
    const inhalt = stroeme.map((s) => lateinisch.decode(decodePDFRawStream(s as PDFRawStream).decode())).join('\n');
    return [...inhalt.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm\s*<([0-9A-F]*)> Tj/g)].map((m) => ({
      text: lateinisch.decode(Uint8Array.from(m[2].match(/../g) ?? [], (h) => parseInt(h, 16))),
      y: (p.getHeight() - Number(m[1])) / (72 / 25.4),
    }));
  });
}
