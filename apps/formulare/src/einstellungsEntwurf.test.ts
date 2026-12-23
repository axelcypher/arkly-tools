// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { VORGABE_EXPORT, VORGABE_KATALOG, VORGABE_VORLAGEN, vorlagenAus } from './antrag';
import { useAntrag } from './antragStore';
import { VORGABE_MERKMALE } from '@core/bedingung';
import { PERMIO_ENTWURF, entwurfAenderungen, entwurfSetzen, entwurfUebernehmen, entwurfVerwerfen, entwurfWert } from './einstellungsEntwurf';
import { formulareKonfigNeuLaden, mitFeld } from './formulareKonfig';
import { bueroAendern, useFormulare } from './store';

/** Feld der gemeinsamen Einstellungen (formulare.json), wie es geschrieben ist */
const lesen = (feld: string) => JSON.parse(localStorage.getItem('arch-tools:konfig:formulare') ?? '{}')[feld];

beforeEach(async () => {
  localStorage.clear();
  await formulareKonfigNeuLaden();
  entwurfVerwerfen();
  useFormulare.setState({ projektordner: [], rollenVorgaben: { '231': 'kreis' }, vorgabeAuswahl: ['Organisation'], profile: {} });
  useAntrag.setState({ einstellungen: { ...VORGABE_EXPORT }, merkmalDefinitionen: VORGABE_MERKMALE, katalog: structuredClone(VORGABE_KATALOG), vorlagen: structuredClone(VORGABE_VORLAGEN) });
});

describe('Entwurf der Seite PERMIO (zentraler Einstellungsdialog)', () => {
  it('Änderungen bleiben im Entwurf, bis „Übernehmen“ sie in den gemeinsamen Einstellungen speichert', async () => {
    entwurfSetzen('arten', ['BAUA', 'ABBR']);
    entwurfSetzen('ziel', 'pfad');
    entwurfSetzen('merkmale', [...VORGABE_MERKMALE, { name: 'Sonderbau', werte: ['ja', 'nein'] }]);
    entwurfSetzen('katalog', [...VORGABE_KATALOG].reverse());
    entwurfSetzen('rollenVorgaben', { '202': 'ich' });
    entwurfSetzen('vorgabeAuswahl', ['Organisation', 'Planung/Berechnungen']);
    expect(PERMIO_ENTWURF.geaendert()).toBe(true);
    // gespeichert ist noch nichts
    expect(useAntrag.getState().einstellungen.arten).toEqual(VORGABE_EXPORT.arten);
    expect(lesen('merkmale')).toBeUndefined();
    expect(lesen('katalog')).toBeUndefined();
    expect(useFormulare.getState().rollenVorgaben).toEqual({ '231': 'kreis' });

    await entwurfUebernehmen();
    expect(PERMIO_ENTWURF.geaendert()).toBe(false);
    expect(lesen('antrag')).toMatchObject({ arten: ['BAUA', 'ABBR'], ziel: 'pfad' });
    expect(lesen('merkmale').map((m: { name: string }) => m.name)).toContain('Sonderbau');
    expect(lesen('katalog').map((k: { id: string }) => k.id)).toEqual([...VORGABE_KATALOG].reverse().map((k) => k.id));
    expect(lesen('rollenVorgaben')).toEqual({ '202': 'ich' });
    expect(lesen('vorgabeAuswahl')).toEqual(['Organisation', 'Planung/Berechnungen']);
    expect(useFormulare.getState().rollenVorgaben).toEqual({ '202': 'ich' });
  });

  it('Verwerfen (Abbrechen, Esc) lässt alles, wie es war; ein Wert wie der gespeicherte gilt nicht als Änderung', () => {
    entwurfSetzen('arten', ['DENK']);
    entwurfVerwerfen();
    expect(entwurfWert('arten')).toEqual(VORGABE_EXPORT.arten);
    expect(lesen('antrag')).toBeUndefined();
    entwurfSetzen('rollenVorgaben', { '231': 'kreis' });
    expect(entwurfAenderungen()).toEqual([]);
  });

  it('„Vorgabe wiederherstellen“ entfernt den eigenen Wert (die App bringt ihre Vorgabe wieder mit)', async () => {
    await bueroAendern(mitFeld('katalog', [VORGABE_KATALOG[0]]), 'Antragsdokumente');
    expect(lesen('katalog')).toHaveLength(1);
    entwurfSetzen('katalog', null);
    expect(entwurfWert('katalog')).toEqual(VORGABE_KATALOG);
    await entwurfUebernehmen();
    expect(lesen('katalog')).toBeUndefined();
    expect(useAntrag.getState().katalog).toEqual(VORGABE_KATALOG);
  });

  it('Vorlagen auf Vorgabe, danach den Katalog geändert: Vorlagen leiten sich neu ab und werden als Vorgabe (ohne eigenen Eintrag) übernommen', async () => {
    await bueroAendern(mitFeld('antragsvorlagen', [{ id: 'eigen', name: 'Eigene', dokumente: [] }]), 'Antragsvorlagen');
    entwurfSetzen('vorlagen', null);
    const katalog = VORGABE_KATALOG.slice(1);
    entwurfSetzen('katalog', katalog);
    expect(entwurfWert('vorlagen')).toEqual(vorlagenAus(null, katalog));
    await entwurfUebernehmen();
    expect(lesen('antragsvorlagen')).toBeUndefined();
    expect(useAntrag.getState().vorlagen).toEqual(vorlagenAus(null, katalog));
  });

  it('Formulare zurücksetzen erst mit „Übernehmen“', async () => {
    await bueroAendern(mitFeld('profile', { 'nw019999|2026A': { abschnitte: { a: { sichtbar: false } }, zaehlt: {} } }), 'Gliederung');
    expect(Object.keys(useFormulare.getState().profile)).toEqual(['nw019999|2026A']);
    entwurfSetzen('profileZurueck', ['nw019999|2026A']);
    expect(Object.keys(useFormulare.getState().profile)).toEqual(['nw019999|2026A']);
    await entwurfUebernehmen();
    expect(useFormulare.getState().profile).toEqual({});
    expect(lesen('profile') ?? {}).toEqual({});
  });
});
