// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Katalog } from './katalog';
import { leseKatalog } from './katalog';

const ALT = 'kostenermittlung:katalog';
const katalog = (name: string): Katalog => leseKatalog(`# Name: ${name}\nKG;Bezeichnung;Bezug;Grundlage;von;Mittel;bis\n300;Bauwerk;BGF;;1500;1800;2100`, 'k.csv');

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

/** Module frisch laden – wie ein Neustart der App */
const start = async () => {
  vi.resetModules();
  return { speicher: await import('./katalogSpeicher'), uebernahme: await import('@core/einstellungen/lokaleUebernahme') };
};

describe('Kennwertkatalog für das ganze Büro', () => {
  it('der früher auf dem Rechner hinterlegte Katalog zieht um; der alte Eintrag bleibt stehen', async () => {
    localStorage.setItem(ALT, JSON.stringify(katalog('Mein Katalog')));
    const { speicher } = await start();
    // schon vor dem Umzug benutzbar
    expect((await speicher.katalogLesen())?.name).toBe('Mein Katalog');
    await speicher.katalogUebernehmen();
    localStorage.setItem(ALT, 'unbrauchbar');
    expect((await speicher.katalogLesen())?.name).toBe('Mein Katalog');
    expect(localStorage.getItem(ALT)).toBe('unbrauchbar');
  });

  it('ein vorhandener Katalog des Büros wird nicht überschrieben, die Abweichung ist zu entscheiden', async () => {
    const erster = await start();
    await erster.speicher.katalogHinterlegen(katalog('Büro'));
    // anderer Rechner: noch nichts entschieden, eigener alter Katalog
    for (const k of Object.keys(localStorage)) if (/uebernahme/i.test(k)) localStorage.removeItem(k);
    localStorage.setItem(ALT, JSON.stringify(katalog('Mein Katalog')));
    const { speicher, uebernahme } = await start();
    const abweichungen = await uebernahme.lokaleUebernahmenAusfuehren();
    expect(abweichungen.map((a) => a.id)).toEqual(['kostenkatalog']);
    expect((await speicher.katalogLesen())?.name).toBe('Büro');
    // Gegenprobe: bewusst den eigenen gewählt
    await uebernahme.lokaleUebernahmeEntscheiden('kostenkatalog', 'alt');
    expect((await speicher.katalogLesen())?.name).toBe('Mein Katalog');
  });

  it('entfernt bleibt entfernt: der alte Eintrag des Rechners kommt nicht zurück', async () => {
    localStorage.setItem(ALT, JSON.stringify(katalog('Mein Katalog')));
    const erster = await start();
    await erster.speicher.katalogUebernehmen();
    await erster.speicher.katalogHinterlegen(null);
    const { speicher } = await start();
    await speicher.katalogUebernehmen();
    expect(await speicher.katalogLesen()).toBeNull();
  });
});
