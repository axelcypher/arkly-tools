// @vitest-environment happy-dom
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Ansicht3D, Legende } from './Ansicht3D';
import { Balken } from './Balken';
import { Bericht, ZwischenstandHinweis } from './Bericht';
import { Druckansicht, Unterschriften } from './Druckansicht';
import { Leerzustand } from './Leerzustand';
import { ListenEintrag } from './ListenEintrag';
import { Chip, MarkenKnopf } from './Marke';
import { RueckfrageHost } from './Rueckfrage';
import { useDateiKuerzel } from './useDateiKuerzel';
import { ZOOM_BREITE, zoomPunkte, zoomSchritt, ZoomWahl } from './ZoomWahl';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
function render(el: React.ReactElement): HTMLElement {
  const host = document.createElement('div');
  host.className = 'app';
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(el);
  });
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});
const taste = (key: string, o: KeyboardEventInit = {}, ziel: EventTarget = document.body) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o });
  act(() => void ziel.dispatchEvent(e));
  return e;
};
const knopf = (el: Element, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)!;

describe('Leerzustand und Listenzeile', () => {
  it('Titel, Text, Knöpfe; auf einer Fläche als Karte', () => {
    const host = render(createElement(Leerzustand, { titel: 'Noch keine Räume', knoepfe: createElement('button', null, 'Zeichnen'), aufFlaeche: true }, 'Räume im Grundriss zeichnen.'));
    expect(host.querySelector('.leerzustand.auf-flaeche .leerzustand-titel')!.textContent).toBe('Noch keine Räume');
    expect(host.querySelector('.button-row button')!.textContent).toBe('Zeichnen');
  });

  it('Zeile ist ein Knopf, die Auswahl steht in aria-current, Aktionen liegen daneben', () => {
    const onWahl = vi.fn();
    const host = render(
      createElement('ul', { className: 'list' }, createElement(ListenEintrag, { aktiv: true, onWahl, zusatz: 'EG', aktionen: createElement('button', { className: 'icon' }, 'x'), children: 'Küche' })),
    );
    const b = host.querySelector<HTMLButtonElement>('.list-btn')!;
    expect(b.getAttribute('aria-current')).toBe('true');
    expect(b.querySelector('button')).toBeNull();
    act(() => b.click());
    expect(onWahl).toHaveBeenCalledOnce();
  });
});

describe('Marken, Balken, Zoom', () => {
  it('Marke als Knopf und Umschalt-Chip', () => {
    const onClick = vi.fn();
    const onChange = vi.fn();
    const host = render(
      createElement(Fragment, null, createElement(MarkenKnopf, { art: 'warnung', onClick, dialog: true, children: '§ 6' }), createElement(Chip, { an: true, onChange, zahl: 3, children: 'offen' })),
    );
    const [marke, chip] = host.querySelectorAll('button');
    expect(marke.className).toBe('marke warnung');
    expect(marke.getAttribute('aria-haspopup')).toBe('dialog');
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    act(() => chip.click());
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('Balken: Fortschritt begrenzt auf 0–100, Verteilung mit Text für Screenreader', () => {
    const host = render(
      createElement(
        Fragment,
        null,
        createElement(Balken, { name: 'Import', wert: 1.4 }),
        createElement(Balken, { name: 'Suche' }),
        createElement(Balken, {
          name: 'Prüfung',
          teile: [
            { name: 'erfüllt', wert: 3, art: 'ok' },
            { name: 'offen', wert: 1, art: 'neutral' },
            { name: 'verletzt', wert: 0, art: 'fehler' },
          ],
        }),
      ),
    );
    const [fortschritt, unbestimmt, verteilung] = host.querySelectorAll<HTMLElement>('.balken');
    expect(fortschritt.getAttribute('aria-valuenow')).toBe('100');
    expect(unbestimmt.hasAttribute('aria-valuenow')).toBe(false);
    expect(verteilung.getAttribute('aria-label')).toBe('Prüfung: erfüllt 3, offen 1, verletzt 0');
    expect([...verteilung.querySelectorAll('span')].map((s) => s.style.width)).toEqual(['75%', '25%']);
  });

  it('Zoom: Stufen, „Seitenbreite“ zählt mit dem tatsächlichen Maßstab', () => {
    expect(zoomSchritt(1, 1)).toBe(1.25);
    expect(zoomSchritt(ZOOM_BREITE, -1, undefined, 1.1)).toBe(1);
    expect(zoomSchritt(3, 1)).toBe(3);
    expect(zoomPunkte(1, () => {}).map((p) => (p.trenner ? '' : `${p.text}${p.gewaehlt ? ' *' : ''}`))).toContain('100 % *');
    const onZoom = vi.fn();
    const host = render(createElement(ZoomWahl, { zoom: 3, onZoom }));
    expect(knopf(host, 'Vergrößern').disabled).toBe(true);
    act(() => knopf(host, 'Verkleinern').click());
    expect(onZoom).toHaveBeenCalledWith(2);
  });
});

describe('Bericht und Zwischenstand', () => {
  it('Bericht zeigt Zeilen mit Art; Knopf und Esc schließen', () => {
    const onSchliessen = vi.fn();
    const host = render(createElement(Bericht, { titel: 'IFC-Import', zusammenfassung: '12 Räume', zeilen: ['EG', { text: 'Dach prüfen', art: 'warnung' }], warnung: true, onSchliessen }));
    expect(host.querySelector('[role="status"]')!.className).toBe('meldung bericht warnung');
    expect(host.querySelector('.hinweisliste .warnung')!.textContent).toBe('Dach prüfen');
    act(() => knopf(host, 'Bericht schließen').click());
    taste('Escape', {}, knopf(host, 'Bericht schließen'));
    expect(onSchliessen).toHaveBeenCalledTimes(2);
  });

  it('Zwischenstand: Verwerfen erst nach Rückfrage', async () => {
    const onVerwerfen = vi.fn();
    const host = render(
      createElement(
        Fragment,
        null,
        createElement(ZwischenstandHinweis, { stand: new Date(2026, 2, 1, 9, 5), datei: 'Musterhaus.oap', onSpeichern: () => {}, onVerwerfen }),
        createElement(RueckfrageHost),
      ),
    );
    expect(host.textContent).toContain('09:05 Uhr wiederhergestellt');
    await act(async () => knopf(host, 'Verwerfen …').click());
    expect(onVerwerfen).not.toHaveBeenCalled();
    const dialog = document.querySelector('.modal')!;
    expect(dialog.textContent).toContain('Musterhaus.oap');
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Verwerfen')!.click());
    expect(onVerwerfen).toHaveBeenCalledOnce();
  });
});

describe('Ansicht3D', () => {
  it('Einpassen mit Knopf, F und Pos1 – nicht im Feld und nicht hinter einem Dialog', () => {
    const onEinpassen = vi.fn();
    const host = render(
      createElement(Ansicht3D, { flaeche: null, name: '3D-Ansicht', onEinpassen, legende: createElement(Legende, { eintraege: [{ farbe: 'red', text: 'Abzug' }] }) }, createElement('input')),
    );
    act(() => knopf(host, 'Einpassen').click());
    taste('f');
    taste('Home');
    expect(onEinpassen).toHaveBeenCalledTimes(3);
    taste('f', {}, host.querySelector('input')!);
    taste('f', { ctrlKey: true });
    const d = document.createElement('div');
    d.className = 'modal-backdrop';
    document.body.append(d);
    taste('f');
    expect(onEinpassen).toHaveBeenCalledTimes(3);
    expect(host.querySelector('.ansicht3d-legende .legende')!.textContent).toBe('Abzug');
  });

  it('leer: nur der Leerzustand, keine Bedienleiste; Fehler als Meldung', () => {
    const o = { flaeche: null, name: '3D', onEinpassen: vi.fn(), legende: 'x' };
    const host = render(createElement(Ansicht3D, { ...o, leer: createElement(Leerzustand, { titel: 'Leer', aufFlaeche: true }) }));
    expect(host.querySelector('.canvas-controls')).toBeNull();
    taste('f');
    expect(o.onEinpassen).not.toHaveBeenCalled();
    act(() => root!.render(createElement(Ansicht3D, { ...o, fehler: 'Kein WebGL' })));
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('Kein WebGL');
  });

  it('Legende als Tafel klappt ein, die Kurzfassung bleibt', () => {
    const host = render(createElement(Legende, { titel: 'Rauminhalt', einklappbar: true, kurz: '120 m³', eintraege: [{ farbe: 'red', text: 'Abzug' }] }));
    act(() => knopf(host, 'Legende einklappen').click());
    expect(host.textContent).toBe('Rauminhalt120 m³');
    expect(knopf(host, 'Legende aufklappen').getAttribute('aria-expanded')).toBe('false');
  });
});

describe('Druckansicht', () => {
  it('liegt direkt unter .app, Esc schließt, hochkant als Klasse', () => {
    const onClose = vi.fn();
    const host = render(createElement('main', null, createElement(Druckansicht, { titel: 'Kosten', onClose, hoch: true, children: createElement(Unterschriften, {}) })));
    const ebene = document.querySelector('.report-backdrop')!;
    expect(ebene.parentElement).toBe(host);
    expect(ebene.classList.contains('druck-hoch')).toBe(true);
    expect(ebene.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe('Kosten');
    expect(ebene.querySelector('.unterschriften')!.textContent).toBe('Ort, DatumUnterschrift');
    taste('Escape');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('Strg+P druckt die Ansicht, auch wenn die App eigene Kürzel hat', () => {
    const onDrucken = vi.fn();
    const appDruck = vi.fn();
    const App = () => {
      useDateiKuerzel({ drucken: appDruck });
      return createElement(Druckansicht, { titel: 'Kosten', onClose: () => {}, onDrucken, children: 'Inhalt' });
    };
    render(createElement(App));
    expect(taste('p', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(onDrucken).toHaveBeenCalledOnce();
    expect(appDruck).not.toHaveBeenCalled();
  });

  it('gesperrt: Knopf aus mit Grund, Strg+P druckt nicht', () => {
    const onDrucken = vi.fn();
    render(createElement(Druckansicht, { titel: 'Kosten', onClose: () => {}, onDrucken, gesperrt: 'Plan wird geladen', children: 'Inhalt' }));
    const b = knopf(document.body, 'Drucken / PDF');
    expect([b.disabled, b.title]).toEqual([true, 'Plan wird geladen']);
    taste('p', { ctrlKey: true });
    expect(onDrucken).not.toHaveBeenCalled();
  });
});
