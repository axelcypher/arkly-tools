// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attrappe, BASIS, installieren, legeAn, lies, NAS } from '@core/__fixtures__/konfigAttrappe';

/** eigene Domains (Mails): Ergänzungen eines anderen Rechners bleiben erhalten */

beforeEach(() => {
  vi.resetModules();
  installieren();
  localStorage.clear();
});

describe('ATLAS: eigene Domains im gemeinsamen Konfigurationsordner', () => {
  it('Hinzufügen und Entfernen wirken auf den frisch gelesenen Stand', async () => {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${NAS}/mails.json`, { eigene: ['buero.de'] });
    const { useMails } = await import('./mailStore');
    await useMails.getState().laden();
    // ein anderer Rechner ergänzt
    legeAn(`${NAS}/mails.json`, { eigene: ['buero.de', 'partner.de'] });
    await useMails.getState().setEigene(['buero.de', 'neu.de']);
    expect(lies(`${NAS}/mails.json`)).toEqual({ eigene: ['buero.de', 'partner.de', 'neu.de'] });
    expect(useMails.getState().eigene).toEqual(['buero.de', 'partner.de', 'neu.de']);
    await useMails.getState().setEigene(['partner.de', 'neu.de']);
    expect(lies(`${NAS}/mails.json`)).toEqual({ eigene: ['partner.de', 'neu.de'] });
  });

  it('nicht gespeichert (Netzlaufwerk weg): Anzeige zurück auf den gültigen Stand, Meldung', async () => {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${NAS}/mails.json`, { eigene: ['buero.de'] });
    const { useMails } = await import('./mailStore');
    await useMails.getState().laden();
    attrappe.nasErreichbar = false;
    await useMails.getState().setEigene(['buero.de', 'neu.de']);
    expect(useMails.getState().eigene).toEqual(['buero.de']);
    expect(useMails.getState().fehler).toContain('nicht erreichbar');
  });

  it('Notbetrieb: die Meldung „nicht gespeichert“ übersteht das Neuladen und entfällt mit dem nächsten Speichern', async () => {
    legeAn(`${BASIS}/konfig.json`, { modus: 'netzwerk', ordner: NAS });
    legeAn(`${NAS}/mails.json`, { eigene: ['buero.de'] });
    const { useMails } = await import('./mailStore');
    await useMails.getState().laden();
    attrappe.nasErreichbar = false;
    await useMails.getState().setEigene(['buero.de', 'neu.de']);
    await useMails.getState().laden();
    expect(useMails.getState().fehler).toContain('nicht erreichbar');
    attrappe.nasErreichbar = true;
    await (await import('@core/platform/konfig')).konfigOrtNeuPruefen();
    await useMails.getState().setEigene(['buero.de', 'neu.de']);
    expect(useMails.getState().fehler).toBeNull();
    expect(lies(`${NAS}/mails.json`)).toEqual({ eigene: ['buero.de', 'neu.de'] });
  });

  it('Korrektur nicht gespeichert: nur sie wird zurückgenommen, eine inzwischen gespeicherte andere bleibt', async () => {
    const { useMails } = await import('./mailStore');
    await useMails.getState().laden();
    // die erste scheitert an einem dauernd dazwischen schreibenden Rechner, die zweite gelingt danach
    let n = 0;
    legeAn(`${BASIS}/mails.json`, { eigene: [] });
    attrappe.dazwischen = (pfad) => {
      if (pfad.endsWith('mails.json') && n < 5) legeAn(pfad, { eigene: [], n: ++n });
    };
    const k = { name: 'Muster, Max', mail: 'max.muster@statik-muster.example' };
    const erste = useMails.getState().setKorrektur('a@muster.example', k);
    const zweite = useMails.getState().setKorrektur('b@muster.example', k);
    await erste;
    expect(Object.keys(useMails.getState().korrekturen)).toEqual(['b@muster.example']);
    await zweite;
    expect(Object.keys(useMails.getState().korrekturen)).toEqual(['b@muster.example']);
  });
});
