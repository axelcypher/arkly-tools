// @vitest-environment happy-dom
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import type { BrowserAktionen } from './components/ProjektBrowser';
import { ProjektBrowser } from './components/ProjektBrowser';
import type { Eintrag } from './dateisystem';
import type { GeladenerOrdner } from './projekt';

/**
 * Projektbrowser von ATLAS: navigieren wie im Explorer, suchen, sortieren, öffnen. Das System (Öffnen, Explorer,
 * Rahmen-App) ersetzt ein Protokoll, damit nichts gestartet wird.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const EINTRAEGE: Eintrag[] = [
  { pfad: '02 Pläne', ordner: true, groesse: 0 },
  { pfad: '02 Pläne/Entwurf', ordner: true, groesse: 0 },
  { pfad: '02 Pläne/Entwurf/Grundriss EG.pdf', ordner: false, groesse: 2048, geaendert: Date.UTC(2026, 10, 3, 9, 30) },
  { pfad: '03 Berechnungen', ordner: true, groesse: 0 },
  { pfad: '03 Berechnungen/Flächen', ordner: true, groesse: 0 },
  { pfad: '03 Berechnungen/Flächen/2026-014 EFH.oap', ordner: false, groesse: 4096 },
  { pfad: '05 Ausschreibung', ordner: true, groesse: 0 },
  { pfad: '05 Ausschreibung/Rohbau.aslv', ordner: false, groesse: 900 },
  { pfad: 'Notiz.txt', ordner: false, groesse: 10 },
];

function aufbauen(opts: { inApp?: boolean; pfad?: string } = {}) {
  const protokoll: string[] = [];
  const aktionen: BrowserAktionen = {
    oeffnen: async (r, p) => void protokoll.push(`öffnen ${r} ${p}`),
    zeigen: async (r, p) => void protokoll.push(`zeigen ${r} ${p}`),
    ordnerOeffnen: async (p) => void protokoll.push(`explorer ${p}`),
    inApp: opts.inApp === false ? null : (app, r, p) => void protokoll.push(`app ${app} ${r} ${p}`),
  };
  const projekt: GeladenerOrdner = { pfad: opts.pfad ?? 'P:/Projekte/2026-014 EFH', name: '2026-014 EFH', eintraege: EINTRAEGE, lies: async () => new Uint8Array() };
  let neu = 0;
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(Fragment, null, createElement(ProjektBrowser, { projekt, aktionen, onNeuLesen: () => neu++ }), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  return { host, protokoll, neuGelesen: () => neu };
}

const namen = (host: Element) => [...host.querySelectorAll('.po-browser-tabelle tbody .po-browser-text')].map((s) => s.textContent);
const zeile = (host: Element, name: string) => [...host.querySelectorAll<HTMLTableRowElement>('.po-browser-tabelle tbody tr')].find((z) => z.querySelector('.po-browser-text')?.textContent === name)!;
const doppelklick = (host: Element, name: string) => act(() => void zeile(host, name).dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
const knopf = (host: Element, text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === text)!;
const pfad = (host: Element) => [...host.querySelectorAll('.po-pfad li')].map((l) => l.textContent);
const baumEintrag = (host: Element, name: string) => host.querySelector<HTMLElement>(`[role="tree"] [role="treeitem"][aria-label="${name}"]`)!;
const baumKlick = (host: Element, name: string) => act(() => baumEintrag(host, name).click());
const taste = (el: Element, key: string, mehr: KeyboardEventInit = {}) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...mehr })));

describe('Projektbrowser', () => {
  it('navigiert wie der Explorer: Doppelklick in Ordner, Pfadleiste, Zurück/Vor/Nach oben, Ordnerbaum', () => {
    const { host } = aufbauen();
    expect(namen(host)).toEqual(['02 Pläne', '03 Berechnungen', '05 Ausschreibung', 'Notiz.txt']);
    expect(host.querySelector('.po-browser-fuss')?.textContent).toContain('3 Ordner, 1 Datei');
    doppelklick(host, '02 Pläne');
    doppelklick(host, 'Entwurf');
    expect(namen(host)).toEqual(['Grundriss EG.pdf']);
    expect(pfad(host)).toEqual(['2026-014 EFH', '02 Pläne', 'Entwurf']);
    expect(host.querySelector('.po-browser .karte-kopf h2')?.textContent).toBe('Entwurf');
    // der Baum klappt auf, was zum Ordner führt, und markiert ihn
    expect(host.querySelector('[role="treeitem"][aria-selected="true"]')?.textContent).toContain('Entwurf');
    expect(baumEintrag(host, 'Entwurf').getAttribute('aria-selected')).toBe('true');
    expect(baumEintrag(host, 'Entwurf').getAttribute('aria-level')).toBe('3');
    act(() => knopf(host, 'Zurück').click());
    expect(pfad(host)).toEqual(['2026-014 EFH', '02 Pläne']);
    act(() => knopf(host, 'Vor').click());
    expect(pfad(host)).toEqual(['2026-014 EFH', '02 Pläne', 'Entwurf']);
    act(() => knopf(host, 'Nach oben').click());
    expect(pfad(host)).toEqual(['2026-014 EFH', '02 Pläne']);
    // Pfadleiste: zum Projektordner
    act(() => knopf(host.querySelector('.po-pfad')!, '2026-014 EFH').click());
    expect(namen(host)).toEqual(['02 Pläne', '03 Berechnungen', '05 Ausschreibung', 'Notiz.txt']);
    // Ordnerbaum: ein Klick wechselt den Ordner
    baumKlick(host, '05 Ausschreibung');
    expect(namen(host)).toEqual(['Rohbau.aslv']);
    // Alt+Links in der Karte: zurück
    taste(host.querySelector('.po-browser-name')!, 'ArrowLeft', { altKey: true });
    expect(pfad(host)).toEqual(['2026-014 EFH']);
  });

  it('öffnet Projektdatei und LV in der App der Suite, alles andere mit dem Standardprogramm; Enter wie Doppelklick', () => {
    const { host, protokoll } = aufbauen();
    doppelklick(host, 'Notiz.txt');
    expect(protokoll).toEqual(['öffnen P:/Projekte/2026-014 EFH Notiz.txt']);
    doppelklick(host, '05 Ausschreibung');
    expect(zeile(host, 'Rohbau.aslv').querySelector('.po-browser-name')!.getAttribute('title')).toBe('Rohbau.aslv – Doppelklick öffnet in FABRIO');
    taste(zeile(host, 'Rohbau.aslv').querySelector('.po-browser-name')!, 'Enter');
    expect(protokoll.at(-1)).toBe('app ava P:/Projekte/2026-014 EFH 05 Ausschreibung/Rohbau.aslv');
    expect(host.querySelector('.po-browser-fuss')?.textContent).toContain('„Rohbau.aslv“ wird in FABRIO geöffnet');
  });

  it('Kontextmenü einer Projektdatei: alle Apps, Standardprogramm, im Ordner zeigen, Pfad kopieren', async () => {
    const { host, protokoll } = aufbauen();
    baumKlick(host, '03 Berechnungen');
    doppelklick(host, 'Flächen');
    act(() => void zeile(host, '2026-014 EFH.oap').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })));
    const punkte = () => [...document.querySelectorAll<HTMLButtonElement>('.menue [role="menuitem"]')];
    // die übliche App (Doppelklick) zuerst, mit „Enter“ als Taste
    expect(punkte().map((b) => b.textContent?.replace(/Enter$/, ''))).toEqual([
      'In QUADRIO öffnen',
      'In TERRIO öffnen',
      'In NUMIO öffnen',
      'Mit Standardprogramm öffnen',
      'Im Ordner zeigen',
      'Pfad kopieren',
    ]);
    expect(punkte()[0].textContent).toMatch(/Enter$/);
    await act(async () =>
      punkte()
        .find((b) => b.textContent?.startsWith('In NUMIO'))!
        .click(),
    );
    expect(protokoll.at(-1)).toBe('app kosten P:/Projekte/2026-014 EFH 03 Berechnungen/Flächen/2026-014 EFH.oap');
    act(() => void zeile(host, '2026-014 EFH.oap').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })));
    await act(async () =>
      punkte()
        .find((b) => b.textContent?.startsWith('Im Ordner zeigen'))!
        .click(),
    );
    expect(protokoll.at(-1)).toBe('zeigen P:/Projekte/2026-014 EFH 03 Berechnungen/Flächen/2026-014 EFH.oap');
  });

  it('ohne Rahmen-App (einzeln installiertes ATLAS): auch die Projektdatei öffnet das Standardprogramm', () => {
    const { host, protokoll } = aufbauen({ inApp: false });
    baumKlick(host, '03 Berechnungen');
    doppelklick(host, 'Flächen');
    doppelklick(host, '2026-014 EFH.oap');
    expect(protokoll).toEqual(['öffnen P:/Projekte/2026-014 EFH 03 Berechnungen/Flächen/2026-014 EFH.oap']);
  });

  it('Suche mit Unterordnern: zeigt den Ort, „Ordner der Datei öffnen“ springt hin; Escape leert die Suche', () => {
    const { host } = aufbauen();
    const suche = host.querySelector<HTMLInputElement>('input.po-browser-suche')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(suche, 'grundriss');
      suche.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(namen(host)).toEqual(['Grundriss EG.pdf']);
    expect(zeile(host, 'Grundriss EG.pdf').querySelector('.po-browser-ort')?.textContent).toContain('02 Pläne/Entwurf');
    expect(host.querySelector('.po-browser .karte-kopf h2')?.textContent).toBe('Suche in „2026-014 EFH“');
    taste(suche, 'Escape');
    expect(suche.value).toBe('');
    expect(namen(host)).toEqual(['02 Pläne', '03 Berechnungen', '05 Ausschreibung', 'Notiz.txt']);
  });

  it('Sortieren über die Spaltenköpfe (Ordner bleiben vorn), aria-sort für Hilfsmittel; Neu einlesen', () => {
    const { host, neuGelesen } = aufbauen();
    const kopf = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button.po-sort')].find((b) => b.textContent === text)!;
    expect(kopf('Name').closest('th')!.getAttribute('aria-sort')).toBe('ascending');
    act(() => kopf('Name').click());
    expect(kopf('Name').closest('th')!.getAttribute('aria-sort')).toBe('descending');
    expect(namen(host)).toEqual(['05 Ausschreibung', '03 Berechnungen', '02 Pläne', 'Notiz.txt']);
    act(() => kopf('Größe').click());
    expect(kopf('Größe').closest('th')!.getAttribute('aria-sort')).toBe('descending');
    expect(kopf('Name').closest('th')!.hasAttribute('aria-sort')).toBe(false);
    act(() => knopf(host, 'Neu einlesen').click());
    expect(neuGelesen()).toBe(1);
  });

  it('im Browser (ohne Desktop-App): nur ansehen, mit Hinweis – nichts wird geöffnet', () => {
    const { host, protokoll } = aufbauen({ pfad: '' });
    expect(host.querySelector('.po-browser-hinweis')?.textContent).toContain('Dateien öffnet die Desktop-App');
    expect(knopf(host, 'Ordner öffnen')).toBeUndefined();
    doppelklick(host, 'Notiz.txt');
    expect(protokoll).toEqual([]);
  });

  it('Ordnerbaum per Tastatur: ein Tab-Stopp, ↑/↓ wandern, → klappt auf und geht hinein, ← zum Elternordner, Enter öffnet', () => {
    const { host } = aufbauen();
    const baum = host.querySelector<HTMLElement>('[role="tree"]')!;
    const tabStopps = () => [...baum.querySelectorAll('[tabindex="0"]')].map((e) => e.getAttribute('aria-label'));
    expect(tabStopps()).toEqual(['2026-014 EFH']);
    const wurzel = baumEintrag(host, '2026-014 EFH');
    act(() => wurzel.focus());
    taste(wurzel, 'ArrowDown');
    expect(document.activeElement).toBe(baumEintrag(host, '02 Pläne'));
    expect(tabStopps()).toEqual(['02 Pläne']);
    expect(baumEintrag(host, '02 Pläne').getAttribute('aria-expanded')).toBe('false');
    taste(document.activeElement!, 'ArrowRight');
    expect(baumEintrag(host, '02 Pläne').getAttribute('aria-expanded')).toBe('true');
    taste(document.activeElement!, 'ArrowRight');
    expect(document.activeElement).toBe(baumEintrag(host, 'Entwurf'));
    taste(document.activeElement!, 'Enter');
    expect(namen(host)).toEqual(['Grundriss EG.pdf']);
    taste(baumEintrag(host, 'Entwurf'), 'ArrowLeft');
    expect(document.activeElement).toBe(baumEintrag(host, '02 Pläne'));
    taste(document.activeElement!, 'ArrowLeft');
    expect(baumEintrag(host, '02 Pläne').getAttribute('aria-expanded')).toBe('false');
    taste(document.activeElement!, 'End');
    expect(document.activeElement).toBe(baumEintrag(host, '05 Ausschreibung'));
    taste(document.activeElement!, 'Home');
    expect(document.activeElement).toBe(wurzel);
  });

  it('Programme und Skripte startet ein Doppelklick erst nach Rückfrage (Abbrechen startet nichts)', async () => {
    EINTRAEGE.push({ pfad: 'Anhang.exe', ordner: false, groesse: 1 });
    try {
      const { host, protokoll } = aufbauen();
      await act(async () => void zeile(host, 'Anhang.exe').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      const frage = () => document.querySelector('.modal.rf')!;
      expect(frage().querySelector('h3')?.textContent).toBe('Programm starten?');
      expect(knopf(frage(), 'Starten').className).toContain('danger');
      await act(async () => knopf(frage(), 'Abbrechen').click());
      expect(protokoll).toEqual([]);
      await act(async () => void zeile(host, 'Anhang.exe').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      await act(async () => knopf(frage(), 'Starten').click());
      expect(protokoll).toEqual(['öffnen P:/Projekte/2026-014 EFH Anhang.exe']);
    } finally {
      EINTRAEGE.pop();
    }
  });
});
