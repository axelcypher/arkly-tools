/**
 * Formelergebnisse für den Excel-Export, damit exportierte Dateien auch in Programmen ohne Neuberechnung (Vorschau,
 * LibreOffice-Standardeinstellung) Ergebnisse zeigen. Dünne Schicht über dem Formelrechner der Mappen
 * (dokumente/xlsxRechnen.ts) – es gibt nur einen, damit Export und Vorschau dasselbe rechnen.
 * Unbekanntes (andere Blätter, weitere Funktionen, TODAY) → kein Ergebnis (Excel rechnet beim Öffnen).
 */
import type { RechenZelle, Wert } from '../dokumente/xlsxRechnen';
import { formelBerechnen, mappeBerechnen, RechenFehler, spalteText, spalteZahl } from '../dokumente/xlsxRechnen';

export type EvalValue = Wert;

const BLATT = '';

/** Wertet eine Formel aus. getCell liefert den Wert einer Zelle (Adresse wie „B7“). */
export function evaluateFormula(formula: string, getCell: (addr: string) => EvalValue): EvalValue {
  return formelBerechnen(formula.replace(/^=/, ''), BLATT, {
    wert: (_blatt, zeile, spalte) => getCell(`${spalteText(spalte)}${zeile}`),
    zeilenVon: () => {
      throw new RechenFehler('ganze Spalten nur mit dem ganzen Blatt');
    },
    hatBlatt: (b) => b === BLATT,
    heute: null,
  });
}

/**
 * Wertet alle Formeln eines Blatts aus. cells: Adresse → Wert oder { formula }.
 * Liefert Adresse → Ergebnis für alle berechenbaren Formeln.
 */
export function evaluateSheet(cells: Map<string, EvalValue | { formula: string }>): Map<string, EvalValue> {
  const blatt = new Map<string, RechenZelle>();
  const adressen = new Map<string, string>();
  for (const [addr, c] of cells) {
    const m = /^([A-Z]+)(\d+)$/.exec(addr);
    if (!m) continue;
    const key = `${m[2]}:${spalteZahl(m[1])}`;
    adressen.set(key, addr);
    blatt.set(key, c !== null && typeof c === 'object' ? { wert: null, formel: c.formula.replace(/^=/, '') } : { wert: c, formel: null });
  }
  const out = new Map<string, EvalValue>();
  // ohne Datum: TODAY und NOW bleiben offen – ein gespeichertes „heute“ wäre morgen falsch
  for (const [key, wert] of mappeBerechnen(new Map([[BLATT, blatt]]), null).get(BLATT) ?? []) out.set(adressen.get(key)!, wert);
  return out;
}
