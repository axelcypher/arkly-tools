import { describe, expect, it, vi } from 'vitest';
import { createProject } from '../model';
import type { VorlagenSpeicher } from './vorlage';

const fill = vi.hoisted(() => ({ fuelleVorlage: vi.fn(async () => new Uint8Array([9])), pruefeVorlage: vi.fn(async () => []) }));
vi.mock('./fill', () => fill);
import { excelAnbindung, zugehoerigkeit } from './anbindung';
import { kernBeispielKontext, kernBeispielSchema } from './beispieldaten';

const ctx = kernBeispielKontext();
const schema = kernBeispielSchema();

function anbindung(eingestellt: { name: string; daten: Uint8Array } | null) {
  const layout = vi.fn(async () => ({ exportDefault: async () => new Uint8Array([1]), buildSampleTemplate: async () => new Uint8Array([2]) }));
  const excel = excelAnbindung({
    app: 'grz',
    schema,
    speicher: { aktuelle: () => eingestellt, aktuelleLesen: async () => eingestellt } as unknown as VorlagenSpeicher,
    inhalt: () => 'GRZ-Nachweis',
    zusatz: () => 'GRZ',
    standardText: 'Standard',
    musterName: 'Muster.xlsx',
    kontext: async () => ctx,
    layout,
  });
  return { excel, layout };
}

describe('Excel-Anbindung einer App', () => {
  const project = createProject();

  it('Direktexport: eingestellte Vorlage füllen und mit dem Schema prüfen, sonst Standardlayout', async () => {
    const vorlage = { name: 'Büro.xlsx', daten: new Uint8Array([5]) };
    const mit = anbindung(vorlage);
    const auftrag = mit.excel.auftrag({ project, datei: '/p/x.oap' });
    expect(auftrag).toMatchObject({ app: 'grz', inhalt: 'GRZ-Nachweis', datei: '/p/x.oap' });
    expect(mit.layout).not.toHaveBeenCalled();
    expect((await auftrag.erzeugen()).daten).toEqual(new Uint8Array([9]));
    expect(fill.fuelleVorlage).toHaveBeenCalledWith(vorlage.daten, ctx);
    expect(fill.pruefeVorlage).toHaveBeenCalledWith(vorlage.daten, ctx, schema);
    expect((await anbindung(null).excel.auftrag({ project, datei: null }).erzeugen()).daten).toEqual(new Uint8Array([1]));
  });

  it('Dialog: dieselbe Benennung wie der Direktexport, Hinweise des gescheiterten Direktexports', async () => {
    const { excel } = anbindung(null);
    const d = excel.dialog({ project, datei: null, update: () => undefined, onClose: () => undefined, start: { art: 'pdf', hinweise: [] } });
    const { app, werte, inhalt } = excel.auftrag({ project, datei: null });
    expect(d.benennung).toEqual({ app, werte, inhalt });
    expect([d.art, d.hinweise, d.zusatz(project)]).toEqual(['pdf', [], 'GRZ']);
    expect(await d.buildSampleTemplate()).toEqual(new Uint8Array([2]));
  });

  it('Zugehörigkeit nach Tabelle, ohne Regel gehört alles dazu', () => {
    const passt = zugehoerigkeit({ 'geschoss/raum': (r, g) => r._g === g._id });
    expect([passt('raum', { _g: 1 }, 'geschoss', { _id: 1 }, ctx), passt('raum', { _g: 1 }, 'geschoss', { _id: 2 }, ctx), passt('raum', {}, 'nutzung', {}, ctx)]).toEqual([true, false, true]);
  });
});
