import { parseNum } from '../format';

/**
 * Rechenausdruck in einem Zahlenfeld, wie ihn Planer beim Mengenansatz tippen: „3,5*2,4+1,2“, „2 x 4,5“, „(12-1,5)/2“.
 * Zahlen in deutscher Schreibweise (siehe `parseNum`); erlaubt sind + − * / × x : und Klammern. Ein führendes „=“ (wie
 * in Excel) wird übergangen. null = kein gültiger Ausdruck (dann bleibt das Feld rot stehen).
 */
export function rechenausdruck(eingabe: string): number | null {
  const s = eingabe.trim().replace(/^=/, '');
  if (!s) return null;
  const token = (s.match(/\d[\d.,]*|\s+|./g) ?? []).filter((t) => t.trim());
  let i = 0;
  const zahl = (): number | null => {
    const t = token[i];
    if (t === '(') {
      i++;
      const n = summe();
      if (token[i] !== ')') return null;
      i++;
      return n;
    }
    if (t === '-' || t === '−' || t === '+') {
      i++;
      const n = zahl();
      return n === null ? null : t === '+' ? n : -n;
    }
    if (t === undefined || !/^\d/.test(t)) return null;
    i++;
    return parseNum(t);
  };
  const produkt = (): number | null => {
    let n = zahl();
    while (n !== null && ['*', '/', '×', 'x', ':'].includes(token[i])) {
      const op = token[i++];
      const r = zahl();
      if (r === null) return null;
      if (op === '/' || op === ':') {
        if (r === 0) return null;
        n /= r;
      } else n *= r;
    }
    return n;
  };
  const summe = (): number | null => {
    let n = produkt();
    while (n !== null && ['+', '-', '−'].includes(token[i])) {
      const op = token[i++];
      const r = produkt();
      if (r === null) return null;
      n = op === '+' ? n + r : n - r;
    }
    return n;
  };
  const n = summe();
  return n !== null && i === token.length && Number.isFinite(n) ? n : null;
}

/** enthält die Eingabe eine Rechnung (nicht nur eine Zahl mit Vorzeichen)? */
export const istRechnung = (eingabe: string): boolean => /\d\s*[-+*/×x:−]\s*[-+−]?\s*[\d(]|^\s*=|[()]/.test(eingabe.trim());
