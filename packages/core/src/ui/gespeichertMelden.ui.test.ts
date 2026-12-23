// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GESPEICHERT_MS, gespeichertMelden } from './gespeichertMelden';
import { hinweiseLeeren, HinweisHost, zeigeHinweis } from './Hinweis';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => act(() => hinweiseLeeren()));

it('meldet „Gespeichert“ als Erfolg; erneutes Speichern ersetzt die Meldung und wird neu angesagt', () => {
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  act(() => root.render(createElement(HinweisHost)));
  act(() => gespeichertMelden());
  const karten = () => [...document.querySelectorAll('[data-hinweis]')];
  expect(karten().map((k) => k.className)).toEqual(['hinweis meldung ok']);
  expect(document.querySelector('.hinweis-text')?.textContent).toBe('Gespeichert');
  const ansage = document.querySelector('[role="status"] span');
  act(() => gespeichertMelden());
  expect(karten()).toHaveLength(1);
  expect(document.querySelector('[role="status"] span')).not.toBe(ansage);
  act(() => gespeichertMelden('Gespeichert – keine Änderungen'));
  expect(document.querySelector('.hinweis-text')?.textContent).toBe('Gespeichert – keine Änderungen');
  act(() => root.unmount());
});

describe('Befristung (nur „Gespeichert“)', () => {
  let root: ReturnType<typeof createRoot>;
  let feld: HTMLInputElement;
  const ids = () => [...document.querySelectorAll<HTMLElement>('[data-hinweis]')].map((k) => k.dataset.hinweis);
  const karte = () => document.querySelector<HTMLElement>('[data-hinweis="gespeichert"]')!;
  const vergeht = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  const maus = (art: string, ziel: Element, relatedTarget: Element | null = null) => act(() => void ziel.dispatchEvent(new PointerEvent(art, { bubbles: true, relatedTarget })));
  const taste = (init: KeyboardEventInit, ziel: Element = feld) => act(() => void ziel.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));

  beforeEach(() => {
    vi.useFakeTimers();
    feld = document.body.appendChild(document.createElement('input'));
    root = createRoot(document.body.appendChild(document.createElement('div')));
    act(() => root.render(createElement(HinweisHost)));
    act(() => gespeichertMelden());
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('schließt nach 4 Sekunden; erneutes Speichern zählt neu; andere Hinweise bleiben stehen', () => {
    expect(GESPEICHERT_MS).toBe(4000);
    act(() => void zeigeHinweis({ id: 'export', text: 'Gespeichert unter' }));
    vergeht(3000);
    act(() => gespeichertMelden());
    vergeht(3999);
    expect(ids()).toEqual(['gespeichert', 'export']);
    vergeht(1);
    expect(ids()).toEqual(['export']);
    vergeht(60_000);
    maus('pointerdown', feld);
    taste({ key: 'a' });
    expect(ids()).toEqual(['export']);
  });

  it('hält an, solange die Maus darauf liegt, und zählt danach die restliche Zeit', () => {
    vergeht(3000);
    maus('pointerover', karte());
    vergeht(60_000);
    expect(ids()).toEqual(['gespeichert']);
    maus('pointerout', karte(), feld);
    vergeht(999);
    expect(ids()).toEqual(['gespeichert']);
    vergeht(1);
    expect(ids()).toEqual([]);
  });

  it('hält an, solange der Fokus darauf liegt (F6 führt hinein); Tasten darin schließen ihn nicht', () => {
    act(() => feld.focus());
    taste({ key: 'F6' });
    expect(karte().contains(document.activeElement)).toBe(true);
    vergeht(60_000);
    taste({ key: 'Tab' }, document.activeElement!);
    maus('pointerdown', karte());
    expect(ids()).toEqual(['gespeichert']);
    taste({ key: 'Escape' }, document.activeElement!);
    expect(document.activeElement).toBe(feld);
    vergeht(4000);
    expect(ids()).toEqual([]);
  });

  it.each([
    ['Mausklick', () => maus('pointerdown', feld)],
    ['Taste', () => taste({ key: 'a' })],
  ])('%s außerhalb schließt sofort', (_, eingabe) => {
    eingabe();
    expect(ids()).toEqual([]);
    // die nächste Meldung ist wieder befristet
    act(() => gespeichertMelden());
    vergeht(3999);
    expect(ids()).toEqual(['gespeichert']);
    vergeht(1);
    expect(ids()).toEqual([]);
  });

  it('Umschalttasten allein und gehaltene Tasten schließen nicht; ein Klick in einen anderen Hinweis auch nicht', () => {
    for (const key of ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta']) taste({ key });
    taste({ key: 's', ctrlKey: true, repeat: true });
    act(() => void zeigeHinweis({ id: 'export', text: 'Gespeichert unter' }));
    maus('pointerdown', document.querySelector('[data-hinweis="export"] button')!);
    expect(ids()).toEqual(['gespeichert', 'export']);
  });
});
