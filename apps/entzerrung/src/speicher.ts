import { logger } from '@core/platform/log';
import { zwischenspeicher, zwischenspeicherVorhanden } from '@core/platform/zwischenstand';
import type { Dokument } from './model';

/**
 * Automatische Zwischenspeicherung im Browser (IndexedDB): Der Stand (klein) wird bei jeder Änderung
 * geschrieben, die Fotos (groß) nur einmal beim Hinzufügen. Datenbankzugriff, Zeitlimit und Abbruch regelt der Kern
 * (platform/zwischenstand).
 */

const log = logger('speicher');

export interface Stand {
  doc: Dokument;
  dateiname: string | null;
  /** Stand der Datei beim letzten Öffnen bzw. Speichern (siehe Zustand `dateiStand`) */
  dateiStand?: { groesse: number; geaendert: number } | null;
  dirty: boolean;
  /** Stand der Datei, von dem `doc` abweicht; fehlt in älteren Zwischenständen, null = unbekannt */
  basis?: Dokument | null;
  /** Projekt für den Plankopf (siehe Zustand `projekt`); fehlt in älteren */
  projekt?: string | null;
  /** Zeitpunkt des Zwischenstands (ISO); fehlt in älteren */
  zeit?: string;
}

/** Fotos stehen im Store „fotos“ unter ihrer Kennung, der Stand unter „stand“ – Namen nicht ändern, sonst gehen Zwischenstände beim Update verloren */
const db = zwischenspeicher({ db: 'arch-tools-entzerrung', stores: ['stand', 'fotos'] });

/** laufende Schreibvorgänge (Stand und Fotos), damit das Schließen auf sie warten kann */
const laufend = new Set<Promise<unknown>>();
function merken<T>(arbeit: Promise<T>): Promise<T> {
  laufend.add(arbeit);
  void arbeit.finally(() => laufend.delete(arbeit)).catch(() => undefined);
  return arbeit;
}

/**
 * seit dem letzten gelungenen Stand ist ein Schreiben gescheitert. Ein gelungener Stand trägt fehlende Fotos seines
 * Dokuments nach; ein Foto, das erst nach seinem Start dazukam, deckt der Stand ab, den das Hinzufügen selbst auslöst
 * (es ändert das Dokument, also folgt ein neuer Stand).
 */
let gescheitert = false;
export const schreibenGescheitert = () => gescheitert;

/**
 * wartet, bis kein Schreiben mehr läuft – auch auf solche, die vor dem Ende des letzten laufenden Vorgangs starten.
 * Nacheinander gestartete Fotos (etwa beim Öffnen) können danach noch folgen; deren Bilddaten trägt der nächste Stand
 * ohnehin aus `bilder` nach. false, wenn seit dem letzten gelungenen Stand ein Schreiben gescheitert ist.
 */
export async function schreibenAbgeschlossen(): Promise<boolean> {
  while (laufend.size) await Promise.allSettled([...laufend]);
  return !gescheitert;
}

/**
 * Schreibt den Stand. Fotos des Dokuments, die im Zwischenspeicher fehlen, werden aus `bilder` nachgetragen;
 * gelöscht werden nur Fotos, die weder dieses Dokument noch `behalten()` (Dokument und Rückgängig-Verlauf zum
 * Zeitpunkt des Löschens) braucht.
 */
export function standSchreiben(s: Stand, bilder: Record<string, Uint8Array> = {}, behalten: () => Set<string> = () => new Set(s.doc.fotos.map((f) => f.id))): Promise<boolean> {
  return merken(standSchreibenJetzt(s, bilder, behalten));
}

/** true, wenn geschrieben; ein Fehler wird protokolliert und als false gemeldet */
async function standSchreibenJetzt(s: Stand, bilder: Record<string, Uint8Array>, behalten: () => Set<string>): Promise<boolean> {
  try {
    const vorhanden = new Set(await db.schluessel('fotos'));
    const eigene = new Set([...s.doc.fotos, ...(s.basis?.fotos ?? [])].map((f) => f.id));
    for (const id of eigene) if (!vorhanden.has(id) && bilder[id]) await db.schreiben(id, bilder[id], 'fotos');
    await db.schreiben('stand', s);
    // erst jetzt fragen, was gebraucht wird: inzwischen hinzugefügte Fotos bleiben
    const brauchen = behalten();
    for (const k of vorhanden) if (!brauchen.has(k) && !eigene.has(k)) await db.loeschen(k, 'fotos');
    gescheitert = false;
    return true;
  } catch (e) {
    log.warn('Zwischenspeichern fehlgeschlagen', e);
    gescheitert = true;
    return false;
  }
}

/** true, wenn geschrieben; ein Fehler wird protokolliert und als false gemeldet */
export function fotoSchreiben(id: string, daten: Uint8Array): Promise<boolean> {
  return merken(
    db.schreiben(id, daten, 'fotos').then(
      () => true,
      (e) => {
        log.warn('Foto konnte nicht zwischengespeichert werden', e);
        gescheitert = true;
        return false;
      },
    ),
  );
}

export async function standLesen(): Promise<{ stand: Stand; bilder: Record<string, Uint8Array> } | null> {
  if (!zwischenspeicherVorhanden()) return null;
  try {
    const stand = await db.lesen<Stand>('stand');
    if (!stand?.doc) return null;
    const bilder: Record<string, Uint8Array> = {};
    for (const id of new Set([...stand.doc.fotos, ...(stand.basis?.fotos ?? [])].map((f) => f.id))) {
      const b = await db.lesen<Uint8Array>(id, 'fotos');
      if (b) bilder[id] = b;
    }
    // der Stand der Datei taugt zum Zurückgehen nur vollständig
    const basis = stand.basis?.fotos.every((f) => bilder[f.id]) ? stand.basis : null;
    // Fotos ohne Bilddaten (z. B. abgebrochenes Speichern) weglassen
    return { stand: { ...stand, basis, doc: { fotos: stand.doc.fotos.filter((f) => bilder[f.id]) } }, bilder };
  } catch (e) {
    log.warn('Zwischenstand konnte nicht gelesen werden', e);
    return null;
  }
}
