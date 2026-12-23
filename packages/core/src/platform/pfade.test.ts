import { describe, expect, it } from 'vitest';
import { dateiname, endung, istPfad, ohneEndung, ordnerRelativ, ordnerVon, relativ, sichererName, verbinde } from './pfade';

describe('Pfade', () => {
  it('Ordner einer Datei – die Laufwerkswurzel behält ihren Trenner', () => {
    expect(ordnerVon('C:\\Projekte\\Haus.oap')).toBe('C:\\Projekte');
    expect(ordnerVon('C:\\Haus.oap')).toBe('C:\\');
    expect(ordnerVon('/Haus.oap')).toBe('/');
    expect(ordnerVon('/p/Haus.oap')).toBe('/p');
    expect(ordnerVon('\\\\server\\Projekte\\Haus.oap')).toBe('\\\\server\\Projekte');
    expect(ordnerVon('Haus.oap')).toBeNull();
    expect(ordnerVon(null)).toBeNull();
    expect(ordnerRelativ('02 Pläne/GP/Plan.pdf')).toBe('02 Pläne/GP');
    expect(ordnerRelativ('Plan.pdf')).toBe('');
  });

  it('Name, Endung, vollständig', () => {
    expect(dateiname('C:\\a\\b.pdf')).toBe('b.pdf');
    expect(ohneEndung('Haus 1.2.oap')).toBe('Haus 1.2');
    expect(endung('C:\\a.b\\Plan.PDF')).toBe('pdf');
    expect(endung('C:\\a.b\\Plan')).toBe('');
    expect(endung('.gitignore')).toBe('');
    expect([istPfad('C:/x'), istPfad('\\\\s\\x'), istPfad('x/y')]).toEqual([true, true, false]);
  });

  it('verbinden mit dem Trenner des Ordners', () => {
    expect(verbinde('C:\\P\\', 'a/b.oap')).toBe('C:\\P\\a\\b.oap');
    expect(verbinde('C:\\', 'b.oap')).toBe('C:\\b.oap');
    expect(verbinde('/p', 'a/b')).toBe('/p/a/b');
    expect(verbinde('/', 'a')).toBe('/a');
  });

  it('relativ: ohne Groß-/Kleinschreibung, nur ganze Ordnernamen', () => {
    expect(relativ('c:\\projekte\\Haus', 'C:\\Projekte\\haus\\00 Projekt\\Haus.oap')).toBe('00 Projekt/Haus.oap');
    expect(relativ('C:\\Haus', 'C:\\Haus 2\\x.oap')).toBeNull();
    expect(relativ('/', '/x.oap')).toBe('x.oap');
  });

  it('sichere Namen', () => {
    expect(sichererName('A/B: "Test"')).toBe('A_B_ _Test_');
    expect(sichererName('A/B', { ersatz: ' ' })).toBe('A B');
    expect(sichererName(' ', { leer: 'Projekt' })).toBe('Projekt');
    expect(sichererName('Haus. ', { streng: true })).toBe('Haus');
    expect(sichererName('con.txt', { streng: true })).toBe('_con.txt');
    // „$&“ im Ersatz ist Text, kein Muster
    expect(sichererName('a/b', { ersatz: '$&' })).toBe('a$&b');
  });
});
