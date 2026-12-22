// @vitest-environment happy-dom
import ExcelJS from 'exceljs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '@core/model';
import { NeuesDokumentDialog } from './components/NeuesDokument';
import { SpeicherDateisystem } from './dateisystem';
import { useNeuesDokument, zielVorschlag } from './neuesDokument';
import type { OapDatei } from './store';
import { useFormulare } from './store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VORLAGEN = 'V:/Vorlagen';
const einstellung = vi.hoisted(() => ({ werte: {} as Record<string, string> }));
vi.mock('@core/einstellungen/pfade', async (original) => {
  const echt = await original<typeof import('@core/einstellungen/pfade')>();
  return { ...echt, pfadWertLesen: async (id: string) => einstellung.werte[id] ?? echt.pfadWert(id) };
});
const geoeffnet = vi.hoisted(() => ({ pfade: [] as string[] }));
vi.mock('./dateisystem', async (original) => ({
  ...(await original<typeof import('./dateisystem')>()),
  oeffnePfad: async (pfad: string) => void geoeffnet.pfade.push(pfad),
}));

const PROJEKTORDNER = 'Z:/Projekte/BS9 Musterweg';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const word = (text: string) =>
  zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml"/></Types>',
    ),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`),
  });

let ds: SpeicherDateisystem;
let root: ReturnType<typeof createRoot> | null = null;

function oap(): OapDatei {
  const p = createProject('Neubau eines Einfamilienhauses');
  p.meta = { ...p.meta, projektcode: 'BS9', kurzname: 'EFH Musterweg', aktenzeichen: '63/2026/0815', bauherr: { name: 'Erika Beispiel', adresse: { strasse: '', plz: '', ort: '' }, kontakte: [] } };
  return { root: PROJEKTORDNER, pfad: 'BS9.oap', stand: { groesse: 1, geaendert: 1 }, projekt: p, inhalt: { name: p.name, meta: p.meta }, kandidaten: ['BS9.oap'] } as unknown as OapDatei;
}

beforeEach(() => {
  localStorage.clear();
  geoeffnet.pfade = [];
  einstellung.werte = { 'vorlagen.atlas.vorlagenordner': VORLAGEN, 'vorlagen.vorlagenname': '{PROJEKT_KUERZEL} {Name}' };
  ds = new SpeicherDateisystem();
  ds.dateien.set(`${VORLAGEN}/Word/Erläuterung.dotx`, word('Bauherr: {{bauherr.name}}, Az. {{projekt.aktenzeichen}}, Antrag {{antrag.fassung}}'));
  ds.dateien.set(`${VORLAGEN}/Word/~$läuterung.dotx`, new Uint8Array([1]));
  ds.dateien.set(`${VORLAGEN}/Plan.pdf`, new Uint8Array([1]));
  ds.dateien.set(`${PROJEKTORDNER}/TÖB/BAUA/BS9 Erläuterung.docx`, word('alt'));
  ds.ordner.add(`${PROJEKTORDNER}/02 Schriftverkehr`);
  useFormulare.setState({
    ds,
    projekt: { root: 'C:/FORMA', ordner: 'BS9', titel: 'Musterweg 9' },
    ablage: [{ root: 'Z:/Projekte', pfad: 'BS9 Musterweg', name: 'BS9 Musterweg' }],
    ordnerWahl: {},
    oap: oap(),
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
const knopf = (text: string) => [...document.querySelectorAll('button, [role="treeitem"]')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement;
const klick = async (el: HTMLElement) => {
  act(() => el.click());
  await warte();
};
const eingabe = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

async function dialog(kontext: string | null = null) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const onClose = vi.fn();
  act(() => {
    root = createRoot(host);
    root.render(createElement(NeuesDokumentDialog, { kontext, onClose }));
  });
  for (let i = 0; i < 4; i++) await warte();
  return { host, onClose };
}

describe('Neues Dokument aus Vorlage', () => {
  it('Vorlage wählen, Name ändern: angelegt nach dem Schema im Antragsordner, gefüllt, in Word geöffnet', async () => {
    const { host, onClose } = await dialog();
    const zeilen = [...host.querySelectorAll('[role="option"]')];
    // nur Word- und Excel-Vorlagen, ohne Sperrdatei
    expect(zeilen.map((z) => z.textContent)).toEqual([expect.stringContaining('Erläuterung')]);
    expect(zeilen[0].textContent).toContain('Word');
    await klick(zeilen[0] as HTMLElement);
    for (let i = 0; i < 4; i++) await warte();
    const name = host.querySelector<HTMLInputElement>('.ex-feld input')!;
    expect(name.value).toBe('Erläuterung');
    eingabe(name, 'Erläuterung Stellplätze');
    await warte();
    expect(host.querySelector('.field-hint')!.textContent).toContain('BS9 Erläuterung Stellplätze.docx');
    // Vorschlag: Antragsordner der aktiven Fassung (es gibt ihn)
    expect(host.querySelector('.nd-ziel .ex-pfad')!.textContent).toContain('TÖB/BAUA');
    await klick(knopf('Anlegen'));
    for (let i = 0; i < 4; i++) await warte();
    const neu = ds.dateien.get(`${PROJEKTORDNER}/TÖB/BAUA/BS9 Erläuterung Stellplätze.docx`);
    expect(neu).toBeDefined();
    const zip = unzipSync(neu!);
    expect(strFromU8(zip['word/document.xml'])).toContain('Bauherr: Erika Beispiel, Az. 63/2026/0815, Antrag BAUA');
    expect(strFromU8(zip['[Content_Types].xml'])).toContain('wordprocessingml.document.main+xml');
    expect(geoeffnet.pfade).toEqual([`${PROJEKTORDNER}/TÖB/BAUA/BS9 Erläuterung Stellplätze.docx`]);
    expect(onClose).toHaveBeenCalled();
    // gemerkt: Zielordner je Vorlage
    expect(JSON.parse(localStorage.getItem('formulare:neues-dokument')!).ziel['word/erläuterung.dotx']).toBe('TÖB/BAUA');
  });

  it('vorhandener Name: Warnung, angelegt wird „(2)“, die vorhandene Datei bleibt', async () => {
    const { host } = await dialog();
    await klick(host.querySelector<HTMLElement>('[role="option"]')!);
    for (let i = 0; i < 4; i++) await warte();
    const warnung = host.querySelector('.nd-konflikt')!;
    expect(warnung.textContent).toContain('„BS9 Erläuterung.docx“ gibt es dort schon');
    expect(warnung.textContent).toContain('BS9 Erläuterung (2).docx');
    // ohne Öffnen
    await klick(host.querySelector<HTMLInputElement>('.ex-hinweis input')!);
    await klick(knopf('Anlegen'));
    for (let i = 0; i < 4; i++) await warte();
    expect(ds.dateien.has(`${PROJEKTORDNER}/TÖB/BAUA/BS9 Erläuterung (2).docx`)).toBe(true);
    expect(strFromU8(unzipSync(ds.dateien.get(`${PROJEKTORDNER}/TÖB/BAUA/BS9 Erläuterung.docx`)!)['word/document.xml'])).toContain('alt');
    expect(geoeffnet.pfade).toEqual([]);
    expect(JSON.parse(localStorage.getItem('formulare:neues-dokument')!).oeffnen).toBe(false);
  });

  it('aus dem Kontextmenü eines Ordners: dieser Ordner ist vorgeschlagen; anderer Ordner über den Baum', async () => {
    const { host } = await dialog('02 Schriftverkehr');
    await klick(host.querySelector<HTMLElement>('[role="option"]')!);
    for (let i = 0; i < 4; i++) await warte();
    expect(host.querySelector('.nd-ziel .ex-pfad')!.textContent).toContain('02 Schriftverkehr');
    await klick(knopf('Anderer Ordner'));
    for (let i = 0; i < 4; i++) await warte();
    await klick(knopf('(Projektordner)'));
    expect(host.querySelector('.nd-ziel .ex-pfad')!.textContent).toContain('(Projektordner)');
  });

  it('Excel aus .xltx: angelegt als .xlsx, Projektdaten in der Zelle', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Liste').getCell('A1').value = 'Bauherr: {{bauherr.name}}';
    ds.dateien.set(`${VORLAGEN}/Excel/Liste.xltx`, new Uint8Array(await wb.xlsx.writeBuffer()));
    const { host } = await dialog('02 Schriftverkehr');
    const zeile = [...host.querySelectorAll<HTMLElement>('[role="option"]')].find((z) => z.textContent?.includes('Liste'))!;
    expect(zeile.textContent).toContain('Excel');
    await klick(zeile);
    for (let i = 0; i < 4; i++) await warte();
    await klick(knopf('Anlegen'));
    for (let i = 0; i < 6; i++) await warte();
    // die Excel-Engine wird erst beim ersten Füllen geladen
    for (let i = 0; i < 100 && !ds.dateien.has(`${PROJEKTORDNER}/02 Schriftverkehr/BS9 Liste.xlsx`); i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
    const neu = ds.dateien.get(`${PROJEKTORDNER}/02 Schriftverkehr/BS9 Liste.xlsx`);
    expect(neu).toBeDefined();
    const gelesen = new ExcelJS.Workbook();
    await gelesen.xlsx.load(neu!.buffer.slice(neu!.byteOffset, neu!.byteOffset + neu!.byteLength) as ArrayBuffer);
    expect(gelesen.getWorksheet('Liste')!.getCell('A1').value).toBe('Bauherr: Erika Beispiel');
  });

  it('Vorlage inzwischen gelöscht: Fehler, der Dialog bleibt offen, nichts angelegt', async () => {
    const { host, onClose } = await dialog('02 Schriftverkehr');
    await klick(host.querySelector<HTMLElement>('[role="option"]')!);
    for (let i = 0; i < 4; i++) await warte();
    ds.dateien.delete(`${VORLAGEN}/Word/Erläuterung.dotx`);
    await klick(knopf('Anlegen'));
    for (let i = 0; i < 4; i++) await warte();
    expect(onClose).not.toHaveBeenCalled();
    expect([...ds.dateien.keys()].some((k) => k.includes('02 Schriftverkehr/'))).toBe(false);
    expect(ds.schreibvorgaenge.filter((v) => v.startsWith('neu '))).toEqual([]);
  });

  it('ohne Projektdatei: Hinweis im Dialog, Kürzel eingesetzt, fehlende Angaben bleiben als Platzhalter stehen', async () => {
    useFormulare.setState({ oap: 'fehlt' });
    const { host } = await dialog('02 Schriftverkehr');
    await klick(host.querySelector<HTMLElement>('[role="option"]')!);
    for (let i = 0; i < 4; i++) await warte();
    expect(host.textContent).toContain('keine Projektdatei (.oap)');
    await klick(knopf('Anlegen'));
    for (let i = 0; i < 4; i++) await warte();
    const xml = strFromU8(unzipSync(ds.dateien.get(`${PROJEKTORDNER}/02 Schriftverkehr/BS9 Erläuterung.docx`)!)['word/document.xml']);
    expect(xml).toContain('Bauherr: {{bauherr.name}}, Az. {{projekt.aktenzeichen}}, Antrag BAUA');
  });

  it('Ordner von Hand gewählt: bleibt beim Schließen des Baums; eine andere Vorlage schlägt wieder vor', async () => {
    ds.dateien.set(`${VORLAGEN}/Word/Brief.docx`, word('Brief'));
    const { host } = await dialog();
    const zeilen = () => [...host.querySelectorAll<HTMLElement>('[role="option"]')];
    await klick(zeilen().find((z) => z.textContent?.includes('Erläuterung'))!);
    for (let i = 0; i < 4; i++) await warte();
    await klick(knopf('Anderer Ordner'));
    for (let i = 0; i < 4; i++) await warte();
    await klick(knopf('02 Schriftverkehr'));
    // keine Konfliktwarnung, solange der neue Ordner gelesen wird bzw. dort nichts liegt
    expect(host.querySelector('.nd-konflikt')).toBeNull();
    await klick(knopf('Anderer Ordner'));
    for (let i = 0; i < 4; i++) await warte();
    expect(host.querySelector('.nd-ziel .ex-pfad')!.textContent).toContain('02 Schriftverkehr');
    await klick(zeilen().find((z) => z.textContent?.includes('Brief'))!);
    for (let i = 0; i < 4; i++) await warte();
    expect(host.querySelector('.nd-ziel .ex-pfad')!.textContent).toContain('TÖB/BAUA');
  });

  it('Liste: ein Tab-Halt, Pfeiltasten wählen', async () => {
    ds.dateien.set(`${VORLAGEN}/Word/Brief.docx`, word('Brief'));
    const { host } = await dialog();
    const zeilen = () => [...host.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(zeilen().map((z) => z.tabIndex)).toEqual([0, -1]);
    act(() => void host.querySelector('[role="listbox"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    await warte();
    expect(zeilen()[1].getAttribute('aria-selected')).toBe('true');
    expect(zeilen().map((z) => z.tabIndex)).toEqual([-1, 0]);
  });

  it('ohne Vorlagenordner: Hinweis mit Sprung in die Einstellungen, kein Anlegen', async () => {
    einstellung.werte['vorlagen.atlas.vorlagenordner'] = '';
    const { host } = await dialog();
    expect(host.textContent).toContain('noch kein Vorlagenordner eingestellt');
    expect(knopf('Vorlagenordner einstellen')).toBeTruthy();
    expect(knopf('Anlegen')).toBeUndefined();
  });

  it('Zielvorschlag: nur vorhandene Ordner, Schreibweise der Platte, oberste Ebene nur ausdrücklich', async () => {
    const basis = PROJEKTORDNER;
    expect(await zielVorschlag(basis, { kontext: null, zuletzt: 'gibt es nicht', vorlagenOrdner: 'Word', antragsordner: 'töb/baua' })).toBe('TÖB/BAUA');
    expect(await zielVorschlag(basis, { zuletzt: '', antragsordner: 'TÖB/BAUA' })).toBe('');
    expect(await zielVorschlag(basis, { vorlagenOrdner: '', antragsordner: 'TÖB/BAUA 3' })).toBe('');
    expect(useNeuesDokument.getState().offen).toBe(false);
  });
});
