// @vitest-environment happy-dom
import type { FunctionComponent } from 'react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IfcExtract } from '@core/ifcData';
import type { Project } from '@core/model';
import { addDatei, createRoom } from '@core/model';
import { rectPoints } from '@core/geometry';
import { App } from './App';
import { bauteileLaden, useBauteile } from './bauteile';
import { KostenDruck } from './components/KostenDruck';
import { exportDefault } from './export/excel';
import { buildKostenContext } from './export/exportData';
import { berechne } from './kosten';
import { mengen } from './mengen';
import { useKosten } from './store';
import { projektMitAnbau } from './testdaten';
import type { IfcWand } from './waende';

/** Lesen des IFC-Modells und Öffnen einer Datei: Ergebnis von außen freigeben */
const mock = vi.hoisted(() => ({
  ifc: null as null | { fertig: (x: IfcExtract) => void; fehler: (e: Error) => void },
  oeffnen: null as null | ((r: { project: Project; datei: string; basis: Project | null; bericht: string[]; extract?: IfcExtract } | null) => void),
}));
vi.mock('@core/platform/ifc', () => ({ loadIfc: () => new Promise((fertig, fehler) => (mock.ifc = { fertig, fehler })) }));
vi.mock('./datei', async (original) => ({
  ...(await original<typeof import('./datei')>()),
  oeffnen: () => new Promise((resolve) => (mock.oeffnen = resolve)),
}));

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
const EXTRACT: IfcExtract = { schema: 'IFC4', projectName: 'Haus', storeys: [], spaces: [], elements: [], offset: { x: 0, y: 0 } };

function projektMitIfc(): Project {
  const p = addDatei(projektMitAnbau(), 'Haus.ifc', 'ifc', new Uint8Array([1, 2, 3])).project;
  // ein weiterer Raum, damit die Näherung aus den Raumumfängen über 0 liegt
  p.storeys = p.storeys.map((s) => (s.name === 'EG' ? { ...s, shapes: [...s.shapes, createRoom(rectPoints({ x: 0.4, y: 5.2 }, { x: 11.6, y: 10.85 }), '0.4', 'Schlafen')] } : s));
  return { ...p, kosten: { positionen: [{ id: 'i', kg: '340', bezeichnung: 'Innenwände', bezug: 'iwf', mittel: 200 }] } };
}
const leeren = () => useBauteile.setState({ quelle: null, status: 'keins', waende: null });
beforeEach(() => {
  mock.ifc = null;
  mock.oeffnen = null;
  leeren();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  leeren();
});
const drucken = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith('Drucken / PDF'))!;

describe('Innenwandfläche ohne gelesenes IFC-Modell', () => {
  it('Excel wartet, bis die Wände gelesen sind', async () => {
    const p = projektMitIfc();
    // Dauer eines Exports ohne IFC-Modell als Maß
    await exportDefault(projektMitAnbau());
    const start = performance.now();
    await exportDefault(projektMitAnbau());
    const dauer = performance.now() - start;
    void bauteileLaden(p);
    let fertig = false;
    const lauf = exportDefault(p).then(() => (fertig = true));
    await vi.waitFor(() => expect(mock.ifc).not.toBeNull());
    await new Promise((r) => setTimeout(r, 200 + 3 * dauer));
    expect(fertig).toBe(false);
    mock.ifc!.fertig(EXTRACT);
    await lauf;
    expect(fertig).toBe(true);
    // Gegenprobe: gelesen – ein weiterer Export wartet nicht
    mock.ifc = null;
    await exportDefault(p);
    expect(mock.ifc).toBeNull();
  });

  it('Druck: gesperrt, solange gelesen wird; danach Hinweis und zutreffende Ermittlung, wenn das Modell nicht lesbar ist', async () => {
    const p = projektMitIfc();
    useKosten.getState().load(p);
    act(() => void bauteileLaden(p));
    render(KostenDruck, { onClose: () => undefined });
    expect(drucken(document.body).disabled).toBe(true);
    await vi.waitFor(() => expect(mock.ifc).not.toBeNull());
    await act(async () => mock.ifc!.fehler(new Error('defekt')));
    await warten();
    expect(drucken(document.body).disabled).toBe(false);
    const text = document.body.textContent!;
    expect(text).toContain('das IFC-Modell des Projekts ließ sich nicht lesen');
    expect(text).toContain('grobe Näherung aus den Raumumfängen');
    expect(text).not.toContain('Innenwände aus dem IFC-Modell');
    expect(buildKostenContext(p).scalars.hinweise).toContain('ließ sich nicht lesen');
    expect(buildKostenContext(p).collections.menge.find((m) => m.kurz === 'IWF')!.ermittlung).toContain('grobe Näherung');
  });

  it('Gegenprobe: mit Wänden, von Hand festgelegt oder ohne Position mit IWF kein Hinweis', () => {
    const p = projektMitIfc();
    const wand = {
      id: 'w',
      name: 'W',
      geschoss: 'EG',
      geschossKote: 0,
      achse: [
        { x: 6.1, y: 1 },
        { x: 6.1, y: 5 },
      ],
      laenge: 4,
      dicke: 0.2,
      z0: 0,
      z1: 3,
      flaeche: 12,
      grundriss: [],
      ansicht: [],
    } as unknown as IfcWand;
    expect(berechne(p, undefined, [wand]).hinweise.join(' ')).not.toContain('Innenwandfläche');
    expect(mengen(p, undefined, [wand]).iwf.ermittlung).toContain('aus dem IFC-Modell');
    expect(berechne(p, undefined, null).hinweise.join(' ')).toContain('Innenwandfläche');
    expect(berechne({ ...p, kosten: { ...p.kosten!, mengen: { iwf: 50 } } }, undefined, null).hinweise.join(' ')).not.toContain('Innenwandfläche');
    expect(berechne({ ...p, kosten: { positionen: [] } }, undefined, null).hinweise.join(' ')).not.toContain('Innenwandfläche');
  });
});

it('Öffnen: während des Lesens weitergearbeitet – erst nach Rückfrage ersetzen', async () => {
  const p = projektMitAnbau();
  useKosten.getState().load(p, 'Haus.oap', p);
  render(App);
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true }));
  });
  act(() => useKosten.getState().update((x) => ({ ...x, name: 'Weitergearbeitet' })));
  const neu = { ...projektMitAnbau(), name: 'Aus Datei' };
  await act(async () => mock.oeffnen!({ project: neu, datei: 'Neu.oap', basis: neu, bericht: [] }));
  await warten();
  expect(useKosten.getState().project.name).toBe('Weitergearbeitet');
  act(() => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Abbrechen')!.click());
  await warten();
  expect(useKosten.getState().project.name).toBe('Weitergearbeitet');
  expect(useKosten.getState().datei).toBe('Haus.oap');
});

it('IFC öffnen und abbrechen: die Wände des offenen Projekts bleiben; erst mit dem neuen Projekt gelten seine', async () => {
  const p = projektMitAnbau();
  const wand = { id: 'w' } as unknown as IfcWand;
  useKosten.getState().load(p, 'Haus.oap', p);
  render(App);
  await warten();
  act(() => useBauteile.setState({ quelle: null, status: 'fertig', waende: [wand] }));
  const oeffnen = async (antwort: string) => {
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true })));
    act(() => useKosten.getState().update((x) => ({ ...x, name: `Weitergearbeitet ${antwort}` })));
    const neu = addDatei({ ...projektMitAnbau(), name: 'Aus IFC' }, 'Neu.ifc', 'ifc', new Uint8Array([4, 5])).project;
    await act(async () => mock.oeffnen!({ project: neu, datei: 'Neu.ifc', basis: null, bericht: [], extract: EXTRACT }));
    await warten();
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === antwort)!.click());
    await warten();
  };
  await oeffnen('Abbrechen');
  expect(useKosten.getState().project.name).toBe('Weitergearbeitet Abbrechen');
  expect(useBauteile.getState().waende).toEqual([wand]);
  // Gegenprobe: ohne Speichern weiter → neues Projekt mit seinen (hier keinen) Wänden
  act(() => useKosten.getState().load(p, 'Haus.oap', p));
  await oeffnen('Nicht speichern');
  expect(useKosten.getState().project.name).toBe('Aus IFC');
  expect(useBauteile.getState().waende).toEqual([]);
});
