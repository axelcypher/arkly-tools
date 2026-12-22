// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attrappe, BASIS, installieren, legeAn, lies, NAS } from '../__fixtures__/konfigAttrappe';

/** Übernahme alter Werte je Rechner in den gemeinsamen Einstellungsspeicher */

const laden = async () => {
  vi.resetModules();
  return import('./lokaleUebernahme');
};
const ZIEL = `${BASIS}/probe.json`;
const altWert = (k: string) => () => localStorage.getItem(k) ?? undefined;

beforeEach(() => {
  localStorage.clear();
  installieren();
});
afterEach(() => {
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('lokale Übernahme', () => {
  it('gemeinsam leer: übernimmt einmal, der alte Eintrag bleibt; ein späteres Entfernen bleibt bestehen', async () => {
    localStorage.setItem('alt', 'Wert A');
    legeAn(ZIEL, { anderes: 1 });
    const u = { id: 'probe', titel: 'Probe', bereich: 'probe', feld: ['a', 'b'], alt: altWert('alt') };
    let m = await laden();
    m.lokaleUebernahmeAnmelden(u);
    expect(await m.lokaleUebernahmenAusfuehren()).toEqual([]);
    expect(lies(ZIEL)).toEqual({ anderes: 1, a: { b: 'Wert A' } });
    expect(localStorage.getItem('alt')).toBe('Wert A');
    legeAn(ZIEL, { anderes: 1 });
    m = await laden();
    m.lokaleUebernahmeAnmelden(u);
    await m.lokaleUebernahmenAusfuehren();
    expect(lies(ZIEL)).toEqual({ anderes: 1 });
  });

  it('gemeinsam steht anderes: nichts wird überschrieben, erst die Entscheidung gilt', async () => {
    localStorage.setItem('alt', 'Wert A');
    legeAn(ZIEL, { a: 'Wert B' });
    const m = await laden();
    m.lokaleUebernahmeAnmelden({ id: 'probe', titel: 'Probe', bereich: 'probe', feld: ['a'], alt: altWert('alt') });
    expect(await m.lokaleUebernahmenAusfuehren()).toEqual([{ id: 'probe', titel: 'Probe', herkunft: 'auf diesem Rechner', alt: 'Wert A', gemeinsam: 'Wert B' }]);
    expect(lies(ZIEL)).toEqual({ a: 'Wert B' });
    await m.lokaleUebernahmeEntscheiden('probe', 'alt');
    expect(lies(ZIEL)).toEqual({ a: 'Wert A' });
    legeAn(ZIEL, { a: 'Wert C' });
    expect(await m.lokaleUebernahmenAusfuehren()).toEqual([]);
  });

  it('„gemeinsam“ belässt den Wert und fragt nicht wieder', async () => {
    localStorage.setItem('alt', 'Wert A');
    legeAn(ZIEL, { a: 'Wert B' });
    const m = await laden();
    m.lokaleUebernahmeAnmelden({ id: 'probe', titel: 'Probe', bereich: 'probe', feld: ['a'], alt: altWert('alt') });
    await m.lokaleUebernahmenAusfuehren();
    await m.lokaleUebernahmeEntscheiden('probe', 'gemeinsam');
    expect(lies(ZIEL)).toEqual({ a: 'Wert B' });
    expect(await m.lokaleUebernahmenAusfuehren()).toEqual([]);
  });

  it('schreibt ein anderer Rechner dazwischen, gilt sein Wert – und es wird gefragt', async () => {
    localStorage.setItem('alt', 'Wert A');
    attrappe.dazwischen = () => {
      attrappe.dazwischen = null;
      legeAn(ZIEL, { a: 'Wert B' });
    };
    const m = await laden();
    m.lokaleUebernahmeAnmelden({ id: 'probe', titel: 'Probe', bereich: 'probe', feld: ['a'], alt: altWert('alt') });
    expect(await m.lokaleUebernahmenAusfuehren()).toHaveLength(1);
    expect(lies(ZIEL)).toEqual({ a: 'Wert B' });
  });

  it('ergänzt Listen, ohne Gemeinsames zu ersetzen', async () => {
    legeAn(ZIEL, { a: ['x'] });
    const m = await laden();
    m.lokaleUebernahmeAnmelden<string[]>({
      id: 'probe',
      titel: 'Probe',
      bereich: 'probe',
      feld: ['a'],
      alt: () => ['x', 'y'],
      ergaenzen: (alt, g) => (Array.isArray(g) ? [...new Set([...(g as string[]), ...alt])] : null),
    });
    expect(await m.lokaleUebernahmenAusfuehren()).toEqual([]);
    expect(lies(ZIEL)).toEqual({ a: ['x', 'y'] });
  });

  it('zentraler Vermerk: gilt für alle Rechner', async () => {
    const u = { id: 'probe', titel: 'Probe', bereich: 'probe', feld: ['a'], alt: () => 'Wert A', vermerk: 'zentral' as const };
    let m = await laden();
    m.lokaleUebernahmeAnmelden(u);
    await m.lokaleUebernahmenAusfuehren();
    expect(lies(ZIEL)).toEqual({ a: 'Wert A', uebernahmen: ['probe'] });
    // anderer Rechner, Wert inzwischen entfernt
    localStorage.clear();
    legeAn(ZIEL, { uebernahmen: ['probe'] });
    m = await laden();
    m.lokaleUebernahmeAnmelden(u);
    await m.lokaleUebernahmenAusfuehren();
    expect(lies(ZIEL)).toEqual({ uebernahmen: ['probe'] });
  });

  it('im Notbetrieb geschieht nichts und nichts wird vermerkt', async () => {
    localStorage.setItem('alt', 'Wert A');
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    attrappe.nasErreichbar = false;
    const m = await laden();
    m.lokaleUebernahmeAnmelden({ id: 'probe', titel: 'Probe', bereich: 'probe', feld: ['a'], alt: altWert('alt') });
    expect(await m.lokaleUebernahmenAusfuehren()).toEqual([]);
    expect(localStorage.getItem('arch-tools:lokale-uebernahme')).toBeNull();
  });

  it('ein Bereich mit unerwartetem Aufbau bleibt unberührt', async () => {
    legeAn(ZIEL, ['Liste']);
    const m = await laden();
    m.lokaleUebernahmeAnmelden({ id: 'probe', titel: 'Probe', bereich: 'probe', feld: ['a'], alt: () => 'Wert A' });
    await m.lokaleUebernahmenAusfuehren();
    expect(lies(ZIEL)).toEqual(['Liste']);
  });
});
