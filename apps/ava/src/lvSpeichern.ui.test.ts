// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HinweisHost } from '@core/ui/Hinweis';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { avaAendern } from './avaDaten';
import { lvAusGaeb, lvNeuAnlegen, lvSpeichernMitMeldung, lvWeiter } from './lvBefehle';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { demoLaden } from './demo';
import type { SpeicherDateien } from './dateien';
import { aslvEntpacken, aslvLesen, aslvNeu } from './format/aslv';
import { eigenLesen, eigenSchreiben } from './format/eigen';
import { musterLv } from './__fixtures__/muster';
import { nachtraegeSchwebend, nachtraegeVon } from './lv/vertrag';
import { gewerkOrdner, lvGeaendert, LvNichtGeoeffnet, useAva } from './store';

vi.mock('./components/lv/Gaeb', async (original) => ({
  ...(await original<typeof import('./components/lv/Gaeb')>()),
  gaebWaehlen: async () => ({ name: 'Fenster.X83', g: { lv: musterLv(), phase: 83, hinweise: [] } }),
  phasenName: () => 'X83',
}));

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

describe('geschrieben, aber nicht zurückgelesen', () => {
  it.each(['aslv', 'oalv'] as const)('%s: gilt als gespeichert, das nächste Speichern meldet keinen fremden Stand', async (format) => {
    const fs = st().fs as SpeicherDateien;
    const { ordner } = st().projekt!;
    if (format === 'oalv') {
      const datei = { ...st().lv!.datei, pfad: 'Gewerke/G08 Fenster/Eigen.oalv', name: 'Eigen.oalv', format };
      fs.setze(ordner, datei.pfad, eigenSchreiben(musterLv()));
      await st().lvOeffnen('G8', datei);
    }
    const { pfad } = st().lv!.datei;
    const { ersetzen, lies } = fs;
    let geschrieben = false;
    fs.ersetzen = async (...a) => {
      await ersetzen.apply(fs, a);
      if (a[1] === pfad) geschrieben = true;
    };
    fs.lies = async (root, p) => {
      if (geschrieben && p === pfad) throw new Error('Netzlaufwerk weg');
      return lies.call(fs, root, p);
    };
    vergabeart('erste');
    expect(await st().lvSpeichern()).toBe(true);
    expect(lvGeaendert(st().lv)).toBe(false);
    fs.lies = lies;
    fs.ersetzen = ersetzen;
    vergabeart('zweite');
    expect(await st().lvSpeichern()).toBe(true);
    const daten = (await fs.lies(ordner, pfad))!.daten;
    expect((format === 'aslv' ? aslvLesen(daten) : eigenLesen(daten)).lv.kopf.vergabeart).toBe('zweite');
  });
});

describe('LV angelegt, aber nicht eingelesen', () => {
  /** nach dem Anlegen einer LV-Datei ist das Netzlaufwerk weg */
  const wegNachAnlegen = () => {
    const fs = st().fs as SpeicherDateien;
    const { anlegen, lies } = fs;
    const angelegt: string[] = [];
    fs.anlegen = async (...a) => {
      const ok = await anlegen.apply(fs, a);
      if (ok) angelegt.push(a[1]);
      return ok;
    };
    fs.lies = async (root, p) => {
      if (angelegt.includes(p)) throw new Error('Netzlaufwerk weg');
      return lies.call(fs, root, p);
    };
    return angelegt;
  };

  it.each([
    ['Neues LV', lvNeuAnlegen],
    ['LV aus GAEB', lvAusGaeb],
  ] as const)('%s: die Meldung sagt, dass die Datei da ist', async (_, befehl) => {
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root!.render(createElement(RueckfrageHost)));
    const angelegt = wegNachAnlegen();
    const dialog = () => document.querySelector('.modal')?.textContent ?? '';
    const knopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === text)!;
    const warte = (bis: () => void) =>
      vi.waitFor(async () => {
        await act(async () => new Promise((r) => setTimeout(r, 5)));
        bis();
      });
    const lauf = befehl('G8');
    // LV aus GAEB fragt womöglich zuerst nach dem Format
    await warte(() => expect(knopf('Anlegen') ?? knopf('Als .oalv anlegen')).toBeTruthy());
    if (!knopf('Anlegen')) {
      await act(async () => knopf('Als .oalv anlegen').click());
      await warte(() => expect(knopf('Anlegen')).toBeTruthy());
    }
    await act(async () => knopf('Anlegen').click());
    await warte(() => expect(knopf('OK')).toBeTruthy());
    expect(angelegt).toHaveLength(1);
    expect(dialog()).toContain('LV angelegt, aber nicht geöffnet');
    expect(dialog()).toContain(angelegt[0]);
    expect(dialog()).not.toMatch(/ließ sich nicht anlegen|Import fehlgeschlagen/);
    await act(async () => knopf('OK').click());
    await lauf;
  });

  it('gibt es die Datei schon, bleibt es beim gewöhnlichen Fehler; ein Projektwechsel öffnet nichts im anderen Projekt', async () => {
    const g = gewerkOrdner(st().projekt, 'G8');
    await st().lvNeu(g, 'G8', 'oalv', 'Doppelt');
    const fs = st().fs as SpeicherDateien;
    const { anlegen } = fs;
    fs.anlegen = async () => false;
    const e = await st()
      .lvNeu(g, 'G8', 'oalv', 'Doppelt')
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(LvNichtGeoeffnet);
    const lvOeffnen = st().lvOeffnen;
    const oeffnen = vi.fn(async () => undefined);
    fs.anlegen = async (...a) => {
      const ok = await anlegen.apply(fs, a);
      useAva.setState({ projekt: { ...st().projekt!, ordner: 'P:/Anderes' } });
      return ok;
    };
    useAva.setState({ lvOeffnen: oeffnen });
    try {
      await expect(st().lvNeu(g, 'G8', 'oalv', 'Woanders')).rejects.toBeInstanceOf(LvNichtGeoeffnet);
      expect(oeffnen).not.toHaveBeenCalled();
    } finally {
      useAva.setState({ lvOeffnen });
    }
  });
});

describe('Speichern aus der Oberfläche', () => {
  it('meldet „Gespeichert“; bei strittigen Nachträgen sagt ein Dialog, was zu tun ist', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement('div', null, createElement(RueckfrageHost), createElement(HinweisHost))));
    vergabeart('neu');
    await act(async () => void (await lvSpeichernMitMeldung()));
    expect(document.body.textContent).toContain('Gespeichert');

    const nt = { nr: 1, titel: 'Mehrmengen', status: 'angeboten' as const };
    const { ordner, oap } = st().projekt!;
    await avaAendern(st().fs.projektordner, ordner, oap, (a) => ({ ...a, nachtraege: [{ gewerk: 'G8', lv: st().lv!.datei.pfad, nachtraege: [nt] }] }));
    st().lvAendern((l) => ({ ...l, nachtraege: [{ ...nt, titel: 'Fensterbänke' }] }));
    let ergebnis: Promise<boolean> | null = null;
    await act(async () => {
      ergebnis = lvSpeichernMitMeldung();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(document.querySelector('.modal')!.textContent).toContain('Nachträge inzwischen geändert');
    expect(document.querySelector('.modal')!.textContent).toContain('„Rückgängig“ holt die eigenen Angaben zurück');
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'OK')!.click());
    expect(await ergebnis!).toBe(false);
  });

  it('während ein Speichern läuft, fragt der LV-Wechsel nicht nach denselben Änderungen', async () => {
    const fs = st().fs as SpeicherDateien;
    const ersetzen = fs.ersetzen.bind(fs);
    fs.ersetzen = async (...a) => {
      await new Promise((r) => setTimeout(r, 10));
      return ersetzen(...a);
    };
    vergabeart('neu');
    const laeuft = st().lvSpeichern();
    // ohne RueckfrageHost bliebe eine Frage offen stehen
    expect(await Promise.race([lvWeiter(), new Promise((r) => setTimeout(() => r('fragt'), 300))])).toBe(true);
    await laeuft;
  });
});

describe('Gesamtauftrag der .aslv nach gescheitertem Speichern', () => {
  const nachtrag = { nr: 1, titel: 'Mehrmengen', status: 'beauftragt' as const, betrag: 1000 };
  const schwebt = () => nachtraegeSchwebend(st().projekt!.ava.nachtraege, 'G8', st().lv!.datei.pfad);
  /** Betrag des Gesamtauftrags (alle Nachträge) in der Datei */
  const gesamt = async () => {
    const xml = aslvEntpacken((await st().fs.lies(st().projekt!.ordner, st().lv!.datei.pfad))!.daten);
    return Number(/Name="GB" Value="([^"]*)"/.exec(xml.slice(xml.lastIndexOf('OrderID="2147483647"')))![1]);
  };
  const beauftragt = async () => {
    const fs = st().fs as SpeicherDateien;
    fs.setze(st().projekt!.ordner, st().lv!.datei.pfad, aslvNeu({ ...musterLv(), auftrag: { bieterId: 10 } }));
    await st().lvOeffnen('G8', st().lv!.datei);
    return fs;
  };

  it('LV-Datei nicht geschrieben, neu geöffnet: das nächste Speichern holt den Nachtrag nach – und nur einmal', async () => {
    const fs = await beauftragt();
    expect(await gesamt()).toBe(12296.45);
    st().lvAendern((l) => ({ ...l, nachtraege: [nachtrag] }));
    const ersetzen = fs.ersetzen;
    fs.ersetzen = async () => {
      throw new Error('Netzlaufwerk weg');
    };
    await expect(st().lvSpeichern()).rejects.toThrow('Netzlaufwerk weg');
    fs.ersetzen = ersetzen;
    await st().lvOeffnen('G8', st().lv!.datei);
    expect(st().lv!.lv.nachtraege).toHaveLength(1);
    expect(await gesamt()).toBe(12296.45);
    vergabeart('Freihändige Vergabe');
    await st().lvSpeichern();
    expect(await gesamt()).toBe(13296.45);
    expect(schwebt()).toBe(false);
    await st().lvOeffnen('G8', st().lv!.datei);
    vergabeart('Direktauftrag');
    await st().lvSpeichern();
    expect(await gesamt()).toBe(13296.45);
  });

  it('LV-Datei geschrieben, nur der Vermerk blieb stehen: der Nachtrag zählt nicht doppelt', async () => {
    await beauftragt();
    st().lvAendern((l) => ({ ...l, nachtraege: [nachtrag] }));
    const echt = st().avaAendern;
    let aufrufe = 0;
    useAva.setState({ avaAendern: (f) => (++aufrufe === 1 ? echt(f) : Promise.reject(new Error('Projektdatei gesperrt'))) });
    expect(await st().lvSpeichern()).toBe(true);
    useAva.setState({ avaAendern: echt });
    expect(schwebt()).toBe(true);
    await st().lvOeffnen('G8', st().lv!.datei);
    vergabeart('Direktauftrag');
    await st().lvSpeichern();
    expect(await gesamt()).toBe(13296.45);
    expect(schwebt()).toBe(false);
  });

  it('LV-Datei inzwischen anderswo geändert: die Nachträge in der Projektdatei bleiben unberührt', async () => {
    const fs = await beauftragt();
    st().lvAendern((l) => ({ ...l, nachtraege: [nachtrag] }));
    fs.setze(st().projekt!.ordner, st().lv!.datei.pfad, aslvNeu({ ...musterLv(), auftrag: { bieterId: 10 }, kopf: { ...musterLv().kopf, bezeichnung: 'anderer Rechner' } }));
    await expect(st().lvSpeichern()).rejects.toThrow('inzwischen geändert');
    expect(nachtraegeVon(st().projekt!.ava.nachtraege, 'G8', st().lv!.datei.pfad)).toEqual([]);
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
