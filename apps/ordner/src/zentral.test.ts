// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** ATLAS und die zentralen Einstellungen: Änderungsmeldungen laden neu, ohne eigene, noch nicht geschriebene Änderungen zu verlieren */

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});

const roh = (bereich: string) => JSON.parse(localStorage.getItem(`arch-tools:konfig:${bereich}`) ?? 'null') as Record<string, unknown> | null;

describe('ATLAS: zentrale Änderungen', () => {
  it('eine Meldung während des Entprellens verliert die eigene Struktur-Änderung nicht', async () => {
    const { useOrdner, SPEICHERN_NACH_MS } = await import('./store');
    const { konfigGeaendertMelden } = await import('@core/platform/konfig');
    await useOrdner.getState().konfigLaden();
    vi.useFakeTimers();
    try {
      const s = useOrdner.getState();
      s.setStruktur({ ...s.struktur, ordner: [...s.struktur.ordner, { pfad: '10 Neu' }] });
      konfigGeaendertMelden(['allgemein']);
      konfigGeaendertMelden(['projektordner']);
      await vi.advanceTimersByTimeAsync(SPEICHERN_NACH_MS + 50);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(useOrdner.getState().struktur.ordner.map((o) => o.pfad)).toContain('10 Neu'));
    const gespeichert = roh('projektordner')!.struktur as { ordner: { pfad: string }[] };
    expect(gespeichert.ordner.map((o) => o.pfad)).toContain('10 Neu');
  });

  it('eine zentrale Änderung der Namen bzw. gemeinsamen Angaben kommt an', async () => {
    const { useOrdner } = await import('./store');
    const { pfadSpeichern } = await import('@core/einstellungen/pfade');
    await useOrdner.getState().konfigLaden();
    await pfadSpeichern('projekt.ordnername', '{PROJEKT_KUERZEL}_{PROJEKT_KURZNAME}');
    await pfadSpeichern('ablage.fotoordner', 'Bilder');
    await vi.waitFor(() => expect(useOrdner.getState().struktur.ordnername).toBe('{PROJEKT_KUERZEL}_{PROJEKT_KURZNAME}'));
    await vi.waitFor(() => expect(useOrdner.getState().allgemein.fotoordner).toBe('Bilder'));
    // die übrige Struktur blieb, die Konflikterkennung kennt den neuen Stand
    expect(useOrdner.getState().konflikt).toBeNull();
    expect(useOrdner.getState().struktur.ordner.length).toBeGreaterThan(5);
  });

  it('eigene Domains der Mailprüfung: eine Änderung in einem anderen Fenster kommt an', async () => {
    const { useMails } = await import('./mail/mailStore');
    const { konfigAendern } = await import('@core/platform/konfig');
    await useMails.getState().laden();
    await konfigAendern('mails', () => ({ eigene: ['buero.example'] }));
    await vi.waitFor(() => expect(useMails.getState().eigene).toEqual(['buero.example']));
  });

  it('Kürzel und Plannummern: das zentral geänderte Namensschema kommt an, Eigenes bleibt', async () => {
    const { useOrdner } = await import('./store');
    const { allgemeinAendern } = await import('@core/platform/konfig');
    const { VORGABE_NAMENSSCHEMA } = await import('@core/namensschema');
    await useOrdner.getState().konfigLaden();
    const struktur = useOrdner.getState().struktur;
    await allgemeinAendern({ namensschema: { ...structuredClone(VORGABE_NAMENSSCHEMA), indexAbLph: 3 } });
    await vi.waitFor(() => expect(useOrdner.getState().allgemein.namensschema?.indexAbLph).toBe(3));
    expect(useOrdner.getState().struktur).toBe(struktur);
  });
});

describe('ATLAS: Pfad zu qgis_process bei den Angaben zu diesem Rechner', () => {
  const rechner = () => JSON.parse(localStorage.getItem('arch-tools:lokal:rechner') ?? 'null') as { qgis?: string } | null;
  const laden = async () => {
    const { useKataster } = await import('./kataster/katasterStore');
    await useKataster.getState().programmLaden();
    return useKataster;
  };

  it('übernimmt den früheren Pfad einmal; der alte Eintrag bleibt stehen', async () => {
    localStorage.setItem('projektordner:qgis-programm', 'C:/QGIS/neu.bat');
    localStorage.setItem('formulare:qgis-programm', 'C:/QGIS/alt.bat');
    expect((await laden()).getState().programm).toBe('C:/QGIS/neu.bat');
    expect(rechner()).toEqual({ qgis: 'C:/QGIS/neu.bat' });
    expect(localStorage.getItem('projektordner:qgis-programm')).toBe('C:/QGIS/neu.bat');
  });

  it('kennt den noch früheren Schlüssel aus PERMIO', async () => {
    localStorage.setItem('formulare:qgis-programm', 'C:/QGIS/alt.bat');
    expect((await laden()).getState().programm).toBe('C:/QGIS/alt.bat');
  });

  it('ein vorhandener Pfad bleibt, ein geleerter holt den früheren nicht zurück', async () => {
    localStorage.setItem('projektordner:qgis-programm', 'C:/QGIS/alt.bat');
    localStorage.setItem('arch-tools:lokal:rechner', JSON.stringify({ qgis: 'D:/QGIS.bat', fremd: 1 }));
    const store = await laden();
    expect(store.getState().programm).toBe('D:/QGIS.bat');
    store.getState().programmSetzen('');
    await store.getState().programmLaden();
    expect(store.getState().programm).toBe('');
    expect(rechner()).toEqual({ qgis: '', fremd: 1 });
  });

  it('eine Änderung in einer anderen App kommt an', async () => {
    const store = await laden();
    const { rechnerAendern } = await import('@core/platform/konfig');
    await rechnerAendern({ qgis: 'E:/QGIS.bat' });
    await vi.waitFor(() => expect(store.getState().programm).toBe('E:/QGIS.bat'));
  });
});
