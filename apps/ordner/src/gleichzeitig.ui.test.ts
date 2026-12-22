// @vitest-environment happy-dom
import { act, createElement, Fragment } from 'react';
import type { FunctionComponent } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { konfigAendern, konfigLesen } from '@core/platform/konfig';

/**
 * Struktur und Vorlagen: Kommt während einer Rückfrage eine fremde Fassung von projektordner.json an (anderer Rechner,
 * anderes Fenster), darf die Antwort sie nicht mit dem alten Stand überschreiben.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = vi.hoisted(() => ({
  /** offene Rückfragen: ihre Texte und die Antworten */
  fragen: [] as { titel: string; text: string; antwort: (a: unknown) => void }[],
  /** nach dem Lesen einer Einstellungsdatei, bevor der Leser das Ergebnis bekommt */
  nachLesen: null as null | ((bereich: string) => Promise<void>),
}));
vi.mock('@core/ui/Rueckfrage', async (original) => {
  const frage = (titel: string, text: string) => new Promise((r) => t.fragen.push({ titel, text, antwort: r }));
  return {
    ...(await original<typeof import('@core/ui/Rueckfrage')>()),
    bestaetigen: (titel: string, text: string) => frage(titel, text),
    frageText: (titel: string) => frage(titel, ''),
    fragen: (o: { titel: string; text: string }) => frage(o.titel, o.text),
  };
});
vi.mock('@core/platform/konfig', async (original) => {
  const echt = await original<typeof import('@core/platform/konfig')>();
  return {
    ...echt,
    konfigLesen: async (bereich: string) => {
      const roh = await echt.konfigLesen(bereich as never);
      await t.nachLesen?.(bereich);
      return roh;
    },
  };
});

const { MenueHost } = await import('@core/ui/Menue');
const { useOrdner } = await import('./store');
const { useMails } = await import('./mail/mailStore');
const { STANDARD } = await import('./struktur');
const { StrukturView } = await import('./components/StrukturView');
const { VorlagenView } = await import('./components/VorlagenView');
type Struktur = import('./struktur').Struktur;

const st = () => useOrdner.getState();
const ORDNER = [{ pfad: 'A' }, { pfad: 'A/1' }, { pfad: 'B' }];
const BAUSTEINE = [
  { name: 'Gewerk', ordner: [{ pfad: 'Angebote' }] },
  { name: 'Plan', ordner: [{ pfad: 'Alt' }] },
];
const PRESETS = [
  { name: 'Eins', eintraege: [] },
  { name: 'Zwei', eintraege: [{ quelle: 'a.txt', ziel: 'A' }] },
];

let root: ReturnType<typeof createRoot> | null = null;
const zeige = (el: FunctionComponent): HTMLElement => {
  const host = document.body.appendChild(document.createElement('div'));
  act(() => {
    root = createRoot(host);
    root.render(createElement(Fragment, null, createElement(el), createElement(MenueHost)));
  });
  return host;
};
/** ein anderer Rechner ändert die Struktur; hier kommt sie an */
const fremd = (f: (s: Struktur) => Partial<Struktur>) =>
  act(async () => {
    await konfigAendern('projektordner', (roh) => {
      const o = roh as { struktur: Struktur };
      return { ...o, struktur: { ...o.struktur, ...f(o.struktur) } };
    });
    await st().neuLesen();
  });
const antworte = (a: unknown) =>
  act(async () => {
    t.fragen.shift()!.antwort(a);
    await new Promise((r) => setTimeout(r, 10));
  });
const klick = (el: HTMLElement | null | undefined) => act(async () => el!.click());
const knopf = (host: HTMLElement, text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
const inDatei = async (): Promise<Struktur> => {
  await act(() => st().speichernJetzt());
  expect(st().konflikt).toBeNull();
  return ((await konfigLesen('projektordner')) as { struktur: Struktur }).struktur;
};
const taste = (host: HTMLElement, pfad: string, key: string) => {
  const zeile = [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((z) => z.dataset.knoten === pfad)!;
  act(() => {
    zeile.focus();
    zeile.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
};

beforeEach(async () => {
  t.fragen.length = 0;
  t.nachLesen = null;
  localStorage.clear();
  localStorage.setItem('arch-tools:konfig:projektordner', JSON.stringify({ struktur: { ...STANDARD, ordner: ORDNER, bausteine: BAUSTEINE, presets: PRESETS }, vorlagenordner: '' }));
  useOrdner.setState({ ordnerAnsicht: 'baum', ordnerEntwurf: null, rueckgaengig: null, konflikt: null, strukturNichtGeschrieben: null, strukturFehler: null });
  await st().konfigLaden();
  expect(st().struktur.ordner.map((o) => o.pfad)).toEqual(['A', 'A/1', 'B']);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Rückfrage offen, währenddessen kommt eine fremde Fassung an', () => {
  it('Ordner löschen: der fremd ergänzte Ordner bleibt; „Rückgängig“ stellt den neuen Stand her', async () => {
    const host = zeige(StrukturView);
    taste(host, 'A', 'Delete');
    await fremd((s) => ({ ordner: [...s.ordner, { pfad: 'C fremd' }] }));
    await antworte(true);
    expect((await inDatei()).ordner.map((o) => o.pfad)).toEqual(['B', 'C fremd']);
    await klick(host.querySelector<HTMLElement>('button[aria-label="Rückgängig"]'));
    expect((await inDatei()).ordner.map((o) => o.pfad)).toEqual(['A', 'A/1', 'B', 'C fremd']);
  });

  it('Ordner löschen: wurde gerade dieser Ordner fremd ergänzt, wird nichts gelöscht – mit Meldung', async () => {
    const host = zeige(StrukturView);
    taste(host, 'A', 'Delete');
    await fremd((s) => ({ ordner: [...s.ordner, { pfad: 'A/2 fremd' }] }));
    await antworte(true);
    expect((await inDatei()).ordner.map((o) => o.pfad)).toContain('A/2 fremd');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Nicht gelöscht');
  });

  it('Baustein löschen und umbenennen: ein fremd ergänzter Baustein und fremde Ordner bleiben', async () => {
    const host = zeige(StrukturView);
    await klick(host.querySelector<HTMLElement>('[aria-label="Baustein Gewerk löschen"]'));
    await fremd((s) => ({ ordner: [...s.ordner, { pfad: 'C fremd' }], bausteine: [...s.bausteine!, { name: 'Fremd', ordner: [{ pfad: 'X' }] }] }));
    await antworte(true);
    let s = await inDatei();
    expect(s.bausteine!.map((b) => b.name)).toEqual(['Plan', 'Fremd']);
    expect(s.ordner.map((o) => o.pfad)).toContain('C fremd');
    await klick(host.querySelector<HTMLElement>('[aria-label="Baustein Plan umbenennen"]'));
    await fremd((x) => ({ bausteine: [...x.bausteine!, { name: 'Fremd 2', ordner: [{ pfad: 'Y' }] }] }));
    await antworte('Pläne');
    s = await inDatei();
    expect(s.bausteine!.map((b) => b.name)).toEqual(['Pläne', 'Fremd', 'Fremd 2']);
  });

  it('Baustein, der selbst fremd geändert wurde: weder gelöscht noch überschrieben', async () => {
    const host = zeige(StrukturView);
    await klick(host.querySelector<HTMLElement>('[aria-label="Baustein Gewerk löschen"]'));
    await fremd((s) => ({ bausteine: s.bausteine!.map((b) => (b.name === 'Gewerk' ? { ...b, ordner: [{ pfad: 'Angebote' }, { pfad: 'Neu' }] } : b)) }));
    await antworte(true);
    expect((await inDatei()).bausteine![0].ordner).toHaveLength(2);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Nichts geändert');
  });

  it('als Baustein speichern: ein fremd ergänzter Baustein bleibt', async () => {
    const host = zeige(StrukturView);
    taste(host, 'A', 'ContextMenu');
    const punkt = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((p) => p.textContent?.startsWith('Unterordner als Baustein'));
    await klick(punkt);
    await fremd((s) => ({ bausteine: [...s.bausteine!, { name: 'Fremd', ordner: [{ pfad: 'X' }] }] }));
    await antworte('Aus A');
    expect((await inDatei()).bausteine!.map((b) => b.name)).toEqual(['Gewerk', 'Plan', 'Fremd', 'Aus A']);
  });

  it('Preset löschen: fremd davor eingefügtes Preset und fremde Ordner bleiben, gelöscht wird das gemeinte', async () => {
    const host = zeige(VorlagenView);
    await klick(knopf(host, 'Löschen …'));
    await fremd((s) => ({ ordner: [...s.ordner, { pfad: 'C fremd' }], presets: [{ name: 'Fremd', eintraege: [] }, ...s.presets] }));
    // die Auswahl folgt dem Namen, nicht der Stelle
    expect(host.querySelector('.po-preset')?.textContent).toContain('Preset „Eins“');
    await antworte(true);
    const s = await inDatei();
    expect(s.presets.map((p) => p.name)).toEqual(['Fremd', 'Zwei']);
    expect(s.ordner.map((o) => o.pfad)).toContain('C fremd');
  });

  it('Preset löschen: inzwischen fremd geändert – nichts gelöscht, mit Meldung', async () => {
    const host = zeige(VorlagenView);
    await klick(knopf(host, 'Löschen …'));
    await fremd((s) => ({ presets: s.presets.map((p) => (p.name === 'Eins' ? { ...p, eintraege: [{ quelle: 'neu.txt', ziel: 'B' }] } : p)) }));
    await antworte(true);
    expect((await inDatei()).presets.map((p) => p.name)).toEqual(['Eins', 'Zwei']);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Nicht gelöscht');
  });

  it('„Vorgabe wiederherstellen …“: fragt mit dem neuen Unterschied erneut und behält fremd ergänzte Presets', async () => {
    const host = zeige(StrukturView);
    await klick(knopf(host, 'Vorgabe wiederherstellen …'));
    await fremd((s) => ({ presets: [...s.presets, { name: 'Fremd', eintraege: [] }] }));
    await antworte(true);
    expect(t.fragen[0].text).toContain('inzwischen auf einem anderen Rechner geändert');
    expect(st().struktur.ordner.map((o) => o.pfad)).toEqual(['A', 'A/1', 'B']);
    await antworte(true);
    const s = await inDatei();
    expect(s.presets.map((p) => p.name)).toEqual(['Eins', 'Zwei', 'Fremd']);
    expect(s.ordner).toEqual(STANDARD.ordner);
  });

  it('… fragt nicht erneut, wenn nur der Vorlagenordner fremd geändert ist', async () => {
    const host = zeige(StrukturView);
    await klick(knopf(host, 'Vorgabe wiederherstellen …'));
    const vorher = st().struktur;
    await act(async () => {
      await konfigAendern('projektordner', (roh) => ({ ...(roh as object), vorlagenordner: 'V:/Vorlagen' }));
      await st().neuLesen();
    });
    expect(st().vorlagenordner).toBe('V:/Vorlagen');
    expect(st().struktur).not.toBe(vorher);
    await antworte(true);
    expect(t.fragen).toEqual([]);
    expect((await inDatei()).ordner).toEqual(STANDARD.ordner);
  });

  it('Textansicht → Baum mit „Übernehmen“: eine fremd geänderte Ordnerliste wird nicht ungesehen ersetzt', async () => {
    useOrdner.setState({ ordnerAnsicht: 'text' });
    const host = zeige(StrukturView);
    act(() => st().setOrdnerEntwurf({ text: 'A\nB\nD', basis: 'A\nA/1\nB' }));
    await klick(knopf(host, 'Baum'));
    await fremd((s) => ({ ordner: [...s.ordner, { pfad: 'C fremd' }] }));
    await antworte('uebernehmen');
    expect((await inDatei()).ordner.map((o) => o.pfad)).toEqual(['A', 'A/1', 'B', 'C fremd']);
    expect(st().ordnerEntwurf?.text).toBe('A\nB\nD');
    expect(host.querySelector('.meldung.fehler')?.textContent).toContain('Nicht übernommen');
  });

  it('„Angezeigte Struktur übernehmen …“: inzwischen anderswo repariert – die Reparatur bleibt', async () => {
    await act(async () => {
      await konfigAendern('projektordner', (roh) => ({ ...(roh as object), struktur: { name: 'Neuere Fassung', ordner: [{ weg: 'A' }] } }));
      await st().neuLesen();
    });
    expect(st().strukturFehler).not.toBeNull();
    const host = zeige(StrukturView);
    await klick(knopf(host, 'Angezeigte Struktur übernehmen …'));
    await act(async () => {
      await konfigAendern('projektordner', (roh) => ({ ...(roh as object), struktur: { ...STANDARD, name: 'Repariert', ordner: ORDNER } }));
      await st().neuLesen();
    });
    await antworte(true);
    expect((await inDatei()).name).toBe('Repariert');
  });
});

describe('Lesen dauert, währenddessen wird hier geändert und gespeichert', () => {
  const einmal = (bereich: string, tun: () => Promise<void>) => {
    t.nachLesen = async (b) => {
      if (b !== bereich) return;
      t.nachLesen = null;
      await tun();
    };
  };
  const aendern = async () => {
    st().setStruktur({ ...st().struktur, name: 'Eigene Änderung' });
    await st().speichernJetzt();
  };

  it('neuLesen: das überholte Ergebnis ersetzt die eigene Änderung nicht', async () => {
    await konfigAendern('projektordner', (roh) => ({ ...(roh as object), vorlagenordner: '' }));
    einmal('projektordner', aendern);
    await st().neuLesen();
    expect(st().struktur.name).toBe('Eigene Änderung');
  });

  it('konfigLaden: ebenso', async () => {
    // geprüft wird jeder Zwischenschritt: ein zweites Lesen kann den überholten Stand gleich wieder ersetzen
    const namen: string[] = [];
    let ab = () => {};
    einmal('projektordner', async () => {
      await aendern();
      ab = useOrdner.subscribe((s) => namen.push(s.struktur.name));
    });
    await st().konfigLaden();
    ab();
    expect(new Set(namen)).toEqual(new Set(['Eigene Änderung']));
    expect(st().struktur.name).toBe('Eigene Änderung');
    expect((await inDatei()).name).toBe('Eigene Änderung');
  });

  it('Mails: eine eben gespeicherte eigene Domain verschwindet nicht wieder aus der Anzeige', async () => {
    await useMails.getState().laden();
    einmal('mails', () => useMails.getState().setEigene(['muster.example']));
    await useMails.getState().laden();
    expect(useMails.getState().eigene).toEqual(['muster.example']);
  });
});
