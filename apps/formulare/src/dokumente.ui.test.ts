// @vitest-environment happy-dom
import ExcelJS from 'exceljs';
import { strToU8, zipSync } from 'fflate';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { SpeicherDateisystem } from './dateisystem';
import { docxLesen } from './dokumente/docx';
import { xlsxLesen } from '@core/dokumente/xlsx';
import { cp1252Schreiben } from './forma/cp1252';
import { useFormulare } from './store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORDNER = 'Z:/Projekte/BS9 Musterstraße 9';
const MAPPE = `${ORDNER}/Berechnungen/Flächen.xlsx`;
const BRIEF = `${ORDNER}/Berechnungen/Baubeschreibung.docx`;

async function mappe(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Flächen');
  ws.getCell('A1').value = 'Raum';
  ws.getCell('B1').value = 'Fläche';
  ws.getCell('A2').value = 'Wohnen';
  ws.getCell('B2').value = 24.5;
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

function brief(): Uint8Array {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    '_rels/.rels': strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Bauherr: Max Mustermann</w:t></w:r></w:p></w:body></w:document>`),
  });
}

let ds: SpeicherDateisystem;
let root: ReturnType<typeof createRoot> | null = null;

beforeEach(async () => {
  localStorage.clear();
  ds = new SpeicherDateisystem({ benutzer: 't.test', computer: 'HELEN', prozess: 4242 });
  ds.dateien.set('C:/FORMA/BS9/001-Muster.frmsjf', new Uint8Array([1]));
  ds.dateien.set('C:/FORMA/BS9/sj_office.ini', cp1252Schreiben('[Allgemeines]\r\nText=Musterstraße 9\r\n\r\n'));
  ds.dateien.set(MAPPE, await mappe());
  ds.dateien.set(BRIEF, brief());
  useFormulare.setState({
    ds,
    projektordner: ['C:/FORMA'],
    ablageordner: ['Z:/Projekte'],
    vorgabeAuswahl: ['Berechnungen'],
    auswahl: {},
    projekte: [],
    projekt: null,
    formulare: [],
    offen: null,
    karte: null,
    datei: null,
    dateiEntwuerfe: {},
    haupt: 'formular',
    meldung: null,
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const warte = () => act(async () => new Promise((r) => setTimeout(r, 0)));
/** Knopf oder Zeile eines Baums (Kern-Baum: role="treeitem") */
const knopf = (host: Element, text: string) => [...host.querySelectorAll('button, [role="treeitem"]')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement;
const knopfGenau = (host: Element, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const klick = async (el: HTMLElement) => {
  act(() => el.click());
  await warte();
};
const taste = (el: EventTarget, key: string) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
const eingabe = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

async function oeffne(datei: string): Promise<HTMLElement> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
  await warte();
  await projektOeffnen(host, 'BS9');
  await warte();
  await klick(knopf(host, 'Berechnungen'));
  await warte();
  await klick(knopf(host, datei));
  await warte();
  return host;
}

/** Projekt in der Projektübersicht öffnen – eingeklappte Quellen vorher aufklappen */
async function projektOeffnen(host: HTMLElement, kuerzel: string) {
  const karte = () => host.querySelector<HTMLButtonElement>(`.pa-karte[data-projekt="${kuerzel}"]`);
  if (!karte()) for (const g of host.querySelectorAll<HTMLButtonElement>('.pa-gruppe-kopf[aria-expanded="false"]')) await klick(g);
  await klick(karte()!);
}

describe('Dokumente aus dem Projektordner', () => {
  it('Excel: Zelle wählen, tippen, Enter – gespeichert wird nur die Zelle', async () => {
    const host = await oeffne('Flächen.xlsx');
    expect(host.querySelector('.dok-art')!.textContent).toBe('Excel');
    const b2 = host.querySelector<HTMLElement>('[data-zelle="B2"]')!;
    expect(b2.textContent).toBe('24,5');
    await klick(b2);
    taste(host.querySelector('.xl-flaeche')!, '3');
    await warte();
    const feld = host.querySelector<HTMLInputElement>('.xl-zellen-eingabe')!;
    eingabe(feld, '30,25');
    taste(feld, 'Enter');
    await warte();
    expect(host.querySelector('[data-zelle="B2"]')!.classList.contains('geaendert')).toBe(true);
    expect(host.textContent).toContain('1 Zelle geändert');
    // Seitenleiste markiert die ungespeicherte Datei
    expect(knopf(host, 'Flächen.xlsx').querySelector('.fo-ungespeichert')).not.toBeNull();

    await klick(knopfGenau(host, 'Speichern'));
    expect(ds.schreibvorgaenge).toEqual(['dokument Berechnungen/Flächen.xlsx']);
    const neu = xlsxLesen(ds.dateien.get(MAPPE)!);
    expect(neu.blaetter[0].zellen.get('B2')!.eingabe).toBe('30,25');
    expect(neu.blaetter[0].zellen.get('A2')!.eingabe).toBe('Wohnen');
    expect(host.textContent).toContain('Gespeichert');
  });

  it('Excel: Strg+S, während in der Zelle getippt wird – die Zelle ist gespeichert, kein Rest-Entwurf (M12)', async () => {
    const strgS = async () => {
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })));
      await warte();
      await warte();
    };
    const host = await oeffne('Flächen.xlsx');
    await klick(host.querySelector<HTMLElement>('[data-zelle="B2"]')!);
    taste(host.querySelector('.xl-flaeche')!, '3');
    await warte();
    eingabe(host.querySelector<HTMLInputElement>('.xl-zellen-eingabe')!, '30,25');
    expect(knopfGenau(host, 'Speichern').disabled).toBe(false);
    await strgS();
    expect(ds.schreibvorgaenge).toEqual(['dokument Berechnungen/Flächen.xlsx']);
    expect(xlsxLesen(ds.dateien.get(MAPPE)!).blaetter[0].zellen.get('B2')!.eingabe).toBe('30,25');
    expect(useFormulare.getState().dateiEntwuerfe).toEqual({});

    // zweite Zelle neben einer schon übernommenen: beide
    await klick(host.querySelector<HTMLElement>('[data-zelle="A2"]')!);
    taste(host.querySelector('.xl-flaeche')!, 'K');
    await warte();
    const feld = host.querySelector<HTMLInputElement>('.xl-zellen-eingabe')!;
    eingabe(feld, 'Kochen');
    taste(feld, 'Enter');
    await warte();
    await klick(host.querySelector<HTMLElement>('[data-zelle="B2"]')!);
    taste(host.querySelector('.xl-flaeche')!, '9');
    await warte();
    eingabe(host.querySelector<HTMLInputElement>('.xl-zellen-eingabe')!, '9,5');
    await strgS();
    const zellen = xlsxLesen(ds.dateien.get(MAPPE)!).blaetter[0].zellen;
    expect([zellen.get('A2')!.eingabe, zellen.get('B2')!.eingabe]).toEqual(['Kochen', '9,5']);
    expect(useFormulare.getState().dateiEntwuerfe).toEqual({});
  });

  it('Excel: Esc führt mit der Tastatur aus dem Blatt, Tab bleibt darin – der Hinweis sagt es', async () => {
    const host = await oeffne('Flächen.xlsx');
    expect(host.querySelector('.dok-hinweis')!.textContent).toContain('Esc verlässt das Blatt');
    const a1 = host.querySelector<HTMLElement>('[data-zelle="A1"]')!;
    expect(document.activeElement).toBe(a1);
    taste(a1, 'Tab');
    expect(document.activeElement).toBe(host.querySelector('[data-zelle="B1"]'));
    taste(document.activeElement!, 'Escape');
    expect(document.activeElement).toBe(host.querySelector('.xl-blaetter [aria-current]'));
  });

  it('Excel: im Feld über dem Blatt tippen – der Fokus bleibt dort, Enter übernimmt', async () => {
    const host = await oeffne('Flächen.xlsx');
    const feld = host.querySelector<HTMLInputElement>('.xl-eingabe')!;
    act(() => feld.focus());
    expect(document.activeElement).toBe(feld);
    eingabe(feld, 'Zimmer');
    expect(host.querySelector('[data-zelle="A1"]')!.textContent).toBe('Zimmer');
    taste(feld, 'Enter');
    expect([...Object.values(useFormulare.getState().dateiEntwuerfe)]).toEqual([new Map([[0, new Map([['A1', 'Zimmer']])]])]);
    expect(document.activeElement).toBe(host.querySelector('[data-zelle="A2"]'));
  });

  it('Excel: ein anderes Dokument erscheint, während in der Zelle getippt wird – die Eingabe steht im Entwurf', async () => {
    const host = await oeffne('Flächen.xlsx');
    taste(host.querySelector('.xl-flaeche')!, '3');
    await warte();
    await act(() => useFormulare.getState().dateiAnsehen(ORDNER, 'Berechnungen/Baubeschreibung.docx'));
    expect(host.querySelector('.wd-blatt')).not.toBeNull();
    expect([...Object.values(useFormulare.getState().dateiEntwuerfe)]).toEqual([new Map([[0, new Map([['A1', '3']])]])]);
  });

  it('Excel: „Verwerfen“ fragt nach; beim Speichern nimmt die Ansicht keine Eingaben an', async () => {
    const host = await oeffne('Flächen.xlsx');
    taste(host.querySelector('.xl-flaeche')!, 'Delete');
    await warte();
    const bearbeitet = () => Object.keys(useFormulare.getState().dateiEntwuerfe).length;
    await klick(knopfGenau(host, 'Verwerfen'));
    const dialog = () => document.querySelector('.modal')!;
    expect(dialog().textContent).toContain('Änderungen an ‚Flächen.xlsx‘ verwerfen?');
    await klick(knopfGenau(dialog(), 'Abbrechen'));
    expect(bearbeitet()).toBe(1);
    await klick(knopfGenau(host, 'Verwerfen'));
    await klick(knopfGenau(dialog(), 'Verwerfen'));
    expect(bearbeitet()).toBe(0);

    act(() => useFormulare.setState({ dateiSpeichert: [`${ORDNER}|Berechnungen/Flächen.xlsx`] }));
    expect(host.querySelector('.xl-flaeche')!.hasAttribute('inert')).toBe(true);
    expect(host.querySelector('.dok-hinweis')!.textContent).toBe('Wird gespeichert …');
    act(() => useFormulare.setState({ dateiSpeichert: [] }));
    expect(host.querySelector('.xl-flaeche')!.hasAttribute('inert')).toBe(false);
  });

  it('Excel: in Excel geöffnet – nur ansehen', async () => {
    ds.dateien.set(`${ORDNER}/Berechnungen/~$Flächen.xlsx`, new Uint8Array([1]));
    const host = await oeffne('Flächen.xlsx');
    expect(host.textContent).toContain('Nur ansehen: Die Mappe ist gerade in Excel geöffnet.');
    // die Besitzerdatei selbst erscheint nicht im Ordnerbaum
    expect(knopf(host, '~$Flächen')).toBeUndefined();
    // „Speichern“ steht in der Werkzeugleiste und nennt, was zu tun ist
    expect(knopfGenau(host, 'Speichern').disabled).toBe(true);
    expect(knopfGenau(host, 'Speichern').title).toBe('Erst das Dokument in Excel schließen und hier neu laden');
  });

  it('Word: Text bearbeiten und speichern; außerhalb geändert → nicht überschreiben', async () => {
    const host = await oeffne('Baubeschreibung.docx');
    expect(host.querySelector('.wd-blatt')!.textContent).toContain('Bauherr: Max Mustermann');
    expect(knopfGenau(host, 'Text bearbeiten').getAttribute('aria-pressed')).toBe('false');
    await klick(knopfGenau(host, 'Text bearbeiten'));
    expect(knopfGenau(host, 'Text bearbeiten').getAttribute('aria-pressed')).toBe('true');
    const lauf = host.querySelector<HTMLElement>('.wd-lauf')!;
    act(() => {
      lauf.textContent = 'Bauherrin: Erika Mustermann';
      lauf.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await warte();
    // in der Zwischenzeit speichert jemand anderes die Datei
    const vonAussen = brief();
    vonAussen[vonAussen.length - 1] ^= 0;
    ds.dateien.set(BRIEF, new Uint8Array([...vonAussen, 0]));
    await klick(knopfGenau(host, 'Speichern'));
    expect(host.textContent).toContain('seit dem Öffnen außerhalb geändert');
    expect(ds.schreibvorgaenge).toEqual([]);

    ds.dateien.set(BRIEF, brief());
    await klick(knopfGenau(host, 'Neu laden'));
    // die Bearbeitung bleibt als Entwurf erhalten
    expect(host.querySelector('.wd-blatt')!.textContent).toContain('Bauherrin: Erika Mustermann');
    await klick(knopfGenau(host, 'Speichern'));
    expect(docxLesen(ds.dateien.get(BRIEF)!).texte).toEqual(['Bauherrin: Erika Mustermann']);
  });

  it('speichert jemand anderes genau zwischen Prüfen und Schreiben, wird nichts überschrieben (doc_replace mit Stand)', async () => {
    const host = await oeffne('Baubeschreibung.docx');
    await klick(knopfGenau(host, 'Text bearbeiten'));
    const lauf = host.querySelector<HTMLElement>('.wd-lauf')!;
    act(() => {
      lauf.textContent = 'Bauherrin: Erika Mustermann';
      lauf.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await warte();
    const fremd = new Uint8Array([...brief(), 0]);
    const lesen = ds.projektordner.liesMitStand.bind(ds.projektordner);
    ds.projektordner.liesMitStand = async (root, pfad) => {
      const gelesen = await lesen(root, pfad);
      ds.dateien.set(BRIEF, fremd);
      return gelesen;
    };
    await klick(knopfGenau(host, 'Speichern'));
    expect(ds.dateien.get(BRIEF)).toBe(fremd);
    expect(host.textContent).toContain('außerhalb geändert');
    // die Bearbeitung bleibt
    expect(host.querySelector('.wd-blatt')!.textContent).toContain('Bauherrin: Erika Mustermann');
  });
});
