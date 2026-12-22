// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../model';
import { attrappe, BASIS, installieren, legeAn, lies, NAS } from '../__fixtures__/konfigAttrappe';

/** Hinterlegte Excel-Vorlagen im gemeinsamen Einstellungsspeicher (vorher je Rechner im Browser-Speicher) */

const ALT = 'grz-nachweis:excel-template';
const ZIEL = `${BASIS}/excel-vorlagen.json`;
const alt = (name: string, inhalt: string) => ({ name, date: '16.11.2026', base64: btoa(inhalt) });
const speicher = async () => {
  vi.resetModules();
  const s = (await import('./vorlage')).vorlagenSpeicher('vorlage-grz', ALT);
  return s;
};

beforeEach(() => {
  localStorage.clear();
  installieren();
});
afterEach(() => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('vorlagenSpeicher', () => {
  it('zieht die Vorlage dieses Rechners um; bis dahin gilt sie sofort, der alte Eintrag bleibt', async () => {
    localStorage.setItem(ALT, JSON.stringify(alt('Büro.xlsx', 'A')));
    const s = await speicher();
    expect(s.globale()?.name).toBe('Büro.xlsx');
    await vi.waitFor(() => expect(lies(ZIEL)).toEqual({ 'vorlage-grz': alt('Büro.xlsx', 'A') }));
    expect(localStorage.getItem(ALT)).not.toBeNull();
    expect(s.mit(createProject('Haus')).dateien?.map((d) => d.name)).toEqual(['Büro.xlsx']);
  });

  it('eine andere Vorlage des Büros gilt und wird nicht ersetzt', async () => {
    localStorage.setItem(ALT, JSON.stringify(alt('Rechner.xlsx', 'A')));
    legeAn(ZIEL, { 'vorlage-grz': alt('Zentral.xlsx', 'B') });
    const s = await speicher();
    await vi.waitFor(() => expect(s.globale()?.name).toBe('Zentral.xlsx'));
    expect(lies(ZIEL)).toEqual({ 'vorlage-grz': alt('Zentral.xlsx', 'B') });
  });

  it('hinterlegen und entfernen lassen die Vorlagen der anderen Apps stehen; die alte kommt nicht zurück', async () => {
    localStorage.setItem(ALT, JSON.stringify(alt('Rechner.xlsx', 'A')));
    legeAn(ZIEL, { vorlage: alt('Quadrio.xlsx', 'Q') });
    const s = await speicher();
    await s.hinterlegen('Neu.xlsx', new Uint8Array([1, 2]));
    expect(s.globale()).toMatchObject({ name: 'Neu.xlsx', ausProjekt: false });
    await s.hinterlegteEntfernen();
    expect(s.globale()).toBeNull();
    expect(lies(ZIEL)).toEqual({ vorlage: alt('Quadrio.xlsx', 'Q') });
    expect((await speicher()).globale()).toBeNull();
  });

  it('Notbetrieb: hinterlegen wirft', async () => {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    attrappe.nasErreichbar = false;
    const s = await speicher();
    await expect(s.hinterlegen('Neu.xlsx', new Uint8Array([1]))).rejects.toThrow();
  });

  it('Lesefehler beim Start gilt nicht als „keine Vorlage“: Der Export liest frisch, das Archiv bekommt sie auch', async () => {
    legeAn(ZIEL, { 'vorlage-grz': alt('Büro.xlsx', 'B') });
    attrappe.unlesbar.add(ZIEL);
    const s = await speicher();
    const { VorlageNichtLesbar } = await import('./vorlage');
    await new Promise((r) => setTimeout(r, 20));
    const p = createProject('Haus');
    expect(s.aktuelle(p)).toBeNull();
    // bleibt sie unlesbar, bricht der Export ab statt das Standardlayout zu nehmen; Speichern geht trotzdem
    await expect(s.aktuelleLesen(p)).rejects.toBeInstanceOf(VorlageNichtLesbar);
    await s.mit.vorbereiten!(p);
    expect(s.mit(p)).toBe(p);
    attrappe.unlesbar.clear();
    await s.mit.vorbereiten!(p);
    expect(s.mit(p).dateien?.map((d) => d.name)).toEqual(['Büro.xlsx']);
    expect((await s.aktuelleLesen(p))?.name).toBe('Büro.xlsx');
    // eine eigene Vorlage des Projekts braucht die Einstellungen nicht
    attrappe.unlesbar.add(ZIEL);
    expect((await s.aktuelleLesen(s.setzen(p, 'Eigene.xlsx', new Uint8Array([1]))))?.name).toBe('Eigene.xlsx');
  });

  it('ein älteres, langsames Lesen überholt kein neueres: die eben hinterlegte Vorlage gilt weiter', async () => {
    legeAn(ZIEL, { 'vorlage-grz': alt('Alt.xlsx', 'A') });
    const s = await speicher();
    await vi.waitFor(() => expect(s.globale()?.name).toBe('Alt.xlsx'));
    // das nächste Lesen der Datei bleibt mit seinem alten Inhalt unterwegs
    const i = (window as unknown as { __TAURI_INTERNALS__: { invoke: (b: string, a: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const echt = i.invoke;
    let weiter = () => {};
    let halten = true;
    i.invoke = async (b, a) => {
      const r = await echt(b, a);
      if (halten && b === 'read_binary_file' && a.path === ZIEL) {
        halten = false;
        await new Promise<void>((x) => (weiter = x));
      }
      return r;
    };
    const langsam = s.globaleLesen();
    await vi.waitFor(() => expect(halten).toBe(false));
    await s.hinterlegen('Neu.xlsx', new Uint8Array([1, 2]));
    expect(s.globale()?.name).toBe('Neu.xlsx');
    weiter();
    await langsam;
    expect(s.globale()?.name).toBe('Neu.xlsx');
  });
});
