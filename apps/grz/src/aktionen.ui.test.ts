// @vitest-environment happy-dom
import type { FunctionComponent } from 'react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rectPoints } from '@core/geometry';
import type { Project } from '@core/model';
import { createLageplanFlaeche, createOutline, createProject, createStorey } from '@core/model';
import { App } from './App';
import { GrzGfzView } from './components/GrzGfzView';
import { NachweisDruck } from './components/NachweisDruck';
import { istLeer, useGrz } from './store';
import { projekt } from './testdaten';

/** Öffnen und IFC-Aktualisieren ohne Dateisystem: Ergebnis von außen freigeben */
const mock = vi.hoisted(() => ({
  oeffnenAufrufe: 0,
  oeffnen: null as null | ((r: { project: Project; datei: string; basis: Project | null; bericht: string[] } | null) => void),
  /** Dateiwahl von „IFC aktualisieren …“ */
  ifc: null as null | ((f: { name: string; bytes: Uint8Array } | null) => void),
}));
vi.mock('./datei', async (original) => ({
  ...(await original<typeof import('./datei')>()),
  oeffnen: () =>
    new Promise((resolve) => {
      mock.oeffnenAufrufe++;
      mock.oeffnen = resolve;
    }),
}));
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  openFileWithPath: () =>
    new Promise((resolve) => {
      mock.ifc = resolve;
    }),
}));
/** leeres IFC-Modell */
vi.mock('@core/platform/ifc', () => ({ loadIfc: async () => ({ schema: 'IFC4', projectName: 'Haus', storeys: [], spaces: [], elements: [], offset: { x: 0, y: 0 } }) }));

const IFC_DATEI = { name: 'Export.ifc', bytes: new Uint8Array([1]) };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
function render<P extends object>(el: FunctionComponent<P>, props?: P): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(el, props));
  });
  return host;
}
const warten = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
beforeEach(() => {
  mock.oeffnenAufrufe = 0;
  mock.oeffnen = null;
  mock.ifc = null;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const st = () => useGrz.getState();
const taste = async (key: string) => {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }));
  });
};
const knopf = (host: ParentNode, text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text))!;

describe('Zwischenstand nur mit Grenze oder Unterlage', () => {
  const grenze = [{ id: 'g1', name: 'Flurstück 1', points: rectPoints({ x: 0, y: 0 }, { x: 20, y: 30 }) }];
  const unterlage = { bild: 'data:image/png;base64,AA==', x: 0, y: 0, breite: 10, hoehe: 10, deckkraft: 0.5 };
  const faelle: [string, Project][] = [
    ['Grenze', { ...createProject(), lageplan: { flaechen: [], grenze } }],
    ['Unterlage', { ...createProject(), lageplan: { flaechen: [], unterlage } } as unknown as Project],
  ];
  it.each(faelle)('%s: gilt als ungespeichert und bleibt sichtbar', (_, p) => {
    expect(istLeer(p)).toBe(false);
    st().wiederherstellen(p, null, null);
    expect(st().dirty).toBe(true);
    const host = render(App);
    expect(host.querySelector('.pw-einstieg')).toBeNull();
    expect(host.textContent).toContain('wiederhergestellt');
    expect(knopf(host, 'Speichern').disabled).toBe(false);
  });
  it('Gegenprobe: ein leerer Lageplan gilt als leer', () => {
    expect(istLeer({ ...createProject(), lageplan: { flaechen: [] } })).toBe(true);
  });
});

describe('IFC aktualisieren und Öffnen während der Arbeit', () => {
  const ifcAktualisieren = async (host: HTMLElement) => {
    act(() => knopf(host, 'Datei').click());
    const punkt = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].find((b) => b.textContent?.startsWith('IFC aktualisieren'))!;
    await act(async () => punkt.click());
    await warten();
  };
  it('Änderung während des Lesens: das Ergebnis des Imports wird verworfen, sonst übernommen', async () => {
    const p = projekt();
    st().load(p, 'Haus.oap', p);
    const host = render(App);
    await ifcAktualisieren(host);
    act(() => st().update((x) => ({ ...x, name: 'Weitergearbeitet' }), undefined, 'Name'));
    await act(async () => mock.ifc!(IFC_DATEI));
    await warten();
    expect(st().project.name).toBe('Weitergearbeitet');
    expect(document.querySelector('.modal.rf')?.textContent).toContain('IFC nicht übernommen');
    // Gegenprobe
    act(() => (document.querySelector('.modal.rf button') as HTMLButtonElement).click());
    await warten();
    await ifcAktualisieren(host);
    await act(async () => mock.ifc!(IFC_DATEI));
    await warten();
    expect(st().project.dateien?.map((d) => d.name)).toEqual(['Export.ifc']);
    expect(st().pastAktionen.at(-1)).toBe('IFC aktualisieren');
  });
  it('anderes Projekt geöffnet, während das IFC-Modell gelesen wird: bleibt unberührt', async () => {
    const p = projekt();
    st().load(p, 'Haus.oap', p);
    const host = render(App);
    await ifcAktualisieren(host);
    const anderes = { ...projekt(), name: 'Anderes' };
    act(() => st().load(anderes, 'Anderes.oap', anderes));
    await act(async () => mock.ifc!(IFC_DATEI));
    await warten();
    expect(st().project.name).toBe('Anderes');
    act(() => (document.querySelector('.modal.rf button') as HTMLButtonElement).click());
    await warten();
  });
  it('Änderung, während eine Datei geöffnet wird: erst nach Rückfrage ersetzen', async () => {
    const p = projekt();
    st().load(p, 'Haus.oap', p);
    render(App);
    await taste('o');
    act(() => st().update((x) => ({ ...x, name: 'Weitergearbeitet' }), undefined, 'Name'));
    const neu = { ...projekt(), name: 'Aus Datei' };
    await act(async () => mock.oeffnen!({ project: neu, datei: 'Neu.oap', basis: neu, bericht: [] }));
    await warten();
    expect(st().project.name).toBe('Weitergearbeitet');
    act(() => knopf(document.querySelector('.modal.rf')!, 'Abbrechen').click());
    await warten();
    expect(st().project.name).toBe('Weitergearbeitet');
    expect(st().datei).toBe('Haus.oap');
  });
});

describe('Tastenkürzel', () => {
  it('Strg+O und Strg+P wirken nicht hinter einem Dialog; Strg+P übernimmt eine offene Eingabe', async () => {
    const p = projekt();
    st().load(p, 'Haus.oap', p);
    const host = render(App);
    const esc = () => act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await taste('p');
    expect(host.querySelectorAll('.report-backdrop')).toHaveLength(1);
    await taste('o');
    expect(mock.oeffnenAufrufe).toBe(0);
    esc();
    const feld = [...host.querySelectorAll<HTMLInputElement>('.grz-fest input')].find((i) => i.value === '0,4' || i.value === '0,40')!;
    act(() => {
      feld.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld, '0,35');
      feld.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await taste('p');
    expect(st().project.massNutzung?.grz).toBe(0.35);
    expect(host.querySelectorAll('.report-backdrop')).toHaveLength(1);
    // Gegenprobe: ohne Dialog öffnet Strg+O
    esc();
    act(() => st().load(p, 'Haus.oap', p));
    await taste('o');
    expect(mock.oeffnenAufrufe).toBe(1);
  });
});

describe('Einstufung offener Fälle', () => {
  const einstufung = (p: Project) => {
    st().load(p);
    const h = [...render(GrzGfzView).querySelectorAll('h4')].find((x) => x.textContent === 'Einstufung offener Fälle');
    const felder = [...(h?.parentElement?.querySelectorAll('select') ?? [])].filter((s) => [...s.options].some((o) => o.value === 'offen'));
    return felder.map((s) => s.closest('label, .field')?.textContent ?? '');
  };
  it('BauNVO 1962 im Gewerbegebiet: Garage lässt sich einstufen (Gegenprobe: im WA nicht offen)', () => {
    const p = projekt();
    p.lageplan!.flaechen = [{ ...createLageplanFlaeche(rectPoints({ x: 14, y: 0 }, { x: 18, y: 6 }), 'Garage'), nutzung: 'garage', versiegelung: 'voll' }];
    p.massNutzung = { ...p.massNutzung, gebietsart: 'GE' };
    expect(einstufung(p).some((t) => /Garage/.test(t))).toBe(true);
    act(() => root?.unmount());
    root = null;
    expect(einstufung({ ...p, massNutzung: { ...p.massNutzung, gebietsart: 'WA' } }).some((t) => /Garage/.test(t))).toBe(false);
  });
  it('Kellergeschoss außerhalb der Hauptanlage vor 1990 ohne Lageplan-Fläche: „unterirdisch“ lässt sich einstufen', () => {
    const p = projekt();
    p.lageplan!.flaechen = [];
    p.massNutzung = { ...p.massNutzung, gelaende: 0 };
    p.storeys.unshift({ ...createStorey('UG', 2.6), elevation: -2.8, shapes: [createOutline(rectPoints({ x: 0, y: 0 }, { x: 18, y: 11.25 }))] });
    expect(einstufung(p).some((t) => /unterirdisch/i.test(t))).toBe(true);
  });
});

it('Innenhof: die Hauptanlage ist in Plan und Druck ein Pfad mit Loch, nicht gefüllt', () => {
  const p = projekt();
  for (const s of p.storeys) s.shapes = [createOutline(rectPoints({ x: 0, y: 0 }, { x: 12, y: 12 })), { ...createOutline(rectPoints({ x: 4, y: 4 }, { x: 8, y: 8 })), subtract: true }];
  st().load(p);
  const pruefen = (host: HTMLElement) => {
    const pfade = [...host.querySelectorAll('svg path')].filter((x) => /hatch/.test(x.getAttribute('fill') ?? ''));
    expect(pfade).toHaveLength(1);
    expect(pfade[0].getAttribute('d')!.match(/M/g)).toHaveLength(2);
    expect((pfade[0].getAttribute('fill-rule') ?? '').toLowerCase()).toBe('evenodd');
  };
  pruefen(render(GrzGfzView));
  act(() => root?.unmount());
  render(NachweisDruck, { onClose: () => undefined });
  pruefen(document.querySelector<HTMLElement>('.druckansicht')!);
});
