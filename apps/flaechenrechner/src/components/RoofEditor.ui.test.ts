// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { rectPoints } from '@core/geometry';
import type { OutlineShape } from '@core/model';
import { addDatei, createOutline, createProject } from '@core/model';
import { useEditor } from '../store/store';
import { RoofEditor } from './RoofEditor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ifc = vi.hoisted(() => ({ waehrend: null as (() => void) | null }));
vi.mock('@core/platform/ifc', () => ({ loadIfc: async () => (ifc.waehrend?.(), { elements: [] }), ifcReference: () => null }));

let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  ifc.waehrend = null;
});

/** Umriss 10 × 8 m unter einem waagerechten Dach aus dem Modell (3 m) */
async function erkennen() {
  const p = createProject('Haus');
  const umriss = { ...createOutline(rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 })), dach: { typ: 'modell', traufhoehe: 3, neigung: 0 } } as OutlineShape;
  p.storeys[0].shapes.push(umriss);
  p.dachModell = { name: 'Dach', triangles: [0, 0, 3, 10, 0, 3, 10, 8, 3, 0, 0, 3, 10, 8, 3, 0, 8, 3] };
  const { project } = addDatei(p, 'modell.ifc', 'ifc', new Uint8Array([1]));
  useEditor.getState().loadProject(project, project, 'Haus.oap');
  const geaendert: unknown[] = [];
  const host = document.body.appendChild(document.createElement('div'));
  act(() => {
    root = createRoot(host);
    root.render(createElement(RoofEditor, { shape: umriss, storey: project.storeys[0], project, onChange: (d) => geaendert.push(d) }));
  });
  await act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Dachform und Gauben erkennen')!.click();
    await new Promise((r) => setTimeout(r, 20));
  });
  return { host, geaendert };
}

it('Dach erkennen: während des Lesens am Gebäude geändert – das veraltete Ergebnis wird nicht übernommen', async () => {
  ifc.waehrend = () => useEditor.getState().update((p) => ({ ...p, storeys: p.storeys.map((s) => ({ ...s, hoehe: 2.5 })) }));
  const { host, geaendert } = await erkennen();
  expect(geaendert).toEqual([]);
  expect(host.textContent).toContain('Das Gebäude wurde inzwischen geändert');
});

it('Gegenprobe: ohne Änderung wird das Dach übernommen', async () => {
  const { geaendert } = await erkennen();
  expect(geaendert).toEqual([expect.objectContaining({ typ: 'flach' })]);
});
