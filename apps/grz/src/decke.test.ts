import { describe, expect, it } from 'vitest';
import { buildFromIfc } from '@core/ifcImport';
import type { IfcExtract } from '@core/ifcData';
import { rectPoints } from '@core/geometry';
import type { Project, Storey } from '@core/model';
import { createOutline, createProject, createRoom, createStorey } from '@core/model';
import type { Nachweis } from './massNutzung';
import { einstufungOffen, massNachweis } from './massNutzung';
import { bmzOffenWas, gfOffenWas, raumEinstufung } from './texte';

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
        const rechne = (s: Storey[]) => massNachweis(projekt(s, datum, gel, { gfz: gfOben / 500, vollgeschosseMax: og ? 2 : 1, bmz: (gfOben * 3 + 31) / 500 }));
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
    expect(pruefe(n, 'KK').begruendung).toContain('Decke über Gelände: 0,00 m (an „EG“) oder 3,00 m (an „OG“)');
    expect(n.hinweise.find((x) => x.text.startsWith('Hauptanlage nicht eindeutig'))).toMatchObject({ art: 'sachlich', text: expect.stringContaining('ohne und mit den 20,00 m²') });
    expect(n.hinweise.find((x) => x.text.startsWith('Hauptanlage nicht eindeutig'))!.text).toContain('KK – Decke über Gelände: 0,00 m (an „EG“) oder 3,00 m (an „OG“)');
    const m = massNachweis(projekt(festgelegt(storeys, 'KK', false), '2020-05-01', 0));
    expect(m.grz).toMatchObject({ status: 'ok', flaecheMitOffenen: undefined });
    expect(m.unterirdisch!.flaeche).toBeCloseTo(20, 6);
    expect(pruefe(m, 'KK').begruendung).toContain('Decke über Gelände nach der Festlegung von Hand: 0,00 m (an „EG“)');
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
    expect(spanne(p(1.1))).toEqual([510, 540]);
    expect(p(1.05).status).toBe('pruefen');
    expect(p(1).status).toBe('ueberschritten');
    expect(p(1.3).status).toBe('ok');
  });

  it('T1: „ja (von Hand)“ rechnet auch die Baumasse nach der höchsten Lage, mit Begründung – nicht still nach der niedrigsten', () => {
    const rechne = (storeys: Storey[]) => massNachweis(projekt(storeys, '1995-05-01', -0.2, { bmz: 1.05 }));
    const haus = [g('EG', 0, 4, [0, 10]), g('OG', 3, 3, [0, 7])];
    const auto = rechne(haus);
    expect(pruefe(auto, 'EG')).toMatchObject({ vollgeschoss: true, automatisch: true, baumasseHoeheOffen: true });
    expect(auto.hinweise.some((x) => x.art === 'sachlich' && x.text.startsWith('Baumasse nicht eindeutig: EG'))).toBe(true);
    const ja = rechne(festgelegt(haus, 'EG', true));
    expect(spanne(ja.bmz!)).toEqual([540, 540]);
    expect(ja.bmz!.status).toBe('ueberschritten');
    expect(pruefe(ja, 'EG').begruendung).toContain('nach der Festlegung von Hand: 4,20 m (nach der eingetragenen Höhe)');
    expect(ja.hinweise.some((x) => x.text.startsWith('Baumasse nicht eindeutig'))).toBe(false);
    const galerie = [g('EG', 0, 5, [0, 10]), g('Galerie', 2.5, 2.5, [0, 6])];
    expect(spanne(rechne(festgelegt(festgelegt(galerie, 'Galerie', false), 'EG', true)).bmz!)).toEqual([500, 500]);
  });

  it('eigene Höhe eines flachen Umrisses zählt auch in der Baumasse (Spanne statt nur der Geschosshöhe)', () => {
    const halle = g('Halle', 0, 3, [0, 5], [5, 10]);
    halle.shapes = halle.shapes.map((x, i) => (x.kind === 'outline' && i === 0 ? { ...x, hoehe: 6 } : x));
    const n = massNachweis(projekt([halle], '1995-05-01', -0.2, { bmz: 0.7 }));
    expect(spanne(n.bmz!)).toEqual([300, 450]);
    expect(n.bmz!.status).toBe('pruefen');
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

describe('Raumhöhe: eingetragene Höhe weicht vom Abstand der Fußböden ab', () => {
  /** Grenze der Bauordnung: Höhe bis OK Fußboden darüber (1985) bzw. lichte Höhe */
  const reicht = (d: Plan, h: { ok: number; licht: number }) => (d < '1985' ? h.licht >= 2.5 - 1e-9 : d < '2019' ? h.ok >= 2.3 - 1e-9 : h.licht >= 2.3 - 1e-9);

  it('K1: EG mit lichter Höhe unter dem OG – nie „eingehalten“ mit fehlendem Geschoss, die Spanne enthält es', () => {
    for (const datum of PLAENE)
      for (const [h, abstand] of [
        [2.5, 2.8],
        [2.5, 2.7],
        [2.7, 3],
        [2.2, 2.5],
      ]) {
        const haus = (hoehe: number) => [g('EG', 0, hoehe, [0, 10]), g('OG', abstand, hoehe === abstand ? 3 : hoehe, [0, 10])];
        const rechne = (s: Storey[]) => massNachweis(projekt(s, datum, -0.2, { gfz: 0.2, vollgeschosseMax: 1 }));
        const wo = `${datum} ${h}/${abstand}`;
        const n = rechne(haus(h));
        // drei Lesarten: Geschosshöhe, lichte Höhe, Abstand der Fußböden
        const eg = [
          { ok: h, licht: h - 0.3 },
          { ok: abstand, licht: h },
          { ok: abstand, licht: abstand - 0.3 },
        ].map((x) => reicht(datum, x));
        const og = [
          { ok: h, licht: h - 0.3 },
          { ok: h + 0.3, licht: h },
        ].map((x) => reicht(datum, x));
        const von = (eg.every(Boolean) ? 100 : 0) + (og.every(Boolean) ? 100 : 0);
        const bis = (eg.some(Boolean) ? 100 : 0) + (og.some(Boolean) ? 100 : 0);
        expect(spanne(n.gfz), wo).toEqual([von, bis]);
        expect(n.gfz.status, wo).toBe(status([von, bis], 100));
        if (bis > 100) expect(n.vollgeschosse.status, wo).not.toBe('ok');
        expect(
          n.hinweise.some((x) => x.text.includes('weicht vom Abstand der Fußböden ab')),
          wo,
        ).toBe(eg.some(Boolean) && !eg.every(Boolean));
        // Gegenprobe: Höhe = Abstand bleibt eindeutig
        expect(rechne(haus(abstand)).gfz.flaecheMitOffenen, wo).toBeUndefined();
      }
  });

  it('K1: Begründung nennt Höhe und Abstand; Festlegung von Hand entscheidet', () => {
    const haus = [g('EG', 0, 2.5, [0, 10]), g('OG', 2.8, 2.8, [0, 10])];
    const rechne = (s: Storey[]) => massNachweis(projekt(s, '2020-05-01', -0.2, { gfz: 0.2 }));
    expect(pruefe(rechne(haus), 'EG').begruendung).toContain('die eingetragene Höhe (2,50 m) nicht dem Abstand zum Fußboden von „OG“ (2,80 m) entspricht');
    expect(pruefe(rechne(haus), 'EG').begruendung).toContain('Vollgeschoss (lichte Höhe 2,50 m) oder kein Vollgeschoss (lichte Höhe 2,20 m)');
    expect(spanne(rechne(festgelegt(haus, 'EG', true)).gfz)).toEqual([200, 200]);
    expect(spanne(rechne(festgelegt(haus, 'EG', false)).gfz)).toEqual([100, 100]);
  });

  it('lichte Höhen im ganzen Haus: auch das oberste Geschoss kann höher sein; ohne solchen Anhalt nur seine Raumhöhe', () => {
    const haus = [g('KG', -2.6, 2.3, [0, 10]), g('EG', 0, 2.5, [0, 10]), g('OG', 2.8, 2.5, [0, 10])];
    const gfz: Record<Plan, number[]> = { '1965-05-01': [0, 200], '1975-05-01': [0, 200], '1995-05-01': [200, 200], '2020-05-01': [0, 200] };
    for (const datum of PLAENE) {
      const n = massNachweis(projekt(haus, datum, -0.2, { bmz: 3 }));
      expect(spanne(n.gfz), datum).toEqual(gfz[datum]);
      expect(spanne(n.grz), datum).toEqual([100, 100]);
      expect(spanne(n.bmz!)[1], datum).toBe(560);
    }
    const bungalow = massNachweis(projekt([g('EG', 0, 2.5, [0, 10])], '2020-05-01', -0.2, { gfz: 0.2 }));
    expect(spanne(bungalow.gfz)).toEqual([0, 100]);
    expect(pruefe(bungalow, 'EG').begruendung).toContain('bis Oberkante oder Unterkante Decke reicht');
    // die Lage der Decke bleibt eindeutig
    expect(bungalow.geschosse[0].hauptanlageOffen).toBeFalsy();
  });

  it('L1: oberstes Geschoss mit Flachdach aus der IFC (Wände bis UK Decke) – nie „eingehalten“ mit fehlendem Geschoss', () => {
    // Außenwände 10 × 10 m als Quader; keine Dachbauteile, die Decke ist eine gewöhnliche IfcSlab
    const quader = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => {
      const e: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; // prettier-ignore
      const seiten = e.flatMap(([ax, ay], i) => {
        const [bx, by] = e[(i + 1) % 4];
        return [ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1];
      });
      return [...seiten, ...[z0, z1].flatMap((z) => [x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z])];
    };
    const waende = (storey: number, z0: number, z1: number) => ({
      type: 'IFCWALL',
      storey,
      tris: new Float32Array([...quader(0, 0, 10, 0.3, z0, z1), ...quader(0, 9.7, 10, 10, z0, z1), ...quader(0, 0.3, 0.3, 9.7, z0, z1), ...quader(9.7, 0.3, 10, 9.7, z0, z1)]),
    });
    for (const [datum, licht, eindeutig] of [
      ['2020-05-01', 2.4, false],
      ['2020-05-01', 2.5, false],
      ['2020-05-01', 2.7, true],
      ['2020-05-01', 2.8, true],
      ['1965-05-01', 2.5, false],
      ['1965-05-01', 2.7, false],
      ['1965-05-01', 3, true],
    ] as const) {
      const x = { schema: 'IFC4', projectName: 'Haus', storeys: [{ name: 'EG', elevation: 0, expressId: 1 }, { name: 'OG', elevation: 3, expressId: 2 }], spaces: [], elements: [waende(0, 0, 2.7), waende(1, 3, 3 + licht)] }; // prettier-ignore
      const { storeys } = buildFromIfc(x as unknown as IfcExtract, { rooms: false, outlines: true, roof: false, wohnflaeche: false });
      expect(storeys[1].hoehe).toBeCloseTo(licht, 6);
      const n = massNachweis(projekt(storeys, datum, -0.2, { gfz: 0.2, vollgeschosseMax: 1 }));
      const wo = `${datum} ${licht}`;
      expect(spanne(n.gfz), wo).toEqual(eindeutig ? [200, 200] : [100, 200]);
      expect(n.gfz.status, wo).toBe(eindeutig ? 'ueberschritten' : 'pruefen');
      expect(n.vollgeschosse.status, wo).toBe(eindeutig ? 'ueberschritten' : 'pruefen');
      expect(
        n.hinweise.some((h) => h.text.includes('Unterkante Decke reicht')),
        wo,
      ).toBe(!eindeutig);
    }
  });

  it('Aufenthaltsraum im Keller (1975): erfüllt er die lichte Höhe nur nach einer der Höhen, steht die GF ohne und mit ihm', () => {
    const haus = (h: number) => {
      const kg = g('KG', -2.4, h, [0, 10]);
      kg.shapes.push({ ...createRoom(rectPoints({ x: 1, y: 1 }, { x: 5, y: 5 }), '1', 'Hobbyraum') });
      return [kg, g('EG', 0, 3, [0, 10])];
    };
    const n = massNachweis(projekt(haus(2.7), '1975-05-01', 0));
    expect(n.raeume[0]).toMatchObject({ zuPruefen: true, ergebnis: 'nein' });
    expect(n.gfz.flaeche).toBeCloseTo(100, 6);
    expect(n.gfz.flaecheMitOffenen).toBeGreaterThan(110);
  });

  it('K2: Kriechkeller, den das EG ganz überdeckt, mit einer Höhe bis zum OG: beide Lagen, nie eindeutig Vollgeschoss', () => {
    for (const datum of PLAENE)
      for (const h of [3.5, 3.8, 3.9, 4.2, 4.5])
        for (const A of [9.6, 10]) {
          const s = [g('KK', -1.2, h, [0, A]), g('EG', 0, 3, [0, 9.6]), g('OG', 3, 3, [0, 9.6])];
          const n = massNachweis(projekt(s, datum, -0.2, { gfz: 0.4 }));
          expect(spanne(n.gfz), `${datum} ${h}`).toEqual([192, 192 + A * 10]);
          expect(n.gfz.status).toBe('pruefen');
          expect(massNachweis(projekt(festgelegt(s, 'KK', false), datum, -0.2, { gfz: 0.4 })).gfz.status).toBe('ok');
        }
  });

  it('K3: ab 95 % Überdeckung ist das EG die Decke, solange die Höhe nicht mehr als 0,30 m darüber hinausreicht', () => {
    for (const datum of PLAENE.filter(ab1990))
      for (const h of [0.8, 1.2, 1.25, 1.4, 1.5]) {
        const n = massNachweis(projekt([g('KK', -1.2, h, [0, 10.4]), g('EG', 0, 3, [0, 10])], datum, 0));
        expect(spanne(n.grz), `${datum} ${h}`).toEqual([100, 100]);
        expect(pruefe(n, 'KK')).toMatchObject({ hauptanlageOffen: undefined, bezugUnklar: undefined });
        expect(pruefe(n, 'KK').begruendung).not.toContain('Lage zum Gelände offen');
      }
    expect(massNachweis(projekt([g('KK', -1.2, 1.6, [0, 10.4]), g('EG', 0, 3, [0, 10])], '2020-05-01', 0)).grz.status).toBe('pruefen');
  });
});

describe('Lesarten: Grundregeln über viele Bauten', () => {
  const HOEHEN = [0.8, 1.2, 1.5, 2.3, 2.5, 2.7, 2.8, 3.3, 4.2];
  const bauten: { name: string; bau: (h: number) => Storey[] }[] = [
    { name: 'EG unter OG', bau: (h) => [g('EG', 0, h, [0, 10]), g('OG', 2.8, 2.8, [0, 10])] },
    { name: 'EG unter Teil-OG', bau: (h) => [g('EG', 0, h, [0, 10]), g('OG', 2.8, 2.8, [0, 6])] },
    { name: 'Kriechkeller', bau: (h) => [g('KK', -1.2, h, [0, 12]), g('EG', 0, 3, [0, 10]), g('OG', 3, 3, [0, 10])] },
    { name: 'Podest', bau: (h) => [g('EG', 0, h, [0, 10]), g('Podest', 1.2, 1.6, [0, 2]), g('OG', 2.8, 2.8, [0, 10])] },
    { name: 'Galerie', bau: (h) => [g('EG', 0, h, [0, 10]), g('Galerie', 2.4, 2.5, [0, 6])] },
    { name: 'Tiefgarage', bau: (h) => [g('TG', -3, h, [0, 20]), g('EG', 0, 3, [0, 10])] },
    { name: 'Split-Level', bau: (h) => [g('A', 0, h, [0, 5]), g('B', 1.4, h, [5, 10]), g('A2', 2.8, 2.8, [0, 5]), g('B2', 4.2, 2.8, [5, 10])] },
  ];
  const max = { gfz: 0.3, bmz: 1, vollgeschosseMax: 1 };

  it.each(bauten)(
    '$name: „ja“ und „nein“ von Hand lösen alles auf und schließen die Spanne ein',
    ({ bau }) => {
      for (const h of HOEHEN) {
        // dieselben Geschosslisten für alle Pläne: Das Höhenraster wird nur einmal gerechnet
        const listen = [undefined, true, false].map((vollgeschoss) => bau(h).map((s) => ({ ...s, vollgeschoss })));
        for (const datum of PLAENE)
          for (const gel of [-1.5, -0.2, 0.2]) {
            const wo = `${datum}, Gelände ${gel}, Höhe ${h}`;
            const [n, ja, nein] = listen.map((storeys) => massNachweis(projekt(storeys, datum, gel, max)));
            for (const m of [ja, nein]) {
              expect(m.geschosse.filter((x) => einstufungOffen(x) || x.hauptanlageOffen || x.baumasseHoeheOffen).length, wo).toBe(0);
              for (const k of [m.gfz, m.bmz!, ...(ab1990(datum) ? [m.grz, m.grz2!] : [])]) expect([k.flaecheMitOffenen, k.status === 'pruefen'], wo).toEqual([undefined, false]);
            }
            for (const k of ['gfz', 'bmz'] as const) {
              const [von, bis] = spanne(n[k]!);
              expect(ja[k]!.flaeche, `${wo} ${k}`).toBeGreaterThanOrEqual(bis - 0.01);
              expect(nein[k]!.flaeche, `${wo} ${k}`).toBeLessThanOrEqual(von + 0.01);
            }
            expect(ja.hauptanlage, wo).toBeGreaterThanOrEqual(n.hauptanlage - 0.01);
            expect(nein.hauptanlage, wo).toBeLessThanOrEqual(spanne(n.grz)[1] + 0.01);
          }
      }
    },
    20_000,
  );

  it('EG ganz unter dem OG: eindeutig nur, wenn eingetragene Höhe, lichte Höhe und Abstand dasselbe ergeben', () => {
    for (const abstand of [2.3, 2.5, 2.6, 2.8, 3])
      for (const h of HOEHEN) {
        const storeys = [g('EG', 0, h, [0, 10]), g('OG', abstand, 3, [0, 10])];
        for (const datum of PLAENE) {
          const n = massNachweis(projekt(storeys, datum, -0.2));
          const licht = h < abstand - 0.02 && h >= abstand - 0.32;
          const hoehen = Math.abs(h - abstand) <= 0.02 ? [[h, h - 0.3]] : [[h, h - 0.3], [abstand, abstand - 0.3], ...(licht ? [[abstand, h]] : [])];
          const vg = hoehen.map(([ok, l]) => (datum < '1985' ? l >= 2.5 - 1e-9 : datum < '2019' ? ok >= 2.3 - 1e-9 : l >= 2.3 - 1e-9));
          const eg = pruefe(n, 'EG');
          expect([einstufungOffen(eg), eg.vollgeschoss], `${datum} Abstand ${abstand}, Höhe ${h}`).toEqual([vg.some(Boolean) && !vg.every(Boolean), vg.every(Boolean)]);
        }
      }
  });
});

describe('Decke: gewöhnliche Gebäude bleiben eindeutig', () => {
  // oberstes Geschoss mit flacher Decke: unter 2,80 m (1962/1970) bzw. 2,60 m (2018) wäre offen, ob die Höhe eine lichte ist (L1)
  const haeuser: { name: string; storeys: Storey[]; gr: number; gelaende: number }[] = [
    { name: 'KG/EG/OG/DG deckungsgleich', storeys: [g('KG', -2.6, 2.6, [0, 10]), g('EG', 0, 2.8, [0, 10]), g('OG', 2.8, 2.8, [0, 10]), g('DG', 5.6, 2.8, [0, 10])], gr: 100, gelaende: -0.2 },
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

describe('Baumasse: Aufenthaltsräume in anderen Geschossen (§ 21 Abs. 2 Satz 2 BauNVO)', () => {
  /** Raum 0,25 m innerhalb des Umrisses x0 bis x1: mit dem Wandzuschlag etwa der ganze Umriss */
  const mitRaum = (s: Storey, name: string, x0: number, x1: number, aufenthalt?: 'ja' | 'nein'): Storey => ({
    ...s,
    shapes: [...s.shapes, { ...createRoom(rectPoints({ x: x0 + 0.25, y: 0.25 }, { x: x1 - 0.25, y: 9.75 }), '1', name), aufenthalt }],
  });
  const eg = g('EG', 0, 4, [0, 20]);
  const staffel = g('SG', 4, 3, [0, 10]);
  const rechne = (storeys: Storey[], datum: string, bmz: number, gelaende = -0.2) => massNachweis(projekt(storeys, datum, gelaende, { bmz: bmz / 500 }));

  it.each(['1995-05-01', '2020-05-01'])('Staffelgeschoss mit Büro, %s: Baumasse zählt den Raum, Geschossfläche nicht', (datum) => {
    const n = rechne([eg, mitRaum(staffel, 'Büro', 0, 10)], datum, 840);
    expect(pruefe(n, 'SG').vollgeschoss, datum).toBe(false);
    expect(n.bmz!.flaeche).toBeGreaterThan(1080);
    expect(n.bmz!.flaeche).toBeLessThanOrEqual(1100);
    expect(n.bmz!.status).toBe('ueberschritten');
    expect(n.gf).toBeCloseTo(200, 6);
    expect(n.gfz.flaecheMitOffenen).toBeUndefined();
    expect(n.hinweise.some((h) => h.text.includes('§ 21 Abs. 2 Satz 2'))).toBe(true);
    // ohne Aufenthaltsraum bzw. von Hand ausgenommen bleibt es bei den Vollgeschossen
    for (const s of [mitRaum(staffel, 'Abstellraum', 0, 10), mitRaum(staffel, 'Büro', 0, 10, 'nein')]) {
      const ohne = rechne([eg, s], datum, 840);
      expect(ohne.bmz).toMatchObject({ flaeche: 800, flaecheMitOffenen: undefined, status: 'ok' });
    }
  });

  it('Raum mit zu geringer lichter Höhe: Spanne und „prüfen“ nur bei der Baumasse', () => {
    const n = rechne([eg, mitRaum(g('SG', 4, 2.3, [0, 10]), 'Büro', 0, 10)], '2020-05-01', 840);
    expect(n.bmz!.flaeche).toBe(800);
    expect(n.bmz!.flaecheMitOffenen!).toBeGreaterThan(1020);
    expect(n.bmz!.status).toBe('pruefen');
    expect(n.gfz.flaecheMitOffenen).toBeUndefined();
    expect([gfOffenWas(n), bmzOffenWas(n)]).toEqual(['Geschossen', 'Aufenthaltsräumen']);
  });

  it.each(['1965-05-01', '1975-05-01'])('Souterrain mit Büro, %s: Geschossfläche und Baumasse', (datum) => {
    const keller = mitRaum(g('UG', -2.9, 2.9, [0, 10]), 'Büro', 0, 10, 'ja');
    const n = rechne([keller, g('EG', 0, 3, [0, 10])], datum, 320);
    expect(pruefe(n, 'UG').vollgeschoss).toBe(false);
    expect(n.gf).toBeGreaterThan(190);
    expect(n.bmz!.flaeche).toBeGreaterThan(570);
    expect(n.bmz!.status).toBe('ueberschritten');
  });

  it('Höhe nur bis Unterkante Decke: Kippt der Aufbau das Ergebnis, ist zu prüfen', () => {
    const halle = g('Halle', 0, 5.7, [0, 20]);
    expect(rechne([halle], '2020-05-01', 1180).bmz).toMatchObject({ flaeche: 1140, flaecheMitOffenen: undefined, status: 'pruefen' });
    expect(rechne([halle], '2020-05-01', 1210).bmz!.status).toBe('ok');
    expect(rechne(festgelegt([halle], 'Halle', true), '2020-05-01', 1180).bmz!.status).toBe('ok');
    // Vollgeschoss nur mit 2,50 m im Lichten: Dann gehört die Decke auf 2,80 m zur Baumasse
    const flach = g('EG', 0, 2.5, [0, 10]);
    expect(spanne(rechne([flach], '2020-05-01', 265).bmz!)).toEqual([0, 280]);
    expect(spanne(rechne(festgelegt([flach], 'EG', true), '2020-05-01', 265).bmz!)).toEqual([280, 280]);
  });

  it.each(['1995-05-01', '2020-05-01'])('Galerie mit Büro in der Halle, %s: Volumen zählt nicht doppelt', (datum) => {
    const halle = g('Halle', 0, 6, [0, 20]);
    const galerie = mitRaum(g('Galerie', 3, 3, [0, 6]), 'Büro', 0, 6);
    expect(rechne([halle, galerie], datum, 1300).bmz).toMatchObject({ status: 'ok', flaecheMitOffenen: undefined });
    expect(rechne([halle, galerie], datum, 1300).bmz!.flaeche).toBeCloseTo(1200, 6);
  });

  it.each([
    ['1975-05-01', undefined],
    ['2020-05-01', true],
  ] as const)('Galerie als Vollgeschoss (%s, von Hand: %s): Volumen der Halle zählt einmal', (datum, vollgeschoss) => {
    const galerie = { ...g('Galerie', 3, 3, [0, 6]), vollgeschoss };
    const n = rechne([g('Halle', 0, 6, [0, 20]), galerie], datum, 1300);
    expect(pruefe(n, 'Galerie').vollgeschoss).toBe(true);
    expect(n.bmz!.flaeche).toBeCloseTo(1200, 6);
    expect(n.bmz!.status).toBe('ok');
  });

  describe('zwei Nicht-Vollgeschosse in derselben Höhe: abgezogen wird nur, was im unteren angerechnet ist', () => {
    const galerie = (x1: number) => mitRaum({ ...g('Galerie', 7, 3, [0, x1]), vollgeschoss: false }, 'Büro', 0, x1, 'ja');
    const sg = (...raeume: [string, number, number][]) => raeume.reduce((s, [name, a, b]) => mitRaum(s, name, a, b), { ...g('SG', 4, 6, [0, 10]), vollgeschoss: false } as Storey);
    it.each(PLAENE)('%s', (datum) => {
      // nur Abstellraum darunter: das Büro der Galerie zählt ganz (20 bzw. 50 m² × 3 m)
      for (const [x1, soll] of [
        [2, 860],
        [5, 950],
      ]) {
        const n = rechne([eg, sg(['Abstellraum', 0, 10]), galerie(x1)], datum, 850);
        expect(Math.abs(n.bmz!.flaeche - soll), datum).toBeLessThan(1.5);
        expect(n.bmz!.status, datum).toBe('ueberschritten');
        expect(n.bmz!.flaecheMitOffenen ?? n.bmz!.flaeche).toBeGreaterThanOrEqual(n.bmz!.flaeche);
      }
      // Büro in der anderen Hälfte des SG: 800 + 50 × 6 + 20 × 3
      const daneben = rechne([eg, sg(['Bad', 0, 5], ['Büro', 5, 10]), galerie(2)], datum, 1120);
      expect(Math.abs(daneben.bmz!.flaeche - 1160), datum).toBeLessThan(4);
      expect(daneben.bmz!.status, datum).toBe('ueberschritten');
      // Büro unter der Galerie: deren Volumen steckt schon darin (bis auf den Wandzuschlag)
      const darunter = rechne([eg, sg(['Büro', 0, 5]), galerie(5)], datum, 1200);
      expect(Math.abs(darunter.bmz!.flaeche - 1100), datum).toBeLessThan(3);
      expect(darunter.bmz!.flaecheMitOffenen ?? Infinity, datum).toBeGreaterThanOrEqual(darunter.bmz!.flaeche);
      if (darunter.bmz!.flaecheMitOffenen === undefined) expect(darunter.hinweise.some((h) => h.text.startsWith('Baumasse der Aufenthaltsräume'))).toBe(false);
    });
  });

  it('„nein (von Hand)“ kürzt die Räume nicht auf den Fußboden der Galerie: Die Höhe bleibt als Spanne offen', () => {
    const sg = mitRaum(mitRaum({ ...g('SG', 4, 5, [0, 10]), vollgeschoss: false }, 'Büro', 0, 5, 'ja'), 'Bad', 5, 10);
    const galerie = mitRaum({ ...g('Galerie', 6.8, 2.2, [5, 10]), vollgeschoss: false }, 'Büro', 5, 10, 'ja');
    for (const datum of PLAENE) {
      const n = rechne([eg, sg, galerie], datum, 1100);
      expect(Math.abs(n.bmz!.flaecheMitOffenen! - 1160), datum).toBeLessThan(8);
      expect(n.bmz!.status, datum).toBe('pruefen');
      expect(
        n.hinweise.some((h) => h.text.startsWith('Baumasse der Aufenthaltsräume nicht eindeutig: SG')),
        datum,
      ).toBe(true);
    }
  });

  describe('Garage oder Nebenanlage im EG: unter dem OG Teil des Hauptgebäudes, daneben frei (Garage vor 1990 bis 0,1)', () => {
    // EG 200 m², davon 100 m² Anlage; OG über dem ganzen EG, über der halben Anlage oder nur über dem Haus
    const bau = (anlage: 'garage' | 'nebenanlage', ogBis: number) => {
      const erd = g('EG', 0, 3, [0, 10], [10, 20]);
      erd.shapes = erd.shapes.map((o, i) => (o.kind === 'outline' && i === 1 ? { ...o, anlage } : o));
      // von Hand: ab 1985 wäre das kleinere OG ein Staffelgeschoss
      return [erd, { ...g('OG', 3, 3, [0, ogBis]), vollgeschoss: true }];
    };
    const gf = { garage: { 20: 400, 15: 300, 10: 250 }, nebenanlage: { 20: 400, 15: 300, 10: 200 } };
    const faelle = [20, 15, 10].flatMap((ogBis) => [
      ...(['1965-05-01', '1975-05-01'] as const).map((datum) => ({ anlage: 'garage' as const, datum, ogBis })),
      ...PLAENE.map((datum) => ({ anlage: 'nebenanlage' as const, datum, ogBis })),
    ]);
    it.each(faelle)('$anlage, $datum, OG bis $ogBis m', ({ anlage, datum, ogBis }) => {
      const soll = gf[anlage][ogBis as 20 | 15 | 10];
      for (const garagenGfFrei of anlage === 'nebenanlage' ? [undefined, true] : [undefined]) {
        const n = massNachweis(projekt(bau(anlage, ogBis), datum, -0.2, { gfz: 0.68, bmz: 1040 / 500, garagenGfFrei, garagenAbstand: 'zaehlt' }));
        expect(n.gf).toBeCloseTo(soll, 6);
        expect(n.bmz!.flaeche).toBeCloseTo(soll * 3, 6);
        expect([n.gfz.status, n.bmz!.status]).toEqual(soll > 340 ? ['ueberschritten', 'ueberschritten'] : ['ok', 'ok']);
      }
    });
  });

  /** Umriss 5 m neben dem Haus (x 10 bis 15) bzw. Balkon (S) */
  const mitTeil = (s: Storey, x0: number, x1: number, teil: { anlage?: 'garage' | 'nebenanlage'; umschliessung?: 'S' }): Storey => ({
    ...s,
    shapes: [...s.shapes, { ...createOutline(rectPoints({ x: x0, y: 0 }, { x: x1, y: 10 })), ...teil }],
  });

  it.each(PLAENE)('Nebenanlage neben dem Haus, %s: auf der Tiefgarage als Spanne, unter einem Balkon frei', (datum) => {
    const eg = mitTeil(g('EG', 0, 3, [0, 10]), 10, 15, { anlage: 'nebenanlage' });
    const og = g('OG', 3, 3, [0, 10]);
    const tg = { ...g('TG', -3, 3, [0, 30]), vollgeschoss: false };
    const rechneMit = (storeys: Storey[], gelaende: number) => massNachweis(projekt(festgelegt(festgelegt(storeys, 'EG', true), 'OG', true), datum, gelaende, { gfz: 0.42, bmz: 1.26 }));
    // Decke der Tiefgarage 0,20 m über Gelände: Sie gehört zur Hauptanlage
    const ueber = rechneMit([tg, eg, og], -0.2);
    expect([spanne(ueber.gfz), spanne(ueber.bmz!)]).toEqual([
      [200, 250],
      [600, 750],
    ]);
    expect([ueber.gfz.status, ueber.bmz!.status, gfOffenWas(ueber), bmzOffenWas(ueber)]).toEqual(['pruefen', 'pruefen', 'Nebenanlagen', 'Nebenanlagen']);
    expect(ueber.hinweise.some((h) => h.text.startsWith('Nebenanlage über einem Geschoss der Hauptanlage'))).toBe(true);
    // darunter: unterirdisch, die Nebenanlage bleibt frei; ebenso unter einem Balkon des OG und an einer Terrasse des EG
    const balkon = mitTeil(og, 10, 12, { umschliessung: 'S' });
    for (const n of [rechneMit([tg, eg, og], 0.5), rechneMit([eg, balkon], -0.2), rechneMit([mitTeil(eg, 10, 12, { umschliessung: 'S' }), og], -0.2)]) {
      expect([spanne(n.gfz), spanne(n.bmz!)]).toEqual([
        [200, 200],
        [600, 600],
      ]);
      expect([n.gfz.status, n.bmz!.status]).toEqual(['ok', 'ok']);
      expect(n.hinweise.some((h) => h.text.startsWith('Nebenanlage über'))).toBe(false);
    }
  });

  describe('Garage neben dem Haus', () => {
    const eg = mitTeil(g('EG', 0, 3, [0, 10]), 10, 15, { anlage: 'garage' });
    const mit = (storeys: Storey[], datum: string, m: Project['massNutzung'] = {}) =>
      massNachweis(projekt(festgelegt(festgelegt(storeys, 'EG', true), 'OG', true), datum, -0.2, { gfz: 0.42, bmz: 1.26, ...m }));
    const hinweis = (n: Nachweis) => n.hinweise.some((h) => h.text.startsWith('Garage neben dem Haus'));

    it.each(['1995-05-01', '2020-05-01'])('%s: offen, ob in den Abstandsflächen zulässig (§ 20 Abs. 4): Spanne bis zur Festlegung', (datum) => {
      const og = g('OG', 3, 3, [0, 10]);
      const offen = mit([eg, og], datum);
      expect([spanne(offen.gfz), spanne(offen.bmz!), offen.gfz.status, offen.bmz!.status, gfOffenWas(offen)]).toEqual([[200, 250], [600, 750], 'pruefen', 'pruefen', 'Garagen']);
      expect(hinweis(offen)).toBe(true);
      for (const [m, gf, status] of [
        [{ garagenAbstand: 'frei' }, 200, 'ok'],
        [{ garagenAbstand: 'zaehlt' }, 250, 'ueberschritten'],
        [{ garagenAbstand: 'zaehlt', garagenGfFrei: true }, 200, 'ok'],
      ] as const) {
        const n = mit([eg, og], datum, m);
        expect([spanne(n.gfz), spanne(n.bmz!), n.gfz.status, n.bmz!.status]).toEqual([[gf, gf], [gf * 3, gf * 3], status, status]);
        expect(hinweis(n)).toBe(false);
      }
      // auf einer Tiefgarage mit Decke über Gelände entscheidet die Wahl ebenso
      const tg = { ...g('TG', -3, 3, [0, 30]), vollgeschoss: false };
      const aufTg = ([undefined, 'frei', 'zaehlt'] as const).map((garagenAbstand) => mit([tg, eg, og], datum, { garagenAbstand }));
      expect(aufTg.map((n) => [spanne(n.gfz), n.gfz.status, hinweis(n), n.garagenWaehlbar])).toEqual([
        [[200, 250], 'pruefen', true, true],
        [[200, 200], 'ok', false, true],
        [[250, 250], 'ueberschritten', false, true],
      ]);
      // unter dem OG Teil des Hauses, auch wenn „frei“ festgelegt ist
      const unter = mit([eg, g('OG', 3, 3, [0, 15])], datum, { garagenAbstand: 'frei' });
      expect([spanne(unter.gfz), spanne(unter.bmz!)]).toEqual([
        [300, 300],
        [900, 900],
      ]);
      expect(unter.garagenWaehlbar).toBe(false);
    });

    it('vor 1990: im Gewerbegebiet 1962 und auf einer Tiefgarage als Spanne, unter einem Balkon frei', () => {
      const og = g('OG', 3, 3, [0, 10]);
      const tg = { ...g('TG', -3, 3, [0, 30]), vollgeschoss: false };
      for (const n of [mit([eg, og], '1965-05-01', { gebietsart: 'GE' }), mit([tg, eg, og], '1965-05-01'), mit([tg, eg, og], '1975-05-01')]) {
        expect([spanne(n.gfz), n.gfz.status, hinweis(n)]).toEqual([[200, 250], 'pruefen', true]);
      }
      expect(mit([tg, eg, og], '1975-05-01', { garagenAbstand: 'frei' }).gfz).toMatchObject({ status: 'ok', flaecheMitOffenen: undefined });
      const balkon = mit([eg, mitTeil(og, 10, 12, { umschliessung: 'S' })], '1965-05-01');
      expect([spanne(balkon.gfz), balkon.gfz.status, hinweis(balkon)]).toEqual([[200, 200], 'ok', false]);
    });

    it('1975: Teil über 0,1 der Grundstücksfläche offen (§ 20 Abs. 3), 1965 zählt er', () => {
      const klein = (datum: string, m: Project['massNutzung'] = {}) => {
        const p = projekt(festgelegt([eg], 'EG', true), datum, -0.2, m);
        return massNachweis({ ...p, meta: { ...p.meta, grundstueck: { ...p.meta.grundstueck, flaeche: 200 } } }).gfz;
      };
      expect([klein('1975-05-01'), klein('1975-05-01', { garagenAbstand: 'zaehlt' }), klein('1965-05-01')].map(spanne)).toEqual([
        [100, 130],
        [130, 130],
        [130, 130],
      ]);
    });
  });

  it.each(PLAENE)('Balkone zählen nicht zur Baumasse (%s)', (datum) => {
    const haus = ['EG', '1. OG', '2. OG'].map((name, i) => mitTeil(g(name, 3 * i, 3, [0, 10]), 10, i ? 12 : 10.001, { umschliessung: 'S' }));
    expect(rechne(haus, datum, 950).bmz).toMatchObject({ flaeche: expect.closeTo(900, 6), flaecheMitOffenen: undefined });
  });

  it('Raum in der niedrigsten Lage ganz in der Halle: Die offene Höhe steht trotzdem im Hinweis', () => {
    const halle = { ...g('Halle', 0, 7, [0, 20]), vollgeschoss: true };
    const sg = mitRaum({ ...g('SG', 4, 6, [0, 10]), vollgeschoss: false }, 'Büro', 0, 10, 'ja');
    const n = rechne([halle, sg, { ...g('Galerie', 7, 3, [0, 5]), vollgeschoss: false }], '2020-05-01', 1500);
    expect(n.bmz!.status).toBe('pruefen');
    expect(n.hinweise.some((h) => h.text.startsWith('Baumasse der Aufenthaltsräume nicht eindeutig: SG'))).toBe(true);
  });

  it('Ergebnis hängt nicht von der Reihenfolge der Eingaben ab (Zwischenspeicher der Raumflächen)', () => {
    const bau = () => {
      const erd = g('EG', 0, 6, [0, 10], [10, 15]);
      erd.shapes = erd.shapes.map((o, i) => (o.kind === 'outline' && i === 1 ? { ...o, anlage: 'garage' as const } : o));
      return [erd, mitRaum({ ...g('Galerie', 3, 3, [10, 15]), vollgeschoss: false }, 'Büro', 10, 15, 'ja'), g('OG', 6, 3, [0, 15])];
    };
    const p = projekt(bau(), '1975-05-01', -0.2, { bmz: 2.2 });
    for (const garagenGfFrei of [undefined, true, undefined]) {
      const frisch = massNachweis(projekt(bau(), '1975-05-01', -0.2, { bmz: 2.2, garagenGfFrei }));
      expect(massNachweis({ ...p, massNutzung: { ...p.massNutzung, garagenGfFrei } }).baumasse).toBeCloseTo(frisch.baumasse, 6);
    }
  });

  it('Nebenanlage und freigestellte Garage in einem Vollgeschoss bleiben außer Betracht (§ 21 Abs. 3, § 21a Abs. 4)', () => {
    const mit = (anlage: 'nebenanlage' | 'garage', m: Project['massNutzung']) => {
      const s = g('EG', 0, 4, [0, 14], [14, 20]);
      s.shapes = s.shapes.map((o, i) => (o.kind === 'outline' && i === 1 ? { ...o, anlage } : o));
      return massNachweis(projekt([s], '2020-05-01', -0.2, { bmz: 1.4, ...m }));
    };
    expect(mit('nebenanlage', {}).bmz).toMatchObject({ status: 'ok' });
    expect(mit('nebenanlage', {}).bmz!.flaeche).toBeCloseTo(560, 6);
    expect(mit('garage', { garagenAbstand: 'zaehlt' }).bmz!.flaeche).toBeCloseTo(800, 6);
    expect(mit('garage', { garagenGfFrei: true }).bmz!.flaeche).toBeCloseTo(560, 6);
  });

  it('Raum auf „prüfen“ ganz in der Halle: ohne Einfluss auf die Baumasse, also kein Hinweis auf eine Spanne', () => {
    const n = rechne([g('Halle', 0, 6, [0, 20]), mitRaum({ ...g('Galerie', 3.9, 2.1, [0, 6]), vollgeschoss: false }, 'Büro', 0, 6)], '2020-05-01', 1300);
    expect(n.bmz!.flaecheMitOffenen).toBeUndefined();
    expect(n.hinweise.some((h) => h.text.includes('ohne und mit ihnen'))).toBe(false);
    for (const r of n.raeume.filter((x) => x.zuPruefen)) expect(raumEinstufung(r)).toBe('prüfen – ohne Einfluss auf das Ergebnis');
  });

  it('Geschoss ohne Räume: auch der Aufbau über einer lichten Höhe zählt zum oberen Wert', () => {
    expect(rechne([eg, staffel], '2020-05-01', 1110).bmz).toMatchObject({ status: 'pruefen', grund: 'Räume nicht erfasst, siehe Hinweise' });
    expect(rechne([eg, staffel], '2020-05-01', 1140).bmz!.status).toBe('ok');
  });

  it('Galerie unter einem OG: 1800 m³', () => {
    const n = rechne([g('Halle', 0, 6, [0, 20]), mitRaum(g('Galerie', 3, 3, [0, 6]), 'Büro', 0, 6), g('OG', 6, 3, [0, 20])], '2020-05-01', 1900);
    expect(n.bmz!.flaeche).toBeCloseTo(1800, 6);
  });

  it('Geschoss ohne erfasste Räume: Hinweis, „prüfen“ nur, wenn der ganze Grundriss das Höchstmaß überschritte', () => {
    const hinweis = (n: Nachweis) => n.hinweise.some((h) => h.text.startsWith('Keine Räume erfasst: SG'));
    for (const datum of ['1995-05-01', '2020-05-01']) {
      const knapp = rechne([eg, staffel], datum, 840);
      expect([knapp.bmz!.flaeche, knapp.bmz!.status, hinweis(knapp)], datum).toEqual([800, 'pruefen', true]);
      expect(rechne([eg, staffel], datum, 1200).bmz!.status, datum).toBe('ok');
      expect(rechne([eg, mitRaum(staffel, 'Abstellraum', 0, 10)], datum, 840).bmz!.status, datum).toBe('ok');
      const vonHand = rechne(festgelegt([eg, staffel], 'SG', false), datum, 840);
      expect([vonHand.bmz!.status, hinweis(vonHand)], datum).toEqual(['ok', false]);
    }
    // GFZ vor 1990: Dachgeschoss unter 45° ohne Räume
    const dg = g('DG', 3, 2.8, [0, 12]);
    dg.shapes = dg.shapes.map((o) => (o.kind === 'outline' ? { ...o, dach: { typ: 'sattel' as const, traufhoehe: 0, neigung: 45, firstrichtung: 0 } } : o));
    const gfz = (gf: number, s: Storey[]) => massNachweis(projekt(s, '1975-05-01', -0.2, { gfz: gf / 500, gfAbsolut: gf }));
    const n = gfz(150, [g('EG', 0, 3, [0, 12]), dg]);
    if (!pruefe(n, 'DG').vollgeschoss) expect([n.gfz.status, n.gfAbsolut!.status]).toEqual(['pruefen', 'pruefen']);
    expect(pruefe(n, 'DG').vollgeschoss).toBe(false);
    expect(gfz(150, [g('EG', 0, 3, [0, 12]), mitRaum(dg, 'Abstellraum', 0, 12)]).gfz.status).toBe('ok');
  });

  it('Geschoss über 3,50 m ohne BMZ: Hinweis auf 3,5 × GFZ (§ 21 Abs. 4)', () => {
    const texte = (datum: string, m: Project['massNutzung']) =>
      massNachweis(projekt([g('Halle', 0, 12, [0, 20])], datum, -0.2, { gfz: 0.8, ...m }))
        .hinweise.map((h) => h.text)
        .join(' ');
    expect(texte('2020-05-01', {})).toContain('2,80 (§ 21 Abs. 4 BauNVO)');
    expect(texte('1980-05-01', { firsthoeheMax: 12 })).toContain('2,80 (§ 17 Abs. 3 BauNVO 1968/1977)');
    expect(texte('1965-05-01', {})).toContain('2,80 (§ 17 Abs. 3 BauNVO 1962)');
    // GI hat vor 1990 eigene Baumassenzahlen (§ 17 Abs. 1)
    expect(texte('1975-05-01', { gebietsart: 'GI' })).not.toContain('Dreieinhalbfache');
    expect(texte('2020-05-01', { gfz: 0.75 })).toContain('2,625 (');
    for (const m of [{ bmz: 3 }, { firsthoeheMax: 12 }]) expect(texte('2020-05-01', m)).not.toContain('Dreieinhalbfache');
  });
});
