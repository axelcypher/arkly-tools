import type { DateiArt, Project } from '../model';
import { addDatei } from '../model';
import { unzipSync } from 'fflate';
import { APP_NAMEN, type AppKennung } from '../appNamen';
import { lokaleUebernahmeAnmelden, lokaleUebernahmeEntscheiden, lokaleUebernahmeErledigt, lokaleUebernahmenAusfuehren } from '../einstellungen/lokaleUebernahme';
import { base64ToBytes, bytesToBase64 } from '../platform/files';
import { konfigAendern, konfigBeobachten, konfigLesen, konfigNeuLesen } from '../platform/konfig';
import { lokalLesen } from '../platform/lokal';
import { logger } from '../platform/log';
import type { FuerDatei } from '../platform/projektDatei';

/**
 * Excel-Vorlage einer App: Sie gehört zum Projekt (Project.dateien, eigene Art je App) und wird im Projektarchiv
 * mitgespeichert. Zusätzlich hinterlegt das Büro je App eine Vorlage im gemeinsamen Einstellungsspeicher (Bereich
 * „excel-vorlagen“); sie gilt für Projekte ohne eigene Vorlage – beim Speichern wandert sie dann mit ins Archiv.
 *
 * Gelesen wird beim Start der App und danach bei jeder Änderung, damit `globale` und `mit` ohne Warten auskommen. Die
 * früher je Rechner im Browser-Speicher hinterlegte Vorlage zieht einmal um (`lokaleUebernahme.ts`); bis dahin gilt sie weiter.
 */

export interface Vorlage {
  name: string;
  daten: Uint8Array;
  datum: string;
  /** aus dem Projekt (sonst die für das Büro hinterlegte) */
  ausProjekt: boolean;
}

interface StoredTemplate {
  name: string;
  base64: string;
  date: string;
}

export interface VorlagenSpeicher {
  art: Extract<DateiArt, 'vorlage' | 'vorlage-grz' | 'vorlage-kosten'>;
  /** für das Büro hinterlegte Vorlage (zuletzt gelesener Stand) */
  globale(): Vorlage | null;
  /** frisch gelesen – vor dem Ersetzen bzw. Entfernen; wirft, wenn die Einstellungen nicht lesbar sind */
  globaleLesen(): Promise<Vorlage | null>;
  /** Vorlage für das ganze Büro hinterlegen; ersetzt die bisherige – vorher fragen. Wirft, wenn sie sich nicht speichern lässt. */
  hinterlegen(name: string, daten: Uint8Array): Promise<void>;
  /** hinterlegte Vorlage für das ganze Büro entfernen; Projekte behalten ihre eigene. Wirft, wenn sich das nicht speichern lässt. */
  hinterlegteEntfernen(): Promise<void>;
  /** Änderungen der hinterlegten Vorlage verfolgen; liefert das Abmelden */
  beobachten(f: () => void): () => void;
  /** eingestellte Vorlage: die des Projekts, sonst die hinterlegte (zuletzt gelesener Stand – für die Anzeige) */
  aktuelle(p: Project): Vorlage | null;
  /** eingestellte Vorlage für den Export: die hinterlegte frisch gelesen; wirft `VorlageNichtLesbar` – sonst käme still das Standardlayout heraus */
  aktuelleLesen(p: Project): Promise<Vorlage | null>;
  /** Projekt mit Vorlage fürs Archiv: ohne eigene Vorlage wird die hinterlegte übernommen. `projektSpeichern` ruft vorher `vorbereiten`. */
  mit: FuerDatei;
  /** Vorlage ins Projekt übernehmen */
  setzen(p: Project, name: string, daten: Uint8Array): Project;
  /** Vorlage aus dem Projekt entfernen */
  entfernen(p: Project): Project;
}

/** Die für das Büro hinterlegte Vorlage ließ sich nicht lesen – ob es eine gibt, ist unbekannt */
export class VorlageNichtLesbar extends Error {
  constructor(grund: unknown) {
    super(`Die für das Büro hinterlegte Excel-Vorlage lässt sich gerade nicht lesen (${grund instanceof Error ? grund.message : String(grund)}). Bitte erneut versuchen.`, { cause: grund });
    this.name = 'VorlageNichtLesbar';
  }
}

const APP_ZU_ART = { vorlage: 'flaechenrechner', 'vorlage-grz': 'grz', 'vorlage-kosten': 'kosten' } as const satisfies Record<VorlagenSpeicher['art'], AppKennung>;
const BEREICH = 'excel-vorlagen';
const log = logger('excel');

const vorlageAus = (roh: unknown): StoredTemplate | null => {
  const o = roh && typeof roh === 'object' ? (roh as Partial<StoredTemplate>) : {};
  return typeof o.name === 'string' && typeof o.base64 === 'string' && o.base64 ? { name: o.name, base64: o.base64, date: typeof o.date === 'string' ? o.date : '' } : null;
};
const gleicheVorlage = (a: unknown, b: unknown) => vorlageAus(a)?.base64 === vorlageAus(b)?.base64;

/** zuletzt gelesener Bereich; null, solange nichts gelesen ist */
let bereich: Record<string, unknown> | null = null;
/** das letzte Lesen ist gescheitert – `bereich` ist dann womöglich veraltet */
let leseFehler = false;
const hoerer = new Set<() => void>();
let beobachtet = false;

/** Nummer des zuletzt begonnenen und des jüngsten übernommenen Lesens: ein älteres, langsameres überholt kein neueres */
let laeufe = 0;
let uebernommen = 0;

async function bereichLesen(): Promise<void> {
  const nr = ++laeufe;
  let roh: unknown;
  try {
    roh = await konfigLesen(BEREICH);
  } catch (e) {
    if (nr > uebernommen) leseFehler = true;
    throw e;
  }
  if (nr < uebernommen) return;
  uebernommen = nr;
  leseFehler = false;
  bereich = roh && typeof roh === 'object' && !Array.isArray(roh) ? (roh as Record<string, unknown>) : {};
  hoerer.forEach((f) => f());
}
const imHintergrundLesen = () => void bereichLesen().catch((e) => log.warn('Hinterlegte Excel-Vorlagen nicht lesbar', e));

export function vorlagenSpeicher(art: VorlagenSpeicher['art'], key: string): VorlagenSpeicher {
  const uebernahme = `excel-vorlage.${art}`;
  /** bis zur Übernahme: die auf diesem Rechner hinterlegte Vorlage */
  const alte = () => lokalLesen(key, vorlageAus);
  lokaleUebernahmeAnmelden<StoredTemplate>({
    id: uebernahme,
    titel: `Excel-Vorlage von ${APP_NAMEN[APP_ZU_ART[art]].name}`,
    bereich: BEREICH,
    feld: [art],
    alt: () => alte() ?? undefined,
    gleich: gleicheVorlage,
    beschreiben: (w) => [vorlageAus(w)?.name, vorlageAus(w)?.date].filter(Boolean).join(', '),
  });
  if (!beobachtet) {
    beobachtet = true;
    konfigBeobachten(BEREICH, imHintergrundLesen);
    konfigNeuLesen(imHintergrundLesen);
  }
  void lokaleUebernahmenAusfuehren().then(imHintergrundLesen);

  const gespeichert = (): StoredTemplate | null => vorlageAus(bereich?.[art]) ?? (lokaleUebernahmeErledigt(uebernahme) ? null : alte());
  const globale = (): Vorlage | null => {
    const t = gespeichert();
    if (!t) return null;
    try {
      return { name: t.name, daten: base64ToBytes(t.base64), datum: t.date, ausProjekt: false };
    } catch {
      return null;
    }
  };
  const schreiben = async (t: StoredTemplate | null) => {
    await konfigAendern(BEREICH, (roh) => {
      const neu = { ...(roh && typeof roh === 'object' && !Array.isArray(roh) ? (roh as Record<string, unknown>) : {}) };
      if (t) neu[art] = t;
      else delete neu[art];
      return neu;
    });
    await bereichLesen();
    // nur was wirklich dort steht, gilt als hinterlegt (inzwischen kann ein anderer Rechner geschrieben haben)
    if (t && !gleicheVorlage(bereich?.[art], t)) throw new Error('In den Einstellungen steht eine andere Vorlage – ein anderer Rechner hat zugleich eine hinterlegt.');
    // bewusst gewählt bzw. entfernt: die alte Vorlage dieses Rechners meldet sich nicht mehr
    await lokaleUebernahmeEntscheiden(uebernahme, 'gemeinsam');
    hoerer.forEach((f) => f());
  };
  const eigene = (p: Project): Vorlage | null => {
    const d = p.dateien?.find((x) => x.art === art);
    return d ? { name: d.name, daten: d.daten, datum: d.datum, ausProjekt: true } : null;
  };
  const globaleLesen = async () => {
    await bereichLesen();
    return globale();
  };
  return {
    art,
    globale,
    globaleLesen,
    hinterlegen: (name, daten) => schreiben({ name, base64: bytesToBase64(daten), date: new Date().toLocaleDateString('de-DE') }),
    hinterlegteEntfernen: () => schreiben(null),
    beobachten(f) {
      hoerer.add(f);
      return () => void hoerer.delete(f);
    },
    aktuelle: (p) => eigene(p) ?? globale(),
    aktuelleLesen: async (p) =>
      eigene(p) ??
      (await globaleLesen().catch((e: unknown) => {
        throw new VorlageNichtLesbar(e);
      })),
    mit: Object.assign(
      (p: Project): Project => {
        if (eigene(p)) return p;
        const g = globale();
        return g ? addDatei(p, g.name, art, g.daten).project : p;
      },
      {
        // noch nicht (richtig) gelesen: nachholen; geht es wieder nicht, wird trotzdem gespeichert – mit dem letzten Stand
        vorbereiten: async (p: Project) => {
          if (!eigene(p) && (leseFehler || !bereich)) await bereichLesen().catch((e: unknown) => log.warn('Hinterlegte Excel-Vorlage nicht ins Archiv übernommen: nicht lesbar', e));
        },
      },
    ),
    setzen: (p, name, daten) => addDatei(p, name, art, daten).project,
    entfernen: (p) => (p.dateien?.some((d) => d.art === art) ? { ...p, dateien: p.dateien.filter((d) => d.art !== art) } : p),
  };
}

/**
 * Prüft eine gewählte Vorlage, bevor sie übernommen wird: `fehler` – keine gültige Excel-Datei (.xlsx ist ein
 * ZIP-Archiv mit xl/workbook.xml); `hinweis` – gültig, aber ohne Platzhalter ({{…}}), der Export wäre nur eine Kopie.
 */
export function vorlagePruefen(daten: Uint8Array): { fehler?: string; hinweis?: string } {
  let dateien: Record<string, Uint8Array>;
  try {
    dateien = unzipSync(daten, { filter: (f) => f.name === 'xl/workbook.xml' || f.name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(f.name) });
  } catch {
    return { fehler: 'Die Datei ist keine gültige Excel-Datei (.xlsx) – sie lässt sich nicht öffnen.' };
  }
  if (!dateien['xl/workbook.xml']) return { fehler: 'Die Datei ist keine gültige Excel-Datei (.xlsx) – es fehlt die Arbeitsmappe.' };
  const text = new TextDecoder();
  const mitPlatzhalter = Object.entries(dateien).some(([name, d]) => name !== 'xl/workbook.xml' && text.decode(d).includes('{{'));
  return mitPlatzhalter ? {} : { hinweis: 'In der Vorlage wurden keine Platzhalter ({{…}}) gefunden – der Export enthielte nur die Vorlage selbst. „Platzhalter anzeigen“ listet, was möglich ist.' };
}
