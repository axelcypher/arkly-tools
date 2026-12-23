/**
 * Einstellungen sichern und übertragen: die Büroeinstellungen von PERMIO (gemeinsamer Speicher, formulareKonfig.ts) und die
 * Ansicht dieses Rechners – nicht Entwürfe, Verlauf oder Formularinhalte –, als eine JSON-Datei. Zum Sichern, für ein
 * anderes Büro oder als Vorlage für die Vorgaben der App.
 *
 * Der Aufbau der Datei ist seit der ersten Fassung gleich (die Schlüssel sind die früheren des lokalen Speichers); was
 * inzwischen woanders liegt, wird beim Lesen und Einspielen zugeordnet. Alte Dateien bleiben so lesbar.
 */

import { APP_NAMEN } from '@core/appNamen';
import { jjmmtt } from '@core/datum';
import { allgemeinAendern } from '@core/platform/konfig';
import { VORGABE_OAP_PFAD } from '@core/projektdatei';
import { ansichtAus, ansichtSpeichern } from '@core/ui/ansicht';
import { anzahl } from '@core/format';
import type { EigeneAdresse } from './adressbuch';
import { eigeneAdressenAus } from './adressbuch';
import { einstellungenAus, ueberschreibungenAus } from './antrag';
import { adressenErgaenzt, gemerkteAdressen } from './bueroUebernahme';
import type { KonfigAenderung, KonfigRoh } from './formulareKonfig';
import { formulareKonfigAendern, formulareKonfigRoh, konfigFeld, mitFeld } from './formulareKonfig';
import { ablagenEinspielen, offeneAblagen } from './lokaleAblage';
import { lesen, schreiben } from './speicher';
import { abweichungenAus } from './vorgabe';

export const SICHERUNG_ART = 'formulare-einstellungen';

export interface SicherungsBereich {
  /** Schlüssel in der Datei */
  schluessel: string;
  titel: string;
  /** hängt an Rechner und Büro (Ordnerpfade, Ansicht) – beim Einspielen zunächst nicht angehakt */
  lokal?: boolean;
  /** nur noch in alten Dateien */
  nurAlt?: boolean;
  /** je Formular bzw. Projekt: Einträge aus der Datei ersetzen gleichnamige, andere bleiben */
  jeEintrag?: boolean;
  /** Umfang in Worten („12 Formulare“) */
  umfang: (wert: unknown) => string;
}

const istObjekt = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const eintraege = (x: unknown) => (istObjekt(x) ? Object.keys(x).length : 0);
const liste = (x: unknown) => (Array.isArray(x) ? x.length : 0);

/** Ansicht dieses Rechners – in Dateien bis 0.67 auch die Angaben, die jetzt unter `VORGABEN` stehen */
const EINSTELLUNGEN = 'formulare:einstellungen';
const VORGABEN = 'formulare:vorgaben';
/** Felder von `formulare.json` im Bereich `VORGABEN` */
const VORGABEN_FELDER = ['projektordner', 'vorgabeAuswahl', 'rollenVorgaben', 'oapWahl'] as const;
/** frühere Kopien gemeinsamer Angaben (allgemein.json): Stammordner, Ort neuer Projektdateien */
const VORGABEN_ALLGEMEIN = ['ablageordner', 'oapVorlage'] as const;

/** Bereiche, die unverändert ein Feld von `formulare.json` sind */
const FELD: Record<string, string> = { 'formulare:profile': 'profile', 'formulare:merkmale': 'merkmale', 'formulare:katalog': 'katalog', 'formulare:vorlagen': 'antragsvorlagen', 'formulare:adressen': 'adressen' };

export const SICHERUNG_BEREICHE: SicherungsBereich[] = [
  {
    schluessel: 'formulare:profile',
    titel: 'Gliederung der Formulare (Titel, Gruppen, Bedingungen)',
    jeEintrag: true,
    umfang: (w) => anzahl(eintraege(w), 'Formular', 'Formulare'),
  },
  { schluessel: 'formulare:merkmale', titel: 'Antragsmerkmale', umfang: (w) => anzahl(liste(w), 'Merkmal', 'Merkmale') },
  { schluessel: 'formulare:katalog', titel: 'Antragsdokumente', umfang: (w) => anzahl(liste(w), 'Dokument', 'Dokumente') },
  { schluessel: 'formulare:vorlagen', titel: 'Antragsvorlagen', umfang: (w) => anzahl(liste(w), 'Vorlage', 'Vorlagen') },
  { schluessel: 'formulare:export', titel: 'Anträge und Export (Antragsarten, Ziel)', umfang: () => 'angepasst' },
  {
    schluessel: 'formulare:export-projekte',
    titel: 'Anträge und Export: Abweichungen je Projekt',
    jeEintrag: true,
    umfang: (w) => anzahl(eintraege(w), 'Projekt', 'Projekte'),
  },
  {
    // Schlüssel wie KARTEN_ANSICHT (store.ts)
    schluessel: 'formulare:ansicht:projektkarte',
    titel: 'Eigene Ansicht der Projektdaten',
    umfang: (w) => anzahl(istObjekt(w) ? liste(w.abschnitte) : 0, 'Abschnitt', 'Abschnitte'),
  },
  { schluessel: 'formulare:adressen', titel: 'Eigene Adressen des Adressbuchs', jeEintrag: true, umfang: (w) => anzahl(liste(w), 'Adresse', 'Adressen') },
  { schluessel: 'formulare:stammdaten', titel: 'Früher gemerkte Adressen', jeEintrag: true, nurAlt: true, umfang: (w) => anzahl(liste(w), 'Adresse', 'Adressen') },
  {
    schluessel: VORGABEN,
    titel: 'Ordner, angezeigte Pfade, Vorgaben je Rolle, gewählte Projektdateien',
    lokal: true,
    umfang: (w) => (istObjekt(w) ? anzahl(liste(w.projektordner), 'Ordner', 'Ordner') : 'angepasst'),
  },
  { schluessel: EINSTELLUNGEN, titel: 'Ansicht (Zoom, Gliederung, ausgeblendete Karten …)', lokal: true, umfang: () => 'angepasst' },
];

export interface Sicherung {
  art: typeof SICHERUNG_ART;
  version: 1;
  /** Version der App, die die Datei geschrieben hat */
  app?: string;
  /** ISO-Zeitpunkt */
  erstellt: string;
  /** Schlüssel des Bereichs → Wert */
  daten: Record<string, unknown>;
}

const nichtLeer = (w: unknown) => w != null && !(Array.isArray(w) && !w.length) && !(istObjekt(w) && !Object.keys(w).length);

/** Wert eines Bereichs, wie er gerade gilt; `undefined` = Vorgabe der App */
function bereichWert(schluessel: string, roh: KonfigRoh): unknown {
  if (schluessel in FELD) return konfigFeld(FELD[schluessel], roh);
  if (schluessel === 'formulare:export') return istObjekt(roh.antrag) ? roh.antrag : undefined;
  if (schluessel === 'formulare:export-projekte') return offeneAblagen();
  if (schluessel === VORGABEN) return Object.fromEntries(VORGABEN_FELDER.map((k) => [k, konfigFeld(k, roh)]).filter(([, v]) => nichtLeer(v)));
  if (schluessel === 'formulare:stammdaten') return undefined;
  const lokal = lesen<unknown>(schluessel, undefined);
  return schluessel === EINSTELLUNGEN ? nurAnsicht(lokal) : lokal;
}
const nurAnsicht = (w: unknown) => (istObjekt(w) ? Object.fromEntries(Object.entries(w).filter(([k]) => !([...VORGABEN_FELDER, ...VORGABEN_ALLGEMEIN, 'oapNeu'] as string[]).includes(k))) : undefined);

/** Alle Einstellungen dieser App (nur, was vom Standard abweicht bzw. angelegt wurde) */
export function sicherungErstellen(app?: string, jetzt = new Date()): Sicherung {
  const roh = formulareKonfigRoh();
  const daten: Record<string, unknown> = {};
  for (const b of SICHERUNG_BEREICHE) {
    const w = bereichWert(b.schluessel, roh);
    if (nichtLeer(w)) daten[b.schluessel] = w;
  }
  return { art: SICHERUNG_ART, version: 1, ...(app ? { app } : {}), erstellt: jetzt.toISOString(), daten };
}

export const sicherungText = (s: Sicherung) => `${JSON.stringify(s, null, 2)}\n`;

/** Vorschlag für den Dateinamen: „PERMIO-Einstellungen 261110.json“ (bis 0.42 „Formulare-Einstellungen …“ – beide lassen sich einspielen) */
export const sicherungDateiname = (jetzt = new Date()): string => `${APP_NAMEN.formulare.name}-Einstellungen ${jjmmtt(jetzt)}.json`;

/** Dateien bis 0.67: Ordner, Pfade und Rollen standen mit der Ansicht zusammen unter „formulare:einstellungen“ */
function aufgeteilt(daten: Record<string, unknown>): Record<string, unknown> {
  const alt = daten[EINSTELLUNGEN];
  if (!istObjekt(alt) || VORGABEN in daten) return daten;
  const vorgaben = Object.fromEntries([...VORGABEN_FELDER, ...VORGABEN_ALLGEMEIN].filter((k) => nichtLeer(alt[k])).map((k) => [k, alt[k]]));
  const ansicht = nurAnsicht(alt);
  const { [EINSTELLUNGEN]: _, ...rest } = daten;
  return { ...rest, ...(nichtLeer(ansicht) ? { [EINSTELLUNGEN]: ansicht } : {}), ...(nichtLeer(vorgaben) ? { [VORGABEN]: vorgaben } : {}) };
}

/** Liest eine Einstellungsdatei; wirft mit verständlicher Meldung, wenn es keine ist */
export function sicherungLesen(text: string): Sicherung {
  let o: unknown;
  try {
    o = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
  if (!istObjekt(o) || o.art !== SICHERUNG_ART) throw new Error('Die Datei enthält keine Einstellungen der App PERMIO.');
  if (typeof o.version !== 'number' || o.version > 1) throw new Error('Die Datei stammt aus einer neueren Version der App – bitte zuerst aktualisieren.');
  const daten = aufgeteilt(istObjekt(o.daten) ? o.daten : {});
  const bekannt = new Set(SICHERUNG_BEREICHE.map((b) => b.schluessel));
  return {
    art: SICHERUNG_ART,
    version: 1,
    ...(typeof o.app === 'string' ? { app: o.app } : {}),
    erstellt: typeof o.erstellt === 'string' ? o.erstellt : '',
    daten: Object.fromEntries(Object.entries(daten).filter(([k, v]) => bekannt.has(k) && v !== null && v !== undefined)),
  };
}

/** Bereiche, die in der Datei stehen */
export const bereicheIn = (s: Sicherung) => SICHERUNG_BEREICHE.filter((b) => b.schluessel in s.daten);

/** Eigene Ansicht der Projektdaten – Schlüssel wie KARTEN_ANSICHT (store.ts) */
const ANSICHT = 'formulare:ansicht:projektkarte';

/** Änderung am gemeinsamen Bereich für einen Bereich der Datei; `null` = nicht dort bzw. unbrauchbar */
function gemeinsamAus(schluessel: string, wert: unknown): KonfigAenderung | null {
  switch (schluessel) {
    case 'formulare:profile': {
      if (!istObjekt(wert)) return null;
      const neu = abweichungenAus(wert);
      return (roh) => ({ ...roh, profile: { ...(konfigFeld('profile', roh) as object | undefined), ...neu } });
    }
    case 'formulare:merkmale':
    case 'formulare:katalog':
    case 'formulare:vorlagen':
      return Array.isArray(wert) ? mitFeld(FELD[schluessel], wert) : null;
    case 'formulare:export': {
      if (!istObjekt(wert)) return null;
      const { arten, ziel } = einstellungenAus(wert);
      return (roh) => ({ ...roh, antrag: { ...(istObjekt(roh.antrag) ? roh.antrag : {}), arten, ziel } });
    }
    case 'formulare:adressen': {
      const neu = eigeneAdressenAus(wert);
      if (!neu.length) return null;
      const schluesselNeu = new Set(neu.map((a) => a.schluessel));
      return mitAdressen((da) => [...da.filter((a) => !schluesselNeu.has(a.schluessel)), ...neu]);
    }
    case 'formulare:stammdaten': {
      const neu = gemerkteAdressen(wert);
      return neu.length ? mitAdressen((da) => adressenErgaenzt(da, neu)) : null;
    }
    case VORGABEN: {
      if (!istObjekt(wert)) return null;
      const teil = Object.fromEntries(
        VORGABEN_FELDER.flatMap((k): [string, unknown][] => {
          const v = wert[k];
          if (k === 'projektordner' || k === 'vorgabeAuswahl') return Array.isArray(v) ? [[k, v.filter((x) => typeof x === 'string')]] : [];
          return istObjekt(v) ? [[k, Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string'))]] : [];
        }),
      );
      return (roh) => ({ ...roh, ...teil });
    }
  }
  return null;
}
const mitAdressen =
  (aendern: (da: EigeneAdresse[]) => EigeneAdresse[]): KonfigAenderung =>
  (roh) => ({ ...roh, adressen: aendern(eigeneAdressenAus(konfigFeld('adressen', roh))) });

/** alte Dateien: Stammordner und Ort neuer Projektdateien gelten für alle Apps – nur eintragen, wenn dort noch nichts steht */
async function allgemeinErgaenzen(wert: unknown): Promise<void> {
  const o = istObjekt(wert) ? wert : {};
  const ordner = Array.isArray(o.ablageordner) ? o.ablageordner.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
  const pfad = typeof o.oapVorlage === 'string' ? o.oapVorlage.trim() : '';
  if (!ordner.length && !pfad) return;
  await allgemeinAendern((a) => ({ ...(ordner.length && !a.projekte.length ? { projekte: ordner } : {}), ...(pfad && a.oapPfad === VORGABE_OAP_PFAD ? { oapPfad: pfad } : {}) }));
}

/** Bereich dieses Rechners schreiben; liefert, ob es gelang */
function lokalEinspielen(schluessel: string, wert: unknown): boolean {
  if (schluessel === ANSICHT) {
    const ansicht = ansichtAus(wert);
    // über ihr Modul: eine offene Projektkarte zeigt sie dann gleich
    if (ansicht) ansichtSpeichern(ANSICHT, ansicht);
    return !!ansicht;
  }
  // je Projekt nur brauchbare Abweichungen (Texte, Ziel „aktiv“/„pfad“) – eine Zahl als Zielpfad legte die Antragsdaten lahm
  if (schluessel === 'formulare:export-projekte') return istObjekt(wert) && ablagenEinspielen(ueberschreibungenAus(wert));
  // Ansicht ersetzt; frühere Büroeinstellungen im selben Eintrag bleiben stehen (Quelle der Übernahme)
  if (schluessel === EINSTELLUNGEN) return istObjekt(wert) && schreiben(EINSTELLUNGEN, { ...lesen<Record<string, unknown>>(EINSTELLUNGEN, {}), ...wert });
  return false;
}

/**
 * Spielt die gewählten Bereiche ein: ganze Bereiche werden ersetzt, Bereiche „je Eintrag“ ergänzt (gleiche Formulare,
 * Projekte bzw. Adressen ersetzt). Die gemeinsamen zuerst, in einem Schritt – lassen sie sich nicht speichern, wirft es,
 * und nichts ist eingespielt. Liefert die Titel der übernommenen Bereiche.
 */
export async function sicherungEinspielen(s: Sicherung, schluessel: Iterable<string>): Promise<string[]> {
  const wahl = new Set(schluessel);
  const bereiche = bereicheIn(s).filter((b) => wahl.has(b.schluessel));
  const gemeinsam = new Map(bereiche.flatMap((b): [string, KonfigAenderung][] => {
    const f = gemeinsamAus(b.schluessel, s.daten[b.schluessel]);
    return f ? [[b.schluessel, f]] : [];
  }));
  if (gemeinsam.size) await formulareKonfigAendern((roh) => [...gemeinsam.values()].reduce((o, f) => f(o), roh));
  if (gemeinsam.has(VORGABEN)) await allgemeinErgaenzen(s.daten[VORGABEN]);
  // Pfade und Namen des Exports aus Dateien bis 0.58: die Übernahme des Kerns (`pfadeUebernehmen`) liest den alten Eintrag
  const alterExport = s.daten['formulare:export'];
  if (gemeinsam.has('formulare:export') && istObjekt(alterExport) && 'namensvorlage' in alterExport && lesen<unknown>('formulare:export', null) === null) schreiben('formulare:export', alterExport);
  return bereiche.filter((b) => gemeinsam.has(b.schluessel) || lokalEinspielen(b.schluessel, s.daten[b.schluessel])).map((b) => b.titel);
}
