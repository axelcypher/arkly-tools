import { describe, expect, it } from 'vitest';
import { rectPoints } from '@core/geometry';
import type { Project, Storey } from '@core/model';
import { createOutline, createProject, createStorey } from '@core/model';
import type { Nachweis } from './massNutzung';
import { einstufungOffen, massNachweis } from './massNutzung';

/**
 * Lage der Geschossdecke: Testmatrix. Die Erwartungen folgen aus Bauordnung und BauNVO, nicht aus dem Programm:
 *
 *  - Ein Fußboden, der den Grundriss ganz überdeckt, IST die Decke. Überdeckt er ihn nur zum Teil, kann die Decke dort, nach der
 *    eingetragenen Höhe (wenn sie nicht zum Fußboden passt) oder am nächsten geschosshohen Geschoss liegen.
 *  - § 19 Abs. 4 BauNVO: Zur Hauptanlage gehört, was über das Gelände ragt; Unterbauungen zählen nur zur GR II.
 *  - Vollgeschoss: BauO NW 1962 Decke mehr als 1,40 m über Gelände (1970 im Lichten, also abzüglich 0,30 m), danach mehr als 1,60 m
 *    und mindestens 2,30 m hoch – ein 0,80 bis 1,40 m hoher Keller ist es ab 1985 nie, außer die Höhe selbst ist zweifelhaft.
 */
const PLAENE = ['1965-05-01', '1975-05-01', '1995-05-01', '2020-05-01'] as const;
type Plan = (typeof PLAENE)[number];
const ab1990 = (d: Plan) => d >= '1990';

/** Geschoss 10 m tief von x0 bis x1: 10 m² je Meter */
const g = (name: string, e: number, h: number, ...teile: [number, number][]): Storey => ({
  ...createStorey(name, h),
  elevation: e,
  shapes: teile.map(([a, b]) => createOutline(rectPoints({ x: a, y: 0 }, { x: b, y: 10 }))),
});

const projekt = (storeys: Storey[], planDatum: string, gelaende: number, m: Project['massNutzung'] = {}): Project => {
  const p = createProject('Matrix');
  p.storeys = storeys;
  p.meta.grundstueck.flaeche = 500;
  p.massNutzung = { planDatum, gelaende, grz: 0.2, ...m };
  return p;
};

/** [von, bis] einer Kennzahl in m²; bis = von, wenn eindeutig */
const spanne = (k: { flaeche: number; flaecheMitOffenen?: number }) => [k.flaeche, k.flaecheMitOffenen ?? k.flaeche].map((v) => Math.round(v * 100) / 100);
/** Status, der aus Spanne und Höchstmaß folgt */
const status = ([von, bis]: number[], zul: number) => (von > zul + 1e-6 ? 'ueberschritten' : bis > zul + 1e-6 ? 'pruefen' : 'ok');
const festgelegt = (storeys: Storey[], name: string, vollgeschoss: boolean) => storeys.map((s) => (s.name === name ? { ...s, vollgeschoss } : s));
const pruefe = (n: Nachweis, name: string) => n.geschosse.find((x) => x.name === name)!;

describe('Decke: Kriechkeller auf −1,20 m unter dem EG (100 m²)', () => {
  const E = -1.2;
  const faelle = [80, 100, 106, 120, 250].flatMap((A) => [false, true].flatMap((og) => [0.8, 1, 1.2, 1.25, 1.4].map((h) => ({ A, og, h }))));

  it.each(faelle)('$A m², OG: $og, Höhe $h m – alle Pläne und Geländehöhen, automatisch und von Hand', ({ A, og, h }) => {
    const storeys = [g('KK', E, h, [0, A / 10]), g('EG', 0, 3, [0, 10]), ...(og ? [g('OG', 3, 3, [0, 10])] : [])];
    const ja = festgelegt(storeys, 'KK', true);
    const nein = festgelegt(storeys, 'KK', false);
    const ganz = A <= 100;
    // vertretbare Lagen der Decke über ±0,00
    const decken = [0];
    if (!ganz) {
      // passt auch als lichte Höhe (+0,30 m Decke) nicht zum Fußboden des EG – oder das EG liegt nur über dem kleineren Teil
      if (h < 0.9 || h > 1.2 || A > 200) decken.push(E + h);
      if (og) decken.push(3);
    }
    // Höhe = Abstand zu einem Fußboden, der nur einen Teil überdeckt: sagt nichts über den Rest (früherer IFC-Import)
    const hoeheZweifelhaft = !ganz && h === 1.2;
    const gfOben = og ? 200 : 100;
    const gr = Math.max(100, A);
    for (const datum of PLAENE)
      for (const gel of [-0.6, -0.2, 0]) {
        const wo = `${datum}, Gelände ${gel}`;
        const rechne = (s: Storey[]) => massNachweis(projekt(s, datum, gel, { gfz: gfOben / 500, vollgeschosseMax: og ? 2 : 1, bmz: (gfOben * 3) / 500 }));
        const n = rechne(storeys);
        const vg = (z: number) => !ab1990(datum) && z - gel - (datum >= '1970-07-01' ? 0.3 : 0) > 1.4;
        const ueber = (z: number) => z - gel > 1e-9;
        const offen = hoeheZweifelhaft || (decken.some(vg) && !decken.every(vg));

        // Vollgeschoss, GF, Zahl der Vollgeschosse
        expect(einstufungOffen(pruefe(n, 'KK')), wo).toBe(offen);
        expect(spanne(n.gfz), wo).toEqual([gfOben, offen ? gfOben + A : gfOben]);
        expect(n.gfz.status, wo).toBe(offen ? 'pruefen' : 'ok');
        expect(n.vollgeschosse.status, wo).toBe(offen ? 'pruefen' : 'ok');
        expect(n.bmz!.status, wo).toBe(offen ? 'pruefen' : 'ok');

        // Grundfläche: Was in jeder Lesart über Gelände ragt, ist Hauptanlage; vor 1990 regelt die BauNVO Unterbauungen nicht („prüfen“)
        const zumGelaende = [...decken, ...(hoeheZweifelhaft ? [E + 2.7] : [])];
        const erwartet = zumGelaende.every(ueber) ? [gr, gr] : zumGelaende.some(ueber) || !ab1990(datum) ? [100, gr] : [100, 100];
        expect(spanne(n.grz), wo).toEqual(erwartet);
        expect(n.grz.status, wo).toBe(status(erwartet, 100));
        if (ab1990(datum)) expect(spanne(n.grz2!), wo).toEqual([gr, gr]);
        // offene Lage nur, wo sie etwas ändert, und dann mit Grund
        expect(
          n.hinweise.some((x) => x.text.startsWith('Hauptanlage nicht eindeutig')),
          wo,
        ).toBe(ab1990(datum) ? erwartet[0] !== erwartet[1] : !ganz && zumGelaende.some(ueber) && !zumGelaende.every(ueber));

        // von Hand „nein“: endet am EG – alles entschieden
        const m = rechne(nein);
        expect(spanne(m.gfz), wo).toEqual([gfOben, gfOben]);
        expect(m.gfz.status, wo).toBe('ok');
        expect(m.vollgeschosse.status, wo).toBe('ok');
        expect(m.bmz!.status, wo).toBe('ok');
        expect(spanne(m.grz), wo).toEqual(ueber(0) ? [gr, gr] : ab1990(datum) ? [100, 100] : [100, gr]);
        // von Hand „ja“: zählt überall mit; Hauptanlage, soweit überhaupt eine Lesart über Gelände liegt
        const j = rechne(ja);
        expect(spanne(j.gfz), wo).toEqual([gfOben + A, gfOben + A]);
        expect(j.gfz.status, wo).toBe('ueberschritten');
        expect(j.vollgeschosse.status, wo).toBe('ueberschritten');
        expect(j.bmz!.wert!, wo).toBeGreaterThan(n.bmz!.wert!);
        expect(spanne(j.grz), wo).toEqual(zumGelaende.some(ueber) ? [gr, gr] : ab1990(datum) ? [100, 100] : [100, gr]);
      }
  });

  it('J1: je Lesart steht die Lage der Decke in Begründung und Hinweis; „nein (von Hand)“ löst den Fall auf', () => {
    const storeys = [g('KK', E, 1, [0, 12]), g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 10])];
    const n = massNachweis(projekt(storeys, '2020-05-01', 0));
    expect(pruefe(n, 'KK')).toMatchObject({ hauptanlageOffen: true, vollgeschoss: false });
    expect(pruefe(n, 'KK').begruendung).toContain('Decke 0,00 m an „EG“ oder 3,00 m an „OG“ über Gelände');
    expect(n.hinweise.find((x) => x.text.startsWith('Hauptanlage nicht eindeutig'))).toMatchObject({ art: 'sachlich', text: expect.stringContaining('ohne und mit den 20,00 m²') });
    const m = massNachweis(projekt(festgelegt(storeys, 'KK', false), '2020-05-01', 0));
    expect(m.grz).toMatchObject({ status: 'ok', flaecheMitOffenen: undefined });
    expect(m.unterirdisch!.flaeche).toBeCloseTo(20, 6);
    expect(pruefe(m, 'KK').begruendung).toContain('nach der Festlegung von Hand 0,00 m an „EG“');
  });

  it('J3: Höhe 4,20 m reicht bis zum OG – eindeutig dort (BauO NW 1962/1970: angerechnet)', () => {
    for (const datum of ['1965-05-01', '1975-05-01']) {
      const n = massNachweis(projekt([g('KK', E, 4.2, [0, 12]), g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 10])], datum, -0.2));
      expect(pruefe(n, 'KK')).toMatchObject({ vollgeschoss: true, bezugUnklar: undefined, hauptanlageOffen: undefined });
    }
  });
});

describe('Decke: EG in Teilen, Garage, Podest, Galerie, Split-Level', () => {
  const kk = (...oben: Storey[]) => [g('KK', -1.2, 1.2, [0, 10]), ...oben];
  // [Name, Geschosse, GF ohne, GF mit] für BauO NW 1962/1970: Decke am EG kein Vollgeschoss, Decke am OG Vollgeschoss
  const teile: [string, Storey[], number, number][] = [
    ['EG 45 % und Garage 40 % (zusammen 85 %)', kk(g('Garage', 0, 3, [6, 10]), g('EG', 0, 3, [0, 4.5]), g('OG', 3, 3, [0, 10])), 185, 285],
    ['EG 45 % unter ganzem OG', kk(g('EG', 0, 3, [0, 4.5]), g('OG', 3, 3, [0, 10])), 145, 245],
    ['EG in Dritteln: zusammen ganz überdeckt', kk(g('EG 1', 0, 3, [0, 3.3]), g('EG 2', 0, 3, [3.3, 6.6]), g('EG 3', 0, 3, [6.6, 10]), g('OG', 3, 3, [0, 10])), 200, 200],
    ['Garage etwas tiefer neben dem EG: zusammen ganz überdeckt', kk(g('Garage', -0.15, 3, [6, 10]), g('EG', 0, 3, [0, 6]), g('OG', 3, 3, [0, 6])), 160, 160],
  ];
  it.each(teile)('J2: %s', (_name, storeys, ohne, mit) => {
    for (const datum of ['1965-05-01', '1975-05-01'])
      for (const h of [1, 1.2]) {
        const s = storeys.map((x) => (x.name === 'KK' ? { ...x, hoehe: h } : x));
        const n = massNachweis(projekt(s, datum, -0.2, { gfz: ohne / 500 }));
        expect(spanne(n.gfz), `${datum} ${h}`).toEqual([ohne, mit]);
        expect(n.gfz.status).toBe(ohne === mit ? 'ok' : 'pruefen');
        expect(massNachweis(projekt(festgelegt(s, 'KK', false), datum, -0.2, { gfz: ohne / 500 })).gfz).toMatchObject({ status: 'ok', flaecheMitOffenen: undefined });
      }
  });

  it('Podest und Galerie im EG verkürzen es nicht: EG-Höhe bis zum OG bzw. bis zur Wandoberkante ist eindeutig', () => {
    for (const datum of PLAENE) {
      const podest = massNachweis(projekt([g('EG', 0, 3, [0, 10]), g('Podest', 1.2, 1.8, [0, 2]), g('OG', 3, 3, [0, 10])], datum, -0.2, { bmz: 3 }));
      expect(pruefe(podest, 'EG'), datum).toMatchObject({ vollgeschoss: true, bezugUnklar: undefined, hoeheUnklar: undefined, hauptanlageOffen: undefined });
      expect(pruefe(podest, 'EG').ueberGelaende).toBeCloseTo(3.2, 6);
      const galerie = massNachweis(projekt([g('EG', 0, 5, [0, 10]), g('Galerie', 2.5, 2.5, [0, 2])], datum, -0.2, { bmz: 3 }));
      expect(pruefe(galerie, 'EG'), datum).toMatchObject({ vollgeschoss: true, bezugUnklar: undefined, hoeheUnklar: undefined, hauptanlageOffen: undefined });
      expect(pruefe(galerie, 'EG').ueberGelaende).toBeCloseTo(5.2, 6);
    }
  });

  it('Tiefgarage, deren Decke nach der Höhe unter und nach dem EG-Fußboden über Gelände liegt: GRZ I als Spanne', () => {
    const n = massNachweis(projekt([g('TG', -3, 2.4, [0, 20]), g('EG', 0, 3, [0, 10])], '2020-05-01', -0.2));
    // EG-Fußboden 0,20 m über, Höhe 2,40 m (+ Überdeckung) 0,40 m unter Gelände
    expect(spanne(n.grz)).toEqual([100, 200]);
    expect(n.grz.status).toBe('pruefen');
    expect(massNachweis(projekt([g('TG', -3, 2.7, [0, 20]), g('EG', 0, 3, [0, 10])], '2020-05-01', -0.2)).grz.status).toBe('ueberschritten');
  });

  it('EG in zwei Teilen auf 0,00 und +0,30 m über einem größeren Keller, Gelände 0,00: Decke am tieferen oder höheren Teil', () => {
    const n = massNachweis(projekt([g('UG', -1.8, 1.8, [0, 15]), g('EG 1', 0, 3, [0, 5.3]), g('EG 2', 0.3, 2.7, [5.3, 10])], '1995-05-01', 0));
    expect(spanne(n.grz)).toEqual([100, 150]);
    expect(n.grz.status).toBe('pruefen');
  });

  it('eigene Umrisshöhe weicht von der Geschosshöhe ab: beide Lagen zählen', () => {
    const anbau = g('Anbau', -1.2, 3, [10, 16]);
    anbau.shapes = anbau.shapes.map((x) => (x.kind === 'outline' ? { ...x, hoehe: 1.1 } : x));
    const n = massNachweis(projekt([anbau, g('EG', 0, 3, [0, 10])], '2020-05-01', 0));
    expect(spanne(n.grz)).toEqual([100, 160]);
    expect(n.grz.status).toBe('pruefen');
  });

  it('Baumasse: passt die Höhe nicht zum teilweise darüberliegenden OG, gilt der kleinere Wert, der größere steht in der Spanne', () => {
    const p = (bmz: number) => massNachweis(projekt([g('EG', 0, 4, [0, 10]), g('OG', 3, 3, [0, 7])], '1995-05-01', -0.2, { bmz })).bmz!;
    expect(spanne(p(1.1))).toEqual([510, 610]);
    expect(p(1.1).status).toBe('pruefen');
    expect(p(1).status).toBe('ueberschritten');
    expect(p(1.3).status).toBe('ok');
  });
});

describe('Decke: Geschosse über einem niedrigen Keller', () => {
  it('Der Kriechkeller, auf dem das EG ganz steht, ist nicht das Geschoss unter dem OG bzw. Staffelgeschoss', () => {
    // BauO NRW 2018: OG über EG 100 % – der größere Kriechkeller (250 m²) ist keine Bezugsfläche
    const og = massNachweis(projekt([g('KK', -1.2, 1, [0, 25]), g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 10])], '2020-05-01', 0));
    expect(pruefe(og, 'OG')).toMatchObject({ vollgeschoss: true, bezugsflaeche: expect.closeTo(100, 6) });
    // BauO NRW 2000: 60 % des EG, Staffelgeschoss über einem oberirdischen Geschoss
    const sg = massNachweis(projekt([g('KK', -1.2, 0.9, [0, 10]), g('EG', 0, 3, [0, 10]), g('SG', 3, 3, [1, 7])], '1995-05-01', -0.2));
    expect(pruefe(sg, 'SG')).toMatchObject({ vollgeschoss: false, bezugUnklar: undefined });
  });

  it('Keller überwiegend vom EG überdeckt, aber höher eingetragen: am EG oder nach der Höhe – kein Sprung an der 95-%-Schwelle', () => {
    for (const A of [100, 106, 120, 190]) {
      const n = massNachweis(projekt([g('KK', -1.2, 3, [0, A / 10]), g('EG', 0, 3, [0, 10])], '1995-05-01', -0.2, { gfz: 0.2 }));
      expect([A, ...spanne(n.gfz), n.gfz.status]).toEqual([A, 100, 100 + A, 'pruefen']);
    }
  });
});

describe('Decke: gewöhnliche Gebäude bleiben eindeutig', () => {
  const haeuser: { name: string; storeys: Storey[]; gr: number; gelaende: number }[] = [
    { name: 'KG/EG/OG/DG deckungsgleich', storeys: [g('KG', -2.6, 2.6, [0, 10]), g('EG', 0, 2.8, [0, 10]), g('OG', 2.8, 2.8, [0, 10]), g('DG', 5.6, 2.6, [0, 10])], gr: 100, gelaende: -0.2 },
    { name: 'lichte statt Geschosshöhen', storeys: [g('KG', -2.6, 2.3, [0, 10]), g('EG', 0, 2.5, [0, 10]), g('OG', 2.8, 2.5, [0, 10])], gr: 100, gelaende: -0.2 },
    { name: 'Staffelgeschoss', storeys: [g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 10]), g('SG', 6, 3, [1, 7.5])], gr: 100, gelaende: -0.2 },
    { name: 'Teil-OG', storeys: [g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 6])], gr: 100, gelaende: -0.2 },
    { name: 'Keller unter Gelände, kleiner als das EG', storeys: [g('KG', -2.8, 2.8, [0, 6]), g('EG', 0, 3, [0, 10])], gr: 100, gelaende: 0 },
    { name: 'Garage daneben', storeys: [g('Garage', -0.15, 2.8, [10, 13]), g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 10])], gr: 130, gelaende: -0.2 },
    { name: 'Split-Level nebeneinander', storeys: [g('A', 0, 2.8, [0, 5]), g('B', 1.4, 2.8, [5, 10]), g('A2', 2.8, 2.8, [0, 5]), g('B2', 4.2, 2.8, [5, 10])], gr: 100, gelaende: -0.2 },
  ];
  it.each(haeuser)('$name', ({ storeys, gr, gelaende }) => {
    for (const datum of PLAENE) {
      const n = massNachweis(projekt(storeys, datum, gelaende, { gfz: 0.8, bmz: 3 }));
      expect(
        n.geschosse.filter((x) => einstufungOffen(x) || x.autoOffen || x.hauptanlageOffen).map((x) => x.name),
        datum,
      ).toEqual([]);
      expect(spanne(n.grz), datum).toEqual([gr, gr]);
      for (const k of [n.gfz, n.bmz!]) expect(k.flaecheMitOffenen, datum).toBeUndefined();
      expect(
        n.hinweise.some((x) => /nicht eindeutig|unklar|Geschosshöhe prüfen/.test(x.text)),
        datum,
      ).toBe(false);
    }
  });

  it('Tiefgarage größer als das EG, Decke auf Geländehöhe: unterirdisch, zählt ab 1990 nur zur GR II', () => {
    for (const datum of PLAENE) {
      const n = massNachweis(projekt([g('TG', -3, 3, [0, 20]), g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 10])], datum, 0));
      expect(pruefe(n, 'TG'), datum).toMatchObject({ vollgeschoss: false, autoOffen: undefined, hauptanlageOffen: undefined });
      expect(spanne(n.grz), datum).toEqual(ab1990(datum) ? [100, 100] : [100, 200]);
      if (ab1990(datum)) expect(spanne(n.grz2!), datum).toEqual([200, 200]);
      if (ab1990(datum)) expect(n.grz.status).toBe('ok');
    }
  });
});
