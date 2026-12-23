/**
 * Frühere Einstellungen dieses Rechners (Browser-Speicher, bis 0.67) in den gemeinsamen Einstellungsspeicher übernehmen –
 * mit der Übernahme des Kerns (`lokaleUebernahme.ts`): Der alte Eintrag bleibt stehen, jeder Wert ist nur einmal dran.
 *
 * Gliederungen, Merkmale, Dokumente und Vorlagen bestimmen, was in einem Bauantrag als erforderlich gilt. Haben zwei
 * Rechner denselben Eintrag verschieden eingestellt, wird deshalb nie zusammengeführt, sondern je Eintrag gefragt
 * (Datei › Einstellungen › Allgemein); bis dahin gilt der gemeinsame. Je Sammlung:
 *
 *   1. `permio:<feld>`             ergänzt Einträge, die es gemeinsam noch nicht gibt
 *   2. `permio:<feld>:<eintrag>`   gibt es ihn dort mit anderem Inhalt: Rückfrage
 *
 * Was der Vorgabe der App gleicht, hat auf diesem Rechner niemand eingestellt – das wird weder ergänzt noch gefragt.
 * Reihenfolge und Löschungen dieses Rechners werden nicht übertragen: Es gilt die gemeinsame Liste.
 */

import { bedingungAus, bedingungText, merkmaleAus, VORGABE_MERKMALE } from '@core/bedingung';
import { lokaleUebernahmeAnmelden, lokaleUebernahmeErledigt } from '@core/einstellungen/lokaleUebernahme';
import { konfigLesen } from '@core/platform/konfig';
import { VORGABE_OAP_PFAD } from '@core/projektdatei';
import { VORGABE_AUSWAHL } from './ablage';
import { ADRESS_TEXTFELDER, adressSchluessel, eigeneAdressenAus } from './adressbuch';
import type { EigeneAdresse } from './adressbuch';
import { einstellungenAus, katalogAus, VORGABE_EXPORT, VORGABE_KATALOG, VORGABE_VORLAGEN, vorlagenAus } from './antrag';
import { lesen } from './speicher';
import { abweichungenAus, gleich } from './vorgabe';

type Objekt = Record<string, unknown>;
const istObjekt = (v: unknown): v is Objekt => !!v && typeof v === 'object' && !Array.isArray(v);
const objekt = (v: unknown): Objekt => (istObjekt(v) ? v : {});
const texte = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);
const textFelder = (v: unknown): Record<string, string> => Object.fromEntries(Object.entries(objekt(v)).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]));

const BEREICH = 'formulare';
/** Kennungen aller Übernahmen dieser App beginnen so */
export const UEBERNAHME_PERMIO = 'permio:';
const EINSTELLUNGEN = 'formulare:einstellungen';
const alteEinstellungen = () => objekt(lesen<unknown>(EINSTELLUNGEN, null));

/* ---------- alte Werte ---------- */

/** früher in der App gemerkte Adressen (bis 0.3) als eigene Adressen des Adressbuchs; feste Schlüssel, damit ein zweiter Lauf nichts verdoppelt */
export function gemerkteAdressen(roh: unknown): EigeneAdresse[] {
  if (!Array.isArray(roh)) return [];
  const erlaubt = new Set(ADRESS_TEXTFELDER.map(([id]) => id));
  const out = new Map<string, EigeneAdresse>();
  for (const x of roh) {
    if (!istObjekt(x) || typeof x.name !== 'string' || !istObjekt(x.werte)) continue;
    const t = Object.fromEntries(Object.entries(x.werte).filter((e): e is [string, string] => erlaubt.has(e[0]) && typeof e[1] === 'string' && !!e[1].trim()));
    if (!t['40']) t['40'] = x.name.trim();
    if (!t['40']) continue;
    const schluessel = `e:alt:${adressSchluessel(t)}`;
    out.set(schluessel, { schluessel, texte: t, geaendert: 0 });
  }
  return [...out.values()];
}

/** gleiche Adresse: Name, Vorname und Ort (Straße nur, wenn beide sie nennen) */
function gleicheAdresse(a: EigeneAdresse, b: EigeneAdresse): boolean {
  const teile = (x: EigeneAdresse) => adressSchluessel(x.texte).split('|');
  const [x, y] = [teile(a), teile(b)];
  return x[0] === y[0] && x[1] === y[1] && x[3] === y[3] && (!x[2] || !y[2] || x[2] === y[2]);
}

/** Einträge gemerkter Adressen, die im Adressbuch fehlen, hinten anfügen */
export const adressenErgaenzt = (da: EigeneAdresse[], neu: EigeneAdresse[]): EigeneAdresse[] => [
  ...da,
  ...neu.filter((n) => !da.some((d) => d.schluessel === n.schluessel || gleicheAdresse(d, n))),
];

const nurAnders = <T>(wert: T, vorgabe: unknown): T | undefined => (gleich(wert, vorgabe) ? undefined : wert);

/** alter Wert je Feld von `formulare.json` (bzw. `oapPfad` von `allgemein.json`), geprüft; `undefined` = nichts Eigenes */
const ALT: Record<string, () => unknown> = {
  profile: () => abweichungenAus(lesen<unknown>('formulare:profile', null)),
  merkmale: () => {
    const roh = lesen<unknown>('formulare:merkmale', null);
    return Array.isArray(roh) ? nurAnders(merkmaleAus(roh), VORGABE_MERKMALE) : undefined;
  },
  katalog: () => {
    const roh = lesen<unknown>('formulare:katalog', null);
    return Array.isArray(roh) ? nurAnders(katalogAus(roh), VORGABE_KATALOG) : undefined;
  },
  antragsvorlagen: () => {
    const roh = lesen<unknown>('formulare:vorlagen', null);
    return Array.isArray(roh) ? nurAnders(vorlagenAus(roh, []), VORGABE_VORLAGEN) : undefined;
  },
  rollenVorgaben: () => textFelder(alteEinstellungen().rollenVorgaben),
  oapWahl: () => textFelder(alteEinstellungen().oapWahl),
  projektordner: () => texte(alteEinstellungen().projektordner),
  vorgabeAuswahl: () => {
    const roh = alteEinstellungen().vorgabeAuswahl;
    return Array.isArray(roh) ? nurAnders(texte(roh), VORGABE_AUSWAHL) : undefined;
  },
  'antrag.arten': () => nurAnders(einstellungenAus(lesen<unknown>('formulare:export', null)).arten, VORGABE_EXPORT.arten),
  'antrag.ziel': () => nurAnders(einstellungenAus(lesen<unknown>('formulare:export', null)).ziel, VORGABE_EXPORT.ziel),
  adressen: () => gemerkteAdressen(lesen<unknown>('formulare:stammdaten', null)),
  oapPfad: () => {
    const o = alteEinstellungen();
    const pfad = [o.oapVorlage, o.oapNeu].find((x): x is string => typeof x === 'string' && !!x.trim())?.trim();
    return pfad === VORGABE_OAP_PFAD ? undefined : pfad;
  },
};

/** nichts Eigenes – leere Sammlungen zählen wie keine */
const ohneInhalt = (v: unknown) => v == null || (Array.isArray(v) && !v.length) || (istObjekt(v) && !Object.keys(v).length);

const kennung = (feld: string, eintrag?: string) => `${UEBERNAHME_PERMIO}${feld}${eintrag === undefined ? '' : `:${eintrag}`}`;

/**
 * Früherer Wert dieses Rechners für ein Feld, solange er noch nicht übernommen ist (etwa im Notbetrieb oder bevor der
 * gemeinsame Speicher gelesen ist) – danach `undefined`: Dann gilt nur noch das Gemeinsame.
 */
export function alterWert(feld: string): unknown {
  if (!(feld in ALT) || lokaleUebernahmeErledigt(kennung(feld))) return undefined;
  const v = ALT[feld]();
  return ohneInhalt(v) ? undefined : v;
}

/* ---------- Beschreibung für die Rückfrage ---------- */

const FELDNAMEN: Record<string, string> = {
  abschnitte: 'Abschnitt',
  zaehlt: 'zählt',
  feldTitel: 'Titel',
  bedingungen: 'Bedingung',
  bedingung: 'Bedingung',
  gruppen: 'Gruppe',
  ohneGruppen: 'aufgelöste Gruppen',
  sichtbar: 'sichtbar',
  titel: 'Titel',
  werte: 'Werte',
  vorgabe: 'Vorgabewert',
  dokumente: 'Dokumente',
  muster: 'Muster',
  quelle: 'Quelle',
  formular: 'Formular',
  art: 'Art',
  name: 'Name',
};

/** Blätter eines Eintrags in Worten: Pfad → Text (Bedingungen als Satz) */
function blaetter(v: unknown, pfad: string[] = []): Map<string, string> {
  const name = pfad.map((p) => FELDNAMEN[p] ?? p).join(' ');
  if (v === undefined) return new Map();
  if (v === null) return new Map([[name, 'ausdrücklich keine']]);
  if (typeof v === 'boolean') return new Map([[name, v ? 'ja' : 'nein']]);
  if (typeof v !== 'object') return new Map([[name, String(v) || 'leer']]);
  const b = bedingungAus(v);
  if (b) return new Map([[name, bedingungText(b)]]);
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x !== 'object')) return new Map([[name, v.join(', ') || 'keine']]);
    return new Map(v.flatMap((x, i) => [...blaetter(x, [...pfad, String(objekt(x).titel || objekt(x).id || i + 1)])]));
  }
  return new Map(Object.entries(v).flatMap(([k, x]) => [...blaetter(x, [...pfad, k])]));
}

/** nur, was sich gegenüber `gegen` unterscheidet – daran entscheidet der Nutzer */
export function unterschiedText(wert: unknown, gegen: unknown): string {
  if (typeof wert === 'string') return wert.split('|').filter(Boolean).join(', ');
  const [a, b] = [blaetter(wert), blaetter(gegen)];
  const teile = [...a].filter(([k, t]) => b.get(k) !== t).map(([k, t]) => (k ? `${k}: ${t}` : t));
  const fehlt = [...b.keys()].filter((k) => !a.has(k)).map((k) => `ohne ${k}`);
  const alle = [...teile, ...fehlt];
  return `${alle.slice(0, 6).join('; ')}${alle.length > 6 ? `; … und ${alle.length - 6} weitere` : ''}` || 'gleich';
}

/* ---------- Anmeldung ---------- */

interface Sammlung {
  feld: string;
  /** Mehrzahl, für die Übernahme der ganzen Sammlung */
  titel: string;
  /** Bezeichnung eines Eintrags in der Rückfrage */
  eintrag: (schluessel: string, wert: unknown) => string;
}

const ROLLEN: Record<string, string> = { 201: 'Bauherr', 202: 'Entwurfsverfasser', 204: 'Bauleiter', 206: 'Bauvorlageberechtigter Entwurfsverfasser', 231: 'Bauaufsichtsbehörde', 232: 'Gemeinde' };

/** Sammlungen mit Schlüssel → Eintrag */
const NACH_SCHLUESSEL: (Sammlung & { geprueft: (alle: Objekt) => Objekt })[] = [
  { feld: 'profile', titel: 'Gliederung der Formulare', eintrag: (k) => `PERMIO: Gliederung des Formulars ${k.replace('|', ', Stand ')}`, geprueft: (v) => abweichungenAus(v) },
  { feld: 'rollenVorgaben', titel: 'Vorgaben je Rolle', eintrag: (k) => `PERMIO: Vorgabe für ${ROLLEN[k] ?? `Rolle ${k}`}`, geprueft: textFelder },
  { feld: 'oapWahl', titel: 'gewählte Projektdateien', eintrag: (k) => `PERMIO: Projektdatei von ${k.split('|').pop()}`, geprueft: textFelder },
];

/** Listen, deren Einträge einen Schlüssel haben */
const LISTEN: (Sammlung & { schluessel: (e: Objekt) => string; geprueft: (roh: unknown[]) => unknown[]; vorgabe: readonly unknown[] })[] = [
  {
    feld: 'merkmale',
    titel: 'Antragsmerkmale',
    eintrag: (_, w) => `PERMIO: Antragsmerkmal „${String(objekt(w).name)}“`,
    schluessel: (e) => String(e.name).trim().toLowerCase(),
    geprueft: merkmaleAus,
    vorgabe: VORGABE_MERKMALE,
  },
  { feld: 'katalog', titel: 'Antragsdokumente', eintrag: (_, w) => `PERMIO: Antragsdokument „${String(objekt(w).titel)}“`, schluessel: (e) => String(e.id), geprueft: katalogAus, vorgabe: VORGABE_KATALOG },
  {
    feld: 'antragsvorlagen',
    titel: 'Antragsvorlagen',
    eintrag: (_, w) => `PERMIO: Antragsvorlage „${String(objekt(w).name)}“`,
    schluessel: (e) => String(e.id),
    geprueft: (roh) => vorlagenAus(roh, []),
    vorgabe: VORGABE_VORLAGEN,
  },
];

const finde = (liste: readonly unknown[], schluessel: (e: Objekt) => string, k: string) => liste.find((e) => istObjekt(e) && schluessel(e) === k);

/** früherer Wert einer Liste – nicht, wenn sie gemeinsam bewusst geleert ist (der Kern hielte sie für „noch nichts eingestellt“) */
const wennNichtGeleert = (feld: string, ort: readonly string[]) => async () => {
  const gemeinsam = ort.reduce<unknown>((o, k) => objekt(o)[k], await konfigLesen(BEREICH));
  return Array.isArray(gemeinsam) && !gemeinsam.length ? undefined : ALT[feld]();
};

/** alle Übernahmen anmelden – beliebig oft; Einträge kommen aus dem jeweils aktuellen alten Stand */
export function bueroUebernahmenAnmelden(): void {
  for (const s of NACH_SCHLUESSEL) {
    const alt = () => objekt(ALT[s.feld]());
    lokaleUebernahmeAnmelden<Objekt>({
      id: kennung(s.feld),
      titel: `PERMIO: ${s.titel}`,
      bereich: BEREICH,
      feld: [s.feld],
      alt: () => (ohneInhalt(alt()) ? undefined : alt()),
      ergaenzen: (a, gemeinsam) => (istObjekt(gemeinsam) ? { ...gemeinsam, ...Object.fromEntries(Object.entries(a).filter(([k]) => !(k in gemeinsam))) } : null),
    });
    for (const k of Object.keys(alt())) {
      if (lokaleUebernahmeErledigt(kennung(s.feld, k))) continue;
      let gegen: unknown;
      lokaleUebernahmeAnmelden<unknown>({
        id: kennung(s.feld, k),
        titel: s.eintrag(k, alt()[k]),
        bereich: BEREICH,
        feld: [s.feld, k],
        // gibt es den Eintrag gemeinsam nicht (mehr) – etwa auf die Vorgabe zurückgesetzt –, ist nichts zu entscheiden:
        // Fehlendes ergänzt nur die Übernahme der ganzen Sammlung, und die nur einmal
        alt: async () => (k in objekt(objekt(await konfigLesen(BEREICH))[s.feld]) ? alt()[k] : undefined),
        gleich: (a, gemeinsam) => gleich(a, (gegen = s.geprueft({ [k]: gemeinsam })[k])),
        beschreiben: (w) => {
          const hier = alt()[k];
          return gleich(w, hier) ? unterschiedText(hier, gegen) : unterschiedText(gegen, hier);
        },
      });
    }
  }

  for (const s of LISTEN) {
    const alt = () => ALT[s.feld]() as Objekt[] | undefined;
    /** auf diesem Rechner eingestellt (nicht die Vorgabe der App) */
    const eigene = () => (alt() ?? []).filter((e) => !gleich(e, finde(s.vorgabe, s.schluessel, s.schluessel(e))));
    lokaleUebernahmeAnmelden<Objekt[]>({
      id: kennung(s.feld),
      titel: `PERMIO: ${s.titel}`,
      bereich: BEREICH,
      feld: [s.feld],
      alt: async () => (await wennNichtGeleert(s.feld, [s.feld])()) as Objekt[] | undefined,
      ergaenzen: (_, gemeinsam) => (Array.isArray(gemeinsam) ? [...gemeinsam, ...eigene().filter((e) => !finde(gemeinsam, s.schluessel, s.schluessel(e)))] : null),
    });
    for (const e of eigene()) {
      const k = s.schluessel(e);
      if (lokaleUebernahmeErledigt(kennung(s.feld, k))) continue;
      const hier = () => finde(alt() ?? [], s.schluessel, k);
      const dort = (liste: unknown) => {
        const roh = Array.isArray(liste) ? finde(liste, s.schluessel, k) : undefined;
        return roh && finde(s.geprueft([roh]), s.schluessel, k);
      };
      let gegen: unknown;
      lokaleUebernahmeAnmelden<unknown[]>({
        id: kennung(s.feld, k),
        titel: s.eintrag(k, e),
        bereich: BEREICH,
        feld: [s.feld],
        // die gemeinsame Liste, nur dieser Eintrag ersetzt; fehlt er dort, ist nichts zu entscheiden
        alt: async () => {
          const liste = objekt(await konfigLesen(BEREICH))[s.feld];
          const wert = hier();
          if (!wert || !Array.isArray(liste) || !finde(liste, s.schluessel, k)) return undefined;
          return liste.map((x) => (istObjekt(x) && s.schluessel(x) === k ? wert : x));
        },
        gleich: (_, gemeinsam) => {
          gegen = dort(gemeinsam);
          return !gegen || gleich(gegen, hier());
        },
        beschreiben: (liste) => (gleich(dort(liste), hier()) ? unterschiedText(hier(), gegen) : unterschiedText(gegen, hier())),
      });
    }
  }

  // Ordner mit Formularprojekten: Vereinigung – so verschwindet auf keinem Rechner ein Projekt
  lokaleUebernahmeAnmelden<string[]>({
    id: kennung('projektordner'),
    titel: 'PERMIO: Ordner mit Formularprojekten',
    bereich: BEREICH,
    feld: ['projektordner'],
    alt: () => ALT.projektordner() as string[],
    ergaenzen: (alt, gemeinsam) => {
      const da = texte(gemeinsam);
      return [...da, ...alt.filter((p) => !da.some((d) => d.toLowerCase() === p.toLowerCase()))];
    },
  });
  lokaleUebernahmeAnmelden({ id: kennung('vorgabeAuswahl'), titel: 'PERMIO: angezeigte Pfade im Projektordner', bereich: BEREICH, feld: ['vorgabeAuswahl'], alt: wennNichtGeleert('vorgabeAuswahl', ['vorgabeAuswahl']), beschreiben: (w) => texte(w).join(', ') });
  lokaleUebernahmeAnmelden({ id: kennung('antrag.arten'), titel: 'PERMIO: Antragsarten', bereich: BEREICH, feld: ['antrag', 'arten'], alt: wennNichtGeleert('antrag.arten', ['antrag', 'arten']), beschreiben: (w) => texte(w).join(', ') });
  lokaleUebernahmeAnmelden({
    id: kennung('antrag.ziel'),
    titel: 'PERMIO: Ziel des Exports',
    bereich: BEREICH,
    feld: ['antrag', 'ziel'],
    alt: ALT['antrag.ziel'],
    beschreiben: (w) => (w === 'pfad' ? 'fester Ordner' : 'Ordner der aktiven Antragsfassung'),
  });
  lokaleUebernahmeAnmelden<EigeneAdresse[]>({
    id: kennung('adressen'),
    titel: 'PERMIO: früher gemerkte Adressen',
    bereich: BEREICH,
    feld: ['adressen'],
    alt: () => ALT.adressen() as EigeneAdresse[],
    // unlesbare Einträge des Adressbuchs bleiben unangetastet stehen
    ergaenzen: (alt, gemeinsam) => {
      const da = eigeneAdressenAus(gemeinsam);
      return Array.isArray(gemeinsam) ? [...gemeinsam, ...adressenErgaenzt(da, alt).slice(da.length)] : null;
    },
  });
  // Ort neuer Projektdateien: wie bisher nur, wenn gemeinsam noch keiner steht
  lokaleUebernahmeAnmelden({ id: kennung('oapPfad'), titel: 'PERMIO: Ort neuer Projektdateien', bereich: 'allgemein', feld: ['oapPfad'], alt: ALT.oapPfad, gleich: () => true });
}
