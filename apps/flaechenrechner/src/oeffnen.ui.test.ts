// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '@core/model';
import { App } from './App';
import { useEditor } from './store/store';

const dialog = vi.hoisted(() => ({ geoeffnet: 0, bytes: null as Uint8Array | null, waehrend: null as (() => void) | null }));
const pdf = vi.hoisted(() => ({ gerendert: 0, geschlossen: 0, fertig: () => undefined as void }));
vi.mock('@core/platform/projektDatei', async (original) => ({
  ...(await original<typeof import('@core/platform/projektDatei')>()),
  projektDateiWaehlen: async () => (++dialog.geoeffnet, dialog.waehrend?.(), { name: 'Haus kaputt.oap', pfad: null, bytes: dialog.bytes ?? new TextEncoder().encode('{kaputt') }),
}));
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  pickFile: async () => new File([new Uint8Array([1])], 'Grundriss.pdf'),
}));
vi.mock('@core/platform/pdfjs', () => ({
  pdfOeffnen: async () => ({ numPages: 1 }),
  pdfSeiteAlsBild: () => (pdf.gerendert++, new Promise((r) => (pdf.fertig = () => r({ dataUrl: 'data:,', breite: 100, hoehe: 50, meterJePixel: 0.0001 })))),
  pdfSchliessen: async () => void pdf.geschlossen++,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
/** offene Meldungen schließen – sie stehen in einem Speicher außerhalb von React und blieben sonst für den nächsten Test offen */
const meldungenSchliessen = async () => {
  for (let i = 0; i < 10; i++) {
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    await act(async () => document.querySelector<HTMLButtonElement>('.modal.rf button')?.click());
  }
};
afterEach(async () => {
  await meldungenSchliessen();
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Öffnen einer defekten Projektdatei (Q-6)', () => {
  it('verständliche Meldung mit Dateiname, das geöffnete Projekt bleibt unverändert, kein alert', async () => {
    const alert = vi.fn();
    window.alert = alert;
    const p = { ...createProject(), name: 'Bestand' };
    useEditor.getState().loadProject(p, p, 'Bestand.oap');
    const host = document.createElement('div');
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(createElement(App));
    });
    // „Öffnen …“ steht im Menü „Datei“ der Werkzeugleiste
    const datei = [...host.querySelectorAll<HTMLButtonElement>('.toolbar button')].find((b) => b.textContent?.trim() === 'Datei')!;
    act(() => datei.click());
    const knopf = [...document.querySelectorAll<HTMLButtonElement>('.menue [role="menuitem"]')].find((b) => b.textContent?.includes('Öffnen …'))!;
    await act(async () => knopf.click());
    for (let i = 0; i < 10 && !host.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    const meldung = host.querySelector('.modal.rf')!;
    expect(meldung.textContent).toContain('Die Datei „Haus kaputt.oap“ ließ sich nicht lesen: Keine gültige Projektdatei (.oap)');
    expect(meldung.textContent).toContain('Das geöffnete Projekt bleibt unverändert.');
    expect(useEditor.getState().project.name).toBe('Bestand');
    expect(alert).not.toHaveBeenCalled();
  });
});

const starten = () => {
  const p = createProject('Bestand');
  useEditor.getState().loadProject(p, p, 'Bestand.oap');
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
  return host;
};

describe('Strg+O und offene Dialoge', () => {
  it('hinter einem Dialog öffnet Strg+O nichts; Gegenprobe ohne Dialog', async () => {
    const host = starten();
    const strgO = () => act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true, cancelable: true })));
    act(() => useEditor.getState().setIfcOpen(true));
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    dialog.geoeffnet = 0;
    await strgO();
    expect(dialog.geoeffnet).toBe(0);
    act(() => useEditor.getState().setIfcOpen(false));
    await strgO();
    expect(dialog.geoeffnet).toBe(1);
  });
});

describe('PDF-Plan importieren', () => {
  it('Doppelklick auf „Importieren“: ein Lauf, ein Verlaufsschritt; Knöpfe währenddessen gesperrt', async () => {
    starten();
    const { planLaden } = await import('./components/BackgroundPanel');
    await act(async () => planLaden(useEditor.getState().project.storeys[0].id));
    const form = document.querySelector<HTMLFormElement>('[role="dialog"] form')!;
    const absenden = () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const schritte = useEditor.getState().past.length;
    act(() => {
      absenden();
      absenden();
    });
    expect(pdf.gerendert).toBe(1);
    expect([...form.querySelectorAll<HTMLButtonElement>('.dialog-buttons button')].map((b) => b.disabled)).toEqual([true, true]);
    await act(async () => pdf.fertig());
    expect(useEditor.getState().past.length).toBe(schritte + 1);
    // Maßstab 1:100: 0,1 mm auf dem Blatt sind 1 cm; die Angabe der Projektdatei heißt wie bisher
    expect(useEditor.getState().project.storeys[0].background).toMatchObject({ name: 'Grundriss.pdf', widthPx: 100, heightPx: 50, pdf: { metersPerPixelAt1: 0.0001 } });
    expect(useEditor.getState().pastAktionen.at(-1)).toBe('Plan laden');
    expect(pdf.geschlossen).toBe(1);
  });
});

describe('Öffnen und ungespeicherte Änderungen', () => {
  it('kommt während des Dateidialogs etwas dazu, wird erneut gefragt; „Abbrechen“ behält es (Q1)', async () => {
    const p = createProject('Bestand');
    useEditor.getState().loadProject(p, p, 'Bestand.oap');
    const host = document.createElement('div');
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(createElement(App));
    });
    const { serializeProject } = await import('@core/serialize');
    dialog.bytes = new TextEncoder().encode(serializeProject(createProject('Neu geöffnet')));
    dialog.waehrend = () => useEditor.getState().update((q) => ({ ...q, name: 'Bestand, bearbeitet' }));
    const { projektDateiOeffnen } = await import('./components/Toolbar');
    let lauf!: Promise<void>;
    await act(async () => void (lauf = projektDateiOeffnen()));
    for (let i = 0; i < 10 && !document.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    const abbrechen = [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Abbrechen')!;
    expect(abbrechen).toBeDefined();
    await act(async () => abbrechen.click());
    await act(async () => lauf);
    expect(useEditor.getState().project.name).toBe('Bestand, bearbeitet');
    dialog.bytes = null;
    dialog.waehrend = null;
  });
});
