/**
 * Zustand der App: Einstellungen, geöffnetes Projekt (Ordnerstruktur, Abschnitt „ava“ der Projektdatei,
 * Kostenkontrolle), geöffnetes LV mit Verlauf, Ansicht und Auswahl.
 */

import { dateiname } from '@core/platform/pfade';
import { create } from 'zustand';
import type { ProjectMeta } from '@core/model';
import { projektdateiRoh } from '@core/projektdatei';
import { logger } from '@core/platform/log';
import { verzoegertesSchreiben } from '@core/platform/zwischenstand';
import { leererVerlauf, verlauf, weichtAb, type VerlaufStand } from '@core/verlauf';
import type { ZellAenderungen } from '@core/dokumente/xlsx';
import { xlsxAendern } from '@core/dokumente/xlsx';
import type { Kontext, KkStand } from './abrechnung/ablauf';
import { kkLaden, kkNachSchreiben } from './abrechnung/ablauf';
import type { Aufmass } from './abrechnung/aufmass';
import { aufmassSetzen, aufmassVon } from './abrechnung/aufmass';
import type { GeloesteZeilen } from './abrechnung/aufmassMitfuehren';
import { aufmassAendernZurDatei, aufmassFuerSpeichern, aufmassMitfuehren, aufmassZurDatei, gleicheOz } from './abrechnung/aufmassMitfuehren';
import type { AvaProjekt } from './avaDaten';
import { avaAendern, avaAus, leeresAvaProjekt } from './avaDaten';
import type { AvaDateien, DateiStand } from './dateien';
import { tauriDateien } from './dateien';
import { schreibend } from './schreiben';
import type { AvaEinstellungen } from './einstellungen';
import { einstellungenLaden, einstellungenSpeichern, VORGABE } from './einstellungen';
import { konfigBeobachten, konfigNeuLesen, umsatzsteuerVorgabe } from '@core/platform/konfig';
import { aslvLesen, aslvNeu, aslvSchreiben, auftragssummen, gleicherLvInhalt } from './format/aslv';
import { eigenLesen, eigenSchreiben } from './format/eigen';
import type { Lv, Nachtrag } from './lv/modell';
import { leeresLv, xmlIdsUebernehmen } from './lv/modell';
import { lvAngabenZuordnen } from './lv/verwaist';
import {
  gleicheNachtraege,
  inhaltKennzeichen,
  nachtraegeAbgleichen,
  nachtraegeEintrag,
  nachtraegeAusstehend,
  nachtraegeInDatei,
  nachtraegeSchwebend,
  nachtraegeSetzen,
  nachtraegeVermerkEntfernen,
  nachtraegeVon,
  NachtragKonflikt,
  VERTRAG_HINWEIS,
  vertragsAenderung,
} from './lv/vertrag';
import { meldung } from '@core/ui/Rueckfrage';
import type { Zwischenstand } from './zwischenspeicher';
import { schluessel, ZWISCHENSPEICHER_MS, zwischenstandLesen, zwischenstandLoeschen, zwischenstandSchreiben } from './zwischenspeicher';
import type { Gewerk, LvDatei, LvFormat, Projektstruktur } from './projekt';
import { neuesLvPfad, projektLesen } from './projekt';
import { gewerkZweistellig } from './abrechnung/gewerk';
import { globaleAva, lvDateiname } from './platzhalter';

const log = logger('ava');

export type GewerkTab = 'lv' | 'angebote' | 'auftrag' | 'aufmass' | 'rechnungen' | 'dateien';

export type Ansicht =
  | { art: 'uebersicht' }
  | { art: 'kostengruppen' }
  | { art: 'gewerk'; gewerk: string; tab: GewerkTab }
  | { art: 'rechnungen' }
  | { art: 'eingang' }
  | { art: 'bautagebuch' }
  | { art: 'protokolle' }
  | { art: 'maengel' }
  | { art: 'notizen' }
  | { art: 'beteiligte' }
  | { art: 'mails' };

export interface OffenesProjekt {
  ordner: string;
  /** Projektdatei relativ zum Projektordner */
  oap: string;
  name: string;
  meta: ProjectMeta;
  struktur: Projektstruktur | null;
  ava: AvaProjekt;
  kk: KkStand | null;
  kkFehler: string | null;
  /** Namensschema der Projektdatei (für {PHASE_NAME} und {LPH}); fehlt = das des Büros */
  namensschema?: unknown;
}

/** geöffnetes LV samt Verlauf (Rückgängig/Wiederholen) */
export interface OffenesLv extends VerlaufStand<Lv> {
  gewerk: string;
  datei: LvDatei;
  format: LvFormat;
  /** Inhalt der Datei beim Lesen (Grundlage des verlustfreien Schreibens) */
  bytes: Uint8Array;
  stand: DateiStand;
  lv: Lv;
  /** zuletzt gespeicherter Stand */
  basis: Lv;
  /** .aslv: Nachträge der Projektdatei, auf denen die des LV aufbauen – weicht nach einem gescheiterten Speichern von `basis` ab */
  nachtraegeBasis?: Nachtrag[];
  /** Ein anderer Rechner hat die LV-Datei seit dem Öffnen geändert: Das Aufmaß der Projektdatei passt nicht mehr sicher dazu */
  fremdGeaendert?: boolean;
  /** Aufmaßzeilen von Positionen, die beim Speichern entfernt waren (für Rückgängig danach) */
  aufmassGeloest?: GeloesteZeilen;
  roh?: Record<string, unknown>;
  programmVersion?: string;
}

interface AvaZustand {
  fs: AvaDateien;
  einstellungen: AvaEinstellungen;
  projekt: OffenesProjekt | null;
  lv: OffenesLv | null;
  ansicht: Ansicht;
  /** gewähltes Element im LV */
  auswahl: string | null;
  /** Mehrfachauswahl in der LV-Liste (Strg/Umschalt+Klick): alle gewählten Elemente samt `auswahl`; leer = nur `auswahl` */
  markierung: string[];
  busy: string | null;
  /** Festschreibung des Auftrags-LV für diese Sitzung aufgehoben (Korrektur); gilt bis zum nächsten Öffnen eines LV */
  vertragFrei: boolean;
  /** beim Öffnen gefundener Zwischenstand (ungespeicherte Änderungen nach einem Absturz), zum Wiederherstellen angeboten */
  zwischenstand: Zwischenstand | null;

  einstellungenLaden(): Promise<void>;
  einstellungenSetzen(e: AvaEinstellungen): Promise<void>;
  setAnsicht(a: Ansicht): void;
  setAuswahl(id: string | null): void;
  /** mehrere Elemente wählen; `auswahl` ist das zuletzt angeklickte (Eigenschaften, Anker für Umschalt+Klick) */
  setMarkierung(ids: string[], auswahl: string | null): void;
  setBusy(b: string | null): void;
  projektOeffnen(o: { ordner: string; oap: string; name: string; meta: ProjectMeta }): Promise<void>;
  projektSchliessen(): void;
  neuLaden(): Promise<void>;
  kostenkontrolleWaehlen(pfad: string | null): Promise<void>;
  /** Zellen der Kostenkontrolle ändern (frisch gelesen, nur mit dem Stand vom Lesen) */
  kkSchreiben(f: (kk: KkStand) => ZellAenderungen): Promise<void>;
  /** `ziel`: anderes als das offene Projekt (ein Schreibvorgang, der vor einem Projektwechsel begann) */
  avaAendern(f: (a: AvaProjekt) => AvaProjekt, ziel?: Pick<OffenesProjekt, 'ordner' | 'oap'>): Promise<void>;
  setMeta(meta: ProjectMeta, name: string): void;
  lvOeffnen(gewerk: string, datei: LvDatei): Promise<void>;
  lvSchliessen(): void;
  /**
   * Änderung am LV; was das festgeschriebene Auftrags-LV verletzt, wird mit einer Meldung abgewiesen (false).
   * `aktion` benennt den Schritt im Verlauf („Rückgängig: Position gelöscht“).
   */
  lvAendern(f: (lv: Lv) => Lv, aktion?: string): boolean;
  setVertragFrei(frei: boolean): void;
  /** Hat ein anderer Rechner die Datei des offenen LV geändert? Vermerkt es am LV (`fremdGeaendert`). */
  lvFremdPruefen(): Promise<boolean>;
  /** Aufmaßzeilen des offenen LV ändern, die dabei eine OZ bekommen – nur auf dem gespeicherten Stand (sonst `AufmassVeraltet`) */
  aufmassOzSchreiben(f: (a: Aufmass) => Aufmass): Promise<void>;
  /** angebotenen Zwischenstand ins LV übernehmen (ungespeichert, Rückgängig führt zum Stand der Datei) bzw. verwerfen */
  zwischenstandUebernehmen(): void;
  zwischenstandVerwerfen(): void;
  lvRueckgaengig(): void;
  lvWiederholen(): void;
  lvSpeichern(): Promise<boolean>;
  /** Aufmaß, Vergabe und Nachträge einer verschwundenen LV-Datei des Gewerks dem offenen LV zuordnen (nie über vorhandene) */
  lvAngabenZuordnen(von: string): Promise<void>;
  lvNeu(g: Gewerk | null, gewerk: string, format: LvFormat, bezeichnung: string, vorlage?: Lv): Promise<void>;
  kontext(): Kontext | null;
}

/** letzter Vergleich: LV, Stand der Datei und Ergebnis – ein großes LV wird je Änderung nur einmal verglichen */
let verglichen: { lv: Lv; basis: Lv; ab: boolean } | null = null;
/** ungespeicherte Änderungen am LV? Wieder wie gespeichert (Rückgängig, zurückgetippt) ist keine */
export function lvGeaendert(o: Pick<OffenesLv, 'lv' | 'basis'> | null): boolean {
  if (!o) return false;
  if (verglichen?.lv !== o.lv || verglichen.basis !== o.basis) verglichen = { lv: o.lv, basis: o.basis, ab: weichtAb(o.lv, o.basis) };
  return verglichen.ab;
}

const lvVerlauf = verlauf<Lv>({ grenze: 200 });
/** Verlauf mit denselben Schritten, jeder Stand durch `f` ersetzt */
const verlaufAbbilden = (o: OffenesLv, f: (lv: Lv) => Lv) => ({ past: o.past.map(f), future: o.future.map(f) });

export { ausstehendesSchreibenAbwarten, schreibend } from './schreiben';

/**
 * Nachträge eines offenen LV (.aslv) dem Stand der Projektdatei nachführen – auch in den Ständen des Verlaufs, damit
 * „Rückgängig“ keine Änderung eines Kollegen zurücknimmt. Was hier und dort verschieden geändert wurde (`konflikte`),
 * bleibt, wie es hier steht; das Speichern meldet es.
 */
function nachgefuehrt(o: OffenesLv, frisch: Nachtrag[]): { lv: OffenesLv; konflikte: number[] } {
  const alt = o.nachtraegeBasis ?? o.basis.nachtraege;
  if (gleicheNachtraege(alt, frisch)) return { lv: o, konflikte: [] };
  // derselbe Stand bleibt dasselbe Objekt – „geändert“ und Rückgängig vergleichen gegen den gespeicherten
  const fertig = new Map<Lv, Lv>();
  const mit = (l: Lv): Lv => {
    let neu = fertig.get(l);
    if (!neu) {
      const nachtraege = nachtraegeAbgleichen(alt, l.nachtraege, frisch).ergebnis;
      fertig.set(l, (neu = nachtraege === l.nachtraege ? l : { ...l, nachtraege }));
    }
    return neu;
  };
  const { basis, konflikte } = nachtraegeAbgleichen(alt, o.lv.nachtraege, frisch);
  return { lv: { ...o, basis: mit(o.basis), lv: mit(o.lv), nachtraegeBasis: basis, ...verlaufAbbilden(o, mit) }, konflikte };
}

/**
 * Abschnitt „ava“ frisch aus der Projektdatei lesen und am offenen Projekt übernehmen; nicht lesbar: der zuletzt gelesene
 * Stand. Während des Lesens selbst geschrieben: Der geschriebene Stand ist der jüngere.
 */
export async function avaAuffrischen(projekt: OffenesProjekt): Promise<AvaProjekt> {
  const offen = () => {
    const p = useAva.getState().projekt;
    return p?.ordner === projekt.ordner ? p : null;
  };
  const vorher = (offen() ?? projekt).ava;
  try {
    const oap = await useAva.getState().fs.lies(projekt.ordner, projekt.oap);
    if (!oap) return offen()?.ava ?? vorher;
    const ava = avaAus(projektdateiRoh(oap.daten).ava);
    const p = offen();
    if (!p) return ava;
    if (p.ava !== vorher) return p.ava;
    // unverändert dasselbe Objekt behalten: Ansichten, die am Aufmaß hängen, lesen sonst endlos neu
    if (JSON.stringify(ava) === JSON.stringify(p.ava)) return p.ava;
    useAva.setState({ projekt: { ...p, ava } });
    return ava;
  } catch (e) {
    log.warn('Projektdatei nicht lesbar – zuletzt gelesener Stand', e);
    return offen()?.ava ?? vorher;
  }
}

/**
 * Teilerfolg beim Anlegen eines LV: Die Datei liegt schon im Gewerkeordner, ließ sich danach aber nicht öffnen. Nicht noch
 * einmal anlegen (sonst „gibt es schon“), sondern öffnen.
 */
export class LvNichtGeoeffnet extends Error {
  constructor(
    readonly pfad: string,
    readonly ursache: unknown,
  ) {
    super(
      `Das LV ist angelegt (${pfad}), ließ sich aber nicht öffnen: ${ursache instanceof Error ? ursache.message : String(ursache)}\n\nBitte nicht noch einmal anlegen, sondern im Menü „Datei“ erst „Aktualisieren“ und dann „LV öffnen“ wählen.`,
    );
    this.name = 'LvNichtGeoeffnet';
  }
}

const kennzeichen = new WeakMap<Uint8Array, string>();
/** `inhaltKennzeichen`, je gelesener Datei nur einmal gerechnet */
const dateiKennzeichen = (daten: Uint8Array) => {
  let k = kennzeichen.get(daten);
  if (k === undefined) kennzeichen.set(daten, (k = inhaltKennzeichen(daten)));
  return k;
};

/** Aufmaß eines LV aus der Projektdatei, wie es zum Inhalt der LV-Datei gehört */
export const aufmassZurLvDatei = (aufmasse: unknown, gewerk: string, pfad: string, daten: Uint8Array): Aufmass => aufmassZurDatei(aufmassVon(aufmasse, gewerk, pfad), dateiKennzeichen(daten));

/**
 * Aufmaß des offenen LV mit den OZ, die seine Positionen gerade haben (auch ungespeichert). Hat ein anderer Rechner die
 * LV-Datei geändert, ohne Zeilen: Sie könnten zu anderen Positionen gehören als hier zu sehen.
 */
export function aufmassOffen(aufmasse: unknown, o: OffenesLv): Aufmass {
  const a = aufmassZurLvDatei(aufmasse, o.gewerk, o.datei.pfad, o.bytes);
  return o.fremdGeaendert ? { ...a, zeilen: [] } : aufmassMitfuehren(a, o.basis, o.lv, o.aufmassGeloest).aufmass;
}

/** Hat die gespeicherte LV-Datei dieselben Positionen und OZ wie das offene LV? Sonst erst speichern, bevor eine Zeile eine OZ bekommt. */
export const lvOzGespeichert = (o: OffenesLv) => gleicheOz(o.basis, o.lv);

/** Steht in der Datei noch das LV, das offen ist? (.aslv: Was die App nicht führt, darf sich geändert haben) */
const gleicheLvDatei = (format: LvFormat, a: Uint8Array, b: Uint8Array) => gleicheBytes(a, b) || (format === 'aslv' && gleicherLvInhalt(a, b));

/** Die Zeile bekäme eine OZ, die nicht zur gespeicherten LV-Datei passt */
export class AufmassVeraltet extends Error {}

/** Die Projektdatei hat sich zwischen Lesen und Schreiben geändert: neu abgleichen */
class NachtraegeVeraltet extends Error {}
const ABGLEICH_VERSUCHE = 4;

const gleicherStand = (a: DateiStand, b: DateiStand) => a.groesse === b.groesse && a.geaendert === b.geaendert;
const gleicheBytes = (a: Uint8Array, b: Uint8Array) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));

/**
 * Zwischenstände (Schlüssel), die angeboten, aber noch nicht entschieden sind: Bis „Wiederherstellen“ oder „Verwerfen“
 * überschreibt und löscht sie nichts – auch nicht, wenn am LV weitergearbeitet, gespeichert oder gewechselt wird.
 */
const angeboten = new Set<string>();
const zwischenstandWeg = (ordner: string, pfad: string) => {
  if (!angeboten.has(schluessel(ordner, pfad))) void zwischenstandLoeschen(ordner, pfad);
};

/** Läuft gerade ein Speichern des LV? Es führt die Nachträge selbst nach. */
let lvSchreibt = false;
/** zählt die Öffnungen: Eine langsamere frühere ersetzt nicht das LV, das danach geöffnet wurde */
let oeffnung = 0;

/** Speicherläufe des LV nacheinander: Der zweite baut auf dem Dateistand auf, den der erste geschrieben hat */
let speicherKette: Promise<unknown> = Promise.resolve();
/** laufendes Speichern des LV abwarten (vor der Frage nach ungespeicherten Änderungen); scheitert nie */
export const lvSpeichernAbwarten = (): Promise<unknown> => speicherKette;
/** zuletzt geschriebener Stand – ein wartender Lauf mit demselben Stand hat nichts mehr zu tun, auch nach einem LV-Wechsel */
let zuletztGespeichert: Lv[] = [];

export const useAva = create<AvaZustand>((set, get) => ({
  fs: tauriDateien,
  einstellungen: VORGABE,
  projekt: null,
  lv: null,
  ansicht: { art: 'uebersicht' },
  auswahl: null,
  markierung: [],
  busy: null,
  vertragFrei: false,
  zwischenstand: null,

  async einstellungenLaden() {
    try {
      set({ einstellungen: await einstellungenLaden() });
    } catch (e) {
      log.warn('Einstellungen nicht lesbar – Vorgaben', e);
    }
  },
  async einstellungenSetzen(e) {
    try {
      await einstellungenSpeichern(e);
    } catch (x) {
      // nicht gespeichert (anderer Rechner, Netzlaufwerk weg): den gültigen Stand zeigen
      await get().einstellungenLaden();
      throw x;
    }
    set({ einstellungen: e });
    await get().neuLaden();
  },
  setAnsicht: (ansicht) => set({ ansicht }),
  setAuswahl: (auswahl) => set({ auswahl, markierung: [] }),
  setMarkierung: (ids, auswahl) => set({ markierung: ids.length > 1 ? ids : [], auswahl }),
  setBusy: (busy) => set({ busy }),

  async projektOeffnen(o) {
    const { fs } = get();
    set({ busy: 'Projekt wird gelesen …', lv: null, auswahl: null, markierung: [], zwischenstand: null });
    try {
      let ava = leeresAvaProjekt();
      let namensschema: unknown;
      const oap = await fs.lies(o.ordner, o.oap);
      if (oap) {
        const roh = projektdateiRoh(oap.daten);
        ava = avaAus(roh.ava);
        namensschema = roh.namensschema;
      }
      set({ projekt: { ...o, struktur: null, ava, kk: null, kkFehler: null, ...(namensschema ? { namensschema } : {}) }, ansicht: { art: 'uebersicht' } });
      await get().neuLaden();
    } finally {
      set({ busy: null });
    }
  },
  projektSchliessen: () => set({ projekt: null, lv: null, auswahl: null, markierung: [], zwischenstand: null, ansicht: { art: 'uebersicht' } }),

  async neuLaden() {
    const { fs, projekt, einstellungen } = get();
    if (!projekt) return;
    const oap = await fs.lies(projekt.ordner, projekt.oap).catch(() => null);
    const ava = oap ? avaAus(projektdateiRoh(oap.daten).ava) : projekt.ava;
    const struktur = await projektLesen(fs, projekt.ordner, einstellungen, { kostenkontrolle: ava.kostenkontrolle ?? null });
    let kk: KkStand | null = null;
    let kkFehler: string | null = null;
    if (struktur.kostenkontrolle) {
      try {
        kk = await kkLaden(fs, projekt.ordner, struktur.kostenkontrolle.pfad);
      } catch (e) {
        kkFehler = `${struktur.kostenkontrolle.name}: ${e instanceof Error ? e.message : String(e)}`;
        log.warn('Kostenkontrolle nicht lesbar', e);
      }
    }
    const aktuell = get().projekt;
    if (aktuell?.ordner !== projekt.ordner) return;
    // während des Einlesens geschrieben: Der geschriebene Stand ist der jüngere
    const kkStand = aktuell.kk === projekt.kk ? { kk, kkFehler } : {};
    set({ projekt: { ...aktuell, struktur, ava: aktuell.ava === projekt.ava ? ava : aktuell.ava, ...kkStand } });
  },

  async kostenkontrolleWaehlen(pfad) {
    await get().avaAendern((a) => {
      const neu = { ...a };
      if (pfad) neu.kostenkontrolle = pfad;
      else delete neu.kostenkontrolle;
      return neu;
    });
    await get().neuLaden();
  },

  kkSchreiben(f) {
    return schreibend(
      (async () => {
        const { fs, projekt } = get();
        if (!projekt?.kk) throw new Error('Keine Kostenkontrolle im Projekt.');
        const frisch = await kkLaden(fs, projekt.ordner, projekt.kk.pfad);
        if (await fs.inOffice(projekt.ordner, frisch.pfad)) throw new Error('Die Kostenkontrolle ist gerade in Excel geöffnet – bitte dort schließen, dann erneut versuchen.');
        const neu = xlsxAendern(frisch.bytes, f(frisch), { ergebnisseAuffrischen: true, heute: new Date() });
        await fs.ersetzen(projekt.ordner, frisch.pfad, neu, frisch.stand);
        const kk = await kkNachSchreiben(fs, projekt.ordner, frisch, neu);
        // inzwischen ein anderes Projekt geöffnet: nicht in dessen Zustand schreiben
        const p = get().projekt;
        if (p?.ordner === projekt.ordner) set({ projekt: { ...p, kk, kkFehler: null } });
      })(),
    );
  },

  avaAendern(f, ziel) {
    return schreibend(
      (async () => {
        const { fs } = get();
        const projekt = ziel ?? get().projekt;
        if (!projekt) return;
        const ava = await avaAendern(fs.projektordner, projekt.ordner, projekt.oap, f);
        const p = get().projekt;
        if (p?.ordner === projekt.ordner) set({ projekt: { ...p, ava } });
      })(),
    );
  },

  setMeta(meta, name) {
    const p = get().projekt;
    if (p) set({ projekt: { ...p, meta, name } });
  },

  async lvOeffnen(gewerk, datei) {
    const { fs, projekt } = get();
    if (!projekt) return;
    const nr = ++oeffnung;
    /** inzwischen ein anderes LV oder Projekt geöffnet */
    const ueberholt = () => nr !== oeffnung || get().projekt?.ordner !== projekt.ordner;
    set({ busy: `${datei.name} wird gelesen …`, zwischenstand: null });
    try {
      const r = await fs.lies(projekt.ordner, datei.pfad);
      if (ueberholt()) return;
      if (!r) throw new Error(`${datei.pfad}: nicht gefunden`);
      // Projektdatei frisch, und zwar nach der LV-Datei: Ein Kollege kann das LV umnummeriert haben – das Speichern schreibt
      // erst die neuen OZ des Aufmaßes, dann das LV. So passt das Aufmaß (über den Vermerk) immer zum gelesenen LV.
      const ava = await avaAuffrischen(projekt);
      if (ueberholt()) return;
      if (datei.format === 'aslv') {
        const g = aslvLesen(r.daten);
        // Nachträge kann die .aslv nicht halten: sie stehen in der Projektdatei
        const nachtraege = nachtraegeVon(ava.nachtraege, gewerk, datei.pfad);
        const lv = nachtraege.length ? { ...g.lv, nachtraege } : g.lv;
        set({
          vertragFrei: false,
          lv: { gewerk, datei, format: 'aslv', bytes: r.daten, stand: r.stand, lv, basis: lv, nachtraegeBasis: nachtraege, ...leererVerlauf<Lv>(), programmVersion: g.programmVersion },
          auswahl: null,
          markierung: [],
        });
      } else {
        const g = eigenLesen(r.daten);
        set({ vertragFrei: false, lv: { gewerk, datei, format: 'oalv', bytes: r.daten, stand: r.stand, lv: g.lv, basis: g.lv, ...leererVerlauf<Lv>(), roh: g.roh }, auswahl: null, markierung: [] });
      }
      // Zwischenstand nach einem Absturz? Nur anbieten, wenn er vom Stand der Datei abweicht
      void zwischenstandLesen(projekt.ordner, datei.pfad).then((z) => {
        const o = get().lv;
        if (!z || !o || o.datei.pfad !== datei.pfad || get().projekt?.ordner !== projekt.ordner) return;
        if (JSON.stringify(z.lv) === JSON.stringify(o.basis)) {
          angeboten.delete(schluessel(projekt.ordner, datei.pfad));
          void zwischenstandLoeschen(projekt.ordner, datei.pfad);
        } else {
          angeboten.add(schluessel(projekt.ordner, datei.pfad));
          set({ zwischenstand: z });
        }
      });
    } finally {
      if (nr === oeffnung) set({ busy: null });
    }
  },
  lvSchliessen: () => {
    // Schließen ohne Speichern verwirft die Änderungen – und damit den Zwischenstand
    const { lv, projekt } = get();
    if (lv && projekt) zwischenstandWeg(projekt.ordner, lv.datei.pfad);
    set({ lv: null, auswahl: null, markierung: [], zwischenstand: null });
  },
  zwischenstandUebernehmen() {
    const { lv: o, zwischenstand: z } = get();
    const p = get().projekt;
    if (!o || !z || !p || schluessel(z.ordner, z.pfad) !== schluessel(p.ordner, o.datei.pfad)) return;
    angeboten.delete(schluessel(z.ordner, z.pfad));
    // Nachträge, die ein Kollege seit dem Absturz geändert hat, bleiben; ohne vermerkte Grundlage (ältere Version) meldet das Speichern jeden Unterschied
    const n = o.format === 'aslv' ? nachtraegeAbgleichen(z.nachtraegeBasis ?? [], z.lv.nachtraege, o.nachtraegeBasis ?? o.basis.nachtraege) : null;
    const lv = n ? { ...z.lv, nachtraege: n.ergebnis } : z.lv;
    set({
      lv: { ...o, ...lvVerlauf.festhalten(o, o.lv, 'Ungespeicherte Änderungen wiederhergestellt'), lv, ...(n ? { nachtraegeBasis: n.basis } : {}) },
      zwischenstand: null,
      auswahl: null,
      markierung: [],
    });
  },
  zwischenstandVerwerfen() {
    const { zwischenstand: z } = get();
    if (z) {
      angeboten.delete(schluessel(z.ordner, z.pfad));
      void zwischenstandLoeschen(z.ordner, z.pfad);
    }
    set({ zwischenstand: null });
    // am LV wurde schon weitergearbeitet: ab jetzt wird dieser Stand gesichert
    if (z && lvGeaendert(get().lv)) zwischenstandSichern.planen();
  },
  lvAendern(f, aktion) {
    const o = get().lv;
    if (!o) return false;
    const neu = f(o.lv);
    if (neu === o.lv) return true;
    const grund = get().vertragFrei ? null : vertragsAenderung(o.lv, neu);
    if (grund) {
      void meldung('Auftrags-LV festgeschrieben', `${grund}. ${VERTRAG_HINWEIS} Für eine Korrektur lässt sich die Festschreibung im LV aufheben.`);
      return false;
    }
    const r = lvVerlauf.aendern(o, o.lv, neu, { aktion });
    if (r) set({ lv: { ...o, ...r.verlauf, lv: r.wert } });
    return true;
  },
  setVertragFrei: (vertragFrei) => set({ vertragFrei }),
  lvRueckgaengig() {
    const o = get().lv;
    const r = o && lvVerlauf.rueckgaengig(o, o.lv);
    if (r) set({ lv: { ...o, ...r.verlauf, lv: r.wert } });
  },
  lvWiederholen() {
    const o = get().lv;
    const r = o && lvVerlauf.wiederholen(o, o.lv);
    if (r) set({ lv: { ...o, ...r.verlauf, lv: r.wert } });
  },
  lvSpeichern() {
    const angefordert = { projekt: get().projekt, lv: get().lv };
    const lauf = async () => {
      const { fs } = get();
      let { projekt, lv } = angefordert;
      if (!projekt || !lv) return false;
      // während des Wartens weitergearbeitet: den jetzigen Stand sichern; inzwischen ein anderes LV offen: den angeforderten
      const offen = get();
      if (offen.lv && offen.projekt?.ordner === projekt.ordner && offen.lv.datei.pfad === lv.datei.pfad) ({ projekt, lv } = offen as { projekt: OffenesProjekt; lv: OffenesLv });
      else if (zuletztGespeichert.includes(lv.lv)) return true;
      const angefordertesLv = lv.lv;
      const { ordner } = projekt;
      const { gewerk, datei } = lv;
      const { pfad } = datei;
      const nochOffen = () => {
        const z = get();
        return z.projekt?.ordner === ordner && z.lv?.datei.pfad === pfad ? z.lv : null;
      };
      /**
       * Änderung am Stand des LV: für diesen Lauf (er speichert den Stand vom Anfang) und am offenen LV, an dem inzwischen
       * weitergearbeitet worden sein kann
       */
      const fuehren = (f: (o: OffenesLv) => OffenesLv): OffenesLv => {
        const offenesLv = nochOffen();
        const vorher = lv!;
        const weiter = offenesLv && offenesLv !== vorher ? f(offenesLv) : null;
        const neu = f(vorher);
        if (offenesLv) set({ lv: weiter ?? neu });
        return neu;
      };

      /** Stand nach dem Schreiben; nicht lesbar heißt nicht „nicht gespeichert“ – das nächste Speichern erkennt den eigenen Inhalt */
      const geschriebenLesen = (o: string, p: string) =>
        fs.lies(o, p).catch((e) => {
          log.warn('LV gespeichert, aber nicht zurückgelesen', e);
          return null;
        });

      /** Aufmaß in der Projektdatei ändern; unverändert (dasselbe Objekt) wird nichts geschrieben */
      const aufmassSchreiben = (f: (a: Aufmass) => Aufmass) =>
        get().avaAendern((ava) => {
          const vorher = aufmassVon(ava.aufmasse, gewerk, pfad);
          const neu = f(vorher);
          return neu === vorher ? ava : { ...ava, aufmasse: aufmassSetzen(ava.aufmasse, neu) };
        }, projekt!);
      const vermerk = async () => !!aufmassVon((await avaAuffrischen(projekt!)).aufmasse, gewerk, pfad).ozVermerk;

      /**
       * LV-Datei schreiben. Haben sich OZ geändert, bekommen zuerst die Aufmaßzeilen in der Projektdatei die neuen –
       * scheitert das, bleibt alles, wie es war. Scheitert danach die LV-Datei, gelten über den Vermerk weiter die alten.
       */
      const dateiSchreiben = async (daten: Uint8Array, stand: DateiStand): Promise<GeloesteZeilen | undefined> => {
        const { bytes, lv: neu, basis, aufmassGeloest } = lv!;
        let geloest = aufmassGeloest;
        if (!gleicheOz(basis, neu) || (await vermerk())) {
          let mitZeilen = aufmassVon(projekt!.ava.aufmasse, gewerk, pfad).zeilen.length > 0;
          try {
            await aufmassSchreiben((a) => {
              mitZeilen ||= a.zeilen.length > 0;
              const r = aufmassFuerSpeichern(a, basis, neu, aufmassGeloest, dateiKennzeichen(bytes), dateiKennzeichen(daten));
              geloest = r.geloest;
              return r.aufmass;
            });
          } catch (e) {
            // ohne Aufmaß hat das LV mit der Projektdatei nichts zu tun
            if (mitZeilen) throw e;
            log.warn('Projektdatei nicht lesbar – LV ohne Aufmaß gespeichert', e);
          }
        }
        await fs.ersetzen(ordner, pfad, daten, stand);
        return geloest;
      };

      if (lv.format !== 'aslv') {
        const daten = eigenSchreiben(lv.lv, lv.roh);
        // derselbe Inhalt mit anderem Zeitstempel (etwa nach eigenem Schreiben, das sich nicht zurücklesen ließ) ist kein fremder Stand
        const jetzt = await fs.lies(ordner, pfad).catch(() => null);
        // steht schon fest, dass jemand anderes geschrieben hat: abbrechen, bevor das Aufmaß in der Projektdatei neue OZ bekommt
        if (jetzt && !gleicheBytes(jetzt.daten, lv.bytes)) throw new Error(`${pfad}: wurde inzwischen geändert – bitte neu einlesen und erneut versuchen`);
        const aufmassGeloest = await dateiSchreiben(daten, jetzt ? jetzt.stand : lv.stand);
        const r = await geschriebenLesen(ordner, pfad);
        zuletztGespeichert = [lv.lv];
        const basis = lv.lv;
        // schon wieder von jemand anderem geschrieben: den alten Stand behalten – das nächste Speichern meldet es
        fuehren((o) => ({ ...o, bytes: daten, ...(r && gleicheBytes(r.daten, daten) ? { stand: r.stand } : {}), basis, aufmassGeloest, fremdGeaendert: undefined }));
        log.info('LV gespeichert', pfad);
        return true;
      }

      // LV-Datei von jemand anderem geschrieben? Hat sich nur geändert, was die App nicht führt (Gesamtauftrag, weil ein
      // Kollege einen Nachtrag beauftragt hat), geht es auf der neuen Fassung weiter
      const jetzt = await fs.lies(ordner, pfad);
      if (!jetzt) throw new Error(`${pfad}: nicht gefunden`);
      let fremdGeaendert = !gleicherStand(jetzt.stand, lv.stand);
      if (fremdGeaendert && (gleicheBytes(jetzt.daten, lv.bytes) || gleicherLvInhalt(jetzt.daten, lv.bytes))) {
        fremdGeaendert = false;
        // ein Vermerk zum bisherigen Inhalt (gescheitertes Speichern) gälte für den neuen nicht mehr
        const { bytes } = lv;
        if (await vermerk()) await aufmassSchreiben((a) => aufmassZurDatei(a, dateiKennzeichen(bytes)));
        lv = fuehren((o) => ({ ...o, bytes: jetzt.daten, stand: jetzt.stand }));
      }

      for (let versuch = 1; ; versuch++) {
        // Nachträge stehen in der Projektdatei: Ein Kollege kann sie geändert haben, ohne dass die LV-Datei es zeigt
        const liste = (await avaAuffrischen(projekt)).nachtraege;
        const frisch = nachtraegeVon(liste, gewerk, pfad);
        const { konflikte } = nachgefuehrt(lv, frisch);
        if (konflikte.length) {
          // strittige Nachträge: den Stand des anderen Rechners zeigen, der eigene ist ein Schritt im Verlauf
          fuehren((o) => {
            const n = nachgefuehrt(o, frisch).lv;
            const { fremd } = nachtraegeAbgleichen(o.nachtraegeBasis ?? o.basis.nachtraege, o.lv.nachtraege, frisch);
            return { ...n, ...lvVerlauf.festhalten(n, n.lv, 'Nachträge des anderen Rechners übernommen'), lv: { ...n.lv, nachtraege: fremd }, nachtraegeBasis: frisch };
          });
          throw new NachtragKonflikt(konflikte);
        }
        lv = fuehren((o) => nachgefuehrt(o, frisch).lv);

        const { nachtraege } = lv.lv;
        const inDatei = nachtraegeInDatei(liste, gewerk, pfad, lv.bytes);
        const daten = aslvSchreiben(lv.bytes, lv.lv, new Date(), inDatei);
        const dateiNeu = daten !== lv.bytes;
        // abbrechen, bevor etwas geschrieben ist
        if (dateiNeu && fremdGeaendert) throw new Error(`${pfad}: wurde inzwischen geändert – bitte neu einlesen und erneut versuchen`);
        // Nachträge zuerst in die Projektdatei: scheitert das, bleibt die LV-Datei unverändert und ein neuer Versuch
        // schreibt beides (umgekehrt hinge das LV am geänderten Stand der Datei fest). Bis die LV-Datei geschrieben ist,
        // hält ein Vermerk fest, welche Nachträge ihr Gesamtauftrag enthält – sonst fehlten sie dort nach einem
        // gescheiterten Schreiben auf Dauer.
        const vermerk =
          dateiNeu && !gleicheNachtraege(inDatei, nachtraege)
            ? { vorher: inDatei, datei: inhaltKennzeichen(daten), summen: { vorher: auftragssummen(lv.bytes), nachher: auftragssummen(daten) } }
            : undefined;
        // Hat ein anderer die LV-Datei geändert, sagt der eigene alte Inhalt nichts darüber, ob ein stehengebliebener Vermerk
        // erledigt ist: Das entscheidet die Datei, wie sie jetzt ist. Fehlen die Nachträge dort noch, bleibt der Vermerk stehen.
        const ausstehend = fremdGeaendert ? nachtraegeAusstehend(liste, gewerk, pfad, jetzt.daten) : undefined;
        if (vermerk || !gleicheNachtraege(frisch, nachtraege) || (nachtraegeSchwebend(liste, gewerk, pfad) && !ausstehend)) {
          try {
            await get().avaAendern((a) => {
              // `daten` und Vermerk beruhen auf `liste` – inzwischen geändert: noch einmal abgleichen
              if (JSON.stringify(nachtraegeEintrag(a.nachtraege, gewerk, pfad)) !== JSON.stringify(nachtraegeEintrag(liste, gewerk, pfad)))
                throw new NachtraegeVeraltet('Die Nachträge in der Projektdatei ändern sich gerade – bitte erneut speichern');
              return { ...a, nachtraege: nachtraegeSetzen(a.nachtraege, gewerk, pfad, nachtraege, vermerk ?? ausstehend) };
            }, projekt);
          } catch (e) {
            if (e instanceof NachtraegeVeraltet && versuch < ABGLEICH_VERSUCHE) continue;
            throw e;
          }
          // was während des Speicherns strittig wurde, behält seine alte Grundlage – das nächste Speichern meldet es
          lv = fuehren((o) => ({ ...o, nachtraegeBasis: nachtraegeAbgleichen(frisch, o.nachtraegeBasis ?? frisch, nachtraege).ergebnis }));
        }
        const gespeichert = lv.lv;
        const alterStand = lv.stand;
        const aufmassGeloest = dateiNeu ? await dateiSchreiben(daten, alterStand) : lv.aufmassGeloest;
        // Bleibt der Vermerk hier stehen, erkennt ihn das nächste Öffnen am Inhalt der Datei als erledigt
        if (vermerk)
          await get()
            .avaAendern((a) => ({ ...a, nachtraege: nachtraegeVermerkEntfernen(a.nachtraege, gewerk, pfad, vermerk.datei) }), projekt)
            .catch((e) => log.warn('Vermerk zum Speichern der Nachträge nicht entfernt', e));
        zuletztGespeichert = [angefordertesLv, gespeichert];
        if (!dateiNeu) {
          fuehren((o) => ({ ...o, basis: gespeichert }));
          break;
        }
        const r = await geschriebenLesen(ordner, pfad);
        const gelesen = aslvLesen(daten).lv;
        fuehren((o) => {
          // neue Elemente kennen jetzt ihre Kennung in der Datei; weitergearbeitet, während gespeichert wurde? Dann bleibt
          // der neue Stand ungespeichert (mit den Kennungen).
          const basis = xmlIdsUebernehmen(gespeichert, gespeichert, gelesen);
          const lvNeu = o.lv === gespeichert ? basis : xmlIdsUebernehmen(o.lv, gespeichert, gelesen);
          // schon wieder von jemand anderem geschrieben: den alten Stand behalten – das nächste Speichern gleicht ab oder meldet es
          const stand = r && gleicheBytes(r.daten, daten) ? r.stand : alterStand;
          return { ...o, bytes: daten, stand, basis, aufmassGeloest, fremdGeaendert: undefined, lv: lvNeu, ...verlaufAbbilden(o, (v) => xmlIdsUebernehmen(v, gespeichert, gelesen)) };
        });
        break;
      }
      log.info('LV gespeichert', pfad);
      return true;
    };
    const ergebnis = speicherKette.then(async () => {
      lvSchreibt = true;
      try {
        return await lauf();
      } finally {
        lvSchreibt = false;
        nachtraegeNachfuehren();
      }
    });
    speicherKette = ergebnis.catch(() => undefined);
    return schreibend(ergebnis);
  },
  lvFremdPruefen() {
    const o = get().lv;
    const ordner = get().projekt?.ordner;
    // ein laufendes Speichern prüft selbst
    if (!o || !ordner || lvSchreibt) return Promise.resolve(false);
    return get()
      .fs.lies(ordner, o.datei.pfad)
      .then((r) => {
        const jetzt = get().lv;
        if (!r || lvSchreibt || !jetzt || jetzt.datei.pfad !== o.datei.pfad || jetzt.bytes !== o.bytes) return !!jetzt?.fremdGeaendert;
        const fremd = !gleicheLvDatei(o.format, r.daten, o.bytes);
        if (fremd !== !!jetzt.fremdGeaendert) set({ lv: { ...jetzt, fremdGeaendert: fremd || undefined } });
        return fremd;
      })
      .catch((e) => {
        log.warn('LV-Datei nicht lesbar – Stand nicht geprüft', e);
        return !!get().lv?.fremdGeaendert;
      });
  },
  aufmassOzSchreiben(f) {
    // nach einem laufenden Speichern und vor dem nächsten: Dazwischen gälten in der Projektdatei schon andere OZ als im LV
    const ergebnis = speicherKette.then(async () => {
      if (await get().lvFremdPruefen()) throw new AufmassVeraltet('Die LV-Datei wurde an einem anderen Rechner geändert');
      const o = get().lv;
      const projekt = get().projekt;
      if (!o || !projekt || !lvOzGespeichert(o)) throw new AufmassVeraltet('Das LV hat ungespeicherte Ordnungszahlen');
      const { gewerk, datei, bytes } = o;
      await get().avaAendern((ava) => ({ ...ava, aufmasse: aufmassSetzen(ava.aufmasse, aufmassAendernZurDatei(aufmassVon(ava.aufmasse, gewerk, datei.pfad), dateiKennzeichen(bytes), f)) }), projekt);
    });
    speicherKette = ergebnis.catch(() => undefined);
    return schreibend(ergebnis);
  },
  async lvAngabenZuordnen(von) {
    const lv = get().lv;
    if (!lv) return;
    const pfad = lv.datei.pfad;
    const mitNachtraegen = lv.format === 'aslv' && !lv.lv.nachtraege.length && !lv.basis.nachtraege.length;
    await get().avaAendern((a) => lvAngabenZuordnen(a, lv.gewerk, von, pfad, mitNachtraegen));
    // zugeordnete Nachträge kommen über `nachtraegeNachfuehren` ins offene LV – ohne Schritt im Verlauf, die LV-Datei ändert sich nicht
  },
  lvNeu(g, gewerk, format, bezeichnung, vorlage) {
    return schreibend(
      (async () => {
        const { fs, projekt, einstellungen } = get();
        if (!projekt) return;
        const lv = vorlage ? { ...vorlage, kopf: { ...vorlage.kopf, bezeichnung } } : leeresLv(bezeichnung, umsatzsteuerVorgabe());
        lv.kopf.projektName ??= projekt.meta.vorhaben || projekt.name;
        lv.kopf.projekt ??= [projekt.meta.vorhaben, projekt.meta.adresse.strasse, `${projekt.meta.adresse.plz} ${projekt.meta.adresse.ort}`.trim()].filter(Boolean).join('\n');
        lv.kopf.nummer ??= gewerk.slice(1);
        const name = lvDateiname(einstellungen.lv.dateiname, { ...globaleAva(projekt.meta, projekt.name, einstellungen.deckblatt.bearbeiter, undefined, projekt.namensschema), Gewerk: gewerkZweistellig(gewerk) }) || bezeichnung;
        const pfad = neuesLvPfad(einstellungen.ablage, g, gewerk, name, bezeichnung, format);
        const daten = format === 'aslv' ? aslvNeu(lv) : eigenSchreiben(lv);
        if (!(await fs.anlegen(projekt.ordner, pfad, daten))) throw new Error(`${pfad}: Die Datei gibt es schon.`);
        // ab hier gibt es die Datei: Scheitert das Einlesen, heißt das nicht „nicht angelegt“
        try {
          await get().neuLaden();
          const r = await fs.lies(projekt.ordner, pfad);
          const datei: LvDatei = { pfad, name: dateiname(pfad), groesse: daten.length, geaendert: r?.stand.geaendert ?? 0, archiv: false, format };
          // sonst suchte „Öffnen“ den Pfad im inzwischen gewählten Projekt
          if (get().projekt?.ordner !== projekt.ordner) throw new Error(`Inzwischen ist nicht mehr das Projekt „${projekt.name}“ offen.`);
          await get().lvOeffnen(gewerk, datei);
        } catch (e) {
          throw new LvNichtGeoeffnet(pfad, e);
        }
      })(),
    );
  },
  kontext() {
    const { fs, projekt, einstellungen } = get();
    if (!projekt) return null;
    return { fs, ordner: projekt.ordner, oap: projekt.oap, meta: projekt.meta, namensschema: projekt.namensschema, projektName: projekt.name, e: einstellungen };
  },
}));

/**
 * Nachträge des offenen LV (.aslv) nach einer Änderung der Projektdatei nachführen („Aktualisieren“, eigene Notiz, Rückkehr
 * ins Fenster): Eigene ungespeicherte Änderungen bleiben, alles andere zeigt den Stand der Projektdatei.
 */
function nachtraegeNachfuehren(): void {
  const { projekt, lv } = useAva.getState();
  if (lvSchreibt || !projekt || lv?.format !== 'aslv') return;
  const neu = nachgefuehrt(lv, nachtraegeVon(projekt.ava.nachtraege, lv.gewerk, lv.datei.pfad)).lv;
  if (neu !== lv) useAva.setState({ lv: neu });
}
useAva.subscribe((s, vorher) => {
  if (s.projekt?.ava === vorher.projekt?.ava || s.projekt?.ordner !== vorher.projekt?.ordner) return;
  nachtraegeNachfuehren();
  // neues Aufmaß von einem anderen Rechner: Dort kann auch das LV neue OZ bekommen haben
  const o = s.lv;
  if (!o) return;
  const von = (ava: AvaProjekt | undefined) => JSON.stringify(aufmassVon(ava?.aufmasse, o.gewerk, o.datei.pfad));
  if (von(s.projekt?.ava) !== von(vorher.projekt?.ava)) void s.lvFremdPruefen();
});

/** Gewerkordner zu einer Kennung */
export const gewerkOrdner = (p: OffenesProjekt | null, kennung: string) => p?.struktur?.gewerke.find((g) => g.kennung === kennung) ?? null;

// Speicherort der Einstellungen gewechselt (auch in einem anderen Fenster) bzw. Netzlaufwerk weg oder wieder da: neu
// lesen – sonst schriebe das nächste Speichern den alten Stand über die Einstellungen am neuen Ort
konfigNeuLesen(() => void useAva.getState().einstellungenLaden());

// Zwischenspeicher: ungespeicherte Änderungen wenige Sekunden nach der letzten Änderung lokal sichern; gespeichert
// (oder zurück auf den Stand der Datei), wird der Zwischenstand gelöscht
const zwischenstandSichern = verzoegertesSchreiben(async () => {
  const { lv, projekt } = useAva.getState();
  if (!lv || !projekt || !lvGeaendert(lv) || angeboten.has(schluessel(projekt.ordner, lv.datei.pfad))) return;
  await zwischenstandSchreiben({
    ordner: projekt.ordner,
    pfad: lv.datei.pfad,
    zeit: new Date().toISOString(),
    dateiStand: lv.stand,
    lv: lv.lv,
    ...(lv.nachtraegeBasis ? { nachtraegeBasis: lv.nachtraegeBasis } : {}),
  });
}, ZWISCHENSPEICHER_MS);
useAva.subscribe((s, vorher) => {
  if (s.lv === vorher.lv) return;
  zwischenstandSichern.absagen();
  const o = s.lv;
  const ordner = s.projekt?.ordner;
  // ein geändertes LV wird ohne Speichern ersetzt oder geschlossen (Wechsel, Verwerfen, anderes Projekt): sein
  // Zwischenstand ist verworfen. Ein echter Absturz kommt hier nicht vorbei.
  const alt = vorher.lv;
  const altOrdner = vorher.projekt?.ordner;
  if (alt && altOrdner && lvGeaendert(alt) && (!o || o.datei.pfad !== alt.datei.pfad || ordner !== altOrdner)) zwischenstandWeg(altOrdner, alt.datei.pfad);
  if (!o || !ordner) return;
  if (lvGeaendert(o)) zwischenstandSichern.planen();
  else if (vorher.lv && vorher.lv.datei.pfad === o.datei.pfad && lvGeaendert(vorher.lv)) zwischenstandWeg(ordner, o.datei.pfad);
});
// Ablage, Rechnungsmuster und LV-Namen stellen die zentralen Einstellungen ein – nach einer Änderung neu lesen
konfigBeobachten('ava', () => void useAva.getState().einstellungenLaden());
