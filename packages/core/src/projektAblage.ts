/**
 * Abweichende Ablage der Anträge eines Projekts – Abschnitt „ablage“ der Projektdatei (.oap). PERMIO pflegt ihn
 * (Antragsdaten → „Export für …“); jede App, die etwas zu den Anträgen legt, liest ihn über diese Datei – z. B. ATLAS
 * den Antragsordner für die Katasterpläne. Fehlt der Abschnitt oder ein Wert, gilt die Einstellung des Büros
 * („Pfade und Benennung“).
 *
 * Eigener Abschnitt statt eines Felds in „formulare“: Ältere Fassungen von PERMIO bauen „formulare“ beim Speichern neu auf
 * und ließen das Feld weg; unbekannte Abschnitte lassen alle Apps stehen (`erweiterungen`).
 */

/** Name des Abschnitts in `projekt.json` */
export const ABLAGE_ABSCHNITT = 'ablage';

export interface ProjektAblage {
  /** Ordner der Anträge, relativ zum Projektordner */
  antragsordner?: string;
  /** Vorlage für den Dateinamen exportierter Antragsdokumente (ohne Endung) */
  namensvorlage?: string;
  /** Ziel des Exports: Ordner der aktiven Antragsfassung oder ein fester Ordner */
  ziel?: 'aktiv' | 'pfad';
  /** fester Zielordner, relativ zum Projektordner (Platzhalter erlaubt) */
  zielpfad?: string;
}

const TEXTE = ['antragsordner', 'namensvorlage', 'zielpfad'] as const;
const istObjekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** gelesene Angaben prüfen: nur nicht leere Texte, `ziel` nur „aktiv“ oder „pfad“; Unbrauchbares entfällt */
export function projektAblageAus(roh: unknown): ProjektAblage {
  const o = istObjekt(roh) ? roh : {};
  const out: ProjektAblage = {};
  for (const k of TEXTE) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) out[k] = v;
  }
  if (o.ziel === 'aktiv' || o.ziel === 'pfad') out.ziel = o.ziel;
  return out;
}

/** Abweichungen aus einem gelesenen Projekt (`erweiterungen`) oder dem rohen `projekt.json`; `null` = keine */
export function projektAblageVon(projekt: { erweiterungen?: unknown } | Record<string, unknown> | null | undefined): ProjektAblage | null {
  const p: Record<string, unknown> = istObjekt(projekt) ? projekt : {};
  const a = projektAblageAus(p[ABLAGE_ABSCHNITT] ?? (istObjekt(p.erweiterungen) ? p.erweiterungen[ABLAGE_ABSCHNITT] : undefined));
  return Object.keys(a).length ? a : null;
}

/**
 * Abschnitt in den Rohdaten von `projekt.json` setzen (für `projektdateiSchreiben`); ohne Angaben entfällt er. Felder, die
 * diese Fassung nicht kennt, bleiben.
 */
export function mitProjektAblage(roh: Record<string, unknown>, ablage: ProjektAblage | null): Record<string, unknown> {
  const { [ABLAGE_ABSCHNITT]: alt, ...rest } = roh;
  const fremd = Object.fromEntries(Object.entries(istObjekt(alt) ? alt : {}).filter(([k]) => k !== 'ziel' && !(TEXTE as readonly string[]).includes(k)));
  const neu = { ...fremd, ...projektAblageAus(ablage) };
  return Object.keys(neu).length ? { ...rest, [ABLAGE_ABSCHNITT]: neu } : rest;
}
