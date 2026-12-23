import { describe, expect, it } from 'vitest';
import type { Project } from '../model';
import { FAKTEN } from './fakten';
import type { FaktWert } from './typen';
import { createOutline, createProject, createRoom, createStorey } from '../model';
import { aktiverAntrag, baunvoNachDatum, baurechtAusRoh, gebaeudeklasseAbleiten, inhaltKennung, leerePruefung, merkmaleAusRoh, merkmalSetzen, projektFakten, pruefungSetzen, widersprueche } from './projekt';

const rechteck = (b: number, t: number) => [
  { x: 0, y: 0 },
  { x: b, y: 0 },
  { x: b, y: t },
  { x: 0, y: t },
];

/** Einfamilienhaus: EG und OG je 10 × 10 m, eine Wohnung, Geschosshöhe 2,90 m */
function haus(geschosse = 2, wohnungen = 1, flaeche = 10): Project {
  const p = createProject('Haus');
  p.storeys = Array.from({ length: geschosse }, (_, i) => {
    const s = createStorey(i === 0 ? 'EG' : `${i}. OG`, 2.9);
    const raum = createRoom(rechteck(flaeche - 1, flaeche - 1), `${i}.01`, 'Wohnen');
    raum.wofl = { kategorie: 'voll', wohnung: `WE ${String((i % wohnungen) + 1).padStart(2, '0')}` };
    s.shapes = [createOutline(rechteck(flaeche, flaeche)), raum];
    return s;
  });
  return p;
}

describe('Abschnitt baurecht und Merkmale', () => {
  const roh = {
    format: 'arch-flaechen-tool',
    meta: { projektcode: 'X' },
    formulare: { aktiveFassung: 'BAUA 2', antraege: { 'BAUA 2': { merkmale: { Gebäudeklasse: '2', Verfahren: 'vereinfachtes Verfahren' } } } },
    kosten: { positionen: [1] },
  };

  it('aktiver Antrag und Merkmale aus Formulare', () => {
    expect(aktiverAntrag(roh)).toBe('BAUA 2');
    expect(merkmaleAusRoh(roh, 'BAUA 2')).toEqual({ Gebäudeklasse: '2', Verfahren: 'vereinfachtes Verfahren' });
    expect(aktiverAntrag({ meta: {} })).toBe('Projekt');
    expect(merkmaleAusRoh({ meta: { merkmale: { Sonderbau: 'nein' } } }, 'Projekt')).toEqual({ Sonderbau: 'nein' });
  });

  it('Merkmal setzen: im Antrag, alles andere bleibt', () => {
    const neu = merkmalSetzen(roh, 'BAUA 2', 'Gebäudeklasse', '3');
    expect(merkmaleAusRoh(neu, 'BAUA 2')['Gebäudeklasse']).toBe('3');
    expect(neu.kosten).toEqual(roh.kosten);
    expect(roh.formulare.antraege['BAUA 2'].merkmale['Gebäudeklasse']).toBe('2'); // Eingabe unverändert
    expect(merkmaleAusRoh(merkmalSetzen(roh, 'BAUA 2', 'Gebäudeklasse', ''), 'BAUA 2')['Gebäudeklasse']).toBeUndefined();
    const ohne = merkmalSetzen({ meta: {} }, 'Projekt', 'Sonderbau', 'nein');
    expect(merkmaleAusRoh(ohne, 'Projekt')).toEqual({ Sonderbau: 'nein' });
  });

  it('Prüfung je Antrag schreiben und lesen; Ungültiges fällt weg', () => {
    const p = leerePruefung();
    p.einreichung = '2026-12-01';
    p.fakten['schutz.lsg'] = { wert: false, herkunft: 'geodienst', sicherheit: 'sicher', quelle: 'LINFOS' };
    p.festlegungen['bund/bnatschg/44'] = { ampel: 'gruen', grund: 'Begehung', von: 'TP', am: '2026-11-12', automatisch: 'gelb', bestaetigt: '2026-11-12T10:00' };
    const neu = pruefungSetzen(roh, 'BAUA 2', p);
    expect(baurechtAusRoh(neu).pruefungen['BAUA 2']).toEqual(p);
    expect(neu.formulare).toEqual(roh.formulare);
    const kaputt = baurechtAusRoh({ baurecht: { pruefungen: { A: { festlegungen: { x: { ampel: 'lila', grund: 'g' } }, fakten: { f: { wert: {} } } } } } });
    expect(kaputt.pruefungen.A).toEqual(leerePruefung());
  });

  it('Festlegung ohne Begründung (seit sie freiwillig ist) wird geschrieben und gelesen; alte Begründungen bleiben lesbar', () => {
    const p = leerePruefung();
    p.festlegungen['bund/bnatschg/44'] = { ampel: 'gruen', von: 'TP', am: '2026-11-18', automatisch: 'gelb', bestaetigt: '2026-11-18T10:00' };
    p.fakten['schutz.lsg'] = { wert: false, herkunft: 'manuell', sicherheit: 'sicher', bestaetigt: { von: 'TP', am: '2026-11-18' } };
    expect(baurechtAusRoh(pruefungSetzen(roh, 'BAUA 2', p)).pruefungen['BAUA 2']).toEqual(p);
    // ältere Datei: Begründung bzw. Beleg stehen weiter da; eine leere Begründung zählt als keine
    const alt = baurechtAusRoh({
      baurecht: {
        pruefungen: {
          A: {
            festlegungen: {
              x: { ampel: 'rot', grund: 'Begehung am 03.11.2026', von: 'TP', am: '2026-11-03', automatisch: 'gelb' },
              y: { ampel: 'gelb', grund: '  ', von: 'TP', am: '2026-11-03', automatisch: 'gelb' },
              // ohne wer und wann: unvollständig, fällt weg (wirkt nie unbemerkt)
              z: { ampel: 'gruen' },
            },
            fakten: { 'schutz.nsg': { wert: false, herkunft: 'manuell', sicherheit: 'sicher', bestaetigt: { von: 'TP', am: '2026-11-03', grund: 'Auskunft UNB' } } },
          },
        },
      },
    }).pruefungen.A;
    expect(alt.festlegungen.x.grund).toBe('Begehung am 03.11.2026');
    expect(alt.festlegungen.y).toEqual({ ampel: 'gelb', von: 'TP', am: '2026-11-03', automatisch: 'gelb' });
    expect(alt.festlegungen.z).toBeUndefined();
    expect(alt.fakten['schutz.nsg'].bestaetigt?.grund).toBe('Auskunft UNB');
  });

  it('Zusammenführen mit Änderungen einer anderen Instanz: je Eintrag, unbekannte Felder bleiben, Konflikte werden gemeldet', () => {
    const basis = leerePruefung();
    basis.fakten.a = { wert: true, herkunft: 'manuell', sicherheit: 'sicher' };
    basis.festlegungen['x/y/1'] = { ampel: 'rot', grund: 'Grund eins', von: 'A', am: '2026-11-01', automatisch: 'gelb', bestaetigt: '2026-11-01T10:00' };
    basis.protokolle = [{ am: '2026-11-01T11:00', von: 'A', paket: 'p', einreichung: '2026-12-01', fassungen: {}, zaehler: { rot: 1, gelb: 0, gruen: 0 }, ampeln: {}, offen: 0 }];
    const geschrieben = pruefungSetzen(roh, 'BAUA 2', basis);
    // die andere Instanz: neues Feld einer neueren App-Version, neue Angabe b, neue Festlegung, eigenes Protokoll
    const andere = structuredClone(geschrieben) as { baurecht: { pruefungen: Record<string, Record<string, Record<string, unknown> | unknown[]>> } };
    const ihre = andere.baurecht.pruefungen['BAUA 2'];
    (ihre.fakten as Record<string, unknown>).a = { ...(ihre.fakten as Record<string, Record<string, unknown>>).a, zukunft: 42 };
    (ihre.fakten as Record<string, unknown>).b = { wert: 3, herkunft: 'manuell', sicherheit: 'sicher' };
    (ihre.festlegungen as Record<string, unknown>)['x/y/2'] = { ampel: 'gelb', grund: 'Grund zwei', von: 'B', am: '2026-11-02', automatisch: 'rot', bestaetigt: '2026-11-02T10:00' };
    (ihre.festlegungen as Record<string, Record<string, unknown>>)['x/y/1'].grund = 'von B geändert';
    (ihre.protokolle as unknown[]).push({ am: '2026-11-02T11:00', von: 'B', zukunft: true });
    // diese Instanz: c neu, Festlegung x/y/1 ebenfalls geändert, ein Protokoll
    const meine = structuredClone(basis);
    meine.fakten.c = { wert: 'z', herkunft: 'manuell', sicherheit: 'sicher' };
    meine.festlegungen['x/y/1'] = { ...basis.festlegungen['x/y/1'], grund: 'von mir geändert' };
    meine.protokolle = [...basis.protokolle, { ...basis.protokolle[0], am: '2026-11-03T11:00' }];
    const konflikte: string[] = [];
    const ergebnis = pruefungSetzen(andere as unknown as Record<string, unknown>, 'BAUA 2', meine, basis, { konflikte });
    const roheP = (ergebnis.baurecht as { pruefungen: Record<string, Record<string, Record<string, Record<string, unknown>> | unknown[]>> }).pruefungen['BAUA 2'];
    const f = roheP.fakten as Record<string, Record<string, unknown>>;
    expect(f.a.zukunft).toBe(42);
    expect(f.b.wert).toBe(3);
    expect(f.c.wert).toBe('z');
    const fl = roheP.festlegungen as Record<string, Record<string, unknown>>;
    expect(fl['x/y/2'].grund).toBe('Grund zwei');
    expect(fl['x/y/1'].grund).toBe('von mir geändert');
    expect(konflikte).toEqual(['Festlegung x/y/1']);
    expect((roheP.protokolle as { am: string }[]).map((p) => p.am)).toEqual(['2026-11-01T11:00', '2026-11-02T11:00', '2026-11-03T11:00']);
    expect((roheP.protokolle as Record<string, unknown>[])[1].zukunft).toBe(true);
  });

  it('fehlt die Sicherheit einer Angabe, gilt sie nur als Hinweis', () => {
    const p = baurechtAusRoh({ baurecht: { pruefungen: { A: { fakten: { f: { wert: false, herkunft: 'geodienst' } } } } } });
    expect(p.pruefungen.A.fakten.f.sicherheit).toBe('hinweis');
  });
});

describe('Fakten aus dem Projekt', () => {
  it('BauNVO nach Plandatum', () => {
    expect(baunvoNachDatum('1965-05-01')).toBe('1962');
    expect(baunvoNachDatum('1975-05-01')).toBe('1968');
    expect(baunvoNachDatum('1985-05-01')).toBe('1977');
    expect(baunvoNachDatum('2005-05-01')).toBe('1990');
  });

  it('Einfamilienhaus: Höhe 2,90 m, eine Wohnung → Gebäudeklasse 1 oder 2 (freistehend offen)', () => {
    const gk = gebaeudeklasseAbleiten(haus())!;
    expect(gk.hoehe).toBe(2.9);
    expect(gk.klassen).toEqual(['1', '2']);
    expect(gk.hinweis).toBe(true); // Gelände nicht festgelegt
    expect(gebaeudeklasseAbleiten(haus(), { freistehend: true })!.klassen).toEqual(['1']);
  });

  it('land- oder forstwirtschaftlich genutzt oder vergleichbare Nutzung (§ 2 Abs. 3 Nr. 1 b BauO NRW) → Gebäudeklasse 1; Angabe und Grund nennen beides', () => {
    const gk = gebaeudeklasseAbleiten(haus(4, 4), { landwirtschaft: true })!;
    expect(gk.klassen).toEqual(['1']);
    expect(gk.gruende.join(' ')).toContain('vergleichbare Nutzung');
    expect(FAKTEN['gebaeude.landwirtschaft'].titel).toContain('Gebäude vergleichbarer Nutzung');
    expect(FAKTEN['gebaeude.landwirtschaft'].kurz).toContain('vergleichbar');
    expect(FAKTEN['gebaeude.landwirtschaft'].folgt?.[0].grund).toContain('vergleichbarer Nutzung');
  });

  it('Mehrfamilienhaus mit 4 Geschossen: Höhe 8,70 m → Gebäudeklasse 4', () => {
    const p = haus(4, 4);
    p.massNutzung = { gelaende: 0 };
    const gk = gebaeudeklasseAbleiten(p)!;
    expect(gk.hoehe).toBe(8.7);
    expect(gk.klassen).toEqual(['4']);
    expect(gk.hinweis).toBe(false);
  });

  it('Widerspruch zwischen Merkmal und Ableitung', () => {
    const gk = gebaeudeklasseAbleiten(haus(4, 4))!;
    const w = widersprueche({ Gebäudeklasse: '2' }, gk);
    expect([...w.merkmale]).toEqual(['Gebäudeklasse']);
    expect(w.texte[0]).toMatch(/Gebäudeklasse 2 festgelegt, nach dem Modell 4/);
    expect(widersprueche({ Gebäudeklasse: '4' }, gk).merkmale.size).toBe(0);
  });

  it('Fakten: Flächen, Wohnungen, Höhe (als Hinweis ohne Gelände), Festsetzungen', () => {
    const p = haus();
    p.meta.adresse.ort = 'Soest';
    p.massNutzung = { gebietsart: 'WA', planDatum: '1985-03-01' };
    const f = projektFakten(p, '2026-11-12');
    expect(f['gebaeude.bgf'].wert).toBe(200);
    expect(f['gebaeude.wohnungen'].wert).toBe(1);
    expect(f['planung.gebietsart'].wert).toBe('WA');
    expect(f['planung.baunvo'].wert).toBe('1977');
    expect(f['lage.gemeinde'].wert).toBe('Soest');
    expect(f['gebaeude.hoehe']).toMatchObject({ wert: 2.9 });
  });
});

describe('Runde 18: abgelegte Protokolle', () => {
  it('nur vollständige Einträge werden gelesen (ein halber ließe die Anzeige abstürzen)', () => {
    const voll = { am: '2026-11-13T10:00:00Z', von: 'TP', paket: '2026.11.13.15', einreichung: '2026-12-01', fassungen: {}, zaehler: { rot: 1, gelb: 2, gruen: 3 }, ampeln: {}, offen: 2 };
    const a = baurechtAusRoh({ baurecht: { pruefungen: { 'BAUA 1': { fakten: {}, festlegungen: {}, protokolle: [voll, { am: '2026-11-13T11:00:00Z' }, { ...voll, zaehler: { rot: 1 } }] } } } });
    expect(a.pruefungen['BAUA 1'].protokolle).toEqual([voll]);
  });
});

describe('Projektdatei: Fälle aus dem Code-Review', () => {
  it('erstes Merkmal in einem Antrag ohne eigene Merkmale: die projektweiten gehen mit', () => {
    const roh = { meta: { merkmale: { Gebäudeklasse: '3', Sonderbau: 'nein' } }, formulare: { aktiveFassung: 'BAUA', antraege: { BAUA: {} } } };
    const neu = merkmalSetzen(roh, 'BAUA', 'Verfahren', 'vereinfachtes Verfahren');
    expect(merkmaleAusRoh(neu, 'BAUA')).toEqual({ Gebäudeklasse: '3', Sonderbau: 'nein', Verfahren: 'vereinfachtes Verfahren' });
    expect(neu.meta).toEqual(roh.meta);
    // leeren wirkt, die anderen bleiben
    expect(merkmaleAusRoh(merkmalSetzen(roh, 'BAUA', 'Sonderbau', ''), 'BAUA')).toEqual({ Gebäudeklasse: '3' });
  });

  it('aktiver Antrag ohne Angabe: die höchste Nummer, nicht die letzte nach Zeichen', () => {
    expect(aktiverAntrag({ formulare: { antraege: { 'BAUA 9': {}, 'BAUA 10': {}, 'BAUA 2': {} } } })).toBe('BAUA 10');
  });

  it('andere Reihenfolge der Schlüssel ist keine Änderung und kein Konflikt', () => {
    const ort = { adresse: 'a', lage: '1,1', wert: 'Innenbereich' };
    const basis = { ...leerePruefung(), planungsrechtOrt: ort };
    const eigen = { ...leerePruefung(), planungsrechtOrt: { wert: 'Innenbereich', lage: '1,1', adresse: 'a' } };
    const datei = pruefungSetzen({}, 'A', { ...leerePruefung(), planungsrechtOrt: { ...ort, wert: 'Bebauungsplan' } });
    const konflikte: string[] = [];
    const neu = pruefungSetzen(datei, 'A', eigen, basis, { konflikte });
    expect(konflikte).toEqual([]);
    expect(baurechtAusRoh(neu).pruefungen.A.planungsrechtOrt?.wert).toBe('Bebauungsplan');
  });

  it('Lage des Dienstergebnisses an einer Angabe von Hand wird gespeichert und gelesen', () => {
    const p = leerePruefung();
    p.fakten['schutz.lsg'] = { wert: false, herkunft: 'manuell', sicherheit: 'sicher', dienst: { wert: true, sicherheit: 'sicher', lage: '1,1' } };
    expect(baurechtAusRoh(pruefungSetzen({}, 'A', p)).pruefungen.A.fakten['schutz.lsg'].dienst?.lage).toBe('1,1');
  });

  it('Kennung des Prüfinhalts: unabhängig von Reihenfolge und Abfragedatum, nicht von Angaben, Merkmalen und Festlegungen', () => {
    const f = (o: Partial<FaktWert> = {}): Record<string, FaktWert> => ({ a: { wert: 1, herkunft: 'manuell', sicherheit: 'sicher', stand: '2026-11-12', ...o }, b: { wert: true, herkunft: 'manuell', sicherheit: 'sicher' } });
    const basis = inhaltKennung(f(), { X: '1', Y: '2' }, {});
    expect(inhaltKennung({ b: f().b, a: f({ stand: '2026-11-13' }).a }, { Y: '2', X: '1' }, {})).toBe(basis);
    expect(inhaltKennung(f({ wert: 2 }), { X: '1', Y: '2' }, {})).not.toBe(basis);
    expect(inhaltKennung(f({ sicherheit: 'hinweis' }), { X: '1', Y: '2' }, {})).not.toBe(basis);
    expect(inhaltKennung(f(), { X: '1', Y: '3' }, {})).not.toBe(basis);
    expect(inhaltKennung(f(), { X: '1', Y: '2' }, { p: { ampel: 'gelb', von: 'TP', am: '2026-11-12', automatisch: 'gelb' } })).not.toBe(basis);
  });
});
