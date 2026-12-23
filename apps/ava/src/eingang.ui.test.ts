// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { rechnungErfassen } from './abrechnung/ablauf';
import { Eingang } from './components/abrechnung/Eingang';
import { demoLaden } from './demo';
import { useAva } from './store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
const st = () => useAva.getState();
const knopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text));
const warte = async (bis: () => unknown) => {
  for (let i = 0; i < 200 && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};

beforeEach(async () => {
  await demoLaden();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

it('Scan abgelegt, nur das Neueinlesen des Projekts scheitert: als abgelegt gemeldet', async () => {
  const r = await rechnungErfassen(st().kontext()!, null, { gewerk: 'G8', firma: 'Fenster Muster', art: 'AB', lfd: 9, rechnungsdatum: '2026-11-24', betrag: 100 });
  const echt = st().neuLaden;
  // nur diese Rechnung ist noch ohne Scan: sie ist damit gewählt
  useAva.setState((s) => ({ projekt: { ...s.projekt!, ava: { ...r.ava, rechnungen: [r.datensatz] } }, neuLaden: () => Promise.reject(new Error('Netzlaufwerk weg')) }));
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement('div', null, createElement(Eingang), createElement(RueckfrageHost))));
  await warte(() => knopf('Zuordnen und ablegen'));
  await act(async () => knopf('Zuordnen und ablegen')!.click());
  await warte(() => document.querySelector('.modal.rf'));
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Ablegen')!.click());
  await warte(() => document.querySelector('.modal.rf')?.textContent?.match(/bgelegt/));
  expect(document.querySelector('.modal.rf')!.textContent).toContain('Mailentwurf an den Zahler öffnen?');
  expect(document.querySelector('.modal.rf')!.textContent).not.toContain('Scan nicht abgelegt');
  expect(st().projekt!.ava.rechnungen.find((x) => x.id === r.datensatz.id)!.status).toBe('abgelegt');
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Abbrechen')!.click());
  useAva.setState({ neuLaden: echt });
});
