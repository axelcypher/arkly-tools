import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readProjectFile, writeArchive } from './archive';
import { rectPoints } from './geometry';
import { addDatei, createLageplanFlaeche, createOutline, createProject, createStorey } from './model';
import { parseProject, parseProjectData, serializeProject } from './serialize';

// 1×1-PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function project() {
  let p = createProject('Sanierung EFH Beispiel');
  p.storeys[0].shapes.push(createOutline(rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 })));
  const pdf = addDatei(p, 'EG.pdf', 'pdf', new Uint8Array([37, 80, 68, 70, 1, 2, 3]));
  p = pdf.project;
  p.storeys[0].background = {
    type: 'raster',
    name: 'EG.pdf',
    quelle: pdf.id,
    dataUrl: `data:image/png;base64,${PNG}`,
    widthPx: 1,
    heightPx: 1,
    metersPerPixel: 0.01,
    x: 1,
    y: 2,
    opacity: 0.5,
    visible: true,
    pdf: { page: 2, metersPerPixelAt1: 0.001 },
  };
  const dg = createStorey('DG', 2.5);
  dg.dachgeschoss = true;
  p.storeys.push(dg);
  p.dachModell = { name: 'Dach', triangles: [0, 0, 0, 1.25, 0, 0, 0, 1 / 3, 7.5] };
  p = addDatei(p, 'Haus.ifc', 'ifc', strToU8('ISO-10303-21;')).project;
  p = addDatei(p, 'Vorlage.xlsx', 'vorlage', new Uint8Array([80, 75, 9])).project;
  // nicht mehr verwendeter Plan – wird nicht mitgespeichert
  p = addDatei(p, 'alt.dxf', 'dxf', strToU8('0\nEOF')).project;
  return p;
}

describe('Projektarchiv (.oap)', () => {
  it('Geländemodell, Split-Level, Bodenplatte und IFC-Herkunft überstehen Speichern und Öffnen', () => {
    const p = createProject('Hang');
    const o = createOutline(rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 }));
    o.versatz = -0.45;
    o.ifcStand = { points: o.points };
    p.storeys[0].shapes.push(o);
    p.storeys[0].sohle = 0.25;
    p.storeys[0].ifcId = '2eyxpyOx95m90jmsXLOuR0';
    p.gelaendeModell = { name: 'IFC-Gelände', triangles: [0, 0, -0.5, 20, 0, -0.2, 0, 20, 0.3] };
    p.ifcBekannt = ['2eyxpyOx95m90jmsXLOuR0', 'R-1'];
    const zip = writeArchive(p, { app: 'test' });
    expect(Object.keys(unzipSync(zip))).toContain('modell/gelaende.bin');
    const back = readProjectFile(zip);
    expect(back.gelaendeModell).toEqual(p.gelaendeModell);
    expect(back.ifcBekannt).toEqual(p.ifcBekannt);
    expect(back.storeys[0]).toMatchObject({ sohle: 0.25, ifcId: '2eyxpyOx95m90jmsXLOuR0' });
    expect(back.storeys[0].shapes[0]).toMatchObject({ versatz: -0.45, ifcStand: { points: o.points } });
  });

  it('speichert Pläne, Dachmodell und Originaldateien und liest sie verlustfrei zurück', () => {
    const p = project();
    const zip = writeArchive(p, { app: '9.9.9' });
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(
      ['manifest.json', 'projekt.json', 'plaene/01-EG.png', 'modell/dach.bin', ...p.dateien!.filter((d) => d.art !== 'dxf').map((d) => `quellen/${d.id}/${d.name}`)].sort(),
    );
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    expect(manifest).toMatchObject({ format: 'arch-flaechen-tool-archiv', version: 1, app: '9.9.9', projekt: 'Sanierung EFH Beispiel' });
    // Bilder nicht doppelt als Base64 im Projekt
    expect(new TextDecoder().decode(files['projekt.json'])).not.toContain(PNG);

    const back = readProjectFile(zip);
    const { dateien, ...rest } = back;
    const { dateien: orig, ...origRest } = p;
    expect(rest).toEqual(origRest);
    expect(dateien!.map((d) => [d.name, d.art, Array.from(d.daten)])).toEqual(orig!.filter((d) => d.art !== 'dxf').map((d) => [d.name, d.art, Array.from(d.daten)]));
    expect(back.storeys[1].dachgeschoss).toBe(true);
  });

  it('öffnet weiterhin JSON-Projektdateien', () => {
    const p = project();
    const back = readProjectFile(strToU8(serializeProject(p)));
    expect(back.name).toBe(p.name);
    expect(back.dateien).toBeUndefined();
  });

  it('behält Geschoss-Einstellungen (Begrenzung auf Geschosshöhe, Geschossart)', () => {
    const p = project();
    p.storeys[0].geschosshoeheBegrenzt = true;
    p.storeys[0].dachgeschoss = false;
    for (const back of [readProjectFile(writeArchive(p)), readProjectFile(strToU8(serializeProject(p)))]) {
      expect(back.storeys[0]).toMatchObject({ geschosshoeheBegrenzt: true, dachgeschoss: false });
      expect(back.storeys[1].geschosshoeheBegrenzt).toBeUndefined();
    }
  });

  it('lehnt fremde ZIP-Dateien ab', () => {
    expect(() => readProjectFile(zipSync({ 'a.txt': strToU8('x') }))).toThrow(/keine Projektdatei dieser Apps/);
  });

  it('gleiche Originaldatei wird nur einmal gespeichert', () => {
    const p = createProject();
    const a = addDatei(p, 'plan.pdf', 'pdf', new Uint8Array([1, 2, 3]));
    const b = addDatei(a.project, 'plan.pdf', 'pdf', new Uint8Array([1, 2, 3]));
    expect(b.id).toBe(a.id);
    expect(b.project.dateien).toHaveLength(1);
  });
});

describe('Lageplan und Festsetzungen im Projektformat', () => {
  it('überstehen JSON und Archiv', () => {
    const p = createProject('GRZ');
    p.storeys[0].vollgeschoss = true;
    p.lageplan = { flaechen: [{ ...createLageplanFlaeche(rectPoints({ x: 0, y: 0 }, { x: 3, y: 4 }), 'Zufahrt'), nutzung: 'zufahrt', versiegelung: 'teil', hoehe: -0.2, nachbar: true }] };
    p.massNutzung = { planDatum: '1967-03-14', grz: 0.4, gfz: 0.5, vollgeschosseMax: 2, einfamilienhaus: true, einstufung: { terrasse: 'nein' } };
    for (const back of [parseProject(serializeProject(p)), readProjectFile(writeArchive(p))]) {
      expect(back.lageplan).toEqual(p.lageplan);
      expect(back.massNutzung).toEqual(p.massNutzung);
      expect(back.storeys[0].vollgeschoss).toBe(true);
    }
  });

  it('übernimmt Lageplan-Geschosse aus Version 0.7.0 als Lageplan', () => {
    const alt = {
      format: 'arch-flaechen-tool',
      version: 1,
      storeys: [
        { name: 'Lageplan', lageplan: true, shapes: [{ kind: 'flaeche', name: 'Einfahrt', nutzung: 'zufahrt', versiegelung: 'voll', points: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 5 }] }] },
        { name: 'EG', shapes: [] },
      ],
    };
    const p = parseProject(JSON.stringify(alt));
    expect(p.storeys.map((s) => s.name)).toEqual(['EG']);
    expect(p.lageplan!.flaechen).toHaveLength(1);
    expect(p.lageplan!.flaechen[0]).toMatchObject({ name: 'Einfahrt', nutzung: 'zufahrt' });
  });
});

describe('Abschnitte anderer Apps', () => {
  it('Stammdaten mit Kurzname, Leistungsphasen, Beteiligten und die Angaben des Projektordners überstehen das Archiv', () => {
    const p = createProject('Kita');
    p.meta = { ...p.meta, projektcode: '2026-014', kurzname: 'Kita', leistungsphasen: [4, 1, 2, 2], beteiligte: [{ rolle: 'Tragwerk', name: 'Büro Statik', kontakt: '' }, { rolle: '', name: '', kontakt: '' }], angelegt: '2026-10-01' };
    p.projektordner = { struktur: 'Büro', presets: ['Jedes Projekt', 'Jedes Projekt'], dateischema: '{nummer}_{titel}' };
    const back = readProjectFile(writeArchive(p));
    expect(back.meta).toMatchObject({ kurzname: 'Kita', leistungsphasen: [1, 2, 4], beteiligte: [{ rolle: 'Tragwerk', name: 'Büro Statik', kontakt: '' }], angelegt: '2026-10-01' });
    expect(back.projektordner).toEqual({ struktur: 'Büro', presets: ['Jedes Projekt'], dateischema: '{nummer}_{titel}' });
  });

  it('unbekannte Abschnitte (neuere Fassungen, andere Apps) bleiben beim Lesen und Schreiben erhalten', () => {
    const p = createProject('X');
    const zip = writeArchive(p);
    // eine andere App hat einen eigenen Abschnitt in projekt.json geschrieben
    const dateien = unzipSync(zip);
    const roh = JSON.parse(strFromU8(dateien['projekt.json'])) as Record<string, unknown>;
    roh.zukunft = { umfang: [{ nr: '01', titel: 'Bauantrag' }], aktiveFassung: 'BAUA 2' };
    dateien['projekt.json'] = strToU8(JSON.stringify(roh));
    const gelesen = readProjectFile(zipSync(dateien));
    expect(gelesen.erweiterungen).toEqual({ zukunft: { umfang: [{ nr: '01', titel: 'Bauantrag' }], aktiveFassung: 'BAUA 2' } });
    // wieder geschrieben (z. B. von QUADRIO): der Abschnitt steht unverändert auf der obersten Ebene
    const wieder = JSON.parse(strFromU8(unzipSync(writeArchive(gelesen))['projekt.json'])) as Record<string, unknown>;
    expect(wieder.zukunft).toEqual(roh.zukunft);
    expect(wieder.erweiterungen).toBeUndefined();
    expect(readProjectFile(writeArchive(gelesen)).erweiterungen).toEqual(gelesen.erweiterungen);
  });
});

describe('Dateien und Archiveinträge neuerer Fassungen', () => {
  it('unbekannte Art, unbekannte Felder und Einträge ohne bekannten Verweis bleiben beim Speichern erhalten', () => {
    const dateien = unzipSync(writeArchive(createProject('X')));
    const roh = JSON.parse(strFromU8(dateien['projekt.json'])) as Record<string, unknown>;
    roh.dateien = [{ id: 'df1', name: 'Punkte.xyz', art: 'punktwolke', datum: '01.07.2026', genauigkeit: 3, pfad: 'quellen/df1/Punkte.xyz' }];
    const manifest = JSON.parse(strFromU8(dateien['manifest.json'])) as { inhalt: unknown[] };
    manifest.inhalt.push({ pfad: 'zukunft/daten.bin', art: 'zukunft', name: 'Daten' });
    const zip = zipSync({
      ...dateien,
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'projekt.json': strToU8(JSON.stringify(roh)),
      'quellen/df1/Punkte.xyz': new Uint8Array([1, 2, 3]),
      'zukunft/daten.bin': new Uint8Array([4, 5]),
      'ohne-verzeichnis.txt': new Uint8Array([6]),
    });
    // zweimal lesen und schreiben, dazwischen als Zwischenstand (parseProjectData) wiederhergestellt
    const einmal = parseProjectData(structuredClone(readProjectFile(zip)));
    const wieder = unzipSync(writeArchive(readProjectFile(writeArchive(einmal))));
    expect([...wieder['quellen/df1/Punkte.xyz']]).toEqual([1, 2, 3]);
    expect([...wieder['zukunft/daten.bin']]).toEqual([4, 5]);
    expect([...wieder['ohne-verzeichnis.txt']]).toEqual([6]);
    const projekt = JSON.parse(strFromU8(wieder['projekt.json'])) as Record<string, unknown>;
    expect(projekt.dateien).toEqual(roh.dateien);
    expect(projekt.archivEintraege).toBeUndefined();
    const inhalt = (JSON.parse(strFromU8(wieder['manifest.json'])) as { inhalt: { pfad: string }[] }).inhalt;
    expect(inhalt.filter((e) => e.pfad === 'zukunft/daten.bin')).toEqual([{ pfad: 'zukunft/daten.bin', art: 'zukunft', name: 'Daten' }]);
    expect(serializeProject(einmal)).not.toContain('archivEintraege');
  });

  it('eigene Dateien gelten nicht als unbekannt; nicht mehr benutzte Pläne entfallen weiterhin', () => {
    const p = createProject('X');
    p.dateien = [{ id: 'a', name: 'alt.pdf', art: 'pdf', datum: '', daten: new Uint8Array([1]) }, { id: 'b', name: 'lage.pdf', art: 'pdf', datum: '', daten: new Uint8Array([2]) }];
    p.lageplan = { flaechen: [], unterlage: { type: 'raster', name: 'Lageplan', dataUrl: 'data:image/png;base64,AA==', widthPx: 1, heightPx: 1, metersPerPixel: 1, x: 0, y: 0, opacity: 1, visible: true, quelle: 'b' } };
    const back = readProjectFile(writeArchive(p));
    expect(back.archivEintraege).toBeUndefined();
    expect(back.dateien?.map((d) => d.id)).toEqual(['b']);
  });
});
