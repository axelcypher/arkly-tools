// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attrappe, BASIS, installieren, legeAn, lies, NAS } from '../__fixtures__/konfigAttrappe';

/** Der Einstellungsspeicher meldet Änderungen selbst; Zugriff im Render; unlesbarer Zeiger; Büroprofil, Benutzer, Rechner */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const laden = () => import('./konfig');
const setze = (bereich: string, wert: unknown) => localStorage.setItem(`arch-tools:konfig:${bereich}`, JSON.stringify(wert));
const roh = (bereich: string) => JSON.parse(localStorage.getItem(`arch-tools:konfig:${bereich}`) ?? 'null') as unknown;

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe.each(['Browser', 'Desktop'])('Schreiben meldet selbst (%s)', (wo) => {
  beforeEach(() => {
    if (wo === 'Desktop') installieren();
  });

  it('ändern, ersetzen und mit Konfliktprüfung schreiben melden genau einmal; gleicher Inhalt und „still“ nicht', async () => {
    const k = await laden();
    const f = vi.fn();
    k.konfigBeobachten('mails', f);
    await k.konfigAendern('mails', () => ({ a: 1 }));
    expect(f).toHaveBeenCalledTimes(1);
    await k.konfigSchreiben('mails', { a: 2 });
    expect(f).toHaveBeenCalledTimes(2);
    const r = await k.konfigSchreibenWennUnveraendert('mails', { a: 3 }, k.konfigStand({ a: 2 }));
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(3);
    // Konflikt: nichts geschrieben, nichts gemeldet
    expect((await k.konfigSchreibenWennUnveraendert('mails', { a: 4 }, k.konfigStand({ a: 2 }))).ok).toBe(false);
    await k.konfigAendern('mails', (x) => x);
    await k.konfigSchreiben('mails', { a: 3 });
    await k.konfigAendern('mails', () => ({ a: 9 }), { still: true });
    expect(f).toHaveBeenCalledTimes(3);
    // andere Fenster erfahren es über den Browser-Speicher
    expect(JSON.parse(localStorage.getItem('arch-tools:konfig-geaendert')!)).toMatchObject({ bereiche: ['mails'] });
  });

  it('ein Beobachter, der denselben Inhalt zurückschreibt, löst keine Schleife aus; einer, der wirft, lässt das Schreiben gelingen', async () => {
    const k = await laden();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let n = 0;
    k.konfigBeobachten('allgemein', () => {
      n++;
      void k.allgemeinAendern({ ordnerSchema: '{PROJEKT_KUERZEL}' });
    });
    k.konfigBeobachten('allgemein', () => {
      throw new Error('Fehler im Beobachter');
    });
    await expect(k.allgemeinAendern({ buero: 'Muster' })).resolves.toMatchObject({ buero: 'Muster' });
    await k.konfigSchreibenAbwarten();
    await k.konfigSchreibenAbwarten();
    // einmal für „buero“, einmal für das zurückgeschriebene Schema – dann ist Ruhe
    expect(n).toBe(2);
    expect(await k.konfigLesen('allgemein')).toEqual({ buero: 'Muster', ordnerSchema: '{PROJEKT_KUERZEL}' });
  });
});

describe('Nachlesen beim Zurückkehren', () => {
  it('Änderung eines anderen Rechners: gemeldet beim Fokus, aber höchstens alle 30 Sekunden; ohne Änderung nichts', async () => {
    installieren();
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${NAS}/allgemein.json`, { buero: 'Alt' });
    let jetzt = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => jetzt);
    const k = await laden();
    const f = vi.fn();
    k.konfigBeobachten('allgemein', f);
    expect((await k.allgemeinLaden()).buero).toBe('Alt');
    legeAn(`${NAS}/allgemein.json`, { buero: 'Neu' });
    const fokus = async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((r) => setTimeout(r, 10));
    };
    await fokus();
    expect(f).not.toHaveBeenCalled();
    jetzt += k.NACHLESEN_ABSTAND_MS + 1;
    await fokus();
    expect(f).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(k.bueroName()).toBe('Neu'));
    jetzt += k.NACHLESEN_ABSTAND_MS + 1;
    await fokus();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('ein Stand für Druckkopf, Excel und Dateinamen', () => {
  it('Ändern in einem anderen Fenster: bueroName und Namensschema folgen, ohne dass hier jemand liest', async () => {
    setze('allgemein', { buero: 'Alt' });
    const k = await laden();
    expect(k.bueroName()).toBe('');
    await k.allgemeinLaden();
    expect(k.bueroName()).toBe('Alt');
    // Ableiten fremder Daten ändert den Stand nicht
    k.allgemeinAus({ buero: 'Fremd' });
    expect(k.bueroName()).toBe('Alt');
    setze('allgemein', { buero: 'Neu', umsatzsteuer: 7, bueroProfil: { anschrift: 'Weg 1\n12345 Ort' } });
    window.dispatchEvent(new StorageEvent('storage', { key: 'arch-tools:konfig-geaendert', newValue: JSON.stringify({ bereiche: ['allgemein'] }) }));
    await vi.waitFor(() => expect(k.bueroName()).toBe('Neu'));
    expect(k.umsatzsteuerVorgabe()).toBe(7);
    expect(k.bueroProfil()).toEqual({ anschrift: 'Weg 1\n12345 Ort' });
  });

  it('useBuero und useAllgemein folgen einer Änderung sofort – Ausdruck und Excel nennen dasselbe Büro', async () => {
    setze('allgemein', { buero: 'Alt' });
    const k = await laden();
    const { useBuero } = await import('../ui/DruckKopf');
    const { useAllgemein } = await import('./konfigHooks');
    const Anzeige = () => {
      const a = useAllgemein();
      return createElement('p', null, `${useBuero()}|${a.geladen}|${a.fehler}`);
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const warten = () => act(() => new Promise((r) => setTimeout(r, 10)));
    act(() => root.render(createElement(Anzeige)));
    expect(host.textContent).toBe('|false|null');
    await warten();
    expect(host.textContent).toBe('Alt|true|null');
    await act(async () => void (await k.allgemeinAendern({ buero: 'Neu' })));
    await warten();
    expect(host.textContent).toBe('Neu|true|null');
    expect(k.bueroName()).toBe('Neu');
    act(() => root.unmount());
  });

  it('ein vor der Änderung begonnenes, langsames Lesen überholt den neuen Stand nicht', async () => {
    installieren();
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Alt', umsatzsteuer: 16 });
    const k = await laden();
    await k.konfigOrt();
    // das nächste Lesen der Datei hat seinen Inhalt schon, kommt aber erst nach der Freigabe an
    const tauri = (window as unknown as { __TAURI_INTERNALS__: { invoke: (b: string, a: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const echt = tauri.invoke;
    let freigeben!: () => void;
    const bremse = new Promise<void>((r) => (freigeben = r));
    let gebremst = false;
    tauri.invoke = async (b, a) => {
      const wert = await echt(b, a);
      if (!gebremst && b === 'read_binary_file' && a.path === `${BASIS}/allgemein.json`) {
        gebremst = true;
        await bremse;
      }
      return wert;
    };
    const altes = k.konfigLesen('allgemein');
    await vi.waitFor(() => expect(gebremst).toBe(true));
    await k.allgemeinAendern({ buero: 'Neu', umsatzsteuer: 19 });
    expect(k.bueroName()).toBe('Neu');
    freigeben();
    expect(await altes).toMatchObject({ buero: 'Alt' });
    expect(k.bueroName()).toBe('Neu');
    expect(k.umsatzsteuerVorgabe()).toBe(19);
    // späteres Lesen gilt wieder
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Später' });
    await k.konfigLesen('allgemein');
    expect(k.bueroName()).toBe('Später');
  });

  it('Lesefehler: der Hook nennt ihn und behält den letzten Stand', async () => {
    installieren();
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Alt' });
    const k = await laden();
    const { konfigBereichNeuLesen, useAllgemein } = await import('./konfigHooks');
    const Anzeige = () => {
      const a = useAllgemein();
      return createElement('p', null, `${a.wert.buero}|${a.fehler ? 'Fehler' : 'ok'}`);
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const warten = () => act(() => new Promise((r) => setTimeout(r, 10)));
    act(() => root.render(createElement(Anzeige)));
    await warten();
    expect(host.textContent).toBe('Alt|ok');
    attrappe.dateien.set(`${BASIS}/allgemein.json`, btoa('{ kaputt'));
    k.konfigGeaendertMelden(['allgemein']);
    await warten();
    expect(host.textContent).toBe('Alt|Fehler');
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Neu' });
    await act(() => konfigBereichNeuLesen('allgemein'));
    expect(host.textContent).toBe('Neu|ok');
    act(() => root.unmount());
  });
});

describe('Zeiger auf den Speicherort nicht lesbar', () => {
  /** Lesen von konfig.json scheitert so oft */
  const sperren = (mal: number) => {
    const i = (window as unknown as { __TAURI_INTERNALS__: { invoke: (b: string, a: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const echt = i.invoke;
    i.invoke = (b, a) => (b === 'read_binary_file' && a.path === `${BASIS}/konfig.json` && mal-- > 0 ? Promise.reject(new Error('gesperrt')) : echt(b, a));
  };

  it('kurz gesperrt: neuer Versuch, die Netzwerkinstallation gilt', async () => {
    installieren();
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${NAS}/allgemein.json`, { buero: 'Büro' });
    sperren(2);
    const k = await laden();
    expect((await k.konfigOrt())?.modus).toBe('netzwerk');
  });

  it('bleibt gesperrt bzw. beschädigt: Fehler statt still Einzelplatz – gelesen und geschrieben wird nichts', async () => {
    installieren();
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Lokal' });
    sperren(99);
    const k = await laden();
    await expect(k.konfigOrt()).rejects.toThrow('Der Speicherort der Einstellungen lässt sich nicht lesen');
    await expect(k.allgemeinLaden()).rejects.toThrow('gesperrt');
    await expect(k.allgemeinAendern({ buero: 'X' })).rejects.toThrow('gesperrt');
    expect(lies(`${BASIS}/allgemein.json`)).toEqual({ buero: 'Lokal' });
  });

  it('beschädigt: Speicherort neu festlegen sichert den alten Zeiger; ein lesbarer bleibt unangetastet', async () => {
    installieren();
    const kaputt = btoa('{ "modus": "netz');
    attrappe.dateien.set(`${BASIS}/konfig.json`, kaputt);
    legeAn(`${NAS}/allgemein.json`, { buero: 'Büro' });
    const k = await laden();
    await expect(k.konfigOrt()).rejects.toBeInstanceOf(k.KonfigZeigerUnlesbar);
    expect(await k.konfigZeigerNeu({ modus: 'netzwerk', ordner: NAS })).toBe(true);
    expect((await k.allgemeinLaden()).buero).toBe('Büro');
    const sicherung = [...attrappe.dateien.keys()].find((p) => p.startsWith(`${BASIS}/konfig.json.defekt-`))!;
    expect(attrappe.dateien.get(sicherung)).toBe(kaputt);
    expect(await k.konfigZeigerNeu({ modus: 'einzelplatz' })).toBe(false);
    expect(lies(`${BASIS}/konfig.json`)).toEqual({ modus: 'netzwerk', ordner: NAS });
  });
});

describe('Büroprofil, Umsatzsteuer, Benutzer, Rechner', () => {
  it('Büroprofil: nur die übergebenen Felder werden ersetzt, unbekannte bleiben; Liste aus dem frischen Stand geändert', async () => {
    setze('allgemein', { projekte: ['A'], bueroProfil: { anschrift: 'Weg 1', stempel: 'neuere Version' }, unbekannt: 1 });
    const k = await laden();
    const a = await k.allgemeinAendern((s) => ({ projekte: [...s.projekte, 'B'], bueroProfil: { fusszeile: 'Bank' } }));
    expect(a.bueroProfil).toEqual({ anschrift: 'Weg 1', fusszeile: 'Bank' });
    expect(roh('allgemein')).toEqual({ projekte: ['A', 'B'], bueroProfil: { anschrift: 'Weg 1', stempel: 'neuere Version', fusszeile: 'Bank' }, unbekannt: 1 });
  });

  it('Umsatzsteuer: 19 ohne Einstellung bzw. bei unbrauchbarem Wert', async () => {
    const k = await laden();
    expect(k.umsatzsteuerVorgabe()).toBe(19);
    for (const x of ['7', -1, 101, NaN]) expect(k.allgemeinAus({ umsatzsteuer: x }).umsatzsteuer).toBeUndefined();
    expect(k.allgemeinAus({ umsatzsteuer: 0 }).umsatzsteuer).toBe(0);
  });

  it('Benutzer und Rechner bleiben auf diesem Rechner – auch in einer Netzwerkinstallation und im Notbetrieb', async () => {
    installieren();
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    attrappe.nasErreichbar = false;
    const k = await laden();
    await k.benutzerAendern({ kuerzel: ' AB ' });
    expect(await k.benutzerAendern({ name: 'Anna Beispiel' })).toEqual({ kuerzel: 'AB', name: 'Anna Beispiel' });
    expect(k.benutzer()).toEqual({ kuerzel: 'AB', name: 'Anna Beispiel' });
    expect(await k.rechnerAendern({ qgis: 'C:\\QGIS\\qgis_process.bat' })).toEqual({ qgis: 'C:\\QGIS\\qgis_process.bat' });
    expect(lies(`${BASIS}/rechner.json`)).toEqual({ qgis: 'C:\\QGIS\\qgis_process.bat' });
    expect([...attrappe.dateien.keys()].some((p) => p.startsWith(NAS))).toBe(false);
  });

  it('jeder bekannte Bereich hat einen lesbaren Namen', async () => {
    const k = await laden();
    for (const b of [...k.LOKALE_BEREICHE.filter((x) => x !== 'konfig'), 'allgemein', 'excel-vorlagen', 'kostenkatalog']) expect(k.bereichName(b)).not.toMatch(/\.json$/);
  });
});

describe('Bereich, dessen erstes Lesen scheitert', () => {
  it.each(['konfigLesen', 'allgemeinAendern'] as const)('ein anderer Leser hat danach Erfolg (%s): useAllgemein folgt sofort, ohne Schleife', async (wie) => {
    installieren();
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Musterbüro' });
    attrappe.unlesbar.add(`${BASIS}/allgemein.json`);
    const k = await laden();
    const { useAllgemein } = await import('./konfigHooks');
    let stand: { buero?: string; fehler: string | null } | null = null;
    const Leser = () => {
      const a = useAllgemein();
      stand = { buero: a.wert.buero, fehler: a.fehler };
      return null;
    };
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const warten = () => new Promise((r) => setTimeout(r, 20));
    await act(async () => {
      root.render(createElement(Leser));
      await warten();
    });
    expect(stand!.fehler).toContain('Zugriff verweigert');
    attrappe.unlesbar.clear();
    const gemeldet = vi.fn();
    k.konfigBeobachten('allgemein', gemeldet);
    await act(async () => {
      await (wie === 'konfigLesen' ? k.konfigLesen('allgemein') : k.allgemeinAendern({}));
      await warten();
    });
    expect(stand).toEqual({ buero: 'Musterbüro', fehler: null });
    await act(async () => {
      await k.konfigLesen('allgemein');
      await warten();
    });
    expect(gemeldet).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });

  it('wird beim Zurückkehren nachgelesen: useAllgemein bekommt die Einstellungen statt der Vorgaben, der Fehler verschwindet', async () => {
    installieren();
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Musterbüro' });
    attrappe.unlesbar.add(`${BASIS}/allgemein.json`);
    const k = await laden();
    const { useAllgemein } = await import('./konfigHooks');
    const gesehen: { buero?: string; fehler: string | null }[] = [];
    const Leser = () => {
      const a = useAllgemein();
      gesehen.push({ buero: a.wert.buero, fehler: a.fehler });
      return null;
    };
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => {
      root.render(createElement(Leser));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(gesehen.at(-1)!.buero).toBeUndefined();
    expect(gesehen.at(-1)!.fehler).toContain('Zugriff verweigert');
    const jetzt = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(jetzt + k.NACHLESEN_ABSTAND_MS + 1);
    const zurueck = () =>
      act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((r) => setTimeout(r, 20));
      });
    await zurueck(); // noch immer gesperrt
    expect(gesehen.at(-1)!.fehler).toContain('Zugriff verweigert');
    attrappe.unlesbar.clear();
    vi.spyOn(Date, 'now').mockReturnValue(jetzt + 2 * k.NACHLESEN_ABSTAND_MS + 2);
    await zurueck();
    expect(gesehen.at(-1)).toEqual({ buero: 'Musterbüro', fehler: null });
    expect(k.bueroName()).toBe('Musterbüro');
    act(() => root.unmount());
  });
});
