// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { avaAus } from '../avaDaten';
import { mitAltemTitelbild, mitTitelbild, titelbildAngabe, titelbildPfad } from './titelbild';

const ORDNER = 'P:\\Projekte\\P01 Musterhaus';
const ALT = `fabrio:lv-pdf-bild:${ORDNER}`;
const leer = () => avaAus(undefined);

beforeEach(() => localStorage.clear());

describe('Titelbild des LV', () => {
  it('im Projektordner relativ, sonst vollständig; gelesen wird immer der vollständige Pfad', () => {
    expect(titelbildAngabe(ORDNER, `${ORDNER}\\Bilder\\Ansicht.jpg`)).toBe('Bilder/Ansicht.jpg');
    expect(titelbildAngabe(ORDNER, 'Z:\\Fotos\\Ansicht.jpg')).toBe('Z:\\Fotos\\Ansicht.jpg');
    const a = mitTitelbild(leer(), ORDNER, `${ORDNER}\\Bilder\\Ansicht.jpg`);
    expect(titelbildPfad(ORDNER, a)).toBe(`${ORDNER}\\Bilder\\Ansicht.jpg`);
    // derselbe Eintrag auf einem Rechner mit anderem Laufwerk
    expect(titelbildPfad('X:\\P01 Musterhaus', a)).toBe('X:\\P01 Musterhaus\\Bilder\\Ansicht.jpg');
    expect(titelbildPfad(ORDNER, mitTitelbild(leer(), ORDNER, 'Z:\\Fotos\\Ansicht.jpg'))).toBe('Z:\\Fotos\\Ansicht.jpg');
  });

  it('steht in der Projektdatei und übersteht das Lesen; Unbrauchbares entfällt', () => {
    const a = mitTitelbild(leer(), ORDNER, `${ORDNER}\\Ansicht.jpg`);
    expect(avaAus(JSON.parse(JSON.stringify(a))).lvTitelbild).toBe('Ansicht.jpg');
    expect(avaAus({ lvTitelbild: 5 })).not.toHaveProperty('lvTitelbild');
    expect(leer()).not.toHaveProperty('lvTitelbild');
  });

  it('der frühere Wert dieses Rechners gilt weiter und wird übernommen, solange im Projekt nichts gewählt ist', () => {
    localStorage.setItem(ALT, `${ORDNER}\\alt.jpg`);
    expect(titelbildPfad(ORDNER, leer())).toBe(`${ORDNER}\\alt.jpg`);
    expect(mitAltemTitelbild(leer(), ORDNER).lvTitelbild).toBe('alt.jpg');
    // ein anderer Rechner hat schon gewählt: nichts überschreiben
    const gewaehlt = mitTitelbild(leer(), ORDNER, `${ORDNER}\\neu.jpg`);
    expect(mitAltemTitelbild(gewaehlt, ORDNER)).toBe(gewaehlt);
    // der Altwert bleibt stehen (ältere FABRIO-Version auf demselben Rechner)
    expect(localStorage.getItem(ALT)).toBe(`${ORDNER}\\alt.jpg`);
  });

  it('bewusst ohne Bild: der frühere Wert kehrt nicht zurück', () => {
    localStorage.setItem(ALT, `${ORDNER}\\alt.jpg`);
    const ohne = avaAus(JSON.parse(JSON.stringify(mitTitelbild(leer(), ORDNER, ''))));
    expect(titelbildPfad(ORDNER, ohne)).toBe('');
    expect(mitAltemTitelbild(ohne, ORDNER).lvTitelbild).toBe('');
  });
});
