// @vitest-environment happy-dom
// Kopf in der Desktop-Fassung (isTauri) mit dem gemeinsamen Menü (MenueHost): „Mehr“ und Sammelmarke
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile } from '@core/archive';
import { createProject } from '@core/model';
import { projektdateiRoh } from '@core/projektdatei';

vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  isTauri: () => true,
}));

const { Kopf } = await import('./components/Kopf');
const { leistenMessung } = await import('@core/ui/Werkzeugleiste');
const { MenueHost } = await import('@core/ui/Menue');
const { beispielOap } = await import('./beispiel.test');
const { istGeaendert, useBaurecht } = await import('./store');
/** `geaendert` wie in der App aus dem Store */
const MitStand = (p: Omit<Parameters<typeof Kopf>[0], 'geaendert'>) => createElement(Kopf, { ...p, geaendert: useBaurecht(istGeaendert) });
const { pruefstandBerechnen } = await import('./pruefung');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

function render(
  aufrufe: string[] = [],
  lageLaeuft = false,
  antraege?: string[],
  vorher?: () => void,
  texte: Parameters<typeof pruefstandBerechnen>[6] = {},
  fakten?: Parameters<typeof pruefstandBerechnen>[3],
): HTMLElement {
  const bytes = beispielOap();
  useBaurecht.getState().projektSetzen({ art: 'datei', name: 'EFH.oap', bytes }, readProjectFile(bytes), projektdateiRoh(bytes));
  if (antraege) useBaurecht.setState({ antraege });
  vorher?.();
  const s = useBaurecht.getState();
  const stand = pruefstandBerechnen(s.paket, s.project, s.merkmale, fakten ?? s.pruefung.fakten, {}, '2026-12-01', texte);
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(
      createElement(
        Fragment,
        null,
        createElement(MitStand, {
          key: 'k',
          stand,
          onNeu: () => aufrufe.push('neu'),
          onOeffnen: () => aufrufe.push('oeffnen'),
          onSpeichernUnter: () => aufrufe.push('unter'),
          onRechtsstand: () => aufrufe.push('rechtsstand'),
          onVerbindung: () => aufrufe.push('verbindung'),
          onLage: () => aufrufe.push('lage'),
          onProtokoll: () => aufrufe.push('protokoll'),
          onSpeichern: () => undefined,
          onAntrag: (a: string) => aufrufe.push(`antrag:${a}`),
          lageLaeuft,
        }),
        createElement(MenueHost, { key: 'm' }),
      ),
    );
  });
  return host;
}

/** Klick wie im Browser: pointerdown (das gemeinsame Menü schließt darauf), Fokus, click */
function klick(el: HTMLElement) {
  act(() => {
    el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    el.focus();
  });
  act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
}
const menue = () => document.querySelector<HTMLElement>('[role="menu"]');
const punkte = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')];
const taste = (key: string) => act(() => void (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));

describe('Kopf (Desktop): Menü „Mehr“ und Sammelmarke', () => {
  it('Sammelmarke öffnet das gemeinsame Menü mit „Lage abfragen“, „Rechtsstand prüfen“ und „Verbindung prüfen …“; Esc gibt den Fokus an die Marke zurück', () => {
    const host = render();
    const marke = host.querySelector<HTMLButtonElement>('[data-eintrag="warnungen"] button')!;
    expect(marke, 'Sammelmarke der Warnungen').toBeTruthy();
    expect(marke.getAttribute('aria-haspopup')).toBe('menu');
    klick(marke);
    expect(menue()).not.toBeNull();
    expect(marke.getAttribute('aria-expanded')).toBe('true');
    expect(punkte().map((p) => p.textContent)).toEqual([expect.stringContaining('Lage abfragen'), expect.stringContaining('Rechtsstand prüfen'), expect.stringContaining('Verbindung prüfen …')]);
    // die Warnungen stehen kurz als Hinweis an „Rechtsstand prüfen“, vollständig im Tooltip
    expect(punkte()[1].getAttribute('title')).toBe(`Alle Texte sofort an der Quelle prüfen · ${marke.title}`);
    const n = marke.title.split(' · ').length;
    expect(punkte()[1].textContent).toContain(n > 1 ? `${n} Warnungen` : marke.title);
    expect(document.activeElement).toBe(punkte()[0]);
    taste('Escape');
    expect(menue()).toBeNull();
    expect(document.activeElement).toBe(marke);
    // zweiter Klick auf den Öffner eines offenen Menüs schließt es
    klick(marke);
    expect(menue()).not.toBeNull();
    klick(marke);
    expect(menue()).toBeNull();
  });

  it('„Mehr“ (Werkzeugleiste) ist ein Symbolknopf am Ende; ein Punkt führt die Aktion aus', () => {
    const aufrufe: string[] = [];
    const host = render(aufrufe);
    const mehr = host.querySelector<HTMLButtonElement>('.br-kopf .werkzeugleiste-mehr button[aria-label="Mehr"]')!;
    expect(mehr.closest('.werkzeugleiste-mehr')!.hasAttribute('hidden'), 'feste Punkte: immer sichtbar').toBe(false);
    expect(mehr.getAttribute('aria-haspopup')).toBe('menu');
    expect(mehr.title).toBe('Mehr – weitere Befehle');
    expect(mehr.querySelector('svg.symbol')).not.toBeNull();
    expect(mehr.textContent).not.toContain('▾');
    klick(mehr);
    expect(document.activeElement).toBe(punkte()[0]);
    taste('ArrowDown');
    expect(document.activeElement).toBe(punkte()[1]);
    act(() => punkte()[1].click());
    expect(aufrufe).toEqual(['rechtsstand']);
    expect(menue()).toBeNull();
  });

  it('„Speichern“ zeigt ungespeicherte Änderungen mit der Klasse „ungespeichert“ und im Namen', () => {
    const host = render();
    const speichern = () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Speichern')!;
    expect(speichern().classList.contains('ungespeichert')).toBe(false);
    expect(speichern().getAttribute('aria-label')).toBe('Speichern');
    act(() => useBaurecht.getState().einreichungSetzen('2027-03-01'));
    expect(speichern().classList.contains('ungespeichert')).toBe(true);
    expect(speichern().getAttribute('aria-label')).toBe('Speichern – ungespeicherte Änderungen');
  });

  it('Menü „Datei“: Neu, Öffnen …, Speichern unter …, Drucken … und Einstellungen – mit ihren Kürzeln', () => {
    const aufrufe: string[] = [];
    const host = render(aufrufe);
    const datei = () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Datei')!;
    klick(datei());
    expect(punkte().map((p) => p.textContent)).toEqual(['NeuStrg+N', 'Öffnen …Strg+O', 'Speichern unter …Strg+Umschalt+S', 'Drucken …Strg+P', 'Einstellungen …Strg+,']);
    for (const [i, erwartet] of ['neu', 'oeffnen', 'unter', 'protokoll'].entries()) {
      if (!menue()) klick(datei());
      act(() => punkte()[i].click());
      expect(aufrufe.at(-1)).toBe(erwartet);
    }
  });

  it('Texte, die sich nicht ablegen ließen, stehen als Warnung in der Leiste – mit Grund und Folge', () => {
    const host = render([], false, undefined, () => useBaurecht.setState({ ablageFehler: { anzahl: 3, grund: 'Ordner schreibgeschützt' } }));
    const marke = [...host.querySelectorAll<HTMLElement>('[data-eintrag="warnungen"] .marke')].find((m) => m.textContent === '3 nicht abgelegt')!;
    expect(marke.title).toMatch(/gelten nur bis zum Schließen der App \(Ordner schreibgeschützt\)/);
    expect(host.querySelector<HTMLElement>('[data-eintrag="warnungen"] button')!.title).toContain('Ordner schreibgeschützt');
    act(() => useBaurecht.setState({ ablageFehler: null }));
    expect(host.textContent).not.toContain('nicht abgelegt');
  });

  it('gesperrte Punkte: aria-disabled mit Grund im Hinweis, ohne Wirkung, Erstfokus auf dem ersten bedienbaren Punkt', () => {
    const aufrufe: string[] = [];
    const host = render(aufrufe, true);
    const mehr = () => host.querySelector<HTMLButtonElement>('.br-kopf .werkzeugleiste-mehr button[aria-label="Mehr"]')!;
    klick(mehr());
    const [lage, rechtsstand] = punkte();
    expect(lage.getAttribute('aria-disabled')).toBe('true');
    expect(lage.textContent).toContain('Vorgang läuft');
    // die laufende Abfrage steht in der stehenden Live-Region der Leiste
    expect(host.querySelector('.br-kopf > [data-eintrag="rechtsstand"] .br-rechtsstand')!.textContent).toBe('Lage wird abgefragt …');
    expect(rechtsstand.getAttribute('aria-disabled')).toBeNull();
    expect(document.activeElement).toBe(rechtsstand);
    act(() => lage.click());
    expect(aufrufe).toEqual([]);
    expect(menue()).not.toBeNull();
    taste('Escape');
    // Texte werden geholt: auch „Rechtsstand prüfen“ gesperrt – erreichbar, der Grund steht daneben
    act(() => useBaurecht.setState({ laedt: ['bund/baugb'] }));
    klick(mehr());
    expect(punkte()[1].getAttribute('aria-disabled')).toBe('true');
    expect(punkte()[1].textContent).toContain('Texte werden geholt');
    act(() => punkte()[1].click());
    expect(aufrufe).toEqual([]);
    act(() => useBaurecht.setState({ laedt: [] }));
  });

  it('Aufbau nach der Leisten-Regel: „Speichern“ links, Hauptknopf „Prüfprotokoll …“ rechts, seltene Befehle nur in „Mehr“', () => {
    const host = render();
    const leiste = host.querySelector<HTMLElement>('.br-kopf')!;
    expect(leiste.classList.contains('werkzeugleiste'), 'Werkzeugleiste').toBe(true);
    expect(leiste.getAttribute('role')).toBe('group');
    expect(leiste.getAttribute('aria-label')).toBe('Werkzeugleiste');
    const eintraege = [...leiste.querySelectorAll<HTMLElement>(':scope > [data-eintrag]')].map((e) => e.dataset.eintrag);
    // links „Datei“ (nur „Einstellungen …“), dann „Speichern“
    expect(eintraege.slice(0, 2)).toEqual(['datei', 'speichern']);
    expect(eintraege.at(-1)).toBe('protokoll');
    const knoepfe = [...leiste.querySelectorAll<HTMLButtonElement>('button')];
    const protokoll = knoepfe.find((b) => b.textContent?.trim() === 'Prüfprotokoll …')!;
    expect(protokoll.classList.contains('primary'), 'Hauptknopf').toBe(true);
    const speichern = knoepfe.find((b) => b.textContent?.trim() === 'Speichern')!;
    expect(speichern.classList.contains('primary'), 'nur ein Hauptknopf').toBe(false);
    // „Lage abfragen“ und „Rechtsstand prüfen“ stehen nicht mehr als eigene Knöpfe in der Leiste
    expect(knoepfe.map((b) => b.textContent?.trim())).not.toContain('Lage abfragen');
    expect(knoepfe.map((b) => b.textContent?.trim())).not.toContain('Rechtsstand prüfen');
  });

  it('zu schmal: die Wahl des Antrags wandert als Einfachauswahl ins Menü „Mehr“ (über den festen Punkten); Auswahl wechselt den Antrag', () => {
    const aufrufe: string[] = [];
    // jede Leiste 600 px breit, jeder Eintrag 100 px: Speichern, Antrag, Einreichung, Module, Rechtsstand, Protokoll, Mehr passen nicht
    const breite = vi.spyOn(leistenMessung, 'breite').mockImplementation((el) => (el.classList.contains('werkzeugleiste') ? 600 : 100));
    try {
      const host = render(aufrufe, false, ['BAUA 1', 'BAUA 2']);
      act(() => window.dispatchEvent(new Event('resize')));
      expect(host.querySelector<HTMLElement>('.br-kopf > [data-eintrag="antrag"]')!.hidden).toBe(true);
      // Status bleibt: Einreichung, Module und Speichern haben keinen Rang
      for (const id of ['speichern', 'einreichung', 'module', 'protokoll']) expect(host.querySelector<HTMLElement>(`.br-kopf > [data-eintrag="${id}"]`)!.hidden, id).toBe(false);
      klick(host.querySelector<HTMLButtonElement>('.br-kopf .werkzeugleiste-mehr button')!);
      const texte = punkte().map((p) => p.textContent ?? '');
      expect(texte[0]).toContain('Antrag: BAUA 1');
      // Zusammenhänge (Rang 2) wandern vor dem Antrag ins Menü
      expect(texte.slice(1)).toEqual(['Zusammenhänge …', expect.stringContaining('Lage abfragen'), expect.stringContaining('Rechtsstand prüfen'), expect.stringContaining('Verbindung prüfen …')]);
      // Untermenü: die Anträge als Einfachauswahl
      act(() => punkte()[0].click());
      const wahl = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      expect(wahl.map((w) => [w.textContent, w.getAttribute('aria-checked')])).toEqual([
        [expect.stringContaining('BAUA 1'), 'true'],
        [expect.stringContaining('BAUA 2'), 'false'],
      ]);
      act(() => wahl[1].click());
      expect(aufrufe).toEqual(['antrag:BAUA 2']);
    } finally {
      breite.mockRestore();
      useBaurecht.setState({ antraege: ['BAUA 1'] });
    }
  });

  it('ohne Koordinaten: Marke „Keine Koordinaten“ fragt die Lage ab, gesperrt, solange die Abfrage läuft; die Live-Region bleibt leer im DOM', () => {
    const aufrufe: string[] = [];
    const ohneKoordinaten = () => {
      const p = useBaurecht.getState().project!;
      useBaurecht.setState({ project: { ...p, meta: { ...p.meta, koordinaten: undefined } } });
    };
    const marke = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('.br-kopf button.marke')].find((b) => b.textContent === 'Keine Koordinaten')!;
    let host = render(aufrufe, false, undefined, ohneKoordinaten);
    expect(marke(host).disabled).toBe(false);
    act(() => marke(host).click());
    expect(aufrufe).toEqual(['lage']);
    act(() => root?.unmount());
    document.body.innerHTML = '';
    host = render(aufrufe, true, undefined, ohneKoordinaten);
    expect(marke(host).disabled).toBe(true);
    expect(marke(host).title).toContain('Die Lage wird gerade abgefragt.');
  });

  it('Kompaktstufe: reicht der Platz auch ohne Antrag nicht, zeigt „Speichern“ nur das Symbol (tb-text); der Name bleibt', () => {
    // Leiste 400 px, jeder Eintrag 100 px: auch ohne Antrag zu breit → kompakt
    const breite = vi.spyOn(leistenMessung, 'breite').mockImplementation((el) => (el.classList.contains('werkzeugleiste') ? 400 : 100));
    try {
      const host = render();
      act(() => window.dispatchEvent(new Event('resize')));
      const leiste = host.querySelector<HTMLElement>('.br-kopf')!;
      expect(leiste.classList.contains('kompakt')).toBe(true);
      expect(host.querySelector<HTMLElement>('.br-kopf > [data-eintrag="antrag"]')!.hidden, 'zuerst wandert der Antrag').toBe(true);
      const speichern = host.querySelector<HTMLButtonElement>('.br-kopf > [data-eintrag="speichern"] button')!;
      // Text in tb-text (blendet die Kompaktstufe aus), Symbol davor, Name in aria-label und title
      expect(speichern.querySelector(':scope > .tb-text')!.textContent).toBe('Speichern');
      expect(speichern.querySelector(':scope > svg.symbol')).not.toBeNull();
      expect(speichern.getAttribute('aria-label')).toBe('Speichern');
      expect(speichern.title).toContain('Strg+S');
    } finally {
      breite.mockRestore();
    }
  });

  it('Sammelmarke: mehrere Warnungen kurz „N Warnungen“, vorgelesen „N Warnungen zum Rechtsstand“; eine Warnung wörtlich (ohne tb-text – kein Symbol)', () => {
    // fester Rechtsstand: eine Norm geprüft, eine nicht abrufbar, die übrigen nie geprüft → zwei Warnungen
    const s = useBaurecht.getState();
    const [geprueft, fehlt] = s.paket.module
      .filter((m) => m.ebene === 'bund')
      .flatMap((m) =>
        Object.entries(m.normen)
          .filter(([, d]) => d.quelle.art !== 'verweis')
          .map(([n]) => `${m.id}/${n}`),
      );
    const texte = { [geprueft]: { fassung: null, geprueft: '2026-11-14T08:00:00Z' }, [fehlt]: { fassung: null, fehler: 'nicht erreichbar' } };
    const mehrere = render([], false, undefined, undefined, texte).querySelector<HTMLButtonElement>('[data-eintrag="warnungen"] button')!;
    expect(mehrere.title.split(' · ')).toEqual([expect.stringMatching(/^\d+ nie geprüft$/), '1 nicht abrufbar']);
    expect(mehrere.textContent).toBe('2 Warnungen');
    expect(mehrere.getAttribute('aria-label')).toBe('2 Warnungen zum Rechtsstand');
    expect(mehrere.querySelector('.tb-text')).toBeNull();
    act(() => root?.unmount());
    document.body.innerHTML = '';
    // ohne Prüfstand: genau eine Warnung, wörtlich und ohne eigenen Namen
    const eine = render().querySelector<HTMLButtonElement>('[data-eintrag="warnungen"] button')!;
    expect(eine.title).toBe('Rechtsstand noch nicht geprüft');
    expect(eine.textContent).toBe('Rechtsstand noch nicht geprüft');
    expect(eine.hasAttribute('aria-label')).toBe(false);
  });

  /** neues Projekt: weder Gemeindeschlüssel noch Koordinaten */
  const neuesOhneAlles = () => {
    const s = useBaurecht.getState();
    useBaurecht.setState({ project: { ...s.project!, meta: createProject().meta } });
  };
  const einzeln = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-eintrag="modul-marken"] .br-kopf-marken:not(.br-marken-gesammelt) > .marke')];

  it('ohne Gemeindeschlüssel EINE Marke „Gemeindeschlüssel fehlt“ – die Ebenen stehen im Tooltip, ein Klick führt zur Angabe', () => {
    const host = render([], false, undefined, neuesOhneAlles, {}, {});
    expect(einzeln(host).map((m) => m.textContent)).toEqual(['Keine Koordinaten', 'Gemeindeschlüssel fehlt']);
    const marke = einzeln(host)[1];
    expect(marke.title).toContain('Regelmodule für Land, Kreis und Gemeinde');
    act(() => marke.click());
    expect(useBaurecht.getState().fokus).toBe('lage.ags');
  });

  it('Marken nach Platz statt nach fester Breite: erst werden die Warnungen gesammelt, dann auch die Marken zu Gemeinde und Lage; mehr Platz löst sie wieder auf', () => {
    let platz = 2000;
    const bedarf = { 'br-marken-0': 1660, 'br-marken-1': 1150, 'br-marken-2': 900 };
    const breiten = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => platz);
    const inhalt = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return Math.max(platz, Object.entries(bedarf).find(([k]) => this.classList.contains(k))?.[1] ?? 0);
    });
    try {
      const aufrufe: string[] = [];
      let host: HTMLElement;
      const stufe = (breite: number) => {
        platz = breite;
        act(() => root?.unmount());
        document.body.innerHTML = '';
        host = render(aufrufe, false, undefined, neuesOhneAlles, {}, {});
        return [...host.querySelector('.br-kopf')!.classList].find((k) => k.startsWith('br-marken-'));
      };
      expect(stufe(1920)).toBe('br-marken-0');
      expect(stufe(1600)).toBe('br-marken-1');
      expect(stufe(1200)).toBe('br-marken-1');
      expect(stufe(1100)).toBe('br-marken-2');
      // das Messen hinterlässt nichts
      expect(host!.querySelector('.br-misst-voll')).toBeNull();
      expect(host!.querySelector<HTMLElement>('[data-eintrag="antrag"]')!.hidden).toBe(false);
      const marke = host!.querySelector<HTMLButtonElement>('.br-marken-gesammelt button')!;
      expect(marke.textContent).toBe('2 Hinweise');
      expect(marke.getAttribute('aria-label')).toBe('2 Hinweise zu Gemeinde und Lage');
      klick(marke);
      expect(punkte().map((p) => p.textContent)).toEqual(['Keine Koordinaten', 'Gemeindeschlüssel fehlt']);
      act(() => punkte()[0].click());
      expect(aufrufe).toEqual(['lage']);
      expect(stufe(1920)).toBe('br-marken-0');
    } finally {
      breiten.mockRestore();
      inhalt.mockRestore();
    }
  });

  it('Stufenwechsel beim Verkleinern und Vergrößern: der Fokus geht auf das sichtbare Gegenstück, nicht verloren', () => {
    let platz = 1920;
    const bedarf = { 'br-marken-0': 1660, 'br-marken-1': 1150, 'br-marken-2': 900 };
    const breiten = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => platz);
    const inhalt = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return Math.max(platz, Object.entries(bedarf).find(([k]) => this.classList.contains(k))?.[1] ?? 0);
    });
    const beobachter = new Set<() => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private f: () => void) {}
        observe() {
          beobachter.add(this.f);
        }
        unobserve() {}
        disconnect() {
          beobachter.delete(this.f);
        }
      },
    );
    try {
      const host = render([], false, undefined, neuesOhneAlles, {}, {});
      const aufBreite = (b: number) => {
        platz = b;
        act(() => [...beobachter].forEach((f) => f()));
      };
      const sammel = host.querySelector<HTMLElement>('.br-marken-gesammelt button')!;
      const [erste, zweite] = einzeln(host);
      const kopf = host.querySelector('.br-kopf')!;
      act(() => zweite.focus());
      // Stufe 1 lässt die einzelnen Marken stehen
      aufBreite(1200);
      expect(kopf.classList.contains('br-marken-1')).toBe(true);
      expect(document.activeElement).toBe(zweite);
      aufBreite(1100);
      expect(kopf.classList.contains('br-marken-2')).toBe(true);
      expect(document.activeElement).toBe(sammel);
      aufBreite(1200);
      expect(document.activeElement).toBe(erste);
      // Sammelmarke der Warnungen: einzeln sind sie keine Knöpfe – „Mehr“ öffnet dasselbe Menü
      act(() => host.querySelector<HTMLElement>('.br-warnungen-gesammelt button')!.focus());
      aufBreite(1920);
      expect(document.activeElement).toBe(host.querySelector('.werkzeugleiste-mehr > button'));
      // Fokus außerhalb der Marken bleibt, wo er ist
      const datei = host.querySelector<HTMLElement>('[data-eintrag="einreichung"] input')!;
      act(() => datei.focus());
      aufBreite(1100);
      expect(document.activeElement).toBe(datei);
    } finally {
      vi.unstubAllGlobals();
      breiten.mockRestore();
      inhalt.mockRestore();
    }
  });
});
