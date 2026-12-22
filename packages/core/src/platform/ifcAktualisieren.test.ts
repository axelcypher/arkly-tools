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
