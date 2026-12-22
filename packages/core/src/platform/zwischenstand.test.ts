// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexedDbNachbau } from '../__fixtures__/indexedDb';
import { schliessenVorbereiten } from './rahmen';
import { verzoegertesSchreiben, zwischenspeicher, zwischenstandAutomatik, zwischenstandLaden } from './zwischenstand';

let n = indexedDbNachbau();
beforeEach(() => {
  n = indexedDbNachbau();
  vi.stubGlobal('indexedDB', n.indexedDB);
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('Zwischenspeicher (IndexedDB)', () => {
  it('liest, was die bisherige Fassung der App unter demselben Namen abgelegt hat; schreibt, löscht, listet', async () => {
    n.steuerung.datenbanken.set('grz-nachweis', new Map([['autosave', new Map([['projekt', { datei: 'alt.oap' }]])]]));
    const s = zwischenspeicher({ db: 'grz-nachweis', stores: ['autosave'] });
    expect(await s.lesen('projekt')).toEqual({ datei: 'alt.oap' });
    await s.schreiben('zwei', 2);
    expect(await s.schluessel()).toEqual(['projekt', 'zwei']);
    await s.loeschen('projekt');
    expect(await s.lesen('projekt')).toBeUndefined();
    // eine Verbindung für alles
    expect(n.steuerung.geoeffnet).toBe(1);
  });

  it('mehrere Stores (Fotos neben dem Stand)', async () => {
    const s = zwischenspeicher({ db: 'arch-tools-entzerrung', stores: ['stand', 'fotos'] });
    await s.schreiben('f1', new Uint8Array([1]), 'fotos');
    await s.schreiben('stand', { dirty: true });
    expect(await s.schluessel('fotos')).toEqual(['f1']);
    expect(await s.schluessel()).toEqual(['stand']);
  });

  it('Abbruch (Speicher voll), Hängen und blockiertes Öffnen sind Fehler – danach geht es weiter', async () => {
    const s = zwischenspeicher({ db: 'x', stores: ['a'], zeitlimit: 20 });
    n.steuerung.naechste = 'abbruch';
    await expect(s.schreiben('k', 1)).rejects.toThrow('abgebrochen');
    n.steuerung.naechste = 'haengt';
    await expect(s.schreiben('k', 1)).rejects.toThrow('länger als 20 ms');
    n.steuerung.blockiert = true;
    await expect(s.schreiben('k', 1)).rejects.toThrow('blockiert');
    n.steuerung.blockiert = false;
    await s.schreiben('k', 1);
    expect(await s.lesen('k')).toBe(1);
  });

  it('ohne IndexedDB: Speicher im Programm, Werte sind Kopien', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const s = zwischenspeicher({ db: 'x', stores: ['a'] });
    const w = { a: 1 };
    await s.schreiben('k', w);
    w.a = 2;
    expect(await s.lesen('k')).toEqual({ a: 1 });
    expect(await s.schluessel()).toEqual(['k']);
  });
});

describe('Verzögert schreiben', () => {
  it('bündelt, schreibt nicht doppelt, der neuere Stand zuletzt', async () => {
    let stand = 1;
    const geschrieben: number[] = [];
    const v = verzoegertesSchreiben(async () => {
      const s = stand;
      await new Promise((r) => setTimeout(r, 5));
      geschrieben.push(s);
    }, 1000);
    v.planen();
    v.planen();
    const a = v.jetzt();
    const b = v.jetzt();
    await new Promise((r) => setTimeout(r, 0)); // das erste Schreiben läuft
    stand = 2;
    v.planen();
    expect(await Promise.all([a, b, v.jetzt()])).toEqual([true, true, true]);
    expect(geschrieben).toEqual([1, 2]);
    expect(await v.jetzt()).toBe(true);
    expect(geschrieben).toEqual([1, 2]);
  });

  it('nach einem Fehler false und beim nächsten Aufruf erneut; abgesagt gibt es nichts mehr zu sichern', async () => {
    let geht = false;
    const schreiben = vi.fn(async () => {
      if (!geht) throw new Error('voll');
    });
    const v = verzoegertesSchreiben(schreiben, 1000);
    v.planen();
    expect(await v.jetzt()).toBe(false);
    expect(await v.jetzt()).toBe(false);
    geht = true;
    expect(await v.jetzt()).toBe(true);
    expect(schreiben).toHaveBeenCalledTimes(3);
    geht = false;
    v.planen();
    await v.jetzt();
    v.absagen();
    expect(await v.jetzt()).toBe(true);
    expect(schreiben).toHaveBeenCalledTimes(4);
  });
});

describe('Automatik der App', () => {
  it('schreibt vor dem Schließen und beim Verlassen der Seite sofort; ein Fehler hält das Schließen auf', async () => {
    const s = zwischenspeicher({ db: 'app', stores: ['autosave'] });
    let stand = 'eins';
    const a = zwischenstandAutomatik({ app: 'app', schreiben: () => s.schreiben('projekt', stand), ms: 100_000 });
    a.planen();
    expect(await schliessenVorbereiten()).toBe('fertig');
    expect(await s.lesen('projekt')).toBe('eins');
    stand = 'zwei';
    a.planen();
    window.dispatchEvent(new Event('pagehide'));
    await a.jetzt();
    expect(await s.lesen('projekt')).toBe('zwei');
    a.planen();
    n.steuerung.naechste = 'abbruch';
    expect(await schliessenVorbereiten()).toBe('fehler');
    a.beenden();
    expect(await schliessenVorbereiten()).toBe('fertig');
  });
});

describe('Beim Start wiederherstellen', () => {
  const laden = (o: { app: string; roh?: unknown; darf?: boolean; pruefen?: (x: unknown) => string | null }) => {
    const uebernehmen = vi.fn();
    return { uebernehmen, ergebnis: zwischenstandLaden({ app: o.app, lesen: async () => o.roh, pruefen: o.pruefen ?? ((x) => String(x)), darf: () => o.darf ?? true, uebernehmen }) };
  };

  it('übernimmt nur einen brauchbaren Stand und nie über geöffnete Arbeit', async () => {
    const gut = laden({ app: 'a1', roh: 'x' });
    expect(await gut.ergebnis).toBe(true);
    expect(gut.uebernehmen).toHaveBeenCalledWith('x');
    for (const o of [
      { roh: undefined },
      { roh: 'x', darf: false },
      { roh: 'x', pruefen: () => null },
      {
        roh: 'x',
        pruefen: () => {
          throw new Error('kaputt');
        },
      },
    ]) {
      const r = laden({ app: 'a2', ...o });
      expect(await r.ergebnis).toBe(false);
      expect(r.uebernehmen).not.toHaveBeenCalled();
    }
  });

  it('nach einem Absturz beim letzten Laden: bleibt liegen (Startschutz)', async () => {
    localStorage.setItem('a3.zwischenstand', 'laeuft');
    const r = laden({ app: 'a3', roh: 'x' });
    expect(await r.ergebnis).toBe(false);
    expect(r.uebernehmen).not.toHaveBeenCalled();
  });
});
