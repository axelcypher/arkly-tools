// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, describe, expect, it } from 'vitest';
import { App } from './App';
import { demoLaden } from './demo';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
afterAll(() => act(() => root?.unmount()));

describe('Projektwahl', () => {
  it('liegt über der Oberfläche: das offene Projekt bleibt darunter stehen', async () => {
    await demoLaden();
    const w = window as { __TAURI_INTERNALS__?: unknown; __TAURI_EVENT_PLUGIN_INTERNALS__?: unknown };
    w.__TAURI_INTERNALS__ = { invoke: async () => null, transformCallback: () => 0, metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } } };
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    const host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => {
      root = createRoot(host);
      root.render(createElement(App));
    });
    for (let i = 0; i < 80 && !host.querySelector('.pw-ebene'); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(host.querySelector('.pw-ebene')).not.toBeNull();
    expect(host.querySelector('.ava-nav')).not.toBeNull();
    expect(host.querySelector('main.karte')).not.toBeNull();
  });
});
