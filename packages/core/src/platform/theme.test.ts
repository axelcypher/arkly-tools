// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { themeAnwenden, useTheme } from './theme';
import { farbschemaPunkte } from '../ui/TitleBar';

describe('Farbschema', () => {
  it('Wechsel setzt data-theme sofort – ohne weiteren Aufruf', () => {
    themeAnwenden();
    useTheme.getState().setWahl('dunkel');
    expect(document.documentElement.dataset.theme).toBe('dunkel');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    useTheme.setState({ theme: 'hell' });
    expect(document.documentElement.dataset.theme).toBe('hell');
    useTheme.getState().setCanvasDunkel(false);
    expect(document.documentElement.dataset.canvas).toBe('hell');
    useTheme.getState().setCanvasDunkel(true);
    expect(document.documentElement.dataset.canvas).toBe('dunkel');
  });

  it('übernimmt die Wahl aus einem anderen Fenster bzw. Tab (localStorage)', () => {
    useTheme.getState().setWahl('hell');
    localStorage.setItem('flaechenrechner.theme', 'dunkel');
    window.dispatchEvent(new StorageEvent('storage', { key: 'flaechenrechner.theme' }));
    expect(useTheme.getState().wahl).toBe('dunkel');
    expect(document.documentElement.dataset.theme).toBe('dunkel');
  });

  it('Menü: „Hell“ wirkt sofort; ohne Zeichenfläche keine Option „abdunkeln“', () => {
    useTheme.getState().setWahl('dunkel');
    const texte = (z?: boolean) => farbschemaPunkte(z).map((p) => ('text' in p ? p.text : ''));
    const hell = farbschemaPunkte(false).find((p) => 'text' in p && p.text === 'Hell') as { aktion?: () => void };
    hell.aktion!();
    expect(document.documentElement.dataset.theme).toBe('hell');
    expect(texte(false).join()).not.toContain('Zeichenfläche');
    expect(texte().join()).toContain('Zeichenfläche');
  });
});
