/**
 * Aufmaß im GAEB-Austausch:
 *
 * - X31 (Mengenermittlung): Aufmaßzeilen eines Stands als GAEB DA XML 3.3 schreiben und lesen – für das gemeinsame
 *   Aufmaß mit dem Auftragnehmer bzw. dessen Aufmaß zur Prüfung.
 * - X89 (Rechnung): Rechnung des Auftragnehmers lesen; ihre Mengen (aus den Aufmaßzeilen, sonst den abgerechneten
 *   Mengen) kommen als neuer Abrechnungsstand ins Aufmaß und lassen sich dort prüfen. FABRIO stellt selbst keine
 *   Rechnungen aus, deshalb gibt es X89 nur zum Lesen.
 *
 * Jede Aufmaßzeile steht wie im Aufmaßblatt nach REB-VB 23.003 als Zeile mit 80 Spalten in `QTakeoff/@Row`
 * (Kennzeichen in Spalte 13, Erläuterung 14–22, Formelnummer 30–31, Werte 32–69, Blattnummer 70–73, Zeile 74, Index
 * 75). Der Rechenansatz geht als freie Formel 91 hinaus. Geschrieben nach der Fachdokumentation und dem REB-Buch, ohne
 * Prüfung gegen das Schema; Lesen ist großzügig (auch gekürzte Zeilen anderer Programme).
 */

import { anzahl } from '@core/format';
import { APP_NAMEN } from '@core/appNamen';
import type { XmlElement } from '@core/dokumente/xml';
import { xmlLesen } from '@core/dokumente/xml';
import { gaebDekodieren } from './gaeb';
import { xmlSauber } from './xmlText';
import type { Aufmass, AufmassZeile } from '../abrechnung/aufmass';
import { mengenJeOz, ozSchluessel, zeilenMenge } from '../abrechnung/aufmass';
import type { Abschnitt, Lv, Position } from '../lv/modell';
import { neueId, ozFormat, ozVoll, positionen } from '../lv/modell';

/* ---------- Aufmaßzeile nach REB 23.003 ---------- */

export interface RebZeile {
  /** Kennzeichen: '' normal, '*' Kommentar, 'Z' Zwischensumme, 'P' Positionssumme, 'H' Hilfswert, 'S' Schätzwert */
  kz: string;
  /** Erläuterung (normal) bzw. Kommentartext (*) */
  text: string;
  /** Formelnummer, z. B. „91“ (freie Formel) */
  formel: string;
  /** Werte bzw. Rechenansatz */
  werte: string;
}

const zeileText = (n: number) => String.fromCharCode(65 + (n % 26));

/** Zeile mit 80 Spalten (ohne Datenart und OZ, die stehen im XML), Blattadresse in 70–75 */
export function rebZeile(z: RebZeile, nr: number): string {
  const s = Array<string>(75).fill(' ');
  const setze = (spalte: number, t: string, max: number) => {
    for (let i = 0; i < Math.min(t.length, max); i++) s[spalte - 1 + i] = t[i];
  };
  setze(13, z.kz || ' ', 1);
  if (z.kz === '*') setze(14, z.text, 56);
  else {
    setze(14, z.text, 9);
    setze(30, z.formel.padStart(2, ' '), 2);
    setze(32, z.werte, 38);
  }
  setze(70, String(Math.floor(nr / 26) + 1).padStart(4, '0'), 4);
  setze(74, zeileText(nr), 1);
  setze(75, '0', 1);
  return s.join('');
}

/** Rechenansatz für die freie Formel: × und x als *, : als /, Minuszeichen als - */
const alsReb = (ansatz: string) => ansatz.trim().replace(/^=/, '').replace(/[×x]/g, '*').replace(/:/g, '/').replace(/−/g, '-').replace(/\s+/g, '');

const zahlDe = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3, useGrouping: false });

/** Aufmaßzeile → REB-Zeilen: Ort/Bauteil als Erläuterung bzw. Kommentar davor, Ansatz als Formel 91 (zu lang: Ergebnis) */
export function rebZeilenVon(z: AufmassZeile): RebZeile[] {
  const out: RebZeile[] = [];
  const text = (z.text ?? '').trim();
  let ansatz = alsReb(z.ansatz);
  if (ansatz.length > 38) {
    const n = zeilenMenge(z.ansatz);
    out.push({ kz: '*', text: `${text ? `${text}: ` : ''}${z.ansatz.trim()}`.slice(0, 56), formel: '', werte: '' });
    ansatz = n === null ? '' : zahlDe(n);
  } else if (text.length > 9 || (text && !ansatz)) out.push({ kz: '*', text, formel: '', werte: '' });
  if (ansatz) out.push({ kz: '', text: text.length <= 9 && !out.length ? text : '', formel: '91', werte: ansatz });
  return out;
}

/** Zeile lesen – nach Spalten, bei gekürzten Zeilen anderer Programme nach ihrem Aussehen */
export function rebLesen(row: string): RebZeile {
  const r = row.replace(/\s+$/, '');
  if (r.length >= 32 && r.length <= 80) {
    const kz = r[12]?.trim() ?? '';
    if (kz === '*') return { kz, text: r.slice(13, 69).trim(), formel: '', werte: '' };
    return { kz, text: r.slice(13, 22).trim(), formel: r.slice(29, 31).trim(), werte: r.slice(31, 69).trim() };
  }
  // gekürzt: Blattadresse am Ende weg, „*“ = Kommentar, sonst Ansatz (ein „= Ergebnis“ dahinter fällt weg)
  const t = r.replace(/\s*\d{4}[A-Z]\d\s*$/, '').trim();
  if (t.startsWith('*')) return { kz: '*', text: t.slice(1).trim(), formel: '', werte: '' };
  const m = /^([ZPHS])\s+(.*)$/.exec(t);
  return { kz: m ? m[1] : '', text: '', formel: '91', werte: (m ? m[2] : t).replace(/=.*$/, '').trim() };
}

/* ---------- X31 schreiben ---------- */

const esc = (s: string) => xmlSauber(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const kurzXml = (s: string) => `<p><span>${esc(s)}</span></p>`;

export interface X31Export {
  stand: number;
  /** Bezeichnung und Datum des Stands (für die Kommentarzeile „Aufmaß am …“) */
  bezeichnung: string;
  datum?: string;
  projektNummer?: string;
  projektName?: string;
  jetzt?: Date;
}

/** Aufmaßzeilen eines Stands als X31 – nur Positionen mit Zeilen in diesem Stand; Menge je Position = Summe des Stands */
export function x31Schreiben(lv: Lv, a: Aufmass, o: X31Export): Uint8Array {
  const jetzt = o.jetzt ?? new Date();
  const zz = (n: number) => String(n).padStart(2, '0');
  let zaehler = 0;
  const id = () => `ID_${(++zaehler).toString(36).toUpperCase().padStart(6, '0')}`;
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  const zeilenJeOz = new Map<string, AufmassZeile[]>();
  for (const z of a.zeilen) if (z.stand === o.stand) zeilenJeOz.set(ozSchluessel(z.oz), [...(zeilenJeOz.get(ozSchluessel(z.oz)) ?? []), z]);
  const mengen = mengenJeOz(a, (s) => s === o.stand);
  let nr = 0;
  let ersteZeile = true;
  const datumText = o.datum ? o.datum.split('-').reverse().join(' ') : '';
  const item = (p: Position, pfad: Abschnitt[]): string => {
    const k = ozSchluessel(ozVoll(pfad, p));
    const zeilen = zeilenJeOz.get(k)!;
    const teile: string[] = [];
    if (ersteZeile) {
      // Kopf des Aufmaßblatts wie im REB-Beispiel: Kommentarzeile mit Datum und Stand
      teile.push(
        `<QDetermItem><QTakeoff Row="${esc(rebZeile({ kz: '*', text: `Aufmaß${datumText ? ` am ${datumText}` : ''} ${o.bezeichnung}`.trim(), formel: '', werte: '' }, nr++))}"/></QDetermItem>`,
      );
      ersteZeile = false;
    }
    for (const z of zeilen) {
      const reb = rebZeilenVon(z);
      if (reb.length) teile.push(`<QDetermItem>${reb.map((r) => `<QTakeoff Row="${esc(rebZeile(r, nr++))}"/>`).join('')}</QDetermItem>`);
    }
    return `<Item ID="${id()}" RNoPart="${esc(ozFormat(p.oz, lv.ozMaske.position.stellen))}"><Qty>${(mengen.get(k) ?? 0).toFixed(3)}</Qty><QU>${esc(p.einheit || 'psch')}</QU><QtyDeterm>${teile.join('')}</QtyDeterm></Item>`;
  };
  // Baum der Abschnitte mit gemessenen Positionen (Reihenfolge wie im LV)
  type Knoten = { a: Abschnitt | null; kinder: Map<string, Knoten>; items: string[] };
  const wurzel: Knoten = { a: null, kinder: new Map(), items: [] };
  for (const { pos, pfad } of positionen(lv)) {
    if (!zeilenJeOz.has(ozSchluessel(ozVoll(pfad, pos)))) continue;
    let kn = wurzel;
    for (const ab of pfad) {
      if (!kn.kinder.has(ab.id)) kn.kinder.set(ab.id, { a: ab, kinder: new Map(), items: [] });
      kn = kn.kinder.get(ab.id)!;
    }
    kn.items.push(item(pos, pfad));
  }
  const ctgy = (oz: string, kurz: string, inhalt: string, tiefe: number) =>
    `<BoQCtgy ID="${id()}" RNoPart="${esc(ozFormat(oz, ebenen[tiefe]?.stellen ?? 2))}"><LblTx>${kurzXml(kurz)}</LblTx>${inhalt}</BoQCtgy>`;
  const koerper = (kn: Knoten, tiefe: number): string => {
    if (!kn.kinder.size) return `<BoQBody><Itemlist>${kn.items.join('')}</Itemlist></BoQBody>`;
    const abschnitte = [...kn.kinder.values()];
    // Positionen neben Abschnitten: eigener Abschnitt am Ende (wie beim LV-Export)
    const lose = kn.items.length
      ? ctgy(
          String(Math.max(0, ...abschnitte.map((c) => Number(c.a!.oz)).filter(Number.isFinite)) + 1),
          'Positionen ohne Abschnitt',
          `<BoQBody><Itemlist>${kn.items.join('')}</Itemlist></BoQBody>`,
          tiefe,
        )
      : '';
    return `<BoQBody>${abschnitte.map((c) => ctgy(c.a!.oz, c.a!.kurztext, koerper(c, tiefe + 1), tiefe)).join('')}${lose}</BoQBody>`;
  };
  if (!wurzel.kinder.size && !wurzel.items.length) throw new Error('In diesem Stand gibt es keine Aufmaßzeilen zu Positionen des LV.');
  const bkdn = [
    ...ebenen.map((e) => `<BoQBkdn><Type>BoQLevel</Type><Length>${e.stellen}</Length><Num>Yes</Num></BoQBkdn>`),
    `<BoQBkdn><Type>Item</Type><Length>${lv.ozMaske.position.stellen}</Length><Num>Yes</Num></BoQBkdn>`,
  ].join('');
  const an = lv.auftrag ? lv.bieter.find((b) => b.id === lv.auftrag!.bieterId) : undefined;
  const ag = (lv.kopf.auftraggeber ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const xml =
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA31/3.3">` +
    `<GAEBInfo><Version>3.3</Version><VersDate>2021-05</VersDate><Date>${jetzt.getFullYear()}-${zz(jetzt.getMonth() + 1)}-${zz(jetzt.getDate())}</Date><Time>${zz(jetzt.getHours())}:${zz(jetzt.getMinutes())}:${zz(jetzt.getSeconds())}</Time><ProgSystem>${APP_NAMEN.ava.name}</ProgSystem></GAEBInfo>` +
    `<PrjInfo><NamePrj>${esc(o.projektNummer ?? lv.kopf.nummer ?? '')}</NamePrj><LblPrj>${esc(o.projektName ?? lv.kopf.projektName ?? lv.kopf.bezeichnung)}</LblPrj></PrjInfo>` +
    `<QtyDeterm><DP>31</DP><QtyDetermInfo><MethodDescription>REB23003-2009</MethodDescription><ProjDescr>${esc(`${lv.kopf.bezeichnung} – ${o.bezeichnung}`)}</ProjDescr></QtyDetermInfo>` +
    (ag.length ? `<OWN><Address><Name1>${esc(ag[0])}</Name1></Address></OWN>` : '') +
    (an && an.id !== 0 ? `<CTR><Address><Name1>${esc(an.name)}</Name1></Address></CTR>` : '') +
    `<BoQ ID="${id()}"><BoQInfo><Name>${esc(lv.kopf.nummer ?? '1')}</Name><LblTx>${kurzXml(lv.kopf.bezeichnung)}</LblTx>${bkdn}</BoQInfo>${koerper(wurzel, 0)}</BoQ>` +
    `</QtyDeterm></GAEB>\n`;
  return new TextEncoder().encode(xml);
}

/* ---------- X31 / X89 lesen ---------- */

const ohnePraefix = (n: string) => n.replace(/^[^:]+:/, '');
const text = (el: XmlElement | undefined): string => (el ? el.text + el.kinder.map(text).join('') : '');
const k = (el: XmlElement | undefined, name: string) => el?.kinder.find((x) => ohnePraefix(x.name) === name);
/** erstes Element mit einem der Namen, irgendwo unterhalb */
function suche(el: XmlElement, namen: string[]): XmlElement | undefined {
  for (const c of el.kinder) {
    if (namen.includes(ohnePraefix(c.name))) return c;
    const t = suche(c, namen);
    if (t) return t;
  }
  return undefined;
}
const zahl = (s: string | undefined) => {
  const t = s?.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export interface GelesenePosition {
  /** volle OZ aus den Stufen der Datei, z. B. „01.02.0010“ */
  oz: string;
  /** Aufmaßzeilen (aus QTakeoff) */
  zeilen: { text?: string; ansatz: string }[];
  /** Menge der Position in der Datei (Qty) */
  menge: number | null;
}

export interface GaebAufmassGelesen {
  dp: number;
  positionen: GelesenePosition[];
  /** Rechnungsangaben (X89), soweit erkannt */
  rechnung?: { nr?: string; datum?: string; art?: string; netto?: number; brutto?: number };
  /** Datum aus der Kommentarzeile „Aufmaß am TT MM JJJJ“ */
  datum?: string;
  hinweise: string[];
}

/** X31 oder X89 lesen (Phase aus DP bzw. Namensraum) */
export function gaebAufmassLesen(bytes: Uint8Array): GaebAufmassGelesen {
  const quelle = gaebDekodieren(bytes);
  let doc: XmlElement;
  try {
    doc = xmlLesen(quelle);
  } catch (e) {
    throw new Error(`Die GAEB-Datei ist beschädigt oder unvollständig: ${e instanceof Error ? e.message : String(e)}`);
  }
  const gaeb = doc.kinder.find((x) => ohnePraefix(x.name) === 'GAEB');
  if (!gaeb) throw new Error('Keine GAEB-XML-Datei (Wurzel „GAEB“ fehlt).');
  const ns = Object.values(gaeb.attr).find((v) => /GAEB_DA_XML\/DA(\d+)/.test(v)) ?? '';
  const dp = zahl(text(suche(gaeb, ['DP']))) ?? zahl(/DA(\d+)/.exec(ns)?.[1]) ?? 0;
  if (dp !== 31 && dp !== 89)
    throw new Error(`Die Datei ist Phase ${dp || 'unbekannt'} – hier passen nur Mengenermittlung (X31) und Rechnung (X89). Ein LV bzw. Angebot bitte über „GAEB-Datei“ im LV einlesen.`);
  const boq = suche(gaeb, ['BoQ']);
  if (!boq) throw new Error('Die Datei enthält kein Leistungsverzeichnis (BoQ).');
  const hinweise: string[] = [];
  const out: GelesenePosition[] = [];
  let datum: string | undefined;
  let unbekannteFormel = 0;
  let hilfswerte = 0;
  /** erste Kommentarzeile der Datei schon gesehen? (Kopf „Aufmaß am … Stand“, auch ohne Datum) */
  let kopfGesehen = false;
  const rek = (el: XmlElement, pfad: string[]) => {
    for (const c of el.kinder) {
      const n = ohnePraefix(c.name);
      if (n === 'BoQCtgy') rek(c, [...pfad, c.attr.RNoPart ?? '']);
      else if (n === 'Item') {
        const zeilen: GelesenePosition['zeilen'] = [];
        let kommentar = '';
        // Zeilen mit ihrer Gruppe (QDetermItem): ein Kommentar gehört zur nächsten Zeile derselben Gruppe,
        // steht er allein (Überschrift wie „EG“), wird er eine Textzeile ohne Ansatz
        const rows: { row: string; gruppe: number }[] = [];
        let gruppen = 0;
        const sammle = (e: XmlElement, gruppe: number) => {
          for (const x of e.kinder) {
            const xn = ohnePraefix(x.name);
            if (xn === 'QTakeoff') rows.push({ row: x.attr.Row ?? text(x), gruppe });
            else sammle(x, xn === 'QDetermItem' ? ++gruppen : gruppe);
          }
        };
        sammle(c, 0);
        let gruppe = -1;
        for (const { row, gruppe: g } of rows) {
          if (g !== gruppe) {
            if (kommentar) zeilen.push({ text: kommentar, ansatz: '' });
            kommentar = '';
            gruppe = g;
          }
          const r = rebLesen(row);
          if (r.kz === '*') {
            const erste = !kopfGesehen;
            kopfGesehen = true;
            if (erste && /^Aufma(?:ß|ss)(?=\s|$)/i.test(r.text)) {
              const d = /Aufma(?:ß|ss)\s+(?:am|vom)\s+(\d{1,2})[ .](\d{1,2})[ .](\d{2,4})/i.exec(r.text);
              if (d && !datum) datum = `${d[3].length === 2 ? `20${d[3]}` : d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`;
              continue;
            }
            if (r.text) kommentar = kommentar ? `${kommentar} ${r.text}` : r.text;
            continue;
          }
          if (r.kz === 'Z' || r.kz === 'P') continue;
          if (r.kz === 'H') {
            hilfswerte++;
            continue;
          }
          if (r.formel && r.formel !== '91' && r.formel !== '0' && r.formel !== '00') {
            unbekannteFormel++;
            zeilen.push({ text: `REB-Formel ${r.formel}: ${r.werte}`, ansatz: '' });
            continue;
          }
          if (!r.werte) continue;
          const t = [kommentar, r.text].filter(Boolean).join(' ');
          zeilen.push({ ...(t ? { text: t } : {}), ansatz: r.werte.replace(/\*/g, ' × ').replace(/\s+/g, ' ').trim() });
          kommentar = '';
        }
        if (kommentar) zeilen.push({ text: kommentar, ansatz: '' });
        out.push({ oz: [...pfad, c.attr.RNoPart ?? ''].filter(Boolean).join('.'), zeilen, menge: zahl(text(k(c, 'Qty'))) });
      } else rek(c, pfad);
    }
  };
  rek(boq, []);
  if (unbekannteFormel) hinweise.push(`${anzahl(unbekannteFormel, 'Zeile', 'Zeilen')} mit einer REB-Formel außer der freien Formel 91 – als Text übernommen, ohne Menge. Bitte den Ansatz nachtragen.`);
  if (hilfswerte) hinweise.push(`${anzahl(hilfswerte, 'Hilfswert-Zeile', 'Hilfswert-Zeilen')} (Kennzeichen H) übergangen; Zeilen, die darauf verweisen, rechnen dann nicht.`);
  let rechnung: GaebAufmassGelesen['rechnung'];
  if (dp === 89) {
    const t = (namen: string[]) => text(suche(gaeb, namen)).trim() || undefined;
    const d = t(['InvoiceDate', 'InvDate']);
    rechnung = {
      nr: t(['InvoiceNo', 'InvNo', 'InvoiceNumber']),
      datum: d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : undefined,
      art: t(['InvoiceType', 'InvType', 'TypeOfInvoice']),
      netto: zahl(t(['TotalNet', 'Total'])) ?? undefined,
      brutto: zahl(t(['TotalGross'])) ?? undefined,
    };
  }
  return { dp, positionen: out, ...(rechnung ? { rechnung } : {}), ...(datum ? { datum } : {}), hinweise };
}

/* ---------- ins Aufmaß ---------- */

export interface AufmassImport {
  aufmass: Aufmass;
  /** Positionen mit übernommenen Zeilen */
  positionen: number;
  zeilen: number;
  /** OZ ohne passende Position im LV */
  ohnePosition: string[];
}

/**
 * Gelesene Mengen als Zeilen des Stands `stand` ins Aufmaß. Positionen mit Aufmaßzeilen bringen diese mit; solche
 * nur mit Menge (Rechnung ohne Aufmaß) eine Zeile mit der Menge – ist sie kumuliert (`kumuliert`, Abschlagsrechnung
 * „bis heute“), zählt nur der Zuwachs gegenüber den Ständen davor.
 */
export function aufmassAusGaeb(lv: Lv, a: Aufmass, g: GaebAufmassGelesen, stand: number, o: { kumuliert?: boolean; quelle?: string } = {}): AufmassImport {
  const lvOz = new Map(positionen(lv).map(({ pos, pfad }) => [ozSchluessel(ozVoll(pfad, pos)), ozVoll(pfad, pos)]));
  const bisher = mengenJeOz(a, (s) => s >= 1 && s < stand);
  const neu: AufmassZeile[] = [];
  const ohnePosition: string[] = [];
  let anzahl = 0;
  for (const p of g.positionen) {
    const key = ozSchluessel(p.oz);
    const oz = lvOz.get(key);
    if (!oz) {
      if (p.zeilen.length || p.menge) ohnePosition.push(p.oz);
      continue;
    }
    const vorher = neu.length;
    if (p.zeilen.length) for (const z of p.zeilen) neu.push({ id: neueId('m'), oz, stand, ansatz: z.ansatz, ...(z.text ? { text: z.text } : {}) });
    else if (p.menge !== null) {
      // auch Menge 0: kumuliert nimmt sie bisher Abgerechnetes zurück
      const menge = o.kumuliert && stand > 0 ? Math.round((p.menge - (bisher.get(key) ?? 0)) * 1000) / 1000 : p.menge;
      if (menge) neu.push({ id: neueId('m'), oz, stand, ansatz: zahlDe(menge), text: o.quelle ?? (o.kumuliert ? 'laut Rechnung (abzüglich bisher)' : 'laut Rechnung') });
    }
    if (neu.length > vorher) anzahl++;
  }
  return { aufmass: { ...a, zeilen: [...a.zeilen, ...neu] }, positionen: anzahl, zeilen: neu.length, ohnePosition };
}
