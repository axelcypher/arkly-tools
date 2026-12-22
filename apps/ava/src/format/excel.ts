/**
 * Excel-Export: LV (mit Preisen eines Bieters bzw. des Kostenansatzes) und Preisspiegel aller Bieter. Gesamtbeträge
 * der Positionen stehen als Formel (Menge × EP) mit dem gerechneten Wert, damit Änderungen in Excel nachrechnen;
 * Summen von Abschnitten und LV als Werte (wie in FABRIO gerechnet: nur zählende Positionen).
 */

import type { Lv } from '../lv/modell';
import { durchlaufen, ozVoll, zaehltInSumme } from '../lv/modell';
import { gewerteteBieter, summen } from '../lv/rechnen';
import { alsText } from './rtf';
import type { XBlatt, XZelle } from './xlsxSchreiben';
import { xlsxSchreiben } from './xlsxSchreiben';
import { zellName } from '@core/dokumente/xlsx';
import { prozentText } from '@core/format';

/** Excel nimmt höchstens 32 767 Zeichen je Zelle */
const zellText = (t: string) => (t.length > 32767 ? `${t.slice(0, 32766)}…` : t);

const ART: Record<string, string> = { bedarf: 'Bedarfsposition', wahl: 'Wahlposition', grund: 'Grundposition', zulage: 'Zulage' };

export interface ExcelKopf {
  projekt?: string;
  stand?: string;
}

/** Menge ohne überflüssige Nachkommastellen: ganze Zahlen ohne, sonst bis drei Stellen */
const mengeZelle = (m: number | null): XZelle => (m === null ? null : { wert: m, stil: Number.isInteger(m) ? 'ganz' : 'menge' });
const ZAHL_KOPF = new Set(['Menge', 'EP', 'GB']);
/** Spalten nach einer rechtsbündigen Zahl: mit Einzug */
const EINZUG_KOPF = new Set(['Einheit', 'Art']);
const einzug = (t: string | null | undefined): XZelle => (t ? { wert: t, stil: 'einzug' } : null);

const kopfZeilen = (lv: Lv, titel: string, k: ExcelKopf): XZelle[][] => [
  [{ wert: titel, stil: 'titel' }],
  [`${lv.kopf.bezeichnung}${lv.kopf.nummer ? ` (LV-Nr. ${lv.kopf.nummer})` : ''}`],
  [[k.projekt, k.stand ? `Stand ${k.stand}` : ''].filter(Boolean).join(' · ')],
  [],
];

/** LV mit den Preisen eines Bieters (0 = Kostenansatz) */
export function lvBlatt(lv: Lv, bieterId: number, o: ExcelKopf & { langtext?: boolean } = {}): XBlatt {
  const s = summen(lv);
  const b = lv.bieter.find((x) => x.id === bieterId);
  const lt = !!o.langtext;
  const kopf = kopfZeilen(lv, `Leistungsverzeichnis${b && bieterId !== 0 ? ` – ${b.name}` : bieterId === 0 ? ' – Kostenansatz' : ''}`, o);
  const spalten = ['OZ', 'Kurztext', ...(lt ? ['Langtext'] : []), 'Menge', 'Einheit', 'EP', 'GB', 'Art'];
  const zeilen: XZelle[][] = [...kopf, spalten.map((t) => ({ wert: t, stil: ZAHL_KOPF.has(t) ? ('kopfZahl' as const) : EINZUG_KOPF.has(t) ? ('kopfEinzug' as const) : ('kopf' as const) }))];
  const cMenge = lt ? 4 : 3;
  for (const { el, pfad } of durchlaufen(lv.elemente)) {
    const z = zeilen.length + 1;
    if (el.art === 'abschnitt') {
      const sum = s.abschnitte.get(el.id)?.get(bieterId);
      zeilen.push([{ wert: ozVoll(pfad, el), stil: 'fett' }, { wert: el.kurztext, stil: 'fett' }, ...(lt ? [null] : []), null, null, null, sum ? { wert: sum, stil: 'betragFett' } : null]);
    } else if (el.art === 'hinweis') {
      zeilen.push([el.vorbemerkung ? 'VB' : 'H', el.kurztext, ...(lt ? [{ wert: zellText(alsText(el.langtext)), stil: 'umbruch' as const }] : [])]);
    } else {
      const p = el.preise[String(bieterId)];
      const ep = p?.ep ?? null;
      const pauschal = p?.pauschal ?? null;
      const gb = s.positionen.get(el.id)?.get(bieterId);
      const m = zellName(z, cMenge);
      const e = zellName(z, cMenge + 2);
      const art = [ART[el.positionsart], el.nachtrag ? `Nachtrag ${el.nachtrag}` : '', el.stundenlohn ? 'Stundenlohn' : ''].filter(Boolean).join(', ');
      zeilen.push([
        ozVoll(pfad, el),
        el.kurztext,
        ...(lt ? [{ wert: zellText(alsText(el.langtext)), stil: 'umbruch' as const }] : []),
        mengeZelle(el.menge),
        einzug(el.einheit),
        ep !== null ? { wert: ep, stil: 'betrag' } : null,
        pauschal !== null
          ? { wert: pauschal, stil: 'betrag' }
          : ep !== null && el.menge !== null && p?.menge == null
            ? { wert: gb ?? null, stil: 'betrag', formel: `ROUND(${m}*${e},2)` }
            : gb !== undefined
              ? { wert: gb, stil: 'betrag' }
              : null,
        einzug(art),
      ]);
    }
  }
  const bs = s.bieter.get(bieterId);
  const cGb = cMenge + 3;
  const leer = Array<XZelle>(cGb - 2).fill(null);
  zeilen.push([]);
  if (bs) {
    if (bs.ohneNachlass !== bs.netto) {
      zeilen.push([...leer, { wert: 'Summe', stil: 'fett' }, { wert: bs.ohneNachlass, stil: 'betrag' }]);
      zeilen.push([...leer, `Nachlass ${b?.nachlass ? prozentText(-b.nachlass, { stellen: 2 }) : ''}`.trim(), { wert: Math.round((bs.netto - bs.ohneNachlass) * 100) / 100, stil: 'betrag' }]);
    }
    zeilen.push([...leer, { wert: 'Summe netto', stil: 'fett' }, { wert: bs.netto, stil: 'betragFett' }]);
    zeilen.push([...leer, `zzgl. USt ${prozentText(lv.kopf.mwst, { stellen: 2 })}`, { wert: bs.mwst, stil: 'betrag' }]);
    zeilen.push([...leer, { wert: 'Summe brutto', stil: 'fett' }, { wert: bs.brutto, stil: 'betragFett' }]);
  }
  return {
    name: bieterId === 0 ? 'LV' : `LV ${b?.name ?? bieterId}`,
    zeilen,
    kopfZeilen: kopf.length + 1,
    breiten: [12, 50, ...(lt ? [70] : []), 11, 9, 14, 14, 18],
    quer: lt,
  };
}

/** Preisspiegel: je Position EP und GB aller gewerteten Bieter (und des Kostenansatzes), darunter die Summen */
export function preisspiegelBlatt(lv: Lv, o: ExcelKopf = {}): XBlatt {
  const s = summen(lv);
  const ids = [0, ...gewerteteBieter(lv)].filter((id) => lv.bieter.some((b) => b.id === id));
  const name = (id: number) => lv.bieter.find((b) => b.id === id)?.name ?? `Bieter ${id}`;
  const kopf = kopfZeilen(lv, 'Preisspiegel', o);
  const zeilen: XZelle[][] = [
    ...kopf,
    // zweizeiliger Kopf: Bieter über EP und GB (zusammengefasst), darunter „EP“ und „GB“
    [
      { wert: 'OZ', stil: 'kopf' },
      { wert: 'Kurztext', stil: 'kopf' },
      { wert: 'Menge', stil: 'kopfZahl' },
      { wert: 'Einheit', stil: 'kopfEinzug' },
      ...ids.flatMap((id) => [
        { wert: name(id), stil: 'kopfZahl' as const },
        { wert: null, stil: 'kopfZahl' as const },
      ]),
    ],
    [
      { wert: null, stil: 'kopf' },
      { wert: null, stil: 'kopf' },
      { wert: null, stil: 'kopfZahl' },
      { wert: null, stil: 'kopfEinzug' },
      ...ids.flatMap(() => [
        { wert: 'EP', stil: 'kopfZahl' as const },
        { wert: 'GB', stil: 'kopfZahl' as const },
      ]),
    ],
  ];
  const kz = kopf.length + 1;
  const zusammen = [...['A', 'B', 'C', 'D'].map((c) => `${c}${kz}:${c}${kz + 1}`), ...ids.map((_, i) => `${zellName(kz, 5 + 2 * i)}:${zellName(kz, 6 + 2 * i)}`)];
  for (const { el, pfad } of durchlaufen(lv.elemente)) {
    if (el.art === 'hinweis') continue;
    if (el.art === 'abschnitt') {
      zeilen.push([
        { wert: ozVoll(pfad, el), stil: 'fett' },
        { wert: el.kurztext, stil: 'fett' },
        null,
        null,
        ...ids.flatMap((id) => [null, { wert: s.abschnitte.get(el.id)?.get(id) ?? null, stil: 'betragFett' as const }]),
      ]);
      continue;
    }
    zeilen.push([
      ozVoll(pfad, el),
      zaehltInSumme(el.positionsart) ? el.kurztext : `${el.kurztext} (${ART[el.positionsart] ?? el.positionsart})`,
      mengeZelle(el.menge),
      einzug(el.einheit),
      ...ids.flatMap((id) => [
        { wert: el.preise[String(id)]?.ep ?? null, stil: 'betrag' as const },
        { wert: s.positionen.get(el.id)?.get(id) ?? null, stil: 'betrag' as const },
      ]),
    ]);
  }
  zeilen.push([]);
  const summe = (titel: string, f: (id: number) => number | null, fett = false, anzahl = false) =>
    zeilen.push([
      null,
      { wert: titel, stil: fett ? 'fett' : 'normal' },
      null,
      null,
      ...ids.flatMap((id) => [null, { wert: f(id), stil: anzahl ? ('ganz' as const) : fett ? ('betragFett' as const) : ('betrag' as const) }]),
    ]);
  summe('Summe ohne Nachlass', (id) => s.bieter.get(id)?.ohneNachlass ?? null);
  summe('Summe netto nach Nachlass', (id) => s.bieter.get(id)?.netto ?? null, true);
  summe(`Summe brutto (USt ${prozentText(lv.kopf.mwst, { stellen: 2 })})`, (id) => s.bieter.get(id)?.brutto ?? null, true);
  summe('Positionen ohne Preis', (id) => (id === 0 ? null : (s.bieter.get(id)?.ohnePreis ?? null)), false, true);
  return { name: 'Preisspiegel', zeilen, zusammen, kopfZeilen: kopf.length + 2, breiten: [12, 45, 10, 9, ...ids.flatMap(() => [11, 13])], quer: true };
}

/** Mappe mit dem LV (Preise eines Bieters) und, wenn es Bieter gibt, dem Preisspiegel */
export function lvAlsExcel(lv: Lv, o: ExcelKopf & { bieterId?: number; langtext?: boolean; preisspiegel?: boolean } = {}): Uint8Array {
  const blaetter = [lvBlatt(lv, o.bieterId ?? 0, o)];
  if (o.preisspiegel && gewerteteBieter(lv).length) blaetter.push(preisspiegelBlatt(lv, o));
  return xlsxSchreiben(blaetter, { titel: lv.kopf.bezeichnung });
}
