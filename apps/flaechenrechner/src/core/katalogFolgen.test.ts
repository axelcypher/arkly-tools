// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { BASIS, installieren, legeAn } from '@core/__fixtures__/konfigAttrappe';
import { konfigGeaendertMelden } from '@core/platform/konfig';
import { katalogLaden, useKatalog, VORGABE_KATALOG } from './katalog';

describe('Raumkatalog folgt den Einstellungen', () => {
  it('in den Einstellungen geändert: der neue Katalog gilt ohne Neustart', async () => {
    installieren();
    await katalogLaden();
    expect(useKatalog.getState().katalog).toBe(VORGABE_KATALOG);
    legeAn(`${BASIS}/raumkatalog.json`, [{ name: 'Bibliothek', nutzung: 'NUF5', wofl: 'keine' }]);
    konfigGeaendertMelden(['raumkatalog']);
    await vi.waitFor(() => expect(useKatalog.getState().katalog.map((k) => k.name)).toEqual(['Bibliothek']));
    expect(useKatalog.getState().eigen).toBe(true);
  });
});
