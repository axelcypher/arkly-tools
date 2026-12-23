import { logger } from './log';
import { vorDemSchliessen } from './rahmen';
import { zwischenstandErsetzt, zwischenstandLadenErlaubt, zwischenstandWirdGeladen } from './startschutz';

/**
 * Automatischer Zwischenstand (IndexedDB) – gemeinsam für alle Apps: ungespeicherte Arbeit übersteht Absturz, Neuladen,
 * Andocken und Update. Teile, die jede App mit ihren bisherigen Namen verwendet:
 *
 *   zwischenspeicher({ db, stores })   Lesen, Schreiben, Löschen in der Datenbank der App
 *   zwischenstandLaden({ … })          beim Start wiederherstellen (mit Startschutz, nie über geöffnete Arbeit)
 *   zwischenstandAutomatik({ … })      nach Änderungen verzögert schreiben, vor dem Schließen sofort
 *   zwischenstandAbwarten()            vor „Neu“, „Öffnen“ und Übernehmen: erst muss der alte Stand gelesen sein
 *
 * Datenbank, Store und Schlüssel je App bleiben, wie sie sind – sonst gingen beim Update Zwischenstände verloren:
 *
 *   QUADRIO  arch-flaechen-tool       autosave        „arch-flaechen-tool:autosave“   { project, basis, datei }
 *   TERRIO   grz-nachweis             autosave        „projekt“                       { project, datei, basis, zeit }
 *   NUMIO    kostenermittlung         autosave        „projekt“                       { project, datei, basis, zeit }
 *   RECTIO   arch-tools-entzerrung    stand, fotos    „stand“ bzw. Kennung des Fotos  { doc, dateiname, dateiStand, dirty }
 *   LEXIO    arch-tools-baurecht      zwischenstand   „stand“                         { quelle, project, roh, antrag, … }
 *   FABRIO   arch-tools-fabrio        zwischenstand   „<ordner>|<pfad>“ (klein)       { ordner, pfad, zeit, dateiStand, lv }
 */

const log = logger('zwischenstand');

/** so lange darf ein einzelnes Schreiben dauern, bevor es als gescheitert gilt – ein hängendes blockierte sonst das Schließen */
export const SCHREIBEN_MAX_MS = 10_000;
/** Vorgabe der Wartezeit nach der letzten Änderung */
export const VERZOEGERUNG_MS = 600;

/* ---------- Datenbank ---------- */

export interface Zwischenspeicher {
  /** Wert zum Schlüssel, `undefined` ohne Eintrag; kein Zeitlimit – ein langsam gelesener Stand gälte sonst als nicht vorhanden */
  lesen<T = unknown>(schluessel: string, store?: string): Promise<T | undefined>;
  /** schreibt den Wert; lehnt ab, wenn er nicht sicher gespeichert ist (voll, abgebrochen, Zeitlimit) */
  schreiben(schluessel: string, wert: unknown, store?: string): Promise<void>;
  loeschen(schluessel: string, store?: string): Promise<void>;
  /** alle Schlüssel eines Stores */
  schluessel(store?: string): Promise<string[]>;
}

/** Gibt es IndexedDB? (in den Apps immer, in Tests und manchen privaten Fenstern nicht) */
export const zwischenspeicherVorhanden = (): boolean => typeof indexedDB !== 'undefined';

/**
 * Zugriff auf die IndexedDB einer App (Version 1 wie bisher); `stores[0]` ist die Vorgabe für `store`. Alle Vorgänge
 * teilen sich eine Verbindung; geht sie verloren, öffnet der nächste sie neu. Ohne IndexedDB halten Maps im Speicher
 * die Werte (Tests) – einen Neustart überstehen sie nicht.
 */
export function zwischenspeicher(o: { db: string; stores: [string, ...string[]]; zeitlimit?: number }): Zwischenspeicher {
  const limit = o.zeitlimit ?? SCHREIBEN_MAX_MS;
  let offen: Promise<IDBDatabase> | null = null;
  const ersatz = new Map<string, Map<string, unknown>>();

  const verbinden = (): Promise<IDBDatabase> => {
    if (offen) return offen;
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(o.db, 1);
      let abgelehnt = false;
      const ablehnen = (e: unknown) => {
        abgelehnt = true;
        reject(e);
      };
      r.onupgradeneeded = () => o.stores.forEach((s) => r.result.createObjectStore(s));
      r.onsuccess = () => (abgelehnt ? r.result.close() : resolve(r.result));
      r.onerror = () => ablehnen(r.error);
      // ein anderer Tab hält die Datenbank (etwa beim Löschen): nicht endlos warten
      r.onblocked = () => ablehnen(new DOMException(`Zwischenspeicher ${o.db} ist blockiert`, 'InvalidStateError'));
    });
    const verwerfen = () => {
      if (offen === p) offen = null;
    };
    offen = p;
    p.then((d) => {
      d.onclose = verwerfen;
      d.onversionchange = () => {
        verwerfen();
        d.close();
      };
    }, verwerfen);
    return p;
  };

  async function vorgang<T>(store: string, modus: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const d = await verbinden();
    return new Promise<T>((resolve, reject) => {
      let t: IDBTransaction;
      try {
        t = d.transaction(store, modus);
      } catch (e) {
        // Verbindung inzwischen geschlossen: der nächste Vorgang öffnet sie neu
        offen = null;
        throw e;
      }
      const r = f(t.objectStore(store));
      const fehler = () => reject(t.error ?? new DOMException('Transaktion abgebrochen', 'AbortError'));
      if (modus === 'readonly') {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      } else t.oncomplete = () => resolve(r?.result);
      t.onerror = fehler;
      // z. B. Speicherplatz voll beim Abschluss: dann kommt nur onabort – ohne es bliebe der Vorgang für immer offen
      t.onabort = fehler;
    });
  }

  /**
   * Schreiben mit Zeitlimit. Wird es danach doch noch fertig, bleibt die Reihenfolge richtig: IndexedDB führt
   * readwrite-Transaktionen auf demselben Store in der Reihenfolge ihres Anlegens aus.
   */
  const aendern = (store: string, f: (s: IDBObjectStore) => IDBRequest<unknown>): Promise<void> =>
    new Promise((resolve, reject) => {
      const uhr = setTimeout(() => {
        offen = null; // die Verbindung hängt: der nächste Vorgang versucht es mit einer neuen
        reject(new Error(`Zwischenspeichern dauerte länger als ${limit} ms`));
      }, limit);
      vorgang(store, 'readwrite', f)
        .then(() => resolve(), reject)
        .finally(() => clearTimeout(uhr));
    });

  const imSpeicher = (store: string) => {
    let m = ersatz.get(store);
    if (!m) ersatz.set(store, (m = new Map()));
    return m;
  };
  const erster = o.stores[0];
  return {
    lesen: async <T>(k: string, store = erster) => {
      if (zwischenspeicherVorhanden()) return vorgang(store, 'readonly', (s) => s.get(k) as IDBRequest<T | undefined>);
      const m = imSpeicher(store);
      return m.has(k) ? (structuredClone(m.get(k)) as T) : undefined;
    },
    schreiben: async (k, wert, store = erster) => {
      if (zwischenspeicherVorhanden()) return aendern(store, (s) => s.put(wert, k) as IDBRequest<unknown>);
      imSpeicher(store).set(k, structuredClone(wert));
    },
    loeschen: async (k, store = erster) => {
      if (zwischenspeicherVorhanden()) return aendern(store, (s) => s.delete(k) as IDBRequest<unknown>);
      imSpeicher(store).delete(k);
    },
    schluessel: async (store = erster) => {
      if (zwischenspeicherVorhanden()) return (await vorgang(store, 'readonly', (s) => s.getAllKeys())).map(String);
      return [...imSpeicher(store).keys()];
    },
  };
}

/* ---------- Verzögert schreiben ---------- */

export interface VerzoegertesSchreiben {
  /** nach einer Änderung: `ms` nach der letzten schreiben */
  planen: () => void;
  /**
   * Ausstehendes sofort schreiben und laufendes abwarten; mehrfach aufgerufen wird nicht doppelt geschrieben. `true`,
   * wenn alles geschrieben ist, `false` nach einem Fehler (protokolliert) – der nächste Aufruf versucht es erneut.
   */
  jetzt: () => Promise<boolean>;
  /** Geplantes fallen lassen (z. B. nach dem Speichern oder Verwerfen); laufendes wird noch fertig */
  absagen: () => void;
}

/** `schreiben` gebündelt und nacheinander ausführen: Der neuere Stand wird immer zuletzt geschrieben. */
export function verzoegertesSchreiben(schreiben: () => Promise<unknown>, ms = VERZOEGERUNG_MS): VerzoegertesSchreiben {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ausstehend = false;
  let laufend: Promise<boolean> = Promise.resolve(true);
  const jetzt = (): Promise<boolean> => {
    clearTimeout(timer);
    if (ausstehend) {
      ausstehend = false;
      const dieses: Promise<boolean> = laufend.then(schreiben).then(
        () => true,
        (e) => {
          log.warn('Zwischenstand ließ sich nicht schreiben', e);
          // als ausstehend merken – außer es hängt schon ein neueres Schreiben dahinter, das den aktuellen Stand ohnehin schreibt
          if (laufend === dieses) ausstehend = true;
          return false;
        },
      );
      laufend = dieses;
    }
    return laufend;
  };
  return {
    planen: () => {
      ausstehend = true;
      clearTimeout(timer);
      timer = setTimeout(() => void jetzt(), ms);
    },
    jetzt,
    absagen: () => {
      clearTimeout(timer);
      ausstehend = false;
      // ein gescheitertes Schreiben zählt danach nicht mehr – es gibt nichts mehr zu sichern
      laufend = laufend.then(() => true);
    },
  };
}

/* ---------- Der alte Stand geht vor ---------- */

/** so lange wartet `zwischenstandAbwarten` höchstens – ein hängendes Lesen sperrte sonst „Neu“ und „Öffnen“ */
export const ABWARTEN_MAX_MS = 5_000;

/** der Zwischenstand der letzten Sitzung wird gerade gelesen; endet mit der Entscheidung (geladen, abgelehnt, keiner da) */
let lesend: Promise<void> | null = null;
/** ein abgelehnter Stand wird gerade angeboten (`abgelehnt`); endet mit der Antwort */
let angeboten: Promise<void> | null = null;

/** `true`, wenn `p` innerhalb von `ms` endet */
function endetBinnen(p: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const uhr = setTimeout(() => resolve(false), ms);
    const fertig = () => {
      clearTimeout(uhr);
      resolve(true);
    };
    p.then(fertig, fertig);
  });
}

/**
 * Vor jeder Aktion, die das offene Projekt ersetzt (am Anfang von `verwerfenOk`): wartet, bis der Zwischenstand der
 * letzten Sitzung gelesen und geladen oder abgelehnt ist – erst dann stimmt „ungespeichert“. Höchstens
 * `ABWARTEN_MAX_MS`; danach schützt `abgelehnt` den Stand. Ohne laufendes Lesen sofort fertig.
 */
export async function zwischenstandAbwarten(): Promise<void> {
  if (lesend) await endetBinnen(lesend, ABWARTEN_MAX_MS);
}

export interface ZwischenstandAutomatik extends VerzoegertesSchreiben {
  /** abmelden (Tests, Vite-HMR) */
  beenden: () => void;
}

/**
 * Zwischenstand der App laufend sichern: `planen()` nach jeder Änderung aufrufen (Store-Abonnement). `schreiben` holt
 * den dann aktuellen Stand selbst. Vor dem Schließen, Andocken und Update-Neustart (`vorDemSchliessen`) wird sofort
 * geschrieben und abgewartet – gelingt es nicht, fragt die App nach; beim Verlassen der Seite (`pagehide`) wird es noch
 * angestoßen. `app` ist die Kennung für den Startschutz. Ohne IndexedDB ohne Wirkung.
 *
 * Solange der alte Stand gelesen oder angeboten wird, überschreibt ihn nichts: Das Schreiben gilt dann als gescheitert
 * und wird nach der Entscheidung nachgeholt.
 */
export function zwischenstandAutomatik(o: { app: string; schreiben: () => Promise<unknown>; ms?: number }): ZwischenstandAutomatik {
  const v = verzoegertesSchreiben(async () => {
    if (lesend && !(await endetBinnen(lesend, SCHREIBEN_MAX_MS))) return zurueckstellen(lesend);
    if (angeboten) return zurueckstellen(angeboten);
    await o.schreiben();
    zwischenstandErsetzt(o.app);
  }, o.ms);
  /** nachholen, sobald entschieden ist (ohne Ausstehendes tut `jetzt` nichts) */
  const zurueckstellen = (bis: Promise<void>): never => {
    void bis.then(() => v.jetzt());
    throw new Error('Der Zwischenstand der letzten Sitzung ist noch nicht gelesen bzw. noch nicht entschieden');
  };
  const abmelden = vorDemSchliessen(v.jetzt);
  const verlassen = () => void v.jetzt();
  const fenster = typeof window === 'undefined' ? null : window;
  fenster?.addEventListener('pagehide', verlassen);
  return {
    ...v,
    planen: () => {
      if (zwischenspeicherVorhanden()) v.planen();
    },
    beenden: () => {
      v.absagen();
      abmelden();
      fenster?.removeEventListener('pagehide', verlassen);
    },
  };
}

/* ---------- Beim Start wiederherstellen ---------- */

/**
 * Zwischenstand beim Start laden. Nach einem Absturz beim letzten Laden bleibt er liegen (Startschutz `app`).
 * `pruefen` macht aus dem Rohwert den Stand (wirft oder liefert null, wenn er nicht brauchbar ist); `darf` wird
 * unmittelbar vor dem Übernehmen gefragt: Hat der Nutzer inzwischen etwas geöffnet oder bearbeitet, bleibt das.
 * Liefert, ob übernommen wurde; Fehler werden protokolliert, nicht geworfen.
 *
 * `abgelehnt` bekommt den Stand, den `darf` nicht zugelassen hat: Ist er ungespeichert, dem Nutzer anbieten
 * (`zwischenstandAnbieten` aus ui/, dorthin auch `laden`). Bis das Versprechen endet, schreibt die Automatik nicht darüber:
 *
 *   abgelehnt: (r, laden) => (ungespeichert(r) ? zwischenstandAnbieten({ name: r.project.name, verwerfenOk, laden }) : undefined)
 */
export async function zwischenstandLaden<T>(o: {
  app: string;
  lesen: () => Promise<unknown>;
  pruefen: (roh: unknown) => T | null;
  darf: () => boolean;
  uebernehmen: (stand: T) => void;
  abgelehnt: (stand: T, laden: () => void) => void | Promise<void>;
}): Promise<boolean> {
  if (!zwischenspeicherVorhanden() || !zwischenstandLadenErlaubt(o.app)) return false;
  let entschieden = () => {};
  const dieses = new Promise<void>((resolve) => (entschieden = resolve));
  lesend = dieses;
  try {
    const roh = await o.lesen();
    if (roh === undefined || roh === null) return false;
    const stand = o.pruefen(roh);
    if (stand === null) return false;
    const laden = () => {
      zwischenstandWirdGeladen(o.app);
      o.uebernehmen(stand);
      log.info(`Zwischenstand wiederhergestellt: ${o.app}`);
    };
    if (!o.darf()) {
      log.info(`Zwischenstand nicht geladen – inzwischen ist etwas anderes offen: ${o.app}`);
      anbieten(() => o.abgelehnt(stand, laden));
      return false;
    }
    laden();
    return true;
  } catch (e) {
    log.warn('Zwischenstand konnte nicht gelesen werden', e);
    return false;
  } finally {
    if (lesend === dieses) lesend = null;
    entschieden();
  }
}

/** abgelehnten Stand der App übergeben und bis zu ihrer Antwort vor dem Überschreiben schützen */
function anbieten(abgelehnt: () => void | Promise<void>): void {
  const dieses: Promise<void> = Promise.resolve()
    .then(abgelehnt)
    .catch((e: unknown) => log.warn('Abgelehnter Zwischenstand ließ sich nicht anbieten', e))
    .finally(() => {
      if (angeboten === dieses) angeboten = null;
    });
  angeboten = dieses;
}
