// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexedDbNachbau } from '../__fixtures__/indexedDb';
import { schliessenVorbereiten } from './rahmen';
import { ABWARTEN_MAX_MS, verzoegertesSchreiben, zwischenspeicher, zwischenstandAbwarten, zwischenstandAutomatik, zwischenstandLaden } from './zwischenstand';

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
    return {
      uebernehmen,
      ergebnis: zwischenstandLaden({ app: o.app, lesen: async () => o.roh, pruefen: o.pruefen ?? ((x) => String(x)), darf: () => o.darf ?? true, uebernehmen, abgelehnt: () => {} }),
    };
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

describe('Neues Projekt, bevor der alte Zwischenstand gelesen ist', () => {
  /** Projekt A ungespeichert in der Datenbank; `offen` ist das Projekt der App */
  async function app(kennung: string, abgelehnt: (stand: string, laden: () => void) => void | Promise<void> = () => {}) {
    const s = zwischenspeicher({ db: kennung, stores: ['autosave'] });
    await s.schreiben('projekt', 'A');
    const z = { offen: 'leer', gelesen: () => {} };
    const bereit = new Promise<void>((r) => (z.gelesen = r));
    const geholt = zwischenstandLaden({
      app: kennung,
      lesen: async () => (await bereit, s.lesen('projekt')),
      pruefen: String,
      darf: () => z.offen === 'leer',
      uebernehmen: (x) => (z.offen = x),
      abgelehnt,
    });
    const automatik = zwischenstandAutomatik({ app: kennung, schreiben: () => s.schreiben('projekt', z.offen), ms: 1 });
    return { s, z, geholt, automatik };
  }

  it('zwischenstandAbwarten endet erst nach dem Laden – die Rückfrage sieht die ungespeicherte Arbeit; ohne Lesen sofort', async () => {
    await zwischenstandAbwarten();
    const { z, geholt, automatik } = await app('w1');
    let gewartet = false;
    const warten = zwischenstandAbwarten().then(() => (gewartet = true));
    await new Promise((r) => setTimeout(r, 5));
    expect(gewartet).toBe(false);
    z.gelesen();
    await warten;
    expect(z.offen).toBe('A');
    expect(await geholt).toBe(true);
    automatik.beenden();
  });

  it('wartet nicht endlos auf ein hängendes Lesen', async () => {
    const { z, geholt, automatik } = await app('w2');
    vi.useFakeTimers();
    const warten = zwischenstandAbwarten();
    await vi.advanceTimersByTimeAsync(ABWARTEN_MAX_MS);
    await warten;
    vi.useRealTimers();
    z.gelesen();
    await geholt;
    automatik.beenden();
  });

  it('ein abgelehnter Stand wird angeboten und bis zur Antwort nicht überschrieben, danach wird nachgeholt', async () => {
    let antworten = () => {};
    const abgelehnt = vi.fn((_stand: string, _laden: () => void) => new Promise<void>((r) => (antworten = r)));
    const { s, z, geholt, automatik } = await app('w3', abgelehnt);
    z.offen = 'B';
    automatik.planen();
    await new Promise((r) => setTimeout(r, 10)); // das Schreiben ist fällig, der alte Stand noch ungelesen
    expect(await s.lesen('projekt')).toBe('A');
    z.gelesen();
    expect(await geholt).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(abgelehnt).toHaveBeenCalledWith('A', expect.any(Function));
    expect(z.offen).toBe('B');
    expect(await s.lesen('projekt')).toBe('A');
    expect(await automatik.jetzt()).toBe(false); // vor dem Schließen: B ist noch nicht gesichert
    antworten();
    await new Promise((r) => setTimeout(r, 10));
    expect(await s.lesen('projekt')).toBe('B');
    automatik.beenden();
  });

  it('„laden“ übernimmt den abgelehnten Stand doch noch', async () => {
    const { z, geholt, automatik } = await app('w4', (_stand, laden) => laden());
    z.offen = 'B';
    z.gelesen();
    await geholt;
    await new Promise((r) => setTimeout(r, 5));
    expect(z.offen).toBe('A');
    automatik.beenden();
  });
});
