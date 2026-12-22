import { describe, expect, it } from 'vitest';
import type { Kosten, KostenPosition, Project } from '@core/model';
import type { Katalog } from './katalog';
import { katalogAusProjekt, katalogCsv, katalogJson, leseKatalog, textAusBytes, uebernahmeAus } from './katalog';
import { berechne, kennwertHerkunft } from './kosten';
import { addPositionen, setKosten } from './store';
import { projekt } from './testdaten';

const katalog = (o: Partial<Katalog> = {}): Katalog => ({
  name: 'B',
  stand: '2026',
  index: 130,
  eintraege: [
    { kg: '400', bezeichnung: 'Technik', bezug: 'bgf', von: 500, mittel: 600, bis: 700 },
    { kg: '540', bezeichnung: 'Carport', bezug: 'pauschal', mittel: 30000 },
    { kg: '700', bezeichnung: 'Nebenkosten', bezug: 'prozent', basis: ['300', '400'], mittel: 20 },
  ],
  ...o,
});
const alt: KostenPosition = { id: 'a', kg: '300', bezeichnung: 'Bauwerk', bezug: 'bgf', mittel: 1000, quelle: 'A, 2015' };
const uebernehmen = (p: Project, k: Katalog) => {
  const u = uebernahmeAus(p.kosten, k, k.eintraege);
  return { p: setKosten(addPositionen(p, u.positionen), u.patch), meldungen: u.meldungen };
};
const mitKosten = (k: Partial<Kosten>): Project => ({ ...projekt(), kosten: { positionen: [alt], ...k } });
const kosten = (p: Project, kg: string) => berechne(p).positionen.find((x) => x.pos.kg === kg)!.kosten[1];

describe('Katalog mit anderem Baupreisindex', () => {
  it('neue Kennwerte werden auf den Index des Projekts umgerechnet, vorhandene behalten Wert und Kosten', () => {
    const vorher = mitKosten({ katalog: { name: 'A', quelle: 'Büro', stand: '2015' }, indexBasis: 100, indexAktuell: 130 });
    const { p, meldungen } = uebernehmen(vorher, katalog());
    expect(meldungen.join(' ')).toContain('Baupreisindex 130, die Kennwerte des Projekts auf 100');
    // B steht schon auf dem aktuellen Index: 540 m² × 600 €, nicht × 1,3
    expect(kosten(p, '400')).toBeCloseTo(540 * 600, 2);
    expect(kosten(p, '540')).toBe(30000);
    expect(p.kosten!.positionen.find((x) => x.kg === '700')!.mittel).toBe(20);
    expect(p.kosten!.positionen.find((x) => x.kg === '400')!.bemerkung).toBe('umgerechnet: Index 130 → 100');
    expect(p.kosten!.positionen.find((x) => x.kg === '540')!.bemerkung).toBeUndefined();
    expect(kosten(p, '300')).toBe(kosten(vorher, '300'));
    expect(p.kosten!.indexBasis).toBe(100);
    // die Grundlagen nennen beide Kataloge
    expect(kennwertHerkunft(p.kosten)).toBe('A (Büro), Stand 2015; B, 2026');
  });

  it('gleicher Index: Werte unverändert, keine Rückfrage', () => {
    const { p, meldungen } = uebernehmen(mitKosten({ indexBasis: 130, indexAktuell: 143 }), katalog());
    expect(meldungen).toEqual([]);
    expect(p.kosten!.positionen.find((x) => x.kg === '400')!.mittel).toBe(600);
  });

  it('nur der aktuelle Index ist eingetragen: der Katalogindex ändert die vorhandenen Kosten nicht', () => {
    const vorher = mitKosten({ indexAktuell: 143 });
    const { p } = uebernehmen(vorher, katalog());
    expect(kosten(p, '300')).toBe(kosten(vorher, '300'));
    expect(kosten(p, '400')).toBeCloseTo(540 * 600 * 1.1, 2);
  });

  it('Katalog ohne Index in ein Projekt mit Index: Hinweis; leeres Projekt übernimmt Index und Katalog', () => {
    expect(uebernehmen(mitKosten({ indexBasis: 100, indexAktuell: 130 }), katalog({ index: undefined })).meldungen.join(' ')).toContain('keinen Baupreisindex');
    const neu = uebernehmen(projekt(), katalog());
    expect(neu.meldungen).toEqual([]);
    expect(neu.p.kosten).toMatchObject({ indexBasis: 130, katalog: { name: 'B', stand: '2026' } });
  });
});

describe('Katalog mit bzw. ohne Umsatzsteuer', () => {
  it('Bruttokennwerte aus einem Projekt bleiben im nächsten brutto (auch über CSV und JSON)', () => {
    const quelle: Kosten = { kennwerteBrutto: true, positionen: [{ ...alt, mittel: 1190 }] };
    const k = katalogAusProjekt('Haus', quelle, (d) => d);
    expect(k).toMatchObject({ brutto: true, mwst: 19 });
    for (const gelesen of [k, leseKatalog(katalogCsv(k), 'k.csv'), leseKatalog(katalogJson(k), 'k.json')]) {
      const { p, meldungen } = uebernehmen(projekt(), gelesen);
      expect(meldungen).toEqual([]);
      expect(p.kosten!.kennwerteBrutto).toBe(true);
      expect(berechne(p).gesamtNetto[1]).toBeCloseTo(540 * 1000, 2);
    }
  });

  it('in ein Netto-Projekt mit Kennwerten: umgerechnet und gemeldet, auch Pauschalen; umgekehrt ebenso', () => {
    const { p, meldungen } = uebernehmen(mitKosten({}), katalog({ index: undefined, brutto: true, mwst: 19 }));
    expect(meldungen.join(' ')).toContain('brutto 19 %, die des Projekts netto');
    expect(kosten(p, '400')).toBeCloseTo((540 * 600) / 1.19, 1);
    expect(kosten(p, '540')).toBeCloseTo(30000 / 1.19, 2);
    expect(kosten(p, '300')).toBe(540000);
    const um = uebernehmen(mitKosten({ kennwerteBrutto: true }), katalog({ index: undefined, brutto: false }));
    expect(kosten(um.p, '400')).toBeCloseTo(540 * 600, 1);
  });

  it('CSV-Kopf „# Umsatzsteuer“; ohne Angabe unbekannt', () => {
    const lesen = (z: string) => leseKatalog(`# Umsatzsteuer: ${z}\nKG;Bezeichnung;Bezug;Grundlage;von;Mittel;bis\n300;B;BGF;;;1000;`, 'k.csv');
    expect(lesen('brutto 7,5 %')).toMatchObject({ brutto: true, mwst: 7.5 });
    expect(lesen('enthalten').brutto).toBe(true);
    expect(lesen('nicht enthalten').brutto).toBe(false);
    expect(lesen('19 %').brutto).toBeUndefined();
    expect(uebernehmen(mitKosten({ kennwerteBrutto: true }), katalog({ index: undefined })).meldungen.join(' ')).toContain('nennt nicht, ob');
  });
});

describe('Katalogdatei lesen und schreiben', () => {
  const csv = 'KG;Bezeichnung;Bezug;Grundlage;von;Mittel;bis\r\n330;Außenwände;m² AWF;;;420;';
  it('CSV aus Excel in Windows-Codierung, UTF-8 und UTF-16', () => {
    // Windows-1252: Zeichen bis 255 stehen hier mit ihrem Codepunkt
    const windows = Uint8Array.from(csv, (c) => c.charCodeAt(0));
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...csv].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
    for (const bytes of [windows, new TextEncoder().encode(csv), new TextEncoder().encode(`\ufeff${csv}`), utf16])
      expect(leseKatalog(textAusBytes(bytes), 'k.csv').eintraege).toEqual([{ kg: '330', bezeichnung: 'Außenwände', bezug: 'awf', mittel: 420 }]);
  });

  it('Kopfzeilen mit Anführungszeichen, Semikolon und Komma überstehen das Schreiben und Lesen', () => {
    const k = katalog({ name: 'Büro 24" Bau', quelle: 'Projekte; "Mitte"', index: 1234.5 });
    expect(leseKatalog(katalogCsv(k), 'k.csv')).toMatchObject({ name: k.name, quelle: k.quelle, stand: k.stand, index: k.index });
    // von Hand geschrieben, ohne Schutz
    expect(leseKatalog(`# Name: Büro 24" Bau\n${csv}`, 'k.csv')).toMatchObject({ name: 'Büro 24" Bau', eintraege: [{ kg: '330' }] });
    expect(leseKatalog('# Name: Büro, 2026\nKG,Bezeichnung,Bezug,Grundlage,von,Mittel,bis\n300,B,BGF,,,1000,', 'k.csv').name).toBe('Büro, 2026');
  });
});
