// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { demoLaden } from './demo';
import type { SpeicherDateien } from './dateien';
import { aslvLesen, aslvNeu } from './format/aslv';
import { musterLv } from './__fixtures__/muster';
import { nachtraegeVon } from './lv/vertrag';
import { gewerkOrdner, lvGeaendert, useAva } from './store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const st = () => useAva.getState();
const vergabeart = (v: string) => st().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, vergabeart: v } }));
let root: ReturnType<typeof createRoot> | null = null;

beforeEach(async () => {
  await demoLaden();
  await st().lvOeffnen('G8', gewerkOrdner(st().projekt, 'G8')!.lvs[0]);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('LV speichern', () => {
  it('zwei schnelle Speicherläufe: der zweite baut auf dem ersten auf statt „inzwischen geändert“ zu melden', async () => {
    const fs = st().fs as SpeicherDateien;
    const { ordner } = st().projekt!;
    const pfad = st().lv!.datei.pfad;
    let geschrieben = 0;
    const ersetzen = fs.ersetzen.bind(fs);
    fs.ersetzen = async (...a) => {
      await new Promise((r) => setTimeout(r, 10));
      geschrieben++;
      return ersetzen(...a);
    };
    vergabeart('erste');
    const eins = st().lvSpeichern();
    await Promise.resolve();
    vergabeart('zweite Eingabe');
    const zwei = st().lvSpeichern();
    expect(await Promise.all([eins, zwei])).toEqual([true, true]);
    expect(geschrieben).toBe(2);
    expect(aslvLesen((await fs.lies(ordner, pfad))!.daten).lv.kopf.vergabeart).toBe('zweite Eingabe');
    expect(lvGeaendert(st().lv)).toBe(false);
  });

  it('gescheiterter Lauf hält die folgenden nicht auf', async () => {
    const fs = st().fs as SpeicherDateien;
    const ersetzen = fs.ersetzen;
    fs.ersetzen = async () => {
      throw new Error('Netzlaufwerk weg');
    };
    vergabeart('x');
    await expect(st().lvSpeichern()).rejects.toThrow('Netzlaufwerk weg');
    fs.ersetzen = ersetzen;
    expect(await st().lvSpeichern()).toBe(true);
  });
});

describe('umbenannte LV-Datei', () => {
  it('Nachträge: Hinweis unter „Auftrag & Nachträge“, zugeordnet stehen sie im offenen LV, das nicht als geändert gilt', async () => {
    const pfad = st().lv!.datei.pfad;
    await st().avaAendern((a) => ({ ...a, nachtraege: [{ gewerk: 'G8', lv: 'Gewerke/G08 Fenster/Alt.aslv', nachtraege: [{ nr: 1, titel: 'Mehrmengen', status: 'beauftragt', betrag: 1000 }] }] }));
    vergabeart('offen');
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'auftrag' }), createElement(RueckfrageHost))));
    const hinweis = [...host.querySelectorAll('.meldung')].find((m) => m.textContent?.includes('Alt.aslv'))!;
    expect(hinweis.textContent).toContain('1 Nachtrag');
    await act(async () => hinweis.querySelector('button')!.click());
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(nachtraegeVon(st().projekt!.ava.nachtraege, 'G8', pfad)).toHaveLength(1);
    expect(st().lv!.lv.nachtraege.map((n) => n.titel)).toEqual(['Mehrmengen']);
    expect(st().lv!.lv.kopf.vergabeart).toBe('offen');
    expect(host.textContent).not.toContain('Alt.aslv');
    st().lvRueckgaengig();
    expect(lvGeaendert(st().lv)).toBe(false);
    expect(st().lv!.lv.nachtraege).toHaveLength(1);
  });
});

describe('Kostenanschlag gegen Auftrag', () => {
  it('beauftragte Nachträge zählen zum Soll – keine Dauerwarnung, wenn beides übernommen ist', async () => {
    const fs = st().fs as SpeicherDateien;
    const { ordner, struktur } = st().projekt!;
    const pfad = struktur!.gewerke.find((g) => g.kennung === 'G8')!.lvs[0].pfad;
    // Anschlag im Blatt: 54.269,87 € = Auftrag 44.269,87 € + Nachtrag 10.000 € (brutto, ohne Umsatzsteuer gerechnet)
    const lv = musterLv();
    fs.setze(ordner, pfad, aslvNeu({ ...lv, kopf: { ...lv.kopf, mwst: 0 }, auftrag: { bieterId: 10, summeNetto: 44269.87 } }));
    await st().lvOeffnen('G8', st().lv!.datei);
    st().lvAendern((l) => ({ ...l, nachtraege: [{ nr: 1, titel: 'Mehrmengen', status: 'beauftragt', betrag: 10000 }] }));
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'auftrag' })));
    expect(host.textContent).toContain('Kostenanschlag');
    expect(host.textContent).not.toContain('weicht von Auftrag');
    await act(async () => void st().lvAendern((l) => ({ ...l, nachtraege: l.nachtraege.map((n) => ({ ...n, status: 'angeboten' as const })) })));
    expect(host.textContent).toContain('weicht von Auftrag');
  });
});
