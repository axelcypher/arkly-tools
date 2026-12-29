import { describe, expect, it } from 'vitest';
import type { Abschnitt, Lv, LvElement, Position } from '../lv/modell';
import { entferneElement, leeresLv } from '../lv/modell';
import { mitOzNachfuehren } from '../lv/ozAutomatik';
import type { Aufmass } from './aufmass';
import { mengenUebernehmen, zeilenOhnePosition } from './aufmass';
import { aufmassAendernZurDatei, aufmassFuerSpeichern, aufmassMitfuehren, aufmassZurDatei, gleicheOz, mitVermerk } from './aufmassMitfuehren';

const pos = (id: string, oz: string, extra: Partial<Position> = {}): Position => ({
  id,
  art: 'position',
  oz,
  kurztext: id,
  langtext: [],
  einheit: 'm²',
  menge: null,
  positionsart: 'normal',
  preise: {},
  ...extra,
});
const lvMit = (kinder: LvElement[]): Lv => ({ ...leeresLv(), elemente: [{ id: 'A', art: 'abschnitt', oz: '01', kurztext: 'A', langtext: [], kinder } satisfies Abschnitt] });
const kinder = (lv: Lv) => (lv.elemente[0] as Abschnitt).kinder as Position[];
const aufmass = (...z: [string, string][]): Aufmass => ({ gewerk: 'G1', lv: 'x.oalv', staende: [], zeilen: z.map(([oz, ansatz], i) => ({ id: `z${i}`, oz, stand: 0, ansatz })) });
const ozs = (a: Aufmass) => a.zeilen.map((z) => z.oz);

const lv = lvMit([pos('estrich', '0010'), pos('fliesen', '0020'), pos('sockel', '0030')]);
const a = aufmass(['01.0010', '100'], ['01.0020', '20']);

describe('aufmassMitfuehren', () => {
  it('Position oben eingefügt: Die ermittelten Mengen bleiben bei ihren Positionen', () => {
    const neu = mitOzNachfuehren(lv, lvMit([pos('neu', '0040'), ...kinder(lv)]), true);
    const r = aufmassMitfuehren(a, lv, neu).aufmass;
    expect(kinder(mengenUebernehmen(neu, r).lv).map((p) => [p.oz, p.id, p.menge])).toEqual([
      ['0010', 'neu', null],
      ['0020', 'estrich', 100],
      ['0030', 'fliesen', 20],
      ['0040', 'sockel', null],
    ]);
  });
  it('Positionen getauscht: Die Zeilen tauschen mit', () => {
    const [e, f, s] = kinder(lv);
    expect(ozs(aufmassMitfuehren(a, lv, mitOzNachfuehren(lv, lvMit([f, e, s]), true)).aufmass)).toEqual(['01.0020', '01.0010']);
  });
  it('Position entfernt: Ihre Zeilen fallen nicht der nachrückenden zu und kommen mit Rückgängig zurück', () => {
    const neu = mitOzNachfuehren(lv, { ...lv, elemente: entferneElement(lv.elemente, 'estrich') }, true);
    const r = aufmassMitfuehren(a, lv, neu);
    expect(ozs(r.aufmass)).toEqual(['01.0010 (ohne Position)', '01.0010']);
    expect(zeilenOhnePosition(neu, r.aufmass).map((z) => z.id)).toEqual(['z0']);
    // Rückgängig nach dem Speichern: vom neuen Stand zurück auf den alten
    expect(ozs(aufmassMitfuehren(r.aufmass, neu, lv, r.geloest).aufmass)).toEqual(['01.0010', '01.0020']);
    // ohne diese Kenntnis bleibt sie ohne Position
    expect(ozs(aufmassMitfuehren(r.aufmass, neu, lv).aufmass)).toEqual(['01.0010 (ohne Position)', '01.0020']);
  });
  it('Zeile, die schon ohne Position war, bekommt durch die Nummerierung keine', () => {
    const mitFremder = aufmass(['01.0040', '7']);
    const neu = mitOzNachfuehren(lv, lvMit([pos('neu', '0040'), ...kinder(lv)]), true);
    expect(ozs(aufmassMitfuehren(mitFremder, lv, neu).aufmass)).toEqual(['01.0040 (ohne Position)']);
  });
  it('doppelte OZ: Die Zeile bleibt bei der Position, die sie behält', () => {
    const doppelt = lvMit([pos('a', '0010'), pos('b', '0010')]);
    expect(ozs(aufmassMitfuehren(aufmass(['01.0010', '1']), doppelt, lvMit([pos('a', '0020'), pos('b', '0010')])).aufmass)).toEqual(['01.0010']);
    expect(ozs(aufmassMitfuehren(aufmass(['01.0010', '1']), doppelt, lvMit([pos('a', '0020'), pos('b', '0030')])).aufmass)).toEqual(['01.0020']);
  });
  it('andere Ids, gleiche Kennung in der LV-Datei (wiederhergestellter Zwischenstand): dieselbe Position', () => {
    const datei = lvMit([pos('e1', '0010', { xmlId: 5 }), pos('e2', '0020', { xmlId: 6 })]);
    const alt = lvMit([pos('f1', '0020', { xmlId: 5 }), pos('f2', '0010', { xmlId: 6 })]);
    expect(ozs(aufmassMitfuehren(a, datei, alt).aufmass)).toEqual(['01.0020', '01.0010']);
  });
  it('gleiche OZ: unverändert, auch bei anderem Inhalt oder anderer Schreibweise', () => {
    const [e, f, s] = kinder(lv);
    const andere = lvMit([{ ...e, oz: '10', menge: 5 }, f, s]);
    expect(gleicheOz(lv, andere)).toBe(true);
    expect(aufmassMitfuehren(a, lv, andere).aufmass).toBe(a);
    expect(gleicheOz(lv, lvMit([e, f]))).toBe(false);
    expect(gleicheOz(lv, lvMit([e, f, s, pos('n', '0040')]))).toBe(false);
  });
});

describe('Vermerk', () => {
  const neu = mitOzNachfuehren(lv, lvMit([pos('neu', '0040'), ...kinder(lv)]), true);
  it('Wer die LV-Datei von vorher hat, liest die alten OZ; inzwischen geänderte und neue Zeilen bleiben', () => {
    const v = mitVermerk(a, { ...a, zeilen: a.zeilen.map((z, i) => ({ ...z, oz: `01.00${i + 2}0` })) }, 'k1');
    expect(aufmassZurDatei(v, 'k1')).toEqual(a);
    expect(aufmassZurDatei(v, 'k2')).toBe(v);
    const weiter = { ...v, zeilen: [v.zeilen[0], { ...v.zeilen[1], oz: '01.0090' }, { id: 'n', oz: '01.0020', stand: 0, ansatz: '1' }] };
    expect(ozs(aufmassZurDatei(weiter, 'k1'))).toEqual(['01.0010', '01.0090', '01.0020']);
  });
  it('zweiter Versuch nach gescheitertem Speichern geht wieder von den alten OZ aus', () => {
    const eins = aufmassFuerSpeichern(a, lv, neu, undefined, 'alt', 'neu').aufmass;
    expect(ozs(eins)).toEqual(['01.0020', '01.0030']);
    expect(aufmassFuerSpeichern(eins, lv, neu, undefined, 'alt', 'neu2').aufmass).toEqual(eins);
    // stattdessen ohne neue OZ gespeichert: Die alten gelten, der Vermerk ist weg
    expect(aufmassFuerSpeichern(eins, lv, lv, undefined, 'alt', 'neu3').aufmass).toEqual(a);
  });
  it('Zeile ändern, während der Vermerk noch gilt: Mit der alten Datei stimmt alles, mit der neuen ist nichts falsch zugeordnet', () => {
    const eins = aufmassFuerSpeichern(a, lv, neu, undefined, 'alt', 'neu').aufmass;
    const zeile = { id: 'n', oz: '01.0020', stand: 0, ansatz: '7' };
    const v = aufmassAendernZurDatei(eins, 'alt', (x) => ({ ...x, zeilen: [...x.zeilen, zeile] }));
    expect(aufmassZurDatei(v, 'alt')).toEqual({ ...a, zeilen: [...a.zeilen, zeile] });
    expect(ozs(aufmassZurDatei(v, 'neu'))).toEqual(['01.0020', '01.0030', '01.0020 (ohne Position)']);
    // umgehängt und gelöscht
    const u = aufmassAendernZurDatei(eins, 'alt', (x) => ({ ...x, zeilen: [{ ...x.zeilen[1], oz: '01.0010' }] }));
    expect(ozs(aufmassZurDatei(u, 'alt'))).toEqual(['01.0010']);
    expect(ozs(u)).toEqual(['01.0010 (ohne Position)']);
    // ohne passenden Vermerk gilt die Änderung direkt
    expect(aufmassAendernZurDatei(eins, 'neu', (x) => x)).toBe(eins);
  });
  it('Vermerk zu genau dem Inhalt, der geschrieben wird, entfällt; ein anderer stört nicht', () => {
    const eins = aufmassFuerSpeichern(a, lv, neu, undefined, 'alt', 'neu').aufmass;
    expect(aufmassFuerSpeichern(eins, neu, neu, undefined, 'neu', 'alt').aufmass).toEqual({ ...eins, ozVermerk: undefined });
    expect(aufmassFuerSpeichern(eins, neu, neu, undefined, 'neu', 'neu2').aufmass).toBe(eins);
  });
});
