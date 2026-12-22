import { create } from 'zustand';
import type { AllgemeineEinstellungen, KonfigOrt } from '@core/platform/konfig';
import { vorDemSchliessen } from '@core/platform/rahmen';
import {
  allgemeinAendern,
  allgemeinAus,
  konfigAendern,
  konfigLesen,
  KonfigNichtErreichbar,
  konfigOrt,
  konfigBeobachten,
  konfigOrtBeobachten,
  konfigSchreibenWennUnveraendert,
  konfigStand,
  konfigVorWechsel,
  VORGABE_ALLGEMEIN,
} from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { lokalLesen, lokalSchreiben } from '@core/platform/lokal';
import { hatDateisystem, tauriDateisystem } from './dateisystem';
import type { Vorlage } from './plan';
import { ladeVorlagen } from './plan';
import type { Sicherung } from './sicherung';
import { SICHERUNGEN, sicherungenAus, sicherungenMit, sicherungsName } from './sicherung';
import type { Stammdaten } from './stammdaten';
import { leereStammdaten } from './stammdaten';
import type { Struktur } from './struktur';
import { alterOapPfad, ordnerAlsText, ordnerAusTextMitMeldungen, STANDARD, strukturAusJson } from './struktur';

const log = logger('einstellungen');

/**
 * Zustand des Tools. Die Einstellungen liegen im gemeinsamen Konfigurationsordner aller Apps:
 *   allgemein.json       Stammordner der Projekte, Ort neuer Projektdateien, Fotoordner (alle Apps)
 *   projektordner.json   Struktur (samt Vorlagen-Presets) und Vorlagenordner (dieses Tool)
 * projektordner.json wird nur geschrieben, wenn sie seit dem Lesen unverändert ist (sonst Meldung „von einem anderen
 * Rechner geändert“), und entprellt – nicht bei jeder einzelnen Änderung. Vor dem Ersetzen der Struktur entsteht eine
 * Sicherung (projektordner-sicherungen.json, siehe sicherung.ts).
 * Im lokalen Speicher bleiben nur das angefangene Formular für ein neues Projekt und – als Übergang – die
 * Einstellungen älterer Fassungen, die beim ersten Start in den Konfigurationsordner übernommen werden.
 */

const KEY = 'projektordner:zustand';
export const BEREICH = 'projektordner';

interface Lokal {
  stamm: Stammdaten;
  /** bis 0.2 lokal gespeichert – nur noch zum Übernehmen */
  struktur?: unknown;
  stammordner?: string;
  vorlagenordner?: string;
}

interface OrdnerState {
  stamm: Stammdaten;
  struktur: Struktur;
  vorlagenordner: string;
  allgemein: AllgemeineEinstellungen;
  /** Stammordner für neue Projekte: der erste der gemeinsamen Einstellungen */
  stammordner: string;
  /** wo die Einstellungen liegen (null im Browser bzw. bevor sie geladen sind) */
  konfig: KonfigOrt | null;
  konfigFehler: string | null;
  /**
   * das letzte Schreiben der Struktur (projektordner.json) ist gescheitert – Grund; bis zum nächsten gelungenen
   * Schreiben bzw. frischen Lesen sind die eigenen Änderungen nicht gespeichert. Getrennt von `konfigFehler`, das auch
   * gescheiterte allgemeine Einstellungen meldet.
   */
  strukturNichtGeschrieben: string | null;
  /** ausstehendes Schreiben der Struktur jetzt ausführen und ein gescheitertes erneut versuchen (Speichern auf Anfrage) */
  strukturSchreiben: () => Promise<void>;
  /** Dateien im Vorlagenordner (Desktop: aus `vorlagenordner` gelesen, Browser: über den Dateidialog gewählt) */
  vorlagen: Vorlage[];
  /** im Browser: Name des gewählten Vorlagenordners */
  vorlagenName: string;
  vorlagenFehler: string | null;
  vorlagenLaden: boolean;
  /** die Einstellungen sind aus dem Konfigurationsordner gelesen */
  geladen: boolean;
  /** Stand von projektordner.json beim letzten Lesen bzw. Schreiben (zum Erkennen fremder Änderungen) */
  konfigStandEigen: string | null;
  /** projektordner.json wurde inzwischen anderswo geändert: deren Inhalt; nichts wird geschrieben, bis entschieden ist */
  konflikt: { roh: unknown } | null;
  /** „Meine Fassung trotzdem speichern“ läuft (Sichern, Schreiben) – die Knöpfe des Konflikts sind solange gesperrt */
  konfliktLaeuft: boolean;
  /**
   * Die Struktur in projektordner.json ließ sich nicht lesen (z. B. Format einer neueren Fassung): der Grund. Angezeigt
   * wird solange die Vorgabe, geschrieben wird nichts (auch nicht das Ordnerschema für alle Apps), bis die Struktur
   * bewusst ersetzt wird (`strukturErsetzen` – vorher wird der unlesbare Inhalt gesichert).
   */
  strukturFehler: string | null;
  /** Rohinhalt von projektordner.json beim letzten Lesen bzw. Schreiben – Felder, die dieses Tool nicht kennt, bleiben beim Schreiben erhalten */
  rohEigen: Record<string, unknown>;
  /**
   * bei unlesbarer Struktur (`strukturFehler`): ihr Inhalt so, wie er in der Datei steht – ist projektordner.json gar
   * kein JSON-Objekt (z. B. eine Liste), der ganze Inhalt. Er kommt vor dem Ersetzen in die Sicherungen.
   */
  strukturRoh: unknown;
  /**
   * Textansicht der Ordnerliste (Struktur): gewählte Ansicht und der noch nicht übernommene Text samt dem Stand, von
   * dem er ausgeht – hier statt in der Ansicht, damit der Entwurf einen Wechsel der App-Ansicht übersteht (null = kein
   * Entwurf, der Text folgt der Struktur)
   */
  ordnerAnsicht: 'baum' | 'text';
  ordnerEntwurf: { text: string; basis: string } | null;
  setOrdnerAnsicht: (a: 'baum' | 'text') => void;
  setOrdnerEntwurf: (e: { text: string; basis: string } | null) => void;
  /**
   * den Entwurf der Textansicht als Ordnerliste übernehmen – wie jedes Ersetzen vorher gesichert, mit „Rückgängig“.
   * Liefert null, wenn übernommen (oder nichts offen), sonst den Grund, warum nicht (leere Liste); Fehler beim
   * Sichern bzw. Ersetzen werden geworfen.
   */
  ordnerEntwurfUebernehmen: () => Promise<string | null>;
  /** die Struktur vor der letzten Ersetzung („Rückgängig“) – entfällt mit der nächsten Änderung */
  rueckgaengig: { struktur: Struktur; text: string } | null;
  setStamm: (patch: Partial<Stammdaten>) => void;
  setStruktur: (s: Struktur) => void;
  /**
   * Struktur als Ganzes ersetzen (Vorgabe, Laden, Sicherung, Ordnerliste aus der Textansicht): vorher sichern,
   * „Rückgängig“ anbieten. Ohne Sicherung nur auf ausdrücklichen Wunsch (`sicherung: false`); eine unlesbare Struktur
   * (`strukturFehler`) wird immer gesichert. `neu` als Funktion: gebildet aus dem Stand beim Ersetzen – was sich während
   * des Sicherns sonst an der Struktur geändert hat, bleibt.
   */
  strukturErsetzen: (neu: Struktur | ((jetzt: Struktur) => Struktur), grund: string, optionen?: { sicherung?: boolean }) => Promise<void>;
  /**
   * die letzte Ersetzung zurücknehmen – ist die Struktur gerade nicht lesbar (nach „Neu laden“ einer fremden Fassung),
   * über `strukturErsetzen`: der unlesbare Inhalt wird gesichert, die Sperre aufgehoben
   */
  strukturRueckgaengig: () => Promise<void>;
  /** Sicherungen der Struktur im Konfigurationsordner, neueste zuerst */
  sicherungenLesen: () => Promise<Sicherung[]>;
  /** anstehendes Schreiben sofort ausführen (statt nach der Wartezeit) */
  speichernJetzt: () => Promise<void>;
  /** projektordner.json frisch lesen (beim Wechsel in Einstellungen bzw. Vorlagen) – fremde Änderungen übernehmen */
  neuLesen: () => Promise<void>;
  /** Konflikt lösen: die andere Fassung laden oder die eigene trotzdem speichern (die andere kommt vorher in die Sicherungen) */
  konfliktLoesen: (wie: 'neu-laden' | 'meine') => Promise<void>;
  setStammordner: (p: string) => void;
  setVorlagenordner: (p: string) => void;
  setAllgemein: (patch: Partial<AllgemeineEinstellungen>) => void;
  /**
   * Einstellungen aus dem Konfigurationsordner laden (beim Start und nach jedem Wechsel des Orts bzw. Zustands). Noch
   * nicht gespeicherte eigene Änderungen (Struktur, Vorlagenordner) bleiben dabei erhalten: Sie werden am neuen Ort
   * geschrieben, sobald das geht, bzw. als Konflikt gemeldet, wenn dort inzwischen etwas anderes steht.
   */
  konfigLaden: () => Promise<void>;
  /** Desktop: Vorlagenordner (neu) einlesen */
  ladeVorlagen: () => Promise<void>;
  /** Browser: über den Dateidialog gewählter Vorlagenordner */
  setVorlagenImBrowser: (name: string, vorlagen: Vorlage[]) => void;
  /** Formular für das nächste Projekt leeren; Bearbeiter bleibt */
  neuesProjekt: () => void;
}

function ladeLokal(): Lokal {
  return lokalLesen(KEY, (roh) => {
    const o = alsObjekt(roh) as Partial<Lokal>;
    return { ...o, stamm: { ...leereStammdaten(), ...(o.stamm ?? {}) } };
  });
}

/** Rohinhalt als Objekt (sonst leer) */
const alsObjekt = (roh: unknown): Record<string, unknown> => (roh && typeof roh === 'object' && !Array.isArray(roh) ? (roh as Record<string, unknown>) : {});

const strukturAus = (roh: unknown): Struktur => {
  try {
    return roh ? strukturAusJson(JSON.stringify(roh)) : STANDARD;
  } catch {
    return STANDARD;
  }
};

const lokal = ladeLokal();
// bis die gemeinsamen Einstellungen geladen sind: was ältere Fassungen lokal gespeichert haben
const anfang = {
  struktur: strukturAus(lokal.struktur),
  vorlagenordner: typeof lokal.vorlagenordner === 'string' ? lokal.vorlagenordner : '',
  allgemein: { ...VORGABE_ALLGEMEIN, projekte: lokal.stammordner ? [lokal.stammordner] : [] },
};

const fehlertext = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Anfang der Meldung, wenn Einstellungen nicht gespeichert wurden – nach dem nächsten gelungenen Speichern entfällt sie */
export const NICHT_GESPEICHERT = 'Einstellungen nicht gespeichert';
/** Textansicht: eine leere Ordnerliste übernimmt sie nicht */
export const LEERE_ORDNERLISTE = 'Die Liste enthält keinen Ordner – die bisherige Struktur bleibt bestehen. Eine leere Liste übernimmt die Textansicht nicht; alle Ordner löschen geht im Baum.';

/** so lange nach der letzten Änderung wird projektordner.json geschrieben */
export const SPEICHERN_NACH_MS = 400;

/** Felder der Struktur, die dieses Tool selbst schreibt – alle übrigen (von neueren Fassungen) bleiben unverändert */
const STRUKTUR_FELDER = new Set(['name', 'nummernschema', 'ordnername', 'dateischema', 'ordner', 'vorlagenname', 'presets', 'bausteine']);

/**
 * Inhalt von projektordner.json lesen. Lässt sich die Struktur nicht lesen, gilt nicht still die Vorgabe als gespeichert:
 * `strukturFehler` nennt den Grund und sperrt das Schreiben (siehe dort).
 */
const eigenAus = (roh: unknown) => {
  const eigen = alsObjekt(roh);
  let struktur = STANDARD;
  let fehler: string | null = roh != null && roh !== eigen ? 'kein JSON-Objekt' : null;
  if (!fehler && eigen.struktur != null) {
    try {
      struktur = strukturAusJson(JSON.stringify(eigen.struktur));
    } catch (e) {
      fehler = fehlertext(e);
    }
  }
  return {
    struktur,
    vorlagenordner: typeof eigen.vorlagenordner === 'string' ? eigen.vorlagenordner : '',
    rohEigen: eigen,
    // frisch gelesen: was vorher nicht geschrieben werden konnte, ist ersetzt
    strukturNichtGeschrieben: null,
    // kein JSON-Objekt: der ganze Inhalt (rohEigen ist dann leer), sonst die unlesbare Struktur
    strukturRoh: fehler ? (roh === eigen ? eigen.struktur : roh) : null,
    strukturFehler: fehler
      ? `Die Struktur in projektordner.json lässt sich nicht lesen (${fehler}). Angezeigt wird die Vorgabe; Bearbeiten ist gesperrt und gespeichert wird nichts, bis Sie die Struktur bewusst ersetzen – mit „Angezeigte Struktur übernehmen …“, über „Struktur laden …“, eine Sicherung oder „Vorgabe wiederherstellen …“. Der bisherige Inhalt wird dann vorher gesichert.`
      : null,
  };
};

/** zu schreibender Inhalt: der Rohinhalt mit der eigenen Struktur und dem Vorlagenordner – unbekannte Felder bleiben */
const eigenesMit = (roh: Record<string, unknown>, struktur: Struktur, vorlagenordner: string) => {
  const fremd = Object.fromEntries(Object.entries(alsObjekt(roh.struktur)).filter(([k]) => !STRUKTUR_FELDER.has(k)));
  return { ...roh, struktur: { ...fremd, ...struktur }, vorlagenordner };
};

export const useOrdner = create<OrdnerState>()((set, get) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let schreiben: Promise<void> = Promise.resolve();
  /** angestoßene, noch nicht beendete Schreibvorgänge der Struktur */
  let schreibtGerade = 0;
  /** jetzt schreiben – nur, wenn die Datei seit dem Lesen unverändert ist; sonst Konflikt melden */
  const jetztSpeichern = (): Promise<void> => {
    schreibtGerade++;
    schreiben = schreiben.then(async () => {
      const { struktur, vorlagenordner, konfigStandEigen, konflikt, strukturFehler, rohEigen } = get();
      if (konflikt || strukturFehler) return;
      try {
        const wert = eigenesMit(rohEigen, struktur, vorlagenordner);
        const r = await konfigSchreibenWennUnveraendert(BEREICH, wert, konfigStandEigen);
        if (r.ok) set({ konfigStandEigen: r.stand, rohEigen: wert, strukturNichtGeschrieben: null, ...gespeichert() });
        else {
          // Netzlaufwerk eben weggefallen: verglichen wurde mit der lokalen Kopie (fehlt sie oder ist sie älter, weicht sie
          // ab) – das ist kein Konflikt mit einem anderen Rechner, es ließ sich nur nicht schreiben
          const ort = await konfigOrt();
          if (ort?.notbetrieb) throw new KonfigNichtErreichbar(ort.ordner);
          set({ konflikt: { roh: r.aktuell } });
        }
      } catch (e) {
        set({ konfigFehler: `${NICHT_GESPEICHERT}: ${fehlertext(e)}`, strukturNichtGeschrieben: fehlertext(e) });
      }
    });
    schreiben = schreiben.finally(() => {
      schreibtGerade--;
    });
    return schreiben;
  };
  // entprellt: mehrere Änderungen kurz hintereinander ergeben ein Schreiben
  const eigeneSpeichern = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void jetztSpeichern();
    }, SPEICHERN_NACH_MS);
  };
  const speichernJetzt = () => {
    if (!timer) return schreiben;
    clearTimeout(timer);
    timer = null;
    return jetztSpeichern();
  };
  /** eigene Änderungen an der Struktur, die (noch) nicht in projektordner.json stehen – ein Neuladen darf sie nicht ersetzen */
  const eigenesOffen = () => !!timer || schreibtGerade > 0 || get().strukturNichtGeschrieben !== null || get().konflikt !== null;
  const strukturSchreiben = async () => {
    await speichernJetzt();
    if (get().strukturNichtGeschrieben) await jetztSpeichern();
  };
  const allgemeinSetzen = (patch: Partial<AllgemeineEinstellungen>) => {
    const allgemein = { ...get().allgemein, ...patch };
    set({ allgemein, stammordner: allgemein.projekte[0] ?? '' });
    allgemeinAendern(patch).then(
      () => set(gespeichert()),
      (e) => set({ konfigFehler: `${NICHT_GESPEICHERT}: ${fehlertext(e)}` }),
    );
  };
  /**
   * Sicherung der Struktur vor dem Ersetzen bzw. Überschreiben; scheitert sie, bleibt alles unverändert – der Fehler
   * beginnt mit `fehler` (z. B. „Die Sicherung … ließ sich nicht anlegen – die Struktur bleibt unverändert.“)
   */
  const sichern = async (inhalt: Sicherung['inhalt'], grund: string, fehler: string) => {
    const name = sicherungsName(new Date());
    try {
      await konfigAendern(SICHERUNGEN, (roh) => sicherungenMit(roh, { name, grund: `vor: ${grund}`, inhalt }));
    } catch (e) {
      throw new Error(`${fehler} (${fehlertext(e)})`);
    }
    return name;
  };
  /** nach gelungenem Speichern: eine Meldung „nicht gespeichert“ ist überholt (andere Meldungen bleiben) */
  const gespeichert = (): Partial<OrdnerState> => (get().konfigFehler?.startsWith(NICHT_GESPEICHERT) ? { konfigFehler: null } : {});
  /** Kennung des Einlesens des Vorlagenordners – nur der letzte Lauf beendet die Anzeige „wird gelesen“ */
  let vorlagenLauf = 0;
  let ladevorgang: Promise<void> | null = null;
  let nochmalLaden = false;
  const konfigLadenJetzt = async () => {
    try {
      // ein laufendes Schreiben abwarten – sonst gälte gleich ein veralteter Stand
      await schreiben;
      const standVorher = get().konfigStandEigen;
      const [rohAllgemein, rohEigenGelesen] = await Promise.all([konfigLesen('allgemein'), konfigLesen(BEREICH)]);
      // nach dem Lesen: Fällt das Netzlaufwerk dabei weg, gilt schon der Notbetrieb
      const ort = await konfigOrt();
      // erster Start mit dem Konfigurationsordner: Einstellungen älterer Fassungen übernehmen – nicht im Notbetrieb
      // (Netzlaufwerk nicht erreichbar): dann gelten die Vorgaben, gespeichert wird nichts
      const darfSchreiben = !ort?.notbetrieb;
      if (rohAllgemein == null && darfSchreiben) {
        const oap = alterOapPfad(lokal.struktur);
        await allgemeinAendern({ projekte: anfang.allgemein.projekte, ...(oap ? { oapPfad: oap } : {}) });
      }
      if (eigenesOffen()) {
        // Netzlaufwerk weg oder wieder da, anderer Ort: die eigene, noch nicht gespeicherte Fassung bleibt. Der Stand
        // (`konfigStandEigen`) bleibt der, von dem sie ausgeht – steht am Ort etwas anderes, meldet das Schreiben den Konflikt
        const { konfigFehler, konflikt } = get();
        const allgemein = allgemeinAus(rohAllgemein ?? (darfSchreiben ? await konfigLesen('allgemein') : null));
        set({
          konfig: ort,
          // die Meldung „nicht gespeichert“ gilt weiter, bis das Schreiben gelingt
          konfigFehler: konfigFehler?.startsWith(NICHT_GESPEICHERT) ? konfigFehler : null,
          allgemein,
          stammordner: allgemein.projekte[0] ?? '',
          // offener Konflikt: entschieden wird über das, was jetzt dort steht
          ...(konflikt && darfSchreiben && rohEigenGelesen != null && konfigStand(rohEigenGelesen) !== konfigStand(konflikt.roh) ? { konflikt: { roh: rohEigenGelesen } } : {}),
          // am (neuen) Ort gibt es die Datei nicht: sie wird mit der eigenen Fassung angelegt
          ...(!konflikt && darfSchreiben && rohEigenGelesen == null ? { konfigStandEigen: null } : {}),
          geladen: true,
        });
        // wieder erreichbar: ein gescheitertes Schreiben nachholen (ein verzögertes folgt von selbst)
        if (darfSchreiben && !get().konflikt && !timer) {
          await jetztSpeichern();
          const s = get();
          // das Ordnerschema für alle Apps ließ sich im Notbetrieb ebenfalls nicht schreiben
          if (!s.konflikt && s.strukturNichtGeschrieben === null && !s.strukturFehler && s.struktur.ordnername !== s.allgemein.ordnerSchema) allgemeinSetzen({ ordnerSchema: s.struktur.ordnername });
        }
        return;
      }
      const anfangEigen = { struktur: anfang.struktur, vorlagenordner: anfang.vorlagenordner };
      let rohEigen = rohEigenGelesen;
      if (rohEigen == null && darfSchreiben) {
        // nur anlegen, wenn es die Datei noch immer nicht gibt – sonst gilt, was ein anderer Rechner inzwischen schrieb
        const r = await konfigSchreibenWennUnveraendert(BEREICH, anfangEigen, null);
        rohEigen = r.ok ? anfangEigen : r.aktuell;
      }
      const allgemein = rohAllgemein == null && darfSchreiben ? allgemeinAus(await konfigLesen('allgemein')) : allgemeinAus(rohAllgemein);
      // während des Lesens hier geändert (auch schon wieder gespeichert): noch einmal von vorn – die eigene Änderung bleibt (oben)
      if (eigenesOffen() || get().konfigStandEigen !== standVorher) {
        nochmalLaden = true;
        return;
      }
      const eigen = rohEigen ?? anfangEigen;
      set({
        konfig: ort,
        // Notbetrieb: die Meldung „nicht gespeichert“ bleibt stehen – sie erklärt, warum wieder der alte Wert gilt
        konfigFehler: ort?.notbetrieb && get().konfigFehler?.startsWith(NICHT_GESPEICHERT) ? get().konfigFehler : null,
        allgemein,
        stammordner: allgemein.projekte[0] ?? '',
        ...eigenAus(eigen),
        // Stand wie beim Lesen der Datei (JSON hin und zurück); ohne Datei (Notbetrieb) null
        konfigStandEigen: rohEigen == null ? null : konfigStand(JSON.parse(JSON.stringify(eigen))),
        konflikt: null,
        geladen: true,
      });
    } catch (e) {
      set({ konfigFehler: `Einstellungen nicht lesbar: ${fehlertext(e)}` });
    }
  };
  return {
    stamm: lokal.stamm,
    ...anfang,
    stammordner: anfang.allgemein.projekte[0] ?? '',
    konfig: null,
    konfigFehler: null,
    strukturNichtGeschrieben: null,
    vorlagen: [],
    vorlagenName: '',
    vorlagenFehler: null,
    vorlagenLaden: false,
    setStamm: (patch) => set({ stamm: { ...get().stamm, ...patch } }),
    geladen: false,
    konfigStandEigen: null,
    konflikt: null,
    konfliktLaeuft: false,
    strukturFehler: null,
    rohEigen: {},
    strukturRoh: null,
    ordnerAnsicht: 'baum',
    ordnerEntwurf: null,
    setOrdnerAnsicht: (ordnerAnsicht) => set({ ordnerAnsicht }),
    setOrdnerEntwurf: (ordnerEntwurf) => set({ ordnerEntwurf }),
    ordnerEntwurfUebernehmen: async () => {
      const entwurf = get().ordnerEntwurf;
      if (!entwurf) return null;
      const { ordner } = ordnerAusTextMitMeldungen(entwurf.text);
      // Schutz vor versehentlichem Leeren über die Textansicht; im Baum lassen sich alle Ordner einzeln löschen
      if (!ordner.length) return LEERE_ORDNERLISTE;
      await get().strukturErsetzen((jetzt) => ({ ...jetzt, ordner }), 'Ordnerliste übernommen.');
      // während des Sicherns weitergetippt: der neuere Entwurf bleibt
      if (get().ordnerEntwurf === entwurf) set({ ordnerEntwurf: null });
      return null;
    },
    rueckgaengig: null,
    setStruktur: (struktur) => {
      // unlesbare Struktur: Bearbeiten ist gesperrt (Struktur- und Vorlagen-Editor) – Eingaben gingen beim nächsten Laden verloren
      if (get().strukturFehler) return;
      set({ struktur, rueckgaengig: null });
      eigeneSpeichern();
    },
    strukturErsetzen: async (neu, grund, { sicherung = true } = {}) => {
      let vorher = get();
      for (let gesichert = !sicherung && !vorher.strukturFehler; !gesichert; ) {
        const { struktur, vorlagenordner, strukturFehler, strukturRoh } = vorher;
        // eine unlesbare Struktur wird so gesichert, wie sie in der Datei steht (ein leerer Wert eingepackt – Sicherungen
        // ohne Inhalt gelten als ungültig)
        const inhalt = { struktur: (strukturFehler ? strukturRoh || { inhalt: strukturRoh } : struktur) as Struktur, vorlagenordner };
        await sichern(inhalt, grund, 'Die Sicherung der bisherigen Struktur ließ sich nicht anlegen – die Struktur bleibt unverändert.');
        // während des Sicherns geändert (langsames Netz): auch diesen Stand sichern, bevor er ersetzt wird
        const jetzt = get();
        gesichert = jetzt.struktur === struktur && jetzt.strukturFehler === strukturFehler;
        vorher = jetzt;
      }
      const { struktur: alt, strukturFehler } = vorher;
      // die unlesbare Fassung lässt sich nicht „rückgängig“ herstellen – sie liegt in den Sicherungen
      set({ struktur: typeof neu === 'function' ? neu(alt) : neu, strukturFehler: null, strukturRoh: null, rueckgaengig: strukturFehler ? null : { struktur: alt, text: grund } });
      eigeneSpeichern();
    },
    strukturRueckgaengig: async () => {
      const r = get().rueckgaengig;
      if (!r) return;
      // nach „Neu laden“ einer unlesbaren fremden Fassung: wie jedes bewusste Ersetzen – sichert sie und hebt die Sperre auf
      if (get().strukturFehler) return get().strukturErsetzen(r.struktur, 'Rückgängig: eigene Fassung wiederhergestellt.');
      set({ struktur: r.struktur, rueckgaengig: null });
      eigeneSpeichern();
    },
    sicherungenLesen: async () => sicherungenAus(await konfigLesen(SICHERUNGEN)),
    speichernJetzt,
    strukturSchreiben,
    neuLesen: async () => {
      // auch ein gescheitertes Schreiben nachholen – steht inzwischen eine fremde Fassung dort, wird daraus der Konflikt
      await strukturSchreiben();
      if (eigenesOffen()) return;
      const standVorher = get().konfigStandEigen;
      try {
        const roh = await konfigLesen(BEREICH);
        // während des Lesens hier geändert und schon gespeichert: das Gelesene ist überholt
        if (get().konfigStandEigen !== standVorher) return;
        // nur übernehmen, wenn es anderswo geändert ist und hier nichts ansteht (auch nichts, was beim Lesen dazukam)
        if (roh == null || konfigStand(roh) === get().konfigStandEigen || eigenesOffen()) return;
        set({ ...eigenAus(roh), konfigStandEigen: konfigStand(roh), rueckgaengig: null });
      } catch (e) {
        set({ konfigFehler: `Einstellungen nicht lesbar: ${fehlertext(e)}` });
      }
    },
    konfliktLoesen: async (wie) => {
      const k = get().konflikt;
      if (!k) return;
      if (wie === 'neu-laden') {
        // die eigene Fassung bleibt über „Rückgängig“ erreichbar
        const eigene = get().struktur;
        set({ ...eigenAus(k.roh), konfigStandEigen: konfigStand(k.roh), konflikt: null, rueckgaengig: { struktur: eigene, text: 'Die Struktur des anderen Rechners wurde geladen.' } });
        return;
      }
      // läuft schon (Doppelklick): nur eine Sicherung, ein Schreiben
      if (get().konfliktLaeuft) return;
      set({ konfliktLaeuft: true });
      try {
        // die Fassung des anderen Rechners nicht ungesichert überschreiben – sie kommt so, wie sie in der Datei steht, in die
        // Sicherungen (auch eine für diese Fassung unlesbare Struktur; ist die Datei kein JSON-Objekt, der ganze Inhalt)
        const fremd = alsObjekt(k.roh);
        const fremdeStruktur = k.roh != null && fremd !== k.roh ? { inhalt: k.roh } : fremd.struktur;
        let name: string | null = null;
        if (fremdeStruktur != null) {
          const grund = 'Meine Fassung trotzdem gespeichert – gesichert ist die Fassung des anderen Rechners.';
          const vorlagenordner = typeof fremd.vorlagenordner === 'string' ? fremd.vorlagenordner : '';
          name = await sichern({ struktur: fremdeStruktur as Struktur, vorlagenordner }, grund, 'Die Fassung des anderen Rechners ließ sich nicht sichern – nichts wurde gespeichert.');
        }
        // während des Sicherns anders entschieden (z. B. „Neu laden“) oder ein neuer Konflikt: nichts überschreiben
        if (get().konflikt !== k) return;
        // die Felder der anderen Fassung, die dieses Tool nicht kennt, bleiben erhalten
        set({ konfigStandEigen: konfigStand(k.roh), rohEigen: fremd, konflikt: null, strukturFehler: null, strukturRoh: null });
        await jetztSpeichern();
        // im Protokoll erst, wenn wirklich gespeichert ist (kein neuer Konflikt, kein Schreibfehler)
        const s = get();
        if (!s.konflikt && !s.strukturNichtGeschrieben)
          log.info(`Konflikt in projektordner.json: eigene Fassung gespeichert${name ? `, die des anderen Rechners liegt in den Sicherungen (${name})` : ''}`);
      } finally {
        set({ konfliktLaeuft: false });
      }
    },
    setStammordner: (p) => allgemeinSetzen({ projekte: [p, ...get().allgemein.projekte.filter((x) => x !== p)].filter(Boolean) }),
    // eingelesen wird in App (bei jedem Wechsel des Ordners und der Ansicht)
    setVorlagenordner: (vorlagenordner) => {
      // unlesbare Struktur: wie die Struktur gesperrt – gespeichert würde der Vorlagenordner ohnehin nicht
      if (get().strukturFehler) return;
      set({ vorlagenordner, vorlagenFehler: null, ...(vorlagenordner ? {} : { vorlagen: [], vorlagenName: '' }) });
      eigeneSpeichern();
    },
    setAllgemein: allgemeinSetzen,
    konfigLaden: () => {
      // läuft schon ein Ladevorgang, danach genau einmal erneut laden (der Ort kann sich inzwischen geändert haben)
      if (ladevorgang) {
        nochmalLaden = true;
        return ladevorgang;
      }
      ladevorgang = (async () => {
        do {
          nochmalLaden = false;
          await konfigLadenJetzt();
        } while (nochmalLaden);
      })().finally(() => {
        ladevorgang = null;
      });
      return ladevorgang;
    },
    ladeVorlagen: async () => {
      const ordner = get().vorlagenordner;
      if (!hatDateisystem()) return;
      if (!ordner) return set({ vorlagen: [], vorlagenFehler: null });
      const kennung = ++vorlagenLauf;
      set({ vorlagenLaden: true });
      try {
        const vorlagen = await ladeVorlagen(tauriDateisystem, ordner);
        if (get().vorlagenordner === ordner) set({ vorlagen, vorlagenFehler: null });
      } catch (e) {
        if (get().vorlagenordner === ordner) set({ vorlagen: [], vorlagenFehler: `Vorlagenordner: ${fehlertext(e)}` });
      } finally {
        // ein späterer Ladevorgang läuft noch: seine Anzeige „wird gelesen“ bleibt
        if (kennung === vorlagenLauf) set({ vorlagenLaden: false });
      }
    },
    setVorlagenImBrowser: (vorlagenName, vorlagen) => set({ vorlagenName, vorlagen, vorlagenFehler: null }),
    neuesProjekt: () => set({ stamm: { ...leereStammdaten(), bearbeiter: get().stamm.bearbeiter } }),
  };
});

// Schema der Projektordner-Namen für alle Apps (gleiche Ableitung von Nummer und Kurzname, P-09): nachgeführt, sobald
// die Einstellungen gelesen sind und wenn es sich ändert
useOrdner.subscribe((s, vorher) => {
  // eine unlesbare Struktur (es gilt nur vorläufig die Vorgabe) schreibt nichts in die gemeinsamen Einstellungen
  if (!s.geladen || s.strukturFehler || (s.struktur === vorher.struktur && s.geladen === vorher.geladen && s.strukturFehler === vorher.strukturFehler)) return;
  if (s.struktur.ordnername !== s.allgemein.ordnerSchema) s.setAllgemein({ ordnerSchema: s.struktur.ordnername });
});

// Textansicht der Ordnerliste: entspricht ein Entwurf inzwischen der Struktur (z. B. nach „Rückgängig“ oder einer
// Änderung auf einem anderen Rechner), ist er erledigt – sonst tauchte er später als veralteter Text wieder auf
useOrdner.subscribe((s, vorher) => {
  if (s.struktur === vorher.struktur || !s.ordnerEntwurf || s.ordnerEntwurf.text !== ordnerAlsText(s.struktur.ordner)) return;
  useOrdner.setState({ ordnerEntwurf: null });
});

// Speicherort der Einstellungen (core, für alle Apps): vor dem Wechsel Ausstehendes speichern, danach neu lesen –
// auch nach einem Wechsel in einem anderen Fenster und wenn das Netzlaufwerk wieder erreichbar ist
// (auch ein vorher gescheitertes Schreiben erneut versuchen)
konfigVorWechsel(() => useOrdner.getState().strukturSchreiben());
// vor dem Ende von Fenster bzw. Tab (Schließen, Andocken, Herauslösen, Update): ein verzögertes Schreiben sofort ausführen und
// abwarten – auch ohne gemeldete ungespeicherte Änderungen. Mehrfach aufgerufen („Weiter warten“, „Erneut versuchen“), wartet
// strukturSchreiben ein laufendes Schreiben ab bzw. versucht ein gescheitertes erneut.
vorDemSchliessen(async () => {
  // schreibt Wartendes sofort und versucht ein früher gescheitertes Schreiben erneut (etwa wenn das Laufwerk wieder da ist)
  await useOrdner.getState().strukturSchreiben();
  const s = useOrdner.getState();
  // Bei Konflikt bzw. unlesbarer Struktur wird bewusst nichts geschrieben – das fragt die Meldung ungespeicherter Änderungen
  // vorher ab. Ein gescheitertes Schreiben meldet false („nicht gespeichert“): Arkly fragt dann mit „Erneut versuchen“ nach.
  if (s.strukturNichtGeschrieben && !s.konflikt && !s.strukturFehler) {
    log.warn(`Vor dem Schließen: Struktur nicht gespeichert (${s.strukturNichtGeschrieben})`);
    return false;
  }
  return true;
});
// die zentralen Einstellungen (Pfade und Benennung, Büro) haben Namen der Struktur bzw. gemeinsame Angaben geändert – auch
// in einem anderen Fenster oder Tab. Struktur: über `neuLesen` – es schreibt zuerst, was hier noch ansteht, und übernimmt
// nur, wenn nichts Eigenes offen ist (kein Konflikt, kein laufendes Speichern). Gemeinsame Angaben: nur diese.
konfigBeobachten(BEREICH, () => {
  const s = useOrdner.getState();
  if (s.geladen && !s.konflikt) void s.neuLesen();
});
konfigBeobachten('allgemein', () => {
  if (!useOrdner.getState().geladen) return;
  void konfigLesen('allgemein').then(
    (roh) => {
      const allgemein = allgemeinAus(roh);
      if (JSON.stringify(allgemein) !== JSON.stringify(useOrdner.getState().allgemein)) useOrdner.setState({ allgemein, stammordner: allgemein.projekte[0] ?? '' });
    },
    () => undefined,
  );
});
konfigOrtBeobachten((o) => {
  const s = useOrdner.getState();
  if (!s.geladen || (s.konfig && o && s.konfig.ordner === o.ordner && s.konfig.modus === o.modus && s.konfig.notbetrieb === o.notbetrieb)) return;
  void s.konfigLaden();
});

// nur das angefangene Formular bleibt lokal
useOrdner.subscribe((s, vorher) => {
  if (s.stamm === vorher.stamm) return;
  // ohne Speicher gilt das Formular nur bis zum Schließen
  lokalSchreiben(KEY, { ...lokalLesen(KEY, alsObjekt), stamm: s.stamm });
});
