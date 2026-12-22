// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@core/model';
import { createProject } from '@core/model';
import { zwischenstandLaden } from '@core/platform/zwischenstand';
import { hinweiseLeeren } from '@core/ui/Hinweis';
import type { GewaehltesProjekt } from '@core/ui/ProjektWahl';
import { App } from './App';
import type { Geoeffnet } from './datei';
import { gleicheDatei } from './datei';
import { useKosten } from './store';

/** Speichern ohne Dateisystem: jeder Aufruf hängt, bis der Test ihn freigibt; Öffnen aus ATLAS von Hand auslösen */
const mock = vi.hoisted(() => ({
  laeufe: [] as { project: Project; fertig: (ok?: boolean) => void }[],
  oeffnen: null as null | ((r: Geoeffnet | null) => void),
  ausAtlas: null as null | ((g: GewaehltesProjekt) => Promise<boolean>),
}));
vi.mock('./datei', async (original) => ({
  ...(await original<typeof import('./datei')>()),
  oeffnen: () => new Promise<Geoeffnet | null>((r) => (mock.oeffnen = r)),
  speichern: (project: Project, datei: string | null) => new Promise((resolve) => mock.laeufe.push({ project, fertig: (ok = true) => resolve(ok ? { datei: datei ?? 'Neu.oap', project } : null) })),
}));
vi.mock('@core/ui/dateiAusAtlas', async (original) => ({
  ...(await original<typeof import('@core/ui/dateiAusAtlas')>()),
  useProjektdateiAusAtlas: (_app: string, fn: (g: GewaehltesProjekt) => Promise<boolean>) => void (mock.ausAtlas = fn),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement;
const st = () => useKosten.getState();
const warten = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const taste = async (key: string) => {
  await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true })));
  await warten();
};
const frage = () => host.querySelector('.modal.rf');
const klick = async (text: string) => {
  const b = [...host.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim() === text)!;
  await act(async () => b.click());
  await warten();
};
const umbenennen = (name: string) => act(() => st().update((p) => ({ ...p, name })));
const fertig = async (i: number, ok = true) => {
  await act(async () => mock.laeufe[i].fertig(ok));
  await warten();
};

beforeEach(() => {
  mock.laeufe = [];
  hinweiseLeeren();
  const p = { ...createProject(), name: 'Bestand' };
  st().load(p, 'Bestand.oap', p);
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
});
afterEach(async () => {
  // offene Läufe beenden: das nächste Speichern wartet auf sie
  for (const l of mock.laeufe) l.fertig(false);
  await warten();
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('Speichern und Verwerfen, während ein Speichern läuft', () => {
  it('Strg+S, weiterarbeiten, „Neu“ und „Speichern“: die letzte Änderung wird geschrieben, erst dann ersetzt', async () => {
    umbenennen('A1');
    await taste('s');
    umbenennen('A2');
    await taste('n');
    // das laufende Speichern entscheidet zuerst; danach steht noch A2 aus
    await fertig(0);
    expect(frage()?.textContent).toContain('A2');
    await klick('Speichern');
    expect(mock.laeufe.map((l) => l.project.name)).toEqual(['A1', 'A2']);
    expect(st().project.name).toBe('A2');
    await fertig(1);
    expect(st().project.name).toBe(createProject().name);
    expect(st().dirty).toBe(false);
  });

  it('Änderung während des Speicherns aus der Rückfrage: es wird erneut gefragt statt ersetzt', async () => {
    umbenennen('A1');
    await taste('n');
    await klick('Speichern');
    umbenennen('A2');
    await fertig(0);
    expect(st().project.name).toBe('A2');
    expect(frage()?.textContent).toContain('A2');
    await klick('Abbrechen');
    expect(st()).toMatchObject({ dirty: true, datei: 'Bestand.oap' });
  });

  it('drei schnelle Strg+S: jedes wird der Reihe nach ausgeführt, keines verworfen', async () => {
    umbenennen('A1');
    await taste('s');
    await taste('s');
    umbenennen('A2');
    await taste('s');
    expect(mock.laeufe).toHaveLength(1);
    await fertig(0);
    await fertig(1);
    await fertig(2);
    expect(mock.laeufe.map((l) => l.project.name)).toEqual(['A1', 'A2', 'A2']);
    expect(st().dirty).toBe(false);
  });

  it('„Verwerfen“ des wiederhergestellten Stands während des Speicherns: der gespeicherte Stand bleibt, nach Abbruch wird verworfen', async () => {
    const basis = { ...createProject(), name: 'Datei' };
    const wieder = () => act(() => st().wiederherstellen({ ...basis, name: 'Wiederhergestellt' }, 'Datei.oap', basis));
    wieder();
    await taste('s');
    await klick('Verwerfen …');
    await klick('Verwerfen');
    expect(st().project.name).toBe('Wiederhergestellt');
    await fertig(0);
    // Datei und Ansicht stimmen überein
    expect(st()).toMatchObject({ dirty: false, project: { name: 'Wiederhergestellt' } });
    expect(st().basis!.name).toBe('Wiederhergestellt');
    wieder();
    await taste('s');
    await klick('Verwerfen …');
    await klick('Verwerfen');
    await fertig(1, false);
    expect(st()).toMatchObject({ dirty: false, project: { name: 'Datei' } });
  });

  it('dieselbe Datei aus ATLAS, vorher gespeichert: der ältere Stand ersetzt den gespeicherten nicht', async () => {
    const alt = structuredClone(st().project);
    umbenennen('A1');
    let ergebnis: Promise<boolean>;
    await act(async () => void (ergebnis = mock.ausAtlas!({ project: alt, datei: 'Bestand.oap', ordner: '', neu: false })));
    await warten();
    await klick('Speichern');
    await fertig(0);
    expect(await ergebnis!).toBe(true);
    expect(st()).toMatchObject({ dirty: false, project: { name: 'A1' } });
  });

  it('dieselbe Datei in anderer Schreibweise des Pfads gilt als dieselbe', async () => {
    expect(gleicheDatei('P:\\Haus\\A.oap', 'p:/haus/a.oap')).toBe(true);
    expect(gleicheDatei('P:\\Haus\\A.oap', 'P:\\Haus\\B.oap')).toBe(false);
    expect(gleicheDatei(null, 'P:\\Haus\\A.oap')).toBe(false);
    const alt = structuredClone(st().project);
    act(() => st().load(alt, 'P:\\Haus\\A.oap', alt));
    umbenennen('A1');
    await act(async () => void mock.ausAtlas!({ project: alt, datei: 'p:/haus/a.oap', ordner: '', neu: false }));
    await warten();
    await klick('Speichern');
    await fertig(0);
    expect(st().project.name).toBe('A1');
  });

  it.each([
    ['unverändert', null, 'Stand heute'],
    ['ungespeichert, „Nicht speichern“', 'Nicht speichern', 'Stand heute'],
    ['ungespeichert, „Speichern“', 'Speichern', 'Gestern geändert'],
  ])('Datei aus ATLAS beim Start, ihr Zwischenstand wird noch gelesen – %s: es gilt der neueste Stand', async (fall, antwort, name) => {
    const alt = { ...createProject(), name: 'Stand gestern' };
    const neu = { ...structuredClone(alt), name: 'Stand heute' };
    act(() => useKosten.setState({ project: createProject(), datei: null, basis: null, dirty: false, dokument: 0 }));
    // ohne IndexedDB liest zwischenstandLaden nicht
    vi.stubGlobal('indexedDB', {});
    let frei!: (roh: unknown) => void;
    const laden = zwischenstandLaden({
      app: `test-${fall}`,
      lesen: () => new Promise((r) => (frei = r)),
      pruefen: () => ({ project: antwort ? { ...alt, name: 'Gestern geändert' } : alt }),
      darf: () => st().dokument === 0,
      uebernehmen: (r) => st().wiederherstellen(r.project, '/P/a.oap', alt),
      abgelehnt: () => undefined,
    });
    let ergebnis!: Promise<boolean>;
    await act(async () => void (ergebnis = mock.ausAtlas!({ project: neu, datei: '/P/a.oap', ordner: '/P', neu: false })));
    await act(async () => {
      frei({});
      await laden;
    });
    await warten();
    if (antwort) await klick(antwort);
    if (antwort === 'Speichern') await fertig(0);
    expect(await ergebnis).toBe(true);
    expect(st()).toMatchObject({ dirty: false, datei: '/P/a.oap', project: { name } });
  });

  it('„Öffnen“ derselben Datei, beim Lesen weitergearbeitet und dann gespeichert: der ältere Stand ersetzt den gespeicherten nicht', async () => {
    const alt = structuredClone(st().project);
    act(() => st().load(alt, '/P/a.oap', alt));
    await taste('o');
    umbenennen('A1');
    await act(async () => mock.oeffnen!({ project: alt, datei: '/P/a.oap', basis: alt, bericht: [] }));
    await warten();
    await klick('Speichern');
    await fertig(0);
    expect(st()).toMatchObject({ dirty: false, project: { name: 'A1' } });
    // Gegenprobe: eine andere Datei wird geladen
    await taste('o');
    const andere = { ...createProject(), name: 'Andere' };
    await act(async () => mock.oeffnen!({ project: andere, datei: '/P/b.oap', basis: andere, bericht: [] }));
    await warten();
    expect(st()).toMatchObject({ dirty: false, project: { name: 'Andere' }, datei: '/P/b.oap' });
  });

  it('aus einem IFC-Modell geöffnet: gilt als ungespeichert, „Neu“ fragt nach', async () => {
    await taste('o');
    await act(async () => mock.oeffnen!({ project: { ...createProject(), name: 'Aus IFC' }, datei: '/P/Haus.oap', basis: null, bericht: [] }));
    await warten();
    expect(st()).toMatchObject({ dirty: true, wiederhergestellt: null, project: { name: 'Aus IFC' } });
    await taste('n');
    expect(frage()?.textContent).toContain('Aus IFC');
    await klick('Abbrechen');
    expect(st().project.name).toBe('Aus IFC');
  });

  it('Rückmeldung „Gespeichert“ nur nach gelungenem Speichern', async () => {
    umbenennen('A1');
    await taste('s');
    await fertig(0, false);
    expect(document.body.textContent).not.toContain('Gespeichert');
    await taste('s');
    await fertig(1);
    expect(document.body.textContent).toContain('Gespeichert');
  });
});
