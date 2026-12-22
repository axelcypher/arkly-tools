/**
 * Zustand der App Baurecht: geöffnetes Projekt (Projektdatei), aktiver Antrag, Antragsmerkmale (gemeinsam mit
 * Formulare), die Prüfung des Antrags (Fakten von Hand, Festlegungen, Protokolle), Regelpaket und Rechtsstand.
 *
 * Festlegungen und Angaben von Hand gelten sofort (kein Entwurf); Festlegungen tragen den Zeitpunkt (`bestaetigt`).
 */

import { create } from 'zustand';
import type { Paket } from '@core/baurecht/paket';
import type { BaurechtPruefung } from '@core/baurecht/projekt';
import { angabeVonHand, hinweisBestaetigen } from '@core/baurecht/angaben';
import { geoZusammenfuehren } from '@core/baurecht/geodienste';
import { ortVon } from '@core/baurecht/ort';
import { isTauri } from '@core/platform/files';
import { aktiverAntrag, baurechtAusRoh, leerePruefung, merkmaleAusRoh } from '@core/baurecht/projekt';
import type { Ampel, FaktWert, Festlegung, ParagrafErgebnis } from '@core/baurecht/typen';
import type { Project } from '@core/model';
import { gleich } from '@core/zusammenfuehren';
import { heuteIso } from '@core/datum';
import type { TextStand } from '@core/baurecht/auswertung';
import { mitgeliefert } from './regelpaket';
import { VORGABE_MERKMALE } from '@core/bedingung';
import { benutzer } from './benutzer';

/** Kennung der Bestätigung des Planungsrechts für den Ort – zählt wie eine gesicherte Angabe */
export const PLANUNGSRECHT = 'merkmal:Planungsrecht';

export type Projektquelle =
  /** Projektdatei im Projektordner (Desktop): wird gezielt ersetzt */
  | { art: 'ordner'; root: string; pfad: string; datei: string }
  /** noch ohne Ort: Datei aus dem Dateidialog (Web, Speichern lädt sie herunter) bzw. neues Projekt */
  | { art: 'datei'; name: string; bytes: Uint8Array };

export const heute = () => heuteIso();

/** ungespeicherte Arbeit samt dem Stand der Datei, von dem sie ausgeht (für das Zusammenführen beim Speichern) */
export interface Zwischenstand extends Pick<Zustand, 'antrag' | 'merkmale' | 'merkmaleDatei' | 'pruefung' | 'pruefungDatei'> {
  quelle: Projektquelle;
  project: Project;
  roh: Record<string, unknown>;
  zeit: number;
}

export interface Zustand {
  quelle: Projektquelle | null;
  project: Project | null;
  /** projekt.json wie zuletzt gelesen bzw. gespeichert */
  roh: Record<string, unknown> | null;
  antrag: string;
  antraege: string[];
  merkmale: Record<string, string>;
  merkmaleDatei: Record<string, string>;
  pruefung: BaurechtPruefung;
  pruefungDatei: BaurechtPruefung;
  paket: Paket;
  paketMeldung: string;
  texte: Record<string, TextStand>;
  /** Normen, deren Text gerade geholt wird */
  laedt: string[];
  /** letzte Prüfung des Rechtsstands */
  rechtsstandGeprueft: string | null;
  auswahl: string | null;
  /** Dialog „Zusammenhänge“: geschlossen (null), offen ohne Wahl ('') bzw. mit dem gewählten Zusammenhang (`modul/kennung`) */
  zusammenhang: string | null;
  /** Fakt, zu dem die Angaben-Leiste springen soll */
  fokus: string | null;
  /** Antragsmerkmale auf- bzw. zugeklappt (null: Vorgabe – offen, solange eines fehlt); im Store, damit der Zustand eine Suche übersteht */
  merkmaleAuf: boolean | null;
  /** Vorfragen, deren Einzelfragen aufgeklappt sind („unklar“ bzw. „Einzelfragen zeigen“) – nur für die Sitzung, je Projekt neu */
  vorfragenAuf: Record<string, boolean>;
  /** Vorfragen, bei denen „unklar“ gewählt ist (eine Antwort, getrennt vom bloßen Aufklappen) – nur für die Sitzung */
  vorfragenUnklar: Record<string, boolean>;
  /** Vorfragen, deren nächste Einzelansage entfällt – „Keine davon“ sagt selbst einmal für alle an (je Kennung einmal verbraucht) */
  vorfragenStill: string[];
  /** Werte, die sich aus anderen ergeben und die überstimmt werden sollen (die Frage steht dann da, Antwort über den Bestätigungsdialog) */
  ueberstimmen: Record<string, boolean>;
  /** Rückmeldung nach dem Speichern (Hinweis bzw. Live-Region im offenen Prüfprotokoll): Zeitpunkt und Text */
  gespeichertMeldung: { am: number; text: string } | null;
  /** Zeitpunkt des Zwischenstands, der beim Start wiederhergestellt wurde – bis zum Speichern, Verwerfen oder Öffnen */
  wiederhergestellt: number | null;
  /** geholte Gesetzestexte, die sich nicht ablegen ließen (gelten nur in dieser Sitzung), mit dem ersten Grund */
  ablageFehler: { anzahl: number; grund: string } | null;

  projektSetzen: (q: Projektquelle, project: Project, roh: Record<string, unknown>) => void;
  /**
   * nach dem Speichern: Stand der Datei übernehmen. `seit` ist der Stand bei Beginn des Speicherns – was sich seitdem in
   * der App geändert hat (z. B. Ergebnisse von „Lage abfragen“), wird auf den neuen Stand gesetzt, nicht verworfen. Gehört
   * `seit` zu einem anderen Antrag (inzwischen gewechselt), zählt, was am jetzigen gegenüber der Datei geändert ist.
   * `project`: das Projekt, frisch aus der gespeicherten Datei gelesen (Projektordner)
   */
  gespeichert: (roh: Record<string, unknown>, quelle?: Projektquelle, seit?: { antrag?: string; pruefung: BaurechtPruefung; merkmale: Record<string, string> }, project?: Project) => void;
  schliessen: () => void;
  /** ungespeicherte Arbeit aus dem Zwischenstand übernehmen */
  wiederherstellen: (z: Zwischenstand) => void;
  antragWaehlen: (antrag: string) => void;
  merkmalSetzen: (name: string, wert: string) => void;
  /** Planungsrecht gilt unverändert auch am jetzigen Ort (nach einem Adresswechsel) */
  planungsrechtBestaetigen: () => void;
  /**
   * Angabe von Hand; `bestaetigt` (Schutzgebiete und Angaben aus Geodiensten, im Dialog) vermerkt sie wie eine
   * Bestätigung mit Namen und Datum. Widerspricht sie einem Treffer eines Dienstes, bleibt das als Widerspruch.
   * `lage`: Kennung der Lage, an die die Angabe gebunden wird; `null` = sie müsste gebunden werden, es gibt aber keine Koordinaten
   */
  faktSetzen: (id: string, wert: FaktWert['wert'] | undefined, von: string, bestaetigt?: boolean, lage?: string | null) => void;
  /** Bestätigung (bzw. bestätigte Angabe von Hand) zurücknehmen – es gilt wieder der Hinweis bzw. nichts */
  bestaetigungZuruecknehmen: (id: string) => void;
  /** Hinweis als gesichert übernehmen – mit Namen und Datum; bei Geodaten an die Lage gebunden */
  faktBestaetigen: (id: string, wert: FaktWert, von: string, lage?: string | null) => void;
  geoFakten: (fakten: Record<string, FaktWert>) => void;
  einreichungSetzen: (datum: string) => void;
  festlegen: (p: ParagrafErgebnis, ampel: Ampel, von: string, summen: Record<string, string>, werte: Record<string, string | number | boolean | null>, sicherheit?: Festlegung['sicherheit']) => void;
  festlegungAufheben: (id: string) => void;
  /** Festlegungen ohne Ortsangabe (ältere Datei) dem jetzigen Ort zuordnen – sie gelten danach sofort */
  festlegungenOrtUebernehmen: (ids: string[]) => void;
  /** „Rückgängig“ nach dem Aufheben: die vorige Festlegung unverändert zurück */
  festlegungWiederherstellen: (id: string, f: Festlegung) => void;
  /**
   * gespeicherte Modulwerte (nur wegen einer Bestätigung in der Datei), die kein aktives Modul mehr ableitet (anderer
   * Gemeindeschlüssel, Bezug weg), entfernen – sie gelten nicht mehr und kämen sonst unsichtbar wieder in die Datei.
   * `abgeleitet`: die Angaben der aktuellen Auswertung
   */
  veralteteModulwerteEntfernen: (abgeleitet: Record<string, FaktWert>) => void;
  /** die ungespeicherte Bestätigung des Planungsrechts für den Ort zurücknehmen (Stand der Datei) */
  planungsrechtZuruecknehmen: () => void;
  protokollAnhaengen: (p: BaurechtPruefung['protokolle'][number]) => void;
  paketSetzen: (paket: Paket, meldung: string) => void;
  /** einen Text setzen (nur noch für Tests – texteLaden bündelt über texteSetzen) */
  textSetzen: (key: string, stand: TextStand) => void;
  /** mehrere Texte und den Ladestand in einem Update (texteLaden bündelt die eintreffenden Texte) */
  texteSetzen: (neu: Record<string, TextStand>, laedt: string[]) => void;
  laedtSetzen: (keys: string[]) => void;
  rechtsstandGeprueftSetzen: (iso: string) => void;
  waehlen: (id: string | null) => void;
  zusammenhangZeigen: (id: string | null) => void;
  fokusSetzen: (id: string | null) => void;
  /** kurze Ansage für Screenreader (nach Knöpfen, die verschwinden) */
  ansage: string;
  ansagen: (text: string) => void;
}

const kopie = <T>(x: T): T => structuredClone(x);

/** Auswahl, Sprungziele und Aufgeklapptes gehören zu einem Projekt und Antrag – beim Wechsel neu */
const ANSICHT_LEER = { auswahl: null, zusammenhang: null, fokus: null, merkmaleAuf: null, vorfragenAuf: {}, vorfragenUnklar: {}, vorfragenStill: [], ueberstimmen: {}, wiederhergestellt: null } satisfies Partial<Zustand>;

function antraegeAus(roh: Record<string, unknown>): string[] {
  const f = (roh.formulare ?? (roh.erweiterungen as Record<string, unknown> | undefined)?.formulare) as { antraege?: Record<string, unknown> } | undefined;
  return Object.keys(f?.antraege ?? {}).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
}

const mitAntrag = (antraege: string[], antrag: string) => (antraege.includes(antrag) ? antraege : [...antraege, antrag]);

export const useBaurecht = create<Zustand>((set, get) => ({
  quelle: null,
  project: null,
  roh: null,
  antrag: 'Projekt',
  antraege: [],
  merkmale: {},
  merkmaleDatei: {},
  pruefung: leerePruefung(),
  pruefungDatei: leerePruefung(),
  paket: mitgeliefert,
  paketMeldung: '',
  texte: {},
  laedt: [],
  rechtsstandGeprueft: null,
  auswahl: null,
  zusammenhang: null,
  fokus: null,
  merkmaleAuf: null,
  vorfragenAuf: {},
  vorfragenUnklar: {},
  vorfragenStill: [],
  ueberstimmen: {},
  gespeichertMeldung: null,
  wiederhergestellt: null,
  ablageFehler: null,
  ansage: '',
  // derselbe Text noch einmal: unsichtbar verändert, damit der Screenreader ihn erneut vorliest
  ansagen: (text) => set((s) => ({ ansage: s.ansage === text ? `${text}\u200b` : text })),

  projektSetzen: (quelle, project, roh) => {
    const antrag = aktiverAntrag(roh);
    const antraege = antraegeAus(roh);
    const merkmale = merkmaleAusRoh(roh, antrag);
    const pruefung = baurechtAusRoh(roh).pruefungen[antrag] ?? leerePruefung();
    set({ quelle, project, roh, antrag, antraege: mitAntrag(antraege, antrag), merkmale, merkmaleDatei: { ...merkmale }, pruefung: kopie(pruefung), pruefungDatei: kopie(pruefung), ...ANSICHT_LEER });
  },
  gespeichert: (roh, quelle, beginn, project) => {
    const s = get();
    const seit = beginn?.antrag !== undefined && beginn.antrag !== s.antrag ? { pruefung: s.pruefungDatei, merkmale: s.merkmaleDatei } : beginn;
    const merkmaleDatei = merkmaleAusRoh(roh, s.antrag);
    const pruefungDatei = baurechtAusRoh(roh).pruefungen[s.antrag] ?? leerePruefung();
    const merkmale = { ...merkmaleDatei };
    const pruefung = kopie(pruefungDatei);
    if (seit) {
      for (const k of new Set([...Object.keys(s.merkmale), ...Object.keys(seit.merkmale)]))
        if (!gleich(s.merkmale[k], seit.merkmale[k])) {
          if (s.merkmale[k]) merkmale[k] = s.merkmale[k];
          else delete merkmale[k];
        }
      for (const art of ['fakten', 'festlegungen'] as const) {
        const jetzt = s.pruefung[art] as Record<string, unknown>;
        const vorher = seit.pruefung[art] as Record<string, unknown>;
        const ziel = pruefung[art] as Record<string, unknown>;
        for (const k of new Set([...Object.keys(jetzt), ...Object.keys(vorher)]))
          if (!gleich(jetzt[k], vorher[k])) {
            if (jetzt[k] === undefined) delete ziel[k];
            else ziel[k] = kopie(jetzt[k]);
          }
      }
      if (s.pruefung.einreichung !== seit.pruefung.einreichung) {
        if (s.pruefung.einreichung) pruefung.einreichung = s.pruefung.einreichung;
        else delete pruefung.einreichung;
      }
      // wie die Einreichung: ein während des Speicherns bestätigter Ort des Planungsrechts bleibt erhalten
      if (!gleich(s.pruefung.planungsrechtOrt, seit.pruefung.planungsrechtOrt)) {
        if (s.pruefung.planungsrechtOrt) pruefung.planungsrechtOrt = kopie(s.pruefung.planungsrechtOrt);
        else delete pruefung.planungsrechtOrt;
      }
      for (const pr of s.pruefung.protokolle) if (!seit.pruefung.protokolle.some((x) => x.am === pr.am) && !pruefung.protokolle.some((x) => x.am === pr.am)) pruefung.protokolle.push(pr);
    }
    // das Projekt neu aus der Datei, wenn sie frisch gelesen wurde – sonst blieben Änderungen anderer Apps (Adresse,
    // Koordinaten) für die Ortsbindung unsichtbar
    set({ roh, quelle: quelle ?? s.quelle, merkmale, merkmaleDatei, pruefung, pruefungDatei: kopie(pruefungDatei), wiederhergestellt: null, ...(project ? { project } : {}) });
  },
  schliessen: () => set({ quelle: null, project: null, roh: null, antrag: 'Projekt', antraege: [], merkmale: {}, merkmaleDatei: {}, pruefung: leerePruefung(), pruefungDatei: leerePruefung(), ...ANSICHT_LEER }),
  wiederherstellen: ({ zeit, ...z }) => set({ ...z, antraege: mitAntrag(antraegeAus(z.roh), z.antrag), ...ANSICHT_LEER, wiederhergestellt: zeit }),
  antragWaehlen: (antrag) => {
    const roh = get().roh;
    if (!roh) return;
    const merkmale = merkmaleAusRoh(roh, antrag);
    const pruefung = baurechtAusRoh(roh).pruefungen[antrag] ?? leerePruefung();
    set({ antrag, merkmale, merkmaleDatei: { ...merkmale }, pruefung: kopie(pruefung), pruefungDatei: kopie(pruefung), ...ANSICHT_LEER });
  },
  merkmalSetzen: (name, wert) => {
    const m = { ...get().merkmale };
    if (wert) m[name] = wert;
    else delete m[name];
    // das Planungsrecht hängt am Ort: merken, für welchen es gesetzt wurde (nach einem Adresswechsel ein Hinweis)
    if (name === 'Planungsrecht') {
      const p = kopie(get().pruefung);
      const o = ortVon(get().project);
      if (wert && o) p.planungsrechtOrt = { ...o, wert, von: benutzer(), am: heute() };
      else delete p.planungsrechtOrt;
      set({ merkmale: m, pruefung: p });
      return;
    }
    set({ merkmale: m });
  },
  planungsrechtBestaetigen: () => {
    const o = ortVon(get().project);
    const wert = get().merkmale['Planungsrecht'];
    // nur Werte der Liste lassen sich für den Ort bestätigen (ein fremder Wert zählt nicht)
    if (!o || !wert || !VORGABE_MERKMALE.find((m) => m.name === 'Planungsrecht')?.werte.includes(wert)) return;
    const p = kopie(get().pruefung);
    p.planungsrechtOrt = { ...o, wert, von: benutzer(), am: heute() };
    set({ pruefung: p });
  },
  faktSetzen: (id, wert, von, bestaetigt, lage) => {
    const p = kopie(get().pruefung);
    // dieselbe Rechnung wie die Vorschau im Dialog (angabeVonHand): Bestätigung, Lagebezug, Widerspruch aus dem Dienst
    if (wert === undefined) delete p.fakten[id];
    else p.fakten[id] = angabeVonHand(p.fakten[id], id, wert, { von, bestaetigt, lage, heute: heute(), desktop: isTauri() });
    set({ pruefung: p });
  },
  faktBestaetigen: (id, wert, von, lage) => {
    const p = kopie(get().pruefung);
    p.fakten[id] = JSON.parse(JSON.stringify(hinweisBestaetigen(wert, { von, lage, heute: heute() }))) as FaktWert;
    set({ pruefung: p });
  },
  bestaetigungZuruecknehmen: (id) => {
    const p = kopie(get().pruefung);
    const f = p.fakten[id];
    if (!f) return;
    // Angaben von Hand und Werte aus der Projektdatei fallen weg; Ergebnisse eines Dienstes bleiben – als Hinweis
    if (f.herkunft === 'geodienst') {
      const { bestaetigt: _b, ...ohne } = f;
      p.fakten[id] = ohne;
    } else delete p.fakten[id];
    set({ pruefung: p });
  },
  geoFakten: (fakten) => {
    const p = kopie(get().pruefung);
    p.fakten = geoZusammenfuehren(p.fakten, fakten);
    set({ pruefung: p });
  },
  einreichungSetzen: (datum) => {
    const p = kopie(get().pruefung);
    if (datum) p.einreichung = datum;
    else delete p.einreichung;
    set({ pruefung: p });
  },
  festlegen: (e, ampel, von, summen, werte, sicherheit) => {
    const p = kopie(get().pruefung);
    // eine Festlegung gilt für den Ort, an dem sie getroffen wird (ändert er sich, ist sie überholt)
    const ort = ortVon(get().project);
    // gilt sofort – der Zeitpunkt steht in `bestaetigt` (früher erst beim Speichern, „Entwurf“ bis dahin)
    const f: Festlegung = { bestaetigt: new Date().toISOString(), ampel, von, am: heute(), automatisch: e.automatisch, fakten: werte, stand: summen, ...(sicherheit && Object.keys(sicherheit).length ? { sicherheit } : {}), ...(ort ? { ort } : {}) };
    p.festlegungen[e.id] = f;
    set({ pruefung: p });
  },
  festlegungenOrtUebernehmen: (ids) => {
    const ort = ortVon(get().project);
    if (!ort) return;
    const p = kopie(get().pruefung);
    for (const id of ids) {
      const f = p.festlegungen[id];
      if (!f || f.ort) continue;
      // eine bewusste Handlung: gilt ab jetzt für diesen Ort – der alte Zeitpunkt wird absichtlich ersetzt
      p.festlegungen[id] = { ...f, ort, bestaetigt: new Date().toISOString() };
    }
    set({ pruefung: p });
  },
  festlegungAufheben: (id) => {
    const p = kopie(get().pruefung);
    delete p.festlegungen[id];
    set({ pruefung: p });
  },
  festlegungWiederherstellen: (id, f) => {
    const p = kopie(get().pruefung);
    p.festlegungen[id] = kopie(f);
    set({ pruefung: p });
  },
  veralteteModulwerteEntfernen: (abgeleitet) => {
    const weg = Object.entries(get().pruefung.fakten).filter(([id, f]) => f.herkunft === 'modul' && abgeleitet[id]?.herkunft !== 'modul');
    if (!weg.length) return;
    const p = kopie(get().pruefung);
    for (const [id] of weg) delete p.fakten[id];
    set({ pruefung: p });
  },
  planungsrechtZuruecknehmen: () => {
    const s = get();
    const p = kopie(s.pruefung);
    if (s.pruefungDatei.planungsrechtOrt) p.planungsrechtOrt = kopie(s.pruefungDatei.planungsrechtOrt);
    else delete p.planungsrechtOrt;
    set({ pruefung: p });
  },
  protokollAnhaengen: (pr) => {
    const p = kopie(get().pruefung);
    p.protokolle = [...p.protokolle, pr];
    set({ pruefung: p });
  },
  paketSetzen: (paket, paketMeldung) => set({ paket, paketMeldung }),
  textSetzen: (key, stand) => set({ texte: { ...get().texte, [key]: stand } }),
  texteSetzen: (neu, laedt) => set({ texte: { ...get().texte, ...neu }, laedt }),
  laedtSetzen: (laedt) => set({ laedt }),
  rechtsstandGeprueftSetzen: (iso) => set({ rechtsstandGeprueft: iso }),
  waehlen: (auswahl) => set({ auswahl }),
  zusammenhangZeigen: (zusammenhang) => set({ zusammenhang }),
  fokusSetzen: (fokus) => set({ fokus }),
}));

/** ungespeicherte Änderungen */
export function istGeaendert(s: Pick<Zustand, 'pruefung' | 'pruefungDatei' | 'merkmale' | 'merkmaleDatei'>): boolean {
  // inhaltlich, nicht nach der Reihenfolge der Schlüssel (sonst bliebe nach Hin und Zurück „ungespeichert“ stehen)
  return !gleich(s.pruefung, s.pruefungDatei) || !gleich(s.merkmale, s.merkmaleDatei);
}

/**
 * Festlegungen seit dem letzten Speichern (ungespeichert): neu oder geändert und aufgehoben (in der Datei, aber nicht
 * mehr in der App). Sie gelten schon; das Speichern übernimmt sie ohne Rückfrage.
 */
export function offeneFestlegungen(s: Pick<Zustand, 'pruefung' | 'pruefungDatei'>): string[] {
  const jetzt = s.pruefung.festlegungen;
  // offen: alles, was vom Stand der Datei abweicht (eine Festlegung ohne Zeitpunkt aus der Datei ist nicht ungespeichert,
  // sondern überholt – das sagt der Kern)
  const datei = s.pruefungDatei.festlegungen;
  const neu = Object.entries(jetzt)
    .filter(([id, f]) => !gleich(f, datei[id]))
    .map(([id]) => id);
  const aufgehoben = Object.keys(s.pruefungDatei.festlegungen).filter((id) => !jetzt[id]);
  return [...neu, ...aufgehoben];
}

/**
 * Bestätigte Hinweise und Angaben von Hand (z. B. „kein Schutzgebiet“), die seit dem letzten Speichern neu oder
 * geändert sind (ungespeichert) – verglichen werden Wert und Bestätigung, nicht nur die Bestätigung
 */
export function offeneBestaetigungen(s: Pick<Zustand, 'pruefung' | 'pruefungDatei'>): string[] {
  const kern = (f: FaktWert | undefined) => (f ? { wert: f.wert, bestaetigt: f.bestaetigt } : null);
  const ids = Object.entries(s.pruefung.fakten)
    .filter(([id, f]) => f.bestaetigt && !gleich(kern(f), kern(s.pruefungDatei.fakten[id])))
    .map(([id]) => id);
  // das Planungsrecht für diesen Ort bestätigt: wie eine gesicherte Angabe
  if (s.pruefung.planungsrechtOrt && !gleich(s.pruefung.planungsrechtOrt, s.pruefungDatei.planungsrechtOrt)) ids.push(PLANUNGSRECHT);
  return ids;
}
