// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pfadSpeichern } from '@core/einstellungen/pfade';
import { HinweisHost } from '@core/ui/Hinweis';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { AppLeiste } from './components/AppLeiste';
import { Bautagebuch } from './components/bauleitung/Bautagebuch';
import { Eingang } from './components/abrechnung/Eingang';
import { VergabeAnsicht } from './components/lv/Vergabe';
import type { RechnungsDatensatz, Tagesbericht } from './avaDaten';
import { SpeicherDateien } from './dateien';
import { demoLaden } from './demo';
import { gewerkOrdner, lvGeaendert, useAva } from './store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;
const warte = async (bis: () => unknown, n = 80) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const zeige = (...el: React.ReactElement[]) =>
  act(async () => {
    root = createRoot(host);
    root.render(createElement('div', null, ...el));
  });
const knopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const lvOeffnen = async () => {
  const p = useAva.getState().projekt!;
  await act(async () => useAva.getState().lvOeffnen('G8', gewerkOrdner(p, 'G8')!.lvs[0]));
};

beforeEach(async () => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Verlauf', () => {
  it('Rückgängig und Wiederholen stehen in der Kopfleiste und nennen den Schritt', async () => {
    await lvOeffnen();
    await zeige(createElement(AppLeiste, { onProjekte: () => {} }), createElement(MenueHost));
    act(() => useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, nummer: '08-1' } }), 'LV-Eigenschaften geändert'));
    const zurueck = () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => /Rückgängig/.test(b.title))!;
    expect(zurueck().title).toContain('LV-Eigenschaften geändert');
    await act(async () => zurueck().click());
    expect(lvGeaendert(useAva.getState().lv)).toBe(false);
    expect([...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => /Wiederholen/.test(b.title))!.title).toContain('LV-Eigenschaften geändert');
  });

  it('von Hand zurückgestellt gilt das LV wieder als gespeichert', async () => {
    await lvOeffnen();
    const alt = useAva.getState().lv!.lv.kopf.nummer;
    useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, nummer: 'anders' } }));
    expect(lvGeaendert(useAva.getState().lv)).toBe(true);
    useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, nummer: alt } }));
    expect(lvGeaendert(useAva.getState().lv)).toBe(false);
  });
});

describe('Rechnungseingang', () => {
  it('Scan mit der Tastatur wählen und öffnen', async () => {
    const { einstellungen } = useAva.getState();
    const fs = useAva.getState().fs as SpeicherDateien;
    fs.setze('S:/Scans', 'scan1.pdf', new Uint8Array([1]));
    fs.setze('S:/Scans', 'scan2.pdf', new Uint8Array([2]));
    useAva.setState({ einstellungen: { ...einstellungen, scan: { ...einstellungen.scan, ordner: 'S:/Scans' } } });
    await zeige(createElement(Eingang));
    const scans = () => [...host.querySelectorAll<HTMLButtonElement>('ul[aria-label="Scans"] .list-btn')];
    await warte(() => scans().length === 2);
    await act(async () => {
      scans()[0].focus();
      scans()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(scans()[1]);
    expect(scans().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true']);
    await act(async () => knopf('Öffnen')!.click());
    expect(fs.geoeffnet).toEqual([`S:/Scans/${scans()[1].querySelector('.kuerzen')!.textContent}`]);
  });

  it('lässt sich der Scan nicht löschen, bleibt eine Warnung mit dem Scanordner stehen', async () => {
    const { projekt, einstellungen } = useAva.getState();
    const fs = useAva.getState().fs as SpeicherDateien;
    fs.setze('S:/Scans', 'scan1.pdf', new Uint8Array([1, 2, 3]));
    // wie die Desktop-App: kopiert, aber das Original ist gesperrt
    vi.spyOn(fs, 'scanUebernehmen').mockImplementation(async (_o, _d, r, ziel) => {
      fs.setze(r, ziel, new Uint8Array([1, 2, 3]));
      throw new Error('scan1.pdf ist gesperrt');
    });
    const d: RechnungsDatensatz = { id: 'r1', gewerk: 'G8', nr: 9, art: 'AR', lfd: 1, firma: 'Muster GmbH', betrag: 100, status: 'erfasst', erfasst: '2026-01-02', rechnungsdatum: '2026-01-02' };
    useAva.setState({
      projekt: { ...projekt!, ava: { ...projekt!.ava, rechnungen: [d] } },
      einstellungen: { ...einstellungen, scan: { ...einstellungen.scan, ordner: 'S:/Scans' }, rechnungen: { ...einstellungen.rechnungen, deckblattVoranstellen: false } },
    });
    await act(async () => useAva.getState().avaAendern((a) => ({ ...a, rechnungen: [d] })));
    await zeige(createElement(Eingang), createElement(RueckfrageHost), createElement(HinweisHost));
    await warte(() => knopf('Zuordnen und ablegen …'));
    await act(async () => knopf('Zuordnen und ablegen …')!.click());
    await warte(() => document.querySelector('.modal.rf'));
    await act(async () => knopf('Ablegen')!.click());
    await warte(() => /liegt noch im Scanordner/.test(document.body.textContent ?? ''));
    expect(document.body.textContent).toContain('der Scan „scan1.pdf“ liegt noch im Scanordner');
    expect(knopf('Scanordner öffnen')).toBeTruthy();
  });
});

describe('Bautagebuch', () => {
  it('Fotos des Tages kommen aus dem zentral eingestellten Fotoordner', async () => {
    const { projekt } = useAva.getState();
    const t = { id: 't1', datum: '2026-01-02', nr: 1, firmen: [], fotos: [] } as unknown as Tagesbericht;
    useAva.setState({ projekt: { ...projekt!, ava: { ...projekt!.ava, bautagebuch: [t] } } });
    const fs = useAva.getState().fs;
    const liste = vi.spyOn(fs, 'liste').mockImplementation(async (root) => (/Baustellenfotos$/.test(root) ? [{ pfad: 'Fassade.jpg', ordner: false, groesse: 1, geaendert: new Date(2026, 0, 2, 12).getTime() }] : []));
    await act(() => pfadSpeichern('ablage.fotoordner', 'Baustellenfotos'));
    await zeige(createElement(Bautagebuch));
    await warte(() => host.textContent?.includes('Fassade.jpg'));
    expect(liste.mock.calls.some(([r]) => /Baustellenfotos$/.test(r))).toBe(true);
    expect(host.textContent).toContain('Fassade.jpg');
  });
});

describe('Vergabe', () => {
  it('Nebenangebote lassen sich wieder leeren (nicht 0)', async () => {
    await lvOeffnen();
    await zeige(createElement(VergabeAnsicht));
    const feld = () => host.querySelector<HTMLInputElement>('.ava-vergabe-anzahl input')!;
    await warte(feld);
    const tippe = (wert: string) =>
      act(() => {
        feld().focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld(), wert);
        feld().dispatchEvent(new Event('input', { bubbles: true }));
        feld().blur();
      });
    await tippe('2');
    await warte(() => feld().value === '2');
    await tippe('');
    await warte(() => feld().value === '');
    expect(feld().value).toBe('');
  });
});
