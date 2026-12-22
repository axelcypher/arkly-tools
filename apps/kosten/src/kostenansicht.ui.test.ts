// @vitest-environment happy-dom
import type { FunctionComponent } from 'react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { createProject } from '@core/model';
import { MenueHost } from '@core/ui/Menue';
import { App } from './App';
import { KostenView } from './components/KostenView';
import { KG_RISIKO } from '@core/din276';
import { setKosten, useKosten } from './store';
import { projekt, projektMitKosten } from './testdaten';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
function render<P extends object>(el: FunctionComponent<P>, props?: P): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(el, props));
  });
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});
const knopf = (host: Element, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text)) as HTMLButtonElement;
const kosten = () => useKosten.getState().project.kosten!;
const eingabe = (el: HTMLInputElement, value: string) => {
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => el.blur());
};
/** Kostenansicht mit Menüwurzel (sonst steckt sie in der Titelleiste der App) */
function KostenMitMenue() {
  return createElement('div', null, createElement(KostenView, { onKatalog: () => undefined }), createElement(MenueHost));
}
/** Karte nach ihrem Titel */
const karte = (host: Element, titel: string) => [...host.querySelectorAll<HTMLElement>('.karte')].find((k) => k.querySelector('h2')?.textContent === titel)!;
const ansicht = () => render(KostenMitMenue);
/** Punkt eines Menüs: Menüknopf öffnen, Punkt suchen (Menü bleibt offen, bis der Punkt gewählt wird) */
const menuePunkt = (host: Element, menue: string, punkt: string) => {
  act(() => knopf(host, menue).click());
  const p = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].find((b) => b.textContent?.trim().startsWith(punkt));
  if (!p) throw new Error(`Menüpunkt „${punkt}“ fehlt in „${menue}“`);
  return p;
};
/** Punkt eines Menüs wählen */
const waehle = async (host: Element, menue: string, punkt: string) => {
  const p = menuePunkt(host, menue, punkt);
  await act(async () => p.click());
};
/** Menü wieder schließen, ohne etwas zu wählen */
const menueZu = () => act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));

describe('Kostenansicht: Bedienung', () => {
  it('Startbildschirm zeigt nur den Einstieg; nach „Neues Projekt“ die Kostenansicht', async () => {
    useKosten.getState().load(createProject());
    const host = render(App);
    expect(host.querySelector('.ko-view')).toBeNull();
    expect(host.querySelector('.pw-einstieg h2')?.textContent).toBe('NUMIO');
    await act(async () => knopf(host.querySelector('main')!, 'Neues Projekt').click());
    expect(host.querySelector('.ko-view')).not.toBeNull();
  });

  it('Stufe ohne Angabe: Auswahl, Überschrift und Leertext sagen dasselbe (Kostenschätzung)', () => {
    const p = projekt();
    p.kosten = { positionen: [] };
    useKosten.getState().load(p);
    const host = ansicht();
    expect((host.querySelector('select:not(.sd-phase)') as HTMLSelectElement).value).toBe('schaetzung');
    expect(karte(host, 'Kostenschätzung').querySelector('h2')!.textContent).toBe('Kostenschätzung');
    expect(host.textContent).toContain('Für die Kostenschätzung passt die Gliederung 2. Ebene');
    expect(host.textContent).toContain('mindestens 2. Ebene');
  });

  it('Gliederung legt nur fehlende Kostengruppen an und ist danach gesperrt', async () => {
    useKosten.getState().load(projekt());
    const host = ansicht();
    await waehle(host, 'Hinzufügen', 'Gliederung 1. Ebene');
    expect(kosten().positionen.map((p) => p.kg)).toEqual(['300', '400', '500', '700']);
    expect(menuePunkt(host, 'Hinzufügen', 'Gliederung 1. Ebene').getAttribute('aria-disabled')).toBe('true');
    menueZu();
    // Gegenprobe: eine gelöschte Kostengruppe wird wieder angelegt, die übrigen nicht doppelt
    act(() => useKosten.getState().update((p) => setKosten(p, { positionen: kosten().positionen.filter((x) => x.kg !== '400') })));
    const wieder = menuePunkt(host, 'Hinzufügen', 'Gliederung 1. Ebene');
    expect(wieder.getAttribute('aria-disabled')).toBeNull();
    act(() => wieder.click());
    expect(kosten().positionen.map((p) => p.kg)).toEqual(['300', '400', '500', '700']);
  });

  it('Gliederung 2. Ebene neben erfasster 1. Ebene: Rückfrage, dann KG 300/400 ausgeschaltet, keine Doppelerfassung', async () => {
    useKosten.getState().load(projektMitKosten());
    const host = render(App); // mit App: die Rückfrage braucht deren Dialogwurzel
    // 500 ist über 530/540 schon erfasst, 300/400/700 selbst: die 1. Ebene ist vollständig
    expect(menuePunkt(host, 'Hinzufügen', 'Gliederung 1. Ebene').getAttribute('aria-disabled')).toBe('true');
    menueZu();
    const rueckfrage = async () => {
      for (let i = 0; i < 10 && !document.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
      return document.querySelector('.modal.rf')!;
    };
    await waehle(host, 'Hinzufügen', 'Gliederung 2. Ebene');
    const dialog = await rueckfrage();
    expect(dialog.textContent).toContain('KG 300, 400 ausschalten?');
    // Gegenprobe: Abbrechen ändert nichts
    await act(async () => knopf(dialog, 'Abbrechen').click());
    for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(kosten().positionen).toHaveLength(5);
    await waehle(host, 'Hinzufügen', 'Gliederung 2. Ebene');
    await act(async () => knopf(await rueckfrage(), 'Ausschalten und anlegen').click());
    for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    const pos = kosten().positionen;
    expect(pos.filter((p) => p.aus).map((p) => p.kg)).toEqual(['300', '400']);
    expect(pos.map((p) => p.kg)).toContain('310');
    expect(pos.filter((p) => p.kg === '500')).toHaveLength(0);
    expect(host.textContent).not.toContain('Doppelt erfasst');
  });

  it('„Position“ (hinzufügen) legt eine leere Zeile an und setzt den Fokus in die Kostengruppe', async () => {
    useKosten.getState().load(projektMitKosten());
    const host = ansicht();
    act(() => knopf(host, 'Position').click());
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    const neu = kosten().positionen.find((p) => p.kg === '')!;
    expect(neu).toBeDefined();
    const zeile = host.querySelector(`tr[data-pos="${neu.id}"]`)!;
    expect(zeile.textContent).toContain('Kostengruppe eintragen');
    expect(document.activeElement).toBe(zeile.querySelector('input[aria-label="Kostengruppe"]'));
    eingabe(document.activeElement as HTMLInputElement, '361');
    expect(kosten().positionen.find((p) => p.id === neu.id)).toMatchObject({ kg: '361', bezeichnung: '', bezug: 'daf' });
  });

  it('ungültige Kostengruppe und Doppelerfassung stehen an der Zeile', () => {
    const p = projektMitKosten();
    p.kosten!.positionen.push({ id: 'p330', kg: '330', bezeichnung: 'Außenwände', bezug: 'awf', mittel: 400 }, { id: 'px', kg: '999', bezeichnung: 'Tippfehler', bezug: 'pauschal', mittel: 1 });
    useKosten.getState().load(p);
    const host = ansicht();
    const zeile = (id: string) => host.querySelector(`tr[data-pos="${id}"]`)!;
    expect(zeile('p330').textContent).toContain('Doppelt erfasst mit KG 300');
    expect(zeile('p300').textContent).toContain('Doppelt erfasst mit KG 330');
    expect(zeile('px').textContent).toContain('dreistellig, 100–899');
    expect(zeile('px').textContent).toContain('Wird nicht gerechnet');
    expect(zeile('px').querySelector('input[aria-label="Kostengruppe"]')!.className).toContain('feld-fehler');
    // Gegenprobe: ausgeschaltet keine Doppelerfassung
    act(() => (zeile('p330').querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(zeile('p300').textContent).not.toContain('Doppelt erfasst');
    // Felder der Tabelle haben zugängliche Namen
    expect(zeile('p300').querySelector('input[aria-label="Mittel, KG 300"]')).not.toBeNull();
  });

  it('festgelegte Menge: markiert, mit Knopf zurück auf den abgeleiteten Wert', () => {
    const p = projektMitKosten();
    p.kosten!.mengen = { bgf: 600 };
    useKosten.getState().load(p);
    const host = ansicht();
    const zeile = host.querySelector('.ko-mengen tr.festgelegt')!;
    expect(zeile.textContent).toContain('abgeleitet 540,00');
    act(() => (zeile.querySelector('button[aria-label^="BGF auf den abgeleiteten Wert"]') as HTMLButtonElement).click());
    expect(kosten().mengen).toBeUndefined();
    expect(host.querySelector('.ko-mengen tr.festgelegt')).toBeNull();
  });

  it('Kostenrisiko: eigene Gruppe, gesondert vor „Gesamt netto“', async () => {
    useKosten.getState().load(projektMitKosten());
    const host = ansicht();
    await waehle(host, 'Hinzufügen', 'Kostenrisiko');
    const r = kosten().positionen.find((p) => p.kg === KG_RISIKO)!;
    expect(r).toMatchObject({ bezug: 'prozent', basis: ['300', '400'], bezeichnung: 'Kostenrisiken' });
    eingabe(host.querySelector(`tr[data-pos="${r.id}"] input[aria-label="Mittel, Kostenrisiko"]`) as HTMLInputElement, '5');
    const zeilen = [...karte(host, 'Kostenschätzung').querySelectorAll('tbody tr')].map((z) => z.textContent ?? '');
    const i = zeilen.findIndex((z) => z.startsWith('Kostenrisiken'));
    expect(i).toBeGreaterThan(0);
    expect(zeilen[i + 1]).toContain('Gesamt netto');
    // 5 % von (972.000 + 324.000) = 64.800 €
    expect(zeilen[i]).toContain('64.800 €');
    expect(host.textContent).not.toContain('keine gültige Kostengruppe');
  });

  it('Stand festhalten mit Enter im Bemerkungsfeld', () => {
    useKosten.getState().load(projektMitKosten());
    const host = ansicht();
    const feld = host.querySelector('input[aria-label="Bemerkung zum festgehaltenen Stand"]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld, 'Variante A');
      feld.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      feld.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(kosten().staende?.map((s) => s.bemerkung)).toEqual(['Variante A']);
    expect(feld.value).toBe('');
    expect(host.textContent).toContain('vorherjetztDifferenz');
    // der verglichene Stand ist als gewählte Zeile markiert (Hervorhebung über tr.selected)
    const gewaehlt = karte(host, 'Kostenschätzung').querySelectorAll('tr.selected');
    expect(gewaehlt).toHaveLength(1);
    expect(gewaehlt[0].textContent).toContain('Variante A');
  });
});

describe('Rückgängig nennt den Schritt', () => {
  it('Felder, neue und gelöschte Position stehen mit Namen im Verlauf', async () => {
    useKosten.getState().load(projektMitKosten());
    const host = ansicht();
    const letzte = () => useKosten.getState().pastAktionen.at(-1);
    const mwst = [...host.querySelectorAll('label')].find((l) => l.textContent?.includes('Umsatzsteuer') && l.querySelector('input:not([type="checkbox"])'))!.querySelector('input')!;
    eingabe(mwst, '7');
    expect(kosten().mwst).toBe(7);
    expect(letzte()).toBe('Umsatzsteuer ändern');
    act(() => useKosten.getState().undo());
    expect(kosten().mwst ?? 19).toBe(19);
    const zahl = kosten().positionen.length;
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label$="entfernen"]')!.click());
    expect(kosten().positionen).toHaveLength(zahl - 1);
    expect(letzte()).toMatch(/entfernen$/);
  });
});

describe('Umsatzsteuersatz mit Nachkommastellen', () => {
  it('8,1 % steht in Feld, Übersicht und Ausdruck als „8,1“ (Gegenprobe: 19 ohne Nachkommastellen)', () => {
    const p = projektMitKosten();
    useKosten.getState().load({ ...p, kosten: { ...p.kosten!, mwst: 8.1 } });
    const host = ansicht();
    const feld = () => [...host.querySelectorAll('label')].find((l) => l.textContent?.includes('Umsatzsteuer') && l.querySelector('input:not([type="checkbox"])'))!.querySelector('input')!;
    expect(feld().value).toBe('8,1');
    expect(host.textContent).toContain('+ 8,1 % USt.');
    expect(host.textContent).not.toContain('8.1');
    act(() => useKosten.getState().load({ ...p, kosten: { ...p.kosten!, mwst: 19 } }));
    expect(host.textContent).toContain('+ 19 % USt.');
  });
});
