// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import { useAva } from './store';
import type { Vorlagetext } from './lv/textbibliothek';
import { vorlagenAendern, vorlagenLaden } from './lv/textbibliothek';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { lvDialog } from './lvBefehle';
import { LvDialoge } from './components/lv/LvDialoge';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 40) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const tippe = (el: HTMLInputElement, wert: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, wert);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const waehle = (el: HTMLSelectElement, wert: string) =>
  act(() => {
    el.value = wert;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
const menuePunkt = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((p) => (p.querySelector('.menue-text')?.textContent?.trim() ?? p.textContent?.trim()) === text);
const bib = () => document.querySelector<HTMLElement>('.ava-bibliothek')!;
const bibKnopf = (text: string) => [...bib().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text);
const eintrag = (id: string) => document.querySelector<HTMLElement>(`#ava-vorlage-${id}`);
const gespeichert = async (bis: (l: Vorlagetext[]) => boolean) => {
  let l: Vorlagetext[] = [];
  for (let i = 0; i < 40; i++) {
    await act(async () => void (l = await vorlagenLaden()));
    if (bis(l)) break;
  }
  return l;
};
const blur = (el: HTMLElement) => act(() => el.blur());

const VORLAGEN: Vorlagetext[] = [
  { id: 't1', gruppe: 'Rohbau', kurztext: 'Innenwand KS', langtext: [{ laeufe: [{ text: 'Kalksandstein' }] }], einheit: 'm²', geaendert: '' },
  { id: 't2', gruppe: 'Rohbau', kurztext: 'Außenwand', langtext: [], einheit: 'm²', geaendert: '' },
  { id: 't3', art: 'vorbemerkung', gruppe: 'Allgemein', kurztext: 'Baustelleneinrichtung', langtext: [], geaendert: '' },
];

/** Vorlagetexte über das Menü „LV“ öffnen (ohne Einfügen – nur bearbeiten) */
const oeffnen = async () => {
  const lvKnopf = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'LV')!;
  await act(async () => lvKnopf.click());
  await warte(() => menuePunkt('Vorlagetexte …'));
  await act(async () => menuePunkt('Vorlagetexte …')!.click());
  await warte(() => eintrag('t1'));
};

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  await vorlagenAendern(() => structuredClone(VORLAGEN));
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }), createElement(LvDialoge), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  lvDialog(null);
  document.body.innerHTML = '';
});

describe('Vorlagen-Editor', () => {
  it('Gruppen mit Anzahl, Liste nach Gruppe und Kurztext; ohne Einfügen kein Einfügeknopf', async () => {
    await oeffnen();
    expect([...bib().querySelectorAll('.ava-bib-gruppen li')].map((li) => li.textContent)).toEqual(['Alle Gruppen3', 'Allgemein1', 'Rohbau2']);
    expect([...bib().querySelectorAll('#ava-vorlagen li')].map((li) => li.id)).toEqual(['ava-vorlage-t3', 'ava-vorlage-t2', 'ava-vorlage-t1']);
    expect(bibKnopf('Einfügen')).toBeUndefined();
    expect([...bib().querySelectorAll('button')].some((b) => b.textContent?.endsWith('einfügen'))).toBe(false);
  });

  it('Kurztext, Einheit, Richtpreis und Gruppe der gewählten Vorlage bearbeiten', async () => {
    await oeffnen();
    await act(async () => eintrag('t1')!.click());
    const kurz = bib().querySelector<HTMLInputElement>('[data-feld="vorlage-kurztext"]')!;
    expect(kurz.value).toBe('Innenwand KS');
    act(() => kurz.focus());
    act(() => tippe(kurz, 'Innenwand KS 17,5 cm'));
    await blur(kurz);
    const felder = [...bib().querySelectorAll<HTMLElement>('.ava-bib-editor .field')];
    const feld = (label: string) => felder.find((f) => f.querySelector('.field-label')?.textContent === label)!.querySelector<HTMLInputElement>('input')!;
    act(() => feld('Richtpreis, EP netto [€]').focus());
    act(() => tippe(feld('Richtpreis, EP netto [€]'), '45,50'));
    await blur(feld('Richtpreis, EP netto [€]'));
    let l = await gespeichert((x) => x.find((v) => v.id === 't1')?.richtpreis === 45.5);
    expect(l.find((v) => v.id === 't1')).toMatchObject({ kurztext: 'Innenwand KS 17,5 cm', richtpreis: 45.5, einheit: 'm²' });
    // Gruppe: neue Gruppe im Editor anlegen
    const gruppe = bib().querySelector<HTMLSelectElement>('.ava-bib-editor .ava-gruppen-wahl select')!;
    await waehle(gruppe, '\u0000neu');
    const name = bib().querySelector<HTMLInputElement>('.ava-bib-editor .ava-gruppen-wahl input')!;
    act(() => name.focus());
    act(() => tippe(name, 'Mauerwerk'));
    await act(async () => void name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    l = await gespeichert((x) => x.find((v) => v.id === 't1')?.gruppe === 'Mauerwerk');
    expect(l.find((v) => v.id === 't1')!.gruppe).toBe('Mauerwerk');
    await warte(() => [...bib().querySelectorAll('.ava-bib-gruppen li')].some((li) => li.textContent === 'Mauerwerk1'));
    // Art wechseln: aus der Position wird eine Vorbemerkung (ohne Einheit)
    await waehle(bib().querySelector<HTMLSelectElement>('.ava-bib-editor select')!, 'vorbemerkung');
    await warte(() => document.querySelector('.modal.rf'));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Ändern')!.click());
    l = await gespeichert((x) => x.find((v) => v.id === 't1')?.art === 'vorbemerkung');
    expect(l.find((v) => v.id === 't1')!.einheit).toBeUndefined();
  });

  it('Duplizieren, mehrere wählen (Strg), verschieben in eine neue Gruppe und entfernen', async () => {
    await oeffnen();
    await act(async () => eintrag('t2')!.click());
    await act(async () => bibKnopf('Duplizieren')!.click());
    let l = await gespeichert((x) => x.length === 4);
    const kopie = l.find((v) => v.kurztext === 'Außenwand (Kopie)')!;
    expect(kopie).toMatchObject({ gruppe: 'Rohbau', einheit: 'm²' });
    await warte(() => eintrag(kopie.id)?.getAttribute('aria-selected') === 'true');
    // Strg+Klick: zweite dazu
    await act(async () => void eintrag('t1')!.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })));
    expect(bib().querySelector('.ava-bib-mehrere h4')!.textContent).toBe('2 Vorlagen gewählt');
    await act(async () => bibKnopf('Verschieben nach …')!.click());
    await warte(() => document.querySelector('.ava-gruppe-dialog select'));
    await waehle(document.querySelector<HTMLSelectElement>('.ava-gruppe-dialog select')!, '\u0000neu');
    act(() => tippe(document.querySelector<HTMLInputElement>('.ava-gruppe-dialog input')!, 'Mauerwerk'));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.ava-gruppe-dialog button')].find((b) => b.textContent === 'Verschieben')!.click());
    l = await gespeichert((x) => x.filter((v) => v.gruppe === 'Mauerwerk').length === 2);
    expect(
      l
        .filter((v) => v.gruppe === 'Mauerwerk')
        .map((v) => v.id)
        .sort(),
    ).toEqual([kopie.id, 't1'].sort());
    // Entf in der Liste entfernt beide (nach Rückfrage)
    const liste = bib().querySelector<HTMLElement>('#ava-vorlagen')!;
    await act(async () => void liste.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })));
    await warte(() => document.querySelector('.modal.rf'));
    expect(document.querySelector('.modal.rf')!.textContent).toContain('2 Vorlagen aus den Vorlagetexten des Büros entfernen?');
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Entfernen')!.click());
    l = await gespeichert((x) => x.length === 2);
    expect(l.map((v) => v.id).sort()).toEqual(['t2', 't3']);
  });

  it('Neu legt eine leere Vorlage in der gewählten Gruppe an; bleibt sie leer, fällt sie beim Schließen weg', async () => {
    await oeffnen();
    const gruppe = [...bib().querySelectorAll<HTMLElement>('.ava-bib-gruppen li')].find((li) => li.textContent === 'Allgemein1')!;
    await act(async () => gruppe.click());
    const neuKnopf = [...bib().querySelectorAll<HTMLButtonElement>('.ava-bib-filter button')].find((b) => b.textContent?.trim().startsWith('Hinzufügen'))!;
    await act(async () => neuKnopf.click());
    await warte(() => menuePunkt('Hinweis'));
    await act(async () => menuePunkt('Hinweis')!.click());
    let l = await gespeichert((x) => x.length === 4);
    expect(l[3]).toMatchObject({ art: 'hinweis', gruppe: 'Allgemein', kurztext: '' });
    await warte(() => eintrag(l[3].id)?.getAttribute('aria-selected') === 'true');
    expect(eintrag(l[3].id)!.textContent).toContain('(ohne Kurztext)');
    await act(async () => bibKnopf('Schließen')!.click());
    l = await gespeichert((x) => x.length === 3);
    expect(l.map((v) => v.id)).toEqual(['t1', 't2', 't3']);
  });

  it('Gruppe löschen fragt mit der Anzahl der Vorlagen nach', async () => {
    await oeffnen();
    const gruppe = [...bib().querySelectorAll<HTMLElement>('.ava-bib-gruppen li')].find((li) => li.textContent === 'Rohbau2')!;
    await act(async () => gruppe.click());
    await act(async () => bibKnopf('Löschen …')!.click());
    await warte(() => document.querySelector('.modal.rf'));
    expect(document.querySelector('.modal.rf')!.textContent).toContain('Die Gruppe „Rohbau“ mit 2 Vorlagen löschen?');
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Löschen')!.click());
    const l = await gespeichert((x) => x.length === 1);
    expect(l.map((v) => v.id)).toEqual(['t3']);
    await warte(() => document.querySelector('.ava-bib-gruppen li.active')?.textContent?.startsWith('Alle'));
    expect(document.querySelector('.ava-bib-gruppen li.active')!.textContent).toBe('Alle Gruppen1');
  });

  /** „Hinzufügen“ › Art */
  const hinzufuegen = async (art: string) => {
    const k = [...bib().querySelectorAll<HTMLButtonElement>('.ava-bib-filter button')].find((b) => b.textContent?.trim().startsWith('Hinzufügen'))!;
    await act(async () => k.click());
    await warte(() => menuePunkt(art));
    await act(async () => menuePunkt(art)!.click());
  };

  it('Schließen direkt nach dem Tippen (ohne das Feld zu verlassen) behält die neue Vorlage', async () => {
    await oeffnen();
    await hinzufuegen('Position');
    await gespeichert((x) => x.length === 4);
    await warte(() => document.activeElement === bib().querySelector('[data-feld="vorlage-kurztext"]'));
    const kurz = bib().querySelector<HTMLInputElement>('[data-feld="vorlage-kurztext"]')!;
    act(() => kurz.focus());
    act(() => tippe(kurz, 'Estrich CT-C25'));
    await act(async () => bibKnopf('Schließen')!.click());
    const l = await gespeichert((x) => x.some((v) => v.kurztext === 'Estrich CT-C25'));
    expect(l.map((v) => v.kurztext)).toContain('Estrich CT-C25');
    expect(l).toHaveLength(4);
  });

  it('Esc im Langtext: erstes gibt Tab frei, zweites verlässt das Feld zur Liste – der Dialog bleibt offen', async () => {
    await oeffnen();
    await act(async () => eintrag('t1')!.click());
    const flaeche = bib().querySelector<HTMLElement>('.ava-bib-editor .ava-langtext-flaeche')!;
    expect(bib().querySelector('.ava-bib-editor .field-hint[aria-live]')!.textContent).toContain('Zurück zur Liste: zweimal Esc.');
    act(() => flaeche.focus());
    const esc = () => act(() => void flaeche.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await esc();
    await esc();
    expect(document.querySelector('.ava-bibliothek')).not.toBeNull();
    expect(document.activeElement).toBe(document.getElementById('ava-vorlagen'));
  });

  it('Gruppenliste per Tastatur: ↓ wählt die nächste Gruppe, F2 benennt um; Vorlagen ohne Gruppe lassen sich filtern', async () => {
    await vorlagenAendern((alt) => [...alt, { id: 't4', gruppe: '', kurztext: 'Altlast', langtext: [], geaendert: '' }]);
    await oeffnen();
    const gruppenListe = bib().querySelector<HTMLElement>('.ava-bib-gruppen [role="listbox"]')!;
    expect(gruppenListe.tabIndex).toBe(0);
    const taste = (key: string) => act(() => void gruppenListe.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    await taste('ArrowDown');
    // „(ohne Gruppe)“ steht alphabetisch vorn und ist ein eigener Filter
    expect(bib().querySelector('.ava-bib-gruppen li.active')!.textContent).toBe('(ohne Gruppe)1');
    expect(gruppenListe.getAttribute('aria-activedescendant')).toBe('ava-gruppe-1');
    expect([...bib().querySelectorAll('#ava-vorlagen li')].map((li) => li.id)).toEqual(['ava-vorlage-t4']);
    await taste('ArrowDown');
    expect(bib().querySelector('.ava-bib-gruppen li.active')!.textContent).toBe('Allgemein1');
    await taste('F2');
    await warte(() => document.querySelector('.modal.rf input'));
    act(() => tippe(document.querySelector<HTMLInputElement>('.modal.rf input')!, 'Vorbemerkungen'));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Umbenennen')!.click());
    const l = await gespeichert((x) => x.find((v) => v.id === 't3')?.gruppe === 'Vorbemerkungen');
    expect(l.find((v) => v.id === 't3')!.gruppe).toBe('Vorbemerkungen');
  });

  it('Gruppe im Editor ändern, während nach Gruppe gefiltert wird: der Editor bleibt bei der Vorlage', async () => {
    await oeffnen();
    const rohbau = [...bib().querySelectorAll<HTMLElement>('.ava-bib-gruppen li')].find((li) => li.textContent === 'Rohbau2')!;
    await act(async () => rohbau.click());
    await act(async () => eintrag('t1')!.click());
    await waehle(bib().querySelector<HTMLSelectElement>('.ava-bib-editor .ava-gruppen-wahl select')!, 'Allgemein');
    await gespeichert((x) => x.find((v) => v.id === 't1')?.gruppe === 'Allgemein');
    await warte(() => bib().querySelector<HTMLSelectElement>('.ava-bib-editor .ava-gruppen-wahl select')?.value === 'Allgemein');
    expect(bib().querySelector<HTMLInputElement>('[data-feld="vorlage-kurztext"]')!.value).toBe('Innenwand KS');
    expect(eintrag('t1')!.getAttribute('aria-selected')).toBe('true');
  });

  it('Art wechseln fragt nach, wenn Einheit, Kostengruppe oder Richtpreis wegfielen', async () => {
    await oeffnen();
    await act(async () => eintrag('t1')!.click());
    await waehle(bib().querySelector<HTMLSelectElement>('.ava-bib-editor select')!, 'hinweis');
    await warte(() => document.querySelector('.modal.rf'));
    expect(document.querySelector('.modal.rf')!.textContent).toContain('Einheit fallen weg');
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Abbrechen')!.click());
    const l = await vorlagenLaden();
    expect(l.find((v) => v.id === 't1')!.einheit).toBe('m²');
    expect(l.find((v) => v.id === 't1')!.art).toBeUndefined();
  });
});
