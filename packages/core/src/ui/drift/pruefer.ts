import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Prüfung gegen Drift zwischen den Apps (drift.test.ts): zählt je App, was am gemeinsamen Bausatz vorbei gebaut ist. Nur
 * für Tests. Der CSS-Leser kennt, was in den Stylesheets hier vorkommt (Regeln, verschachtelte At-Regeln, Kommentare,
 * Zeichenketten) – kein vollständiger CSS-Parser.
 */

export const REGELN = {
  schriftgrade: 'feste Schriftgrade statt var(--fs-…)',
  abstaende: 'feste Abstände ab 4px (margin, padding, gap) statt var(--s…)',
  skalenRechnung: 'Skalenwert mit eigenem Faktor umgerechnet (calc um --fs-… bzw. krumme Vielfache von --s…) statt einer Stufe der Skala',
  deckkraft: 'gedämpfter Text über Deckkraft unter 0,7 statt --muted (Kontrast)',
  farben: 'feste Farben im CSS statt Variablen',
  farbenCode: 'feste Farben in Komponenten statt Variablen oder Kerndaten',
  toteKlassen: 'Klassen im CSS, die niemand verwendet',
  baseUeberschreibungen: 'Regeln, die nur Klassen oder Elemente aus dem Kern treffen (Anpassung gehört in den Kern)',
  dialogUeberschriften: 'eigene Regel für Überschriften (h2–h4) in Dialogen – trifft auch die gemeinsamen Dialoge',
  felder: 'eigene Fassung von Feld, Kästchen mit Text oder Auswahlkarte statt .field, .toggle, Auswahlkarten',
  speicher: 'localStorage/indexedDB direkt statt über platform/lokal bzw. platform/zwischenstand',
  dateiMenues: 'eigenes Menü „Datei“ statt dateiMenue/dateiTeil',
  dateiKuerzel: 'eigene Tasten für Speichern, Öffnen, Drucken, Verlauf statt useDateiKuerzel',
  dialogSelektoren: 'eigene Abfrage offener Dialoge statt dialogOffen()',
  druckHuellen: 'eigene Hülle der Druckansicht statt Druckansicht',
  titel: 'Fenstertitel selbst gesetzt statt useProjektApp',
  schliessen: 'eigener Schließschutz (beforeunload) statt des Kern-Helfers',
} as const;
export type Regel = keyof typeof REGELN;

export interface Fund {
  regel: Regel;
  /** Pfad ab dem Quellordner */
  datei: string;
  zeile: number;
  text: string;
}

export interface Ausnahme {
  regel: Regel;
  /** Ende des Dateipfads; ohne = alle Dateien */
  datei?: string;
  /** regulärer Ausdruck auf den Text des Funds */
  muster: string;
  grund: string;
}

export interface Grenzen {
  grenzen: Partial<Record<Regel, number>>;
  ausnahmen: Ausnahme[];
}

/* ---------- CSS lesen ---------- */

export interface CssRegel {
  selektoren: string[];
  /** umgebende At-Regeln, äußere zuerst */
  in: string[];
  zeile: number;
  deklarationen: { name: string; wert: string; zeile: number }[];
}

/** an Kommas außerhalb von Klammern trennen */
function trennen(s: string): string[] {
  const teile: string[] = [];
  let tiefe = 0;
  let von = 0;
  for (let i = 0; i < s.length; i++) {
    if ('(['.includes(s[i])) tiefe++;
    else if (')]'.includes(s[i])) tiefe--;
    else if (s[i] === ',' && tiefe === 0) {
      teile.push(s.slice(von, i));
      von = i + 1;
    }
  }
  return [...teile, s.slice(von)].map((t) => t.trim().replace(/\s+/g, ' ')).filter(Boolean);
}

export function cssRegeln(quelle: string): CssRegel[] {
  // Kommentare durch Leerraum ersetzen, damit die Zeilen stimmen
  const css = quelle.replace(/\/\*[\s\S]*?\*\//g, (k) => k.replace(/[^\n]/g, ' '));
  const regeln: CssRegel[] = [];
  const stapel: { kopf: string; regel: CssRegel | null }[] = [];
  let puffer = '';
  let zeile = 1;
  let anfang = 1;
  let zeichenkette = '';
  let klammern = 0;
  const deklaration = () => {
    const regel = stapel[stapel.length - 1]?.regel;
    const i = puffer.indexOf(':');
    if (regel && i > 0)
      regel.deklarationen.push({
        name: puffer.slice(0, i).trim(),
        wert: puffer
          .slice(i + 1)
          .trim()
          .replace(/\s+/g, ' '),
        zeile: anfang,
      });
    puffer = '';
  };
  for (const c of css) {
    if (c === '\n') zeile++;
    if (zeichenkette) {
      puffer += c;
      if (c === zeichenkette) zeichenkette = '';
      continue;
    }
    if (c === '"' || c === "'") zeichenkette = c;
    if (c === '(') klammern++;
    if (c === ')') klammern--;
    if (klammern === 0 && c === '{') {
      const kopf = puffer.trim();
      const at = stapel.map((s) => s.kopf).filter((k) => k.startsWith('@'));
      const regel = kopf.startsWith('@') && !/^@(page|font-face)/.test(kopf) ? null : { selektoren: trennen(kopf), in: at, zeile: anfang, deklarationen: [] };
      if (regel) regeln.push(regel);
      stapel.push({ kopf, regel });
      puffer = '';
    } else if (klammern === 0 && c === '}') {
      deklaration();
      stapel.pop();
    } else if (klammern === 0 && c === ';') deklaration();
    else {
      if (!puffer.trim() && c.trim()) anfang = zeile;
      puffer += c;
    }
  }
  return regeln;
}

/** `var(…)` samt Ersatzwert entfernen – ein Ersatzwert ist keine feste Angabe */
function ohneVar(wert: string): string {
  for (;;) {
    const i = wert.indexOf('var(');
    if (i < 0) return wert;
    let tiefe = 0;
    let j = i + 3;
    for (; j < wert.length; j++) {
      if (wert[j] === '(') tiefe++;
      else if (wert[j] === ')' && --tiefe === 0) break;
    }
    wert = `${wert.slice(0, i)}${wert.slice(j + 1)}`;
  }
}

const FARBE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(|\b(?:white|black|red|green|blue|yellow|orange|gray|grey|silver|purple|magenta|cyan|pink|brown)\b/i;
const klassenIn = (selektor: string) => [...selektor.replace(/\[[^\]]*\]/g, '').matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]);

/** Klassen eines Stylesheets */
export const cssKlassen = (css: string): Set<string> => new Set(cssRegeln(css).flatMap((r) => r.selektoren.flatMap(klassenIn)));
/** Variablen, die ein Stylesheet unter `:root` setzt */
export const cssVariablen = (css: string): Set<string> =>
  new Set(
    cssRegeln(css)
      .filter((r) => r.selektoren.includes(':root'))
      .flatMap((r) => r.deklarationen.map((d) => d.name))
      .filter((n) => n.startsWith('--')),
  );

/** Schriftgrad aus einer Rechnung mit --fs-…, Abstand als krummes Vielfaches eines Skalenwerts (ganze Vielfache und Summen sind erlaubt) */
function skalaUmgerechnet(name: string, wert: string): boolean {
  if (!/\bcalc\(/.test(wert)) return false;
  if (name === 'font-size' || name === 'font') return /var\(--fs-/.test(wert);
  if (!ABSTAND.test(name)) return false;
  const skala = String.raw`var\(--s\d\)`;
  const faktoren = [...wert.matchAll(new RegExp(String.raw`(\d*\.?\d+)\s*\*\s*${skala}|${skala}\s*\*\s*(\d*\.?\d+)`, 'g'))].map((m) => Number(m[1] ?? m[2]));
  return faktoren.some((f) => !Number.isInteger(f));
}
const ABSTAND = /^(margin|padding|gap|row-gap|column-gap)(-|$)/;

/** gesperrt, gezogen, Symbol, Bild oder Form (Punkt, Balken, Griff, Raster): kein Text, der lesbar bleiben muss */
const KEIN_LESETEXT = /disabled|gesperrt|\bsvg\b|\.symbol|::(before|after|placeholder|-webkit)|quelle|zieh|statuspunkt|ampel|balken|handle|\.grid-|\bimg\b/i;
/** Klassen in `:not(…)` schränken nur aus – sie machen eine Regel nicht zu einer eigenen */
const ohneNicht = (selektor: string): string => {
  const i = selektor.indexOf(':not(');
  if (i < 0) return selektor;
  let tiefe = 0;
  let j = i + 4;
  for (; j < selektor.length; j++) {
    if (selektor[j] === '(') tiefe++;
    else if (selektor[j] === ')' && --tiefe === 0) break;
  }
  return ohneNicht(selektor.slice(0, i) + selektor.slice(j + 1));
};

export interface CssUmfeld {
  /** Bezeichner und Wortanfänge aus dem Code (siehe `codeWoerter`) */
  verwendet: CodeWoerter;
  /** Klassen des Kerns; ohne = der Kern selbst wird geprüft */
  kernKlassen?: ReadonlySet<string>;
  /** Variablen des Kerns: sie in einer App neu zu setzen zählt als feste Farbe */
  kernVariablen?: ReadonlySet<string>;
}

export function cssFunde(css: string, datei: string, o: CssUmfeld): Fund[] {
  const funde: Fund[] = [];
  const regeln = cssRegeln(css);
  const tot = new Set<string>();
  for (const r of regeln) {
    const keyframes = r.in.some((a) => a.startsWith('@keyframes'));
    const druck = r.in.some((a) => /^@media[^{]*\bprint\b/.test(a)) || r.selektoren.some((s) => s.startsWith('@page'));
    const melden = (regel: Regel, zeile: number, text: string) => funde.push({ regel, datei, zeile, text });
    for (const d of r.deklarationen) {
      const text = `${r.selektoren.join(', ')} { ${d.name}: ${d.wert} }`;
      const wert = ohneVar(d.wert);
      if ((d.name === 'font-size' || d.name === 'font') && new RegExp(druck ? '\\dpx' : '\\d(px|pt)').test(wert)) melden('schriftgrade', d.zeile, text);
      if (skalaUmgerechnet(d.name, d.wert)) melden('skalenRechnung', d.zeile, text);
      if (d.name === 'opacity' && !keyframes && Number(wert) > 0 && Number(wert) < 0.7 && !r.selektoren.every((s) => KEIN_LESETEXT.test(s))) melden('deckkraft', d.zeile, text);
      if (ABSTAND.test(d.name) && [...wert.matchAll(/(\d*\.?\d+)px/g)].some((m) => Number(m[1]) >= 4)) melden('abstaende', d.zeile, text);
      if ((!d.name.startsWith('--') || o.kernVariablen?.has(d.name)) && FARBE.test(wert.replace(/url\([^)]*\)|'[^']*'|"[^"]*"/g, ''))) melden('farben', d.zeile, text);
    }
    if (keyframes || r.selektoren.some((s) => s.startsWith('@'))) continue;
    for (const s of r.selektoren) {
      for (const k of klassenIn(s)) {
        if (tot.has(k) || istVerwendet(k, o.verwendet)) continue;
        tot.add(k);
        melden('toteKlassen', r.zeile, `.${k}`);
      }
      if (!o.kernKlassen || /#(?!root\b)[\w-]+/.test(s.replace(/\[[^\]]*\]/g, '')) || /\[data-eintrag/.test(s)) continue;
      if (/^(:root|html|body|#root)(\[[^\]]*\])*$/.test(s)) continue;
      const nackt = ohneNicht(s);
      const klassen = klassenIn(nackt);
      // eine eigene Klasse am Dialog (.modal.eigener h3) trifft nur ihn, eine an der Überschrift nur sie
      if (/(^|[\s>+~])h[2-4](?![\w-])[^\s>+~.]*$/.test(nackt) && klassen.includes('modal') && klassen.every((k) => o.kernKlassen!.has(k))) {
        melden('dialogUeberschriften', r.zeile, s);
        continue;
      }
      if (klassen.every((k) => o.kernKlassen!.has(k))) melden('baseUeberschreibungen', r.zeile, s);
    }
  }
  return funde;
}

/* ---------- Code lesen ---------- */

export interface CodeWoerter {
  woerter: Set<string>;
  /** Anfänge zusammengesetzter Klassen (`br-ampel-${x}`, 'pk-' + x) */
  anfaenge: Set<string>;
}

export function codeWoerter(quellen: Iterable<string>): CodeWoerter {
  const woerter = new Set<string>();
  const anfaenge = new Set<string>();
  for (const q of quellen) {
    for (const m of q.matchAll(/[A-Za-z_][\w-]*/g)) woerter.add(m[0]);
    for (const m of q.matchAll(/([A-Za-z_][\w-]*-)(?:\$\{|['"`]\s*\+)/g)) anfaenge.add(m[1]);
  }
  return { woerter, anfaenge };
}

const istVerwendet = (klasse: string, w: CodeWoerter) => w.woerter.has(klasse) || [...w.anfaenge].some((a) => klasse.startsWith(a));

/** Kommentare durch Leerraum ersetzen (Zeilen bleiben; `https://` ist kein Kommentar) */
const ohneKommentare = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|(?<![:\w'"`/])\/\/[^\n]*/g, (k) => k.replace(/[^\n]/g, ' '));

const DIALOG = 'modal-backdrop|report-backdrop|aria-modal|role=\\\\?["\']?(?:alert)?dialog';
const CODE_REGELN: { regel: Regel; muster: RegExp; nur?: RegExp; wenn?: RegExp }[] = [
  { regel: 'farbenCode', muster: /(['"`])#[0-9a-f]{3,8}\1/gi, nur: /\.tsx$/ },
  // Kästchen bzw. Optionsfeld als erstes Kind eines Labels mit eigener Klasse (ohne .toggle, .radio-row); ein Label ohne Klasse gestaltet sein Behälter
  { regel: 'felder', muster: /<label\b(?=[^>]*\bclassName=)(?![^>]*\b(?:toggle|radio-row)\b)[^>]*>\s*<input\s+type="(?:checkbox|radio)"/g, nur: /\.tsx$/ },
  // Beschriftung .field-label in einem Label mit eigener Klasse
  { regel: 'felder', muster: /<label\b(?=[^>]*\bclassName=)(?![^>]*\b(?:field|toggle|feldraster-\w+)\b)[^>]*>\s*<span className="field-label"/g, nur: /\.tsx$/ },
  { regel: 'speicher', muster: /\b(?:localStorage|indexedDB)\b/g },
  { regel: 'dateiMenues', muster: /<MenueKnopf\b[^<]*>\s*Datei\s*<\/MenueKnopf>/g },
  { regel: 'dateiKuerzel', muster: /===\s*(['"])[sopnzy]\1/gi, wenn: /\b(?:ctrlKey|metaKey)\b/ },
  { regel: 'dialogSelektoren', muster: new RegExp(`\\.(?:querySelector(?:All)?|closest|matches)(?:<[^(]*>)?\\(\\s*(['"\`])(?:(?!\\1)[\\s\\S])*(?:${DIALOG})`, 'g') },
  { regel: 'druckHuellen', muster: /className=[^>]*\breport-backdrop\b/g, nur: /\.tsx$/ },
  { regel: 'titel', muster: /\bdocument\.title\s*=(?!=)/g },
  { regel: 'schliessen', muster: /(['"])beforeunload\1/g, wenn: /addEventListener/ },
];

export function codeFunde(quelle: string, datei: string): Fund[] {
  const code = ohneKommentare(quelle);
  const zeilen = code.split('\n');
  return CODE_REGELN.flatMap(({ regel, muster, nur, wenn }) => {
    if ((nur && !nur.test(datei)) || (wenn && !wenn.test(code))) return [];
    return [...code.matchAll(muster)].map((m) => {
      const zeile = code.slice(0, m.index).split('\n').length;
      return { regel, datei, zeile, text: zeilen[zeile - 1].trim() };
    });
  });
}

/* ---------- App prüfen ---------- */

function dateienIn(ordner: string, endung: RegExp): string[] {
  if (!existsSync(ordner)) return [];
  return readdirSync(ordner, { withFileTypes: true }).flatMap((e) => {
    const p = join(ordner, e.name);
    if (e.isDirectory()) return e.name === '__fixtures__' || e.name === 'drift' ? [] : dateienIn(p, endung);
    return endung.test(e.name) && !/\.test\.tsx?$|\.d\.ts$/.test(e.name) ? [p] : [];
  });
}

export interface Quelle {
  /** Pfad ab `src` mit „/“ */
  datei: string;
  text: string;
}
export const quellenIn = (ordner: string, endung: RegExp): Quelle[] => dateienIn(ordner, endung).map((p) => ({ datei: relative(ordner, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') }));

/** Funde ohne Ausnahmen, dazu Ausnahmen, die auf nichts (mehr) zutreffen */
export function ohneAusnahmen(funde: Fund[], ausnahmen: Ausnahme[]): { funde: Fund[]; unbenutzt: Ausnahme[] } {
  const trifft = (a: Ausnahme, f: Fund) => a.regel === f.regel && (!a.datei || f.datei.endsWith(a.datei)) && new RegExp(a.muster).test(f.text);
  return { funde: funde.filter((f) => !ausnahmen.some((a) => trifft(a, f))), unbenutzt: ausnahmen.filter((a) => !funde.some((f) => trifft(a, f))) };
}

/** Abweichungen von den Grenzen: zu viele Funde, oder die Grenze liegt über dem Bestand und muss sinken */
export function grenzenPruefen(funde: Fund[], grenzen: Grenzen['grenzen']): string[] {
  return (Object.keys(REGELN) as Regel[]).flatMap((regel) => {
    const treffer = funde.filter((f) => f.regel === regel);
    const grenze = grenzen[regel] ?? 0;
    if (treffer.length > grenze) {
      const liste = treffer.slice(0, 60).map((f) => `    ${f.datei}:${f.zeile}  ${f.text.slice(0, 160)}`);
      return [`${regel}: ${treffer.length} statt höchstens ${grenze} – ${REGELN[regel]}\n${liste.join('\n')}${treffer.length > 60 ? `\n    … und ${treffer.length - 60} weitere` : ''}`];
    }
    return treffer.length < grenze ? [`${regel}: Bestand ${treffer.length}, Grenze ${grenze} – Grenze auf ${treffer.length} senken`] : [];
  });
}
