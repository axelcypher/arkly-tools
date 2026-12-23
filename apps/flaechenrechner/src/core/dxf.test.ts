import { describe, expect, it } from 'vitest';
import { vectorSegmentGrid } from './background';
import { cleanMtext, importDxf } from './dxf';
import { parseProject, serializeProject } from '@core/serialize';
import { createProject } from '@core/model';

const g = (...pairs: (string | number)[]) => pairs.map(String).join('\n');

function dxf(): string {
  return [
    g(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC'),
    g(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 0, 'LAYER', 2, 'WAND', 62, 7, 70, 0, 0, 'LAYER', 2, 'MOEBEL', 62, -3, 70, 0, 0, 'ENDTAB', 0, 'ENDSEC'),
    g(0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 8, '0', 2, 'TISCH', 70, 0, 10, 0, 20, 0, 30, 0, 3, 'TISCH', 0, 'LINE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 1000, 21, 0, 31, 0, 0, 'ENDBLK', 0, 'ENDSEC'),
    g(
      0, 'SECTION', 2, 'ENTITIES',
      0, 'LINE', 8, 'WAND', 10, 0, 20, 0, 30, 0, 11, 4000, 21, 0, 31, 0,
      0, 'ARC', 8, 'WAND', 10, 0, 20, 0, 30, 0, 40, 1000, 50, 0, 51, 90,
      0, 'TEXT', 8, 'WAND', 10, 100, 20, 200, 30, 0, 40, 250, 1, 'Küche',
      0, 'INSERT', 8, 'MOEBEL', 2, 'TISCH', 10, 2000, 20, 1000, 30, 0, 50, 90,
      0, 'ENDSEC', 0, 'EOF',
    ),
  ].join('\n');
}

describe('DXF-Import', () => {
  it('liest Linien, Bögen, Texte und Blöcke mit Einheit mm', () => {
    const r = importDxf(dxf(), 'test.dxf');
    const bg = r.background;
    expect(r.unitDetected).toBe(true);
    expect(bg.scale).toBe(0.001);
    expect(bg.layers.map((l) => l.name)).toEqual(['WAND', 'MOEBEL']);
    // ausgeschalteter Layer (negative Farbe) ist unsichtbar
    expect(bg.layers[1].visible).toBe(false);
    const line = bg.polylines[0];
    expect(line.pts).toEqual([0, 0, 4000, 0]);
    expect(bg.polylines[1].arc).toBe(true);
    // Block um 90° gedreht an (2000, 1000): Linie (0,0)-(1000,0) → (2000,1000)-(2000,2000), y gespiegelt
    const tisch = bg.polylines[2];
    expect(tisch.layer).toBe(1);
    expect(tisch.pts[0]).toBeCloseTo(2000);
    expect(tisch.pts[1]).toBeCloseTo(-1000);
    expect(tisch.pts[2]).toBeCloseTo(2000);
    expect(tisch.pts[3]).toBeCloseTo(-2000);
    expect(bg.texts[0]).toMatchObject({ text: 'Küche', h: 250, x: 100, y: -200 });
  });

  it('liefert Segmente in Metern und lässt Bögen optional weg', () => {
    const bg = importDxf(dxf(), 'test.dxf').background;
    bg.layers[1].visible = true;
    const all = vectorSegmentGrid(bg);
    const noArcs = vectorSegmentGrid(bg, { skipArcs: true });
    expect(noArcs.count).toBe(2);
    expect(all.count).toBeGreaterThan(10);
    expect(noArcs.seg(0)).toEqual([0, 0, 4, 0]);
  });

  /** Zeichnung aus einzelnen Elementen; Block T = Linie (0,0)–(100,50) */
  const zeichnung = (...elemente: (string | number)[]) =>
    [
      g(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC'),
      g(0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 8, '0', 2, 'T', 70, 0, 10, 0, 20, 0, 30, 0, 3, 'T', 0, 'LINE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 100, 21, 50, 31, 0, 0, 'ENDBLK', 0, 'ENDSEC'),
      g(0, 'SECTION', 2, 'ENTITIES', ...elemente, 0, 'ENDSEC', 0, 'EOF'),
    ].join('\n');
  const plan = (...elemente: (string | number)[]) => importDxf(zeichnung(...elemente), 't.dxf').background;
  const spiegel = [210, 0, 220, 0, 230, -1];
  const grenzen = (pts: number[]) => {
    const x = pts.filter((_, i) => i % 2 === 0);
    const y = pts.filter((_, i) => i % 2 === 1);
    return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)].map((v) => Math.round(v));
  };

  it('gespiegelte Elemente (Normale 0,0,−1) liegen an −x; Gegenprobe ohne und mit Normale 0,0,1', () => {
    const bogen = [0, 'ARC', 8, 'A', 10, 1000, 20, 0, 30, 0, 40, 100, 50, 0, 51, 90];
    // Viertel rechts oben → gespiegelt links oben um (−1000, 0)
    expect(grenzen(plan(...bogen, ...spiegel).polylines[0].pts)).toEqual([-1100, -1000, -100, 0]);
    expect(grenzen(plan(...bogen).polylines[0].pts)).toEqual([1000, 1100, -100, 0]);
    expect(grenzen(plan(...bogen, 210, 0, 220, 0, 230, 1).polylines[0].pts)).toEqual([1000, 1100, -100, 0]);

    const lw = [0, 'LWPOLYLINE', 8, 'A', 90, 2, 70, 0, 10, 10, 20, 0, 10, 30, 20, 5];
    expect(plan(...lw, ...spiegel).polylines[0].pts).toEqual([-10, 0, -30, -5]);
    // Bogensegment (bulge 1 = Halbkreis): im gespiegelten Element nach derselben Seite wie dort gezeichnet
    const halb = [0, 'LWPOLYLINE', 8, 'A', 90, 2, 70, 0, 10, 0, 20, 0, 42, 1, 10, 100, 20, 0];
    expect(grenzen(plan(...halb).polylines[0].pts)).toEqual([0, 100, 0, 50]);
    expect(grenzen(plan(...halb, ...spiegel).polylines[0].pts)).toEqual([-100, 0, 0, 50]);

    // CIRCLE und TEXT: die Normale liefert der Parser nicht selbst
    expect(grenzen(plan(0, 'CIRCLE', 8, 'A', 10, 500, 20, 0, 30, 0, 40, 100, ...spiegel).polylines[0].pts)).toEqual([-600, -400, -100, 100]);
    expect(plan(0, 'TEXT', 8, 'A', 10, 500, 20, 20, 30, 0, 40, 25, 1, 'Bad', ...spiegel).texts[0]).toMatchObject({ x: -500, y: -20 });
    // LINE steht in Weltkoordinaten: trotz Normale nicht gespiegelt; ebenso das nächste Element nach einem gespiegelten
    const beide = plan(0, 'CIRCLE', 8, 'A', 10, 500, 20, 0, 30, 0, 40, 100, ...spiegel, 0, 'LINE', 8, 'A', 10, 1, 20, 0, 30, 0, 11, 9, 21, 0, 31, 0, ...spiegel, 0, 'CIRCLE', 8, 'A', 10, 500, 20, 0, 30, 0, 40, 100);
    expect(beide.polylines[1].pts).toEqual([1, 0, 9, 0]);
    expect(grenzen(beide.polylines[2].pts)).toEqual([400, 600, -100, 100]);
  });

  it('Ellipsenbogen mit Normale 0,0,−1: Mittelpunkt und Achse in Weltkoordinaten, Umlauf andersherum', () => {
    const viertel = [0, 'ELLIPSE', 8, 'A', 10, 1000, 20, 0, 30, 0, 11, 100, 21, 0, 31, 0, 40, 0.5, 41, 0, 42, Math.PI / 2];
    expect(grenzen(plan(...viertel).polylines[0].pts)).toEqual([1000, 1100, -50, 0]);
    expect(grenzen(plan(...viertel, ...spiegel).polylines[0].pts)).toEqual([1000, 1100, 0, 50]);
  });

  it('gespiegelter Block: Einfügepunkt und Drehung gelten im gespiegelten System', () => {
    expect(plan(0, 'INSERT', 8, 'A', 2, 'T', 10, 1000, 20, 0, 30, 0, ...spiegel).polylines[0].pts).toEqual([-1000, 0, -1100, -50]);
    // um 90° gedreht: (100,50) → (−50,100), am Punkt (950,100), gespiegelt (−950,100)
    expect(plan(0, 'INSERT', 8, 'A', 2, 'T', 10, 1000, 20, 0, 30, 0, 50, 90, ...spiegel).polylines[0].pts).toEqual([-1000, 0, -950, -100]);
  });

  it('Blockraster (Spalten × Zeilen) wird vollständig wiederholt, auch gedreht und skaliert; Abstand 0 zählt einmal', () => {
    const anfang = (b: ReturnType<typeof plan>) => b.polylines.map((p) => p.pts.slice(0, 2));
    const raster = [0, 'INSERT', 8, 'A', 2, 'T', 10, 0, 20, 0, 30, 0, 70, 3, 71, 2, 44, 200, 45, 300];
    expect(anfang(plan(...raster))).toEqual([[0, 0], [200, 0], [400, 0], [0, -300], [200, -300], [400, -300]]);
    // Skalierung ändert nur den Block, Drehung auch die Rasterrichtung
    const gedreht = plan(...raster, 41, 2, 42, 2, 50, 90);
    expect(anfang(gedreht)).toEqual([[0, 0], [0, -200], [0, -400], [-300, 0], [-300, -200], [-300, -400]]);
    expect(gedreht.polylines[0].pts).toEqual([0, 0, -100, -200]);
    expect(plan(0, 'INSERT', 8, 'A', 2, 'T', 10, 0, 20, 0, 30, 0, 70, 3, 71, 2).polylines).toHaveLength(1);
  });

  it('übergroßes Blockraster: nur das erste Element, mit Hinweis', () => {
    const r = importDxf(zeichnung(0, 'INSERT', 8, 'A', 2, 'T', 10, 0, 20, 0, 30, 0, 70, 30000, 71, 30000, 44, 1, 45, 1), 't.dxf');
    expect(r.background.polylines).toHaveLength(1);
    expect(r.hinweise).toEqual([expect.stringContaining('30000 × 30000')]);
    expect(importDxf(dxf(), 'test.dxf').hinweise).toEqual([]);
  });

  it('übersteht Speichern und Laden', () => {
    const p = createProject();
    p.storeys[0].background = importDxf(dxf(), 'test.dxf').background;
    const back = parseProject(serializeProject(p));
    expect(back.storeys[0].background).toEqual(JSON.parse(JSON.stringify(p.storeys[0].background)));
  });

  it('bereinigt MTEXT-Formatierungen', () => {
    expect(cleanMtext('{\\fArial|b1;Wohnen}\\P24,5 m%%d')).toBe('Wohnen 24,5 m°');
  });
});
