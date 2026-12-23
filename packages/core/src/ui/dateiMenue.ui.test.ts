// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const umgebung = vi.hoisted(() => ({ tauri: true }));
vi.mock('../platform/files', async (original) => ({ ...(await original<object>()), isTauri: () => umgebung.tauri }));

import { dateiMenue, dateiTeil, speichernTeil, statusTeil, verlaufTeil } from './dateiMenue';
import { useDateiKuerzel, type DateiKuerzel } from './useDateiKuerzel';
import { fensterTitel, useProjektApp, type ProjektAppOptionen } from './useProjektApp';
import { entwurfSetzen } from './entwurf';
import { Werkzeugleiste } from './Werkzeugleiste';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
function render(el: React.ReactElement): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(el);
  });
  return host;
}
beforeEach(() => {
  umgebung.tauri = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const taste = (key: string, o: KeyboardEventInit = {}, ziel: EventTarget = document.body) => {
  const e = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...o });
  act(() => void ziel.dispatchEvent(e));
  return e;
};
const nichts = () => {};

describe('dateiMenue', () => {
  const texte = (p: ReturnType<typeof dateiMenue>) => p.map((x) => (x.trenner ? '|' : x.text));

  it('feste Reihenfolge mit Gruppen, eigene Punkte in der Mitte', () => {
    const p = dateiMenue({
      drucken: { aktion: nichts },
      exportieren: { text: 'Exportieren', unter: [] },
      eigene: [{ text: 'IFC importieren …' }],
      zusatz: [{ text: 'Zuletzt geöffnet', unter: [] }],
      speichernUnter: { aktion: nichts },
      oeffnen: { aktion: nichts },
      neu: { aktion: nichts },
    });
    expect(texte(p)).toEqual(['Neu', 'Öffnen …', 'Speichern unter …', 'Zuletzt geöffnet', '|', 'IFC importieren …', '|', 'Exportieren', 'Drucken …', '|', 'Einstellungen …']);
    expect(p.flatMap((x) => (!x.trenner && x.tasten ? [x.tasten] : []))).toEqual(['Strg+N', 'Strg+O', 'Strg+Umschalt+S', 'Strg+P', 'Strg+,']);
  });

  it('weggelassene Befehle hinterlassen keine Trenner; im Browser ohne „Speichern unter …“', () => {
    umgebung.tauri = false;
    expect(texte(dateiMenue({ oeffnen: { aktion: nichts }, speichernUnter: { aktion: nichts } }))).toEqual(['Öffnen …', '|', 'Einstellungen …']);
  });

  it('gesperrte Befehle nennen den Grund, während eines Vorgangs alle', () => {
    const drucken = (o: object) => dateiMenue({ drucken: { aktion: nichts, gesperrt: 'Erst Projekt öffnen' }, ...o })[0];
    expect(drucken({})).toMatchObject({ deaktiviert: true, hinweis: 'Erst Projekt öffnen' });
    expect(drucken({ beschaeftigt: true })).toMatchObject({ deaktiviert: true, hinweis: 'Vorgang läuft' });
  });
});

describe('Teile der Kopfleiste', () => {
  const leiste = (...teile: Parameters<typeof Werkzeugleiste>[0]['teile']) => render(createElement(Werkzeugleiste, { teile }));

  it('Speichern: ungespeichert steht in Klasse, Name und Tooltip; gesperrt nennt den Grund', () => {
    const aktion = vi.fn();
    const host = leiste(speichernTeil({ geaendert: true, aktion }));
    const knopf = host.querySelector('button')!;
    expect(knopf.className).toBe('ungespeichert');
    expect(knopf.getAttribute('aria-label')).toBe('Speichern – ungespeicherte Änderungen');
    expect(knopf.title).toBe('Projekt speichern (Strg+S) – ungespeicherte Änderungen');
    act(() => knopf.click());
    expect(aktion).toHaveBeenCalledOnce();
    act(() => root!.render(createElement(Werkzeugleiste, { teile: [speichernTeil({ geaendert: false, aktion, gesperrt: 'Erst Projekt öffnen' })] })));
    expect(knopf.disabled).toBe(true);
    expect(knopf.title).toBe('Erst Projekt öffnen');
  });

  it('Speichern im Browser heißt „herunterladen“', () => {
    umgebung.tauri = false;
    expect(leiste(speichernTeil({ geaendert: false, aktion: nichts })).querySelector('button')!.title).toBe('Projekt als Datei herunterladen (Strg+S)');
  });

  it('Verlauf: Symbolknöpfe mit Namen des Schritts, gesperrt ohne Schritt', () => {
    const [zurueck, vor] = leiste(verlaufTeil({ zurueck: nichts, vor: nichts, kannZurueck: true, kannVor: false, zurueckName: 'Raum gelöscht' })).querySelectorAll<HTMLButtonElement>('button');
    expect(zurueck.title).toBe('Rückgängig: Raum gelöscht (Strg+Z)');
    expect(vor.disabled).toBe(true);
    expect(vor.getAttribute('aria-label')).toBe('Wiederholen');
  });

  it('Datei und Status', () => {
    const host = leiste(dateiTeil({}), ...statusTeil('IFC wird gelesen …'), ...statusTeil(null));
    expect(host.querySelector('[aria-haspopup="menu"]')!.textContent).toContain('Datei');
    expect(host.querySelector('[role="status"]')!.textContent).toBe('IFC wird gelesen …');
  });
});

describe('useDateiKuerzel', () => {
  const einrichten = (k: DateiKuerzel) => {
    const App = () => {
      useDateiKuerzel(k);
      return createElement('input');
    };
    return render(createElement(App)).querySelector('input')!;
  };
  const alle = () => ({ neu: vi.fn(), oeffnen: vi.fn(), speichern: vi.fn(), speichernUnter: vi.fn(), drucken: vi.fn(), rueckgaengig: vi.fn(), wiederholen: vi.fn() });

  it('jede Taste löst genau ihren Befehl aus und nicht den des Browsers', () => {
    const k = alle();
    einrichten(k);
    const faelle: [string, KeyboardEventInit, keyof typeof k][] = [
      ['n', {}, 'neu'],
      ['o', {}, 'oeffnen'],
      ['s', {}, 'speichern'],
      ['S', { shiftKey: true }, 'speichernUnter'],
      ['p', {}, 'drucken'],
      ['z', {}, 'rueckgaengig'],
      ['Z', { shiftKey: true }, 'wiederholen'],
      ['y', {}, 'wiederholen'],
    ];
    for (const [key, o, befehl] of faelle) {
      vi.clearAllMocks();
      expect(taste(key, o).defaultPrevented, key).toBe(true);
      for (const [name, fn] of Object.entries(k)) expect(fn, `${key} → ${name}`).toHaveBeenCalledTimes(name === befehl ? 1 : 0);
    }
  });

  it('hinter Dialogen, Druckansicht und Projektwahl ruht alles – auch der Browserbefehl', () => {
    const k = alle();
    einrichten(k);
    for (const klasse of ['modal-backdrop', 'report-backdrop', 'pw-ebene']) {
      const d = document.createElement('div');
      d.className = klasse;
      document.body.append(d);
      expect(taste('s').defaultPrevented).toBe(true);
      taste('o');
      taste('z');
      d.remove();
    }
    for (const fn of Object.values(k)) expect(fn).not.toHaveBeenCalled();
  });

  it('Strg+S, O, N, P kommen auch ohne Aktion und inaktiv nie zum Browser; ein zweiter Aufruf des Hooks darf sie ausführen', () => {
    const drucken = vi.fn();
    const App = () => {
      useDateiKuerzel({ aktiv: false });
      useDateiKuerzel({ drucken });
      useDateiKuerzel({ drucken });
      return null;
    };
    render(createElement(App));
    for (const t of ['s', 'o', 'n', 'p']) expect(taste(t).defaultPrevented, t).toBe(true);
    expect(drucken).toHaveBeenCalledOnce();
    // andere Tasten bleiben beim Browser bzw. bei der App
    expect(taste('f').defaultPrevented).toBe(false);
  });

  it('Strg+S übernimmt vorher die laufende Eingabe', () => {
    const ablauf: string[] = [];
    const feld = einrichten({ speichern: () => ablauf.push('gespeichert') });
    feld.addEventListener('blur', () => ablauf.push('übernommen'));
    feld.focus();
    taste('s', {}, feld);
    expect(ablauf).toEqual(['übernommen', 'gespeichert']);
  });

  it('Strg+Z im Eingabefeld gehört dem Feld – außer mit verlaufImFeld', () => {
    const k = alle();
    const feld = einrichten(k);
    expect(taste('z', {}, feld).defaultPrevented).toBe(false);
    expect(k.rueckgaengig).not.toHaveBeenCalled();
    act(() => root?.unmount());
    const feld2 = einrichten({ ...k, verlaufImFeld: true });
    taste('z', {}, feld2);
    expect(k.rueckgaengig).toHaveBeenCalledOnce();
  });

  it('verlaufImFeld „ohneVerlassen“: das Feld wird dabei nicht verlassen', () => {
    const k = alle();
    const feld = einrichten({ ...k, verlaufImFeld: 'ohneVerlassen' });
    const verlassen = vi.fn();
    feld.addEventListener('blur', verlassen);
    feld.focus();
    expect(taste('z', {}, feld).defaultPrevented).toBe(true);
    expect(k.rueckgaengig).toHaveBeenCalledOnce();
    expect(verlassen).not.toHaveBeenCalled();
  });

  it('gedrückt gehalten nur einmal; Strg+Umschalt+S ohne eigenen Befehl speichert; AltGr und inaktiv nie', () => {
    const speichern = vi.fn();
    einrichten({ speichern });
    taste('s', { repeat: true });
    taste('s', { altKey: true });
    expect(speichern).not.toHaveBeenCalled();
    taste('S', { shiftKey: true });
    expect(speichern).toHaveBeenCalledOnce();
    act(() => root?.unmount());
    einrichten({ speichern, aktiv: false });
    expect(taste('s').defaultPrevented).toBe(true);
    expect(speichern).toHaveBeenCalledOnce();
  });
});

describe('useProjektApp', () => {
  it('Titel mit Punkt nur bei Änderungen', () => {
    expect(fensterTitel('NUMIO', 'Musterhaus', true)).toBe('• Musterhaus – NUMIO');
    expect(fensterTitel('NUMIO', ' ')).toBe('NUMIO');
  });

  it('eine begonnene Eingabe zählt als Änderung; der Schließschutz fragt den aktuellen Stand und meldet sich ab', () => {
    let abfrage: () => boolean = () => false;
    const ab = vi.fn();
    const schutz = vi.fn((f: () => boolean) => {
      abfrage = f;
      return ab;
    });
    const App = (o: Partial<ProjektAppOptionen>) => createElement('i', null, String(useProjektApp({ app: 'NUMIO', name: 'Musterhaus', geaendert: false, schutz, ...o })));
    const host = render(createElement(App));
    expect([document.title, abfrage(), host.textContent]).toEqual(['Musterhaus – NUMIO', false, 'false']);
    act(() => entwurfSetzen('feld', true));
    expect([document.title, abfrage(), host.textContent]).toEqual(['• Musterhaus – NUMIO', true, 'true']);
    act(() => entwurfSetzen('feld', false));
    act(() => root!.render(createElement(App, { geaendert: true })));
    expect(abfrage()).toBe(true);
    expect(schutz).toHaveBeenCalledOnce();
    act(() => root?.unmount());
    root = null;
    expect(ab).toHaveBeenCalledOnce();
  });

  it('ohne eigene Angabe gilt der gemeinsame Schließschutz; false schaltet ihn ab', () => {
    const verlassen = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const App = (o: Partial<ProjektAppOptionen>) => createElement('i', null, String(useProjektApp({ app: 'NUMIO', geaendert: true, ...o })));
    render(createElement(App));
    expect(verlassen()).toBe(true);
    act(() => root!.render(createElement(App, { geaendert: false })));
    expect(verlassen()).toBe(false);
    act(() => root!.render(createElement(App, { schutz: false })));
    expect(verlassen()).toBe(false);
  });
});
