// @vitest-environment happy-dom
/** Tastenkürzel hinter einem Dialog, Verlauf bei gesperrtem Formular, Hinweise zur nicht lesbaren Projektdatei */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAntrag } from './antragStore';
import { App } from './App';
import { FormularHinzufuegenDialog } from './components/FormularHinzufuegen';
import { SpeicherDateisystem } from './dateisystem';
import { cp1252Schreiben } from './forma/cp1252';
import { sperrAnbindung, useFormulare, wertVon } from './store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MUSTER = new Uint8Array(readFileSync(path.resolve(__dirname, '__fixtures__/muster.frmsjf')));
const OAP = 'Z:/Projekte/BS9 Musterstraße 9/Planung/BS9.oap';
let ds: SpeicherDateisystem;
let root: ReturnType<typeof createRoot> | null = null;
const S = () => useFormulare.getState();
const warte = async () => {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

beforeEach(async () => {
  await S().projektWaehlen(null);
  localStorage.clear();
  ds = new SpeicherDateisystem({ benutzer: 't.test', computer: 'HELEN', prozess: 4242 });
  ds.dateien.set('C:/FORMA/BS9/001-Muster.frmsjf', MUSTER);
  ds.dateien.set('C:/FORMA/BS9/sj_office.ini', cp1252Schreiben('[Allgemeines]\r\nText=BS9\r\n\r\n'));
  ds.dateien.set(OAP, new Uint8Array([1, 2, 3]));
  useFormulare.setState({
    ds,
    projektordner: ['C:/FORMA'],
    ablageordner: ['Z:/Projekte'],
    ablage: [],
    projekte: [],
    ordnerWahl: {},
    vorgabeAuswahl: ['*'],
    haupt: 'formular',
    ansicht: 'seite',
    verlaufOffen: true,
    meldung: null,
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

async function offenesFormular(): Promise<HTMLElement> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(App));
  });
  await warte();
  await act(() => S().projektWaehlen(S().projekte[0]));
  await warte();
  await act(() => S().formularOeffnen(S().formulare[0]));
  await warte();
  act(() => S().wertSetzen(memo(), 'Eingabe'));
  await warte();
  return host;
}
const memo = () =>
  S()
    .offen!.felder.flat()
    .find((f) => f.name === 'Memo3')!;
/** Schreibvorgänge ohne die Sperrdatei */
const geschrieben = () => ds.schreibvorgaenge.filter((v) => !v.startsWith('sperre '));
const strg = async (key: string) => {
  const e = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
  act(() => void window.dispatchEvent(e));
  await warte();
  return e;
};

describe('Bedienung', () => {
  it('Formular hinzufügen: zweimal ausgelöst, während es angelegt wird – angelegt wird eines', async () => {
    const echt = useAntrag.getState();
    let fertig: (v: string) => void = () => undefined;
    const anlegen = vi.fn(() => new Promise<string | null>((r) => (fertig = r)));
    const vorlage = { root: 'C:/FORMA', pfad: 'H24/001-Muster.frmsjf', name: 'Muster', datei: '001-Muster.frmsjf', herkunft: 'H24', geaendert: 0 };
    useAntrag.setState({ vorlagenAuflisten: async () => [vorlage] as never, formularHinzufuegen: anlegen });
    try {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const zu = vi.fn();
      act(() => {
        root = createRoot(host);
        root.render(createElement(FormularHinzufuegenDialog, { onClose: zu }));
      });
      await warte();
      const zeile = document.querySelector<HTMLElement>('.fh-liste .list-btn')!;
      for (let i = 0; i < 2; i++) act(() => void zeile.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      await warte();
      expect(anlegen).toHaveBeenCalledTimes(1);
      fertig('x');
      await warte();
      expect(zu).toHaveBeenCalledTimes(1);
    } finally {
      useAntrag.setState({ vorlagenAuflisten: echt.vorlagenAuflisten, formularHinzufuegen: echt.formularHinzufuegen });
    }
  });

  it('Strg+Z und Strg+S hinter einem offenen Dialog ändern und speichern das Formular nicht (M5)', async () => {
    await offenesFormular();
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    // Strg+Z bleibt dem Eingabefeld des Dialogs
    expect((await strg('z')).defaultPrevented).toBe(false);
    expect(wertVon(S().offen!, memo())).toBe('Eingabe');
    // Strg+S: auch nicht „Seite speichern“ des Browsers
    expect((await strg('s')).defaultPrevented).toBe(true);
    expect(geschrieben()).toEqual([]);
    dialog.remove();
    await strg('z');
    expect(wertVon(S().offen!, memo())).not.toBe('Eingabe');
    await strg('y');
    await strg('s');
    expect(geschrieben()).toHaveLength(1);
  });

  it('gesperrtes Formular: die Schritte im Verlauf lassen sich nur ansehen (M4)', async () => {
    const echt = sperrAnbindung.antrag;
    try {
      const host = await offenesFormular();
      const knoepfe = () => [...host.querySelectorAll<HTMLButtonElement>('.fo-verlauf-schritt')];
      expect(knoepfe().map((b) => b.disabled)).toEqual([false, false]);
      sperrAnbindung.antrag = () => 'Antrag eingereicht.';
      act(() => useFormulare.setState({ offen: { ...S().offen! } }));
      expect(knoepfe().map((b) => b.disabled)).toEqual([true, true]);
    } finally {
      sperrAnbindung.antrag = echt;
    }
  });

  it('nicht lesbare Projektdatei: „erneut versuchen“ statt „Stammdaten erfassen“ (M9)', async () => {
    const host = await offenesFormular();
    const knopf = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Projektdatei nicht lesbar'))!;
    expect(knopf).toBeTruthy();
    expect(host.textContent).not.toContain('Keine Projektdatei');
    ds.dateien.delete(OAP);
    act(() => knopf.click());
    await warte();
    expect(host.textContent).toContain('Keine Projektdatei – Stammdaten erfassen');
  });
});
