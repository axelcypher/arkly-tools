// @vitest-environment happy-dom
import type { FunctionComponent } from 'react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { createProject } from '@core/model';
import { App } from './App';
import { KatalogDialog } from './components/KatalogDialog';
import { KostenDruck } from './components/KostenDruck';
import { leseKatalog } from './katalog';
import { katalogHinterlegen } from './katalogSpeicher';
import { setKosten, useKosten } from './store';
import { projekt, projektMitAnbau, projektMitKosten } from './testdaten';
import { einstiegsAktionen, farbschemaWechseln, stammdatenAendern } from '@core/ui/rauchtest';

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
  // ein offenes Menü schließen: sein Zustand ist global und überstünde sonst das Aushängen
  if (document.querySelector('[role="menu"]')) act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

/** Eingabe wie von Hand: Wert setzen und das Feld verlassen (die Felder übernehmen bei Fokusverlust) */
const eingabe = (el: HTMLInputElement, value: string) => {
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => el.blur());
};
const waehle = (el: HTMLSelectElement, value: string) =>
  act(() => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
const knopf = (host: Element, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text)) as HTMLButtonElement;
const kosten = () => useKosten.getState().project.kosten!;

describe('NUMIO', () => {
  it('Stammdaten öffnen und ändern, ohne die App zu wechseln', () => {
    useKosten.getState().load(projekt());
    const host = render(App);
    expect(stammdatenAendern(host, '7a')).toBe('Stammdaten des Projekts');
    expect(useKosten.getState().project.meta.bebauungsplan).toEqual({ nummer: '7a' });
  });

  it('Leerzustand: dieselben Aktionen wie in den anderen Apps (Q-5)', () => {
    useKosten.getState().load(createProject());
    expect(einstiegsAktionen(render(App))).toEqual(['Neues Projekt', 'Datei öffnen …']);
  });

  it('Farbschema wechselt sofort (Menü ◐)', () => {
    useKosten.getState().load(createProject());
    const host = render(App);
    expect(farbschemaWechseln(host, 'Dunkel')).toBe('dunkel');
    expect(farbschemaWechseln(host, 'Hell')).toBe('hell');
  });

  it('zeigt ohne Projekt den Einstieg; Druck und Export sind gesperrt', () => {
    useKosten.getState().load(createProject());
    const host = render(App);
    expect(host.querySelector('.pw-einstieg')?.textContent).toContain('IFC-Modell');
    expect(knopf(host, 'Kosten drucken').disabled).toBe(true);
    expect(knopf(host, 'Exportieren').getAttribute('aria-disabled')).toBe('true');
    expect(knopf(host, 'Exportieren').title).toBe('Erst Positionen anlegen');
    // „Kosten“ hätte auf der Einstiegskarte keine Wirkung
    expect(knopf(host.querySelector('[aria-label="Ansicht"]')!, 'Kosten').disabled).toBe(true);
    expect(knopf(host.querySelector('[aria-label="Ansicht"]')!, 'Kosten').title).toBe('Erst Projekt öffnen oder neu beginnen');
    // nichts zu speichern: „Speichern“ gesperrt, mit Grund
    const speichern = host.querySelector<HTMLButtonElement>('[data-eintrag="speichern"] button')!;
    expect(speichern.disabled).toBe(true);
    expect(speichern.title).toBe('Erst Projekt öffnen oder neu beginnen');
  });

  it('Werkzeugleiste: Datei | Speichern | Verlauf | Ansicht … Exportieren, Drucken; seltene Dateibefehle im Menü „Datei“', () => {
    useKosten.getState().load(projektMitKosten());
    const host = render(App);
    const leiste = host.querySelector<HTMLElement>('.toolbar.werkzeugleiste')!;
    expect(leiste.getAttribute('aria-label')).toBe('Werkzeugleiste');
    const knoepfe = [...leiste.querySelectorAll<HTMLButtonElement>(':scope > [data-eintrag] button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(knoepfe).toEqual(['Datei', 'Speichern', 'Rückgängig', 'Wiederholen', 'Kosten', 'Mengen prüfen', 'Exportieren', 'Kosten drucken …']);
    // der Kennwertkatalog steht nur noch im Kopf der Positionen (kein doppelter Einstieg)
    expect(leiste.textContent).not.toContain('Kennwertkatalog');
    expect(knopf(host, 'Kosten drucken').className).toContain('primary');
    // ungespeicherte Änderungen: Punkt an „Speichern“, auch im Namen
    const speichern = leiste.querySelector<HTMLButtonElement>('[data-eintrag="speichern"] button')!;
    expect(speichern.className).not.toContain('ungespeichert');
    act(() => useKosten.getState().update((p) => setKosten(p, { mwst: 7 })));
    expect(speichern.className).toContain('ungespeichert');
    expect(speichern.getAttribute('aria-label')).toBe('Speichern – ungespeicherte Änderungen');
    expect(speichern.title).toContain('ungespeicherte Änderungen');
    // Menü „Datei“: Neu, Öffnen …, Trenner, IFC aktualisieren … (im Browser ohne „Speichern unter …“)
    act(() => knopf(leiste, 'Datei').click());
    const punkte = [...document.querySelectorAll<HTMLElement>('[role="menu"] > [role]')].map((p) => (p.getAttribute('role') === 'separator' ? '—' : p.textContent));
    expect(punkte).toEqual([
      expect.stringContaining('Neu'),
      expect.stringContaining('Öffnen …'),
      '—',
      expect.stringContaining('IFC aktualisieren …'),
      '—',
      expect.stringContaining('Exportieren'),
      expect.stringContaining('Drucken …'),
      '—',
      expect.stringContaining('Einstellungen …'),
    ]);
    expect(document.querySelector('[role="menu"] [aria-keyshortcuts]')?.getAttribute('aria-keyshortcuts')).toBe('Control+N');
    // mit Gebäude ist „IFC aktualisieren …“ frei
    const ifc = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].find((p) => p.textContent?.startsWith('IFC aktualisieren'))!;
    expect(ifc().getAttribute('aria-disabled')).toBeNull();
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    // Gegenprobe: ohne Gebäude gesperrt, mit Grund
    act(() => useKosten.getState().load(createProject()));
    act(() => knopf(host.querySelector('.toolbar.werkzeugleiste')!, 'Datei').click());
    expect(ifc().getAttribute('aria-disabled')).toBe('true');
    expect(ifc().textContent).toContain('Erst Gebäude öffnen');
  });

  it('Kartenlayout: vier benannte Karten, genau ein Hauptbereich, „?“ gehört nicht zum Namen der Karte', () => {
    useKosten.getState().load(projektMitKosten());
    const host = render(App);
    const karten = [...host.querySelectorAll<HTMLElement>('.flaeche .karte')];
    const name = (k: HTMLElement) => document.getElementById(k.getAttribute('aria-labelledby')!)?.textContent;
    expect(karten.map(name)).toEqual(['Grundlagen', 'Mengen', 'Positionen', 'Kostenschätzung']);
    // „?“ steht hinter der Überschrift, nicht in ihr
    expect(karten[0].querySelector('.karte-titel button')).not.toBeNull();
    expect(karten[0].querySelector('h2 button')).toBeNull();
    // ein main: die rechte Spalte mit Positionen und Übersicht
    const haupt = host.querySelectorAll('main');
    expect(haupt).toHaveLength(1);
    expect(haupt[0].textContent).toContain('Positionen');
    expect(haupt[0].textContent).not.toContain('Grundlagen');
  });

  it('zeigt Mengen aus dem Projekt, Positionen je Kostengruppe und die Übersicht', () => {
    useKosten.getState().load(projektMitKosten());
    const host = render(App);
    const text = host.textContent ?? '';
    expect(text).not.toContain('Projekt oder IFC öffnen');
    expect(text).toContain('Kostenschätzung');
    expect(text).toContain('1.642.500 €');
    expect(text).toContain('1.954.575 €');
    // abgeleitete BGF als Vorgabe im Mengenfeld
    expect((host.querySelector('.ko-menge input') as HTMLInputElement).placeholder).toBe('540,00');
    expect(host.querySelectorAll('.ko-pos tr.gruppe')).toHaveLength(4);
    expect(host.querySelectorAll('.ko-pos tbody tr:not(.gruppe)')).toHaveLength(5);
  });

  it('Gliederung anlegen, Kennwert eintragen, Menge festlegen, Position ausschalten und löschen', () => {
    useKosten.getState().load(projekt());
    const host = render(App);
    // seltene Varianten stehen im Menü „Weitere …“ neben dem Knopf „Position hinzufügen“
    act(() => knopf(host, 'Weitere …').click());
    const punkt = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')].find((b) => b.textContent?.startsWith('Gliederung 1. Ebene'))!;
    act(() => punkt.click());
    expect(kosten().positionen.map((p) => p.kg)).toEqual(['300', '400', '500', '700']);
    expect(host.textContent).toContain('Kennwert fehlt');

    // Kennwert „Mittel“ der KG 300
    const zeile = () => host.querySelectorAll('.ko-pos tbody tr:not(.gruppe)')[0];
    eingabe(zeile().querySelectorAll('.ko-kw input')[1] as HTMLInputElement, '1800');
    expect(kosten().positionen[0].mittel).toBe(1800);
    expect(zeile().textContent).toContain('972.000 €');

    // BGF von Hand festlegen und wieder freigeben
    const bgf = () => host.querySelector('.ko-menge input') as HTMLInputElement;
    eingabe(bgf(), '500');
    expect(kosten().mengen).toEqual({ bgf: 500 });
    expect(zeile().textContent).toContain('900.000 €');
    eingabe(bgf(), '');
    expect(kosten().mengen).toBeUndefined();

    // Bezug umstellen: Prozent bekommt die übliche Grundlage
    waehle(zeile().querySelector('select') as HTMLSelectElement, 'prozent');
    expect(kosten().positionen[0]).toMatchObject({ bezug: 'prozent', basis: ['300', '400'] });
    act(() => useKosten.getState().undo());

    // ausschalten und löschen
    act(() => (zeile().querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(kosten().positionen[0].aus).toBe(true);
    act(() => (zeile().querySelector('button[aria-label$="entfernen"]') as HTMLButtonElement).click());
    expect(kosten().positionen.map((p) => p.kg)).toEqual(['400', '500', '700']);
    act(() => useKosten.getState().undo());
    expect(kosten().positionen).toHaveLength(4);
  });

  it('Stufe und Faktoren wirken auf die Übersicht; Stand festhalten und Vorher/Nachher', () => {
    useKosten.getState().load(projektMitKosten());
    const host = render(App);
    // die Stufenauswahl in der Karte „Grundlagen“ (über ihr Feld „Stufe“)
    const stufe = [...host.querySelectorAll<HTMLSelectElement>('.karte select')].find((s) => [...s.options].some((o) => o.value === 'berechnung'))!;
    waehle(stufe, 'berechnung');
    expect(kosten().stufe).toBe('berechnung');
    expect(host.textContent).toContain('Kostenberechnung');

    act(() => knopf(host, 'Stand festhalten').click());
    expect(kosten().staende).toHaveLength(1);
    expect(kosten().staende![0].gesamtNetto[1]).toBeCloseTo(1642500, 2);
    expect(host.textContent).toContain('Vorher/Nachher');

    eingabe(host.querySelector('.ko-menge input') as HTMLInputElement, '500');
    const text = host.textContent ?? '';
    expect(text).toContain('Geänderte Mengen: BGF 540,00 → 500,00 m²');
    expect(text).toContain('-115.200 €');
  });

  it('druckbare Kostenermittlung mit Übersicht, Positionen, Mengen und Kostenständen', () => {
    useKosten.getState().load(projektMitKosten());
    render(KostenDruck, { onClose: () => {} });
    // die Druckansicht hängt direkt unter der App
    const text = document.body.textContent ?? '';
    expect(text).toContain('Kostenschätzung nach DIN 276:2018-12 (LPh 2)');
    expect(text).toContain('Kosten-Test');
    expect(text).toContain('01.07.2026');
    expect(text).toContain('Gesamt brutto');
    expect(text).toContain('1.954.575 €');
    expect(text).toContain('2.856 €/m² BGF');
    expect(text).toContain('% von KG 300 + 400');
    expect(text).toContain('Brutto-Grundfläche');
    // keine Wohnfläche im Projekt: Mengen ohne Wert erscheinen nicht
    expect(text).not.toContain('Wohnfläche');
    expect(text).toContain('Verfasser/in');
  });

  it('öffnet Druck, Export-Dialog (Datei ▸ Exportieren ▸ Excel …) und Kennwertkatalog', () => {
    useKosten.getState().load(projektMitKosten());
    const host = render(App);
    act(() => knopf(host, 'Kosten drucken').click());
    expect(host.querySelector('.ko-report')).not.toBeNull();
    act(() => knopf(host.querySelector('.ko-report')!, 'Schließen').click());
    act(() => knopf(host, 'Datei').click());
    const punkt = (t: string) => [...document.querySelectorAll<HTMLButtonElement>('.menue [role="menuitem"]')].find((b) => b.textContent?.trim().startsWith(t))!;
    act(() => punkt('Exportieren').click());
    act(() => punkt('Excel …').click());
    expect(host.querySelector('.modal-titel, .modal h2')?.textContent ?? host.textContent).toContain('Excel-Export');
    // Vorlagen-Knöpfe erst bei „Eigene Vorlage“
    expect(host.textContent).not.toContain('Muster-Vorlage herunterladen');
    act(() => host.querySelectorAll<HTMLInputElement>('.modal input[type="radio"]')[1].click());
    expect(host.textContent).toContain('Muster-Vorlage herunterladen');
    act(() => knopf(host, 'Abbrechen').click());
    act(() => knopf(host, 'Kennwertkatalog').click());
    expect(host.textContent).toContain('Katalog laden');
  });

  it('Kennwertkatalog: aus dem Projekt erstellen, Einträge wählen und als Positionen übernehmen', async () => {
    useKosten.getState().load(projekt());
    await katalogHinterlegen(
      leseKatalog('# Name: Büro\n# Stand: 1/2026\n# Index: 130\nKG;Bezeichnung;Bezug;Grundlage;von;Mittel;bis\n300;Bauwerk;BGF;;1500;1800;2100\n700;Nebenkosten;%;300+400;;20;', 'k.csv'),
    );
    let zu = false;
    const host = render(KatalogDialog, { onClose: () => (zu = true) });
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(host.textContent).toContain('Büro · Stand: 1/2026 · Baupreisindex 130 · 2 Einträge');
    expect(knopf(host, 'Als Positionen übernehmen').disabled).toBe(true);
    act(() => (host.querySelector('thead input[type="checkbox"]') as HTMLInputElement).click());
    act(() => knopf(host, 'Als Positionen übernehmen (2)').click());
    expect(zu).toBe(true);
    expect(kosten().positionen.map((p) => [p.kg, p.mittel, p.quelle])).toEqual([
      ['300', 1800, 'Büro, 1/2026'],
      ['700', 20, 'Büro, 1/2026'],
    ]);
    expect(kosten().katalog).toEqual({ name: 'Büro', stand: '1/2026' });
    expect(kosten().indexBasis).toBe(130);
  });
  it('Mengen prüfen: Grundrisse je Geschoss mit den Teilen der Menge und Rechenweg', () => {
    useKosten.getState().load(projektMitAnbau());
    const host = render(App);
    act(() => knopf(host, 'Mengen prüfen').click());
    // BGF: zwei Geschosse, drei Umrisse, Summe 245 m²
    expect(host.querySelector('.mv-bild h2')?.textContent).toBe('BGF – Brutto-Grundfläche: 245,00 m²');
    expect([...host.querySelectorAll('.mp-geschoss figcaption')].map((f) => f.textContent)).toEqual(['OG90,00 m²', 'EG155,00 m²']);
    expect(host.querySelectorAll('.mp-teil')).toHaveLength(3);
    expect([...host.querySelectorAll('.mp-wert')].map((t) => t.textContent).sort()).toEqual(['135,00', '20,00', '90,00']);
    const zeilen = () => [...host.querySelectorAll('.mv-rechenweg tbody tr')];
    expect(zeilen().map((z) => z.textContent)).toEqual(['EGHaus (R)135,00', 'EGAnbau (R)20,00', 'OGStaffelgeschoss (R)90,00', 'Summe = BGF245,00']);

    // Zeile unter dem Mauszeiger hebt die Fläche im Grundriss hervor
    act(() => zeilen()[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    expect(host.querySelectorAll('.mp-teil.aktiv')).toHaveLength(1);
    expect(host.querySelector('.mp-teil.aktiv title')?.textContent).toBe('Anbau (R): 20,00\nKlick: abwählen');

    // Teil abwählen: zählt nicht mehr, die Auswahl steht im Projekt; „Standard“ setzt zurück
    act(() => (zeilen()[1].querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(host.querySelector('.mv-bild h2')?.textContent).toBe('BGF – Brutto-Grundfläche: 225,00 m²');
    expect(kosten().teile).toEqual({ [`bgf-${useKosten.getState().project.storeys[0].shapes[1].id}`]: false });
    expect(zeilen()[1].className).toContain('mv-aus');
    expect(host.querySelectorAll('.mp-teil.aus')).toHaveLength(1);
    expect(host.querySelector('.mv-auswahl')?.textContent).toContain('2 von 3 Teilen zählen');
    // im Grundriss wieder anwählen
    act(() => (host.querySelector('.mp-teil.aus') as SVGGElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(host.querySelector('.mv-bild h2')?.textContent).toBe('BGF – Brutto-Grundfläche: 245,00 m²');
    expect(kosten().teile).toBeUndefined();
    act(() => knopf(host.querySelector('.mv-auswahl')!, 'Keine').click());
    expect(host.querySelector('.mv-bild h2')?.textContent).toBe('BGF – Brutto-Grundfläche: 0,00 m²');
    act(() => knopf(host.querySelector('.mv-auswahl')!, 'Standard').click());
    expect(kosten().teile).toBeUndefined();

    // Gründungsfläche: nur das EG zählt, das OG bleibt als Bezug stehen
    const menge = (kurz: string) => [...host.querySelectorAll('.mv-liste tbody tr')].find((z) => z.querySelector('strong')?.textContent === kurz) as HTMLElement;
    act(() => menge('GRF').click());
    expect([...host.querySelectorAll('.mp-geschoss figcaption')].map((f) => f.textContent)).toEqual(['OGzählt nicht', 'EG155,00 m²']);
    expect(host.querySelectorAll('.mp-geschoss.leer .mp-umriss')).toHaveLength(1);

    // Nutzungsfläche: ein Raum zählt, die anderen sind nur Linien
    act(() => menge('NUF').click());
    expect(host.querySelectorAll('.mp-teil')).toHaveLength(1);
    expect(host.querySelectorAll('.mp-raum')).toHaveLength(3);
    expect(zeilen()[0].textContent).toBe('EG0.1 Wohnen · NUF 125,76');
  });

  it('Mengen prüfen: Außenwand und Dach öffnen im 3D-Modell und lassen sich im Grundriss zeigen', async () => {
    useKosten.getState().load(projektMitAnbau());
    const host = render(App);
    // Einstieg über das Kürzel in der Kostenansicht
    const awf = [...host.querySelectorAll('.ko-mengen button.link')].find((b) => b.textContent === 'AWF') as HTMLButtonElement;
    await act(async () => awf.click());
    expect(host.querySelector('.mv-bild h2')?.textContent).toBe('AWF – Außenwandfläche: 307,63 m²');
    expect(host.querySelector('.mv-bild .karte-aktionen .segment button[aria-pressed="true"]')?.textContent).toBe('3D-Modell');
    expect(host.querySelectorAll('.mp-geschoss')).toHaveLength(0);
    expect(host.querySelector('.mv-rechenweg tbody tr')?.textContent).toContain('ohne 1 Abschnitt an anderen Umrissen');
    // im Grundriss: Wände als Kanten
    act(() => knopf(host.querySelector('.mv-bild .karte-aktionen .segment')!, 'Grundrisse').click());
    expect(host.querySelectorAll('.mp-teil.kanten')).toHaveLength(3);

    // festgelegte Menge: Hinweis, dass das Bild die abgeleitete Menge zeigt
    act(() => useKosten.getState().update((p) => ({ ...p, kosten: { positionen: [], mengen: { awf: 300 } } })));
    expect(host.querySelector('.mv-bild .warning')?.textContent).toContain('festgelegte Wert 300,00 m²');
    expect(host.querySelector('.mv-bild .warning')?.textContent).toContain('abgeleitete Menge 307,63');
  });
});
