// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attrappe, BASIS, installieren, legeAn, lies } from '@core/__fixtures__/konfigAttrappe';

const DATEI = `${BASIS}/benutzer.json`;
const ALT = 'baurecht:benutzer';

beforeEach(() => {
  installieren();
  localStorage.clear();
  vi.resetModules();
});
const starten = async () => {
  const b = await import('./benutzer');
  const { useBaurecht } = await import('./store');
  useBaurecht.setState({ project: { meta: { bearbeiter: 'TP' } } as never });
  return b;
};

describe('Name der Bearbeitung', () => {
  it('der bisher in LEXIO gemerkte Name wird gemeinsam übernommen; der alte Eintrag bleibt stehen', async () => {
    localStorage.setItem(ALT, 'Erika Muster');
    const b = await starten();
    // schon vor der Übernahme gilt er
    expect(b.benutzer()).toBe('Erika Muster');
    await b.benutzerBereitstellen();
    expect(lies(DATEI)).toMatchObject({ name: 'Erika Muster' });
    expect(b.benutzer()).toBe('Erika Muster');
    expect(localStorage.getItem(ALT)).toBe('Erika Muster');
  });

  it('gemeinsam steht ein anderer Name: er wird nicht überschrieben, LEXIO behält bis zur Entscheidung den bisherigen', async () => {
    localStorage.setItem(ALT, 'Erika Muster');
    legeAn(DATEI, { name: 'Max Beispiel', kuerzel: 'MB' });
    const b = await starten();
    await b.benutzerBereitstellen();
    expect(lies(DATEI)).toMatchObject({ name: 'Max Beispiel' });
    expect(b.benutzer()).toBe('Erika Muster');
    const { lokaleUebernahmeEntscheiden } = await import('@core/einstellungen/lokaleUebernahme');
    await lokaleUebernahmeEntscheiden('baurecht-benutzer', 'gemeinsam');
    expect(b.benutzer()).toBe('Max Beispiel');
  });

  it('ohne Eintrag gilt das Kürzel bzw. die Bearbeitung aus den Stammdaten', async () => {
    const b = await starten();
    await b.benutzerBereitstellen();
    expect(b.benutzer()).toBe('TP');
    const { benutzerAendern } = await import('@core/platform/konfig');
    await benutzerAendern({ kuerzel: 'MB' });
    expect(b.benutzer()).toBe('MB');
  });

  it('ein im Dialog eingetragener Name wird gemeinsam gemerkt, wenn dort keiner steht – sonst gilt er nur für diese Sitzung', async () => {
    const b = await starten();
    await b.benutzerBereitstellen();
    await b.benutzerMerken(' Erika Muster ');
    expect(lies(DATEI)).toMatchObject({ name: 'Erika Muster' });
    await b.benutzerMerken('Max Beispiel');
    expect(b.benutzer()).toBe('Max Beispiel');
    expect(lies(DATEI)).toMatchObject({ name: 'Erika Muster' });
    // danach in den Einstellungen geändert: das gilt
    const { benutzerAendern } = await import('@core/platform/konfig');
    await benutzerAendern({ name: 'Kim Neu' });
    expect(b.benutzer()).toBe('Kim Neu');
  });

  it('Einstellungen nicht erreichbar: der eingetragene Name gilt trotzdem, nichts wirft', async () => {
    const b = await starten();
    attrappe.dateien.set(DATEI, '%%%');
    await b.benutzerBereitstellen();
    await b.benutzerMerken('Erika Muster');
    expect(b.benutzer()).toBe('Erika Muster');
  });
});
