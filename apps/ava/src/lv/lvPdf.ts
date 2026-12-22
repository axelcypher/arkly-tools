/**
 * Leistungsverzeichnis als PDF (A4 hoch), wie es AVA-Programme drucken:
 *
 * - **Langtext-LV** (Leistungsbeschreibung mit Leistungsverzeichnis): Kurztext fett, darunter der formatierte Langtext,
 *   Menge, Einheit und Preisspalten in der letzten Zeile der Position.
 * - **Kurztext-LV**: eine Zeile je Position – zur Übersicht, ohne Preisspalten oder mit den Preisen eines Bieters.
 * - **Angebotsblankett**: Kurztext mit leeren Preisfeldern zum Ausfüllen, mit Bieterangaben und Unterschrift.
 *
 * Dazu das Deckblatt (Büro mit Logo, Bauvorhaben, Bauherr, Gewerk, LV-Nr., Termine, Angaben des Bieters), Kopf- und
 * Fußzeile mit „Seite x von y“, Summen je Abschnitt, Übertrag am Seitenende (bei Preisen) und die Zusammenstellung.
 * Die Angaben des Deckblatts stehen im LV-Kopf und damit in der LV-Datei; Büro, Logo und Bieterfelder kommen aus den
 * Einstellungen des Büros.
 *
 * Zwei Stile: **Klassisch** (Kopfzeile mit Projekt und LV-Bezeichnung, Mengen mit drei Nachkommastellen) und
 * **Modern** nach der Vorlage eines Büros (großes Projektkürzel, gesperrter Titel in Versalien, Menge ohne Nullen am
 * Ende und Preise unter dem Text, jeder Titel der obersten Ebene auf einer neuen Seite, Deckblatt mit Bild). Die
 * Vorbemerkungen stehen in beiden Stilen vor dem eigentlichen LV auf eigenen Seiten.
 *
 * Schriften: Den Text des LV (Positionen, Abschnitte, Spaltenköpfe, Summen) schreibt in beiden Stilen Helvetica
 * (Standardschrift, wie in der Vorlage Arial); Zeichen, die sie nicht kennen, ersetzt `pdfText`. Im Stil „Modern“
 * setzt Poppins (SIL Open Font License, `schriften/OFL.txt`, nur dann geladen und eingebettet) den Kopf
 * (Projektkürzel, Titel), das Deckblatt mit seinen Überschriften und die Seitenzahl.
 */

import { zahlText } from '@core/format';
import type { PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';
import { PDFDocument, rgb, setCharacterSpacing, StandardFonts } from 'pdf-lib';
import { APP_NAMEN } from '@core/appNamen';
import { sichererName } from '@core/platform/pfade';
import type { Absatz, Formattext } from '../format/rtf';
import { alsText, FARBEN } from '../format/rtf';
import { pdfText } from '../abrechnung/pdfText';
import { datumDE } from '../anzeige';
import type { Abschnitt, Lv, LvElement, Position } from './modell';
import { ozFormat, zaehltInSumme } from './modell';
import { summen } from './rechnen';
import type { LvDruckStil } from './druckStile';

export type { LvDruckStil } from './druckStile';
export { DRUCK_STILE } from './druckStile';

/* ---------- Optionen ---------- */

export type LvDruckArt = 'langtext' | 'kurztext' | 'blankett';

/** Preisspalten: Felder zum Ausfüllen (für die Bieter), ohne Preisspalten oder die Preise eines Bieters (0 = Kostenansatz) */
export type LvDruckPreise = 'felder' | 'ohne' | number;

export interface LvDruckOptionen {
  art: LvDruckArt;
  stil: LvDruckStil;
  preise: LvDruckPreise;
  deckblatt: boolean;
  /** Vorbemerkungen und Hinweise mit ihren Texten */
  hinweise: boolean;
  abschnittSummen: boolean;
  zusammenstellung: boolean;
  /** Übertrag am Seitenende und -anfang (nur mit Preisen eines Bieters) */
  uebertrag: boolean;
  /** Angaben des Bieters, Erklärung und Unterschrift (nur mit Feldern zum Ausfüllen) */
  bieterangaben: boolean;
}

export const DRUCK_ARTEN: { id: LvDruckArt; name: string; titel: string; text: string }[] = [
  { id: 'langtext', name: 'Langtext-LV', titel: 'Leistungsbeschreibung mit Leistungsverzeichnis', text: 'Kurz- und Langtexte, Menge und Preisspalten am Ende jeder Position' },
  { id: 'kurztext', name: 'Kurztext-LV', titel: 'Kurztext-Leistungsverzeichnis', text: 'eine Zeile je Position – zur Übersicht oder mit den Preisen eines Bieters' },
  { id: 'blankett', name: 'Blankett', titel: 'Angebotsblankett', text: 'Kurztexte mit leeren Preisfeldern, Angaben und Unterschrift des Bieters' },
];

/** Vorgaben einer Art (beim Wechsel der Art); was die Art nicht festlegt, bleibt */
export function optionenFuer(art: LvDruckArt, vorher?: LvDruckOptionen): LvDruckOptionen {
  const basis: LvDruckOptionen = vorher ?? {
    art,
    stil: 'klassisch',
    preise: 'felder',
    deckblatt: true,
    hinweise: true,
    abschnittSummen: true,
    zusammenstellung: true,
    uebertrag: true,
    bieterangaben: true,
  };
  if (art === 'langtext') return { ...basis, art, preise: basis.preise === 'ohne' ? 'felder' : basis.preise, hinweise: true };
  if (art === 'kurztext') return { ...basis, art, preise: basis.preise === 'felder' ? 'ohne' : basis.preise, hinweise: false };
  return { ...basis, art, preise: 'felder', hinweise: false, bieterangaben: true };
}

/** Was tatsächlich gilt (Blankett immer mit Feldern; Übertrag nur mit Preisen; Bieterangaben nur mit Feldern) */
export function wirksam(o: LvDruckOptionen): LvDruckOptionen {
  const preise = o.art === 'blankett' ? 'felder' : o.preise;
  return {
    ...o,
    preise,
    abschnittSummen: o.abschnittSummen && preise !== 'ohne',
    zusammenstellung: o.zusammenstellung && preise !== 'ohne',
    uebertrag: o.uebertrag && typeof preise === 'number',
    bieterangaben: o.bieterangaben && preise === 'felder',
  };
}

/** Name der PDF-Datei ohne Endung, z. B. „P99 LV G13 Fliesen Langtext-LV“ */
export function pdfName(basis: string, o: LvDruckOptionen, lv: Lv): string {
  const w = wirksam(o);
  const art = DRUCK_ARTEN.find((a) => a.id === w.art)!.name;
  const preise = typeof w.preise === 'number' ? ` ${w.preise === 0 ? 'Kostenansatz' : (lv.bieter.find((b) => b.id === w.preise)?.name ?? `Bieter ${w.preise}`)}` : '';
  return sichererName(`${basis} ${art}${preise}`, { ersatz: ' ' }).replace(/\s+/g, ' ');
}

/* ---------- Eingaben ---------- */

export interface LvPdfDaten {
  lv: Lv;
  optionen: LvDruckOptionen;
  /** Projekt aus der Projektdatei – Ersatz, wo der LV-Kopf leer ist */
  projekt: { code: string; name: string; vorhaben?: string; adresse?: string; bauherr?: string };
  /** Büro (mehrzeilig, erste Zeile = Name) */
  buero: string;
  logo?: { daten: Uint8Array } | null;
  /** Logo auch in der Kopfzeile jeder Seite */
  logoInKopf: boolean;
  /** Fußzeile links; leer = erste Zeile des Büros */
  fusszeile?: string;
  /** Beschriftungen der Bieterfelder (leer = weitere Zeile ohne Beschriftung) */
  bieterfelder: string[];
  /** Erklärung des Bieters über der Unterschrift */
  erklaerung: string;
  /** Bild auf dem Deckblatt (nur Stil „Modern“), z. B. ein Foto des Gebäudes */
  bild?: { daten: Uint8Array } | null;
}

/** Bauvorhaben (Name und Bezeichnung bzw. Anschrift), Termin der Angebotsabgabe – wie auf beiden Deckblättern */
function kopfAngaben(d: Pick<LvPdfDaten, 'lv' | 'projekt'>) {
  const k = d.lv.kopf;
  const name = k.projektName || d.projekt.vorhaben || d.projekt.name;
  // Projektbezeichnung ohne Zeilen, die nur den Namen wiederholen
  const bezeichnung = (k.projekt ?? '')
    .split('\n')
    .filter((z) => z.trim() && z.trim() !== name.trim())
    .join('\n');
  const vorhaben = [name, bezeichnung || (!k.projekt ? d.projekt.adresse : '')].filter(Boolean).join('\n');
  const termin = k.eroeffnung ? `${datumDE(k.eroeffnung)}${k.eroeffnung.length > 10 ? `, ${k.eroeffnung.slice(11, 16)} Uhr` : ''}` : '';
  return { vorhaben, termin, bauherr: k.auftraggeber || d.projekt.bauherr || '' };
}

/** Bauvorhaben, Bauherr usw. wie gedruckt (Stil „Klassisch“): LV-Kopf, sonst Projekt */
export function deckblattAngaben(d: Pick<LvPdfDaten, 'lv' | 'projekt' | 'buero'>): [string, string][] {
  const k = d.lv.kopf;
  const { vorhaben, termin, bauherr } = kopfAngaben(d);
  const ausfuehrung = k.ausfuehrungVon || k.ausfuehrungBis ? [datumDE(k.ausfuehrungVon) || '…', datumDE(k.ausfuehrungBis) || '…'].join(' bis ') : '';
  return (
    [
      ['Bauvorhaben', vorhaben],
      ['Bauherr / Auftraggeber', bauherr],
      ['Aufgestellt von', k.ersteller || (d.buero.split('\n')[0] ?? '')],
      ['Vergabeart', k.vergabeart ?? ''],
      ['Datum des LV', datumDE(k.datum)],
      ['Angebotsabgabe', termin],
      ['Ort der Angebotsabgabe', k.abgabeort ?? ''],
      ['Bindefrist bis', datumDE(k.bindefrist)],
      ['Ausführung', ausfuehrung],
    ] as [string, string][]
  ).filter(([, v]) => v.trim());
}

/**
 * Angaben des Deckblatts im Stil „Modern“: Projekt, Bauherr, Bild (Platzhalter „Bild“), Gewerk, LV-Nummer,
 * Unternehmen (Bieter), Planung (mit Anschrift des Büros), Termine. Das Datum des LV steht in der Fußzeile.
 */
export function deckblattAngabenModern(d: Pick<LvPdfDaten, 'lv' | 'projekt' | 'buero'>, bieter?: { id: number; name: string; anschrift?: string }): [string, string][] {
  const k = d.lv.kopf;
  const { vorhaben, termin, bauherr } = kopfAngaben(d);
  const ausfuehrung = k.ausfuehrungVon || k.ausfuehrungBis ? [datumDE(k.ausfuehrungVon) || '…', datumDE(k.ausfuehrungBis) || '…'].join(' / ') : '';
  const buero = d.buero
    .split('\n')
    .filter((z) => z.trim())
    .slice(0, 4)
    .join('\n');
  return (
    [
      ['Projekt', vorhaben],
      ['Bauherr', bauherr],
      ['Bild', 'Bild'],
      ['Gewerk', k.bezeichnung],
      ['LV-Nummer', k.nummer ?? ''],
      bieter ? (bieter.id === 0 ? ['Preise', 'Kostenansatz'] : ['Unternehmen', [bieter.name, bieter.anschrift ?? ''].filter(Boolean).join('\n')]) : ['', ''],
      ['Planung', k.ersteller || buero],
      ['Vergabeart', k.vergabeart ?? ''],
      ['Angebotsabgabe', termin],
      ['Ort der Angebotsabgabe', k.abgabeort ?? ''],
      ['Bindefrist bis', datumDE(k.bindefrist)],
      ['Ausführungsbeginn / -ende', ausfuehrung],
    ] as [string, string][]
  ).filter(([l, v]) => l && v.trim());
}

/* ---------- Logo ---------- */

function logoEinbetten(doc: PDFDocument, b: Uint8Array): Promise<PDFImage> {
  if (b[0] === 0x89 && b[1] === 0x50) return doc.embedPng(b);
  if (b[0] === 0xff && b[1] === 0xd8) return doc.embedJpg(b);
  return Promise.reject(new Error('kein PNG- oder JPG-Bild'));
}

/** Lässt sich das Logo (bzw. Bild) einbetten? null = ja, sonst der Grund (für die Meldung im Dialog) */
export async function logoPruefen(b: Uint8Array, was = 'Das Logo'): Promise<string | null> {
  try {
    await logoEinbetten(await PDFDocument.create(), b);
    return null;
  } catch (e) {
    return e instanceof Error && e.message === 'kein PNG- oder JPG-Bild' ? `${was} ist kein PNG- oder JPG-Bild.` : `${was} ist beschädigt und lässt sich nicht lesen.`;
  }
}

/* ---------- Seite und Schrift ---------- */

const A4: [number, number] = [595.28, 841.89];
const MM = 72 / 25.4;
const LINKS = 20 * MM;
const RECHTS = A4[0] - 15 * MM;
const BREITE = RECHTS - LINKS;
const KOPF_UNTEN = A4[1] - 19 * MM;
const FUSS = 17 * MM;
const SCHWARZ = rgb(0, 0, 0);
const GRAU = rgb(0.38, 0.38, 0.38);
const LINIE = rgb(0.72, 0.72, 0.72);
/** Projektkürzel im Kopf des Stils „Modern“ */
const KUERZEL = rgb(0.45, 0.43, 0.42);

interface Schriften {
  normal: PDFFont;
  fett: PDFFont;
  kursiv: PDFFont;
  fettKursiv: PDFFont;
}

/** Abstände im LV-Teil (pt); Zeilenhöhe als Vielfaches der Schriftgröße */
interface Abstaende {
  zeile: number;
  /** zwischen Kurztext und Langtext */
  vorLangtext: number;
  /** über der Zeile mit Menge und Preisen (Langtext-LV) */
  vorPreiszeile: number;
  nachPositionLang: number;
  nachPositionKurz: number;
  /** über einem Abschnitt (unterhalb der obersten Ebene bzw. im Stil „Klassisch“) */
  vorAbschnitt: number;
  nachAbschnitt: number;
  vorSumme: number;
  nachSumme: number;
  nachHinweis: number;
  /** zwischen zwei Absätzen eines Langtexts */
  absatz: number;
}

const ABSTAENDE: Record<LvDruckStil, Abstaende> = {
  klassisch: {
    zeile: 1.4,
    vorLangtext: 1 * MM,
    vorPreiszeile: 2.5 * MM,
    nachPositionLang: 5 * MM,
    nachPositionKurz: 2 * MM,
    vorAbschnitt: 5 * MM,
    nachAbschnitt: 3.5 * MM,
    vorSumme: 2.5 * MM,
    nachSumme: 5 * MM,
    nachHinweis: 4.5 * MM,
    absatz: 1 * MM,
  },
  modern: {
    zeile: 1.38,
    vorLangtext: 1.6 * MM,
    vorPreiszeile: 4 * MM,
    nachPositionLang: 7 * MM,
    nachPositionKurz: 2.4 * MM,
    vorAbschnitt: 6 * MM,
    nachAbschnitt: 4.5 * MM,
    vorSumme: 3 * MM,
    nachSumme: 6 * MM,
    nachHinweis: 5 * MM,
    absatz: 1.6 * MM,
  },
};

/** Poppins (Bold, Regular, Light) für den Stil „Modern“ – erst bei Bedarf geladen */
interface Poppins {
  fett: PDFFont;
  normal: PDFFont;
  leicht: PDFFont;
}

function ausDatenUrl(url: string): Uint8Array {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

async function poppinsEinbetten(doc: PDFDocument): Promise<Poppins> {
  const [fontkit, fett, normal, leicht] = await Promise.all([
    import('@pdf-lib/fontkit'),
    import('./schriften/Poppins-Bold.ttf?inline'),
    import('./schriften/Poppins-Regular.ttf?inline'),
    import('./schriften/Poppins-Light.ttf?inline'),
  ]);
  doc.registerFontkit(fontkit.default);
  const einbetten = (url: string) => doc.embedFont(ausDatenUrl(url), { subset: true });
  return { fett: await einbetten(fett.default), normal: await einbetten(normal.default), leicht: await einbetten(leicht.default) };
}

const zahl = (n: number, stellen: number) => zahlText(n, stellen);
/** Menge ohne Nullen am Ende („36“, „14,15“) */
const mengeKurz = (n: number) => zahlText(n, 3, 0);
const hexRgb = (hex: string) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
const FARBE = new Map(FARBEN.map((f) => [f.index, hexRgb(f.rgb)]));

/** Spalten der LV-Tabelle (x-Werte in pt) */
interface Spalten {
  oz: number;
  text: number;
  /** rechter Rand des Kurztexts (vor der Menge) */
  textEnde: number;
  /** rechter Rand des Langtexts */
  langEnde: number;
  menge: number;
  einheit: number;
  ep: number;
  gb: number;
  mitPreisen: boolean;
}

function spaltenFuer(mitPreisen: boolean, modern: boolean): Spalten {
  const gb = RECHTS - (modern ? 28 : 25) * MM;
  const ep = gb - (modern ? 26 : 22) * MM;
  const einheit = mitPreisen ? ep - 12 * MM : RECHTS - 12 * MM;
  const menge = einheit - 21 * MM;
  return { oz: LINKS, text: LINKS + (modern ? 23 : 21) * MM, textEnde: menge - 2 * MM, langEnde: mitPreisen ? ep - 3 * MM : RECHTS, menge, einheit, ep, gb, mitPreisen };
}

/* ---------- formatierter Text ---------- */

interface Teil {
  text: string;
  font: PDFFont;
  farbe: RGB;
  unter: boolean;
  /** Feld zum Ausfüllen (leere Textergänzung des Bieters) */
  feld?: boolean;
  breite: number;
}

interface TextZeile {
  teile: (Teil & { x: number })[];
  /** Aufzählungszeichen bzw. Nummer (nur erste Zeile eines Listenabsatzes) */
  marke?: { text: string; x: number };
  /** erste Zeile eines Absatzes, der auf einen Absatz mit Text folgt (Abstand darüber) */
  absatz?: boolean;
}

const FELD_BREITE = 32 * MM;

function schriftFuer(s: Schriften, fett?: boolean, kursiv?: boolean) {
  return fett && kursiv ? s.fettKursiv : fett ? s.fett : kursiv ? s.kursiv : s.normal;
}

/** Wörter (zusammenhängende Teile ohne Leerraum) und Leerräume eines Absatzes */
function stuecke(a: Absatz, s: Schriften, size: number): Teil[][] {
  const woerter: Teil[][] = [];
  let wort: Teil[] = [];
  const schliessen = () => {
    if (wort.length) woerter.push(wort);
    wort = [];
  };
  for (const l of a.laeufe) {
    const font = schriftFuer(s, l.fett, l.kursiv);
    const farbe = (l.farbe && FARBE.get(l.farbe)) || SCHWARZ;
    if (l.ergaenzung && !l.text.trim()) {
      schliessen();
      woerter.push([{ text: '', font, farbe, unter: false, feld: true, breite: FELD_BREITE }]);
      continue;
    }
    for (const m of pdfText(l.text, font).matchAll(/\s+|\S+/g)) {
      const t = m[0];
      if (/^\s/.test(t)) {
        schliessen();
        woerter.push([{ text: ' ', font, farbe, unter: !!l.unterstrichen, breite: font.widthOfTextAtSize(' ', size) }]);
      } else wort.push({ text: t, font, farbe, unter: !!l.unterstrichen, breite: font.widthOfTextAtSize(t, size) });
    }
  }
  schliessen();
  return woerter;
}

/** Absatz in Zeilen der Breite `breite` umbrechen (x relativ zum Textanfang) */
export function absatzUmbrechen(a: Absatz, s: Schriften, size: number, breite: number, nummer?: number): TextZeile[] {
  const einzug = a.liste ? 5 * MM : Math.min((a.einzug ?? 0) / 20, breite / 2);
  const nutzbar = Math.max(20, breite - einzug);
  const zeilen: TextZeile[] = [];
  let teile: (Teil & { x: number })[] = [];
  let x = 0;
  const neu = () => {
    while (teile.length && teile[teile.length - 1].text === ' ') x -= teile.pop()!.breite;
    zeilen.push({ teile });
    teile = [];
    x = 0;
  };
  for (const wort of stuecke(a, s, size)) {
    if (wort.length === 1 && wort[0].text === ' ' && !wort[0].feld) {
      if (teile.length) {
        teile.push({ ...wort[0], x: einzug + x });
        x += wort[0].breite;
      }
      continue;
    }
    const w = wort.reduce((n, t) => n + t.breite, 0);
    if (x + w > nutzbar && teile.length) neu();
    if (w > nutzbar) {
      // überlanges Wort Zeichen für Zeichen trennen
      for (const t of wort) {
        let rest = t.text;
        while (rest) {
          let n = rest.length;
          while (n > 1 && x + t.font.widthOfTextAtSize(rest.slice(0, n), size) > nutzbar) n--;
          const stueck = rest.slice(0, n);
          const b = t.font.widthOfTextAtSize(stueck, size);
          if (x + b > nutzbar && teile.length) neu();
          teile.push({ ...t, text: stueck, breite: b, x: einzug + x });
          x += b;
          rest = rest.slice(n);
        }
      }
      continue;
    }
    for (const t of wort) {
      teile.push({ ...t, x: einzug + x });
      x += t.breite;
    }
  }
  neu();
  if (a.liste) zeilen[0].marke = { text: a.liste === 'punkt' ? '•' : `${nummer ?? 1}.`, x: 0 };
  return zeilen;
}

/** Langtext in Zeilen (Nummern der Listen fortlaufend, neu nach jedem Absatz ohne Nummer) */
function langtextZeilen(f: Formattext, s: Schriften, size: number, breite: number): TextZeile[] {
  const out: TextZeile[] = [];
  let nr = 0;
  let vorherText = false;
  for (const a of f) {
    nr = a.liste === 'nummer' ? nr + 1 : 0;
    const z = absatzUmbrechen(a, s, size, breite, nr);
    const mitText = z.some((zz) => zz.teile.length || zz.marke);
    // Abstand nur zwischen zwei Absätzen mit Text (nicht vor Listenpunkten); Leerabsätze bleiben Leerzeilen
    if (vorherText && mitText && !a.liste) z[0].absatz = true;
    vorherText = mitText;
    out.push(...z);
  }
  while (out.length && !out[out.length - 1].teile.length && !out[out.length - 1].marke) out.pop();
  return out;
}

function zeileZeichnen(seite: PDFPage, z: TextZeile, x0: number, grund: number, size: number, s: Schriften) {
  if (z.marke) seite.drawText(pdfText(z.marke.text, s.normal), { x: x0 + z.marke.x, y: grund, size, font: s.normal, color: SCHWARZ });
  for (const t of z.teile) {
    if (t.feld) {
      seite.drawLine({ start: { x: x0 + t.x, y: grund - 1 }, end: { x: x0 + t.x + t.breite - 2, y: grund - 1 }, thickness: 0.5, color: GRAU, dashArray: [1, 1.5] });
      continue;
    }
    if (t.text !== ' ') seite.drawText(t.text, { x: x0 + t.x, y: grund, size, font: t.font, color: t.farbe });
    if (t.unter) seite.drawLine({ start: { x: x0 + t.x, y: grund - 1.2 }, end: { x: x0 + t.x + t.breite, y: grund - 1.2 }, thickness: 0.5, color: t.farbe });
  }
}

/* ---------- Blöcke und Seitenfluss ---------- */

interface Block {
  /** Höhe in pt */
  h: number;
  /** zeichnet ab der Oberkante `oben` */
  zeichne: (seite: PDFPage, oben: number) => void;
  /** nicht vom nächsten Block trennen */
  mitNaechstem?: boolean;
  /** Betrag, der nach diesem Block zum Übertrag zählt */
  betrag?: number;
  /** vor diesem Block eine neue Seite */
  neueSeite?: boolean;
}

type Phase = 'deckblatt' | 'vorbemerkungen' | 'lv' | 'zusammenstellung';

class Fluss {
  seiten: PDFPage[] = [];
  private seite: PDFPage | null = null;
  private y = 0;
  /** Oberkante des Inhalts unter dem Kopf der aktuellen Seite */
  private start = A4[1] - 40 * MM;
  private uebertrag = 0;
  private hatBetrag = false;

  constructor(
    private readonly doc: PDFDocument,
    private readonly kopf: (seite: PDFPage, phase: Phase) => number,
    private readonly uebertragZeile: ((seite: PDFPage, oben: number, betrag: number) => void) | null,
  ) {}

  private unten(phase: Phase) {
    return FUSS + 5 * MM + (phase === 'lv' && this.uebertragZeile ? 7 * MM : 0);
  }

  private neueSeite(phase: Phase) {
    const alt = this.seite;
    if (alt && phase === 'lv' && this.uebertragZeile && this.hatBetrag) this.uebertragZeile(alt, this.y - 1.5 * MM, this.uebertrag);
    this.seite = this.doc.addPage(A4);
    this.seiten.push(this.seite);
    this.y = this.kopf(this.seite, phase);
    this.start = this.y;
    if (alt && phase === 'lv' && this.uebertragZeile && this.hatBetrag) {
      this.uebertragZeile(this.seite, this.y, this.uebertrag);
      this.y -= 7 * MM;
    }
  }

  setze(bloecke: Block[], phase: Phase) {
    if (phase !== 'lv') this.hatBetrag = false;
    for (let i = 0; i < bloecke.length; i++) {
      const b = bloecke[i];
      if (!this.seite || b.neueSeite) this.neueSeite(phase);
      let kette = b.h;
      for (let k = i; bloecke[k].mitNaechstem && k + 1 < bloecke.length && !bloecke[k + 1].neueSeite; k++) kette += bloecke[k + 1].h;
      const frei = this.y - this.unten(phase);
      const ganzeSeite = this.start - this.unten(phase);
      if (b.h > frei || (kette > frei && kette <= ganzeSeite)) this.neueSeite(phase);
      b.zeichne(this.seite!, this.y);
      this.y -= b.h;
      if (b.betrag !== undefined) {
        this.uebertrag += b.betrag;
        this.hatBetrag = true;
      }
    }
  }

  /** Abschnitt in neuer Phase beginnt auf einer neuen Seite */
  phaseBeginnen() {
    this.seite = null;
  }
}

/* ---------- Erzeugen ---------- */

export async function lvPdf(d: LvPdfDaten): Promise<Uint8Array> {
  const o = wirksam(d.optionen);
  const lv = d.lv;
  const k = lv.kopf;
  const art = DRUCK_ARTEN.find((a) => a.id === o.art)!;
  const bieterId = typeof o.preise === 'number' ? o.preise : null;
  const bieter = bieterId !== null ? lv.bieter.find((b) => b.id === bieterId) : undefined;
  const sum = summen(lv);
  const bs = bieterId !== null ? sum.bieter.get(bieterId) : undefined;
  const waehrung = !k.waehrung || k.waehrung === 'EUR' ? '€' : k.waehrung;

  const doc = await PDFDocument.create();
  doc.setTitle(`${art.name} ${k.bezeichnung}`.trim());
  doc.setSubject([d.projekt.code, k.projektName || d.projekt.vorhaben || d.projekt.name].filter(Boolean).join(' '));
  doc.setCreator(APP_NAMEN.ava.name);
  doc.setProducer(APP_NAMEN.ava.name);
  doc.setLanguage('de-DE');
  const s: Schriften = {
    normal: await doc.embedFont(StandardFonts.Helvetica),
    fett: await doc.embedFont(StandardFonts.HelveticaBold),
    kursiv: await doc.embedFont(StandardFonts.HelveticaOblique),
    fettKursiv: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const modern = o.stil === 'modern';
  const ab = ABSTAENDE[o.stil] ?? ABSTAENDE.klassisch;
  const pop = modern ? await poppinsEinbetten(doc) : null;
  /** Poppins als Schriftsatz für den Umbruch (Deckblatt im Stil „Modern“) */
  const ps: Schriften | null = pop && { normal: pop.normal, fett: pop.fett, kursiv: pop.normal, fettKursiv: pop.fett };
  // ein unbrauchbares Logo oder Bild verhindert das PDF nicht (der Dialog meldet es vorher über `logoPruefen`)
  const logo = d.logo?.daten.length ? await logoEinbetten(doc, d.logo.daten).catch(() => null) : null;
  const bild = modern && d.bild?.daten.length ? await logoEinbetten(doc, d.bild.daten).catch(() => null) : null;
  const txt = (seite: PDFPage, t: string, x: number, y: number, size: number, font = s.normal, color: RGB = SCHWARZ) => seite.drawText(pdfText(t, font), { x, y, size, font, color });
  const breiteVon = (t: string, size: number, font = s.normal) => font.widthOfTextAtSize(pdfText(t, font), size);
  const rechtsbuendig = (seite: PDFPage, t: string, rechts: number, y: number, size: number, font = s.normal, color: RGB = SCHWARZ) =>
    txt(seite, t, rechts - breiteVon(t, size, font), y, size, font, color);
  /** gesperrter Text (Zeichenabstand in pt) */
  const gesperrt = (seite: PDFPage, t: string, x: number, y: number, size: number, font: PDFFont, color: RGB, abstand: number) => {
    seite.pushOperators(setCharacterSpacing(abstand));
    txt(seite, t, x, y, size, font, color);
    seite.pushOperators(setCharacterSpacing(0));
  };
  const textZeilen = (t: string, size: number, breite: number, fett = false, schrift: Schriften = s): TextZeile[] => {
    const z = t.split('\n').flatMap((zeile) => absatzUmbrechen({ laeufe: [{ text: zeile, fett }] }, schrift, size, breite));
    return z.length ? z : [{ teile: [] }];
  };
  const feldLinie = (seite: PDFPage, x1: number, x2: number, grund: number) =>
    seite.drawLine({ start: { x: x1, y: grund - 1 }, end: { x: x2, y: grund - 1 }, thickness: 0.5, color: GRAU, dashArray: [1, 1.5] });
  const logoZeichnen = (seite: PDFPage, rechts: number, oben: number, maxB: number, maxH: number) => {
    if (!logo) return 0;
    const f = Math.min(maxB / logo.width, maxH / logo.height);
    const b = logo.width * f;
    const h = logo.height * f;
    seite.drawImage(logo, { x: rechts - b, y: oben - h, width: b, height: h });
    return b;
  };

  const sp = spaltenFuer(o.preise !== 'ohne', modern);
  const lang = o.art === 'langtext';
  /** Menge und Preise in einer eigenen Zeile unter dem Text (Langtext-LV im Stil „Modern“) */
  const preiseUnten = modern && lang;
  const auftragsLv = !!lv.auftrag && bieterId !== null && bieterId !== 0 && lv.auftrag.bieterId === bieterId;
  const versalTitel = (
    o.art === 'blankett' ? 'Angebotsblankett' : o.art === 'kurztext' ? 'Kurztext-Leistungsverzeichnis' : auftragsLv ? 'Auftrags-Leistungsverzeichnis' : 'Leistungsverzeichnis'
  ).toUpperCase();
  const kopfLinks = [d.projekt.code, k.projektName || d.projekt.vorhaben || d.projekt.name].filter(Boolean).join(' ');
  const kopfRechts = [k.bezeichnung, k.nummer ? `LV-Nr. ${k.nummer}` : ''].filter(Boolean).join(' · ');

  /** Spaltenköpfe der LV-Tabelle (Stil „Modern“: Menge und Einheit über dem Text, Preise ausgeschrieben) */
  const spaltenKoepfe = (seite: PDFPage, y: number, size: number, font: PDFFont) => {
    txt(seite, 'OZ', sp.oz, y, size, font);
    if (preiseUnten) {
      txt(seite, 'Menge', sp.text, y, size, font);
      txt(seite, 'Einheit', sp.text + breiteVon('Menge', size, font) + 4 * MM, y, size, font);
    } else {
      txt(seite, modern ? 'Leistung' : 'Leistungsbeschreibung', sp.text, y, size, font);
      rechtsbuendig(seite, 'Menge', sp.einheit - 1.5 * MM, y, size, font);
      txt(seite, modern ? 'Einheit' : 'ME', sp.einheit + 1 * MM, y, size, font);
    }
    if (sp.mitPreisen) {
      rechtsbuendig(seite, modern ? `Einheitspreis ${k.waehrung || 'EUR'}` : `EP ${waehrung}`, sp.gb - 1.5 * MM, y, size, font);
      rechtsbuendig(seite, modern ? `Gesamtbetrag ${k.waehrung || 'EUR'}` : `GB ${waehrung}`, RECHTS, y, size, font);
    }
  };

  /** Kopf im Stil „Modern“: Projektkürzel, Logo, gesperrter Titel und je nach Teil Spaltenköpfe oder Abschnittszeile */
  const kopfModern = (seite: PDFPage, phase: Phase): number => {
    if (d.projekt.code) txt(seite, d.projekt.code, LINKS, A4[1] - 24 * MM, 30, pop!.fett, KUERZEL);
    if (phase === 'deckblatt' || d.logoInKopf) logoZeichnen(seite, RECHTS, A4[1] - 12 * MM, 62 * MM, 13 * MM);
    gesperrt(seite, versalTitel, LINKS, A4[1] - 33 * MM, 9.5, pop!.fett, GRAU, 2.4);
    const y = A4[1] - 36 * MM;
    if (phase === 'deckblatt') return y - 8 * MM;
    const linie = (h: number) => seite.drawLine({ start: { x: LINKS, y: h }, end: { x: RECHTS, y: h }, thickness: 0.6, color: SCHWARZ });
    linie(y);
    linie(y - 5.4 * MM);
    const g = y - 3.9 * MM;
    if (phase === 'lv') spaltenKoepfe(seite, g, 8.5, s.normal);
    else if (phase === 'zusammenstellung') {
      txt(seite, 'OZ', sp.oz, g, 8.5);
      txt(seite, 'Zusammenstellung', sp.text, g, 8.5);
      if (sp.mitPreisen) rechtsbuendig(seite, `Summe ${k.waehrung || 'EUR'}`, RECHTS, g, 8.5);
    } else {
      const t = 'Vorbemerkungen';
      txt(seite, t, LINKS + (BREITE - breiteVon(t, 8.5)) / 2, g, 8.5);
    }
    return y - 13 * MM;
  };

  /** Kopfzeile; liefert die Oberkante des Inhalts */
  const kopf = (seite: PDFPage, phase: Phase): number => {
    if (modern) return kopfModern(seite, phase);
    if (phase === 'deckblatt') return A4[1] - 15 * MM;
    const oben = A4[1] - 10 * MM;
    const logoB = d.logoInKopf ? logoZeichnen(seite, RECHTS, oben + 1 * MM, 32 * MM, 7.5 * MM) : 0;
    const rechts = RECHTS - (logoB ? logoB + 4 * MM : 0);
    txt(seite, kopfLinks, LINKS, oben - 3.2 * MM, 8, s.normal, GRAU);
    txt(seite, `${art.name}${bieter ? ` – ${bieterId === 0 ? 'Kostenansatz' : bieter.name}` : ''}`, LINKS, oben - 7 * MM, 9, s.fett);
    rechtsbuendig(seite, kopfRechts, rechts, oben - 7 * MM, 9, s.fett);
    seite.drawLine({ start: { x: LINKS, y: KOPF_UNTEN }, end: { x: RECHTS, y: KOPF_UNTEN }, thickness: 0.5, color: LINIE });
    if (phase !== 'lv') return KOPF_UNTEN - 6 * MM;
    const y = KOPF_UNTEN - 5 * MM;
    spaltenKoepfe(seite, y, 8, s.fett);
    seite.drawLine({ start: { x: LINKS, y: y - 2 * MM }, end: { x: RECHTS, y: y - 2 * MM }, thickness: 0.6, color: SCHWARZ });
    return y - 6.5 * MM;
  };

  const uebertragZeile = o.uebertrag
    ? (seite: PDFPage, oben: number, betrag: number) => {
        const g = oben - 4 * MM;
        seite.drawLine({ start: { x: sp.ep, y: oben - 0.5 * MM }, end: { x: RECHTS, y: oben - 0.5 * MM }, thickness: 0.4, color: LINIE });
        rechtsbuendig(seite, 'Übertrag', sp.gb - 1.5 * MM, g, 8.5, s.fett);
        rechtsbuendig(seite, zahl(betrag, 2), RECHTS, g, 8.5, s.fett);
      }
    : null;

  const fluss = new Fluss(doc, kopf, uebertragZeile);

  /* ----- Deckblatt ----- */
  if (o.deckblatt) {
    const bl: Block[] = [];
    if (modern) deckblattModern(bl);
    else {
      const bueroZeilen = d.buero.split('\n').filter((z) => z.trim());
      bl.push({
        h: 28 * MM,
        zeichne: (seite, oben) => {
          bueroZeilen.slice(0, 6).forEach((z, i) => txt(seite, z, LINKS, oben - 4 * MM - i * 4 * MM, i === 0 ? 10 : 8.5, i === 0 ? s.fett : s.normal, i === 0 ? SCHWARZ : GRAU));
          logoZeichnen(seite, RECHTS, oben, 60 * MM, 22 * MM);
        },
      });
      const titelZeilen = textZeilen(k.bezeichnung || 'Leistungsverzeichnis', 20, BREITE, true);
      bl.push({
        h: 10 * MM + titelZeilen.length * 8.5 * MM + (k.nummer ? 7 * MM : 0) + 6 * MM,
        zeichne: (seite, oben) => {
          txt(seite, art.titel, LINKS, oben - 5 * MM, 11, s.fett, GRAU);
          titelZeilen.forEach((z, i) => zeileZeichnen(seite, z, LINKS, oben - 14 * MM - i * 8.5 * MM, 20, s));
          const y = oben - 14 * MM - (titelZeilen.length - 1) * 8.5 * MM;
          if (k.nummer) txt(seite, `LV-Nr. ${k.nummer}`, LINKS, y - 7.5 * MM, 11, s.normal);
          seite.drawLine({ start: { x: LINKS, y: y - (k.nummer ? 11 : 4.5) * MM }, end: { x: RECHTS, y: y - (k.nummer ? 11 : 4.5) * MM }, thickness: 0.8, color: SCHWARZ });
        },
      });
      const angaben = deckblattAngaben(d);
      if (bieter) angaben.push([bieterId === 0 ? 'Preise' : 'Bieter', bieterId === 0 ? 'Kostenansatz' : [bieter.name, bieter.anschrift ?? ''].filter(Boolean).join('\n')]);
      // je Zeile ein Block: auch ein sehr langer Wert bricht sauber auf die nächste Seite um
      for (const [label, wert] of angaben) {
        const zeilen = textZeilen(wert, 10, BREITE - 48 * MM);
        zeilen.forEach((z, i) =>
          bl.push({
            h: 4.4 * MM + (i === zeilen.length - 1 ? 1.6 * MM : 0),
            mitNaechstem: i < zeilen.length - 1 && zeilen.length <= 6,
            zeichne: (seite, oben) => {
              if (i === 0) txt(seite, label, LINKS, oben - 3.6 * MM, 9, s.normal, GRAU);
              zeileZeichnen(seite, z, LINKS + 48 * MM, oben - 3.6 * MM, 10, s);
            },
          }),
        );
      }
    }
    // Summen eines Bieters
    // Stil „Modern“: die Summen stehen in der Zusammenstellung, das Deckblatt bleibt bei den Angaben
    if (bs && bieter && !(modern && o.zusammenstellung)) {
      bl.push(ueberschriftBlock(bieterId === 0 ? 'Summe Kostenansatz' : 'Angebotssumme'));
      for (const [l, v, fett] of summenZeilen(bieter.nachlass ?? 0, bs)) bl.push(betragsBlock(l, v, fett));
    }
    // Angaben des Bieters zum Ausfüllen
    if (o.bieterangaben) {
      bl.push(ueberschriftBlock('Angaben des Bieters'));
      for (const label of d.bieterfelder.length ? d.bieterfelder : ['Firma']) {
        bl.push({
          h: 7 * MM,
          mitNaechstem: true,
          zeichne: (seite, oben) => {
            if (label.trim()) txt(seite, label, LINKS, oben - 5.4 * MM, 9, s.normal, GRAU);
            feldLinie(seite, LINKS + 48 * MM, RECHTS, oben - 5.4 * MM);
          },
        });
      }
      bl.push({ h: 3 * MM, zeichne: () => undefined });
      for (const [l, rest] of [
        ['Angebotssumme netto', waehrung],
        ['Nachlass ohne Bedingungen', '%'],
        ['Summe netto nach Nachlass', waehrung],
        [`zzgl. ${zahl(k.mwst, k.mwst % 1 ? 1 : 0)} % Umsatzsteuer`, waehrung],
        ['Angebotssumme brutto', waehrung],
        ['Skonto', '% bei Zahlung innerhalb von            Werktagen'],
      ] as [string, string][]) {
        bl.push({
          h: 6.8 * MM,
          mitNaechstem: true,
          zeichne: (seite, oben) => {
            const g = oben - 5 * MM;
            txt(seite, l, LINKS, g, 9.5, l.includes('brutto') ? s.fett : s.normal);
            if (l === 'Skonto') {
              feldLinie(seite, LINKS + 48 * MM, LINKS + 68 * MM, g);
              txt(seite, '% bei Zahlung innerhalb von', LINKS + 70 * MM, g, 9.5);
              const x = LINKS + 70 * MM + breiteVon('% bei Zahlung innerhalb von', 9.5) + 2 * MM;
              feldLinie(seite, x, x + 16 * MM, g);
              txt(seite, 'Werktagen', x + 18 * MM, g, 9.5);
            } else {
              feldLinie(seite, LINKS + 48 * MM, RECHTS - 8 * MM, g);
              txt(seite, rest, RECHTS - 6 * MM, g, 9.5);
            }
          },
        });
      }
      if (d.erklaerung.trim()) {
        const z = textZeilen(d.erklaerung, 9, BREITE);
        bl.push({ h: 2 * MM, mitNaechstem: true, zeichne: () => undefined });
        z.forEach((zz, i) => bl.push({ h: 4.2 * MM, mitNaechstem: i >= z.length - 2, zeichne: (seite, oben) => zeileZeichnen(seite, zz, LINKS, oben - 3.3 * MM, 9, s) }));
      }
      bl.push(unterschriftBlock());
    }
    fluss.setze(bl, 'deckblatt');
  }

  /* ----- Leistungsverzeichnis ----- */
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  const ozVon = new Map<string, string>();
  const ozRek = (liste: LvElement[], tiefe: number, praefix: string[]) => {
    for (const el of liste) {
      if (el.art === 'abschnitt') {
        const teil = ozFormat(el.oz, ebenen[tiefe]?.stellen ?? 2);
        ozVon.set(el.id, [...praefix, teil].join('.'));
        ozRek(el.kinder, tiefe + 1, [...praefix, teil]);
      } else if (el.art === 'position') ozVon.set(el.id, [...praefix, ozFormat(el.oz, lv.ozMaske.position.stellen)].join('.'));
    }
  };
  ozRek(lv.elemente, 0, []);

  const lvBloecke: Block[] = [];
  const LT = 8.5; // Langtext
  const KT = 9; // Kurztext
  const zh = (size: number) => size * ab.zeile;

  /** Menge, Einheit und Preise; `unten` = eigene Zeile unter dem Text (Menge und Einheit fett am Textanfang) */
  const preisZellen = (seite: PDFPage, el: Position, grund: number, unten = false) => {
    const p = bieterId !== null ? el.preise[String(bieterId)] : undefined;
    const menge = p?.menge ?? el.menge;
    const f = unten ? s.fett : s.normal;
    if (unten) txt(seite, [menge !== null && menge !== undefined ? mengeKurz(menge) : '', el.einheit].filter(Boolean).join(' '), sp.text, grund, KT, s.fett);
    else {
      if (menge !== null && menge !== undefined) rechtsbuendig(seite, modern ? mengeKurz(menge) : zahl(menge, 3), sp.einheit - 1.5 * MM, grund, KT);
      txt(seite, el.einheit, sp.einheit + 1 * MM, grund, KT);
    }
    if (!sp.mitPreisen) return;
    const nurEp = !zaehltInSumme(el.positionsart);
    const nurEpText = (t: string) => (unten ? rechtsbuendig(seite, t, RECHTS, grund, KT, s.fett) : rechtsbuendig(seite, t, RECHTS, grund, 8, s.kursiv, GRAU));
    if (o.preise === 'felder') {
      feldLinie(seite, sp.ep + 2 * MM, sp.gb - 1.5 * MM, grund);
      if (nurEp) nurEpText('nur EP');
      else feldLinie(seite, sp.gb + 2 * MM, RECHTS, grund);
      return;
    }
    // Pauschalpreis: der Gesamtbetrag ist der Pauschalbetrag (wie in `gesamtbetrag`), nicht Menge × EP
    const ep = p?.ep;
    if (p?.pauschal != null) rechtsbuendig(seite, 'pauschal', sp.gb - 1.5 * MM, grund, 8, s.kursiv, GRAU);
    else if (ep !== null && ep !== undefined) rechtsbuendig(seite, zahl(ep, 2), sp.gb - 1.5 * MM, grund, KT, f);
    const gb = sum.positionen.get(el.id)?.get(bieterId!);
    if (nurEp) nurEpText(gb !== undefined ? `(${zahl(gb, 2)})` : 'nur EP');
    else if (gb !== undefined) rechtsbuendig(seite, zahl(gb, 2), RECHTS, grund, KT, f);
  };

  const merkmal = (el: Position): string => {
    const teile: string[] = [];
    if (el.positionsart === 'bedarf') teile.push('Bedarfsposition (Gesamtbetrag nicht in der Summe)');
    if (el.positionsart === 'wahl') teile.push(`Wahlposition (Gesamtbetrag nicht in der Summe)${el.bezug && ozVon.get(el.bezug) ? ` zu ${ozVon.get(el.bezug)}` : ''}`);
    if (el.positionsart === 'grund') teile.push('Grundposition');
    if (el.positionsart === 'zulage') teile.push(`Zulage${el.bezug && ozVon.get(el.bezug) ? ` zu ${ozVon.get(el.bezug)}` : ''}`);
    if (el.stundenlohn) teile.push('Stundenlohnarbeiten');
    if (el.nachtrag) teile.push(`Nachtrag ${el.nachtrag} (nicht in der Angebotssumme)`);
    return teile.join(' · ');
  };

  const zaehltFuerUebertrag = (el: Position) => !el.nachtrag && zaehltInSumme(el.positionsart);
  const abstand = (h: number): Block => ({ h, mitNaechstem: true, zeichne: () => undefined });
  /** Zeile eines Langtexts (mit Abstand über einem neuen Absatz) */
  const ltBlock = (z: TextZeile, x: number, mitNaechstem: boolean): Block => {
    const vor = z.absatz ? ab.absatz : 0;
    return { h: zh(LT) + vor, mitNaechstem, zeichne: (seite, oben) => zeileZeichnen(seite, z, x, oben - vor - LT, LT, s) };
  };
  /** Hinweise am Textanfang; Vorbemerkungen vor der Gliederung über die ganze Breite */
  let hinweisX = sp.text;

  const position = (el: Position) => {
    const oz = ozVon.get(el.id) ?? el.oz;
    const kurz = textZeilen(el.kurztext || '(ohne Kurztext)', KT, (preiseUnten ? sp.langEnde : sp.textEnde) - sp.text, true);
    const m = merkmal(el);
    const lt = lang && el.langtext.length > 0 && alsText(el.langtext).trim() !== el.kurztext.trim() ? langtextZeilen(el.langtext, s, LT, sp.langEnde - sp.text) : [];
    const gb = bieterId !== null && zaehltFuerUebertrag(el) ? sum.positionen.get(el.id)?.get(bieterId) : undefined;
    const bloecke: Block[] = [];
    kurz.forEach((z, i) =>
      bloecke.push({
        h: zh(KT),
        mitNaechstem: true,
        zeichne: (seite, oben) => {
          const g = oben - KT;
          if (i === 0) txt(seite, oz, sp.oz, g, KT, modern ? s.normal : s.fett);
          zeileZeichnen(seite, z, sp.text, g, KT, s);
          if (i === 0 && !lang) preisZellen(seite, el, g);
        },
      }),
    );
    if (m) bloecke.push({ h: zh(7.5), mitNaechstem: true, zeichne: (seite, oben) => txt(seite, m, sp.text, oben - 7.5, 7.5, s.kursiv, GRAU) });
    if (lang) {
      if (lt.length) bloecke.push(abstand(ab.vorLangtext));
      // Kurztext mit den ersten beiden Zeilen zusammen; die letzte Zeile mit der Preiszeile
      lt.forEach((z, i) => bloecke.push(ltBlock(z, sp.text, i < 1 || i === lt.length - 1)));
      bloecke.push({ h: zh(KT) + ab.vorPreiszeile, zeichne: (seite, oben) => preisZellen(seite, el, oben - ab.vorPreiszeile - KT, preiseUnten), betrag: gb });
    } else bloecke[bloecke.length - 1].betrag = gb;
    bloecke[bloecke.length - 1].mitNaechstem = false;
    // Abstand nach der Position
    bloecke[bloecke.length - 1].h += lang ? ab.nachPositionLang : ab.nachPositionKurz;
    lvBloecke.push(...bloecke);
  };

  const hinweis = (el: LvElement & { art: 'hinweis' }) => {
    const vorher = lvBloecke.length;
    const x = hinweisX;
    if (el.kurztext.trim()) {
      const z = textZeilen(el.kurztext, KT, RECHTS - x, true);
      z.forEach((zz) => lvBloecke.push({ h: zh(KT), mitNaechstem: true, zeichne: (seite, oben) => zeileZeichnen(seite, zz, x, oben - KT, KT, s) }));
    }
    const lt = langtextZeilen(el.langtext, s, LT, RECHTS - x);
    if (lt.length && lvBloecke.length > vorher) lvBloecke.push(abstand(ab.vorLangtext));
    lt.forEach((zz, i) => lvBloecke.push(ltBlock(zz, x, i < 1)));
    if (lvBloecke.length > vorher) {
      lvBloecke[lvBloecke.length - 1].mitNaechstem = false;
      lvBloecke[lvBloecke.length - 1].h += ab.nachHinweis;
    }
  };

  const abschnitt = (el: Abschnitt, tiefe: number) => {
    const oz = ozVon.get(el.id) ?? el.oz;
    const size = modern ? (tiefe === 0 ? 10 : 9.5) : tiefe === 0 ? 11 : 10;
    // Stil „Modern“: jeder Titel der obersten Ebene beginnt auf einer neuen Seite
    const neueSeite = modern && tiefe === 0;
    const vor = neueSeite ? 0 : ab.vorAbschnitt;
    const z = textZeilen(el.kurztext || '(ohne Bezeichnung)', size, RECHTS - sp.text, true);
    z.forEach((zz, i) =>
      lvBloecke.push({
        h: zh(size) + (i === 0 ? vor : 0),
        mitNaechstem: true,
        neueSeite: i === 0 && neueSeite,
        zeichne: (seite, oben) => {
          const g = oben - size - (i === 0 ? vor : 0);
          if (i === 0) txt(seite, oz, sp.oz, g, size, modern ? s.normal : s.fett);
          zeileZeichnen(seite, zz, sp.text, g, size, s);
        },
      }),
    );
    if (lang && el.langtext.length && alsText(el.langtext).trim() !== el.kurztext.trim()) {
      lvBloecke.push(abstand(ab.vorLangtext));
      for (const zz of langtextZeilen(el.langtext, s, LT, RECHTS - sp.text)) lvBloecke.push(ltBlock(zz, sp.text, true));
    }
    lvBloecke.push(abstand(ab.nachAbschnitt));
    elementeSetzen(el.kinder, tiefe + 1);
    if (o.abschnittSummen) {
      const wert = bieterId !== null ? sum.abschnitte.get(el.id)?.get(bieterId) : undefined;
      // Stil „Modern“: „Summe 01“ in der OZ-Spalte, Bezeichnung daneben, zwischen zwei Linien über die ganze Breite
      const titel = modern ? el.kurztext.trim() : `Summe ${oz} ${el.kurztext}`.trim();
      const zz = textZeilen(titel, KT, sp.gb - 3 * MM - sp.text, true);
      const innen = 1.6 * MM;
      lvBloecke.push({
        h: ab.vorSumme + innen + zz.length * zh(KT) + (modern ? innen : 0) + ab.nachSumme,
        zeichne: (seite, oben) => {
          const x0 = modern ? LINKS : sp.text;
          const l1 = oben - ab.vorSumme;
          seite.drawLine({ start: { x: x0, y: l1 }, end: { x: RECHTS, y: l1 }, thickness: 0.5, color: SCHWARZ });
          const g = l1 - innen - KT;
          if (modern) txt(seite, `Summe ${oz}`, sp.oz, g, KT, s.fett);
          zz.forEach((t, i) => zeileZeichnen(seite, t, sp.text, g - i * zh(KT), KT, s));
          const gl = g - (zz.length - 1) * zh(KT);
          if (o.preise === 'felder') feldLinie(seite, sp.gb + 2 * MM, RECHTS, gl);
          else if (wert !== undefined) rechtsbuendig(seite, zahl(wert, 2), RECHTS, gl, KT, s.fett);
          if (modern) {
            const l2 = l1 - innen - zz.length * zh(KT) - innen;
            seite.drawLine({ start: { x: x0, y: l2 }, end: { x: RECHTS, y: l2 }, thickness: 0.5, color: SCHWARZ });
          }
        },
      });
    }
  };

  function elementeSetzen(liste: LvElement[], tiefe: number) {
    for (const el of liste) {
      if (el.art === 'abschnitt') abschnitt(el, tiefe);
      else if (el.art === 'position') position(el);
      else if (o.hinweise) hinweis(el);
    }
  }
  // Vorbemerkungen auf eigenen Seiten vor dem eigentlichen LV – wenn danach etwas folgt. Maßgeblich ist die Lage: alle
  // Hinweise vor dem ersten Abschnitt bzw. der ersten Position (so stehen Vorbemerkungen in der LV-Datei); ein später
  // im LV stehender Hinweis bleibt an seiner Stelle, auch wenn er als Vorbemerkung markiert ist
  let erstes = lv.elemente.findIndex((el) => el.art !== 'hinweis');
  if (erstes < 0) erstes = lv.elemente.length;
  hinweisX = LINKS;
  elementeSetzen(lv.elemente.slice(0, erstes), 0);
  hinweisX = sp.text;
  const vorBloecke = erstes < lv.elemente.length ? lvBloecke.splice(0) : [];
  elementeSetzen(lv.elemente.slice(erstes), 0);
  if (!lvBloecke.length) lvBloecke.push({ h: zh(KT), zeichne: (seite, oben) => txt(seite, 'Das LV enthält noch keine Positionen.', sp.text, oben - KT, KT, s.kursiv, GRAU) });

  // Summe am Ende des LV
  const endBloecke: Block[] = [];
  if (bs && bieter && !o.zusammenstellung) {
    endBloecke.push(ueberschriftBlock('Gesamtsumme'));
    for (const [l, v, fett] of summenZeilen(bieter.nachlass ?? 0, bs)) endBloecke.push(betragsBlock(l, v, fett));
  }
  if (vorBloecke.length) {
    fluss.phaseBeginnen();
    fluss.setze(vorBloecke, 'vorbemerkungen');
  }
  fluss.phaseBeginnen();
  fluss.setze([...lvBloecke, ...endBloecke], 'lv');

  /* ----- Zusammenstellung ----- */
  if (o.zusammenstellung) {
    // Stil „Modern“: die Überschrift steht in der Kopfzeile
    const zb: Block[] = modern ? [] : [{ h: 10 * MM, zeichne: (seite, oben) => txt(seite, 'Zusammenstellung', LINKS, oben - 6 * MM, 13, s.fett) }];
    const rek = (liste: LvElement[], tiefe: number) => {
      for (const el of liste) {
        if (el.art !== 'abschnitt') continue;
        const wert = bieterId !== null ? sum.abschnitte.get(el.id)?.get(bieterId) : undefined;
        const einzug = Math.min(tiefe, 3) * 5 * MM;
        const zz = textZeilen(el.kurztext || '(ohne Bezeichnung)', 9.5, sp.gb - 4 * MM - sp.text - einzug, tiefe === 0);
        zb.push({
          h: zz.length * zh(9.5) + 2.4 * MM,
          zeichne: (seite, oben) => {
            const g = oben - 9.5 - 1 * MM;
            txt(seite, ozVon.get(el.id) ?? el.oz, sp.oz, g, 9.5, tiefe === 0 ? s.fett : s.normal);
            zz.forEach((t, i) => zeileZeichnen(seite, t, sp.text + einzug, g - i * zh(9.5), 9.5, s));
            const gl = g - (zz.length - 1) * zh(9.5);
            if (o.preise === 'felder') feldLinie(seite, sp.gb + 2 * MM, RECHTS, gl);
            else if (wert !== undefined) rechtsbuendig(seite, zahl(wert, 2), RECHTS, gl, 9.5, tiefe === 0 ? s.fett : s.normal);
            if (!modern) seite.drawLine({ start: { x: LINKS, y: oben - zz.length * zh(9.5) - 2 * MM }, end: { x: RECHTS, y: oben - zz.length * zh(9.5) - 2 * MM }, thickness: 0.3, color: LINIE });
          },
        });
        rek(el.kinder, tiefe + 1);
      }
    };
    rek(lv.elemente, 0);
    zb.push(
      modern
        ? { h: 6 * MM, zeichne: (seite, oben) => seite.drawLine({ start: { x: sp.text, y: oben - 2 * MM }, end: { x: RECHTS, y: oben - 2 * MM }, thickness: 0.6, color: SCHWARZ }) }
        : { h: 4 * MM, zeichne: () => undefined },
    );
    if (bs && bieter) for (const [l, v, fett] of summenZeilen(bieter.nachlass ?? 0, bs)) zb.push(betragsBlock(l, v, fett));
    else if (o.preise === 'felder') {
      for (const [l, fett, einheit] of [
        ['Summe netto', true],
        ['Nachlass ohne Bedingungen', false, '%'],
        ['Summe netto nach Nachlass', false],
        [`zzgl. ${zahl(k.mwst, k.mwst % 1 ? 1 : 0)} % Umsatzsteuer`, false],
        ['Angebotssumme brutto', true],
      ] as [string, boolean, string?][])
        zb.push(betragsBlock(l, null, fett, einheit));
      if (o.bieterangaben) zb.push(unterschriftBlock());
    }
    fluss.phaseBeginnen();
    fluss.setze(zb, 'zusammenstellung');
  }

  /* ----- Fußzeile und Seitenzahlen ----- */
  const n = fluss.seiten.length;
  const fussLinks = (d.fusszeile ?? '').trim() || d.buero.split('\n')[0]?.trim() || '';
  const fussMitte = [art.name, k.datum ? `Stand ${datumDE(k.datum)}` : ''].filter(Boolean).join(' · ');
  fluss.seiten.forEach((seite, i) => {
    if (modern) {
      // Fußzeile links: eigener Text, sonst auf dem Deckblatt das Datum des LV
      const links = (d.fusszeile ?? '').trim() || (i === 0 && o.deckblatt ? datumDE(k.datum) : '');
      if (links) txt(seite, links, LINKS, FUSS - 4 * MM, 7.5, pop!.normal, GRAU);
      rechtsbuendig(seite, `Seite  ${i + 1}  /  ${n}`, RECHTS, FUSS - 4 * MM, 8, pop!.normal, GRAU);
      return;
    }
    seite.drawLine({ start: { x: LINKS, y: FUSS }, end: { x: RECHTS, y: FUSS }, thickness: 0.5, color: LINIE });
    const y = FUSS - 4 * MM;
    txt(seite, fussLinks, LINKS, y, 7.5, s.normal, GRAU);
    const mb = breiteVon(fussMitte, 7.5);
    txt(seite, fussMitte, LINKS + (BREITE - mb) / 2, y, 7.5, s.normal, GRAU);
    rechtsbuendig(seite, `Seite ${i + 1} von ${n}`, RECHTS, y, 7.5, s.normal, GRAU);
  });
  return doc.save();

  /* ----- Bausteine ----- */

  /** Deckblatt im Stil „Modern“: Bezeichnung leicht, Wert fett (erste Zeile), darunter normal; Bild nach dem Bauherrn */
  function deckblattModern(bl: Block[]) {
    const x = LINKS + 62 * MM;
    for (const [label, wert] of deckblattAngabenModern(d, bieter && bieterId !== null ? { id: bieterId, name: bieter.name, anschrift: bieter.anschrift } : undefined)) {
      if (label === 'Bild') {
        if (!bild) continue;
        const f = Math.min(BREITE / bild.width, (72 * MM) / bild.height);
        const h = bild.height * f;
        bl.push({ h: h + 9 * MM, zeichne: (seite, oben) => seite.drawImage(bild, { x: LINKS, y: oben - 3 * MM - h, width: bild.width * f, height: h }) });
        continue;
      }
      const zeilen = wert.split('\n').flatMap((z, i) => textZeilen(z, i === 0 ? 10 : 9.5, RECHTS - x, i === 0, ps!).map((t) => ({ t, erste: i === 0 })));
      zeilen.forEach((z, i) =>
        bl.push({
          h: (z.erste ? 5.2 : 4.4) * MM + (i === zeilen.length - 1 ? 4 * MM : 0),
          mitNaechstem: i < zeilen.length - 1 && zeilen.length <= 6,
          zeichne: (seite, oben) => {
            const g = oben - (z.erste ? 4 : 3.6) * MM;
            if (i === 0) txt(seite, label, LINKS, g, 9.5, pop!.leicht);
            zeileZeichnen(seite, z.t, x, g, z.erste ? 10 : 9.5, ps!);
          },
        }),
      );
    }
  }
  function ueberschriftBlock(t: string): Block {
    return {
      h: 11 * MM,
      mitNaechstem: true,
      zeichne: (seite, oben) => {
        txt(seite, t, LINKS, oben - 7 * MM, 11, pop?.fett ?? s.fett);
        seite.drawLine({ start: { x: LINKS, y: oben - 9 * MM }, end: { x: RECHTS, y: oben - 9 * MM }, thickness: 0.5, color: LINIE });
      },
    };
  }

  function betragsBlock(label: string, wert: number | null, fett: boolean, einheit = waehrung): Block {
    return {
      h: 6.5 * MM,
      mitNaechstem: true,
      zeichne: (seite, oben) => {
        const g = oben - 4.8 * MM;
        const f = fett ? s.fett : s.normal;
        txt(seite, label, sp.text, g, 9.5, f);
        if (wert === null) {
          feldLinie(seite, sp.ep, RECHTS - 5 * MM, g);
          txt(seite, einheit, RECHTS - 3.5 * MM, g, 9.5, f);
        } else rechtsbuendig(seite, `${zahl(wert, 2)} ${waehrung}`, RECHTS, g, 9.5, f);
      },
    };
  }

  function summenZeilen(nachlass: number, b: NonNullable<typeof bs>): [string, number, boolean][] {
    const z: [string, number, boolean][] = [['Summe netto', b.ohneNachlass, !nachlass]];
    if (nachlass) {
      z.push([`Nachlass ${zahl(-nachlass, 2).replace(/,00$/, '')} %`, b.netto - b.ohneNachlass, false]);
      z.push(['Summe netto nach Nachlass', b.netto, true]);
    }
    z.push([`zzgl. ${zahl(k.mwst, k.mwst % 1 ? 1 : 0)} % Umsatzsteuer`, b.mwst, false]);
    z.push([bieterId === 0 ? 'Summe brutto' : 'Angebotssumme brutto', b.brutto, true]);
    return z;
  }

  function unterschriftBlock(): Block {
    return {
      h: 20 * MM,
      zeichne: (seite, oben) => {
        const g = oben - 15 * MM;
        const mitte = LINKS + BREITE * 0.42;
        seite.drawLine({ start: { x: LINKS, y: g }, end: { x: mitte - 8 * MM, y: g }, thickness: 0.5, color: SCHWARZ });
        seite.drawLine({ start: { x: mitte, y: g }, end: { x: RECHTS, y: g }, thickness: 0.5, color: SCHWARZ });
        txt(seite, 'Ort, Datum', LINKS, g - 3.8 * MM, 8, s.normal, GRAU);
        txt(seite, 'Unterschrift und Stempel des Bieters', mitte, g - 3.8 * MM, 8, s.normal, GRAU);
      },
    };
  }
}
