// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { rectPoints } from '@core/geometry';
import { createOutline, createProject } from '@core/model';
import { useEditor } from '../store/store';
import View3D from './View3D';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('3D-Ansicht ohne WebGL', () => {
  // happy-dom kennt kein WebGL – wie ein Rechner mit gesperrter Grafikkarte
  it('sagt es an Ort und Stelle, statt die App abstürzen zu lassen', () => {
    const p = createProject('Haus');
    p.storeys[0].shapes.push(createOutline(rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 })));
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    const host = document.createElement('div');
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(createElement(View3D));
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/3D-Ansicht steht auf diesem Gerät nicht zur Verfügung/);
    expect(host.querySelector('.legende-tafel')).toBeNull();
  });
});
