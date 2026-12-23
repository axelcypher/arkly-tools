import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexedDbNachbau } from '@core/__fixtures__/indexedDb';
import { schluessel, zwischenspeicherZuruecksetzen, zwischenstandLesen, zwischenstandLoeschen, zwischenstandSchreiben } from './zwischenspeicher';

/** Datenbank, Store und Schlüssel früherer Versionen: nach dem Update muss ein liegen gebliebener Stand lesbar sein */

const ORDNER = 'P:\\Projekte\\P01 Musterhaus';
const PFAD = 'Gewerke/G08 Fenster/LV.aslv';
const stand = { ordner: ORDNER, pfad: PFAD, zeit: '2026-01-05T10:00:00.000Z', dateiStand: { groesse: 10, geaendert: 20 }, lv: { elemente: [] } as never };

afterEach(() => {
  vi.unstubAllGlobals();
  zwischenspeicherZuruecksetzen();
});

describe('Zwischenstände früherer Versionen', () => {
  it('ein alter Eintrag wird gefunden, neue liegen an derselben Stelle', async () => {
    const n = indexedDbNachbau();
    // so schrieb es die frühere Fassung: Datenbank „arch-tools-fabrio“, Store „zwischenstand“, Schlüssel klein geschrieben
    const store = new Map<string, unknown>([['p:\\projekte\\p01 musterhaus|gewerke/g08 fenster/lv.aslv', stand]]);
    n.steuerung.datenbanken.set('arch-tools-fabrio', new Map([['zwischenstand', store]]));
    vi.stubGlobal('indexedDB', n.indexedDB);
    zwischenspeicherZuruecksetzen();
    expect(await zwischenstandLesen(ORDNER, PFAD)).toEqual(stand);
    await zwischenstandSchreiben({ ...stand, pfad: 'Andere.aslv' });
    expect([...n.steuerung.datenbanken.get('arch-tools-fabrio')!.get('zwischenstand')!.keys()]).toContain(schluessel(ORDNER, 'Andere.aslv'));
    await zwischenstandLoeschen(ORDNER, PFAD);
    expect(await zwischenstandLesen(ORDNER, PFAD)).toBeNull();
  });
});
