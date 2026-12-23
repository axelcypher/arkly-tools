import { afterEach, describe, expect, it, vi } from 'vitest';
import { wetterAbrufen } from './wetter';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const antwort = { daily: { weather_code: [3], temperature_2m_max: [8.4], temperature_2m_min: [1.6], precipitation_sum: [0] } };

describe('Wetter', () => {
  it('Tage bis 60 zurück aus der Vorhersage, ältere aus dem Archiv – gerechnet ab dem örtlichen Datum', async () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    vi.useFakeTimers({ toFake: ['Date'] });
    // kurz nach Mitternacht: das örtliche Datum ist schon der 2. März
    vi.setSystemTime(new Date(2026, 2, 2, 0, 30));
    const adressen: string[] = [];
    const abruf = (async (url: string) => {
      adressen.push(url);
      return { ok: true, json: async () => antwort };
    }) as unknown as typeof fetch;
    expect(await wetterAbrufen(51.2, 6.8, '2026-01-01', abruf)).toEqual({ lage: 'bedeckt', temperatur: '2 bis 8 °C' });
    await wetterAbrufen(51.2, 6.8, '2025-12-31', abruf);
    expect(adressen.map((a) => new URL(a).host)).toEqual(['api.open-meteo.com', 'archive-api.open-meteo.com']);
  });
});
