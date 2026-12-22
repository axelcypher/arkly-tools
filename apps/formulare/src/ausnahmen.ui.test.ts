// @vitest-environment happy-dom
/**
 * Bewusst ausgenommene Angaben (Behörde verzichtet auf eine Pflichtangabe): in „Was fehlt noch?“ mit Begründung
 * ausnehmen, im Antrag der Projektdatei gespeichert, in Gliederung und Antragsdaten gezeigt, wieder aufnehmen.
 */
import { useEinstellungen } from '@core/ui/Einstellungen';
import { entwurfVerwerfen } from './einstellungsEntwurf';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { VORGABE_EXPORT } from './antrag';
import { VORGABE_MERKMALE } from '@core/bedingung';
import { useAntrag } from './antragStore';
import { SpeicherDateisystem } from './dateisystem';
import { cp1252Schreiben } from './forma/cp1252';
import { useAufgeklappt } from './components/ProjektUebersicht';
import { useFeldFilter } from './pruefen';
import { formulareKonfigNeuLaden } from './formulareKonfig';
import { useFormulare } from './store';
import { readProjectFile, writeArchive } from '@core/archive';
import { createProject, leereMeta } from '@core/model';
import { heuteIso } from '@core/datum';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MUSTER = new Uint8Array(readFileSync(path.resolve(__dirname, '__fixtures__/muster.frmsjf')));
const PROJEKT = 'Z:/Projekte/BS9 Musterstraße 9';
const OAP = `${PROJEKT}/Planung/Berechnungen/BS9.oap`;
const neueOap = () => {
  const p = createProject('Musterstraße 9');
  p.meta = { ...leereMeta(), projektcode: 'BS9' };
  return writeArchive(p);
};

let ds: SpeicherDateisystem;
let root: ReturnType<typeof createRoot> | null = null;

/** Ein Antrag im Abschnitt „formulare“ der Projektdatei (ohne Namen: der aktive) */
const antragIn = (name?: string) => {
  const a = readProjectFile(ds.dateien.get(OAP)!).formulare as { antraege?: Record<string, Record<string, unknown>> } | undefined;
  return a?.antraege?.[name ?? useAntrag.getState().projektdatei!.ansicht!];
};

beforeEach(async () => {
  localStorage.clear();
  await formulareKonfigNeuLaden();
  ds = new SpeicherDateisystem({ benutzer: 't.test', computer: 'HELEN', prozess: 4242 });
  ds.dateien.set('C:/FORMA/BS9/001-Muster.frmsjf', MUSTER);
  ds.dateien.set('C:/FORMA/BS9/sj_office.ini', cp1252Schreiben('[Allgemeines]\r\nText=Musterstraße 9\r\n\r\n'));
  ds.ordner.add(`${PROJEKT}/TÖB/BAUA`);
  ds.dateien.set(OAP, neueOap());
  useFormulare.setState({
    ds,
    projektordner: ['C:/FORMA'],
    ablageordner: ['Z:/Projekte'],
    projekte: [],
    projekt: null,
    formulare: [],
    sammel: null,
    offen: null,
    karte: null,
    haupt: 'formular',
    ablage: [],
    vorgabeAuswahl: ['*'],
    auswahl: {},
    verlaufOffen: false,
    gliederungOffen: true,
    profile: {},
    projektdaten: null,
    datei: null,
    dateiEntwuerfe: {},
    meldung: null,
    ansicht: 'felder',
    zuletzt: [],
    ordnerWahl: {},
    oapVorlage: 'Planung/Berechnungen/{nummer}.oap',
    stammdatenDialog: null,
    ordnerDialog: null,
  });
  useEinstellungen.setState({ offen: false });
  entwurfVerwerfen();
  useAntrag.setState({
    einstellungen: { ...VORGABE_EXPORT },
    katalog: [],
    vorlagen: [],
    merkmalDefinitionen: VORGABE_MERKMALE,
    ueberschreibungen: {},
    projektdatei: null,
    fassungen: [],
    dateien: [],
    quellen: {},
    formularInfo: {},
    dokumente: [],
    dokumenteFuer: null,
    projektStatus: {},
  });
  useAufgeklappt.setState({ offen: [] });
  useFeldFilter.setState({ filter: 'alle', suche: '' });
});
afterEach(() => {
  act(() => void window.dispatchEvent(new Event('blur')));
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const warte = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const knopf = (host: Element, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement;
const klick = async (el: HTMLElement) => {
  act(() => el.click());
  await warte();
};
const dialogMit = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find(
    (d) => (d.getAttribute('aria-label') ?? document.getElementById(d.getAttribute('aria-labelledby') ?? '')?.textContent) === name,
  ) ?? null;
const tippen = (el: HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const offeneZeilen = (host: Element) => [...host.querySelectorAll('.fo-pruef-zeile:not(.ausgenommen):not(.warnung)')].map((z) => z.querySelector('strong')!.textContent!);

/** die Rückfrage „„…“ wieder aufnehmen?“ */
const rueckfrage = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) =>
    (d.getAttribute('aria-label') ?? document.getElementById(d.getAttribute('aria-labelledby') ?? '')?.textContent ?? '').endsWith('wieder aufnehmen?'),
  )!;

/** Rückfrage „wieder aufnehmen?“ mit „Wieder aufnehmen“ bestätigen */
async function bestaetigeRueckfrage() {
  const d = rueckfrage();
  expect(d.textContent).toContain('Die Begründung wird gelöscht');
  await klick([...d.querySelectorAll('button')].find((b) => b.textContent === 'Wieder aufnehmen')!);
}

async function musterOffen(): Promise<HTMLElement> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
  await warte();
  for (const g of host.querySelectorAll<HTMLButtonElement>('.pa-gruppe-kopf[aria-expanded="false"]')) await klick(g);
  await klick(host.querySelector<HTMLButtonElement>('.pa-karte[data-projekt="BS9"]')!);
  await warte();
  await klick(knopf(host, '001-Muster'));
  act(() => useFeldFilter.getState().setFilter('offen'));
  await warte();
  return host;
}

describe('Pflichtangabe bewusst ausnehmen', () => {
  it('mit Begründung ausnehmen: zählt nicht mehr als offen, steht im Antrag der Projektdatei, lässt sich zurücknehmen', async () => {
    const host = await musterOffen();
    const vorher = offeneZeilen(host);
    expect(vorher.length).toBeGreaterThan(0);
    const titel = vorher[0];
    const zahlVorher = host.querySelector('.fo-gl-pruef-zahl')!.textContent!;
    const zeile = host.querySelector<HTMLElement>('.fo-pruef-zeile:not(.ausgenommen):not(.warnung)')!;

    // Dialog: ohne Begründung geht es nicht
    await klick(knopf(zeile, 'Ausnehmen …'));
    const dialog = dialogMit('Angabe bewusst ausnehmen')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain(titel);
    expect(dialog.textContent).toContain('Vordruck, Druck und PDF bleiben unverändert');
    const ausnehmen = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Ausnehmen')!;
    expect(ausnehmen.disabled).toBe(true);
    tippen(dialog.querySelector('textarea')!, '  Verzicht nach Abstimmung mit der Bauaufsicht Musterstadt am 02.12.2026  ');
    await warte();
    expect(ausnehmen.disabled).toBe(false);
    await klick(ausnehmen);
    expect(dialogMit('Angabe bewusst ausnehmen')).toBeNull();

    // nicht mehr offen, sondern unter „Bewusst ausgenommen“
    expect(offeneZeilen(host)).not.toContain(titel);
    expect(offeneZeilen(host)).toHaveLength(vorher.length - 1);
    const aus = host.querySelector('.fo-pruef-zeile.ausgenommen')!;
    expect(aus.querySelector('strong')!.textContent).toBe(titel);
    expect(aus.textContent).toContain('Verzicht nach Abstimmung mit der Bauaufsicht Musterstadt am 02.12.2026');
    expect(host.querySelector('.fo-pruefliste h2, .fo-pruefliste')!.textContent).toContain('1 bewusst ausgenommen');
    // Gliederung: einer weniger offen, „1 ausgenommen“
    const zahl = host.querySelector('.fo-gl-pruef-zahl')!.textContent!;
    expect(zahl).toContain('1 ausgenommen');
    expect(Number(/(\d+) offen/.exec(zahl)![1])).toBe(Number(/(\d+) offen/.exec(zahlVorher)![1]) - 1);

    // in der Projektdatei: im aktiven Antrag, je Formular und Angabe, mit Tag und Titel
    const gespeichert = antragIn()!.ausnahmen as Record<string, Record<string, { grund: string; am: string; titel?: string }>>;
    const je = gespeichert['001-Muster.frmsjf'];
    expect(Object.values(je)).toEqual([{ grund: 'Verzicht nach Abstimmung mit der Bauaufsicht Musterstadt am 02.12.2026', am: heuteIso(), titel }]);

    // Antragsdaten listen die Ausnahme – „Wieder aufnehmen“ nimmt sie zurück
    await klick(host.querySelectorAll<HTMLButtonElement>('.fo-daten .fo-eintrag-karte')[1]);
    const liste = host.querySelector('.pu-ausnahmen')!;
    expect(liste.textContent).toContain(titel);
    expect(liste.textContent).toContain('001-Muster');
    await klick(knopf(liste, 'Wieder aufnehmen'));
    await bestaetigeRueckfrage();
    expect(host.querySelector('.pu-ausnahmen')).toBeNull();
    expect(antragIn()!.ausnahmen).toBeUndefined();
  });

  it('in der Prüfliste wieder aufnehmen: die Angabe ist wieder offen', async () => {
    const host = await musterOffen();
    const titel = offeneZeilen(host)[0];
    await klick(knopf(host.querySelector('.fo-pruef-zeile')!, 'Ausnehmen …'));
    const dialog = dialogMit('Angabe bewusst ausnehmen')!;
    tippen(dialog.querySelector('textarea')!, 'Bauamt verzichtet');
    await warte();
    await klick([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Ausnehmen')!);
    expect(offeneZeilen(host)).not.toContain(titel);
    // mit Rückfrage – Abbrechen lässt die Ausnahme stehen
    await klick(knopf(host.querySelector('.fo-pruef-zeile.ausgenommen')!, 'Wieder aufnehmen'));
    await klick(knopf(rueckfrage(), 'Abbrechen'));
    expect(host.querySelector('.fo-pruef-zeile.ausgenommen')).not.toBeNull();
    await klick(knopf(host.querySelector('.fo-pruef-zeile.ausgenommen')!, 'Wieder aufnehmen'));
    await bestaetigeRueckfrage();
    expect(offeneZeilen(host)[0]).toBe(titel);
    expect(host.querySelector('.fo-pruef-zeile.ausgenommen')).toBeNull();
  });

  it('Esc im Begründungsfeld leert zuerst das Feld, erst das zweite Esc schließt den Dialog', async () => {
    const host = await musterOffen();
    await klick(knopf(host.querySelector('.fo-pruef-zeile')!, 'Ausnehmen …'));
    const feld = dialogMit('Angabe bewusst ausnehmen')!.querySelector('textarea')!;
    tippen(feld, 'Bauamt verzichtet');
    await warte();
    const esc = () => act(() => void feld.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    esc();
    await warte();
    expect(dialogMit('Angabe bewusst ausnehmen')).not.toBeNull();
    expect(feld.value).toBe('');
    esc();
    await warte();
    expect(dialogMit('Angabe bewusst ausnehmen')).toBeNull();
  });

  it('Projektdatei nicht lesbar: nichts gespeichert – der Dialog bleibt mit der Begründung offen', async () => {
    const host = await musterOffen();
    await klick(knopf(host.querySelector('.fo-pruef-zeile')!, 'Ausnehmen …'));
    const dialog = dialogMit('Angabe bewusst ausnehmen')!;
    tippen(dialog.querySelector('textarea')!, 'Bauamt verzichtet');
    await warte();
    ds.dateien.set(OAP, new Uint8Array([1, 2, 3]));
    await klick([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Ausnehmen')!);
    expect(dialogMit('Angabe bewusst ausnehmen')).not.toBeNull();
    expect(dialog.querySelector('textarea')!.value).toBe('Bauamt verzichtet');
    expect(host.querySelector('.fo-pruef-zeile.ausgenommen')).toBeNull();
  });

  it('eingereichter Antrag: Ausnehmen und Wieder aufnehmen sind gesperrt, der Store schreibt nichts', async () => {
    const host = await musterOffen();
    await klick(knopf(host.querySelector('.fo-pruef-zeile')!, 'Ausnehmen …'));
    const dialog = dialogMit('Angabe bewusst ausnehmen')!;
    tippen(dialog.querySelector('textarea')!, 'Bauamt verzichtet');
    await warte();
    await klick([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Ausnehmen')!);
    await act(() => useAntrag.getState().statusSetzen({ eingereicht: true, datum: '2026-12-01' }));
    await warte();
    const ausnehmen = knopf(host.querySelector('.fo-pruef-zeile:not(.ausgenommen):not(.warnung)')!, 'Ausnehmen …');
    expect(ausnehmen.disabled).toBe(true);
    expect(ausnehmen.title).toContain('eingereicht');
    expect(knopf(host.querySelector('.fo-pruef-zeile.ausgenommen')!, 'Wieder aufnehmen').disabled).toBe(true);
    const vorher = JSON.stringify(antragIn()!.ausnahmen);
    expect(await act(() => useAntrag.getState().ausnahmeSetzen('001-Muster.frmsjf', '0:x', { grund: 'x', am: '2026-12-02' }))).toBe(false);
    expect(JSON.stringify(antragIn()!.ausnahmen)).toBe(vorher);
  });

  it('vorhandene Schreibweise des Formularschlüssels bleibt: kein zweiter Eintrag für dasselbe Formular', async () => {
    const p = readProjectFile(ds.dateien.get(OAP)!);
    p.formulare = { antraege: { BAUA: { ausnahmen: { '001-MUSTER.frmsjf': { '0:alt': { grund: 'früher', am: '2026-11-30' } } } } } };
    ds.dateien.set(OAP, writeArchive(p));
    const host = await musterOffen();
    await klick(knopf(host.querySelector('.fo-pruef-zeile')!, 'Ausnehmen …'));
    const dialog = dialogMit('Angabe bewusst ausnehmen')!;
    tippen(dialog.querySelector('textarea')!, 'Bauamt verzichtet');
    await warte();
    await klick([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Ausnehmen')!);
    const gespeichert = antragIn('BAUA')!.ausnahmen as Record<string, Record<string, unknown>>;
    expect(Object.keys(gespeichert)).toEqual(['001-MUSTER.frmsjf']);
    expect(Object.keys(gespeichert['001-MUSTER.frmsjf'])).toHaveLength(2);
  });

  it('Abbrechen speichert nichts', async () => {
    const host = await musterOffen();
    await klick(knopf(host.querySelector('.fo-pruef-zeile')!, 'Ausnehmen …'));
    const dialog = dialogMit('Angabe bewusst ausnehmen')!;
    tippen(dialog.querySelector('textarea')!, 'doch nicht');
    await klick(knopf(dialog, 'Abbrechen'));
    expect(dialogMit('Angabe bewusst ausnehmen')).toBeNull();
    expect(host.querySelector('.fo-pruef-zeile.ausgenommen')).toBeNull();
    expect(antragIn()?.ausnahmen).toBeUndefined();
  });
});
