import { describe, expect, it } from 'vitest';
import { artAusText } from './aggregat';
import type { Rechnungsart } from './benennung';
import { artenAusText, artTyp, mitArtTyp, VORGABE_ARTEN } from './benennung';
import { adresseKopf, emlBauen } from './mail';

describe('eigene Rechnungsarten', () => {
  it('neue Art bekommt ihren Typ nach dem Namen, eine umbenannte behält ihn', () => {
    const neu = artenAusText('AZ = Abschlagszahlung\nSZ = Schlussrechnung\nTS = Teilschlussrechnung\nX = Gutschrift', []);
    expect(neu.map((a) => [a.kuerzel, a.name, artTyp(a)])).toEqual([
      ['AZ', 'Abschlagszahlung', 'abschlag'],
      ['SZ', 'Schlussrechnung', 'schluss'],
      ['TS', 'Teilschlussrechnung', 'teilschluss'],
      ['X', 'Gutschrift', 'einzel'],
    ]);
    // von Hand gewählter Typ bleibt beim Ändern des Kürzels
    const gewaehlt: Rechnungsart[] = [mitArtTyp({ kuerzel: 'X', name: 'Sonderrechnung' }, 'abschlag')];
    expect(artTyp(artenAusText('SO = Sonderrechnung', gewaehlt)[0])).toBe('abschlag');
    expect(artenAusText(VORGABE_ARTEN.map((a) => `${a.kuerzel} = ${a.name}`).join('\n'), VORGABE_ARTEN)).toEqual(VORGABE_ARTEN);
  });

  it('eigene Kürzel werden in der Rechnungsliste erkannt, die üblichen weiter', () => {
    const arten = artenAusText('AZ = Abschlagszahlung\nA+ = Zusatz', []);
    expect(artAusText('Fenster Muster, AZ3', arten)).toEqual({ art: 'AZ', lfd: 3 });
    expect(artAusText('Fenster Muster, a+ 2', arten)).toEqual({ art: 'A+', lfd: 2 });
    expect(artAusText('Fenster Muster, TSR1', arten)).toEqual({ art: 'TSR', lfd: 1 });
    expect(artAusText('Fenster Muster, AZ3')).toEqual({});
  });
});

describe('Mailadressen im Kopf', () => {
  it('kodiert nur den Namen, die Adresse bleibt lesbar', () => {
    expect(adresseKopf('h@example.org')).toBe('h@example.org');
    expect(adresseKopf('Beier Hans <b@example.org>')).toBe('Beier Hans <b@example.org>');
    expect(adresseKopf('Beier, Hans <b@example.org>')).toBe('"Beier, Hans" <b@example.org>');
    expect(adresseKopf('"Beier, Hans" <b@example.org>')).toBe('"Beier, Hans" <b@example.org>');
    expect(adresseKopf('Müller, Hans <h@example.org>')).toMatch(/^=\?UTF-8\?B\?[^ ]+\?= <h@example\.org>$/);
    const eml = new TextDecoder().decode(emlBauen({ an: ['Müller, Hans <h@example.org>', 'x@example.org'], betreff: 'Test', text: '', anhaenge: [] }, new Date(2026, 1, 1)));
    expect(eml).toMatch(/^To: =\?UTF-8\?B\?\S+\?= <h@example\.org>, x@example\.org\r\n/);
  });

  it('Zeilenumbruch in der Angabe setzt keine weitere Kopfzeile', () => {
    expect(adresseKopf('Hans\r\nBcc: y@example.org <h@example.org>')).not.toMatch(/[\r\n]/);
  });
});
