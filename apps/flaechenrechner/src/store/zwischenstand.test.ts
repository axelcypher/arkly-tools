// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { indexedDbNachbau } from '@core/__fixtures__/indexedDb';
import { rectPoints } from '@core/geometry';
import type { Project } from '@core/model';
import { createProject, createRoom } from '@core/model';
import { serializeProject } from '@core/serialize';

/*
 * Zwischenstand über den Kern (platform/zwischenstand): Datenbank, Store und Schlüssel bleiben, jedes frühere Format
 * bleibt lesbar – sonst ginge beim Update ungespeicherte Arbeit verloren.
 */
const DB = 'arch-flaechen-tool';
const KEY = 'arch-flaechen-tool:autosave';
let idb: ReturnType<typeof indexedDbNachbau>;

function projekt(name = 'Zwischenstand'): Project {
  const p = createProject(name);
  p.storeys[0].shapes.push(createRoom(rectPoints({ x: 0, y: 0 }, { x: 3, y: 3 }), '1', 'Wohnen'));
  return p;
}
const ablegen = (wert: unknown) => idb.steuerung.datenbanken.set(DB, new Map([['autosave', new Map([[KEY, wert]])]]));
const gespeichert = () => idb.steuerung.datenbanken.get(DB)?.get('autosave')?.get(KEY) as { project: Project; basis: Project | null; datei: string | null; zeit: number } | undefined;
/** frisches Modul wie nach einem Neustart; wartet, bis der Zwischenstand geprüft ist */
async function neustart() {
  vi.resetModules();
  const m = await import('./store');
  await vi.waitFor(() => expect(idb.steuerung.geoeffnet).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 20));
  return m;
}

beforeEach(() => {
  idb = indexedDbNachbau();
  vi.stubGlobal('indexedDB', idb.indexedDB);
  localStorage.clear();
});

describe('QUADRIO: Zwischenstand nach Neustart', () => {
  it('seit 0.10: Projekt mit Stand der Datei; weicht er ab, gilt er als ungespeichert', async () => {
    const p = projekt();
    ablegen({ project: p, basis: createProject('Zwischenstand'), datei: 'Haus.oap', zeit: 1_790_000_000_000 });
    const { useEditor } = await neustart();
    const s = useEditor.getState();
    expect([s.project.name, s.datei, s.dirty, s.wiederhergestellt]).toEqual(['Zwischenstand', 'Haus.oap', true, 1_790_000_000_000]);
    expect(s.project.storeys[0].shapes).toHaveLength(1);
  });

  it('gleich wie die Datei: geöffnet, aber weder ungespeichert noch mit Hinweis', async () => {
    const p = projekt();
    ablegen({ project: p, basis: structuredClone(p), datei: 'Haus.oap' });
    const { useEditor } = await neustart();
    const s = useEditor.getState();
    expect([s.datei, s.dirty, s.wiederhergestellt]).toEqual(['Haus.oap', false, null]);
  });

  it('bis 0.10: nur das Projekt', async () => {
    ablegen(projekt('Alt'));
    const { useEditor } = await neustart();
    expect([useEditor.getState().project.name, useEditor.getState().dirty]).toEqual(['Alt', true]);
  });

  it('bis 0.1: JSON-Text im localStorage; er verschwindet erst, wenn der Stand in der Datenbank liegt', async () => {
    localStorage.setItem(KEY, serializeProject(projekt('Sehr alt')));
    const { useEditor, zwischenstandSichern } = await neustart();
    expect(useEditor.getState().project.name).toBe('Sehr alt');
    idb.steuerung.naechste = 'abbruch';
    expect(await zwischenstandSichern()).toBe(false);
    expect(localStorage.getItem(KEY)).not.toBeNull();
    useEditor.getState().update((p) => ({ ...p, name: 'Sehr alt, bearbeitet' }));
    expect(await zwischenstandSichern()).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(gespeichert()?.project.name).toBe('Sehr alt, bearbeitet');
    expect(gespeichert()?.zeit).toBeGreaterThan(0);
  });

  it('inzwischen ein Projekt geöffnet oder neu begonnen: der Zwischenstand überschreibt es nicht', async () => {
    ablegen({ project: projekt(), basis: null, datei: null });
    vi.resetModules();
    const { useEditor, zwischenstandHolen } = await import('./store');
    useEditor.getState().newProject();
    await zwischenstandHolen();
    await new Promise((r) => setTimeout(r, 20));
    expect(useEditor.getState().project.storeys[0].shapes).toHaveLength(0);
    expect(useEditor.getState().begonnen).toBe(true);
  });

  it('ungespeicherter Stand trifft auf ein inzwischen begonnenes Projekt: angeboten und bis zur Antwort nicht überschrieben; „Laden“ fragt nach dem offenen (Q1)', async () => {
    ablegen({ project: projekt('Letzte Sitzung'), basis: null, datei: null });
    vi.resetModules();
    const fragen = vi.fn();
    const antworten: ((wahl: string) => void)[] = [];
    vi.doMock('@core/ui/Rueckfrage', async (original) => ({
      ...(await original<typeof import('@core/ui/Rueckfrage')>()),
      fragen: (f: { titel: string; text: string }) => (fragen(f.titel, f.text), new Promise((r) => antworten.push(r))),
    }));
    try {
      const { useEditor, zwischenstandSichern, verwerfenFrageAnmelden } = await import('./store');
      const verwerfen = vi.fn(async () => true);
      verwerfenFrageAnmelden(verwerfen);
      const b = projekt('Anderes');
      useEditor.getState().loadProject(b, b, 'Anderes.oap');
      await vi.waitFor(() => expect(fragen).toHaveBeenCalledTimes(1));
      expect(fragen.mock.calls[0][0]).toBe('Ungespeicherte Änderungen der letzten Sitzung');
      expect(fragen.mock.calls[0][1]).toContain('„Letzte Sitzung“');
      useEditor.getState().update((p) => ({ ...p, name: 'Anderes, bearbeitet' }));
      expect(await zwischenstandSichern()).toBe(false);
      expect(gespeichert()?.project.name).toBe('Letzte Sitzung');
      antworten[0]('laden');
      await vi.waitFor(() => expect(useEditor.getState().project.name).toBe('Letzte Sitzung'));
      expect(verwerfen).toHaveBeenCalledTimes(1);
      expect(useEditor.getState().dirty).toBe(true);
    } finally {
      vi.doUnmock('@core/ui/Rueckfrage');
    }
  });

  it('gespeicherter Stand trifft auf ein begonnenes Projekt: keine Frage', async () => {
    const p = projekt('Gespeichert');
    ablegen({ project: p, basis: structuredClone(p), datei: 'Haus.oap' });
    vi.resetModules();
    const { useEditor, zwischenstandSichern } = await import('./store');
    useEditor.getState().loadProject(projekt('Anderes'), null, null);
    useEditor.getState().update((q) => ({ ...q, name: 'Anderes 2' }));
    // eine offene Frage hielte das Schreiben auf Dauer auf
    await vi.waitFor(async () => expect(await zwischenstandSichern()).toBe(true));
    expect(gespeichert()?.project.name).toBe('Anderes 2');
  });

  it('ein Öffnen der Datenbank genügt für alle Schreibvorgänge (F9)', async () => {
    const { useEditor, zwischenstandSichern } = await neustart();
    for (const name of ['A', 'B', 'C']) {
      useEditor.getState().update((p) => ({ ...p, name }));
      expect(await zwischenstandSichern()).toBe(true);
    }
    expect(gespeichert()?.project.name).toBe('C');
    expect(idb.steuerung.geoeffnet).toBe(1);
  });
});

describe('QUADRIO: ungespeichert nach Rückgängig', () => {
  it('zurück zum Stand der Datei ist keine Änderung, darüber hinaus schon', async () => {
    const { useEditor } = await neustart();
    const p = projekt('Haus');
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    useEditor.getState().update((q) => ({ ...q, name: 'Haus 2' }), 'Projektdaten ändern');
    expect(useEditor.getState().dirty).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().dirty).toBe(false);
    useEditor.getState().redo();
    expect([useEditor.getState().dirty, useEditor.getState().pastAktionen]).toEqual([true, ['Projektdaten ändern']]);
  });

  it('derselbe Wert noch einmal: weder ein Schritt noch „ungespeichert“ (Q3)', async () => {
    const { useEditor } = await neustart();
    const p = projekt('Haus');
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    useEditor.getState().update((q) => ({ ...q, name: 'Haus', storeys: q.storeys.map((s) => ({ ...s })) }), 'Projektdaten ändern');
    expect([useEditor.getState().dirty, useEditor.getState().past.length]).toEqual([false, 0]);
  });

  it('Pfeiltasten in schneller Folge ergeben einen benannten Schritt', async () => {
    const { useEditor, auswahlVerschieben } = await neustart();
    const p = projekt('Haus');
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    useEditor.getState().select(p.storeys[0].shapes[0].id);
    for (let i = 0; i < 3; i++) auswahlVerschieben(0.1, 0);
    expect(useEditor.getState().pastAktionen).toEqual(['Fläche verschieben']);
    expect(useEditor.getState().project.storeys[0].shapes[0].points[0].x).toBeCloseTo(0.3);
  });
});
