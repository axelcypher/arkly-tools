// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { aufmassSetzen, aufmassVon } from './abrechnung/aufmass';
import { aufmassAendernZurDatei } from './abrechnung/aufmassMitfuehren';
import { avaAus } from './avaDaten';
import { projektdateiRoh } from '@core/projektdatei';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import type { SpeicherDateien } from './dateien';
import { demoLaden } from './demo';
import { eigenSchreiben } from './format/eigen';
import { aslvNeu } from './format/aslv';
import type { Abschnitt, Lv, Position } from './lv/modell';
import { entferneElement, leeresLv, neuNummerieren, ozVoll, positionen } from './lv/modell';
import { inhaltKennzeichen } from './lv/vertrag';
import type { LvFormat } from './projekt';
import { aufmassOffen, useAva } from './store';

/** Aufmaßzeilen bleiben bei ihrer Position, wenn sich die OZ ändern: offen, gespeichert, verworfen, gescheitert */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const st = () => useAva.getState();
const fs = () => st().fs as SpeicherDateien;
const pos = (id: string, oz: string): Position => ({ id, art: 'position', oz, kurztext: id, langtext: [], einheit: 'm²', menge: null, positionsart: 'normal', preise: {} });
const lvMit = (...p: Position[]): Lv => ({ ...leeresLv('Test'), elemente: [{ id: 'A', art: 'abschnitt', oz: '01', kurztext: 'A', langtext: [], kinder: p } satisfies Abschnitt] });

const oeffnen = (pfad: string, format: LvFormat) => st().lvOeffnen('G8', { pfad, name: pfad, groesse: 0, geaendert: 0, archiv: false, format });
/** Kurztext der Position → Ansätze ihrer Aufmaßzeilen */
const zuordnung = (lv: Lv, a: ReturnType<typeof aufmassVon>) =>
  Object.fromEntries(
    positionen(lv).map((p) => [
      p.pos.kurztext,
      a.zeilen
        .filter((z) => z.oz === ozVoll(p.pfad, p.pos))
        .map((z) => z.ansatz)
        .join(),
    ]),
  );
const offen = () => zuordnung(st().lv!.lv, aufmassOffen(st().projekt!.ava.aufmasse, st().lv!));
const inDatei = async () => {
  const p = st().projekt!;
  return aufmassVon(avaAus(projektdateiRoh((await fs().lies(p.ordner, p.oap))!.daten).ava).aufmasse, 'G8', st().lv!.datei.pfad);
};
const schreibenScheitert = () => {
  const f = fs();
  const ersetzen = f.ersetzen;
  f.ersetzen = async () => {
    throw new Error('Netzlaufwerk weg');
  };
  return () => void (f.ersetzen = ersetzen);
};
const warteAuf = async (bis: () => unknown) => {
  for (let i = 0; i < 60 && !bis(); i++) await new Promise((r) => setTimeout(r, 5));
};
const vorneEinfuegen = (name = 'Neu') =>
  st().lvAendern((l) => {
    const [ab] = l.elemente as Abschnitt[];
    return { ...l, elemente: neuNummerieren([{ ...ab, kinder: [pos(name, '0090'), ...ab.kinder] }], l.ozMaske) };
  });
const laden = async (format: LvFormat) => {
  const lv = lvMit(pos('Estrich', '0010'), pos('Fliesen', '0020'));
  const pfad = `test.${format}`;
  fs().setze(st().projekt!.ordner, pfad, format === 'aslv' ? aslvNeu(lv) : eigenSchreiben(lv));
  await oeffnen(pfad, format);
  await st().avaAendern((ava) => ({
    ...ava,
    aufmasse: aufmassSetzen(ava.aufmasse, {
      gewerk: 'G8',
      lv: pfad,
      staende: [],
      zeilen: [
        { id: 'z1', oz: '01.0010', stand: 0, ansatz: '100' },
        { id: 'z2', oz: '01.0020', stand: 0, ansatz: '20' },
      ],
    }),
  }));
  return pfad;
};
const VORHER = { Estrich: '100', Fliesen: '20' };
const NACHHER = { Neu: '', ...VORHER };

beforeEach(() => demoLaden());

describe.each(['oalv', 'aslv'] as const)('Aufmaß bei neuen OZ (.%s)', (format) => {
  it('gehört sofort zur richtigen Position, nach dem Speichern und neuen Öffnen auch', async () => {
    const pfad = await laden(format);
    vorneEinfuegen();
    expect(offen()).toEqual(NACHHER);
    expect((await inDatei()).zeilen.map((z) => z.oz)).toEqual(['01.0010', '01.0020']);
    expect(await st().lvSpeichern()).toBe(true);
    expect(offen()).toEqual(NACHHER);
    expect((await inDatei()).zeilen.map((z) => z.oz)).toEqual(['01.0020', '01.0030']);
    // Rückgängig nach dem Speichern, wieder gespeichert
    st().lvRueckgaengig();
    expect(offen()).toEqual(VORHER);
    st().lvWiederholen();
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual(NACHHER);
  });

  it('LV ohne Speichern geschlossen: alles wie vorher', async () => {
    const pfad = await laden(format);
    vorneEinfuegen();
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual(VORHER);
  });

  it('LV-Datei nicht schreibbar: Hier und nach neuem Öffnen gelten die alten OZ, der nächste Versuch gelingt', async () => {
    const pfad = await laden(format);
    vorneEinfuegen();
    const wieder = schreibenScheitert();
    await expect(st().lvSpeichern()).rejects.toThrow('Netzlaufwerk weg');
    expect(offen()).toEqual(NACHHER);
    // noch einmal eingefügt, wieder gescheitert, nur etwas anderes geändert und gespeichert
    vorneEinfuegen('Neu 2');
    await expect(st().lvSpeichern()).rejects.toThrow('Netzlaufwerk weg');
    expect(offen()).toEqual({ 'Neu 2': '', ...NACHHER });
    const lv = st().lv!;
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual(VORHER);
    useAva.setState({ lv });
    wieder();
    expect(await st().lvSpeichern()).toBe(true);
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual({ 'Neu 2': '', ...NACHHER });
  });

  it('nach gescheitertem Speichern ohne die neuen OZ gespeichert: Die alten bleiben gültig', async () => {
    const pfad = await laden(format);
    vorneEinfuegen();
    const wieder = schreibenScheitert();
    await expect(st().lvSpeichern()).rejects.toThrow('Netzlaufwerk weg');
    wieder();
    st().lvRueckgaengig();
    st().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, bezeichnung: 'Anders' } }));
    expect(await st().lvSpeichern()).toBe(true);
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual(VORHER);
  });

  it('LV-Datei geschrieben, aber ein Fehler gemeldet: nach neuem Öffnen gelten die neuen OZ', async () => {
    const pfad = await laden(format);
    vorneEinfuegen();
    const f = fs();
    const ersetzen = f.ersetzen;
    f.ersetzen = async (...x) => {
      await ersetzen.apply(f, x);
      throw new Error('Antwort verloren');
    };
    await expect(st().lvSpeichern()).rejects.toThrow('Antwort verloren');
    f.ersetzen = ersetzen;
    expect(offen()).toEqual(NACHHER);
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual(NACHHER);
  });

  it('Projektdatei geschrieben, aber ein Fehler gemeldet: Der nächste Versuch verschiebt nicht doppelt', async () => {
    await laden(format);
    vorneEinfuegen();
    const echt = st().avaAendern;
    useAva.setState({
      avaAendern: async (...x) => {
        await echt(...x);
        throw new Error('Antwort verloren');
      },
    });
    await expect(st().lvSpeichern()).rejects.toThrow('Antwort verloren');
    useAva.setState({ avaAendern: echt });
    expect(offen()).toEqual(NACHHER);
    expect(await st().lvSpeichern()).toBe(true);
    expect(offen()).toEqual(NACHHER);
    expect((await inDatei()).zeilen.map((z) => z.oz)).toEqual(['01.0020', '01.0030']);
  });

  it('Projektdatei nicht schreibbar: Das LV wird nicht gespeichert', async () => {
    const pfad = await laden(format);
    const vorher = (await fs().lies(st().projekt!.ordner, pfad))!.daten;
    vorneEinfuegen();
    const echt = st().avaAendern;
    useAva.setState({ avaAendern: () => Promise.reject(new Error('gesperrt')) });
    await expect(st().lvSpeichern()).rejects.toThrow('gesperrt');
    useAva.setState({ avaAendern: echt });
    expect((await fs().lies(st().projekt!.ordner, pfad))!.daten).toEqual(vorher);
    expect(offen()).toEqual(NACHHER);
  });

  it('zwei Rechner: Der mit dem alten LV zeigt keine falsche Zuordnung und schreibt keine Zeile', async () => {
    const pfad = await laden(format);
    const alt = st().lv!;
    const altesProjekt = st().projekt!;
    // Rechner A
    vorneEinfuegen();
    await st().lvSpeichern();
    const dateiA = (await fs().lies(altesProjekt.ordner, pfad))!.daten;
    // Rechner B: noch das alte LV offen, holt die Projektdatei beim Zurückkehren ins Fenster
    useAva.setState({ lv: alt, projekt: altesProjekt });
    expect(offen()).toEqual(VORHER);
    await st().neuLaden();
    expect(offen()).not.toMatchObject({ Fliesen: '100' });
    await warteAuf(() => st().lv!.fremdGeaendert);
    expect(offen()).toEqual({ Estrich: '', Fliesen: '' });
    await expect(st().aufmassOzSchreiben((a) => ({ ...a, zeilen: [] }))).rejects.toThrow('anderen Rechner');
    // B nummeriert auf dem alten Stand neu: abgelehnt, bevor das Aufmaß andere OZ bekommt
    vorneEinfuegen('B');
    await expect(st().lvSpeichern()).rejects.toThrow('inzwischen geändert');
    expect((await fs().lies(altesProjekt.ordner, pfad))!.daten).toEqual(dateiA);
    expect((await inDatei()).zeilen.map((z) => z.oz)).toEqual(['01.0020', '01.0030']);
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual(NACHHER);
  });

  it('zwei Rechner: LV frisch geöffnet, Projekt noch mit dem alten Aufmaß im Speicher', async () => {
    const pfad = await laden(format);
    const altesProjekt = st().projekt!;
    vorneEinfuegen();
    await st().lvSpeichern();
    st().lvSchliessen();
    useAva.setState({ projekt: altesProjekt });
    await oeffnen(pfad, format);
    expect(offen()).toEqual(NACHHER);
  });

  it('zwei Rechner: Zeile, während der andere zwischen Projektdatei und LV-Datei ist – nachher sichtbar ohne Position, nicht falsch', async () => {
    const pfad = await laden(format);
    const alt = st().lv!;
    const f = fs();
    const ersetzen = f.ersetzen;
    // Rechner B schreibt genau dann eine Zeile zu „Fliesen“
    f.ersetzen = async (...x) => {
      f.ersetzen = ersetzen;
      await st().avaAendern((ava) => ({
        ...ava,
        aufmasse: aufmassSetzen(
          ava.aufmasse,
          aufmassAendernZurDatei(aufmassVon(ava.aufmasse, 'G8', pfad), inhaltKennzeichen(alt.bytes), (a) => ({ ...a, zeilen: [...a.zeilen, { id: 'b', oz: '01.0020', stand: 0, ansatz: '7' }] })),
        ),
      }));
      await ersetzen.apply(f, x);
    };
    vorneEinfuegen();
    expect(await st().lvSpeichern()).toBe(true);
    st().lvSchliessen();
    await oeffnen(pfad, format);
    expect(offen()).toEqual(NACHHER);
    expect((await inDatei()).zeilen.map((z) => z.oz)).toEqual(['01.0020', '01.0030', '01.0020 (ohne Position)']);
  });

  it('Zeile während eines Speicherns, das scheitert: Sie wartet darauf und wird abgelehnt', async () => {
    await laden(format);
    vorneEinfuegen();
    schreibenScheitert();
    const speichern = st().lvSpeichern();
    const zeile = st().aufmassOzSchreiben((a) => ({ ...a, zeilen: [...a.zeilen, { id: 'n', oz: '01.0010', stand: 0, ansatz: '7' }] }));
    await expect(speichern).rejects.toThrow('Netzlaufwerk weg');
    await expect(zeile).rejects.toThrow('ungespeicherte Ordnungszahlen');
    expect(offen()).toEqual(NACHHER);
  });
});

describe('Neue Aufmaßzeile bei ungespeicherten OZ', () => {
  let root: ReturnType<typeof createRoot> | null = null;
  let host: HTMLDivElement;
  const warte = async (bis: () => unknown, n = 60) => {
    for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
  };
  const klick = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
  const knopf = (in_: ParentNode, text: string) => [...in_.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text))!;
  const zeigen = async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    await act(() => {
      root = createRoot(host);
      root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'aufmass' }), createElement(MenueHost), createElement(RueckfrageHost)));
    });
  };
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
  });

  it('fragt nach dem Speichern und schreibt die Zeile erst danach zur neuen Position', async () => {
    await laden('oalv');
    await zeigen();
    await act(() => void vorneEinfuegen());
    await warte(() => host.querySelector('.ava-aufmass-zeilen')?.textContent?.includes('Neu'));
    await klick([...host.querySelectorAll('.ava-aufmass-zeilen tbody tr')].find((r) => r.textContent?.includes('Neu'))!);
    // abgelehnt: nichts geschrieben
    await klick(knopf(host.querySelector('.ava-aufmass-panel')!, 'Zeile'));
    await warte(() => document.querySelector('.modal'));
    expect(document.querySelector('.modal')!.textContent).toContain('LV zuerst speichern?');
    await klick(knopf(document.querySelector('.modal')!, 'Abbrechen'));
    await warte(() => !document.querySelector('.modal'));
    expect((await inDatei()).zeilen).toHaveLength(2);
    // gespeichert: die Zeile gehört zur neuen Position, die übrigen bleiben
    await klick(knopf(host.querySelector('.ava-aufmass-panel')!, 'Zeile'));
    await warte(() => document.querySelector('.modal'));
    await klick(knopf(document.querySelector('.modal')!, 'LV speichern'));
    await warte(() => aufmassVon(st().projekt!.ava.aufmasse, 'G8', 'test.oalv').zeilen.length === 3);
    expect((await inDatei()).zeilen.map((z) => z.oz)).toEqual(['01.0020', '01.0030', '01.0010']);
  });

  it('OZ einer Zeile ohne Position: Abbrechen setzt das Feld zurück, dieselbe Eingabe geht noch einmal; der Zusatz darf stehen bleiben', async () => {
    await laden('oalv');
    await zeigen();
    await act(() => void st().lvAendern((l) => ({ ...l, elemente: neuNummerieren(entferneElement(l.elemente, 'Estrich'), l.ozMaske) })));
    const feld = () => host.querySelector<HTMLInputElement>('input[aria-label="OZ der Zeile 1"]')!;
    await warte(feld);
    expect(feld().value).toBe('01.0010 (ohne Position)');
    const eingeben = (wert: string) =>
      act(() => {
        feld().focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld(), wert);
        feld().dispatchEvent(new Event('input', { bubbles: true }));
        feld().blur();
      });
    await eingeben('01.0010 (ohne Position) ');
    await warte(() => document.querySelector('.modal'));
    await klick(knopf(document.querySelector('.modal')!, 'Abbrechen'));
    await warte(() => !document.querySelector('.modal'));
    expect(feld().value).toBe('01.0010 (ohne Position)');
    await eingeben('01.0010 (ohne Position) ');
    await warte(() => document.querySelector('.modal'));
    await klick(knopf(document.querySelector('.modal')!, 'LV speichern'));
    await warte(() => !feld());
    expect(offen()).toEqual({ Fliesen: '100,20' });
  });

  it('an einem anderen Rechner geändert: „Stand löschen …“ gesperrt, „LV neu öffnen“ zeigt die Aufmaßzeilen wieder', async () => {
    const pfad = await laden('oalv');
    await st().avaAendern((ava) => ({ ...ava, aufmasse: ava.aufmasse!.map((a) => ({ ...a, staende: [{ nr: 1, bezeichnung: '1. Abschlagsrechnung' }] })) }));
    const alt = st().lv!;
    vorneEinfuegen();
    await st().lvSpeichern();
    useAva.setState({ lv: alt });
    await zeigen();
    await act(() => void st().lvFremdPruefen());
    const hinweis = () => host.querySelector('.ava-aufmass-meldung button');
    await warte(hinweis);
    await klick([...host.querySelectorAll('.ava-aufmass-leiste [aria-haspopup="menu"]')].pop()!);
    await warte(() => document.querySelector('[role="menu"]'));
    const loeschen = [...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent?.includes('Stand löschen'))!;
    expect(loeschen.getAttribute('aria-disabled')).toBe('true');
    expect(loeschen.closest('[role="menu"]')!.textContent).toContain('Erst das LV neu öffnen');
    // ungespeicherte Änderung: erst fragen
    await act(() => void vorneEinfuegen('B'));
    await klick(hinweis()!);
    await warte(() => document.querySelector('.modal'));
    expect(document.querySelector('.modal')!.textContent).toContain('gehen verloren');
    await klick(knopf(document.querySelector('.modal')!, 'Verwerfen'));
    await warte(() => !hinweis());
    expect(st().lv!.datei.pfad).toBe(pfad);
    expect(st().zwischenstand).toBeNull();
    expect(offen()).toEqual(NACHHER);
  });
});
