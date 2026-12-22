// @vitest-environment happy-dom
/** Lage abfragen, Datei öffnen, Zustand beim Wechsel, Texte nach dem Speichern, Protokoll und Anzeige: Fälle, in denen die App etwas Falsches sagte oder schwieg */
import alkisXml from '../../../packages/core/src/baurecht/__fixtures__/alkis-flurstueck.xml?raw';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile } from '@core/archive';
import type { NetzAntwort } from '@core/recht/netz';
import type { Fassung } from '@core/recht/typen';
import { Rechtsstand } from '@core/recht/rechtsstand';
import { projektdateiRoh } from '@core/projektdatei';

let gewaehlt: File | null = null;
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  saveBinaryFile: vi.fn(async () => true),
  openFileWithPath: vi.fn(async () => gewaehlt && { name: gewaehlt.name, pfad: null, bytes: new Uint8Array(await gewaehlt.arrayBuffer()) }),
}));
/** Antwort des Netzes je Adresse */
let antwort: (url: string) => string = () => '';
vi.mock('@core/recht/netz', async (original) => ({
  ...(await original<typeof import('@core/recht/netz')>()),
  holen: vi.fn(async (url: string): Promise<NetzAntwort> => ({ status: 200, url, daten: new TextEncoder().encode(antwort(url)) })),
}));
const meldungen: string[] = [];
vi.mock('@core/ui/Rueckfrage', async (original) => ({
  ...(await original<typeof import('@core/ui/Rueckfrage')>()),
  meldung: vi.fn(async (titel: string, text: string) => void meldungen.push(`${titel}: ${text}`)),
  oeffnenFehlgeschlagen: vi.fn(async (_e: unknown, datei?: string) => void meldungen.push(`nicht geöffnet: ${datei}`)),
}));

const { App, speichern } = await import('./App');
const { beispielOap } = await import('./beispiel.test');
const { dateiOeffnen } = await import('./projekt');
const { lageAbfragen } = await import('./lage');
const { aktuelleLage, pruefstandBerechnen, gleicheFassungen, verwendeteFassungen } = await import('./pruefung');
const { istGeaendert, offeneBestaetigungen, offeneFestlegungen, useBaurecht } = await import('./store');
const { Detail, Gegenueberstellung } = await import('./components/Detail');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 30000 });

let root: ReturnType<typeof createRoot> | null = null;
function render(el = createElement(App)): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(el);
  });
  return host;
}
const knopf = (host: ParentNode, text: string | RegExp) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? '')));
const glatt = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\u00a0/g, ' ');

const KOORDINATEN = { epsg: 25832 as const, ost: 344600, nord: 5677800, lat: 51, lon: 8, quelle: 'Test', stand: '2026-11-12', genauigkeit: 'adresse' as const };
/** Koordinaten zur jetzigen Anschrift des Beispiels */
function mitKoordinaten() {
  const p = useBaurecht.getState().project!;
  const a = { strasse: 'Musterweg 1', plz: '59494', ort: 'Soest' };
  useBaurecht.setState({ project: { ...p, meta: { ...p.meta, adresse: { ...p.meta.adresse, ...a }, koordinaten: { ...KOORDINATEN, adresse: 'Musterweg 1, 59494 Soest' } } } });
}

beforeEach(() => {
  meldungen.length = 0;
  gewaehlt = null;
  const bytes = beispielOap();
  useBaurecht.setState({ texte: {}, laedt: [] });
  useBaurecht.getState().projektSetzen({ art: 'datei', name: 'EFH.oap', bytes }, readProjectFile(bytes), projektdateiRoh(bytes));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Lage abfragen: die Meldung sagt, was geprüft ist', () => {
  const alkis = alkisXml.replaceAll('05111000', '05974040');
  const leer = '<msGMLOutput></msGMLOutput>';
  const treffer = '<msGMLOutput><X_layer><X_feature><a>1</a></X_feature></X_layer></msGMLOutput>';
  const netz = (o: { wms?: string; arcgis?: (url: string) => string }) => (url: string) =>
    url.includes('wfs_nw_alkis') ? alkis : url.includes('GetFeatureInfo') ? (o.wms ?? leer) : (o.arcgis?.(url) ?? '{"features":[]}');

  it('alles beantwortet, nichts gefunden', async () => {
    mitKoordinaten();
    antwort = netz({});
    const r = await lageAbfragen();
    expect(r.fehler).toEqual([]);
    expect(r.meldung).toMatch(/Gemeindeschlüssel 05974040 · (\d+) von \1 Diensten beantwortet · keine Treffer \(nur Hinweis/);
    expect(r.meldung).not.toContain('nicht geprüft');
  });

  it('Dienste gestört: „nicht geprüft“ mit Namen, nie „keine Treffer“ für alle', async () => {
    mitKoordinaten();
    antwort = netz({ wms: '<html>Wartung</html>' });
    const r = await lageAbfragen();
    expect(r.meldung).toMatch(/ · (\d+) von (?!\1 )\d+ Diensten beantwortet · bei den beantworteten keine Treffer/);
    expect(r.meldung).toMatch(/nicht geprüft: .*Naturschutzgebiet/);
    antwort = (url) => (url.includes('wfs_nw_alkis') ? alkis : '<html>Wartung</html>');
    const alle = await lageAbfragen();
    expect(alle.meldung).toContain('0 von ');
    expect(alle.meldung).not.toContain('keine Treffer');
  });

  it('Treffer außerhalb der Schutzgebiete werden genannt (Bebauungsplan mit Namen)', async () => {
    mitKoordinaten();
    antwort = netz({ arcgis: (url) => (url.includes('/0/query') ? '{"features":[{"attributes":{"name":"Plan 12"}}]}' : '{"features":[]}') });
    const r = await lageAbfragen();
    expect(r.meldung).toMatch(/Treffer: .*: Plan 12/);
    antwort = netz({ wms: treffer });
    expect((await lageAbfragen()).meldung).toMatch(/Treffer: .*Naturschutzgebiet/);
  });

  it('neue Anschrift ohne Straße: die Koordinaten der alten gelten nicht mehr', async () => {
    mitKoordinaten();
    expect(aktuelleLage(useBaurecht.getState().project).lage).toBe('344600,5677800');
    const p = useBaurecht.getState().project!;
    useBaurecht.setState({ project: { ...p, meta: { ...p.meta, adresse: { ...p.meta.adresse, strasse: '', plz: '48143', ort: 'Münster' } } } });
    expect(aktuelleLage(useBaurecht.getState().project)).toEqual({ lage: null, problem: 'veraltet' });
    expect((await lageAbfragen()).meldung).toMatch(/passen nicht zur Adresse/);
  });
});

describe('Öffnen und Wechseln', () => {
  it('beschädigte Datei: Meldung, das offene Projekt bleibt', async () => {
    const vorher = useBaurecht.getState().project;
    gewaehlt = new File([new Uint8Array([1, 2, 3])], 'kaputt.oap');
    await expect(dateiOeffnen()).resolves.toBe(false);
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toBe('nicht geöffnet: kaputt.oap');
    expect(useBaurecht.getState().project).toBe(vorher);
  });

  it('Sprungziele und stumme Vorfragen gehören zum Projekt und Antrag – Wechseln und Schließen setzen sie zurück', () => {
    const st = useBaurecht.getState();
    const { quelle, project, roh } = st;
    const belegen = () => useBaurecht.setState({ vorfragenStill: ['vorfrage.wasser'], fokus: 'schutz.lsg', merkmaleAuf: true });
    const leer = { vorfragenStill: [], fokus: null, merkmaleAuf: null };
    belegen();
    st.antragWaehlen('BAUA 1');
    expect(useBaurecht.getState()).toMatchObject(leer);
    belegen();
    st.projektSetzen(quelle!, project!, roh!);
    expect(useBaurecht.getState()).toMatchObject(leer);
    belegen();
    st.schliessen();
    expect(useBaurecht.getState()).toMatchObject(leer);
  });

  it('andere Reihenfolge der Schlüssel zählt nicht als ungespeichert', () => {
    const f = { wert: false, herkunft: 'manuell' as const, sicherheit: 'sicher' as const, bestaetigt: { von: 'TP', am: '2026-11-12' } };
    const gedreht = { bestaetigt: { am: '2026-11-12', von: 'TP' }, sicherheit: 'sicher' as const, herkunft: 'manuell' as const, wert: false };
    const fl = { ampel: 'gelb' as const, von: 'TP', am: '2026-11-12', automatisch: 'gelb' as const };
    const flGedreht = { automatisch: 'gelb' as const, am: '2026-11-12', von: 'TP', ampel: 'gelb' as const };
    const s = useBaurecht.getState();
    const basis = { ...s.pruefung, planungsrechtOrt: { adresse: 'a', lage: null } };
    const stand = {
      merkmale: { B: '2', A: '1' },
      merkmaleDatei: { A: '1', B: '2' },
      pruefung: { ...basis, fakten: { x: f }, festlegungen: { y: fl } },
      pruefungDatei: { ...basis, planungsrechtOrt: { lage: null, adresse: 'a' }, fakten: { x: gedreht }, festlegungen: { y: flGedreht } },
    };
    expect(istGeaendert(stand)).toBe(false);
    expect(offeneFestlegungen(stand)).toEqual([]);
    expect(offeneBestaetigungen(stand)).toEqual([]);
    expect(istGeaendert({ ...stand, merkmale: { A: '1' } })).toBe(true);
  });

  it('Speichern holt die Gesetzestexte nicht noch einmal', async () => {
    const fuer = vi.spyOn(Rechtsstand.prototype, 'fuer').mockResolvedValue({ fassung: null });
    render();
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    const n = fuer.mock.calls.length;
    expect(n).toBeGreaterThan(5);
    // nach dem Speichern im Projektordner kommt das Projekt frisch aus der Datei – ein neues Objekt
    await act(async () => {
      const s = useBaurecht.getState();
      s.gespeichert(s.roh!, undefined, undefined, structuredClone(s.project!));
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(fuer.mock.calls.length).toBe(n);
  });
});

describe('Prüfprotokoll', () => {
  it('geänderte Angabe bei gleichen Ampeln und Fassungen: wieder abschließbar', async () => {
    const host = render();
    await act(async () => void (await speichern()));
    act(() => knopf(host, 'Prüfprotokoll …')!.click());
    const d = document.querySelector<HTMLElement>('.br-protokoll')!;
    const abschliessen = () => knopf(d, 'Prüfung abschließen')!;
    await vi.waitFor(async () => {
      await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
      expect(abschliessen().disabled).toBe(false);
    }, 15000);
    act(() => abschliessen().click());
    await act(async () => void (await speichern()));
    expect(abschliessen().disabled).toBe(true);
    // ohne Einfluss auf eine Ampel – trotzdem ein anderer Stand
    act(() => {
      const p = structuredClone(useBaurecht.getState().pruefung);
      p.fakten['lage.gemeinde'] = { wert: 'Musterstadt', herkunft: 'manuell', sicherheit: 'sicher' };
      useBaurecht.setState({ pruefung: p, pruefungDatei: structuredClone(p) });
    });
    expect(abschliessen().disabled).toBe(false);
  });

  it('Fassung ohne Datum steht nicht als „gültig ab“ im Protokoll', () => {
    const a = { normen: [{ id: 'a/b', fassung: { gueltigAb: '2026-11-12', datumUnbekannt: true } }, { id: 'a/c', fassung: { gueltigAb: '2024-01-01' } }, { id: 'a/d', fassung: { gueltigAb: '2026-05-06', dateistand: true } }] };
    const f = verwendeteFassungen(a as never);
    expect(f).toEqual({ 'a/b': 'Datum unbekannt, abgerufen 2026-11-12', 'a/c': '2024-01-01', 'a/d': 'Stand der Datei 2026-05-06' });
    // ältere Protokolle nennen beim Stand der Datei nur das Datum – das ist kein neuer Stand
    expect(gleicheFassungen(f, { ...f, 'a/d': '2026-05-06' })).toBe(true);
    expect(gleicheFassungen(f, { ...f, 'a/d': '2026-05-07' })).toBe(false);
  });
});

describe('Anzeige', () => {
  it('Gegenüberstellung: ein neuer Absatz ist ganz neu, nicht mit dem übrigen Paragrafen verglichen', () => {
    const alt = { titel: 'T', url: '', text: ['(1) Alter Satz.'] };
    const neu = { titel: 'T', url: '', text: ['(1) Alter Satz.', '(2) Neuer Satz.'] };
    const host = render(createElement(Gegenueberstellung, { alt, neu, absatz: '2' }) as never);
    expect(host.querySelector('del')).toBeNull();
    expect(host.querySelector('ins')?.textContent).toContain('Neuer Satz.');
  });

  it('Einzelheiten: „überholt“ steht nur einmal da; ein unsicherer Verweis führt zu seinem Paragrafen', () => {
    const s = useBaurecht.getState();
    const stand = pruefstandBerechnen(s.paket, s.project, s.merkmale, {}, {}, '2026-12-01', {});
    const [a, b] = stand.auswertung.paragrafen;
    Object.assign(a, { festlegung: { ampel: 'gelb', von: 'TP', am: '2026-11-12', automatisch: 'gelb' }, ueberholt: 'automatisch jetzt rot statt gelb', gruende: ['Festlegung „prüfen“ überholt (automatisch jetzt rot statt gelb) – es gilt die automatische Ampel; erneut festlegen oder aufheben.', 'Grund.'], unsicher: [`paragraf:${b.id}`] });
    act(() => useBaurecht.getState().waehlen(a.id));
    const host = render(createElement(Detail, { stand }) as never);
    expect(glatt(host).match(/automatisch jetzt rot statt gelb/g)).toHaveLength(1);
    const abschnitt = [...host.querySelectorAll('section')].find((x) => x.querySelector('h3')?.textContent === 'Nur Hinweis, nicht gesichert')!;
    act(() => abschnitt.querySelector('button')!.click());
    expect(useBaurecht.getState().auswahl).toBe(b.id);
  });

  it('unbekannte Ampeln im lokalen Speicher blenden nicht alles aus', () => {
    localStorage.setItem('baurecht:vorschriften', JSON.stringify({ gruppierung: 'ebene', ampeln: ['lila'] }));
    expect(render().querySelectorAll('.br-paragraf').length).toBeGreaterThan(0);
  });

  it('Zusammenhänge: eine Fundstelle, die es in der geltenden Fassung nicht mehr gibt, ist als geändert markiert', () => {
    const fassung = { id: 'bauo-nrw', kurz: 'BauO NRW', titel: '', fassung: 'x', url: '', paragrafen: {}, gueltigAb: '2024-01-01', abgerufen: '2026-11-12', quelle: { art: 'gii', pfad: 'x' }, summen: {}, kennung: 'x' } as Fassung;
    const host = render();
    act(() => useBaurecht.getState().textSetzen('nw/bauo-nrw', { fassung }));
    act(() => knopf(host, 'Zusammenhänge …')!.click());
    expect(glatt(document.querySelector('.br-zh-dialog'))).toContain('Die Fundstelle steht nicht mehr in der geltenden Fassung');
  });
});
