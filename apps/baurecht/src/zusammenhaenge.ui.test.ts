// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile, writeArchive } from '@core/archive';
import { projektdateiRoh } from '@core/projektdatei';

const { App } = await import('./App');
const { beispielOap, beispielProjekt } = await import('./beispiel.test');
const { useBaurecht } = await import('./store');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 20000 });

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
const knopf = (host: ParentNode, text: string | RegExp) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? '')));
/** Text ohne geschützte Leerzeichen (nb() hält Fundstellen zusammen) */
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\u00a0/g, ' ');
const dialog = () => document.querySelector<HTMLElement>('.br-zh-dialog');
/** Abzweig nach seinem Namen („Wenn: …“) */
const zweig = (name: string) => [...dialog()!.querySelectorAll<HTMLElement>('.br-zh-zweig')].find((z) => z.querySelector('.br-zh-kante-art')?.textContent === `Wenn: ${name}`)!;

describe('Zusammenhänge', () => {
  beforeEach(() => {
    const bytes = beispielOap();
    useBaurecht.getState().projektSetzen({ art: 'datei', name: 'EFH.oap', bytes }, readProjectFile(bytes), projektdateiRoh(bytes));
  });
  afterEach(() => {
    act(() => root?.unmount());
    document.body.innerHTML = '';
  });

  it('Kopf öffnet den Dialog: Fragen links, Pfad mit Abzweigen; der Zweig nach den Angaben ist in Worten markiert', () => {
    const host = render();
    act(() => knopf(host, 'Zusammenhänge …')!.click());
    const d = dialog()!;
    expect(d.getAttribute('role')).toBe('dialog');
    expect(d.querySelector('.modal-kopf')?.textContent).toBe('Zusammenhänge');
    const fragen = [...d.querySelectorAll<HTMLButtonElement>('.br-zh-frage-knopf')];
    expect(fragen.length).toBeGreaterThanOrEqual(2);
    expect(fragen.filter((f) => f.getAttribute('aria-current') === 'true')).toHaveLength(1);
    // Beispiel: vereinfachtes Verfahren → der Zweig zur Baugenehmigung gilt, die Freistellung nicht
    act(() => [...d.querySelectorAll<HTMLButtonElement>('.br-zh-frage-knopf')].find((f) => /Prüfsachverständigen für Brandschutz/.test(f.textContent ?? ''))!.click());
    expect(text(zweig('Baugenehmigungsverfahren (auch vereinfacht)'))).toContain('gilt nach den Angaben');
    expect(zweig('Baugenehmigungsverfahren (auch vereinfacht)').classList).toContain('br-zh-zweig-gilt');
    expect(text(zweig('Genehmigungsfreistellung'))).toContain('gilt nach den Angaben nicht');
    // Fundstelle, Verbindlichkeit und Ergebnis stehen als Text da
    expect(text(d)).toContain('§ 63 Abs. 6 Satz 2 BauO NRW');
    expect([...d.querySelectorAll('.br-zh-stufe')].map((s) => s.textContent)).toContain('Gesetz');
    expect(text(d)).toContain('Spätestens bei Baubeginn');
    // anderes Verfahren: der andere Zweig gilt
    act(() => useBaurecht.getState().merkmalSetzen('Verfahren', 'Genehmigungsfreistellung'));
    expect(zweig('Genehmigungsfreistellung').classList).toContain('br-zh-zweig-gilt');
    expect(zweig('Baugenehmigungsverfahren (auch vereinfacht)').classList).toContain('br-zh-zweig-nicht');
    // Verfahren offen: beide offen, mit der Angabe, die entscheidet
    act(() => useBaurecht.getState().merkmalSetzen('Verfahren', ''));
    expect(text(zweig('Genehmigungsfreistellung'))).toMatch(/offen – entscheidet: .*Verfahren/);
  });

  it('Quellen außerhalb des Pakets: Norm mit Fundstelle und Aussage, ohne Normtext; Schließen beendet den Dialog', () => {
    const host = render();
    act(() => useBaurecht.getState().zusammenhangZeigen('nw/deckenoeffnung-flaeche-nutzungseinheit'));
    const d = dialog()!;
    expect(d.querySelector('#br-zh-frage')?.textContent).toMatch(/Deckenöffnung/);
    const din = [...d.querySelectorAll<HTMLElement>('.br-zh-quelle')].find((k) => /DIN 277/.test(k.textContent ?? ''))!;
    expect(din.querySelector('.br-zh-stufe')?.textContent).toBe('Norm');
    expect(text(din)).toContain('6.1 Buchstabe e');
    expect(knopf(din, /Quelle öffnen/)).toBeTruthy();
    // Kanten in Worten
    expect([...d.querySelectorAll('.br-zh-kante-art')].map((k) => k.textContent)).toEqual(expect.arrayContaining(['Begriff bestimmt in', 'verweist auf', 'ergibt']));
    act(() => knopf(d, 'Schließen')!.click());
    expect(dialog()).toBeNull();
    expect(useBaurecht.getState().zusammenhang).toBeNull();
    expect(host.querySelector('.br-kopf')).toBeTruthy();
  });

  it('Einzelheiten eines Paragrafen nennen seine Zusammenhänge; der Chip öffnet genau diesen', () => {
    const host = render();
    act(() => useBaurecht.getState().waehlen('nw/bauo-nrw/31'));
    const abschnitt = [...host.querySelectorAll('.br-detail section')].find((s) => s.querySelector('h3')?.textContent === 'Zusammenhänge')!;
    expect(abschnitt).toBeTruthy();
    const chips = [...abschnitt.querySelectorAll<HTMLButtonElement>('.br-chip-knopf')];
    expect(chips.map((c) => text(c))).toEqual(['Welche Fläche zählt bei der Deckenöffnung innerhalb einer Nutzungseinheit bis 400 m²?']);
    act(() => chips[0].click());
    expect(useBaurecht.getState().zusammenhang).toBe('nw/deckenoeffnung-flaeche-nutzungseinheit');
    expect(dialog()!.querySelector('#br-zh-frage')?.textContent).toMatch(/Deckenöffnung/);
    // aus dem Pfad zurück zum Paragrafen in der Prüfung: schließt den Dialog und wählt ihn
    act(() => knopf(dialog()!, 'Zum Paragrafen in der Prüfung')!.click());
    expect(dialog()).toBeNull();
    expect(useBaurecht.getState().auswahl).toBe('nw/bauo-nrw/31');
    // ein Paragraf ohne Zusammenhang hat keinen solchen Abschnitt
    act(() => useBaurecht.getState().waehlen('nw/bauo-nrw/4'));
    expect([...host.querySelectorAll('.br-detail section h3')].some((h) => h.textContent === 'Zusammenhänge')).toBe(false);
  });
});

describe('Zusammenhänge ohne Land', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => root?.unmount());
    document.body.innerHTML = '';
  });

  it('Projekt ohne Gemeindeschlüssel öffnet ohne Darstellungsfehler; Abzweige über Bausteine des Landes bleiben offen', () => {
    // PLZ ohne Gemeindemodul: kein Gemeindeschlüssel, aktiv ist nur der Bund – der Dialog zeigt alle Zusammenhänge,
    // deren Abzweige Bausteine des Landes nennen (früher: „Baustein … unbekannt“ schon beim Öffnen des Projekts)
    const p = beispielProjekt();
    p.meta.adresse = { strasse: 'Musterweg 1', plz: '10115', ort: 'Musterstadt' };
    p.meta.koordinaten = undefined;
    const bytes = writeArchive(p, { app: 'Baurecht' });
    const fehler = vi.spyOn(console, 'error').mockImplementation(() => {});
    useBaurecht.getState().projektSetzen({ art: 'datei', name: 'Ohne Land.oap', bytes }, readProjectFile(bytes), projektdateiRoh(bytes));
    const host = render();
    expect(host.querySelector('.br-kopf')).toBeTruthy();
    act(() => useBaurecht.getState().zusammenhangZeigen('nw/brandschutz-bescheinigung-zeitpunkt'));
    expect(text(zweig('Baugenehmigungsverfahren (auch vereinfacht)'))).toMatch(/offen/);
    expect(fehler).not.toHaveBeenCalled();
  });

  it('Kontext der Abzweige: Bausteine aller Module, die der aktiven haben Vorrang', async () => {
    const { kontextFuer } = await import('./components/Zusammenhaenge');
    const k = kontextFuer(
      { merkmale: {}, fakten: {}, einreichung: '2026-12-01', heute: '2026-12-01', bausteine: { a: { immer: true } } },
      {
        module: [{ bausteine: { a: { nie: true }, b: { nie: true } } }, { bausteine: undefined }] as never,
      },
    );
    expect(k.bausteine).toEqual({ a: { immer: true }, b: { nie: true } });
  });
});

describe('Zusammenhänge im Druck', () => {
  it('hell gedruckt wird auch im dunklen Schema: die Papierfarben gelten nur, während gedruckt wird', () => {
    render();
    act(() => useBaurecht.getState().zusammenhangZeigen(''));
    const hell = () => document.querySelector('.br-zh-dialog')!.classList.contains('papier-hell');
    expect(hell()).toBe(false);
    window.dispatchEvent(new Event('beforeprint'));
    expect(hell()).toBe(true);
    window.dispatchEvent(new Event('afterprint'));
    expect(hell()).toBe(false);
  });

  it('die Druckregel der App blendet den Dialog nicht aus', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8');
    expect(css).toContain('.br-app:has(.br-zh-dialog) > *:not(.modal-backdrop)');
    // base.css blendet im Druck alles unter .app außer .report-backdrop aus (mit !important) – der Hintergrund des
    // Dialogs muss dagegen mit !important sichtbar bleiben (im Browser geprüft: Playwright, Druckmedium, dunkles Schema)
    const base = readFileSync(join(import.meta.dirname, '../../../packages/core/src/ui/base.css'), 'utf8');
    expect(base).toMatch(/\.app > :not\(\.report-backdrop\) \{\s*display: none !important;/);
    expect(css).toMatch(/\.br-app:has\(\.br-zh-dialog\) > \.modal-backdrop \{[^}]*display: block !important;/);
  });
});
