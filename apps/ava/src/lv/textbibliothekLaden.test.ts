import { describe, expect, it, vi } from 'vitest';

const konfig = vi.hoisted(() => ({ wert: null as unknown }));

vi.mock('@core/platform/konfig', () => ({
  konfigLesen: vi.fn(async () => [
    { kurztext: 'Alt ohne Art', langtext: [] },
    { kurztext: 'Unbekannte Art', art: 'quatsch' },
    { kurztext: 'Vorbemerkung', art: 'vorbemerkung' },
    { kurztext: 'Hinweis', art: 'hinweis' },
    { art: 'hinweis' },
  ]),
  konfigAendern: vi.fn(async (_bereich: string, f: (roh: unknown) => unknown) => (konfig.wert = f(konfig.wert))),
}));

describe('vorlagenLaden (gemeinsamer Ordner)', () => {
  it('fehlende oder unbekannte Art wird zur Position, Einträge ohne Kurztext entfallen', async () => {
    const { vorlagenLaden, vorlagenArt } = await import('./textbibliothek');
    const liste = await vorlagenLaden();
    expect(liste.map((v) => [v.kurztext, vorlagenArt(v)])).toEqual([
      ['Alt ohne Art', 'position'],
      ['Unbekannte Art', 'position'],
      ['Vorbemerkung', 'vorbemerkung'],
      ['Hinweis', 'hinweis'],
    ]);
  });
});

describe('vorlagenAendern (gemeinsamer Ordner)', () => {
  it('ein unbekannter Aufbau der Datei wird nicht mit einer leeren Liste überschrieben', async () => {
    const { vorlagenAendern } = await import('./textbibliothek');
    const neuer = { version: 2, texte: [{ kurztext: 'Aus einer neueren Version' }] };
    konfig.wert = neuer;
    await expect(vorlagenAendern((v) => v)).rejects.toThrow('unbekannten Aufbau');
    expect(konfig.wert).toBe(neuer);
  });

  it('fehlerhafte Einträge stören weder die Änderung noch gehen sie verloren; ohne Kennung bleibt ein Eintrag bearbeitbar', async () => {
    const { vorlagenAendern, vorlagenLaden, vorlageAendern } = await import('./textbibliothek');
    konfig.wert = [null, { art: 'hinweis' }, { kurztext: 'Ohne Kennung', eigenes: 1 }];
    const liste = await vorlagenAendern((alt) => vorlageAendern(alt, 't-ohne-2', { gruppe: 'Rohbau' }));
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({ kurztext: 'Ohne Kennung', gruppe: 'Rohbau', langtext: [], eigenes: 1 });
    expect(konfig.wert).toEqual([liste[0], null, { art: 'hinweis' }]);
    // dieselbe Kennung beim Lesen wie beim Ändern
    expect((await vorlagenLaden())[0].id).toBe('t-ohne-0');
  });
});
