import { spalteText } from '../dokumente/xlsxRechnen';
import type { ExportContext, Row, Value } from './context';
import { belongsTo, globalMitFormat, isCollection, lookupNamed, mitZusatz, parseFilters, vergleiche, zusaetzeLesen } from './context';
import type { Zusaetze } from './context';

type Collection = string;

/**
 * Vorlagen-Engine für Tabellen (unabhängig von Excel-Bibliotheken).
 *
 * Eingabe: die Zeilen eines Tabellenblatts (Zellwerte, Formeln als { formula }).
 * Ausgabe: die erzeugten Zeilen; jede kennt ihre Vorlagenzeile (für Formatierung).
 *
 *  - {{#geschoss}} … {{/geschoss}} wiederholt den Zeilenblock je Datensatz (auch verschachtelt).
 *    Steht die Markierung allein in einer Zeile, entfällt diese Zeile in der Ausgabe.
 *  - Eine Zeile mit einem Platzhalter einer noch nicht gebundenen Sammlung ({{raum.name}}) wird je
 *    Datensatz wiederholt – innerhalb eines Blocks nur für die zugehörigen Datensätze.
 *  - Filter: {{raum[wofl].name}} (unbekannte benannte Filter treffen nie zu; an einer im Block gebundenen Sammlung
 *    wirkt der Filter als Bedingung auf deren Datensatz); Modifikator |einmal: nur in der ersten Wiederholungszeile.
 *  - {{#wenn raum[nebenflaeche]}} … {{/wenn}} gibt den Block einmal aus, wenn die Bedingung zutrifft (siehe bedingung).
 *  - Leere Blockinstanzen entfallen: Wiederholungszeilen und verschachtelte Blöcke liefern keinen Datensatz,
 *    bzw. – ohne solche – alle Zahlenwerte des Blockdatensatzes sind 0 (laufende Nummern zählen nicht).
 *  - Formeln werden auf die erzeugten Zeilen umgeschrieben (siehe translateFormula).
 */

export type CellValue = string | number | boolean | Date | null | { formula: string } | { richText: { text: string }[] };

export interface TemplateRow {
  /** Zeilennummer in der Vorlage (1-basiert) */
  r: number;
  /** nur belegte Zellen: Spalte (1-basiert) → Wert */
  cells: Map<number, CellValue>;
}

export interface OutputRow {
  src: number;
  cells: Map<number, CellValue>;
}

/* ---------- Platzhalter ---------- */

/** Platzhalter {{…}} (immer neue RegExp: global mit lastIndex-Zustand) – auch für die Vorlagenprüfung */
export const PH = () => /\{\{\s*([^{}]+?)\s*\}\}/g;
const BLOCK_START = /^#\s*([a-z][a-z0-9]*)\s*(?:\[([^\]]*)\])?$/i;
const BLOCK_END = /^\/\s*([a-z][a-z0-9]*)\s*$/i;
const WENN_START = /^#\s*wenn\b\s*(.+)$/i;
/** Vergleich in einer Bedingung, Operator außerhalb eckiger Klammern: summe.wofl>100, raum[wofl]>=3 */
export const VERGLEICH = /^((?:[^[\]=!<>]|\[[^\]]*\])+?)\s*(!=|>=|<=|=|>|<)\s*(.*)$/;

interface KeyInfo {
  coll?: Collection;
  filter?: string;
  field?: string;
  named?: string;
  scalar?: string;
  /** Zusätze |einmal, |vor:, |nach: */
  z: Zusaetze;
}

function parseKey(raw: string, ctx: ExportContext): KeyInfo {
  const mod = zusaetzeLesen(raw);
  const key = mod.key;
  // ein vorhandener Einzelwert geht vor – auch wenn sein Präfix wie eine Sammlung heißt ({{lageplan.angerechnet_auf}})
  if (Object.prototype.hasOwnProperty.call(ctx.scalars, key)) return { scalar: key, z: mod };
  const named = /^([a-z][a-z0-9]*):(.+)\.([a-z0-9_]+)$/i.exec(key);
  if (named && ctx.byName?.[named[1].toLowerCase()]) return { named: key, z: mod };
  const m = /^([a-z][a-z0-9]*)(?:\[([^\]]*)\])?\.([a-z0-9_]+)$/i.exec(key);
  if (m && isCollection(ctx, m[1].toLowerCase())) return { coll: m[1].toLowerCase(), filter: m[2], field: m[3], z: mod };
  return { scalar: key, z: mod };
}

export function cellText(v: CellValue | undefined): string | null {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && 'richText' in v) return v.richText.map((r) => r.text).join('');
  return null;
}

type Bindings = Record<Collection, Row | undefined>;

function lookup(k: KeyInfo, ctx: ExportContext, b: Bindings): Value | undefined {
  if (k.named) return lookupNamed(k.named, ctx);
  if (k.coll && k.field) {
    const row = b[k.coll];
    if (!row) return undefined;
    if (k.field.startsWith('_')) return undefined;
    // Filter an einer schon gebundenen Sammlung: Bedingung auf den gebundenen Datensatz (sonst leer)
    if (k.filter && !parseFilters(k.filter, ctx.filters).every((p) => p(row))) return '';
    return row[k.field] ?? '';
  }
  if (k.scalar !== undefined) return k.scalar in ctx.scalars ? ctx.scalars[k.scalar] : globalMitFormat(k.scalar, ctx);
  return undefined;
}

/** Zellinhalt mit Platzhaltern auflösen; Einzelplatzhalter liefern den Rohwert (Zahl bleibt Zahl) */
function resolveCell(text: string, ctx: ExportContext, b: Bindings, firstOfRepeat: boolean): CellValue {
  const zahl = (v: Value) => (typeof v === 'number' ? v.toLocaleString('de-DE', { maximumFractionDigits: 3 }) : v);
  // Inhalt ungekürzt aus der Markierung, damit Leerzeichen in |vor:/|nach: erhalten bleiben
  const whole = /^\s*(\{\{[^{}]+\}\})\s*$/.exec(text);
  if (whole) {
    const k = parseKey(whole[1].slice(2, -2), ctx);
    if (k.z.einmal && !firstOfRepeat) return null;
    const v = lookup(k, ctx, b);
    if (v === undefined) return text;
    if (v === '') return null;
    // mit Text davor/danach wird die Zahl zu Text
    return k.z.vor || k.z.nach ? mitZusatz(zahl(v), k.z) : v;
  }
  const out = text.replace(PH(), (m) => {
    const k = parseKey(m.slice(2, -2), ctx);
    if (k.z.einmal && !firstOfRepeat) return '';
    const v = lookup(k, ctx, b);
    if (v === undefined) return m;
    return mitZusatz(zahl(v), k.z);
  });
  return out === '' ? null : out;
}

/** Spaltenbuchstabe zu einer Spaltennummer (1 → A) */
export const colLetter = spalteText;

/* ---------- Blockstruktur ---------- */

interface BlockNode {
  kind: 'block';
  id: number;
  coll: Collection;
  filter?: string;
  /** Bedingungsblock {{#wenn …}}: einmal ausgeben, wenn die Bedingung zutrifft (bindet keinen Datensatz) */
  wenn?: string;
  children: Node[];
}
interface RowNode {
  kind: 'row';
  row: TemplateRow;
  /** Blöcke, in denen die Zeile liegt (außen → innen) */
  blocks: number[];
}
type Node = BlockNode | RowNode;

function parseStructure(rows: TemplateRow[], ctx: ExportContext): { nodes: Node[]; blocksOfRow: Map<number, number[]> } {
  const root: Node[] = [];
  const stack: BlockNode[] = [];
  const blocksOfRow = new Map<number, number[]>();
  let nextId = 1;
  const current = () => (stack.length ? stack[stack.length - 1].children : root);

  for (const row of rows) {
    let start: { coll: Collection; filter?: string; wenn?: string } | null = null;
    let end = false;
    let endWenn = false;
    let content = false;
    const cells = new Map(row.cells);
    for (const [col, v] of row.cells) {
      const t = cellText(v);
      if (t === null) {
        if (v !== null && v !== undefined) content = true;
        continue;
      }
      let rest = t;
      for (const m of t.matchAll(PH())) {
        const inner = m[1].trim();
        const w = WENN_START.exec(inner);
        const s = BLOCK_START.exec(inner);
        const e = BLOCK_END.exec(inner);
        if (w) {
          start = { coll: '', wenn: w[1].trim() };
          rest = rest.replace(m[0], '');
        } else if (s && isCollection(ctx, s[1].toLowerCase())) {
          start = { coll: s[1].toLowerCase(), filter: s[2] };
          rest = rest.replace(m[0], '');
        } else if (e && isCollection(ctx, e[1].toLowerCase())) {
          end = true;
          rest = rest.replace(m[0], '');
        } else if (e && e[1].toLowerCase() === 'wenn') {
          endWenn = true;
          rest = rest.replace(m[0], '');
        }
      }
      if (rest !== t) {
        if (rest.trim() === '') cells.delete(col);
        else cells.set(col, rest);
      }
      if (rest.trim() !== '') content = true;
    }
    if (start) {
      const b: BlockNode = { kind: 'block', id: nextId++, coll: start.coll, filter: start.filter, wenn: start.wenn, children: [] };
      current().push(b);
      stack.push(b);
    }
    // Zeilen, die nur aus einer Markierung bestehen, erscheinen nicht in der Ausgabe
    if (content || (!start && !end && !endWenn)) {
      const blocks = stack.map((b) => b.id);
      blocksOfRow.set(row.r, blocks);
      current().push({ kind: 'row', row: { r: row.r, cells }, blocks });
    }
    if (end && stack.length) stack.pop();
    // {{/wenn}} schließt nur einen Bedingungsblock – ein verwaistes Ende lässt den umgebenden Block offen
    if (endWenn && stack.length && stack[stack.length - 1].wenn !== undefined) stack.pop();
  }
  return { nodes: root, blocksOfRow };
}

/* ---------- Expansion ---------- */

interface OutMeta {
  src: number;
  /** Block-ID → Instanznummer */
  inst: Map<number, number>;
  bindings: Bindings;
  first: boolean;
  /** Wiederholungszeile ohne Datensatz (Platzhalter leeren) */
  empty?: boolean;
}

function rowRepeat(row: TemplateRow, bound: Bindings, ctx: ExportContext): { coll: Collection; filter?: string } | null {
  let coll: Collection | undefined;
  const filters = new Set<string>();
  for (const v of row.cells.values()) {
    const t = cellText(v);
    if (!t) continue;
    for (const m of t.matchAll(PH())) {
      const k = parseKey(m[1], ctx);
      if (!k.coll || bound[k.coll]) continue;
      coll ??= k.coll;
      // alle Filter der Sammlung in dieser Zeile gelten gemeinsam (z. B. {{raum.nummer}} … {{raum[wofl].name}})
      if (k.coll === coll && k.filter) filters.add(k.filter);
    }
  }
  if (!coll) return null;
  return { coll, filter: filters.size ? [...filters].join(',') : undefined };
}

function itemsFor(coll: Collection, filter: string | undefined, bound: Bindings, ctx: ExportContext): Row[] {
  const preds = parseFilters(filter, ctx.filters);
  return (ctx.collections[coll] ?? []).filter((row) => {
    for (const [pc, pr] of Object.entries(bound)) if (pr && !belongsTo(coll, row, pc, pr, ctx)) return false;
    return preds.every((p) => p(row));
  });
}

/** Felder, die einen Datensatz nur bezeichnen – zählen nicht als Wert eines Blocks */
const KENNUNGEN = new Set(['nr', 'kg']);

/** Inhalt einer Blockinstanz – entscheidet, ob sie leer ist und entfällt */
interface Inhalt {
  /** Wiederholungszeilen und verschachtelte Blöcke */
  repeats: number;
  /** davon erzeugte Datensätze */
  produced: number;
  /** Zahlenwerte des Blockdatensatzes in den übrigen Zeilen, davon ungleich 0 */
  values: number;
  nonzero: number;
}

const leer = (c: Inhalt) => (c.repeats > 0 ? c.produced === 0 : c.values > 0 && c.nonzero === 0);

/** Wert für eine Bedingung: nicht 0, nicht leer und nicht „nein“, „0“ oder „false“ */
const gefuellt = (v: Value | undefined) =>
  typeof v === 'number' ? Math.abs(v) > 1e-9 : typeof v === 'string' && v.trim() !== '' && !/^(nein|0|false)$/i.test(v.trim());

/**
 * Bedingung eines {{#wenn …}}-Blocks, ausgewertet im umgebenden Block:
 *  - Sammlung, auch gefiltert (raum[nebenflaeche], bgf[s]): es gibt mindestens einen Datensatz
 *  - Wert (summe.wofl, geschoss.sohle, geschoss:EG.wofl, projekt.code): nicht 0, nicht leer, nicht „nein“;
 *    Feld einer nicht gebundenen Sammlung (raum[wofl].wofl): bei mindestens einem Datensatz
 *  - mit Vergleich (summe.wofl>100, raum[wofl]>=3 = Anzahl, raum.flaeche>20 = mindestens ein Datensatz)
 *  - [nebenflaeche!=0, dg]: Filter auf den umgebenden Datensatz, auf oberster Ebene auf die Projektsummen (summe.*)
 *  - „!“ davor kehrt die Bedingung um; Unbekanntes gilt als nicht erfüllt
 */
function bedingung(expr: string, ctx: ExportContext, b: Bindings): boolean {
  let e = expr.trim();
  const neg = e.startsWith('!');
  if (neg) e = e.slice(1).trim();
  return erfuellt(e, ctx, b) !== neg;
}

function erfuellt(e: string, ctx: ExportContext, b: Bindings): boolean {
  const bereich = /^\[([^\]]*)\]$/.exec(e);
  if (bereich) {
    // innerster Datensatz zuletzt, damit seine Felder gelten
    const r: Row = {};
    for (const [k, v] of Object.entries(ctx.scalars)) if (k.startsWith('summe.')) r[k.slice(6)] = v;
    for (const row of Object.values(b)) if (row) Object.assign(r, row);
    return parseFilters(bereich[1], ctx.filters).every((p) => p(r));
  }
  const vgl = VERGLEICH.exec(e);
  const links = vgl ? vgl[1].trim() : e;
  const test = (v: Value | undefined) => (vgl ? vergleiche(v, vgl[2], vgl[3]) : gefuellt(v));
  const coll = /^([a-z][a-z0-9]*)(?:\[([^\]]*)\])?$/i.exec(links);
  if (coll && isCollection(ctx, coll[1].toLowerCase())) {
    const n = itemsFor(coll[1].toLowerCase(), coll[2], b, ctx).length;
    return vgl ? vergleiche(n, vgl[2], vgl[3]) : n > 0;
  }
  const k = parseKey(links, ctx);
  if (k.coll && k.field && !b[k.coll]) return !k.field.startsWith('_') && itemsFor(k.coll, k.filter, b, ctx).some((r) => test(r[k.field!]));
  return test(lookup(k, ctx, b));
}

/** Zahlenwerte des Blockdatensatzes (Sammlung `coll`) in einer Zeile zählen */
function zaehleWerte(row: TemplateRow, coll: Collection, ctx: ExportContext, b: Bindings, c: Inhalt) {
  for (const v of row.cells.values()) {
    const t = cellText(v);
    if (!t) continue;
    for (const m of t.matchAll(PH())) {
      const k = parseKey(m[1], ctx);
      if (k.coll !== coll || !k.field || KENNUNGEN.has(k.field)) continue;
      const val = lookup(k, ctx, b);
      if (typeof val !== 'number') continue;
      c.values++;
      if (Math.abs(val) > 1e-9) c.nonzero++;
    }
  }
}

export function expandTemplate(rows: TemplateRow[], ctx: ExportContext): OutputRow[] {
  const { nodes, blocksOfRow } = parseStructure(rows, ctx);
  const metas: OutMeta[] = [];

  // `coll`: Sammlung des umgebenden Blocks – dessen Zahlenwerte entscheiden mit, ob die Instanz leer ist
  const expand = (list: Node[], bound: Bindings, inst: Map<number, number>, topLevel: boolean, coll?: Collection): Inhalt => {
    const c: Inhalt = { repeats: 0, produced: 0, values: 0, nonzero: 0 };
    for (const n of list) {
      if (n.kind === 'row') {
        const rep = rowRepeat(n.row, bound, ctx);
        if (!rep) {
          metas.push({ src: n.row.r, inst, bindings: bound, first: true });
          if (coll) zaehleWerte(n.row, coll, ctx, bound, c);
          continue;
        }
        c.repeats++;
        const items = itemsFor(rep.coll, rep.filter, bound, ctx);
        items.forEach((it, i) => metas.push({ src: n.row.r, inst, bindings: { ...bound, [rep.coll]: it }, first: i === 0 }));
        c.produced += items.length;
        // außerhalb von Blöcken bleibt eine leere Zeile stehen, damit das Layout erhalten bleibt
        if (!items.length && topLevel) metas.push({ src: n.row.r, inst, bindings: bound, first: true, empty: true });
      } else if (n.wenn !== undefined) {
        // Bedingungsblock: zählt nicht als Wiederholung, sein Inhalt gehört zum umgebenden Block
        if (!bedingung(n.wenn, ctx, bound)) continue;
        const childInst = new Map(inst);
        childInst.set(n.id, 0);
        const r = expand(n.children, bound, childInst, topLevel, coll);
        c.repeats += r.repeats;
        c.produced += r.produced;
        c.values += r.values;
        c.nonzero += r.nonzero;
      } else {
        c.repeats++;
        itemsFor(n.coll, n.filter, bound, ctx).forEach((it, i) => {
          const mark = metas.length;
          const childInst = new Map(inst);
          childInst.set(n.id, i);
          if (leer(expand(n.children, { ...bound, [n.coll]: it }, childInst, false, n.coll))) metas.length = mark; // leere Instanz verwerfen
          else c.produced++;
        });
      }
    }
    return c;
  };
  expand(nodes, {}, new Map(), true);

  const tplByRow = new Map(rows.map((r) => [r.r, r]));
  // Vorlagenzeile → erzeugte Ausgabezeilen (1-basiert)
  const outBySrc = new Map<number, number[]>();
  metas.forEach((m, i) => {
    let arr = outBySrc.get(m.src);
    if (!arr) outBySrc.set(m.src, (arr = []));
    arr.push(i + 1);
  });

  return metas.map((m, i) => {
    const cells = new Map<number, CellValue>();
    const tpl = tplByRow.get(m.src);
    // Markierungen wurden in parseStructure entfernt – dortige Zellen verwenden
    const node = findRowNode(nodes, m.src);
    for (const [col, v] of (node?.row.cells ?? tpl?.cells ?? new Map()) as Map<number, CellValue>) {
      if (v && typeof v === 'object' && 'formula' in v) {
        cells.set(col, { formula: translateFormula(v.formula, i + 1, m, metas, outBySrc, blocksOfRow) });
        continue;
      }
      const t = cellText(v);
      if (t !== null && PH().test(t)) {
        cells.set(col, m.empty ? null : resolveCell(t, ctx, m.bindings, m.first));
        continue;
      }
      cells.set(col, v);
    }
    return { src: m.src, cells };
  });
}

function findRowNode(nodes: Node[], r: number): RowNode | undefined {
  for (const n of nodes) {
    if (n.kind === 'row' && n.row.r === r) return n;
    if (n.kind === 'block') {
      const f = findRowNode(n.children, r);
      if (f) return f;
    }
  }
  return undefined;
}

/* ---------- Formeln ---------- */

const REF = /(^|[^A-Za-z0-9_.!$'"])(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?(?![A-Za-z0-9_(])/g;

/**
 * Schreibt Zeilenbezüge einer Formel auf die erzeugten Zeilen um:
 *  - Bezug auf die eigene Vorlagenzeile → eigene Ausgabezeile
 *  - Bezug auf eine andere Zeile → deren Ausgabe im selben Block (gemeinsame Blöcke müssen übereinstimmen)
 *  - Bereiche → alle passenden Ausgabezeilen; zusammenhängend als A1:A9, sonst als Liste A3,A7,A11
 *    (z. B. SUMME über die Zwischensummen aller Geschossblöcke)
 *  - keine passende Zeile → 0
 */
function translateFormula(
  formula: string,
  selfRow: number,
  self: OutMeta,
  metas: OutMeta[],
  outBySrc: Map<number, number[]>,
  blocksOfRow: Map<number, number[]>,
): string {
  const selfBlocks = blocksOfRow.get(self.src) ?? [];
  const candidates = (tplRow: number): number[] => {
    if (tplRow === self.src) return [selfRow];
    const list = outBySrc.get(tplRow);
    if (!list) return [];
    const common = (blocksOfRow.get(tplRow) ?? []).filter((b) => selfBlocks.includes(b));
    return list.filter((o) => common.every((b) => metas[o - 1].inst.get(b) === self.inst.get(b)));
  };
  const hasTplRow = (r: number) => blocksOfRow.has(r);

  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(REF, (m, pre, c1a, c1, r1a, r1s, c2a, c2, r2a, r2s) => {
            const r1 = Number(r1s);
            if (c2 === undefined) {
              if (!hasTplRow(r1)) return m;
              const c = candidates(r1);
              return c.length ? `${pre}${c1a}${c1}${r1a}${c[0]}` : `${pre}0`;
            }
            const r2 = Number(r2s);
            const lo = Math.min(r1, r2);
            const hi = Math.max(r1, r2);
            let any = false;
            let mn = Infinity;
            let mx = -Infinity;
            for (let r = lo; r <= hi; r++) {
              if (!hasTplRow(r)) continue;
              any = true;
              for (const o of candidates(r)) {
                mn = Math.min(mn, o);
                mx = Math.max(mx, o);
              }
            }
            if (!any) return m;
            if (!Number.isFinite(mn)) return `${pre}0`;
            // nicht zusammenhängende Zeilen (z. B. Zwischensummen mehrerer Blöcke) als Liste, damit
            // dazwischenliegende Zeilen derselben Spalte nicht mitgezählt werden
            const rowsSet = new Set<number>();
            for (let r = lo; r <= hi; r++) if (hasTplRow(r)) for (const o of candidates(r)) rowsSet.add(o);
            const sorted = [...rowsSet].sort((a, b) => a - b);
            const runs: [number, number][] = [];
            for (const r of sorted) {
              const last = runs[runs.length - 1];
              if (last && r === last[1] + 1) last[1] = r;
              else runs.push([r, r]);
            }
            if (runs.length === 1) return `${pre}${c1a}${c1}${r1a}${mn}:${c2a}${c2}${r2a}${mx}`;
            return `${pre}${runs.map(([a, b]) => (a === b ? `${c1a}${c1}${r1a}${a}` : `${c1a}${c1}${r1a}${a}:${c2a}${c2}${r2a}${b}`)).join(',')}`;
          }),
    )
    .join('');
}
