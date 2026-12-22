// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeArchive } from '@core/archive';
import { createProject } from '@core/model';
import type { ProjektordnerZugriff } from '@core/platform/projektordner';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { lvAusAtlas } from './lvBefehle';
import type { OffenesProjekt } from './store';
import { useAva } from './store';

/**
 * LV-Datei aus dem Projektbrowser von ATLAS öffnen (über die Rahmen-App): im offenen Projekt direkt, sonst erst das
 * Projekt öffnen; LV außerhalb der Gewerkeordner und Ordner ohne Projektdatei melden es. Lesen und Öffnen sind hier
 * ersetzt – geprüft wird, was lvAusAtlas daraus macht.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORDNER = 'P:/Projekte/2026-014 EFH';
const LV = 'Gewerke/G08 Fenster/Fenster.aslv';
const projekt = (ordner = ORDNER) =>
  ({
    ordner,
    oap: 'EFH.oap',
    name: '2026-014 EFH',
    meta: {},
    ava: {},
    kk: null,
    kkFehler: null,
    struktur: { gewerke: [{ kennung: 'G8', ordner: 'G08 Fenster', pfad: 'Gewerke/G08 Fenster', name: 'Fenster', lvs: [{ name: 'Fenster.aslv', pfad: LV, format: 'aslv' }] }] },
  }) as unknown as OffenesProjekt;

let root: ReturnType<typeof createRoot> | null = null;
const ausgangslage = useAva.getState();
const lvOeffnen = vi.fn(async () => {});
const projektOeffnen = vi.fn(async (o: { ordner: string }) => void useAva.setState({ projekt: projekt(o.ordner) }));
beforeEach(() => {
  lvOeffnen.mockClear();
  projektOeffnen.mockClear();
  useAva.setState({ projekt: projekt(), lv: null, lvOeffnen, projektOeffnen } as never);
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(RueckfrageHost));
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  useAva.setState(ausgangslage, true);
});

const fsMit = (dateien: Record<string, Uint8Array>) =>
  ({
    liste: async () => Object.keys(dateien).map((p) => ({ pfad: p.slice(ORDNER.length + 1), ordner: false, groesse: dateien[p].length })),
    liesMitStand: async (r: string, p: string) => (dateien[`${r}/${p}`] ? { daten: dateien[`${r}/${p}`], stand: { groesse: 1, geaendert: 1 } } : null),
  }) as unknown as ProjektordnerZugriff;
const meldungText = () => document.querySelector('.modal.rf')?.textContent ?? '';
const meldungSchliessen = () => act(() => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'OK')?.click());

describe('LV aus ATLAS öffnen', () => {
  it('im offenen Projekt: wechselt zum Gewerk und öffnet das LV, ohne das Projekt neu zu öffnen', async () => {
    let ok = false;
    await act(async () => void (ok = await lvAusAtlas(ORDNER.toLowerCase().replace(/\//g, '\\'), LV, fsMit({}))));
    expect(ok).toBe(true);
    expect(projektOeffnen).not.toHaveBeenCalled();
    expect(lvOeffnen).toHaveBeenCalledWith('G8', expect.objectContaining({ pfad: LV }));
    expect(useAva.getState().ansicht).toEqual({ art: 'gewerk', gewerk: 'G8', tab: 'lv' });
  });

  it('LV außerhalb der Gewerkeordner: Meldung, nichts geöffnet', async () => {
    let ok = true;
    const warten = lvAusAtlas(ORDNER, 'Sonstiges/Alt.aslv', fsMit({}));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(meldungText()).toContain('„Alt.aslv“ liegt in keinem Gewerkeordner des Projekts');
    meldungSchliessen();
    await act(async () => void (ok = await warten));
    expect(ok).toBe(false);
    expect(lvOeffnen).not.toHaveBeenCalled();
  });

  it('anderes Projekt: öffnet erst dessen Projekt, dann das LV; ohne Projektdatei eine Meldung', async () => {
    const anderer = 'P:/Projekte/2026-020 Haus';
    let ok = false;
    // im anderen Projektordner liegt die Projektdatei „Haus.oap“
    const fsAnders = {
      liste: async () => [{ pfad: 'Haus.oap', ordner: false, groesse: 1 }],
      liesMitStand: async () => ({ daten: writeArchive(createProject('Haus')), stand: { groesse: 1, geaendert: 1 } }),
    } as unknown as ProjektordnerZugriff;
    await act(async () => void (ok = await lvAusAtlas(anderer, LV, fsAnders)));
    expect(ok).toBe(true);
    expect(projektOeffnen).toHaveBeenCalledWith(expect.objectContaining({ ordner: anderer, oap: 'Haus.oap', name: 'Haus' }));
    expect(lvOeffnen).toHaveBeenCalledTimes(1);

    // Gegenprobe: ein Ordner ohne Projektdatei
    const ohne = { liste: async () => [], liesMitStand: async () => null } as unknown as ProjektordnerZugriff;
    const warten = lvAusAtlas('P:/Projekte/2026-030 Leer', LV, ohne);
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(meldungText()).toContain('hat keine Projektdatei (.oap)');
    meldungSchliessen();
    await act(async () => void (ok = await warten));
    expect(ok).toBe(false);
    expect(projektOeffnen).toHaveBeenCalledTimes(1);
  });
});
