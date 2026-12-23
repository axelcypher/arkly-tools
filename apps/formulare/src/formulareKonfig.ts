/**
 * Einstellungen von PERMIO fürs Büro: Bereich „formulare“ des gemeinsamen Einstellungsspeichers (`formulare.json` im
 * Konfigurationsordner) – für alle Rechner gleich, in der Einzel-App wie in Arkly.
 *
 *   projektordner      Ordner mit Formularprojekten
 *   vorgabeAuswahl     angezeigte Pfade im Projektordner (Vorgabe)
 *   rollenVorgaben     Vorgabe-Adresse je Rolle
 *   oapWahl            von Hand gewählte Projektdatei je Projekt
 *   profile            eigene Gliederung je Formular (Abweichung von der Vorgabe der App)
 *   merkmale, katalog, antragsvorlagen, antrag { arten, ziel }
 *   adressen, ordnerWahl   (schon länger hier)
 *
 * Fehlt ein Feld, gilt die Vorgabe der App – bzw. der frühere Wert dieses Rechners, solange er noch nicht übernommen ist
 * (`bueroUebernahme.ts`; etwa im Notbetrieb).
 *
 * Geschrieben wird nur das geänderte Feld in den frisch gelesenen Stand; die Oberfläche zeigt die Änderung sofort und
 * nimmt sie zurück, wenn das Speichern scheitert. Bevor der Bereich gelesen ist, wird nichts geschrieben.
 */

import { konfigAendern, konfigBeobachten, konfigLesen, konfigNeuLesen, konfigOrt, konfigOrtBeobachten } from '@core/platform/konfig';
import { lokaleUebernahmenAusfuehren } from '@core/einstellungen/lokaleUebernahme';
import { logger } from '@core/platform/log';
import { create } from 'zustand';
import { alterWert, bueroUebernahmenAnmelden, UEBERNAHME_PERMIO } from './bueroUebernahme';

export const FORMULARE_BEREICH = 'formulare';

export type KonfigRoh = Record<string, unknown>;
/** Änderung als reine Funktion auf dem jeweils frisch gelesenen Stand (kann mehrmals laufen) */
export type KonfigAenderung = (roh: KonfigRoh) => KonfigRoh;

interface KonfigZustand {
  /** wenigstens einmal gelesen */
  geladen: boolean;
  /** Lesen gescheitert: der Grund (gezeigt wird der letzte bekannte Stand bzw. die Vorgaben) */
  fehler: string | null;
  /** Netzlaufwerk nicht erreichbar: nur lesbar */
  notbetrieb: boolean;
}

export const useFormulareKonfig = create<KonfigZustand>(() => ({ geladen: false, fehler: null, notbetrieb: false }));

const log = logger('formulare');
const objekt = (v: unknown): KonfigRoh => (v && typeof v === 'object' && !Array.isArray(v) ? (v as KonfigRoh) : {});
const fehlertext = (e: unknown) => (e instanceof Error ? e.message : String(e));

let gespeichert: KonfigRoh = {};
/** Änderungen, die noch nicht geschrieben sind – angezeigt wird beides zusammen */
let wartend: KonfigAenderung[] = [];
let angezeigt: KonfigRoh = {};
const hoerer = new Set<(roh: KonfigRoh) => void>();

function zeigen() {
  angezeigt = wartend.reduce((o, f) => f(o), gespeichert);
  hoerer.forEach((f) => f(angezeigt));
}

/** Warum die gemeinsamen Einstellungen gerade nicht geändert werden können – sonst null (ein Satz ohne Punkt) */
export function konfigSperrgrund(s: KonfigZustand = useFormulareKonfig.getState()): string | null {
  if (s.notbetrieb) return 'Netzlaufwerk mit den Einstellungen nicht erreichbar – nur lesbar';
  if (s.fehler) return `Einstellungen nicht lesbar (${s.fehler})`;
  return s.geladen ? null : 'Einstellungen werden gelesen';
}

/** Feld, wie es gilt: gemeinsam, sonst der noch nicht übernommene frühere Wert dieses Rechners, sonst `undefined` */
export const konfigFeld = (feld: string, roh: KonfigRoh = angezeigt): unknown => roh[feld] ?? alterWert(feld);

/** der Bereich, wie er gerade gilt (mit noch nicht geschriebenen Änderungen) */
export const formulareKonfigRoh = (): KonfigRoh => angezeigt;

/** Änderungen des Bereichs verfolgen (auch eigene, sofort); liefert das Abmelden */
export function formulareKonfigAbonnieren(f: (roh: KonfigRoh) => void): () => void {
  hoerer.add(f);
  return () => hoerer.delete(f);
}

let leseNr = 0;
async function neuLesen(): Promise<void> {
  const nr = ++leseNr;
  try {
    const roh = objekt(await konfigLesen(FORMULARE_BEREICH));
    const notbetrieb = !!(await konfigOrt())?.notbetrieb;
    if (nr !== leseNr) return;
    gespeichert = roh;
    useFormulareKonfig.setState({ geladen: true, fehler: null, notbetrieb });
    zeigen();
  } catch (e) {
    if (nr !== leseNr) return;
    log.warn(`Einstellungen von PERMIO nicht lesbar: ${fehlertext(e)}`);
    useFormulareKonfig.setState({ fehler: fehlertext(e) });
  }
}

/** Bereich lesen und frühere Werte dieses Rechners übernehmen (beides gefahrlos wiederholbar); wirft nie. Liefert die Zahl offener Abweichungen. */
async function laden(): Promise<number> {
  bueroUebernahmenAnmelden();
  const offen = await lokaleUebernahmenAusfuehren();
  await neuLesen();
  return offen.filter((a) => a.id.startsWith(UEBERNAHME_PERMIO)).length;
}

let lauf: Promise<number> | null = null;
/** neu laden; ein laufendes Laden wird mitbenutzt */
export function formulareKonfigNeuLaden(): Promise<number> {
  lauf ??= laden().finally(() => (lauf = null));
  return lauf;
}

/** wartet, bis der Bereich gelesen ist (nach einem Lesefehler ein neuer Versuch) */
export async function formulareKonfigBereit(): Promise<void> {
  if (!useFormulareKonfig.getState().geladen) await formulareKonfigNeuLaden();
}

let schreibt: Promise<void> | null = null;
/** Fehler gesammelter Änderungen, bis ihr Aufrufer sie abholt */
const gescheitert = new WeakMap<KonfigAenderung, unknown>();
/** alles Wartende in einem Schritt schreiben; was während des Schreibens dazukommt, folgt im nächsten */
async function schreibenJetzt(): Promise<void> {
  const teil = wartend;
  try {
    const neu = await konfigAendern(FORMULARE_BEREICH, (roh) => {
      if (roh != null && (typeof roh !== 'object' || Array.isArray(roh))) throw new Error('Die Einstellungsdatei „formulare“ hat einen unerwarteten Aufbau.');
      return teil.reduce((o, f) => f(o), objekt(roh));
    });
    gespeichert = neu;
  } finally {
    wartend = wartend.filter((f) => !teil.includes(f));
    zeigen();
  }
}

/** Bereich ändern: sofort sichtbar, dann geschrieben. Wirft, wenn es nicht gespeichert werden konnte – dann gilt wieder der alte Stand. */
export async function formulareKonfigAendern(aendern: KonfigAenderung): Promise<void> {
  const vorher = useFormulareKonfig.getState();
  // noch nicht gelesen bzw. zuletzt nicht lesbar: erst (noch einmal) lesen
  if (!vorher.geladen || vorher.fehler) await formulareKonfigNeuLaden();
  const grund = konfigSperrgrund();
  if (grund) throw new Error(grund);
  wartend = [...wartend, aendern];
  zeigen();
  // läuft schon ein Schreiben: danach mit allem, was inzwischen dazugekommen ist
  while (schreibt && wartend.includes(aendern)) await schreibt.catch(() => undefined);
  if (!wartend.includes(aendern)) {
    // mit einer anderen Änderung zusammen geschrieben
    if (gescheitert.has(aendern)) throw gescheitert.get(aendern);
    return;
  }
  const dabei = wartend;
  const schreiben = schreibenJetzt().catch((e: unknown) => {
    dabei.forEach((f) => gescheitert.set(f, e));
    throw e;
  });
  schreibt = schreiben;
  try {
    await schreiben;
  } finally {
    if (schreibt === schreiben) schreibt = null;
  }
}

/** ein Feld setzen; `undefined` = wieder die Vorgabe der App */
export const mitFeld =
  (feld: string, wert: unknown): KonfigAenderung =>
  (roh) => {
    const neu = { ...roh };
    if (wert === undefined) delete neu[feld];
    else neu[feld] = wert;
    return neu;
  };

/** einen Eintrag eines Felds setzen (z. B. das Profil eines Formulars); `undefined` entfernt ihn – die übrigen bleiben */
export const mitEintrag =
  (feld: string, eintrag: string, wert: unknown): KonfigAenderung =>
  (roh) => {
    const alle = { ...objekt(konfigFeld(feld, roh)) };
    if (wert === undefined) delete alle[eintrag];
    else alle[eintrag] = wert;
    return { ...roh, [feld]: alle };
  };

// geändert in einem anderen Fenster, Tab oder auf einem anderen Rechner
// (auch nach dem eigenen Schreiben: Ein Lesen, das davor begann, ist damit überholt)
konfigBeobachten(FORMULARE_BEREICH, () => void neuLesen());
// anderer Speicherort bzw. Netzlaufwerk weg oder wieder da: dort neu lesen, frühere Werte ggf. jetzt übernehmen
konfigNeuLesen(() => {
  // ein laufendes Laden kann noch vom alten Ort sein
  void (lauf ?? Promise.resolve()).then(() => formulareKonfigNeuLaden());
});
konfigOrtBeobachten((o) => useFormulareKonfig.setState({ notbetrieb: !!o?.notbetrieb }));
void formulareKonfigBereit();
