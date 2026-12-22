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
const geladen = () => new Promise((r) => setTimeout(r, 50));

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
    expect(istLeer({ ...neu, kosten: { positionen: [], mwst: 7 } })).toBe(false);
    // Bestand: gespeichert ohne Satz
    const alt = projektMitKosten();
    expect(alt.kosten?.mwst).toBeUndefined();
    expect(berechne(alt).mwst).toBe(19);
    expect(Math.round(berechne(alt).gesamtBrutto[1])).toBe(Math.round(1642500 * 1.19));
    expect(mitUmsatzsteuer(alt)).toBe(alt);
  });
});
