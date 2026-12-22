/**
 * Büroangaben für Deckblatt, LV-PDF und Berichte (Name, Anschrift, Logo, Briefbogen, Fußzeile) aus den gemeinsamen
 * Einstellungen („Allgemein“) – für alle Apps an einer Stelle. Die früheren eigenen Angaben von FABRIO (`ava.json`:
 * Deckblatt und LV als PDF) übernimmt `bueroProfilUebernehmen`; sie bleiben in der Datei stehen, gelten aber nur noch,
 * solange sie nicht übernommen sind (Speicher nicht erreichbar, gemeinsam steht etwas anderes und niemand hat entschieden).
 */

import { useMemo } from 'react';
import { create } from 'zustand';
import { altesBueroAus, bueroProfilUebernehmen, type AltesBuero } from '@core/einstellungen/bueroprofil';
import { lokaleUebernahmeAnmelden } from '@core/einstellungen/lokaleUebernahme';
import { allgemeinAus, konfigBeobachten, konfigLesen, konfigNeuLesen } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import type { AvaEinstellungen } from './einstellungen';

const log = logger('ava-buero');

export interface BueroAngaben {
  /** Name, darunter die Anschrift (mehrzeilig) */
  buero: string;
  /** vollständige Pfade; leer = ohne */
  logo: string;
  briefbogen: string;
  /** Fußzeile ohne Briefbogen: Spalten durch Tab, Zeilen durch Zeilenumbruch */
  fusszeile: string;
}

interface Stand {
  zentral: AltesBuero;
  /** übernommene bzw. entschiedene Angaben („buero.logo“ …): für sie gilt nur noch das Gemeinsame */
  uebernommen: readonly string[];
}

export const useBueroStand = create<Stand>(() => ({ zentral: {}, uebernommen: [] }));

const objekt = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** zählt die Lesevorgänge: Ein langsamer früherer (Netzlaufwerk) überschreibt nicht das Ergebnis eines späteren */
let lesung = 0;
let gelesen = 0;

/**
 * gemeinsame Büroangaben lesen; nicht lesbar: es bleibt der letzte Stand – sobald sich der Bereich wieder lesen lässt,
 * meldet ihn der Kern (`konfigBeobachten` unten)
 */
export async function bueroStandLaden(): Promise<void> {
  const nr = ++lesung;
  try {
    const roh = await konfigLesen('allgemein');
    if (nr < gelesen) return;
    gelesen = nr;
    const a = allgemeinAus(roh);
    const erledigt = objekt(roh).uebernahmen;
    useBueroStand.setState({ zentral: { ...a.bueroProfil, buero: a.buero }, uebernommen: Array.isArray(erledigt) ? erledigt.filter((x): x is string => typeof x === 'string') : [] });
  } catch (e) {
    log.warn('Büroangaben nicht lesbar', e);
  }
}

/** beim Start von FABRIO: alte Angaben übernehmen, dann den gemeinsamen Stand lesen */
export async function bueroEinrichten(): Promise<void> {
  await bueroProfilUebernehmen();
  await bueroStandLaden();
}

const FELDER = ['buero', 'anschrift', 'logo', 'briefbogen', 'fusszeile'] as const;

/** Angaben aus FABRIO, die noch gelten, weil sie nicht übernommen sind und gemeinsam nicht dasselbe steht */
function eigene(e: AvaEinstellungen, stand: Stand): AltesBuero {
  const alt = altesBueroAus(e);
  // die Fußzeile der LV-PDF ist eine eigene Angabe, auf dem Deckblatt galt sie nie
  if (!e.deckblatt.fusszeile.trim()) delete alt.fusszeile;
  return Object.fromEntries(FELDER.filter((k) => alt[k] && !stand.uebernommen.includes(`buero.${k}`) && alt[k] !== stand.zentral[k]).map((k) => [k, alt[k]]));
}

/** Gelten noch Angaben von FABRIO, über die auf „Allgemein“ zu entscheiden ist? */
export const bueroOffen = (e: AvaEinstellungen, stand: Stand = useBueroStand.getState()): boolean => Object.keys(eigene(e, stand)).length > 0;

export function bueroAngaben(e: AvaEinstellungen, stand: Stand = useBueroStand.getState()): BueroAngaben {
  const w = { ...stand.zentral, ...eigene(e, stand) };
  return { buero: [w.buero, w.anschrift].filter(Boolean).join('\n'), logo: w.logo ?? '', briefbogen: w.briefbogen ?? '', fusszeile: w.fusszeile ?? '' };
}

/** Büroangaben im Render – folgen Änderungen auf „Allgemein“ */
export function useBueroAngaben(e: AvaEinstellungen): BueroAngaben {
  const stand = useBueroStand();
  return useMemo(() => bueroAngaben(e, stand), [e, stand]);
}

/**
 * Umsatzsteuer: früher eine eigene Vorgabe der Rechnungsprüfung, jetzt für alle Apps auf „Allgemein“. Der Wert 19 stand
 * auch ohne eigene Wahl in der Datei und wird deshalb nicht übernommen.
 */
lokaleUebernahmeAnmelden<number>({
  id: 'ava.umsatzsteuer',
  titel: 'Umsatzsteuer in %',
  bereich: 'allgemein',
  feld: ['umsatzsteuer'],
  alt: async () => {
    const wert = objekt(objekt(await konfigLesen('ava')).pruefung).mwstProzent;
    return typeof wert === 'number' && Number.isFinite(wert) && wert !== 19 ? wert : undefined;
  },
  herkunft: 'in FABRIO',
  vermerk: 'zentral',
});

konfigBeobachten('allgemein', () => void bueroStandLaden());
konfigNeuLesen(() => void bueroStandLaden());
