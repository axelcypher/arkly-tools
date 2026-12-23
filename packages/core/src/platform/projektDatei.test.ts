import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile, writeArchive } from '../archive';
import type { Project } from '../model';
import { createProject } from '../model';

/** Speicherziel nachbilden: Dialog (pfad null) liefert „gewaehlt“, sonst wird direkt geschrieben */
const platte = new Map<string, Uint8Array>();
const sicherungen: string[] = [];
let gewaehlt: string | null = 'C:/Neu/Gewählt.oap';
const aufrufe: { pfad: string | null; defaultName: string; defaultDir: string | null | undefined }[] = [];
vi.mock('./files', async (orig) => ({
  ...(await orig<typeof import('./files')>()),
  saveMergedFile: vi.fn(async (o: { sicherung?: () => boolean; pfad?: string | null; defaultName: string; defaultDir?: string | null; build: (v: Uint8Array | null) => Uint8Array }) => {
    aufrufe.push({ pfad: o.pfad ?? null, defaultName: o.defaultName, defaultDir: o.defaultDir });
    const ziel = o.pfad ?? gewaehlt;
    if (!ziel) return null;
    // langsames Schreiben: ein zweites Speichern in dieser Zeit muss abgewiesen werden
    await new Promise((r) => setTimeout(r, 5));
    const daten = o.build(platte.get(ziel) ?? null);
    if (platte.has(ziel) && o.sicherung?.()) sicherungen.push(ziel);
    platte.set(ziel, daten);
    return ziel;
  }),
}));

const { exportDateiname, projektSpeichern, standNachSpeichern } = await import('./projektDatei');

beforeEach(() => {
  platte.clear();
  sicherungen.length = 0;
  aufrufe.length = 0;
  gewaehlt = 'C:/Neu/Gewählt.oap';
});

describe('Speichern', () => {
  it('„Speichern“ schreibt ohne Dialog in die geöffnete Datei und behält ihren Namen', async () => {
    const p = createProject('Projektname');
    platte.set('C:/Projekte/Haus Müller.oap', writeArchive(p, { app: 'test' }));
    const r = await projektSpeichern({ project: p, basis: p, datei: 'C:/Projekte/Haus Müller.oap', app: 'test' });
    expect(r?.datei).toBe('C:/Projekte/Haus Müller.oap');
    expect(aufrufe[0].pfad).toBe('C:/Projekte/Haus Müller.oap');
  });

  it('„Speichern unter“ fragt immer – Vorschlag: bisheriger Dateiname im bisherigen Ordner', async () => {
    const p = createProject('Projektname');
    const r = await projektSpeichern({ project: p, basis: p, datei: 'C:/Projekte/Haus Müller.oap', unter: true, app: 'test' });
    expect(aufrufe[0]).toEqual({ pfad: null, defaultName: 'Haus Müller.oap', defaultDir: 'C:/Projekte' });
    expect(r?.datei).toBe('C:/Neu/Gewählt.oap');
  });

  it('ein neues Projekt (ohne Basis, z. B. aus einer IFC) fragt nach, statt eine Datei gleichen Namens zu überschreiben', async () => {
    const p = createProject('Haus');
    await projektSpeichern({ project: p, basis: null, datei: 'C:/IFC/Haus.oap', app: 'test' });
    expect(aufrufe[0].pfad).toBeNull();
    expect(aufrufe[0].defaultName).toBe('Haus.oap');
  });

  it('übernimmt Änderungen einer anderen App aus der Datei', async () => {
    const basis = createProject('Haus');
    const andere: Project = { ...structuredClone(basis), massNutzung: { grz: 0.4 } };
    platte.set('C:/P/Haus.oap', writeArchive(andere, { app: 'grz' }));
    const eigen = { ...basis, name: 'Haus Müller' };
    const r = await projektSpeichern({ project: eigen, basis, datei: 'C:/P/Haus.oap', app: 'test' });
    expect(r?.zusammengefuehrt).toBe(true);
    const aufPlatte = readProjectFile(platte.get('C:/P/Haus.oap')!);
    expect(aufPlatte.name).toBe('Haus Müller');
    expect(aufPlatte.massNutzung).toEqual({ grz: 0.4 });
  });

  it('ein zweites Speichern während des ersten wird abgewiesen', async () => {
    const p = createProject('Haus');
    const [a, b] = await Promise.all([
      projektSpeichern({ project: p, basis: p, datei: 'C:/P/Haus.oap', app: 'test' }),
      projektSpeichern({ project: p, basis: p, datei: 'C:/P/Haus.oap', app: 'test' }),
    ]);
    expect(a?.datei).toBe('C:/P/Haus.oap');
    expect(b).toBeNull();
    expect(aufrufe).toHaveLength(1);
  });
});

describe('Inhalt der geöffneten Datei lässt sich nicht übernehmen', () => {
  const PFAD = 'C:/P/Haus.oap';
  const speichere = (p: Project, antwort: 'ersetzen' | 'unter' | null) => {
    const nachfragen = vi.fn(async (_g: { art: string; datei: string; fehler?: unknown }) => antwort);
    return { nachfragen, ergebnis: projektSpeichern({ project: p, basis: p, datei: PFAD, app: 'test', nachfragen }) };
  };

  it('unlesbar (neuere Fassung, beschädigt): nie still ersetzt; Abbrechen lässt die Datei unverändert', async () => {
    const p = createProject('Haus');
    const neuer = new Uint8Array([1, 2, 3]);
    platte.set(PFAD, neuer);
    const { nachfragen, ergebnis } = speichere(p, null);
    expect(await ergebnis).toBeNull();
    expect(nachfragen).toHaveBeenCalledWith(expect.objectContaining({ art: 'unlesbar', datei: PFAD }));
    expect(platte.get(PFAD)).toBe(neuer);
  });

  it('ohne gemeinsame Kennung: Rückfrage; „Ersetzen“ schreibt mit Sicherungskopie, „Speichern unter“ an anderer Stelle', async () => {
    const p = createProject('Haus');
    const fremd = writeArchive(createProject('Anderes Haus'), { app: 'test' });
    platte.set(PFAD, fremd);
    const unter = speichere(p, 'unter');
    expect((await unter.ergebnis)?.datei).toBe('C:/Neu/Gewählt.oap');
    expect(unter.nachfragen).toHaveBeenCalledWith(expect.objectContaining({ art: 'fremd' }));
    expect(platte.get(PFAD)).toBe(fremd);
    expect(sicherungen).toEqual([]);
    expect((await speichere(p, 'ersetzen').ergebnis)?.datei).toBe(PFAD);
    expect(readProjectFile(platte.get(PFAD)!).name).toBe('Haus');
    expect(sicherungen).toEqual([PFAD]);
  });

  it('im Dialog gewählte fremde Datei: das Ersetzen ist schon bestätigt – ohne Rückfrage, aber mit Sicherungskopie', async () => {
    const p = createProject('Haus');
    platte.set('C:/Neu/Gewählt.oap', writeArchive(createProject('Anderes Haus'), { app: 'test' }));
    const nachfragen = vi.fn(async () => null);
    const r = await projektSpeichern({ project: p, basis: p, datei: PFAD, unter: true, app: 'test', nachfragen });
    expect(r?.datei).toBe('C:/Neu/Gewählt.oap');
    expect(nachfragen).not.toHaveBeenCalled();
    expect(sicherungen).toEqual(['C:/Neu/Gewählt.oap']);
  });

  it('dasselbe Projekt ohne Geschoss in der Datei wird erkannt', async () => {
    const { parseProject, serializeProject } = await import('../serialize');
    const roh = JSON.parse(serializeProject(createProject('Haus'))) as Record<string, unknown>;
    const text = JSON.stringify({ ...roh, storeys: [] });
    platte.set(PFAD, new TextEncoder().encode(text));
    const { nachfragen, ergebnis } = speichere(parseProject(text), null);
    expect((await ergebnis)?.datei).toBe(PFAD);
    expect(nachfragen).not.toHaveBeenCalled();
  });
});

describe('Stand nach dem Speichern', () => {
  it('weitergearbeitet: eigene Änderung bleibt, Änderung aus der Datei kommt hinzu, ungespeichert', () => {
    const vorher = createProject('Haus');
    const aktuell = { ...vorher, name: 'Haus Müller' };
    const gespeichert = { ...vorher, massNutzung: { grz: 0.3 } };
    const n = standNachSpeichern(aktuell, vorher, gespeichert);
    expect(n.dirty).toBe(true);
    expect(n.project.name).toBe('Haus Müller');
    expect(n.project.massNutzung).toEqual({ grz: 0.3 });
  });
});

describe('Exportnamen', () => {
  it('Dateiname der Projektdatei + Zusatz, ohne Projektdatei der Projektname', () => {
    expect(exportDateiname({ datei: 'C:/Projekte/Haus Müller.oap', projektName: 'X', zusatz: 'WoFl+BGF+BRI', endung: 'xlsx' })).toBe('Haus Müller WoFl+BGF+BRI.xlsx');
    expect(exportDateiname({ datei: null, projektName: 'Haus: Müller', zusatz: 'GRZ+GFZ', endung: 'pdf' })).toBe('Haus_ Müller GRZ+GFZ.pdf');
    expect(exportDateiname({ datei: 'Haus.oap', projektName: 'X', zusatz: 'Kosten Kostenberechnung', endung: 'xlsx' })).toBe('Haus Kosten Kostenberechnung.xlsx');
  });
});

describe('Speichern mit Ergänzungen für die Datei', () => {
  it('die beim letzten Speichern ergänzte Vorlage gilt nicht als Änderung einer anderen App', async () => {
    const { addDatei } = await import('../model');
    const mitVorlage = (p: Project) => (p.dateien?.some((d) => d.art === 'vorlage') ? p : addDatei(p, 'Vorlage.xlsx', 'vorlage', new Uint8Array([80, 75])).project);
    const p = createProject('Haus');
    const r1 = await projektSpeichern({ project: p, basis: p, datei: 'C:/P/Haus.oap', app: 'test', fuerDatei: mitVorlage });
    expect(r1?.zusammengefuehrt).toBe(false);
    const r2 = await projektSpeichern({ project: r1!.project, basis: r1!.project, datei: 'C:/P/Haus.oap', app: 'test', fuerDatei: mitVorlage });
    expect(r2?.zusammengefuehrt).toBe(false);
    expect(r2?.project).toBe(r1!.project);
    // die Datei enthält die Vorlage weiterhin
    expect(readProjectFile(platte.get('C:/P/Haus.oap')!).dateien?.some((d) => d.art === 'vorlage')).toBe(true);
  });
});

describe('Speichern: Vorlage eines Kollegen', () => {
  it('eine andere projektbezogene Vorlage in der Datei bleibt erhalten', async () => {
    const { addDatei } = await import('../model');
    const global = (p: Project) => (p.dateien?.some((d) => d.art === 'vorlage') ? p : addDatei(p, 'Büro.xlsx', 'vorlage', new Uint8Array([1, 2])).project);
    const basis = createProject('Haus');
    // Kollege speichert mit eigener Vorlage
    const kollege = addDatei(structuredClone(basis), 'Kollege.xlsx', 'vorlage', new Uint8Array([9, 9, 9])).project;
    platte.set('C:/P/Haus.oap', writeArchive(kollege, { app: 'test' }));
    const r = await projektSpeichern({ project: basis, basis, datei: 'C:/P/Haus.oap', app: 'test', fuerDatei: global });
    expect(r?.zusammengefuehrt).toBe(true);
    const v = readProjectFile(platte.get('C:/P/Haus.oap')!).dateien?.filter((d) => d.art === 'vorlage');
    expect(v?.map((d) => d.name)).toEqual(['Kollege.xlsx']);
  });
});

describe('Strg+S während eines Speicherns', () => {
  it('speichernAbwarten wartet auf das laufende Speichern', async () => {
    const { speichernAbwarten, speichernLaeuft } = await import('./projektDatei');
    const p = createProject('Haus');
    const erstes = projektSpeichern({ project: p, basis: p, datei: 'C:/P/Haus.oap', app: 'test' });
    expect(speichernLaeuft()).toBe(true);
    await speichernAbwarten();
    expect(speichernLaeuft()).toBe(false);
    expect((await erstes)?.datei).toBe('C:/P/Haus.oap');
    const zweites = await projektSpeichern({ project: { ...p, name: 'Haus 2' }, basis: p, datei: 'C:/P/Haus.oap', app: 'test' });
    expect(zweites?.datei).toBe('C:/P/Haus.oap');
    expect(readProjectFile(platte.get('C:/P/Haus.oap')!).name).toBe('Haus 2');
  });
});
