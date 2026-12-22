// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import { useAva } from './store';
import { vergabeVon } from './lv/vergabe';
import { GewerkAnsicht } from './components/GewerkAnsicht';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 80) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const tippe = (el: HTMLInputElement | HTMLTextAreaElement, wert: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, wert);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const eintragen = async (el: HTMLInputElement | HTMLTextAreaElement, wert: string) => {
  await act(() => {
    el.focus();
    tippe(el, wert);
    el.blur();
  });
};
const klick = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const knopf = (in_: ParentNode, text: string) => [...in_.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text));
const vergabe = () => {
  const s = useAva.getState();
  return vergabeVon(s.projekt!.ava.vergaben, s.lv!.gewerk, s.lv!.datei.pfad);
};

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'angebote' }), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  await warte(() => useAva.getState().lv && knopf(host, 'Vergabe'));
  await act(() => useAva.getState().lvAendern((l) => ({ ...l, auftrag: null, kopf: { ...l.kopf, eroeffnung: '2026-03-12T10:00' } })));
  await klick(knopf(host, 'Vergabe')!);
  await warte(() => host.querySelector('.ava-vergabe-tabelle'));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Vergabe', () => {
  it('Endbetrag und Eingang erfassen: Differenz, verspätet, gespeichert in der Projektdatei', async () => {
    const erster = useAva.getState().lv!.lv.bieter.find((b) => b.id !== 0)!;
    const feld = host.querySelector<HTMLInputElement>(`input[aria-label="Endbetrag laut Angebot, ${erster.name}"]`)!;
    await eintragen(feld, '1');
    await warte(() => vergabe().bieter.some((b) => b.endbetrag === 1));
    expect(vergabe().bieter.find((b) => b.bieterId === erster.id)!.endbetrag).toBe(1);
    await warte(() => host.querySelector('.ava-vergabe-tabelle tr.zusatz'));
    expect(host.querySelector('.ava-vergabe-tabelle tr.zusatz')!.textContent).toContain('§ 16c');
    // Eingang nach dem Termin
    await eintragen(host.querySelector<HTMLInputElement>(`input[aria-label="Eingang, ${erster.name}"]`)!, '2026-03-13');
    await warte(() => vergabe().bieter.find((b) => b.bieterId === erster.id)?.eingang);
    await warte(() => host.querySelector('.ava-vergabe-tabelle tr.zusatz')!.textContent!.includes('Angebotsfrist'));
    expect(host.querySelector('.ava-vergabe-tabelle tr.zusatz')!.textContent).toContain('§ 16 Abs. 1 Nr. 1');
  });

  it('Vergabevorschlag: Begründung vorschlagen, Vergabe vermerken, Niederschrift und Vorschlag drucken', async () => {
    await klick(knopf(host, 'Begründung vorschlagen')!);
    await warte(() => vergabe().vorschlag?.begruendung);
    expect(vergabe().vorschlag!.begruendung).toContain('wirtschaftlichste');
    const vermerken = knopf(host, 'Vergabe an')!;
    await klick(vermerken);
    await warte(() => useAva.getState().lv!.lv.auftrag);
    expect(useAva.getState().lv!.lv.auftrag!.bieterId).toBe(vergabe().vorschlag!.bieterId);

    await klick(knopf(host, 'Vergabevorschlag drucken')!);
    await warte(() => document.querySelector('.druckansicht'));
    expect(document.querySelector('.druckansicht')!.textContent).toContain('Rechnerische Prüfung');
    expect(document.querySelector('.druckansicht')!.textContent).toContain('wirtschaftlichste');
    await klick(knopf(document.querySelector('.druckansicht')!, 'Schließen')!);

    await klick(host.querySelector('.werkzeugleiste-mehr button[aria-label="Mehr"]')!);
    await klick([...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((m) => m.textContent?.includes('Niederschrift'))!);
    await warte(() => document.querySelector('.druckansicht'));
    expect(document.querySelector('.druckansicht h1')!.textContent).toContain('Niederschrift');
    expect(document.querySelector('.druckansicht')!.textContent).toContain('12.03.2026, 10:00 Uhr');
  });

  it('Preisspiegel „nur Abschnitte“: nur Abschnittszeilen, auch im Druck', async () => {
    await klick(knopf(host, 'Preisspiegel')!);
    await warte(() => host.querySelector('.ava-spiegel-tabelle'));
    const positionen = () => host.querySelectorAll('.ava-spiegel-tabelle tbody tr:not(.ava-z-abschnitt)').length;
    expect(positionen()).toBeGreaterThan(0);
    const haken = [...host.querySelectorAll<HTMLLabelElement>('label.toggle')].find((l) => l.textContent?.includes('nur Abschnitte'))!.querySelector('input')!;
    await act(() => haken.click());
    expect(positionen()).toBe(0);
    expect(host.querySelectorAll('.ava-spiegel-tabelle tbody tr.ava-z-abschnitt').length).toBeGreaterThan(0);
    await klick(knopf(host, 'Preisspiegel drucken')!);
    await warte(() => document.querySelector('.druckansicht'));
    expect(document.querySelector('.druckansicht h1')!.textContent).toContain('Preisspiegel (Abschnitte)');
    expect(document.querySelectorAll('.druckansicht .ava-spiegel-tabelle tbody tr:not(.ava-z-abschnitt)').length).toBe(0);
  });

  it('Niederschrift: verspätete Angebote gesondert, ohne Endbetrag', async () => {
    const erster = useAva.getState().lv!.lv.bieter.find((b) => b.id !== 0)!;
    await eintragen(host.querySelector<HTMLInputElement>(`input[aria-label="Eingang, ${erster.name}"]`)!, '2026-03-13');
    await warte(() => vergabe().bieter.find((b) => b.bieterId === erster.id)?.eingang);
    await klick(host.querySelector('.werkzeugleiste-mehr button[aria-label="Mehr"]')!);
    await klick([...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((m) => m.textContent?.includes('Niederschrift'))!);
    await warte(() => document.querySelector('.druckansicht'));
    const druck = document.querySelector('.druckansicht')!;
    expect(druck.textContent).toContain('Nach Ablauf der Angebotsfrist eingegangen');
    const tabellen = druck.querySelectorAll('table.ava-vergabe-druck');
    expect(tabellen[0].textContent).not.toContain(erster.name);
    expect(tabellen[1].textContent).toContain(erster.name);
  });
});
