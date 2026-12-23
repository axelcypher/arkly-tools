// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoLaden } from './demo';
import { lvGeaendert, useAva } from './store';
import { schluessel, zwischenspeicherZuruecksetzen, zwischenstandLesen, zwischenstandSchreiben, ZWISCHENSPEICHER_MS } from './zwischenspeicher';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { ZwischenstandHinweis } from './components/lv/Vertrag';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const warte = async (bis: () => unknown, n = 80) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const warteAuf = async (bis: () => Promise<boolean>, n = 80) => {
  for (let i = 0; i < n && !(await bis()); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const knopf = (text: string, wo = 'body') => [...document.querySelectorAll<HTMLButtonElement>(`${wo} button`)].find((b) => b.textContent?.trim() === text);

let root: ReturnType<typeof createRoot> | null = null;

beforeEach(async () => {
  localStorage.clear();
  zwischenspeicherZuruecksetzen();
  await demoLaden();
  await warte(() => useAva.getState().projekt);
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(ZwischenstandHinweis), createElement(RueckfrageHost)));
  });
});

afterEach(() => {
  vi.useRealTimers();
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const oeffneFenster = async () => {
  const p = useAva.getState().projekt!;
  const g = p.struktur!.gewerke.find((x) => x.kennung === 'G8')!;
  await act(() => useAva.getState().lvOeffnen('G8', g.lvs[0]));
};

describe('Zwischenspeicher nach Absturz', () => {
  it('Schlüssel je Datei; nur ein passender Zwischenstand zählt', async () => {
    expect(schluessel('/a', 'x.aslv')).not.toBe(schluessel('/a', 'y.aslv'));
    expect(schluessel('/A', 'X.aslv')).toBe(schluessel('/a', 'x.aslv'));
    expect(await zwischenstandSchreiben({ ordner: '/a', pfad: 'x.aslv', zeit: '2026-12-02T10:00:00Z', dateiStand: { groesse: 1, geaendert: 1 }, lv: { elemente: [] } as never })).toBe(true);
    expect(await zwischenstandLesen('/a', 'x.aslv')).toMatchObject({ pfad: 'x.aslv' });
    expect(await zwischenstandLesen('/b', 'x.aslv')).toBeNull();
  });

  it('ungespeicherte Änderung wird gesichert, nach dem Absturz angeboten und wiederhergestellt; Speichern löscht ihn', async () => {
    await oeffneFenster();
    vi.useFakeTimers();
    act(() => void useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, bezeichnung: 'Nach dem Absturz' } })));
    await act(async () => {
      vi.advanceTimersByTime(ZWISCHENSPEICHER_MS + 10);
    });
    vi.useRealTimers();
    const s = useAva.getState();
    await warteAuf(async () => (await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad)) !== null);
    expect((await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad))!.lv.kopf.bezeichnung).toBe('Nach dem Absturz');

    // „Absturz“: das Programm endet, der Zwischenstand bleibt (der Store wird hier zurückgesetzt – das löscht ihn, also
    // legen wir ihn wie nach dem Absturz zurück)
    const gesichert = (await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad))!;
    act(() => useAva.setState({ lv: null }));
    await zwischenstandSchreiben(gesichert);
    await oeffneFenster();
    expect(useAva.getState().lv!.lv.kopf.bezeichnung).not.toBe('Nach dem Absturz');
    await warte(() => useAva.getState().zwischenstand);
    await warte(() => knopf('Wiederherstellen'));
    expect(document.body.textContent).toContain('Ungespeicherte Änderungen');
    await act(() => knopf('Wiederherstellen')!.click());
    expect(useAva.getState().lv!.lv.kopf.bezeichnung).toBe('Nach dem Absturz');
    expect(lvGeaendert(useAva.getState().lv)).toBe(true);
    expect(useAva.getState().zwischenstand).toBeNull();

    await act(() => useAva.getState().lvSpeichern());
    await warteAuf(async () => (await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad)) === null);
    expect(await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad)).toBeNull();
  });

  it('Verwerfen löscht den Zwischenstand', async () => {
    await oeffneFenster();
    const s = useAva.getState();
    await zwischenstandSchreiben({
      ordner: s.projekt!.ordner,
      pfad: s.lv!.datei.pfad,
      zeit: new Date().toISOString(),
      dateiStand: s.lv!.stand,
      lv: { ...s.lv!.lv, kopf: { ...s.lv!.lv.kopf, bezeichnung: 'alt' } },
    });
    act(() => useAva.setState({ lv: null }));
    await oeffneFenster();
    await warte(() => knopf('Verwerfen'));
    await act(() => knopf('Verwerfen')!.click());
    // Rückfrage: erst nach der Bestätigung ist er weg
    await warte(() => knopf('Verwerfen', '.modal.rf'));
    expect(useAva.getState().zwischenstand).not.toBeNull();
    await act(() => knopf('Verwerfen', '.modal.rf')!.click());
    await warte(() => !useAva.getState().zwischenstand);
    expect(useAva.getState().zwischenstand).toBeNull();
    await warteAuf(async () => (await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad)) === null);
    expect(await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad)).toBeNull();
  });

  it('LV ohne Speichern ersetzt, geschlossen oder Projekt gewechselt: der Zwischenstand ist verworfen', async () => {
    await oeffneFenster();
    const s = useAva.getState();
    const ordner = s.projekt!.ordner;
    const pfad = s.lv!.datei.pfad;
    const aendern = () => act(() => void useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, bezeichnung: 'verworfen' } })));
    const stand = () => ({ ordner, pfad, zeit: new Date().toISOString(), dateiStand: s.lv!.stand, lv: useAva.getState().lv!.lv });

    // anderes LV öffnen (nach „Nicht speichern“)
    aendern();
    await zwischenstandSchreiben(stand());
    // eine zweite LV-Datei (Kopie) daneben
    const d = s.lv!.datei;
    const zweite = { ...d, name: 'Kopie.aslv', pfad: d.pfad.replace(/[^/]+$/, 'Kopie.aslv') };
    (s.fs as unknown as { setze(o: string, p: string, b: Uint8Array): void }).setze(ordner, zweite.pfad, s.lv!.bytes);
    await act(() => useAva.getState().lvOeffnen('G8', zweite));
    expect(useAva.getState().lv!.datei.pfad).toBe(zweite.pfad);
    await warteAuf(async () => (await zwischenstandLesen(ordner, pfad)) === null);
    expect(await zwischenstandLesen(ordner, pfad)).toBeNull();

    // LV schließen
    await oeffneFenster();
    aendern();
    await zwischenstandSchreiben(stand());
    act(() => useAva.getState().lvSchliessen());
    await warteAuf(async () => (await zwischenstandLesen(ordner, pfad)) === null);
    expect(await zwischenstandLesen(ordner, pfad)).toBeNull();

    // Projekt schließen
    await oeffneFenster();
    aendern();
    await zwischenstandSchreiben(stand());
    act(() => useAva.getState().projektSchliessen());
    await warteAuf(async () => (await zwischenstandLesen(ordner, pfad)) === null);
    expect(await zwischenstandLesen(ordner, pfad)).toBeNull();
  });

  it('Rückgängig bis zum Stand der Datei löscht den Zwischenstand', async () => {
    await oeffneFenster();
    const s = useAva.getState();
    act(() => void useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, bezeichnung: 'kurz' } })));
    await zwischenstandSchreiben({ ordner: s.projekt!.ordner, pfad: s.lv!.datei.pfad, zeit: new Date().toISOString(), dateiStand: s.lv!.stand, lv: useAva.getState().lv!.lv });
    act(() => useAva.getState().lvRueckgaengig());
    expect(lvGeaendert(useAva.getState().lv)).toBe(false);
    await warteAuf(async () => (await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad)) === null);
    expect(await zwischenstandLesen(s.projekt!.ordner, s.lv!.datei.pfad)).toBeNull();
  });

  it('noch nicht entschiedenes Angebot: Weiterarbeiten und Speichern überschreiben und löschen es nicht', async () => {
    await oeffneFenster();
    const s = useAva.getState();
    const [ordner, pfad] = [s.projekt!.ordner, s.lv!.datei.pfad];
    await zwischenstandSchreiben({ ordner, pfad, zeit: new Date().toISOString(), dateiStand: s.lv!.stand, lv: { ...s.lv!.lv, kopf: { ...s.lv!.lv.kopf, bezeichnung: 'vor dem Absturz' } } });
    act(() => useAva.setState({ lv: null }));
    await oeffneFenster();
    await warte(() => useAva.getState().zwischenstand);
    vi.useFakeTimers();
    act(() => void useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, bezeichnung: 'weitergearbeitet' } })));
    await act(async () => void vi.advanceTimersByTime(ZWISCHENSPEICHER_MS + 10));
    vi.useRealTimers();
    expect((await zwischenstandLesen(ordner, pfad))?.lv.kopf.bezeichnung).toBe('vor dem Absturz');
    await act(() => useAva.getState().lvSpeichern());
    expect((await zwischenstandLesen(ordner, pfad))?.lv.kopf.bezeichnung).toBe('vor dem Absturz');
    act(() => useAva.getState().zwischenstandVerwerfen());
    await warteAuf(async () => (await zwischenstandLesen(ordner, pfad)) === null);
    expect(await zwischenstandLesen(ordner, pfad)).toBeNull();
  });

  it('Nachträge, die ein Kollege seit dem Absturz angelegt hat, bleiben beim Wiederherstellen (.aslv)', async () => {
    await oeffneFenster();
    const s = useAva.getState();
    const [ordner, pfad] = [s.projekt!.ordner, s.lv!.datei.pfad];
    await zwischenstandSchreiben({
      ordner,
      pfad,
      zeit: new Date().toISOString(),
      dateiStand: s.lv!.stand,
      nachtraegeBasis: [],
      lv: { ...s.lv!.lv, kopf: { ...s.lv!.lv.kopf, bezeichnung: 'vor dem Absturz' } },
    });
    const nachtraege = [{ nr: 1, titel: 'Mehrmengen', status: 'angeboten' as const }];
    await act(() => useAva.getState().avaAendern((a) => ({ ...a, nachtraege: [{ gewerk: 'G8', lv: pfad, nachtraege }] })));
    act(() => useAva.setState({ lv: null }));
    await oeffneFenster();
    await warte(() => useAva.getState().zwischenstand);
    act(() => useAva.getState().zwischenstandUebernehmen());
    expect(useAva.getState().lv!.lv).toMatchObject({ kopf: { bezeichnung: 'vor dem Absturz' }, nachtraege });
    await act(() => useAva.getState().lvSpeichern());
    expect(useAva.getState().projekt!.ava.nachtraege).toMatchObject([{ nachtraege }]);
  });
});
