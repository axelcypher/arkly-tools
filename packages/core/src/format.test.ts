import { describe, expect, it } from 'vitest';
import { anzahl, dateigroesse, prozentText, runden, zahlText } from './format';

describe('Zahlen für die Anzeige', () => {
  it('feste und höchstens so viele Stellen, kein „-0,00“', () => {
    expect([zahlText(1234.5), zahlText(1234.5, 1), zahlText(12.5, 2, 0), zahlText(12, 2, 0), zahlText(-0.001), zahlText(-1.5, 1)]).toEqual(['1.234,50', '1.234,5', '12,5', '12', '0,00', '-1,5']);
  });
  it('Prozent', () => {
    expect([prozentText(12.5), prozentText(0.125, { anteil: true }), prozentText(3, { vorzeichen: true }), prozentText(-3, { vorzeichen: true }), prozentText(0, { vorzeichen: true })]).toEqual([
      '12,5 %',
      '12,5 %',
      '+3 %',
      '-3 %',
      '0 %',
    ]);
    expect([prozentText(null), prozentText(Infinity)]).toEqual(['', '']);
  });
  it('Anzahl, Dateigröße, Runden', () => {
    expect([anzahl(1, 'Raum', 'Räume'), anzahl(0, 'Raum', 'Räume'), anzahl(1200, 'Datei', 'Dateien')]).toEqual(['1 Raum', '0 Räume', '1.200 Dateien']);
    expect([dateigroesse(0), dateigroesse(1), dateigroesse(1024 * 1023.5), dateigroesse(3.44 * 1024 ** 2), dateigroesse(1.2 * 1024 ** 3)]).toEqual(['0 KB', '1 KB', '1 MB', '3,4 MB', '1,2 GB']);
    expect([runden(1.005 + 0.001), runden(1.23456, 4)]).toEqual([1.01, 1.2346]);
  });
});
