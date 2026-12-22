/**
 * Rechtsstand des Büros: alle geholten Fassungen je Norm, unveränderlich abgelegt (Konfigurationsordner bzw. im
 * Browser im Speicher). Liefert die Fassung, die an einem Stichtag gilt, holt neue Fassungen höchstens einmal am Tag
 * je Norm (oder auf Wunsch sofort) und sagt, was sich gegenüber der vorigen Fassung geändert hat.
 *
 * Grundsätze (docs/baurecht-konzept.md, 4.4–4.7):
 *  - eine Fassung wird nur übernommen, wenn der Adapter sie plausibel fand – sonst bleibt die bisherige
 *  - der Text einer Fassung wird einmal geschrieben und nie geändert; alte bleiben für frühere Stichtage. Fortgeschrieben
 *    wird nur, was die Quelle über sie sagt (Gültig-bis, künftige Fassungen, Angaben für die bedingte Abfrage)
 *  - lässt sich nichts ablegen, gilt das Geholte in dieser Sitzung trotzdem
 *  - schlägt der Abruf fehl, arbeitet die App mit dem letzten Stand weiter und sagt es
 */

import type { Holen } from './netz';
import { holen as standardHolen } from './netz';
import type { HolenOptionen, NormKopf } from './quellen';
import { DATUM_UNBEKANNT, fassungHolen, istDateistand } from './quellen';
import { heuteIso } from '../datum';
import { aenderungen, sha256 } from './text';
import type { Aenderungen, Fassung, QuellenRef } from './typen';

/** Ablage für Fassungen (Schlüssel → JSON) */
export interface RechtSpeicher {
  lesen(schluessel: string): Promise<unknown>;
  schreiben(schluessel: string, wert: unknown): Promise<void>;
}

/** Ablage im Arbeitsspeicher (Tests, Web-Version) */
export function speicherImArbeitsspeicher(): RechtSpeicher & { inhalt: Map<string, unknown> } {
  const inhalt = new Map<string, unknown>();
  return {
    inhalt,
    lesen: async (k) => (inhalt.has(k) ? structuredClone(inhalt.get(k)) : null),
    schreiben: async (k, w) => void inhalt.set(k, structuredClone(w)),
  };
}

/** Eintrag im Verzeichnis einer Norm */
export interface FassungsEintrag {
  gueltigAb: string;
  gueltigBis?: string;
  /** Quelle ohne Datum: `gueltigAb` ist nur der Tag des ersten Abrufs (siehe Fassung) */
  datumUnbekannt?: true;
  kennung: string;
  /** Schlüssel der Fassung in der Ablage */
  datei: string;
  abgerufen: string;
  /** laufende Nummer im Verzeichnis (Reihenfolge des Ablegens) */
  nr?: number;
}

interface NormVerzeichnis {
  fassungen: FassungsEintrag[];
  /** letzte Prüfung an der Quelle (ISO) */
  geprueft?: string;
  /** letzter Fehler beim Prüfen */
  fehler?: string;
  /** für bedingte Abfragen */
  etag?: string;
  geaendert?: string;
}

/** Norm, wie der Rechtsstand sie braucht */
export interface NormQuelle extends NormKopf {
  quelle: QuellenRef;
}

export interface StandErgebnis {
  /** die am Stichtag geltende Fassung, soweit bekannt */
  fassung: Fassung | null;
  /** die vorige Fassung (für „was hat sich geändert“) */
  vorige?: Fassung | null;
  aenderungen?: Aenderungen;
  /** eben neu geholt */
  neu?: boolean;
  /** letzte Prüfung an der Quelle */
  geprueft?: string;
  /** Abruf fehlgeschlagen – gearbeitet wird mit dem letzten Stand */
  fehler?: string;
  /** spätere Fassungen, die nach dem Stichtag in Kraft treten */
  kuenftige?: { gueltigAb: string; url: string }[];
  /**
   * Quelle ohne „gültig ab“ (gesetze-im-internet.de): Die Datei von diesem Tag, nach dem Stichtag, hat einen anderen Text –
   * seit wann er gilt, sagt die Quelle nicht
   */
  geaendertInDatei?: string;
  /** Zum Stichtag gilt laut Quelle schon eine neuere Fassung (ab diesem Tag), deren Text nicht vorliegt */
  ueberholtAb?: string;
  /** Geholtes ließ sich nicht ablegen (Grund) – es gilt nur in dieser Sitzung */
  ablageFehler?: string;
}

const TAG = 24 * 60 * 60 * 1000;
const sicher = (s: string) => s.replace(/[^\w.@-]+/g, '_');

/** Reihenfolge bei gleichem Gültig-ab: die später abgelegte zuerst – nach der laufenden Nummer, erst dann nach der Uhr */
function spaeterZuerst(a: { nr?: number; abgerufen?: string }, b: { nr?: number; abgerufen?: string }): number {
  return (b.nr ?? 0) - (a.nr ?? 0) || (b.abgerufen ?? '').localeCompare(a.abgerufen ?? '');
}

type Einordnung = { gueltigAb: string; gueltigBis?: string; datumUnbekannt?: true; kennung?: string; abgerufen?: string; nr?: number };

/** `gueltigAb` sagt nicht, seit wann der Text gilt: Tag des Abrufs bzw. der Datei – er kann auch schon vorher gegolten haben */
const ohneGueltigAb = (f: Einordnung) => !!f.datumUnbekannt || istDateistand(f);

/**
 * Fassung zum Stichtag aus einer Liste: jüngstes Gültig-ab, das nicht nach dem Stichtag liegt – und deren Gültig-bis
 * (falls bekannt) nicht vor dem Stichtag endet. Deckt keine den Stichtag ab, die älteste, deren Quelle kein
 * „gültig ab“ nennt: sie kann auch vorher schon gegolten haben (die Auswertung macht daraus einen Vorbehalt)
 */
export function fassungZumStichtag<T extends Einordnung>(liste: T[], stichtag: string): T | undefined {
  const gedeckt = liste
    .filter((f) => f.gueltigAb <= stichtag && (!f.gueltigBis || f.gueltigBis >= stichtag))
    // bei gleichem Gültig-ab die zuletzt abgelegte (z. B. Ortsrecht, dessen Datum gleich bleibt, mit geändertem Text) –
    // nach der laufenden Nummer im Verzeichnis, nicht nach der Uhr (die Ablage teilen sich mehrere Rechner)
    .sort((a, b) => b.gueltigAb.localeCompare(a.gueltigAb) || spaeterZuerst(a, b));
  if (gedeckt.length) return gedeckt[0];
  return liste.filter((f) => ohneGueltigAb(f) && f.gueltigAb > stichtag).sort((a, b) => a.gueltigAb.localeCompare(b.gueltigAb) || spaeterZuerst(a, b))[0];
}

/** Fassung aus einer älteren Ablage, die den Tag des Abrufs als Datum ausgab („Datei vom 11.11.2026“) */
const ohneErfundenesDatum = (f: Fassung | null): Fassung | null => (f?.quelle?.art === 'datei' && /^Datei vom /.test(f.fassung ?? '') ? { ...f, fassung: DATUM_UNBEKANNT, datumUnbekannt: true } : f);

/** Feld übernehmen bzw. entfernen, wenn die Quelle es nicht mehr nennt */
function setzen<T extends object, K extends keyof T>(ziel: T, feld: K, wert: T[K] | undefined): void {
  if (wert === undefined) delete ziel[feld];
  else ziel[feld] = wert;
}

const fehlerText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Rechtsstand {
  /** Normen, die gerade geholt werden (kein doppelter Abruf) */
  private laufend = new Map<string, Promise<StandErgebnis>>();
  /** was sich nicht ablegen ließ (Schlüssel → Wert), für diese Sitzung */
  private ersatz = new Map<string, unknown>();
  /** Verzeichnisse, die zuletzt nicht zu lesen waren (Schlüssel → Fehler) */
  private unlesbar = new Map<string, string>();

  constructor(
    private readonly speicher: RechtSpeicher,
    private readonly h: Holen = standardHolen,
    private readonly o: {
      /** Text eines Scans aus dem Regelpaket */
      textAusPaket?: HolenOptionen['textAusPaket'];
      /** Uhr (Tests) */
      jetzt?: () => Date;
      /** so lange gilt eine Prüfung (Vorgabe: ein Tag) */
      gueltig?: number;
    } = {},
  ) {}

  private jetzt = () => this.o.jetzt?.() ?? new Date();

  private async verzeichnis(id: string): Promise<NormVerzeichnis> {
    const k = `recht/${sicher(id)}/verzeichnis`;
    let gelesen: NormVerzeichnis | null = null;
    try {
      gelesen = (await this.speicher.lesen(k)) as NormVerzeichnis | null;
      if (gelesen != null && !Array.isArray(gelesen.fassungen)) throw new Error(`Verzeichnis der Fassungen „${k}“ ist beschädigt und wird nicht überschrieben`);
      this.unlesbar.delete(k);
    } catch (e) {
      // nicht lesbar ist nicht leer: gearbeitet wird mit dem Stand dieser Sitzung, geschrieben wird darüber nicht
      this.unlesbar.set(k, fehlerText(e));
    }
    const v = gelesen && Array.isArray(gelesen.fassungen) ? gelesen : { fassungen: [] };
    const e = this.ersatz.get(k) as NormVerzeichnis | undefined;
    if (!e) return v;
    // nicht abgelegtes Verzeichnis: dazu, was andere Rechner inzwischen abgelegt haben
    const hier = structuredClone(e);
    for (const x of hier.fassungen) x.nr = Math.max(x.nr ?? 0, v.fassungen.find((y) => y.datei === x.datei)?.nr ?? 0);
    return { ...hier, fassungen: [...hier.fassungen, ...v.fassungen.filter((x) => !hier.fassungen.some((y) => y.datei === x.datei))] };
  }

  /** ablegen; scheitert das (Laufwerk weg, schreibgeschützt), gilt der Wert in dieser Sitzung – Rückgabe: der Fehler */
  private async ablegen(schluessel: string, wert: unknown): Promise<string | undefined> {
    const unlesbar = this.unlesbar.get(schluessel.replace(/[^/]+$/, 'verzeichnis'));
    if (unlesbar) {
      this.ersatz.set(schluessel, structuredClone(wert));
      return unlesbar;
    }
    try {
      await this.speicher.schreiben(schluessel, wert);
      this.ersatz.delete(schluessel);
      return undefined;
    } catch (e) {
      this.ersatz.set(schluessel, structuredClone(wert));
      return fehlerText(e);
    }
  }

  private async schreibeVerzeichnis(id: string, v: NormVerzeichnis): Promise<string | undefined> {
    const k = `recht/${sicher(id)}/verzeichnis`;
    // erst die Fassungen, die noch nicht abgelegt sind: das gemeinsame Verzeichnis nennt nie eine fehlende Datei
    for (const f of v.fassungen) {
      if (!this.ersatz.has(f.datei)) continue;
      const fehler = await this.ablegen(f.datei, this.ersatz.get(f.datei));
      if (fehler) {
        this.ersatz.set(k, structuredClone(v));
        return fehler;
      }
    }
    return this.ablegen(k, v);
  }

  /** alle bekannten Fassungen einer Norm (jüngste zuerst) */
  async fassungen(id: string): Promise<FassungsEintrag[]> {
    return [...(await this.verzeichnis(id)).fassungen].sort((a, b) => b.gueltigAb.localeCompare(a.gueltigAb));
  }

  async fassungLesen(e: FassungsEintrag): Promise<Fassung | null> {
    const f = this.ersatz.has(e.datei) ? structuredClone(this.ersatz.get(e.datei)) : await this.speicher.lesen(e.datei);
    return ohneErfundenesDatum(f as Fassung | null);
  }

  /**
   * Fassung zum Stichtag. Holt an der Quelle, wenn die letzte Prüfung älter als ein Tag ist, keine Fassung den
   * Stichtag abdeckt oder `aktualisieren` gesetzt ist.
   */
  fuer(norm: NormQuelle, stichtag: string, o: { aktualisieren?: boolean; offline?: boolean; regelStand?: Record<string, string> } = {}): Promise<StandErgebnis> {
    const schluessel = `${norm.id}@${stichtag}@${o.aktualisieren ? 1 : 0}`;
    let p = this.laufend.get(schluessel);
    if (!p) {
      p = this.fuerJetzt(norm, stichtag, o).finally(() => this.laufend.delete(schluessel));
      this.laufend.set(schluessel, p);
    }
    return p;
  }

  /** geholte Fassung ins Verzeichnis aufnehmen bzw. eine gleiche fortschreiben; Rückgabe: die neue bzw. wieder geltende Fassung */
  private async aufnehmen(id: string, v: NormVerzeichnis, f: Fassung): Promise<Fassung | null> {
    const naechsteNr = () => Math.max(0, ...v.fassungen.map((e) => e.nr ?? 0)) + 1;
    // gleiche Kennung (z. B. dieselbe URL), aber anderer Text: als neue Fassung ablegen – sonst bliebe der alte Text
    const gleich = v.fassungen.filter((e) => e.kennung === f.kennung || e.kennung.startsWith(`${f.kennung}#`)).sort(spaeterZuerst);
    const alt = gleich.length ? await this.fassungLesen(gleich[0]) : null;
    // dieselbe Datei, nur neu eingelesen: ein unbekanntes Datum bleibt beim Tag des ersten Abrufs
    if (f.datumUnbekannt && alt && gleich[0].gueltigAb < f.gueltigAb) f = { ...f, gueltigAb: gleich[0].gueltigAb };
    if (alt && summenText(alt) === summenText(f)) {
      const e = gleich[0];
      // die Quelle ist zu einem früheren Text zurückgekehrt (A → B → A): bei gleichem Datum bzw. ohne Datum gilt er wieder
      const danach = v.fassungen.filter((x) => x !== e && spaeterZuerst(x, e) < 0);
      const wieder = danach.some((x) => x.gueltigAb === f.gueltigAb || (!!x.datumUnbekannt && !!f.datumUnbekannt));
      if (!wieder || !f.datumUnbekannt) {
        // gleicher Text: fortschreiben, was die Quelle jetzt über ihn sagt (z. B. eine eben angekündigte neue Fassung)
        const stand: Fassung = { ...alt };
        for (const feld of ['fassung', 'gueltigAb', 'gueltigBis', 'datumUnbekannt', 'aufgehoben', 'kuenftige', 'etag', 'geaendert', 'aufbereitung'] as const) setzen(stand, feld, f[feld]);
        // neu eingelesen (gleiche Prüfsummen): Überschriften und Adressen, die in die Prüfsummen nicht eingehen
        if (alt.aufbereitung !== f.aufbereitung) Object.assign(stand, { titel: f.titel, url: f.url, paragrafen: f.paragrafen });
        setzen(e, 'gueltigBis', f.gueltigBis);
        setzen(e, 'datumUnbekannt', f.datumUnbekannt);
        e.gueltigAb = f.gueltigAb;
        if (wieder) e.nr = naechsteNr();
        if (JSON.stringify(stand) !== JSON.stringify(alt)) await this.ablegen(e.datei, stand);
        return wieder ? stand : null;
      }
      // ohne Datum: ein weiterer Eintrag ab heute – der frühere bleibt für die Stichtage dazwischen
      f = { ...f, gueltigAb: heuteIso(this.jetzt()) };
    }
    const kennung = gleich.length ? `${f.kennung}#${await kurz(summenText(f))}` : f.kennung;
    const datei = `recht/${sicher(id)}/${f.gueltigAb}_${await kurz(kennung)}`;
    const neu = { ...f, kennung };
    await this.ablegen(datei, neu);
    v.fassungen = v.fassungen.filter((e) => e.datei !== datei);
    v.fassungen.push({ gueltigAb: f.gueltigAb, ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}), ...(f.datumUnbekannt ? { datumUnbekannt: true } : {}), kennung, datei, abgerufen: f.abgerufen, nr: naechsteNr() });
    return neu;
  }

  private async fuerJetzt(norm: NormQuelle, stichtag: string, o: { aktualisieren?: boolean; offline?: boolean; regelStand?: Record<string, string> }): Promise<StandErgebnis> {
    let v = await this.verzeichnis(norm.id);
    const juengsteEintrag = () => [...v.fassungen].sort(spaeterZuerst)[0];
    const deckt = fassungZumStichtag(v.fassungen, stichtag);
    // eine schon angekündigte Fassung, die zum Stichtag gilt, aber noch nicht vorliegt: nicht gedeckt
    const vorab = v.fassungen.length ? await this.fassungLesen(juengsteEintrag()) : null;
    const deckend = deckt ? await this.fassungLesen(deckt) : null;
    const neuer = (bis: { gueltigAb: string } | undefined) => [...(vorab?.kuenftige ?? []), ...(deckend?.kuenftige ?? [])].filter((k) => k.gueltigAb <= stichtag && (!bis || k.gueltigAb > bis.gueltigAb)).map((k) => k.gueltigAb).sort().pop();
    const gedeckt = !!deckt && !neuer(deckt);
    const alt = !v.geprueft || this.jetzt().getTime() - Date.parse(v.geprueft) > (this.o.gueltig ?? TAG);
    let fehler: string | undefined;
    let ablageFehler: string | undefined;
    let neuGeholt: Fassung | null = null;
    // an der Quelle prüfen: auf Wunsch, nach einem Tag, oder wenn noch keine Fassung den Stichtag abdeckt – auch für
    // Stichtage in der Zukunft höchstens einmal am Tag (die künftigen Fassungen kennt die letzte Prüfung)
    if (norm.quelle.art !== 'verweis' && !o.offline && (o.aktualisieren || alt || !gedeckt)) {
      try {
        const zuletzt = vorab;
        const f = await fassungHolen(this.h, norm, norm.quelle, { stichtag, vorher: zuletzt ?? undefined, textAusPaket: this.o.textAusPaket });
        v = await this.verzeichnis(norm.id);
        if (f !== 'unveraendert') neuGeholt = await this.aufnehmen(norm.id, v, f);
        v.geprueft = this.jetzt().toISOString();
        delete v.fehler;
      } catch (e) {
        fehler = fehlerText(e);
        // inzwischen kann ein anderer Rechner geholt haben – dessen Eintrag nicht mit dem Stand vor dem Abruf überschreiben
        v = await this.verzeichnis(norm.id);
        v.fehler = fehler;
      }
      ablageFehler = await this.schreibeVerzeichnis(norm.id, v);
    }
    const eintrag = fassungZumStichtag(v.fassungen, stichtag);
    const fassung = eintrag ? await this.fassungLesen(eintrag) : null;
    // vorige Fassung: die nächstältere (für die Gegenüberstellung alt/neu)
    // bei gleichem Gültig-ab nach der laufenden Nummer (wie fassungZumStichtag) – zwei Abrufe in derselben Millisekunde
    // haben denselben Zeitstempel, die vorige Fassung fehlte sonst
    const vorigerEintrag = eintrag ? [...v.fassungen].filter((e) => e !== eintrag && (e.gueltigAb < eintrag.gueltigAb || (e.gueltigAb === eintrag.gueltigAb && spaeterZuerst(e, eintrag) > 0))).sort((a, b) => b.gueltigAb.localeCompare(a.gueltigAb) || spaeterZuerst(a, b))[0] : undefined;
    let vorige = vorigerEintrag ? await this.fassungLesen(vorigerEintrag) : null;
    // für alt/neu: die Fassung, an der die Regeln geprüft sind (die meisten passenden Prüfsummen) – nicht nur die vorige
    if (o.regelStand && Object.keys(o.regelStand).length && eintrag) {
      const passt = (f: Fassung | null) => (f ? Object.entries(o.regelStand!).filter(([k, s]) => f.summen[k] === s).length : -1);
      let beste = { f: vorige, n: passt(vorige) };
      for (const e of v.fassungen.filter((x) => x !== eintrag && x !== vorigerEintrag)) {
        const f = await this.fassungLesen(e);
        const n = passt(f);
        if (n > beste.n) beste = { f, n };
      }
      if (beste.f && beste.n > 0) vorige = beste.f;
    }
    // künftige Fassungen: aus der zuletzt geholten (nicht nur der zum Stichtag), damit sie auch bei früheren Stichtagen
    // angezeigt werden
    const juengste = v.fassungen.length ? await this.fassungLesen(juengsteEintrag()) : null;
    const ueberholtAb = [...(juengste?.kuenftige ?? []), ...(fassung?.kuenftige ?? [])].filter((k) => k.gueltigAb <= stichtag && (!eintrag || k.gueltigAb > eintrag.gueltigAb)).map((k) => k.gueltigAb).sort().pop();
    const kuenftige = [...(fassung?.kuenftige ?? []), ...(juengste?.kuenftige ?? []), ...v.fassungen.filter((e2) => e2.gueltigAb > stichtag && !ohneGueltigAb(e2)).map((e2) => ({ gueltigAb: e2.gueltigAb, url: '' }))]
      .filter((k, i, l) => k.gueltigAb > stichtag && l.findIndex((x) => x.gueltigAb === k.gueltigAb) === i);
    // spätere Datei ohne „gültig ab“: keine künftige Fassung – hat sie aber einen anderen Text, ist das ein Vorbehalt
    let geaendertInDatei: string | undefined;
    if (fassung && fassung.gueltigAb <= stichtag)
      for (const e of v.fassungen.filter((x) => x.gueltigAb > stichtag && istDateistand(x)).sort((a, b) => a.gueltigAb.localeCompare(b.gueltigAb))) {
        const spaeter = await this.fassungLesen(e);
        if (!spaeter || summenText(spaeter) === summenText(fassung)) continue;
        geaendertInDatei = e.gueltigAb;
        break;
      }
    return {
      fassung,
      ...(vorige ? { vorige, aenderungen: fassung ? aenderungen(vorige.summen, fassung.summen) : undefined } : {}),
      ...(neuGeholt && fassung?.kennung === neuGeholt.kennung ? { neu: true } : {}),
      ...(v.geprueft ? { geprueft: v.geprueft } : {}),
      ...(fehler ?? v.fehler ? { fehler: fehler ?? v.fehler } : {}),
      ...(kuenftige.length ? { kuenftige } : {}),
      ...(geaendertInDatei ? { geaendertInDatei } : {}),
      ...(ueberholtAb ? { ueberholtAb } : {}),
      ...(ablageFehler ? { ablageFehler } : {}),
    };
  }
}

const summenText = (f: Fassung) => JSON.stringify(f.summen ?? null);
const kurz = async (s: string) => (await sha256(s)).slice(0, 10);
