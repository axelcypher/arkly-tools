// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexedDbNachbau } from '@core/__fixtures__/indexedDb';
import { createProject } from '@core/model';
import { projekt } from './testdaten';

let n = indexedDbNachbau();
beforeEach(() => {
  n = indexedDbNachbau();
  vi.stubGlobal('indexedDB', n.indexedDB);
  localStorage.clear();
  vi.resetModules();
});
afterEach(() => vi.unstubAllGlobals());

/** Bestand, wie ihn die Fassungen vor der gemeinsamen Ablage geschrieben haben */
const bestand = (wert: unknown) => n.steuerung.datenbanken.set('grz-nachweis', new Map([['autosave', new Map([['projekt', wert]])]]));
/** Laden beim Start abwarten (läuft beim Einbinden des Stores an) */
const geladen = () => new Promise((r) => setTimeout(r, 50));

describe('Zwischenstand von TERRIO beim Start', () => {
  it('ein Stand der bisherigen Fassung wird wiederhergestellt – mit Datei, Ausgangsstand und Zeitpunkt', async () => {
    const datei = projekt();
    bestand({ project: { ...datei, name: 'Umbenannt' }, datei: 'Haus.oap', basis: datei, zeit: 1_700_000_000_000 });
    const { useGrz } = await import('./store');
    await geladen();
    expect(useGrz.getState()).toMatchObject({ datei: 'Haus.oap', dirty: true, wiederhergestellt: 1_700_000_000_000 });
    expect(useGrz.getState().project.name).toBe('Umbenannt');
    expect(useGrz.getState().basis?.name).toBe('GRZ-Test');
  });

  it('ein inzwischen geöffnetes Projekt bleibt; ein unlesbarer Stand stört den Start nicht', async () => {
    bestand({ project: { ...projekt(), name: 'Alt' }, datei: null });
    const { useGrz } = await import('./store');
    useGrz.getState().load({ ...createProject(), name: 'Offen' }, 'Offen.oap');
    await geladen();
    expect(useGrz.getState().project.name).toBe('Offen');

    vi.resetModules();
    bestand({ project: 'kaputt', datei: null });
    const zweiter = await import('./store');
    await geladen();
    expect(zweiter.useGrz.getState().project.name).toBe('Neues Projekt');
  });

  it('Änderungen stehen vor dem Schließen unter demselben Schlüssel wie bisher', async () => {
    const { useGrz } = await import('./store');
    await geladen();
    useGrz.getState().load(projekt(), 'Haus.oap');
    useGrz.getState().update((p) => ({ ...p, name: 'Neu benannt' }));
    // derselbe Programmstand wie der frisch geladene Store
    const rahmen = await import('@core/platform/rahmen');
    expect(await rahmen.schliessenVorbereiten()).toBe('fertig');
    const stand = n.steuerung.datenbanken.get('grz-nachweis')?.get('autosave')?.get('projekt') as { project: { name: string }; datei: string };
    expect([stand.project.name, stand.datei]).toEqual(['Neu benannt', 'Haus.oap']);
  });
});
