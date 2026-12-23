/**
 * GAEB 90 (D81, D83, D84, D86) – das ältere Satzformat für Programme, die GAEB DA XML nicht lesen.
 *
 * Jede Zeile hat 80 Zeichen: Satzart in Spalte 1–2, laufende Satznummer in Spalte 75–80. Zahlen stehen ohne Komma
 * mit festen Nachkommastellen (Menge 3, Einheitspreis 2 plus eine Stelle Zehntelcent, Gesamtbetrag 2), die
 * Ordnungszahl ohne Punkte nach der OZ-Maske (höchstens 9 Stellen, z. B. „1122PPPP0“). Texte nur ohne Formatierung:
 * Kurztext 70, Langtext 55 Zeichen je Zeile. Zeichensatz IBM 850 (DOS), Zeilenende CR LF.
 *
 * Geschrieben nach den Regelungen für den Datenaustausch (GAEB 90), ohne Musterdatei geprüft: Die Spalten der
 * Sätze 00, 21 und 23 folgen der Feldbeschreibung; Lesen ist großzügig und nimmt Zahlen auch aus verschobenen Spalten.
 */

import { anzahl } from '@core/format';
import { APP_NAMEN } from '@core/appNamen';
import type { Formattext } from './rtf';
import { alsText, ersteZeile, textAlsAbsaetze } from './rtf';
import type { GaebExport, GaebGelesen } from './gaeb';
import { bedarfMitGesamtbetrag } from './gaeb';
import type { Abschnitt, Hinweis, Lv, LvElement, OzMaske, Position, PositionsArt } from '../lv/modell';
import { heuteIso } from '@core/datum';
import { leeresLv, neueId, ozDubletten } from '../lv/modell';
import { gesamtbetrag, summen } from '../lv/rechnen';

/* ---------- Zeichensatz IBM 850 ---------- */

const CP850_OBEN = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';
const ZU_CP850 = new Map([...CP850_OBEN].map((c, i) => [c, 0x80 + i]));

/**
 * Zeichen ersetzen, die IBM 850 nicht kennt – vor dem Umbruch und dem Aufbau der Sätze, denn der Ersatz kann länger sein
 * („€“ → „EUR“) und verschöbe sonst alle Spalten dahinter. Steuerzeichen (außer dem Zeilenwechsel) werden zum Leerzeichen.
 */
const zeichenErsatz = (s: string) => s.replace(/€/g, 'EUR').replace(/[„“”]/g, '"').replace(/[‚‘’]/g, "'").replace(/[–—−]/g, '-').replace(/…/g, '...');
const ersatz = (s: string) =>
  zeichenErsatz(s)
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ');

/** Text als IBM 850, ein Byte je Zeichen; was fehlt, wird ersetzt */
export function cp850(s: string): Uint8Array {
  const t = zeichenErsatz(s);
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    out[i] = c < 0x80 ? c : (ZU_CP850.get(t[i]) ?? 0x3f);
  }
  return out;
}

const ausCp850 = (b: Uint8Array) => Array.from(b, (c) => (c < 0x80 ? String.fromCharCode(c) : CP850_OBEN[c - 0x80])).join('');

/** Zeichensatz erraten: UTF-8, sonst IBM 850 oder Windows-1252 – je nachdem, welcher mehr Umlaute und weniger Steuerzeichen ergibt */
export function gaeb90Dekodieren(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // weiter unten
  }
  const wert = (s: string) => (s.match(/[äöüÄÖÜß²³]/g)?.length ?? 0) - 3 * (s.match(/[\u0080-\u009f░▒▓│┤╣║╗╝┐└┴┬├─┼╚╔╩╦╠═╬┘┌█▄▀■„”‰ˆ]/g)?.length ?? 0);
  const dos = ausCp850(bytes);
  const win = new TextDecoder('windows-1252').decode(bytes);
  return wert(win) > wert(dos) ? win : dos;
}

/* ---------- Ordnungszahl ---------- */

/** OZ-Maske nach GAEB 90: Ziffer der Ebene je Stelle, „P“ für die Position, aufgefüllt mit „0“ auf 9 Stellen */
export function gaeb90Maske(m: OzMaske): string {
  const ebenen = m.ebenen.filter((e) => e.aktiv);
  const s = ebenen.map((e, i) => String(i + 1).repeat(e.stellen)).join('') + 'P'.repeat(m.position.stellen);
  return s.padEnd(9, '0');
}

/** Stellen einer OZ-Stufe auf ihre Länge bringen (führende Nullen); null = passt nicht (zu lang, nicht numerisch) */
const stufe = (oz: string, stellen: number): string | null => (/^\d+$/.test(oz) && oz.length <= stellen ? oz.padStart(stellen, '0') : null);

/** Prüfhinweis zum GAEB-90-Export; `sperrt`: so lässt sich die Datei nicht schreiben */
export type Gaeb90Hinweis = { text: string; sperrt: boolean };

/** Was beim Export als GAEB 90 nicht geht (OZ über 9 Stellen oder nicht numerisch, Positionen neben Abschnitten) oder bedenklich ist (doppelte OZ) */
export function gaeb90Pruefen(lv: Lv): Gaeb90Hinweis[] {
  const out: Gaeb90Hinweis[] = [];
  const sperrt = (text: string) => out.push({ text, sperrt: true });
  const maske = gaeb90Maske(lv.ozMaske);
  const stellenAktiv = lv.ozMaske.ebenen.filter((e) => e.aktiv).reduce((n, e) => n + e.stellen, 0) + lv.ozMaske.position.stellen;
  if (stellenAktiv > 9) sperrt(`Die OZ-Maske hat ${stellenAktiv} Stellen – GAEB 90 erlaubt höchstens 9.`);
  const falsch: string[] = [];
  const lose: string[] = [];
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  const rek = (liste: LvElement[], pfad: string[], tiefe: number) => {
    const mitAbschnitten = liste.some((e) => e.art === 'abschnitt');
    for (const e of liste) {
      if (e.art === 'abschnitt') {
        if (!ebenen[tiefe] || stufe(e.oz, ebenen[tiefe].stellen) === null) falsch.push([...pfad, e.oz].join('.'));
        rek(e.kinder, [...pfad, e.oz], tiefe + 1);
      } else if (e.art === 'position') {
        if (stufe(e.oz, lv.ozMaske.position.stellen) === null || tiefe !== ebenen.length) falsch.push([...pfad, e.oz].join('.'));
        if (mitAbschnitten) lose.push([...pfad, e.oz].join('.'));
      }
    }
  };
  rek(lv.elemente, [], 0);
  if (stellenAktiv <= 9 && falsch.length)
    sperrt(`Ordnungszahlen passen nicht zur Maske ${maske} (nur Ziffern, Stellen je Stufe): ${falsch.slice(0, 5).join(', ')}${falsch.length > 5 ? ' …' : ''}. Vorher „Neu nummerieren“.`);
  if (lose.length) sperrt(`Positionen neben Abschnitten (${lose.slice(0, 5).join(', ')}${lose.length > 5 ? ' …' : ''}) – GAEB 90 braucht eine LV-Gruppe. Bitte vorher in einen Abschnitt verschieben.`);
  const d = ozDubletten(lv);
  if (d.length)
    out.push({
      text: `Doppelte Ordnungszahlen: ${d
        .map((x) => x.oz)
        .slice(0, 5)
        .join(', ')}${d.length > 5 ? ' …' : ''}.`,
      sperrt: false,
    });
  return out;
}

/* ---------- Schreiben ---------- */

/** Betrag ohne Komma mit `nk` Nachkommastellen, rechtsbündig mit Nullen auf `breite` Stellen; das Vorzeichen steht nicht im Feld (→ `vorzeichen`) */
const festzahl = (n: number, nk: number, breite: number) => {
  const s = String(Math.round(Math.abs(n) * 10 ** nk));
  if (s.length > breite) throw new Error(`Zahl ${n} ist für GAEB 90 zu groß (${breite} Stellen).`);
  return s.padStart(breite, '0');
};
/** Vorzeichen in der Spalte vor dem Zahlenfeld: „-“ für negative Werte, sonst leer */
const vorzeichen = (n: number) => (n < 0 ? '-' : ' ');

/** Text auf Zeilen von höchstens `breite` Zeichen umbrechen (an Leerzeichen, sonst hart) */
function umbrechen(text: string, breite: number): string[] {
  const out: string[] = [];
  for (const absatz of ersatz(text).split('\n')) {
    let rest = absatz.trimEnd();
    if (!rest) {
      out.push('');
      continue;
    }
    while (rest.length > breite) {
      let i = rest.lastIndexOf(' ', breite);
      if (i <= 0) i = breite;
      out.push(rest.slice(0, i).trimEnd());
      rest = rest.slice(i).trimStart();
    }
    out.push(rest);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/** Langtext als Textzeilen: Listen mit „- “ bzw. „1. “ vorn */
function langtextZeilen(f: Formattext): string[] {
  let nr = 0;
  const text = f
    .map((a) => {
      nr = a.liste === 'nummer' ? nr + 1 : 0;
      const t = a.laeufe.map((l) => l.text).join('');
      return a.liste === 'punkt' ? `- ${t}` : a.liste === 'nummer' ? `${nr}. ${t}` : t;
    })
    .join('\n');
  return umbrechen(text, 55);
}

export function gaeb90Schreiben(lv: Lv, o: GaebExport): Uint8Array {
  const fehler = gaeb90Pruefen(lv)
    .filter((h) => h.sperrt)
    .map((h) => h.text);
  if (fehler.length) throw new Error(fehler.join('\n'));
  const jetzt = o.jetzt ?? new Date();
  const mitPreisen = o.dp === 84 || o.dp === 86;
  const bieter = mitPreisen ? lv.bieter.find((b) => b.id === (o.bieterId ?? lv.auftrag?.bieterId ?? 0)) : undefined;
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  const ps = lv.ozMaske.position.stellen;
  const zeilen: string[] = [];
  /** Satz: Inhalt ab Spalte 3 (Felder an festen Spalten über `felder`: Spalte → Text), Satznummer in 75–80 */
  const satz = (art: string, inhalt = '', felder: [number, string][] = []) => {
    // Zeilenwechsel im Feld (mehrzeilige Bezeichnung) sprengte den Satz
    const zeile = (t: string) => ersatz(t).replace(/\n/g, ' ');
    const z = (art + zeile(inhalt)).padEnd(74, ' ').slice(0, 74).split('');
    for (const [spalte, roh] of felder) {
      const t = zeile(roh);
      for (let i = 0; i < t.length && spalte - 1 + i < 74; i++) z[spalte - 1 + i] = t[i];
    }
    zeilen.push(z.join('') + String(zeilen.length + 1).padStart(6, '0'));
  };
  const zz = (n: number) => String(n).padStart(2, '0');
  const datum = `${zz(jetzt.getDate())}.${zz(jetzt.getMonth() + 1)}.${String(jetzt.getFullYear()).slice(2)}`;

  // Kopf: 00 Eröffnung (Datenart, OZ-Maske, Ausgabejahr der Regel), 01 Datum, 02 Projekt, 03 Auftraggeber, 08 Währung
  satz('00', '', [
    [11, String(o.dp)],
    [13, 'L'],
    [63, gaeb90Maske(lv.ozMaske)],
    [72, '90'],
  ]);
  satz('01', '', [[4, datum]]);
  satz('02', ersatz(o.projektName ?? lv.kopf.projektName ?? lv.kopf.bezeichnung).slice(0, 60));
  const ag = (o.auftraggeber ?? lv.kopf.auftraggeber ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ag.length) satz('03', ersatz(ag.join(', ')).slice(0, 60));
  satz('08', '', [
    [3, lv.kopf.waehrung === 'EUR' ? 'EURO' : lv.kopf.waehrung.slice(0, 4)],
    [8, lv.kopf.waehrung === 'EUR' ? 'Euro' : lv.kopf.waehrung],
  ]);
  satz('70', ersatz(`${APP_NAMEN.ava.name} – ${lv.kopf.bezeichnung}`).slice(0, 70));

  const hinweis = (h: Hinweis) => {
    // Kurztext, Leerzeile, Langtext – der Leser trennt an der ersten Leerzeile wieder
    satz('20');
    for (const l of umbrechen(h.kurztext, 55)) satz('26', ' ' + l);
    if (alsText(h.langtext).trim() && alsText(h.langtext).trim() !== h.kurztext) {
      satz('26');
      for (const l of langtextZeilen(h.langtext)) satz('26', ' ' + l);
    }
  };
  let anzahl = 0;
  const position = (p: Position, prefix: string) => {
    const oz = (prefix + stufe(p.oz, ps)!).padEnd(9, ' ');
    const art1 = p.positionsart === 'grund' ? 'G' : p.positionsart === 'wahl' ? 'A' : 'N';
    const art2 = p.positionsart === 'bedarf' ? 'E' : 'N';
    satz('21', '', [
      [3, oz],
      [12, art1],
      [13, art2],
      [14, 'N'],
      [23, vorzeichen(p.menge ?? 0)],
      [24, festzahl(p.menge ?? 0, 3, 11)],
      [35, (p.einheit || 'psch').slice(0, 4)],
    ]);
    anzahl++;
    if (mitPreisen && bieter) {
      const ep = p.preise[String(bieter.id)]?.ep;
      const gb = gesamtbetrag(p, bieter.id);
      if (ep !== null && ep !== undefined && gb !== null) {
        const ep3 = festzahl(ep, 3, 11);
        satz('23', '', [
          [3, oz],
          [12, vorzeichen(ep)],
          [13, ep3.slice(0, 10)],
          [23, ep3.slice(10)],
          [24, vorzeichen(gb)],
          [25, festzahl(gb, 2, 12)],
        ]);
      }
    }
    for (const l of umbrechen(p.kurztext, 70).slice(0, 2)) satz('25', l);
    if (alsText(p.langtext).trim()) for (const l of langtextZeilen(p.langtext)) satz('26', ' ' + l);
  };
  const s = mitPreisen && bieter ? summen(lv) : null;
  const gruppe = (a: Abschnitt, prefix: string, tiefe: number) => {
    const eigen = prefix + stufe(a.oz, ebenen[tiefe].stellen)!;
    satz('11', '', [
      [3, eigen.padEnd(9, ' ')],
      [12, 'N'],
    ]);
    satz('12', ersatz(a.kurztext).slice(0, 40));
    // Langtext der Gruppe: Satz 20 direkt nach 12. Ist das erste Kind ein Hinweis, steht ein (leerer) Gruppentext davor,
    // sonst hielte der Leser den Hinweis für den Gruppentext.
    if (alsText(a.langtext).trim() || a.kinder[0]?.art === 'hinweis') {
      satz('20');
      if (alsText(a.langtext).trim()) for (const l of langtextZeilen(a.langtext)) satz('26', ' ' + l);
    }
    liste(a.kinder, eigen, tiefe + 1);
    satz('31', '', [[3, eigen.padEnd(9, ' ')]]);
    const summe = s?.abschnitte.get(a.id)?.get(bieter!.id);
    if (s && summe !== undefined) {
      satz('32', '', [
        [3, eigen.padEnd(9, ' ')],
        [24, vorzeichen(summe)],
        [25, festzahl(summe, 2, 12)],
      ]);
    }
  };
  const liste = (l: LvElement[], prefix: string, tiefe: number) => {
    for (const e of l) {
      if (e.art === 'abschnitt') gruppe(e, prefix, tiefe);
      else if (e.art === 'hinweis') hinweis(e);
      else position(e, prefix);
    }
  };
  liste(lv.elemente, '', 0);
  // 99 Abschluss: Summe netto (mit Preisen), Anzahl der Positionen
  const netto = s?.bieter.get(bieter!.id)?.netto;
  // Summe negativ (nur bei Gutschrift-LV denkbar): ohne Summe, das Feld hat keine Vorzeichenspalte
  satz('99', '', [...(netto !== undefined && netto >= 0 ? ([[3, festzahl(netto, 2, 12)]] as [number, string][]) : []), [66, String(anzahl).padStart(5, '0')]]);
  return cp850(zeilen.join('\r\n') + '\r\n');
}

/* ---------- Lesen ---------- */

/** UTF-8-BOM (EF BB BF) vorn abschneiden */
const ohneBom = (b: Uint8Array) => (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b);

/** sieht nach GAEB 90 aus? (Sätze mit zweistelliger Satzart, kein XML) */
export function istGaeb90(bytes: Uint8Array): boolean {
  const kopf = new TextDecoder('latin1').decode(ohneBom(bytes).slice(0, 400));
  if (/^\s*</.test(kopf)) return false;
  return /^(T0|00)/.test(kopf) && /\n(00|01|02|11|20|21)/.test(kopf.replace(/\r/g, '\n'));
}

const zahlAus = (s: string, nk: number) => {
  const t = s.trim();
  if (!/^-?\d+$/.test(t)) return null;
  return Number(t) / 10 ** nk;
};

export function gaeb90Lesen(bytes: Uint8Array): GaebGelesen {
  let quelle = gaeb90Dekodieren(ohneBom(bytes));
  // Dateien ohne Zeilenende: Blöcke zu 80 Zeichen
  if (!/[\r\n]/.test(quelle.trim()) && quelle.length >= 160 && quelle.length % 80 === 0) quelle = quelle.match(/.{80}/g)!.join('\n');
  const zeilen = quelle.split(/\r?\n|\r/).filter((z) => z.trim());
  if (!zeilen.some((z) => z.startsWith('21') || z.startsWith('11'))) throw new Error('Keine GAEB-90-Datei: weder LV-Gruppen (Satz 11) noch Positionen (Satz 21) gefunden.');
  const hinweise: string[] = [];
  let dp = 0;
  let maske = '';
  const lv = leeresLv('GAEB-Import');
  const preise = new Map<string, number>();
  let bieterName: string | undefined;

  /** Inhalt ohne Satznummer: Spalte 3–74 (bei kürzeren Zeilen bis zur letzten Zahl vor der Satznummer) */
  const inhalt = (z: string) => (z.length >= 80 ? z.slice(2, 74) : z.slice(2).replace(/\s*\d{6}\s*$/, ''));
  const stapel: { a: Abschnitt; oz: string; text?: boolean }[] = [];
  const oben: LvElement[] = [];
  const ziel = () => (stapel.length ? stapel[stapel.length - 1].a.kinder : oben);
  type Offen = { art: 'position'; p: Position; kurz: string[]; lang: string[] } | { art: 'hinweis'; h: Hinweis; lang: string[] } | { art: 'gruppe'; a: Abschnitt; lang: string[] };
  let offen: Offen | null = null;
  const abschliessen = () => {
    if (!offen) return;
    const lang = offen.lang.join('\n').replace(/\n+$/, '');
    if (offen.art === 'position') {
      offen.p.kurztext = offen.kurz.join(' ').trim() || ersteZeile(textAlsAbsaetze(lang));
      offen.p.langtext = lang.trim() ? textAlsAbsaetze(lang) : [];
    } else if (offen.art === 'hinweis') {
      // bis zur ersten Leerzeile Kurztext, danach Langtext; ohne Leerzeile: kurzer Text nur Kurztext, langer erste Zeile als Kurztext
      const text = lang.replace(/^\n+/, '');
      const leer = /\n[ \t]*\n/.exec(text);
      const kopf = (leer ? text.slice(0, leer.index) : text)
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean)
        .join(' ');
      if (leer) {
        offen.h.kurztext = kopf || 'Hinweis';
        offen.h.langtext = textAlsAbsaetze(text.slice(leer.index + leer[0].length));
      } else if (kopf.length <= 160) {
        offen.h.kurztext = kopf || 'Hinweis';
        offen.h.langtext = [];
      } else {
        const t = textAlsAbsaetze(text);
        offen.h.kurztext = ersteZeile(t) || 'Hinweis';
        offen.h.langtext = t;
      }
    } else if (lang.trim()) offen.a.langtext = textAlsAbsaetze(lang);
    offen = null;
  };
  const fest = (z: string) => z.length >= 80;
  const ozDigits = (z: string) => (fest(z) ? z.slice(2, 11) : z.slice(2).split(/\s+/)[0]).trim();
  const ebenenStellen = () => {
    const m = /^([1-9]+)(P+)/.exec(maske);
    if (!m) return null;
    const st: number[] = [];
    for (const c of m[1]) {
      const i = Number(c) - 1;
      st[i] = (st[i] ?? 0) + 1;
    }
    return { ebenen: st, position: m[2].length };
  };
  let posStellen = 4;
  let unbekannt = 0;
  const mitGesamtbetrag: string[] = [];

  for (const z of zeilen) {
    const art = z.slice(0, 2);
    const t = inhalt(z);
    switch (art) {
      case '00': {
        const m = /\b(8[1-6])\b/.exec(z.slice(2, 30)) ?? /(8[1-6])\s*L/.exec(z);
        if (m) dp = Number(m[1]);
        const mk = z.length >= 73 ? z.slice(62, 71).trim() : '';
        maske = /^[1-9]+P+[I0]*$/.test(mk) ? mk : (/[1-9]+P+[I0]*/.exec(z.slice(2))?.[0] ?? '');
        const st = ebenenStellen();
        if (st) {
          posStellen = st.position;
          lv.ozMaske = {
            ebenen: [0, 1, 2, 3].map((i) => ({ name: st.ebenen[i] ? (i === 0 ? 'Abschnitt' : 'Titel') : '', stellen: st.ebenen[i] ?? 2, schritt: 1, aktiv: i < st.ebenen.length })),
            position: { stellen: st.position, schritt: 10 },
          };
        }
        break;
      }
      case '02':
        if (t.trim()) {
          lv.kopf.bezeichnung = t.trim();
          lv.kopf.projektName = t.trim();
        }
        break;
      case '03':
        if (t.trim()) lv.kopf.auftraggeber = t.trim();
        break;
      case '04':
        if (t.trim()) bieterName = t.trim();
        break;
      case '11': {
        abschliessen();
        const voll = ozDigits(z);
        // passende Elterngruppe: deren OZ ist Anfang dieser
        while (stapel.length && !voll.startsWith(stapel[stapel.length - 1].oz)) stapel.pop();
        const eltern = stapel.length ? stapel[stapel.length - 1].oz : '';
        const a: Abschnitt = { id: neueId(), art: 'abschnitt', oz: voll.slice(eltern.length) || voll, kurztext: '', langtext: [], kinder: [] };
        ziel().push(a);
        stapel.push({ a, oz: voll });
        break;
      }
      case '12':
        if (stapel.length) {
          const a = stapel[stapel.length - 1].a;
          a.kurztext = [a.kurztext, t.trim()].filter(Boolean).join(' ');
        }
        break;
      case '20': {
        abschliessen();
        // direkt nach Satz 12 (ohne Positionen dazwischen): Langtext der Gruppe
        const g = stapel[stapel.length - 1];
        if (g && !g.a.kinder.length && !g.text) {
          g.text = true;
          offen = { art: 'gruppe', a: g.a, lang: [] };
        } else {
          const h: Hinweis = { id: neueId(), art: 'hinweis', kurztext: 'Hinweis', langtext: [], ...(stapel.length ? {} : { vorbemerkung: true }) };
          ziel().push(h);
          offen = { art: 'hinweis', h, lang: [] };
        }
        break;
      }
      case '21': {
        abschliessen();
        const voll = ozDigits(z);
        while (stapel.length && !voll.startsWith(stapel[stapel.length - 1].oz)) stapel.pop();
        const eltern = stapel.length ? stapel[stapel.length - 1].oz : '';
        const eigen = voll.slice(eltern.length, eltern.length + posStellen) || voll;
        const flags = fest(z) ? z.slice(11, 14) : (/\s([NGA])([NEM])/.exec(z)?.slice(1).join('') ?? '');
        let menge: number | null = null;
        let einheit = '';
        if (fest(z) && /^-?\d{1,11}$/.test(z.slice(23, 34).trim())) {
          menge = zahlAus(z.slice(23, 34), 3);
          if (menge !== null && z[22] === '-') menge = -menge;
          einheit = z.slice(34, 38).trim();
        } else {
          const m = /\s(-?)\s?(\d{4,11})\s*([^\d\s]\S{0,3})?\s*$/.exec(t);
          if (m) {
            menge = zahlAus(m[1] + m[2], 3);
            einheit = (m[3] ?? '').trim();
          }
        }
        let art: PositionsArt = 'normal';
        if (flags[0] === 'G') art = 'grund';
        else if (flags[0] === 'A') art = 'wahl';
        else if (flags[1] === 'E' || flags[1] === 'M') art = 'bedarf';
        if (art === 'bedarf' && flags[1] === 'M') mitGesamtbetrag.push([...stapel.map((s) => s.a.oz), eigen].join('.'));
        const p: Position = {
          id: neueId(),
          art: 'position',
          oz: eigen,
          kurztext: '',
          langtext: [],
          einheit,
          menge,
          positionsart: art,
          preise: {},
          ...(/^(h|std\.?|stunden?)$/i.test(einheit) ? { stundenlohn: true } : {}),
        };
        ziel().push(p);
        offen = { art: 'position', p, kurz: [], lang: [] };
        break;
      }
      // nur Satz 23 trägt den Einheitspreis; andere Preissätze sind ohne Muster nicht belegt und bleiben unberücksichtigt
      case '23': {
        if (offen?.art !== 'position') break;
        let ep: number | null = null;
        if (fest(z) && /^\d{10}$/.test(z.slice(12, 22))) ep = (z[11] === '-' ? -1 : 1) * (Number(z.slice(12, 22) + (z[22]?.trim() || '0')) / 1000);
        else {
          // verschobene Spalten: Vorzeichen direkt vor dem Feld; ein Minus mitten in den Ziffern ist nicht zu deuten
          const m = /(-?)(\d{10})(\d)?\s*-?(\d{12})/.exec(t) ?? /(-?)(\d{10})(\d)?/.exec(t.slice(9));
          if (m) ep = (m[1] ? -1 : 1) * (Number(m[2] + (m[3] ?? '0')) / 1000);
          else if (/-\d/.test(t.slice(9))) hinweise.push(`Einheitspreis bei ${offen.p.oz} nicht lesbar (${t.slice(9).trim()}) – bitte prüfen.`);
        }
        if (ep !== null) {
          const pfad = [...stapel.map((s) => s.a.oz), offen.p.oz].join('.');
          if (preise.has(pfad)) hinweise.push(`Ordnungszahl ${pfad} kommt mehrfach vor – der Preis ist nicht eindeutig zuzuordnen.`);
          preise.set(pfad, ep);
        }
        break;
      }
      case '25':
        if (offen?.art === 'position') offen.kurz.push(t.trim());
        break;
      case '26':
        if (offen) offen.lang.push(t.replace(/^ /, '').trimEnd());
        break;
      case '31':
        abschliessen();
        {
          const voll = ozDigits(z);
          const i = stapel.findIndex((s) => s.oz === voll);
          if (i >= 0) stapel.length = i;
          else stapel.pop();
        }
        break;
      case 'T0':
      case 'T1':
      case 'T9':
      case '01':
      case '06':
      case '08':
      case '10':
      case '22':
      case '24':
      case '30':
      case '32':
      case '33':
      case '99':
        if (art === '24' && offen?.art === 'position') hinweise.push(`Unterbeschreibungen (Satz 24) bei ${offen.p.oz} sind nicht übernommen.`);
        break;
      default:
        if (!/^[78]\d$/.test(art)) unbekannt++;
    }
  }
  abschliessen();
  lv.elemente = oben;
  lv.kopf.datum = heuteIso();
  if (mitGesamtbetrag.length) hinweise.push(bedarfMitGesamtbetrag(mitGesamtbetrag));
  if (unbekannt) hinweise.push(`${anzahl(unbekannt, 'Zeile', 'Zeilen')} mit unbekannter Satzart übergangen.`);
  if (dp === 84 && !preise.size) hinweise.push('Die Angebotsdatei enthält keine Einheitspreise.');
  return { dp, format: '90', lv, preise, ...(bieterName || dp === 84 ? { bieter: { name: bieterName ?? 'Bieter (GAEB 90)' } } : {}), hinweise };
}
