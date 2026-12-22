// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BASIS, installieren, legeAn, lies, NAS } from '@core/__fixtures__/konfigAttrappe';

/** FABRIO und der Speicherort der Einstellungen: nach einem Wechsel nicht mit dem alten Stand überschreiben, mehrere Rechner */

beforeEach(() => {
  vi.resetModules();
  installieren();
  localStorage.clear();
});

async function laden() {
  const { useAva } = await import('./store');
  const konfig = await import('@core/platform/konfig');
  return { useAva, konfig };
}

describe('FABRIO: Speicherort der Einstellungen', () => {
  it('Wechsel mit „übernehmen“: die Einstellungen am Ziel gelten, Speichern danach überschreibt sie nicht mit dem alten Stand', async () => {
    legeAn(`${BASIS}/ava.json`, { mail: { vorlagen: [{ name: 'Lokal', betreff: '', text: '' }] } });
    legeAn(`${NAS}/ava.json`, { mail: { vorlagen: [{ name: 'Büro', betreff: '', text: '' }] } });
    const { useAva, konfig } = await laden();
    await useAva.getState().einstellungenLaden();
    expect(useAva.getState().einstellungen.mail.vorlagen.map((v) => v.name)).toEqual(['Lokal']);
    await konfig.konfigOrtWechseln({ modus: 'netzwerk', ordner: NAS }, 'uebernehmen');
    await vi.waitFor(() => expect(useAva.getState().einstellungen.mail.vorlagen.map((v) => v.name)).toEqual(['Büro']));
    const e = useAva.getState().einstellungen;
    await useAva.getState().einstellungenSetzen({ ...e, scan: { ...e.scan, ordner: 'S:/Scans' } });
    expect(lies(`${NAS}/ava.json`)).toMatchObject({ mail: { vorlagen: [{ name: 'Büro' }] }, scan: { ordner: 'S:/Scans' } });
  });

  it('ein anderer Rechner hat inzwischen gespeichert: nichts überschrieben, Meldung, der neue Stand wird geladen', async () => {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${NAS}/ava.json`, { scan: { ordner: 'A' } });
    const { useAva } = await laden();
    await useAva.getState().einstellungenLaden();
    legeAn(`${NAS}/ava.json`, { scan: { ordner: 'B' } });
    const e = useAva.getState().einstellungen;
    await expect(useAva.getState().einstellungenSetzen({ ...e, scan: { ...e.scan, ordner: 'C' } })).rejects.toThrow('anderen Rechner');
    expect(lies(`${NAS}/ava.json`)).toEqual({ scan: { ordner: 'B' } });
    expect(useAva.getState().einstellungen.scan.ordner).toBe('B');
    // Gegenprobe: mit dem neuen Stand gelingt es
    await useAva.getState().einstellungenSetzen({ ...useAva.getState().einstellungen, scan: { ...useAva.getState().einstellungen.scan, ordner: 'C' } });
    expect(lies(`${NAS}/ava.json`)).toMatchObject({ scan: { ordner: 'C' } });
  });

  it('Büroname nur in den gemeinsamen Einstellungen: er steht auch auf dem Rechnungsdeckblatt', async () => {
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Muster Architekten' });
    const { konfig } = await laden();
    await konfig.allgemeinLaden();
    await (await import('./buero')).bueroStandLaden();
    const { VORGABE } = await import('./einstellungen');
    const { deckblattDaten } = await import('./abrechnung/ablauf');
    const { createProject } = await import('@core/model');
    const k = { meta: createProject('Test').meta, projektName: 'Test', e: VORGABE } as Parameters<typeof deckblattDaten>[0];
    const d = { gewerk: 'G8', art: 'AB', firma: 'F', betrag: 1 } as Parameters<typeof deckblattDaten>[1];
    expect(deckblattDaten(k, d).buero).toBe('Muster Architekten');
    expect(deckblattDaten({ ...k, e: { ...VORGABE, deckblatt: { ...VORGABE.deckblatt, buero: 'Eigenes Büro' } } }, d).buero).toBe('Eigenes Büro');
  });

  it('Bereiche einer neueren Version bleiben beim Speichern in der Datei', async () => {
    legeAn(`${BASIS}/ava.json`, { zukunft: { an: true }, scan: { ordner: 'A', aufloesung: 300 } });
    const { useAva } = await laden();
    await useAva.getState().einstellungenLaden();
    for (const ordner of ['B', 'C']) {
      const e = useAva.getState().einstellungen;
      await useAva.getState().einstellungenSetzen({ ...e, scan: { ...e.scan, ordner } });
    }
    expect(lies(`${BASIS}/ava.json`)).toMatchObject({ zukunft: { an: true }, scan: { ordner: 'C', aufloesung: 300 } });
  });
});
