// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { einstiegsAktionen, farbschemaWechseln, stammdatenAendern } from '@core/ui/rauchtest';
import { dialogVerhaltenEinrichten } from '@core/ui/dialoge';
import { rectPoints } from '@core/geometry';
import { createOutline, createProject } from '@core/model';
import { useEditor } from './store/store';
import { App } from './App';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
function render(): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('QUADRIO (Oberfläche)', () => {
  it('Farbschema wechselt sofort (Menü ◐), ohne eigene Kopie in der App', () => {
    const host = render();
    expect(farbschemaWechseln(host, 'Dunkel')).toBe('dunkel');
    expect(farbschemaWechseln(host, 'Hell')).toBe('hell');
  });

  it('Stammdaten öffnen und ändern (gemeinsamer Dialog)', () => {
    useEditor.getState().newProject();
    const host = render();
    expect(stammdatenAendern(host, '12')).toBe('Stammdaten des Projekts');
    expect(useEditor.getState().project.meta.bebauungsplan).toEqual({ nummer: '12' });
    expect(host.textContent).toContain('Bebauungsplan Nr. 12');
  });
});

describe('QUADRIO: Einstieg (gemeinsam mit den anderen Apps)', () => {
  const knopf = (host: HTMLElement, text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
  const strg = (key: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })));

  it('ohne Projekt der Einstieg statt der Zeichenfläche: Speichern, Werkzeuge und Ausdruck gesperrt mit Grund, auch per Taste', () => {
    useEditor.getState().loadProject(createProject());
    const host = render();
    expect(einstiegsAktionen(host)).toEqual(['Neues Projekt', 'Datei öffnen …']);
    expect(host.querySelector('svg.canvas')).toBeNull();
    for (const name of ['Speichern', 'Polygon']) {
      const b = host.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${name}"]`)!;
      expect([b.disabled, b.title]).toEqual([true, 'Erst Projekt öffnen oder neu beginnen']);
    }
    expect(knopf(host, 'Flächenaufstellung …').disabled).toBe(true);
    strg('p');
    expect(document.querySelector('.report')).toBeNull();
  });

  it('„Neues Projekt“ öffnet die Zeichenfläche; Rückgängig bis zum Anfang führt nicht zum Einstieg zurück', async () => {
    useEditor.getState().loadProject(createProject());
    const host = render();
    await act(async () => knopf(host, 'Neues Projekt').click());
    expect(host.querySelector('.pw-einstieg')).toBeNull();
    expect(host.querySelector('svg.canvas')).not.toBeNull();
    act(() => useEditor.getState().update((p) => ({ ...p, name: 'Haus' }), 'Projektdaten ändern'));
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Rückgängig"]')!.title).toBe('Rückgängig: Projektdaten ändern (Strg+Z)');
    strg('z');
    expect(useEditor.getState().project.name).toBe(createProject().name);
    expect(host.querySelector('.pw-einstieg')).toBeNull();
  });

  it('Strg+P öffnet die Flächenaufstellung, der Titel zeigt ungespeicherte Änderungen', () => {
    const p = createProject('Haus');
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    render();
    expect(document.title).toBe('Haus – QUADRIO');
    act(() => useEditor.getState().update((q) => ({ ...q, name: 'Haus 2' })));
    expect(document.title).toBe('• Haus 2 – QUADRIO');
    strg('p');
    expect(document.querySelector('.report')?.getAttribute('aria-label')).toBe('Flächenaufstellung');
    act(() => useEditor.getState().setReportOpen(false));
  });

  it('wiederhergestellter Zwischenstand: Hinweis bis zum Verwerfen, danach wieder der Stand der Datei', async () => {
    const basis = createProject('Haus');
    useEditor.getState().wiederherstellen({ ...basis, name: 'Haus, Entwurf 2' }, basis, 'Haus.oap', new Date(2026, 9, 1, 14, 5).getTime());
    const host = render();
    expect(host.querySelector('.bericht')?.textContent).toMatch(/Ungespeicherter Stand vom 01\.10\.2026, 14:05 Uhr wiederhergestellt/);
    act(() => knopf(host, 'Verwerfen …').click());
    await act(async () => knopf(document.querySelector<HTMLElement>('.modal')!, 'Verwerfen').click());
    expect(host.querySelector('.bericht')).toBeNull();
    expect([useEditor.getState().project.name, useEditor.getState().datei, useEditor.getState().dirty]).toEqual(['Haus', 'Haus.oap', false]);
  });
});

describe('QUADRIO: Prüfliste und Raumtabelle (F-10, F-21)', () => {
  it('Ampel „Prüfen“ zeigt Warnungen; Klick wählt die Fläche; Raumtabelle listet die Räume nach Nummer', async () => {
    const { rectPoints } = await import('@core/geometry');
    const { createOutline, createRoom } = await import('@core/model');
    const p = createProject('Haus');
    p.storeys[0].shapes.push(createOutline(rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 })));
    const a = createRoom(rectPoints({ x: 0.3, y: 0.3 }, { x: 4.8, y: 7.7 }), '0.02', 'Küche');
    const b = createRoom(rectPoints({ x: 5, y: 0.3 }, { x: 11, y: 7.7 }), '0.01', 'Wohnen'); // ragt über den Umriss
    p.storeys[0].shapes.push(a, b);
    p.settings = { ...p.settings, massgrundlage: 'fertig', planunterlagen: 'Grundrisse 1:100' };
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    const host = render();
    const knopf = host.querySelector<HTMLButtonElement>('.pruef-knopf')!;
    expect(knopf.textContent).toMatch(/Prüfen: 1 Warnung/);
    act(() => knopf.click());
    const eintrag = [...host.querySelectorAll<HTMLButtonElement>('.pruef-liste li button')].find((b) => /ragt/.test(b.textContent ?? ''))!;
    act(() => eintrag.click());
    expect(useEditor.getState().selectedIds).toEqual([b.id]);
    act(() => useEditor.getState().select(null));
    act(() => [...host.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent === 'Raumtabelle …')!.click());
    const zeilen = [...document.querySelectorAll('.raumtabelle tbody tr:not(.raumtabelle-geschoss)')].map((tr) => (tr.querySelectorAll('input')[0] as HTMLInputElement).value);
    expect(zeilen).toEqual(['0.01', '0.02']);
  });
});

describe('QUADRIO: Mehrfachauswahl (Eigenschaften)', () => {
  it('Nutzungsgruppe für alle: Anzeige und Rechnung gleich (Nutzungsart der alten Gruppe entfällt), Wohnung in vorhandener Schreibweise', async () => {
    const { rectPoints } = await import('@core/geometry');
    const { createOutline, createRoom } = await import('@core/model');
    const { computeProject } = await import('@core/calc');
    const p = createProject('Haus');
    p.storeys[0].shapes.push(createOutline(rectPoints({ x: 0, y: 0 }, { x: 10, y: 8 })));
    const bad = {
      ...createRoom(rectPoints({ x: 0.3, y: 0.3 }, { x: 4.3, y: 3.3 }), '0.01', 'Bad'),
      nutzung: 'NUF7' as const,
      nutzungsart: '7.1',
      wofl: { kategorie: 'voll' as const, wohnung: 'WE 01' },
    };
    const flur = { ...createRoom(rectPoints({ x: 4.5, y: 0.3 }, { x: 8.5, y: 3.3 }), '0.02', 'Diele'), wofl: { kategorie: 'voll' as const, wohnung: '' } };
    p.storeys[0].shapes.push(bad, flur);
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    const host = render();
    act(() => useEditor.getState().selectMany([bad.id, flur.id]));
    const feld = (name: string) => [...host.querySelectorAll<HTMLLabelElement>('.qu-eigenschaften label.field')].find((l) => l.querySelector('.field-label')?.textContent === name)!;
    const gruppe = feld('Nutzungsgruppe (DIN 277)').querySelector('select')!;
    act(() => {
      gruppe.value = 'VF';
      gruppe.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const raeume = useEditor.getState().project.storeys[0].shapes.filter((s) => s.kind === 'room');
    expect(raeume.map((r) => (r.kind === 'room' ? [r.nutzung, r.nutzungsart] : []))).toEqual([
      ['VF', undefined],
      ['VF', undefined],
    ]);
    expect(computeProject(useEditor.getState().project).total.vf.total).toBeCloseTo(24);
    expect(computeProject(useEditor.getState().project).total.nuf.total).toBeCloseTo(0);

    const wohnung = feld('Wohnung').querySelector('input')!;
    act(() => {
      wohnung.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(wohnung, 'we01');
      wohnung.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => wohnung.blur());
    const wohnungen = useEditor.getState().project.storeys[0].shapes.flatMap((s) => (s.kind === 'room' ? [s.wofl.wohnung] : []));
    expect(wohnungen).toEqual(['WE 01', 'WE 01']);
  });
});

describe('QUADRIO: Flächenaufstellung am Bildschirm', () => {
  const starten = () => {
    useEditor.getState().loadProject(createProject('Haus'), null, 'Haus.oap');
    const host = render();
    const oeffnen = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Flächenaufstellung …')!;
    act(() => {
      oeffnen.focus();
      oeffnen.click();
    });
    return { host, oeffnen };
  };
  const esc = () => act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));

  it('ist ein Dialog: Fokus auf „Drucken / PDF …“, Esc schließt und gibt den Fokus zurück', async () => {
    dialogVerhaltenEinrichten();
    const { host, oeffnen } = starten();
    const bericht = host.querySelector<HTMLElement>('.report')!;
    expect([bericht.getAttribute('role'), bericht.getAttribute('aria-modal'), bericht.getAttribute('aria-label')]).toEqual(['dialog', 'true', 'Flächenaufstellung']);
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Drucken / PDF …')); // Erstfokus auf dem Hauptknopf (docs/design.md)
    esc();
    expect(host.querySelector('.report')).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(oeffnen));
  });

  it('Esc schließt zuerst einen offenen Ausklapper, dann die Aufstellung', () => {
    const { host } = starten();
    const anzeige = [...host.querySelectorAll<HTMLDetailsElement>('.bericht-ausklapper')].at(-1)!;
    anzeige.open = true;
    esc();
    expect(anzeige.open).toBe(false);
    expect(host.querySelector('.report')).not.toBeNull();
    esc();
    expect(host.querySelector('.report')).toBeNull();
  });
});

describe('QUADRIO: ungespeicherte Änderungen am Knopf „Speichern“ (Designsystem)', () => {
  it('Klasse ungespeichert und aria-label erst nach einer Änderung; nach dem Laden ohne', () => {
    const p = createProject('Haus');
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    const host = render();
    const speichern = () => [...host.querySelectorAll<HTMLButtonElement>('.toolbar button')].find((b) => b.getAttribute('aria-label')?.startsWith('Speichern'))!;
    // Gegenprobe: frisch geladen – kein Punkt
    expect(speichern().classList.contains('ungespeichert')).toBe(false);
    expect(speichern().getAttribute('aria-label')).toBe('Speichern');
    act(() => useEditor.getState().update((q) => ({ ...q, name: 'Haus 2' })));
    expect(speichern().classList.contains('ungespeichert')).toBe(true);
    expect(speichern().getAttribute('aria-label')).toBe('Speichern – ungespeicherte Änderungen');
    expect(host.querySelector('.tb-dirty')).toBeNull();
  });
});

describe('QUADRIO: Befehle, die einen Dialog öffnen, enden auf „ …“ (Begriffe)', () => {
  const knopf = (host: HTMLElement, text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);

  it('„Duplizieren …“ und „Geschoss …“ (Symbol plus) öffnen einen Dialog; „Tastenkürzel …“ öffnet die Kürzelübersicht', async () => {
    const { rectPoints } = await import('@core/geometry');
    const { createOutline } = await import('@core/model');
    const p = createProject('Haus');
    p.storeys[0].shapes.push(createOutline(rectPoints({ x: 0, y: 0 }, { x: 5, y: 4 })));
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    const host = render();
    // Gegenprobe: der alte Text ohne „ …“ ist weg
    expect(knopf(host, 'Duplizieren')).toBeUndefined();
    act(() => knopf(host, 'Duplizieren …')!.click());
    expect(document.querySelector('.modal')?.textContent).toMatch(/Geschoss „EG“ duplizieren/);
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(document.querySelector('.modal')).toBeNull();
    expect(useEditor.getState().project.storeys).toHaveLength(1); // abgebrochen: nichts dupliziert
    expect(knopf(host, '+ Neu …')).toBeUndefined(); // Gegenprobe: kein „+“ als Schriftzeichen mehr
    const geschossKnopf = knopf(host, 'Geschoss …')!;
    expect(geschossKnopf.querySelector('svg')).not.toBeNull();
    act(() => geschossKnopf.click());
    expect(document.querySelector('.modal')?.textContent).toMatch(/Neues Geschoss/);
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(document.querySelector('.modal')).toBeNull();
    // Umsortieren mit Symbolen statt ▲/▼
    expect(host.querySelector('button[aria-label="Geschoss nach oben"] svg')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Geschoss nach unten"]')?.textContent?.trim()).toBe('');
    expect(useEditor.getState().project.storeys).toHaveLength(1);

    const kuerzel = host.querySelector<HTMLButtonElement>('.zeichen-fuss button[aria-label="Alle Tastenkürzel …"]')!;
    expect(kuerzel).not.toBeNull();
    act(() => kuerzel.click());
    expect(document.querySelector('.modal')?.textContent).toMatch(/Tastenkürzel der Zeichenfläche/);
  });
});

describe('QUADRIO: Tasten und gesperrte Knöpfe', () => {
  const taste = (init: KeyboardEventInit) => {
    const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    act(() => void window.dispatchEvent(e));
    return e;
  };

  it('Strg+P auf dem Einstieg druckt nicht die Startseite; „?“ öffnet die Kürzelübersicht der Zeichenfläche genau einmal', () => {
    useEditor.setState({ begonnen: false, datei: null, dirty: false, project: createProject() });
    const host = render();
    expect(host.querySelector('.zeichen-karte')).toBeNull();
    expect(taste({ key: 'p', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(useEditor.getState().reportOpen).toBe(false);
    act(() => useEditor.getState().newProject());
    taste({ key: '?' });
    expect(document.querySelectorAll('.modal')).toHaveLength(1);
    expect(document.querySelector('.modal .kuerzel-tabelle')?.textContent).toContain('Strg+C');
  });

  it('Eckpunkt entfernen: bei drei Punkten gesperrt mit Grund, sonst ein Punkt weniger', () => {
    const p = createProject('Haus');
    const dreieck = createOutline([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 0, y: 3 },
    ]);
    const viereck = createOutline(rectPoints({ x: 6, y: 0 }, { x: 9, y: 4 }));
    p.storeys[0].shapes.push(dreieck, viereck);
    useEditor.getState().loadProject(p, p, 'Haus.oap');
    const host = render();
    const knopf = () => host.querySelector<HTMLButtonElement>('button[aria-label="Punkt 1 entfernen"]')!;
    act(() => useEditor.getState().select(dreieck.id));
    expect(knopf().getAttribute('aria-disabled')).toBe('true');
    act(() => knopf().click());
    expect(useEditor.getState().project.storeys[0].shapes[0].points).toHaveLength(3);
    act(() => useEditor.getState().select(viereck.id));
    act(() => knopf().click());
    expect(useEditor.getState().project.storeys[0].shapes[1].points).toHaveLength(3);
  });
});
