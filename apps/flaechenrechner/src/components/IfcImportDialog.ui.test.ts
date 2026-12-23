// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '@core/model';
import { useEditor } from '../store/store';
import { IfcImportDialog } from './IfcImportDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const lesen = vi.hoisted(() => ({ ergebnis: null as unknown, fehler: null as Error | null }));
vi.mock('@core/platform/files', async (orig) => ({
  ...(await orig<typeof import('@core/platform/files')>()),
  pickFile: async () => new File([new Uint8Array([1, 2, 3])], 'modell.ifc'),
}));
vi.mock('@core/platform/ifc', () => ({
  loadIfc: async () => {
    if (lesen.fehler) throw lesen.fehler;
    return lesen.ergebnis;
  },
  ifcReference: () => null,
}));

// das große WebAssembly-Modul wird im Test nicht gebraucht (loadIfc ist ersetzt)
vi.mock('web-ifc', () => ({}));

let root: ReturnType<typeof createRoot> | null = null;
function oeffnen(): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(IfcImportDialog, { onClose: () => undefined }));
  });
  return host;
}
async function dateiWaehlen(host: HTMLElement) {
  const knopf = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('IFC-Datei wählen'))!;
  await act(async () => knopf.click());
  // Laden läuft asynchron (dynamische Importe): warten, bis der Ladeschritt vorbei ist
  for (let i = 0; i < 100 && host.querySelector('.busy'); i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  lesen.ergebnis = null;
  lesen.fehler = null;
});

describe('IFC-Import (Dialog)', () => {
  it('inzwischen ein anderes Projekt offen: nicht ungefragt dort hinzufügen, sondern melden', async () => {
    const laden = (name: string) => {
      const p = createProject(name);
      act(() => useEditor.getState().loadProject(p, p, `${name}.oap`));
    };
    laden('A');
    lesen.ergebnis = { schema: 'IFC4', projectName: 'X', storeys: [{ expressId: 1, name: 'EG', elevation: 0 }], spaces: [], elements: [] };
    const host = oeffnen();
    await dateiWaehlen(host);
    act(() => host.querySelector<HTMLInputElement>('input[type="radio"][value="hinzufuegen"]')!.click());
    laden('B');
    const vorher = useEditor.getState().project;
    await act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Inzwischen ist ein anderes Projekt offen: „B“');
    expect(useEditor.getState()).toMatchObject({ project: vorher, dirty: false });
  });

  it('neu angelegtes Projekt gilt als ungespeichert, bis es eine Datei hat (Q8)', async () => {
    act(() => useEditor.getState().newProject());
    lesen.ergebnis = { schema: 'IFC4', projectName: 'Aus IFC', storeys: [{ expressId: 1, name: 'EG', elevation: 0 }], spaces: [], elements: [] };
    const host = oeffnen();
    await dateiWaehlen(host);
    await act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(useEditor.getState()).toMatchObject({ dirty: true, datei: null, basis: null, wiederhergestellt: null, project: { name: 'Aus IFC' } });
    act(() => useEditor.getState().newProject());
  });

  it('Aktualisieren: von Hand gesetzte Geschosshöhe bleibt, der Bericht nennt keine „angesetzte“ Höhe', async () => {
    const wand = (storey: number, x1: number, z0: number, z1: number) => {
      const tris: number[] = [];
      const e = [[0, 0], [x1, 0], [x1, 10], [0, 10]]; // prettier-ignore
      e.forEach(([ax, ay], i) => {
        const [bx, by] = e[(i + 1) % 4];
        tris.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1);
      });
      for (const z of [z0, z1]) tris.push(0, 0, z, x1, 0, z, x1, 10, z, 0, 0, z, x1, 10, z, 0, 10, z);
      return { type: 'IFCWALL', storey, tris: new Float32Array(tris) };
    };
    const einlesen = async () => {
      const host = oeffnen();
      await dateiWaehlen(host);
      await act(async () => {
        host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 60));
      });
      const text = host.textContent ?? '';
      act(() => root?.unmount());
      document.body.innerHTML = '';
      return text;
    };
    act(() => useEditor.getState().newProject());
    lesen.ergebnis = {
      schema: 'IFC4',
      projectName: 'Galerie',
      storeys: [
        { name: 'EG', elevation: 0, expressId: 1, globalId: 'eg' },
        { name: 'Galerie', elevation: 2.5, expressId: 2, globalId: 'galerie' },
      ],
      spaces: [],
      elements: [wand(0, 10, 0, 5), wand(1, 2, 2.5, 5)],
    };
    expect(await einlesen()).toContain('teilweise ein anderes Geschoss');
    act(() => useEditor.getState().update((p) => ({ ...p, storeys: p.storeys.map((s) => (s.name === 'EG' ? { ...s, hoehe: 4.2 } : s)) }), 'Höhe'));
    const zweiter = await einlesen();
    expect(useEditor.getState().project.storeys.find((s) => s.name === 'EG')!.hoehe).toBe(4.2);
    expect(zweiter).toContain('aktualisiert');
    expect(zweiter).not.toContain('angesetzt');
    act(() => useEditor.getState().newProject());
  });

  it('ist ein Dialog mit Namen; der Hauptknopf „IFC-Datei wählen …“ hat den Fokus, nicht „Abbrechen“', () => {
    const host = oeffnen();
    const dlg = host.querySelector('[role="dialog"]');
    expect(document.getElementById(dlg!.getAttribute('aria-labelledby')!)?.textContent).toBe('IFC-Import');
    expect(document.activeElement?.textContent).toContain('IFC-Datei wählen');
  });

  it('Einleitung neutral („aus dem CAD-Programm“); nur die Export-Anleitung nennt ein bestimmtes Programm', () => {
    const host = oeffnen();
    const absaetze = [...host.querySelectorAll('[role="dialog"] p')].map((p) => p.textContent ?? '');
    expect(absaetze[0]).toContain('aus dem CAD-Programm');
    // Gegenprobe: keine Herstellerliste in der Einleitung
    expect(absaetze[0]).not.toMatch(/Archicad|Revit|Vectorworks/);
    // erlaubt: Schritt-für-Schritt-Anleitung zum Export aus einem bestimmten Programm
    expect(absaetze[1]).toMatch(/^Export aus Archicad: Datei → Speichern unter → IFC/);
  });

  it('unlesbare Datei: Klartext statt Ausnahmetext', async () => {
    lesen.fehler = new TypeError("Cannot read properties of undefined (reading 'arguments')");
    const host = oeffnen();
    await dateiWaehlen(host);
    const meldung = host.querySelector('[role="alert"]')?.textContent ?? '';
    expect(meldung).toContain('keine gültige IFC-Datei');
    expect(meldung).not.toContain('Cannot read'); // Gegenprobe: technischer Text bleibt im Protokoll
  });

  it('Datei ohne Geschosse wird eigens gemeldet; mit Geschossen erscheinen die Optionen, oberstes Geschoss oben, Einzahl richtig', async () => {
    lesen.ergebnis = { schema: 'IFC4', projectName: 'X', storeys: [], spaces: [], elements: [] };
    let host = oeffnen();
    await dateiWaehlen(host);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('keine Geschosse');
    act(() => root?.unmount());
    document.body.innerHTML = '';
    const eg = { expressId: 1, name: 'EG', elevation: 0 };
    const og = { expressId: 2, name: 'OG', elevation: 3 };
    lesen.ergebnis = { schema: 'IFC4', projectName: 'X', storeys: [eg, og], spaces: [{ storey: 0 }], elements: [{}] };
    host = oeffnen();
    await dateiWaehlen(host);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect([...host.querySelectorAll('.ifc-storeys li')].map((l) => l.textContent?.split(' ')[0])).toEqual(['OG', 'EG']);
    expect(host.textContent).toContain('1 Raum/Zone, 1 Bauteil');
    expect(host.textContent).toContain('(± 0,00 m, 1 Raum)');
    expect(host.querySelector('legend')?.textContent).toBe('Art des Imports');
    expect(document.activeElement?.textContent).toBe('Importieren');
  });
});
