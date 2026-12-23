/**
 * Kleiner Nachbau von IndexedDB für Tests (get, put, delete, getAllKeys; Transaktionen je Store nacheinander). Mit
 * `naechste` lässt sich die nächste Schreib-Transaktion scheitern oder hängen lassen, mit `blockiert` das Öffnen.
 */
export function indexedDbNachbau() {
  const datenbanken = new Map<string, Map<string, Map<string, unknown>>>();
  const steuerung = {
    datenbanken,
    naechste: 'ok' as 'ok' | 'abbruch' | 'haengt',
    blockiert: false,
    /** Anzahl der Schreib-Transaktionen */
    geschrieben: 0,
    geoeffnet: 0,
  };
  const spaeter = (f: () => void) => void setTimeout(f, 0);
  const db = (stores: Map<string, Map<string, unknown>>) => ({
    createObjectStore: (n: string) => void stores.set(n, new Map()),
    close: () => undefined,
    transaction: (n: string, modus: string) => {
      const store = stores.get(n);
      if (!store) throw new DOMException(`kein Store ${n}`, 'NotFoundError');
      const art = modus === 'readwrite' ? steuerung.naechste : 'ok';
      if (modus === 'readwrite') {
        steuerung.naechste = 'ok';
        steuerung.geschrieben++;
      }
      const t: Record<string, unknown> & { oncomplete?: () => void; onabort?: () => void } = { error: null };
      const anfrage = (f: () => unknown) => {
        const r: { result?: unknown; onsuccess?: () => void } = {};
        spaeter(() => {
          if (art === 'haengt') return;
          if (art === 'abbruch') return t.onabort?.();
          r.result = f();
          r.onsuccess?.();
          t.oncomplete?.();
        });
        return r;
      };
      t.objectStore = () => ({
        get: (k: string) => anfrage(() => structuredClone(store.get(k))),
        getAllKeys: () => anfrage(() => [...store.keys()]),
        put: (w: unknown, k: string) => {
          const kopie = structuredClone(w);
          return anfrage(() => void store.set(k, kopie));
        },
        delete: (k: string) => anfrage(() => void store.delete(k)),
      });
      return t;
    },
  });
  const indexedDB = {
    open: (name: string) => {
      const r: { result?: unknown; onupgradeneeded?: () => void; onsuccess?: () => void; onblocked?: () => void } = {};
      spaeter(() => {
        if (steuerung.blockiert) return r.onblocked?.();
        steuerung.geoeffnet++;
        const neu = !datenbanken.has(name);
        if (neu) datenbanken.set(name, new Map());
        r.result = db(datenbanken.get(name)!);
        if (neu) r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
  return { indexedDB: indexedDB as unknown as IDBFactory, steuerung };
}
