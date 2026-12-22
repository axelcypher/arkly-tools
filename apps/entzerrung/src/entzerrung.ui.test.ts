// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { aktuell, mitEbene, useEntz } from './store';
import { oeffnen } from './projekt';
import { flaechenMenue, klick } from './aktionen';
import type { MenuePunkt } from '@core/ui/Menue';
import { farbschemaWechseln } from '@core/ui/rauchtest';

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
beforeEach(() => useEntz.getState().laden({ fotos: [] }, {}, null));
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const eingabe = (el: HTMLInputElement, value: string) => {
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => el.blur());
};
/** Karte (Kartenlayout) nach dem Anfang ihres Titels */
const karte = (host: Element, titel: string) => [...host.querySelectorAll<HTMLElement>('section.karte')].find((k) => k.querySelector('.karte-kopf h2')?.textContent?.startsWith(titel));
const knopf = (host: Element, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const feld = (host: Element, label: string) =>
  [...host.querySelectorAll('label.field')].find((l) => l.querySelector('.field-label')?.textContent === label)!.querySelector('input') as HTMLInputElement;

// Fenster eines schräg fotografierten Hauses (Fotopixel)
const ECKEN = [
  { x: 1482.1, y: 1610 },
  { x: 1671.7, y: 1604.4 },
  { x: 1668.9, y: 1350.1 },
  { x: 1482.4, y: 1344.6 },
];

describe('RECTIO (Entzerrung)', () => {
  it('defekte Projektdatei: Meldung mit Dateiname, die geöffnete Entzerrung bleibt (Q-6)', async () => {
    const host = render();
    const vorher = useEntz.getState().doc;
    await act(async () => void oeffnen(new File(['kein zip'], 'Fassade.entz')));
    for (let i = 0; i < 10 && !host.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(host.querySelector('.modal.rf')!.textContent).toContain('Die Datei „Fassade.entz“ ließ sich nicht lesen');
    expect(host.querySelector('.modal.rf')!.textContent).toContain('Die geöffnete Entzerrung bleibt unverändert.');
    expect(useEntz.getState().doc).toBe(vorher);
    // Meldung schließen, sonst bleibt sie für die folgenden Tests offen
    act(() => host.querySelector<HTMLButtonElement>('.modal.rf button')!.click());
    for (let i = 0; i < 5 && host.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(host.querySelector('.modal.rf')).toBeNull();
  });

  it('Farbschema wechselt sofort (Menü ◐)', () => {
    const host = render();
    expect(farbschemaWechseln(host, 'Dunkel')).toBe('dunkel');
    expect(farbschemaWechseln(host, 'Hell')).toBe('hell');
  });

  it('ohne Foto: Hinweis, Entzerrt gesperrt', () => {
    const host = render();
    expect(host.textContent).toContain('Foto hinzufügen');
    expect(knopf(host, 'Entzerrt')!.disabled).toBe(true);
    expect([knopf(host, 'Foto')!.title, knopf(host, 'Entzerrt')!.title]).toEqual(['Erst ein Foto hinzufügen', 'Erst ein Foto hinzufügen']);
    expect(knopf(host, 'Speichern')!.disabled).toBe(true);
  });

  it('Rechteck: Maße eingeben, entzerrt ansehen, Messung in der Liste', () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    expect(host.querySelector('.ef-fotos')?.textContent).toContain('Fassade');
    expect(host.querySelector('.ef-fehlt')?.textContent).toContain('Noch 4 Ecken');
    // mit Foto: Grund ist die Referenz bzw. die fehlende Hilfslinie
    expect(knopf(host, 'Entzerrt')!.title).toBe('Erst die Referenz vervollständigen');
    expect(knopf(host, 'Verzeichnung schätzen')).toMatchObject({ disabled: true, title: 'Erst eine Hilfslinie mit drei Punkten setzen' });

    const s = useEntz.getState();
    const { foto, ebene } = aktuell(s);
    act(() => s.aendern(mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, rechteck: { ...e.rechteck, ecken: ECKEN } }))));
    expect(host.querySelector('.ef-fehlt')?.textContent).toContain('Breite und Höhe');
    eingabe(feld(host, 'Breite [m]'), '1,26');
    eingabe(feld(host, 'Höhe [m]'), '1,51');
    expect(aktuell(useEntz.getState()).ebene!.rechteck).toMatchObject({ breite: 1.26, hoehe: 1.51 });
    expect(karte(host, 'Referenz')!.querySelector('.meldung.ok')?.textContent).toContain('entzerrbar');
    expect(host.querySelector('li .statuspunkt.ok')).not.toBeNull();

    act(() => knopf(host, 'Entzerrt ansehen')!.click());
    expect(useEntz.getState().ansicht).toBe('entzerrt');
    expect(host.textContent).toContain('Messen · Ebene 1');
    expect(knopf(host, 'Strecke')).toBeDefined();

    // Strecke über die Fensterbreite: Unterkante links → rechts
    act(() => useEntz.getState().aendern(mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, messungen: [{ id: 'm1', art: 'strecke', name: 'Fenster', punkte: [ECKEN[0], ECKEN[1]] }] }))));
    expect(karte(host, 'Messen')!.querySelector('.list')?.textContent).toContain('1,26 m');
    expect(host.textContent).toContain('Exportieren');

    // Tab bleibt der Fokus-Navigation, E wechselt zurück zur Fotoansicht
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })));
    expect(useEntz.getState().ansicht).toBe('entzerrt');
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' })));
    expect(useEntz.getState().ansicht).toBe('foto');
    expect(host.textContent).toContain('Referenz · Ebene 1');
  });

  it('zweite Ebene und Methodenwechsel', () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    act(() => knopf(host, 'Ebene hinzufügen')!.click());
    expect([...karte(host, 'Ebenen')!.querySelectorAll('.list li')].map((l) => l.textContent?.trim())).toEqual(['Ebene 1', 'Ebene 2']);
    act(() => knopf(host, 'Fluchtlinien')!.click());
    expect(aktuell(useEntz.getState()).ebene!.methode).toBe('fluchtlinien');
    expect(host.querySelector('.ef-fehlt')?.textContent).toContain('2 waagerechte Kanten, 2 senkrechte Kanten');
    expect(knopf(host, 'Waagerechte (0)')).toBeDefined();
    act(() => knopf(host, 'Passpunkte')!.click());
    expect(knopf(host, 'Passpunkt setzen (0)')).toBeDefined();
  });

  it('Tastenkürzel greifen nicht auf Bedienelementen und nicht hinter Dialogen (Gegenproben)', () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const s = useEntz.getState();
    const { foto, ebene } = aktuell(s);
    act(() => s.aendern(mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, messungen: [{ id: 'm1', art: 'strecke', name: 'A', punkte: [ECKEN[0], ECKEN[1]] }] }))));
    act(() => useEntz.getState().setze({ auswahl: { art: 'messung', id: 'm1' } }));
    const taste = (ziel: EventTarget, key: string) => act(() => void ziel.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
    // Entf auf einem Knopf bzw. in einem Feld: nichts gelöscht
    taste(knopf(host, 'Fotos hinzufügen …')!, 'Delete');
    taste(feld(host, 'Breite [m]'), 'Delete');
    expect(aktuell(useEntz.getState()).ebene!.messungen).toHaveLength(1);
    // offener Dialog: nichts gelöscht
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    taste(window, 'Delete');
    expect(aktuell(useEntz.getState()).ebene!.messungen).toHaveLength(1);
    dialog.remove();
    // Gegenprobe: ohne Fokus auf einem Element und ohne Dialog wirkt Entf
    taste(window, 'Delete');
    expect(aktuell(useEntz.getState()).ebene!.messungen).toHaveLength(0);
  });

  it('nach einem Passpunkt bekommt sein x-Feld den Fokus; fehlende Werte sind markiert', () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    act(() => knopf(host, 'Passpunkte')!.click());
    act(() => useEntz.getState().setze({ werkzeug: 'passpunkt' }));
    act(() => klick({ x: 100, y: 100 }));
    const zeile = host.querySelector('.ef-tabelle tbody tr')!;
    expect(zeile.classList.contains('fehlt')).toBe(true);
    expect(document.activeElement).toBe(zeile.querySelector('td[data-fokus] input'));
    expect(useEntz.getState().fokus).toBeNull();
  });

  it('ohne Foto: Einstieg mit Schrittfolge und Knopf; Messung hinter dem Horizont ist „nicht messbar“', () => {
    const host = render();
    expect(host.querySelector('.ef-schritte')?.textContent).toContain('Referenz');
    const einstieg = () => host.querySelector('main .ef-schritte')?.closest('main');
    expect(knopf(einstieg()!, 'Fotos hinzufügen …')).toBeDefined();
    expect(knopf(einstieg()!, 'Datei öffnen …')!.title).toContain('Entzerrung (.entz)');
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    expect(einstieg()).toBeUndefined();
    const s = useEntz.getState();
    const { foto, ebene } = aktuell(s);
    // Fenster als Referenz; der zweite Messpunkt liegt weit jenseits der Fluchtlinie des Fensters
    act(() =>
      s.aendern(
        mitEbene(foto!.id, ebene!.id, (e) => ({
          ...e,
          rechteck: { ecken: ECKEN, breite: 1.26, hoehe: 1.51 },
          messungen: [
            { id: 'm1', art: 'strecke', name: 'gut', punkte: [ECKEN[0], ECKEN[1]] },
            { id: 'm2', art: 'strecke', name: 'weg', punkte: [ECKEN[0], { x: 1500, y: -60000 }] },
          ],
        })),
      ),
    );
    act(() => useEntz.getState().setze({ ansicht: 'entzerrt' }));
    const zeilen = [...karte(host, 'Messen')!.querySelectorAll('.list li')].map((l) => l.textContent);
    expect(zeilen[0]).toContain('1,26 m');
    expect(zeilen[1]).toContain('nicht messbar');
  });

  it('Fotoansicht mit entzerrbarer Ebene, Messung und Ausschnitt: kein Absturz, Messungen nur entzerrt', () => {
    // echte Flächengröße, sonst zeichnet die Arbeitsfläche kein Overlay
    const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
    try {
      const host = render();
      act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
      const s = useEntz.getState();
      const { foto, ebene } = aktuell(s);
      act(() =>
        s.aendern(
          mitEbene(foto!.id, ebene!.id, (e) => ({
            ...e,
            rechteck: { ecken: ECKEN, breite: 1.26, hoehe: 1.51 },
            ausschnitt: { x0: 0, y0: 0, x1: 1.26, y1: 1.51 },
            messungen: [{ id: 'm1', art: 'strecke', name: 'A', punkte: [ECKEN[0], ECKEN[1]] }],
          })),
        ),
      );
      expect(host.querySelectorAll('.ef-griff').length).toBeGreaterThan(0); // Ecken in der Fotoansicht
      expect(host.querySelector('.ef-messung')).toBeNull();
      // Ecken-Werkzeug zeigt weiterhin nur die Fotoebene
      act(() => useEntz.getState().setze({ werkzeug: 'ecken' }));
      expect(host.querySelector('.ef-messung')).toBeNull();
      // Gegenprobe: entzerrt erscheinen Messung und Ausschnitt
      act(() => useEntz.getState().setze({ ansicht: 'entzerrt', werkzeug: 'auswahl' }));
      expect(host.querySelector('.ef-messung')).not.toBeNull();
      expect(host.querySelector('.ef-ausschnitt')).not.toBeNull();
      act(() => useEntz.getState().setze({ ansicht: 'foto' }));
      expect(host.querySelector('.ef-messung')).toBeNull();
    } finally {
      if (w) Object.defineProperty(HTMLElement.prototype, 'clientWidth', w);
      if (h) Object.defineProperty(HTMLElement.prototype, 'clientHeight', h);
    }
  });

  it('Strg+Z wirkt auch mit Fokus auf einem Knopf, nicht im Textfeld; Esc auf einem Knopf bricht ab', () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const taste = (ziel: EventTarget, key: string, ctrlKey = false) => act(() => void ziel.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true })));
    eingabe(feld(host, 'Breite [m]'), '2');
    expect(aktuell(useEntz.getState()).ebene!.rechteck.breite).toBe(2);
    // im Textfeld: Rückgängig des Felds, nicht der App
    taste(feld(host, 'Höhe [m]'), 'z', true);
    expect(aktuell(useEntz.getState()).ebene!.rechteck.breite).toBe(2);
    // auf einem Knopf: Rückgängig der App
    taste(knopf(host, 'Fotos hinzufügen …')!, 'z', true);
    expect(aktuell(useEntz.getState()).ebene!.rechteck.breite).toBeUndefined();
    act(() => useEntz.getState().setze({ werkzeug: 'ecken' }));
    taste(knopf(host, 'Fotos hinzufügen …')!, 'Escape');
    expect(useEntz.getState().werkzeug).toBe('auswahl');
  });

  it('Kontextmenü der Fläche: Befehle mit Kürzeln, gesperrt mit Grund; beim Zeichnen schließt Rechtsklick ab', () => {
    render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const punkt = (text: string) => flaechenMenue().find((p) => !p.trenner && p.text === text) as Exclude<MenuePunkt, { trenner: true }>;
    expect(punkt('Löschen')).toMatchObject({ deaktiviert: true, hinweis: 'Erst ein Element auswählen' });
    expect(punkt('Entzerrt zeigen')).toMatchObject({ deaktiviert: true, hinweis: 'Erst die Referenz vervollständigen' });
    expect(punkt('Einpassen')).toMatchObject({ deaktiviert: false, tasten: 'F' });
    // Kürzel stehen in tasten, nicht im Hinweis (der nennt nur Sperrgründe)
    expect(flaechenMenue().filter((p) => !p.trenner && /^(F|E|Entf|Strg)( |$)/.test((p as { hinweis?: string }).hinweis ?? ''))).toEqual([]);
    // Ecke gewählt: nicht einzeln löschbar, Grund steht dabei
    act(() => useEntz.getState().setze({ auswahl: { art: 'ecke', id: 'x', index: 0 } }));
    expect(punkt('Ecke LU löschen')).toMatchObject({ deaktiviert: true, hinweis: 'Ecken über „Ecken neu setzen“' });
    // Gegenprobe: Messung gewählt → aktiv und wirksam
    const s = useEntz.getState();
    const { foto, ebene } = aktuell(s);
    act(() =>
      s.aendern(
        mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, rechteck: { ecken: ECKEN, breite: 1.26, hoehe: 1.51 }, messungen: [{ id: 'm1', art: 'strecke', name: 'A', punkte: [ECKEN[0], ECKEN[1]] }] })),
      ),
    );
    act(() => useEntz.getState().setze({ auswahl: { art: 'messung', id: 'm1' } }));
    expect(punkt('„A“ löschen')).toMatchObject({ deaktiviert: false, hinweis: undefined, tasten: 'Entf / Rücktaste' });
    expect(punkt('Entzerrt zeigen').deaktiviert).toBe(false);
    act(() => punkt('„A“ löschen').aktion!());
    expect(aktuell(useEntz.getState()).ebene!.messungen).toHaveLength(0);
  });

  it('Rechtsklick auf ein Element wählt es aus, das Kontextmenü löscht dann dieses (nicht die vorige Auswahl)', () => {
    const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
    try {
      const host = render();
      act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
      const s = useEntz.getState();
      const { foto, ebene } = aktuell(s);
      act(() =>
        s.aendern(
          mitEbene(foto!.id, ebene!.id, (e) => ({
            ...e,
            rechteck: { ecken: ECKEN, breite: 1.26, hoehe: 1.51 },
            messungen: [
              { id: 'm1', art: 'strecke', name: 'Strecke 1', punkte: [ECKEN[0], ECKEN[1]] },
              { id: 'm2', art: 'strecke', name: 'Strecke 2', punkte: [ECKEN[1], ECKEN[2]] },
            ],
          })),
        ),
      );
      act(() => useEntz.getState().setze({ ansicht: 'entzerrt', auswahl: { art: 'messung', id: 'm1' } }));
      // Rechtsklick (Taste 2) auf die Linie von Strecke 2
      const linie = [...host.querySelectorAll('path.ef-messung')][1]!;
      act(() => void linie.dispatchEvent(new PointerEvent('pointerdown', { button: 2, bubbles: true })));
      expect(useEntz.getState().auswahl).toEqual({ art: 'messung', id: 'm2' });
      const loeschen = flaechenMenue().at(-1) as Exclude<MenuePunkt, { trenner: true }>;
      expect((flaechenMenue()[0] as { text: string }).text).toBe('Einpassen');
      expect(loeschen.text).toBe('„Strecke 2“ löschen');
      act(() => loeschen.aktion!());
      expect(aktuell(useEntz.getState()).ebene!.messungen.map((m) => m.id)).toEqual(['m1']);
      // Gegenprobe: beim Zeichnen ändert der Rechtsklick die Auswahl nicht
      act(() => useEntz.getState().setze({ werkzeug: 'linienzug', entwurf: [ECKEN[0]], auswahl: null }));
      act(() => void host.querySelector('path.ef-messung')!.dispatchEvent(new PointerEvent('pointerdown', { button: 2, bubbles: true })));
      expect(useEntz.getState().auswahl).toBeNull();
    } finally {
      if (w) Object.defineProperty(HTMLElement.prototype, 'clientWidth', w);
      if (h) Object.defineProperty(HTMLElement.prototype, 'clientHeight', h);
    }
  });

  it('Strg+Z während des Ziehens: der Punkt springt nicht wieder weg, Wiederholen bleibt möglich', () => {
    const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
    try {
      const host = render();
      act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
      const { foto, ebene } = aktuell(useEntz.getState());
      act(() => useEntz.getState().aendern(mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, rechteck: { ...e.rechteck, ecken: ECKEN } }))));
      const griff = host.querySelector('circle.ef-griff')!;
      const flaeche = griff.closest('svg')!;
      flaeche.setPointerCapture = () => undefined;
      const zeiger = (ziel: Element, art: string, x: number, y: number) =>
        act(() => void ziel.dispatchEvent(new PointerEvent(art, { button: 0, clientX: x, clientY: y, pointerId: 1, bubbles: true })));
      const ecken = () => aktuell(useEntz.getState()).ebene!.rechteck.ecken;
      zeiger(griff, 'pointerdown', 300, 300);
      zeiger(flaeche, 'pointermove', 340, 340);
      expect(ecken()).not.toEqual(ECKEN);
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })));
      expect(ecken()).toEqual(ECKEN);
      zeiger(flaeche, 'pointermove', 380, 380);
      expect(ecken()).toEqual(ECKEN);
      expect(useEntz.getState().future).toHaveLength(1);
    } finally {
      if (w) Object.defineProperty(HTMLElement.prototype, 'clientWidth', w);
      if (h) Object.defineProperty(HTMLElement.prototype, 'clientHeight', h);
    }
  });

  it('Strg+S übernimmt das offene Zahlenfeld; hinter einem Dialog speichert es nicht, unterdrückt aber die Webansicht', async () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const { foto, ebene } = aktuell(useEntz.getState());
    act(() => useEntz.getState().aendern(mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, rechteck: { ...e.rechteck, ecken: ECKEN } }))));
    const breite = feld(host, 'Breite [m]');
    const tippen = (wert: string) =>
      act(() => {
        breite.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(breite, wert);
        breite.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const strgS = async () => {
      const e = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
      await act(async () => void breite.dispatchEvent(e));
      return e.defaultPrevented;
    };
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    tippen('1,26');
    expect(await strgS()).toBe(true);
    expect(aktuell(useEntz.getState()).ebene!.rechteck.breite).toBeUndefined();
    dialog.remove();
    expect(await strgS()).toBe(true);
    expect(aktuell(useEntz.getState()).ebene!.rechteck.breite).toBe(1.26);
  });

  it('Werkzeugleiste nach der Leisten-Regel: Datei, Speichern mit Punkt, Foto | Entzerrt, Rückgängig/Wiederholen, Menü „Ansicht“', () => {
    const host = render();
    const leiste = host.querySelector('[role="group"][aria-label="Werkzeugleiste"]')!;
    expect(leiste).not.toBeNull();
    // seltene Befehle stehen nicht mehr einzeln in der Leiste
    for (const t of ['Neu', 'Öffnen …', 'Einpassen', 'Fotos']) expect(knopf(leiste, t)).toBeUndefined();
    const menueKnopf = (name: string) => [...leiste.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === name)!;
    const punkte = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];
    // „Datei“: Dateibefehle, dann Fotos hinzufügen; „Speichern unter …“ gibt es nur auf dem Desktop (desktop.ui.test.ts)
    act(() => menueKnopf('Datei').click());
    expect(punkte().map((p) => p.textContent?.trim().replace(/\s+/g, ' '))).toEqual([
      'NeuStrg+N',
      'Öffnen …Strg+O',
      'Fotos hinzufügen …',
      expect.stringMatching(/^Exportieren/),
      'Einstellungen …Strg+,',
    ]);
    act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    // Speichern zeigt ungespeicherte Änderungen als Punkt und im Namen; Gegenprobe ohne Änderungen
    const speichernKnopf = () => knopf(leiste, 'Speichern')!;
    expect(speichernKnopf().classList.contains('ungespeichert')).toBe(false);
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/png', 10, 8, new Uint8Array(4)));
    // „Ansicht“: die linke Leiste als Haken-Schalter
    expect(karte(host, 'Fotos')).toBeDefined();
    act(() => menueKnopf('Ansicht').click());
    const leisteSchalter = punkte().find((p) => p.textContent?.includes('Fotos und Ebenen'))!;
    expect(leisteSchalter.getAttribute('role')).toBe('menuitemcheckbox');
    expect(leisteSchalter.getAttribute('aria-checked')).toBe('true');
    act(() => leisteSchalter.click());
    expect(karte(host, 'Fotos')).toBeUndefined();
    expect(speichernKnopf().classList.contains('ungespeichert')).toBe(true);
    expect(speichernKnopf().getAttribute('aria-label')).toBe('Speichern – ungespeicherte Änderungen');
    expect(speichernKnopf().title).toContain('ungespeicherte Änderungen');
    expect(knopf(leiste, 'Foto')).toBeDefined();
    // Rückgängig nennt den Schritt
    expect(leiste.querySelector('[aria-label^="Rückgängig"]')?.getAttribute('title')).toContain('Foto hinzugefügt');
    let eingepasst = 0;
    const zaehlen = () => eingepasst++;
    window.addEventListener('entz:einpassen', zaehlen);
    act(() => menueKnopf('Ansicht').click());
    act(() =>
      punkte()
        .find((p) => p.textContent?.startsWith('Einpassen'))!
        .click(),
    );
    expect(eingepasst).toBe(1);
    // F wie in allen Zeichenflächen; Pos1 bleibt; im Eingabefeld ist F ein Buchstabe
    const taste = (ziel: EventTarget, key: string) => act(() => void ziel.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
    taste(window, 'f');
    taste(window, 'Home');
    expect(eingepasst).toBe(3);
    taste(feld(host, 'Breite [m]'), 'f');
    window.removeEventListener('entz:einpassen', zaehlen);
    expect(eingepasst).toBe(3);
  });

  it('Kartenlayout: ohne Foto der Einstieg, mit Foto links Fotos und Ebenen, Zeichenfläche als Karte, rechts die Referenz', () => {
    const host = render();
    const flaeche = host.querySelector('.flaeche')!;
    expect(flaeche).not.toBeNull();
    expect(host.querySelector('.workspace, .sidebar')).toBeNull();
    // ohne Foto ist der Einstieg der Hauptbereich
    expect(host.querySelectorAll('main')).toHaveLength(1);
    expect(karte(host, 'Fotos')).toBeUndefined();
    // mit Foto: Ebenen links, Referenz rechts; Bedienhinweis in der Fußzeile der Zeichenkarte, nicht über dem Foto
    act(() => {
      useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/png', 10, 8, new Uint8Array(4));
      useEntz.getState().waehleFoto('f1');
    });
    // die Zeichenfläche ist der Hauptbereich (genau ein main)
    const zeichen = flaeche.querySelector('main.zeichen-karte')!;
    expect(zeichen.getAttribute('aria-label')).toBe('Zeichenfläche');
    expect(host.querySelectorAll('main')).toHaveLength(1);
    expect(karte(host, 'Fotos')).toBeDefined();
    expect(karte(host, 'Ebenen')).toBeDefined();
    expect(karte(host, 'Referenz')).toBeDefined();
    act(() => useEntz.getState().setze({ werkzeug: 'ecken' }));
    expect(zeichen.querySelector('.zeichen-fuss .ef-hinweis-text')?.textContent).toBeTruthy();
    expect(host.querySelector('.ef-status')).toBeNull();
    // im Werkzeug „Auswählen“ ohne Maus steht die Fußzeile mit dem Bedienhinweis (gleichbleibende Höhe)
    act(() => useEntz.getState().setze({ werkzeug: 'auswahl' }));
    const hinweis = zeichen.querySelector('.zeichen-fuss .ef-hinweis-text')!;
    expect(hinweis.textContent).toContain('Mausrad zoomt');
    // einzeilig gekürzt, der volle Text steht im Tooltip
    expect(hinweis.classList.contains('kuerzen')).toBe(true);
    expect(hinweis.getAttribute('title')).toBe(hinweis.textContent);
    // ohne Maus: Platzhalter für die Koordinaten (unsichtbar, gleiche Breite), damit sich die Höhe nicht mit der Maus ändert
    expect(zeichen.querySelector('.zeichen-fuss .ef-koord .ef-platzhalter')?.getAttribute('aria-hidden')).toBe('true');
    expect(zeichen.querySelector('.zeichen-fuss .ef-koord-wert')).toBeNull();
  });

  it('Datei über dem Fenster: Ablegen-Hinweis über der Fläche, ohne und mit Foto', () => {
    const host = render();
    const app = host.querySelector('.app')!;
    const ziehen = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(ziehen, 'dataTransfer', { value: { types: ['Files'] } });
    act(() => void app.dispatchEvent(ziehen));
    expect(host.querySelector('.flaeche .ef-ablegen')?.textContent).toContain('hier ablegen');
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/png', 10, 8, new Uint8Array(4)));
    expect(host.querySelector('.flaeche .ef-ablegen')?.textContent).toContain('hier ablegen');
  });

  it('Messungsliste mit der Tastatur: F2 benennt um, Esc verwirft, der Fokus kehrt zurück, Entf löscht – je ein benannter Schritt', () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const { foto, ebene } = aktuell(useEntz.getState());
    act(() =>
      useEntz.getState().aendern(
        mitEbene(foto!.id, ebene!.id, (e) => ({
          ...e,
          rechteck: { ecken: ECKEN, breite: 1.26, hoehe: 1.51 },
          messungen: [
            { id: 'm1', art: 'strecke', name: 'Breite', punkte: [ECKEN[0], ECKEN[1]] },
            { id: 'm2', art: 'strecke', name: 'Höhe', punkte: [ECKEN[1], ECKEN[2]] },
          ],
        })),
      ),
    );
    act(() => useEntz.getState().setze({ ansicht: 'entzerrt' }));
    const liste = () => karte(host, 'Messen')!.querySelector('.list')!;
    const zeile = (i: number) => liste().querySelectorAll<HTMLButtonElement>('.list-btn')[i]!;
    const taste = (key: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    const namen = () => aktuell(useEntz.getState()).ebene!.messungen.map((m) => m.name);
    const tippen = (wert: string) => act(() => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(document.activeElement, wert));

    // jede Zeile ist ein echter Knopf, die Auswahl steht in aria-current
    act(() => zeile(1).click());
    expect(useEntz.getState().auswahl).toEqual({ art: 'messung', id: 'm2' });
    expect(zeile(1).getAttribute('aria-current')).toBe('true');

    act(() => zeile(1).focus());
    taste('F2');
    expect(document.activeElement).toBeInstanceOf(HTMLInputElement);
    tippen('Fensterhöhe');
    taste('Escape');
    expect(namen()).toEqual(['Breite', 'Höhe']);
    expect(document.activeElement).toBe(zeile(1));

    taste('F2');
    tippen('Fensterhöhe');
    // Entf im Namensfeld löscht Zeichen, nicht die Messung
    taste('Delete');
    taste('Enter');
    expect(namen()).toEqual(['Breite', 'Fensterhöhe']);
    expect(document.activeElement).toBe(zeile(1));
    expect(useEntz.getState().pastAktionen.at(-1)).toBe('Messung umbenannt');

    taste('Delete');
    expect(namen()).toEqual(['Breite']);
    expect(useEntz.getState().pastAktionen.at(-1)).toBe('Messung gelöscht');
    act(() => useEntz.getState().rueckgaengig());
    expect(namen()).toEqual(['Breite', 'Fensterhöhe']);
  });

  it('wiederhergestellter Zwischenstand: Hinweis über der Fläche; „Verwerfen“ nennt die Datei und stellt den gespeicherten Stand her', async () => {
    const foto = (name: string) => ({ ...useEntz.getState().doc.fotos[0]!, name });
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Süd', 'image/png', 10, 8, new Uint8Array(4)));
    const basis = { fotos: [foto('Süd')] };
    const stand = { fotos: [foto('Süd geändert')] };
    const bilder = useEntz.getState().bilder;
    act(() => useEntz.getState().laden(stand, bilder, '/büro/Haus A.entz', true, undefined, { basis, zeit: '2026-01-02T10:00:00.000Z' }));
    const host = render();
    const hinweis = () => [...host.querySelectorAll('.meldung')].find((m) => m.textContent?.includes('Ungespeicherter Stand vom 02.01.2026'));
    expect(hinweis()).toBeDefined();
    const verwerfen = [...hinweis()!.querySelectorAll('button')].find((b) => /verwerfen/i.test(b.textContent ?? ''))!;
    await act(async () => verwerfen.click());
    for (let i = 0; i < 10 && !host.querySelector('.modal.rf'); i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(host.querySelector('.modal.rf')!.textContent).toContain('der Stand der Datei „Haus A.entz“');
    expect(useEntz.getState().doc.fotos[0]!.name).toBe('Süd geändert');
    await act(async () => knopf(host.querySelector('.modal.rf')!, 'Verwerfen')!.click());
    expect(useEntz.getState().doc.fotos[0]!.name).toBe('Süd');
    expect(useEntz.getState().dirty).toBe(false);
    expect(hinweis()).toBeUndefined();
  });

  it('„Datei → Exportieren“: ohne Referenz gesperrt mit Grund; mit entzerrbarer Ebene öffnet „PDF …“ den Exportdialog mit PDF', () => {
    const host = render();
    const menueKnopf = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === name)!;
    const punkte = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];
    const schliessen = () => act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    act(() => menueKnopf('Datei').click());
    const export0 = punkte().find((p) => p.textContent?.startsWith('Exportieren'))!;
    expect(export0.getAttribute('aria-disabled')).toBe('true');
    expect(export0.textContent).toContain('Erst ein Foto hinzufügen');
    schliessen();
    // entzerrbare Ebene (Rechteck mit Maßen), Fotoansicht
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const { foto, ebene } = aktuell(useEntz.getState());
    act(() => useEntz.getState().aendern(mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, rechteck: { ecken: ECKEN, breite: 1.26, hoehe: 1.51 } }))));
    expect(useEntz.getState().ansicht).toBe('foto');
    act(() => menueKnopf('Datei').click());
    const exportPunkt = punkte().find((p) => p.textContent?.startsWith('Exportieren'))!;
    expect(exportPunkt.getAttribute('aria-disabled')).not.toBe('true');
    // Untermenü öffnen und „PDF …“ wählen
    act(() => exportPunkt.click());
    expect(punkte().map((p) => p.textContent?.trim())).toEqual(expect.arrayContaining(['PNG …', 'JPEG …', 'PDF …']));
    act(() =>
      punkte()
        .find((p) => p.textContent?.trim() === 'PDF …')!
        .click(),
    );
    // wechselt in die entzerrte Ansicht und öffnet den Dialog mit PDF
    expect(useEntz.getState().ansicht).toBe('entzerrt');
    const pdf = document.querySelector<HTMLInputElement>('.auswahlkarten[aria-label="Format"] input[value="pdf"]');
    expect(pdf?.checked).toBe(true);
    expect(useEntz.getState().exportWunsch).toBeNull();
  });

  it('„Datei → Exportieren“ bei ungültigem Ausschnitt: kein Dialog, auch nicht später nach „Automatisch“; JPEG wählt JPEG', () => {
    const host = render();
    const menueKnopf = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === name)!;
    const punkte = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];
    const waehle = (text: string) => {
      act(() => menueKnopf('Datei').click());
      act(() =>
        punkte()
          .find((p) => p.textContent?.startsWith('Exportieren'))!
          .click(),
      );
      act(() =>
        punkte()
          .find((p) => p.textContent?.trim() === text)!
          .click(),
      );
    };
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const { foto, ebene } = aktuell(useEntz.getState());
    act(() => useEntz.getState().aendern(mitEbene(foto!.id, ebene!.id, (e) => ({ ...e, rechteck: { ecken: ECKEN, breite: 1.26, hoehe: 1.51 }, ausschnitt: { x0: 1, y0: 1, x1: 1, y1: 1 } }))));
    waehle('PDF …');
    expect(useEntz.getState().ansicht).toBe('entzerrt');
    expect(useEntz.getState().exportWunsch).toBeNull();
    expect(document.querySelector('.auswahlkarten')).toBeNull();
    expect(host.textContent).toContain('Der Ausschnitt ist ungültig');
    // „Automatisch“ heilt den Ausschnitt – der Dialog darf nicht von selbst aufgehen
    act(() => knopf(host, 'Automatisch')!.click());
    expect(document.querySelector('.auswahlkarten')).toBeNull();
    // Gegenprobe: jetzt öffnet „JPEG …“ den Dialog mit JPEG
    waehle('JPEG …');
    expect(document.querySelector<HTMLInputElement>('.auswahlkarten[aria-label="Format"] input[value="jpeg"]')?.checked).toBe(true);
  });

  it('„?“ zeigt alle Tasten; Werkzeugknöpfe haben Symbol, Erklärung und Taste', () => {
    const host = render();
    act(() => useEntz.getState().fotoHinzufuegen('f1', 'Fassade', 'image/jpeg', 3000, 2000, new Uint8Array(4)));
    const ecken = knopf(host, 'Ecken setzen')!;
    expect(ecken.querySelector('svg')).not.toBeNull();
    expect(ecken.title).toMatch(/links unten.*\(R\)$/);
    act(() => useEntz.getState().setze({ werkzeug: 'auswahl' }));
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })));
    expect(useEntz.getState().werkzeug).toBe('ecken');
    // im Eingabefeld ist R ein Buchstabe
    act(() => useEntz.getState().setze({ werkzeug: 'auswahl' }));
    act(() => void feld(host, 'Breite [m]').dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })));
    expect(useEntz.getState().werkzeug).toBe('auswahl');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true })));
    expect(document.querySelector('.modal .kuerzel-tabelle')?.textContent).toContain('Ecken setzen');
  });
});
