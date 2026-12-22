import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { writeFormulaResults } from './fill';
import { evaluateFormula, evaluateSheet } from './formulaEval';

const grid: Record<string, number | string | null> = { C2: 3, C3: 18, C4: null, D4: 21, D7: 6, B1: 'x' };
const get = (a: string) => grid[a] ?? null;

describe('Formelrechner', () => {
  it('rechnet übliche Formeln', () => {
    expect(evaluateFormula('SUM(C2:C4)', get)).toBe(21);
    expect(evaluateFormula('-ROUND(D4*0.03,2)', get)).toBe(-0.63);
    expect(evaluateFormula('D4+D7*2-(1+1)^2', get)).toBe(29);
    expect(evaluateFormula('IF(D4>20,"groß","klein")', get)).toBe('groß');
    expect(evaluateFormula('MAX(C2:C3,40)/4', get)).toBe(10);
    expect(evaluateFormula('ROUNDUP(1.231,2)+ROUNDDOWN(1.239,2)', get)).toBeCloseTo(2.47, 12);
    expect(evaluateFormula('50%*D4', get)).toBe(10.5);
    expect(() => evaluateFormula('VLOOKUP(1,A1:B2,2)', get)).toThrow();
    expect(() => evaluateFormula('Tabelle2!A1', get)).toThrow();
  });

  it('IF rechnet nur den zutreffenden Zweig (Division durch 0, unbekannte Funktion im anderen Zweig)', () => {
    expect(evaluateFormula('IF(0=0,0,D4/0)', get)).toBe(0);
    expect(evaluateFormula('IF(1=0,VLOOKUP(1,(2),3),ROUND(D4/2,0))+1', get)).toBe(12);
    expect(evaluateFormula('IF(1>0,IF(2>3,1/0,7),MAX(1,2))', get)).toBe(7);
    expect(evaluateFormula('IF(1=0,5)', get)).toBe(false);
    expect(evaluateFormula('IF(1=1,ZZ99)', () => null)).toBe(0);
    expect(() => evaluateFormula('IF(1=1,1/0,2)', get)).toThrow();
    expect(() => evaluateFormula('IF(1=1,2,(3', get)).toThrow();
  });

  it('wertet ein Blatt mit Abhängigkeiten aus und lässt Unbekanntes offen', () => {
    const cells = new Map<string, number | string | null | { formula: string }>([
      ['A1', 10],
      ['A2', { formula: 'A1*2' }],
      ['A3', { formula: 'SUM(A1:A2)' }],
      ['A4', { formula: 'A5+1' }],
      ['A5', { formula: 'A4+1' }], // Zirkelbezug
      ['A6', { formula: 'NOW()' }],
    ]);
    const r = evaluateSheet(cells);
    expect(r.get('A2')).toBe(20);
    expect(r.get('A3')).toBe(30);
    expect(r.has('A4')).toBe(false);
    expect(r.has('A6')).toBe(false);
  });

  it('rechnet Vorzeichen, Potenz, Rundung und Vergleiche wie Excel', () => {
    expect(evaluateFormula('-2^2', get)).toBe(4);
    expect(evaluateFormula('2^3^2', get)).toBe(64);
    expect(evaluateFormula('2^-1', get)).toBe(0.5);
    expect(evaluateFormula('ROUND(1.005,2)', get)).toBe(1.01);
    expect(evaluateFormula('ROUND(-2.5,0)', get)).toBe(-3);
    expect(Object.is(evaluateFormula('ROUND(-0.4,0)', get), 0)).toBe(true);
    // Zahl ist nie gleich einem Text, Texte sind größer als Zahlen
    expect(evaluateFormula('5="5"', get)).toBe(false);
    expect(evaluateFormula('"a">9', get)).toBe(true);
    expect(evaluateFormula('ZZ99=""', get)).toBe(true);
    expect(evaluateFormula('ZZ99=0', get)).toBe(true);
    expect(evaluateFormula('IF(C2>1,)', get)).toBe(0);
  });

  it('Texte in einzelnen Zellbezügen zählen in SUM & Co. nicht, Zahlen im Text mit Komma', () => {
    expect(evaluateFormula('SUM(B1,C2)', get)).toBe(3);
    expect(evaluateFormula('COUNT(B1,C2,C4)', get)).toBe(1);
    expect(evaluateFormula('"Fläche "&C2/2&" m²"', get)).toBe('Fläche 1,5 m²');
    expect(() => evaluateFormula('IF(B1,1,2)', get)).toThrow('#WERT!');
    expect(() => evaluateFormula('SUM(A1:Z100000)', get)).toThrow('zu groß');
  });

  it('Export: Datum, formatierter Text und Verweise zählen als Wert, TODAY bleibt offen', () => {
    const ws = new ExcelJS.Workbook().addWorksheet('Blatt');
    ws.getCell('A1').value = new Date(Date.UTC(2026, 0, 1));
    ws.getCell('A2').value = { richText: [{ text: 'Roh' }, { font: { bold: true }, text: 'bau' }] };
    ws.getCell('B1').value = { formula: 'A1+14' } as never;
    ws.getCell('B2').value = { formula: 'IF(A2="Rohbau",1,2)' } as never;
    ws.getCell('B3').value = { formula: 'TODAY()' } as never;
    writeFormulaResults(ws);
    expect(ws.getCell('B1').result).toBe(46023 + 14);
    expect(ws.getCell('B2').result).toBe(1);
    expect(ws.getCell('B3').result).toBeUndefined();
  });

  it('Export: verbundene Zellen zählen einmal (Hauptzelle), auch mit Formel', () => {
    const ws = new ExcelJS.Workbook().addWorksheet('Blatt');
    ws.getCell('A1').value = 100;
    ws.mergeCells('A1:C1');
    ws.getCell('A2').value = { formula: 'A1*2' } as never;
    ws.mergeCells('A2:B3');
    ws.getCell('D1').value = { formula: 'SUM(A1:C1)' } as never;
    ws.getCell('D2').value = { formula: 'COUNTA(A1:C1)' } as never;
    ws.getCell('D3').value = { formula: 'SUM(A2:B3)' } as never;
    writeFormulaResults(ws);
    expect(['D1', 'D2', 'D3', 'A2'].map((a) => ws.getCell(a).result)).toEqual([100, 1, 200, 200]);
  });
});
