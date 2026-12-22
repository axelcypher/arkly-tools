import { describe, expect, it } from 'vitest';
import { computeProject } from './calc';
import type { IfcExtract, IfcMeshPart } from './ifcData';
import { polygonArea } from './geometry';
import { buildFromIfc, chainSegments, rechtwinklig, sectionPlan } from './ifcImport';
import type { OutlineShape } from './model';
import { createProject } from './model';
import { briKoerper } from './rechenweg';
import type { Dach } from './roof';
import { clippedPieces } from './roof';

/** Quader als Dreiecke (Grundrisskoordinaten, z = Höhe) */
function box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number): number[] {
  const v = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const f = [
    [0, 1, 2],
    [0, 2, 3],
    [4, 6, 5],
    [4, 7, 6],
    [0, 4, 5],
    [0, 5, 1],
    [1, 5, 6],
    [1, 6, 2],
    [2, 6, 7],
    [2, 7, 3],
    [3, 7, 4],
    [3, 4, 0],
  ];
  return f.flatMap((t) => t.flatMap((i) => v[i]));
}

/** Wandring 10 × 8 m, Wanddicke 0,3 m */
function ring(z0: number, z1: number): number[] {
  return [...box(0, 0, 10, 0.3, z0, z1), ...box(0, 7.7, 10, 8, z0, z1), ...box(0, 0.3, 0.3, 7.7, z0, z1), ...box(9.7, 0.3, 10, 7.7, z0, z1)];
}

const part = (type: string, storey: number, tris: number[], predefinedType = ''): IfcMeshPart => ({
  expressId: Math.floor(Math.random() * 1e9),
  type,
  name: type,
  predefinedType,
  storey,
  tris: Float32Array.from(tris),
  color: [0.5, 0.5, 0.5, 1],
});

/** Satteldach: Traufe z = 4 bei y = 0 und 8, First z = 7 bei y = 4 (First entlang x) */
function gableRoof(): number[] {
  const t: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => t.push(...a, ...b, ...c, ...a, ...c, ...d);
  quad([0, 0, 4], [10, 0, 4], [10, 4, 7], [0, 4, 7]);
  quad([0, 4, 7], [10, 4, 7], [10, 8, 4], [0, 8, 4]);
  return t;
}

function extract(withSpitzboden: boolean): IfcExtract {
  const storeys = [
    { name: 'EG', elevation: 0, expressId: 1 },
    { name: 'DG', elevation: 3, expressId: 2 },
  ];
  if (withSpitzboden) storeys.push({ name: 'Spitzboden', elevation: 5.5, expressId: 3 });
  return {
    schema: 'IFC4',
    projectName: 'Test',
    storeys,
    spaces: [],
    elements: [part('IFCWALL', 0, ring(0, 3)), part('IFCWALL', 1, ring(3, 4.2)), part('IFCSLAB', withSpitzboden ? 2 : 1, gableRoof(), 'ROOF')],
    offset: { x: 0, y: 0 },
  };
}

function bri(x: IfcExtract) {
  const r = buildFromIfc(x, { rooms: false, outlines: true, roof: true, wohnflaeche: false });
  const p = createProject();
  p.storeys = r.storeys;
  p.dachModell = r.dachModell;
  return { res: computeProject(p), report: r.report };
}

describe('IFC: Dach über mehrere Geschosse', () => {
  // DG: 80 m² × 1 m bis zur Traufe + Dachprisma 10 × (8 × 3 / 2) = 200 m³
  it('DG als oberstes Geschoss: BRI bis zur Dachhaut', () => {
    const { res } = bri(extract(false));
    expect(res.storeys[0].bri.total).toBeCloseTo(240, 1);
    expect(Math.abs(res.storeys[1].bri.total - 200) / 200).toBeLessThan(0.005);
  });

  it('Dachspitze als eigenes Geschoss ohne BGF wird dem DG zugerechnet', () => {
    const { res, report } = bri(extract(true));
    expect(res.storeys).toHaveLength(3);
    expect(res.storeys[2].bgf.total).toBe(0);
    expect(res.storeys[0].bri.total).toBeCloseTo(240, 1);
    expect(Math.abs(res.storeys[1].bri.total - 200) / 200).toBeLessThan(0.005);
    expect(report.some((r) => r.includes('Spitzboden'))).toBe(true);
  });

  it('begrenzt dort, wo das Geschoss darüber BGF hat', () => {
    // Spitzboden mit eigenem (kleinerem) Umriss: Wände nur im mittleren Streifen y 3..5; Dach gehört zum DG
    // (hinge es am Spitzboden, reichte dessen BGF bis zur Dachhaut)
    const x = extract(true);
    x.elements.find((e) => e.type === 'IFCSLAB')!.storey = 1;
    x.elements.push(part('IFCWALL', 2, [...box(0, 3, 10, 3.2, 5.5, 6.5), ...box(0, 4.8, 10, 5, 5.5, 6.5), ...box(0, 3.2, 0.2, 4.8, 5.5, 6.5), ...box(9.8, 3.2, 10, 4.8, 5.5, 6.5)]));
    const { res } = bri(x);
    // DG: außerhalb des Streifens bis zum Dach, im Streifen (10 × 2 m) bis 5,5 m
    // Dachhöhe über DG-Fußboden: h(y) = 1 + 0,75·min(y, 8 − y); im Streifen y 3..5 auf 2,5 m begrenzt
    const strip = 10 * (2 * 2.5 - 0); // Streifen y 3..5 mit Höhe 2,5
    const outside = 200 - 10 * (2 * 1 + (((0.75 * 2 * (3 + 4)) / 2) * 2) / 2); // 200 − Volumen im Streifen
    const expected = outside + strip;
    expect(Math.abs(res.storeys[1].bri.total - expected) / expected).toBeLessThan(0.01);
  });
});

describe('IFC: BGF-Umriss', () => {
  it('Fenster und Türen: keine Zacken vor der Fassade, raumhohe Öffnungen geschlossen', () => {
    const walls = [...box(0, 0, 3, 0.3, 0, 3), ...box(5, 0, 10, 0.3, 0, 3), ...box(0, 7.7, 10, 8, 0, 3), ...box(0, 0.3, 0.3, 7.7, 0, 3), ...box(9.7, 0.3, 10, 7.7, 0, 3)];
    const x: IfcExtract = {
      schema: 'IFC4',
      projectName: 'Test',
      storeys: [{ name: 'EG', elevation: 0, expressId: 1 }],
      spaces: [],
      elements: [
        part('IFCWALL', 0, walls),
        // raumhohe Tür in der Wandlücke x 3..5, Rahmen steht innen und außen 10 cm über
        part('IFCDOOR', 0, box(3, -0.1, 5, 0.4, 0, 3)),
        // Fenster mit Fensterbank 15 cm vor der Fassade
        part('IFCWINDOW', 0, box(7, -0.15, 8, 0.3, 0.9, 2.1)),
        part(
          'IFCWINDOW',
          0,
          box(0.3, 3, 0.45, 4, 0.9, 2.1).map((v, i) => (i % 3 === 0 ? v - 0.45 : v)),
        ),
      ],
      offset: { x: 0, y: 0 },
    };
    const r = buildFromIfc(x, { rooms: false, outlines: true, roof: false, wohnflaeche: false });
    const o = r.storeys[0].shapes.find((s) => s.kind === 'outline')!;
    expect(o.points).toHaveLength(4);
    expect(polygonArea(o.points)).toBeCloseTo(80, 1);
  });

  it('richtet fast rechtwinklige Umrisse exakt aus', () => {
    const r = rechtwinklig([
      { x: 0, y: 0 },
      { x: 12, y: 0.001 },
      { x: 12.0005, y: 10.75 },
      { x: 0, y: 10.7508 },
    ]);
    expect(polygonArea(r)).toBeCloseTo(129, 2);
    for (let i = 0; i < 4; i++) {
      const a = r[i];
      const b = r[(i + 1) % 4];
      const c = r[(i + 2) % 4];
      expect(Math.abs((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y))).toBeLessThan(1e-9);
    }
  });
});

describe('IFC: Dachgeschoss unter einem Walmdach', () => {
  /** OG 10 × 8 m; DG mit eingerückten Drempelwänden, Walmdach 45° ab DG-Fußboden mit 0,5 m Überstand */
  function walmHaus(): IfcExtract {
    const walm: Dach = { typ: 'walm', traufhoehe: 3 - 0.5, neigung: 45, neigungWalm: 45, firstrichtung: 0 };
    const big = [
      { x: -0.5, y: -0.5 },
      { x: 10.5, y: -0.5 },
      { x: 10.5, y: 8.5 },
      { x: -0.5, y: 8.5 },
    ];
    const t: number[] = [];
    for (const pc of clippedPieces(walm, big)) {
      const z = (q: { x: number; y: number }) => pc.f[0] * q.x + pc.f[1] * q.y + pc.f[2];
      for (let k = 1; k + 1 < pc.poly.length; k++) for (const q of [pc.poly[0], pc.poly[k], pc.poly[k + 1]]) t.push(q.x, q.y, z(q));
    }
    const inset = [...box(0.8, 0.8, 9.2, 1, 3, 3.8), ...box(0.8, 7, 9.2, 7.2, 3, 3.8), ...box(0.8, 1, 1, 7, 3, 3.8), ...box(9, 1, 9.2, 7, 3, 3.8)];
    return {
      schema: 'IFC4',
      projectName: 'Test',
      storeys: [
        { name: 'OG', elevation: 0, expressId: 1 },
        { name: 'DG', elevation: 3, expressId: 2 },
      ],
      spaces: [],
      elements: [part('IFCWALL', 0, ring(0, 3)), part('IFCWALL', 1, inset), part('IFCROOF', 1, t)],
      offset: { x: 0, y: 0 },
    };
  }

  it('BGF des DG reicht bis zur Dachhaut, Walmdach mit Formel', () => {
    const r = buildFromIfc(walmHaus(), { rooms: false, outlines: true, roof: true, wohnflaeche: false, dachform: true });
    const dg = r.storeys[1].shapes.find((s): s is OutlineShape => s.kind === 'outline')!;
    expect(polygonArea(dg.points)).toBeCloseTo(80, 1);
    expect(r.report.some((z) => z.includes('BGF bis zur Dachhaut erweitert'))).toBe(true);
    expect(dg.dach).toMatchObject({ typ: 'walm', neigung: 45, neigungWalm: 45 });
    const p = createProject();
    p.storeys = r.storeys;
    p.dachModell = r.dachModell;
    const k = briKoerper(p).filter((x) => x.geschoss === 'DG');
    expect(k.map((x) => x.formel)).toContain('B × H × (3 × L − B) / 6');
    // OG: Quader bis zum DG-Fußboden
    expect(computeProject(p).storeys[0].bri.total).toBeCloseTo(240, 1);
  });

  it('ohne Dach über dem Geschoss bleibt es bei den Wänden', () => {
    const x = walmHaus();
    x.elements = x.elements.filter((e) => e.type !== 'IFCROOF');
    const r = buildFromIfc(x, { rooms: false, outlines: true, roof: false, wohnflaeche: false });
    const dg = r.storeys[1].shapes.find((s) => s.kind === 'outline')!;
    expect(polygonArea(dg.points)).toBeCloseTo(8.4 * 6.4, 1);
  });
});

describe('IFC: Geschossschnitt als Plan', () => {
  it('schneidet den Wandring entlang der Wandflächen', () => {
    const bg = sectionPlan([part('IFCWALL', 0, ring(0, 3))], 1, 'Schnitt')!;
    expect(bg.layers.map((l) => l.name)).toEqual(['Wände']);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const p of bg.polylines)
      for (let i = 0; i < p.pts.length; i += 2) {
        xs.push(p.pts[i]);
        ys.push(p.pts[i + 1]);
      }
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0, 10, 0, 8]);
    // jeder Punkt liegt auf einer Außen- oder Innenfläche der Wände
    const onFace = (v: number, faces: number[]) => faces.some((f) => Math.abs(v - f) < 1e-6);
    for (let i = 0; i < xs.length; i++) expect(onFace(xs[i], [0, 0.3, 9.7, 10]) || onFace(ys[i], [0, 0.3, 7.7, 8])).toBe(true);
    // Schnitt über dem Bauteil liefert nichts
    expect(sectionPlan([part('IFCWALL', 0, ring(0, 3))], 3.5, 'x')).toBeNull();
  });

  it('verkettet Segmente und entfernt kollineare Punkte', () => {
    const r = chainSegments([0, 0, 1, 0, 1, 0, 2, 0, 2, 0, 2, 1, 2, 1, 0, 1, 0, 1, 0, 0]);
    expect(r).toHaveLength(1);
    expect(r[0].closed).toBe(true);
    expect(r[0].pts.length / 2).toBe(4);
  });
});

describe('IFC: Lageplan-Geschoss', () => {
  function mitLageplan(): IfcExtract {
    return {
      schema: 'IFC4',
      projectName: 'Test',
      // Lageplan auf Höhe des UG – im IFC oft vor oder nach dem UG einsortiert
      storeys: [
        { name: 'Lageplan', elevation: -2.5, expressId: 9 },
        { name: 'UG', elevation: -2.5, expressId: 1 },
        { name: 'EG', elevation: 0, expressId: 2 },
      ],
      spaces: [],
      elements: [
        part('IFCWALL', 1, ring(-2.5, 0)),
        part('IFCWALL', 2, ring(0, 3)),
        { ...part('IFCSLAB', 0, box(10, 0, 13, 8, -0.3, -0.1)), name: 'Zufahrt Rasengitter' },
        { ...part('IFCSLAB', 0, box(-4, 0, 0, 5, -0.25, -0.05)), name: 'Terrasse' },
        { ...part('IFCSLAB', 0, box(30, 0, 40, 10, -0.2, 0)), name: 'Rasen Nachbar' },
        { ...part('IFCSITE', -1, box(0, 8, 10, 12, -0.4, -0.2)), name: 'Gelände' },
      ],
      offset: { x: 0, y: 0 },
    };
  }

  it('wird kein Gebäudegeschoss, seine Bauteile und das Gelände werden Lageplan-Flächen', () => {
    const r = buildFromIfc(mitLageplan(), { rooms: false, outlines: true, roof: false, wohnflaeche: false });
    expect(r.storeys.map((s) => s.name)).toEqual(['UG', 'EG']);
    // UG-Höhe bis zum EG, nicht 0 wegen des Lageplans auf gleicher Kote
    expect(r.storeys[0].hoehe).toBeCloseTo(2.5, 6);
    const f = r.lageplan!.flaechen;
    const byName = (n: string) => f.find((s) => s.name === n)!;
    expect(byName('Zufahrt Rasengitter')).toMatchObject({ nutzung: 'zufahrt', versiegelung: 'teil' });
    expect(byName('Terrasse')).toMatchObject({ nutzung: 'terrasse', versiegelung: 'voll' });
    expect(byName('Terrasse').hoehe).toBeCloseTo(-0.05, 3);
    expect(byName('Gelände')).toBeDefined();
    // ohne Verbindung zum Gebäude: Nachbar
    expect(byName('Rasen Nachbar')).toMatchObject({ nachbar: true, versiegelung: 'gruen' });
    expect(byName('Zufahrt Rasengitter').nachbar).toBeFalsy();
    expect(r.report.some((z) => z.includes('Lageplan: 4 Flächen übernommen') && z.includes('Nachbargrundstück'))).toBe(true);
  });

  it('übernimmt Geländeelemente (IfcGeographicElement) auch aus dem UG – einzeln, mit eigenem Namen', () => {
    const x = mitLageplan();
    // Archicad: Freiflächen als IfcGeographicElement, nach der Höhe dem UG zugeordnet
    x.elements.push(
      { ...part('IFCGEOGRAPHICELEMENT', 1, box(0, -6, 6, 0, -0.3, -0.1)), name: 'Pflaster vollversiegelt' },
      { ...part('IFCGEOGRAPHICELEMENT', 1, box(6, -6, 13, 0, -0.3, -0.1)), name: 'Schotterrasen teilversiegelt' },
      { ...part('IFCGEOGRAPHICELEMENT', 1, box(-4, -6, 0, 0, -0.3, -0.1)), name: 'Rasen' },
    );
    const r = buildFromIfc(x, { rooms: false, outlines: true, roof: false, wohnflaeche: false });
    const f = r.lageplan!.flaechen;
    const byName = (n: string) => f.find((s) => s.name === n)!;
    // aneinandergrenzend, aber getrennt übernommen
    expect(byName('Pflaster vollversiegelt')).toMatchObject({ versiegelung: 'voll' });
    expect(byName('Schotterrasen teilversiegelt')).toMatchObject({ versiegelung: 'teil' });
    expect(byName('Rasen')).toMatchObject({ versiegelung: 'gruen', nutzung: 'garten' });
    expect(polygonArea(byName('Pflaster vollversiegelt').points)).toBeCloseTo(36, 3);
    expect(f).toHaveLength(7);
    expect(r.report.some((z) => z.includes('3 Geländeelemente aus anderen Geschossen'))).toBe(true);
    // das UG bleibt, wie es war: Umriss nur aus den Wänden
    const ug = r.storeys[0].shapes.filter((s) => s.kind === 'outline');
    expect(ug).toHaveLength(1);
    expect(polygonArea(ug[0].points)).toBeCloseTo(80, 1);
  });
});

/** Modell mit Zonen in EG und OG (für Wohnfläche, Wohnung, Nutzungsgruppen) */
function mitZonen(zonen: { name: string; longName: string; storey: number; netFloorArea?: number; kategorie?: string; box?: [number, number, number, number] }[]): IfcExtract {
  return {
    schema: 'IFC4',
    projectName: 'Test',
    storeys: [
      { name: 'EG', elevation: 0, expressId: 1 },
      { name: 'OG', elevation: 3, expressId: 2 },
    ],
    spaces: zonen.map((z, i) => {
      const [x0, y0, x1, y1] = z.box ?? [0.3 + i * 2, 0.3, 0.3 + i * 2 + 1.8, 3];
      const z0 = z.storey * 3;
      return {
        expressId: 100 + i,
        globalId: `Z${i}`,
        name: z.name,
        longName: z.longName,
        storey: z.storey,
        tris: Float32Array.from(box(x0, y0, x1, y1, z0, z0 + 2.5)),
        netFloorArea: z.netFloorArea,
        kategorie: z.kategorie,
      };
    }),
    elements: [part('IFCWALL', 0, ring(0, 3)), part('IFCWALL', 1, ring(3, 6))],
    offset: { x: 0, y: 0 },
  };
}

describe('IFC-Import: Wohnung (F-02/FR-15)', () => {
  const zonen = [
    { name: '0.01', longName: 'Wohnen', storey: 0 },
    { name: '1.01', longName: 'Schlafen', storey: 1, kategorie: 'WE 02' },
  ];
  const wohnungen = (o: Parameters<typeof buildFromIfc>[1]) => buildFromIfc(mitZonen(zonen), o).storeys.flatMap((s) => s.shapes.flatMap((x) => (x.kind === 'room' ? [x.wofl.wohnung] : [])));
  const basis = { rooms: true, outlines: false, roof: false, wohnflaeche: true };

  it('Vorgabe: eine Wohnung für alle Geschosse', () => {
    expect(wohnungen(basis)).toEqual(['WE 01', 'WE 01']);
    expect(wohnungen({ ...basis, wohnung: 'eine', wohnungName: 'Haus' })).toEqual(['Haus', 'Haus']);
  });

  it('je Geschoss mit Hinweis im Bericht; aus der Zonenkategorie', () => {
    const r = buildFromIfc(mitZonen(zonen), { ...basis, wohnung: 'geschoss' });
    expect(r.storeys.flatMap((s) => s.shapes.flatMap((x) => (x.kind === 'room' ? [x.wofl.wohnung] : [])))).toEqual(['EG', 'OG']);
    expect(r.report.some((z) => /heißen wie die Geschosse/.test(z))).toBe(true);
    expect(wohnungen({ ...basis, wohnung: 'zone' })).toEqual(['', 'WE 02']);
  });
});

describe('IFC-Import: Bericht mit Ein- und Mehrzahl', () => {
  it('„1 Raum“, „2 Räume“', () => {
    const basis = { rooms: true, outlines: false, roof: false, wohnflaeche: true };
    const einer = buildFromIfc(mitZonen([{ name: '0.01', longName: 'Wohnen', storey: 0 }]), basis).report;
    expect(einer).toContain('1 Raum aus IFC-Zonen übernommen.');
    const zwei = buildFromIfc(
      mitZonen([
        { name: '0.01', longName: 'Wohnen', storey: 0 },
        { name: '1.01', longName: 'Schlafen', storey: 1 },
      ]),
      basis,
    ).report;
    expect(zwei).toContain('2 Räume aus IFC-Zonen übernommen.');
  });

  it('„1 Dachbauteil“', () => {
    const r = buildFromIfc(extract(false), { rooms: false, outlines: true, roof: true, wohnflaeche: false });
    expect(r.report).toContain('Dach aus 1 Dachbauteil übernommen (BRI bis zur Dachhaut).');
  });
});

describe('IFC-Import: normative Korrekturen (FR-02, FR-06, FR-16, FR-17)', () => {
  it('Nutzungsgruppe nach DIN 277:2021-08 (FR-06)', async () => {
    const { guessNutzung } = await import('./ifcImport');
    expect(guessNutzung('Abstellraum')).toBe('NUF7');
    expect(guessNutzung('Garage')).toBe('NUF7');
    expect(guessNutzung('Galerie')).toBe('NUF1');
    expect(guessNutzung('HWR')).toBe('NUF7');
    expect(guessNutzung('Lager')).toBe('NUF4');
    expect(guessNutzung('Flur')).toBe('VF');
  });

  it('Balkon wird S (FR-02); Abzug aus IFC-Nettofläche, Ausreißer im Bericht (FR-16)', () => {
    // Zonen 1,8 × 2,7 m = 4,86 m²
    const r = buildFromIfc(
      mitZonen([
        { name: '0.01', longName: 'Wohnen', storey: 0, netFloorArea: 4.86 * 0.97 },
        { name: '0.02', longName: 'Kind', storey: 0, netFloorArea: 4.86 * 0.95 },
        { name: '0.03', longName: 'Balkon', storey: 0 },
      ]),
      { rooms: true, outlines: false, roof: false, wohnflaeche: true },
    );
    const raeume = r.storeys[0].shapes.filter((s) => s.kind === 'room');
    expect(raeume.map((x) => x.umschliessung)).toEqual(['R', 'R', 'S']);
    expect(raeume[0].bemerkung).toMatch(/Abzug aus IFC-Nettofläche 3/);
    expect(r.report.some((z) => /Abzug aus der IFC-Nettofläche übernommen/.test(z))).toBe(true);
    expect(r.report.find((z) => /deutlich abseits von 3 %/.test(z))).toMatch(/0\.02 Kind 5/);
  });

  it('Geschoss ohne Wände (Dachspitze) → Hinweis „ohne BGF übernommen“ (FR-17)', () => {
    const r = buildFromIfc(extract(true), { rooms: false, outlines: true, roof: false, wohnflaeche: false });
    expect(r.report.some((z) => /Geschoss Spitzboden ohne BGF übernommen.*BGF-Umriss ergänzen/.test(z))).toBe(true);
  });
});

describe('IFC-Import: Geschosshöhe bei Geschossen nebeneinander', () => {
  const wand = (storey: number, x0: number, x1: number, z0: number, z1: number) =>
    part('IFCWALL', storey, [...box(x0, 0, x1, 0.3, z0, z1), ...box(x0, 9.7, x1, 10, z0, z1), ...box(x0, 0.3, x0 + 0.3, 9.7, z0, z1), ...box(x1 - 0.3, 0.3, x1, 9.7, z0, z1)]);
  const einlesen = (geschosse: [string, number][], elements: IfcMeshPart[]) => {
    const x: IfcExtract = { ...extract(false), storeys: geschosse.map(([name, elevation], i) => ({ name, elevation, expressId: i + 1 })), elements };
    const r = buildFromIfc(x, { rooms: false, outlines: true, roof: false, wohnflaeche: false });
    return { hoehen: Object.fromEntries(r.storeys.map((s) => [s.name, s.hoehe])), teil: r.report.filter((z) => z.includes('teilweise ein anderes Geschoss')) };
  };
  const hoehen = (geschosse: [string, number][], elements: IfcMeshPart[]) => einlesen(geschosse, elements).hoehen;

  it('Anbau daneben mit +0,30 m: das EG bleibt geschosshoch (nicht 0,30 m)', () => {
    expect(
      hoehen(
        [
          ['EG', 0],
          ['Anbau', 0.3],
        ],
        [wand(0, 0, 10, 0, 3), wand(1, 10, 16, 0.3, 3.3)],
      ),
    ).toEqual({ EG: 3, Anbau: 3 });
  });

  it('Garage daneben auf −0,15 m; das OG liegt nur über dem Haus', () => {
    expect(
      hoehen(
        [
          ['Garage', -0.15],
          ['EG', 0],
          ['OG', 2.9],
        ],
        [wand(0, 10, 16, -0.15, 2.6), wand(1, 0, 10, 0, 2.7), wand(2, 0, 10, 2.9, 5.4)],
      ),
    ).toEqual({ Garage: 2.75, EG: 2.9, OG: 2.5 });
  });

  it('Das OG ragt nur etwas über die Garage: es ist kein Geschoss über der Garage', () => {
    // Überdeckung 1 m von 6 m Garagenbreite: vorher Garagenhöhe 3,05 m (Abstand zum OG) statt Wandhöhe
    expect(
      hoehen(
        [
          ['Garage', -0.15],
          ['EG', 0],
          ['OG', 2.9],
        ],
        [wand(0, 10, 16, -0.15, 2.6), wand(1, 0, 10, 0, 2.7), wand(2, 0, 11, 2.9, 5.4)],
      ),
    ).toEqual({ Garage: 2.75, EG: 2.9, OG: 2.5 });
  });

  it('Gegenprobe: niedriger Kriechkeller unter dem EG endet am EG, Dachspitze ohne Wände über dem DG zählt', () => {
    expect(
      hoehen(
        [
          ['Kriechkeller', -1.2],
          ['EG', 0],
          ['Dachspitze', 2.8],
        ],
        [wand(0, 0, 10, -1.2, -0.2), wand(1, 0, 10, 0, 4)],
      ),
    ).toMatchObject({ Kriechkeller: 1.2, EG: 2.8 });
  });

  it('Galerie über einem Teil des EG: Höhe aus den Wänden, mit Zeile im Bericht', () => {
    const r = einlesen(
      [
        ['EG', 0],
        ['Galerie', 2.5],
      ],
      [wand(0, 0, 10, 0, 5), wand(1, 0, 2, 2.5, 5)],
    );
    expect(r.hoehen.EG).toBe(5);
    expect(r.teil).toHaveLength(1);
    expect(r.teil[0]).toMatch(/^EG: .*Galerie über 20 %.*Geschosshöhe 5,00 m.*prüfen/);
  });

  it('Podest auf +1,20 m unter dem OG: Höhe bis zum OG, mit Zeile im Bericht', () => {
    const r = einlesen(
      [
        ['EG', 0],
        ['Podest', 1.2],
        ['OG', 3],
      ],
      [wand(0, 0, 10, 0, 2.7), wand(1, 0, 2, 1.2, 2.7), wand(2, 0, 10, 3, 5.7)],
    );
    expect(r.hoehen.EG).toBe(3);
    expect(r.teil).toHaveLength(1);
    expect(r.teil[0]).toContain('Podest über 20 %');
  });

  it('Gegenprobe: normales OG und Kriechkeller ohne Berichtszeile; kleines Haus auf großer Tiefgarage und OG in zwei Hälften bis zum Fußboden', () => {
    const og = einlesen(
      [
        ['Kriechkeller', -1.2],
        ['EG', 0],
        ['OG', 3],
      ],
      [wand(0, 0, 10, -1.2, -0.2), wand(1, 0, 10, 0, 2.7), wand(2, 0, 10, 3, 5.7)],
    );
    expect(og.hoehen).toMatchObject({ Kriechkeller: 1.2, EG: 3 });
    expect(og.teil).toEqual([]);
    expect(
      hoehen(
        [
          ['TG', -3],
          ['EG', 0],
        ],
        [wand(0, 0, 30, -3, -0.3), wand(1, 0, 10, 0, 2.7)],
      ).TG,
    ).toBe(3);
    expect(
      hoehen(
        [
          ['EG', 0],
          ['OG links', 3],
          ['OG rechts', 3.01],
        ],
        [wand(0, 0, 20, 0, 2.7), wand(1, 0, 9, 3, 5.7), wand(2, 11, 20, 3.01, 5.7)],
      ).EG,
    ).toBe(3);
  });

  it('leere Zwischenebene ohne Grundriss (z. B. Podesthöhe) zählt nicht, wenn die Wände bis zum OG reichen', () => {
    expect(
      hoehen(
        [
          ['EG', 0],
          ['Zwischenebene', 2],
          ['OG', 3],
        ],
        [wand(0, 0, 10, 0, 2.7), wand(1, 0, 10, 3, 5.7)].map((e, i) => ({ ...e, storey: i * 2 })),
      ).EG,
    ).toBe(3);
  });
});

/**
 * Alle bisher strittigen Lagen auf einen Blick. Jede Änderung an geschossHoehe muss ALLE Zeilen erfüllen – mehrfach wurde ein
 * Fall gegen einen anderen getauscht. Geschoss: [Name, Fußboden, von x, bis x, Oberkante der Wände]; ohne x = ohne Bauteile.
 * Haustiefe 10 m, Fläche also 10 × Breite. hinweis: Text der Berichtszeile zu `ziel`, null = keine.
 */
describe('IFC-Import: Geschosshöhe – Tabelle aller Lagen', () => {
  type Lage = [name: string, kote: number, x0?: number, x1?: number, wandOben?: number];
  const wand = (storey: number, x0: number, x1: number, z0: number, z1: number) =>
    part('IFCWALL', storey, [...box(x0, 0, x1, 0.3, z0, z1), ...box(x0, 9.7, x1, 10, z0, z1), ...box(x0, 0.3, x0 + 0.3, 9.7, z0, z1), ...box(x1 - 0.3, 0.3, x1, 9.7, z0, z1)]);
  const importieren = (lagen: Lage[], dazu: IfcMeshPart[] = []) =>
    buildFromIfc(
      {
        ...extract(false),
        storeys: lagen.map(([name, elevation], i) => ({ name, elevation, expressId: i + 1 })),
        elements: [...lagen.flatMap(([, kote, x0, x1, oben], i) => (x0 === undefined ? [] : [wand(i, x0, x1!, kote, oben!)])), ...dazu],
      },
      { rooms: false, outlines: true, roof: false, wohnflaeche: false },
    );
  const EG: Lage = ['EG', 0, 0, 10, 2.7];
  const OG: Lage = ['OG', 3, 0, 10, 5.7];
  const DG: Lage = ['DG', 3, 0, 10, 4];
  const TRAUFE: Lage = ['Traufe', 4, 0, 0.6, 5.4];
  const kk = (breite: number, oben = -0.2): Lage => ['KK', -1.2, 0, breite, oben];

  const faelle: [fall: string, lagen: Lage[], ziel: string, hoehe: number, hinweis: string | null][] = [
    // Kriechkeller: endet am EG
    ['Kriechkeller = EG, mit OG', [kk(10), EG, OG], 'KK', 1.2, null],
    ['Kriechkeller = EG, ohne OG', [kk(10), EG], 'KK', 1.2, null],
    ['Kriechkeller 106 zu 100 m², mit OG', [kk(10.6), EG, OG], 'KK', 1.2, 'EG über 94 %'],
    ['Kriechkeller 106 zu 100 m², ohne OG', [kk(10.6), EG], 'KK', 1.2, 'EG über 94 %'],
    ['Kriechkeller 120 zu 100 m², mit OG', [kk(12), EG, OG], 'KK', 1.2, 'EG über 83 %'],
    ['Kriechkeller 120 zu 100 m², ohne OG', [kk(12), EG], 'KK', 1.2, 'EG über 83 %'],
    ['Kriechkeller 120, EG 100, OG 50 m²', [kk(12), EG, ['OG', 3, 0, 5, 5.7]], 'KK', 1.2, 'EG über 83 %'],
    ['Kriechkeller mehr als doppelt so groß wie das EG, mit OG', [kk(25), EG, OG], 'KK', 1.2, 'EG über 40 %'],
    ['Kriechkeller mehr als doppelt so groß wie das EG, ohne OG', [kk(25), EG], 'KK', 1.2, 'EG über 40 %'],
    ['Kriechkeller doppelt so groß, OG kragt über das EG aus', [kk(25), EG, ['OG', 3, 0, 20, 5.7]], 'KK', 1.2, 'EG über 40 %'],
    ['Kriechkeller mit niedrigen Streifen (0,30 m) statt Wänden', [kk(12, -0.9), EG, OG], 'KK', 1.2, 'EG über 83 %'],
    ['Kriechkeller, Terrasse auf −0,15 m daneben', [kk(12), ['Terrasse', -0.15, 10, 12, 0.8], EG, OG], 'KK', 1.2, 'Terrasse über 17 %'],
    ['Kriechkeller nur unter einem Teil des EG', [kk(4), EG, OG], 'KK', 1.2, null],
    ['Wände bis Oberkante Fußboden EG (+0,10 m)', [kk(12, 0.1), EG, OG], 'KK', 1.2, 'EG über 83 %'],
    ['EG über dem Kriechkeller', [kk(12), EG, OG], 'EG', 3, null],
    // mehrdeutig: Außenwände laufen vom Kriechkeller bis zum OG durch
    ['Kriechkeller = EG, Außenwände laufen durch', [kk(10, 2.7), EG, OG], 'KK', 1.2, 'reichen aber darüber hinaus'],
    ['Kriechkeller = EG, Außenwände laufen durch: andere Höhe im Bericht', [kk(10, 2.7), EG, OG], 'KK', 1.2, 'bitte prüfen (bis zur Oberkante der Wände wären es 3,90 m)'],
    ['Kriechkeller 120 m², Außenwände laufen durch', [kk(12, 2.7), EG, OG], 'KK', 4.2, 'bis zum Fußboden „EG“ wären es 1,20 m'],
    // Podest: Wände des EG reichen darüber hinaus
    ['Podest 20 % auf +1,20 m, mit OG', [EG, ['Podest', 1.2, 0, 2, 2.7], OG], 'EG', 3, 'Podest über 20 %'],
    ['Podest 20 % auf +1,20 m, ohne OG', [EG, ['Podest', 1.2, 0, 2, 2.7]], 'EG', 2.7, 'Podest über 20 %'],
    ['Podest 60 % auf +1,20 m, mit OG', [EG, ['Podest', 1.2, 0, 6, 2.7], OG], 'EG', 3, 'Podest über 60 %'],
    ['Podest 60 % auf +1,20 m, ohne OG', [EG, ['Podest', 1.2, 0, 6, 2.7]], 'EG', 2.7, 'Podest über 60 %'],
    ['Podest 90 % auf +0,45 m, mit OG', [EG, ['Podest', 0.45, 0, 9, 2.7], OG], 'EG', 3, 'Podest über 90 %'],
    // Galerie
    [
      'Galerie 20 % auf +2,50 m, Luftraum bis 5,00 m',
      [
        ['EG', 0, 0, 10, 5],
        ['Galerie', 2.5, 0, 2, 5],
      ],
      'EG',
      5,
      'Galerie über 20 %',
    ],
    [
      'Galerie 30 %, darüber OG',
      [
        ['EG', 0, 0, 10, 5],
        ['Galerie', 2.5, 0, 3, 5],
        ['OG', 5.3, 0, 10, 8],
      ],
      'EG',
      5.3,
      'Galerie über 30 %',
    ],
    [
      'Galerie 60 %: überwiegend, gilt als Geschoss darüber',
      [
        ['EG', 0, 0, 10, 5],
        ['Galerie', 2.5, 0, 6, 5],
      ],
      'EG',
      2.5,
      'Galerie über 60 %',
    ],
    [
      'Galerie 60 %: die Höhe bis Oberkante Wände steht im Bericht',
      [
        ['EG', 0, 0, 10, 5],
        ['Galerie', 2.5, 0, 6, 5],
      ],
      'EG',
      2.5,
      'bitte prüfen (bis zur Oberkante der Wände wären es 5,00 m)',
    ],
    // Drempel des DG, Gaubenwände auf einer Ebene „Traufe“: kein Kriechkeller
    ['Gaube auf Traufe, Spitzboden über 40 %', [EG, DG, TRAUFE, ['Spitzboden', 5.6, 3, 7, 7]], 'DG', 2.6, 'Traufe über 6 %'],
    ['Gaube auf Traufe, Spitzboden über 60 %', [EG, DG, TRAUFE, ['Spitzboden', 5.6, 2, 8, 7]], 'DG', 2.6, 'Traufe über 6 %'],
    ['Gaube auf Traufe, Spitzboden über dem ganzen DG', [EG, DG, TRAUFE, ['Spitzboden', 5.6, 0, 10, 7]], 'DG', 2.6, 'Traufe über 6 %'],
    ['Kriechkeller neben einem tieferen Keller, EG viel kleiner', [['Keller', -2.8, 25, 35, -0.2], kk(25), EG, OG], 'KK', 1.2, 'EG über 40 %'],
    [
      'Gaube auf Traufe, EG in drei Teilen gezeichnet',
      [['EG 1', 0, 0, 3.4, 2.7], ['EG 2', 0, 3.4, 6.7, 2.7], ['EG 3', 0, 6.7, 10, 2.7], DG, TRAUFE, ['Spitzboden', 5.6, 3, 7, 7]], // prettier-ignore
      'DG',
      2.6,
      'Traufe über 6 %',
    ],
    ['Kriechkeller mit gemeinsamer Trennwand zu einem Teilkeller', [['Keller', -2.8, 24.6, 35, -0.2], kk(25), EG, OG], 'KK', 1.2, 'EG über 40 %'],
    ['Kriechkeller über einem Geschoss „Fundament“', [['Fundament', -1.8, 0, 25, -1.2], kk(25), EG, OG], 'KK', 1.2, 'EG über 40 %'],
    // Splitlevel: halbgeschossig versetzt nebeneinander
    [
      'Splitlevel, untere Hälfte',
      [
        ['EG links', 0, 0, 10, 2.6],
        ['EG rechts', 1.4, 10, 20, 4],
        ['OG links', 2.9, 0, 10, 5.5],
        ['OG rechts', 4.3, 10, 20, 7],
      ],
      'EG links',
      2.9,
      null,
    ],
    [
      'Splitlevel, obere Hälfte',
      [
        ['EG links', 0, 0, 10, 2.6],
        ['EG rechts', 1.4, 10, 20, 4],
        ['OG links', 2.9, 0, 10, 5.5],
        ['OG rechts', 4.3, 10, 20, 7],
      ],
      'EG rechts',
      2.9,
      null,
    ],
    // Tiefgarage, Anbau
    ['Tiefgarage dreimal so groß wie das EG, ohne OG', [['TG', -3, 0, 30, -0.3], EG], 'TG', 3, 'EG über 33 %'],
    ['Tiefgarage dreimal so groß wie das EG, mit OG', [['TG', -3, 0, 30, -0.3], EG, OG], 'TG', 3, 'EG über 33 %'],
    ['Tiefgarage = EG', [['TG', -2.6, 0, 10, -0.3], EG], 'TG', 2.6, null],
    ['Anbau daneben auf +0,30 m', [EG, ['Anbau', 0.3, 10, 16, 3]], 'EG', 2.7, null],
    // Ebenen ohne Bauteile
    [
      'Bezugsebene „Traufe“ über dem Drempel des DG',
      [
        ['DG', 3, 0, 10, 4],
        ['Traufe', 4],
      ],
      'DG',
      3,
      null,
    ],
    [
      'Dachspitze ohne Wände',
      [
        ['DG', 3, 0, 10, 4.2],
        ['Spitzboden', 5.5],
      ],
      'DG',
      2.5,
      null,
    ],
    ['oberstes Geschoss mit Drempel: Vorgabe 3 m', [['DG', 3, 0, 10, 4]], 'DG', 3, null],
  ];

  it.each(faelle)('%s', (_, lagen, ziel, hoehe, hinweis) => {
    const r = importieren(lagen);
    expect(r.storeys.find((s) => s.name === ziel)!.hoehe).toBeCloseTo(hoehe, 6);
    const zeilen = r.report.filter((z) => z.startsWith(`${ziel}: `) && z.includes('bitte prüfen'));
    expect(zeilen).toHaveLength(hinweis === null ? 0 : 1);
    if (hinweis !== null) expect(zeilen[0]).toContain(hinweis);
  });

  it('Schornstein aus dem Kriechkeller bis übers Dach ändert nichts', () => {
    const r = importieren([kk(12), EG, OG], [part('IFCWALL', 0, box(4, 4, 4.5, 4.5, -1.2, 8))]);
    expect(r.storeys[0].hoehe).toBeCloseTo(1.2, 6);
  });

  it('Schornstein im EG mit Galerie über 60 %: die Oberkante im Bericht ist die der Wände', () => {
    const r = importieren(
      [
        ['EG', 0, 0, 10, 5],
        ['Galerie', 2.5, 0, 6, 5],
      ],
      [part('IFCWALL', 0, box(4, 4, 4.5, 4.5, 0, 9))],
    );
    expect(r.report.find((z) => z.startsWith('EG: '))).toContain('wären es 5,00 m');
  });

  it('Glasfassade über niedriger Brüstung: Stützen und Fenster zählen mit, das Podest bleibt ein Podest', () => {
    const r = importieren([['EG', 0, 0, 10, 0.9], ['Podest', 1.2, 0, 6, 2.7], OG], [part('IFCWINDOW', 0, box(0, 0, 10, 0.3, 0.9, 2.7)), part('IFCWINDOW', 0, box(0, 9.7, 10, 10, 0.9, 2.7))]);
    expect(r.storeys[0].hoehe).toBeCloseTo(3, 6);
  });

  it('BRI: Kriechkeller 120 m² unter EG und OG 100 m² (Beispiel des Prüfers)', () => {
    const p = createProject();
    p.storeys = importieren([kk(12), EG, OG]).storeys;
    // 120 × 1,20 + 100 × 3,00 + 100 × 2,70
    expect(computeProject(p).total.bri.total).toBeCloseTo(714, 1);
  });
});
