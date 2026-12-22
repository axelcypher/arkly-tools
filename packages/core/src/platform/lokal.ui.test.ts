// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lokalBeobachten, lokalLesen, lokalLoeschen, lokalSchluessel, lokalSchreiben, lokalText, useLokal } from './lokal';

/** Lokaler Speicher: tolerant, alte Schlüssel, Änderungen anderer Komponenten und Tabs */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const zahl = (roh: unknown) => (typeof roh === 'number' ? roh : 7);

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('lokalLesen und lokalSchreiben', () => {
  it('fehlender, ungültiger und unpassender Inhalt ergibt die Vorgabe', () => {
    expect(lokalSchluessel('grz', 'breite')).toBe('arch-tools:grz:breite');
    expect(lokalLesen('x', zahl)).toBe(7);
    localStorage.setItem('x', '{kaputt');
    expect(lokalLesen('x', zahl)).toBe(7);
    localStorage.setItem('x', '"text"');
    expect(lokalLesen('x', zahl)).toBe(7);
    expect(lokalSchreiben('x', 3)).toBe(true);
    expect(lokalLesen('x', zahl)).toBe(3);
  });

  it('alte Schlüssel gelten, bis unter dem neuen etwas steht; Entfernen lässt den alten Wert nicht wieder aufleben', () => {
    localStorage.setItem('alt', '1');
    expect(lokalLesen('neu', zahl, { alt: ['alt'] })).toBe(1);
    lokalSchreiben('neu', 2);
    expect(lokalLesen('neu', zahl, { alt: ['alt'] })).toBe(2);
    expect(localStorage.getItem('alt')).toBe('1');
    lokalLoeschen('neu', { alt: ['alt'] });
    expect(lokalText('neu', { alt: ['alt'] })).toBeNull();
  });

  it('gesperrter oder voller Speicher: Vorgabe bzw. false, kein Fehler', () => {
    const wirft = () => {
      throw new Error('gesperrt');
    };
    vi.stubGlobal('localStorage', { getItem: wirft, setItem: wirft, removeItem: wirft });
    expect(lokalLesen('x', zahl)).toBe(7);
    expect(lokalSchreiben('x', 3)).toBe(false);
    lokalLoeschen('x');
    vi.unstubAllGlobals();
  });

  it('Beobachter: nur der eigene Schlüssel, auch aus anderen Tabs; nach dem Abmelden nicht mehr', () => {
    const f = vi.fn();
    const ab = lokalBeobachten('x', f);
    lokalSchreiben('y', 1);
    expect(f).not.toHaveBeenCalled();
    lokalSchreiben('x', 1);
    window.dispatchEvent(new StorageEvent('storage', { key: 'x' }));
    expect(f).toHaveBeenCalledTimes(2);
    ab();
    lokalSchreiben('x', 2);
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe('useLokal', () => {
  it('zwei Komponenten zeigen denselben Wert; Setzen, Entfernen und andere Tabs wirken sofort', () => {
    const setzer: ((n: number | null) => void)[] = [];
    const Anzeige = ({ nr }: { nr: number }) => {
      const [wert, setzen] = useLokal('x', zahl);
      setzer[nr] = setzen;
      return createElement('i', null, String(wert));
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render([0, 1].map((nr) => createElement(Anzeige, { key: nr, nr }))));
    expect(host.textContent).toBe('77');
    act(() => setzer[0](4));
    expect(host.textContent).toBe('44');
    localStorage.setItem('x', '5');
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'x' })));
    expect(host.textContent).toBe('55');
    act(() => setzer[1](null));
    expect(host.textContent).toBe('77');
    expect(localStorage.getItem('x')).toBeNull();
    act(() => root.unmount());
  });
});
