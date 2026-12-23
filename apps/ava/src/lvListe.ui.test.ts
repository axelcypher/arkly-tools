// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import { useAva } from './store';
import { useLvAblage } from './lv/ablage';
import { finde, STANDARD_OZ_MASKE } from './lv/modell';
import type { Abschnitt, Position } from './lv/modell';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { lvDialog } from './lvBefehle';
import { LvDialoge } from './components/lv/LvDialoge';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 40) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};

/** Wert in ein React-Eingabefeld schreiben (wie Tippen) */
const tippe = (el: HTMLInputElement, wert: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, wert);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

const lv = () => useAva.getState().lv!.lv;
const knopf = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('.ava-lv-leiste button')].find((b) => b.textContent?.trim().startsWith(text))!;
const tabelle = () => host.querySelector<HTMLElement>('.ava-lv-tabelle')!;
const zeile = (id: string) => host.querySelector<HTMLElement>(`tr[data-id="${id}"]`)!;
const dialogKnopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.ava-gruppe-dialog button')].find((b) => b.textContent === text);
const menuePunkte = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];
const punkt = (text: string) => menuePunkte().find((p) => (p.querySelector('.menue-text')?.textContent?.trim() ?? p.textContent?.trim()) === text);

/** Menü „Hinzufügen“ öffnen und einen Punkt wählen */
const hinzufuegen = async (text: string) => {
  await act(async () => knopf('Hinzufügen').click());
  await warte(() => punkt(text));
  await act(async () => punkt(text)!.click());
};

/** Rechtsklick auf ein Element */
const rechtsklick = async (el: Element) => {
  await act(async () => void el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
  await warte(() => menuePunkte().length);
};

const taste = (key: string, mehr: KeyboardEventInit = {}) => act(() => void tabelle().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mehr })));

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }), createElement(LvDialoge), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
});

afterEach(() => {
  act(() => root?.unmount());
  lvDialog(null);
  root = null;
  useLvAblage.setState({ elemente: [] });
  document.body.innerHTML = '';
});

/** LV leeren (wie ein neu angelegtes) */
const leeren = () =>
  act(() => {
    useAva.getState().lvAendern((l) => ({ ...l, elemente: [] }));
    useAva.getState().setAuswahl(null);
  });

describe('Abschnitte anlegen und Positionen darin', () => {
  it('leeres LV: Abschnitt, dann Position – die Position liegt im Abschnitt; Einrücken ist gesperrt, Ausrücken holt nur die Position heraus', async () => {
    await leeren();
    await hinzufuegen('Abschnitt');
    await act(async () => knopf('Position').click());
    const [a] = lv().elemente as Abschnitt[];
    expect(lv().elemente).toHaveLength(1);
    expect(a.art).toBe('abschnitt');
    expect(a.kinder.map((k) => k.art)).toEqual(['position']);
    const posId = a.kinder[0].id;
    expect(useAva.getState().auswahl).toBe(posId);
    // eingerückt dargestellt, OZ mit dem Abschnitt davor
    expect(zeile(posId).querySelector('.ava-oz')!.textContent).toBe('01.0010');
    const einruecken = host.querySelector<HTMLButtonElement>('button[aria-label="Position einrücken"]')!;
    const ausruecken = host.querySelector<HTMLButtonElement>('button[aria-label="Position ausrücken"]')!;
    expect(einruecken.disabled).toBe(true);
    await act(async () => ausruecken.click());
    expect(lv().elemente.map((e) => e.art)).toEqual(['abschnitt', 'position']);
    expect((lv().elemente[0] as Abschnitt).kinder).toHaveLength(0);
    // und wieder hinein: der Abschnitt bleibt oben, die Position kommt hinein
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Position einrücken"]')!.click());
    expect(lv().elemente.map((e) => e.art)).toEqual(['abschnitt']);
    expect((lv().elemente[0] as Abschnitt).kinder.map((k) => k.id)).toEqual([posId]);
  });

  it('ohne Wahl kommt eine neue Position in den letzten Abschnitt statt neben die Abschnitte', async () => {
    await leeren();
    await hinzufuegen('Abschnitt');
    await hinzufuegen('Abschnitt');
    act(() => useAva.getState().setAuswahl(null));
    await act(async () => knopf('Position').click());
    const [a, b] = lv().elemente as Abschnitt[];
    expect(lv().elemente.map((e) => e.art)).toEqual(['abschnitt', 'abschnitt']);
    expect(a.kinder).toHaveLength(0);
    expect(b.kinder.map((k) => k.art)).toEqual(['position']);
  });

  it('„Unterabschnitt“ legt einen Abschnitt eine Ebene tiefer an; ohne gewählten Abschnitt ist er gesperrt', async () => {
    await leeren();
    await act(async () => knopf('Hinzufügen').click());
    await warte(() => punkt('Unterabschnitt'));
    expect(punkt('Unterabschnitt')!.getAttribute('aria-disabled')).toBe('true');
    expect(punkt('Unterabschnitt')!.textContent).toContain('Erst Abschnitt wählen');
    await act(async () => punkt('Abschnitt')!.click());
    // die Maske des Musters hat nur eine Ebene: kein Unterabschnitt möglich
    await act(async () => knopf('Hinzufügen').click());
    await warte(() => punkt('Unterabschnitt'));
    expect(punkt('Unterabschnitt')!.textContent).toContain('Erst Ebene in den LV-Eigenschaften einschalten');
    await act(async () => punkt('Unterabschnitt')!.click());
    expect((lv().elemente[0] as Abschnitt).kinder).toHaveLength(0);
    act(() => useAva.getState().lvAendern((l) => ({ ...l, ozMaske: structuredClone(STANDARD_OZ_MASKE) })));
    await hinzufuegen('Unterabschnitt');
    const [a] = lv().elemente as Abschnitt[];
    expect(a.kinder.map((k) => k.art)).toEqual(['abschnitt']);
    expect(zeile(a.kinder[0].id).querySelector('.ava-oz')!.textContent).toBe('01.01');
  });
});

describe('Abschnitt hinter einer Position', () => {
  it('Abschnitt, Position, Abschnitt: der zweite Abschnitt kommt hinter den ersten, nicht neben die Position', async () => {
    await leeren();
    await hinzufuegen('Abschnitt');
    await act(async () => knopf('Position').click());
    await hinzufuegen('Abschnitt');
    const el = lv().elemente as Abschnitt[];
    expect(el.map((e) => [e.art, e.oz, e.kinder.map((k) => k.art)])).toEqual([
      ['abschnitt', '01', ['position']],
      ['abschnitt', '02', []],
    ]);
    // und eine Position darauf kommt in den neuen Abschnitt
    await act(async () => knopf('Position').click());
    expect((lv().elemente[1] as Abschnitt).kinder.map((k) => k.art)).toEqual(['position']);
  });
});

describe('Kontextmenü der LV-Liste', () => {
  it('Abschnitt mit Inhalt ausschneiden ohne Rückfrage, Strg+Z stellt ihn wieder her; Einfügen bringt ihn mit nächster OZ zurück', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.length > 0) as Abschnitt;
    const vorher = lv().elemente.length;
    act(() => {
      useAva.getState().setAuswahl(a.id);
      tabelle().focus();
    });
    await taste('x', { ctrlKey: true });
    expect(lv().elemente).toHaveLength(vorher - 1);
    expect(document.querySelector('.modal.rf')).toBeNull();
    act(() => useAva.getState().lvRueckgaengig());
    expect(finde(lv().elemente, a.id)).not.toBeNull();
    act(() => useAva.getState().setAuswahl(a.id));
    await taste('v', { ctrlKey: true });
    const neu = finde(lv().elemente, useAva.getState().auswahl!)!.el as Abschnitt;
    expect(neu.art).toBe('abschnitt');
    expect(neu.id).not.toBe(a.id);
    expect(neu.kinder).toHaveLength(a.kinder.length);
    expect(lv().elemente.filter((e) => e.art === 'abschnitt' && e.oz === neu.oz)).toHaveLength(1);
  });

  it('Rechtsklick wählt die Zeile und zeigt die Befehle, Entfernen zuletzt hinter einem Trenner; „LV“ mit den Befehlen des LV', async () => {
    const z = host.querySelectorAll<HTMLElement>('tr[data-id]')[3];
    await rechtsklick(z);
    expect(useAva.getState().auswahl).toBe(z.dataset.id);
    const texte = menuePunkte().map((p) => p.querySelector('.menue-text')?.textContent?.trim() ?? p.textContent?.trim());
    expect(texte).toEqual(expect.arrayContaining(['Position hinzufügen', 'Hinzufügen', 'Ausschneiden', 'Kopieren', 'Einfügen', 'Duplizieren', 'Nach oben', 'Einrücken', 'LV', 'Entfernen']));
    expect(texte[texte.length - 1]).toBe('Entfernen');
    expect(punkt('Einfügen')!.getAttribute('aria-disabled')).toBe('true');
    expect(punkt('Einfügen')!.textContent).toContain('Erst etwas kopieren');
    await act(async () => punkt('LV')!.click());
    await warte(() => punkt('Neu nummerieren …'));
    expect(punkt('Neu nummerieren …')).toBeTruthy();
    expect(punkt('LV-Eigenschaften …')).toBeTruthy();
    // Ausgaben stehen nur unter „Datei → Exportieren“
    expect(punkt('GAEB-Export …')).toBeUndefined();
  });

  it('Kopieren und Einfügen: die Kopie kommt hinter die gewählte Position, mit nächster freier OZ und nur dem Kostenansatz als Preis', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.some((k) => k.art === 'position')) as Abschnitt;
    const quelle = a.kinder.find((k) => k.art === 'position') as Position;
    await rechtsklick(zeile(quelle.id));
    await act(async () => punkt('Kopieren')!.click());
    expect(useLvAblage.getState().elemente[0]?.id).toBe(quelle.id);
    await rechtsklick(zeile(quelle.id));
    await act(async () => punkt('Einfügen')!.click());
    const kopieId = useAva.getState().auswahl!;
    expect(kopieId).not.toBe(quelle.id);
    const f = finde(lv().elemente, kopieId)!;
    const kopie = f.el as Position;
    expect(f.pfad.map((p) => p.id)).toEqual([a.id]);
    expect(kopie.kurztext).toBe(quelle.kurztext);
    expect(f.eltern.filter((e) => e.art === 'position' && e.oz === kopie.oz)).toHaveLength(1);
    expect(Object.keys(kopie.preise).every((k) => k === '0')).toBe(true);
  });

  it('Strg+X schneidet aus, Strg+V fügt wieder ein (auch mehrfach)', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.filter((k) => k.art === 'position').length > 1) as Abschnitt;
    const quelle = a.kinder.find((k) => k.art === 'position') as Position;
    act(() => useAva.getState().setAuswahl(quelle.id));
    await taste('x', { ctrlKey: true });
    expect(finde(lv().elemente, quelle.id)).toBeNull();
    await taste('v', { ctrlKey: true });
    await taste('v', { ctrlKey: true });
    const kopien = (finde(lv().elemente, a.id)!.el as Abschnitt).kinder.filter((k) => k.kurztext === quelle.kurztext);
    expect(kopien).toHaveLength(2);
  });

  it('„Art der Position“ als Einfachauswahl ändert die Positionsart', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.some((k) => k.art === 'position' && k.positionsart === 'normal')) as Abschnitt;
    const p = a.kinder.find((k) => k.art === 'position' && k.positionsart === 'normal') as Position;
    await rechtsklick(zeile(p.id));
    await act(async () => punkt('Art der Position')!.click());
    await warte(() => punkt('Bedarfsposition'));
    expect(punkt('Normalposition')!.getAttribute('aria-checked')).toBe('true');
    await act(async () => punkt('Bedarfsposition')!.click());
    expect((finde(lv().elemente, p.id)!.el as Position).positionsart).toBe('bedarf');
  });

  it('Kontextmenütaste: das Menü heißt nach der gewählten Zeile; gesperrte Punkte nennen den Grund', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt') as Abschnitt;
    act(() => {
      useAva.getState().setAuswahl(a.id);
      tabelle().focus();
    });
    await act(async () => void tabelle().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    await warte(() => menuePunkte().length);
    expect(document.querySelector('[role="menu"]')!.getAttribute('aria-label')).toBe(`01 ${a.kurztext}`);
    expect(punkt('Ausrücken')!.textContent).toContain('Oberste Ebene');
    await act(async () => punkt('Eigenschaften')!.click());
  });

  it('im Feld bleibt das Kontextmenü des Systems', async () => {
    const feld = host.querySelector<HTMLInputElement>('input.ava-einheit-feld')!;
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await act(async () => void feld.dispatchEvent(e));
    expect(e.defaultPrevented).toBe(false);
    expect(menuePunkte()).toHaveLength(0);
  });
});

describe('Kurztext und Einheit direkt in der Liste', () => {
  it('Kurztext: ein Klick wählt nur (Text, kein Feld); Doppelklick bearbeitet, Enter übernimmt und führt zurück in die Tabelle', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.some((k) => k.art === 'position')) as Abschnitt;
    const p = a.kinder.find((k) => k.art === 'position') as Position;
    expect(zeile(p.id).querySelector('input.ava-titel-feld')).toBeNull();
    const text = zeile(p.id).querySelector<HTMLElement>('.ava-titel-text')!;
    await act(async () => void text.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    const feld = zeile(p.id).querySelector<HTMLInputElement>('input.ava-titel-feld')!;
    expect(feld.value).toBe(p.kurztext);
    expect(document.activeElement).toBe(feld);
    act(() => tippe(feld, 'Mauerwerk geändert'));
    act(() => void feld.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect((finde(lv().elemente, p.id)!.el as Position).kurztext).toBe('Mauerwerk geändert');
    await warte(() => document.activeElement === tabelle());
    expect(document.activeElement).toBe(tabelle());
    expect(zeile(p.id).querySelector('input.ava-titel-feld')).toBeNull();
  });

  it('Bezeichnung eines Abschnitts über das Kontextmenü; Esc verwirft, Verlassen übernimmt', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt') as Abschnitt;
    const bearbeiten = async () => {
      await rechtsklick(zeile(a.id));
      await act(async () => punkt('Bezeichnung bearbeiten')!.click());
      await warte(() => zeile(a.id).querySelector('input.ava-titel-feld'));
      return zeile(a.id).querySelector<HTMLInputElement>('input.ava-titel-feld')!;
    };
    let feld = await bearbeiten();
    act(() => tippe(feld, 'Verworfen'));
    act(() => void feld.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect((finde(lv().elemente, a.id)!.el as Abschnitt).kurztext).toBe(a.kurztext);
    feld = await bearbeiten();
    act(() => {
      tippe(feld, 'Rohbau');
      feld.blur();
    });
    expect((finde(lv().elemente, a.id)!.el as Abschnitt).kurztext).toBe('Rohbau');
  });

  it('F2 öffnet den Kurztext der gewählten Zeile als Feld (Fokus darin)', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.some((k) => k.art === 'position')) as Abschnitt;
    const p = a.kinder.find((k) => k.art === 'position') as Position;
    act(() => {
      useAva.getState().setAuswahl(p.id);
      tabelle().focus();
    });
    await taste('F2');
    expect(document.activeElement).toBe(zeile(p.id).querySelector('input.ava-titel-feld'));
  });

  it('Enter in der Menge: genau ein Schritt im Verlauf, danach zurück in die Tabelle', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.some((k) => k.art === 'position')) as Abschnitt;
    const p = a.kinder.find((k) => k.art === 'position') as Position;
    const feld = zeile(p.id).querySelector<HTMLInputElement>(`input[aria-label^="Menge"]`)!;
    const schritte = useAva.getState().lv!.past.length;
    act(() => {
      feld.focus();
      tippe(feld, '77');
    });
    act(() => void feld.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    await warte(() => document.activeElement === tabelle());
    expect(document.activeElement).toBe(tabelle());
    expect((finde(lv().elemente, p.id)!.el as Position).menge).toBe(77);
    expect(useAva.getState().lv!.past.length).toBe(schritte + 1);
    act(() => useAva.getState().lvRueckgaengig());
    expect((finde(lv().elemente, p.id)!.el as Position).menge).toBe(p.menge);
  });

  it('Einheit ändern; „h“ macht die Position zur Stundenlohnarbeit', async () => {
    const a = lv().elemente.find((e) => e.art === 'abschnitt' && e.kinder.some((k) => k.art === 'position')) as Abschnitt;
    const p = a.kinder.find((k) => k.art === 'position') as Position;
    const feld = zeile(p.id).querySelector<HTMLInputElement>('input.ava-einheit-feld')!;
    act(() => {
      feld.focus();
      tippe(feld, 'h');
      feld.blur();
    });
    const neu = finde(lv().elemente, p.id)!.el as Position;
    expect(neu.einheit).toBe('h');
    expect(neu.stundenlohn).toBe(true);
  });
});

describe('Vorlagetexte für Vorbemerkungen und Hinweise', () => {
  it('Hinweis als Vorlage speichern und über „Aus Vorlage …“ wieder als Hinweis einfügen', async () => {
    const { vorlagenAendern, vorlagenLaden } = await import('./lv/textbibliothek');
    await vorlagenAendern(() => []);
    // Hinweis mit Text anlegen
    act(() => useAva.getState().setAuswahl(null));
    await hinzufuegen('Hinweis');
    const id = useAva.getState().auswahl!;
    act(() =>
      useAva.getState().lvAendern((l) => ({
        ...l,
        elemente: l.elemente.map((e) => (e.id === id ? { ...e, kurztext: 'Hinweis Statik', langtext: [{ laeufe: [{ text: 'Statik beachten.' }] }] } : e)),
      })),
    );
    await warte(() => [...host.querySelectorAll<HTMLButtonElement>('.ava-panel button')].some((b) => b.textContent === 'Als Vorlage speichern …'));
    const speichern = [...host.querySelectorAll<HTMLButtonElement>('.ava-panel button')].find((b) => b.textContent === 'Als Vorlage speichern …')!;
    expect(speichern.title).toBe('Diesen Hinweis in die Vorlagetexte des Büros aufnehmen');
    await act(async () => speichern.click());
    // noch keine Gruppen: gleich das Namensfeld, vorbelegt mit der Bezeichnung des LV
    await warte(() => document.querySelector('.ava-gruppe-dialog input'));
    const feld = document.querySelector<HTMLInputElement>('.ava-gruppe-dialog input[aria-label="Name der neuen Gruppe"]')!;
    expect(feld.value).not.toBe('');
    act(() => tippe(feld, 'Tragwerk'));
    await act(async () => dialogKnopf('Speichern')!.click());
    let gespeichert: Awaited<ReturnType<typeof vorlagenLaden>> = [];
    for (let i = 0; i < 40 && !gespeichert.length; i++) await act(async () => void (gespeichert = await vorlagenLaden()));
    expect(gespeichert.map((v) => [v.art, v.kurztext, v.gruppe])).toEqual([['hinweis', 'Hinweis Statik', 'Tragwerk']]);
    await warte(() => host.querySelector('.ava-panel [role="status"]')?.textContent);
    expect(host.querySelector('.ava-panel [role="status"]')!.textContent).toBe('Als Vorlage gespeichert (Gruppe „Tragwerk“).');
    // noch einmal speichern: die Gruppe steht zur Auswahl, die gleiche Vorlage lässt sich ersetzen
    await act(async () => speichern.click());
    await warte(() => document.querySelector('.ava-gruppe-dialog'));
    const wahl = document.querySelector<HTMLSelectElement>('.ava-gruppe-dialog select')!;
    expect(wahl.value).toBe('Tragwerk');
    expect([...wahl.options].map((o) => o.textContent)).toEqual(['Tragwerk', 'Neue Gruppe …']);
    expect(document.querySelector('.ava-gleiche legend')!.textContent).toContain('„Hinweis Statik“ in der Gruppe „Tragwerk“');
    const ersetzen = [...document.querySelectorAll<HTMLInputElement>('.ava-gleiche input[type="radio"]')][1];
    act(() => ersetzen.click());
    await act(async () => dialogKnopf('Ersetzen')!.click());
    await warte(() => host.querySelector('.ava-panel [role="status"]')?.textContent?.includes('ersetzt'));
    expect((await vorlagenLaden()).length).toBe(1);
    // wieder einfügen
    const vorher = lv().elemente.length;
    act(() => useAva.getState().setAuswahl(null));
    await hinzufuegen('Aus Vorlage …');
    await warte(() => [...document.querySelectorAll<HTMLButtonElement>('.ava-bibliothek button')].some((b) => b.textContent === 'Als Hinweis einfügen'));
    const einfuegen = [...document.querySelectorAll<HTMLButtonElement>('.ava-bibliothek button')].find((b) => b.textContent === 'Als Hinweis einfügen')!;
    await act(async () => einfuegen.click());
    const neu = finde(lv().elemente, useAva.getState().auswahl!)!.el;
    expect(lv().elemente.length).toBe(vorher + 1);
    expect(neu).toMatchObject({ art: 'hinweis', kurztext: 'Hinweis Statik', langtext: [{ laeufe: [{ text: 'Statik beachten.' }] }] });
    expect((neu as { vorbemerkung?: boolean }).vorbemerkung).toBeUndefined();
  });
});

describe('Vorlagen am Hinweis und als Vorbemerkung', () => {
  const vorlagen = async () => {
    const { vorlagenAendern } = await import('./lv/textbibliothek');
    await vorlagenAendern(() => [
      { id: 't1', gruppe: 'Rohbau', kurztext: 'Innenwand', langtext: [], geaendert: '' },
      { id: 't2', art: 'vorbemerkung', gruppe: 'Rohbau', kurztext: 'Baustelleneinrichtung', langtext: [{ laeufe: [{ text: 'Stellt der AN.' }] }], geaendert: '' },
    ]);
  };
  const bibKnopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.ava-bibliothek button')].find((b) => b.textContent === text);

  it('„Aus Vorlage …“ fügt eine Vorbemerkungsvorlage als Vorbemerkung vor der Gliederung ein', async () => {
    await vorlagen();
    await leeren();
    await hinzufuegen('Abschnitt');
    await hinzufuegen('Aus Vorlage …');
    await warte(() => document.querySelector('#ava-vorlage-t2'));
    await act(async () => document.querySelector<HTMLElement>('#ava-vorlage-t2')!.click());
    await act(async () => bibKnopf('Als Vorbemerkung einfügen')!.click());
    expect(lv().elemente[0]).toMatchObject({ art: 'hinweis', vorbemerkung: true, kurztext: 'Baustelleneinrichtung' });
    expect(lv().elemente[1].art).toBe('abschnitt');
  });

  it('Gruppe umbenennen: alle Vorlagen der gewählten Gruppe bekommen den neuen Namen', async () => {
    await vorlagen();
    await hinzufuegen('Aus Vorlage …');
    await warte(() => document.querySelector('#ava-vorlage-t1'));
    const gruppeEintrag = () => [...document.querySelectorAll<HTMLElement>('.ava-bib-gruppen li')].find((li) => li.querySelector('.kuerzen')?.textContent === 'Rohbau');
    expect(gruppeEintrag()!.textContent).toBe('Rohbau2');
    await act(async () => gruppeEintrag()!.click());
    await act(async () => bibKnopf('Umbenennen …')!.click());
    await warte(() => document.querySelector('.modal.rf input'));
    act(() => tippe(document.querySelector<HTMLInputElement>('.modal.rf input')!, 'Mauerarbeiten'));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Umbenennen')!.click());
    const { vorlagenLaden } = await import('./lv/textbibliothek');
    let gruppen: string[] = [];
    for (let i = 0; i < 40 && !gruppen.includes('Mauerarbeiten'); i++) await act(async () => void (gruppen = (await vorlagenLaden()).map((v) => v.gruppe)));
    expect(gruppen).toEqual(['Mauerarbeiten', 'Mauerarbeiten']);
    await warte(() => document.querySelector('.ava-bib-gruppen li.active')?.textContent?.startsWith('Mauerarbeiten'));
    expect(document.querySelector('.ava-bib-gruppen li.active')!.textContent).toBe('Mauerarbeiten2');
  });

  it('am Hinweis bietet „Text aus Vorlage …“ keine Positionsvorlagen an und nennt sonst, wie Vorlagen entstehen', async () => {
    await vorlagen();
    await leeren();
    await hinzufuegen('Hinweis');
    const knopf = () => [...host.querySelectorAll<HTMLButtonElement>('.ava-panel button')].find((b) => b.textContent?.startsWith('Text aus Vorlage'));
    await warte(() => knopf());
    await act(async () => knopf()!.click());
    await warte(() => document.querySelector('.ava-bibliothek'));
    await warte(() => document.querySelector('.ava-bibliothek .ava-bib-liste li'));
    // Hinweis vorgewählt: keine Hinweisvorlagen vorhanden → Anleitung statt „Keine Treffer“
    expect(document.querySelector('.ava-bib-liste')!.textContent).toContain('Noch keine Vorlagen für Hinweise');
    const artWahl = document.querySelector<HTMLSelectElement>('.ava-bibliothek select[aria-label="Art"]')!;
    expect([...artWahl.options].map((o) => o.value)).toEqual(['', 'vorbemerkung', 'hinweis']);
    act(() => {
      artWahl.value = '';
      artWahl.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(document.querySelector('#ava-vorlage-t1')).toBeNull();
    expect(document.querySelector('#ava-vorlage-t2')).not.toBeNull();
  });
});
