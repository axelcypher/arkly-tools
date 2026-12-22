// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { gespeichertMelden } from './gespeichertMelden';
import { hinweiseLeeren, HinweisHost } from './Hinweis';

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
