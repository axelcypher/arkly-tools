import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';

/**
 * pdf.js für alle Apps – erst bei Bedarf geladen, einmal je Programm. Verwendet wird der „legacy“-Build: Der
 * Standard-Build setzt sehr neue JS-Funktionen voraus, die ältere WebView2-Versionen noch nicht haben.
 */

export type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
export type { PDFDocumentProxy };

/** 1 PDF-Punkt = 1/72 Zoll in Metern */
export const METER_JE_PUNKT = 0.0254 / 72;

let geladen: Promise<PdfJs> | null = null;

/** pdf.js laden (im Browser mit Worker; ohne Worker – Tests – im selben Thread) */
export function pdfjs(): Promise<PdfJs> {
  geladen ??= (async () => {
    const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    if (typeof window !== 'undefined' && typeof Worker !== 'undefined' && !lib.GlobalWorkerOptions.workerSrc)
      lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
    return lib;
  })().catch((e) => {
    // nicht dauerhaft gescheitert: der nächste Aufruf versucht es neu
    geladen = null;
    throw e;
  });
  return geladen;
}

/** PDF öffnen; die Bytes des Aufrufers bleiben erhalten (pdf.js übernimmt sonst den Puffer). Danach `pdfSchliessen`. */
export async function pdfOeffnen(bytes: Uint8Array | ArrayBuffer): Promise<PDFDocumentProxy> {
  const lib = await pdfjs();
  const daten = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes.slice(0));
  return lib.getDocument({ data: daten, enableXfa: false }).promise;
}

/** Dokument schließen und den Worker freigeben */
export const pdfSchliessen = (doc: PDFDocumentProxy): Promise<void> => doc.loadingTask.destroy();

/** Maßstab (Bildpunkte je PDF-Punkt), mit dem eine Seite höchstens `maxPixel` lang und höchstens `dpi` fein wird */
export const pdfMassstab = (breitePt: number, hoehePt: number, maxPixel: number, dpi = 300): number => Math.min(dpi / 72, maxPixel / Math.max(breitePt, hoehePt));

export interface PdfSeitenbild {
  /** PNG als Data-URL */
  dataUrl: string;
  breite: number;
  hoehe: number;
  /** Meter je Bildpunkt beim Maßstab 1:1 – mal M für einen Plan im Maßstab 1:M */
  meterJePixel: number;
}

/** Seite (ab 1) als Bild auf weißem Grund, z. B. als Planunterlage */
export async function pdfSeiteAlsBild(doc: PDFDocumentProxy, seite: number, o: { maxPixel: number; dpi?: number }): Promise<PdfSeitenbild> {
  const s = await doc.getPage(seite);
  const basis = s.getViewport({ scale: 1 });
  const scale = pdfMassstab(basis.width, basis.height, o.maxPixel, o.dpi);
  const viewport = s.getViewport({ scale });
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await s.render({ canvas, viewport, background: '#ffffff' }).promise;
    return { dataUrl: canvas.toDataURL('image/png'), breite: canvas.width, hoehe: canvas.height, meterJePixel: METER_JE_PUNKT / scale };
  } finally {
    // Speicher der Bildfläche sofort freigeben (große Pläne: mehrere hundert MB)
    canvas.width = 0;
    canvas.height = 0;
  }
}
