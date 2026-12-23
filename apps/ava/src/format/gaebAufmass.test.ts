import { strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { musterLv } from '../__fixtures__/muster';
import type { Aufmass } from '../abrechnung/aufmass';
import { mengenJeOz, ozSchluessel } from '../abrechnung/aufmass';
import { ozVoll, positionen } from '../lv/modell';
import { aufmassAusGaeb, gaebAufmassLesen, rebLesen, rebZeile, rebZeilenVon, x31Schreiben } from './gaebAufmass';

const lv = musterLv();
const [p1, p2] = positionen(lv).map(({ pos, pfad }) => ozVoll(pfad, pos));
const aufmass = (): Aufmass => ({
  gewerk: 'G8',
  lv: 'lv.aslv',
  staende: [{ nr: 1, bezeichnung: '1. Abschlagsrechnung', datum: '2026-11-30' }],
  zeilen: [
    { id: 'a', oz: p1, stand: 1, text: 'EG', ansatz: '2 × 3,50 × 2,75' },
    { id: 'b', oz: p1, stand: 1, text: 'Abzug Tür Flur', ansatz: '-1,01*2,135' },
    { id: 'c', oz: p2, stand: 1, ansatz: '4' },
    { id: 'd', oz: p2, stand: 0, ansatz: '99' },
  ],
});

describe('Aufmaßzeile nach REB 23.003', () => {
  it('Spalten: Kennzeichen 13, Erläuterung 14–22, Formel 91 in 30–31, Werte ab 32, Blattadresse 70–75', () => {
    const r = rebZeile({ kz: '', text: 'EG', formel: '91', werte: '2*3,50*2,75' }, 27);
    expect(r).toHaveLength(75);
    expect(r.slice(13, 15)).toBe('EG');
    expect(r.slice(29, 31)).toBe('91');
    expect(r.slice(31, 42)).toBe('2*3,50*2,75');
    expect(r.slice(69, 75)).toBe('0002B0');
    expect(rebLesen(r)).toEqual({ kz: '', text: 'EG', formel: '91', werte: '2*3,50*2,75' });
  });

  it('langer Text als Kommentarzeile davor, zu langer Ansatz als Ergebnis mit dem Ansatz im Kommentar', () => {
    expect(rebZeilenVon({ id: 'x', oz: '1', stand: 1, text: 'Abzug Tür Flur', ansatz: '-1,01×2,135' }).map((r) => r.kz)).toEqual(['*', '']);
    const lang = rebZeilenVon({ id: 'x', oz: '1', stand: 1, ansatz: '(1,25 + 2,50 + 3,75 + 4,00) × (2,10 + 0,15) × 3 − 0,5 × 1,25' });
    expect(lang[0].kz).toBe('*');
    expect(lang[1].werte).toMatch(/^\d+,?\d*$/);
  });

  it('kurze Textzeile ohne Ansatz (Überschrift „EG“) als Kommentarzeile', () => {
    expect(rebZeilenVon({ id: 'x', oz: '1', stand: 1, text: 'EG', ansatz: '' })).toEqual([{ kz: '*', text: 'EG', formel: '', werte: '' }]);
  });

  it('gekürzte Zeilen anderer Programme: Ergebnis hinter „=“ und Blattadresse fallen weg', () => {
    expect(rebLesen(' 910,25= 0001D0 ')).toMatchObject({ kz: '', werte: '910,25' });
    expect(rebLesen(' *Aufmaß am 11 12 2014 0001B0 ')).toMatchObject({ kz: '*', text: 'Aufmaß am 11 12 2014' });
  });
});

describe('GAEB X31', () => {
  it('Stand 1 hinaus und wieder hinein: gleiche Zeilen und Mengen, Datum aus der Kopfzeile', () => {
    const a = aufmass();
    const xml = x31Schreiben(lv, a, { stand: 1, bezeichnung: '1. Abschlagsrechnung', datum: '2026-11-30', jetzt: new Date(2026, 11, 2) });
    const t = strFromU8(xml);
    expect(t).toContain('xmlns="http://www.gaeb.de/GAEB_DA_XML/DA31/3.3"');
    expect(t).toContain('<DP>31</DP>');
    expect(t).toContain('<MethodDescription>REB23003-2009</MethodDescription>');
    expect(t).not.toContain('99');
    const g = gaebAufmassLesen(xml);
    expect(g.dp).toBe(31);
    expect(g.datum).toBe('2026-11-30');
    expect(g.positionen.map((p) => ozSchluessel(p.oz))).toEqual([ozSchluessel(p1), ozSchluessel(p2)]);
    expect(g.positionen[0].zeilen).toEqual([
      { text: 'EG', ansatz: '2 × 3,50 × 2,75' },
      { text: 'Abzug Tür Flur', ansatz: '-1,01 × 2,135' },
    ]);
    // in ein leeres Aufmaß als Stand 2: dieselben Mengen wie Stand 1
    const leer: Aufmass = { ...a, zeilen: [] };
    const r = aufmassAusGaeb(lv, leer, g, 2);
    expect(r.ohnePosition).toEqual([]);
    expect(r.positionen).toBe(2);
    expect(mengenJeOz(r.aufmass, (s) => s === 2)).toEqual(mengenJeOz(a, (s) => s === 1));
  });

  it('Mengenermittlung (ohne Datum) mit Überschrift: Kopfzeile erkannt, Überschrift bleibt eigene Textzeile', () => {
    const a: Aufmass = {
      ...aufmass(),
      zeilen: [
        { id: 'u', oz: p1, stand: 0, text: 'EG', ansatz: '' },
        { id: 'v', oz: p1, stand: 0, text: 'Wand', ansatz: '2 × 3' },
      ],
    };
    const g = gaebAufmassLesen(x31Schreiben(lv, a, { stand: 0, bezeichnung: 'Mengenermittlung' }));
    expect(g.datum).toBeUndefined();
    expect(g.positionen[0].zeilen).toEqual([
      { text: 'EG', ansatz: '' },
      { text: 'Wand', ansatz: '2 × 3' },
    ]);
  });

  it('Stand ohne Zeilen: Fehler mit Grund', () => {
    expect(() => x31Schreiben(lv, { ...aufmass(), zeilen: [] }, { stand: 1, bezeichnung: 'x' })).toThrow(/keine Aufmaßzeilen/);
  });
});

describe('GAEB X89 (Rechnung lesen)', () => {
  const x89 = (qty: string, mitAufmass: boolean) =>
    new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA89/3.3">
  <GAEBInfo><Date>2026-12-01</Date></GAEBInfo>
  <Award><DP>89</DP>
    <InvoiceInfo><InvoiceNo>R-2026-17</InvoiceNo><InvoiceDate>2026-11-28</InvoiceDate></InvoiceInfo>
    <BoQ><BoQInfo><Totals><TotalNet>1234.50</TotalNet><TotalGross>1469.06</TotalGross></Totals></BoQInfo>
      ${p1
        .split('.')
        .slice(0, -1)
        .map((t) => `<BoQBody><BoQCtgy RNoPart="${t}">`)
        .join('')}<BoQBody><Itemlist>
        <Item RNoPart="${p1.split('.').at(-1)}"><Qty>${qty}</Qty>${mitAufmass ? '<QtyDeterm><QDetermItem><QTakeoff Row=" 12,5= 0001A0 "/></QDetermItem></QtyDeterm>' : ''}</Item>
        <Item RNoPart="9999"><Qty>1</Qty></Item>
      </Itemlist></BoQBody>${'</BoQCtgy></BoQBody>'.repeat(p1.split('.').length - 1)}
    </BoQ>
  </Award>
</GAEB>`);

  it('Rechnungsangaben, Aufmaßzeilen der Rechnung; unbekannte OZ werden gemeldet', () => {
    const g = gaebAufmassLesen(x89('12.5', true));
    expect(g.dp).toBe(89);
    expect(g.rechnung).toEqual({ nr: 'R-2026-17', datum: '2026-11-28', art: undefined, netto: 1234.5, brutto: 1469.06 });
    const r = aufmassAusGaeb(lv, { ...aufmass(), zeilen: [] }, g, 1);
    expect(r.aufmass.zeilen.map((z) => z.ansatz)).toEqual(['12,5']);
    expect(r.ohnePosition.length).toBe(1);
  });

  it('nur Mengen, kumuliert: es zählt der Zuwachs gegenüber den Ständen davor', () => {
    const a = aufmass();
    const vorher = mengenJeOz(a, (s) => s === 1).get(ozSchluessel(p1))!;
    const g = gaebAufmassLesen(x89(String(vorher + 5), false));
    const r = aufmassAusGaeb(lv, a, g, 2, { kumuliert: true });
    const neu = r.aufmass.zeilen.filter((z) => z.stand === 2);
    expect(neu).toHaveLength(1);
    expect(neu[0].ansatz).toBe('5');
  });

  it('nur Mengen, kumuliert: Menge 0 nimmt bisher Abgerechnetes zurück; einzeln gelesen entsteht keine Zeile', () => {
    const a = aufmass();
    const vorher = mengenJeOz(a, (s) => s === 1).get(ozSchluessel(p1))!;
    expect(vorher).toBeGreaterThan(0);
    const g = gaebAufmassLesen(x89('0', false));
    const r = aufmassAusGaeb(lv, a, g, 2, { kumuliert: true });
    expect(r.positionen).toBe(1);
    expect(mengenJeOz(r.aufmass, (s) => s >= 1).get(ozSchluessel(p1))).toBeCloseTo(0, 6);
    expect(aufmassAusGaeb(lv, a, g, 2).zeilen).toBe(0);
    // bisher nichts abgerechnet: nichts zurückzunehmen
    expect(aufmassAusGaeb(lv, { ...a, zeilen: [] }, g, 2, { kumuliert: true }).zeilen).toBe(0);
  });

  it('andere Phase: verständlicher Fehler', () => {
    expect(() => gaebAufmassLesen(new TextEncoder().encode('<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"><Award><DP>83</DP><BoQ/></Award></GAEB>'))).toThrow(/Phase 83/);
  });
});
