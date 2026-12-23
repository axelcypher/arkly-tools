/**
 * Einstellungen der App – für das ganze Büro im gemeinsamen Konfigurationsordner (Bereich „ava“), damit alle
 * dieselbe Ablagestruktur, Benennung und dieselben Vorgaben verwenden. Alles ist im UI änderbar, damit die App
 * nicht nur mit der Struktur eines Büros funktioniert.
 */

import { konfigLesen, konfigSchreibenWennUnveraendert, konfigStand } from '@core/platform/konfig';
import type { Rechnungsart } from './abrechnung/benennung';
import { VORGABE_ARTEN, VORGABE_MUSTER } from './abrechnung/benennung';
import type { PruefVorgaben } from './abrechnung/pruefung';
import { VORGABE_PRUEFUNG } from './abrechnung/pruefung';
import { VORGABE_SCHLUSSTEXT } from './abrechnung/deckblatt';
import type { LvDruckStil } from './lv/druckStile';

export interface MailVorlage {
  id: string;
  name: string;
  /** Empfänger; Platzhalter z. B. {Zahler} = bezahlender Baubeteiligter, {FirmaMail} = Auftragnehmer */
  an: string;
  cc: string;
  betreff: string;
  text: string;
}

export interface AvaEinstellungen {
  ablage: {
    /** Ordner der Gewerke im Projekt, z. B. „Gewerke“ (darunter je Gewerk ein Ordner „G08 Fenster“) */
    gewerke: string;
    /** Unterordner der LV-Dateien im Gewerkeordner; leer = direkt darin */
    lv: string;
    /** vergebene Aufträge und Rechnungen */
    auftrag: string;
    /** Mailverkehr des Gewerks */
    korrespondenz: string;
    /** Namen von Archivordnern (im Gewerk und im Auftragsordner) – ihr Inhalt zählt als alt */
    archive: string[];
    /** Name der Kostenkontrolle (Teil des Dateinamens), gesucht im ganzen Projekt */
    kostenkontrolle: string;
    /** Ordner für Bautagebuch, Protokolle, Mängellisten (PDF) */
    bauleitung: string;
    /** weitere Ordner mit Mails des Projekts (für den Mailverlauf), z. B. „Korrespondenz“ */
    mailOrdner: string[];
  };
  rechnungen: {
    /** Muster der Dateinamen: das erste für neue Dateien, alle zum Erkennen */
    muster: string[];
    arten: Rechnungsart[];
    /** Nummer der Rechnungsliste auf dem Deckblatt zeigen */
    nrAufDeckblatt: boolean;
    /** Deckblatt beim Übernehmen digital vor den Scan setzen (sonst wird es mit eingescannt) */
    deckblattVoranstellen: boolean;
  };
  pruefung: PruefVorgaben;
  scan: {
    /** Ordner, in dem der Scanner ablegt (vollständiger Pfad) */
    ordner: string;
    endungen: string[];
  };
  deckblatt: {
    /** früher eigene Angaben zu Briefbogen, Büro und Fußzeile – jetzt auf „Allgemein“, wirksam über `bueroAngaben` (buero.ts) */
    briefbogen: string;
    buero: string;
    fusszeile: string;
    /** „i.A. …“, wenn im Projekt kein Bearbeiter steht (`bearbeiterVon`) */
    bearbeiter: string;
    schlusstext: string;
  };
  mail: { vorlagen: MailVorlage[] };
  lvDruck: {
    /** früher eigenes Logo – jetzt auf „Allgemein“, wirksam über `bueroAngaben` (buero.ts) */
    logo: string;
    /** Logo auch klein in der Kopfzeile jeder Seite */
    logoInKopf: boolean;
    /** Fußzeile links; leer = Name des Büros */
    fusszeile: string;
    /** Beschriftungen der Felder für den Bieter auf dem Deckblatt; leere Zeile = weitere Zeile ohne Beschriftung */
    bieterfelder: string[];
    /** Erklärung des Bieters über der Unterschrift */
    erklaerung: string;
    /** Stil, mit dem der Dialog „LV als PDF“ öffnet */
    stil: LvDruckStil;
  };
  lv: {
    /** Format neuer LV-Dateien */
    neuesFormat: 'aslv' | 'oalv';
    /** Name neuer LV-Dateien, z. B. {PROJEKT_KUERZEL} {DATUM} LV {Gewerk} – Variablen siehe platzhalter.ts */
    dateiname: string;
  };
}

export const VORGABE_MAIL: MailVorlage[] = [
  {
    id: 'rechnung',
    name: 'Geprüfte Rechnung an den Zahler',
    an: '{Zahler}',
    cc: '',
    betreff: '{PROJEKT_KUERZEL} {PROJEKT_VORHABEN} – geprüfte Rechnung {Firma} {Rechnung}',
    text: 'Guten Tag,\n\nanbei erhalten Sie die geprüfte Rechnung {Rechnung} der Firma {Firma} ({Gewerk}) mit der Bitte um Überweisung von {Betrag}.\n\nMit freundlichen Grüßen\n{BEARBEITER}',
  },
  {
    id: 'auftrag',
    name: 'Auftrag an die Firma',
    an: '{FirmaMail}',
    cc: '',
    betreff: '{PROJEKT_KUERZEL} {PROJEKT_VORHABEN} – Auftrag {Gewerk}',
    text: 'Guten Tag,\n\nanbei erhalten Sie den Auftrag für die {Gewerk}.\n\nMit freundlichen Grüßen\n{BEARBEITER}',
  },
  {
    id: 'protokoll',
    name: 'Protokoll an die Teilnehmer',
    an: '{Teilnehmer}',
    cc: '',
    betreff: '{PROJEKT_KUERZEL} {PROJEKT_VORHABEN} – Protokoll Nr. {Nr} vom {Protokolldatum}',
    text: 'Guten Tag,\n\nanbei das Protokoll der Baubesprechung vom {Protokolldatum}. Einwände bitte innerhalb einer Woche.\n\nMit freundlichen Grüßen\n{BEARBEITER}',
  },
];

export const VORGABE_BIETERFELDER = ['Firma', 'Anschrift', '', 'Ansprechpartner', 'Telefon', 'E-Mail'];

export const VORGABE_ERKLAERUNG =
  'Ich/Wir bieten die Ausführung der beschriebenen Leistungen zu den eingesetzten Preisen an. An das Angebot halte(n) ich/wir mich/uns bis zum Ablauf der Bindefrist gebunden.';

export const VORGABE: AvaEinstellungen = {
  ablage: {
    gewerke: 'Gewerke',
    lv: '',
    auftrag: 'Auftrag',
    korrespondenz: 'Korrespondenz',
    archive: ['Archiv', '_archiv'],
    kostenkontrolle: 'Kostenkontrolle',
    bauleitung: 'Bauleitung',
    mailOrdner: ['Korrespondenz'],
  },
  rechnungen: { muster: [...VORGABE_MUSTER], arten: VORGABE_ARTEN, nrAufDeckblatt: false, deckblattVoranstellen: false },
  pruefung: VORGABE_PRUEFUNG,
  scan: { ordner: '', endungen: ['pdf', 'jpg', 'jpeg', 'png', 'tif', 'tiff'] },
  deckblatt: { briefbogen: '', buero: '', bearbeiter: '', fusszeile: '', schlusstext: VORGABE_SCHLUSSTEXT },
  mail: { vorlagen: VORGABE_MAIL },
  lvDruck: { logo: '', logoInKopf: true, fusszeile: '', bieterfelder: VORGABE_BIETERFELDER, erklaerung: VORGABE_ERKLAERUNG, stil: 'klassisch' },
  lv: { neuesFormat: 'aslv', dateiname: '{PROJEKT_KUERZEL} {DATUM} LV {Gewerk}' },
};

const istObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const istText = (x: unknown): x is string => typeof x === 'string';

/**
 * Werte eines Bereichs, deren Typ nicht zur Vorgabe passt (von Hand geändert, neuere Version), durch die Vorgabe
 * ersetzen – sonst scheitert erst das Einlesen des Projekts daran. Listen von Texten behalten nur die Texte.
 */
function typenPruefen<T extends object>(werte: T, vorgabe: T): T {
  const aus = { ...werte } as Record<string, unknown>;
  for (const [k, v] of Object.entries(vorgabe)) {
    const w = aus[k];
    if (Array.isArray(v)) {
      if (!Array.isArray(w)) aus[k] = v;
      else if (v.every(istText) && !w.every(istText)) aus[k] = w.filter(istText);
    } else if (typeof w !== typeof v || (typeof w === 'number' && !Number.isFinite(w))) aus[k] = v;
  }
  return aus as T;
}

/**
 * Gespeichertes über die Vorgabe legen (fehlende Angaben aus der Vorgabe, Ungültiges fällt weg). Bereiche und Angaben,
 * die diese Version nicht kennt, bleiben stehen.
 */
export function einstellungenAus(roh: unknown): AvaEinstellungen {
  const r = istObj(roh) ? roh : {};
  const teil = <T extends object>(name: string, vorgabe: T): T => (istObj(r[name]) ? typenPruefen({ ...vorgabe, ...(r[name] as Partial<T>) }, vorgabe) : { ...vorgabe });
  const e: AvaEinstellungen = {
    ...r,
    ablage: teil('ablage', VORGABE.ablage),
    rechnungen: teil('rechnungen', VORGABE.rechnungen),
    pruefung: teil('pruefung', VORGABE.pruefung),
    scan: teil('scan', VORGABE.scan),
    deckblatt: teil('deckblatt', VORGABE.deckblatt),
    mail: teil('mail', VORGABE.mail),
    lvDruck: teil('lvDruck', VORGABE.lvDruck),
    lv: teil('lv', VORGABE.lv),
  };
  if (e.lvDruck.stil !== 'klassisch' && e.lvDruck.stil !== 'modern') e.lvDruck.stil = VORGABE.lvDruck.stil;
  if (e.lv.neuesFormat !== 'aslv' && e.lv.neuesFormat !== 'oalv') e.lv.neuesFormat = VORGABE.lv.neuesFormat;
  if (e.pruefung.sicherheitMaengelProzent !== undefined && !Number.isFinite(e.pruefung.sicherheitMaengelProzent)) delete e.pruefung.sicherheitMaengelProzent;
  if (!e.rechnungen.muster.length) e.rechnungen.muster = VORGABE.rechnungen.muster;
  e.rechnungen.arten = e.rechnungen.arten.filter((a) => istObj(a) && istText(a.kuerzel) && a.kuerzel.trim()).map((a) => (istText(a.name) ? a : { ...a, name: a.kuerzel }));
  if (!e.rechnungen.arten.length) e.rechnungen.arten = VORGABE.rechnungen.arten;
  e.mail.vorlagen = e.mail.vorlagen.filter(istObj).map((v, i) => {
    const text = (k: keyof MailVorlage, sonst = '') => (istText(v[k]) ? v[k] : sonst);
    return { ...v, id: text('id', `vorlage${i + 1}`), name: text('name'), an: text('an'), cc: text('cc'), betreff: text('betreff'), text: text('text') };
  });
  return e;
}

const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Inhalt der Datei beim Speichern: Was seit dem Lesen nicht geändert wurde, steht so in der Datei wie vorher – auch
 * Bereiche und Werte, die diese Version nicht kennt oder nicht lesen kann (sie rechnet dafür mit der Vorgabe).
 */
export function fuerDatei(neu: AvaEinstellungen, roh: unknown): Record<string, unknown> {
  const r = istObj(roh) ? roh : {};
  const vorher = einstellungenAus(roh) as unknown as Record<string, unknown>;
  const aus: Record<string, unknown> = { ...r };
  for (const [bereich, wert] of Object.entries(neu)) {
    const altRoh = r[bereich];
    const alt = vorher[bereich];
    if (altRoh !== undefined && gleich(wert, alt)) continue;
    if (!istObj(wert) || !istObj(altRoh) || !istObj(alt)) {
      aus[bereich] = wert;
      continue;
    }
    const teil: Record<string, unknown> = { ...altRoh };
    for (const k of new Set([...Object.keys(alt), ...Object.keys(wert)])) {
      if (k in altRoh && gleich(wert[k], alt[k])) continue;
      if (wert[k] === undefined) delete teil[k];
      else teil[k] = wert[k];
    }
    aus[bereich] = teil;
  }
  return aus;
}

/**
 * Entwurf der Einstellungsseite auf den inzwischen gültigen Stand anwenden: Je Angabe gilt, was der Entwurf gegenüber
 * `basis` (Stand, auf dem er begonnen wurde) geändert hat, sonst `frisch`. Haben beide Seiten dieselbe Angabe verschieden
 * geändert, bleibt `frisch` stehen und `konflikt` ist gesetzt.
 */
export function entwurfAnwenden(basis: AvaEinstellungen, entwurf: AvaEinstellungen, frisch: AvaEinstellungen): { ergebnis: AvaEinstellungen; konflikt: boolean } {
  let konflikt = false;
  const waehle = (b: unknown, e: unknown, f: unknown) => {
    if (gleich(b, e) || gleich(e, f)) return f;
    if (gleich(b, f)) return e;
    konflikt = true;
    return f;
  };
  const aus: Record<string, unknown> = { ...frisch };
  const [b, f] = [basis, frisch] as unknown as Record<string, unknown>[];
  for (const [bereich, wert] of Object.entries(entwurf)) {
    const [bb, ff] = [b[bereich], f[bereich]];
    if (!istObj(wert) || !istObj(bb) || !istObj(ff)) {
      aus[bereich] = waehle(bb, wert, ff);
      continue;
    }
    const teil: Record<string, unknown> = { ...ff };
    for (const k of new Set([...Object.keys(bb), ...Object.keys(wert)])) {
      const neu = waehle(bb[k], wert[k], ff[k]);
      if (neu === undefined) delete teil[k];
      else teil[k] = neu;
    }
    aus[bereich] = teil;
  }
  return { ergebnis: aus as unknown as AvaEinstellungen, konflikt };
}

/** Stand der Datei beim letzten Lesen (`undefined` = noch nicht gelesen) – zum Vergleich vor dem Speichern */
let stand: string | null | undefined;
/** Inhalt der Datei beim letzten Lesen bzw. Speichern */
let gelesen: unknown;

export async function einstellungenLaden(): Promise<AvaEinstellungen> {
  const roh = await konfigLesen('ava');
  stand = konfigStand(roh);
  gelesen = roh;
  return einstellungenAus(roh);
}

/** Die Einstellungen wurden seit dem Lesen auf einem anderen Rechner geändert – nichts gespeichert */
export class EinstellungenKonflikt extends Error {
  constructor(text = 'Die Einstellungen wurden inzwischen auf einem anderen Rechner geändert. Sie sind neu geladen – bitte die Änderung noch einmal vornehmen.') {
    super(text);
    this.name = 'EinstellungenKonflikt';
  }
}

/** Speichern nur, wenn die Datei seit dem Lesen unverändert ist (mehrere Rechner einer Netzwerkinstallation) */
export async function einstellungenSpeichern(e: AvaEinstellungen): Promise<void> {
  if (stand === undefined) {
    gelesen = await konfigLesen('ava');
    stand = konfigStand(gelesen);
  }
  const datei = fuerDatei(e, gelesen);
  const r = await konfigSchreibenWennUnveraendert('ava', datei, stand);
  if (!r.ok) {
    stand = konfigStand(r.aktuell);
    gelesen = r.aktuell;
    throw new EinstellungenKonflikt();
  }
  stand = r.stand;
  gelesen = datei;
}

/** Liegt ein Pfad (relativ, „/“) in einem Archivordner? */
export function imArchiv(pfad: string, archive: string[]): boolean {
  const teile = pfad.split('/').slice(0, -1).map((t) => t.toLowerCase());
  return teile.some((t) => archive.some((a) => a.toLowerCase() === t));
}
