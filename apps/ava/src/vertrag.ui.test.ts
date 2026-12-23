// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import { useAva } from './store';
import type { Position } from './lv/modell';
import { aendereElement, positionen } from './lv/modell';
import { nachtraegeVon } from './lv/vertrag';
import { nachtragPositionAnlegen } from './components/lv/Nachtrag';
import { GewerkAnsicht } from './components/GewerkAnsicht';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 80) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const tippe = (el: HTMLInputElement, wert: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, wert);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const eintragen = (el: HTMLInputElement, wert: string) =>
  act(() => {
    el.focus();
    tippe(el, wert);
    el.blur();
  });
const klick = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const knopf = (in_: ParentNode, text: string) => [...in_.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(text));
const zeige = (tab: 'lv' | 'auftrag') =>
  act(() => root!.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab }), createElement(MenueHost), createElement(RueckfrageHost))));
const lv = () => useAva.getState().lv!.lv;
const erste = () => positionen(lv()).find(({ pos }) => !pos.nachtrag)!;

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  await act(() => {
    root = createRoot(host);
  });
  await zeige('lv');
  await warte(() => useAva.getState().lv && host.querySelector('.ava-lv'));
  // Vergabe an den ersten Bieter mit Preisen
  const bieter = lv().bieter.find((b) => b.id !== 0)!;
  await act(() => void useAva.getState().lvAendern((l) => ({ ...l, auftrag: { bieterId: bieter.id }, nachtraege: [] })));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Auftrags-LV festschreiben', () => {
  it('beauftragte Positionen nur zur Anzeige; Änderung abgewiesen; zur Korrektur freigeben', async () => {
    await warte(() => host.querySelector('.ava-vertrag-hinweis'));
    expect(host.querySelector('.ava-vertrag-hinweis')!.textContent).toContain('festgeschrieben');
    const { pos, pfad } = erste();
    const oz = [...pfad.map((a) => a.oz), pos.oz].join('.');
    const menge = host.querySelector<HTMLInputElement>(`input[aria-label="Menge ${oz}"]`)!;
    expect(menge.readOnly).toBe(true);
    // auch am Feld vorbei (z. B. Einfügen, Ersetzen): abgewiesen mit Meldung
    let ok = true;
    await act(() => void (ok = useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, pos.id, (e) => ({ ...(e as Position), menge: 999 })) }))));
    expect(ok).toBe(false);
    expect(erste().pos.menge).toBe(pos.menge);
    await warte(() => document.querySelector('.modal'));
    expect(document.querySelector('.modal')!.textContent).toContain('Die LV-Menge (Vordersatz) der Position');
    await klick(knopf(document.querySelector('.modal')!, 'OK')!);
    await warte(() => !document.querySelector('.modal'));

    await klick(knopf(host, 'Für Korrektur freigeben')!);
    await warte(() => knopf(document.querySelector('.modal') ?? document, 'Freigeben'));
    await klick(knopf(document.querySelector('.modal')!, 'Freigeben')!);
    await warte(() => useAva.getState().vertragFrei);
    expect(host.querySelector<HTMLInputElement>(`input[aria-label="Menge ${oz}"]`)!.readOnly).toBe(false);
    await eintragen(host.querySelector<HTMLInputElement>(`input[aria-label="Menge ${oz}"]`)!, '7');
    expect(erste().pos.menge).toBe(7);
    await klick(knopf(host, 'Wieder festschreiben')!);
    expect(useAva.getState().vertragFrei).toBe(false);
  });

  it('Nachtrag: Position anlegen, Preise prüfen, Prüfung drucken; in der .aslv-Projektdatei gespeichert', async () => {
    await zeige('auftrag');
    await warte(() => knopf(host, 'Nachtrag'));
    await klick(knopf(host, 'Nachtrag')!);
    await warte(() => lv().nachtraege.length === 1);
    await klick(knopf(host, 'Position')!);
    await warte(() => positionen(lv()).some(({ pos }) => pos.nachtrag === 1));
    const neu = positionen(lv()).find(({ pos }) => pos.nachtrag === 1)!;
    expect(neu.pfad[0].kurztext).toBe('Nachtrag 1');
    expect(useAva.getState().auswahl).toBe(neu.pos.id);
    // Menge der Nachtragsposition (noch nicht beauftragt) lässt sich setzen
    expect(useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, neu.pos.id, (e) => ({ ...(e as Position), menge: 3 })) }))).toBe(true);

    await zeige('auftrag');
    await warte(() => knopf(host, 'Prüfen'));
    await klick(knopf(host, 'Prüfen')!);
    await warte(() => host.querySelector('.ava-nachtrag-pruefung'));
    const oz = [...neu.pfad.map((a) => a.oz), neu.pos.oz].join('.');
    await eintragen(host.querySelector<HTMLInputElement>(`input[aria-label="EP Angebot ${oz}"]`)!, '120');
    await eintragen(host.querySelector<HTMLInputElement>(`input[aria-label="EP geprüft ${oz}"]`)!, '100');
    await warte(() => host.querySelector('.ava-nachtrag-pruefung tfoot')!.textContent!.includes('300,00'));
    expect(host.querySelector('.ava-nachtrag-pruefung tfoot')!.textContent).toContain('360,00');
    expect(host.querySelector('.ava-nachtrag-pruefung tfoot')!.textContent).toContain('-60,00');

    await klick(knopf(host, 'Prüfung drucken')!);
    await warte(() => document.querySelector('.druckansicht'));
    expect(document.querySelector('.druckansicht h1')!.textContent).toContain('Prüfung Nachtrag 1');
    expect(document.querySelector('.druckansicht')!.textContent).toContain('Anerkannt (Auftraggeber)');
    await klick(knopf(document.querySelector('.druckansicht')!, 'Schließen')!);

    // beauftragt: gehört zum Vertrag, das Angebot ist festgeschrieben
    await act(() => void useAva.getState().lvAendern((l) => ({ ...l, nachtraege: l.nachtraege.map((n) => ({ ...n, status: 'beauftragt' as const })) })));
    expect(useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, neu.pos.id, (e) => ({ ...(e as Position), menge: 4 })) }))).toBe(false);
    await warte(() => host.querySelector<HTMLInputElement>(`input[aria-label="EP Angebot ${oz}"]`)?.readOnly);
    expect(host.querySelector<HTMLInputElement>(`input[aria-label="EP geprüft ${oz}"]`)!.readOnly).toBe(false);
    await warte(() => document.querySelector('.modal'));
    await klick(knopf(document.querySelector('.modal')!, 'OK')!);

    // .aslv: Nachträge in der Projektdatei, beim nächsten Öffnen wieder da
    const s = useAva.getState();
    expect(s.lv!.format).toBe('aslv');
    await act(() => s.lvSpeichern());
    await warte(() => nachtraegeVon(useAva.getState().projekt!.ava.nachtraege, 'G8', s.lv!.datei.pfad).length === 1);
    expect(nachtraegeVon(useAva.getState().projekt!.ava.nachtraege, 'G8', s.lv!.datei.pfad)[0]).toMatchObject({ nr: 1, status: 'beauftragt' });
    await act(() => useAva.getState().lvOeffnen('G8', s.lv!.datei));
    expect(lv().nachtraege).toMatchObject([{ nr: 1, status: 'beauftragt' }]);
    expect(positionen(lv()).some(({ pos }) => pos.nachtrag === 1)).toBe(true);
  });

  it('neue Position im LV erbt den Nachtrag am Ort; ohne Nachtrag abgewiesen', async () => {
    await act(() => void useAva.getState().lvAendern((l) => ({ ...l, nachtraege: [{ nr: 1, titel: 'Nachtrag 1', status: 'angeboten' }] })));
    await act(() => nachtragPositionAnlegen('G8', { nr: 1, titel: 'Nachtrag 1' }));
    const nt = positionen(lv()).find(({ pos }) => pos.nachtrag === 1)!;
    await zeige('lv');
    await act(() => useAva.getState().setAuswahl(nt.pos.id));
    const vorher = positionen(lv()).length;
    await klick(knopf(host.querySelector('.werkzeugleiste')!, 'Position')!);
    expect(positionen(lv()).length).toBe(vorher + 1);
    expect(positionen(lv()).filter(({ pos }) => pos.nachtrag === 1)).toHaveLength(2);
    // an einer Position des Auftrags: keine neue Leistung ohne Nachtrag
    await act(() => useAva.getState().setAuswahl(erste().pos.id));
    await klick(knopf(host.querySelector('.werkzeugleiste')!, 'Position')!);
    expect(positionen(lv()).length).toBe(vorher + 1);
    await warte(() => document.querySelector('.modal'));
    expect(document.querySelector('.modal')!.textContent).toContain('über einen Nachtrag');
  });

  it('Rückfragen: Vergabe ändern und Beauftragung zurücknehmen', async () => {
    await act(() => void useAva.getState().lvAendern((l) => ({ ...l, nachtraege: [{ nr: 1, titel: 'Nachtrag 1', status: 'beauftragt' }] })));
    await zeige('auftrag');
    await warte(() => host.querySelector('input[name="auftrag"]'));
    const vorher = lv().auftrag!.bieterId;
    const anderer = [...host.querySelectorAll<HTMLInputElement>('input[name="auftrag"]')].find((r) => !r.checked)!;
    await klick(anderer);
    await warte(() => document.querySelector('.modal'));
    expect(document.querySelector('.modal')!.textContent).toContain('Vergabe ändern?');
    await klick(knopf(document.querySelector('.modal')!, 'Abbrechen')!);
    await warte(() => !document.querySelector('.modal'));
    expect(lv().auftrag!.bieterId).toBe(vorher);

    const status = host.querySelector<HTMLSelectElement>('select[aria-label="Status Nachtrag 1"]')!;
    await act(() => {
      status.value = 'angeboten';
      status.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await warte(() => document.querySelector('.modal'));
    expect(document.querySelector('.modal')!.textContent).toContain('Beauftragung zurücknehmen?');
    await klick(knopf(document.querySelector('.modal')!, 'Zurücknehmen')!);
    await warte(() => lv().nachtraege[0].status === 'angeboten');
    expect(lv().nachtraege[0].status).toBe('angeboten');
  });

  it('.aslv speichern: scheitert die Projektdatei, bleibt die LV-Datei unverändert und ein neuer Versuch gelingt', async () => {
    await act(() => void useAva.getState().lvAendern((l) => ({ ...l, nachtraege: [{ nr: 1, titel: 'Nachtrag 1', status: 'angeboten' }], kopf: { ...l.kopf, bezeichnung: 'geändert' } })));
    const s = useAva.getState();
    const vorher = (await s.fs.lies(s.projekt!.ordner, s.lv!.datei.pfad))!.daten;
    const echt = s.avaAendern;
    useAva.setState({ avaAendern: () => Promise.reject(new Error('Projektdatei gesperrt')) });
    await expect(act(() => useAva.getState().lvSpeichern())).rejects.toThrow('gesperrt');
    expect((await s.fs.lies(s.projekt!.ordner, s.lv!.datei.pfad))!.daten).toBe(vorher);
    useAva.setState({ avaAendern: echt });
    await act(() => useAva.getState().lvSpeichern());
    expect(nachtraegeVon(useAva.getState().projekt!.ava.nachtraege, 'G8', s.lv!.datei.pfad)).toHaveLength(1);
    expect((await s.fs.lies(s.projekt!.ordner, s.lv!.datei.pfad))!.daten).not.toBe(vorher);
  });
});
