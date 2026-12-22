import { describe, expect, it } from 'vitest';
import { reihenfolgeWiderspricht } from './NamensschemaEinstellungen';

describe('Dateischema der Planordner und Namensschema', () => {
  const REIHE = ['code', 'art', 'datum', 'nummer'] as const;
  it('nur die gemeinsamen Teile zählen', () => {
    expect(reihenfolgeWiderspricht('{PROJEKT_KUERZEL}_{PHASE}_{Plannummer}_{Index}_{Titel}', REIHE)).toBe(false);
    expect(reihenfolgeWiderspricht('{Titel}', REIHE)).toBe(false);
    expect(reihenfolgeWiderspricht('{PHASE} {PROJEKT_KUERZEL} {Plannummer}', REIHE)).toBe(true);
  });
});
