// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexedDbNachbau } from '@core/__fixtures__/indexedDb';
import { createProject } from '@core/model';
import { berechne } from './kosten';
import { projektMitKosten } from './testdaten';

let n = indexedDbNachbau();
beforeEach(() => {
  n = indexedDbNachbau();
  vi.stubGlobal('indexedDB', n.indexedDB);
  localStorage.clear();
  vi.resetModules();
});
afterEach(() => vi.unstubAllGlobals());

/** Bestand, wie ihn die Fassungen vor der gemeinsamen Ablage geschrieben haben */
const bestand = (wert: unknown) => n.steuerung.datenbanken.set('kostenermittlung', new Map([['autosave', new Map([['projekt', wert]])]]));
/** Laden beim Start abwarten (läuft beim Einbinden des Stores an) */
const geladen = async () => {
  await (await import('@core/platform/zwischenstand')).zwischenstandAbwarten();
  await new Promise((r) => setTimeout(r, 20));
};

describe('Zwischenstand von NUMIO', () => {
  it('ein Stand der bisherigen Fassung wird beim Start wiederhergestellt – mit Datei, Ausgangsstand und Zeitpunkt', async () => {
    const datei = projektMitKosten();
    bestand({ project: { ...datei, name: 'Umbenannt' }, datei: 'Haus.oap', basis: datei, zeit: 1_700_000_000_000 });
    const { useKosten } = await import('./store');
    await geladen();
    expect(useKosten.getState()).toMatchObject({ datei: 'Haus.oap', dirty: true, wiederhergestellt: 1_700_000_000_000 });
    expect(useKosten.getState().project.name).toBe('Umbenannt');
    expect(useKosten.getState().basis?.name).toBe('Kosten-Test');
  });

  it('ein inzwischen geöffnetes Projekt bleibt; ein unlesbarer Stand stört den Start nicht', async () => {
    bestand({ project: { ...projektMitKosten(), name: 'Alt' }, datei: null });
    const { useKosten } = await import('./store');
    useKosten.getState().load({ ...createProject(), name: 'Offen' }, 'Offen.oap');
    await geladen();
    expect(useKosten.getState().project.name).toBe('Offen');

    vi.resetModules();
    bestand({ project: 'kaputt', datei: null });
    const zweiter = await import('./store');
    await geladen();
    expect(zweiter.useKosten.getState().project.name).toBe('Neues Projekt');
  });

  it('ungespeicherter Stand neben einem inzwischen geöffneten Projekt: wird angeboten, nicht überschrieben; „laden“ holt ihn', async () => {
    bestand({ project: { ...projektMitKosten(), name: 'Ungesicherte Arbeit' }, datei: null });
    const angebote: { name: string; verwerfenOk: () => boolean | Promise<boolean>; laden: () => void }[] = [];
    let antwort = () => undefined as void;
    vi.doMock('@core/ui/zwischenstandAnbieten', () => ({
      zwischenstandAnbieten: (o: (typeof angebote)[number]) => {
        angebote.push(o);
        return new Promise<void>((r) => (antwort = r));
      },
    }));
    try {
      const { useKosten, verwerfenFrageAnmelden } = await import('./store');
      const frage = vi.fn(async () => true);
      verwerfenFrageAnmelden(frage);
      useKosten.getState().load({ ...createProject(), name: 'Offen' }, 'Offen.oap');
      await geladen();
      expect(angebote.map((a) => a.name)).toEqual(['Ungesicherte Arbeit']);
      expect(await angebote[0].verwerfenOk()).toBe(true);
      expect(frage).toHaveBeenCalledOnce();
      // bis zur Antwort bleibt der alte Stand in der Datenbank
      const rahmen = await import('@core/platform/rahmen');
      await rahmen.schliessenVorbereiten();
      expect((n.steuerung.datenbanken.get('kostenermittlung')?.get('autosave')?.get('projekt') as { project: { name: string } }).project.name).toBe('Ungesicherte Arbeit');
      angebote[0].laden();
      antwort();
      expect(useKosten.getState()).toMatchObject({ dirty: true, datei: null });
      expect(useKosten.getState().project.name).toBe('Ungesicherte Arbeit');
    } finally {
      vi.doUnmock('@core/ui/zwischenstandAnbieten');
    }
  });

  it('Gegenprobe: ein gespeicherter bzw. leerer Stand wird nicht angeboten', async () => {
    const anbieten = vi.fn(async () => undefined);
    vi.doMock('@core/ui/zwischenstandAnbieten', () => ({ zwischenstandAnbieten: anbieten }));
    try {
      const p = projektMitKosten();
      for (const stand of [
        { project: p, datei: 'Haus.oap', basis: p },
        { project: createProject(), datei: null },
      ]) {
        vi.resetModules();
        bestand(stand);
        const { useKosten } = await import('./store');
        useKosten.getState().load({ ...createProject(), name: 'Offen' }, 'Offen.oap');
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
    bestand({ project: { ...projektMitKosten(), name: 'Ungesicherte Arbeit' }, datei: null });
    const { act, createElement } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { App } = await import('./App');
    const { useKosten } = await import('./store');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(App)));
    try {
      // noch nicht gelesen
      expect(useKosten.getState().project.name).toBe('Neues Projekt');
      await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true })));
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      // es wird gewartet, nicht schon ersetzt
      expect(document.querySelector('.modal.rf')).toBeNull();
      act(() => freigeben());
      for (let i = 0; i < 40 && !document.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
      expect(document.querySelector('.modal.rf')?.textContent).toContain('Ungesicherte Arbeit');
      expect(useKosten.getState().project.name).toBe('Ungesicherte Arbeit');
    } finally {
      act(() => root.unmount());
      document.body.innerHTML = '';
    }
  }, 30_000);

  it('Änderungen stehen vor dem Schließen unter demselben Schlüssel wie bisher', async () => {
    const { useKosten } = await import('./store');
    await geladen();
    useKosten.getState().load(projektMitKosten(), 'Haus.oap');
    useKosten.getState().update((p) => ({ ...p, name: 'Neu benannt' }), 'Projektname ändern');
    // derselbe Programmstand wie der frisch geladene Store
    const rahmen = await import('@core/platform/rahmen');
    expect(await rahmen.schliessenVorbereiten()).toBe('fertig');
    const stand = n.steuerung.datenbanken.get('kostenermittlung')?.get('autosave')?.get('projekt') as { project: { name: string }; datei: string };
    expect([stand.project.name, stand.datei]).toEqual(['Neu benannt', 'Haus.oap']);
  });
});

describe('Umsatzsteuer: Vorgabe des Büros nur beim Anlegen', () => {
  it('hängt das Lesen der Einstellungen (Netzordner), wird der Zwischenstand trotzdem sofort geladen', async () => {
    bestand({ project: { ...projektMitKosten(), name: 'Ungesicherte Arbeit' }, datei: null });
    vi.doMock('@core/platform/konfig', async (original) => ({ ...(await original<typeof import('@core/platform/konfig')>()), allgemeinLaden: () => new Promise(() => undefined) }));
    try {
      const { useKosten, vorgabeAbwarten } = await import('./store');
      await geladen();
      expect(useKosten.getState().project.name).toBe('Ungesicherte Arbeit');
      expect(useKosten.getState().dirty).toBe(true);
      // „Neu“ wartet nur begrenzt auf die Vorgabe
      await vorgabeAbwarten(10);
    } finally {
      vi.doUnmock('@core/platform/konfig');
    }
  });

  it('Projekt ohne Kostenermittlung (z. B. aus QUADRIO): der erste Eintrag schreibt den Satz des Büros fest, spätere ändern ihn nicht', async () => {
    const { allgemeinAendern } = await import('@core/platform/konfig');
    await allgemeinAendern({ umsatzsteuer: 16 });
    const { addPositionen, setKosten } = await import('./store');
    const mit = addPositionen(createProject(), [{ id: 'a', kg: '300', bezeichnung: 'Bauwerk', bezug: 'pauschal', mittel: 100 }]);
    expect(mit.kosten?.mwst).toBe(16);
    expect(setKosten(createProject(), { mwst: 7 }).kosten?.mwst).toBe(7);
    // Gegenprobe: vorhandene Kosten ohne Satz bleiben ohne
    expect(setKosten(projektMitKosten(), { regionalfaktor: 1.1 }).kosten?.mwst).toBeUndefined();
  });

  it('ein neues Projekt bekommt den Satz des Büros, eine bestehende Kostenermittlung ohne Angabe rechnet weiter mit 19 %', async () => {
    const { allgemeinAendern, umsatzsteuerVorgabe } = await import('@core/platform/konfig');
    await allgemeinAendern({ umsatzsteuer: 16 });
    expect(umsatzsteuerVorgabe()).toBe(16);
    const { istLeer, mitUmsatzsteuer, neuesProjekt } = await import('./store');
    const neu = neuesProjekt();
    expect(neu.kosten).toEqual({ positionen: [], mwst: 16 });
    expect(berechne(neu).mwst).toBe(16);
    // allein die Vorbelegung ist noch keine Arbeit
    expect(istLeer(neu)).toBe(true);
    // auch mit einem anderen Satz: die Vorgabe ist beim Start womöglich noch nicht gelesen oder inzwischen geändert
    expect(istLeer({ ...neu, kosten: { positionen: [], mwst: 7 } })).toBe(true);
    expect(istLeer({ ...neu, kosten: { positionen: [], mwst: 16, regionalfaktor: 1.1 } })).toBe(false);
    expect(istLeer({ ...neu, kosten: { ...projektMitKosten().kosten!, mwst: 16 } })).toBe(false);
    // Bestand: gespeichert ohne Satz
    const alt = projektMitKosten();
    expect(alt.kosten?.mwst).toBeUndefined();
    expect(berechne(alt).mwst).toBe(19);
    expect(Math.round(berechne(alt).gesamtBrutto[1])).toBe(Math.round(1642500 * 1.19));
    expect(mitUmsatzsteuer(alt)).toBe(alt);
  });
});
