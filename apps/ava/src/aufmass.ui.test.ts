// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import { useAva } from './store';
import type { LvElement } from './lv/modell';
import { ozVoll, positionen } from './lv/modell';
import type { Aufmass } from './abrechnung/aufmass';
import { aufmassSetzen, aufmassVon } from './abrechnung/aufmass';
import { RechnungPruefen } from './components/abrechnung/RechnungPruefen';
import { GewerkAnsicht } from './components/GewerkAnsicht';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 60) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const tippe = (el: HTMLInputElement, wert: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, wert);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const klick = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const knopf = (in_: ParentNode, text: string) => [...in_.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text));
const aufmass = () => {
  const s = useAva.getState();
  return aufmassVon(s.projekt!.ava.aufmasse, s.lv!.gewerk, s.lv!.datei.pfad);
};
/** Aufmaß des offenen LV direkt in die Projektdatei schreiben */
const setzeAufmass = async (f: (a: Aufmass) => Aufmass) => {
  await act(() =>
    useAva.getState().avaAendern((ava) => ({ ...ava, aufmasse: aufmassSetzen(ava.aufmasse, f(aufmassVon(ava.aufmasse, useAva.getState().lv!.gewerk, useAva.getState().lv!.datei.pfad))) })),
  );
};
const mehrPunkt = async (text: string) => {
  await klick(host.querySelector('.werkzeugleiste-mehr button[aria-label="Mehr"]')!);
  await klick([...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((m) => m.textContent?.includes(text))!);
};
const ersteOz = () => {
  const p = positionen(useAva.getState().lv!.lv)[0];
  return ozVoll(p.pfad, p.pos);
};
const ersteZeile = () => host.querySelector<HTMLElement>('.ava-aufmass-zeilen tbody tr:not(.gruppe)')!;
/** Zeile hinzufügen und Ansatz eintragen (übernimmt beim Verlassen) */
const zeileMit = async (ansatz: string) => {
  const vorher = aufmass().zeilen.length;
  await klick(knopf(host.querySelector('.ava-aufmass-panel')!, 'Zeile')!);
  await warte(() => aufmass().zeilen.length > vorher && host.querySelector(`input[aria-label="Ansatz, Zeile ${vorher + 1}"]`));
  const feld = host.querySelector<HTMLInputElement>(`input[aria-label="Ansatz, Zeile ${vorher + 1}"]`)!;
  await act(() => {
    feld.focus();
    tippe(feld, ansatz);
    feld.blur();
  });
  await warte(() => aufmass().zeilen.some((z) => z.ansatz === ansatz));
};

beforeEach(async () => {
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

describe('Aufmaß & Abrechnung', () => {
  it('Mengenermittlung: Zeile mit Rechenansatz wird in der Projektdatei gespeichert, ermittelt und als LV-Menge übernommen', async () => {
    // ein noch nicht verschicktes LV (ohne Bieter, ohne Auftrag)
    const nurKostenansatz = (liste: LvElement[]): LvElement[] =>
      liste.map((e) =>
        e.art === 'abschnitt' ? { ...e, kinder: nurKostenansatz(e.kinder) } : e.art === 'position' ? { ...e, nachtrag: undefined, preise: { '0': e.preise['0'] ?? { ep: null } } } : e,
      );
    useAva.getState().lvAendern((l) => ({ ...l, bieter: l.bieter.filter((b) => b.id === 0), auftrag: null, nachtraege: [], elemente: nurKostenansatz(l.elemente) }));
    await klick(ersteZeile());
    expect(ersteZeile().classList.contains('selected')).toBe(true);
    await zeileMit('2 × 3,5');
    const z = aufmass().zeilen[0];
    expect([z.stand, z.ansatz]).toEqual([0, '2 × 3,5']);
    await warte(() => ersteZeile().textContent?.includes('7,000'));
    expect(ersteZeile().textContent).toContain('7,000');
    // ungültiger Ansatz bleibt rot stehen und zählt nicht
    await zeileMit('3 Stück');
    expect(host.querySelector('input[aria-label="Ansatz, Zeile 2"]')!.classList.contains('feld-fehler')).toBe(true);

    await klick(host.querySelector('.werkzeugleiste-mehr button[aria-label="Mehr"]')!);
    const punkt = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((m) => m.textContent?.includes('Ermittelte Mengen ins LV'))!;
    await klick(punkt);
    await warte(() => knopf(document.querySelector('.modal')!, 'Übernehmen'));
    await klick(knopf(document.querySelector('.modal')!, 'Übernehmen')!);
    expect(positionen(useAva.getState().lv!.lv)[0].pos.menge).toBe(7);
  });

  it('Abrechnungsstände: neuer Stand, Zeile, kumulierte Summe im Fuß; zweiter Stand zeigt „bisher“', async () => {
    useAva.getState().lvAendern((l) => ({ ...l, auftrag: null }));
    await klick(knopf(host, 'Abrechnungsstand hinzufügen')!);
    await warte(() => aufmass().staende.length === 1);
    expect(aufmass().staende[0]).toMatchObject({ nr: 1, bezeichnung: '1. Abschlagsrechnung' });
    // ohne Auftrag: Hinweis auf den Kostenansatz
    expect(host.querySelector('.meldung.warnung')!.textContent).toContain('Kostenansatz');
    await klick(ersteZeile());
    await zeileMit('4');
    expect(aufmass().zeilen[0].stand).toBe(1);
    await klick(knopf(host, 'Abrechnungsstand hinzufügen')!);
    await warte(() => aufmass().staende.length === 2);
    await warte(() => host.querySelector<HTMLSelectElement>('select[aria-label="Stand"]')!.value === '2');
    const zelle = host.querySelector<HTMLElement>(`.ava-aufmass-zeilen tbody tr.selected td:nth-child(5)`);
    expect(zelle?.textContent).toBe('4,000');
  });

  it('Schlussrechnung gilt nur für einen Stand; Stand löschen nimmt seine Zeilen mit', async () => {
    await setzeAufmass((a) => ({
      ...a,
      staende: [
        { nr: 1, bezeichnung: '1. AR', schluss: true },
        { nr: 2, bezeichnung: '2. AR' },
      ],
      zeilen: [{ id: 'z1', oz: ersteOz(), stand: 2, ansatz: '1' }],
    }));
    await warte(() => host.querySelector<HTMLSelectElement>('select[aria-label="Stand"]')!.value === '2');
    await mehrPunkt('Schlussrechnung');
    await warte(() => aufmass().staende.find((s) => s.nr === 2)?.schluss);
    expect(aufmass().staende.map((s) => !!s.schluss)).toEqual([false, true]);
    await mehrPunkt('Stand löschen');
    await warte(() => knopf(document.querySelector('.modal')!, 'Löschen'));
    await klick(knopf(document.querySelector('.modal')!, 'Löschen')!);
    await warte(() => aufmass().staende.length === 1);
    expect(aufmass().zeilen).toEqual([]);
  });

  it('Zeile ohne Position lässt sich über die OZ wieder zuordnen', async () => {
    await setzeAufmass((a) => ({ ...a, zeilen: [{ id: 'w', oz: '99.9999', stand: 0, ansatz: '3' }] }));
    await warte(() => host.querySelector('input[aria-label="OZ der Zeile 1"]'));
    const feld = host.querySelector<HTMLInputElement>('input[aria-label="OZ der Zeile 1"]')!;
    await act(() => {
      feld.focus();
      tippe(feld, ersteOz());
      feld.blur();
    });
    await warte(() => aufmass().zeilen[0].oz === ersteOz());
    await warte(() => !host.querySelector('input[aria-label="OZ der Zeile 1"]'));
    expect(ersteZeile().textContent).toContain('3,000');
  });

  it('Rechnungsprüfung: schlägt die Summe des Aufmaßes vor und übernimmt sie samt Nachlass', async () => {
    const auftrag = useAva.getState().lv!.lv.bieter.find((b) => b.id !== 0)!;
    useAva.getState().lvAendern((l) => ({ ...l, auftrag: { bieterId: auftrag.id }, bieter: l.bieter.map((b) => (b.id === auftrag.id ? { ...b, nachlass: -3 } : b)) }));
    await setzeAufmass((a) => ({ ...a, staende: [{ nr: 1, bezeichnung: '1. Abschlagsrechnung' }], zeilen: [{ id: 'r', oz: ersteOz(), stand: 1, ansatz: '1' }] }));
    act(() => root?.unmount());
    await act(() => {
      root = createRoot(host);
      root.render(createElement('div', null, createElement(RechnungPruefen, { gewerk: 'G8', onClose: () => undefined }), createElement(RueckfrageHost)));
    });
    await warte(() => document.querySelector('.ava-aufmass-vorschlag'));
    const vorschlag = document.querySelector<HTMLElement>('.ava-aufmass-vorschlag')!;
    expect(vorschlag.textContent).toContain('1. Abschlagsrechnung');
    expect(vorschlag.textContent).toContain('Nachlass laut Angebot 3 %');
    await klick(knopf(vorschlag, 'Übernehmen')!);
    await warte(() => document.querySelector('.ava-aufmass-vorschlag')!.textContent?.includes('übernommen'));
    expect(knopf(document.querySelector('.ava-aufmass-vorschlag')!, 'Übernehmen')).toBeUndefined();
  });
});
