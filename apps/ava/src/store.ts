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
import { kkLaden } from './abrechnung/ablauf';
import type { AvaProjekt } from './avaDaten';
import { avaAendern, avaAus, leeresAvaProjekt } from './avaDaten';
import type { AvaDateien, DateiStand } from './dateien';
import { tauriDateien } from './dateien';
import { schreibend } from './schreiben';
import type { AvaEinstellungen } from './einstellungen';
import { einstellungenLaden, einstellungenSpeichern, VORGABE } from './einstellungen';
import { konfigBeobachten, konfigNeuLesen, umsatzsteuerVorgabe } from '@core/platform/konfig';
import { aslvLesen, aslvNeu, aslvSchreiben } from './format/aslv';
import { eigenLesen, eigenSchreiben } from './format/eigen';
import type { Lv, Nachtrag } from './lv/modell';
import { leeresLv, xmlIdsUebernehmen } from './lv/modell';
import { lvAngabenZuordnen } from './lv/verwaist';
import { inhaltKennzeichen, nachtraegeInDatei, nachtraegeSchwebend, nachtraegeSetzen, nachtraegeVon, VERTRAG_HINWEIS, vertragsAenderung } from './lv/vertrag';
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
  /** .aslv: Nachträge, die im Gesamtauftrag der Datei stecken – weicht nach einem gescheiterten Speichern von `basis` ab */
  nachtraegeInDatei?: Nachtrag[];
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
  avaAendern(f: (a: AvaProjekt) => AvaProjekt): Promise<void>;
  setMeta(meta: ProjectMeta, name: string): void;
  lvOeffnen(gewerk: string, datei: LvDatei): Promise<void>;
  lvSchliessen(): void;
  /**
   * Änderung am LV; was das festgeschriebene Auftrags-LV verletzt, wird mit einer Meldung abgewiesen (false).
   * `aktion` benennt den Schritt im Verlauf („Rückgängig: Position gelöscht“).
   */
  lvAendern(f: (lv: Lv) => Lv, aktion?: string): boolean;
  setVertragFrei(frei: boolean): void;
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

/** Speicherläufe des LV nacheinander: Der zweite baut auf dem Dateistand auf, den der erste geschrieben hat */
let speicherKette: Promise<unknown> = Promise.resolve();
/** zuletzt geschriebener Stand – ein wartender Lauf mit demselben Stand hat nichts mehr zu tun, auch nach einem LV-Wechsel */
let zuletztGespeichert: Lv | null = null;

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
    set({ projekt: { ...aktuell, struktur, ava, kk, kkFehler } });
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
        const kk = await kkLaden(fs, projekt.ordner, frisch.pfad);
        // inzwischen ein anderes Projekt geöffnet: nicht in dessen Zustand schreiben
        const p = get().projekt;
        if (p?.ordner === projekt.ordner) set({ projekt: { ...p, kk, kkFehler: null } });
      })(),
    );
  },

  avaAendern(f) {
    return schreibend(
      (async () => {
        const { fs, projekt } = get();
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
    set({ busy: `${datei.name} wird gelesen …`, zwischenstand: null });
    try {
      const r = await fs.lies(projekt.ordner, datei.pfad);
      if (!r) throw new Error(`${datei.pfad}: nicht gefunden`);
      if (datei.format === 'aslv') {
        const g = aslvLesen(r.daten);
        // Nachträge kann die .aslv nicht halten: sie stehen in der Projektdatei
        const nachtraege = nachtraegeVon(projekt.ava.nachtraege, gewerk, datei.pfad);
        const lv = nachtraege.length && !g.lv.nachtraege.length ? { ...g.lv, nachtraege } : g.lv;
        set({ vertragFrei: false, lv: { gewerk, datei, format: 'aslv', bytes: r.daten, stand: r.stand, lv, basis: lv, nachtraegeInDatei: nachtraegeInDatei(projekt.ava.nachtraege, gewerk, datei.pfad, r.daten), ...leererVerlauf<Lv>(), programmVersion: g.programmVersion }, auswahl: null, markierung: [] });
      } else {
        const g = eigenLesen(r.daten);
        set({ vertragFrei: false, lv: { gewerk, datei, format: 'oalv', bytes: r.daten, stand: r.stand, lv: g.lv, basis: g.lv, ...leererVerlauf<Lv>(), roh: g.roh }, auswahl: null, markierung: [] });
      }
      // Zwischenstand nach einem Absturz? Nur anbieten, wenn er vom Stand der Datei abweicht
      void zwischenstandLesen(projekt.ordner, datei.pfad).then((z) => {
        const o = get().lv;
        if (!z || !o || o.datei.pfad !== datei.pfad || get().projekt?.ordner !== projekt.ordner) return;
        if (JSON.stringify(z.lv) === JSON.stringify(o.basis)) void zwischenstandLoeschen(projekt.ordner, datei.pfad);
        else set({ zwischenstand: z });
      });
    } finally {
      set({ busy: null });
    }
  },
  lvSchliessen: () => {
    // Schließen ohne Speichern verwirft die Änderungen – und damit den Zwischenstand
    const { lv, projekt } = get();
    if (lv && projekt) void zwischenstandLoeschen(projekt.ordner, lv.datei.pfad);
    set({ lv: null, auswahl: null, markierung: [], zwischenstand: null });
  },
  zwischenstandUebernehmen() {
    const { lv: o, zwischenstand: z } = get();
    const p = get().projekt;
    if (!o || !z || !p || schluessel(z.ordner, z.pfad) !== schluessel(p.ordner, o.datei.pfad)) return;
    set({ lv: { ...o, ...lvVerlauf.festhalten(o, o.lv, 'Ungespeicherte Änderungen wiederhergestellt'), lv: z.lv }, zwischenstand: null, auswahl: null, markierung: [] });
  },
  zwischenstandVerwerfen() {
    const { zwischenstand: z } = get();
    if (z) void zwischenstandLoeschen(z.ordner, z.pfad);
    set({ zwischenstand: null });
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
      else if (lv.lv === zuletztGespeichert) return true;
      const { gewerk, datei } = lv;
      const { nachtraege } = lv.lv;
      const inDatei = lv.nachtraegeInDatei ?? lv.basis.nachtraege;
      const daten = lv.format === 'aslv' ? aslvSchreiben(lv.bytes, lv.lv, new Date(), inDatei) : eigenSchreiben(lv.lv, lv.roh);
      const dateiNeu = daten !== lv.bytes;
      const gleich = (a: Nachtrag[], b: Nachtrag[]) => JSON.stringify(a) === JSON.stringify(b);
      // Nachträge einer .aslv zuerst in die Projektdatei: scheitert das, bleibt die LV-Datei unverändert und ein neuer
      // Versuch schreibt beides (umgekehrt hinge das LV am geänderten Stand der Datei fest). Bis die LV-Datei geschrieben
      // ist, hält ein Vermerk fest, welche Nachträge ihr Gesamtauftrag enthält – sonst fehlten sie dort nach einem
      // gescheiterten Schreiben auf Dauer.
      const schwebend = lv.format === 'aslv' && dateiNeu && !gleich(inDatei, nachtraege);
      const alt = projekt.ava.nachtraege;
      if (lv.format === 'aslv' && (schwebend || !gleich(nachtraegeVon(alt, gewerk, datei.pfad), nachtraege) || nachtraegeSchwebend(alt, gewerk, datei.pfad))) {
        // LV-Datei von jemand anderem geändert: abbrechen, bevor dessen Nachträge in der Projektdatei überschrieben sind
        const jetzt = dateiNeu ? await fs.lies(projekt.ordner, datei.pfad) : null;
        if (jetzt && (jetzt.stand.groesse !== lv.stand.groesse || jetzt.stand.geaendert !== lv.stand.geaendert))
          throw new Error(`${datei.pfad}: wurde inzwischen geändert – bitte neu einlesen und erneut versuchen`);
        const vermerk = schwebend ? { vorher: inDatei, datei: inhaltKennzeichen(daten) } : undefined;
        await get().avaAendern((a) => ({ ...a, nachtraege: nachtraegeSetzen(a.nachtraege, gewerk, datei.pfad, nachtraege, vermerk) }));
      }
      if (dateiNeu) await fs.ersetzen(projekt.ordner, datei.pfad, daten, lv.stand);
      // Bleibt der Vermerk hier stehen, erkennt ihn das nächste Öffnen am Inhalt der Datei als erledigt
      if (schwebend)
        await get()
          .avaAendern((a) => ({ ...a, nachtraege: nachtraegeSetzen(a.nachtraege, gewerk, datei.pfad, nachtraege) }))
          .catch((e) => log.warn('Vermerk zum Speichern der Nachträge nicht entfernt', e));
      zuletztGespeichert = lv.lv;
      const r = await fs.lies(projekt.ordner, lv.datei.pfad);
      const aktuell = get().lv;
      if (r && aktuell && aktuell.datei.pfad === lv.datei.pfad) {
        // neue Elemente kennen jetzt ihre Kennung in der Datei; weitergearbeitet, während gespeichert wurde? Dann bleibt
        // der neue Stand ungespeichert (mit den Kennungen).
        if (lv.format === 'aslv') {
          const gelesen = aslvLesen(r.daten).lv;
          const basis = xmlIdsUebernehmen(lv.lv, lv.lv, gelesen);
          const jetzt = aktuell.lv === lv.lv ? basis : xmlIdsUebernehmen(aktuell.lv, lv.lv, gelesen);
          set({ lv: { ...aktuell, bytes: r.daten, stand: r.stand, basis, nachtraegeInDatei: nachtraege, lv: jetzt, ...verlaufAbbilden(aktuell, (v) => xmlIdsUebernehmen(v, lv.lv, gelesen)) } });
        } else set({ lv: { ...aktuell, bytes: r.daten, stand: r.stand, basis: lv.lv } });
      }
      log.info('LV gespeichert', lv.datei.pfad);
      return true;
    };
    const ergebnis = speicherKette.then(lauf);
    speicherKette = ergebnis.catch(() => undefined);
    return schreibend(ergebnis);
  },
  async lvAngabenZuordnen(von) {
    const lv = get().lv;
    if (!lv) return;
    const pfad = lv.datei.pfad;
    const mitNachtraegen = lv.format === 'aslv' && !lv.lv.nachtraege.length && !lv.basis.nachtraege.length;
    await get().avaAendern((a) => lvAngabenZuordnen(a, lv.gewerk, von, pfad, mitNachtraegen));
    // Nachträge einer .aslv führt das offene LV mit – ohne Schritt im Verlauf, die LV-Datei ändert sich dadurch nicht
    const { lv: offen, projekt } = get();
    if (!mitNachtraegen || !projekt || offen?.datei.pfad !== pfad || offen.lv.nachtraege.length) return;
    const nachtraege = nachtraegeVon(projekt.ava.nachtraege, lv.gewerk, pfad);
    if (!nachtraege.length) return;
    // derselbe Stand bleibt dasselbe Objekt – „geändert“ und Rückgängig vergleichen gegen den gespeicherten
    const basis: Lv = { ...offen.basis, nachtraege };
    const mit = (l: Lv): Lv => (l === offen.basis ? basis : { ...l, nachtraege });
    set({ lv: { ...offen, basis, nachtraegeInDatei: nachtraegeInDatei(projekt.ava.nachtraege, lv.gewerk, pfad, offen.bytes), lv: mit(offen.lv), ...verlaufAbbilden(offen, mit) } });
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
        await get().neuLaden();
        const r = await fs.lies(projekt.ordner, pfad);
        const datei: LvDatei = { pfad, name: dateiname(pfad), groesse: daten.length, geaendert: r?.stand.geaendert ?? 0, archiv: false, format };
        await get().lvOeffnen(gewerk, datei);
      })(),
    );
  },
  kontext() {
    const { fs, projekt, einstellungen } = get();
    if (!projekt) return null;
    return { fs, ordner: projekt.ordner, oap: projekt.oap, meta: projekt.meta, namensschema: projekt.namensschema, projektName: projekt.name, e: einstellungen };
  },
}));

/** Gewerkordner zu einer Kennung */
export const gewerkOrdner = (p: OffenesProjekt | null, kennung: string) => p?.struktur?.gewerke.find((g) => g.kennung === kennung) ?? null;

// Speicherort der Einstellungen gewechselt (auch in einem anderen Fenster) bzw. Netzlaufwerk weg oder wieder da: neu
// lesen – sonst schriebe das nächste Speichern den alten Stand über die Einstellungen am neuen Ort
konfigNeuLesen(() => void useAva.getState().einstellungenLaden());

// Zwischenspeicher: ungespeicherte Änderungen wenige Sekunden nach der letzten Änderung lokal sichern; gespeichert
// (oder zurück auf den Stand der Datei), wird der Zwischenstand gelöscht
const zwischenstandSichern = verzoegertesSchreiben(async () => {
  const { lv, projekt } = useAva.getState();
  if (!lv || !projekt || !lvGeaendert(lv)) return;
  await zwischenstandSchreiben({ ordner: projekt.ordner, pfad: lv.datei.pfad, zeit: new Date().toISOString(), dateiStand: lv.stand, lv: lv.lv });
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
  if (alt && altOrdner && lvGeaendert(alt) && (!o || o.datei.pfad !== alt.datei.pfad || ordner !== altOrdner)) void zwischenstandLoeschen(altOrdner, alt.datei.pfad);
  if (!o || !ordner) return;
  if (lvGeaendert(o)) zwischenstandSichern.planen();
  else if (vorher.lv && vorher.lv.datei.pfad === o.datei.pfad && lvGeaendert(vorher.lv)) void zwischenstandLoeschen(ordner, o.datei.pfad);
});
// Ablage, Rechnungsmuster und LV-Namen stellen die zentralen Einstellungen ein – nach einer Änderung neu lesen
konfigBeobachten('ava', () => void useAva.getState().einstellungenLaden());
