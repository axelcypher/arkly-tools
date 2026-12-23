import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IfcExtract } from '../ifcData';
import { createProject } from '../model';

const extract: IfcExtract = { schema: 'IFC4', projectName: 'Test', storeys: [{ name: 'EG', elevation: 0, expressId: 1 }], spaces: [], elements: [] } as unknown as IfcExtract;
let laden: () => Promise<IfcExtract> = async () => extract;
let gewaehlt = true;
const meldungen: string[] = [];
vi.mock('./ifc', () => ({ loadIfc: () => laden() }));
vi.mock('./files', async (orig) => ({
  ...(await orig<typeof import('./files')>()),
  openFileWithPath: async () => (gewaehlt ? { name: 'Haus.ifc', pfad: null, bytes: new Uint8Array([1]) } : null),
}));
vi.mock('../ui/Rueckfrage', () => ({
  meldung: async (titel: string) => void meldungen.push(titel),
  oeffnenFehlgeschlagen: async (e: Error, _d: unknown, bleibt: string) => void meldungen.push(`${e.message} – ${bleibt}`),
}));

const { ifcAktualisierenAblauf } = await import('./ifcAktualisieren');
const optionen = { rooms: true, outlines: true, roof: false, wohnflaeche: false };

describe('IFC aktualisieren (gemeinsamer Ablauf)', () => {
  let stand = { project: createProject('Haus'), datei: null, dokument: 1 };
  const uebernehmen = vi.fn();
  const fortschritt: (string | null)[] = [];
  const los = () => ifcAktualisierenAblauf({ optionen, stand: () => stand, uebernehmen, fortschritt: (t) => void fortschritt.push(t) });

  beforeEach(() => {
    stand = { project: createProject('Haus'), datei: null, dokument: 1 };
    laden = async () => extract;
    gewaehlt = true;
    meldungen.length = 0;
    fortschritt.length = 0;
    uebernehmen.mockClear();
  });

  it('übernimmt das abgeglichene Projekt mit der neuen Datei und beendet die Fortschrittsanzeige', async () => {
    expect(await los()).toBe(true);
    expect(uebernehmen).toHaveBeenCalledOnce();
    expect(uebernehmen.mock.calls[0][0].project.dateien[0].name).toBe('Haus.ifc');
    expect(fortschritt.at(-1)).toBeNull();
    expect(meldungen).toEqual([]);
  });

  it('geschätzte Geschosshöhen stehen auch beim Aktualisieren im Bericht', async () => {
    const quader = (storey: number, x1: number, z0: number, z1: number) => {
      const tris: number[] = [];
      const e = [[0, 0], [x1, 0], [x1, 10], [0, 10]]; // prettier-ignore
      e.forEach(([ax, ay], i) => {
        const [bx, by] = e[(i + 1) % 4];
        tris.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1);
      });
      for (const z of [z0, z1]) tris.push(0, 0, z, x1, 0, z, x1, 10, z, 0, 0, z, x1, 10, z, 0, 10, z);
      return { type: 'IFCWALL', storey, tris: new Float32Array(tris) };
    };
    laden = async () =>
      ({
        ...extract,
        storeys: [
          { name: 'EG', elevation: 0, expressId: 1 },
          { name: 'Galerie', elevation: 2.5, expressId: 2 },
        ],
        elements: [quader(0, 10, 0, 5), quader(1, 2, 2.5, 5)],
      }) as unknown as IfcExtract;
    expect(await los()).toBe(true);
    expect(uebernehmen.mock.calls[0][0].bericht.join()).toContain('teilweise ein anderes Geschoss');
    // Höhe danach von Hand gesetzt: sie bleibt, und der Bericht nennt keine „angesetzte“ Höhe, die nicht im Projekt steht
    const p = uebernehmen.mock.calls[0][0].project;
    stand = { ...stand, project: { ...p, storeys: p.storeys.map((s: { name: string }) => (s.name === 'EG' ? { ...s, hoehe: 4.2 } : s)) } };
    expect(await los()).toBe(true);
    const zweiter = uebernehmen.mock.calls[1][0];
    expect(zweiter.project.storeys.find((s: { name: string }) => s.name === 'EG').hoehe).toBe(4.2);
    expect(zweiter.bericht.join()).not.toContain('angesetzt');
  });

  it('während des Lesens geändert oder ein anderes Dokument geöffnet: nichts überschrieben, Meldung', async () => {
    laden = async () => ((stand = { ...stand, project: { ...stand.project, name: 'Neu' } }), extract);
    expect(await los()).toBe(false);
    laden = async () => ((stand = { ...stand, dokument: 2 }), extract);
    expect(await los()).toBe(false);
    expect(uebernehmen).not.toHaveBeenCalled();
    expect(meldungen).toEqual(['IFC nicht übernommen', 'IFC nicht übernommen']);
  });

  it('Abbruch still, Fehler mit Meldung', async () => {
    gewaehlt = false;
    expect(await los()).toBe(false);
    expect(meldungen).toEqual([]);
    gewaehlt = true;
    laden = async () => Promise.reject(new Error('kaputt'));
    expect(await los()).toBe(false);
    expect(meldungen).toEqual(['kaputt – Das Projekt bleibt unverändert.']);
    expect(fortschritt.at(-1)).toBeNull();
  });
});
