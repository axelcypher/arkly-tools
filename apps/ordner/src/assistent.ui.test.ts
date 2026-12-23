// @vitest-environment happy-dom
import type { ReactElement } from 'react';
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8 } from 'fflate';
import { testMsg } from '@core/__fixtures__/msg';
import { readProjectFile } from '@core/archive';
import { VORGABE_ALLGEMEIN } from '@core/platform/konfig';
import { getEntries as logEintraege } from '@core/platform/log';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { App } from './App';
import { AssistentView } from './components/AssistentView';
import { SchemaFeld } from './components/SchemaFeld';
import { SpeicherDateisystem } from './dateisystem';
import { PLATZHALTER_PROJEKT } from './nummer';
import { ausfuehren, planen } from './plan';
import { leereStammdaten } from './stammdaten';
import { NICHT_GESPEICHERT, useOrdner } from './store';
import { ordnerAlsText, STANDARD, strukturAlsJson } from './struktur';

/**
 * Assistent (Runde 1 des Gesamt-Reviews): Ansichtswechsel, Fokusführung, Schrittleiste, Anlegen in der Navigation,
 * nicht lesbare Projektdatei, Gleichzeitigkeit. Für den Desktop ersetzt ein Dateisystem im Speicher das von Tauri.
 */

const mock = vi.hoisted(() => ({ desktop: false, fs: null as unknown as SpeicherDateisystem }));
vi.mock('./dateisystem', async (original) => {
  const echt = await original<typeof import('./dateisystem')>();
  // jede Methode geht an das Dateisystem des jeweiligen Tests
  const tauriDateisystem = new Proxy({} as typeof echt.tauriDateisystem, { get: (_, k) => (mock.fs as unknown as Record<string | symbol, (...a: unknown[]) => unknown>)[k].bind(mock.fs) });
  return { ...echt, hatDateisystem: () => mock.desktop, tauriDateisystem };
});

/** Antwort des Dialogs „Datei öffnen“ */
const dateiMock = vi.hoisted(() => ({ text: null as { name: string; text: string } | null }));
vi.mock('@core/platform/files', async (original) => ({ ...(await original<typeof import('@core/platform/files')>()), openTextFile: async () => dateiMock.text }));

/** Sicherungen der Struktur scheitern lassen (sonst unverändert) */
const konfigMock = vi.hoisted(() => ({ sicherungScheitert: false, schreibenScheitert: false, allgemeinScheitert: false, anheftenScheitert: false }));
vi.mock('@core/platform/konfig', async (original) => {
  const echt = await original<typeof import('@core/platform/konfig')>();
  return {
    ...echt,
    konfigAendern: async (...a: Parameters<typeof echt.konfigAendern>) => {
      if (a[0] === 'projektordner-sicherungen' && konfigMock.sicherungScheitert) throw new Error('Laufwerk nicht erreichbar');
      return echt.konfigAendern(...a);
    },
    konfigSchreibenWennUnveraendert: async (...a: Parameters<typeof echt.konfigSchreibenWennUnveraendert>) => {
      if (konfigMock.schreibenScheitert) throw new Error('Netzlaufwerk getrennt');
      return echt.konfigSchreibenWennUnveraendert(...a);
    },
    anheftenUmschalten: async (...a: Parameters<typeof echt.anheftenUmschalten>) => {
      if (konfigMock.anheftenScheitert) throw new Error('Datei gesperrt');
      return echt.anheftenUmschalten(...a);
    },
    allgemeinAendern: async (...a: Parameters<typeof echt.allgemeinAendern>) => {
      if (konfigMock.allgemeinScheitert) throw new Error('Allgemein nicht schreibbar');
      return echt.allgemeinAendern(...a);
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
function render(element: ReactElement = createElement(App)): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(element);
  });
  return host;
}
beforeEach(() => {
  localStorage.clear();
  mock.desktop = false;
  mock.fs = new SpeicherDateisystem();
  useOrdner.setState({
    stamm: leereStammdaten(),
    struktur: STANDARD,
    stammordner: '',
    vorlagenordner: '',
    vorlagen: [],
    vorlagenName: '',
    allgemein: VORGABE_ALLGEMEIN,
    konfigLaden: async () => {},
    konfigStandEigen: null,
    konflikt: null,
    rueckgaengig: null,
  });
});
afterEach(async () => {
  await act(() => useOrdner.getState().speichernJetzt());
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
const knopf = (host: Element, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text)) as HTMLButtonElement;

/** Ansicht aus dem Menü „Einrichtung“ öffnen (Struktur, Vorlagen, Katasterpläne, Einstellungen) */
const einrichtung = (host: Element, ansicht: string) => {
  act(() => knopf(host, 'Einrichtung').click());
  const punkt = [...document.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')].find((b) => b.textContent?.trim().startsWith(ansicht));
  if (!punkt) throw new Error(`Menüpunkt „${ansicht}“ fehlt`);
  act(() => punkt.click());
};
const feld = (host: Element, label: string) =>
  [...host.querySelectorAll('label.field')].find((l) => l.querySelector('.field-label')?.textContent?.replace(/\s*\*$/, '') === label)!.querySelector('input') as HTMLInputElement;
const warten = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
/** Nummer des Schritts bzw. „✓“ für das gezeichnete Häkchen (Symbol statt Schriftzeichen) */
const schrittNr = (host: Element) => [...host.querySelectorAll('.po-schritte .po-schritt-nr')].map((s) => (s.querySelector('svg.symbol') ? '✓' : s.textContent));
const assistent = (host: Element) => host.querySelector('[data-ansicht="neu"]') as HTMLElement;
const abgleich = (host: Element) => host.querySelector('[data-ansicht="abgleich"]') as HTMLElement;

/** Desktop mit Stammordner und gemeinsamer Projektübersicht auf der Startseite */
async function desktopMitProjekt() {
  mock.desktop = true;
  await ausfuehren(mock.fs, 'P:/Projekte', planen({ ...leereStammdaten(), nummer: '2025-007', kurzname: 'Kita', leistungsphasen: [1, 2] }, STANDARD, [], [], new Date(2025, 4, 1)));
  await mock.fs.ordnerAnlegen('P:/Projekte', '2024-001 Altbau');
  useOrdner.setState({ stammordner: 'P:/Projekte', allgemein: { ...VORGABE_ALLGEMEIN, projekte: ['P:/Projekte'] } });
}
/** Projekt auf der Startseite öffnen (Karte anklicken) – es wird das aktive Projekt */
async function projektKarte(host: Element, text: string) {
  for (let i = 0; i < 10 && !karte(host, text); i++) await warten();
  await act(async () => karte(host, text)!.click());
  for (let i = 0; i < 5; i++) await warten();
}
const karte = (host: Element, text: string) => [...host.querySelectorAll<HTMLElement>('.pa-karte')].find((k) => k.textContent?.includes(text));
/** aktives Projekt öffnen und in den Abgleich wechseln */
async function zumAbgleich(host: Element, text = 'Kita') {
  await projektKarte(host, text);
  act(() => knopf(host, 'Abgleich').click());
  await warten();
}

describe('Assistent: Ansichtswechsel', () => {
  it('neues Projekt: nach „Struktur“ und zurück stehen Schritt und Eingaben noch da (Pflicht 1)', async () => {
    const host = render();
    act(() => knopf(host, 'Neues Projekt').click());
    eingabe(feld(host, 'Projektnummer'), '2026-014');
    eingabe(feld(host, 'Kurzname'), 'EFH Musterweg');
    act(() => knopf(host, 'Weiter:').click());
    act(() => knopf(host, 'Weiter:').click());
    expect(host.querySelector('.po-assistent h2')?.textContent).toBe('Bauherr');
    einrichtung(host, 'Struktur');
    // ausgeblendet, nicht abgebaut
    expect(assistent(host).hidden).toBe(true);
    act(() => knopf(host, 'Neues Projekt').click());
    expect(assistent(host).hidden).toBe(false);
    expect(host.querySelector('.po-assistent h2')?.textContent).toBe('Bauherr');
    expect(host.querySelector('.po-kontext')?.textContent).toContain('2026-014 EFH Musterweg');
  });

  it('Abgleich: Eingaben bleiben beim Wechsel zu „Vorlagen“ erhalten, nichts wird doppelt gelesen oder fokussiert', async () => {
    await desktopMitProjekt();
    const liste = vi.spyOn(mock.fs, 'liste');
    const host = render();
    await zumAbgleich(host);
    const kontext = () => abgleich(host).querySelector('.po-kontext')?.textContent;
    expect(kontext()).toContain('Abgleich: 2025-007 Kita');
    // Reiter statt Schrittfolge; der erste ist die Übersicht
    expect([...abgleich(host).querySelectorAll('.po-reiter button')].map((b) => b.textContent)).toEqual(['Übersicht', 'Stammdaten', 'Grundstück', 'Bauherr', 'Umfang', 'Beteiligte', 'Vorlagen']);
    act(() => knopf(abgleich(host), 'Stammdaten').click());
    eingabe(feld(abgleich(host), 'Bezeichnung des Vorhabens'), 'Neubau Kita am Park');
    const aufrufe = liste.mock.calls.length;

    einrichtung(host, 'Vorlagen');
    await warten();
    // ausgeblendet: der Fokus geht nicht in den versteckten Abgleich
    expect(abgleich(host).hidden).toBe(true);
    expect(abgleich(host).contains(document.activeElement)).toBe(false);
    act(() => knopf(host, 'Abgleich').click());
    await warten();
    expect(feld(abgleich(host), 'Bezeichnung des Vorhabens').value).toBe('Neubau Kita am Park');
    expect(kontext()).toContain('Abgleich: 2025-007 Kita');
    // weder der Stammordner noch der Projektordner wurden beim Wechsel neu gelesen
    expect(liste.mock.calls.slice(aufrufe).filter(([p]) => String(p).startsWith('P:/Projekte'))).toEqual([]);
  });
});

describe('Aktives Projekt und Abgleich', () => {
  it('Öffnen liest den Projektordner genau einmal (der Projektbrowser nicht gleich noch einmal); Projektname im Kopf', async () => {
    await desktopMitProjekt();
    const liste = vi.spyOn(mock.fs, 'liste');
    // vollständiges Einlesen des Projektordners (die Übersicht sieht nur flach hinein)
    const eingelesen = () => liste.mock.calls.filter(([p, tiefe]) => p === 'P:/Projekte/2025-007 Kita' && tiefe > 4).length;
    const host = render();
    await projektKarte(host, 'Kita');
    expect(eingelesen()).toBe(1);
    expect(host.querySelector('.titlebar-project')?.textContent).toBe('2025-007 Kita');
    expect(knopf(host, 'Projektbrowser').getAttribute('aria-pressed')).toBe('true');
    // erst ein späterer Wechsel in den Browser liest frisch ein
    act(() => knopf(host, 'Abgleich').click());
    act(() => knopf(host, 'Projektbrowser').click());
    await warten();
    expect(eingelesen()).toBe(2);
  });

  it('zwei Projekte schnell nacheinander: es gilt das zuletzt gewählte, nicht das zuletzt fertig gelesene', async () => {
    await desktopMitProjekt();
    const host = render();
    for (let i = 0; i < 10 && !karte(host, '2024-001'); i++) await warten();
    const echt = mock.fs.liste.bind(mock.fs);
    let freigeben!: () => void;
    mock.fs.liste = async (wurzel, tiefe) => {
      if (wurzel === 'P:/Projekte/2025-007 Kita') await new Promise<void>((r) => (freigeben = r));
      return echt(wurzel, tiefe);
    };
    await act(async () => karte(host, 'Kita')!.click());
    await act(async () => karte(host, '2024-001')!.click());
    for (let i = 0; i < 5; i++) await warten();
    expect(host.querySelector('.titlebar-project')?.textContent).toBe('2024-001 Altbau');
    freigeben();
    for (let i = 0; i < 5; i++) await warten();
    expect(host.querySelector('.titlebar-project')?.textContent).toBe('2024-001 Altbau');
  });

  it('Abgleich: Registerleiste mit ←/→, Pos1/Ende; Eingaben bleiben, wenn ATLAS den Projektordner neu einliest', async () => {
    await desktopMitProjekt();
    const host = render();
    await zumAbgleich(host);
    const reiter = () => [...abgleich(host).querySelectorAll<HTMLButtonElement>('[role="tablist"] [role="tab"]')];
    expect(reiter().map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);
    expect(abgleich(host).querySelector('[role="tabpanel"]')!.getAttribute('aria-labelledby')).toBe(reiter()[0].id);
    act(() => reiter()[0].focus());
    act(() => void reiter()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(reiter()[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(reiter()[1]);
    act(() => void reiter()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    expect(document.activeElement?.textContent).toBe('Vorlagen');
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
    expect(document.activeElement?.textContent).toBe('Übersicht');
    act(() => knopf(abgleich(host), 'Stammdaten').click());
    eingabe(feld(abgleich(host), 'Bezeichnung des Vorhabens'), 'Neubau Kita am Park');
    // inzwischen legt jemand einen Ordner an; der Wechsel in den Browser liest neu ein
    await mock.fs.ordnerAnlegen('P:/Projekte/2025-007 Kita', '99 Neu von Hand');
    act(() => knopf(host, 'Projektbrowser').click());
    for (let i = 0; i < 5; i++) await warten();
    expect(host.querySelector('.po-browser-tabelle')?.textContent).toContain('99 Neu von Hand');
    act(() => knopf(host, 'Abgleich').click());
    expect(feld(abgleich(host), 'Bezeichnung des Vorhabens').value).toBe('Neubau Kita am Park');
  });
});

describe('Assistent: Fokus, Schrittleiste, Meldungen', () => {
  it('Fokus nach jedem Schrittwechsel; „Weiter“ trotz Fehler führt zum ersten offenen Feld; Strg+Enter am Fokus (Pflicht 4, 8)', async () => {
    const host = render();
    act(() => knopf(host, 'Neues Projekt').click());
    expect(document.activeElement).toBe(feld(host, 'Projektnummer'));
    act(() => knopf(host, 'Weiter:').click());
    // eine Fehlerfarbe, kurze Namen, ein Klick führt zum Feld
    expect(host.querySelector('.po-weiter-grund')?.textContent).toBe('Noch offen: Projektnummer, Kurzname');
    expect(document.activeElement).toBe(feld(host, 'Projektnummer'));
    eingabe(feld(host, 'Projektnummer'), '2026-014');
    act(() => knopf(host, 'Weiter:').click());
    expect(document.activeElement).toBe(feld(host, 'Kurzname'));
    act(() => knopf(host.querySelector('.po-weiter-grund')!, 'Kurzname').click());
    expect(document.activeElement).toBe(feld(host, 'Kurzname'));
    eingabe(feld(host, 'Kurzname'), 'EFH');
    // der Bereich für „Noch offen“ bleibt im DOM (leer), damit Hilfsmittel die Meldung ansagen
    expect(host.querySelector('.po-weiter-grund[role="status"]')?.textContent).toBe('');
    act(() => knopf(host, 'Weiter:').click());
    expect(document.activeElement).toBe(host.querySelector('.po-assistent .po-schritt-titel'));
    expect(document.activeElement?.textContent).toBe('Grundstück');
    // Strg+Enter steht auch für Hilfsmittel am Knopf
    expect(knopf(host, 'Weiter:').getAttribute('aria-keyshortcuts')).toBe('Control+Enter');
    // Strg+Enter dort, wo der Fokus nach dem Wechsel steht (Überschrift im Kartenkopf) – zweimal hintereinander
    const strgEnter = async () => {
      act(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })));
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    };
    await strgEnter();
    expect(document.activeElement?.textContent).toBe('Bauherr');
    await strgEnter();
    expect(document.activeElement?.textContent).toBe('Umfang');
  });

  it('Schrittleiste: erledigt nur, was besucht und vollständig ist – mit Häkchen; gesperrte Schritte nennen den Grund (Pflicht 9)', () => {
    const host = render();
    act(() => knopf(host, 'Neues Projekt').click());
    const li = (label: string) => [...host.querySelectorAll('.po-schritte li')].find((l) => l.textContent?.endsWith(label)) as HTMLElement;
    expect(li('Grundstück').title).toBe('Erst Projektnummer und Kurzname eintragen');
    expect(li('Grundstück').querySelector('button')!.disabled).toBe(true);
    eingabe(feld(host, 'Projektnummer'), '2026-014');
    eingabe(feld(host, 'Kurzname'), 'EFH');
    // direkt zum letzten Schritt: die übersprungenen Schritte gelten nicht als erledigt
    act(() => knopf(host, '7Anlegen').click());
    expect(schrittNr(host)).toEqual(['✓', '2', '3', '4', '5', '6', '7']);
    expect(li('Stammdaten').querySelector('button')!.getAttribute('aria-label')).toBe('Stammdaten (erledigt)');
    expect(li('Grundstück').title).toBe('');
  });

  it('Vorlagen: Gruppe mit Legende, keine Liste der Zuordnungen; ohne Vorlagenordner kein Pfad in Code-Schrift (Pflicht 13)', () => {
    useOrdner.setState({ stamm: { ...leereStammdaten(), nummer: '2026-014', kurzname: 'EFH' } });
    const host = render();
    act(() => knopf(host, 'Weiter mit').click());
    act(() => knopf(host, '6Vorlagen').click());
    expect(host.querySelector('fieldset.po-vorlagenwahl legend')?.textContent).toBe('Welche Vorlagen?');
    expect(host.querySelector('fieldset.po-vorlagenwahl .po-presetwahl')).not.toBeNull();
    expect(host.textContent).not.toContain('Zuordnung');
    expect(host.textContent).not.toContain('Vorlagen-Presets');
    const ort = host.querySelector('.po-ort')!;
    expect(ort.querySelector('code')).toBeNull();
    expect(ort.querySelector('span.muted')?.textContent).toContain('keiner – es entstehen nur Ordner');
  });
});

describe('Assistent: Anlegen', () => {
  it('Hauptknopf rechts in der Navigation mit Grund für die Sperre; Trockenlauf ohne „neu“-Rauschen, Abwählen benannt (Pflicht 2, 3, 11, 12)', async () => {
    mock.desktop = true;
    useOrdner.setState({ stamm: { ...leereStammdaten(), nummer: '2026-014', kurzname: 'EFH' } });
    let offen: string | null = null;
    const host = render(createElement(AssistentView, { auftrag: { von: null }, onOffen: (was: string | null) => (offen = was) }));
    act(() => knopf(host, '7Anlegen').click());
    const anlegen = knopf(host, 'Projektordner anlegen');
    expect(anlegen.closest('.po-navigation')).not.toBeNull();
    // ohne Stammordner gesperrt – der Grund steht daneben und im Tooltip
    expect(anlegen.disabled).toBe(true);
    expect(host.querySelector('.po-navigation .po-sperr-grund')?.textContent).toBe('Erst den Stammordner für Projekte wählen.');
    expect(anlegen.title).toBe('Erst den Stammordner für Projekte wählen.');
    // ein Hinweis, kein Fehler: grau
    expect(host.querySelector('.po-sperr-grund')!.classList.contains('fehler')).toBe(false);
    act(() => useOrdner.setState({ stammordner: 'P:/Projekte' }));
    expect(knopf(host, 'Projektordner anlegen').disabled).toBe(false);
    expect(host.querySelector('.po-sperr-grund')).toBeNull();
    // offene Fehler (hier: Nummer fehlt) stehen in Fehlerfarbe – wie „Noch offen“ der anderen Schritte
    act(() => useOrdner.setState({ stamm: { ...useOrdner.getState().stamm, nummer: '' } }));
    expect(host.querySelector('.po-sperr-grund')!.textContent).toMatch(/^Noch offen: /);
    expect(host.querySelector('.po-sperr-grund')!.classList.contains('fehler')).toBe(true);
    act(() => useOrdner.setState({ stamm: { ...useOrdner.getState().stamm, nummer: '2026-014' } }));
    expect(host.querySelector('.po-sperr-grund')).toBeNull();
    // neues Projekt: kein „alles abwählen“, keine Spalte voller „neu“; Kontrollkästchen mit dem Namen des Eintrags
    expect(knopf(host, 'Alle neuen Einträge abwählen')).toBeUndefined();
    expect([...host.querySelectorAll('.po-plan .po-status')].every((s) => s.textContent === '')).toBe(true);
    const grundlagen = host.querySelector<HTMLInputElement>('.po-plan input[aria-label="01 Grundlagen anlegen"]')!;
    act(() => grundlagen.click());
    expect(grundlagen.closest('tr')!.querySelector('.po-status')?.textContent).toBe('abgewählt');
    expect(knopf(host, 'Alle wieder wählen')).toBeTruthy();
    // für die Rückfrage vor einem Neubeginn: benannt wie der Schritt in der Oberfläche
    expect(offen).toBe('1 unter „Anlegen“ abgewählter Eintrag');
    act(() => knopf(host, 'Alle wieder wählen').click());
    expect(offen).toBeNull();
  });

  it('Gleichzeitigkeit: legt ein Kollege den Ordner inzwischen an, bricht „Anlegen“ ab – nichts landet in seinem Ordner', async () => {
    mock.desktop = true;
    useOrdner.setState({ stammordner: 'P:/Projekte', stamm: { ...leereStammdaten(), nummer: '2026-014', kurzname: 'EFH' } });
    await mock.fs.ordnerAnlegen('P:/Projekte', '2025-001 Anderes');
    const host = render(createElement(AssistentView, { auftrag: { von: null } }));
    await warten();
    act(() => knopf(host, '7Anlegen').click());
    // der Kollege ist schneller – mit anders benannter Projektdatei
    await mock.fs.ordnerAnlegen('P:/Projekte', '2026-014 EFH');
    mock.fs.setze('P:/Projekte/2026-014 EFH/Projekt Kollege.oap', strToU8('x'));
    const vorher = [...mock.fs.eintraege.keys()].sort();
    await act(async () => knopf(host, 'Projektordner anlegen').click());
    await warten();
    const fehler = host.querySelector('.meldung.fehler');
    expect(fehler?.textContent).toContain('Den Ordner „2026-014 EFH“ gibt es inzwischen im Stammordner');
    expect(fehler?.getAttribute('role')).toBe('alert');
    expect([...mock.fs.eintraege.keys()].sort()).toEqual(vorher);
    // gesperrt mit Grund, Weg zum Ergänzen
    expect(knopf(host, 'Projektordner anlegen').disabled).toBe(true);
    expect(host.querySelector('.po-sperr-grund')?.textContent).toContain('Den Projektordner gibt es schon');
    expect(knopf(host, 'Dieses Projekt abgleichen')).toBeTruthy();
  });

  it('Gegenprobe: ohne Kollegen wird angelegt; Abschlussseite ohne Navigation, Fokus auf der Überschrift (Pflicht 7)', async () => {
    mock.desktop = true;
    useOrdner.setState({ stammordner: 'P:/Projekte', stamm: { ...leereStammdaten(), nummer: '2026-014', kurzname: 'EFH' } });
    const host = render(createElement(AssistentView, { auftrag: { von: null } }));
    await warten();
    act(() => knopf(host, '7Anlegen').click());
    await act(async () => knopf(host, 'Projektordner anlegen').click());
    await warten();
    expect(mock.fs.eintraege.has('P:/Projekte/2026-014 EFH/03 Berechnungen/Flächen/2026-014 EFH.oap')).toBe(true);
    expect(host.querySelector('.po-assistent .karte-kopf h2')?.textContent).toBe('Projekt angelegt');
    expect(document.activeElement).toBe(host.querySelector('.po-assistent .po-schritt-titel'));
    expect(host.querySelector('.po-navigation')).toBeNull();
    expect(host.querySelector('.po-kontext')).toBeNull();
    expect([...host.querySelectorAll<HTMLButtonElement>('.po-schritte button')].every((b) => b.disabled)).toBe(true);
    expect(host.querySelector('.po-ergebnis strong')?.textContent).toMatch(/^\d+ Ordner und Dateien angelegt$/);
  });
});

describe('Hinweis bei nicht lesbarer Bürostruktur', () => {
  it('nennt die Standardstruktur von ATLAS, nach der neue Projekte entstehen; ohne Fehler kein Hinweis', () => {
    useOrdner.setState({ strukturFehler: 'Die Struktur lässt sich nicht lesen.' });
    const host = render();
    expect(host.querySelector('.po-konflikt[role="alert"]')!.textContent).toContain(
      'Die Bürostruktur ist nicht lesbar – bis zur Klärung gilt die Standardstruktur von ATLAS; neue Projekte entstehen nach ihr.',
    );
    // Gegenprobe
    act(() => useOrdner.setState({ strukturFehler: null }));
    expect(host.textContent).not.toContain('Bürostruktur ist nicht lesbar');
    // die Ansichten in der Werkzeugleiste sind Umschalter (ohne Menüknöpfe wie „Datei“): auf der Startseite ist keiner
    // gedrückt, danach genau einer
    const ansichten = () => [...host.querySelectorAll('.toolbar button:not([aria-haspopup])')].filter((b) => !b.closest('[data-eintrag="speichern"]'));
    expect(ansichten().every((b) => b.hasAttribute('aria-pressed'))).toBe(true);
    expect(ansichten().filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(0);
    act(() => knopf(host, 'Neues Projekt').click());
    expect(
      ansichten()
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.textContent?.trim()),
    ).toEqual(['Neues Projekt']);
  });
});

describe('Assistent: nicht lesbare Projektdatei beim Ergänzen', () => {
  it('sagt ehrlich, dass sie unverändert bleibt und die Stammdaten nicht gespeichert werden', async () => {
    mock.desktop = true;
    await mock.fs.ordnerAnlegen('P:/Projekte', '2019-003 Altbau/Pläne');
    mock.fs.setze('P:/Projekte/2019-003 Altbau/03 Berechnungen/Flächen/2019-003 Altbau.oap', strToU8('kaputt'));
    const basis = 'P:/Projekte/2019-003 Altbau';
    const ordner = { pfad: basis, name: '2019-003 Altbau', eintraege: await mock.fs.liste(basis, 12), lies: (p: string) => mock.fs.lies(basis, p) };
    const host = render(createElement(AssistentView, { abgleich: ordner }));
    await warten();
    expect(host.querySelector('.po-kontext')?.textContent).toContain('Projektdatei nicht lesbar – sie bleibt unverändert');
    expect(host.textContent).not.toContain('noch ohne Projektdatei');
    expect(host.textContent).not.toContain('In diesem Ordner liegt noch keine Projektdatei');
    act(() => knopf(host, 'Stammdaten').click());
    expect(host.querySelector('.warning')?.textContent).toContain('wird nicht gespeichert');
    act(() => knopf(host, 'Übersicht').click());
    expect(host.querySelector('.po-steckbrief summary')?.textContent).toBe('Zusammenfassung – wird nicht gespeichert (die Projektdatei ist nicht lesbar)');
    expect(host.textContent).toContain('Die Projektdatei ist nicht lesbar und bleibt unverändert – die Stammdaten werden nicht gespeichert.');
    expect(host.textContent).not.toContain('gezielt ergänzt');
    expect(host.querySelector('.po-warnungen')?.textContent).toContain('bleibt unverändert – Stammdaten und Presets werden darin nicht gespeichert');
  });

  it('Gegenprobe: lesbare Projektdatei – „vorhanden“, gezielt ergänzt', async () => {
    mock.desktop = true;
    await ausfuehren(mock.fs, 'P:/Projekte', planen({ ...leereStammdaten(), nummer: '2019-003', kurzname: 'Altbau' }, STANDARD, [], [], new Date(2019, 4, 1)));
    const basis = 'P:/Projekte/2019-003 Altbau';
    const ordner = { pfad: basis, name: '2019-003 Altbau', eintraege: await mock.fs.liste(basis, 12), lies: (p: string) => mock.fs.lies(basis, p) };
    const host = render(createElement(AssistentView, { abgleich: ordner }));
    await warten();
    expect(host.querySelector('.po-kontext')?.textContent).toContain('Projektdatei vorhanden');
    act(() => knopf(host, 'Stammdaten').click());
    eingabe(feld(host, 'Bezeichnung des Vorhabens'), 'Umbau');
    act(() => knopf(host, 'Übersicht').click());
    expect(host.textContent).toContain('Die Projektdatei wird gezielt ergänzt');
    expect(host.querySelector('.po-steckbrief summary')?.textContent).toBe('Zusammenfassung – so steht es in der Projektdatei');
  });
});

describe('Namensschema-Feld', () => {
  it('Enter übernimmt den Wert, der Fokus bleibt im Feld (Pflicht 5)', () => {
    const werte: string[] = [];
    const host = render(createElement(SchemaFeld, { value: '{PROJEKT_KUERZEL}', onChange: (v: string) => werte.push(v), platzhalter: PLATZHALTER_PROJEKT, label: 'Ordnername' }));
    const el = host.querySelector<HTMLInputElement>('input[aria-label="Ordnername"]')!;
    act(() => {
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '{PROJEKT_KUERZEL} x');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(werte).toEqual(['{PROJEKT_KUERZEL} x']);
    expect(document.activeElement).toBe(el);
  });
});

describe('Folgerunde: Neubeginn des Assistenten fragt bei offenen Eingaben', () => {
  it('„Projekte“ in der Titelleiste führt ohne Rückfrage zur Startseite; ein anderes Projekt fragt bei geänderten Angaben im Abgleich (Abbrechen behält sie)', async () => {
    await desktopMitProjekt();
    const host = render();
    await zumAbgleich(host);
    const projekte = () => host.querySelector<HTMLButtonElement>('.titlebar-projekte')!;
    act(() => knopf(abgleich(host), 'Stammdaten').click());
    eingabe(feld(abgleich(host), 'Bezeichnung des Vorhabens'), 'Neubau Kita am Park');
    // zur Startseite: das aktive Projekt bleibt, nichts geht verloren – keine Rückfrage
    act(() => projekte().click());
    await warten();
    expect(document.querySelector('.modal.rf')).toBeNull();
    expect(host.querySelector<HTMLElement>('[data-ansicht="start"]')!.hidden).toBe(false);
    // dasselbe Projekt wieder öffnen: ebenfalls ohne Rückfrage, die Eingabe steht noch da
    await projektKarte(host, 'Kita');
    expect(document.querySelector('.modal.rf')).toBeNull();
    act(() => knopf(host, 'Abgleich').click());
    expect(feld(abgleich(host), 'Bezeichnung des Vorhabens').value).toBe('Neubau Kita am Park');
    // ein anderes Projekt: erst die Rückfrage
    act(() => projekte().click());
    await warten();
    await act(async () => karte(host, '2024-001')!.click());
    await warten();
    const frage = () => document.querySelector('.modal.rf')!;
    expect(frage().querySelector('h3')?.textContent).toBe('Abgleich verwerfen?');
    expect(frage().textContent).toContain('die geänderten Angaben zu „2025-007 Kita“');
    // Gefahr-Knopf: rot, Erstfokus nicht auf ihm (Enter verwirft nichts)
    expect(knopf(frage(), 'Verwerfen').className).toContain('danger');
    expect(document.activeElement?.textContent).toBe('Abbrechen');
    act(() => knopf(frage(), 'Abbrechen').click());
    await warten();
    act(() => knopf(host, 'Abgleich').click());
    expect(feld(abgleich(host), 'Bezeichnung des Vorhabens').value).toBe('Neubau Kita am Park');
    act(() => projekte().click());
    await warten();
    await act(async () => karte(host, '2024-001')!.click());
    await warten();
    await act(async () => knopf(frage(), 'Verwerfen').click());
    for (let i = 0; i < 5; i++) await warten();
    act(() => knopf(host, 'Abgleich').click());
    expect(abgleich(host).querySelector('.po-kontext')?.textContent).toContain('Abgleich: 2024-001 Altbau');
  });

  it('neues Projekt: der Entwurf übersteht den Neubeginn (liegt im Store) – keine Rückfrage', () => {
    const host = render();
    act(() => knopf(host, 'Neues Projekt').click());
    eingabe(feld(host, 'Projektnummer'), '2026-014');
    act(() => host.querySelector<HTMLButtonElement>('.titlebar-projekte')!.click());
    expect(document.querySelector('.modal.rf')).toBeNull();
    expect(knopf(host, 'Weiter mit 2026-014')).toBeTruthy();
  });
});

describe('Folgerunde: Vorlagenordner einlesen', () => {
  it('„wird gelesen“ endet erst mit dem letzten Ladevorgang, nicht mit einem früheren', async () => {
    mock.desktop = true;
    await mock.fs.dateiAnlegen('V:/Vorlagen', 'Brief.txt', strToU8('x'));
    const tore: (() => void)[] = [];
    const echt = mock.fs.liste.bind(mock.fs);
    mock.fs.liste = async (wurzel, tiefe) => {
      await new Promise<void>((r) => tore.push(r));
      return echt(wurzel, tiefe);
    };
    useOrdner.setState({ vorlagenordner: 'V:/Vorlagen' });
    const erster = useOrdner.getState().ladeVorlagen();
    const zweiter = useOrdner.getState().ladeVorlagen();
    expect(useOrdner.getState().vorlagenLaden).toBe(true);
    tore[0]();
    await erster;
    expect(useOrdner.getState().vorlagenLaden).toBe(true);
    tore[1]();
    await zweiter;
    expect(useOrdner.getState().vorlagenLaden).toBe(false);
    expect(useOrdner.getState().vorlagen.map((v) => v.pfad)).toEqual(['Brief.txt']);
  });
});

describe('Rahmen-App Arkly: ungespeicherte Änderungen melden und auf Anfrage speichern', () => {
  let gesendet: Record<string, unknown>[] = [];
  const rahmen = { postMessage: (d: Record<string, unknown>) => gesendet.push(d) } as unknown as Window;
  const setUrl = (u: string) => (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(u);
  beforeEach(() => {
    gesendet = [];
    konfigMock.sicherungScheitert = false;
    konfigMock.schreibenScheitert = false;
    konfigMock.allgemeinScheitert = false;
    useOrdner.setState({ ordnerEntwurf: null, strukturFehler: null, strukturRoh: null, konfigFehler: null, strukturNichtGeschrieben: null });
    Object.defineProperty(window, 'parent', { value: rahmen, configurable: true });
    setUrl('http://localhost:3000/?rahmen=tab&app=ordner');
  });
  afterEach(() => {
    // offene Meldungen (gemeinsame Warteschlange) nicht in den nächsten Test tragen
    for (let i = 0; i < 5 && document.querySelector('.modal.rf'); i++) act(() => knopf(document.querySelector('.modal.rf')!, 'OK').click());
    Object.defineProperty(window, 'parent', { value: window, configurable: true });
    setUrl('http://localhost:3000/');
  });
  /** zuletzt an den Rahmen gemeldet: ungespeicherte Änderungen? */
  const dirty = () => gesendet.filter((d) => d.typ === 'arch-tools:status').at(-1)?.dirty;
  /** zuletzt an den Rahmen gemeldet: Satz, was ungespeichert ist (sonst der allgemeine des Rahmens) */
  const satz = () => gesendet.filter((d) => d.typ === 'arch-tools:status').at(-1)?.ungespeichert;
  let nr = 0;
  /** Speichern-Anfrage des Rahmens; liefert die Antwort „gespeichert“ (ok) */
  const speichernAnfragen = async () => {
    const anfrage = `a${++nr}`;
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { typ: 'arch-tools:speichern', anfrage }, origin: window.location.origin, source: rahmen })));
    for (let i = 0; i < 20 && !gesendet.some((d) => d.typ === 'arch-tools:gespeichert' && d.anfrage === anfrage); i++) await warten();
    return gesendet.find((d) => d.typ === 'arch-tools:gespeichert' && d.anfrage === anfrage)?.ok;
  };
  const stand = ordnerAlsText(STANDARD.ordner);
  const meldungText = () => document.querySelector('.modal.rf')?.textContent ?? '';

  it('Text der Ordnerliste: meldet „ungespeichert“; Speichern übernimmt ihn mit Sicherung – Gegenprobe ohne Entwurf', async () => {
    render();
    await warten();
    expect(dirty()).toBe(false);
    // ohne offene Änderungen: gespeichert, nichts geändert
    expect(await speichernAnfragen()).toBe(true);
    expect(useOrdner.getState().struktur).toBe(STANDARD);
    act(() => useOrdner.setState({ ordnerEntwurf: { text: `${stand}\n99_Neu aus dem Text`, basis: stand } }));
    expect(dirty()).toBe(true);
    expect(satz()).toBe('Die Ordnerstruktur hat ungespeicherte Änderungen.');
    expect(await speichernAnfragen()).toBe(true);
    expect(useOrdner.getState().ordnerEntwurf).toBeNull();
    expect(useOrdner.getState().struktur.ordner.map((o) => o.pfad)).toContain('99_Neu aus dem Text');
    // wie beim Knopf „Übernehmen“: vorher gesichert, „Rückgängig“ angeboten
    expect(localStorage.getItem('arch-tools:konfig:projektordner-sicherungen')).toContain('Ordnerliste übernommen.');
    expect(useOrdner.getState().rueckgaengig?.struktur).toBe(STANDARD);
    expect(dirty()).toBe(false);
    expect(document.querySelector('.modal.rf')).toBeNull();
  });

  it('Text der Ordnerliste von einem älteren Stand bzw. leer: nicht still übernommen – „nicht gespeichert“ mit Meldung', async () => {
    render();
    await warten();
    act(() => useOrdner.setState({ ordnerEntwurf: { text: `${stand}\n99_Neu`, basis: 'A\nB' } }));
    expect(dirty()).toBe(true);
    expect(await speichernAnfragen()).toBe(false);
    expect(useOrdner.getState().struktur).toBe(STANDARD);
    expect(useOrdner.getState().ordnerEntwurf?.text).toBe(`${stand}\n99_Neu`);
    expect(meldungText()).toContain('älteren Stand');
    act(() => knopf(document.querySelector('.modal.rf')!, 'OK').click());
    await warten();
    act(() => useOrdner.setState({ ordnerEntwurf: { text: '', basis: stand } }));
    expect(await speichernAnfragen()).toBe(false);
    expect(useOrdner.getState().struktur).toBe(STANDARD);
    expect(meldungText()).toContain('keinen Ordner');
  });

  const SICHERUNGEN_KEY = 'arch-tools:konfig:projektordner-sicherungen';
  const KONFIG_KEY = 'arch-tools:konfig:projektordner';

  it('Speichern auf Anfrage schreibt die übernommene Struktur sofort – nicht erst nach der Wartezeit', async () => {
    render();
    await warten();
    act(() => useOrdner.setState({ ordnerEntwurf: { text: `${stand}\n99_Sofort`, basis: stand } }));
    expect(localStorage.getItem(KONFIG_KEY) ?? '').not.toContain('99_Sofort');
    expect(await speichernAnfragen()).toBe(true);
    // ohne auf SPEICHERN_NACH_MS zu warten: schon geschrieben, der Stand nachgeführt
    expect(localStorage.getItem(KONFIG_KEY)).toContain('99_Sofort');
    expect(useOrdner.getState().konfigStandEigen).toContain('99_Sofort');
  });

  it('unlesbare Struktur: der Text der Ordnerliste wird nicht still übernommen (die Sperre bleibt)', async () => {
    render();
    await warten();
    act(() => useOrdner.setState({ strukturFehler: 'kaputt', strukturRoh: { x: 1 }, ordnerEntwurf: { text: `${stand}\n99_Neu`, basis: stand } }));
    expect(await speichernAnfragen()).toBe(false);
    expect(useOrdner.getState().struktur).toBe(STANDARD);
    expect(useOrdner.getState().strukturFehler).toBe('kaputt');
    expect(useOrdner.getState().ordnerEntwurf).not.toBeNull();
    expect(localStorage.getItem(SICHERUNGEN_KEY) ?? '').not.toContain('Ordnerliste übernommen.');
    expect(meldungText()).toContain('nicht lesbar und deshalb gesperrt');
  });

  it('Konflikt mit Text der Ordnerliste: nicht still übernommen, eine Meldung nennt beides', async () => {
    render();
    await warten();
    act(() => useOrdner.setState({ konflikt: { roh: { struktur: STANDARD } }, ordnerEntwurf: { text: `${stand}\n99_Neu`, basis: stand } }));
    expect(await speichernAnfragen()).toBe(false);
    expect(useOrdner.getState().struktur).toBe(STANDARD);
    expect(useOrdner.getState().konflikt).not.toBeNull();
    expect(useOrdner.getState().ordnerEntwurf).not.toBeNull();
    expect(localStorage.getItem(SICHERUNGEN_KEY) ?? '').not.toContain('Ordnerliste übernommen.');
    expect(meldungText()).toContain('samt dem Text der Ordnerliste');
    expect(meldungText().match(/Text der Ordnerliste/g)).toHaveLength(1);
  });

  it('Sicherung scheitert: nicht übernommen, Entwurf und Struktur bleiben, die Meldung nennt den Grund', async () => {
    konfigMock.sicherungScheitert = true;
    render();
    await warten();
    act(() => useOrdner.setState({ ordnerEntwurf: { text: `${stand}\n99_Neu`, basis: stand } }));
    expect(await speichernAnfragen()).toBe(false);
    expect(useOrdner.getState().struktur).toBe(STANDARD);
    expect(useOrdner.getState().ordnerEntwurf?.text).toBe(`${stand}\n99_Neu`);
    expect(meldungText()).toContain('Laufwerk nicht erreichbar');
    expect(dirty()).toBe(true);
    expect(satz()).toBe('Die Ordnerstruktur hat ungespeicherte Änderungen.');
  });

  it('Schreiben der Struktur gescheitert: meldet „ungespeichert“; „Speichern“ versucht es erneut – scheitert es wieder, „nicht gespeichert“', async () => {
    render();
    await warten();
    konfigMock.schreibenScheitert = true;
    act(() => useOrdner.getState().setStruktur({ ...STANDARD, name: 'Büro neu' }));
    await act(() => useOrdner.getState().speichernJetzt());
    expect(useOrdner.getState().strukturNichtGeschrieben).toBe('Netzlaufwerk getrennt');
    expect(dirty()).toBe(true);
    expect(satz()).toBe('Die Ordnerstruktur hat ungespeicherte Änderungen.');
    // Laufwerk weiter weg: erneuter Versuch scheitert
    expect(await speichernAnfragen()).toBe(false);
    expect(meldungText()).toContain('Netzlaufwerk getrennt');
    act(() => knopf(document.querySelector('.modal.rf')!, 'OK').click());
    await warten();
    // Laufwerk wieder da: „Speichern“ schreibt (ohne neue Änderung, also ohne laufende Wartezeit)
    konfigMock.schreibenScheitert = false;
    expect(await speichernAnfragen()).toBe(true);
    expect(localStorage.getItem('arch-tools:konfig:projektordner')).toContain('Büro neu');
    expect(useOrdner.getState().strukturNichtGeschrieben).toBeNull();
    expect(useOrdner.getState().konfigFehler).toBeNull();
    expect(dirty()).toBe(false);
    // Gegenprobe: ohne Ungespeichertes kein eigener Satz
    expect(satz()).toBeUndefined();
  });

  it('Knopf „Speichern“ in der Leiste: hervorgehoben bei Ungespeichertem, nie gesperrt; schreibt und meldet es', async () => {
    const host = render();
    await warten();
    const speichern = () => host.querySelector<HTMLButtonElement>('[data-eintrag="speichern"] button')!;
    expect(speichern().disabled).toBe(false);
    expect(speichern().className).not.toContain('ungespeichert');
    konfigMock.schreibenScheitert = true;
    act(() => useOrdner.getState().setStruktur({ ...STANDARD, name: 'Über den Knopf' }));
    await act(() => useOrdner.getState().speichernJetzt());
    expect(speichern().className).toContain('ungespeichert');
    expect(speichern().title).toContain('Ordnerstruktur speichern (Strg+S)');
    konfigMock.schreibenScheitert = false;
    act(() => speichern().click());
    await warten();
    expect(localStorage.getItem('arch-tools:konfig:projektordner')).toContain('Über den Knopf');
    expect(speichern().className).not.toContain('ungespeichert');
    expect(document.querySelector('.hinweise')?.textContent).toContain('Gespeichert');
  });

  it('gescheiterte allgemeine Einstellungen: Meldung wie bisher, aber nicht „ungespeichert“ und keine Struktur-Meldung', async () => {
    render();
    await warten();
    konfigMock.allgemeinScheitert = true;
    act(() => useOrdner.getState().setAllgemein({ buero: 'Anderes Büro' }));
    await warten();
    expect(useOrdner.getState().konfigFehler).toBe(`${NICHT_GESPEICHERT}: Allgemein nicht schreibbar`);
    expect(useOrdner.getState().strukturNichtGeschrieben).toBeNull();
    expect(dirty()).toBe(false);
    expect(await speichernAnfragen()).toBe(true);
    expect(meldungText()).toBe('');
  });

  it('Konflikt mit einem anderen Rechner: meldet „ungespeichert“, Speichern entscheidet ihn nicht still', async () => {
    render();
    await warten();
    act(() => useOrdner.setState({ konflikt: { roh: { struktur: STANDARD } } }));
    expect(dirty()).toBe(true);
    expect(satz()).toBe('Die Ordnerstruktur hat ungespeicherte Änderungen.');
    expect(await speichernAnfragen()).toBe(false);
    expect(useOrdner.getState().konflikt).not.toBeNull();
    expect(meldungText()).toContain('Meine Fassung trotzdem speichern');
    act(() => useOrdner.setState({ konflikt: null }));
    expect(dirty()).toBe(false);
  });

  it('Mails: Bereitgestelltes meldet „ungespeichert“; Speichern legt nichts still ab', async () => {
    await desktopMitProjekt();
    const host = render();
    await projektKarte(host, 'Kita');
    act(() => knopf(host, 'Mails').click());
    for (let i = 0; i < 8; i++) await warten();
    expect(dirty()).toBe(false);
    const daten = testMsg({ betreff: 'Fenster', vonName: 'Muster, Max', vonMail: 'max.muster@statik-muster.example', an: [], gesendet: new Date('2026-11-12T11:00:00Z') });
    const fallen = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(fallen, 'dataTransfer', { value: { dropEffect: 'copy', files: [new File([daten], 'Fenster.msg')] } });
    await act(async () => void host.querySelector('.po-ablage')!.dispatchEvent(fallen));
    for (let i = 0; i < 8; i++) await warten();
    expect(dirty()).toBe(true);
    expect(satz()).toBe('Die Mails haben ungespeicherte Änderungen.');
    expect(await speichernAnfragen()).toBe(false);
    expect(meldungText()).toContain('1 Mail zum Ablegen');
    expect([...mock.fs.eintraege.keys()].some((k) => k.endsWith('.msg'))).toBe(false);
  });

  it('Abgleich: geänderte Stammdaten melden „ungespeichert“, Speichern legt nichts an – der Entwurf eines neuen Projekts nicht', async () => {
    await desktopMitProjekt();
    const host = render();
    await warten();
    // neues Projekt: der Entwurf liegt im lokalen Speicher (übersteht auch ein Beenden) – keine Meldung
    act(() => knopf(host, 'Neues Projekt').click());
    eingabe(feld(host, 'Projektnummer'), '2026-014');
    expect(JSON.parse(localStorage.getItem('projektordner:zustand')!).stamm.nummer).toBe('2026-014');
    expect(dirty()).toBe(false);
    act(() => host.querySelector<HTMLButtonElement>('.titlebar-projekte')!.click());
    await warten();
    await zumAbgleich(host);
    expect(dirty()).toBe(false);
    const inhalt = () => JSON.stringify([...mock.fs.eintraege].map(([k, v]) => [k, v ? [...v] : null]));
    const vorher = inhalt();
    act(() => knopf(abgleich(host), 'Stammdaten').click());
    eingabe(feld(abgleich(host), 'Bezeichnung des Vorhabens'), 'Neubau Kita am Park');
    expect(dirty()).toBe(true);
    expect(satz()).toBe('Die Angaben im Abgleich haben ungespeicherte Änderungen.');
    // dazu noch die Ordnerstruktur: beide Gegenstände in einem Satz
    act(() => useOrdner.setState({ konflikt: { roh: { struktur: STANDARD } } }));
    expect(satz()).toBe('Die Ordnerstruktur und die Angaben im Abgleich haben ungespeicherte Änderungen.');
    act(() => useOrdner.setState({ konflikt: null }));
    expect(satz()).toBe('Die Angaben im Abgleich haben ungespeicherte Änderungen.');
    expect(await speichernAnfragen()).toBe(false);
    // nichts angelegt bzw. geschrieben, die Eingabe steht noch da
    expect(inhalt()).toBe(vorher);
    expect(feld(abgleich(host), 'Bezeichnung des Vorhabens').value).toBe('Neubau Kita am Park');
    expect(meldungText()).toContain('die geänderten Angaben zu „2025-007 Kita“');
    expect(meldungText()).toContain('im Abgleich');
  });
});

describe('Abgleich: nicht gespeicherte Angaben bleiben stehen', () => {
  const VORHABEN = 'Bezeichnung des Vorhabens';
  const abgleichen = async (host: Element) => {
    await act(async () => [...abgleich(host).querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Abgleichen')!.click());
    for (let i = 0; i < 8; i++) await warten();
  };
  const bereit = async (vorher?: () => Promise<void>) => {
    await desktopMitProjekt();
    await vorher?.();
    const host = render();
    await zumAbgleich(host);
    act(() => knopf(abgleich(host), 'Stammdaten').click());
    eingabe(feld(abgleich(host), VORHABEN), 'Neubau Kita am Park');
    act(() => knopf(abgleich(host), 'Übersicht').click());
    return host;
  };
  const vorhaben = (host: Element) => {
    act(() => knopf(abgleich(host), 'Stammdaten').click());
    return feld(abgleich(host), VORHABEN).value;
  };
  const HINWEIS = 'Die geänderten Angaben stehen noch nicht in der Projektdatei';

  it('Schreiben der Projektdatei gescheitert: die Eingaben bleiben, ein zweiter Abgleich speichert sie', async () => {
    const host = await bereit();
    const echt = mock.fs.projektdateiErsetzen.bind(mock.fs);
    mock.fs.projektdateiErsetzen = async () => {
      throw new Error('Netzlaufwerk getrennt');
    };
    await abgleichen(host);
    expect(abgleich(host).textContent).toContain('Netzlaufwerk getrennt');
    expect(abgleich(host).textContent).toContain(HINWEIS);
    expect(vorhaben(host)).toBe('Neubau Kita am Park');
    mock.fs.projektdateiErsetzen = echt;
    act(() => knopf(abgleich(host), 'Übersicht').click());
    await abgleichen(host);
    // Gegenprobe: gespeichert – kein Hinweis mehr, der Wert kommt aus der Projektdatei
    expect(abgleich(host).textContent).not.toContain(HINWEIS);
    expect(vorhaben(host)).toBe('Neubau Kita am Park');
    const basis = 'P:/Projekte/2025-007 Kita';
    const oap = [...mock.fs.eintraege.keys()].find((k) => k.startsWith(basis) && k.endsWith('.oap'))!;
    expect(readProjectFile(mock.fs.eintraege.get(oap)!).meta.vorhaben).toBe('Neubau Kita am Park');
  });

  it('Projektdatei abgewählt: die Eingaben bleiben stehen', async () => {
    const host = await bereit(async () => {
      // ein fehlender Ordner, damit ohne die Projektdatei noch etwas abzugleichen ist
      for (const k of [...mock.fs.eintraege.keys()]) if (k.startsWith('P:/Projekte/2025-007 Kita/05 Protokolle')) mock.fs.eintraege.delete(k);
    });
    const haken = [...abgleich(host).querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((c) => c.closest('label, li, tr')?.textContent?.includes('.oap'));
    expect(haken).toBeTruthy();
    act(() => haken!.click());
    await abgleichen(host);
    expect(mock.fs.eintraege.has('P:/Projekte/2025-007 Kita/05 Protokolle')).toBe(true);
    expect(abgleich(host).textContent).toContain(HINWEIS);
    expect(vorhaben(host)).toBe('Neubau Kita am Park');
  });
});

describe('Startseite: Anheften', () => {
  it('scheitert das Speichern, nennt eine Meldung den Grund', async () => {
    await desktopMitProjekt();
    const host = render();
    for (let i = 0; i < 10 && !karte(host, 'Kita'); i++) await warten();
    act(() => karte(host, 'Kita')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })));
    konfigMock.anheftenScheitert = true;
    try {
      await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.menue [role="menuitem"]')].find((b) => b.textContent === 'Anheften')!.click());
      await warten();
    } finally {
      konfigMock.anheftenScheitert = false;
    }
    expect(document.querySelector('.modal.rf')?.textContent).toContain('Anheften nicht gespeichert');
    expect(document.querySelector('.modal.rf')?.textContent).toContain('Datei gesperrt');
    await act(async () => knopf(document.querySelector('.modal.rf')!, 'OK').click());
  });
});

describe('Struktur laden', () => {
  it('im Protokoll steht „Struktur geladen“ nur, wenn sie ersetzt wurde – nicht nach „Abbrechen“', async () => {
    const host = render();
    einrichtung(host, 'Struktur');
    dateiMock.text = { name: 'Neu.json', text: strukturAlsJson({ ...STANDARD, name: 'Andere', ordner: [{ pfad: 'A' }] }) };
    const geladen = () => logEintraege().filter((e) => e.message.startsWith('Struktur geladen: Andere')).length;
    const laden = async (antwort: string) => {
      await act(async () => knopf(host, 'Struktur laden').click());
      await warten();
      await act(async () => knopf(document.querySelector('.modal.rf')!, antwort).click());
      for (let i = 0; i < 4; i++) await warten();
    };
    await laden('Abbrechen');
    expect(geladen()).toBe(0);
    await laden('Ersetzen');
    expect(geladen()).toBe(1);
  });
});

describe('Assistent: Projektnummer', () => {
  const anlegen = async (host: Element) => {
    act(() => knopf(host, '7Anlegen').click());
    await act(async () => knopf(host, 'Projektordner anlegen').click());
    for (let i = 0; i < 6; i++) await warten();
  };
  const bereit = async (stamm: { nummer: string; kurzname: string }) => {
    mock.desktop = true;
    useOrdner.setState({ stammordner: 'P:/Projekte', allgemein: { ...VORGABE_ALLGEMEIN, projekte: ['P:/Projekte'] }, stamm: { ...leereStammdaten(), ...stamm } });
    const host = render(createElement(Fragment, null, createElement(AssistentView, { auftrag: { von: null } }), createElement(RueckfrageHost)));
    for (let i = 0; i < 4; i++) await warten();
    return host;
  };

  it('„Nächstes Projekt“ schlägt die nächste Nummer vor, nicht die eben vergebene', async () => {
    const jahr = new Date().getFullYear();
    await mock.fs.ordnerAnlegen('P:/Projekte', `${jahr}-006 Altbau`);
    const host = await bereit({ nummer: `${jahr}-007`, kurzname: 'Kita' });
    await anlegen(host);
    expect(host.querySelector('.po-assistent .karte-kopf h2')?.textContent).toBe('Projekt angelegt');
    act(() => knopf(host, 'Nächstes Projekt').click());
    for (let i = 0; i < 4; i++) await warten();
    expect(feld(host, 'Projektnummer').value).toBe(`${jahr}-008`);
  });

  it('ein Kollege hat dieselbe Nummer mit anderem Kurznamen vergeben: Rückfrage vor dem Anlegen', async () => {
    const host = await bereit({ nummer: '2026-014', kurzname: 'EFH' });
    await mock.fs.ordnerAnlegen('P:/Projekte', '2026-014 Schule');
    await anlegen(host);
    const frage = () => document.querySelector('.modal.rf');
    expect(frage()?.querySelector('h3')?.textContent).toBe('Projektnummer 2026-014 trotzdem verwenden?');
    expect(frage()?.textContent).toContain('„2026-014 Schule“');
    await act(async () => knopf(frage()!, 'Abbrechen').click());
    await warten();
    expect(mock.fs.eintraege.has('P:/Projekte/2026-014 EFH')).toBe(false);
    await act(async () => knopf(host, 'Projektordner anlegen').click());
    for (let i = 0; i < 4; i++) await warten();
    await act(async () => knopf(frage()!, 'Trotzdem anlegen').click());
    for (let i = 0; i < 6; i++) await warten();
    expect(mock.fs.eintraege.has('P:/Projekte/2026-014 EFH')).toBe(true);
  });
});

describe('Mails: bleiben beim Wechsel der Ansicht', () => {
  const mail = () =>
    testMsg({
      betreff: 'Fenster',
      vonName: 'Muster, Max',
      vonMail: 'max.muster@statik-muster.example',
      an: [],
      gesendet: new Date('2026-11-12T11:00:00Z'),
      empfangen: new Date('2026-11-12T11:00:00Z'),
    });
  const mails = (host: Element) => host.querySelector<HTMLElement>('[data-ansicht="mails"]');
  const bereitstellen = async (host: Element) => {
    act(() => knopf(host, 'Mails').click());
    for (let i = 0; i < 8; i++) await warten();
    const fallen = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(fallen, 'dataTransfer', { value: { dropEffect: 'copy', files: [new File([mail()], 'Fenster.msg')] } });
    await act(async () => void mails(host)!.querySelector('.po-ablage')!.dispatchEvent(fallen));
    for (let i = 0; i < 8; i++) await warten();
  };

  it('hineingezogene Mails überstehen Ansichtswechsel und „Neu einlesen“; ein anderes Projekt fragt', async () => {
    await desktopMitProjekt();
    const host = render();
    await projektKarte(host, 'Kita');
    // vor dem ersten Öffnen liest „Mails“ nichts
    expect(mails(host)).toBeNull();
    await bereitstellen(host);
    expect(mails(host)!.textContent).toContain('1 Mail zum Ablegen');
    act(() => knopf(host, 'Abgleich').click());
    await warten();
    expect(mails(host)!.hidden).toBe(true);
    act(() => knopf(host, 'Mails').click());
    await warten();
    expect(mails(host)!.hidden).toBe(false);
    expect(mails(host)!.textContent).toContain('1 Mail zum Ablegen');
    await act(async () => knopf(mails(host)!, 'Neu einlesen').click());
    for (let i = 0; i < 8; i++) await warten();
    expect(mails(host)!.textContent).toContain('1 Mail zum Ablegen');
    // anderes Projekt: Rückfrage; Abbrechen behält, Verwerfen wechselt
    const wechseln = async () => {
      act(() => host.querySelector<HTMLButtonElement>('.titlebar-projekte')!.click());
      await warten();
      await act(async () => karte(host, '2024-001')!.click());
      await warten();
    };
    await wechseln();
    const frage = () => document.querySelector('.modal.rf')!;
    expect(frage().querySelector('h3')?.textContent).toBe('Mails verwerfen?');
    expect(frage().textContent).toContain('1 Mail zum Ablegen');
    await act(async () => knopf(frage(), 'Abbrechen').click());
    await warten();
    expect(mails(host)!.textContent).toContain('1 Mail zum Ablegen');
    await wechseln();
    await act(async () => knopf(frage(), 'Verwerfen').click());
    for (let i = 0; i < 8; i++) await warten();
    // das andere Projekt beginnt ohne die verworfenen Mails und ohne Rückfrage
    act(() => knopf(host, 'Mails').click());
    for (let i = 0; i < 8; i++) await warten();
    expect(mails(host)!.textContent).not.toContain('zum Ablegen');
  });
});

describe('Datei → Exportieren', () => {
  it('ohne Bericht gesperrt mit Grund; nach „Alle Projekte prüfen“ frei mit „CSV …“', async () => {
    await desktopMitProjekt();
    useOrdner.setState({ allgemein: { ...VORGABE_ALLGEMEIN, projekte: ['P:/Projekte'] } });
    const host = render();
    const datei = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === 'Datei')!;
    const punkte = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];
    const schliessen = () => act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    act(() => datei().click());
    const gesperrt = punkte().find((p) => p.textContent?.startsWith('Exportieren'))!;
    expect(gesperrt.getAttribute('aria-disabled')).toBe('true');
    expect(gesperrt.textContent).toContain('Erst Ordner prüfen');
    schliessen();
    // ohne aktives Projekt ist „Ordner prüfen“ gesperrt – mit Grund
    expect(knopf(host, 'Ordner prüfen').getAttribute('aria-disabled')).toBe('true');
    expect(knopf(host, 'Ordner prüfen').title).toBe('Ordner prüfen: Erst Projekt öffnen');
    await projektKarte(host, 'Kita');
    act(() => knopf(host, 'Ordner prüfen').click());
    await warten();
    await act(async () => knopf(host, 'Alle Projekte prüfen').click());
    await warten();
    act(() => datei().click());
    const frei = punkte().find((p) => p.textContent?.startsWith('Exportieren'))!;
    expect(frei.getAttribute('aria-disabled')).not.toBe('true');
    act(() => frei.click());
    const csv = punkte().find((p) => p.textContent?.trim() === 'CSV …')!;
    expect(csv.title).toBe('Übersicht aller Projekte als CSV-Datei speichern');
    schliessen();
  });
});

describe('Kopfleiste wie in allen Apps', () => {
  const taste = (key: string) => {
    const e = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void document.body.dispatchEvent(e));
    return e;
  };

  it('Datei-Menü mit den festen Punkten; Strg+N öffnet den Assistenten, Strg+O die Projektübersicht', async () => {
    await desktopMitProjekt();
    const host = render();
    act(() => [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === 'Datei')!.click());
    const punkte = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].map((p) => p.textContent);
    expect(punkte.map((p) => p?.replace(/Strg.*|Erst.*/, ''))).toEqual(['Neu', 'Öffnen …', 'Anderen Ordner öffnen …', 'Exportieren', 'Einstellungen …']);
    act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(taste('n').defaultPrevented).toBe(true);
    expect(host.querySelector<HTMLElement>('[data-ansicht="start"]')!.hidden).toBe(true);
    expect(document.title).toContain('Neues Projekt – ATLAS');
    taste('o');
    expect(host.querySelector<HTMLElement>('[data-ansicht="start"]')!.hidden).toBe(false);
    expect(document.title).toBe('ATLAS');
  });

  it('ungespeicherter Text der Ordnerliste: Punkt im Fenstertitel, Rückfrage beim Verlassen, Strg+S übernimmt ihn', async () => {
    const host = render();
    const verlassen = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(verlassen()).toBe(false);
    const alt = ordnerAlsText(useOrdner.getState().struktur.ordner);
    act(() => useOrdner.getState().setOrdnerEntwurf({ text: `${alt}\n98_Kürzel`, basis: alt }));
    expect(document.title).toBe('• ATLAS');
    expect(verlassen()).toBe(true);
    expect(taste('s').defaultPrevented).toBe(true);
    for (let i = 0; i < 5; i++) await warten();
    expect(useOrdner.getState().struktur.ordner.at(-1)?.pfad).toBe('98_Kürzel');
    expect(document.title).toBe('ATLAS');
    expect(host.isConnected).toBe(true);
  });
});
