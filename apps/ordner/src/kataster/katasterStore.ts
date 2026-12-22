/**
 * Katasterpläne in ATLAS (Projektordner): Einstellungen (QGIS-Vorlage, Pläne, Ablage, Dateiname – für alle im Büro im
 * gemeinsamen Konfigurationsordner, Bereich „kataster“), der Pfad zu qgis_process (je Rechner) und der Export für ein
 * Projekt: Koordinaten und Kopfangaben aus der Projektdatei (.oap), die QGIS-Vorlage des Projekts ebenfalls dort.
 *
 * Früher Teil von PERMIO (Formulare) – dessen Einstellungen (Bereich „formulare“, Eintrag „kataster“) werden beim ersten Laden
 * übernommen.
 */

import { create } from 'zustand';
import { APP_NAMEN } from '@core/appNamen';
import { datumText } from '@core/datum';
import { lokaleUebernahmeAnmelden, lokaleUebernahmeEntscheiden, lokaleUebernahmeErledigt, lokaleUebernahmenAusfuehren } from '@core/einstellungen/lokaleUebernahme';
import { pfadText, pfadWerteLaden } from '@core/einstellungen/pfade';
import { phaseQuelle, projektPlanphase } from '@core/planphase';
import { artDerFassung } from '@core/fassung';
import { openFileWithPath } from '@core/platform/files';
import { konfigAendern, konfigBeobachten, konfigLesen, konfigNeuLesen, rechnerAendern, rechnerLaden } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { lokalText } from '@core/platform/lokal';
import { dateiname } from '@core/platform/pfade';
import type { GeladeneProjektdatei, ProjektordnerZugriff } from '@core/platform/projektordner';
import { projektdateiDateiSetzen, projektdateiLaden, tauriProjektordner, verbinde } from '@core/platform/projektordner';
import { projektAblageVon } from '@core/projektAblage';
import { fragen } from '@core/ui/Rueckfrage';
import type { KatasterEinstellungen, KatasterPlan, PlanArt, VorlageInfo } from './kataster';
import {
  auftragBauen,
  ergebnisseLesen,
  fehlerAuszug,
  katasterAus,
  katasterZielpfad,
  neueKennung,
  planBeschriftung,
  planDateiname,
  planFehler,
  VORGABE_KATASTER,
  vorlageLesen,
  type Namensteile,
} from './kataster';
import type { QgisZugriff } from './qgis';
import { tauriQgis } from './qgis';
import skript from './katasterexport.py?raw';

const log = logger('kataster');

/** Bereich im gemeinsamen Konfigurationsordner */
export const KATASTER_BEREICH = 'kataster';
/** Pfad zu qgis_process: bis 0.44 im Browser-Speicher, jetzt bei den Angaben zu diesem Rechner (Bereich „rechner“) */
const PROGRAMM = 'projektordner:qgis-programm';
/** früher in PERMIO */
const PROGRAMM_ALT = 'formulare:qgis-programm';
/** zentrale Einstellung „Antragsordner“ (Pfade und Benennung, gemeinsam mit PERMIO) */
export const ANTRAGSORDNER_EINSTELLUNG = 'ablage.permio.antragsordner';
/** wenn die Einstellung leer oder unbrauchbar ist: die Vorgabe */
const ANTRAGSORDNER_VORGABE = 'TÖB';

/**
 * Ordner der Anträge im Projektordner – aus der zentralen Einstellung (Vorgabe „TÖB“), als relativer Pfad mit „/“:
 * Rückstriche werden zu „/“, leere Teile, „.“ und „..“ sowie ein Laufwerk („C:“) entfallen – der Ordner bleibt im
 * Projektordner. `abweichend` ist der Antragsordner, den PERMIO für dieses Projekt in der Projektdatei führt; er geht
 * der Einstellung des Büros vor.
 */
export function antragsordner(wert: string = pfadText(ANTRAGSORDNER_EINSTELLUNG), abweichend?: string): string {
  const relativ = (pfad: string) =>
    pfad
      .split(/[\\/]+/)
      .map((t) => t.trim())
      .filter((t, i) => t && t !== '.' && t !== '..' && !(i === 0 && /^[a-z]:$/i.test(t)))
      .join('/');
  return relativ(abweichend ?? '') || relativ(wert) || ANTRAGSORDNER_VORGABE;
}

/** früher im Browser-Speicher hinterlegter Pfad (bleibt dort stehen) */
const programmAlt = () => lokalText(PROGRAMM, { alt: [PROGRAMM_ALT] })?.trim() || undefined;
const UEBERNAHME = 'qgis-programm';
lokaleUebernahmeAnmelden<string>({ id: UEBERNAHME, titel: `QGIS-Pfad von ${APP_NAMEN.ordner.name}`, bereich: 'rechner', feld: ['qgis'], alt: programmAlt });

const fehlertext = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Ergebnis je Plan nach dem Export */
export interface PlanAusgang {
  id: string;
  name: string;
  ok: boolean;
  /** relativer Pfad im Projektordner */
  datei?: string;
  fehler?: string;
}

/** QGIS-Vorlage in der Projektdatei (.oap) */
export interface ProjektVorlage {
  name: string;
  datum: string;
  daten: Uint8Array;
}

/** Das Projekt, für das exportiert wird */
export interface KatasterProjekt {
  /** Projektordner (vollständiger Pfad) */
  basis: string;
  name: string;
  /** Projektdatei; null = keine gefunden */
  oap: GeladeneProjektdatei | null;
}

export interface KatasterState {
  /** Zugriff auf die Projektordner und QGIS (Tests: im Speicher) */
  fs: ProjektordnerZugriff;
  qgis: QgisZugriff;
  einstellungen: KatasterEinstellungen;
  /** die Einstellungen sind gelesen – vorher wird nichts geschrieben */
  geladen: boolean;
  /** Lesen der Einstellungen gescheitert: der Grund (angezeigt werden die zuletzt gültigen bzw. die Vorgaben) */
  ladeFehler: string | null;
  /** die letzte Änderung wurde nicht gespeichert: der Grund – angezeigt wird wieder der gespeicherte Stand */
  speicherFehler: string | null;
  /** Pfad zu qgis_process auf diesem Rechner */
  programm: string;
  /** globale Vorlage, ausgelesen (Layouts, Themen) */
  vorlageInfo: { pfad: string; info: VorlageInfo | null; fehler: string | null } | null;
  /** Projekt des Exports (Dialog offen) */
  projekt: KatasterProjekt | null;
  /** laufender Export */
  laeuft: boolean;
  /** letztes Ergebnis */
  ausgang: { plaene: PlanAusgang[]; meldung: string | null } | null;

  laden: () => Promise<void>;
  aendern: (patch: Partial<KatasterEinstellungen>) => Promise<void>;
  planAendern: (id: string, patch: Partial<KatasterPlan>) => Promise<void>;
  planHinzufuegen: (art: PlanArt) => Promise<void>;
  planEntfernen: (id: string) => Promise<void>;
  planVerschieben: (id: string, richtung: -1 | 1) => Promise<void>;
  vorgabenWiederherstellen: () => Promise<void>;
  /** Pfad zu qgis_process frisch lesen (Angaben zu diesem Rechner; einen früher hinterlegten übernehmen) */
  programmLaden: () => Promise<void>;
  programmSetzen: (pfad: string) => void;
  programmSuchen: () => Promise<string[]>;
  vorlageWaehlen: () => Promise<void>;
  vorlageInfoLaden: () => Promise<void>;
  /** Projekt für den Export wählen: Projektdatei lesen; null schließt. Nur der letzte Aufruf zählt – ein spätes Ergebnis eines früheren (nach dem Schließen bzw. einem anderen Projekt) wird verworfen */
  projektWaehlen: (basis: string | null, name?: string) => Promise<void>;
  /** QGIS-Vorlage der Projektdatei (oder null) */
  projektVorlage: () => ProjektVorlage | null;
  /** Vorlage der Projektdatei durch die globale ersetzen (bzw. erstmals hineinlegen) */
  projektVorlageAktualisieren: () => Promise<boolean>;
  /** Ausgelesene Vorlage der Projektdatei */
  projektVorlageInfo: () => VorlageInfo | null;
  /** Zielordner relativ zum Projektordner; null = kein aktiver Antrag für die Ablage „Antrag“ */
  zielOrdner: () => string | null;
  /** Werte der Variablen in Dateiname und Ablageordner (Projektdatei, aktiver Antrag, heute) */
  namensteile: () => Namensteile;
  /** Pläne exportieren; liefert das Ergebnis je Plan (leer bei Abbruch) */
  exportieren: (ids: string[]) => Promise<PlanAusgang[]>;
  ausgangSchliessen: () => void;
}

/** ausgelesene Vorlagen je Inhalt (Projektdatei) */
const infoCache = new WeakMap<Uint8Array, VorlageInfo | null>();

export const useKataster = create<KatasterState>()((set, get) => {
  /** Laufkennung von projektWaehlen: jeder Aufruf (auch null) macht frühere, noch lesende ungültig */
  let projektLauf = 0;
  /** Änderung als Funktion: liefert nur die geänderten Felder zum jeweils gültigen Stand (ohne Nebenwirkungen) */
  type Aenderung = (e: KatasterEinstellungen) => Partial<KatasterEinstellungen>;
  /** zählt Änderungen des Pfads zu qgis_process; ein Lesen, das davor begann, ist überholt */
  let programmNr = 0;
  let programmSchreiben: Promise<void> = Promise.resolve();
  /** gespeicherter Stand und die Änderungen, deren Schreiben noch läuft – angezeigt wird beides zusammen */
  let gespeichert: KatasterEinstellungen | null = null;
  const laufend: Aenderung[] = [];
  /** zählt beendete Schreibvorgänge – ein Lesen, das davor begann, ist überholt */
  let geschrieben = 0;
  const zeigen = (stand: KatasterEinstellungen) => {
    gespeichert = stand;
    set({ einstellungen: laufend.reduce((e, f) => ({ ...e, ...f(e) }), stand) });
  };
  /**
   * Änderung speichern: frisch lesen und nur die geänderten Felder eintragen – was ein anderer Rechner inzwischen geändert
   * hat, bleibt. Scheitert es, gilt wieder der gespeicherte Stand, und `speicherFehler` nennt den Grund.
   */
  const speichern = async (aenderung: Aenderung) => {
    if (!get().geladen) await get().laden();
    if (!get().geladen) {
      set({ speicherFehler: 'Änderung nicht gespeichert: Die Einstellungen der Katasterpläne ließen sich nicht lesen.' });
      return;
    }
    if (!laufend.length) gespeichert = get().einstellungen;
    laufend.push(aenderung);
    set({ einstellungen: { ...get().einstellungen, ...aenderung(get().einstellungen) } });
    let neu: KatasterEinstellungen | null = null;
    let fehler: string | null = null;
    try {
      neu = katasterAus(await konfigAendern(KATASTER_BEREICH, (roh) => ({ ...((roh ?? {}) as Record<string, unknown>), ...aenderung(katasterAus(roh)) })));
    } catch (err) {
      fehler = `Änderung nicht gespeichert: ${fehlertext(err)}`;
      log.warn(`Einstellungen der Katasterpläne nicht geschrieben: ${fehlertext(err)}`);
    }
    geschrieben++;
    laufend.splice(laufend.indexOf(aenderung), 1);
    set({ speicherFehler: fehler });
    zeigen(neu ?? gespeichert ?? get().einstellungen);
  };
  const plaeneSetzen = (f: (p: KatasterPlan[]) => KatasterPlan[]) => speichern((e) => ({ plaene: f(e.plaene) }));
  const fehlschlag = (text: string): PlanAusgang[] => {
    set({ ausgang: { plaene: [], meldung: text } });
    return [];
  };

  /** der eigentliche Export – `exportieren` sperrt vorher (gegen Doppelklick) und gibt die Sperre am Ende frei */
  const exportLauf = async (ids: string[]): Promise<PlanAusgang[]> => {
    const { fs, qgis, projekt } = get();
    if (!projekt) return [];
    const { basis, oap } = projekt;
    if (!oap) return fehlschlag('Keine Projektdatei (.oap) im Projektordner – dort stehen Koordinaten und QGIS-Vorlage des Projekts.');
    const meta = oap.projekt.meta;
    if (!meta.koordinaten) return fehlschlag('Für das Projekt sind keine Koordinaten gespeichert – bitte die Projektadresse in den Stammdaten speichern (die Koordinaten werden dabei abgefragt).');
    const programm = get().programm;
    if (!programm) return fehlschlag('Pfad zu qgis_process fehlt – bitte unter „Einrichtung → Katasterpläne“ wählen oder suchen lassen.');
    const plaene = get().einstellungen.plaene.filter((p) => ids.includes(p.id));
    if (!plaene.length) return fehlschlag('Bitte mindestens einen Plan wählen.');
    const ordner = get().zielOrdner();
    if (ordner === null) return fehlschlag('In der Projektdatei steht kein aktiver Antrag – bitte unter „Einrichtung → Katasterpläne“ einen festen Ordner für die Ablage wählen.');

    // Vorlage: die der Projektdatei; beim ersten Export die globale übernehmen
    if (!get().projektVorlage() && !(await get().projektVorlageAktualisieren())) return [];
    const vorlage = get().projektVorlage();
    if (!vorlage) return fehlschlag('Die QGIS-Vorlage der Projektdatei ist nicht lesbar.');
    const info = get().projektVorlageInfo();
    const falsch = plaene.flatMap((p) => planFehler(p, info).map((t) => `${p.name}: ${t}`));
    if (falsch.length) return fehlschlag(`Pläne passen nicht zur QGIS-Vorlage des Projekts: ${falsch.join(' ')}`);

    const teile = get().namensteile();
    const relativ = new Map(plaene.map((p) => [p.id, `${ordner ? `${ordner}/` : ''}${planDateiname(get().einstellungen.dateiname, p, teile)}`]));

    // zwei Pläne mit demselben Dateinamen (etwa ohne {Name} im Dateinamen): vorher melden statt nach dem Rechnen scheitern
    const gleich = new Map<string, KatasterPlan[]>();
    for (const p of plaene) {
      const k = relativ.get(p.id)!.toLowerCase();
      gleich.set(k, [...(gleich.get(k) ?? []), p]);
    }
    const doppelt = [...gleich.values()].filter((ps) => ps.length > 1);
    if (doppelt.length)
      return fehlschlag(
        `Mehrere Pläne bekämen denselben Dateinamen: ${doppelt.map((ps) => `„${relativ.get(ps[0].id)!.split('/').pop()}“ (${ps.map((p) => p.name).join(', ')})`).join('; ')}. Bitte {Name} in den Dateinamen der Einstellungen aufnehmen oder nur einen dieser Pläne wählen.`,
      );

    // Vorhandene Dateien: überspringen oder mit neuem Namen ablegen – im Projektordner wird nichts überschrieben
    // (nur auflisten, nicht lesen; ist der Projektordner nicht erreichbar, gleich melden statt erst nach dem Rechnen)
    const tiefe = Math.max(...[...relativ.values()].map((r) => r.split('/').length));
    let belegteDateien: Set<string>;
    try {
      belegteDateien = new Set((await fs.liste(basis, tiefe)).map((e) => e.pfad.toLowerCase()));
    } catch (e) {
      return fehlschlag(`Der Projektordner ließ sich nicht prüfen: ${fehlertext(e)}`);
    }
    const da = (rel: string) => belegteDateien.has(rel.toLowerCase());
    const vorhanden = plaene.filter((p) => da(relativ.get(p.id)!));
    let auswahl = plaene;
    if (vorhanden.length) {
      const antwort = await fragen({
        titel: `${vorhanden.length === 1 ? 'Eine Datei gibt' : `${vorhanden.length} Dateien gibt`} es schon`,
        text: `${vorhanden.map((p) => relativ.get(p.id)).join('\n')}\n\nVorhandene Dateien werden nicht überschrieben.`,
        knoepfe: [
          { id: 'abbrechen', label: 'Abbrechen' },
          { id: 'ueberspringen', label: 'Vorhandene überspringen' },
          { id: 'neu', label: 'Mit neuem Namen ablegen', art: 'primary' },
        ],
      });
      if (antwort === 'ueberspringen') auswahl = plaene.filter((p) => !vorhanden.includes(p));
      else if (antwort === 'neu') {
        // Namen, die schon ein Plan dieses Laufs bekommt, sind ebenfalls belegt
        const belegt = new Set([...relativ.values()].map((r) => r.toLowerCase()));
        for (const p of vorhanden) {
          const alt = relativ.get(p.id)!;
          const punkt = alt.lastIndexOf('.');
          for (let i = 2; ; i++) {
            const kandidat = `${alt.slice(0, punkt)} (${i})${alt.slice(punkt)}`;
            if (!belegt.has(kandidat.toLowerCase()) && !da(kandidat)) {
              relativ.set(p.id, kandidat);
              belegt.add(kandidat.toLowerCase());
              break;
            }
          }
        }
      } else return [];
      if (!auswahl.length) return [];
    }

    const kopf = { titel: meta.vorhaben?.trim() || oap.projekt.name, kennung: teile.kuerzel, strasse: meta.adresse?.strasse ?? '', ort: meta.adresse?.ort ?? '', plz: meta.adresse?.plz ?? '' };
    const mitBeschriftung = auswahl.map((p) => ({ ...p, beschriftung: planBeschriftung(p.beschriftung, p, teile) }));
    const auftrag = auftragBauen(mitBeschriftung, meta.koordinaten, kopf, (p) => verbinde(basis, relativ.get(p.id)!));
    set({ ausgang: null });
    let ausgang: PlanAusgang[] = [];
    let meldungText: string | null = null;
    try {
      log.info(`${projekt.name}: Katasterpläne ${auswahl.map((p) => p.name).join(', ')} mit ${programm}`);
      const r = await qgis.ausfuehren({ programm, skript, auftrag, vorlage: vorlage.daten, vorlageName: vorlage.name });
      const ergebnisse = ergebnisseLesen(r.ausgabe);
      ausgang = auswahl.map((p) => {
        const e = ergebnisse.find((x) => x.id === p.id);
        const abgelegt = r.abgelegt.find((x) => x.id === p.id);
        if (e?.ok && abgelegt?.datei) return { id: p.id, name: p.name, ok: true, datei: relativ.get(p.id) };
        return { id: p.id, name: p.name, ok: false, fehler: abgelegt?.fehler ?? e?.fehler ?? 'QGIS hat den Plan nicht erzeugt' };
      });
      if (!ergebnisse.length) meldungText = `QGIS ist ohne Ergebnis beendet (Code ${r.code}).${fehlerAuszug(r.fehler, r.ausgabe) ? `\n${fehlerAuszug(r.fehler, r.ausgabe)}` : ''}`;
      for (const x of ausgang) {
        if (x.ok) log.info(`${x.name}: ${x.datei}`);
        else log.warn(`${x.name}: ${x.fehler}`);
      }
    } catch (e) {
      meldungText = `QGIS konnte nicht gestartet werden: ${fehlertext(e)}`;
      ausgang = auswahl.map((p) => ({ id: p.id, name: p.name, ok: false, fehler: 'nicht ausgeführt' }));
    }
    set({ ausgang: { plaene: ausgang, meldung: meldungText } });
    return ausgang;
  };

  return {
    fs: tauriProjektordner,
    qgis: tauriQgis,
    einstellungen: structuredClone(VORGABE_KATASTER),
    geladen: false,
    ladeFehler: null,
    speicherFehler: null,
    programm: '',
    vorlageInfo: null,
    projekt: null,
    laeuft: false,
    ausgang: null,

    laden: async () => {
      try {
        let roh: unknown;
        let stand: number;
        // während des Lesens gespeichert: der gelesene Stand ist überholt
        do {
          stand = geschrieben;
          roh = await konfigLesen(KATASTER_BEREICH);
          if (!roh) {
            // früher in PERMIO: einmalig übernehmen
            const alt = (((await konfigLesen('formulare')) ?? {}) as Record<string, unknown>).kataster;
            if (alt) {
              roh = alt;
              try {
                // hat ein anderer Rechner sie inzwischen angelegt, gelten seine
                roh = await konfigAendern(KATASTER_BEREICH, (da) => (da ?? alt) as Record<string, unknown>);
                log.info('Einstellungen der Katasterpläne aus PERMIO (Formulare) übernommen');
              } catch (e) {
                // nicht schreibbar (Notbetrieb): sie gelten trotzdem, übernommen wird beim nächsten Laden
                log.warn(`Einstellungen der Katasterpläne aus PERMIO nicht übernommen: ${fehlertext(e)}`);
              }
            }
          }
        } while (stand !== geschrieben);
        zeigen(katasterAus(roh));
        set({ geladen: true, ladeFehler: null });
      } catch (e) {
        log.warn(`Einstellungen der Katasterpläne nicht lesbar: ${fehlertext(e)}`);
        set({ ladeFehler: `Einstellungen nicht lesbar: ${fehlertext(e)}` });
      }
      await Promise.all([get().vorlageInfoLaden(), get().programmLaden()]);
    },
    aendern: async (patch) => {
      await speichern(() => patch);
      if ('vorlage' in patch) await get().vorlageInfoLaden();
    },
    planAendern: (id, patch) => plaeneSetzen((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p))),
    planHinzufuegen: (art) =>
      plaeneSetzen((ps) => [
        ...ps,
        {
          id: neueKennung(ps),
          name: art === 'pdf' ? 'Neuer Plan' : 'Neue DXF',
          art,
          aktiv: true,
          layout: '',
          karte: '',
          thema: '',
          massstab: 1000,
          ...(art === 'dxf' ? { breite: 200, hoehe: 200 } : {}),
          dpi: 300,
          stil: 'symbollayer',
          beschriftungen: art === 'pdf',
          beschriftung: '',
        },
      ]),
    planEntfernen: (id) => plaeneSetzen((ps) => ps.filter((p) => p.id !== id)),
    planVerschieben: (id, richtung) =>
      plaeneSetzen((ps) => {
        const i = ps.findIndex((p) => p.id === id);
        const j = i + richtung;
        if (i < 0 || j < 0 || j >= ps.length) return ps;
        const neu = [...ps];
        [neu[i], neu[j]] = [neu[j], neu[i]];
        return neu;
      }),
    vorgabenWiederherstellen: () => plaeneSetzen(() => structuredClone(VORGABE_KATASTER.plaene)),
    programmLaden: async () => {
      const nr = programmNr;
      await programmSchreiben;
      try {
        await lokaleUebernahmenAusfuehren();
        const { qgis } = await rechnerLaden();
        // im Notbetrieb ruht die Übernahme: bis dahin gilt der früher hinterlegte Pfad
        const programm = qgis || (lokaleUebernahmeErledigt(UEBERNAHME) ? '' : (programmAlt() ?? ''));
        // inzwischen hier geändert: das Gelesene ist überholt
        if (nr === programmNr) set({ programm });
      } catch (e) {
        log.warn(`Pfad zu qgis_process nicht lesbar: ${fehlertext(e)}`);
      }
    },
    programmSetzen: (pfad) => {
      const qgis = pfad.trim();
      programmNr++;
      set({ programm: qgis });
      programmSchreiben = programmSchreiben.then(async () => {
        try {
          await rechnerAendern({ qgis });
          // bewusst gewählt bzw. geleert: der früher hinterlegte Pfad meldet sich nicht mehr
          await lokaleUebernahmeEntscheiden(UEBERNAHME, 'gemeinsam');
        } catch (e) {
          set({ speicherFehler: `Pfad zu qgis_process nicht gespeichert: ${fehlertext(e)}` });
        }
      });
    },
    programmSuchen: async () => {
      const gefunden = await get().qgis.suchen();
      if (gefunden.length && !get().programm) get().programmSetzen(gefunden[0]);
      return gefunden;
    },
    vorlageWaehlen: async () => {
      const d = await openFileWithPath({ filterName: 'QGIS-Projekt', extensions: ['qgz', 'qgs'], defaultDir: null });
      if (!d?.pfad) return;
      await get().aendern({ vorlage: d.pfad });
    },
    vorlageInfoLaden: async () => {
      const pfad = get().einstellungen.vorlage;
      if (!pfad) {
        set({ vorlageInfo: null });
        return;
      }
      try {
        const bytes = await get().qgis.dateiLesen(pfad);
        if (!bytes) throw new Error('Datei nicht gefunden');
        set({ vorlageInfo: { pfad, info: vorlageLesen(bytes), fehler: null } });
      } catch (e) {
        set({ vorlageInfo: { pfad, info: null, fehler: fehlertext(e) } });
      }
    },

    projektWaehlen: async (basis, name) => {
      const kennung = ++projektLauf;
      if (!basis) {
        set({ projekt: null, ausgang: null });
        return;
      }
      let oap: GeladeneProjektdatei | null = null;
      try {
        // mit der Projektdatei auch die zentralen Pfade (Antragsordner für die Ablage im Dialog)
        [oap] = await Promise.all([projektdateiLaden(get().fs, basis), pfadWerteLaden().catch(() => undefined)]);
      } catch (e) {
        log.warn(`${basis}: Projektdatei nicht lesbar: ${fehlertext(e)}`);
      }
      // inzwischen geschlossen oder ein anderes Projekt gewählt: dieses Ergebnis ist überholt
      if (kennung !== projektLauf) return;
      set({ projekt: { basis, name: name ?? dateiname(basis), oap }, ausgang: null });
    },

    projektVorlage: () => {
      const o = get().projekt?.oap;
      const d = o?.projekt.dateien?.find((x) => x.art === 'qgis');
      return d ? { name: d.name, datum: d.datum, daten: d.daten } : null;
    },
    projektVorlageInfo: () => {
      const v = get().projektVorlage();
      if (!v) return null;
      if (!infoCache.has(v.daten)) {
        try {
          infoCache.set(v.daten, vorlageLesen(v.daten));
        } catch {
          infoCache.set(v.daten, null);
        }
      }
      return infoCache.get(v.daten) ?? null;
    },
    projektVorlageAktualisieren: async () => {
      const p = get().projekt;
      const pfad = get().einstellungen.vorlage;
      if (!p?.oap) {
        fehlschlag('Keine Projektdatei (.oap) im Projektordner – die QGIS-Vorlage wird dort abgelegt.');
        return false;
      }
      if (!pfad) {
        fehlschlag('Keine QGIS-Vorlage gewählt – bitte unter „Einrichtung → Katasterpläne“ festlegen.');
        return false;
      }
      try {
        const daten = await get().qgis.dateiLesen(pfad);
        if (!daten) throw new Error(`${pfad}: Datei nicht gefunden`);
        vorlageLesen(daten); // ist es ein QGIS-Projekt?
        const name = dateiname(pfad);
        await projektdateiDateiSetzen(get().fs, p.basis, p.oap.pfad, { id: `qgis-${Date.now().toString(36)}`, name, art: 'qgis', datum: datumText(new Date()) }, daten);
        log.info(`${p.oap.pfad}: QGIS-Vorlage ${pfad} übernommen`);
        await get().projektWaehlen(p.basis, p.name);
        return true;
      } catch (e) {
        fehlschlag(`QGIS-Vorlage nicht in die Projektdatei übernommen: ${fehlertext(e)}`);
        return false;
      }
    },

    namensteile: () => {
      const projekt = get().projekt;
      const oap = projekt?.oap?.projekt;
      const meta = oap?.meta;
      return {
        kuerzel: meta?.projektcode?.trim() || projekt?.name || '',
        art: meta?.antrag ? artDerFassung(meta.antrag.name) : '',
        datum: new Date(),
        kurzname: meta?.kurzname,
        vorhaben: meta?.vorhaben,
        bearbeiter: meta?.bearbeiter,
        // Name und Leistungsphase nach dem Namensschema des Projekts, sonst dem des Büros
        phase: phaseQuelle(projektPlanphase(oap)),
      };
    },

    zielOrdner: () => {
      const e = get().einstellungen;
      const antrag = get().projekt?.oap?.projekt.meta.antrag?.name;
      if (e.ziel === 'antrag' || !e.zielpfad.trim()) {
        // der Name aus der .oap wird wie ein Platzhalter gesäubert: kein „/“, kein „..“, keine unzulässigen Zeichen
        const ordner = antrag ? katasterZielpfad('{Antrag}', antrag, get().namensteile()) : null;
        return ordner ? `${antragsordner(undefined, projektAblageVon(get().projekt?.oap?.projekt)?.antragsordner)}/${ordner}` : null;
      }
      return katasterZielpfad(e.zielpfad, antrag, get().namensteile());
    },

    exportieren: async (ids) => {
      // Sperre sofort setzen: ein Doppelklick startet sonst während der Dateiprüfung einen zweiten Lauf
      if (!get().projekt || get().laeuft) return [];
      set({ laeuft: true, ausgang: null });
      try {
        if (!get().geladen) await get().laden();
        // ohne die Einstellungen des Büros nicht mit den Vorgaben exportieren
        if (!get().geladen) return fehlschlag(get().ladeFehler ?? 'Die Einstellungen der Katasterpläne ließen sich nicht lesen.');
        // den Antragsordner frisch lesen – auf einem anderen Rechner kann er inzwischen geändert sein
        await pfadWerteLaden().catch(() => undefined);
        return await exportLauf(ids);
      } finally {
        set({ laeuft: false });
      }
    },
    ausgangSchliessen: () => set({ ausgang: null }),
  };
});

// Speicherort der Einstellungen gewechselt bzw. Netzlaufwerk weg oder wieder da: neu lesen
konfigNeuLesen(() => void useKataster.getState().laden());
// Ordner und Dateiname stellen die zentralen Einstellungen ein (Pfade und Benennung) – nach einer Änderung neu lesen
konfigBeobachten('kataster', () => void useKataster.getState().laden());
konfigBeobachten('rechner', () => void useKataster.getState().programmLaden());
