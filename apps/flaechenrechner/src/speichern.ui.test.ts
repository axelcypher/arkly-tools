// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile } from '@core/archive';
import { createProject } from '@core/model';
import { hinweiseLeeren, HinweisHost } from '@core/ui/Hinweis';
import { projektNeu, projektSpeichernAktion, projektSpeichernBefehl } from './components/Toolbar';
import { useEditor } from './store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Speichern mit langsamem Schreiben: jedes endet erst auf Abruf */
const d = vi.hoisted(() => ({
  geschrieben: [] as string[],
  enden: [] as ((pfad: string | null) => void)[],
  /** Antworten auf „Änderungen speichern?“ der Reihe nach; true = „Speichern“, sonst „Abbrechen“ */
  antworten: [] as boolean[],
  rueckfragen: 0,
  lesen: (_b: Uint8Array): string => '',
}));
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  saveMergedFile: async (o: { build: (v: Uint8Array | null) => Uint8Array }) => {
    d.geschrieben.push(d.lesen(o.build(null)));
    return new Promise((r) => d.enden.push(r));
  },
}));
vi.mock('@core/ui/Rueckfrage', async (original) => ({
  ...(await original<typeof import('@core/ui/Rueckfrage')>()),
  aenderungenSpeichern: async (_name: string, speichern: () => Promise<boolean>) => (d.rueckfragen++, d.antworten.shift() ? speichern() : false),
}));
d.lesen = (b) => readProjectFile(b).name;

const umbenennen = (name: string) => useEditor.getState().update((p) => ({ ...p, name }));
const ende = async (i: number, pfad: string | null = '/büro/A.oap') => {
  await vi.waitFor(() => expect(d.enden[i]).toBeDefined());
  d.enden[i](pfad);
};
beforeEach(() => {
  Object.assign(d, { geschrieben: [], enden: [], antworten: [], rueckfragen: 0 });
  const p = createProject('Bestand');
  useEditor.getState().loadProject(p, p, '/büro/A.oap');
  umbenennen('A1');
});

describe('Speichern in der Rückfrage vor „Neu“ (Q4)', () => {
  it('Änderung während des Schreibens: erneut fragen; Abbrechen behält sie', async () => {
    d.antworten = [true, false];
    const lauf = projektNeu();
    await vi.waitFor(() => expect(d.geschrieben).toEqual(['A1']));
    umbenennen('A2');
    await ende(0);
    expect(await lauf).toBe(false);
    expect(d.rueckfragen).toBe(2);
    expect(useEditor.getState()).toMatchObject({ dirty: true, project: { name: 'A2' } });
  });

  it('Gegenprobe: ohne Änderung eine Frage, danach das neue Projekt', async () => {
    d.antworten = [true];
    const lauf = projektNeu();
    await ende(0);
    expect(await lauf).toBe(true);
    expect(d.rueckfragen).toBe(1);
    expect(useEditor.getState().begonnen).toBe(true);
  });
});

describe('mehrere Speichern nacheinander', () => {
  it('warten zwei auf das erste, gelingen beide', async () => {
    const laeufe = [projektSpeichernAktion(), projektSpeichernAktion(), projektSpeichernAktion()];
    umbenennen('A2');
    for (const i of [0, 1, 2]) await ende(i);
    expect(await Promise.all(laeufe)).toEqual([true, true, true]);
    expect(d.geschrieben).toEqual(['A1', 'A2', 'A2']);
  });

  it('inzwischen ein anderes Projekt offen: das wird nicht ungefragt gespeichert', async () => {
    const laeufe = [projektSpeichernAktion()];
    await vi.waitFor(() => expect(d.geschrieben).toEqual(['A1']));
    laeufe.push(projektSpeichernAktion());
    const p = createProject('B');
    useEditor.getState().loadProject(p, p, '/büro/B.oap');
    await ende(0);
    await new Promise((r) => setTimeout(r, 0));
    d.enden[1]?.('/büro/B.oap');
    expect(await Promise.all(laeufe)).toEqual([true, false]);
    expect(d.geschrieben).toEqual(['A1']);
  });
});

describe('Rückmeldung „Gespeichert“', () => {
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    root = createRoot(document.body.appendChild(document.createElement('div')));
    act(() => root.render(createElement(HinweisHost)));
  });
  afterEach(() => {
    act(() => hinweiseLeeren());
    act(() => root.unmount());
  });
  const hinweis = () => document.querySelector('.hinweis-text')?.textContent;

  it('nur, wenn geschrieben ist – nicht nach Abbruch', async () => {
    let lauf = projektSpeichernBefehl();
    await act(async () => (await ende(0, null), await lauf));
    expect(hinweis()).toBeUndefined();
    lauf = projektSpeichernBefehl();
    await act(async () => (await ende(1), await lauf));
    expect(hinweis()).toBe('Gespeichert');
  });
});
