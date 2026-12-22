import { describe, expect, it } from 'vitest';
import { mitProjektAblage, projektAblageAus, projektAblageVon } from './projektAblage';
import { createProject } from './model';
import { parseProjectData, serializeProject } from './serialize';

describe('abweichende Ablage je Projekt (.oap)', () => {
  it('nimmt nur Brauchbares', () => {
    expect(projektAblageAus({ antragsordner: 'Bauamt', zielpfad: 5, namensvorlage: ' ', ziel: 'woanders', fremd: 1 })).toEqual({ antragsordner: 'Bauamt' });
    expect(projektAblageAus('kaputt')).toEqual({});
    expect(projektAblageVon({})).toBeNull();
    expect(projektAblageVon(null)).toBeNull();
    expect(projektAblageVon({ ablage: { ziel: 'nirgends' } })).toBeNull();
  });

  it('setzt und entfernt den Abschnitt, alles andere bleibt', () => {
    const roh = { name: 'Haus', formulare: { aktiveFassung: 'BAUA' }, ablage: { antragsordner: 'Alt', spaeter: true } };
    expect(mitProjektAblage(roh, { ziel: 'pfad', zielpfad: 'Bauamt/{Antrag}' })).toEqual({ name: 'Haus', formulare: { aktiveFassung: 'BAUA' }, ablage: { spaeter: true, ziel: 'pfad', zielpfad: 'Bauamt/{Antrag}' } });
    expect(mitProjektAblage({ name: 'Haus', ablage: { antragsordner: 'Alt' } }, null)).toEqual({ name: 'Haus' });
  });

  it('übersteht Lesen und Schreiben durch eine App, die den Abschnitt nicht kennt', () => {
    const roh = mitProjektAblage(JSON.parse(serializeProject(createProject('Haus'))) as Record<string, unknown>, { antragsordner: 'Bauamt' });
    const gelesen = parseProjectData(roh);
    expect(projektAblageVon(gelesen)).toEqual({ antragsordner: 'Bauamt' });
    expect(projektAblageVon(JSON.parse(serializeProject(gelesen)) as Record<string, unknown>)).toEqual({ antragsordner: 'Bauamt' });
  });
});
