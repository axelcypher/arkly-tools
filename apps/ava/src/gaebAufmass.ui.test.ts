// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import { useAva } from './store';
import { ozVoll, positionen } from './lv/modell';
import type { Aufmass } from './abrechnung/aufmass';
import { aufmassSetzen, aufmassVon, mengenJeOz } from './abrechnung/aufmass';
import { GewerkAnsicht } from './components/GewerkAnsicht';

const datei = vi.hoisted(() => ({ gespeichert: null as null | { defaultName: string; data: Uint8Array } }));
vi.mock('@core/platform/files', async (orig) => ({
  ...(await orig<object>()),
  saveBinaryFile: vi.fn(async (o: { defaultName: string; data: Uint8Array }) => {
    datei.gespeichert = o;
    return true;
  }),
  openFileWithPath: vi.fn(async () => (datei.gespeichert ? { name: datei.gespeichert.defaultName, path: `/x/${datei.gespeichert.defaultName}`, bytes: datei.gespeichert.data } : null)),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;
const warte = async (bis: () => unknown, n = 80) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const klick = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const aufmass = () => {
  const s = useAva.getState();
  return aufmassVon(s.projekt!.ava.aufmasse, s.lv!.gewerk, s.lv!.datei.pfad);
};
const menuePunkt = async (text: string) => {
  await klick(host.querySelector('.werkzeugleiste-mehr button[aria-label="Mehr"]')!);
  const p = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((m) => m.textContent?.includes(text))!;
  return p;
};

beforeEach(async () => {
  datei.gespeichert = null;
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'aufmass' }), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  await warte(() => useAva.getState().lv && host.querySelector('.ava-aufmass-zeilen tbody tr'));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Aufmaß im GAEB-Austausch (X31)', () => {
  it('Stand als X31 exportieren und als neuen Abrechnungsstand wieder einlesen: gleiche Mengen', async () => {
    const ps = positionen(useAva.getState().lv!.lv).map(({ pos, pfad }) => ozVoll(pfad, pos));
    await act(() =>
      useAva.getState().avaAendern((ava) => {
        const a: Aufmass = aufmassVon(ava.aufmasse, useAva.getState().lv!.gewerk, useAva.getState().lv!.datei.pfad);
        return {
          ...ava,
          aufmasse: aufmassSetzen(ava.aufmasse, {
            ...a,
            staende: [{ nr: 1, bezeichnung: '1. Abschlagsrechnung', datum: '2026-11-30' }],
            zeilen: [
              { id: 'm1', oz: ps[0], stand: 1, text: 'EG', ansatz: '2 × 3,5' },
              { id: 'm2', oz: ps[1], stand: 1, ansatz: '4' },
            ],
          }),
        };
      }),
    );
    await warte(() => host.querySelector('select[aria-label="Stand"]')?.textContent?.includes('1. Abschlagsrechnung'));
    await klick(await menuePunkt('Als GAEB X31 exportieren'));
    await warte(() => datei.gespeichert);
    expect(datei.gespeichert!.defaultName).toMatch(/1\. Abschlagsrechnung\.X31$/);

    await klick(await menuePunkt('GAEB-Aufmaß oder -Rechnung einlesen'));
    // vor der Vergabe fragt FABRIO nach dem Ziel
    await warte(() => document.querySelector('.modal.rf'));
    const neu = [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Neuer Abrechnungsstand');
    if (neu) {
      await klick(neu);
      await warte(() => document.querySelector('.modal.rf')?.textContent?.includes('eingelesen'));
    }
    expect(document.querySelector('.modal.rf')!.textContent).toContain('2 Zeilen zu 2 Positionen');
    const a = aufmass();
    expect(a.staende.map((s) => s.nr)).toEqual([1, 2]);
    expect(a.staende[1].datum).toBe('2026-11-30');
    expect(mengenJeOz(a, (s) => s === 2)).toEqual(mengenJeOz(a, (s) => s === 1));
  });

  it.each([
    ['15', '5'],
    ['0', '-10'],
  ])('Rechnung (X89) nur mit Mengen, kumuliert (Menge %s): neuer Stand mit dem Zuwachs, Vergleich mit dem Rechnungsbetrag', async (menge, zuwachs) => {
    const ps = positionen(useAva.getState().lv!.lv).map(({ pos, pfad }) => ozVoll(pfad, pos));
    await act(() =>
      useAva.getState().avaAendern((ava) => {
        const a: Aufmass = aufmassVon(ava.aufmasse, useAva.getState().lv!.gewerk, useAva.getState().lv!.datei.pfad);
        return {
          ...ava,
          aufmasse: aufmassSetzen(ava.aufmasse, { ...a, staende: [{ nr: 1, bezeichnung: '1. Abschlagsrechnung', datum: '2026-11-30' }], zeilen: [{ id: 'm1', oz: ps[0], stand: 1, ansatz: '10' }] }),
        };
      }),
    );
    const teile = ps[0].split('.');
    const xml = `<?xml version="1.0" encoding="UTF-8"?><GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA89/3.3"><Award><DP>89</DP>
      <InvoiceInfo><InvoiceNo>R-7</InvoiceNo><InvoiceDate>2026-12-01</InvoiceDate></InvoiceInfo>
      <BoQ><BoQInfo><Totals><TotalNet>100.00</TotalNet></Totals></BoQInfo>${teile
        .slice(0, -1)
        .map((t) => `<BoQBody><BoQCtgy RNoPart="${t}">`)
        .join('')}<BoQBody><Itemlist><Item RNoPart="${teile.at(-1)}"><Qty>${menge}</Qty></Item></Itemlist></BoQBody>${'</BoQCtgy></BoQBody>'.repeat(teile.length - 1)}</BoQ></Award></GAEB>`;
    datei.gespeichert = { defaultName: 'Rechnung.X89', data: new TextEncoder().encode(xml) };
    await klick(await menuePunkt('GAEB-Aufmaß oder -Rechnung einlesen'));
    await warte(() => document.querySelector('.modal.rf')?.textContent?.includes('nur eine Menge'));
    await klick([...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Bis heute (kumuliert)')!);
    await warte(() => document.querySelector('.modal.rf')?.textContent?.includes('Rechnung eingelesen'));
    const text = document.querySelector('.modal.rf')!.textContent!;
    expect(text).toContain('Rechnung netto laut Datei');
    expect(text).toContain('Abweichung');
    const a = aufmass();
    expect(a.staende.find((s) => s.nr === 2)?.bezeichnung).toBe('Rechnung R-7');
    expect(a.zeilen.filter((z) => z.stand === 2).map((z) => z.ansatz)).toEqual([zuwachs]);
  });

  it('Export gesperrt, solange der Stand keine Zeilen hat', async () => {
    const p = await menuePunkt('Als GAEB X31 exportieren');
    expect(p.getAttribute('aria-disabled')).toBe('true');
  });
});
