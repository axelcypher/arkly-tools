/**
 * Texte der LV-Dateien: Kurz- und Langtexte stehen als RTF (Windows-1252, „\'fc“ für ü) in den Attributen. Gelesen
 * wird, was der Langtext-Editor von AVAPLAN anbietet: Absätze mit fett, kursiv, unterstrichen und Schriftfarbe (Index in
 * der Farbtabelle), Einzug, Zeilenumbrüche, Tabulatoren, Aufzählungen und nummerierte Listen sowie Textergänzungen für
 * den Bieter (Lesezeichen „APTSE=2_TE=B_NR=n“). Alles andere (Schriften, Größen, Seitenformat) wird übersprungen.
 * Geschrieben wird im Stil des Originalprogramms – mit dessen Kopf (Schriften, Farben), falls der bisherige Text einen
 * hatte, und mit dessen Listentabelle, sobald der Text Listen enthält.
 */

export interface Lauf {
  text: string;
  fett?: boolean;
  kursiv?: boolean;
  unterstrichen?: boolean;
  /** Schriftfarbe als Index in der Farbtabelle des RTF-Kopfs (\cfN; 0 bzw. fehlend = automatisch) */
  farbe?: number;
  /**
   * Teil einer Textergänzung für den Bieter (AVAPLAN: Lesezeichen „APTSE=2_TE=B_NR=n“). Der Wert kennzeichnet die
   * einzelne Ergänzung (gelesen: der volle Name samt Nummer; neu eingefügt: eine eindeutige Kennung). Aufeinander-
   * folgende Läufe mit gleicher Kennung – auch über Absätze hinweg – bilden eine Ergänzung; zwei angrenzende
   * Ergänzungen bleiben getrennt. Beim Schreiben werden die Nummern fortlaufend neu vergeben. Ein Lauf ohne Text mit
   * Kennung steht für eine leere Ergänzung.
   */
  ergaenzung?: string;
}

export interface Absatz {
  laeufe: Lauf[];
  /** Aufzählungspunkt bzw. Nummer vor dem Absatz */
  liste?: 'punkt' | 'nummer';
  /** Einzug links in Twips (\liN; 720 = 1,27 cm), nur bei Absätzen ohne Liste */
  einzug?: number;
  /** leerer Absatz innerhalb einer Textergänzung: deren Kennung (sonst trennte er die Ergänzung beim Schreiben) */
  ergaenzung?: string;
}

/** Schriftfarben, die der Langtext anbietet – Indizes der Farbtabelle im Standardkopf (wie AVAPLAN) */
export const FARBEN: { index: number; name: string; rgb: string }[] = [
  { index: 1, name: 'Rot', rgb: '#ff0000' },
  { index: 2, name: 'Grün', rgb: '#008000' },
  { index: 3, name: 'Blau', rgb: '#0000ff' },
];

/** Einzugsstufe in Twips (0,5 Zoll wie in AVAPLAN) und größter Einzug */
export const EINZUG_STUFE = 720;
export const EINZUG_MAX = 4 * EINZUG_STUFE;

/** Name einer Textergänzung des Bieters ohne Nummer */
export const ERGAENZUNG_BIETER = 'APTSE=2_TE=B';

/** Kennung einer neu eingefügten Bieter-Textergänzung (eindeutig; die Nummer vergibt das Schreiben) */
export const neueErgaenzung = () => `${ERGAENZUNG_BIETER}_NR=neu${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Name des Lesezeichens ohne Nummer („APTSE=2_TE=B_NR=3“ → „APTSE=2_TE=B“) */
export const ergaenzungsArt = (kennung: string) => kennung.replace(/_NR=[^_]*$/, '');

/** zwei Läufe mit gleicher Auszeichnung? */
export const gleicheArt = (a: Lauf, b: Lauf) =>
  !!a.fett === !!b.fett && !!a.kursiv === !!b.kursiv && !!a.unterstrichen === !!b.unterstrichen && (a.farbe ?? 0) === (b.farbe ?? 0) && (a.ergaenzung ?? '') === (b.ergaenzung ?? '');

/** Lauf ohne leere Angaben (für Vergleiche und Kopien) */
export const laufNormal = (l: Lauf): Lauf => ({
  text: l.text,
  ...(l.fett ? { fett: true } : {}),
  ...(l.kursiv ? { kursiv: true } : {}),
  ...(l.unterstrichen ? { unterstrichen: true } : {}),
  ...(l.farbe ? { farbe: l.farbe } : {}),
  ...(l.ergaenzung ? { ergaenzung: l.ergaenzung } : {}),
});

/** Formatierter Text: Absätze aus Läufen */
export type Formattext = Absatz[];

const cp1252 = new TextDecoder('windows-1252');
const ZEICHEN_ZU_BYTE = (() => {
  const m = new Map<string, number>();
  for (let b = 0x80; b <= 0xff; b++) m.set(cp1252.decode(new Uint8Array([b])), b);
  return m;
})();

const OHNE_INHALT = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'listtable', 'listoverridetable', 'generator', 'pict', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'xmlnstbl', 'rsidtbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'filetbl', 'revtbl', 'pgdsctbl']);

export const istRtf = (s: string | undefined) => !!s && /^\s*\{\\rtf/.test(s);

/** Steuerwörter für Bilder und Objekte, Tabellen, Hoch-/Tiefstellung und Durchstreichung; ein Wert 0 schaltet nur ab */
const NICHT_GEFUEHRT = /\\(?:pict|shppict|object|shp|trowd|cell|super|sub|strike|striked|up|dn)(?!0(?!\d))(?:\d+)?(?![a-zA-Z])/;

/** Enthält das RTF Inhalte, die die App weder zeigt noch beim Neuschreiben eines bearbeiteten Texts erhält? */
export function rtfNichtGefuehrt(rtf: string | undefined): boolean {
  if (!istRtf(rtf)) return false;
  // maskierte Zeichen (Rückstrich und Klammern als Text) zuerst entfernen
  return NICHT_GEFUEHRT.test(rtf!.replace(/\\[\\{}]/g, ' '));
}

interface Zustand {
  fett: boolean;
  kursiv: boolean;
  unterstrichen: boolean;
  farbe: number;
  /** Gruppe ohne sichtbaren Inhalt */
  ueberspringen: boolean;
  /** Zeichen nach \uN überspringen */
  uc: number;
  /** \listtext: Aufzählungszeichen – nicht Teil des Textes */
  listtext: boolean;
}

/** RTF lesen; Text ohne RTF-Kopf wird als einfacher Text genommen (je Zeile ein Absatz) */
export function rtfLesen(rtf: string): Formattext {
  if (!istRtf(rtf)) return textAlsAbsaetze(rtf);
  // Farben als Index der Standard-Farbtabelle führen: eine fremde Tabelle über den RGB-Wert umrechnen
  const eigeneTabelle = /\{\\colortbl[^}]*\}/.exec(rtf)?.[0];
  const farbeStandard = (() => {
    if (!eigeneTabelle || eigeneTabelle === STANDARD_FARBTABELLE) return (i: number) => i;
    const eigene = farbtabelle(eigeneTabelle) ?? [];
    const standard = farbtabelle(STANDARD_FARBTABELLE)!;
    return (i: number) => {
      const neu = eigene[i] ? standard.indexOf(eigene[i]) : -1;
      return neu > 0 ? neu : 0;
    };
  })();
  const absaetze: Absatz[] = [];
  let absatz: Absatz = { laeufe: [] };
  let listeImAbsatz: Absatz['liste'];
  /** Absatzeigenschaften gelten bis \pard: Einzug (\li) und Liste (\ls) */
  let einzug = 0;
  let inListe = false;
  /** offenes Lesezeichen einer Textergänzung (gilt über Gruppen und Absätze hinweg bis \bkmkend) */
  let ergaenzung: string | undefined;
  /** hat die offene Ergänzung schon Text? (sonst bleibt sie als leerer Lauf erhalten) */
  let ergaenzungHatText = false;
  const stapel: Zustand[] = [];
  let z: Zustand = { fett: false, kursiv: false, unterstrichen: false, farbe: 0, ueberspringen: false, uc: 1, listtext: false };
  let ueberspringeZeichen = 0;
  const text = (t: string) => {
    if (z.ueberspringen || !t) return;
    if (z.listtext) {
      listeImAbsatz = /^\s*\d/.test(t) ? 'nummer' : listeImAbsatz ?? 'punkt';
      return;
    }
    const letzt = absatz.laeufe[absatz.laeufe.length - 1];
    if (ergaenzung) ergaenzungHatText = true;
    const neu = laufNormal({ text: t, fett: z.fett, kursiv: z.kursiv, unterstrichen: z.unterstrichen, farbe: z.farbe, ergaenzung });
    if (letzt && gleicheArt(letzt, neu)) letzt.text += t;
    else absatz.laeufe.push(neu);
  };
  const absatzEnde = () => {
    if (listeImAbsatz) absatz.liste = listeImAbsatz;
    else if (einzug > 0 && !inListe) absatz.einzug = Math.min(EINZUG_MAX, einzug);
    if (ergaenzung && !absatz.laeufe.length) absatz.ergaenzung = ergaenzung;
    absaetze.push(absatz);
    absatz = { laeufe: [] };
    listeImAbsatz = undefined;
  };
  let i = 0;
  let tiefe = 0;
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === '{') {
      stapel.push({ ...z });
      tiefe++;
      i++;
      // Lesezeichen einer Textergänzung: {\*\bkmkstart Name} … {\*\bkmkend Name}
      const lz = /^\\\*\\bkmk(start|end) ([^}]*)\}/.exec(rtf.slice(i, i + 200));
      if (lz) {
        z = stapel.pop() ?? z;
        tiefe--;
        i += lz[0].length;
        const name = lz[2].trim();
        if (lz[1] === 'start' && /_TE=/.test(name)) {
          ergaenzung = name;
          ergaenzungHatText = false;
        } else if (lz[1] === 'end' && ergaenzung === name) {
          if (!ergaenzungHatText && !z.ueberspringen) {
            const nachLeerem = absatz.laeufe.length === 0 && absaetze.at(-1)?.ergaenzung === name;
            if (!nachLeerem) absatz.laeufe.push({ text: '', ergaenzung: name });
          }
          ergaenzung = undefined;
        }
        continue;
      }
      // {\*\ziel …}: unbekannte Ziele überspringen
      if (rtf.startsWith('\\*', i)) z.ueberspringen = true;
      continue;
    }
    if (c === '}') {
      z = stapel.pop() ?? z;
      tiefe--;
      i++;
      if (tiefe <= 0) break;
      continue;
    }
    if (c === '\r' || c === '\n') {
      i++;
      continue;
    }
    if (c === '\\') {
      const n = rtf[i + 1];
      if (n === '\\' || n === '{' || n === '}') {
        if (ueberspringeZeichen > 0) ueberspringeZeichen--;
        else text(n);
        i += 2;
        continue;
      }
      if (n === '\r' || n === '\n') {
        // „\“ + Zeilenumbruch = Absatz
        if (!z.ueberspringen) absatzEnde();
        i += 2;
        if (n === '\r' && rtf[i] === '\n') i++;
        continue;
      }
      if (n === "'") {
        const hex = rtf.slice(i + 2, i + 4);
        i += 4;
        if (ueberspringeZeichen > 0) {
          ueberspringeZeichen--;
          continue;
        }
        text(cp1252.decode(new Uint8Array([parseInt(hex, 16)])));
        continue;
      }
      if (n === '~') {
        text('\u00a0');
        i += 2;
        continue;
      }
      if (n === '-' || n === '_') {
        if (n === '_') text('\u2011');
        i += 2;
        continue;
      }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i));
      if (!m) {
        i += 2;
        continue;
      }
      i += m[0].length;
      const wort = m[1];
      const zahl = m[2] === undefined ? null : Number(m[2]);
      if (OHNE_INHALT.has(wort)) {
        z.ueberspringen = true;
        continue;
      }
      switch (wort) {
        case 'par':
          if (!z.ueberspringen) absatzEnde();
          break;
        case 'line':
          text('\n');
          break;
        case 'tab':
          text('\t');
          break;
        case 'b':
          z.fett = zahl !== 0;
          break;
        case 'i':
          z.kursiv = zahl !== 0;
          break;
        case 'ul':
          z.unterstrichen = zahl !== 0;
          break;
        case 'ulnone':
          z.unterstrichen = false;
          break;
        case 'plain':
          z.fett = z.kursiv = z.unterstrichen = false;
          z.farbe = 0;
          break;
        case 'cf':
          z.farbe = farbeStandard(zahl ?? 0);
          break;
        case 'pard':
          if (!z.ueberspringen) {
            einzug = 0;
            inListe = false;
          }
          break;
        case 'li':
          if (!z.ueberspringen) einzug = zahl ?? 0;
          break;
        case 'ls':
          if (!z.ueberspringen) inListe = true;
          break;
        case 'listtext':
          z.listtext = true;
          break;
        case 'uc':
          z.uc = zahl ?? 1;
          break;
        case 'u':
          if (zahl !== null) {
            text(String.fromCharCode(zahl < 0 ? zahl + 65536 : zahl));
            ueberspringeZeichen = z.uc;
          }
          break;
        case 'emdash':
          text('—');
          break;
        case 'endash':
          text('–');
          break;
        case 'bullet':
          text('•');
          break;
        case 'lquote':
          text('‘');
          break;
        case 'rquote':
          text('’');
          break;
        case 'ldblquote':
          text('„');
          break;
        case 'rdblquote':
          text('“');
          break;
      }
      continue;
    }
    if (ueberspringeZeichen > 0) {
      ueberspringeZeichen--;
      i++;
      continue;
    }
    // gewöhnlicher Text bis zum nächsten Steuerzeichen
    let j = i;
    while (j < rtf.length && !'\\{}\r\n'.includes(rtf[j])) j++;
    text(rtf.slice(i, j));
    i = j;
  }
  if (absatz.laeufe.length) absatzEnde();
  // abschließende leere Absätze gehören nicht zum Text – außer sie tragen eine (leere) Textergänzung
  const leer = (a: Absatz) => !absatzText(a).trim() && !a.ergaenzung && !a.laeufe.some((l) => l.ergaenzung);
  while (absaetze.length && leer(absaetze[absaetze.length - 1])) absaetze.pop();
  return absaetze;
}

export function textAlsAbsaetze(s: string): Formattext {
  const t = s.replace(/\r\n?/g, '\n');
  if (!t.trim()) return [];
  return t.split('\n').map((zeile) => ({ laeufe: zeile ? [{ text: zeile }] : [] }));
}

export const absatzText = (a: Absatz) => a.laeufe.map((l) => l.text).join('');

/** Formattext als einfacher Text (Absätze durch Zeilenumbruch getrennt, Aufzählungen mit „• “) */
export function alsText(f: Formattext): string {
  return f.map((a) => (a.liste === 'punkt' ? '• ' : a.liste === 'nummer' ? '– ' : '') + absatzText(a)).join('\n');
}

/** erste Zeile, z. B. als Kurztext */
export const ersteZeile = (f: Formattext) => alsText(f).split('\n').find((z) => z.trim())?.trim() ?? '';

/* ---------- Schreiben ---------- */

/** Kopf, wie ihn das Originalprogramm schreibt (Schriften Arial, Symbol, Wingdings; 16 Farben; A4-Ränder) */
export const STANDARD_KOPF =
  '{\\rtf1\\ansi\\deff0\\uc1\\ansicpg1252\\deftab720{\\fonttbl{\\f0\\fnil\\fcharset1 Arial;}{\\f1\\fnil\\fcharset2 Symbol;}{\\f2\\fnil\\fcharset2 Wingdings;}}' +
  '{\\colortbl\\red0\\green0\\blue0;\\red255\\green0\\blue0;\\red0\\green128\\blue0;\\red0\\green0\\blue255;\\red255\\green255\\blue0;\\red255\\green0\\blue255;\\red128\\green0\\blue128;\\red128\\green0\\blue0;\\red0\\green255\\blue0;\\red0\\green255\\blue255;\\red0\\green128\\blue128;\\red0\\green0\\blue128;\\red255\\green255\\blue255;\\red192\\green192\\blue192;\\red128\\green128\\blue128;\\red0\\green0\\blue0;}' +
  '\\wpprheadfoot1\\paperw12240\\paperh15840\\margl1880\\margr1880\\margt1440\\margb1440\\headery720\\footery720\\endnhere\\sectdefaultcl{\\*\\generator WPTools_7.270;}';

/** Kopf eines vorhandenen RTF (alles bis vor den ersten Absatz) – damit Schriften und Farben bleiben */
export function rtfKopf(rtf: string | undefined): string {
  if (!istRtf(rtf)) return STANDARD_KOPF;
  const m = /\{\\\*\\generator[^}]*\}/.exec(rtf!);
  if (m) return rtf!.slice(0, m.index + m[0].length);
  return STANDARD_KOPF;
}

function zeichen(t: string): string {
  let out = '';
  for (const c of t) {
    if (c === '\\' || c === '{' || c === '}') out += `\\${c}`;
    else if (c === '\n') out += '\\line ';
    else if (c === '\t') out += '\\tab ';
    else if (c === '\u00a0') out += '\\~';
    else if (c.charCodeAt(0) < 0x80) out += c;
    else {
      const b = ZEICHEN_ZU_BYTE.get(c);
      if (b !== undefined) out += `\\'${b.toString(16).toUpperCase().padStart(2, '0')}`;
      else {
        const code = c.codePointAt(0)!;
        if (code > 0xffff) {
          // Zeichen außerhalb der Grundebene als Ersatzpaar
          const s = c;
          for (let k = 0; k < s.length; k++) {
            const u = s.charCodeAt(k);
            out += `\\u${u > 32767 ? u - 65536 : u}?`;
          }
        } else out += `\\u${code > 32767 ? code - 65536 : code}?`;
      }
    }
  }
  return out;
}

function laufRtf(l: Lauf): string {
  const t = zeichen(l.text);
  const an = `${l.fett ? '\\b' : ''}${l.kursiv ? '\\i' : ''}${l.unterstrichen ? '\\ul' : ''}${l.farbe ? `\\cf${l.farbe}` : ''}`;
  return an ? `{${an} ${t}}` : t;
}

/**
 * Listentabelle, wie AVAPLAN sie schreibt: Liste 1 nummeriert (Ebene 3 „1.“, die AVAPLAN für den Knopf „Nummerierung“
 * nimmt), Liste 2 mit Punkt (Wingdings-/Symbol-Zeichen). Steht hinter dem Kopf, bevor der Text beginnt.
 */
const listentabelle = (symbol: number) =>
  '{\\*\\listtable{\\list\\listtemplateid1\n' +
  [
    [1, "\\'02\\'00.;", "\\'01"],
    [3, "\\'02\\'01.;", "\\'01"],
    [0, "\\'02\\'02.;", "\\'01"],
    [4, "\\'02\\'03);", "\\'01"],
    [2, "\\'03(\\'04);", "\\'02"],
    [4, "\\'03(\\'05);", "\\'02"],
    [0, "\\'03(\\'06);", "\\'02"],
    [0, "\\'03(\\'07);", "\\'02"],
    [0, "\\'03(\\'08);", "\\'02"],
  ]
    .map(([nfc, text, nummern]) => `{\\listlevel\\leveljc0\\levelfollow0\\levelstartat1\\levelindent360\\levelnfc${nfc}{\\leveltext${text}}{\\levelnumbers${nummern};}}\n`)
    .join('') +
  "\\listid1}{\\list\\listtemplateid2\\listsimple{\\listlevel\\leveljc0\\levelfollow0\\levelstartat1\\levelindent360\\levelnfc23{\\leveltext\\'02\\'B7\\'00;}{\\levelnumbers\\'02;}\\f" +
  symbol +
  '}\\listid2}}' +
  '{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}{\\listoverride\\listid2\\listoverridecount0\\ls2}}';

/** Index der Symbolschrift im Kopf (für den Listenpunkt „·“); ohne sie steht der Punkt in der Grundschrift */
function symbolSchrift(kopf: string): number | null {
  const m = /\{\\f(\d+)[^;}]*Symbol;\}/.exec(kopf);
  return m ? Number(m[1]) : null;
}

/** Farbtabelle eines RTF-Kopfs als Liste von #rrggbb (Index 0 = erster Eintrag) */
function farbtabelle(kopf: string): string[] | null {
  const m = /\{\\colortbl([^}]*)\}/.exec(kopf);
  if (!m) return null;
  return m[1]
    .split(';')
    .slice(0, -1)
    .map((e) => {
      const w = (n: string) => Number(new RegExp(`\\\\${n}(\\d+)`).exec(e)?.[1] ?? 0);
      return '#' + [w('red'), w('green'), w('blue')].map((x) => x.toString(16).padStart(2, '0')).join('');
    });
}

const STANDARD_FARBTABELLE = /\{\\colortbl[^}]*\}/.exec(STANDARD_KOPF)![0];

/**
 * Kopf passend zu den Farben: `Lauf.farbe` meint immer einen Index der Standard-Farbtabelle (fremde Tabellen rechnet
 * schon das Lesen um). Enthält der Text Farben und hat der übernommene Kopf eine andere oder gar keine Farbtabelle,
 * wird die Standardtabelle eingesetzt.
 */
function kopfMitFarben(kopf: string, f: Formattext): string {
  if (!f.some((a) => a.laeufe.some((l) => l.farbe))) return kopf;
  const alt = /\{\\colortbl[^}]*\}/.exec(kopf)?.[0];
  if (alt === STANDARD_FARBTABELLE) return kopf;
  if (alt) return kopf.replace(alt, STANDARD_FARBTABELLE);
  const fonts = /\{\\fonttbl(?:[^{}]|\{[^{}]*\})*\}/.exec(kopf);
  if (fonts) return kopf.replace(fonts[0], fonts[0] + STANDARD_FARBTABELLE);
  return STANDARD_KOPF;
}

/**
 * Langtext als RTF im Stil des Originalprogramms: je Absatz „\wpparid0\plain\fs20 …\par“, leere Absätze
 * „\pard\plain\wpparid0\plain\fs20\par“, Zeilen durch LF getrennt; Einzug als „\liN“, Listen mit „\lsN\ilvlN“ und
 * „{\listtext …}“ wie AVAPLAN, Textergänzungen als Lesezeichen „APTSE=2_TE=B_NR=n“ (fortlaufend nummeriert).
 * `vorher` liefert den Kopf (Schriften, Farben).
 */
export function rtfSchreiben(text: Formattext, vorher?: string): string {
  const f = text;
  const kopf = kopfMitFarben(rtfKopf(vorher), f);
  const symbol = symbolSchrift(kopf);
  let nr = 0;
  let teNr = 0;
  /** offene Textergänzung (Kennung) und ihr Lesezeichen */
  const te: { offen: { kennung: string; marke: string } | null } = { offen: null };
  const schliessen = () => {
    const t = te.offen ? `{\\*\\bkmkend ${te.offen.marke}}` : '';
    te.offen = null;
    return t;
  };
  const oeffnen = (kennung: string) => {
    te.offen = { kennung, marke: `${ergaenzungsArt(kennung)}_NR=${++teNr}` };
    return `{\\*\\bkmkstart ${te.offen.marke}}`;
  };
  /** Kennung, mit der ein Absatz beginnt (leerer Absatz innerhalb einer Ergänzung: deren Kennung) */
  const beginn = (a: Absatz | undefined) => (a ? (a.laeufe.length ? a.laeufe[0].ergaenzung : a.ergaenzung) : undefined);
  /** Absatzeigenschaften des vorigen Absatzes – bei einem Wechsel setzt \pard sie zurück */
  let vorigeArt = '';
  const zeilen: string[] = [];
  for (const [ai, a] of f.entries()) {
    let inhalt = '';
    const hatText = a.laeufe.some((l) => l.text);
    if (!a.laeufe.length && a.ergaenzung && te.offen?.kennung !== a.ergaenzung) inhalt += schliessen() + oeffnen(a.ergaenzung);
    for (const l of a.laeufe) {
      // jede Kennung ein eigenes Lesezeichen – auch zwei direkt aneinander
      if (te.offen && te.offen.kennung !== l.ergaenzung) inhalt += schliessen();
      if (!te.offen && l.ergaenzung) inhalt += oeffnen(l.ergaenzung);
      inhalt += laufRtf({ ...l, ergaenzung: undefined });
    }
    // eine Ergänzung reicht nur dann in den nächsten Absatz, wenn dieser mit ihr beginnt
    if (te.offen && beginn(f[ai + 1]) !== te.offen.kennung) inhalt += schliessen();
    const liste = hatText ? a.liste : undefined;
    const einzug = !liste && a.einzug ? Math.min(EINZUG_MAX, Math.max(0, Math.round(a.einzug))) : 0;
    const art = liste ? `liste-${liste}` : einzug ? `einzug-${einzug}` : '';
    const pard = vorigeArt && art !== vorigeArt ? '\\pard' : '';
    nr = liste === 'nummer' ? nr + 1 : 0;
    if (!hatText) {
      zeilen.push(`\\pard\\plain\\wpparid0\\plain\\fs20${inhalt ? ` ${inhalt}` : ''}\\par\n`);
      vorigeArt = '';
      continue;
    }
    let vor = pard;
    if (liste) {
      const erster = art !== vorigeArt;
      const ls = liste === 'nummer' ? '\\ls1\\ilvl2' : '\\ls2\\ilvl0';
      const zeichenText = liste === 'nummer' ? `{\\listtext\\fs20 ${nr}.\\tab}` : `{\\listtext${symbol === null ? '' : `\\f${symbol}`}\\fs20 \\'B7\\tab}`;
      vor += erster ? `${ls}${zeichenText}\\pnstart1\\li360\\fi-360` : zeichenText;
    } else if (einzug && art !== vorigeArt) vor += `\\li${einzug}`;
    zeilen.push(`${vor}\\wpparid0\\plain\\fs20 ${inhalt}\\par\n`);
    vorigeArt = art;
  }
  const listen = f.some((a) => a.liste && a.laeufe.some((l) => l.text)) ? listentabelle(symbol ?? 0) : '';
  return `${kopf}${listen}{${zeilen.join('')}}}`;
}

/** Kurztext (eine Zeile) als RTF wie im Original: „{\wpparid0\plain\fs20 …\par}“ */
export function kurztextRtf(text: string, vorher?: string): string {
  return `${rtfKopf(vorher)}{\\wpparid0\\plain\\fs20 ${zeichen(text.replace(/\s*\n\s*/g, ' '))}\\par\n}}`;
}

/** Sind zwei Formattexte gleich (Text und Auszeichnung)? */
export function gleicherText(a: Formattext, b: Formattext): boolean {
  return JSON.stringify(normal(a)) === JSON.stringify(normal(b));
}

function normal(f: Formattext): Formattext {
  // Kennungen der Textergänzungen zählen nur als „gleich“ bzw. „verschieden“ (Nummern vergibt das Schreiben neu)
  const kennungen = new Map<string, string>();
  const kennung = (k: string) => kennungen.get(k) ?? (kennungen.set(k, `e${kennungen.size + 1}`), `e${kennungen.size}`);
  return f.map((a) => ({
    laeufe: a.laeufe.filter((l) => l.text || l.ergaenzung).map((l) => laufNormal(l.ergaenzung ? { ...l, ergaenzung: kennung(l.ergaenzung) } : l)),
    ...(a.liste ? { liste: a.liste } : {}),
    ...(!a.liste && a.einzug ? { einzug: a.einzug } : {}),
    ...(!a.laeufe.length && a.ergaenzung ? { ergaenzung: kennung(a.ergaenzung) } : {}),
  }));
}
