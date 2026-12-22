import { describe, expect, it } from 'vitest';
import { computeProject } from '@core/calc';
import { rectPoints } from '@core/geometry';
import { createProject, createRoom } from '@core/model';
import { csvText, projectToCsv } from './export';

describe('CSV: Texte vor Umdeutung durch Excel schützen', () => {
  it('Zahlen- und Datumsähnliches sowie Formelzeichen als Textformel, übrige Texte unverändert', () => {
    for (const s of ['1.05', '0.01', '12', '2026-14', '1/2', '1E5', '3. Mai', 'Mai 2026', '1-Jan-26', '12,5 %']) expect(csvText(s), s).toBe(`="${s}"`);
    for (const s of ['=1+1', '+49 2921 1', '-Abstell', '@A1', ' =1+1', '\tx']) expect(csvText(s), s).toBe(`="${s}"`);
    expect(csvText('=HYPERLINK("x")')).toBe('="=HYPERLINK(""x"")"');
    for (const s of ['', 'Küche', 'WE 01', '1. OG', 'K.01', '1.05a', 'Maisonette 2', 'Dezernat 3', 'Lindenweg 7a, 59494 Soest', 'Bad/WC']) expect(csvText(s), s).toBe(s);
  });

  it('über 255 Zeichen mit Hochkomma statt Textformel', () => {
    const lang = `=${'x'.repeat(300)}`;
    expect(csvText(lang)).toBe(`'${lang}`);
  });

  it('in der Datei: Raumnummer und Formelname geschützt, Flächen (auch negative) bleiben Zahlen', () => {
    const p = createProject('=2+2');
    const raum = createRoom(rectPoints({ x: 0, y: 0 }, { x: 5, y: 4 }), '1.05', '=1+1');
    const pfeiler = { ...createRoom(rectPoints({ x: 1, y: 1 }, { x: 1.5, y: 1.5 }), '', 'Pfeiler'), subtract: true };
    p.storeys[0].shapes.push(raum, pfeiler);
    const csv = projectToCsv(p, computeProject(p));
    expect(csv).toContain('Projekt;"=""=2+2"""');
    expect(csv).toContain(';"=""1.05""";"=""=1+1""";');
    expect(csv).toContain(';20,00;');
    expect(csv).toContain(';-0,25;');
  });
});
