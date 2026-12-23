import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEntz } from './store';

/**
 * Datenpfade ohne Oberfläche: Speichern (ungespeichert-Kennzeichen, kein Doppelspeichern), Zwischenspeicher in der
 * IndexedDB (Fotos für Rückgängig/Wiederholen bleiben, fehlende werden nachgetragen; vor dem Schließen wird ausstehendes
 * Schreiben abgeschlossen) und Öffnen mit Pfad.
 */

type SpeicherOptionen = { build: () => Uint8Array; pfad: string | null; vorhandenLesen?: boolean; stand?: { groesse: number; geaendert: number } | null; defaultName: string };
const datei = vi.hoisted(() => ({
  speichern: null as null | ((o: SpeicherOptionen) => Promise<string | null>),
  oeffnen: null as null | (() => Promise<{ name: string; pfad: string | null; bytes: Uint8Array } | null>),
  /** Stand je Pfad für dateiStandLesen */
  staende: new Map<string, { groesse: number; geaendert: number } | null>(),
  /** Antwort auf die Rückfrage nach abgelehntem Speichern */
  antwort: null as string | null,
  fragen: [] as string[],
  meldungen: [] as string[],
  /** Antworten der Reihe nach (überschreibt `antwort`, solange welche da sind) */
  antworten: [] as string[],
  knoepfe: [] as string[][],
  /** läuft vor dem Lesen jedes Fotos */
  vorFoto: null as null | ((name: string) => void | Promise<void>),
  tauri: false,
  gezeigt: [] as string[],
  /** Rückfragen „Änderungen speichern?“ und ihre Antwort (true = weiter) */
  rueckfragen: 0,
  /** Rückmeldungen „Gespeichert“ */
  gemeldet: 0,
  weiter: true,
  /** Antwort „Speichern“ statt `weiter`: führt das Speichern der App aus (so oft, danach gilt `weiter`) */
  rueckfrageSpeichern: 0,
  /** so oft scheitert ordnerZeigen noch */
  zeigenFehler: 0,
  /** IndexedDB-Attrappe: Schreiben scheitert (Transaktion meldet einen Fehler) */
  idbFehler: false,
  /** Transaktion bricht beim Abschluss ab (nur onabort, z. B. Speicherplatz voll) */
  idbAbbruch: false,
  /** Transaktionen enden erst auf Abruf */
  idbWarten: null as null | (() => void)[],
  /** zuletzt bei vorDemSchliessen angemeldete Funktion (ihr Ergebnis direkt prüfen) */
  vorbereitung: null as null | (() => Promise<void | boolean> | void | boolean),
}));
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  saveMergedFile: (o: SpeicherOptionen) => datei.speichern!(o),
  isTauri: () => datei.tauri,
  openFileWithPath: () => datei.oeffnen!(),
}));
vi.mock('@core/platform/projektordner', async (original) => ({
  ...(await original<typeof import('@core/platform/projektordner')>()),
  ordnerZeigen: async (p: string) => {
    if (datei.zeigenFehler > 0) {
      datei.zeigenFehler--;
      throw new Error('kein Explorer');
    }
    datei.gezeigt.push(p);
  },
}));
vi.mock('@core/platform/rahmen', async (original) => {
  const o = await original<typeof import('@core/platform/rahmen')>();
  return {
    ...o,
    vorDemSchliessen: (f: Parameters<typeof o.vorDemSchliessen>[0]) => {
      datei.vorbereitung = f;
      return o.vorDemSchliessen(f);
    },
  };
});
vi.mock('@core/ui/gespeichertMelden', () => ({ gespeichertMelden: () => void datei.gemeldet++ }));
vi.mock('./dateistand', () => ({ dateiStandLesen: async (p: string) => (datei.staende.has(p) ? datei.staende.get(p) : undefined) }));
vi.mock('@core/ui/Rueckfrage', async (original) => ({
  ...(await original<typeof import('@core/ui/Rueckfrage')>()),
  fragen: async (f: { titel: string; knoepfe: { id: string }[] }) => {
    datei.fragen.push(f.titel);
    datei.knoepfe.push(f.knoepfe.map((k) => k.id));
    return datei.antworten.length ? datei.antworten.shift()! : datei.antwort;
  },
  meldung: async (titel: string, text: string) => {
    datei.meldungen.push(`${titel}|${text}`);
  },
  // vor Neu/Öffnen mit ungespeicherten Änderungen: „Nicht speichern“
  aenderungenSpeichern: async (_name: string, speichern: () => Promise<boolean>) => {
    datei.rueckfragen++;
    if (!datei.rueckfrageSpeichern) return datei.weiter;
    datei.rueckfrageSpeichern--;
    return speichern();
  },
}));

vi.mock('./bilder', async (original) => {
  const o = await original<typeof import('./bilder')>();
  return {
    ...o,
    fotoEinlesen: async (f: File) => {
      if (!datei.vorFoto) return o.fotoEinlesen(f);
      await datei.vorFoto(f.name);
      return { name: f.name.replace(/\.[^.]+$/, ''), mime: 'image/png', breite: 10, hoehe: 8, daten: new Uint8Array(await f.arrayBuffer()) };
    },
  };
});

/** kleine IndexedDB-Attrappe: zwei Speicher, Ergebnisse asynchron wie im Browser */
function attrappe() {
  const daten: Record<string, Map<string, unknown>> = { stand: new Map(), fotos: new Map() };
  const db = {
    createObjectStore: () => undefined,
    transaction: (store: string) => {
      const m = daten[store];
      const anfragen: { result?: unknown; onsuccess?: () => void }[] = [];
      const anfrage = (f: () => unknown) => {
        const r: (typeof anfragen)[number] = { result: f() };
        anfragen.push(r);
        return r;
      };
      // wie im Browser: erst melden die Anfragen ihr Ergebnis, dann endet die Transaktion
      const fertig = () => {
        anfragen.forEach((r) => r.onsuccess?.());
        t.oncomplete?.();
      };
      const t: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; error?: Error; objectStore: () => unknown } = {
        objectStore: () => ({
          put: (v: unknown, k: string) => anfrage(() => m.set(k, v)),
          get: (k: string) => anfrage(() => m.get(k)),
          getAllKeys: () => anfrage(() => [...m.keys()]),
          delete: (k: string) => anfrage(() => m.delete(k)),
        }),
      };
      setTimeout(() => {
        if (datei.idbFehler) {
          t.error = new Error('Speicher voll');
          t.onerror?.();
        } else if (datei.idbAbbruch) {
          t.error = new Error('Speicherplatz voll');
          t.onabort?.();
        } else if (datei.idbWarten) datei.idbWarten.push(fertig);
        else fertig();
      }, 0);
      return t;
    },
  };
  (globalThis as { indexedDB?: unknown }).indexedDB = {
    open: () => {
      const r: { result: unknown; onupgradeneeded?: () => void; onsuccess?: () => void } = { result: db };
      setTimeout(() => {
        r.onupgradeneeded?.();
        r.onsuccess?.();
      }, 0);
      return r;
    },
  };
  return daten;
}
const idb = attrappe();

const { speichern, speichernBefehl, verwendeteFotos, oeffnen, fotoImProjektOeffnen, fotosHinzufuegen, zwischenspeicherStarten, zwischenstandVerwerfen, neu } = await import('./projekt');
const { schliessenVorbereiten } = await import('@core/platform/rahmen');
const { SpeicherProjektordner } = await import('@core/platform/projektordner');
const { DateiVonAussenGeaendert } = await import('@core/platform/files');
const { standSchreiben, fotoSchreiben } = await import('./speicher');
const { entpacken, packen } = await import('./datei');
const { mitEbene } = await import('./store');

const bytes = (n: number, v = 7) => new Uint8Array(n).fill(v);

beforeEach(() => {
  useEntz.getState().laden({ fotos: [] }, {}, null);
  datei.staende.clear();
  datei.fragen = [];
  datei.meldungen = [];
  datei.antworten = [];
  datei.knoepfe = [];
  datei.tauri = false;
  datei.vorFoto = null;
  datei.idbFehler = false;
  datei.idbAbbruch = false;
  datei.idbWarten = null;
  datei.gezeigt = [];
  datei.zeigenFehler = 0;
  datei.rueckfragen = 0;
  datei.gemeldet = 0;
  datei.weiter = true;
  datei.rueckfrageSpeichern = 0;
  datei.antwort = null;
  idb.stand.clear();
  idb.fotos.clear();
});

describe('Speichern', () => {
  it('Änderung während des Speicherns bleibt als ungespeichert markiert', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5));
    let weiter: (v: string) => void = () => undefined;
    datei.speichern = (o) => {
      o.build();
      return new Promise((r) => (weiter = r));
    };
    const lauf = speichern();
    const { foto, ebene } = { foto: useEntz.getState().doc.fotos[0], ebene: useEntz.getState().doc.fotos[0].ebenen[0] };
    useEntz.getState().aendern(mitEbene(foto.id, ebene.id, (e) => ({ ...e, name: 'Nord' })));
    weiter('/Projekt/Süd.entz');
    expect(await lauf).toBe(true);
    expect(useEntz.getState().dateiname).toBe('/Projekt/Süd.entz');
    expect(useEntz.getState().dirty).toBe(true);
  });

  it('Gegenprobe: ohne Änderung ist danach alles gespeichert; der Pfad wird wiederverwendet', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5));
    const pfade: (string | null)[] = [];
    datei.speichern = async (o) => {
      pfade.push(o.pfad);
      o.build();
      return 'C:\\Projekt\\Süd.entz';
    };
    expect(await speichern()).toBe(true);
    expect(useEntz.getState().dirty).toBe(false);
    useEntz.getState().aendern((d) => ({ fotos: d.fotos.map((f) => ({ ...f, name: 'Ost' })) }));
    await speichern();
    expect(pfade).toEqual([null, 'C:\\Projekt\\Süd.entz']);
  });

  it('Rückgängig bis zum gespeicherten Stand: nicht mehr ungespeichert; ein Schritt weiter wieder', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Hof', 'image/png', 10, 8, bytes(4));
    datei.speichern = async () => '/büro/Hof.entz';
    expect(await speichern()).toBe(true);
    useEntz.getState().aendern((d) => ({ fotos: d.fotos.map((f) => ({ ...f, name: 'Hof neu' })) }), { aktion: 'Foto umbenannt' });
    expect(useEntz.getState().dirty).toBe(true);
    useEntz.getState().rueckgaengig();
    expect(useEntz.getState().dirty).toBe(false);
    useEntz.getState().rueckgaengig(); // vor das Speichern zurück
    expect(useEntz.getState().dirty).toBe(true);
    useEntz.getState().wiederholen();
    expect(useEntz.getState()).toMatchObject({ dirty: false, futureAktionen: ['Foto umbenannt'] });
  });

  it('Öffnen über den Dateidialog übernimmt den Pfad (Speichern schreibt in dieselbe Datei)', async () => {
    const z = packen(
      { fotos: [{ ...useEntz.getState().doc.fotos[0], id: 'a1', name: 'Hof', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] }] },
      { a1: bytes(4) },
    );
    datei.oeffnen = async () => ({ name: 'Hof.entz', pfad: 'C:\\Projekt\\Hof.entz', bytes: z });
    await oeffnen();
    expect(useEntz.getState().dateiname).toBe('C:\\Projekt\\Hof.entz');
    expect(useEntz.getState().doc.fotos[0].name).toBe('Hof');
    expect(idb.fotos.has('a1')).toBe(true);
  });
});

describe('Speichern während eines laufenden Speicherns (R3)', () => {
  /** Schreiben endet erst auf Abruf; merkt sich je Schreibvorgang den Namen des Fotos in der Datei */
  const langsam = () => {
    const geschrieben: string[] = [];
    const enden: ((pfad?: string | null) => void)[] = [];
    datei.speichern = (o) => {
      geschrieben.push(entpacken(o.build()).doc.fotos[0].name);
      return new Promise((r) => enden.push((pfad = '/Projekt/A.entz') => r(pfad)));
    };
    return { geschrieben, ende: (i: number, pfad?: string | null) => vi.waitFor(() => expect(enden[i]).toBeDefined()).then(() => enden[i](pfad)) };
  };
  const umbenennen = (name: string) => useEntz.getState().aendern((d) => ({ fotos: d.fotos.map((f) => ({ ...f, name })) }));
  beforeEach(() => useEntz.getState().fotoHinzufuegen('f1', 'A1', 'image/png', 10, 8, bytes(4)));

  it('„Neu“ und in der Rückfrage „Speichern“: der aktuelle Stand steht in der Datei, nicht nur der des laufenden Speicherns', async () => {
    const { geschrieben, ende } = langsam();
    const erstes = speichern();
    umbenennen('A2');
    datei.rueckfrageSpeichern = 1;
    const lauf = neu();
    await ende(0);
    expect(await erstes).toBe(true);
    await ende(1);
    await lauf;
    expect(geschrieben).toEqual(['A1', 'A2']);
    expect(datei.rueckfragen).toBe(1);
    expect(useEntz.getState()).toMatchObject({ doc: { fotos: [] }, dirty: false });
  });

  it('Änderung, während die Rückfrage speichert: erneut fragen; Abbrechen behält sie', async () => {
    const { geschrieben, ende } = langsam();
    datei.rueckfrageSpeichern = 1;
    datei.weiter = false;
    const lauf = neu();
    await vi.waitFor(() => expect(geschrieben).toEqual(['A1']));
    umbenennen('A2');
    await ende(0);
    await lauf;
    expect(datei.rueckfragen).toBe(2);
    expect(useEntz.getState()).toMatchObject({ dirty: true, doc: { fotos: [{ name: 'A2' }] } });
  });

  it('Gegenprobe: zweites Strg+S ohne Änderung schreibt nicht noch einmal; mit Änderung den neuen Stand', async () => {
    const { geschrieben, ende } = langsam();
    let laeufe = [speichern(), speichern()];
    await ende(0);
    expect(await Promise.all(laeufe)).toEqual([true, true]);
    expect(geschrieben).toEqual(['A1']);
    umbenennen('A2');
    laeufe = [speichern()];
    umbenennen('A3');
    laeufe.push(speichern(), speichern());
    await ende(1);
    await ende(2);
    expect(await Promise.all(laeufe)).toEqual([true, true, true]);
    expect(geschrieben).toEqual(['A1', 'A2', 'A3']);
    expect(useEntz.getState().dirty).toBe(false);
  });

  it('inzwischen ein anderes Dokument: das neue wird nicht ungefragt gespeichert', async () => {
    const { geschrieben, ende } = langsam();
    const erstes = speichern();
    const zweites = speichern();
    await neu();
    useEntz.getState().fotoHinzufuegen('f2', 'B', 'image/png', 10, 8, bytes(4));
    await ende(0);
    await Promise.all([erstes, zweites]);
    expect(geschrieben).toEqual(['A1']);
    expect(useEntz.getState().dirty).toBe(true);
  });

  it('Rückmeldung „Gespeichert“ nur nach dem Befehl, nicht nach Abbruch oder aus der Rückfrage', async () => {
    datei.speichern = async () => null;
    await speichernBefehl();
    expect(datei.gemeldet).toBe(0);
    datei.speichern = async () => '/Projekt/A.entz';
    await speichernBefehl();
    expect(datei.gemeldet).toBe(1);
    umbenennen('A2');
    datei.rueckfrageSpeichern = 1;
    await neu();
    expect(datei.gemeldet).toBe(1);
  });
});

describe('Dateistand, der sich währenddessen durch Speichern ändert (R5)', () => {
  const foto = (name: string) => ({ id: 'a1', name, mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] });
  const inhalt = (name: string) => packen({ fotos: [foto(name)] }, { a1: bytes(4) });
  const PFAD = '/büro/A.entz';
  const s = () => useEntz.getState();
  const name = () => s().doc.fotos[0]?.name;
  const umbenennen = (n: string) => s().aendern((d) => ({ fotos: d.fotos.map((f) => ({ ...f, name: n })) }));
  let ende: (pfad: string | null) => void;
  beforeEach(() => {
    datei.staende.set(PFAD, { groesse: 1, geaendert: 1 });
    datei.speichern = (o) => (o.build(), new Promise((r) => (ende = (pfad) => (datei.staende.set(PFAD, { groesse: 2, geaendert: 2 }), r(pfad)))));
  });
  const wieder = () =>
    s().laden({ fotos: [foto('Wiederhergestellt')] }, { a1: bytes(4) }, PFAD, true, { groesse: 1, geaendert: 1 }, { basis: { fotos: [foto('Datei')] }, zeit: '2026-01-02T10:00:00.000Z' });

  it('„Verwerfen“ während des Schreibens: gespeichert bleibt der Stand, nach Abbruch wird verworfen', async () => {
    wieder();
    let speichert = speichern();
    let lauf = zwischenstandVerwerfen();
    ende(PFAD);
    await Promise.all([speichert, lauf]);
    expect(name()).toBe('Wiederhergestellt');
    expect(s()).toMatchObject({ dirty: false, wiederhergestellt: null, dateiStand: { geaendert: 2 } });
    wieder();
    speichert = speichern();
    lauf = zwischenstandVerwerfen();
    ende(null);
    await Promise.all([speichert, lauf]);
    expect(name()).toBe('Datei');
    expect(s().dirty).toBe(false);
  });

  it('inzwischen ein anderes Dokument offen: „Verwerfen“ lässt es', async () => {
    wieder();
    const speichert = speichern();
    const lauf = zwischenstandVerwerfen();
    await neu();
    s().fotoHinzufuegen('b', 'B', 'image/png', 10, 8, bytes(4));
    ende(PFAD);
    await Promise.all([speichert, lauf]);
    expect(name()).toBe('B');
  });

  it('dieselbe Datei öffnen, beim Lesen weitergearbeitet und „Speichern“: der gespeicherte Stand bleibt, nicht der ältere gelesene', async () => {
    datei.oeffnen = async () => ({ name: 'A.entz', pfad: PFAD, bytes: inhalt('Alt') });
    await oeffnen();
    datei.oeffnen = async () => (umbenennen('Neu'), { name: 'A.entz', pfad: PFAD, bytes: inhalt('Alt') });
    datei.rueckfrageSpeichern = 1;
    const lauf = oeffnen();
    await vi.waitFor(() => expect(datei.rueckfrageSpeichern).toBe(0));
    ende(PFAD);
    await lauf;
    expect(name()).toBe('Neu');
    expect(s()).toMatchObject({ dirty: false, dateiStand: { geaendert: 2 } });
    // Gegenprobe: „Nicht speichern“ lädt das Gelesene
    await oeffnen();
    expect(name()).toBe('Alt');
  });

  it('dieselbe Datei in anderer Schreibweise des Pfads (Windows): der gespeicherte Stand bleibt', async () => {
    datei.oeffnen = async () => ({ name: 'A.entz', pfad: 'P:\\Haus\\A.entz', bytes: inhalt('Alt') });
    await oeffnen();
    datei.oeffnen = async () => (umbenennen('Neu'), { name: 'A.entz', pfad: 'p:/haus/a.entz', bytes: inhalt('Alt') });
    datei.rueckfrageSpeichern = 1;
    const lauf = oeffnen();
    await vi.waitFor(() => expect(datei.rueckfrageSpeichern).toBe(0));
    ende('P:\\Haus\\A.entz');
    await lauf;
    expect(name()).toBe('Neu');
  });

  it('Öffnen während des Schreibens („Nicht speichern“): gelesen wird erst danach', async () => {
    datei.oeffnen = async () => ({ name: 'A.entz', pfad: PFAD, bytes: inhalt('Alt') });
    await oeffnen();
    umbenennen('Neu');
    const speichert = speichern();
    const gelesen = vi.fn(async () => ({ name: 'A.entz', pfad: PFAD, bytes: inhalt('Neu') }));
    datei.oeffnen = gelesen;
    const lauf = oeffnen();
    await new Promise((r) => setTimeout(r, 5));
    expect(gelesen).not.toHaveBeenCalled();
    ende(PFAD);
    await Promise.all([speichert, lauf]);
    expect(gelesen).toHaveBeenCalledTimes(1);
    expect(s()).toMatchObject({ dirty: false, dateiStand: { geaendert: 2 } });
  });

  it('Foto aus dem Projekt mit derselben .entz: ebenso, der Plankopf nennt das Projekt', async () => {
    const fs = new SpeicherProjektordner();
    await fs.dateiAnlegen('/p/09 Fotos', 'Nord.entz', inhalt('Alt'));
    await fotoImProjektOeffnen(fs, '/p/09 Fotos', 'Nord.jpg');
    const lies = fs.liesMitStand.bind(fs);
    fs.liesMitStand = async (root, pfad) => {
      const r = await lies(root, pfad);
      if (r) umbenennen('Neu');
      return r;
    };
    datei.rueckfrageSpeichern = 1;
    const lauf = fotoImProjektOeffnen(fs, '/p/09 Fotos', 'Nord.jpg', 'P1 · Haus A');
    await vi.waitFor(() => expect(datei.rueckfrageSpeichern).toBe(0));
    ende('/p/09 Fotos/Nord.entz');
    await lauf;
    expect(name()).toBe('Neu');
    expect(s()).toMatchObject({ dirty: false, projekt: 'P1 · Haus A' });
  });
});

describe('Projekt im Plankopf (R4)', () => {
  const z = () => packen({ fotos: [{ id: 'a1', name: 'Nord', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] }] }, { a1: bytes(4) });
  const ausProjekt = async () => {
    const fs = new SpeicherProjektordner();
    await fs.dateiAnlegen('/p/P1/09 Fotos', 'Nord.entz', z());
    await fotoImProjektOeffnen(fs, '/p/P1/09 Fotos', 'Nord.jpg', 'P1 · Haus A');
  };

  it('gilt für das Foto aus dem Projekt; „Neu“ und „Öffnen“ beginnen ohne Projekt', async () => {
    await ausProjekt();
    expect(useEntz.getState().projekt).toBe('P1 · Haus A');
    await neu();
    expect(useEntz.getState().projekt).toBeNull();
    await ausProjekt();
    datei.oeffnen = async () => ({ name: 'Fremd.entz', pfad: null, bytes: z() });
    await oeffnen();
    expect(useEntz.getState().projekt).toBeNull();
  });

  it('bleibt nach einem Neustart beim wiederhergestellten Dokument', async () => {
    const g = globalThis as { window?: unknown };
    const vorher = g.window;
    g.window = new EventTarget();
    try {
      let ende = await zwischenspeicherStarten();
      await ausProjekt();
      expect(await datei.vorbereitung!()).toBe(true);
      ende();
      useEntz.getState().laden({ fotos: [] }, {}, null);
      ende = await zwischenspeicherStarten();
      expect(useEntz.getState()).toMatchObject({ projekt: 'P1 · Haus A', doc: { fotos: [{ name: 'Nord' }] } });
      ende();
    } finally {
      g.window = vorher;
    }
  });
});

describe('Datei von außen geändert', () => {
  const geoeffnet = () => {
    const z = packen({ fotos: [{ id: 'a1', name: 'Hof', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] }] }, { a1: bytes(4) });
    datei.oeffnen = async () => ({ name: 'Hof.entz', pfad: 'C:\\Projekt\\Hof.entz', bytes: z });
    datei.staende.set('C:\\Projekt\\Hof.entz', { groesse: 100, geaendert: 1 });
    return oeffnen();
  };

  it('Speichern ohne Dialog prüft den Stand vom Öffnen und liest die alte Datei nicht', async () => {
    await geoeffnet();
    expect(useEntz.getState().dateiStand).toEqual({ groesse: 100, geaendert: 1 });
    const optionen: SpeicherOptionen[] = [];
    datei.speichern = async (o) => {
      optionen.push(o);
      o.build();
      datei.staende.set('C:\\Projekt\\Hof.entz', { groesse: 120, geaendert: 2 });
      return 'C:\\Projekt\\Hof.entz';
    };
    useEntz.getState().aendern((d) => ({ fotos: d.fotos.map((f) => ({ ...f, name: 'Ost' })) }));
    expect(await speichern()).toBe(true);
    expect(optionen[0]).toMatchObject({ pfad: 'C:\\Projekt\\Hof.entz', vorhandenLesen: false, stand: { groesse: 100, geaendert: 1 } });
    // danach gilt der neue Stand
    expect(useEntz.getState().dateiStand).toEqual({ groesse: 120, geaendert: 2 });
    expect(useEntz.getState().dirty).toBe(false);
  });

  it('außen geändert: nichts überschrieben, Rückfrage, Änderungen bleiben; „Unter neuem Namen“ speichert mit Dialog', async () => {
    await geoeffnet();
    useEntz.getState().aendern((d) => ({ fotos: d.fotos.map((f) => ({ ...f, name: 'Ost' })) }));
    const optionen: SpeicherOptionen[] = [];
    datei.speichern = async (o) => {
      optionen.push(o);
      if (o.stand !== undefined) throw new DateiVonAussenGeaendert(o.pfad ?? '');
      o.build();
      return 'C:\\Projekt\\Hof (Kopie).entz';
    };
    // Abbrechen: nicht gespeichert, weiter ungespeichert
    expect(await speichern()).toBe(false);
    expect(datei.fragen).toEqual(['Datei wurde inzwischen geändert']);
    // Gegenprobe Browser: kein „Ordner öffnen“
    expect(datei.knoepfe[0]).toEqual(['abbrechen', 'neu']);
    expect(useEntz.getState().dirty).toBe(true);
    expect(useEntz.getState().dateiname).toBe('C:\\Projekt\\Hof.entz');
    // Unter neuem Namen: Dialog (kein Pfad, keine Prüfung), Vorschlag mit „(Kopie)“
    datei.antwort = 'neu';
    expect(await speichern()).toBe(true);
    expect(optionen[2]).toMatchObject({ pfad: null, defaultName: 'Hof (Kopie).entz' });
    expect(optionen[2].stand).toBeUndefined();
    expect(useEntz.getState().dateiname).toBe('C:\\Projekt\\Hof (Kopie).entz');
    expect(useEntz.getState().dirty).toBe(false);
  });

  it('.entz neben dem Foto im Projekt: Stand aus dem Projektordner wird beim Speichern geprüft', async () => {
    const fs = new SpeicherProjektordner();
    const root = '/p/2026-014 Haus/09 Fotos';
    const z = packen({ fotos: [{ id: 'a1', name: 'Nord', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] }] }, { a1: bytes(4) });
    await fs.dateiAnlegen(root, 'Bestand/Nord.entz', z);
    const stand = (await fs.liesMitStand(root, 'Bestand/Nord.entz'))!.stand;
    await fotoImProjektOeffnen(fs, root, 'Bestand/Nord.jpg');
    expect(useEntz.getState().dateiname).toBe(`${root}/Bestand/Nord.entz`);
    expect(useEntz.getState().dateiStand).toEqual(stand);
    let o0: SpeicherOptionen | null = null;
    datei.speichern = async (o) => {
      o0 = o;
      return o.pfad;
    };
    await speichern();
    expect(o0!).toMatchObject({ pfad: `${root}/Bestand/Nord.entz`, stand });
  });

  it('„Ordner öffnen“ (Desktop) zeigt den Ordner der Datei und fragt dann erneut', async () => {
    datei.tauri = true;
    await geoeffnet();
    useEntz.getState().aendern((d) => ({ fotos: d.fotos.map((f) => ({ ...f, name: 'Ost' })) }));
    datei.speichern = async (o) => {
      throw new DateiVonAussenGeaendert(o.pfad ?? '');
    };
    datei.antworten = ['ordner', 'abbrechen'];
    expect(await speichern()).toBe(false);
    expect(datei.gezeigt).toEqual(['C:\\Projekt']);
    expect(datei.fragen).toHaveLength(2);
    expect(datei.knoepfe[0]).toEqual(['abbrechen', 'ordner', 'neu']);
    expect(useEntz.getState().dirty).toBe(true);
  });

  it('Ordner lässt sich nicht öffnen: Meldung, dann wieder die Rückfrage; Laufwerkswurzel mit Trenner', async () => {
    datei.tauri = true;
    const z = packen({ fotos: [{ id: 'a1', name: 'Hof', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] }] }, { a1: bytes(4) });
    datei.oeffnen = async () => ({ name: 'Hof.entz', pfad: 'C:\\Hof.entz', bytes: z });
    datei.staende.set('C:\\Hof.entz', { groesse: 1, geaendert: 1 });
    await oeffnen();
    datei.speichern = async (o) => {
      throw new DateiVonAussenGeaendert(o.pfad ?? '');
    };
    datei.zeigenFehler = 1;
    datei.antworten = ['ordner', 'ordner', 'abbrechen'];
    expect(await speichern()).toBe(false);
    expect(datei.meldungen).toEqual(['Ordner ließ sich nicht öffnen|C:\\']);
    expect(datei.fragen).toHaveLength(3);
    // zweiter Versuch (ohne Fehler) zeigt die Laufwerkswurzel mit Trenner
    expect(datei.gezeigt).toEqual(['C:\\']);
  });

  it('Gegenprobe: im Browser (Stand unbekannt) wird nicht geprüft', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5));
    let o0: SpeicherOptionen | null = null;
    datei.speichern = async (o) => {
      o0 = o;
      return 'Süd.entz';
    };
    await speichern();
    expect(o0!.stand).toBeUndefined();
    expect(o0!.vorhandenLesen).toBe(false);
  });
});

describe('Fotos hinzufügen', () => {
  it('mehrere nicht lesbare Dateien: eine gemeinsame Meldung statt einer je Datei', async () => {
    await fotosHinzufuegen([new File(['x'], 'a.heic'), new File(['y'], 'b.jpg'), new File(['z'], 'c.png')]);
    expect(datei.meldungen).toHaveLength(1);
    const [titel, text] = datei.meldungen[0].split('|');
    expect(titel).toBe('3 von 3 Fotos ließen sich nicht hinzufügen');
    expect(text.split('\n')).toHaveLength(3);
    expect(text).toContain('a.heic');
    expect(useEntz.getState().doc.fotos).toHaveLength(0);
    // Gegenprobe: eine Datei – Einzahl
    datei.meldungen = [];
    await fotosHinzufuegen([new File(['x'], 'd.heic')]);
    expect(datei.meldungen[0].split('|')[0]).toBe('Foto ließ sich nicht hinzufügen');
  });
});

describe('Zwischenspeicher', () => {
  it('Foto entfernen, Rückgängig, Wiederholen: die Bilddaten bleiben erhalten', async () => {
    const s = useEntz.getState();
    s.fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 1));
    s.fotoHinzufuegen('f2', 'Nord', 'image/jpeg', 100, 80, bytes(5, 2));
    const schreiben = async () => {
      const a = useEntz.getState();
      await standSchreiben({ doc: a.doc, dateiname: a.dateiname, dirty: a.dirty }, a.bilder, () => verwendeteFotos(useEntz.getState()));
    };
    await schreiben();
    expect([...idb.fotos.keys()].sort()).toEqual(['f1', 'f2']);
    // f2 entfernen: das Dokument braucht es nicht mehr, der Verlauf schon
    useEntz.getState().aendern((d) => ({ fotos: d.fotos.filter((f) => f.id !== 'f2') }));
    await schreiben();
    expect(idb.fotos.has('f2')).toBe(true);
    useEntz.getState().rueckgaengig();
    await schreiben();
    useEntz.getState().wiederholen();
    useEntz.getState().rueckgaengig();
    await schreiben();
    expect(idb.fotos.get('f2')).toEqual(bytes(5, 2));
    // Gegenprobe: nach „Neu“ (Verlauf leer) wird aufgeräumt
    useEntz.getState().laden({ fotos: [] }, {}, null);
    await schreiben();
    expect(idb.fotos.size).toBe(0);
  });

  it('fehlende Bilddaten des Dokuments werden nachgetragen', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 3));
    expect(idb.fotos.size).toBe(0);
    const a = useEntz.getState();
    await standSchreiben({ doc: a.doc, dateiname: null, dirty: true }, a.bilder);
    expect(idb.fotos.get('f1')).toEqual(bytes(5, 3));
    expect((idb.stand.get('stand') as { doc: { fotos: unknown[] } }).doc.fotos).toHaveLength(1);
  });

  it('vor dem Schließen (Arkly): ausstehender Stand sofort geschrieben, laufendes Schreiben abgewartet, nie doppelt', async () => {
    // Testumgebung ohne Browser: nur die Ereignisse, die das Zwischenspeichern braucht
    const g = globalThis as { window?: unknown };
    const vorher = g.window;
    g.window = new EventTarget();
    try {
      idb.stand.clear();
      const ende = await zwischenspeicherStarten();
      const geschrieben = vi.spyOn(idb.stand, 'set');
      // ein Foto wird noch in den Zwischenspeicher geschrieben: das Schließen wartet darauf
      void fotoSchreiben('f9', bytes(3, 9));
      expect(idb.fotos.has('f9')).toBe(false);
      expect(await schliessenVorbereiten()).toBe('fertig');
      expect(idb.fotos.get('f9')).toEqual(bytes(3, 9));
      expect(geschrieben).not.toHaveBeenCalled();
      // der Stand wartet auf den Timer (600 ms); zweimal kurz nacheinander (z. B. „Weiter warten“): ein Schreiben
      useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 4));
      const [a, b] = await Promise.all([schliessenVorbereiten(), schliessenVorbereiten()]);
      expect([a, b]).toEqual(['fertig', 'fertig']);
      expect((idb.stand.get('stand') as { doc: { fotos: { id: string }[] } }).doc.fotos.map((f) => f.id)).toEqual(['f1']);
      expect(geschrieben).toHaveBeenCalledTimes(1);
      // der Timer ist erledigt: auch später kein zweites Schreiben desselben Stands (echte Uhr, weil die
      // IndexedDB-Attrappe auf setTimeout beruht – vorgetäuschte Zeit würde sie anhalten)
      await new Promise((r) => setTimeout(r, 700));
      expect(geschrieben).toHaveBeenCalledTimes(1);
      // Gegenprobe: nach der Abmeldung schreibt das Schließen nichts mehr
      ende();
      useEntz.getState().aendern((d) => ({ fotos: d.fotos.slice(1) }));
      await schliessenVorbereiten();
      expect(geschrieben).toHaveBeenCalledTimes(1);
      geschrieben.mockRestore();
    } finally {
      g.window = vorher;
    }
  });

  it('vor dem Schließen während des Speicherns der .entz: wartet darauf und schreibt danach den gespeicherten Stand', async () => {
    const g = globalThis as { window?: unknown };
    const vorher = g.window;
    g.window = new EventTarget();
    try {
      idb.stand.clear();
      const ende = await zwischenspeicherStarten();
      useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 5));
      datei.staende.set('/Projekt/Süd.entz', { groesse: 42, geaendert: 7 });
      let weiter: (v: string) => void = () => undefined;
      datei.speichern = (o) => {
        o.build();
        return new Promise((r) => (weiter = r));
      };
      const lauf = speichern();
      let fertig = false;
      const vorbereitet = schliessenVorbereiten().then((ok) => ((fertig = true), ok));
      await new Promise((r) => setTimeout(r, 20));
      expect(fertig).toBe(false);
      weiter('/Projekt/Süd.entz');
      expect(await lauf).toBe(true);
      expect(await vorbereitet).toBe('fertig');
      // im Zwischenstand steht der gespeicherte Stand, nicht der davor (sonst später falsche Rückfrage „von außen geändert“)
      expect(idb.stand.get('stand')).toMatchObject({ dirty: false, dateiname: '/Projekt/Süd.entz', dateiStand: { groesse: 42, geaendert: 7 } });
      ende();
    } finally {
      g.window = vorher;
    }
  });
});

describe('vor dem Schließen: gescheitertes Schreiben meldet false („nicht gespeichert“)', () => {
  const g = globalThis as { window?: unknown };
  let vorher: unknown;
  let ende: () => void = () => undefined;
  const vorbereiten = async () => datei.vorbereitung!();
  const standFotos = () => (idb.stand.get('stand') as { doc: { fotos: { id: string }[] } }).doc.fotos.map((f) => f.id);

  beforeEach(async () => {
    vorher = g.window;
    g.window = new EventTarget();
    idb.stand.clear();
    idb.fotos.clear();
    ende = await zwischenspeicherStarten();
  });
  afterEach(() => {
    ende();
    datei.idbFehler = false;
    g.window = vorher;
  });

  it('Zwischenstand scheitert: false, auch über core („fehler“); „Erneut versuchen“ schreibt neu und meldet dann true', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
    datei.idbFehler = true;
    expect(await vorbereiten()).toBe(false);
    expect(idb.stand.has('stand')).toBe(false);
    expect(await schliessenVorbereiten()).toBe('fehler');
    datei.idbFehler = false;
    expect(await vorbereiten()).toBe(true);
    expect(standFotos()).toEqual(['f1']);
    // Gegenprobe: nichts ausstehend und nichts gescheitert – true, ohne zu schreiben
    const geschrieben = vi.spyOn(idb.stand, 'set');
    expect(await vorbereiten()).toBe(true);
    expect(geschrieben).not.toHaveBeenCalled();
    geschrieben.mockRestore();
  });

  it('nach einem Fehler: zwei Aufrufe zugleich schreiben genau einmal und melden dasselbe', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
    datei.idbFehler = true;
    expect(await vorbereiten()).toBe(false);
    datei.idbFehler = false;
    const geschrieben = vi.spyOn(idb.stand, 'set');
    expect(await Promise.all([vorbereiten(), vorbereiten()])).toEqual([true, true]);
    expect(geschrieben).toHaveBeenCalledTimes(1);
    geschrieben.mockRestore();
  });

  it('Foto scheitert: false; der neu geschriebene Stand trägt die Bilddaten nach', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
    expect(await vorbereiten()).toBe(true);
    idb.fotos.delete('f1');
    datei.idbFehler = true;
    expect(await fotoSchreiben('f1', bytes(5, 6))).toBe(false);
    expect(await vorbereiten()).toBe(false);
    datei.idbFehler = false;
    expect(await vorbereiten()).toBe(true);
    expect(idb.fotos.get('f1')).toEqual(bytes(5, 6));
  });

  it('.entz scheitert: false – auch beim erneuten Aufruf, bis wieder gespeichert ist', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
    let scheitern: (e: Error) => void = () => undefined;
    datei.speichern = (o) => {
      o.build();
      return new Promise((_, nein) => (scheitern = nein));
    };
    const lauf = speichern();
    const ergebnis = vorbereiten();
    scheitern(new Error('Datenträger voll'));
    expect(await lauf).toBe(false);
    expect(await ergebnis).toBe(false);
    // „Erneut versuchen“: die .entz ist weiter nicht gespeichert
    expect(await vorbereiten()).toBe(false);
    // wieder gespeichert: true
    datei.speichern = async (o) => (o.build(), '/Projekt/Süd.entz');
    expect(await speichern()).toBe(true);
    expect(await vorbereiten()).toBe(true);
  });

  it('.entz gescheitert, danach ein anderes Dokument: true; Gegenprobe gleiches Dokument weiter bearbeitet: false', async () => {
    const scheitert = async () => {
      useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
      datei.speichern = async (o) => {
        o.build();
        throw new Error('Datenträger voll');
      };
      expect(await speichern()).toBe(false);
      expect(await vorbereiten()).toBe(false);
    };
    await scheitert();
    useEntz.getState().fotoHinzufuegen('f2', 'Nord', 'image/jpeg', 100, 80, bytes(5, 7));
    expect(useEntz.getState().dirty).toBe(true);
    expect(await vorbereiten()).toBe(false);
    // „Neu“: das gescheiterte Speichern betraf das vorige Dokument
    await neu();
    useEntz.getState().fotoHinzufuegen('f3', 'Ost', 'image/jpeg', 100, 80, bytes(5, 8));
    expect(useEntz.getState().dirty).toBe(true);
    expect(await vorbereiten()).toBe(true);
    // ebenso nach dem Öffnen einer anderen .entz
    await scheitert();
    const west = packen({ fotos: [{ id: 'w1', name: 'West', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] }] }, { w1: bytes(4) });
    datei.oeffnen = async () => ({ name: 'West.entz', pfad: '/Projekt/West.entz', bytes: west });
    await oeffnen();
    expect(useEntz.getState().dateiname).toBe('/Projekt/West.entz');
    useEntz.getState().fotoHinzufuegen('f4', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
    expect(await vorbereiten()).toBe(true);
  });

  it('Speichern endet erst nach „Neu“: weder Fehler noch Dateiname gehen auf das neue Dokument über', async () => {
    const haengt = () => {
      let ende: { ja: (n: string) => void; nein: (e: Error) => void } = { ja: () => undefined, nein: () => undefined };
      datei.speichern = (o) => {
        o.build();
        return new Promise((ja, nein) => (ende = { ja, nein }));
      };
      return () => ende;
    };
    // scheitert erst nach dem Wechsel
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
    let ende = haengt();
    let lauf = speichern();
    await neu();
    useEntz.getState().fotoHinzufuegen('f2', 'Nord', 'image/jpeg', 100, 80, bytes(5, 7));
    ende().nein(new Error('Datenträger voll'));
    expect(await lauf).toBe(false);
    expect(datei.meldungen).toEqual([]);
    expect(await vorbereiten()).toBe(true);
    // gelingt erst nach dem Wechsel: das neue Dokument bleibt ohne Dateiname und ungespeichert
    ende = haengt();
    lauf = speichern();
    await neu();
    useEntz.getState().fotoHinzufuegen('f3', 'Ost', 'image/jpeg', 100, 80, bytes(5, 8));
    datei.staende.set('/Projekt/Nord.entz', { groesse: 1, geaendert: 1 });
    ende().ja('/Projekt/Nord.entz');
    expect(await lauf).toBe(true);
    expect(useEntz.getState().dateiname).toBeNull();
    expect(useEntz.getState().dirty).toBe(true);
  });

  it('Gegenprobe: abgebrochenes Speichern der .entz ist kein Fehler', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5, 6));
    datei.speichern = async (o) => (o.build(), null);
    const abgebrochen = speichern();
    expect(await vorbereiten()).toBe(true);
    expect(await abgebrochen).toBe(false);
  });
});

describe('Speichern unter während eines laufenden Speicherns', () => {
  it('folgt danach mit Dialog; nach einem Dokumentwechsel entfällt es', async () => {
    useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/jpeg', 100, 80, bytes(5));
    const pfade: (string | null)[] = [];
    let weiter: (v: string) => void = () => undefined;
    datei.speichern = (o) => {
      pfade.push(o.pfad);
      return pfade.length === 1 ? new Promise((r) => (weiter = r)) : Promise.resolve('/Projekt/Kopie.entz');
    };
    const erstes = speichern();
    const unter = speichern(true);
    weiter('/Projekt/Süd.entz');
    expect(await erstes).toBe(true);
    expect(await unter).toBe(true);
    expect(pfade).toEqual([null, null]);
    expect(useEntz.getState().dateiname).toBe('/Projekt/Kopie.entz');
    // anderes Dokument, bevor das erste Speichern fertig ist: das neue nicht ungefragt speichern
    pfade.length = 0;
    const altes = speichern();
    const danach = speichern(true);
    await neu();
    useEntz.getState().fotoHinzufuegen('f2', 'Nord', 'image/jpeg', 100, 80, bytes(5));
    weiter('/Projekt/Kopie.entz');
    await altes;
    expect(await danach).toBe(false);
    expect(pfade).toHaveLength(1);
  });
});

describe('Fotos hinzufügen und Dokumentwechsel (R1)', () => {
  const fotos = () => [new File([bytes(4, 1) as BlobPart], 'a.png'), new File([bytes(4, 2) as BlobPart], 'b.png'), new File([bytes(4, 3) as BlobPart], 'c.png')];
  const namen = () => useEntz.getState().doc.fotos.map((f) => f.name);

  it('wechselt das Dokument vor dem zweiten Foto, landen die übrigen nicht im neuen, sondern werden gemeldet', async () => {
    datei.vorFoto = async (name) => {
      if (name === 'b.png') await neu();
    };
    await fotosHinzufuegen(fotos());
    expect(namen()).toEqual([]);
    expect(useEntz.getState().dirty).toBe(false);
    expect(datei.meldungen).toHaveLength(1);
    expect(datei.meldungen[0]).toMatch(/^2 Fotos nicht hinzugefügt\|Inzwischen ist eine andere Entzerrung offen/);
  });

  it('Gegenprobe: ohne Wechsel alle Fotos, das erste gewählt, keine Meldung', async () => {
    datei.vorFoto = () => undefined;
    await fotosHinzufuegen(fotos());
    expect(namen()).toEqual(['a', 'b', 'c']);
    expect(useEntz.getState().fotoId).toBe(useEntz.getState().doc.fotos[0].id);
    expect(datei.meldungen).toEqual([]);
  });
});

describe('Zwischenstand beim Start und ein inzwischen begonnenes Dokument', () => {
  const g = globalThis as { window?: unknown };
  let vorher: unknown;
  beforeEach(() => {
    vorher = g.window;
    g.window = new EventTarget();
  });
  afterEach(() => {
    g.window = vorher;
  });
  /** Zwischenstand der letzten Sitzung: Foto „Alt“ */
  const ablegenAlt = (dirty: boolean) => {
    const alt = { id: 'alt', name: 'Alt', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] };
    idb.stand.set('stand', { doc: { fotos: [alt] }, dateiname: null, dirty });
    idb.fotos.set('alt', bytes(4, 1));
  };
  const namen = () => useEntz.getState().doc.fotos.map((f) => f.name);
  /** Start mit langsamem Lesen; `waehrend` läuft, bevor der Zwischenstand gelesen ist */
  async function start(waehrend: () => void | Promise<void>) {
    datei.idbWarten = [];
    const lauf = zwischenspeicherStarten();
    await new Promise((r) => setTimeout(r, 5));
    await waehrend();
    const offen = datei.idbWarten;
    datei.idbWarten = null;
    offen.forEach((f) => f());
    return lauf;
  }

  it('leer und unverändert: der Zwischenstand wird geladen', async () => {
    ablegenAlt(true);
    const ende = await start(() => undefined);
    expect(namen()).toEqual(['Alt']);
    expect(useEntz.getState().dirty).toBe(true);
    ende();
  });

  it('währenddessen ein Foto hinzugefügt: es bleibt samt Verlauf und wird zwischengespeichert; gespeicherter alter Stand ohne Frage', async () => {
    ablegenAlt(false);
    const ende = await start(() => useEntz.getState().fotoHinzufuegen('neu', 'Neu', 'image/png', 10, 8, bytes(4, 2)));
    expect(namen()).toEqual(['Neu']);
    expect(useEntz.getState().past).toHaveLength(1);
    expect(datei.fragen).toEqual([]);
    expect(await datei.vorbereitung!()).toBe(true);
    expect((idb.stand.get('stand') as { doc: { fotos: { name: string }[] } }).doc.fotos.map((f) => f.name)).toEqual(['Neu']);
    ende();
  });

  it('ungespeicherte Änderungen der letzten Sitzung werden angeboten: verwerfen bzw. laden (nach der Rückfrage zum offenen Dokument)', async () => {
    ablegenAlt(true);
    datei.antwort = 'verwerfen';
    let ende = await start(() => useEntz.getState().fotoHinzufuegen('neu', 'Neu', 'image/png', 10, 8, bytes(4, 2)));
    await new Promise((r) => setTimeout(r, 0));
    expect(datei.fragen).toEqual(['Ungespeicherte Änderungen der letzten Sitzung']);
    expect(namen()).toEqual(['Neu']);
    ende();
    useEntz.getState().laden({ fotos: [] }, {}, null);
    ablegenAlt(true);
    datei.antwort = 'laden';
    ende = await start(() => useEntz.getState().fotoHinzufuegen('neu', 'Neu', 'image/png', 10, 8, bytes(4, 2)));
    await new Promise((r) => setTimeout(r, 0));
    expect(datei.rueckfragen).toBe(1);
    expect(namen()).toEqual(['Alt']);
    expect(useEntz.getState().bilder.alt).toEqual(bytes(4, 1));
    ende();
  });

  it('solange der alte Stand angeboten wird, überschreibt ihn nichts; nach der Antwort wird nachgeholt', async () => {
    ablegenAlt(true);
    let antworten: (w: string) => void = () => undefined;
    datei.antwort = new Promise<string>((r) => (antworten = r)) as unknown as string;
    const ende = await start(() => useEntz.getState().fotoHinzufuegen('neu', 'Neu', 'image/png', 10, 8, bytes(4, 2)));
    const inDb = () => (idb.stand.get('stand') as { doc: { fotos: { name: string }[] } }).doc.fotos.map((f) => f.name);
    expect(await datei.vorbereitung!()).toBe(false);
    expect(inDb()).toEqual(['Alt']);
    expect(idb.fotos.has('alt')).toBe(true);
    antworten('verwerfen');
    await vi.waitFor(() => expect(inDb()).toEqual(['Neu']));
    expect(await datei.vorbereitung!()).toBe(true);
    ende();
  });

  it('Fotos, die während des Lesens hinzugefügt werden, kommen zum alten Stand dazu', async () => {
    ablegenAlt(true);
    datei.antwort = 'verwerfen';
    datei.vorFoto = () => undefined;
    let lauf: Promise<void> = Promise.resolve();
    const ende = await start(() => void (lauf = fotosHinzufuegen([new File([bytes(4, 2) as BlobPart], 'Neu.png')])));
    await lauf;
    expect(datei.fragen).toEqual([]);
    expect(namen()).toEqual(['Alt', 'Neu']);
    ende();
  });

  it('„Neu“ während des Lesens wartet auf den alten Stand und fragt nach ihm', async () => {
    ablegenAlt(true);
    datei.antwort = 'verwerfen'; // käme stattdessen das Angebot, soll es enden
    datei.weiter = false;
    let lauf: Promise<unknown> = Promise.resolve();
    const ende = await start(() => void (lauf = Promise.resolve(neu())));
    await lauf;
    expect(datei.rueckfragen).toBe(1);
    expect(namen()).toEqual(['Alt']);
    ende();
  });

  it('Zwischenstand einer älteren Version (ohne Stand der Datei und Zeit) bleibt lesbar; Verwerfen beginnt leer', async () => {
    ablegenAlt(true);
    const ende = await start(() => undefined);
    const s = useEntz.getState();
    expect(s.wiederhergestellt).toBeNull(); // ohne Zeitpunkt kein Hinweis, die Änderungen bleiben als ungespeichert markiert
    expect(s.basis).toBeNull();
    expect(s.dirty).toBe(true);
    zwischenstandVerwerfen();
    expect(namen()).toEqual([]);
    ende();
  });

  it('Stand der Datei wird mitgeschrieben: nach dem Neustart Hinweis, Verwerfen stellt ihn samt Fotos her', async () => {
    const foto = (id: string, name: string) => ({ id, name, mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] });
    let ende = await zwischenspeicherStarten();
    useEntz.getState().laden({ fotos: [foto('a', 'A'), foto('b', 'B')] }, { a: bytes(4, 1), b: bytes(4, 2) }, '/büro/Haus.entz', false);
    // Foto B entfernt, nicht gespeichert – seine Bilddaten braucht der Stand der Datei weiter
    useEntz.getState().aendern((d) => ({ fotos: d.fotos.slice(0, 1) }), { aktion: 'Foto entfernt' });
    expect(await datei.vorbereitung!()).toBe(true);
    expect([...idb.fotos.keys()].sort()).toEqual(['a', 'b']);
    ende();

    // Neustart
    useEntz.getState().laden({ fotos: [] }, {}, null);
    ende = await zwischenspeicherStarten();
    expect(namen()).toEqual(['A']);
    expect(useEntz.getState().wiederhergestellt).toMatch(/^\d{4}-/);
    zwischenstandVerwerfen();
    expect(namen()).toEqual(['A', 'B']);
    expect(useEntz.getState()).toMatchObject({ dirty: false, dateiname: '/büro/Haus.entz', wiederhergestellt: null });
    expect(useEntz.getState().bilder.b).toEqual(bytes(4, 2));
    ende();
  });

  it('gespeicherter Stand: nach dem Neustart kein Hinweis', async () => {
    ablegenAlt(false);
    const ende = await start(() => undefined);
    expect(useEntz.getState()).toMatchObject({ dirty: false, wiederhergestellt: null });
    ende();
  });

  it('zweimal gestartet (React in der Entwicklung): einmal geladen, keine Frage', async () => {
    ablegenAlt(true);
    datei.antwort = 'verwerfen'; // käme die Frage doch, soll sie enden
    const enden = await Promise.all([zwischenspeicherStarten(), zwischenspeicherStarten()]);
    expect(namen()).toEqual(['Alt']);
    expect(datei.fragen).toEqual([]);
    enden.forEach((f) => f());
  });

  it('Öffnen dauert, inzwischen wurde etwas geändert: erneute Rückfrage, Abbrechen behält die Änderung', async () => {
    const z = packen({ fotos: [{ id: 'a1', name: 'Hof', mime: 'image/png', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] }] }, { a1: bytes(4) });
    datei.weiter = false;
    datei.oeffnen = async () => {
      useEntz.getState().fotoHinzufuegen('neu', 'Neu', 'image/png', 10, 8, bytes(4, 2));
      return { name: 'Hof.entz', pfad: null, bytes: z };
    };
    await oeffnen();
    expect(datei.rueckfragen).toBe(1);
    expect(namen()).toEqual(['Neu']);
    // Gegenprobe: nichts geändert – keine zweite Frage
    useEntz.getState().laden({ fotos: [] }, {}, null);
    datei.rueckfragen = 0;
    datei.oeffnen = async () => ({ name: 'Hof.entz', pfad: null, bytes: z });
    await oeffnen();
    expect(datei.rueckfragen).toBe(0);
    expect(namen()).toEqual(['Hof']);
  });
});

describe('IndexedDB: Abbruch, Hängen, gescheitertes Öffnen', () => {
  it('Transaktion bricht beim Abschluss ab: das Schreiben gilt als gescheitert statt endlos zu warten; danach geht es wieder', async () => {
    datei.idbAbbruch = true;
    expect(await fotoSchreiben('f1', bytes(3))).toBe(false);
    datei.idbAbbruch = false;
    expect(await fotoSchreiben('f1', bytes(3))).toBe(true);
  });

  it('hängendes Schreiben endet nach dem Zeitlimit', async () => {
    vi.useFakeTimers();
    try {
      datei.idbWarten = [];
      let ergebnis: boolean | null = null;
      void fotoSchreiben('f1', bytes(3)).then((ok) => (ergebnis = ok));
      await vi.advanceTimersByTimeAsync(9_000);
      expect(ergebnis).toBeNull();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(ergebnis).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gescheitertes Öffnen bleibt nicht hängen: der nächste Versuch öffnet neu', async () => {
    vi.resetModules();
    const neuGeladen = await import('./speicher');
    const g = globalThis as unknown as { indexedDB?: { open: () => unknown } };
    const echt = g.indexedDB!;
    g.indexedDB = {
      open: () => {
        const r: { onerror?: () => void; error: Error } = { error: new Error('gesperrt') };
        setTimeout(() => r.onerror?.(), 0);
        return r;
      },
    };
    expect(await neuGeladen.fotoSchreiben('f1', bytes(3))).toBe(false);
    g.indexedDB = echt;
    expect(await neuGeladen.fotoSchreiben('f1', bytes(3))).toBe(true);
  });
});

describe('Foto aus dem Projekt: .entz gehört zu einem anderen Foto gleichen Namens', () => {
  const root = '/p/2026-014 Haus/09 Fotos';
  /** IMG.jpg mit Entzerrung IMG.entz, daneben IMG.png ohne eigene */
  async function ordner() {
    const fs = new SpeicherProjektordner();
    await fs.dateiAnlegen(root, 'IMG.jpg', bytes(4, 1));
    await fs.dateiAnlegen(root, 'IMG.png', bytes(4, 2));
    const foto = { id: 'a1', name: 'IMG', mime: 'image/jpeg', breite: 10, hoehe: 8, linse: { k1: 0, k2: 0 }, hilfslinien: [], ebenen: [] };
    await fs.dateiAnlegen(root, 'IMG.entz', packen({ fotos: [foto] }, { a1: bytes(4, 1) }));
    return { fs, foto };
  }
  const offen = () => useEntz.getState().dateiname;
  const g = globalThis as { createImageBitmap?: unknown };
  beforeEach(() => {
    g.createImageBitmap = async () => ({ width: 10, height: 8, close: () => undefined });
  });
  afterEach(() => {
    delete g.createImageBitmap;
  });

  it('zugehöriges Foto öffnet ohne Frage; beim anderen fragt RECTIO, Abbrechen lässt alles, wie es ist', async () => {
    const { fs } = await ordner();
    await fotoImProjektOeffnen(fs, root, 'IMG.jpg');
    expect(datei.fragen).toEqual([]);
    expect(offen()).toBe(`${root}/IMG.entz`);
    await neu();
    datei.antwort = 'abbrechen';
    await fotoImProjektOeffnen(fs, root, 'IMG.png');
    expect(datei.fragen).toEqual(['Entzerrung gehört zu einem anderen Foto']);
    expect(offen()).toBeNull();
    datei.antwort = 'oeffnen';
    await fotoImProjektOeffnen(fs, root, 'IMG.png');
    expect(offen()).toBe(`${root}/IMG.entz`);
  });

  it('„Neue Entzerrung“ bekommt eine eigene Datei mit Endung; gibt es sie, öffnet sie ohne Frage', async () => {
    const { fs, foto } = await ordner();
    datei.antwort = 'neu';
    await fotoImProjektOeffnen(fs, root, 'IMG.png');
    expect(useEntz.getState()).toMatchObject({ dateiname: `${root}/IMG.png.entz`, dateiStand: null });
    expect(Object.values(useEntz.getState().bilder)).toEqual([bytes(4, 2)]);
    await fs.dateiAnlegen(root, 'IMG.png.entz', packen({ fotos: [{ ...foto, mime: 'image/png' }] }, { a1: bytes(4, 2) }));
    datei.fragen = [];
    await fotoImProjektOeffnen(fs, root, 'IMG.png');
    expect(datei.fragen).toEqual([]);
    expect(offen()).toBe(`${root}/IMG.png.entz`);
  });
});
