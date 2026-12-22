/**
 * Neues Dokument aus Vorlage: eine Word- oder Excel-Vorlage aus dem Vorlagenordner des Büros (Einstellungen › Pfade
 * und Benennung › Vorlagen, derselbe wie in ATLAS) wird in den Projektordner kopiert, nach dem Dateinamenschema für
 * Vorlagen benannt und mit den Projektdaten gefüllt – dieselbe Füllung wie in ATLAS und in den Excel-Vorlagen von
 * QUADRIO und TERRIO (`@core/vorlagen/dokument`). Vorhandene Dateien werden nie überschrieben.
 */

import { create } from 'zustand';
import { pfadWertLesen } from '@core/einstellungen/pfade';
import type { ExportContext } from '@core/excel/context';
import { createProject, leereMeta, type Project } from '@core/model';
import { phaseQuelle, projektPlanphase } from '@core/planphase';
import { globaleWerte, type Wert } from '@core/platzhalter';
import { logger } from '@core/platform/log';
import { zeigeHinweis } from '@core/ui/Hinweis';
import { alsDokument, dokumentDateiname, dokumentVorlagen, fuelleVorlage, offenePlatzhalter, projektKontext, type DokumentVorlage } from '@core/vorlagen/dokument';
import { aktiveFassung, antragsOrdner, artVonFassung, useAntrag } from './antragStore';
import { useDateiAktionen } from './dateiAktionen';
import { oeffnePfad } from './dateisystem';
import { ablageVon, dokumentDateiAnlegen, useFormulare } from './store';
import { verbinde } from '@core/platform/pfade';
import { lokalLesen, lokalSchreiben } from '@core/platform/lokal';

const log = logger('formulare');

/** Offener Dialog „Neues Dokument aus Vorlage“; `ordner` = vorgewählter Zielordner (Kontextmenü eines Ordners) */
export const useNeuesDokument = create<{ offen: boolean; ordner: string | null; oeffnen: (ordner?: string | null) => void; schliessen: () => void }>((set) => ({
  offen: false,
  ordner: null,
  oeffnen: (ordner = null) => set({ offen: true, ordner }),
  schliessen: () => set({ offen: false, ordner: null }),
}));

/** Tiefe beim Lesen des Vorlagenordners (Unterordner nach Dateiart oder wie ein Projektordner) */
const VORLAGEN_TIEFE = 6;

/** Basisordner des Projektordners (absolut), `null` ohne zugeordneten Projektordner */
export function projektordnerBasis(): string | null {
  const s = useFormulare.getState();
  const a = ablageVon(s, s.projekt);
  return a ? verbinde(a.root, a.pfad) : null;
}

export interface VorlagenStand {
  /** eingestellter Vorlagenordner; leer = keiner */
  ordner: string;
  vorlagen: DokumentVorlage[];
  /** Vorlagenordner nicht lesbar */
  fehler?: string;
}

/** Vorlagenordner frisch lesen: Word- und Excel-Vorlagen aller Ebenen */
export async function vorlagenLesen(): Promise<VorlagenStand> {
  const ds = useFormulare.getState().ds;
  const ordner = String(await pfadWertLesen('vorlagen.atlas.vorlagenordner').catch(() => '')).trim();
  if (!ds || !ordner) return { ordner, vorlagen: [] };
  try {
    return { ordner, vorlagen: dokumentVorlagen(await ds.liste(ordner, VORLAGEN_TIEFE)) };
  } catch (e) {
    return { ordner, vorlagen: [], fehler: e instanceof Error ? e.message : String(e) };
  }
}

/** Gibt es den Ordner im Projektordner? Liefert ihn in der Schreibweise auf der Platte („“ = oberste Ebene), sonst `null` */
export async function ordnerDa(basis: string, rel: string): Promise<string | null> {
  const ds = useFormulare.getState().ds;
  const r = rel.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!r) return '';
  if (!ds) return null;
  const teile = r.split('/');
  let weg = '';
  for (const t of teile) {
    const l = await ds.liste(weg ? verbinde(basis, weg) : basis, 1).catch(() => []);
    const e = l.find((x) => x.ordner && x.pfad.toLowerCase() === t.toLowerCase());
    if (!e) return null;
    weg = weg ? `${weg}/${e.pfad}` : e.pfad;
  }
  return weg;
}

/** Dateinamen in einem Ordner des Projektordners (für den Konflikt mit einem schon vorhandenen Namen) */
export async function namenImOrdner(basis: string, ordner: string): Promise<string[]> {
  const ds = useFormulare.getState().ds;
  if (!ds) return [];
  return (await ds.liste(ordner ? verbinde(basis, ordner) : basis, 1).catch(() => [])).filter((e) => !e.ordner).map((e) => e.pfad);
}

/* ---------- Gemerkt je Rechner: Zielordner je Vorlage, „danach öffnen“ ---------- */

const SCHLUESSEL = 'formulare:neues-dokument';
interface Gemerkt {
  ziel: Record<string, string>;
  oeffnen: boolean;
}

export const gemerkt = (): Gemerkt =>
  lokalLesen(SCHLUESSEL, (x) => {
    const roh = (x && typeof x === 'object' ? x : {}) as Partial<Gemerkt>;
    const ziel = roh.ziel && typeof roh.ziel === 'object' ? Object.fromEntries(Object.entries(roh.ziel).filter(([, v]) => typeof v === 'string')) : {};
    return { ziel, oeffnen: roh.oeffnen !== false };
  });

const merken = (aendern: (g: Gemerkt) => Gemerkt) => void lokalSchreiben(SCHLUESSEL, aendern(gemerkt()));

export const oeffnenMerken = (oeffnen: boolean) => merken((g) => ({ ...g, oeffnen }));

/* ---------- Vorschläge ---------- */

const klein = (s: string) => s.toLowerCase();

/**
 * Vorgeschlagener Zielordner – der erste, den es im Projektordner gibt: der Ordner, aus dem der Befehl kam
 * (Kontextmenü), der zuletzt für diese Vorlage gewählte, der gleichnamige Ordner der Vorlage (Vorlagenordner wie ein
 * Projektordner aufgebaut), der Antragsordner der aktiven Fassung; sonst die oberste Ebene („“).
 */
export async function zielVorschlag(basis: string, o: { kontext?: string | null; zuletzt?: string; vorlagenOrdner?: string; antragsordner?: string }): Promise<string> {
  const kandidaten: [string | null | undefined, boolean][] = [
    [o.kontext, true],
    [o.zuletzt, true],
    [o.vorlagenOrdner, false],
    [o.antragsordner, false],
  ];
  for (const [k, obersteEbene] of kandidaten) {
    if (k === undefined || k === null) continue;
    // die oberste Ebene nur, wenn ausdrücklich gewählt (Kontextmenü bzw. zuletzt gewählt)
    if (!k.trim()) {
      if (obersteEbene) return '';
      continue;
    }
    const da = await ordnerDa(basis, k);
    if (da !== null) return da;
  }
  return '';
}

/** Antragsordner der aktiven Fassung (relativ zum Projektordner), z. B. „TÖB/BAUA 2“ */
export function antragsordnerJetzt(): string {
  return antragsOrdner(useAntrag.getState(), useFormulare.getState().projekt);
}

/* ---------- Projektdaten ---------- */

/** Projektdatei (.oap) des gewählten Projekts, wie gelesen; `null`, wenn es keine gibt */
function projektdatei(): Project | null {
  const { oap } = useFormulare.getState();
  return oap && oap !== 'fehlt' ? { ...oap.projekt, meta: oap.inhalt.meta } : null;
}

/** Gibt es Stammdaten aus der Projektdatei (.oap)? */
export const mitProjektdatei = () => !!projektdatei();

/**
 * Werte der globalen Variablen für den Dateinamen. {PROJEKT_KUERZEL} ist in PERMIO wie überall der Name des
 * Projektordners (FORMA), die übrigen kommen aus der Projektdatei.
 */
export function namenWerte(datum = new Date()): Record<string, Wert> {
  const { projekt, namensschemaBuero } = useFormulare.getState();
  const p = projektdatei();
  const m = p?.meta;
  return globaleWerte({
    projektcode: projekt?.ordner ?? '',
    kurzname: m?.kurzname,
    vorhaben: m?.vorhaben,
    bearbeiter: m?.bearbeiter,
    datum,
    phase: p ? phaseQuelle(projektPlanphase(p, namensschemaBuero)) : null,
  });
}

/**
 * Platzhalter im Inhalt: die Projektdaten wie in ATLAS (Projektdatei), dazu die aktive Antragsfassung ({{antrag.fassung}},
 * {{antrag.art}}). Ohne Projektdatei nur Kürzel, Titel, Datum und Antrag – leere Angaben bleiben dann als Platzhalter
 * stehen und werden nach dem Anlegen gemeldet (statt still zu verschwinden).
 */
export function inhaltKontext(datum = new Date()): ExportContext {
  const { projekt } = useFormulare.getState();
  const st = useAntrag.getState();
  const ordner = ablageVon(useFormulare.getState(), projekt)?.name ?? projekt?.ordner ?? '';
  const p = projektdatei();
  const fassung = projekt ? aktiveFassung(st, projekt) : '';
  const antrag = { 'antrag.fassung': fassung, 'antrag.art': projekt ? artVonFassung(st, projekt, fassung) : '' };
  if (p) {
    const ctx = projektKontext(p, { ordner, date: datum });
    // {{PROJEKT_KUERZEL}} wie im Dateinamen: der Name des Projektordners (FORMA); {{projekt.nummer}} bleibt der Projektcode
    if (projekt) ctx.scalars.PROJEKT_KUERZEL = projekt.ordner;
    return { ...ctx, scalars: { ...ctx.scalars, ...antrag } };
  }
  const ersatz = createProject(projekt?.titel || projekt?.ordner || 'Projekt');
  ersatz.meta = { ...leereMeta(), projektcode: projekt?.ordner ?? '', ...(projekt?.titel ? { kurzname: projekt.titel } : {}) };
  const ctx = projektKontext(ersatz, { ordner, date: datum });
  const scalars = Object.fromEntries(Object.entries({ ...ctx.scalars, ...antrag }).filter(([, v]) => v !== ''));
  return { scalars, collections: {} };
}

/* ---------- Anlegen ---------- */

export interface Anlegen {
  vorlagenordner: string;
  vorlage: DokumentVorlage;
  /** Zielordner relativ zum Projektordner („“ = oberste Ebene) */
  ordner: string;
  /** Dateiname mit Endung (frei im Zielordner) */
  datei: string;
  /** danach mit Word bzw. Excel öffnen */
  oeffnen: boolean;
}

/** Dokument anlegen, füllen, ggf. öffnen und melden; liefert den Pfad im Projektordner bzw. `null` bei einem Fehler */
export async function dokumentAusVorlage(a: Anlegen): Promise<string | null> {
  const ds = useFormulare.getState().ds;
  const basis = projektordnerBasis();
  if (!ds || !basis) return null;
  const pfad = a.ordner ? `${a.ordner}/${a.datei}` : a.datei;
  try {
    const vorlage = await ds.lies(a.vorlagenordner, a.vorlage.pfad);
    if (!vorlage) throw new Error(`„${a.vorlage.datei}“ gibt es im Vorlagenordner nicht mehr.`);
    const daten = await fuelleVorlage(a.datei, alsDokument(a.vorlage.datei, vorlage), inhaltKontext());
    await dokumentDateiAnlegen(ds, basis, pfad, daten);
    log.info(`Neues Dokument ${pfad} aus Vorlage ${a.vorlage.pfad}`);
    merken((g) => ({ ...g, ziel: { ...g.ziel, [klein(a.vorlage.pfad)]: a.ordner }, oeffnen: a.oeffnen }));
    useDateiAktionen.getState().neu();
    void useAntrag.getState().aktualisieren();
    const voll = verbinde(basis, pfad);
    const ordnerVoll = a.ordner ? verbinde(basis, a.ordner) : basis;
    let geoeffnet = false;
    if (a.oeffnen)
      geoeffnet = await oeffnePfad(voll).then(
        () => true,
        () => false,
      );
    const offen = offenePlatzhalter(daten);
    const programm = a.vorlage.art === 'word' ? 'Word' : 'Excel';
    const text = [
      `„${a.datei}“ angelegt${geoeffnet ? ` und in ${programm} geöffnet` : ''}.`,
      a.oeffnen && !geoeffnet ? `Das Dokument ließ sich nicht in ${programm} öffnen.` : '',
      offen.length ? `Nicht ersetzt: ${offen.slice(0, 4).join(', ')}${offen.length > 4 ? ` und ${offen.length - 4} weitere` : ''}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    zeigeHinweis({
      id: 'neues-dokument',
      art: offen.length || (a.oeffnen && !geoeffnet) ? 'warnung' : 'ok',
      text,
      pfad: ordnerVoll,
      aktionen: [
        ...(geoeffnet ? [] : [{ text: `In ${programm} öffnen`, aktion: () => oeffnePfad(voll), schliesst: true }]),
        { text: 'Ordner öffnen', aktion: () => oeffnePfad(ordnerVoll), schliesst: true },
      ],
    });
    return pfad;
  } catch (e) {
    const grund = e instanceof Error ? e.message : String(e);
    log.warn(`Neues Dokument ${pfad} nicht angelegt: ${grund}`);
    zeigeHinweis({ id: 'neues-dokument', art: 'fehler', text: `„${a.datei}“ nicht angelegt: ${grund}` });
    return null;
  }
}

/** Dateiname nach dem Schema der Einstellungen (Vorgabe `{PROJEKT_KUERZEL} {Name}`) */
export const dateinameFuer = (vorlage: DokumentVorlage, name: string, schema: string) => dokumentDateiname(vorlage.datei, name, schema, namenWerte());
