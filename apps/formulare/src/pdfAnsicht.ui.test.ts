// @vitest-environment happy-dom
/** PDF-Ansicht nach Speichern und „Verwerfen“: Bis die neue Fassung eingelesen ist, nimmt sie keine Eingaben an. */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PdfAnsicht } from './components/dokumente/PdfAnsicht';
import type { OffeneDatei } from './store';
import { useFormulare } from './store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** nachgebildetes pdf.js-Dokument: merkt sich nur, ob es geschlossen ist */
interface Dok {
  nr: number;
  geschlossen: boolean;
  numPages: number;
  annotationStorage: { onSetModified?: () => void; onResetModified?: () => void };
  getPage: () => Promise<unknown>;
  /** hält das Lesen der Seiten auf */
  tor?: Promise<void>;
}
const pdf = vi.hoisted(() => ({ doks: [] as Dok[], oeffnen: [] as { fertig: () => void; fehler: (e: Error) => void }[] }));
vi.mock('@core/ui/Rueckfrage', async (original) => ({ ...(await original<typeof import('@core/ui/Rueckfrage')>()), bestaetigen: async () => true }));
vi.mock('@core/platform/pdfjs', async (original) => ({
  ...(await original<typeof import('@core/platform/pdfjs')>()),
  pdfjs: async () => ({}),
  pdfOeffnen: () =>
    new Promise((fertig, fehler) => {
      const d: Dok = {
        nr: pdf.doks.length,
        geschlossen: false,
        numPages: 1,
        annotationStorage: {},
        getPage: async () => (await d.tor, { getViewport: () => ({ width: 600, height: 800 }), rotate: 0 }),
      };
      pdf.doks.push(d);
      pdf.oeffnen.push({ fertig: () => fertig(d), fehler });
    }),
  pdfSchliessen: async (d: Dok) => void (d.geschlossen = true),
}));
vi.mock('./dokumente/pdf', async (original) => ({ ...(await original<typeof import('./dokumente/pdf')>()), pdfFelder: async () => [{}] }));

const datei = (bytes: number[]): OffeneDatei => ({ root: 'C:/P', pfad: 'a.pdf', name: 'a.pdf', art: 'pdf', bytes: new Uint8Array(bytes), inOffice: false, stand: 1 });
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const zeige = (d: OffeneDatei) => act(async () => root.render(createElement(PdfAnsicht, { datei: d })));
const fertig = (i: number) => act(async () => pdf.oeffnen[i].fertig());
const flaeche = () => host.querySelector<HTMLElement>('.pdf-flaeche')!;
const knopf = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const verwerfen = async () => {
  await act(async () => pdf.doks.at(-1)!.annotationStorage.onSetModified!());
  await act(async () => knopf('Verwerfen').click());
};

beforeEach(() => {
  pdf.doks = [];
  pdf.oeffnen = [];
  useFormulare.setState({ dateiEntwuerfe: {}, datei: null });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

it('neue Fassung (gespeichert): Fläche und Werkzeuge ruhen, bis sie eingelesen ist', async () => {
  await zeige(datei([1]));
  await fertig(0);
  expect(flaeche().hasAttribute('inert')).toBe(false);
  expect(knopf('Text').disabled).toBe(false);
  await zeige(datei([2]));
  // das alte Dokument ist geschlossen, seine Seite noch zu sehen
  expect(pdf.doks[0].geschlossen).toBe(true);
  expect(host.querySelectorAll('.pdf-seite')).toHaveLength(1);
  expect(flaeche().hasAttribute('inert')).toBe(true);
  expect(knopf('Text').disabled).toBe(true);
  expect(knopf('Neu laden').disabled).toBe(true);
  expect(host.textContent).toContain('PDF wird gelesen …');
  await fertig(1);
  expect(flaeche().hasAttribute('inert')).toBe(false);
  expect(knopf('Text').disabled).toBe(false);
});

it('„Verwerfen“ ebenso; das geschlossene Dokument macht die PDF nicht wieder „geändert“', async () => {
  await zeige(datei([1]));
  await fertig(0);
  await verwerfen();
  expect(flaeche().hasAttribute('inert')).toBe(true);
  await act(async () => pdf.doks[0].annotationStorage.onSetModified!());
  expect(useFormulare.getState().dateiEntwuerfe).toEqual({});
  await fertig(1);
  expect(flaeche().hasAttribute('inert')).toBe(false);
});

it('ein überholtes Einlesen, das später fertig wird, ersetzt das neuere nicht', async () => {
  await zeige(datei([1]));
  let weiter: () => void = () => undefined;
  pdf.doks[0].tor = new Promise((r) => (weiter = r));
  await fertig(0);
  await zeige(datei([2]));
  await fertig(1);
  await act(async () => weiter());
  expect(pdf.doks[0].geschlossen).toBe(true);
  expect(pdf.doks[1].geschlossen).toBe(false);
  expect(flaeche().hasAttribute('inert')).toBe(false);
});

it('lässt sich die neue Fassung nicht lesen: gesperrt mit Grund, „Neu laden“ geht', async () => {
  await zeige(datei([1]));
  await fertig(0);
  await zeige(datei([2]));
  await act(async () => pdf.oeffnen[1].fehler(new Error('beschädigt')));
  expect(flaeche().hasAttribute('inert')).toBe(true);
  expect(host.textContent).toContain('Die PDF lässt sich nicht anzeigen: beschädigt');
  expect(knopf('Neu laden').disabled).toBe(false);
});
