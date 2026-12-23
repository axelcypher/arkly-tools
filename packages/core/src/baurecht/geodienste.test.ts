import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Holen } from '../recht/netz';
import { alsFakt, dienstAbfragen, faktenZurLage, flurstueckAus, geoZusammenfuehren, gfiAus, pruefpunkte } from './geodienste';
import { angabeVonHand } from './angaben';
import type { FaktDef, FaktWert, GeodienstDef } from './typen';

const fixture = (n: string) => readFileSync(new URL(`./__fixtures__/${n}`, import.meta.url), 'utf8');
const def: FaktDef = { titel: 'Vogelschutzgebiet', gruppe: 'schutz', typ: 'janein' };
const dienst: GeodienstDef = { art: 'wms', url: 'https://www.wms.nrw.de/umwelt/linfos', ebene: 'Vogelschutzgebiete', vollstaendig: true, quelle: 'LINFOS NRW' };

describe('Geodienste', () => {
  it('Flurstück aus ALKIS: Gemeindeschlüssel, Gemarkung, Flur, Nummer, Fläche, Umring', () => {
    const f = flurstueckAus(fixture('alkis-flurstueck.xml'))!;
    expect(f).toMatchObject({ ags: '05111000', gemeinde: 'Düsseldorf', gemarkung: 'Altstadt', flur: '1', flurstueck: '2', flaeche: 256577 });
    expect(f.umring.length).toBeGreaterThanOrEqual(6);
  });

  it('GetFeatureInfo: Treffer und leere Antwort', () => {
    expect(gfiAus(fixture('linfos-treffer.xml'))).toEqual({ treffer: true });
    expect(gfiAus(fixture('linfos-treffer.xml'), 'localid')).toEqual({ treffer: true, wert: 'DE-4415-401' });
    expect(gfiAus(fixture('linfos-leer.xml'))).toEqual({ treffer: false });
    expect(() => gfiAus('<ServiceExceptionReport><ServiceException>kaputt</ServiceException></ServiceExceptionReport>')).toThrow(/kaputt/);
  });

  it('Prüfpunkte: Mitte, Ecken und der um den Puffer erweiterte Umring', () => {
    const u = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 30 },
      { x: 0, y: 30 },
    ];
    const p = pruefpunkte(u, { x: 10, y: 15 }, 25);
    expect(p[0]).toEqual({ x: 10, y: 15 });
    expect(p.length).toBeGreaterThan(10);
    // alle äußeren Punkte liegen mindestens 25 m vor dem Umring
    const weit = p.filter((q) => q.x < -10 || q.x > 30 || q.y < -10 || q.y > 40);
    expect(weit.length).toBeGreaterThan(4);
  });

  it('ein Treffer genügt und ist sicher; kein Treffer bleibt Hinweis', async () => {
    let n = 0;
    const treffer: Holen = async (url) => {
      n++;
      return { status: 200, url, daten: new TextEncoder().encode(n === 3 ? fixture('linfos-treffer.xml') : fixture('linfos-leer.xml')) };
    };
    const e = await dienstAbfragen(treffer, dienst, null, { x: 0, y: 0 });
    expect(e.treffer).toBe(true);
    expect(alsFakt(def, dienst, e, { genau: true, heute: '2026-11-12' })).toMatchObject({ wert: true, sicherheit: 'sicher' });
    const leer: Holen = async (url) => ({ status: 200, url, daten: new TextEncoder().encode(fixture('linfos-leer.xml')) });
    const f = alsFakt(def, dienst, await dienstAbfragen(leer, dienst, null, { x: 0, y: 0 }), { genau: true, heute: '2026-11-12' })!;
    expect(f).toMatchObject({ wert: false, sicherheit: 'hinweis' });
    expect(f.grund).toMatch(/Amtsblatt/);
  });

  it('Fehler des Dienstes: kein Ergebnis (ein früherer Treffer bleibt), nie „kein Treffer“', async () => {
    const kaputt: Holen = async (url) => ({ status: 503, url, daten: new Uint8Array() });
    const e = await dienstAbfragen(async (u, o) => kaputt(u, o), dienst, null, { x: 0, y: 0 });
    expect(e).toMatchObject({ treffer: false, vollstaendigAbgefragt: false });
    expect(alsFakt(def, dienst, e, { genau: true, heute: '2026-11-12' })).toBeNull();
    const alt: FaktWert = { wert: true, herkunft: 'geodienst', sicherheit: 'sicher', quelle: 'LINFOS' };
    expect(geoZusammenfuehren({ 'schutz.lsg': alt }, {})['schutz.lsg']).toEqual(alt);
  }, 20000);

  it('eine Wartungsseite ist kein „kein Treffer“', () => {
    expect(() => gfiAus('<html><body>Wartungsarbeiten</body></html>')).toThrow(/nicht im erwarteten Format/);
    expect(() => gfiAus('')).toThrow(/nicht im erwarteten Format/);
    expect(gfiAus(fixture('linfos-leer.xml')).treffer).toBe(false);
  });

  it('Prüfpunkte decken auch das Innere eines großen Flurstücks ab', () => {
    const u = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 150 },
      { x: 0, y: 150 },
    ];
    const p = pruefpunkte(u, { x: 100, y: 75 }, 25);
    const innen = p.filter((q) => q.x > 10 && q.x < 190 && q.y > 10 && q.y < 140 && !(q.x === 100 && q.y === 75));
    expect(innen.length).toBeGreaterThanOrEqual(9);
    expect(p.length).toBeLessThanOrEqual(96);
  });
});

describe('Ergebnisse der Geodienste zusammenführen', () => {
  const kein: FaktWert = { wert: false, herkunft: 'geodienst', quelle: 'LINFOS', stand: '2026-11-01', sicherheit: 'hinweis', grund: 'Kein Treffer', lage: '1,1' };
  const treffer: FaktWert = { wert: true, herkunft: 'geodienst', quelle: 'LINFOS', stand: '2026-11-12', sicherheit: 'sicher', lage: '1,1' };
  const bestaetigt = (f: FaktWert): FaktWert => ({ ...f, bestaetigt: { von: 'TP', am: '2026-11-02', grund: 'Auskunft UNB vom 02.11.', lage: '1,1' } });

  it('ein Treffer geht einem bestätigten „kein Treffer“ vor', () => {
    const r = geoZusammenfuehren({ 'schutz.lsg': bestaetigt(kein) }, { 'schutz.lsg': treffer });
    expect(r['schutz.lsg']).toEqual(treffer);
  });

  it('die Bestätigung bleibt, wenn an derselben Lage wieder kein Treffer kommt – nicht an einer anderen', () => {
    expect(geoZusammenfuehren({ 'schutz.lsg': bestaetigt(kein) }, { 'schutz.lsg': { ...kein, stand: '2026-11-12' } })['schutz.lsg'].bestaetigt?.von).toBe('TP');
    expect(geoZusammenfuehren({ 'schutz.lsg': bestaetigt(kein) }, { 'schutz.lsg': { ...kein, lage: '9,9' } })['schutz.lsg'].bestaetigt).toBeUndefined();
  });

  it('ein Treffer gegen „nein“ von Hand wird als Widerspruch vermerkt, „kein Treffer“ gegen „ja“ von Hand nicht', () => {
    const vonHand = (wert: boolean): FaktWert => ({ wert, herkunft: 'manuell', sicherheit: 'sicher', quelle: 'von Hand (TP)' });
    const r = geoZusammenfuehren({ 'schutz.lsg': vonHand(false) }, { 'schutz.lsg': treffer });
    expect(r['schutz.lsg'].wert).toBe(false);
    expect(r['schutz.lsg'].herkunft).toBe('manuell');
    expect(r['schutz.lsg'].widerspruch).toMatch(/LINFOS meldet „ja“/);
    expect(geoZusammenfuehren({ 'schutz.lsg': vonHand(true) }, { 'schutz.lsg': kein })['schutz.lsg'].widerspruch).toBeUndefined();
    // stimmt der Dienst später zu, verschwindet der Widerspruch
    expect(geoZusammenfuehren(r, { 'schutz.lsg': { ...treffer, wert: false, sicherheit: 'sicher' } })['schutz.lsg'].widerspruch).toBeUndefined();
  });

  it('Ergebnisse und Bestätigungen verfallen, wenn sich die Lage ändert', () => {
    const f = faktenZurLage({ a: bestaetigt(kein), b: treffer, c: { wert: false, herkunft: 'manuell', sicherheit: 'sicher' } }, '5,5');
    expect(f.a.bestaetigt).toBeUndefined();
    expect(f.a.sicherheit).toBe('hinweis');
    expect(f.b).toMatchObject({ wert: true, sicherheit: 'hinweis' });
    expect(f.b.grund).toMatch(/Koordinaten/);
    expect(f.c.sicherheit).toBe('sicher');
    expect(faktenZurLage({ a: bestaetigt(kein) }, '1,1').a.bestaetigt?.von).toBe('TP');
  });
});

describe('Geodienste: Fälle aus dem Code-Review', () => {
  const abstand = (q: { x: number; y: number }, u: { x: number; y: number }[]) =>
    Math.min(
      ...u.map((a, i) => {
        const b = u[(i + 1) % u.length];
        const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        const t = Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l2));
        return Math.hypot(q.x - a.x - t * (b.x - a.x), q.y - a.y - t * (b.y - a.y));
      }),
    );
  const rechteck = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 20 },
    { x: 0, y: 20 },
  ];

  it('Treffer auch bei Ebenennamen mit Bindestrich, Punkt oder Umlaut und bei Attributen am Element', () => {
    const gml = (n: string, a = '') => `<msGMLOutput xmlns:gml="http://www.opengis.net/gml"><${n}_layer><gml:name>x</gml:name><${n}_feature${a}><localid>A</localid></${n}_feature></${n}_layer></msGMLOutput>`;
    for (const n of ['FFH-Gebiete', 'Überschwemmungsgebiete', 'N.S.G', 'LSG']) expect(gfiAus(gml(n)), n).toEqual({ treffer: true });
    expect(gfiAus(gml('LSG', ' fid="1"'), 'localid')).toEqual({ treffer: true, wert: 'A' });
    // die Ebene allein, ohne Gebiet, ist kein Treffer
    expect(gfiAus('<msGMLOutput><FFH-Gebiete_layer><gml:name>FFH</gml:name></FFH-Gebiete_layer></msGMLOutput>')).toEqual({ treffer: false });
    expect(gfiAus('<wfs:FeatureCollection numberMatched="1"><gml:featureMember gml:id="1"><x>1</x></gml:featureMember></wfs:FeatureCollection>').treffer).toBe(true);
    expect(gfiAus('<wfs:FeatureCollection><gml:featureMembers><x>1</x></gml:featureMembers></wfs:FeatureCollection>').treffer).toBe(true);
    expect(gfiAus('<wfs:FeatureCollection><wfs:member>\n<x>1</x></wfs:member></wfs:FeatureCollection>').treffer).toBe(true);
    expect(gfiAus('<wfs:FeatureCollection><gml:featureMembers></gml:featureMembers></wfs:FeatureCollection>').treffer).toBe(false);
  });

  it('langes Flurstück (100 × 20 m): der Ring hält überall 25 m Abstand, auch vor den langen Seiten – gleich in welchem Umlaufsinn', () => {
    // ALKIS schließt den Umring mit dem ersten Punkt
    for (const u of [rechteck, [...rechteck].reverse(), [...rechteck, rechteck[0]]]) {
      const aussen = pruefpunkte(u, { x: 50, y: 10 }, 25).filter((q) => abstand(q, rechteck) > 1 && (q.x < 0 || q.x > 100 || q.y < 0 || q.y > 20));
      expect(aussen.length).toBeGreaterThan(30);
      for (const q of aussen) expect(abstand(q, rechteck)).toBeCloseTo(25, 5);
      // vor der Mitte der langen Seiten
      expect(aussen.some((q) => Math.abs(q.x - 50) < 6 && Math.abs(q.y + 25) < 0.01)).toBe(true);
      expect(aussen.some((q) => Math.abs(q.x - 50) < 6 && Math.abs(q.y - 45) < 0.01)).toBe(true);
    }
  });

  it('einspringende Ecke: kein Punkt des Rings liegt im Flurstück oder näher als der Puffer', () => {
    const winkel = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 20 },
      { x: 20, y: 20 },
      { x: 20, y: 120 },
      { x: 0, y: 120 },
    ];
    const p = pruefpunkte(winkel, { x: 10, y: 10 }, 25);
    const ring = p.slice(-20);
    for (const q of ring) expect(abstand(q, winkel)).toBeGreaterThanOrEqual(24.9);
    // vor den inneren Schenkeln wird geprüft
    expect(p.some((q) => Math.abs(q.y - 45) < 0.01 && q.x > 45 && q.x < 110)).toBe(true);
  });

  it('Umring mit vielen Ecken: die Zahl der Abfragen bleibt begrenzt', () => {
    const kreis = Array.from({ length: 400 }, (_, i) => ({ x: 60 * Math.cos((i * Math.PI) / 200), y: 60 * Math.sin((i * Math.PI) / 200) }));
    expect(pruefpunkte(kreis, { x: 0, y: 0 }, 25).length).toBeLessThanOrEqual(96);
  });

  it('Ergebnis eines Dienstes an einer früheren Lage widerspricht einer Angabe an der jetzigen nicht', () => {
    const vonHand: FaktWert = { wert: false, herkunft: 'manuell', sicherheit: 'sicher' };
    const treffer: FaktWert = { wert: true, herkunft: 'geodienst', quelle: 'LINFOS', sicherheit: 'sicher', lage: '1,1' };
    const f = geoZusammenfuehren({ x: vonHand }, { x: treffer });
    expect(f.x.dienst?.lage).toBe('1,1');
    expect(faktenZurLage(f, '1,1').x.widerspruch).toMatch(/LINFOS/);
    expect(faktenZurLage(f, '2,2').x).toEqual(vonHand);
    // ohne gültige Koordinaten bleibt er stehen (zur sicheren Seite)
    expect(faktenZurLage(f, null).x.widerspruch).toMatch(/LINFOS/);
    // auch über eine neue Angabe von Hand hinweg
    const neu = angabeVonHand(treffer, 'x', false, { von: 'TP', heute: '2026-11-12', lage: '2,2' });
    expect(neu.widerspruch).toMatch(/LINFOS/);
    expect(faktenZurLage({ x: neu }, '2,2').x.widerspruch).toBeUndefined();
  });
});
