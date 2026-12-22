import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { readProjectFile, writeArchive } from '@core/archive';
import type { Project } from '@core/model';
import { addDatei, createLageplanFlaeche, createOutline, createRoom, createStorey } from '@core/model';
import { rectPoints } from '@core/geometry';
import { massNachweis } from '../massNutzung';
import { projekt } from '../testdaten';
import { STATUS } from '../texte';
import { excel } from './anbindung';
import { buildSampleTemplate, exportDefault } from './excel';
import { buildGrzContext } from './exportData';

async function lesen(data: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
  return wb;
}

/** alle Zellinhalte eines Blatts als Text (Formeln als „=…“) */
function texte(ws: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  ws.eachRow((row) =>
    row.eachCell((c) => {
      const v = c.value as unknown;
      if (v && typeof v === 'object' && 'formula' in (v as object)) out.push(`=${(v as { formula: string }).formula}`);
      else if (v !== null && v !== undefined) out.push(String(v));
    }),
  );
  return out;
}

function zeileMit(ws: ExcelJS.Worksheet, text: string): number {
  let r = -1;
  ws.eachRow((row, n) => row.eachCell((c) => r < 0 && c.value === text && (r = n)));
  return r;
}

describe('GRZ-Excel', () => {
  it('Kontext: Kennzahlen, Geschosse, Lageplan und Filter', () => {
    const p = projekt();
    const ctx = buildGrzContext(p, new Date(2026, 8, 30));
    const n = massNachweis(p);
    expect(ctx.scalars['baunvo.fassung']).toBe('BauNVO 1962');
    expect(ctx.scalars['bplan.datum']).toBe('14.03.1967');
    expect(ctx.scalars.grz).toBeCloseTo(n.grz.wert!, 3);
    expect(ctx.scalars['grz.ii']).toBe('');
    expect(ctx.scalars['aufenthalt.titel']).toContain('Aufenthaltsräume');
    expect(ctx.collections.geschoss.map((g) => g.name)).toEqual(['EG', 'OG', 'DG']);
    expect(ctx.collections.geschoss.filter((g) => g.vollgeschoss === 'ja')).toHaveLength(n.vollgeschosse.anzahl);
    expect(ctx.collections.lageplan.map((l) => l.name)).toEqual(['Zufahrt', 'Terrasse']);
    // Zimmer im DG (kein Vollgeschoss) zählt vor 1990 zur Geschossfläche
    expect(ctx.collections.raum.filter((r) => ctx.filters!.gf(r)).map((r) => r.name)).toEqual(['Zimmer I']);
  });

  it('Kriechkeller mit offener Decke (BauO NW 1970): GF, Spanne und „prüfen“ wie im Nachweis', async () => {
    const p = projekt();
    const st = (name: string, e: number, h: number, breite: number) => ({ ...createStorey(name, h), elevation: e, shapes: [createOutline(rectPoints({ x: 0, y: 0 }, { x: breite, y: 10 }))] });
    p.storeys = [st('KK', -1.2, 1.2, 10.6), st('EG', 0, 3, 10), st('OG', 3, 3, 10)];
    p.lageplan = { flaechen: [] };
    p.meta.grundstueck.flaeche = 500;
    p.massNutzung = { planDatum: '1975-05-01', grz: 0.4, gfz: 0.5, gelaende: -0.2 };
    const n = massNachweis(p);
    expect([n.gf, n.gfz.flaecheMitOffenen, n.gfz.status]).toEqual([expect.closeTo(200, 6), expect.closeTo(306, 6), 'pruefen']);
    const ctx = buildGrzContext(p, new Date(2026, 8, 30));
    expect(ctx.scalars['gfz.offen.flaeche']).toBeCloseTo(306, 4);
    expect(ctx.collections.geschoss[0]).toMatchObject({ vollgeschoss: '', gf: 0, begruendung: n.geschosse[0].begruendung });
    const ws = (await lesen(await exportDefault(p, new Date(2026, 8, 30)))).getWorksheet('GRZ GFZ')!;
    const werte = (label: string) => {
      const z = zeileMit(ws, label);
      return [3, 4, 7].map((s) => {
        const v = ws.getCell(z, s).value as { result?: unknown } | number | string;
        return v && typeof v === 'object' ? v.result : v;
      });
    };
    expect(werte('GFZ')).toEqual([expect.closeTo(200, 4), expect.closeTo(0.4, 6), 'prüfen']);
    expect(werte(ctx.scalars['gfz.offen.bezeichnung'] as string).slice(0, 2)).toEqual([expect.closeTo(306, 4), expect.closeTo(0.612, 6)]);
  });

  it('Standardlayout: alle Platzhalter ersetzt, Zeilen je Geschoss, Summen über die erzeugten Zeilen', async () => {
    const p = projekt();
    const wb = await lesen(await exportDefault(p, new Date(2026, 8, 30)));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['GRZ GFZ']);
    const ws = wb.getWorksheet('GRZ GFZ')!;
    const t = texte(ws);
    expect(t.filter((x) => x.includes('{{'))).toEqual([]);
    expect(ws.headerFooter.oddFooter).toContain('GRZ-Test');
    expect(t).toContain('BauNVO 1962');
    const n = massNachweis(p);
    // Kennzahlen als Formeln aus den Zellen (Prüfer können nachrechnen), Ergebnis wie in der App
    const grzZeile = zeileMit(ws, 'GRZ');
    const grz = ws.getCell(grzZeile, 4).value as { formula: string; result: number };
    expect(grz.formula).toBe(`IF(C$12>0,C${grzZeile}/C$12,"–")`);
    expect(grz.result).toBeCloseTo(n.grz.wert!, 6);
    expect(ws.getCell(grzZeile, 5).value).toBe(0.4);
    expect((ws.getCell(grzZeile, 6).value as { formula: string; result: number }).result).toBeCloseTo(0.4 * 612.5, 6);
    expect((ws.getCell(grzZeile, 7).value as { result: string }).result).toBe('eingehalten');
    expect(ws.getCell(grzZeile, 4).numFmt).toBe('0.000');
    // Geschossfläche: drei Geschosszeilen und SUMME darüber
    const gfKopf = zeileMit(ws, 'Ermittlung');
    expect([1, 2, 3].map((i) => ws.getCell(gfKopf + i, 1).value)).toEqual(['EG', 'OG', 'DG']);
    const sum = ws.getCell(gfKopf + 4, 3).value as { formula: string; result: number };
    expect(sum.formula).toBe(`SUM(C${gfKopf + 1}:C${gfKopf + 3})`);
    expect(sum.result).toBeCloseTo(n.gf, 1);
    // Lageplan: nur eigene Flächen
    const lp = zeileMit(ws, 'Anrechnung');
    expect(ws.getCell(lp + 1, 1).value).toBe('Zufahrt');
    expect(ws.getCell(lp + 2, 1).value).toBe('Terrasse');
    // Haftungssatz nicht im Blatt für das Bauamt
    expect(t.some((x) => x.includes('Verantwortung'))).toBe(false);
  });

  it('Lageplan-Summe zählt Überlagerungen einmal (Spalte „eindeutig“), offene Spanne als eigene Zeile', async () => {
    const p = projekt();
    p.massNutzung = { ...p.massNutzung, planDatum: '2020-05-01' };
    // Garten umschließt Zufahrt und Terrasse teilweise (Überlagerung), Terrasse 1990 = „prüfen“
    p.lageplan!.flaechen.push({ ...createLageplanFlaeche(rectPoints({ x: 10, y: 0 }, { x: 20, y: 12 }), 'Garten'), nutzung: 'garten', versiegelung: 'gruen' });
    const n = massNachweis(p);
    const wb = await lesen(await exportDefault(p, new Date(2026, 8, 30)));
    const ws = wb.getWorksheet('GRZ GFZ')!;
    const lp = zeileMit(ws, 'Anrechnung');
    const sumZeile = lp + 1 + p.lageplan!.flaechen.length;
    const sumE = ws.getCell(sumZeile, 4).value as { formula: string; result: number };
    expect(sumE.formula).toBe(`SUM(D${lp + 1}:D${lp + 3})`);
    const eindeutig = n.lageplan.reduce((a, l) => a + l.flaecheEindeutig, 0);
    expect(sumE.result).toBeCloseTo(eindeutig, 1);
    expect(eindeutig).toBeLessThan(n.lageplan.reduce((a, l) => a + l.flaeche, 0) - 1);
    // angerechnet (GR II): Zufahrt voll, Terrasse („prüfen“) und Garten 0 – Summe + Hauptanlage = GR II der Kachel
    const sumA = ws.getCell(sumZeile, 6).value as { result: number };
    expect(sumA.result + n.hauptanlage).toBeCloseTo(n.grz2!.flaeche, 1);
    // offene Spanne
    const offen = zeileMit(ws, 'GRZ II mit ungeklärten Flächen („prüfen“)');
    expect(offen).toBeGreaterThan(0);
    expect((ws.getCell(offen, 4).value as { result: number }).result).toBeCloseTo(n.grz2!.mitOffenen!, 6);
  });

  it('Rechenweg (G-20): Formelzeile „135,00 m² / 612,50 m²“ und Teilflächen mit Formel Länge × Breite', async () => {
    const p = projekt();
    const wb = await lesen(await exportDefault(p, new Date(2026, 8, 30)));
    const ws = wb.getWorksheet('GRZ GFZ')!;
    const t = texte(ws);
    expect(t).toContain('GRZ = GR / FGst = 135,00 m² / 612,50 m² = 0,220');
    expect(t.some((x) => x.startsWith('GF = EG 135,00 m² + OG 135,00 m² + DG'))).toBe(true);
    const h = zeileMit(ws, 'H.1 Rechteck');
    expect(h).toBeGreaterThan(0);
    const f = ws.getCell(h, 6).value as { formula: string; result: number };
    expect(f.formula).toBe(`C${h}*D${h}*E${h}`);
    expect(f.result).toBeCloseTo(135, 6);
    expect(ws.getCell(h + 1, 2).value).toBe('1.1 Rechteck');
    expect((ws.getCell(h + 1, 6).value as { result: number }).result).toBeCloseTo(30, 6);
  });

  it('Muster-Vorlage mit Hilfeblatt; eigene Vorlage mit Block, Filter und Nachschlagen per Name', async () => {
    const muster = await lesen(await buildSampleTemplate());
    expect(muster.worksheets.map((w) => w.name)).toEqual(['GRZ GFZ', 'Platzhalter']);
    expect(texte(muster.getWorksheet('GRZ GFZ')!)).toContain('{{grz.flaeche}}');

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Eigen');
    ws.getCell('A1').value = 'GFZ {{gfz}} bei {{vollgeschosse.roemisch}} Vollgeschossen, EG {{geschoss:EG.gf}} m²';
    ws.getCell('A2').value = '{{#geschoss[!vollgeschoss]}}{{geschoss.name}}';
    ws.getCell('B3').value = '{{raum[aufenthalt].name}}';
    ws.getCell('A4').value = '{{/geschoss}}';
    ws.getCell('A5').value = '{{lageplan[teil].name}}';
    const out = await lesen(await excel.exportWithTemplate(new Uint8Array(await wb.xlsx.writeBuffer()), projekt()));
    const e = out.getWorksheet('Eigen')!;
    expect(String(e.getCell('A1').value)).toMatch(/^GFZ 0,\d+ bei II Vollgeschossen, EG 135 m²$/);
    expect(e.getCell('A2').value).toBe('DG');
    expect(e.getCell('B3').value).toBe('Zimmer I');
    expect(e.getCell('A4').value).toBe('Zufahrt');
  });

  it('Vorlage von TERRIO liegt getrennt von der Vorlage in QUADRIO im Archiv', () => {
    let p = projekt();
    p = addDatei(p, 'Flächen.xlsx', 'vorlage', new Uint8Array([80, 75, 1])).project;
    p = addDatei(p, 'GRZ.xlsx', 'vorlage-grz', new Uint8Array([80, 75, 2])).project;
    p = addDatei(p, 'GRZ neu.xlsx', 'vorlage-grz', new Uint8Array([80, 75, 3])).project;
    const back = readProjectFile(writeArchive(p, { app: 'Test' }));
    expect(back.dateien?.map((d) => `${d.art}:${d.name}`).sort()).toEqual(['vorlage-grz:GRZ neu.xlsx', 'vorlage:Flächen.xlsx']);
  });

  it('1990 mit Festsetzung nach § 20 Abs. 3 S. 2: Aufenthaltsräume im Excel wie im Nachweis (Gegenprobe ohne Festsetzung)', () => {
    const p = projekt();
    p.massNutzung = { ...p.massNutzung, planDatum: '2020-05-01', aufenthaltNichtVollgeschoss: true };
    const ctx = buildGrzContext(p, new Date(2026, 8, 30));
    expect(massNachweis(p).aufenthaltZaehlt).toBe(true);
    expect(ctx.scalars['aufenthalt.titel']).toContain('Aufenthaltsräume');
    expect(ctx.collections.raum.filter((r) => ctx.filters!.gf(r)).map((r) => r.name)).toEqual(['Zimmer I']);
    p.massNutzung = { ...p.massNutzung, aufenthaltNichtVollgeschoss: undefined };
    const ohne = buildGrzContext(p, new Date(2026, 8, 30));
    expect(ohne.scalars['aufenthalt.titel']).toBe('');
    expect(ohne.collections.raum.filter((r) => ohne.filters!.gf(r))).toEqual([]);
  });

  it('lageplan.nr passt zu teil.flaeche_nr: Nachbarflächen ohne Nummer', () => {
    const p = projekt();
    p.lageplan!.flaechen.unshift({ ...createLageplanFlaeche(rectPoints({ x: 30, y: 0 }, { x: 35, y: 5 }), 'Nachbar'), nachbar: true });
    const ctx = buildGrzContext(p, new Date(2026, 8, 30));
    expect(ctx.collections.lageplan.map((l) => [l.name, l.nr])).toEqual([
      ['Nachbar', ''],
      ['Zufahrt', 1],
      ['Terrasse', 2],
    ]);
    expect(new Set(ctx.collections.teil.map((t) => t.flaeche_nr))).toEqual(new Set(['H', '1', '2']));
  });

  /** Ergebnis der Kennzahl-Zeile mit dieser Bezeichnung (Formelergebnis oder Text) */
  const ergebnis = (ws: ExcelJS.Worksheet, bezeichnung: string) => {
    const z = zeileMit(ws, bezeichnung);
    expect(z, bezeichnung).toBeGreaterThan(0);
    const v = ws.getCell(z, 7).value as string | { result: string };
    return typeof v === 'object' ? v.result : v;
  };

  /** Kriechkeller 120 m² unter EG und OG mit je 100 m² auf 500 m² Grundstück */
  const kriechkeller = (p: Project, hoehe: number, vollgeschoss?: boolean) => {
    const st = (name: string, e: number, h: number, breite: number) => ({ ...createStorey(name, h), elevation: e, shapes: [createOutline(rectPoints({ x: 0, y: 0 }, { x: breite, y: 10 }))] });
    p.storeys = [{ ...st('KK', -1.2, hoehe, 12), vollgeschoss }, st('EG', 0, 3, 10), st('OG', 3, 3, 10)];
    p.lageplan = { flaechen: [] };
    p.meta.grundstueck.flaeche = 500;
  };

  it('Ergebnis im Excel ist das der App: eingehalten, prüfen, überschritten bei allen Kennzahlen – Standardlayout und Muster-Vorlage', async () => {
    const faelle: { name: string; aendern: (p: Project) => void; erwartet: Record<string, string> }[] = [
      // 135 m² Gebäude, offene Terrasse 15 m², Grundstück 612,50 m²
      {
        name: 'GRZ I mit Terrasse',
        aendern: (p) => (p.massNutzung = { ...p.massNutzung, planDatum: '1995-06-01', grz: 0.23, gfz: 0.5 }),
        erwartet: { 'GRZ I': 'prüfen', 'GRZ II (§ 19 Abs. 4)': 'eingehalten', GFZ: 'eingehalten' },
      },
      {
        name: 'GRZ II',
        aendern: (p) => (p.massNutzung = { ...p.massNutzung, planDatum: '1995-06-01', grz: 0.25, grzIIMax: 0.28 }),
        erwartet: { 'GRZ I': 'eingehalten', 'GRZ II (§ 19 Abs. 4)': 'prüfen' },
      },
      { name: 'GRZ überschritten', aendern: (p) => (p.massNutzung = { ...p.massNutzung, planDatum: '1995-06-01', grz: 0.2 }), erwartet: { 'GRZ I': 'überschritten' } },
      { name: 'GRZ 1962', aendern: (p) => (p.massNutzung = { ...p.massNutzung, grz: 0.23 }), erwartet: { GRZ: 'prüfen' } },
      { name: 'ohne GFZ', aendern: (p) => (p.massNutzung = { ...p.massNutzung, gfz: undefined }), erwartet: { GRZ: 'eingehalten', GFZ: 'Festsetzung fehlt' } },
      {
        // Zimmer im DG ohne die geforderte lichte Höhe: GFZ 0,441 ohne, mit ihm darüber
        name: 'GFZ mit zu prüfendem Raum',
        aendern: (p) => {
          p.massNutzung = { ...p.massNutzung, gfz: 0.46, gfAbsolut: 280 };
          p.storeys[2].shapes = [p.storeys[2].shapes[0], createRoom(rectPoints({ x: 0.2, y: 1 }, { x: 11.8, y: 10 }), '1', 'Zimmer I')];
        },
        erwartet: { GFZ: 'prüfen', 'GF (absolut)': 'prüfen' },
      },
      {
        name: 'GR II absolut überschritten',
        aendern: (p) => {
          p.massNutzung = { ...p.massNutzung, planDatum: '1995-06-01', grz: undefined, grAbsolut: 140 };
          p.lageplan!.flaechen[0].points = rectPoints({ x: 12, y: 0 }, { x: 22, y: 10 });
        },
        erwartet: { 'GR I (absolut)': 'prüfen', 'GR II absolut (§ 19 Abs. 4 S. 2)': 'überschritten' },
      },
      {
        name: 'Hauptanlage offen (1990)',
        aendern: (p) => {
          kriechkeller(p, 1);
          p.massNutzung = { planDatum: '1995-05-01', gelaende: 0, grz: 0.2, gfz: 0.4, grAbsolut: 100 };
        },
        erwartet: { 'GRZ I': 'prüfen', 'GRZ II (§ 19 Abs. 4)': 'eingehalten', GFZ: 'eingehalten', 'GR I (absolut)': 'prüfen' },
      },
      {
        name: 'Hauptanlage offen (1975)',
        aendern: (p) => {
          kriechkeller(p, 1.2);
          p.massNutzung = { planDatum: '1975-05-01', gelaende: 0, grz: 0.2, gfz: 0.4, grAbsolut: 100 };
        },
        erwartet: { GRZ: 'prüfen', GFZ: 'prüfen' },
      },
      {
        name: 'Hauptanlage von Hand entschieden',
        aendern: (p) => {
          kriechkeller(p, 1.2, false);
          p.massNutzung = { planDatum: '1995-05-01', gelaende: 0, grz: 0.2, gfz: 0.4, grAbsolut: 100 };
        },
        erwartet: { 'GRZ I': 'eingehalten', GFZ: 'eingehalten', 'GR I (absolut)': 'eingehalten' },
      },
    ];
    const muster = await buildSampleTemplate();
    for (const f of faelle) {
      const p = projekt();
      f.aendern(p);
      const n = massNachweis(p);
      const app: Record<string, string | undefined> = {
        'GRZ I': STATUS[n.grz.status].label,
        GRZ: STATUS[n.grz.status].label,
        'GRZ II (§ 19 Abs. 4)': n.grz2 && STATUS[n.grz2.status].label,
        GFZ: STATUS[n.gfz.status].label,
        'GR I (absolut)': n.grAbsolut && STATUS[n.grAbsolut.status].label,
        'GR II absolut (§ 19 Abs. 4 S. 2)': n.gr2Absolut && STATUS[n.gr2Absolut.status].label,
        'GF (absolut)': n.gfAbsolut && STATUS[n.gfAbsolut.status].label,
      };
      for (const datei of [await exportDefault(p), await excel.exportWithTemplate(muster, p)]) {
        const ws = (await lesen(datei)).getWorksheet('GRZ GFZ')!;
        for (const [zeile, soll] of Object.entries(f.erwartet)) {
          expect(app[zeile], `${f.name}: ${zeile} (App)`).toBe(soll);
          expect(ergebnis(ws, zeile), `${f.name}: ${zeile} (Excel)`).toBe(soll);
        }
        // keine weitere Kennzahl weicht ab
        for (const [zeile, soll] of Object.entries(app)) if (soll && zeileMit(ws, zeile) > 0) expect(ergebnis(ws, zeile), `${f.name}: ${zeile}`).toBe(soll);
      }
    }
    // viele Arbeitsmappen: mehr Zeit auf ausgelasteten Rechnern
  }, 30_000);

  it('T2: Spanne der absoluten Festsetzungen und der BMZ steht in eigener Zeile – Standardlayout und Muster-Vorlage', async () => {
    const p = projekt();
    kriechkeller(p, 1.2);
    p.massNutzung = { planDatum: '1995-05-01', gelaende: 0, grz: 0.2, gfz: 0.4, grAbsolut: 100, gfAbsolut: 200, bmz: 1.3 };
    const n = massNachweis(p);
    const soll = {
      'GR mit ungeklärten Flächen („prüfen“)': n.grAbsolut!.flaecheMitOffenen!,
      'GF mit ungeklärten Flächen („prüfen“)': n.gfAbsolut!.flaecheMitOffenen!,
      'BMZ mit zu prüfenden Geschossen': n.bmz!.flaecheMitOffenen!,
    };
    const wert = (v: ExcelJS.CellValue) => (v && typeof v === 'object' && 'result' in v ? v.result : v);
    /** Zeile mit diesem (auch berechneten) Text in Spalte A */
    const suche = (ws: ExcelJS.Worksheet, text: string) => {
      let z = -1;
      ws.eachRow((r, i) => (wert(r.getCell(1).value) === text ? (z = i) : undefined));
      return z;
    };
    for (const datei of [await exportDefault(p), await excel.exportWithTemplate(await buildSampleTemplate(), p)]) {
      const ws = (await lesen(datei)).getWorksheet('GRZ GFZ')!;
      for (const [text, flaeche] of Object.entries(soll)) {
        expect(suche(ws, text), text).toBeGreaterThan(0);
        expect(wert(ws.getCell(suche(ws, text), 3).value), text).toBeCloseTo(flaeche, 2);
      }
      expect(wert(ws.getCell(suche(ws, 'BMZ mit zu prüfenden Geschossen'), 4).value)).toBeCloseTo(n.bmz!.mitOffenen!, 3);
      // GR II ist eindeutig: keine Zeile
      expect(suche(ws, 'GR II mit ungeklärten Flächen („prüfen“)')).toBe(-1);
    }
  });

  it('Variante steht im Kopf, sobald es mehr als eine gibt (Gegenprobe: ohne Varianten leer)', async () => {
    const p = projekt();
    expect(buildGrzContext(p).scalars.variante).toBe('');
    p.lageplan!.flaechen[1].variante = 'B';
    const a = (await lesen(await exportDefault(p))).getWorksheet('GRZ GFZ')!;
    p.massNutzung = { ...p.massNutzung, variante: 'B' };
    const b = (await lesen(await exportDefault(p))).getWorksheet('GRZ GFZ')!;
    expect([a.getCell('G1').value, b.getCell('G1').value]).toEqual(['Variante A', 'Variante B']);
  });

  it('Kellergeschoss außerhalb der Hauptanlage steht unter der Lageplan-Tabelle: Hauptanlage + angerechnet + Keller = GR II', async () => {
    const p = projekt();
    p.massNutzung = { ...p.massNutzung, planDatum: '1995-06-01', gelaende: 0 };
    p.storeys.unshift({ ...createStorey('UG', 2.5), elevation: -2.5, shapes: [createOutline(rectPoints({ x: 0, y: -4 }, { x: 12, y: 11.25 }))] });
    const n = massNachweis(p);
    const ws = (await lesen(await exportDefault(p))).getWorksheet('GRZ GFZ')!;
    const k = zeileMit(ws, 'Kellergeschoss außerhalb der Hauptanlage');
    const summe = (ws.getCell(k - 1, 6).value as { result: number }).result;
    expect(ws.getCell(k, 6).value).toBeCloseTo(48, 6);
    expect(ws.getCell(k, 7).value).toBe('GRZ II');
    expect(n.hauptanlage + summe + (ws.getCell(k, 6).value as number)).toBeCloseTo(n.grz2!.flaeche, 6);
    // Gegenprobe: ohne Keller keine Zeile
    expect(zeileMit((await lesen(await exportDefault(projekt()))).getWorksheet('GRZ GFZ')!, 'Kellergeschoss außerhalb der Hauptanlage')).toBe(-1);
  });
});
