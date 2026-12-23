/**
 * Antragsmerkmale einer Datei ohne Projekt (Web-Version): im lokalen Speicher des Browsers, je Datei. Der Schlüssel enthält
 * wie bei Entwurf und Verlauf den Fingerabdruck des Inhalts – sonst gälten sie auch für gleichnamige Dateien anderer Projekte.
 */
import { create } from 'zustand';
import { lokalLesen, lokalSchreiben } from '@core/platform/lokal';

const SPEICHER = 'formulare:merkmale-datei';

type Werte = Record<string, Record<string, string>>;

const laden = (): Werte =>
  lokalLesen(SPEICHER, (roh) => {
    const out: Werte = {};
    if (!roh || typeof roh !== 'object') return out;
    for (const [k, v] of Object.entries(roh as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const m = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]));
      if (Object.keys(m).length) out[k] = m;
    }
    return out;
  });

interface DateiMerkmale {
  /** Schlüssel der Datei (`dokSchluessel` in store.ts: Name und Fingerabdruck des Inhalts) → Merkmale */
  werte: Werte;
  setzen: (datei: string, name: string, wert: string) => void;
  /** Merkmale einer Datei auch unter einem anderen Schlüssel (nach dem Speichern: neuer Fingerabdruck) */
  kopieren: (von: string, nach: string) => void;
  vergessen: (datei: string) => void;
  /** neu aus dem lokalen Speicher lesen */
  neuLesen: () => void;
}

/** Merkmale je Datei (ohne Projekt) */
export const useDateiMerkmale = create<DateiMerkmale>((set, get) => {
  const merken = (datei: string, m: Record<string, string>) => {
    const werte = { ...get().werte };
    if (Object.keys(m).length) werte[datei] = m;
    else delete werte[datei];
    set({ werte });
    // ohne Speicher gelten sie nur bis zum Neuladen
    lokalSchreiben(SPEICHER, werte);
  };
  return {
    werte: laden(),
    setzen: (datei, name, wert) => {
      const m = { ...get().werte[datei] };
      if (wert) m[name] = wert;
      else delete m[name];
      merken(datei, m);
    },
    kopieren: (von, nach) => {
      const m = get().werte[von];
      if (m) merken(nach, { ...m });
    },
    vergessen: (datei) => {
      if (get().werte[datei]) merken(datei, {});
    },
    neuLesen: () => set({ werte: laden() }),
  };
});
