// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { demoLaden } from './demo';
import { aendereElement, finde } from './lv/modell';
import type { Position } from './lv/modell';
import { lvGeaendert, useAva } from './store';
import { LV_UNGESPEICHERT, lvSpeichernMitMeldung, lvWeiter } from './lvBefehle';
import { Navigation } from './components/Navigation';
import { AppLeiste } from './components/AppLeiste';
import { musterLv } from './__fixtures__/muster';
import { aslvNeu } from './format/aslv';
import type { SpeicherDateien } from './dateien';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { GaebExportHost, useGaebExport } from './components/lv/Gaeb';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';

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

const zeige = (el: React.ReactElement) =>
  act(() => {
    root = createRoot(host);
    root.render(el);
  });

/** Position 02.0010 (erste Position im Abschnitt 02) */
const position = () => {
  const lv = useAva.getState().lv!.lv;
  const a = lv.elemente.find((e) => e.art === 'abschnitt' && e.oz === '02');
  return (a && a.art === 'abschnitt' ? a.kinder.find((k) => k.art === 'position') : undefined) as Position;
};

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
});

afterEach(() => {
  useGaebExport.setState({ fuer: null });
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const lvOeffnen = async () => {
  await zeige(createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }));
  await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
  expect(useAva.getState().lv).not.toBeNull();
};

describe('Navigation (Tastatur)', () => {
  it('Einträge sind Knöpfe; der aktive trägt aria-current, ein Klick wechselt die Ansicht', async () => {
    await zeige(createElement(Navigation, { onStammdaten: () => {} }));
    const knoepfe = [...host.querySelectorAll<HTMLButtonElement>('.ava-nav .list-btn')];
    expect(knoepfe.length).toBeGreaterThan(5);
    const aktiv = knoepfe.filter((b) => b.getAttribute('aria-current') === 'true');
    expect(aktiv.map((b) => b.textContent)).toEqual(['Kostenübersicht']);
    // Gegenprobe: nach dem Klick auf „Rechnungen“ ist dieser Eintrag aktiv
    const rechnungen = knoepfe.find((b) => b.textContent === 'Rechnungen')!;
    await act(async () => rechnungen.click());
    await warte(() => useAva.getState().ansicht.art === 'rechnungen');
    expect(useAva.getState().ansicht.art).toBe('rechnungen');
    expect(host.querySelector('.ava-nav [aria-current="true"]')?.textContent).toBe('Rechnungen');
  });
});

describe('Datei (Werkzeugleiste oben links, wie in allen Apps)', () => {
  /** Menü „Datei“ öffnen; liefert die Punkte der obersten Ebene */
  const dateiOeffnen = async () => {
    const knopf = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith('Datei'))!;
    await act(async () => knopf.click());
    await warte(() => document.querySelector('[role="menu"]'));
    return [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];
  };

  it('„Datei“ steht als Textmenü in der Werkzeugleiste (nicht mehr im Fuß der Navigation): Öffnen, Aktualisieren, neue LV, LV öffnen, Exportieren, Drucken, Einstellungen', async () => {
    await zeige(createElement('div', null, createElement(AppLeiste, { onProjekte: () => {} }), createElement(Navigation, { onStammdaten: () => {} }), createElement(MenueHost)));
    expect(host.querySelector('.ava-nav-karte button[aria-haspopup="menu"]')).toBeNull();
    expect(host.querySelector('.werkzeugleiste [data-eintrag="datei"]')).not.toBeNull();
    const punkte = await dateiOeffnen();
    expect(punkte.map((p) => p.querySelector('.menue-text')?.textContent?.trim() ?? p.textContent?.trim())).toEqual([
      'Öffnen …',
      'Aktualisieren',
      'Neues LV …',
      'Neues LV aus GAEB-Datei …',
      'LV öffnen',
      'Exportieren',
      'Drucken …',
      'Einstellungen …',
    ]);
    expect(document.querySelector('[role="menu"] [role="separator"]')).not.toBeNull();
    // ohne Gewerk: je Gewerk mit LV-Dateien ein Untermenü
    expect(punkte[4].getAttribute('aria-disabled')).not.toBe('true');
    await act(async () => punkte[4].click());
    await warte(() => document.querySelectorAll('[role="menu"]').length > 1);
    expect([...[...document.querySelectorAll('[role="menu"]')].at(-1)!.querySelectorAll('[role^="menuitem"]')].map((p) => p.textContent?.trim())).toEqual(['G08 Fenster']);
    // ohne offenes LV ist „Exportieren“ selbst gesperrt, der Grund steht daneben (wie ATLAS und RECTIO)
    const exportieren = punkte[5];
    expect(exportieren.getAttribute('aria-disabled')).toBe('true');
    expect(exportieren.textContent).toContain('Erst ein LV öffnen');
  });

  const gaebDialog = () => [...document.querySelectorAll('.modal-kopf')].find((k) => k.textContent?.includes('GAEB-Export'));

  it('mit offenem LV öffnet „Datei → Exportieren → GAEB …“ den GAEB-Export; schließt das LV, schließt der Dialog und springt nicht wieder auf', async () => {
    await lvOeffnen();
    act(() => root?.unmount());
    await zeige(createElement('div', null, createElement(AppLeiste, { onProjekte: () => {} }), createElement(GaebExportHost), createElement(MenueHost)));
    const punkte = await dateiOeffnen();
    expect(punkte[5].getAttribute('aria-disabled')).not.toBe('true');
    expect(punkte[5].getAttribute('aria-haspopup')).toBeTruthy();
    await act(async () => punkte[5].click());
    await warte(() => document.querySelectorAll('[role="menu"]').length > 1);
    const gaeb = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((p) => p.textContent?.trim().startsWith('GAEB …'))!;
    await act(async () => gaeb.click());
    await warte(() => gaebDialog());
    expect(gaebDialog()).toBeTruthy();
    // LV schließen: Dialog weg, kein offener Zustand übrig
    const datei = useAva.getState().lv!.datei;
    act(() => useAva.getState().lvSchliessen());
    await warte(() => !gaebDialog());
    expect(gaebDialog()).toBeFalsy();
    expect(useGaebExport.getState().fuer).toBeNull();
    // dasselbe LV wieder öffnen: der Dialog springt nicht auf
    await act(async () => useAva.getState().lvOeffnen('G8', datei));
    await warte(() => useAva.getState().lv);
    expect(gaebDialog()).toBeFalsy();
  });
});

describe('LV-Editor', () => {
  it('Marken nutzen die gemeinsame Klasse .marke: NT-Kennzeichen in der Titelzelle (Abstand über gap, ohne ava-nach-text)', async () => {
    await lvOeffnen();
    const pos = position();
    act(() => useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, pos.id, (p) => ({ ...(p as Position), nachtrag: 1 })) })));
    await warte(() => host.querySelector('.ava-lv-zeilen .marke'));
    const marke = [...host.querySelectorAll('.ava-lv-zeilen .marke')].find((m) => m.textContent === 'NT 1')!;
    expect(marke.classList.contains('ava-nach-text')).toBe(false);
    expect(host.querySelector('[class*="ava-chip"]')).toBeNull();
  });

  it('ein EP mit drei Nachkommastellen bleibt beim Durchklicken unverändert; eine echte Eingabe wird übernommen', async () => {
    await lvOeffnen();
    const pos = position();
    act(() => useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, pos.id, (p) => ({ ...(p as Position), preise: { ...(p as Position).preise, '0': { ep: 1.235 } } })) })));
    const feld = host.querySelector<HTMLInputElement>('input[aria-label="EP Kostenansatz 02.0010"]')!;
    expect(feld.value).toBe('1,24');
    act(() => {
      feld.focus();
      feld.blur();
    });
    expect((finde(useAva.getState().lv!.lv.elemente, pos.id)!.el as Position).preise['0'].ep).toBe(1.235);
    // Gegenprobe: geänderter Text wird übernommen
    act(() => {
      feld.focus();
      tippe(feld, '1,5');
    });
    act(() => feld.blur());
    expect((finde(useAva.getState().lv!.lv.elemente, pos.id)!.el as Position).preise['0'].ep).toBe(1.5);
  });

  it('Suche ohne Treffer zeigt eine Meldung mit „Suche leeren“; mit Treffer erscheinen die Zeilen samt Abschnitt', async () => {
    await lvOeffnen();
    const suche = host.querySelector<HTMLInputElement>('input[aria-label="LV durchsuchen"]')!;
    act(() => tippe(suche, 'gibtesnicht'));
    expect(host.querySelector('.ava-lv-zeilen tr.leer')?.textContent).toContain('Keine Treffer für „gibtesnicht“');
    // Leerzeile ist tr.leer: nicht wählbar, ohne Tönung und Zeiger (core .waehlbar)
    expect(host.querySelector('.ava-lv-zeilen tr.leer')?.getAttribute('aria-selected')).not.toBe('true');
    // Gegenprobe: Treffer – keine Meldung, Abschnitt 02 bleibt als Zusammenhang sichtbar
    act(() => tippe(suche, 'Fenstertür'));
    expect(host.querySelector('.ava-lv-zeilen tr.leer')).toBeNull();
    const ozs = [...host.querySelectorAll('.ava-lv-zeilen tbody tr td.ava-oz')].map((td) => td.textContent);
    expect(ozs).toEqual(['02', '02.0030']);
    const leeren = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Suche leeren');
    act(() => tippe(suche, 'gibtesnicht'));
    act(() => leeren()!.click());
    expect(suche.value).toBe('');
  });

  it('Speichern (Strg+S) übernimmt die laufende Eingabe im Kurztext', async () => {
    await lvOeffnen();
    const pos = position();
    act(() => useAva.getState().setAuswahl(pos.id));
    const kurztext = host.querySelector<HTMLInputElement>('.ava-panel [data-feld="kurztext"]')!;
    act(() => {
      kurztext.focus();
      tippe(kurztext, 'Neuer Kurztext');
    });
    // noch nicht übernommen: die Eingabe läuft
    expect((finde(useAva.getState().lv!.lv.elemente, pos.id)!.el as Position).kurztext).not.toBe('Neuer Kurztext');
    let ok = false;
    await act(async () => {
      ok = await lvSpeichernMitMeldung();
    });
    expect(ok).toBe(true);
    const lv = useAva.getState().lv!;
    expect((finde(lv.lv.elemente, pos.id)!.el as Position).kurztext).toBe('Neuer Kurztext');
    expect(lvGeaendert(lv)).toBe(false);
  });

  it('Rückfrage vor dem Wechsel nennt das LV (LV_UNGESPEICHERT), nicht das Projekt; Abbrechen lässt alles', async () => {
    await zeige(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }), createElement(RueckfrageHost)));
    await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
    // ohne Änderungen keine Rückfrage
    expect(await lvWeiter()).toBe(true);
    const pos = position();
    act(() => useAva.getState().setAuswahl(pos.id));
    const kurztext = host.querySelector<HTMLInputElement>('.ava-panel [data-feld="kurztext"]')!;
    act(() => {
      kurztext.focus();
      tippe(kurztext, 'Geändert');
    });
    let weiter: boolean | undefined;
    await act(async () => void lvWeiter().then((w) => (weiter = w)));
    const dialog = host.querySelector('.modal.rf')!;
    expect(dialog.textContent).toContain(LV_UNGESPEICHERT);
    expect(dialog.textContent).not.toContain('Das Projekt hat');
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Abbrechen')!.click());
    expect(weiter).toBe(false);
    expect(lvGeaendert(useAva.getState().lv)).toBe(true);
  });

  it('Tabs: Pfeiltaste rechts wechselt zum nächsten Bereich (role="tab", tabpanel)', async () => {
    await lvOeffnen();
    const tabs = host.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(host.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('ava-tab-lv');
    act(() => tabs.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(useAva.getState().ansicht).toMatchObject({ art: 'gewerk', tab: 'angebote' });
  });
});

describe('Speichern (Werkzeugleiste) und Menü „LV“ (gemeinsame Bausteine)', () => {
  it('„LV öffnen“ im Menü „Datei“ listet die LV-Dateien des Gewerks', async () => {
    await zeige(createElement('div', null, createElement(AppLeiste, { onProjekte: () => {} }), createElement(MenueHost)));
    act(() => useAva.getState().setAnsicht({ art: 'gewerk', gewerk: 'G8', tab: 'lv' }));
    const knopf = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Datei')!;
    await act(async () => knopf.click());
    await warte(() => document.querySelector('[role="menu"]'));
    const lvPunkt = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((p) => p.textContent?.includes('LV öffnen'))!;
    expect(lvPunkt.getAttribute('aria-disabled')).not.toBe('true');
    await act(async () => lvPunkt.click());
    await warte(() => document.querySelectorAll('[role="menu"]').length > 1);
    const dateien = useAva.getState().projekt!.struktur!.gewerke.find((g) => g.kennung === 'G8')!.lvs;
    const unter = [...document.querySelectorAll('[role="menu"]')].at(-1)!;
    expect(unter.querySelectorAll('[role^="menuitem"]').length).toBe(dateien.length);
  });

  /** „Datei“ öffnen und einen Punkt bzw. Unterpunkt wählen */
  const dateiWaehle = async (...pfad: string[]) => {
    const knopf = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Datei')!;
    await act(async () => knopf.click());
    for (const [i, text] of pfad.entries()) {
      await warte(() => document.querySelectorAll('[role="menu"]').length > i);
      const menue = [...document.querySelectorAll('[role="menu"]')].at(-1)!;
      const punkt = [...menue.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((p) => p.textContent?.includes(text))!;
      await act(async () => punkt.click());
    }
  };

  it('„Datei → LV öffnen“ ohne Gewerk: je Gewerk ein Untermenü; Wechsel mit ungespeicherten Änderungen fragt nach, zeigt danach das LV', async () => {
    // zweite LV-Datei im Gewerk
    (useAva.getState().fs as SpeicherDateien).setze(useAva.getState().projekt!.ordner, 'Gewerke/G08 Fenster/P99 250320 LV Fenster Ergänzung.aslv', aslvNeu(musterLv()));
    await act(async () => useAva.getState().neuLaden());
    await zeige(createElement('div', null, createElement(AppLeiste, { onProjekte: () => {} }), createElement(MenueHost), createElement(RueckfrageHost)));
    await act(async () => useAva.getState().lvOeffnen('G8', useAva.getState().projekt!.struktur!.gewerke.find((g) => g.kennung === 'G8')!.lvs[0]));
    act(() => useAva.getState().setAnsicht({ art: 'uebersicht' }));
    const erste = useAva.getState().lv!.datei;
    const pos = position();
    act(() => useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, pos.id, (p) => ({ ...(p as Position), kurztext: 'geändert' })) })));
    const g8 = useAva.getState().projekt!.struktur!.gewerke.find((g) => g.kennung === 'G8')!;
    const andere = g8.lvs.find((l) => l.pfad !== erste.pfad);
    expect(andere).toBeTruthy();
    // Abbrechen: altes LV bleibt samt Änderung offen
    await dateiWaehle('LV öffnen', 'G08', andere!.name);
    await warte(() => document.querySelector('.modal.rf'));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Abbrechen')!.click());
    await warte(() => !document.querySelector('.modal.rf'));
    expect(useAva.getState().lv!.datei.pfad).toBe(erste.pfad);
    expect(position().kurztext).toBe('geändert');
    expect(useAva.getState().ansicht.art).toBe('uebersicht');
    // Nicht speichern: das andere LV ist offen und wird gezeigt
    await dateiWaehle('LV öffnen', 'G08', andere!.name);
    await warte(() => document.querySelector('.modal.rf'));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal.rf button')].find((b) => b.textContent === 'Nicht speichern')!.click());
    await warte(() => useAva.getState().lv?.datei.pfad === andere!.pfad);
    expect(useAva.getState().lv!.datei.pfad).toBe(andere!.pfad);
    expect(useAva.getState().ansicht).toEqual({ art: 'gewerk', gewerk: 'G8', tab: 'lv' });
  });

  it('„Öffnen …“ ruft die Projektwahl; „Speichern“ ohne LV gesperrt mit Grund', async () => {
    let projekte = 0;
    act(() => useAva.getState().lvSchliessen());
    await zeige(createElement('div', null, createElement(AppLeiste, { onProjekte: () => projekte++ }), createElement(MenueHost)));
    const speichern = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Speichern')!;
    expect(speichern.disabled).toBe(true);
    expect(speichern.title).toContain('Erst ein LV öffnen');
    await dateiWaehle('Öffnen …');
    expect(projekte).toBe(1);
  });

  it('Auswahl im LV-Kopf auf dem Tab „Angebote“ wechselt das LV und bleibt auf dem Tab', async () => {
    (useAva.getState().fs as SpeicherDateien).setze(useAva.getState().projekt!.ordner, 'Gewerke/G08 Fenster/P99 250320 LV Fenster Ergänzung.aslv', aslvNeu(musterLv()));
    await act(async () => useAva.getState().neuLaden());
    act(() => useAva.getState().setAnsicht({ art: 'gewerk', gewerk: 'G8', tab: 'angebote' }));
    await zeige(createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'angebote' }));
    await warte(() => useAva.getState().lv && host.querySelector('select[aria-label="LV-Datei"]'));
    const erste = useAva.getState().lv!.datei.pfad;
    const andere = useAva.getState().projekt!.struktur!.gewerke.find((g) => g.kennung === 'G8')!.lvs.find((l) => l.pfad !== erste)!;
    const wahl = host.querySelector<HTMLSelectElement>('select[aria-label="LV-Datei"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(wahl, andere.pfad);
      wahl.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await warte(() => useAva.getState().lv?.datei.pfad === andere.pfad);
    expect(useAva.getState().lv!.datei.pfad).toBe(andere.pfad);
    expect(useAva.getState().ansicht).toEqual({ art: 'gewerk', gewerk: 'G8', tab: 'angebote' });
  });

  it('bei offener Projektwahl ist „LV öffnen“ gesperrt, bei laufender Arbeit „Öffnen …“ – jeweils mit Grund', async () => {
    act(() => useAva.getState().setAnsicht({ art: 'gewerk', gewerk: 'G8', tab: 'lv' }));
    await zeige(createElement('div', null, createElement(AppLeiste, { onProjekte: () => {}, projektwahlOffen: true }), createElement(MenueHost)));
    const knopf = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Datei')!;
    await act(async () => knopf.click());
    await warte(() => document.querySelector('[role="menu"]'));
    const punkt = (text: string) => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((p) => p.textContent?.includes(text))!;
    expect(punkt('LV öffnen').getAttribute('aria-disabled')).toBe('true');
    expect(punkt('LV öffnen').textContent).toContain('Erst die Projektwahl schließen');
    expect(punkt('Öffnen …').getAttribute('aria-disabled')).not.toBe('true');
    await act(async () => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await warte(() => !document.querySelector('[role="menu"]'));
    act(() => useAva.getState().setBusy('Projekt wird gelesen …'));
    await act(async () => knopf.click());
    await warte(() => document.querySelector('[role="menu"]'));
    expect(punkt('Öffnen …').getAttribute('aria-disabled')).toBe('true');
    expect(punkt('Öffnen …').textContent).toContain('läuft');
    act(() => useAva.getState().setBusy(null));
  });

  it('Speichern trägt ungespeicherte Änderungen als Klasse und im Namen, nach dem Speichern nicht mehr', async () => {
    await zeige(createElement('div', null, createElement(AppLeiste, { onProjekte: () => {} }), createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' })));
    await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
    const knopf = () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Speichern')!;
    // nur ein Speichern-Knopf (nicht zusätzlich im LV-Kopf)
    expect([...host.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Speichern')).toHaveLength(1);
    // unverändert: keine Kennzeichnung
    expect(knopf().classList.contains('ungespeichert')).toBe(false);
    expect(knopf().getAttribute('aria-label')).toBe('Speichern');
    const pos = position();
    act(() => useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, pos.id, (p) => ({ ...(p as Position), kurztext: 'geändert' })) })));
    await warte(() => knopf().classList.contains('ungespeichert'));
    expect(knopf().classList.contains('ungespeichert')).toBe(true);
    expect(knopf().getAttribute('aria-label')).toBe('Speichern – ungespeicherte Änderungen');
    // Gegenprobe: gespeichert → Kennzeichnung weg
    await act(async () => void (await lvSpeichernMitMeldung()));
    await warte(() => !knopf().classList.contains('ungespeichert'));
    expect(knopf().classList.contains('ungespeichert')).toBe(false);
    expect(knopf().getAttribute('aria-label')).toBe('Speichern');
  });

  it('Menü „LV“: öffnet mit Namen und den Befehlen zum offenen LV (Anlegen und Ausgeben stehen im Menü „Datei“), Esc schließt und gibt den Fokus an den Knopf zurück', async () => {
    await zeige(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }), createElement(MenueHost)));
    await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
    const knopf = [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === 'LV')!;
    expect(knopf.getAttribute('aria-expanded')).toBe('false');
    await act(async () => knopf.click());
    await warte(() => document.querySelector('[role="menu"]'));
    const menue = document.querySelector('[role="menu"]')!;
    expect(knopf.getAttribute('aria-expanded')).toBe('true');
    expect(menue.getAttribute('aria-label')).toBe('LV');
    expect([...menue.querySelectorAll('[role="menuitem"]')].map((p) => p.textContent?.trim())).toEqual([
      'LV-Eigenschaften …',
      'Neu nummerieren …',
      'Vorlagetexte …',
    ]);
    // nur noch ein Menü zum LV
    expect([...host.querySelectorAll('button[aria-haspopup="menu"]')].filter((b) => /^Neues LV/.test(b.textContent?.trim() ?? ''))).toHaveLength(0);
    await act(async () => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await warte(() => !document.querySelector('[role="menu"]'));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(knopf);
  });
});
