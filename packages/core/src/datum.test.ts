import { describe, expect, it } from 'vitest';
import { alsDatum, datumText, datumZeit, heuteIso, jjmmtt, uhrzeit, zeitpunkt } from './datum';

describe('Datum im lokalen Kalender', () => {
  const nachts = new Date(2026, 6, 1, 0, 5);

  it('kurz nach Mitternacht ist es der neue Tag (nicht UTC)', () => {
    expect(heuteIso(nachts)).toBe('2026-07-01');
    expect(jjmmtt(nachts)).toBe('260701');
  });

  it('ein reiner Tag bleibt in jeder Zeitzone derselbe', () => {
    const vorher = process.env.TZ;
    try {
      for (const tz of ['America/New_York', 'Europe/Berlin', 'Pacific/Auckland']) {
        process.env.TZ = tz;
        expect(datumText('2026-07-01'), tz).toBe('01.07.2026');
        expect(jjmmtt('2026-07-01'), tz).toBe('260701');
        expect(alsDatum('2026-07-01')!.getHours(), tz).toBe(0);
      }
    } finally {
      if (vorher === undefined) delete process.env.TZ;
      else process.env.TZ = vorher;
    }
  });

  it('Anzeige zweistellig; Zeit; heute', () => {
    const d = new Date(2026, 6, 1, 9, 5);
    expect([datumText(d), uhrzeit(d), datumZeit(d.getTime())]).toEqual(['01.07.2026', '09:05', '01.07.2026, 09:05']);
    expect(zeitpunkt(d, new Date(2026, 6, 1, 20))).toBe('heute 09:05');
    expect(zeitpunkt(d, new Date(2026, 6, 2, 0, 1))).toBe('01.07.2026, 09:05');
  });

  it('kein Datum: Text unverändert, kein „Invalid Date“', () => {
    expect(datumText('Juli 2026')).toBe('Juli 2026');
    expect(datumText('2026-02-31')).toBe('2026-02-31');
    expect(datumText(NaN)).toBe('');
    expect(jjmmtt('x')).toBe('');
  });
});
