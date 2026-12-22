import { describe, expect, it } from 'vitest';
import { musterLv } from '../__fixtures__/muster';
import type { Lv, Nachtrag, Position } from '../lv/modell';
import { aendereElement, positionen } from '../lv/modell';
import { rund2, summen } from '../lv/rechnen';
import { aslvEntpacken, aslvLesen, aslvNeu, aslvPacken, aslvSchreiben, aslvVerluste } from './aslv';
import { xmlParsen } from './xmlDom';

/** Was FABRIO nicht geändert hat, steht nach dem Speichern so in der .aslv wie vorher (Dateien des Originalprogramms) */

const GESAMT = 'OrderID="2147483647"';
const JETZT = new Date(2026, 10, 13, 8, 0);

/** .aslv mit Auftrag an Bieter 10, nachträglich verändert wie vom Originalprogramm geschrieben */
function datei(aendern: (xml: string) => string = (x) => x, lv: Lv = { ...musterLv(), auftrag: { bieterId: 10 } }) {
  const vorher = aslvEntpacken(aslvNeu(lv, new Date(2026, 1, 1)));
  const xml = aendern(vorher);
  return aslvPacken(xml);
}
/** ein Textstück genau einmal ersetzen – sonst prüfte der Test nichts */
const ersetze = (xml: string, alt: string, neu: string) => {
  expect(xml.split(alt).length, alt).toBeGreaterThan(1);
  return xml.replace(alt, neu);
};
/** Attributwert „GB“ der LV-Order */
const order = (bytes: Uint8Array, id: string) => {
  const xml = aslvEntpacken(bytes);
  const lvEbene = xml.slice(xml.lastIndexOf('<Ordering'));
  return Number(/Name="GB" Value="([^"]*)"/.exec(lvEbene.slice(lvEbene.indexOf(id)))![1]);
};
const gesamtSetzen = (xml: string, wert: string) => {
  const i = xml.lastIndexOf(GESAMT);
  return xml.slice(0, i) + ersetze(xml.slice(i), 'Name="GB" Value="12296.45"', `Name="GB" Value="${wert}"`);
};
const pos = (lv: Lv, kurz: string) => positionen(lv).find((p) => p.pos.kurztext.includes(kurz))!.pos;
const aendere = (lv: Lv, kurz: string, f: (p: Position) => Position): Lv => ({ ...lv, elemente: aendereElement(lv.elemente, pos(lv, kurz).id, (p) => f(p as Position)) });
/** Zeilen, die im neuen Stand anders sind (gleiche Zeilenzahl vorausgesetzt), ohne Änderungsdaten */
const anders = (a: Uint8Array, b: Uint8Array) => {
  const va = aslvEntpacken(a).split('\r\n');
  const vb = aslvEntpacken(b).split('\r\n');
  expect(vb.length).toBe(va.length);
  return vb.filter((z, i) => z !== va[i] && !/ChangeDate=/.test(z)).map((z) => z.trim());
};

describe('.aslv: Gesamtauftrag mit Nachträgen des Originalprogramms', () => {
  it('ohne Änderung byte-gleich; eine andere Angabe lässt die Auftragssummen stehen', () => {
    const b = datei((x) => gesamtSetzen(x, '99999'));
    const { lv } = aslvLesen(b);
    expect(aslvSchreiben(b, lv)).toBe(b);
    const neu = aslvSchreiben(b, { ...lv, kopf: { ...lv.kopf, vergabeart: 'Beschränkte Ausschreibung' } }, JETZT);
    expect(order(neu, GESAMT)).toBe(99999);
    expect(anders(b, neu)).toEqual(['<Parameter Name="LVVergabeArt" Value="Beschränkte Ausschreibung"/>']);
  });

  it('geänderte Auftragssumme: Haupt- und Gesamtauftrag um die Differenz fortgeschrieben', () => {
    const b = datei((x) => gesamtSetzen(x, '99999'));
    const { lv } = aslvLesen(b);
    const neu = aslvSchreiben(b, { ...lv, auftrag: { ...lv.auftrag!, summeNetto: 12000 } }, JETZT);
    expect(order(neu, 'OrderID="0"')).toBe(12000);
    expect(order(neu, GESAMT)).toBe(rund2(99999 + 12000 - 12296.45));
  });

  it('Nachtrag in FABRIO beauftragt und wieder zurückgenommen: der Gesamtauftrag kommt auf den alten Stand zurück', () => {
    const b = datei((x) => gesamtSetzen(x, '99999'));
    const { lv } = aslvLesen(b);
    const nt: Nachtrag = { nr: 7, titel: 'Mehrmengen', status: 'beauftragt', betrag: 1000 };
    const mit = aslvSchreiben(b, { ...lv, nachtraege: [nt] }, JETZT);
    expect(order(mit, GESAMT)).toBe(100999);
    expect(order(mit, 'OrderID="0"')).toBe(12296.45);
    // die Nachträge stehen in der Projektdatei: noch einmal gespeichert zählt derselbe nicht doppelt
    const gelesen = aslvLesen(mit).lv;
    expect(aslvSchreiben(mit, { ...gelesen, nachtraege: [nt] }, JETZT, [nt])).toBe(mit);
    const ohne = aslvSchreiben(mit, { ...gelesen, nachtraege: [{ ...nt, status: 'abgelehnt' }] }, JETZT, [nt]);
    expect(order(ohne, GESAMT)).toBe(99999);
  });
});

describe('.aslv: Bietermengen', () => {
  const mitMe = () =>
    datei((x) => {
      // Bieter 10 führt an der ersten Position seine Menge selbst (gleich der LV-Menge)
      const i = x.indexOf('BieterID="0"', x.indexOf('Baustelleneinrichtung f'));
      return x.slice(0, i) + ersetze(x.slice(i), '<Parameter Name="EP" Value="450"/>', '<Parameter Name="ME" Value="1"/>\r\n                    <Parameter Name="EP" Value="450"/>');
    });

  it('geänderte LV-Menge gilt nach dem Neuladen auch für einen Bieter mit eigener Mengenangabe', () => {
    const b = mitMe();
    const { lv } = aslvLesen(b);
    expect(aslvSchreiben(b, lv)).toBe(b);
    const neuLv = aendere(lv, 'Baustelleneinrichtung für', (p) => ({ ...p, menge: 3 }));
    const zurueck = aslvLesen(aslvSchreiben(b, neuLv, JETZT)).lv;
    expect(pos(zurueck, 'Baustelleneinrichtung für').preise['10'].menge).toBeUndefined();
    expect(summen(zurueck).bieter.get(10)!.netto).toBe(summen(neuLv).bieter.get(10)!.netto);
  });

  it('abweichende Bietermenge bleibt bei einer Mengenänderung im LV stehen', () => {
    const { lv: roh } = aslvLesen(datei());
    const mit = aendere(roh, '1-flg., 1250', (p) => ({ ...p, preise: { ...p.preise, '11': { ep: 790, menge: 5 } } }));
    const b = aslvSchreiben(datei(), mit, JETZT);
    const { lv } = aslvLesen(b);
    expect(pos(lv, '1-flg., 1250').preise['11'].menge).toBe(5);
    const zurueck = aslvLesen(
      aslvSchreiben(
        b,
        aendere(lv, '1-flg., 1250', (p) => ({ ...p, menge: 8 })),
        JETZT,
      ),
    ).lv;
    expect(pos(zurueck, '1-flg., 1250')).toMatchObject({ menge: 8, preise: { '11': { menge: 5 } } });
  });
});

describe('.aslv: Angaben, die FABRIO nicht kennt', () => {
  it('anderer EV-Wert und leere Kostengruppe bleiben stehen, auch wenn die Position geändert wird', () => {
    const b = datei((x) => {
      const i = x.indexOf('Fensterbank innen');
      return x.slice(0, i) + ersetze(x.slice(i), '<Parameter Name="KostGr" Value="334"/>', '<Parameter Name="KostGr" Value=""/>\r\n                <Parameter Name="EV" Value="2"/>');
    });
    const { lv } = aslvLesen(b);
    expect(aslvSchreiben(b, lv)).toBe(b);
    const neu = aslvEntpacken(
      aslvSchreiben(
        b,
        aendere(lv, 'Fensterbank innen', (p) => ({ ...p, einheit: 'lfm' })),
        JETZT,
      ),
    );
    expect(neu).toContain('<Parameter Name="EV" Value="2"/>');
    expect(neu).toContain('<Parameter Name="KostGr" Value=""/>');
    expect(neu).toContain('Value="lfm"');
  });

  it('fehlende Vorgaben (Währung, Umsatzsteuer) schreibt erst eine Änderung in die Datei', () => {
    const b = datei((x) => ersetze(ersetze(x, '      <Parameter Name="LVWaehrung" Value="EUR"/>\r\n', ''), '      <Parameter Name="LVMwSt" Value="19"/>\r\n', ''));
    const { lv } = aslvLesen(b);
    expect(aslvSchreiben(b, lv)).toBe(b);
    const neu = aslvEntpacken(aslvSchreiben(b, { ...lv, kopf: { ...lv.kopf, nummer: '9' } }, JETZT));
    expect(neu).not.toContain('LVWaehrung');
    expect(neu).not.toContain('LVMwSt');
  });

  it('unbekannte Elemente zwischen den Positionen behalten ihre Stelle', () => {
    const b = datei((x) => ersetze(x, '    <ItemList>\r\n', '    <ItemList>\r\n      <Fremd ID="9001"/>\r\n'));
    const { lv } = aslvLesen(b);
    expect(aslvSchreiben(b, lv)).toBe(b);
    const neu = aslvEntpacken(aslvSchreiben(b, { ...lv, elemente: lv.elemente.slice(0, -1) }, JETZT));
    expect(neu).toMatch(/<ItemList>\r\n {6}<Fremd ID="9001"\/>\r\n {6}<PreHint/);
  });

  it('Nachtragsnummer einer vorhandenen Position wird geschrieben', () => {
    const b = datei();
    const { lv } = aslvLesen(b);
    const zurueck = aslvLesen(
      aslvSchreiben(
        b,
        aendere(lv, 'Fensterbank innen', (p) => ({ ...p, nachtrag: 2 })),
        JETZT,
      ),
    ).lv;
    expect(pos(zurueck, 'Fensterbank innen').nachtrag).toBe(2);
  });
});

describe('.aslv: Verluste und unzulässige Zeichen', () => {
  it('Pauschalpreise, Bemerkungen, Aufteilung und Bezug werden vor dem Speichern gemeldet', () => {
    const { lv } = aslvLesen(datei());
    expect(aslvVerluste(lv, lv)).toEqual([]);
    const f = (p: Partial<Position>) =>
      aslvVerluste(
        lv,
        aendere(lv, 'Fensterbank innen', (x) => ({ ...x, ...p })),
      );
    expect(f({ preise: { '10': { ep: 1, pauschal: 5000 } } })).toEqual(['pauschal']);
    expect(f({ preise: { '10': { ep: 1, bemerkung: 'nur EG' } } })).toEqual(['preisBemerkung']);
    expect(f({ preise: { '10': { ep: 1, anteile: [1, null] } } })).toEqual(['epAnteile']);
    expect(f({ bezug: 'x' } as Partial<Position>)).toEqual(['bezug']);
  });

  it('Steuerzeichen im Text kommen nicht in die Datei', () => {
    const b = datei();
    const { lv } = aslvLesen(b);
    const neu = aslvEntpacken(
      aslvSchreiben(
        b,
        aendere(lv, 'Fensterbank innen', (p) => ({ ...p, kurztext: 'Bank\u000Binnen\u0002', langtext: [{ laeufe: [{ text: 'mit\u0002 Text' }] }] })),
        JETZT,
      ),
    );
    // eslint-disable-next-line no-control-regex
    expect(neu).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(neu).toContain('Bank innen');
    expect(() => xmlParsen(neu)).not.toThrow();
  });
});
