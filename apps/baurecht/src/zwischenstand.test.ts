// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexedDbNachbau } from '@core/__fixtures__/indexedDb';
import { readProjectFile } from '@core/archive';
import { baurechtAusRoh } from '@core/baurecht/projekt';
import { projektdateiAendern, projektdateiRoh } from '@core/projektdatei';
import { beispielOap } from './beispiel.test';

/** Projektdatei auf der Platte; null = nicht erreichbar */
const d = vi.hoisted(() => ({ datei: null as Uint8Array | null, fragen: [] as string[], antwort: null as ((id: string | null) => void) | null }));
vi.mock('@core/ui/Rueckfrage', async (original) => ({
  ...(await original<typeof import('@core/ui/Rueckfrage')>()),
  // Rückfragen beantwortet der Test über d.antwort
  fragen: (f: { titel: string; text?: string }) => {
    d.fragen.push(`${f.titel}: ${f.text}`);
    return new Promise((r) => (d.antwort = r));
  },
  aenderungenSpeichern: async (name: string) => {
    d.fragen.push(`speichern? ${name}`);
    return false;
  },
}));
vi.mock('@core/platform/projektordner', async (original) => ({
  ...(await original<typeof import('@core/platform/projektordner')>()),
  tauriProjektordner: {
    liesMitStand: async () => {
      if (!d.datei) throw new Error('Netzlaufwerk nicht erreichbar');
      return { daten: d.datei, stand: { groesse: 1, geaendert: 1 } };
    },
  },
}));

let n = indexedDbNachbau();
let ende: (() => void) | null = null;
beforeEach(() => {
  n = indexedDbNachbau();
  vi.stubGlobal('indexedDB', n.indexedDB);
  localStorage.clear();
  vi.resetModules();
  d.datei = beispielOap();
  d.fragen = [];
  d.antwort = null;
});
afterEach(() => {
  ende?.();
  ende = null;
  vi.unstubAllGlobals();
});

const QUELLE = { art: 'ordner', root: '/p', pfad: 'Haus.oap', datei: '/p/Haus.oap' } as const;
const stand = () => n.steuerung.datenbanken.get('arch-tools-baurecht')?.get('zwischenstand')?.get('stand');

/** wie ein Start der App: frische Module, Zwischenstand einrichten */
async function starten() {
  ende?.();
  vi.resetModules();
  const { useBaurecht, istGeaendert } = await import('./store');
  const z = (await import('./zwischenstand')).zwischenstandEinrichten();
  const { schliessenVorbereiten } = await import('@core/platform/rahmen');
  ende = z.beenden;
  return { useBaurecht, istGeaendert, z, sichern: schliessenVorbereiten };
}
const oeffnen = (s: Awaited<ReturnType<typeof starten>>, quelle: Parameters<ReturnType<typeof s.useBaurecht.getState>['projektSetzen']>[0] = QUELLE) => {
  const b = beispielOap();
  s.useBaurecht.getState().projektSetzen(quelle, readProjectFile(b), projektdateiRoh(b));
};

describe('Zwischenstand von LEXIO', () => {
  it('ungespeicherte Arbeit steht vor dem Schließen in der Ablage und ist beim nächsten Start wieder da – mit Datei und Ausgangsstand', async () => {
    const a = await starten();
    await a.z.geholt;
    oeffnen(a);
    a.useBaurecht.getState().merkmalSetzen('Gebäudeart', 'Doppelhaushälfte');
    a.useBaurecht.getState().einreichungSetzen('2027-03-01');
    expect(await a.sichern()).toBe('fertig');

    const b = await starten();
    expect(await b.z.geholt).toBe(true);
    const s = b.useBaurecht.getState();
    expect(s).toMatchObject({ quelle: QUELLE, antrag: 'BAUA 1', antraege: ['BAUA 1'], merkmale: { Gebäudeart: 'Doppelhaushälfte' }, merkmaleDatei: { Gebäudeart: 'Einfamilienhaus' } });
    expect(s.pruefung.einreichung).toBe('2027-03-01');
    expect(s.wiederhergestellt).toBeGreaterThan(0);
    expect(b.istGeaendert(s)).toBe(true);
    // Verwerfen: der Stand der Datei
    s.antragWaehlen(s.antrag);
    expect(b.istGeaendert(b.useBaurecht.getState())).toBe(false);
    expect(b.useBaurecht.getState().wiederhergestellt).toBeNull();
  });

  it('Projekt und Rohdaten kommen frisch aus der Projektdatei; ist sie nicht erreichbar, gilt der gemerkte Stand', async () => {
    const a = await starten();
    oeffnen(a);
    a.useBaurecht.getState().einreichungSetzen('2027-03-01');
    await a.sichern();
    d.datei = projektdateiAendern(beispielOap(), (roh) => ({ ...roh, name: 'Umbenannt' }));
    const b = await starten();
    await b.z.geholt;
    expect(b.useBaurecht.getState().project?.name).toBe('Umbenannt');
    d.datei = null;
    // der vorige Start lief nicht lange genug für den Startschutz (sonst gälte er als abgestürzt)
    localStorage.clear();
    const c = await starten();
    expect(await c.z.geholt).toBe(true);
    expect(c.useBaurecht.getState().project?.name).toBe('EFH Musterweg');
    expect(c.useBaurecht.getState().pruefung.einreichung).toBe('2027-03-01');
  });

  it('eine Datei ohne Ort (Web, neues Projekt) kommt mit ihrem Inhalt zurück', async () => {
    const a = await starten();
    oeffnen(a, { art: 'datei', name: 'EFH.oap', bytes: beispielOap() });
    a.useBaurecht.getState().einreichungSetzen('2027-03-01');
    await a.sichern();
    const b = await starten();
    await b.z.geholt;
    const { quelle, project } = b.useBaurecht.getState();
    expect(quelle).toMatchObject({ art: 'datei', name: 'EFH.oap' });
    expect(project?.storeys).toHaveLength(2);
  });

  it('nach dem Speichern bleibt nichts liegen; ohne Änderung wird nichts abgelegt', async () => {
    const a = await starten();
    oeffnen(a);
    await a.sichern();
    expect(stand()).toBeUndefined();
    a.useBaurecht.getState().einreichungSetzen('2027-03-01');
    await a.sichern();
    expect(stand()).toBeTruthy();
    a.useBaurecht.getState().gespeichert({ ...projektdateiRoh(beispielOap()), baurecht: { pruefungen: { 'BAUA 1': a.useBaurecht.getState().pruefung } } });
    await a.sichern();
    expect(stand()).toBeUndefined();
  });

  it('ein inzwischen geöffnetes Projekt bleibt, und der nicht wiederhergestellte Stand wird dadurch nicht gelöscht; Unlesbares stört den Start nicht', async () => {
    const a = await starten();
    oeffnen(a);
    a.useBaurecht.getState().einreichungSetzen('2027-03-01');
    await a.sichern();
    const b = await starten();
    oeffnen(b, { art: 'datei', name: 'Anderes.oap', bytes: beispielOap() });
    expect(await b.z.geholt).toBe(false);
    expect(b.useBaurecht.getState().quelle).toMatchObject({ name: 'Anderes.oap' });
    await b.sichern();
    expect(baurechtAusRoh({ baurecht: { pruefungen: { a: (stand() as { pruefung: unknown }).pruefung } } }).pruefungen.a.einreichung).toBe('2027-03-01');

    n.steuerung.datenbanken.get('arch-tools-baurecht')!.get('zwischenstand')!.set('stand', { quelle: 'kaputt' });
    const c = await starten();
    expect(await c.z.geholt).toBe(false);
    expect(c.useBaurecht.getState().quelle).toBeNull();
  });

  /** Start mit einem ungespeicherten Stand (Einreichung 2027-03-01) in der Ablage */
  async function mitAltemStand() {
    const a = await starten();
    oeffnen(a);
    a.useBaurecht.getState().einreichungSetzen('2027-03-01');
    await a.sichern();
    return starten();
  }
  const abgelegt = () => (stand() as { pruefung: { einreichung?: string } } | undefined)?.pruefung.einreichung;
  const ANDERES = { art: 'datei', name: 'Anderes.oap', bytes: beispielOap() } as const;

  it('anderes Projekt geöffnet und geändert, bevor der alte Stand gelesen ist: er wird nicht überschrieben, sondern angeboten und lässt sich laden', async () => {
    const b = await mitAltemStand();
    oeffnen(b, ANDERES);
    b.useBaurecht.getState().einreichungSetzen('2028-01-01');
    expect(await b.z.geholt).toBe(false);
    // solange nicht entschieden ist, schreibt nichts darüber
    expect(await b.sichern()).not.toBe('fertig');
    expect(abgelegt()).toBe('2027-03-01');
    expect(d.fragen).toHaveLength(1);
    expect(d.fragen[0]).toMatch(/^Ungespeicherte Änderungen der letzten Sitzung: .*„EFH Musterweg“/);
    // laden: erst die Rückfrage der App zum offenen Projekt
    const { verwerfenFrageAnmelden } = await import('./zwischenstand');
    const frage = vi.fn(async () => true);
    verwerfenFrageAnmelden(frage);
    d.antwort!('laden');
    await vi.waitFor(() => expect(b.useBaurecht.getState().quelle).toMatchObject(QUELLE));
    expect(frage).toHaveBeenCalledTimes(1);
    expect(b.useBaurecht.getState().pruefung.einreichung).toBe('2027-03-01');
    await b.sichern();
    expect(abgelegt()).toBe('2027-03-01');
  });

  it('alter Stand ausdrücklich verworfen: der Eintrag gehört danach dem offenen Projekt – ohne Änderungen ist er weg, sonst steht dessen Stand da', async () => {
    const b = await mitAltemStand();
    oeffnen(b, ANDERES);
    await b.z.geholt;
    await vi.waitFor(() => expect(d.antwort).not.toBeNull());
    d.antwort!('verwerfen');
    await vi.waitFor(() => expect(stand()).toBeUndefined(), { timeout: 3000 });
    b.useBaurecht.getState().einreichungSetzen('2028-01-01');
    await b.sichern();
    expect(abgelegt()).toBe('2028-01-01');
  });

  it('„Neu“, „Öffnen“, ATLAS und Projektwahl warten auf den alten Stand: er ist dann geladen, und die Rückfrage nennt ihn', async () => {
    const b = await mitAltemStand();
    const { verwerfenOk } = await import('./App');
    expect(await verwerfenOk()).toBe(false);
    expect(b.useBaurecht.getState()).toMatchObject({ quelle: QUELLE, pruefung: { einreichung: '2027-03-01' } });
    expect(d.fragen).toEqual(['speichern? EFH Musterweg']);
  }, 30_000);

  it('eine Änderung, die während des Ablegens zurückgenommen wird, bleibt nicht als Zwischenstand liegen', async () => {
    const a = await starten();
    await a.z.geholt;
    oeffnen(a);
    a.useBaurecht.getState().einreichungSetzen('2027-03-01');
    const laeuft = a.sichern();
    await vi.waitFor(() => expect(n.steuerung.geschrieben).toBe(1), { interval: 0 });
    a.useBaurecht.getState().einreichungSetzen('');
    await laeuft;
    await a.sichern();
    expect(stand()).toBeUndefined();
  });
});
