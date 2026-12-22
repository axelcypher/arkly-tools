// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BASIS, installieren, legeAn, lies } from '../__fixtures__/konfigAttrappe';

const AVA = { deckblatt: { buero: 'Musterbüro\nMusterplatz 2\n12345 Musterstadt', briefbogen: 'Z:\\Briefbogen.pdf', fusszeile: '' }, lvDruck: { logo: 'Z:\\logo.png', fusszeile: 'LV-Fuß' } };
const laden = async () => {
  vi.resetModules();
  return import('./bueroprofil');
};

beforeEach(() => {
  localStorage.clear();
  installieren();
});
afterEach(() => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('Büroprofil aus den Angaben von FABRIO', () => {
  it('erste Zeile ist der Name, der Rest die Anschrift; Leeres fehlt', async () => {
    const { altesBueroAus } = await laden();
    expect(altesBueroAus(AVA)).toEqual({ buero: 'Musterbüro', anschrift: 'Musterplatz 2\n12345 Musterstadt', briefbogen: 'Z:\\Briefbogen.pdf', logo: 'Z:\\logo.png', fusszeile: 'LV-Fuß' });
    expect(altesBueroAus(null)).toEqual({});
    expect(altesBueroAus({ deckblatt: { buero: 5 } })).toEqual({});
  });

  it('füllt das Profil, ava.json bleibt unverändert', async () => {
    legeAn(`${BASIS}/ava.json`, AVA);
    legeAn(`${BASIS}/allgemein.json`, { projekte: ['Z:\\Projekte'], buero: 'Musterbüro' });
    const { bueroProfilUebernehmen } = await laden();
    expect(await bueroProfilUebernehmen()).toEqual([]);
    expect(lies(`${BASIS}/allgemein.json`)).toMatchObject({
      projekte: ['Z:\\Projekte'],
      buero: 'Musterbüro',
      bueroProfil: { anschrift: 'Musterplatz 2\n12345 Musterstadt', logo: 'Z:\\logo.png', briefbogen: 'Z:\\Briefbogen.pdf', fusszeile: 'LV-Fuß' },
    });
    expect(lies(`${BASIS}/ava.json`)).toEqual(AVA);
  });

  it('ein anderer gemeinsamer Name wird nicht ersetzt, sondern zur Entscheidung gestellt', async () => {
    legeAn(`${BASIS}/ava.json`, AVA);
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Beispiel Architekten' });
    const { bueroProfilUebernehmen } = await laden();
    expect(await bueroProfilUebernehmen()).toEqual([{ id: 'buero.buero', titel: 'Name des Büros', herkunft: 'in FABRIO', alt: 'Musterbüro', gemeinsam: 'Beispiel Architekten' }]);
    expect(lies(`${BASIS}/allgemein.json`)).toMatchObject({ buero: 'Beispiel Architekten' });
  });
});
