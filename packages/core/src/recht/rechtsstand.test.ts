import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import type { Holen, NetzAntwort } from './netz';
import { fassungZumStichtag, Rechtsstand, speicherImArbeitsspeicher } from './rechtsstand';

/** recht.nrw.de im Kleinen: Term-Link → Seite der Fassung; `stand` lässt sich ändern */
function nrw() {
  const zustand = { aktuell: '30102026', text: '(1) Erster Text', erreichbar: true, aufrufe: 0 };
  const seite = (ab: string, text: string) => `<div id="block-rnrw-legal-document-info-box">Fassung Gültig ab ${ab.slice(0, 2)}.${ab.slice(2, 4)}.${ab.slice(4)}</div>
    <section class="legaldoc-article"><span class="field--field_num">§ 1</span><div class="field--field_text"><p>${text}</p></div></section>
    <section class="legaldoc-article"><span class="field--field_num">§ 2</span><div class="field--field_text"><p>(1) bleibt</p></div></section>`;
  const h: Holen = async (url): Promise<NetzAntwort> => {
    zustand.aufrufe++;
    if (!zustand.erreichbar) return { status: 503, url, daten: new Uint8Array() };
    const t = url.endsWith('/taxonomy/term/1')
      ? `<meta http-equiv="refresh" content="0; url=https://recht.nrw.de/lrgv/gesetz/${zustand.aktuell}-g">`
      : seite(zustand.aktuell, zustand.text);
    return { status: 200, url, typ: 'text/html; charset=utf-8', daten: new TextEncoder().encode(t) };
  };
  return { h, zustand };
}

const norm = { id: 'g', kurz: 'G', titel: 'Gesetz', quelle: { art: 'recht-nrw' as const, term: 1 } };

describe('Rechtsstand', () => {
  it('holt, legt ab, prüft höchstens einmal am Tag und erkennt neue Fassungen mit Änderungen je Absatz', async () => {
    const { h, zustand } = nrw();
    let uhr = new Date('2026-11-12T08:00:00Z');
    const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => uhr });
    const a = await rs.fuer(norm, '2026-11-12');
    expect(a.fassung?.gueltigAb).toBe('2026-10-30');
    expect(a.neu).toBe(true);
    const aufrufe = zustand.aufrufe;
    await rs.fuer(norm, '2026-11-12');
    expect(zustand.aufrufe).toBe(aufrufe); // innerhalb eines Tages kein neuer Abruf

    zustand.aktuell = '01112026';
    zustand.text = '(1) Geänderter Text';
    uhr = new Date('2026-11-13T09:00:00Z');
    const b = await rs.fuer(norm, '2026-11-13');
    expect(b.fassung?.gueltigAb).toBe('2026-11-01');
    expect(b.neu).toBe(true);
    expect(b.aenderungen).toEqual({ geaendert: ['1/1'], neu: [], weggefallen: [] });
    // frühere Stichtage behalten ihre Fassung
    expect((await rs.fuer(norm, '2026-10-31')).fassung?.gueltigAb).toBe('2026-10-30');
    expect(await rs.fassungen('g')).toHaveLength(2);
  });

  it('Quelle nicht erreichbar: letzter Stand bleibt, Fehler wird gemeldet', async () => {
    const { h, zustand } = nrw();
    let uhr = new Date('2026-11-12T08:00:00Z');
    const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => uhr });
    await rs.fuer(norm, '2026-11-12');
    zustand.erreichbar = false;
    uhr = new Date('2026-11-14T08:00:00Z');
    const r = await rs.fuer(norm, '2026-11-14');
    expect(r.fassung?.gueltigAb).toBe('2026-10-30');
    expect(r.fehler).toMatch(/503/);
  });

  it('ohne jede Fassung und ohne Netz: keine Fassung, Fehler', async () => {
    const { h, zustand } = nrw();
    zustand.erreichbar = false;
    const r = await new Rechtsstand(speicherImArbeitsspeicher(), h).fuer(norm, '2026-11-12');
    expect(r.fassung).toBeNull();
    expect(r.fehler).toBeTruthy();
  });

  it('Fassung zum Stichtag – auch mit Gültig-bis', () => {
    const l = [{ gueltigAb: '2024-01-01' }, { gueltigAb: '2026-09-01' }, { gueltigAb: '2027-05-01' }];
    expect(fassungZumStichtag(l, '2026-11-12')?.gueltigAb).toBe('2026-09-01');
    expect(fassungZumStichtag(l, '2027-05-01')?.gueltigAb).toBe('2027-05-01');
    expect(fassungZumStichtag(l, '2020-01-01')).toBeUndefined();
    // die Fassung vom 30.10.2026 endet am 30.04.2027 – für den 01.06.2027 deckt sie nichts
    expect(fassungZumStichtag([{ gueltigAb: '2026-10-30', gueltigBis: '2027-04-30' }], '2027-06-01')).toBeUndefined();
    expect(fassungZumStichtag([{ gueltigAb: '2026-10-30', gueltigBis: '2027-04-30' }], '2027-04-30')?.gueltigAb).toBe('2026-10-30');
  });

  it('angekündigte Fassung gilt zum Stichtag: trotz frischer Prüfung neu holen, sonst „überholt ab“', async () => {
    const { h, zustand } = nrw();
    const sp = speicherImArbeitsspeicher();
    const rs = new Rechtsstand(sp, h, { jetzt: () => new Date('2026-11-12T08:00:00Z') });
    await rs.fuer(norm, '2026-11-12');
    // die Quelle kündigt eine Fassung ab 01.05.2027 an
    const v = (await sp.lesen('recht/g/verzeichnis')) as { fassungen: { datei: string }[] };
    const f = (await sp.lesen(v.fassungen[0].datei)) as Record<string, unknown>;
    await sp.schreiben(v.fassungen[0].datei, { ...f, kuenftige: [{ gueltigAb: '2027-05-01', url: '' }] });
    zustand.erreichbar = false;
    const vorher = zustand.aufrufe;
    const r = await rs.fuer(norm, '2027-06-01');
    expect(zustand.aufrufe).toBeGreaterThan(vorher);
    expect(r.fassung?.gueltigAb).toBe('2026-10-30');
    expect(r.ueberholtAb).toBe('2027-05-01');
    // für einen Stichtag vor der neuen Fassung ist nichts überholt
    expect((await rs.fuer(norm, '2026-12-01')).ueberholtAb).toBeUndefined();
  });

  it('gleiches Gültig-ab, beide Abrufe in derselben Millisekunde: die vorige Fassung wird nach der laufenden Nummer gefunden', async () => {
    // Zeitstempel „abgerufen“ kommt aus der echten Uhr – auf schnellen Rechnern gleich; vorher fehlte dann die vorige Fassung
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-13T09:00:00.000Z'));
    try {
      const { h, zustand } = nrw();
      let uhr = new Date('2026-11-12T08:00:00Z');
      const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => uhr });
      await rs.fuer(norm, '2026-11-12');
      zustand.text = '(1) Still geänderter Text';
      uhr = new Date('2026-11-13T09:00:00Z');
      const b = await rs.fuer(norm, '2026-11-13');
      expect(b.fassung?.paragrafen['1'].text[0]).toMatch(/Still geänderter Text/);
      expect(b.vorige?.paragrafen['1'].text[0]).toMatch(/Erster Text/);
      expect(b.aenderungen?.geaendert).toEqual(['1/1']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('geänderter Text bei gleichem Gültig-ab (z. B. dieselbe URL): neue Fassung wird abgelegt und verwendet', async () => {
    const { h, zustand } = nrw();
    let uhr = new Date('2026-11-12T08:00:00Z');
    const sp = speicherImArbeitsspeicher();
    const rs = new Rechtsstand(sp, h, { jetzt: () => uhr });
    expect((await rs.fuer(norm, '2026-11-12')).fassung?.paragrafen['1'].text[0]).toMatch(/Erster Text/);
    zustand.text = '(1) Still geänderter Text';
    uhr = new Date('2026-11-13T09:00:00Z');
    const b = await rs.fuer(norm, '2026-11-13');
    expect(b.fassung?.paragrafen['1'].text[0]).toMatch(/Still geänderter Text/);
    expect(b.aenderungen?.geaendert).toEqual(['1/1']);
    expect(await rs.fassungen('g')).toHaveLength(2);
    // für alt/neu: die Fassung, an der die Regel geprüft ist
    const regel = (await rs.fuer(norm, '2026-11-13', { regelStand: { '1/1': b.vorige!.summen['1/1'] } })).vorige;
    expect(regel?.paragrafen['1'].text[0]).toMatch(/Erster Text/);
  });

  it('unveränderter Text: was die Quelle neu über ihn sagt (Gültig-bis, angekündigte Fassung), wird fortgeschrieben – und wieder entfernt', async () => {
    const { h, zustand } = nrw();
    let uhr = new Date('2026-11-12T08:00:00Z');
    let kuendigtAn = false;
    // die Seite nennt ein Gültig-bis und verlinkt die künftige Fassung
    const mitAnkuendigung: Holen = async (url, o) => {
      const r = await h(url, o);
      if (!kuendigtAn || url.endsWith('/taxonomy/term/1')) return r;
      const t = new TextDecoder().decode(r.daten).replace('Gültig ab 30.10.2026', 'Gültig ab 30.10.2026 Gültig bis 30.04.2027').concat('<li class="version-item"><a href="/lrgv/gesetz/01052027-g">vom 01.05.2027</a></li>');
      return { ...r, daten: new TextEncoder().encode(t) };
    };
    const sp = speicherImArbeitsspeicher();
    const rs = new Rechtsstand(sp, mitAnkuendigung, { jetzt: () => uhr });
    expect((await rs.fuer(norm, '2026-11-12')).kuenftige).toBeUndefined();
    kuendigtAn = true;
    uhr = new Date('2026-11-14T08:00:00Z');
    const r = await rs.fuer(norm, '2026-11-14');
    expect(r.fassung?.gueltigBis).toBe('2027-04-30');
    expect(r.kuenftige?.map((k) => k.gueltigAb)).toEqual(['2027-05-01']);
    expect((await rs.fassungen('g')).map((f) => f.gueltigBis)).toEqual(['2027-04-30']);
    expect(r.neu).toBeUndefined();
    // Ankündigung zurückgenommen
    kuendigtAn = false;
    uhr = new Date('2026-11-16T08:00:00Z');
    const z = await rs.fuer(norm, '2026-11-16');
    expect(z.kuenftige).toBeUndefined();
    expect(z.fassung?.gueltigBis).toBeUndefined();
    zustand.erreichbar = false;
    expect(await rs.fassungen('g')).toHaveLength(1);
  });

  it('Fehler beim Abruf überschreibt nicht, was ein anderer Rechner inzwischen abgelegt hat', async () => {
    const { h, zustand } = nrw();
    const sp = speicherImArbeitsspeicher();
    const andere = new Rechtsstand(sp, h, { jetzt: () => new Date('2026-11-12T08:00:00Z') });
    const kaputt: Holen = async (url) => {
      await andere.fuer(norm, '2026-11-12');
      return { status: 503, url, daten: new Uint8Array() };
    };
    const r = await new Rechtsstand(sp, kaputt, { jetzt: () => new Date('2026-11-12T08:00:00Z') }).fuer(norm, '2026-11-12');
    expect(r.fehler).toMatch(/503/);
    expect(r.fassung?.gueltigAb).toBe('2026-10-30');
    expect(await andere.fassungen('g')).toHaveLength(1);
    expect(zustand.aufrufe).toBeGreaterThan(0);
  }, 20000);

  it('Ablage nicht beschreibbar: der geholte Text gilt trotzdem, der Grund wird gemeldet; später wird nachgeholt', async () => {
    const { h, zustand } = nrw();
    const innen = speicherImArbeitsspeicher();
    let gesperrt = true;
    const sp = { lesen: innen.lesen, schreiben: async (k: string, w: unknown) => (gesperrt ? Promise.reject(new Error('Laufwerk schreibgeschützt')) : innen.schreiben(k, w)) };
    let uhr = new Date('2026-11-12T08:00:00Z');
    const rs = new Rechtsstand(sp, h, { jetzt: () => uhr });
    const r = await rs.fuer(norm, '2026-11-12');
    expect(r.fassung?.paragrafen['1'].text[0]).toMatch(/Erster Text/);
    expect(r.ablageFehler).toMatch(/schreibgeschützt/);
    expect(r.fehler).toBeUndefined();
    const aufrufe = zustand.aufrufe;
    await rs.fuer(norm, '2026-11-12');
    expect(zustand.aufrufe).toBe(aufrufe);
    expect(innen.inhalt.size).toBe(0);
    gesperrt = false;
    uhr = new Date('2026-11-14T08:00:00Z');
    expect((await rs.fuer(norm, '2026-11-14')).ablageFehler).toBeUndefined();
    // Fassung und Verzeichnis liegen jetzt beide in der Ablage
    expect((await new Rechtsstand(innen, h, { jetzt: () => uhr }).fuer(norm, '2026-11-14', { offline: true })).fassung?.gueltigAb).toBe('2026-10-30');
  });
});

describe('Rechtsstand: Ablage vorübergehend nicht lesbar', () => {
  it('der Text wird geholt und gilt; was andere abgelegt haben, wird danach nicht überschrieben', async () => {
    const { h, zustand } = nrw();
    const innen = speicherImArbeitsspeicher();
    let uhr = new Date('2026-11-12T08:00:00Z');
    await new Rechtsstand(innen, h, { jetzt: () => uhr }).fuer(norm, '2026-11-12');
    let weg = true;
    const sp = { lesen: async (k: string) => (weg ? Promise.reject(new Error('Netzlaufwerk nicht erreichbar')) : innen.lesen(k)), schreiben: innen.schreiben };
    zustand.aktuell = '01112026';
    const rs = new Rechtsstand(sp, h, { jetzt: () => uhr });
    const r = await rs.fuer(norm, '2026-11-12');
    expect(r.fassung?.gueltigAb).toBe('2026-11-01');
    expect(r.ablageFehler).toMatch(/Netzlaufwerk/);
    expect(((await innen.lesen('recht/g/verzeichnis')) as { fassungen: unknown[] }).fassungen).toHaveLength(1);
    weg = false;
    uhr = new Date('2026-11-14T08:00:00Z');
    await rs.fuer(norm, '2026-11-14');
    expect((await new Rechtsstand(innen, h).fassungen('g')).map((f) => f.gueltigAb)).toEqual(['2026-11-01', '2026-10-30']);
  });
});

describe('Rechtsstand: Dateien des Ortsrechts', () => {
  const ref = { art: 'datei' as const, url: 'https://example/s.html', format: 'html' as const };
  const ortsrecht = { id: 's', kurz: 'S', titel: 'Satzung', quelle: ref };
  /** Datei mit änderbarem Inhalt; antwortet auf passende bedingte Abfragen mit 304 */
  function datei(text: string) {
    const z = { text, bedingt: 0 };
    const h: Holen = async (url, o) => {
      const etag = `"${z.text.length}-${z.text}"`;
      if (o?.etag === etag) {
        z.bedingt++;
        return { status: 304, url, daten: new Uint8Array() };
      }
      return { status: 200, url, etag, typ: 'text/html; charset=utf-8', daten: new TextEncoder().encode(z.text) };
    };
    return { h, z };
  }
  const mitDatum = (t: string) => `<p>Satzung über X vom 28.01.2022</p><p>§ 1 Geltung</p><p>(1) ${t}</p>`;
  const ohneDatum = (t: string) => `<p>§ 1 Geltung</p><p>(1) ${t}</p>`;

  it('Rückkehr zum früheren Text (A → B → A) bei gleichem Datum: A gilt wieder', async () => {
    const { h, z } = datei(mitDatum('Text A'));
    let uhr = new Date('2026-11-12T08:00:00Z');
    const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => uhr });
    await rs.fuer(ortsrecht, '2026-11-12');
    z.text = mitDatum('Text B');
    uhr = new Date('2026-11-14T08:00:00Z');
    expect((await rs.fuer(ortsrecht, '2026-11-14')).fassung?.paragrafen['1'].text[0]).toMatch(/Text B/);
    z.text = mitDatum('Text A');
    uhr = new Date('2026-11-16T08:00:00Z');
    const r = await rs.fuer(ortsrecht, '2026-11-16');
    expect(r.fassung?.paragrafen['1'].text[0]).toMatch(/Text A/);
    expect(r.vorige?.paragrafen['1'].text[0]).toMatch(/Text B/);
    expect(r.neu).toBe(true);
  });

  it('Datei ohne Datum: kein erfundenes Fassungsdatum, für frühere Stichtage trotzdem verfügbar', async () => {
    const { h, z } = datei(ohneDatum('Text A'));
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let uhr = new Date('2026-11-12T10:00:00');
      vi.setSystemTime(uhr);
      const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => uhr });
      const r = await rs.fuer(ortsrecht, '2026-11-12');
      expect(r.fassung).toMatchObject({ fassung: 'Fassungsdatum unbekannt', datumUnbekannt: true, gueltigAb: '2026-11-12' });
      const frueher = await rs.fuer(ortsrecht, '2026-06-01');
      expect(frueher.fassung?.datumUnbekannt).toBe(true);
      expect(frueher.kuenftige).toBeUndefined();
      // A → B → A ohne Datum: für heute gilt wieder A, für den Tag dazwischen bleibt B
      for (const [tag, text] of [['2026-11-14', 'Text B'], ['2026-11-16', 'Text A']]) {
        uhr = new Date(`${tag}T10:00:00`);
        vi.setSystemTime(uhr);
        z.text = ohneDatum(text);
        expect((await rs.fuer(ortsrecht, tag)).fassung?.paragrafen['1'].text[0]).toContain(text);
      }
      expect((await rs.fuer(ortsrecht, '2026-11-15')).fassung?.paragrafen['1'].text[0]).toContain('Text B');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ältere Ablage mit erfundenem Datum („Datei vom …“) wird als Datum unbekannt gelesen und beim nächsten Abruf fortgeschrieben', async () => {
    const { h } = datei(ohneDatum('Text A'));
    const sp = speicherImArbeitsspeicher();
    let uhr = new Date('2026-11-12T08:00:00Z');
    const rs = new Rechtsstand(sp, h, { jetzt: () => uhr });
    await rs.fuer(ortsrecht, '2026-11-12');
    const v = (await sp.lesen('recht/s/verzeichnis')) as { fassungen: Record<string, unknown>[] };
    const alt = (await sp.lesen(v.fassungen[0].datei as string)) as Record<string, unknown>;
    delete alt.datumUnbekannt;
    delete alt.aufbereitung;
    delete v.fassungen[0].datumUnbekannt;
    await sp.schreiben(v.fassungen[0].datei as string, { ...alt, fassung: 'Datei vom 1.11.2026', gueltigAb: '2026-11-01' });
    await sp.schreiben('recht/s/verzeichnis', { ...v, fassungen: [{ ...v.fassungen[0], gueltigAb: '2026-11-01' }] });
    expect((await rs.fuer(ortsrecht, '2026-11-12', { offline: true })).fassung).toMatchObject({ fassung: 'Fassungsdatum unbekannt', datumUnbekannt: true });
    uhr = new Date('2026-11-14T08:00:00Z');
    await rs.fuer(ortsrecht, '2026-11-14');
    expect(await rs.fassungen('s')).toMatchObject([{ gueltigAb: '2026-11-01', datumUnbekannt: true }]);
  });

  it('Scan mit berichtigtem Text im Regelpaket: wirkt trotz unveränderter Datei; danach wieder bedingt abgefragt', async () => {
    const { h, z } = datei('PDF-Bytes');
    let paket = 'erlaubnisplichtig';
    let uhr = new Date('2026-11-12T08:00:00Z');
    const scan = { ...ortsrecht, quelle: { ...ref, textebene: false, text: 'texte/x/s@1996-02-14.json' } };
    const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => uhr, textAusPaket: async () => ({ '3': { titel: 'Erlaubnis', url: '', text: [`(1) ${paket}`] } }) });
    // das Datum steht im Namen des erkannten Texts
    expect((await rs.fuer(scan, '2026-11-12')).fassung).toMatchObject({ gueltigAb: '1996-02-14', fassung: 'vom 14.02.1996' });
    uhr = new Date('2026-11-14T08:00:00Z');
    await rs.fuer(scan, '2026-11-14');
    expect(z.bedingt).toBe(1);
    paket = 'erlaubnispflichtig';
    uhr = new Date('2026-11-16T08:00:00Z');
    const r = await rs.fuer(scan, '2026-11-16');
    expect(r.fassung?.paragrafen['3'].text[0]).toBe('(1) erlaubnispflichtig');
    expect(r.aenderungen?.geaendert).toEqual(['3/1']);
    uhr = new Date('2026-11-18T08:00:00Z');
    await rs.fuer(scan, '2026-11-18');
    expect(z.bedingt).toBe(2);
  });

  it('ältere Ablage ohne Angabe zur Aufbereitung: einmal neu eingelesen, gleicher Text ist keine neue Fassung', async () => {
    const { h, z } = datei(mitDatum('Text A'));
    const sp = speicherImArbeitsspeicher();
    let uhr = new Date('2026-11-12T08:00:00Z');
    const rs = new Rechtsstand(sp, h, { jetzt: () => uhr });
    await rs.fuer(ortsrecht, '2026-11-12');
    const [e] = await rs.fassungen('s');
    const { aufbereitung: _a, ...alt } = (await sp.lesen(e.datei)) as Record<string, unknown>;
    await sp.schreiben(e.datei, alt);
    uhr = new Date('2026-11-14T08:00:00Z');
    const r = await rs.fuer(ortsrecht, '2026-11-14');
    expect(z.bedingt).toBe(0);
    expect(r.neu).toBeUndefined();
    expect(await rs.fassungen('s')).toHaveLength(1);
    uhr = new Date('2026-11-16T08:00:00Z');
    await rs.fuer(ortsrecht, '2026-11-16');
    expect(z.bedingt).toBe(1);
  });
});

describe('Rechtsstand: gesetze-im-internet.de (nur der laufende Text, ohne „gültig ab“)', () => {
  const xml = readFileSync(new URL('./__fixtures__/gii-baunvo.xml', import.meta.url), 'utf8');
  const baunvo = { id: 'baunvo', kurz: 'BauNVO', titel: '', quelle: { art: 'gii' as const, pfad: 'baunvo' } };
  function gii() {
    const z = { xml };
    const h: Holen = async (url) => ({ status: 200, url, daten: zipSync({ 'BJNR.xml': strToU8(z.xml) }) });
    return { h, z };
  }

  it('Stichtag vor dem Tag der Datei: der Text liegt vor, der Tag gilt nicht als künftige Fassung', async () => {
    const { h } = gii();
    const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => new Date('2026-11-12T08:00:00Z') });
    const r = await rs.fuer(baunvo, '2020-01-01');
    expect(r.fassung).toMatchObject({ gueltigAb: '2026-05-06', fassung: expect.stringMatching(/^Stand der Datei 06\.05\.2026/) });
    expect(r.kuenftige).toBeUndefined();
    expect(r.geaendertInDatei).toBeUndefined();
    expect(r.fehler).toBeUndefined();
  });

  it('neu erzeugte Datei: gleicher Text meldet nichts, geänderter Text einen Vorbehalt – nie eine künftige Fassung', async () => {
    const { h, z } = gii();
    let uhr = new Date('2026-05-10T08:00:00Z');
    const rs = new Rechtsstand(speicherImArbeitsspeicher(), h, { jetzt: () => uhr });
    await rs.fuer(baunvo, '2026-06-01');
    z.xml = xml.replaceAll('20260506', '20260701');
    uhr = new Date('2026-07-02T08:00:00Z');
    const gleich = await rs.fuer(baunvo, '2026-06-01');
    expect(gleich.fassung?.gueltigAb).toBe('2026-05-06');
    expect([gleich.kuenftige, gleich.geaendertInDatei]).toEqual([undefined, undefined]);
    z.xml = xml.replaceAll('20260506', '20260801').replace('gibt an, wieviel Quadratmeter Grundfläche', 'sagt, wieviel Quadratmeter Grundfläche');
    uhr = new Date('2026-08-02T08:00:00Z');
    const anders = await rs.fuer(baunvo, '2026-06-01');
    expect(anders.fassung?.gueltigAb).toBe('2026-05-06');
    expect(anders.kuenftige).toBeUndefined();
    expect(anders.geaendertInDatei).toBe('2026-08-01');
    // früher als jede Datei: die älteste
    expect((await rs.fuer(baunvo, '2020-01-01')).fassung?.gueltigAb).toBe('2026-05-06');
  });
});

describe('Rechtsstand: beschädigtes Verzeichnis', () => {
  it('kein Verzeichnis (falscher Aufbau): gilt nicht als leer und wird nicht überschrieben', async () => {
    const { h } = nrw();
    const sp = speicherImArbeitsspeicher();
    await sp.schreiben('recht/g/verzeichnis', { kaputt: true });
    const r = await new Rechtsstand(sp, h).fuer(norm, '2026-11-12');
    expect(r.fassung?.gueltigAb).toBe('2026-10-30');
    expect(r.ablageFehler).toMatch(/beschädigt/);
    expect(await sp.lesen('recht/g/verzeichnis')).toEqual({ kaputt: true });
  });
});
