import { dateigroesse } from '@core/format';
import { APP_NAMEN } from '@core/appNamen';
import type { SymbolName } from '@core/ui/Symbol';
import type { Eintrag } from './dateisystem';

/**
 * Projektbrowser: Inhalt eines Ordners, Suche, Sortierung und – je Dateiart – die App der Suite, die eine Datei öffnet.
 * Grundlage sind die Einträge des eingelesenen Projektordners (Pfade relativ, mit „/“ getrennt); gelesen wird hier
 * nichts.
 */

export interface BrowserEintrag {
  /** Pfad im Projektordner */
  pfad: string;
  name: string;
  ordner: boolean;
  groesse: number;
  /** letzte Änderung (ms seit 1970), 0 = unbekannt */
  geaendert: number;
  /** Ordner, in dem der Eintrag liegt ('' = Projektordner) */
  ort: string;
}

export type Spalte = 'name' | 'geaendert' | 'typ' | 'groesse';
export interface Sortierung {
  spalte: Spalte;
  /** absteigend */
  ab: boolean;
}

const nameVon = (pfad: string) => pfad.split('/').pop() ?? pfad;
const ortVon = (pfad: string) => pfad.split('/').slice(0, -1).join('/');
/** Endung klein, ohne Punkt; '' ohne Endung. Anders als `endung` im Kern zählt auch ein Name nur aus der Endung („.bat“) – Windows führt ihn aus */
export const endung = (name: string) => (/\.([^./\\]+)$/.exec(name)?.[1] ?? '').toLowerCase();

const alsBrowser = (e: Eintrag): BrowserEintrag => ({ pfad: e.pfad, name: nameVon(e.pfad), ordner: e.ordner, groesse: e.groesse, geaendert: e.geaendert ?? 0, ort: ortVon(e.pfad) });

/** Temporäre Dateien von Office und Windows, die im Explorer niemand sehen will */
export const versteckt = (name: string) => /^~\$/.test(name) || /^(thumbs\.db|desktop\.ini|\.ds_store)$/i.test(name);

/** Was direkt in `ordner` liegt ('' = Projektordner) */
export function inhalt(eintraege: Eintrag[], ordner: string): BrowserEintrag[] {
  return eintraege.filter((e) => ortVon(e.pfad) === ordner && !versteckt(nameVon(e.pfad))).map(alsBrowser);
}

/** Suche unter `ordner` (mit Unterordnern): jedes Wort muss im Namen vorkommen, ohne Rücksicht auf Groß- und Kleinschreibung */
export function suchen(eintraege: Eintrag[], ordner: string, text: string): BrowserEintrag[] {
  const woerter = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!woerter.length) return inhalt(eintraege, ordner);
  const praefix = ordner ? `${ordner}/` : '';
  return eintraege
    .filter((e) => e.pfad.startsWith(praefix) && !versteckt(nameVon(e.pfad)))
    .filter((e) => {
      const n = nameVon(e.pfad).toLowerCase();
      return woerter.every((w) => n.includes(w));
    })
    .map(alsBrowser);
}

const vergleich = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

/** Ordner zuerst, dann nach der Spalte; bei Gleichstand nach Name */
export function sortieren(liste: BrowserEintrag[], s: Sortierung): BrowserEintrag[] {
  const wert = (a: BrowserEintrag, b: BrowserEintrag): number => {
    switch (s.spalte) {
      case 'geaendert':
        return a.geaendert - b.geaendert;
      case 'groesse':
        return a.groesse - b.groesse;
      case 'typ':
        return vergleich.compare(dateiTyp(a), dateiTyp(b));
      default:
        return 0;
    }
  };
  return [...liste].sort((a, b) => {
    if (a.ordner !== b.ordner) return a.ordner ? -1 : 1;
    const w = wert(a, b) || vergleich.compare(a.name, b.name);
    return s.ab ? -w : w;
  });
}

/** Unterordner von `ordner` für den Ordnerbaum (Pfade), nach Name */
export function unterordner(eintraege: Eintrag[], ordner: string): string[] {
  return eintraege
    .filter((e) => e.ordner && ortVon(e.pfad) === ordner && !versteckt(nameVon(e.pfad)))
    .map((e) => e.pfad)
    .sort((a, b) => vergleich.compare(nameVon(a), nameVon(b)));
}

/** Teile des Pfads für die Pfadleiste: [{ name, pfad }], vorne der Projektordner mit pfad '' */
export function pfadTeile(projektName: string, ordner: string): { name: string; pfad: string }[] {
  const teile = ordner ? ordner.split('/') : [];
  return [{ name: projektName, pfad: '' }, ...teile.map((t, i) => ({ name: t, pfad: teile.slice(0, i + 1).join('/') }))];
}

/* ---------- Dateiarten ---------- */

/** App der Suite, die eine Datei öffnen kann: Kennung (Ordner unter apps/) und Produktname */
export interface SuiteApp {
  id: 'flaechenrechner' | 'grz' | 'kosten' | 'ava';
  name: string;
}

const app = (id: SuiteApp['id']): SuiteApp => ({ id, name: APP_NAMEN[id].name });

/**
 * Apps der Suite, die eine Datei öffnen – die erste ist die übliche (Doppelklick). Projektdateien (.oap) gehören allen
 * Apps; ein Doppelklick öffnet sie in QUADRIO, wo die Projektdatei entstanden ist, TERRIO und NUMIO stehen im
 * Kontextmenü. LV-Dateien (.aslv, .oalv) öffnet FABRIO. Alles andere öffnet das Standardprogramm des Systems.
 */
export function suiteApps(name: string): SuiteApp[] {
  switch (endung(name)) {
    case 'oap':
      return [app('flaechenrechner'), app('grz'), app('kosten')];
    case 'aslv':
    case 'oalv':
      return [app('ava')];
    default:
      return [];
  }
}

const TYPEN: Record<string, string> = {
  oap: 'Projektdatei',
  aslv: 'LV-Datei',
  oalv: 'LV (FABRIO)',
  pdf: 'PDF-Dokument',
  doc: 'Word-Dokument',
  docx: 'Word-Dokument',
  dotx: 'Word-Vorlage',
  xls: 'Excel-Tabelle',
  xlsx: 'Excel-Tabelle',
  xlsm: 'Excel-Tabelle',
  xltx: 'Excel-Vorlage',
  csv: 'CSV-Tabelle',
  msg: 'Outlook-Mail',
  eml: 'E-Mail',
  dwg: 'DWG-Zeichnung',
  dxf: 'DXF-Zeichnung',
  pln: 'CAD-Projekt',
  pla: 'CAD-Archiv',
  ifc: 'IFC-Modell',
  jpg: 'Bild',
  jpeg: 'Bild',
  png: 'Bild',
  tif: 'Bild',
  tiff: 'Bild',
  heic: 'Bild',
  txt: 'Textdatei',
  zip: 'ZIP-Archiv',
  x81: 'GAEB-Datei',
  x83: 'GAEB-Datei',
  x84: 'GAEB-Datei',
  x86: 'GAEB-Datei',
  qgz: 'QGIS-Projekt',
  frmsjf: 'FORMA-Formular',
  lnk: 'Verknüpfung',
};

/** Programme und Skripte: ein Doppelklick würde sie ausführen – der Projektbrowser fragt vorher */
const AUSFUEHRBAR = new Set(['exe', 'com', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'msi', 'msp', 'scr', 'pif', 'hta', 'cpl', 'jar', 'reg', 'lnk', 'url', 'appref-ms']);
export const ausfuehrbar = (name: string) => AUSFUEHRBAR.has(endung(name));

/** Typ für die Spalte „Typ“ */
export function dateiTyp(e: Pick<BrowserEintrag, 'name' | 'ordner'>): string {
  if (e.ordner) return 'Ordner';
  const x = endung(e.name);
  return TYPEN[x] ?? (x ? `${x.toUpperCase()}-Datei` : 'Datei');
}

/** Symbol je Art */
export function symbolFuer(e: Pick<BrowserEintrag, 'name' | 'ordner'>): SymbolName {
  if (e.ordner) return 'ordner';
  const x = endung(e.name);
  if (['jpg', 'jpeg', 'png', 'tif', 'tiff', 'heic', 'gif', 'bmp', 'webp'].includes(x)) return 'bild';
  if (['xls', 'xlsx', 'xlsm', 'xltx', 'csv'].includes(x)) return 'tabelle';
  if (x === 'frmsjf') return 'formular';
  return 'datei';
}

/** Größe wie im Explorer; Ordner ohne */
export const groesseText = (e: Pick<BrowserEintrag, 'ordner' | 'groesse'>): string => (e.ordner ? '' : dateigroesse(e.groesse));
