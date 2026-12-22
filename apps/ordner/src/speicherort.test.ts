// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attrappe, BASIS, installieren, KOPIE, legeAn, lies, NAS } from '@core/__fixtures__/konfigAttrappe';
import { STANDARD } from './struktur';

/** ATLAS und der Speicherort der Einstellungen: Notbetrieb ohne Schreiben, Neuladen nach einem Wechsel */

beforeEach(() => {
  vi.resetModules();
  installieren();
  localStorage.clear();
});

/** frischer Store und frischer Kern (der Ort wird je Sitzung zwischengespeichert) */
async function laden() {
  const { useOrdner } = await import('./store');
  const konfig = await import('@core/platform/konfig');
  return { useOrdner, konfig };
}

describe('ATLAS: Speicherort der Einstellungen', () => {
  it('Notbetrieb ohne Einstellungen in der Kopie: Vorgaben gelten, nichts wird geschrieben', async () => {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    attrappe.nasErreichbar = false;
    const { useOrdner } = await laden();
    await useOrdner.getState().konfigLaden();
    const s = useOrdner.getState();
    expect(s.geladen).toBe(true);
    expect(s.konfig?.notbetrieb).toBe(true);
    expect(s.konfigFehler).toBeNull();
    expect(attrappe.aufrufe).not.toContain('write_binary_file');
    expect(attrappe.aufrufe).not.toContain('konfig_schreiben_wenn');
    expect([...attrappe.dateien.keys()].some((p) => p.startsWith(KOPIE) || p.startsWith(NAS))).toBe(false);
  });

  it('Gegenprobe: erreichbar legt die fehlenden Einstellungen beim ersten Start an', async () => {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    attrappe.dateien.set(`${NAS}/.platzhalter`, '');
    const { useOrdner } = await laden();
    await useOrdner.getState().konfigLaden();
    expect(lies(`${NAS}/allgemein.json`)).toBeTruthy();
    expect(lies(`${NAS}/projektordner.json`)).toMatchObject({ struktur: expect.any(Object) });
  });

  it('erster Start: legt ein anderer Rechner die Struktur zugleich an, gilt seine', async () => {
    attrappe.dazwischen = (pfad) => {
      if (pfad.endsWith('projektordner.json') && !attrappe.dateien.has(pfad)) legeAn(pfad, { struktur: { name: 'Vom anderen Rechner', ordner: [] }, vorlagenordner: 'X:/Vorlagen' });
    };
    const { useOrdner } = await laden();
    await useOrdner.getState().konfigLaden();
    expect(useOrdner.getState().vorlagenordner).toBe('X:/Vorlagen');
    expect(lies(`${BASIS}/projektordner.json`)).toMatchObject({ vorlagenordner: 'X:/Vorlagen' });
  });

  it('nach einem Wechsel liest ATLAS genau einmal neu und zeigt den Stand am neuen Ort; Ausstehendes wird vorher gespeichert', async () => {
    legeAn(`${BASIS}/allgemein.json`, { projekte: ['/lokal'] });
    legeAn(`${BASIS}/projektordner.json`, { struktur: { name: 'Lokal', ordner: [] }, vorlagenordner: '' });
    legeAn(`${NAS}/allgemein.json`, { projekte: ['/buero'] });
    const { useOrdner, konfig } = await laden();
    await useOrdner.getState().konfigLaden();
    expect(useOrdner.getState().allgemein.projekte).toEqual(['/lokal']);
    // noch nicht gespeicherte Änderung (entprellt)
    useOrdner.getState().setVorlagenordner('L:/Vorlagen');
    const neuLaden = vi.fn(useOrdner.getState().konfigLaden);
    useOrdner.setState({ konfigLaden: neuLaden });
    await konfig.konfigOrtWechseln({ modus: 'netzwerk', ordner: NAS }, 'uebernehmen');
    expect(lies(`${NAS}/projektordner.json`)).toMatchObject({ vorlagenordner: 'L:/Vorlagen' });
    await vi.waitFor(() => expect(useOrdner.getState().allgemein.projekte).toEqual(['/buero']));
    expect(useOrdner.getState().konfig?.ordner).toBe(NAS);
    await new Promise((r) => setTimeout(r, 20));
    expect(neuLaden).toHaveBeenCalledTimes(1);
  });

  /** Struktur geändert, während das Netzlaufwerk weg ist: das Schreiben ist gescheitert, ATLAS hat im Notbetrieb neu geladen */
  async function ohneNetzGeaendert() {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${NAS}/allgemein.json`, { projekte: ['/buero'] });
    legeAn(`${NAS}/projektordner.json`, { struktur: { ...STANDARD, name: 'Büro' }, vorlagenordner: '' });
    const { useOrdner, konfig } = await laden();
    await useOrdner.getState().konfigLaden();
    attrappe.nasErreichbar = false;
    useOrdner.getState().setStruktur({ ...useOrdner.getState().struktur, name: 'Büro geändert' });
    await useOrdner.getState().speichernJetzt();
    await useOrdner.getState().konfigLaden();
    return { useOrdner, konfig };
  }

  it('Netzlaufwerk weg: die eigene Änderung der Struktur bleibt samt Meldung stehen und wird geschrieben, sobald es wieder da ist', async () => {
    const { useOrdner, konfig } = await ohneNetzGeaendert();
    expect(useOrdner.getState().struktur.name).toBe('Büro geändert');
    expect(useOrdner.getState().strukturNichtGeschrieben).not.toBeNull();
    expect(useOrdner.getState().konfigFehler).toContain('Einstellungen nicht gespeichert');
    attrappe.nasErreichbar = true;
    await konfig.konfigOrtNeuPruefen();
    await useOrdner.getState().konfigLaden();
    expect(useOrdner.getState().struktur.name).toBe('Büro geändert');
    expect(lies(`${NAS}/projektordner.json`)).toMatchObject({ struktur: { name: 'Büro geändert' } });
    expect(useOrdner.getState().strukturNichtGeschrieben).toBeNull();
    expect(useOrdner.getState().konfigFehler).toBeNull();
  });

  it('… hat ein anderer Rechner sie inzwischen geändert: Konflikt statt Überschreiben, die eigene Fassung bleibt sichtbar', async () => {
    const { useOrdner, konfig } = await ohneNetzGeaendert();
    legeAn(`${NAS}/projektordner.json`, { struktur: { ...STANDARD, name: 'Vom Kollegen' }, vorlagenordner: '' });
    attrappe.nasErreichbar = true;
    await konfig.konfigOrtNeuPruefen();
    await useOrdner.getState().konfigLaden();
    expect(useOrdner.getState().konflikt).not.toBeNull();
    expect(useOrdner.getState().struktur.name).toBe('Büro geändert');
    expect(lies(`${NAS}/projektordner.json`)).toMatchObject({ struktur: { name: 'Vom Kollegen' } });
  });

  it('Neu lesen (Ansicht „Struktur“ geöffnet) nach gescheitertem Schreiben: die eigene Fassung wird nie still ersetzt', async () => {
    const { useOrdner } = await ohneNetzGeaendert();
    // weiter getrennt: nichts wird übernommen
    await useOrdner.getState().neuLesen();
    expect(useOrdner.getState().struktur.name).toBe('Büro geändert');
    expect(useOrdner.getState().strukturNichtGeschrieben).not.toBeNull();
  });

  it('… Datei wieder beschreibbar, aber inzwischen fremd geändert: Konflikt statt Ersetzen', async () => {
    legeAn(`${BASIS}/projektordner.json`, { struktur: { ...STANDARD, name: 'Büro' }, vorlagenordner: '' });
    const { useOrdner } = await laden();
    await useOrdner.getState().konfigLaden();
    // das Schreiben ist gescheitert (Datei gesperrt), ein Kollege hat sie danach geändert
    useOrdner.setState({ struktur: { ...useOrdner.getState().struktur, name: 'Meine' }, strukturNichtGeschrieben: 'Datei gesperrt' });
    legeAn(`${BASIS}/projektordner.json`, { struktur: { ...STANDARD, name: 'Vom Kollegen' }, vorlagenordner: '' });
    await useOrdner.getState().neuLesen();
    expect(useOrdner.getState().struktur.name).toBe('Meine');
    expect(useOrdner.getState().konflikt).not.toBeNull();
    expect(lies(`${BASIS}/projektordner.json`)).toMatchObject({ struktur: { name: 'Vom Kollegen' } });
  });

  it('Text der Ordnerliste: beim Übernehmen weitergetippt – der neuere Entwurf bleibt', async () => {
    legeAn(`${BASIS}/projektordner.json`, { struktur: STANDARD, vorlagenordner: '' });
    const { useOrdner } = await laden();
    await useOrdner.getState().konfigLaden();
    useOrdner.setState({ ordnerEntwurf: { text: 'A\nB', basis: '' } });
    const lauf = useOrdner.getState().ordnerEntwurfUebernehmen();
    useOrdner.setState({ ordnerEntwurf: { text: 'A\nB\nC', basis: '' } });
    await lauf;
    expect(useOrdner.getState().struktur.ordner.map((o) => o.pfad)).toEqual(['A', 'B']);
    expect(useOrdner.getState().ordnerEntwurf?.text).toBe('A\nB\nC');
  });

  it('während des Sicherns geändert: auch der neue Stand liegt in den Sicherungen, bevor er ersetzt wird', async () => {
    legeAn(`${BASIS}/projektordner.json`, { struktur: STANDARD, vorlagenordner: '' });
    const { useOrdner } = await laden();
    await useOrdner.getState().konfigLaden();
    const lauf = useOrdner.getState().strukturErsetzen({ ...STANDARD, name: 'Neu' }, 'Test');
    useOrdner.getState().setStruktur({ ...STANDARD, name: 'Zwischenstand' });
    await lauf;
    expect(useOrdner.getState().struktur.name).toBe('Neu');
    expect(useOrdner.getState().rueckgaengig?.struktur.name).toBe('Zwischenstand');
    expect(JSON.stringify(lies(`${BASIS}/projektordner-sicherungen.json`))).toContain('Zwischenstand');
  });
});
