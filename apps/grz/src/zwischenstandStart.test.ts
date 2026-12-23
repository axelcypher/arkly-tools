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
const geladen = async () => {
  await (await import('@core/platform/zwischenstand')).zwischenstandAbwarten();
  await new Promise((r) => setTimeout(r, 20));
};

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

  it('ungespeicherter Stand neben einem inzwischen geöffneten Projekt: wird angeboten, nicht überschrieben; „laden“ holt ihn', async () => {
    bestand({ project: { ...projekt(), name: 'Ungesicherte Arbeit' }, datei: null });
    const angebote: { name: string; verwerfenOk: () => boolean | Promise<boolean>; laden: () => void }[] = [];
    let antwort = () => undefined as void;
    vi.doMock('@core/ui/zwischenstandAnbieten', () => ({
      zwischenstandAnbieten: (o: (typeof angebote)[number]) => {
        angebote.push(o);
        return new Promise<void>((r) => (antwort = r));
      },
    }));
    try {
      const { useGrz, verwerfenFrageAnmelden } = await import('./store');
      const frage = vi.fn(async () => true);
      verwerfenFrageAnmelden(frage);
      useGrz.getState().load({ ...createProject(), name: 'Offen' }, 'Offen.oap');
      await geladen();
      expect(angebote.map((a) => a.name)).toEqual(['Ungesicherte Arbeit']);
      expect(await angebote[0].verwerfenOk()).toBe(true);
      expect(frage).toHaveBeenCalledOnce();
      // bis zur Antwort bleibt der alte Stand in der Datenbank
      const rahmen = await import('@core/platform/rahmen');
      await rahmen.schliessenVorbereiten();
      expect((n.steuerung.datenbanken.get('grz-nachweis')?.get('autosave')?.get('projekt') as { project: { name: string } }).project.name).toBe('Ungesicherte Arbeit');
      angebote[0].laden();
      antwort();
      expect(useGrz.getState()).toMatchObject({ dirty: true, datei: null });
      expect(useGrz.getState().project.name).toBe('Ungesicherte Arbeit');
    } finally {
      vi.doUnmock('@core/ui/zwischenstandAnbieten');
    }
  });

  it('Gegenprobe: ein gespeicherter bzw. leerer Stand wird nicht angeboten', async () => {
    const anbieten = vi.fn(async () => undefined);
    vi.doMock('@core/ui/zwischenstandAnbieten', () => ({ zwischenstandAnbieten: anbieten }));
    try {
      const p = projekt();
      for (const stand of [
        { project: p, datei: 'Haus.oap', basis: p },
        { project: createProject(), datei: null },
      ]) {
        vi.resetModules();
        bestand(stand);
        const { useGrz } = await import('./store');
        useGrz.getState().load({ ...createProject(), name: 'Offen' }, 'Offen.oap');
        await geladen();
      }
      expect(anbieten).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock('@core/ui/zwischenstandAnbieten');
    }
  });

  it('„Neu“ gleich nach dem Start wartet auf den Zwischenstand und fragt nach ihm', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // das Öffnen der Datenbank hängt, bis es freigegeben wird
    let freigeben = () => undefined as void;
    const frei = new Promise<void>((r) => (freigeben = r));
    type Anfrage = { result?: unknown; onsuccess?: () => void; onupgradeneeded?: () => void };
    vi.stubGlobal('indexedDB', {
      open: (name: string) => {
        const r: Anfrage = {};
        void frei.then(() => {
          const q = n.indexedDB.open(name) as unknown as Anfrage;
          q.onupgradeneeded = () => ((r.result = q.result), r.onupgradeneeded?.());
          q.onsuccess = () => ((r.result = q.result), r.onsuccess?.());
        });
        return r;
      },
    });
    bestand({ project: { ...projekt(), name: 'Ungesicherte Arbeit' }, datei: null });
    const { act, createElement } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { App } = await import('./App');
    const { useGrz } = await import('./store');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(App)));
    try {
      // noch nicht gelesen
      expect(useGrz.getState().project.name).toBe('Neues Projekt');
      await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true })));
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      // es wird gewartet, nicht schon ersetzt
      expect(document.querySelector('.modal.rf')).toBeNull();
      act(() => freigeben());
      for (let i = 0; i < 40 && !document.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect(document.querySelector('.modal.rf')?.textContent).toContain('Ungesicherte Arbeit');
      expect(useGrz.getState().project.name).toBe('Ungesicherte Arbeit');
    } finally {
      act(() => root.unmount());
      document.body.innerHTML = '';
    }
  }, 30_000);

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
