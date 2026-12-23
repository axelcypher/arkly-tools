// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../platform/files', async (orig) => ({ ...(await orig<typeof import('../platform/files')>()), isTauri: vi.fn(() => true) }));
vi.mock('../platform/pdf', async (orig) => ({ ...(await orig<typeof import('../platform/pdf')>()), pdfMoeglich: () => true }));
vi.mock('../platform/projektordner', async (orig) => ({ ...(await orig<typeof import('../platform/projektordner')>()), ordnerZeigen: vi.fn(async () => {}) }));

import { attrappe, BASIS, installieren } from '../__fixtures__/konfigAttrappe';
import type { DirektExportAuftrag, DirektExportUmgebung } from '../excel/direktExport';
import type { VorlagenHinweis } from '../excel/pruefung';
import { ordnerZeigen } from '../platform/projektordner';
import { DirektExportKnopf, useDirektExport } from './DirektExportKnopf';
import { direktExportMitMeldung, wurzelUndRest } from './direktExport';
import type { HinweisDaten } from './Hinweis';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OAP = 'C:\\P\\03 Berechnungen\\Flächen\\BS5.oap';
const ORDNER = 'C:\\P\\03 Berechnungen\\Flächen';
const hinweis: VorlagenHinweis = { art: 'feld', blatt: 'Flächen', ort: 'B3', platzhalter: '{{x}}', text: 'unbekannt' };

const auftrag = (o: Partial<DirektExportAuftrag> = {}): DirektExportAuftrag => ({
  app: 'flaechenrechner',
  datei: OAP,
  werte: { projektcode: 'BS5', datum: new Date(2026, 10, 16) },
  inhalt: 'Flächenaufstellung',
  erzeugen: async () => ({ daten: new Uint8Array([1]), vorlage: null, hinweise: [] }),
  ...o,
});

function umgebung(antwort: string | null, o: Partial<DirektExportUmgebung> = {}): DirektExportUmgebung {
  return {
    desktop: true,
    existiert: async () => false,
    ordnerAnlegen: async () => {},
    schreiben: async () => {},
    pdf: async () => new Uint8Array([2]),
    fragen: vi.fn(async () => antwort) as DirektExportUmgebung['fragen'],
    ...o,
  };
}

let weg: (() => void) | null = null;
// Einstellungen lesbar (leer): ohne lesbare Einstellungen exportiert nichts, siehe „Einstellungen nicht lesbar“
beforeEach(() => installieren());
afterEach(() => {
  weg?.();
  weg = null;
  vi.clearAllMocks();
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('Wurzel für projekt_ordner_anlegen', () => {
  it('Laufwerk, Freigabe und „/“; Rest mit „/“', () => {
    expect(wurzelUndRest('C:\\P\\03 Berechnungen\\Flächen\\')).toEqual({ root: 'C:\\', rel: 'P/03 Berechnungen/Flächen' });
    expect(wurzelUndRest('\\\\server\\daten\\Projekte\\P1')).toEqual({ root: '\\\\server\\daten\\', rel: 'Projekte/P1' });
    expect(wurzelUndRest('/home/a/P1')).toEqual({ root: '/', rel: 'home/a/P1' });
    expect(wurzelUndRest('C:\\')).toEqual({ root: 'C:\\', rel: '' });
    expect(() => wurzelUndRest('P1/x')).toThrow('Kein vollständiger Pfad');
  });
});

describe('Rückmeldung nach dem Direktexport (Hinweis, hält nichts auf)', () => {
  const lauf = async (a: DirektExportAuftrag, u: DirektExportUmgebung, zeigen = vi.fn()) => {
    const h = vi.fn();
    await direktExportMitMeldung(a, zeigen, u, h);
    expect(h).toHaveBeenCalledTimes(1);
    return h.mock.calls[0][0] as HinweisDaten;
  };

  it('Erfolg: Hinweis „export“ mit Dateien und Ordner; „Ordner öffnen“ öffnet ihn und schließt den Hinweis', async () => {
    const d = await lauf(auftrag(), umgebung(null));
    expect(d).toMatchObject({ id: 'export', art: 'ok', text: 'Gespeichert: BS5 261116 Flächenaufstellung.xlsx und BS5 261116 Flächenaufstellung.pdf (Standardlayout).', pfad: ORDNER });
    expect(d.aktionen!.map((a) => [a.text, !!a.schliesst])).toEqual([['Ordner öffnen', true]]);
    await d.aktionen![0].aktion();
    expect(ordnerZeigen).toHaveBeenCalledWith(ORDNER);
  });

  it('mit Prüfhinweisen: Warnung mit „Prüfhinweise …“ (öffnet die Liste, Hinweis bleibt stehen)', async () => {
    const zeigen = vi.fn();
    const d = await lauf(auftrag({ erzeugen: async () => ({ daten: new Uint8Array([1]), vorlage: 'V.xlsx', hinweise: [hinweis] }) }), umgebung(null), zeigen);
    expect(d.art).toBe('warnung');
    expect(d.text).toContain('(Vorlage „V.xlsx“). Die Vorlagenprüfung meldet einen Hinweis.');
    const pruef = d.aktionen!.find((a) => a.text === 'Prüfhinweise …')!;
    expect(pruef.schliesst).toBeFalsy();
    await pruef.aktion();
    expect(zeigen).toHaveBeenCalledWith([hinweis]);
  });

  it('gesperrt (Projekt nie gespeichert): Fehler-Hinweis mit dem Grund, nichts geschrieben', async () => {
    const schreiben = vi.fn(async () => {});
    const d = await lauf(auftrag({ datei: null }), umgebung(null, { schreiben }));
    expect(d).toMatchObject({ id: 'export', art: 'fehler' });
    expect(d.text).toMatch(/^Nicht exportiert – Erst das Projekt speichern/);
    expect(schreiben).not.toHaveBeenCalled();
  });

  it('Einstellungen nicht lesbar: Fehler-Hinweis, nichts am Vorgabeort abgelegt', async () => {
    attrappe.dateien.set(`${BASIS}/allgemein.json`, btoa('{ kaputt'));
    const schreiben = vi.fn(async () => {});
    const d = await lauf(auftrag(), umgebung(null, { schreiben }));
    expect(d.art).toBe('fehler');
    expect(d.text).toContain('Einstellungen nicht lesbar (Gemeinsame Einstellungen aller Apps)');
    expect(schreiben).not.toHaveBeenCalled();
  });

  it('„Abbrechen“ bei vorhandener Datei: kein Hinweis, nichts geschrieben', async () => {
    const h = vi.fn();
    const schreiben = vi.fn(async () => {});
    await direktExportMitMeldung(auftrag(), vi.fn(), umgebung(null, { existiert: async () => true, schreiben }), h);
    expect(h).not.toHaveBeenCalled();
    expect(schreiben).not.toHaveBeenCalled();
  });

  it('Schreibfehler: Fehler-Hinweis mit demselben Schlüssel und dem Grund', async () => {
    const d = await lauf(
      auftrag(),
      umgebung(null, {
        schreiben: async () => {
          throw new Error('Datei ist in Excel geöffnet');
        },
      }),
    );
    expect(d).toEqual({ id: 'export', art: 'fehler', text: 'Export fehlgeschlagen – die Datei ließ sich nicht speichern: Datei ist in Excel geöffnet' });
  });

  it('PDF misslingt nach „Ersetzen“: Warnung, dass das PDF daneben den alten Stand hat', async () => {
    const pdf = `${ORDNER}\\BS5 261116 Flächenaufstellung.pdf`;
    const d = await lauf(
      auftrag(),
      umgebung('ersetzen', {
        existiert: async (p) => p === pdf,
        pdf: async () => {
          throw new Error('Microsoft Excel ist nicht installiert');
        },
      }),
    );
    expect(d.art).toBe('warnung');
    expect(d.text).toContain('Das PDF daneben hat noch den alten Stand – das neue ließ sich nicht erzeugen: Microsoft Excel ist nicht installiert');
  });
});

describe('Knopf „Exportieren“', () => {
  function zeigen(p: Parameters<typeof useDirektExport>[0]) {
    function Knopf() {
      const d = useDirektExport(p);
      return createElement(DirektExportKnopf, d);
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(Knopf)));
    weg = () => act(() => root.unmount());
    return { knopf: host.querySelector('button')!, weg: () => (weg?.(), (weg = null)) };
  }

  it('bereit: Tooltip nennt Formate und Ziel; ungespeichert gesperrt (aria-disabled) mit Grund', () => {
    const a = zeigen({ auftrag: () => auftrag(), dialogOeffnen: vi.fn() });
    expect(a.knopf.getAttribute('aria-disabled')).toBeNull();
    expect(a.knopf.title).toBe(`Als Excel und PDF in „${ORDNER}“ speichern (eingestellte Vorlage, ohne Dialog)`);
    a.weg();
    const b = zeigen({ auftrag: () => auftrag({ datei: null }), dialogOeffnen: vi.fn() });
    expect(b.knopf.getAttribute('aria-disabled')).toBe('true');
    expect(b.knopf.title).toContain('Erst das Projekt speichern');
    b.weg();
  });

  it('Doppelklick startet nur einen Export; während des Exports „Exportiere …“ und gesperrt', async () => {
    let fertig = () => {};
    const erzeugen = vi.fn(() => new Promise<{ daten: Uint8Array; vorlage: null; hinweise: [] }>((r) => (fertig = () => r({ daten: new Uint8Array([1]), vorlage: null, hinweise: [] }))));
    // Tauri-Aufrufe der echten Umgebung: Datei gibt es nicht, alles andere gelingt
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = { invoke: vi.fn(async (cmd: string) => (cmd === 'excel_als_pdf' ? 'AA==' : null)) };
    const k = zeigen({ auftrag: () => auftrag({ erzeugen }), dialogOeffnen: vi.fn() });
    await act(async () => {
      k.knopf.click();
      k.knopf.click();
    });
    for (let i = 0; i < 20 && !erzeugen.mock.calls.length; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(erzeugen).toHaveBeenCalledTimes(1);
    expect(k.knopf.textContent?.trim()).toBe('Exportiere …');
    expect(k.knopf.getAttribute('aria-disabled')).toBe('true');
    await act(async () => fertig());
  });
});
