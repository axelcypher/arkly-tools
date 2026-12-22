// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../platform/files', async (orig) => ({ ...(await orig<typeof import('../platform/files')>()), saveBinaryFile: vi.fn(async () => true), pickFile: vi.fn(async () => null) }));

const frage = vi.hoisted(() => vi.fn());
vi.mock('./Rueckfrage', async (orig) => ({ ...(await orig<typeof import('./Rueckfrage')>()), fragen: frage }));

import { strToU8, zipSync } from 'fflate';
import { ExcelDialog } from './ExcelDialog';
import { dialogVerhaltenEinrichten } from './dialoge';
import { type Vorlage, vorlagenSpeicher, type VorlagenSpeicher } from '../excel/vorlage';
import type { VorlagenHinweis } from '../excel/pruefung';
import { createProject } from '../model';
import { pickFile, saveBinaryFile } from '../platform/files';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
beforeAll(() => dialogVerhaltenEinrichten());
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

function zeigen(onClose = () => {}, update: (fn: unknown) => void = () => {}, pruefeVorlage = vi.fn(async () => [] as VorlagenHinweis[]), speicher = vorlagenSpeicher('vorlage', 'test-vorlage')) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const exportDefault = vi.fn(async () => new Uint8Array([1]));
  const exportWithTemplate = vi.fn(async () => new Uint8Array([2]));
  act(() => {
    root = createRoot(host);
    root.render(
      createElement(ExcelDialog, {
        project: createProject('Haus'),
        update,
        onClose,
        speicher,
        standardText: 'Blatt „Flächen“',
        referenz: (zu: () => void) => createElement('div', { className: 'test-referenz' }, createElement('button', { type: 'button', onClick: zu }, 'Referenz schließen')),
        pruefeVorlage,
        datei: null,
        zusatz: () => 'Test',
        musterName: 'Muster.xlsx',
        exportDefault,
        exportWithTemplate,
        buildSampleTemplate: vi.fn(async () => new Uint8Array([3])),
      }),
    );
  });
  return { host, exportDefault, exportWithTemplate, pruefeVorlage };
}

describe('Excel-Dialog', () => {
  it('ist ein benannter Dialog, Erstfokus auf „Exportieren“, Enter exportiert und schließt', async () => {
    const onClose = vi.fn();
    const { host, exportDefault } = zeigen(onClose);
    const d = host.querySelector<HTMLElement>('.modal')!;
    expect(d.getAttribute('role')).toBe('dialog');
    expect(document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent).toBe('Excel-Export');
    await act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    expect(document.activeElement?.textContent).toBe('Excel speichern');
    await act(async () => {
      host.querySelector('form')!.requestSubmit();
    });
    expect(exportDefault).toHaveBeenCalledTimes(1);
    expect(saveBinaryFile).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  describe('solange die hinterlegte Vorlage gelesen wird', () => {
    const vorlage: Vorlage = { name: 'Büro.xlsx', daten: new Uint8Array([9]), datum: '16.11.2026', ausProjekt: false };
    /** Speicher, dessen Lesen der Test beendet */
    const langsam = () => {
      let da: Vorlage | null = null;
      let melden = () => {};
      let fertig!: (v: Vorlage | null) => void;
      let scheitern!: (e: Error) => void;
      const lesen = new Promise<Vorlage | null>((r, x) => ((fertig = r), (scheitern = x)));
      const speicher: VorlagenSpeicher = {
        ...vorlagenSpeicher('vorlage', 'test-vorlage'),
        aktuelle: () => da,
        aktuelleLesen: () => lesen,
        beobachten: (f) => ((melden = f), () => {}),
      };
      return { speicher, scheitern, gelesen: (v: Vorlage | null) => ((da = v), melden(), fertig(v)) };
    };
    const speichern = (host: HTMLElement) => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Excel speichern')!;
    const felder = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    const enter = (host: HTMLElement) => act(async () => host.querySelector('form')!.requestSubmit());

    it('ist nichts vorgewählt, und Enter exportiert nicht im Standardlayout; danach gilt die Bürovorlage', async () => {
      const l = langsam();
      const { host, exportDefault, exportWithTemplate } = zeigen(undefined, undefined, undefined, l.speicher);
      expect(felder(host).map((f) => f.checked)).toEqual([false, false]);
      // per aria-disabled: Der Erstfokus bleibt auf dem Hauptknopf
      expect(speichern(host).disabled).toBe(false);
      expect(speichern(host).getAttribute('aria-disabled')).toBe('true');
      await enter(host);
      expect(exportDefault).not.toHaveBeenCalled();
      await act(async () => l.gelesen(vorlage));
      expect(felder(host).map((f) => f.checked)).toEqual([false, true]);
      expect(speichern(host).getAttribute('aria-disabled')).toBeNull();
      await enter(host);
      expect(exportWithTemplate).toHaveBeenCalledTimes(1);
      expect(exportDefault).not.toHaveBeenCalled();
    });

    it('das Standardlayout lässt sich ausdrücklich wählen und bleibt es', async () => {
      const l = langsam();
      const { host, exportDefault } = zeigen(undefined, undefined, undefined, l.speicher);
      act(() => felder(host)[0].click());
      await enter(host);
      expect(exportDefault).toHaveBeenCalledTimes(1);
      await act(async () => l.gelesen(vorlage));
      expect(felder(host).map((f) => f.checked)).toEqual([true, false]);
    });

    it('nicht lesbar: Meldung, nichts vorgewählt, das Standardlayout nur nach Wahl', async () => {
      const l = langsam();
      const { host, exportDefault } = zeigen(undefined, undefined, undefined, l.speicher);
      await act(async () => l.scheitern(new Error('gesperrt')));
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('gesperrt');
      expect(speichern(host).title).toBe('Erst Standardlayout oder eigene Vorlage wählen');
      await enter(host);
      expect(exportDefault).not.toHaveBeenCalled();
      act(() => felder(host)[0].click());
      await enter(host);
      expect(exportDefault).toHaveBeenCalledTimes(1);
    });
  });

  it('nicht lesbar: auch eine früher gelesene Bürovorlage ist nicht mehr vorgewählt, aber wählbar', async () => {
    let scheitern!: (e: Error) => void;
    const speicher: VorlagenSpeicher = {
      ...vorlagenSpeicher('vorlage', 'test-vorlage'),
      aktuelle: () => ({ name: 'Büro.xlsx', daten: new Uint8Array([9]), datum: '16.11.2026', ausProjekt: false }),
      aktuelleLesen: () => new Promise((_, x) => (scheitern = x)),
    };
    const { host, exportWithTemplate } = zeigen(undefined, undefined, undefined, speicher);
    const felder = () => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    const enter = () => act(async () => host.querySelector('form')!.requestSubmit());
    await act(async () => scheitern(new Error('gesperrt')));
    expect(felder().map((f) => f.checked)).toEqual([false, false]);
    await enter();
    expect(exportWithTemplate).not.toHaveBeenCalled();
    act(() => felder()[1].click());
    await enter();
    expect(exportWithTemplate).toHaveBeenCalledTimes(1);
  });

  it('Vorlagen-Knöpfe nur bei „Eigene Vorlage“; ohne Vorlage ist „Exportieren“ gesperrt', async () => {
    const { host } = zeigen();
    await act(() => new Promise<void>((r) => setTimeout(r, 10)));
    expect(host.textContent).not.toContain('Muster-Vorlage herunterladen');
    act(() => host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click());
    expect(host.textContent).toContain('Vorlage wählen …');
    expect(host.textContent).toContain('Muster-Vorlage herunterladen');
    const exportieren = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Excel speichern')!;
    expect(exportieren.disabled).toBe(true);
  });

  it('eine gewählte Datei, die keine Excel-Datei ist, wird abgewiesen und nicht übernommen', async () => {
    const update = vi.fn();
    vi.mocked(pickFile as (accept: string) => Promise<File | null>).mockResolvedValueOnce(new File([new TextEncoder().encode('kein zip')], 'Liste.xlsx'));
    const { host } = zeigen(() => {}, update);
    act(() => host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click());
    await act(async () => {
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Vorlage wählen …')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('„Liste.xlsx“: Die Datei ist keine gültige Excel-Datei');
    expect(update).not.toHaveBeenCalled();
  });

  it('eine andere Vorlage des Büros wird nur nach Rückfrage ersetzt; „Nur dieses Projekt“ lässt sie stehen', async () => {
    const xlsx = zipSync({ 'xl/workbook.xml': strToU8('<workbook/>'), 'xl/worksheets/sheet1.xml': strToU8('{{projekt.name}}') });
    localStorage.setItem('arch-tools:konfig:excel-vorlagen', JSON.stringify({ vorlage: { name: 'Büro.xlsx', date: '16.11.2026', base64: btoa('xlsx') } }));
    const update = vi.fn();
    const waehlen = async (antwort: 'projekt' | 'buero') => {
      vi.mocked(pickFile as (accept: string) => Promise<File | null>).mockResolvedValueOnce(new File([xlsx as BlobPart], 'Neu.xlsx'));
      frage.mockResolvedValueOnce(antwort);
      const { host } = zeigen(() => {}, update);
      act(() => host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click());
      await act(async () => {
        [...host.querySelectorAll('button')].find((b) => /Vorlage wählen …$/.test(b.textContent ?? ''))!.click();
        await new Promise((r) => setTimeout(r, 30));
      });
      act(() => root?.unmount());
      host.remove();
      return (JSON.parse(localStorage.getItem('arch-tools:konfig:excel-vorlagen')!) as { vorlage: { name: string } }).vorlage.name;
    };
    expect(await waehlen('projekt')).toBe('Büro.xlsx');
    expect(update).toHaveBeenCalledTimes(1);
    expect(await waehlen('buero')).toBe('Neu.xlsx');
    expect(frage).toHaveBeenCalledTimes(2);
  });

  it('„Platzhalter-Referenz …“ öffnet den Referenz-Dialog der App', () => {
    const { host } = zeigen();
    act(() => host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click());
    const knopf = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Platzhalter-Referenz …')!;
    expect(knopf.getAttribute('aria-haspopup')).toBe('dialog');
    act(() => knopf.click());
    expect(document.querySelector('.test-referenz')).not.toBeNull();
    act(() => document.querySelector<HTMLButtonElement>('.test-referenz button')!.click());
    expect(document.querySelector('.test-referenz')).toBeNull();
  });

  it('Hinweise der Vorlagenprüfung nach dem Export: Dialog bleibt offen und nennt Blatt und Zelle', async () => {
    localStorage.setItem('test-vorlage', JSON.stringify({ name: 'Büro.xlsx', date: '16.11.2026', base64: btoa('xlsx') }));
    const onClose = vi.fn();
    const hinweise: VorlagenHinweis[] = [
      { art: 'filter', blatt: 'Flächen', ort: 'B12', platzhalter: '{{raum[wolf].name}}', text: 'Filter [wolf] gibt es nicht – er trifft nie zu. Meinten Sie [wofl]?' },
    ];
    const { host, pruefeVorlage } = zeigen(
      onClose,
      () => {},
      vi.fn(async () => hinweise),
    );
    expect(host.textContent).toContain('Büro.xlsx');
    // gespeichert wird erst, wenn die hinterlegte Vorlage frisch gelesen ist
    await act(() => new Promise<void>((r) => setTimeout(r, 10)));
    await act(async () => host.querySelector('form')!.requestSubmit());
    expect(pruefeVorlage).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(host.querySelector('[role="status"] summary')?.textContent).toBe('Exportiert – die Vorlagenprüfung meldet 1 Hinweis:');
    expect(host.querySelector<HTMLDetailsElement>('[role="status"] details')!.open).toBe(true);
    expect(document.activeElement?.tagName).toBe('SUMMARY');
    expect(host.querySelector('[role="status"] li')?.textContent).toContain('Flächen · B12: {{raum[wolf].name}} – Filter [wolf] gibt es nicht');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toContain('Schließen');
  });

  it('„Vorlage prüfen“ ohne Hinweise meldet das', async () => {
    localStorage.setItem('test-vorlage', JSON.stringify({ name: 'Büro.xlsx', date: '16.11.2026', base64: btoa('xlsx') }));
    const { host } = zeigen();
    await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Vorlage prüfen')!.click());
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Vorlage geprüft: keine Hinweise.');
  });
});
