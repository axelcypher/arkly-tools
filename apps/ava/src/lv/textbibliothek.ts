/**
 * Eigene Datenbank der Vorlagetexte (statt externer Textquellen): Positionen mit Kurz- und Langtext, Einheit
 * und Kostengruppe sowie Vorbemerkungen und Hinweise (Überschrift und Text), gruppiert nach Gewerk. Sie liegt für das ganze Büro im gemeinsamen Konfigurationsordner
 * (Bereich „ava-texte“) und lässt sich aus jedem LV füllen.
 */

import { konfigAendern, konfigLesen } from '@core/platform/konfig';
import type { Formattext } from '../format/rtf';
import { alsText } from '../format/rtf';
import type { Hinweis, Lv, Position } from './modell';
import { durchlaufen, neueId } from './modell';
import { schreibend } from '../schreiben';

/** Art der Vorlage; fehlt sie (ältere Einträge), ist es eine Position */
export type VorlagenArt = 'position' | 'vorbemerkung' | 'hinweis';

export const VORLAGEN_ART_NAME: Record<VorlagenArt, string> = { position: 'Position', vorbemerkung: 'Vorbemerkung', hinweis: 'Hinweis' };

export const VORLAGEN_ART_MEHRZAHL: Record<VorlagenArt, string> = { position: 'Positionen', vorbemerkung: 'Vorbemerkungen', hinweis: 'Hinweise' };

export const vorlagenArt = (v: Pick<Vorlagetext, 'art'>): VorlagenArt => v.art ?? 'position';

export interface Vorlagetext {
  id: string;
  /** fehlt bei Positionen (so bleiben ältere Einträge gültig) */
  art?: Exclude<VorlagenArt, 'position'>;
  /** Gruppe, z. B. „Fliesenarbeiten“ */
  gruppe: string;
  kurztext: string;
  langtext: Formattext;
  einheit?: string;
  kostengruppe?: string;
  /** Richtpreis (Einheitspreis netto) als Vorgabe für den Kostenansatz */
  richtpreis?: number;
  geaendert: string;
}

const BEREICH = 'ava-texte';

/**
 * Einträge der gemeinsamen Datei: fehlerhafte Pflichtfelder absichern, Unlesbares getrennt halten. Eine fehlende Kennung
 * folgt aus der Lage in der Datei, damit Lesen und Ändern denselben Eintrag meinen.
 */
function aufteilen(roh: unknown): { vorlagen: Vorlagetext[]; unlesbar: unknown[] } {
  const vorlagen: Vorlagetext[] = [];
  const unlesbar: unknown[] = [];
  (Array.isArray(roh) ? (roh as unknown[]) : []).forEach((x, i) => {
    const v = x as Partial<Vorlagetext> | null;
    if (!v || typeof v !== 'object' || typeof v.kurztext !== 'string') {
      unlesbar.push(x);
      return;
    }
    vorlagen.push({
      ...v,
      id: typeof v.id === 'string' && v.id ? v.id : `t-ohne-${i}`,
      art: v.art === 'vorbemerkung' || v.art === 'hinweis' ? v.art : undefined,
      gruppe: typeof v.gruppe === 'string' ? v.gruppe : '',
      langtext: Array.isArray(v.langtext) ? v.langtext : [],
      geaendert: typeof v.geaendert === 'string' ? v.geaendert : '',
    } as Vorlagetext);
  });
  return { vorlagen, unlesbar };
}

export async function vorlagenLaden(): Promise<Vorlagetext[]> {
  return aufteilen(await konfigLesen(BEREICH)).vorlagen;
}

export async function vorlagenAendern(f: (v: Vorlagetext[]) => Vorlagetext[]): Promise<Vorlagetext[]> {
  let neu: Vorlagetext[] = [];
  await schreibend(
    konfigAendern(BEREICH, (roh) => {
      // unbekannter Aufbau (z. B. einer neueren Version): nicht mit einer leeren Liste überschreiben
      if (roh !== null && roh !== undefined && !Array.isArray(roh)) throw new Error('Die Vorlagetexte haben einen unbekannten Aufbau (neuere Version?) und bleiben unverändert.');
      const { vorlagen, unlesbar } = aufteilen(roh);
      neu = f(vorlagen);
      return [...neu, ...unlesbar];
    }),
  );
  return neu;
}

export function vorlageAusPosition(p: Position, gruppe: string): Vorlagetext {
  const ep = p.preise['0']?.ep;
  return {
    id: neueId('t'),
    gruppe,
    kurztext: p.kurztext,
    langtext: p.langtext,
    ...(p.einheit ? { einheit: p.einheit } : {}),
    ...(p.kostengruppe ? { kostengruppe: p.kostengruppe } : {}),
    ...(ep != null ? { richtpreis: ep } : {}),
    geaendert: new Date().toISOString(),
  };
}

/** Vorbemerkung bzw. Hinweis als Vorlage (Überschrift und Text) */
export function vorlageAusHinweis(h: Hinweis, gruppe: string): Vorlagetext {
  return { id: neueId('t'), art: h.vorbemerkung ? 'vorbemerkung' : 'hinweis', gruppe, kurztext: h.kurztext, langtext: h.langtext, geaendert: new Date().toISOString() };
}

const schluessel = (art: VorlagenArt, kurztext: string, langtext: Formattext) => `${art}\u0000${kurztext}\u0000${alsText(langtext)}`;

/** alle Positionen, Vorbemerkungen und Hinweise eines LV als Vorlagen (gleiche Texte derselben Art nicht doppelt) */
export function vorlagenAusLv(lv: Lv, gruppe: string, vorhanden: Vorlagetext[]): Vorlagetext[] {
  const schon = new Set(vorhanden.map((v) => schluessel(vorlagenArt(v), v.kurztext, v.langtext)));
  const neu: Vorlagetext[] = [];
  for (const { el } of durchlaufen(lv.elemente)) {
    if (el.art === 'abschnitt') continue;
    const v = el.art === 'position' ? vorlageAusPosition(el, gruppe) : vorlageAusHinweis(el, gruppe);
    const k = schluessel(vorlagenArt(v), v.kurztext, v.langtext);
    // Hinweise ohne Text (nur die vorgegebene Überschrift) sind keine Vorlage wert
    if (schon.has(k) || !v.kurztext.trim() || (el.art === 'hinweis' && !alsText(el.langtext).trim())) continue;
    schon.add(k);
    neu.push(v);
  }
  return neu;
}

/** Vorschlag für die Gruppe neuer Vorlagen: die Bezeichnung des LV ohne Gewerknummer („G08 Rohbau“ → „Rohbau“) */
export const gruppeVorschlag = (lv: Lv) => lv.kopf.bezeichnung.replace(/^G\s*\d+\s*/i, '').trim() || 'Allgemein';

/** Gruppe umbenennen (alle Vorlagen der Gruppe; eine schon vorhandene Gruppe gleichen Namens wird so zusammengeführt) */
export function gruppeUmbenennen(liste: Vorlagetext[], alt: string, neu: string): Vorlagetext[] {
  const name = neu.trim();
  if (!name || name === alt) return liste;
  const jetzt = new Date().toISOString();
  return liste.map((v) => (v.gruppe === alt ? { ...v, gruppe: name, geaendert: jetzt } : v));
}

/** Vorlagen in eine andere (auch neue) Gruppe verschieben */
export function vorlagenVerschieben(liste: Vorlagetext[], ids: readonly string[], gruppe: string): Vorlagetext[] {
  const name = gruppe.trim();
  if (!name) return liste;
  const jetzt = new Date().toISOString();
  return liste.map((v) => (ids.includes(v.id) && v.gruppe !== name ? { ...v, gruppe: name, geaendert: jetzt } : v));
}

/** Vorlagen entfernen */
export const vorlagenEntfernen = (liste: Vorlagetext[], ids: readonly string[]): Vorlagetext[] => liste.filter((v) => !ids.includes(v.id));

/** Felder einer Vorlage ändern (Art „position“ heißt: ohne `art`; Hinweise haben keine Einheit, Kostengruppe, Richtpreis) */
export function vorlageAendern(liste: Vorlagetext[], id: string, patch: Partial<Omit<Vorlagetext, 'id' | 'geaendert' | 'art'>> & { art?: VorlagenArt }): Vorlagetext[] {
  return liste.map((v) => {
    if (v.id !== id) return v;
    const { art, ...rest } = patch;
    const neu: Vorlagetext = { ...v, ...rest, geaendert: new Date().toISOString() };
    if (art !== undefined) {
      if (art === 'position') delete neu.art;
      else neu.art = art;
    }
    if (neu.art) {
      delete neu.einheit;
      delete neu.kostengruppe;
      delete neu.richtpreis;
    }
    // leere Angaben nicht speichern (wie bei vorlageAusPosition)
    if (!neu.einheit?.trim()) delete neu.einheit;
    if (!neu.kostengruppe?.trim()) delete neu.kostengruppe;
    if (neu.richtpreis == null || !Number.isFinite(neu.richtpreis)) delete neu.richtpreis;
    neu.gruppe = neu.gruppe.trim() || v.gruppe;
    return neu;
  });
}

/** neue, leere Vorlage */
export function neueVorlage(art: VorlagenArt, gruppe: string): Vorlagetext {
  return { id: neueId('t'), ...(art !== 'position' ? { art } : {}), gruppe, kurztext: '', langtext: [], geaendert: new Date().toISOString() };
}

/** Kopie einer Vorlage direkt hinter dem Original („(Kopie)“ am Kurztext); gibt Liste und Kopie zurück */
export function vorlageDuplizieren(liste: Vorlagetext[], id: string): { liste: Vorlagetext[]; kopie: Vorlagetext | null } {
  const i = liste.findIndex((v) => v.id === id);
  if (i < 0) return { liste, kopie: null };
  const kopie: Vorlagetext = { ...structuredClone(liste[i]), id: neueId('t'), kurztext: `${liste[i].kurztext} (Kopie)`.trim(), geaendert: new Date().toISOString() };
  return { liste: [...liste.slice(0, i + 1), kopie, ...liste.slice(i + 1)], kopie };
}

/** Gruppen mit Anzahl der Vorlagen, alphabetisch; `zusaetzlich`: angelegte, noch leere Gruppen */
export function vorlagenGruppen(liste: Vorlagetext[], zusaetzlich: readonly string[] = []): { name: string; anzahl: number }[] {
  const n = new Map<string, number>();
  for (const g of zusaetzlich) if (g.trim()) n.set(g, 0);
  for (const v of liste) n.set(v.gruppe, (n.get(v.gruppe) ?? 0) + 1);
  return [...n].map(([name, anzahl]) => ({ name, anzahl })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Reihenfolge der Liste: nach Gruppe, dann Kurztext */
export const vorlagenSortiert = (liste: Vorlagetext[]): Vorlagetext[] =>
  [...liste].sort((a, b) => a.gruppe.localeCompare(b.gruppe, 'de') || a.kurztext.localeCompare(b.kurztext, 'de', { numeric: true }));

/** schon vorhandene Vorlage derselben Art mit gleichem Kurztext (Groß-/Kleinschreibung egal) – zum Ersetzen beim Speichern */
export function gleicheVorlage(liste: Vorlagetext[], v: Pick<Vorlagetext, 'art' | 'kurztext'>): Vorlagetext | undefined {
  const k = v.kurztext.trim().toLowerCase();
  return liste.find((x) => vorlagenArt(x) === vorlagenArt(v) && x.kurztext.trim().toLowerCase() === k);
}

/** gespeicherte Vorlage durch eine neue Fassung ersetzen (Kennung bleibt) */
export const vorlageErsetzen = (liste: Vorlagetext[], id: string, neu: Vorlagetext): Vorlagetext[] => liste.map((v) => (v.id === id ? { ...neu, id } : v));

/** Gruppe beim Speichern vorschlagen: die zum LV passende vorhandene, sonst die zuletzt benutzte, sonst neu nach dem LV */
export function gruppeVorwahl(gruppen: readonly string[], vorschlag: string, zuletzt: string | null): { gruppe: string; neu: boolean } {
  const passend = gruppen.find((g) => g.toLowerCase() === vorschlag.toLowerCase());
  if (passend) return { gruppe: passend, neu: false };
  if (zuletzt && gruppen.includes(zuletzt)) return { gruppe: zuletzt, neu: false };
  return { gruppe: vorschlag, neu: true };
}

const ZULETZT = 'ava:vorlagen:gruppe';
export function zuletztGruppe(): string | null {
  try {
    return localStorage.getItem(ZULETZT);
  } catch {
    return null;
  }
}
export function zuletztGruppeMerken(g: string) {
  try {
    localStorage.setItem(ZULETZT, g);
  } catch {
    /* ohne Speicher: kein Vorschlag beim nächsten Mal */
  }
}

/** Suche in Kurztext, Langtext, Gruppe und Kostengruppe (alle Wörter müssen vorkommen); `gruppe` auch „“ (ohne Gruppe) */
export function vorlagenSuchen(liste: Vorlagetext[], suche: string, gruppe?: string, arten?: readonly VorlagenArt[]): Vorlagetext[] {
  const woerter = suche.toLowerCase().split(/\s+/).filter(Boolean);
  return liste.filter((v) => {
    if (gruppe !== undefined && v.gruppe !== gruppe) return false;
    if (arten && !arten.includes(vorlagenArt(v))) return false;
    if (!woerter.length) return true;
    const t = `${v.gruppe} ${v.kurztext} ${alsText(v.langtext)} ${v.kostengruppe ?? ''} ${v.einheit ?? ''}`.toLowerCase();
    return woerter.every((w) => t.includes(w));
  });
}
