// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

// eigene Datei: `vi.resetModules` träfe sonst die Module der anderen Tests
describe('Zustand des Rahmens', () => {
  it('offene Tabs früherer Fassungen gelten weiter; Unbekanntes, Doppeltes und Unlesbares fällt weg', async () => {
    const start = async (gespeichert: string | null) => {
      localStorage.clear();
      if (gespeichert !== null) localStorage.setItem('arch-tools:rahmen', gespeichert);
      vi.resetModules();
      const { tabs, aktiv } = (await import('./store')).useRahmen.getState();
      return { tabs, aktiv };
    };
    expect(await start('{"tabs":["ordner","kosten"],"aktiv":"kosten"}')).toEqual({ tabs: ['ordner', 'kosten'], aktiv: 'kosten' });
    expect(await start('{"tabs":["ordner","ordner","gibtsnicht",5],"aktiv":"gibtsnicht"}')).toEqual({ tabs: ['ordner'], aktiv: 'ordner' });
    for (const x of [null, 'kein JSON', 'null', '[]']) expect(await start(x)).toEqual({ tabs: [], aktiv: null });
  });
});
