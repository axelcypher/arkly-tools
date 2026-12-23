// @vitest-environment happy-dom
/** Desktop: Neu, Öffnen, Speichern und Speichern unter gegen einen Projektordner im Speicher */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8 } from 'fflate';
import { readProjectFile } from '@core/archive';
import { baurechtAusRoh } from '@core/baurecht/projekt';
import type { SpeicherProjektordner } from '@core/platform/projektordner';
import { projektdateiAendern, projektdateiRoh } from '@core/projektdatei';
import type { SaveMergedOptions } from '@core/platform/files';

const d = vi.hoisted(() => ({
  fs: null as unknown,
  oeffnen: null as string | null,
  ziel: null as string | null,
  dialoge: 0,
  beiDialog: null as (() => void) | null,
  sicherung: [] as boolean[],
  fehler: [] as string[],
  /** Antwort auf „Änderungen speichern?“ und die gestellten Fragen */
  antwort: (() => true) as (name: string, speichern: () => unknown) => unknown,
  fragen: [] as string[],
}));
const fs = () => d.fs as SpeicherProjektordner;
vi.mock('@core/platform/projektordner', async (original) => {
  const o = await original<typeof import('@core/platform/projektordner')>();
  d.fs = new o.SpeicherProjektordner();
  return { ...o, tauriProjektordner: d.fs };
});
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  isTauri: () => true,
  openFileWithPath: async () => (d.oeffnen ? { name: d.oeffnen.split('/').pop()!, pfad: d.oeffnen, bytes: fs().eintraege.get(d.oeffnen)! } : null),
  saveMergedFile: async (o: SaveMergedOptions) => {
    const ziel = o.pfad!;
    const daten = o.build(fs().eintraege.get(ziel) ?? null);
    d.sicherung.push(!!o.sicherung?.());
    fs().setze(ziel, daten);
    return ziel;
  },
}));
// Speichern-Dialog: `beiDialog` = was währenddessen geschieht (eine andere App speichert)
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original<typeof import('@tauri-apps/api/core')>()),
  invoke: async (befehl: string) => {
    if (befehl !== 'pick_save_path') return null;
    d.dialoge++;
    d.beiDialog?.();
    return d.ziel;
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ isMaximized: async () => false, onResized: async () => () => undefined, onCloseRequested: async () => () => undefined }) }));
vi.mock('@core/ui/Rueckfrage', async (original) => ({
  ...(await original<typeof import('@core/ui/Rueckfrage')>()),
  aenderungenSpeichern: async (name: string, speichern: () => unknown) => {
    d.fragen.push(name);
    return d.antwort(name, speichern);
  },
  oeffnenFehlgeschlagen: async (_e: unknown, datei?: string) => void d.fehler.push(datei ?? ''),
}));

const { App, speichern, verwerfenOk, wiederhergestelltVerwerfen } = await import('./App');
const { ausProjektwahl, dateiOeffnen, neuesProjekt } = await import('./projekt');
const { beispielOap } = await import('./beispiel.test');
const { istGeaendert, useBaurecht } = await import('./store');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 30000 });

const st = () => useBaurecht.getState();
const inDatei = (pfad: string) => projektdateiRoh(fs().eintraege.get(pfad)!);
const einreichung = (pfad: string) => baurechtAusRoh(inDatei(pfad)).pruefungen['BAUA 1']?.einreichung;

const HAUS = '/p/Haus/Haus.oap';
/** das nächste Lesen der Projektdatei hält an, bis `weiter` aufgerufen wird */
const lesenAnhalten = () => {
  const lies = fs().liesMitStand.bind(fs());
  let weiter = () => {};
  const tor = new Promise<void>((r) => (weiter = r));
  vi.spyOn(fs(), 'liesMitStand').mockImplementationOnce(async (root, pfad) => {
    await tor;
    return lies(root, pfad);
  });
  return () => weiter();
};

beforeEach(() => {
  fs().eintraege.clear();
  fs().setze('/p/Haus/Haus.oap', beispielOap());
  Object.assign(d, { oeffnen: '/p/Haus/Haus.oap', ziel: null, dialoge: 0, beiDialog: null, sicherung: [], fehler: [], fragen: [], antwort: () => true });
  st().schliessen();
});

describe('LEXIO auf dem Desktop: Projektdatei', () => {
  it('eine über den Dateidialog geöffnete Datei speichert „Speichern“ ohne Dialog an ihrem Ort', async () => {
    expect(await dateiOeffnen()).toBe(true);
    expect(st().quelle).toEqual({ art: 'ordner', root: '/p/Haus', pfad: 'Haus.oap', datei: '/p/Haus/Haus.oap' });
    st().einreichungSetzen('2027-03-01');
    expect(await speichern()).toBe(true);
    expect(d.dialoge).toBe(0);
    expect(einreichung('/p/Haus/Haus.oap')).toBe('2027-03-01');
    expect(istGeaendert(st())).toBe(false);
  });

  it('Neu: leeres Projekt ohne Ort – das erste Speichern fragt danach, das nächste nicht mehr; Abbrechen speichert nichts', async () => {
    neuesProjekt();
    expect(st().quelle).toMatchObject({ art: 'datei', name: 'Neues Projekt.oap' });
    st().einreichungSetzen('2027-03-01');
    expect(await speichern()).toBe(false);
    expect(istGeaendert(st())).toBe(true);
    d.ziel = '/p/Neu/Neu.oap';
    expect(await speichern()).toBe(true);
    expect(st().quelle).toMatchObject({ art: 'ordner', datei: '/p/Neu/Neu.oap' });
    expect(istGeaendert(st())).toBe(false);
    st().einreichungSetzen('2027-04-01');
    await speichern();
    expect(d.dialoge).toBe(2);
    expect(baurechtAusRoh(inDatei('/p/Neu/Neu.oap')).pruefungen[st().antrag].einreichung).toBe('2027-04-01');
  });

  it('Speichern unter: die Änderungen stehen nur in der neuen Datei, die danach die offene ist; die alte bleibt, wie sie war', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    d.ziel = '/p/Kopie/Kopie.oap';
    expect(await speichern(true)).toBe(true);
    expect(st().gespeichertMeldung?.text).toBe('Gespeichert');
    expect(einreichung('/p/Haus/Haus.oap')).toBeUndefined();
    expect(einreichung('/p/Kopie/Kopie.oap')).toBe('2027-03-01');
    // das übrige Projekt ist mitgekommen (Räume, Abschnitte anderer Apps)
    expect(readProjectFile(fs().eintraege.get(d.ziel)!).storeys).toHaveLength(2);
    expect(inDatei(d.ziel).formulare).toEqual(inDatei('/p/Haus/Haus.oap').formulare);
    expect(st().quelle).toMatchObject({ datei: '/p/Kopie/Kopie.oap' });
    expect(d.sicherung).toEqual([false]);
    // eine fremde Datei wird nur mit Sicherungskopie ersetzt
    fs().setze('/p/Alt.oap', new Uint8Array([1, 2, 3]));
    d.ziel = '/p/Alt.oap';
    await speichern(true);
    expect(st().gespeichertMeldung?.text).toBe('Gespeichert');
    expect(d.sicherung).toEqual([false, true]);
    await speichern();
    expect(st().gespeichertMeldung?.text).toBe('Gespeichert – keine Änderungen');
  });

  it('Speichern unter auf dieselbe Datei führt zusammen: was eine andere App bei offenem Dialog speichert, bleibt', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    d.ziel = '\\p\\haus\\HAUS.oap';
    // Windows findet die Datei auch in dieser Schreibweise
    const andereApp = () => {
      const neu = projektdateiAendern(fs().eintraege.get('/p/Haus/Haus.oap')!, (roh) => ({ ...roh, andereApp: 'gespeichert' }))!;
      fs().setze('/p/Haus/Haus.oap', neu);
      fs().setze(d.ziel!, neu);
    };
    d.beiDialog = andereApp;
    expect(await speichern(true)).toBe(true);
    const roh = inDatei(d.ziel);
    expect(roh.andereApp).toBe('gespeichert');
    expect(einreichung(d.ziel)).toBe('2027-03-01');
    expect(d.sicherung).toEqual([false]);
    // auch zwischen Lesen und Schreiben: es gilt der Inhalt, den das Schreiben vorfindet
    d.beiDialog = null;
    st().einreichungSetzen('2027-04-01');
    const lies = fs().liesMitStand.bind(fs());
    const spion = vi.spyOn(fs(), 'liesMitStand').mockImplementationOnce(async (root, pfad) => {
      const r = await lies(root, pfad);
      fs().setze(d.ziel!, projektdateiAendern(fs().eintraege.get(d.ziel!)!, (x) => ({ ...x, andereApp: 'noch einmal' }))!);
      return r;
    });
    expect(await speichern(true)).toBe(true);
    spion.mockRestore();
    expect(inDatei(d.ziel).andereApp).toBe('noch einmal');
    expect(einreichung(d.ziel)).toBe('2027-04-01');
  });

  it('Speichern unter, wenn die offene Datei inzwischen fehlt: das Projekt entsteht aus dem offenen Stand', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    fs().eintraege.delete('/p/Haus/Haus.oap');
    d.ziel = '/p/Neu.oap';
    expect(await speichern(true)).toBe(true);
    expect(einreichung('/p/Neu.oap')).toBe('2027-03-01');
    expect(readProjectFile(fs().eintraege.get('/p/Neu.oap')!).name).toBe('EFH Musterweg');
  });

  it('ältere JSON-Fassung: lässt sich öffnen und unter neuem Ort als Archiv speichern – das Original bleibt', async () => {
    const json = strToU8(JSON.stringify(projektdateiRoh(beispielOap())));
    fs().setze('/p/alt.json', json);
    d.oeffnen = '/p/alt.json';
    expect(await dateiOeffnen()).toBe(true);
    expect(st().antrag).toBe('BAUA 1');
    expect(st().merkmale.Gebäudeart).toBe('Einfamilienhaus');
    st().einreichungSetzen('2027-03-01');
    d.ziel = '/p/alt.oap';
    expect(await speichern()).toBe(true);
    expect(einreichung('/p/alt.oap')).toBe('2027-03-01');
    expect(fs().eintraege.get('/p/alt.json')).toEqual(json);
  });

  it('während der Dateiwahl weitergearbeitet: erst nach Rückfrage ersetzen; eine unlesbare Datei fragt nicht erst', async () => {
    await dateiOeffnen();
    const weiter = vi.fn(async () => false);
    const laeuft = dateiOeffnen(weiter);
    st().einreichungSetzen('2027-03-01');
    expect(await laeuft).toBe(false);
    expect(weiter).toHaveBeenCalledTimes(1);
    expect(st().pruefung.einreichung).toBe('2027-03-01');
    fs().setze('/p/kaputt.oap', new Uint8Array([1, 2, 3]));
    d.oeffnen = '/p/kaputt.oap';
    const nochmal = dateiOeffnen(weiter);
    st().einreichungSetzen('2027-04-01');
    expect(await nochmal).toBe(false);
    expect(weiter).toHaveBeenCalledTimes(1);
    expect(d.fehler).toEqual(['kaputt.oap']);
  });

  it('aus der Projektwahl: Pfad im Projektordner, auch bei anderer Schreibweise des Ordners', async () => {
    fs().setze('/p/Haus/00 Projekt/Haus.oap', beispielOap());
    await ausProjektwahl({ ordner: '/p/Haus/', datei: '/p/Haus/00 Projekt/Haus.oap' });
    expect(st().quelle).toMatchObject({ pfad: '00 Projekt/Haus.oap' });
  });

  it('während des Speicherns weitergearbeitet: ein zweites Speichern schreibt danach den neueren Stand', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    const erstes = speichern();
    st().einreichungSetzen('2027-04-01');
    const zweites = speichern();
    expect(zweites).not.toBe(erstes);
    expect(await erstes).toBe(true);
    expect(await zweites).toBe(true);
    expect(einreichung('/p/Haus/Haus.oap')).toBe('2027-04-01');
    expect(istGeaendert(st())).toBe(false);
  });

  it('gleichzeitige Änderungen anderer Apps bleiben beim Speichern an Ort und Stelle', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    fs().setze('/p/Haus/Haus.oap', projektdateiAendern(fs().eintraege.get('/p/Haus/Haus.oap')!, (roh) => ({ ...roh, name: 'Umbenannt' }))!);
    await speichern();
    expect(inDatei('/p/Haus/Haus.oap').name).toBe('Umbenannt');
    expect(einreichung('/p/Haus/Haus.oap')).toBe('2027-03-01');
  });
});

describe('LEXIO auf dem Desktop: Projektwechsel während des Lesens und Schreibens', () => {
  const HALLE = '/p/Halle/Halle.oap';
  const halle = () => fs().setze(HALLE, projektdateiAendern(beispielOap(), (roh) => ({ ...roh, name: 'Halle' }))!);
  afterEach(() => vi.restoreAllMocks());

  it('anderes Projekt geöffnet, während gespeichert wird: es bleibt unberührt, gespeichert ist der Stand vom Beginn in der alten Datei', async () => {
    halle();
    const vorherHalle = fs().eintraege.get(HALLE);
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    const los = lesenAnhalten();
    const laeuft = speichern();
    await ausProjektwahl({ ordner: '/p/Halle', datei: HALLE });
    st().einreichungSetzen('2028-01-01');
    const { quelle, project } = st();
    const meldungVorher = st().gespeichertMeldung;
    los();
    expect(await laeuft).toBe(true);
    expect(einreichung(HAUS)).toBe('2027-03-01');
    expect(fs().eintraege.get(HALLE)).toBe(vorherHalle);
    expect(st().quelle).toBe(quelle);
    expect(st().project).toBe(project);
    expect(st().project?.name).toBe('Halle');
    expect(st().pruefung.einreichung).toBe('2028-01-01');
    expect(istGeaendert(st())).toBe(true);
    expect(st().gespeichertMeldung).toBe(meldungVorher);
  });

  it('Speichern im neuen Projekt, während das alte noch speichert, speichert danach das neue', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    const los = lesenAnhalten();
    const erstes = speichern();
    neuesProjekt();
    d.ziel = '/p/Neu/Neu.oap';
    const zweites = speichern();
    los();
    expect(await erstes).toBe(true);
    expect(await zweites).toBe(true);
    expect(st().quelle).toMatchObject({ datei: '/p/Neu/Neu.oap' });
  });

  it('Speichern unter: anderes Projekt geöffnet, während der Dialog offen ist – in die gewählte Datei kommt das alte', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    d.ziel = '/p/Kopie.oap';
    d.beiDialog = neuesProjekt;
    expect(await speichern(true)).toBe(true);
    expect(einreichung('/p/Kopie.oap')).toBe('2027-03-01');
    expect(st().quelle).toMatchObject({ art: 'datei', name: 'Neues Projekt.oap' });
    expect(st().project?.name).not.toBe('EFH Musterweg');
  });

  it('anderer Antrag gewählt, während gespeichert wird: dessen Angaben bleiben, der gespeicherte Stand ist beim Zurückwechseln da', async () => {
    fs().setze(HAUS, projektdateiAendern(beispielOap(), (roh) => ({ ...roh, baurecht: { pruefungen: { 'BAUA 2': { fakten: {}, festlegungen: {}, protokolle: [], einreichung: '2029-01-01' } } } }))!);
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    const los = lesenAnhalten();
    const laeuft = speichern();
    st().antragWaehlen('BAUA 2');
    st().faktSetzen('gebaeude.beheizt', true, 'TP');
    los();
    await laeuft;
    expect(einreichung(HAUS)).toBe('2027-03-01');
    expect(st()).toMatchObject({ antrag: 'BAUA 2', pruefung: { einreichung: '2029-01-01', fakten: { 'gebaeude.beheizt': { wert: true } } } });
    expect(baurechtAusRoh(inDatei(HAUS)).pruefungen['BAUA 2'].fakten['gebaeude.beheizt']).toBeUndefined();
    expect(istGeaendert(st())).toBe(true);
    st().antragWaehlen('BAUA 1');
    expect(st().pruefung.einreichung).toBe('2027-03-01');
    expect(istGeaendert(st())).toBe(false);
  });

  it('Rückfrage, solange gespeichert wird: erst abwarten – ist danach nichts offen, fragt sie nicht', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    const los = lesenAnhalten();
    const laeuft = speichern();
    const frage = verwerfenOk();
    los();
    expect(await frage).toBe(true);
    expect(d.fragen).toEqual([]);
    await laeuft;
  });

  it('beim Speichern aus der Rückfrage weitergearbeitet: es wird erneut gefragt, nichts geht still verloren', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    d.antwort = (_name, sichern) => {
      if (d.fragen.length > 1) return false;
      const p = sichern();
      st().einreichungSetzen('2027-04-01');
      return p;
    };
    expect(await verwerfenOk()).toBe(false);
    expect(d.fragen).toEqual(['EFH Musterweg', 'EFH Musterweg']);
    expect(einreichung(HAUS)).toBe('2027-03-01');
    expect(st().pruefung.einreichung).toBe('2027-04-01');
  });

  it('Projektwahl: ändert sich der offene Stand während des Lesens, wird vor dem Übernehmen erneut gefragt; Abbrechen lässt ihn stehen', async () => {
    halle();
    const los = lesenAnhalten();
    const oeffnet = ausProjektwahl({ ordner: '/p/Halle', datei: HALLE }, verwerfenOk);
    await new Promise((r) => setTimeout(r));
    // der Zwischenstand der letzten Sitzung kommt erst jetzt
    const b = beispielOap();
    st().projektSetzen({ art: 'ordner', root: '/p/Haus', pfad: 'Haus.oap', datei: HAUS }, readProjectFile(b), projektdateiRoh(b));
    st().einreichungSetzen('2027-03-01');
    d.antwort = () => false;
    los();
    expect(await oeffnet).toBe(false);
    expect(d.fragen).toEqual(['EFH Musterweg']);
    expect(st()).toMatchObject({ quelle: { datei: HAUS }, pruefung: { einreichung: '2027-03-01' } });
  });

  it('dieselbe Datei erneut geöffnet und dabei gespeichert: danach steht der gespeicherte Stand da', async () => {
    await dateiOeffnen();
    d.antwort = (_name, sichern) => sichern();
    st().einreichungSetzen('2027-03-01');
    expect(await ausProjektwahl({ ordner: '/p/Haus', datei: HAUS }, verwerfenOk)).toBe(true);
    expect(st().pruefung.einreichung).toBe('2027-03-01');
    // während der Dateiwahl geändert
    const laeuft = dateiOeffnen(verwerfenOk);
    st().einreichungSetzen('2027-04-01');
    expect(await laeuft).toBe(true);
    expect(st().pruefung.einreichung).toBe('2027-04-01');
  });
});

describe('LEXIO auf dem Desktop: Oberfläche', () => {
  let root: ReturnType<typeof createRoot> | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    document.body.innerHTML = '';
  });
  const taste = (key: string, o: KeyboardEventInit = {}) =>
    act(async () => {
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...o }));
      await new Promise((r) => setTimeout(r, 50));
    });

  it('Kürzel und Fenstertitel: Strg+S speichert, Strg+Umschalt+S fragt nach dem Ort, Strg+P öffnet das Prüfprotokoll; dort speichert Strg+S weiter', async () => {
    await dateiOeffnen();
    st().wiederherstellen({ ...(st() as Required<ReturnType<typeof st>>), quelle: st().quelle!, project: st().project!, roh: st().roh!, zeit: 1_700_000_000_000 });
    const host = document.body.appendChild(document.createElement('div'));
    act(() => {
      root = createRoot(host);
      root.render(createElement(App));
    });
    // ein wiederhergestellter Zwischenstand zeigt gleich das Projekt, nicht die Projektwahl
    expect(document.querySelector('.pw-ebene')).toBeNull();
    expect(host.textContent).toContain('Ungespeicherter Stand vom');
    act(() => st().einreichungSetzen('2027-03-01'));
    expect(document.title).toBe('• EFH Musterweg – LEXIO');
    await taste('s');
    expect(einreichung('/p/Haus/Haus.oap')).toBe('2027-03-01');
    expect(document.title).toBe('EFH Musterweg – LEXIO');
    expect(host.textContent).not.toContain('Ungespeicherter Stand vom');
    d.ziel = '/p/Kopie.oap';
    await taste('S', { shiftKey: true });
    expect(st().quelle).toMatchObject({ datei: '/p/Kopie.oap' });
    await taste('p');
    expect(document.querySelector('.report.br-protokoll')).toBeTruthy();
    act(() => st().einreichungSetzen('2027-05-01'));
    await taste('s');
    expect(einreichung('/p/Kopie.oap')).toBe('2027-05-01');
  });

  const app = () => {
    const host = document.body.appendChild(document.createElement('div'));
    act(() => {
      root = createRoot(host);
      root.render(createElement(App));
    });
    return host;
  };
  const wiederhergestellt = (zeit: number) => st().wiederherstellen({ ...(st() as Required<ReturnType<typeof st>>), quelle: st().quelle!, project: st().project!, roh: st().roh!, zeit });

  it('Strg+S, während des Schreibens „Neu“: am neuen Projekt erscheint kein Hinweis des vorigen Speicherns', async () => {
    await dateiOeffnen();
    wiederhergestellt(1);
    app();
    const hinweise = () => [...document.querySelectorAll('[data-hinweis="gespeichert"]')].map((x) => x.textContent);
    await taste('s');
    expect(hinweise()).toEqual([expect.stringContaining('Gespeichert')]);
    act(() => document.querySelector<HTMLElement>('[data-hinweis="gespeichert"] button')!.click());
    act(() => st().einreichungSetzen('2027-03-01'));
    const los = lesenAnhalten();
    await taste('s');
    act(() => neuesProjekt());
    los();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(einreichung(HAUS)).toBe('2027-03-01');
    expect(st().project?.name).not.toBe('EFH Musterweg');
    expect(hinweise()).toEqual([]);
  });

  it('Zwischenstand verwerfen, während gespeichert wird: erst abwarten – gespeichert bleibt gespeichert, inzwischen Eingetragenes bleibt', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    wiederhergestellt(5);
    const los = lesenAnhalten();
    const laeuft = speichern();
    st().merkmalSetzen('Bundesland', 'Test');
    const verwirft = wiederhergestelltVerwerfen(st());
    los();
    await laeuft;
    await verwirft;
    expect(einreichung(HAUS)).toBe('2027-03-01');
    expect(st().pruefung.einreichung).toBe('2027-03-01');
    expect(st().merkmale.Bundesland).toBe('Test');
  });

  it('Zwischenstand verwerfen: nur der Stand, für den gefragt wurde; Gegenprobe', async () => {
    await dateiOeffnen();
    st().einreichungSetzen('2027-03-01');
    wiederhergestellt(5);
    const gefragt = st();
    // inzwischen ist etwas anderes offen
    wiederhergestellt(6);
    await wiederhergestelltVerwerfen(gefragt);
    expect(st().pruefung.einreichung).toBe('2027-03-01');
    await wiederhergestelltVerwerfen(st());
    expect(st().pruefung.einreichung).toBeUndefined();
    expect(st().wiederhergestellt).toBeNull();
  });
});
