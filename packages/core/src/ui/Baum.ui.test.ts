// @vitest-environment happy-dom
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaumKnoten, BaumProps } from './Baum';
import { Baum, baumZeilen } from './Baum';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement;
const KNOTEN: BaumKnoten[] = [
  {
    id: 'a',
    name: 'Angebote',
    kinder: [
      { id: 'a1', name: 'Rohbau' },
      { id: 'a2', name: 'Dach' },
    ],
  },
  { id: 'b', name: 'Bilder', nachladbar: true },
  { id: 'c', name: 'Bauantrag' },
];
let gewaehlt: string[] = [];
function zeigen(o: Partial<BaumProps<unknown>> = {}, start: string[] = [], knoten = KNOTEN) {
  let setKnoten: (k: BaumKnoten[]) => void = () => {};
  function App() {
    const [offen, setOffen] = useState(new Set(start));
    const [wahl, setWahl] = useState(new Set<string>());
    const [liste, setListe] = useState(knoten);
    setKnoten = setListe;
    return createElement(Baum, {
      name: 'Ablage',
      knoten: liste,
      offen,
      onOffen: (id: string, auf: boolean) =>
        setOffen((alt) => {
          const neu = new Set(alt);
          if (auf) neu.add(id);
          else neu.delete(id);
          return neu;
        }),
      gewaehlt: wahl,
      onWahl: (ids: string[]) => {
        gewaehlt = ids;
        setWahl(new Set(ids));
      },
      ...o,
    });
  }
  host = document.createElement('div');
  document.body.append(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
  return { setKnoten: (k: BaumKnoten[]) => act(() => setKnoten(k)) };
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  gewaehlt = [];
  document.body.innerHTML = '';
});

const zeile = (id: string) => host.querySelector<HTMLElement>(`[data-knoten="${id}"]`)!;
const ids = () => [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')].map((e) => e.dataset.knoten);
const fokus = () => (document.activeElement as HTMLElement).dataset.knoten;
const taste = (key: string, o: KeyboardEventInit = {}) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o })));

describe('Baum', () => {
  it('ARIA: Ebene, Stelle, offen, gewählt; genau eine Tab-Stelle', () => {
    zeigen({}, ['a']);
    expect(ids()).toEqual(['a', 'a1', 'a2', 'b', 'c']);
    const attr = (id: string) => ['level', 'posinset', 'setsize', 'expanded', 'selected'].map((n) => zeile(id).getAttribute(`aria-${n}`));
    expect(attr('a')).toEqual(['1', '1', '3', 'true', 'false']);
    expect(attr('a2')).toEqual(['2', '2', '2', null, 'false']);
    expect(attr('b')[3]).toBe('false');
    expect(host.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(host.querySelector('[role="tree"]')!.getAttribute('aria-label')).toBe('Ablage');
  });

  it('Pfeiltasten öffnen, schließen und wandern; Pos1 und Ende', () => {
    zeigen();
    act(() => zeile('a').focus());
    taste('ArrowRight');
    expect(ids()).toContain('a1');
    taste('ArrowRight');
    expect(fokus()).toBe('a1');
    taste('ArrowLeft');
    expect(fokus()).toBe('a');
    taste('ArrowLeft');
    expect(ids()).not.toContain('a1');
    taste('End');
    expect(fokus()).toBe('c');
    taste('ArrowUp');
    expect(fokus()).toBe('b');
    taste('Home');
    expect(fokus()).toBe('a');
  });

  it('Buchstaben springen zum Namen, derselbe Buchstabe geht weiter', () => {
    zeigen();
    act(() => zeile('a').focus());
    taste('b');
    expect(fokus()).toBe('b');
    taste('b');
    expect(fokus()).toBe('c');
  });

  it('Leertaste wählt, Enter und Doppelklick führen die Aktion aus', () => {
    const onAktion = vi.fn();
    zeigen({ onAktion });
    act(() => zeile('c').focus());
    taste(' ');
    expect(gewaehlt).toEqual(['c']);
    expect(zeile('c').getAttribute('aria-selected')).toBe('true');
    taste('Enter');
    act(() => void zeile('a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    expect(onAktion.mock.calls.map(([k]) => k.id)).toEqual(['c', 'a']);
  });

  it('Mehrfachwahl: Strg schaltet um, Umschalt wählt den Bereich, Strg+A alles', () => {
    zeigen({ mehrfach: true }, ['a']);
    const klick = (id: string, o: MouseEventInit = {}) => act(() => void zeile(id).dispatchEvent(new MouseEvent('click', { bubbles: true, ...o })));
    klick('a1');
    klick('b', { shiftKey: true });
    expect(gewaehlt).toEqual(['a1', 'a2', 'b']);
    klick('a2', { ctrlKey: true });
    expect(gewaehlt).toEqual(['a1', 'b']);
    act(() => zeile('b').focus());
    taste('a', { ctrlKey: true });
    expect(gewaehlt).toHaveLength(5);
  });

  it('Tasten in Feldern und Knöpfen der Zeile gehören diesen; onTaste geht vor', () => {
    const onTaste = vi.fn((e: { key: string }) => e.key === 'Delete');
    zeigen({ onTaste, aktionen: () => createElement('button', null, '⋯') });
    act(() => zeile('a').querySelector('button')!.focus());
    taste('ArrowDown');
    expect(document.activeElement!.tagName).toBe('BUTTON');
    act(() => zeile('a').focus());
    taste('Delete');
    expect(onTaste).toHaveBeenCalledOnce();
  });

  it('verschwindet die fokussierte Zeile, geht der Fokus an die Zeile an ihrer Stelle', () => {
    const { setKnoten } = zeigen();
    act(() => zeile('b').focus());
    setKnoten(KNOTEN.filter((k) => k.id !== 'b'));
    expect(fokus()).toBe('c');
  });

  it('Alt+↑/↓ sortiert unter Geschwistern um, soweit erlaubt', () => {
    const ablegen = vi.fn();
    zeigen({ ziehen: { ziel: (_q, z) => z.id !== 'a', ablegen } });
    act(() => zeile('b').focus());
    taste('ArrowDown', { altKey: true });
    expect(ablegen.mock.calls.map(([q, z, lage]) => [q.id, z.id, lage])).toEqual([['b', 'c', 'danach']]);
    taste('ArrowUp', { altKey: true });
    expect(ablegen).toHaveBeenCalledOnce();
  });

  it('Ziehen mit dem Zeiger: Lage nach der Höhe in der Zeile, nie in eigene Kinder', () => {
    const ablegen = vi.fn();
    zeigen({ ziehen: { ziel: () => true, ablegen } }, ['a']);
    for (const [i, id] of ids().entries())
      zeile(id!).getBoundingClientRect = () => ({ top: i * 20, height: 20, left: 0, right: 100, bottom: i * 20 + 20, width: 100, x: 0, y: i * 20, toJSON: () => null });
    let unter = 'c';
    document.elementFromPoint = () => zeile(unter);
    const zeiger = (typ: string, ziel: EventTarget, y: number) => act(() => void ziel.dispatchEvent(new PointerEvent(typ, { bubbles: true, button: 0, clientX: 5, clientY: y })));
    zeiger('pointerdown', zeile('a'), 10);
    zeiger('pointermove', window, 82);
    expect(zeile('a').dataset.ziehen).toBe('quelle');
    expect(zeile('c').dataset.ziehen).toBe('davor');
    zeiger('pointermove', window, 90);
    expect(zeile('c').dataset.ziehen).toBe('hinein');
    unter = 'a1';
    zeiger('pointermove', window, 30);
    expect(zeile('a1').dataset.ziehen).toBeUndefined();
    unter = 'c';
    zeiger('pointermove', window, 98);
    zeiger('pointerup', window, 98);
    expect(ablegen.mock.calls.map(([q, z, lage]) => [q.id, z.id, lage])).toEqual([['a', 'c', 'danach']]);
    expect(zeile('a').dataset.ziehen).toBeUndefined();
  });

  it('ohne Knoten steht der Leerzustand', () => {
    zeigen({ leer: 'Keine Ordner' }, [], []);
    expect(host.textContent).toBe('Keine Ordner');
    expect(baumZeilen([], new Set())).toEqual([]);
  });
});
