// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HinweisHost } from '@core/ui/Hinweis';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { openFileWithPath } from '@core/platform/files';
import { demoLaden } from '../../demo';
import { useAva } from '../../store';
import { gaebSchreiben } from '../../format/gaeb';
import { gaeb90Lesen, gaeb90Schreiben } from '../../format/gaeb90';
import type { Lv, LvElement } from '../../lv/modell';
import { positionen } from '../../lv/modell';
import { angebotEinlesen, GaebExportHost, useGaebExport } from './Gaeb';

const gespeichert = vi.hoisted(() => [] as { defaultName: string; data: Uint8Array; extension: string }[]);
const zuOeffnen = vi.hoisted(() => ({ datei: null as null | { name: string; path: string; bytes: Uint8Array } }));
vi.mock('@core/platform/files', async (orig) => ({
  ...(await orig<object>()),
  saveBinaryFile: vi.fn(async (o: { defaultName: string; data: Uint8Array; extension: string }) => {
    gespeichert.push(o);
    return true;
  }),
  openFileWithPath: vi.fn(async () => zuOeffnen.datei),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
const warte = async (bis: () => unknown, n = 40) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const dialog = () => document.querySelector<HTMLElement>('.modal');
const waehle = (sel: HTMLSelectElement, wert: string) =>
  act(() => {
    sel.value = wert;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
const formatWahl = () => [...dialog()!.querySelectorAll('select')].find((s) => s.closest('label')?.textContent?.startsWith('Format'))!;

const mitEinheitspreisEins = (lv: Lv, id: number): Lv => {
  const rek = (liste: LvElement[]): LvElement[] =>
    liste.map((e) => (e.art === 'abschnitt' ? { ...e, kinder: rek(e.kinder) } : e.art === 'position' ? { ...e, preise: { ...e.preise, [String(id)]: { ep: 1 } } } : e));
  return { ...lv, elemente: rek(lv.elemente) };
};

beforeEach(async () => {
  gespeichert.length = 0;
  await demoLaden();
  await warte(() => useAva.getState().projekt);
  const g = useAva.getState().projekt!.struktur!.gewerke.find((x) => x.kennung === 'G8')!;
  await act(() => useAva.getState().lvOeffnen('G8', g.lvs[0]));
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GaebExportHost), createElement(RueckfrageHost), createElement(HinweisHost)));
  });
});

afterEach(() => {
  useGaebExport.setState({ fuer: null });
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('GAEB-Export als GAEB 90', () => {
  it('Format GAEB 90: Phasen heißen D8x, Datei .D83 mit Sätzen zu 80 Zeichen', async () => {
    await act(() => useGaebExport.getState().oeffnen());
    await waehle(formatWahl(), '90');
    expect(dialog()!.textContent).toContain('D83 Angebotsaufforderung');
    expect(dialog()!.textContent).toContain('Ohne Textformatierung');
    await act(async () => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Exportieren'))!.click());
    await warte(() => gespeichert.length);
    expect(gespeichert[0].defaultName).toMatch(/\.D83$/);
    expect(gespeichert[0].extension).toBe('D83');
    expect(gaeb90Lesen(gespeichert[0].data).dp).toBe(83);
  });

  it('OZ-Maske über 9 Stellen: Grund sichtbar, Exportieren gesperrt', async () => {
    const o = useAva.getState().lv!;
    act(() => useAva.setState({ lv: { ...o, lv: { ...o.lv, ozMaske: { ...o.lv.ozMaske, position: { stellen: 9, schritt: 10 } } } } }));
    await act(() => useGaebExport.getState().oeffnen());
    await waehle(formatWahl(), '90');
    expect(dialog()!.textContent).toContain('So nicht als GAEB 90 exportierbar');
    expect([...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.startsWith('Exportieren'))!.getAttribute('aria-disabled')).toBe('true');
  });

  it('Angebot als D84 einlesen: am Inhalt erkannt, neuer Bieter mit den Einheitspreisen', async () => {
    const lv = useAva.getState().lv!.lv;
    const bieter = lv.bieter.find((b) => b.id !== 0)!;
    zuOeffnen.datei = { name: 'Angebot.D84', path: '/x/Angebot.D84', bytes: gaeb90Schreiben(lv, { dp: 84, bieterId: bieter.id }) };
    const vorher = lv.bieter.length;
    let id: number | null = null;
    const lauf = angebotEinlesen().then((x) => (id = x));
    await act(() => lauf);
    // alle Preise zugeordnet: nur ein Hinweis, kein Dialog zum Wegklicken
    expect(document.querySelector('.modal.rf')).toBeNull();
    await warte(() => document.querySelector('.hinweise .hinweis'));
    expect(document.querySelector('.hinweise')!.textContent).toMatch(/\d+ Einheitspreise? übernommen/);
    const neu = useAva.getState().lv!.lv;
    expect(neu.bieter.length).toBe(vorher + 1);
    const ep = (l: typeof lv, b: number) => positionen(l).map(({ pos }) => pos.preise[String(b)]?.ep ?? null);
    expect(ep(neu, id!)).toEqual(ep(lv, bieter.id).map((x) => (x === undefined ? null : x)));
  });

  it('Angebot einlesen: was während der Dateiauswahl ins LV kam, bleibt', async () => {
    const { lv } = useAva.getState().lv!;
    const bieter = lv.bieter.find((b) => b.id !== 0)!;
    const datei = { name: 'Angebot.D84', pfad: '/x/Angebot.D84', bytes: gaeb90Schreiben(lv, { dp: 84, bieterId: bieter.id }) };
    vi.mocked(openFileWithPath).mockImplementationOnce(async () => {
      useAva.getState().lvAendern((l) => ({ ...l, nachtraege: [{ nr: 7, titel: 'vom anderen Rechner', status: 'angeboten' }] }));
      return datei;
    });
    await act(async () => void (await angebotEinlesen()));
    const neu = useAva.getState().lv!.lv;
    expect(neu.bieter).toHaveLength(lv.bieter.length + 1);
    expect(neu.nachtraege.map((n) => n.nr)).toEqual([7]);
  });

  it('Angebot einlesen: vom festgeschriebenen Auftrags-LV abgewiesen, dann nicht als übernommen gemeldet', async () => {
    const o = useAva.getState().lv!;
    const bieter = o.lv.bieter.find((b) => b.id !== 0)!;
    // X84: nur sie nennt den Bieter, sonst entstünde ein weiterer
    const g = gaebSchreiben(o.lv, { dp: 84, bieterId: bieter.id });
    // beauftragt; seine Preise weichen inzwischen von der Datei ab
    const beauftragt = mitEinheitspreisEins({ ...o.lv, auftrag: { bieterId: bieter.id } }, bieter.id);
    act(() => useAva.setState({ lv: { ...o, lv: beauftragt }, vertragFrei: false }));
    zuOeffnen.datei = { name: 'Angebot.X84', path: '/x/Angebot.X84', bytes: g };
    let id: number | null | undefined;
    const lauf = angebotEinlesen().then((x) => (id = x));
    const knopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === text);
    await warte(() => knopf('Preise ersetzen'));
    await act(async () => knopf('Preise ersetzen')!.click());
    await act(() => lauf);
    await warte(() => knopf('OK'));
    expect(document.querySelector('.modal.rf')!.textContent).toContain('Auftrags-LV festgeschrieben');
    await act(async () => knopf('OK')!.click());
    expect(id).toBeNull();
    expect(useAva.getState().lv!.lv).toBe(beauftragt);
    expect(document.body.textContent).not.toContain(`${bieter.name}: `);
  });
});
