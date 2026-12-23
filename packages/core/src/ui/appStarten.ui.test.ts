// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { appStarten } from './appStarten';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  document.body.innerHTML = '';
});

it('startet die App in #root, `vorher` läuft vor dem ersten Zeichnen', () => {
  document.body.innerHTML = '<div id="root"></div>';
  const folge: string[] = [];
  const App = () => {
    folge.push('App');
    return createElement('p', null, 'da');
  };
  act(() => appStarten(App, () => folge.push('vorher')));
  expect(document.getElementById('root')!.textContent).toBe('da');
  expect(folge[0]).toBe('vorher');
  expect(document.documentElement.dataset.theme).toBeTruthy();
});
