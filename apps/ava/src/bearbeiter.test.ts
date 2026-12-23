// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { deckblattDaten } from './abrechnung/ablauf';
import { verfasserNeu } from './components/bauleitung/gemeinsam';
import { demoLaden } from './demo';
import { bearbeiterVon, globaleAva } from './platzhalter';
import { useAva } from './store';

/** „i.A.“ in Freigaben, Protokollen, Bautagebuch und Mängelanzeigen: überall derselbe Name */

const setzen = (projekt: string, bueroweit: string) => {
  const s = useAva.getState();
  useAva.setState({
    projekt: { ...s.projekt!, meta: { ...s.projekt!.meta, bearbeiter: projekt } },
    einstellungen: { ...s.einstellungen, deckblatt: { ...s.einstellungen.deckblatt, bearbeiter: bueroweit } },
  });
};
/** Name an jeder Stelle: Bauleitung, Freigabe, Platzhalter der Dateinamen und Mails */
const stellen = () => {
  const { projekt, einstellungen, kontext } = useAva.getState();
  const d = { gewerk: 'G8', art: 'AB', firma: 'F', betrag: 1 } as Parameters<typeof deckblattDaten>[1];
  return {
    bauleitung: verfasserNeu(),
    freigabe: deckblattDaten(kontext()!, d).bearbeiter,
    platzhalter: globaleAva(projekt!.meta, projekt!.name, einstellungen.deckblatt.bearbeiter).BEARBEITER,
  };
};

beforeEach(async () => void (await demoLaden()));

describe('Bearbeiter', () => {
  it('der Bearbeiter des Projekts geht dem büroweiten Eintrag überall vor', () => {
    setzen('Erika Beispiel', 'Max Muster');
    expect(stellen()).toEqual({ bauleitung: 'Erika Beispiel', freigabe: 'i.A. Erika Beispiel', platzhalter: 'Erika Beispiel' });
  });

  it('ohne Bearbeiter im Projekt gilt überall der büroweite Eintrag', () => {
    setzen('  ', 'Max Muster');
    expect(stellen()).toEqual({ bauleitung: 'Max Muster', freigabe: 'i.A. Max Muster', platzhalter: 'Max Muster' });
  });

  it('ohne beide Angaben leer', () => {
    expect(bearbeiterVon({ bearbeiter: '' })).toBe('');
    expect(bearbeiterVon({ bearbeiter: '' }, ' ')).toBe('');
  });
});
