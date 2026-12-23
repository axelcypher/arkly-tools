// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEntz } from './store';

/** Desktop: „Speichern unter …“ (Strg+Umschalt+S) und Fotos des Projekts im gemeinsamen Fotoordner */
const d = vi.hoisted(() => ({
  speichern: [] as { pfad: string | null; defaultName: string }[],
  fotoordner: [] as string[],
  onFoto: (_root: string, _pfad: string): void => undefined,
  geoeffnet: [] as unknown[],
}));
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  isTauri: () => true,
  saveMergedFile: async (o: { pfad: string | null; defaultName: string }) => (d.speichern.push(o), o.pfad ?? `/büro/${o.defaultName}`),
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ isMaximized: async () => false, onResized: async () => () => undefined, onCloseRequested: async () => () => undefined }) }));
vi.mock('./dateistand', () => ({ dateiStandLesen: async () => ({ groesse: 1, geaendert: 1 }) }));
vi.mock('@core/ui/ProjektWahl', async (original) => ({
  ...(await original<typeof import('@core/ui/ProjektWahl')>()),
  ProjektWahl: ({ onGewaehlt }: { onGewaehlt: (g: unknown) => void }) =>
    createElement(
      'button',
      { className: 'test-projekt', onClick: () => onGewaehlt({ ordner: '/p/2026-001', project: { name: 'Haus A', meta: { projektcode: '2026-001', vorhaben: '' } } }) },
      'Projekt',
    ),
}));
type FotoWahlProps = { fotoordner: string; onFoto: (root: string, pfad: string) => void };
vi.mock('./components/FotoWahl', () => ({ FotoWahl: (p: FotoWahlProps) => (d.fotoordner.push(p.fotoordner), (d.onFoto = p.onFoto), null) }));
vi.mock('./projekt', async (original) => ({
  ...(await original<typeof import('./projekt')>()),
  fotoImProjektOeffnen: async (_fs: unknown, root: string, pfad: string, projekt?: string | null) => void d.geoeffnet.push([root, pfad, projekt]),
}));
vi.mock('@core/einstellungen/pfade', async (original) => ({
  ...(await original<typeof import('@core/einstellungen/pfade')>()),
  usePfadWert: (id: string) => (id === 'ablage.fotoordner' ? 'Doku/Fotos' : ''),
}));
const { App } = await import('./App');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot> | null = null;
const render = () => {
  const host = document.body.appendChild(document.createElement('div'));
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
  return host;
};
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  useEntz.getState().laden({ fotos: [] }, {}, null);
  d.speichern = [];
  d.fotoordner = [];
});
const taste = (key: string, o: KeyboardEventInit = {}) => act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...o })));

describe('RECTIO auf dem Desktop', () => {
  it('Projektwahl lässt das offene Dokument unberührt; erst das Foto bringt sein Projekt mit, eines von außerhalb nicht (R4)', () => {
    const host = render();
    act(() => host.querySelector<HTMLButtonElement>('.test-projekt')!.click());
    expect(useEntz.getState().projekt).toBeNull();
    act(() => d.onFoto('/p/2026-001/Doku/Fotos', 'Nord.jpg'));
    act(() => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith('Projekt wählen'))!.click());
    act(() => d.onFoto('/kamera', 'IMG.jpg'));
    expect(d.geoeffnet).toEqual([
      ['/p/2026-001/Doku/Fotos', 'Nord.jpg', '2026-001 · Haus A'],
      ['/kamera', 'IMG.jpg', null],
    ]);
  });

  it('Strg+S schreibt in die geöffnete Datei, Strg+Umschalt+S mit Dialog; „Speichern unter …“ steht im Datei-Menü; Fotos aus dem gemeinsamen Fotoordner', async () => {
    const host = render();
    const menue = () => {
      act(() => [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === 'Datei')!.click());
      const p = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((x) => x.textContent?.startsWith('Speichern unter'))!;
      const r = { text: p.textContent, gesperrt: p.getAttribute('aria-disabled') };
      act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
      return r;
    };
    // Start mit der Projektwahl; die Fotowahl sucht im gemeinsamen Fotoordner (Einstellung „Pfade und Benennung“)
    act(() => host.querySelector<HTMLButtonElement>('.test-projekt')!.click());
    expect(d.fotoordner.at(-1)).toBe('Doku/Fotos');
    expect(menue()).toMatchObject({ gesperrt: 'true', text: expect.stringContaining('Erst ein Foto hinzufügen') });
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/png', 10, 8, new Uint8Array(4)));
    act(() => useEntz.getState().gespeichert('/büro/Süd.entz', undefined, { groesse: 1, geaendert: 1 }));
    expect(menue()).toMatchObject({ gesperrt: null, text: expect.stringContaining('Strg+Umschalt+S') });
    await taste('s');
    expect(d.speichern.map((o) => o.pfad)).toEqual(['/büro/Süd.entz']);
    await taste('S', { shiftKey: true });
    expect(d.speichern[1]).toMatchObject({ pfad: null, defaultName: 'Süd (Kopie).entz' });
  });
});
