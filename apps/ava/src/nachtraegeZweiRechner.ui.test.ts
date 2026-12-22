// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { projektdateiRoh } from '@core/projektdatei';
import { musterLv } from './__fixtures__/muster';
import type { AvaProjekt } from './avaDaten';
import { avaAendern, avaAus } from './avaDaten';
import type { SpeicherDateien } from './dateien';
import { demoLaden } from './demo';
import { aslvEntpacken, aslvLesen, aslvNeu, aslvPacken, aslvSchreiben } from './format/aslv';
import type { Nachtrag } from './lv/modell';
import { inhaltKennzeichen, nachtraegeSchwebend, nachtraegeSetzen, nachtraegeVon } from './lv/vertrag';
import { gewerkOrdner, lvGeaendert, useAva } from './store';

/** Zwei Rechner arbeiten am selben LV (.aslv): Nachträge stehen in der Projektdatei, die LV-Datei verrät ihre Änderung nicht */

const st = () => useAva.getState();
const fs = () => st().fs as SpeicherDateien;
const pfad = () => st().lv!.datei.pfad;
const nt = (nr: number, extra: Partial<Nachtrag> = {}): Nachtrag => ({ nr, titel: `Nachtrag ${nr}`, status: 'angeboten', ...extra });
const vergabeart = (v: string) => st().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, vergabeart: v } }));
const aendern = (nr: number, extra: Partial<Nachtrag>) => st().lvAendern((l) => ({ ...l, nachtraege: l.nachtraege.map((n) => (n.nr === nr ? { ...n, ...extra } : n)) }));

/** ein anderer Rechner ändert die Projektdatei, ohne dass dieses FABRIO es erfährt */
const kollege = (f: (a: AvaProjekt) => AvaProjekt) => avaAendern(fs().projektordner, st().projekt!.ordner, st().projekt!.oap, f);
const kollegeSetzt = (liste: Nachtrag[], lv = pfad()) => kollege((a) => ({ ...a, nachtraege: nachtraegeSetzen(a.nachtraege, 'G8', lv, liste) }));
const roh = async () => avaAus(projektdateiRoh((await fs().lies(st().projekt!.ordner, st().projekt!.oap))!.daten).ava).nachtraege;
const inProjektdatei = async () => nachtraegeVon(await roh(), 'G8', pfad());
const lvDatei = async () => (await fs().lies(st().projekt!.ordner, pfad()))!.daten;
const gesamt = async () => {
  const xml = aslvEntpacken(await lvDatei());
  return Number(/Name="GB" Value="([^"]*)"/.exec(xml.slice(xml.lastIndexOf('OrderID="2147483647"')))![1]);
};
const oeffnen = () => st().lvOeffnen('G8', gewerkOrdner(st().projekt, 'G8')!.lvs[0]);

beforeEach(async () => {
  await demoLaden();
  const lv = gewerkOrdner(st().projekt, 'G8')!.lvs[0];
  fs().setze(st().projekt!.ordner, lv.pfad, aslvNeu({ ...musterLv(), auftrag: { bieterId: 10 } }));
  await oeffnen();
});

describe('Nachträge eines Kollegen', () => {
  it('neuer Nachtrag, danach eigene Notiz und eine andere LV-Angabe gespeichert: der Nachtrag bleibt', async () => {
    await kollegeSetzt([nt(1)]);
    await st().avaAendern((a) => ({ ...a, notizen: [...a.notizen, { id: 'n1', datum: '2026-12-01', text: 'Notiz' }] }));
    // das offene LV zeigt ihn schon und gilt nicht als geändert
    expect(st().lv!.lv.nachtraege).toEqual([nt(1)]);
    expect(lvGeaendert(st().lv)).toBe(false);
    vergabeart('Freihändige Vergabe');
    expect(await st().lvSpeichern()).toBe(true);
    expect(await inProjektdatei()).toEqual([nt(1)]);
    // Rückgängig nimmt die Änderung des Kollegen nicht zurück
    st().lvRueckgaengig();
    expect(st().lv!.lv.nachtraege).toEqual([nt(1)]);
  });

  it('beide ändern verschiedene Nachträge: beide Änderungen bleiben', async () => {
    await kollegeSetzt([nt(1), nt(2)]);
    await oeffnen();
    await kollegeSetzt([nt(1, { status: 'abgelehnt' }), nt(2), nt(3)]);
    aendern(2, { titel: 'Mehrmengen' });
    expect(await st().lvSpeichern()).toBe(true);
    const soll = [nt(1, { status: 'abgelehnt' }), nt(2, { titel: 'Mehrmengen' }), nt(3)];
    expect(await inProjektdatei()).toEqual(soll);
    expect(st().lv!.lv.nachtraege).toEqual(soll);
    expect(lvGeaendert(st().lv)).toBe(false);
  });

  it('beide ändern denselben Nachtrag: nichts gespeichert, gemeldet; Rückgängig holt die eigene Angabe zurück', async () => {
    await kollegeSetzt([nt(1)]);
    await oeffnen();
    await kollegeSetzt([nt(1, { status: 'abgelehnt' })]);
    const vorher = await lvDatei();
    aendern(1, { status: 'beauftragt', betrag: 1000 });
    await expect(st().lvSpeichern()).rejects.toThrow('Nachtrag 1 wurde inzwischen auf einem anderen Rechner geändert');
    expect(await inProjektdatei()).toEqual([nt(1, { status: 'abgelehnt' })]);
    expect(await lvDatei()).toBe(vorher);
    expect(st().lv!.lv.nachtraege).toEqual([nt(1, { status: 'abgelehnt' })]);
    // bewusst entschieden: die eigene Angabe gilt
    st().lvRueckgaengig();
    expect(st().lv!.lv.nachtraege).toEqual([nt(1, { status: 'beauftragt', betrag: 1000 })]);
    expect(await st().lvSpeichern()).toBe(true);
    expect(await inProjektdatei()).toEqual([nt(1, { status: 'beauftragt', betrag: 1000 })]);
  });

  it('beide beauftragen gleichzeitig: der Gesamtauftrag der LV-Datei enthält beide Nachträge', async () => {
    await kollegeSetzt([nt(1), nt(2)]);
    await oeffnen();
    const ausgang = await gesamt();
    // der Kollege beauftragt Nr. 1 – seine LV-Datei und die Projektdatei sind geschrieben
    const eins = nt(1, { status: 'beauftragt', betrag: 1000 });
    const datei = await lvDatei();
    fs().setze(st().projekt!.ordner, pfad(), aslvSchreiben(datei, { ...aslvLesen(datei).lv, nachtraege: [eins, nt(2)] }, new Date(2026, 11, 1), [nt(1), nt(2)]));
    await kollegeSetzt([eins, nt(2)]);
    aendern(2, { status: 'beauftragt', betrag: 500 });
    expect(await st().lvSpeichern()).toBe(true);
    expect(await gesamt()).toBe(ausgang + 1500);
    expect((await inProjektdatei()).map((n) => n.status)).toEqual(['beauftragt', 'beauftragt']);
  });

  it('Kollege schreibt zwischen Lesen und Schreiben der Projektdatei: noch einmal abgeglichen', async () => {
    await kollegeSetzt([nt(1)]);
    await oeffnen();
    const echt = st().avaAendern;
    let einmal = true;
    useAva.setState({
      avaAendern: async (f, ziel) => {
        if (einmal) {
          einmal = false;
          await kollegeSetzt([nt(1), nt(2)]);
        }
        return echt(f, ziel);
      },
    });
    aendern(1, { titel: 'Mehrmengen' });
    expect(await st().lvSpeichern()).toBe(true);
    useAva.setState({ avaAendern: echt });
    expect(await inProjektdatei()).toEqual([nt(1, { titel: 'Mehrmengen' }), nt(2)]);
  });

  it('veralteter Projektstand beim Öffnen: das LV zeigt die Nachträge der Projektdatei', async () => {
    await kollegeSetzt([nt(1)]);
    await oeffnen();
    expect(st().lv!.lv.nachtraege).toEqual([nt(1)]);
  });

  it('nur Nachträge gespeichert, die LV-Datei hat ein anderer geändert: sein Stand wird später nicht überschrieben', async () => {
    await kollegeSetzt([nt(1)]);
    await oeffnen();
    fs().setze(st().projekt!.ordner, pfad(), aslvNeu({ ...musterLv(), auftrag: { bieterId: 10 }, kopf: { ...musterLv().kopf, bezeichnung: 'anderer Rechner' } }));
    aendern(1, { titel: 'Mehrmengen' });
    expect(await st().lvSpeichern()).toBe(true);
    vergabeart('Direktauftrag');
    await expect(st().lvSpeichern()).rejects.toThrow('inzwischen geändert');
    expect(aslvLesen(await lvDatei()).lv.kopf.bezeichnung).toBe('anderer Rechner');
  });
});

describe('Speichern und Öffnen überlappen sich', () => {
  it('gescheiterte LV-Datei, danach weitergearbeitet: kein Konflikt mit dem eigenen Stand', async () => {
    const ersetzen = fs().ersetzen;
    st().lvAendern((l) => ({ ...l, nachtraege: [nt(1, { status: 'beauftragt', betrag: 1000 })] }));
    fs().ersetzen = async () => {
      throw new Error('Netzlaufwerk weg');
    };
    await expect(st().lvSpeichern()).rejects.toThrow('Netzlaufwerk weg');
    expect(lvGeaendert(st().lv)).toBe(true);
    fs().ersetzen = ersetzen;
    const ausgang = await gesamt();
    aendern(1, { betrag: 1500 });
    expect(await st().lvSpeichern()).toBe(true);
    expect(await gesamt()).toBe(ausgang + 1500);
    expect(await inProjektdatei()).toEqual([nt(1, { status: 'beauftragt', betrag: 1500 })]);
  });

  it('Projektwechsel während des Speicherns: die Nachträge landen im richtigen Projekt', async () => {
    const { projekt, lv } = st();
    st().lvAendern((l) => ({ ...l, nachtraege: [nt(1)] }));
    const andere = { ...projekt!, ordner: '/server/Projekte/P98 Anderes' };
    fs().setze(andere.ordner, andere.oap, (await fs().lies(projekt!.ordner, projekt!.oap))!.daten);
    const laeuft = st().lvSpeichern();
    useAva.setState({ projekt: andere, lv: null });
    expect(await laeuft).toBe(true);
    const liste = async (ordner: string) => nachtraegeVon(avaAus(projektdateiRoh((await fs().lies(ordner, projekt!.oap))!.daten).ava).nachtraege, 'G8', lv!.datei.pfad);
    expect(await liste(projekt!.ordner)).toEqual([nt(1)]);
    expect(await liste(andere.ordner)).toEqual([]);
  });

  it('zwei LV kurz nacheinander geöffnet: das zuletzt gewählte bleibt, auch wenn das erste langsamer liest', async () => {
    const erstes = gewerkOrdner(st().projekt, 'G8')!.lvs[0];
    const zweites = { ...erstes, pfad: 'Gewerke/G08 Fenster/Zweites.aslv', name: 'Zweites.aslv' };
    fs().setze(st().projekt!.ordner, zweites.pfad, await lvDatei());
    const lies = fs().lies.bind(fs());
    fs().lies = async (root, p) => {
      if (p === erstes.pfad) await new Promise((r) => setTimeout(r, 20));
      return lies(root, p);
    };
    const a = st().lvOeffnen('G8', erstes);
    const b = st().lvOeffnen('G8', zweites);
    await Promise.all([a, b]);
    expect(st().lv!.datei.pfad).toBe(zweites.pfad);
    expect(st().busy).toBeNull();
  });

  it('Aktualisieren, währenddessen geschrieben: der geschriebene Stand bleibt', async () => {
    const liste = fs().liste.bind(fs());
    let weiter = () => {};
    const halt = new Promise<void>((r) => (weiter = r));
    fs().liste = async (...a) => {
      await halt;
      return liste(...a);
    };
    const laedt = st().neuLaden();
    await new Promise((r) => setTimeout(r, 5));
    await st().avaAendern((a) => ({ ...a, zahler: 'zahler@example.org' }));
    weiter();
    await laedt;
    expect(st().projekt!.ava.zahler).toBe('zahler@example.org');
  });
});

describe('Vermerk eines begonnenen Speicherns', () => {
  it('ein Rechner mit älterem LV speichert dazwischen: der Gesamtauftrag wird trotzdem berichtigt', async () => {
    const ausgang = await gesamt();
    const stand = () => ({ projekt: st().projekt, lv: st().lv });
    const b = stand();
    // Rechner A: LV-Angabe geändert und Nachtrag 1 beauftragt, dann abgelehnt – dabei scheitert nur die LV-Datei
    st().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, bezeichnung: 'geändert von A' } }));
    st().lvAendern((l) => ({ ...l, nachtraege: [nt(1, { status: 'beauftragt', betrag: 700 })] }));
    expect(await st().lvSpeichern()).toBe(true);
    expect(await gesamt()).toBeCloseTo(ausgang + 700, 2);
    aendern(1, { status: 'abgelehnt' });
    const ersetzen = fs().ersetzen;
    fs().ersetzen = async () => {
      throw new Error('Netzlaufwerk weg');
    };
    await expect(st().lvSpeichern()).rejects.toThrow('Netzlaufwerk weg');
    fs().ersetzen = ersetzen;
    const a = stand();
    // Rechner B: hat noch das LV von vorher offen und legt nur einen Nachtrag an
    useAva.setState(b);
    st().lvAendern((l) => ({ ...l, nachtraege: [...l.nachtraege, nt(2)] }));
    expect(await st().lvSpeichern()).toBe(true);
    // Rechner A speichert erneut
    useAva.setState(a);
    expect(await st().lvSpeichern()).toBe(true);
    expect(await gesamt()).toBeCloseTo(ausgang, 2);
    expect((await inProjektdatei()).map((n) => [n.nr, n.status])).toEqual([
      [1, 'abgelehnt'],
      [2, 'angeboten'],
    ]);
    // erledigt: der Vermerk ist weg, weiteres Speichern ändert den Betrag nicht
    expect(nachtraegeSchwebend(await roh(), 'G8', pfad())).toBe(false);
    await oeffnen();
    vergabeart('Direktauftrag');
    await st().lvSpeichern();
    expect(await gesamt()).toBeCloseTo(ausgang, 2);
  });

  it('LV-Datei geschrieben und danach in einem anderen Programm gespeichert: der Nachtrag zählt nicht doppelt', async () => {
    const ausgang = await gesamt();
    st().lvAendern((l) => ({ ...l, nachtraege: [nt(1, { status: 'beauftragt', betrag: 1000 })] }));
    const echt = st().avaAendern;
    let aufrufe = 0;
    useAva.setState({ avaAendern: (f, ziel) => (++aufrufe === 1 ? echt(f, ziel) : Promise.reject(new Error('Projektdatei gesperrt'))) });
    expect(await st().lvSpeichern()).toBe(true);
    useAva.setState({ avaAendern: echt });
    const vorher = await lvDatei();
    const anders = aslvPacken(aslvEntpacken(vorher).replace(/ChangeDate="[^"]*"/, 'ChangeDate="2026-12-02T08:00:00"'));
    expect(inhaltKennzeichen(anders)).not.toBe(inhaltKennzeichen(vorher));
    fs().setze(st().projekt!.ordner, pfad(), anders);
    await oeffnen();
    vergabeart('Direktauftrag');
    await st().lvSpeichern();
    expect(await gesamt()).toBe(ausgang + 1000);
  });
});
