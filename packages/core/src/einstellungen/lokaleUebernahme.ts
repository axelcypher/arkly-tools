import { useSyncExternalStore } from 'react';
import { konfigAendern, konfigLesen, konfigOrt, konfigStand } from '../platform/konfig';
import { lokalLesen, lokalSchreiben } from '../platform/lokal';
import { logger } from '../platform/log';

/**
 * Übernahme alter Werte in den gemeinsamen Einstellungsspeicher: was früher je Rechner im Browser-Speicher oder in den
 * Einstellungen einer einzelnen App lag. Für alle Apps gleich; die alten Pfadangaben von PERMIO haben ihre eigene
 * Übernahme mit denselben Regeln (`uebernahme.ts`).
 *
 *  - gemeinsam steht noch nichts: der alte Wert wird übernommen
 *  - gemeinsam steht dasselbe: nichts zu tun
 *  - gemeinsam steht etwas anderes: Es gilt weiter das Gemeinsame; die Abweichung steht im Einstellungsdialog, der Nutzer entscheidet
 *  - jeder alte Wert wird nur einmal übernommen bzw. entschieden (Vermerk) – wer ihn später entfernt, bekommt ihn nicht wieder
 *  - der alte Eintrag bleibt stehen; im Notbetrieb und bei Lesefehlern geschieht nichts, beim nächsten Start erneut
 */

const log = logger('einstellungen');

/** erledigte Übernahmen dieses Rechners */
const VERMERK = 'arch-tools:lokale-uebernahme';
/** erledigte Übernahmen für alle Rechner – Feld im Zielbereich */
const VERMERK_ZENTRAL = 'uebernahmen';

export interface LokaleUebernahme<T = unknown> {
  /** feste Kennung (steht im Vermerk – nicht ändern) */
  id: string;
  /** Bezeichnung in der Rückfrage, z. B. „Excel-Vorlage von QUADRIO“ */
  titel: string;
  /** Zielbereich des Einstellungsspeichers; sein Inhalt muss ein Objekt sein (oder noch fehlen) */
  bereich: string;
  /** Pfad des Werts im Zielbereich, z. B. `['bueroProfil', 'logo']` */
  feld: readonly string[];
  /** alter Wert; `undefined` = es gibt keinen */
  alt: () => T | undefined | Promise<T | undefined>;
  /** Woher der alte Wert stammt, für die Rückfrage (Vorgabe „auf diesem Rechner“) */
  herkunft?: string;
  /** gleichwertig? (Vorgabe: gleicher Inhalt) */
  gleich?: (alt: T, gemeinsam: unknown) => boolean;
  /**
   * alten Wert ergänzen, ohne Gemeinsames zu ersetzen (z. B. Listen: nur Fehlendes); liefert den neuen gemeinsamen Wert
   * oder `null`, wenn sich beides widerspricht – dann entscheidet der Nutzer
   */
  ergaenzen?: (alt: T, gemeinsam: unknown) => unknown;
  /** kurzer Text eines Werts für die Rückfrage (Vorgabe: Text wörtlich, sonst als JSON gekürzt) */
  beschreiben?: (wert: unknown) => string;
  /** „zentral“: der alte Wert lag selbst schon im gemeinsamen Speicher – der Vermerk gilt dann für alle Rechner */
  vermerk?: 'rechner' | 'zentral';
}

/** gemeinsam steht etwas anderes als im alten Wert */
export interface LokaleAbweichung {
  id: string;
  titel: string;
  herkunft: string;
  /** Texte der beiden Werte */
  alt: string;
  gemeinsam: string;
}

const angemeldet = new Map<string, LokaleUebernahme>();
let abweichungen: readonly LokaleAbweichung[] = [];
const hoerer = new Set<() => void>();
function abweichungenSetzen(neu: readonly LokaleAbweichung[]) {
  if (JSON.stringify(neu) === JSON.stringify(abweichungen)) return;
  abweichungen = neu;
  hoerer.forEach((f) => f());
}

/** Übernahme anmelden (auf Modulebene bzw. beim Start der App); gleiche Kennung ersetzt die alte. Liefert das Abmelden. */
export function lokaleUebernahmeAnmelden<T>(u: LokaleUebernahme<T>): () => void {
  const eintrag = u as unknown as LokaleUebernahme;
  angemeldet.set(u.id, eintrag);
  return () => {
    if (angemeldet.get(u.id) === eintrag) angemeldet.delete(u.id);
    abweichungenSetzen(abweichungen.filter((a) => a.id !== u.id));
  };
}

const objekt = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const texte = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Leeres zählt wie nichts – ein geleertes Feld darf den alten Wert nicht verdecken */
const leer = (v: unknown) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
const holen = (roh: unknown, feld: readonly string[]) => feld.reduce<unknown>((o, k) => objekt(o)[k], roh);
function setzen(roh: unknown, feld: readonly string[], wert: unknown): Record<string, unknown> {
  const [k, ...rest] = feld;
  const o = objekt(roh);
  return { ...o, [k]: rest.length ? setzen(o[k], rest, wert) : wert };
}

const erledigtHier = () => lokalLesen(VERMERK, texte);
const erledigt = (u: LokaleUebernahme, roh: unknown) => (u.vermerk === 'zentral' ? texte(objekt(roh)[VERMERK_ZENTRAL]) : erledigtHier()).includes(u.id);
/** Wurde ein alter Wert auf diesem Rechner schon übernommen bzw. entschieden? Dann gilt nur noch das Gemeinsame. */
export const lokaleUebernahmeErledigt = (id: string): boolean => erledigtHier().includes(id);
const mitVermerk = (u: LokaleUebernahme, roh: unknown): unknown =>
  u.vermerk === 'zentral' ? { ...objekt(roh), [VERMERK_ZENTRAL]: [...new Set([...texte(objekt(roh)[VERMERK_ZENTRAL]), u.id])] } : roh;
const hierVermerken = (u: LokaleUebernahme) => {
  if (u.vermerk !== 'zentral') lokalSchreiben(VERMERK, [...new Set([...erledigtHier(), u.id])]);
};

const kurz = (v: unknown) => {
  const t = typeof v === 'string' ? v : (JSON.stringify(v) ?? '');
  return t.length > 160 ? `${t.slice(0, 159)}…` : t;
};

type Plan = { art: 'nichts' } | { art: 'gleich' } | { art: 'schreiben'; wert: unknown } | { art: 'fragen'; gemeinsam: unknown };

/** Was zu tun ist – ohne Nebenwirkungen */
function planen(u: LokaleUebernahme, alt: unknown, roh: unknown): Plan {
  if (erledigt(u, roh)) return { art: 'nichts' };
  const gemeinsam = holen(roh, u.feld);
  if (leer(gemeinsam)) return { art: 'schreiben', wert: alt };
  if (u.gleich ? u.gleich(alt, gemeinsam) : konfigStand(alt) === konfigStand(gemeinsam)) return { art: 'gleich' };
  const ergaenzt = u.ergaenzen?.(alt, gemeinsam);
  if (ergaenzt == null) return { art: 'fragen', gemeinsam };
  return konfigStand(ergaenzt) === konfigStand(gemeinsam) ? { art: 'gleich' } : { art: 'schreiben', wert: ergaenzt };
}

/** Ein Bereich mit unerwartetem Inhalt (kein Objekt) wird nicht angefasst */
function pruefen(u: LokaleUebernahme, roh: unknown) {
  if (roh != null && (typeof roh !== 'object' || Array.isArray(roh))) throw new Error(`„${u.bereich}“ hat einen unerwarteten Aufbau.`);
}

async function ausfuehren(u: LokaleUebernahme): Promise<LokaleAbweichung | null> {
  const alt = await u.alt();
  if (leer(alt)) return null;
  let roh = await konfigLesen(u.bereich);
  pruefen(u, roh);
  let plan = planen(u, alt, roh);
  if (plan.art === 'schreiben' || (plan.art === 'gleich' && u.vermerk === 'zentral')) {
    // unter der Sperre neu planen: Inzwischen kann ein anderer Rechner etwas eingetragen haben
    await konfigAendern(u.bereich, (jetzt) => {
      pruefen(u, jetzt);
      roh = jetzt;
      plan = planen(u, alt, jetzt);
      if (plan.art === 'schreiben') return mitVermerk(u, setzen(jetzt, u.feld, plan.wert));
      return plan.art === 'gleich' ? mitVermerk(u, jetzt) : jetzt;
    });
    if (plan.art === 'schreiben') log.info(`Übernommen in die gemeinsamen Einstellungen: ${u.titel}`);
  }
  if (plan.art === 'schreiben' || plan.art === 'gleich') hierVermerken(u);
  if (plan.art !== 'fragen') return null;
  const text = u.beschreiben ?? kurz;
  return { id: u.id, titel: u.titel, herkunft: u.herkunft ?? 'auf diesem Rechner', alt: text(alt), gemeinsam: text(plan.gemeinsam) };
}

const notbetrieb = async () => !!(await konfigOrt())?.notbetrieb;

let kette: Promise<unknown> = Promise.resolve();
const nacheinander = <T>(f: () => Promise<T>): Promise<T> => {
  const p = kette.then(f, f);
  kette = p.catch(() => undefined);
  return p;
};

/**
 * Alle angemeldeten Übernahmen ausführen – beim Start der App und beim Öffnen der Einstellungen. Wirft nie: Was sich
 * nicht lesen oder speichern lässt, bleibt beim Alten und kommt beim nächsten Mal wieder dran. Liefert die Abweichungen.
 */
export function lokaleUebernahmenAusfuehren(): Promise<readonly LokaleAbweichung[]> {
  return nacheinander(async () => {
    try {
      if (await notbetrieb()) return abweichungen;
    } catch (e) {
      log.warn('Übernahme alter Werte verschoben – Speicherort der Einstellungen nicht lesbar', e);
      return abweichungen;
    }
    const offen: LokaleAbweichung[] = [];
    for (const u of angemeldet.values()) {
      try {
        const a = await ausfuehren(u);
        if (a) offen.push(a);
      } catch (e) {
        log.warn(`Übernahme nicht möglich: ${u.titel}`, e);
      }
    }
    abweichungenSetzen(offen);
    return abweichungen;
  });
}

/** Über eine Abweichung entscheiden: „alt“ ersetzt den gemeinsamen Wert, „gemeinsam“ belässt ihn. Wirft, wenn sich das nicht speichern lässt. */
export function lokaleUebernahmeEntscheiden(id: string, wahl: 'alt' | 'gemeinsam'): Promise<void> {
  return nacheinander(async () => {
    const u = angemeldet.get(id);
    if (!u) return;
    const alt = await u.alt();
    const ersetzen = wahl === 'alt' && !leer(alt);
    if (ersetzen || u.vermerk === 'zentral') {
      await konfigAendern(u.bereich, (roh) => {
        pruefen(u, roh);
        return mitVermerk(u, ersetzen ? setzen(roh, u.feld, alt) : roh);
      });
    }
    hierVermerken(u);
    abweichungenSetzen(abweichungen.filter((a) => a.id !== id));
  });
}

const abonnieren = (f: () => void) => {
  hoerer.add(f);
  return () => void hoerer.delete(f);
};
/** offene Abweichungen im Render */
export const useLokaleAbweichungen = (): readonly LokaleAbweichung[] => useSyncExternalStore(abonnieren, () => abweichungen);
