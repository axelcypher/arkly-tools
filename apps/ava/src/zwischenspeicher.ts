/**
 * Zwischenspeicher nach Absturz: Solange ein LV ungespeicherte Änderungen hat, liegt sein Stand wenige Sekunden nach
 * der letzten Änderung im Speicher des Programms auf diesem Rechner (IndexedDB – nicht in der Konfiguration, nicht im
 * gemeinsamen Ordner, nicht im Projekt). Beim nächsten Öffnen derselben Datei bietet FABRIO an, ihn
 * wiederherzustellen. Gespeichert oder verworfen, wird der Zwischenstand gelöscht.
 *
 * Datenbank, Store und Schlüssel heißen seit der ersten Fassung so (siehe platform/zwischenstand.ts) – nicht ändern.
 * Alle Zugriffe laufen nacheinander (eine Kette): ein gerade angestoßenes Löschen kommt vor einem späteren Lesen.
 */

import { logger } from '@core/platform/log';
import { zwischenspeicher, type Zwischenspeicher } from '@core/platform/zwischenstand';
import type { DateiStand } from './dateien';
import type { Lv, Nachtrag } from './lv/modell';

const log = logger('zwischenspeicher');

export interface Zwischenstand {
  /** Projektordner und Pfad der LV-Datei */
  ordner: string;
  pfad: string;
  /** Zeitpunkt des Zwischenstands (ISO) */
  zeit: string;
  /** Stand der Datei beim Öffnen – weicht er beim Wiederherstellen ab, wurde die Datei seitdem anders gespeichert */
  dateiStand: DateiStand;
  lv: Lv;
  /** .aslv: Nachträge der Projektdatei, auf denen `lv` aufbaut – was ein Kollege seitdem geändert hat, bleibt beim Wiederherstellen */
  nachtraegeBasis?: Nachtrag[];
}

/** Schlüssel je LV-Datei (Groß-/Kleinschreibung wie unter Windows egal) */
export const schluessel = (ordner: string, pfad: string) => `${ordner.toLowerCase()}|${pfad.toLowerCase()}`;

const neueAblage = (): Zwischenspeicher => zwischenspeicher({ db: 'arch-tools-fabrio', stores: ['zwischenstand'] });
let ablage = neueAblage();
/** nur für Tests: frische Ablage */
export const zwischenspeicherZuruecksetzen = () => void (ablage = neueAblage());

let kette: Promise<unknown> = Promise.resolve();
function nacheinander<T>(f: () => Promise<T>): Promise<T> {
  const p = kette.then(f, f);
  kette = p.catch(() => undefined);
  return p;
}

const istZwischenstand = (x: unknown): x is Zwischenstand => {
  const z = x as Zwischenstand;
  return !!z && typeof z === 'object' && typeof z.ordner === 'string' && typeof z.pfad === 'string' && typeof z.zeit === 'string' && !!z.lv && Array.isArray(z.lv.elemente) && !!z.dateiStand;
};

export function zwischenstandLesen(ordner: string, pfad: string): Promise<Zwischenstand | null> {
  return nacheinander(async () => {
    try {
      const roh = await ablage.lesen(schluessel(ordner, pfad));
      return istZwischenstand(roh) ? roh : null;
    } catch (e) {
      log.warn('Zwischenstand nicht lesbar', e);
      return null;
    }
  });
}

/** schreiben; gelingt das nicht (z. B. Speicher voll), wird ein älterer Stand gelöscht, statt später veraltet angeboten zu werden */
export function zwischenstandSchreiben(z: Zwischenstand): Promise<boolean> {
  return nacheinander(async () => {
    const k = schluessel(z.ordner, z.pfad);
    try {
      await ablage.schreiben(k, z);
      return true;
    } catch (e) {
      log.warn('Zwischenstand nicht geschrieben', e);
      await ablage.loeschen(k).catch(() => undefined);
      return false;
    }
  });
}

export function zwischenstandLoeschen(ordner: string, pfad: string): Promise<void> {
  return nacheinander(async () => {
    try {
      await ablage.loeschen(schluessel(ordner, pfad));
    } catch (e) {
      log.warn('Zwischenstand nicht gelöscht', e);
    }
  });
}

/** Wartezeit nach der letzten Änderung, bis der Zwischenstand geschrieben wird */
export const ZWISCHENSPEICHER_MS = 3000;
