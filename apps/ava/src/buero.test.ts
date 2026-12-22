// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BASIS, installieren, legeAn, lies } from '@core/__fixtures__/konfigAttrappe';

/** Büroangaben und Umsatzsteuer: eine Stelle für alle Apps („Allgemein“), alte Angaben aus ava.json werden übernommen */

const ALT = {
  deckblatt: { buero: 'Musterbüro\nMusterplatz 2\n12345 Musterstadt', briefbogen: 'Z:\\Briefbogen.pdf', fusszeile: 'links\tMitte' },
  lvDruck: { logo: 'Z:\\logo.png', fusszeile: 'LV-Fuß' },
  pruefung: { mwstProzent: 7, skontoProzent: 2 },
};
const NICHTS = { buero: '', logo: '', briefbogen: '', fusszeile: '' };

beforeEach(() => {
  vi.resetModules();
  installieren();
  localStorage.clear();
});

async function start() {
  const { useAva } = await import('./store');
  const buero = await import('./buero');
  await useAva.getState().einstellungenLaden();
  await buero.bueroEinrichten();
  return { useAva, ...buero, e: useAva.getState().einstellungen };
}

describe('Büroangaben', () => {
  it('ohne Angaben leer', async () => {
    const { bueroAngaben, bueroOffen, e } = await start();
    expect(bueroAngaben(e)).toEqual(NICHTS);
    expect(bueroOffen(e)).toBe(false);
  });

  it('alte Angaben von FABRIO kommen beim Start in die gemeinsamen Einstellungen; ava.json bleibt, wie sie ist', async () => {
    legeAn(`${BASIS}/ava.json`, ALT);
    const { bueroAngaben, bueroOffen, e } = await start();
    expect(lies(`${BASIS}/allgemein.json`)).toMatchObject({
      buero: 'Musterbüro',
      bueroProfil: { anschrift: 'Musterplatz 2\n12345 Musterstadt', logo: 'Z:\\logo.png', briefbogen: 'Z:\\Briefbogen.pdf', fusszeile: 'links\tMitte' },
    });
    expect(lies(`${BASIS}/ava.json`)).toEqual(ALT);
    expect(bueroAngaben(e)).toEqual({ buero: 'Musterbüro\nMusterplatz 2\n12345 Musterstadt', logo: 'Z:\\logo.png', briefbogen: 'Z:\\Briefbogen.pdf', fusszeile: 'links\tMitte' });
    expect(bueroOffen(e)).toBe(false);
  });

  it('nach der Übernahme zählt nur noch das Gemeinsame – der alte Wert kehrt auch nach dem Leeren nicht zurück', async () => {
    legeAn(`${BASIS}/ava.json`, ALT);
    const { bueroAngaben, bueroStandLaden, e } = await start();
    const a = lies(`${BASIS}/allgemein.json`) as { bueroProfil: object };
    legeAn(`${BASIS}/allgemein.json`, { ...a, buero: 'Neues Büro', bueroProfil: { ...a.bueroProfil, logo: '' } });
    await bueroStandLaden();
    expect(bueroAngaben(e)).toMatchObject({ buero: 'Neues Büro\nMusterplatz 2\n12345 Musterstadt', logo: '' });
  });

  it('steht gemeinsam etwas anderes, gilt bis zur Entscheidung weiter die Angabe von FABRIO', async () => {
    legeAn(`${BASIS}/ava.json`, ALT);
    legeAn(`${BASIS}/allgemein.json`, { buero: 'Beispiel Architekten' });
    const { bueroAngaben, bueroOffen, e } = await start();
    expect(lies(`${BASIS}/allgemein.json`)).toMatchObject({ buero: 'Beispiel Architekten' });
    expect(bueroOffen(e)).toBe(true);
    expect(bueroAngaben(e).buero.split('\n')[0]).toBe('Musterbüro');
  });

  it('die Fußzeile der LV-PDF ist nicht die des Deckblatts', async () => {
    legeAn(`${BASIS}/allgemein.json`, { bueroProfil: { fusszeile: 'gemeinsam' } });
    legeAn(`${BASIS}/ava.json`, { ...ALT, deckblatt: { ...ALT.deckblatt, fusszeile: '' } });
    const { bueroAngaben, e } = await start();
    expect(bueroAngaben(e).fusszeile).toBe('gemeinsam');
  });
});

describe('Umsatzsteuer', () => {
  it('eine eigene Vorgabe der Rechnungsprüfung wird die gemeinsame', async () => {
    legeAn(`${BASIS}/ava.json`, ALT);
    await start();
    expect(lies(`${BASIS}/allgemein.json`)).toMatchObject({ umsatzsteuer: 7 });
    const { umsatzsteuerVorgabe, allgemeinLaden } = await import('@core/platform/konfig');
    await allgemeinLaden();
    expect(umsatzsteuerVorgabe()).toBe(7);
  });

  it('19 % stand ohne eigene Wahl in der Datei und wird nicht übernommen', async () => {
    legeAn(`${BASIS}/ava.json`, { pruefung: { mwstProzent: 19 } });
    await start();
    expect((lies(`${BASIS}/allgemein.json`) as { umsatzsteuer?: number } | undefined)?.umsatzsteuer).toBeUndefined();
  });

  it('gilt nur beim Anlegen: ein neues LV bekommt sie, ein vorhandenes behält seinen Satz', async () => {
    legeAn(`${BASIS}/allgemein.json`, { umsatzsteuer: 16 });
    const { useAva } = await start();
    const { allgemeinLaden } = await import('@core/platform/konfig');
    await allgemeinLaden();
    const { demoLaden } = await import('./demo');
    const { gewerkOrdner } = await import('./store');
    await demoLaden();
    const g8 = gewerkOrdner(useAva.getState().projekt!, 'G8')!;
    await useAva.getState().lvOeffnen('G8', g8.lvs[0]);
    expect(useAva.getState().lv!.lv.kopf.mwst).toBe(19);
    await useAva.getState().lvNeu(g8, 'G8', 'oalv', 'Neues LV');
    expect(useAva.getState().lv!.lv.kopf.mwst).toBe(16);
  });
});
