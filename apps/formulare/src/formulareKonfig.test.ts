// @vitest-environment happy-dom
/** Büroeinstellungen im gemeinsamen Speicher: Übernahme früherer Werte dieses Rechners, Notbetrieb, Laden, Schreibfehler */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Konfig from '@core/platform/konfig';

const ort = vi.hoisted(() => ({ notbetrieb: false, lesen: null as Promise<void> | null, schreibfehler: false }));
vi.mock('@core/platform/konfig', async (original) => {
  const echt = await original<typeof Konfig>();
  return {
    ...echt,
    konfigOrt: async () => ({ ordner: 'Z:/_config', basis: 'C:/Beispiel', modus: 'netzwerk', notbetrieb: ort.notbetrieb, gewaehlt: true }),
    konfigLesen: async (b: string) => {
      await ort.lesen;
      return echt.konfigLesen(b);
    },
    konfigAendern: async (b: string, f: (roh: unknown) => Record<string, unknown>) => {
      if (ort.notbetrieb) throw new Error('Notbetrieb');
      if (ort.schreibfehler) throw new Error('Datei gesperrt');
      return echt.konfigAendern(b, f);
    },
  };
});

import { lokaleUebernahmeEntscheiden } from '@core/einstellungen/lokaleUebernahme';
import { formulareKonfigAendern, formulareKonfigNeuLaden, formulareKonfigRoh, konfigFeld, konfigSperrgrund, mitEintrag, mitFeld, useFormulareKonfig } from './formulareKonfig';
import { useAntrag } from './antragStore';
import { PermioSeite } from './components/Einstellungen';
import { bueroAendern, useFormulare } from './store';
import { alterWert } from './bueroUebernahme';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATEI = 'arch-tools:konfig:formulare';
const zentral = () => JSON.parse(localStorage.getItem(DATEI) ?? '{}');
const alt = (schluessel: string, wert: unknown) => localStorage.setItem(schluessel, JSON.stringify(wert));
const profil = (titel: string) => ({ abschnitte: { a: { titel } }, zaehlt: {} });

beforeEach(async () => {
  Object.assign(ort, { notbetrieb: false, lesen: null, schreibfehler: false });
  localStorage.clear();
  await formulareKonfigNeuLaden();
});

describe('Übernahme früherer Werte dieses Rechners', () => {
  it('gemeinsam steht noch nichts: alles wird übernommen, der alte Eintrag bleibt – und einmal genügt', async () => {
    alt('formulare:profile', { 'nw1|2026A': profil('Bauherr') });
    alt('formulare:einstellungen', { zoom: 1, projektordner: ['C:/FORMA'], rollenVorgaben: { '202': 'ich' } });
    alt('formulare:export', { arten: ['BAUA', 'DENK'], ziel: 'pfad' });
    expect(await formulareKonfigNeuLaden()).toBe(0);
    expect(zentral()).toMatchObject({ profile: { 'nw1|2026A': profil('Bauherr') }, projektordner: ['C:/FORMA'], rollenVorgaben: { '202': 'ich' }, antrag: { arten: ['BAUA', 'DENK'], ziel: 'pfad' } });
    expect(JSON.parse(localStorage.getItem('formulare:profile')!)).toEqual({ 'nw1|2026A': profil('Bauherr') });
    expect(useFormulare.getState().projektordner).toEqual(['C:/FORMA']);
    expect(useAntrag.getState().einstellungen).toMatchObject({ arten: ['BAUA', 'DENK'], ziel: 'pfad' });
    // später gelöscht: Der alte Wert kommt nicht wieder
    await formulareKonfigAendern(mitEintrag('profile', 'nw1|2026A', undefined));
    await formulareKonfigNeuLaden();
    expect(zentral().profile).toEqual({});
  });

  it('weicht eine Gliederung ab, gilt das Gemeinsame, bis der Nutzer entscheidet – die übrigen kommen dazu', async () => {
    alt(DATEI, { profile: { 'nw1|2026A': profil('Büro'), 'nw2|2026A': profil('Nur im Büro') } });
    alt('formulare:profile', { 'nw1|2026A': profil('Hier'), 'nw3|2026A': profil('Nur hier') });
    expect(await formulareKonfigNeuLaden()).toBe(1);
    expect(zentral().profile).toEqual({ 'nw1|2026A': profil('Büro'), 'nw2|2026A': profil('Nur im Büro'), 'nw3|2026A': profil('Nur hier') });
    await lokaleUebernahmeEntscheiden('permio:profile:nw1|2026A', 'alt');
    expect(zentral().profile['nw1|2026A']).toEqual(profil('Hier'));
    expect(await formulareKonfigNeuLaden()).toBe(0);
  });

  it('Antragsmerkmale: abweichende Werte werden nie still zusammengeführt, eigene ergänzt', async () => {
    const gemeinsam = [{ name: 'Bauabschnitt', werte: ['1', '2'] }];
    alt(DATEI, { merkmale: gemeinsam });
    alt('formulare:merkmale', [{ name: 'Bauabschnitt', werte: ['1', '2', '3'] }, { name: 'Beispielmerkmal', werte: ['ja'] }]);
    expect(await formulareKonfigNeuLaden()).toBe(1);
    expect(zentral().merkmale).toEqual([...gemeinsam, { name: 'Beispielmerkmal', werte: ['ja'] }]);
    await lokaleUebernahmeEntscheiden('permio:merkmale:bauabschnitt', 'gemeinsam');
    expect(zentral().merkmale[0]).toEqual(gemeinsam[0]);
    expect(await formulareKonfigNeuLaden()).toBe(0);
  });

  it('auf die Vorgabe zurückgesetzt: ein abweichender früherer Wert meldet sich nicht wieder und kommt nicht zurück', async () => {
    alt(DATEI, { profile: { 'nw1|2026A': profil('Büro') }, rollenVorgaben: { '202': 'ich' }, oapWahl: { BS9: 'Planung/Neu.oap' }, vorgabeAuswahl: ['Planung'], antrag: { arten: ['BAUA'] } });
    alt('formulare:profile', { 'nw1|2026A': profil('Hier') });
    alt('formulare:einstellungen', { rollenVorgaben: { '202': 'andere' }, oapWahl: { BS9: 'Planung/Alt.oap' }, vorgabeAuswahl: ['Früher'] });
    alt('formulare:export', { arten: ['BAUA', 'DENK'] });
    expect(await formulareKonfigNeuLaden()).toBeGreaterThan(0);
    await formulareKonfigAendern((k) => ({ ...k, profile: {}, rollenVorgaben: {}, oapWahl: {}, vorgabeAuswahl: [], antrag: { arten: [] } }));
    expect(await formulareKonfigNeuLaden()).toBe(0);
    expect(zentral()).toMatchObject({ profile: {}, rollenVorgaben: {}, oapWahl: {}, vorgabeAuswahl: [], antrag: { arten: [] } });
  });

  it('Formularordner werden vereinigt; gemerkte Adressen ergänzt, ohne vorhandene zu verdoppeln', async () => {
    const da = { schluessel: 'e:1', texte: { '40': 'Muster GmbH', '110': 'Musterstadt' }, geaendert: 5 };
    alt(DATEI, { projektordner: ['Z:/FORMA'], adressen: [da] });
    alt('formulare:einstellungen', { projektordner: ['z:/forma', 'C:/FORMA'] });
    alt('formulare:stammdaten', [{ name: 'Beispiel, Erika', werte: { '40': 'Beispiel', '30': 'Erika' } }]);
    await formulareKonfigNeuLaden();
    expect(zentral().projektordner).toEqual(['Z:/FORMA', 'C:/FORMA']);
    expect(zentral().adressen).toHaveLength(2);
    expect(zentral().adressen[0]).toEqual(da);
    expect(zentral().adressen[1].texte).toEqual({ '40': 'Beispiel', '30': 'Erika' });
  });
});

describe('Listen, die das Büro bewusst geleert hat', () => {
  it('ein Rechner mit eigenen alten Einträgen füllt sie nicht wieder', async () => {
    alt(DATEI, { antragsvorlagen: [], katalog: [], merkmale: [] });
    alt('formulare:vorlagen', [{ id: 'eigene', name: 'Eigene', art: 'BAUA', dokumente: [] }]);
    alt('formulare:katalog', [{ id: 'eigenes', titel: 'Eigenes Dokument', art: 'datei' }]);
    alt('formulare:merkmale', [{ name: 'Eigenes Merkmal', werte: ['ja', 'nein'] }]);
    // Gegenprobe: ohne gemeinsamen Eintrag gelten alle drei noch von diesem Rechner
    expect(['antragsvorlagen', 'katalog', 'merkmale'].map((f) => alterWert(f) !== undefined)).toEqual([true, true, true]);
    await formulareKonfigNeuLaden();
    expect(zentral()).toMatchObject({ antragsvorlagen: [], katalog: [], merkmale: [] });
  });
});

describe('Notbetrieb, Laden, Schreibfehler', () => {
  it('Notbetrieb: nichts wird geschrieben oder übernommen, der frühere Wert gilt weiter', async () => {
    ort.notbetrieb = true;
    alt('formulare:profile', { 'nw1|2026A': profil('Hier') });
    await formulareKonfigNeuLaden();
    expect(konfigSperrgrund()).toContain('nur lesbar');
    expect(konfigFeld('profile')).toEqual({ 'nw1|2026A': profil('Hier') });
    expect(await bueroAendern(mitFeld('profile', {}), 'Gliederung')).toBe(false);
    expect(useFormulare.getState().meldung).toMatchObject({ art: 'fehler', text: expect.stringContaining('nur lesbar') });
    expect(localStorage.getItem(DATEI)).toBeNull();
  });

  it('bis gelesen ist, wartet eine Änderung – sie überschreibt nichts vom Netzlaufwerk', async () => {
    alt(DATEI, { profile: { 'nw1|2026A': profil('Büro') } });
    let frei = () => undefined as void;
    ort.lesen = new Promise((r) => (frei = r));
    const laden = formulareKonfigNeuLaden();
    const aendern = formulareKonfigAendern(mitEintrag('profile', 'nw2|2026A', profil('Neu')));
    frei();
    await Promise.all([laden, aendern]);
    expect(Object.keys(zentral().profile)).toEqual(['nw1|2026A', 'nw2|2026A']);
  });

  it('scheitert das Schreiben, nimmt die Oberfläche die Änderung zurück und meldet es', async () => {
    ort.schreibfehler = true;
    const lauf = bueroAendern(mitFeld('rollenVorgaben', { '202': 'ich' }), 'Vorgaben je Rolle');
    await vi.waitFor(() => expect(formulareKonfigRoh().rollenVorgaben ?? useFormulare.getState().meldung).toBeTruthy());
    expect(await lauf).toBe(false);
    expect(useFormulare.getState().rollenVorgaben).toEqual({});
    expect(useFormulare.getState().meldung?.text).toContain('Vorgaben je Rolle nicht gespeichert: Datei gesperrt');
  });

  it('Seite PERMIO: gesperrt, bis gelesen ist – ein Entwurf aus Vorgaben ersetzte sonst Listen des Büros', async () => {
    alt(DATEI, { projektordner: ['Z:/FORMA'] });
    let frei = () => undefined as void;
    ort.lesen = new Promise((r) => (frei = r));
    useFormulareKonfig.setState({ geladen: false });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      act(() => root.render(createElement(PermioSeite)));
      expect(host.querySelector('fieldset')!.disabled).toBe(true);
      expect(host.querySelector('.meldung')!.textContent).toBe('Einstellungen werden gelesen.');
      await act(async () => {
        frei();
        await formulareKonfigNeuLaden();
      });
      expect(host.querySelector('fieldset')!.disabled).toBe(false);
      expect(host.querySelector('.meldung.warnung')).toBeNull();
      expect(host.textContent).toContain('Z:/FORMA');
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
