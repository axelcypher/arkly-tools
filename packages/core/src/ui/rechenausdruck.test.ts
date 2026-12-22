import { describe, expect, it } from 'vitest';
import { istRechnung, rechenausdruck } from './rechenausdruck';

describe('rechenausdruck', () => {
  it('rechnet Mengenansätze in deutscher Schreibweise', () => {
    expect(rechenausdruck('3,5*2,4+1,2')).toBeCloseTo(9.6);
    expect(rechenausdruck('2 x 4,5')).toBe(9);
    expect(rechenausdruck('2×4,5')).toBe(9);
    expect(rechenausdruck('(12-1,5)/2')).toBe(5.25);
    expect(rechenausdruck('=10:4')).toBe(2.5);
    expect(rechenausdruck('1.234,5 + 0,5')).toBe(1235);
    expect(rechenausdruck('-2*3')).toBe(-6);
    expect(rechenausdruck('2 − 0,5')).toBe(1.5);
    expect(rechenausdruck('12,5')).toBe(12.5);
  });
  it('lehnt Ungültiges ab', () => {
    for (const s of ['3*', '(2+3', '2/0', 'abc', '2+alert(1)', '', '2 3', '1,2,3*2']) expect(rechenausdruck(s), s).toBeNull();
  });
  it('erkennt, ob gerechnet wird', () => {
    for (const s of ['3*2', '=5', '2*-3', '(4)']) expect(istRechnung(s), s).toBe(true);
    for (const s of ['-5', '1.234,5', '12 m²']) expect(istRechnung(s), s).toBe(false);
  });
});
