// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  anRahmenMelden,
  beimUmzug,
  rahmenApp,
  rahmenModus,
  schliessenVorbereiten,
  SPEICHERN_ANTWORT_MS,
  speichernImTab,
  tabBrauchtVorbereitung,
  VORBEREITEN_MS,
  vorbereitenImTab,
  vorDemSchliessen,
  vomRahmen,
} from './rahmen';

afterEach(() => window.history.replaceState(null, '', '/'));

describe('Rahmen-App: Modus der App', () => {
  it('eigenständig, herausgelöstes Fenster; Tab nur in einem Rahmen', () => {
    expect(rahmenModus()).toBeNull();
    window.history.replaceState(null, '', '/?rahmen=fenster&app=formulare');
    expect(rahmenModus()).toBe('fenster');
    expect(rahmenApp()).toBe('formulare');
    // ohne umgebenden Rahmen ist „tab“ in der Adresse kein Tab
    window.history.replaceState(null, '', '/?rahmen=tab&app=formulare');
    expect(rahmenModus()).toBeNull();
    const melden = vi.spyOn(window.parent, 'postMessage');
    anRahmenMelden('Formulare', 'BS5', true);
    expect(melden).not.toHaveBeenCalled();
  });
});

describe('Rahmen-App: vomRahmen', () => {
  it('meldet BEREIT – mit bereit: false nicht (sonst gäbe es die Warteschlange frei, bevor spätere Empfänger hören)', () => {
    window.history.replaceState(null, '', '/?rahmen=fenster&app=formulare');
    const opener = { postMessage: vi.fn() };
    Object.defineProperty(window, 'opener', { value: opener, configurable: true });
    try {
      const f = vi.fn();
      const aus = vomRahmen('arch-tools:einstellungen-oeffnen', f, { bereit: false });
      expect(opener.postMessage).not.toHaveBeenCalled();
      aus();
      vomRahmen('arch-tools:projekt-angelegt', f)();
      expect(opener.postMessage).toHaveBeenCalledWith({ typ: 'arch-tools:bereit', app: 'formulare' }, window.location.origin);
    } finally {
      Object.defineProperty(window, 'opener', { value: null, configurable: true });
    }
  });
});

describe('Rahmen-App: Speichern auf Anfrage', () => {
  /** Tab-Ersatz: beantwortet Anfragen wie speichernAnfragenBeantworten (oder gar nicht) */
  const tab = (antwort: ((d: { typ: string; anfrage: string }, an: (x: object) => void) => void) | null) => {
    const ziel = {
      postMessage: (d: { typ: string; anfrage: string }) =>
        antwort?.(d, (x) => window.dispatchEvent(new MessageEvent('message', { data: x, source: ziel as unknown as Window, origin: window.location.origin }))),
    };
    return Object.assign(new EventTarget(), { contentWindow: ziel }) as unknown as HTMLIFrameElement;
  };
  afterEach(() => vi.useRealTimers());

  it('antwortet die App nicht (lädt, hängt), gilt nach dem Zeitlimit „nicht gespeichert“', async () => {
    vi.useFakeTimers();
    const ergebnis = speichernImTab(tab(null));
    vi.advanceTimersByTime(SPEICHERN_ANTWORT_MS + 1);
    await expect(ergebnis).resolves.toBe(false);
  });

  it('nach der Empfangsbestätigung darf das Speichern (mit Dialog) dauern', async () => {
    vi.useFakeTimers();
    let fertig: (() => void) | undefined;
    const ergebnis = speichernImTab(
      tab((d, an) => {
        an({ typ: 'arch-tools:speichert', anfrage: d.anfrage });
        fertig = () => an({ typ: 'arch-tools:gespeichert', anfrage: d.anfrage, ok: true });
      }),
    );
    vi.advanceTimersByTime(SPEICHERN_ANTWORT_MS * 10);
    fertig!();
    await expect(ergebnis).resolves.toBe(true);
  });

  it('lädt der Tab neu, während er speichert, gilt „nicht gespeichert“; ohne Bestätigung meldet sich der Zeitablauf', async () => {
    vi.useFakeTimers();
    const frame = Object.assign(new EventTarget(), {
      contentWindow: {
        postMessage: (d: { anfrage: string }) =>
          window.dispatchEvent(new MessageEvent('message', { data: { typ: 'arch-tools:speichert', anfrage: d.anfrage }, source: frame.contentWindow as unknown as Window })),
      },
    });
    const ergebnis = speichernImTab(frame as unknown as HTMLIFrameElement);
    frame.dispatchEvent(new Event('load'));
    await expect(ergebnis).resolves.toBe(false);
    const zeitablauf = vi.fn();
    const still = speichernImTab(tab(null), { zeitablauf });
    vi.advanceTimersByTime(SPEICHERN_ANTWORT_MS + 1);
    await expect(still).resolves.toBe(false);
    expect(zeitablauf).toHaveBeenCalledTimes(1);
  });

  it('fremde Antworten (andere Anfrage) zählen nicht', async () => {
    vi.useFakeTimers();
    const ergebnis = speichernImTab(tab((_d, an) => an({ typ: 'arch-tools:gespeichert', anfrage: 'andere', ok: true })));
    vi.advanceTimersByTime(SPEICHERN_ANTWORT_MS + 1);
    await expect(ergebnis).resolves.toBe(false);
  });

  it('was beim Umzug aus Änderungen wird: ATLAS und FABRIO verlieren sie, die übrigen nicht', () => {
    expect(beimUmzug('ordner').verliert).toBe(true);
    expect(beimUmzug('ava').verliert).toBe(true);
    expect(beimUmzug('baurecht').verliert).toBe(false);
    expect(beimUmzug('formulare').verliert).toBe(false);
    expect(beimUmzug('kosten')).toEqual({ text: 'Ungespeicherte Änderungen bleiben als Zwischenstand erhalten.', verliert: false });
    expect(beimUmzug(null).verliert).toBe(false);
  });
});

describe('Rahmen-App: vor dem Schließen ausstehendes Schreiben abwarten', () => {
  afterEach(() => vi.useRealTimers());

  it('ohne Vorbereitungen sofort; sonst alle abwarten; Scheitern (Fehler oder false) heißt „fehler“; danach abgemeldet', async () => {
    await expect(schliessenVorbereiten()).resolves.toBe('fertig');
    const reihenfolge: string[] = [];
    const aus1 = vorDemSchliessen(async () => void reihenfolge.push('a'));
    const aus2 = vorDemSchliessen(() => {
      reihenfolge.push('b');
      throw new Error('Netzlaufwerk weg');
    });
    await expect(schliessenVorbereiten()).resolves.toBe('fehler');
    expect(reihenfolge.sort()).toEqual(['a', 'b']);
    aus2();
    // `false` heißt ebenfalls „nicht gespeichert“, `true` bzw. nichts „fertig“
    const aus3 = vorDemSchliessen(() => false);
    await expect(schliessenVorbereiten()).resolves.toBe('fehler');
    aus3();
    const aus4 = vorDemSchliessen(async () => true);
    await expect(schliessenVorbereiten()).resolves.toBe('fertig');
    aus4();
    aus1();
    reihenfolge.length = 0;
    await schliessenVorbereiten();
    expect(reihenfolge).toEqual([]);
  });

  it('scheitert eine Vorbereitung sofort, werden die anderen trotzdem abgewartet; Ergebnis „fehler“', async () => {
    let zweiteFertig: (() => void) | undefined;
    let zweiteDurch = false;
    const aus1 = vorDemSchliessen(() => Promise.reject(new Error('Netzlaufwerk weg')));
    const aus2 = vorDemSchliessen(() => new Promise<void>((f) => (zweiteFertig = () => ((zweiteDurch = true), f()))));
    let ergebnis: string | undefined;
    const warten = schliessenVorbereiten().then((e) => (ergebnis = e));
    await new Promise((r) => setTimeout(r, 10));
    // die erste ist längst gescheitert – das Warten läuft weiter, bis die zweite fertig ist
    expect(ergebnis).toBeUndefined();
    zweiteFertig!();
    await warten;
    expect(zweiteDurch).toBe(true);
    expect(ergebnis).toBe('fehler');
    aus1();
    aus2();
  });

  it('hängt das Schreiben, gilt nach dem Zeitlimit „nicht fertig“', async () => {
    vi.useFakeTimers();
    const aus = vorDemSchliessen(() => new Promise<void>(() => {}));
    const ergebnis = schliessenVorbereiten();
    vi.advanceTimersByTime(VORBEREITEN_MS + 1);
    await expect(ergebnis).resolves.toBe('zeitlimit');
    aus();
  });

  it('Tab ohne Antwort: nach dem Zeitlimit „nicht fertig“; ohne Vorbereitung im Tab sofort', async () => {
    vi.useFakeTimers();
    const haengt = { contentWindow: { __archToolsVorbereiten: () => new Promise<string>(() => {}), __archToolsVorbereitenNoetig: () => true } } as unknown as HTMLIFrameElement;
    expect(tabBrauchtVorbereitung(haengt)).toBe(true);
    const ergebnis = vorbereitenImTab(haengt, 1000);
    vi.advanceTimersByTime(1600);
    await expect(ergebnis).resolves.toBe('zeitlimit');
    const leer = { contentWindow: {} } as unknown as HTMLIFrameElement;
    expect(tabBrauchtVorbereitung(leer)).toBe(false);
    await expect(vorbereitenImTab(leer)).resolves.toBe('fertig');
    // der Tab meldet „fehler“ bzw. scheitert: „fehler“
    const scheitert = { contentWindow: { __archToolsVorbereiten: async () => 'fehler' } } as unknown as HTMLIFrameElement;
    await expect(vorbereitenImTab(scheitert)).resolves.toBe('fehler');
    const wirft = { contentWindow: { __archToolsVorbereiten: () => Promise.reject(new Error('weg')) } } as unknown as HTMLIFrameElement;
    await expect(vorbereitenImTab(wirft)).resolves.toBe('fehler');
  });
});
