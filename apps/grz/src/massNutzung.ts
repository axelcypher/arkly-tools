import { modellRoofParams } from '@core/calc';
import { gelaendeAmUmfang, gelaendeHoeheFn } from '@core/gelaende';
import type { MultiPolygon } from '@core/polygon';
import { areaMP, diffMP, erweitern, inMP, intersectMP, ringsOf, unionAll, unionMP } from '@core/polygon';
import { gaubenHoeheAt } from '@core/gaube';
import type { Point } from '@core/geometry';
import { bounds, pointInPolygon } from '@core/geometry';
import { fmt2, fmtPercent, zahlText } from '@core/format';
import type { BauNVOFassung, BauOFassung, Einstufung, Gebietsart, LageplanNutzung, MassNutzung, OutlineShape, Project, RoomShape, Storey, Versiegelung } from '@core/model';
import { storeyElevations } from '@core/model';
import { roofFrame, roofHeightFn } from '@core/roof';
import { meshRoofHeightAt } from '@core/roofMesh';
import type { Decke, Raumhoehe } from './decke';
import { deckenLesarten, deckenText, deckeVonHand, deckungVon, GANZ_UEBERDECKT, GESCHOSSHOCH, lichteHoehenEingetragen, ueberdeckung, uebereinander, UEBERWIEGEND } from './decke';
import type { Koerper } from './baumasse';
import { baumassen } from './baumasse';

/**
 * Maß der baulichen Nutzung: GRZ, GFZ und Vollgeschosse nach dem Recht, das für den Bebauungsplan gilt
 * (siehe docs/grz-gfz.md). Grundlage: Gebäude und Geschosse aus dem gemeinsamen Projektformat,
 * der Lageplan aus project.lageplan.
 *
 *  - BauNVO: 1962 (bis 31.12.1968), 1968/1977 (bis 26.01.1990), 1990 ff. – Bundesrecht
 *  - Vollgeschoss: statische Verweisung auf die Bauordnung NRW zum Zeitpunkt des Plans
 *    (BauO NW 1962/1970 bis 1984, BauO NW 1984/1995/BauO NRW 2000 bis 2018, BauO NRW 2018)
 *  - Grundfläche als Überdeckung (Polygon-Vereinigung), nicht als Summe
 */

export const BAUNVO_FASSUNGEN: { id: BauNVOFassung; label: string; zeitraum: string }[] = [
  { id: '1962', label: 'BauNVO 1962', zeitraum: '01.08.1962 – 31.12.1968' },
  { id: '1968', label: 'BauNVO 1968/1977', zeitraum: '01.01.1969 – 26.01.1990' },
  { id: '1990', label: 'BauNVO 1990 ff.', zeitraum: 'ab 27.01.1990' },
];

export const BAUO_FASSUNGEN: { id: BauOFassung; label: string; zeitraum: string }[] = [
  { id: 'nw1962', label: 'BauO NW 1962/1970', zeitraum: '01.10.1962 – 31.12.1984' },
  { id: 'nw1985', label: 'BauO NW 1984/1995, BauO NRW 2000', zeitraum: '01.01.1985 – 31.12.2018' },
  { id: 'nrw2019', label: 'BauO NRW 2018', zeitraum: 'ab 01.01.2019' },
];

export const baunvoLabel = (f: BauNVOFassung) => BAUNVO_FASSUNGEN.find((x) => x.id === f)?.label ?? f;
export const bauoLabel = (f: BauOFassung) => BAUO_FASSUNGEN.find((x) => x.id === f)?.label ?? f;

export interface Recht {
  baunvo: BauNVOFassung;
  bauo: BauOFassung;
  /** aus Plan- bzw. Auslegungsdatum abgeleitet (sonst übersteuert oder aktuelles Recht) */
  ausDatum: boolean;
  /** Datum für den Vollgeschossbegriff: Inkrafttreten, ersatzweise Auslegung (geprüftes Format) */
  bauoDatum?: string;
  hinweise: string[];
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const datum = (v: string | undefined) => (v && DATUM.test(v) ? v : undefined);

/** Inkrafttreten der BauNVO-Fassungen, bei denen sich die Rechnung ändert */
const BAUNVO_WECHSEL = ['1962-08-01', '1969-01-01', '1990-01-27'];

/** liegt das Datum weniger als zwei Jahre nach einem Fassungswechsel der BauNVO? */
const naheAmWechsel = (d: string) => BAUNVO_WECHSEL.some((w) => d >= w && d < `${Number(w.slice(0, 4)) + 2}${w.slice(4)}`);

/**
 * Welche Fassungen gelten? Übersteuerbar; ohne Datum aktuelles Recht (§ 34/35 BauGB).
 *  - BauNVO: nach der öffentlichen Auslegung des Planentwurfs (§ 25c Abs. 1 BauNVO 1990, § 25a BauNVO 1977,
 *    § 25 BauNVO 1968), ohne Auslegungsdatum nach dem Plandatum
 *  - Bauordnung (Vollgeschossbegriff): nach dem Inkrafttreten des Plans (Plandatum)
 */
export function recht(m: MassNutzung | undefined): Recht {
  const hinweise: string[] = [];
  const d = datum(m?.planDatum);
  const a = datum(m?.auslegungDatum);
  const dNvo = a ?? d;
  let baunvo: BauNVOFassung = '1990';
  let bauo: BauOFassung = 'nrw2019';
  if (dNvo) {
    baunvo = dNvo < '1969-01-01' ? '1962' : dNvo < '1990-01-27' ? '1968' : '1990';
    if (dNvo < '1962-08-01') hinweise.push('Plan vor Inkrafttreten der BauNVO 1962: Maßfestsetzungen nach damaligem Recht prüfen.');
  }
  // Vollgeschossbegriff nach dem Inkrafttreten; fehlt es, ersatzweise nach der Auslegung
  const dBauo = d ?? a;
  if (dBauo) {
    bauo = dBauo < '1985-01-01' ? 'nw1962' : dBauo < '2019-01-01' ? 'nw1985' : 'nrw2019';
    if (dBauo < '1962-10-01') hinweise.push('Plan vor der BauO NW 1962: Vollgeschossbegriff nach damaligem Recht prüfen.');
    if (!d && !m?.bauo) hinweise.push('Inkrafttreten fehlt – Vollgeschossbegriff nach dem Auslegungsdatum angenommen; maßgebend ist das Inkrafttreten.');
    // kurz nach einem Fassungswechsel kann die Auslegung noch unter die alte Fassung fallen
    if (d && !a && !m?.baunvo && naheAmWechsel(d))
      hinweise.push('Für die BauNVO-Fassung zählt die öffentliche Auslegung des Planentwurfs (§ 25c BauNVO 1990 bzw. § 25a/§ 25 der früheren Fassungen); angenommen: Datum des Inkrafttretens.');
  } else
    hinweise.push(
      'Ohne Plandatum gilt das aktuelle Recht (z. B. Vorhaben nach § 34 oder § 35 BauGB). Im Innenbereich gibt es keine festgesetzten Maße; die Kennzahlen dienen nur der Orientierung beim Einfügen (§ 34 Abs. 1 BauGB).',
    );
  if (a && d && a > d) hinweise.push('Die öffentliche Auslegung liegt nach dem Inkrafttreten – Daten prüfen (vertauscht?).');
  if (m?.baunvo) baunvo = m.baunvo;
  if (m?.bauo) bauo = m.bauo;
  return { baunvo, bauo, ausDatum: !!dNvo && !m?.baunvo && !m?.bauo, bauoDatum: dBauo, hinweise };
}

/* ---------- Anrechnung der Lageplan-Flächen auf die Grundfläche ---------- */

/**
 * hauptanlage: wie das Gebäude · grz2: GRZ II (§ 19 Abs. 4 BauNVO 1990) · garage01: bis 0,1 der
 * Grundstücksfläche anrechnungsfrei (§ 19 Abs. 5 Satz 2 BauNVO 1962, § 21a Abs. 3 BauNVO 1968/77) · nein ·
 * pruefen: die Fassung regelt es nicht eindeutig
 */
export type Anrechnung = 'hauptanlage' | 'grz2' | 'garage01' | 'nein' | 'pruefen';

const REGELN: Record<BauNVOFassung, Record<LageplanNutzung, Anrechnung>> = {
  '1962': {
    zufahrt: 'pruefen',
    stellplatz: 'pruefen',
    // § 19 Abs. 5 Satz 2: außerhalb von MK, GE, GI bis 0,1 der Grundstücksfläche nicht angerechnet
    garage: 'garage01',
    terrasse: 'pruefen',
    weg: 'pruefen',
    nebenanlage: 'nein', // § 19 Abs. 4
    unterirdisch: 'pruefen',
    garten: 'nein',
    sonstige: 'pruefen',
  },
  '1968': {
    zufahrt: 'pruefen',
    stellplatz: 'pruefen', // § 21a Abs. 3 nennt nur überdachte Stellplätze
    garage: 'garage01', // § 21a Abs. 3
    terrasse: 'nein', // § 19 Abs. 4
    weg: 'pruefen',
    nebenanlage: 'nein', // § 19 Abs. 4
    unterirdisch: 'pruefen',
    garten: 'nein',
    sonstige: 'pruefen',
  },
  '1990': {
    zufahrt: 'grz2', // § 19 Abs. 4: Stellplätze mit ihren Zufahrten
    stellplatz: 'grz2',
    garage: 'grz2',
    terrasse: 'pruefen',
    weg: 'pruefen',
    nebenanlage: 'grz2',
    unterirdisch: 'grz2',
    garten: 'nein',
    sonstige: 'pruefen',
  },
};

/**
 * BauNVO 1962 § 19 Abs. 5 Satz 1: In Kern-, Gewerbe- und Industriegebieten können eingeschossige Garagen ohne
 * Anrechnung zugelassen werden – ob das geschehen ist, weiß das Tool nicht („prüfen“)
 */
export const GARAGEN_ZULASSUNG_1962: Gebietsart[] = ['MK', 'GE', 'GI'];

export function anrechnungRegel(n: LageplanNutzung, f: BauNVOFassung, gebietsart?: Gebietsart): Anrechnung {
  if (f === '1962' && n === 'garage' && gebietsart && GARAGEN_ZULASSUNG_1962.includes(gebietsart)) return 'pruefen';
  return REGELN[f][n];
}

/**
 * Regel mit der Festlegung für offene Fälle: ja = zählt (1990: GRZ II), grz1 = zählt zur Hauptanlage (GRZ I), nein
 */
export function anrechnung(n: LageplanNutzung, f: BauNVOFassung, einstufung?: Partial<Record<LageplanNutzung, Einstufung>>, gebietsart?: Gebietsart): Anrechnung {
  const r = anrechnungRegel(n, f, gebietsart);
  if (r !== 'pruefen') return r;
  const e = einstufung?.[n];
  if (e === 'nein') return 'nein';
  if (e === 'grz1') return 'hauptanlage';
  if (e === 'ja') return f === '1990' ? 'grz2' : 'hauptanlage';
  return 'pruefen';
}

/* ---------- Polygone (gemeinsamer Unterbau: überlagernde Flächen zählen nie doppelt) ---------- */

export { areaMP, ringsOf };

/* ---------- Geschosse ---------- */

function outlinesOf(st: Storey): OutlineShape[] {
  return st.shapes.filter((s): s is OutlineShape => s.kind === 'outline');
}

/**
 * Grundriss eines Geschosses (Umrisse abzüglich Abzugsflächen); nurR: ohne Balkone/Loggien/Terrassen (S);
 * ohneAnlagen: ohne Gebäudeteile, die als Garage/Nebenanlage gekennzeichnet sind (für die Hauptanlage)
 */
function geschossFlaeche(st: Storey, nurR: boolean, ohneAnlagen = false): MultiPolygon {
  const o = outlinesOf(st).filter((s) => !ohneAnlagen || s.subtract || !s.anlage);
  const plus = unionAll(o.filter((s) => !s.subtract && (!nurR || s.umschliessung === 'R')).map((s) => s.points));
  const minus = unionAll(o.filter((s) => s.subtract).map((s) => s.points));
  return diffMP(plus, minus);
}

/**
 * Höhe bis zur Dachhaut bzw. bis OK Fußboden darüber, gemessen vom Fußboden an dieser Stelle, je Punkt eines
 * Geschosses. Split-Level: Ein Höhenversatz verschiebt den ganzen Körper eines Umrisses (Höhe bleibt); liegt der
 * Fußboden eines Raums tiefer als der Körper, ist die Höhe dort entsprechend größer. Die Höhenfunktionen werden
 * einmal je Umriss aufgebaut. flach: Die Höhe ist die eingetragene Geschosshöhe (weder Dach noch eigene Höhe des Umrisses).
 */
function hoehenFunktion(project: Project, st: Storey, floorZ: number): (p: Point) => Probe | null {
  const raeume = st.shapes.filter((r): r is RoomShape => r.kind === 'room' && !r.subtract && r.versatz !== undefined && r.points.length >= 3);
  // nur Umrisse mit Raumumschließung R: Balkone, Loggien und Terrassen haben keine Geschosshöhe im Sinne der Bauordnung
  const teile = outlinesOf(st)
    .filter((s) => !s.subtract && s.umschliessung !== 'S')
    .map((s) => {
      // Höhen ab Unterkante des Körpers
      const hs = s.hoehe ?? st.hoehe;
      const versatz = s.versatz ?? 0;
      const d = s.dach;
      let f: (p: Point) => { h: number; schraeg: boolean };
      if (!d || (d.typ === 'modell' && !project.dachModell)) f = () => ({ h: hs, schraeg: false });
      else if (d.typ === 'modell') {
        const r = modellRoofParams(project, st, s);
        f = (p) => {
          const cap = typeof r.cap === 'function' ? r.cap(p) : r.cap;
          const v = meshRoofHeightAt(project.dachModell!, s.points, floorZ + versatz, p);
          const h = Math.min(Number.isNaN(v) ? hs : Math.max(v, 0), cap);
          return { h, schraeg: h < hs - 0.05 };
        };
      } else {
        const roof = roofHeightFn(d, s.points);
        const fr = d.gauben?.length ? roofFrame(d, s.points) : null;
        f = (p) => ({ h: fr ? Math.max(roof(p), gaubenHoeheAt(d, fr, p)) : roof(p), schraeg: d.typ !== 'flach' });
      }
      return { pts: s.points, f, versatz, flach: s.hoehe === undefined && (!d || (d.typ === 'modell' && !project.dachModell)) };
    });
  return (p) => {
    for (const t of teile) {
      if (!pointInPolygon(p, t.pts)) continue;
      const r = t.f(p);
      const raum = raeume.find((x) => pointInPolygon(p, x.points));
      const boden = raum ? raum.versatz! : t.versatz;
      return { h: r.h + t.versatz - boden, schraeg: r.schraeg, flach: t.flach };
    }
    return null;
  };
}

export type GelaendeQuelle = 'festgelegt' | 'modell' | 'lageplan' | 'annahme';

export interface VollgeschossPruefung {
  storeyId: string;
  name: string;
  /** Geländeoberfläche entlang der Außenwände dieses Geschosses (über ±0,00) */
  gelaende: { mittel: number; min: number; max: number; quelle: GelaendeQuelle };
  /** Deckenoberkante über der Geländeoberfläche im Mittel [m] */
  ueberGelaende: number;
  oberirdisch: boolean;
  /** Anteil der Bezugsfläche mit der geforderten Höhe (0 … 1) */
  anteil: number;
  /** geforderter Anteil (z. B. 0,75) */
  anteilSoll: number;
  /** geforderte Höhe [m] und ob lichte Höhe (sonst bis OK Dachhaut/Fußboden darüber) */
  hoeheSoll: number;
  licht: boolean;
  bezug: 'eigene' | 'darunter';
  /** Fläche mit der geforderten Höhe [m²] */
  flaecheHoch: number;
  flaeche: number;
  bezugsflaeche: number;
  automatisch: boolean;
  vollgeschoss: boolean;
  /** Ergebnis der Prüfung ohne Festlegung von Hand */
  vollgeschossAuto: boolean;
  begruendung: string;
  /**
   * gespeicherte Geschosshöhe ist nur der Höhenversatz zu einem Geschoss daneben (früherer IFC-Import): Einstufung
   * unsicher – das Geschoss steht in der GF-Spanne und führt zu „prüfen“ statt still nicht zu zählen
   */
  hoeheUnklar?: boolean;
  /**
   * ob es ein Vollgeschoss ist, hängt davon ab, welche Geschosse als darunter- bzw. darüberliegend gelten (nur teilweise
   * überdeckt, z. B. Garage neben dem EG) – behandelt wie hoeheUnklar
   */
  bezugUnklar?: boolean;
  /** Ergebnis der Prüfung ohne Festlegung von Hand ist offen („prüfen“) – auch gesetzt, wenn von Hand festgelegt ist */
  autoOffen?: boolean;
  /** ob die Decke über dem Gelände liegt, ist offen: Das Geschoss steht in der Hauptanlage als Spanne (nicht von Hand entschieden) */
  hauptanlageOffen?: boolean;
  /** Höhe für die Baumasse offen (mehrere Lagen der Decke, BMZ festgesetzt): Die Baumasse steht als Spanne */
  baumasseHoeheOffen?: boolean;
}

/** Einstufung offen (Höhe oder Bezugsfläche nicht eindeutig, nicht von Hand festgelegt): „prüfen“, zählt nur im oberen Wert der GF-Spanne */
export const einstufungOffen = (g: Pick<VollgeschossPruefung, 'hoeheUnklar' | 'bezugUnklar' | 'vollgeschoss' | 'automatisch'>): boolean =>
  g.automatisch && !g.vollgeschoss && !!(g.hoeheUnklar || g.bezugUnklar);

/** kleinere Überdeckungen sind Zeichenungenauigkeit [m²] (5 cm auf 10 m Wandlänge) und bleiben außer Betracht */
const UEBERDECKUNG_MIN = 0.5;

/**
 * Grundfläche für eine Lesart: welche Geschosse mit der Decke über Gelände liegen (Hauptanlage), und wie sich die übrigen
 * Flächen darum anordnen – `massNachweis` rechnet sie ohne und mit den Geschossen, deren Lage zum Gelände offen ist
 */
type LageplanSatz = {
  haupt: MultiPolygon;
  /** Hauptanlage ohne Balkone, Loggien und Terrassen */
  hauptR: MultiPolygon;
  anlagenMP: MultiPolygon;
  gebaeude: MultiPolygon;
  posten: LageplanPosten[];
  keller: { mp: MultiPolygon; post: LageplanEintrag } | null;
  reihenfolge: { mp: MultiPolygon; name: string; post: LageplanEintrag; i: number }[];
  ueberlagerungen: Nachweis['ueberlagerungen'];
};
type LageplanEintrag = Pick<LageplanPosten, 'anrechnung' | 'nachbar' | 'flaecheAussen' | 'flaecheEindeutig' | 'eindeutig' | 'ueberlagert'> & { nutzung?: LageplanNutzung };

/** Ergebnis der Prüfung für eine Lesart: vg = Vollgeschoss, decke = Deckenoberkante über ±0,00, raum = Raumhöhe darunter */
type Einstufungsergebnis = Omit<VollgeschossPruefung, 'storeyId' | 'name' | 'automatisch' | 'vollgeschoss' | 'vollgeschossAuto' | 'autoOffen'> & { vg: boolean; decke: number; raum: Raumhoehe };

/* ---------- Aufenthaltsräume ---------- */

const AUFENTHALT = /zimmer|wohn|schlaf|kind|arbeit|büro|buero|küche|kueche|essen|ess(zimmer|platz)|gäste|gaeste|hobby|studio|atelier|spiel|galerie/i;
const TREPPE = /treppe|treppenhaus|\btr\b/i;

/** Aufenthaltsraum nach BauNVO vor 1990? Aus der Angabe am Raum, sonst aus Raumname und Nutzungsgruppe. */
export function istAufenthaltsraum(r: RoomShape): 'ja' | 'nein' | 'treppe' {
  if (r.aufenthalt) return r.aufenthalt;
  if (TREPPE.test(r.name)) return 'treppe';
  if (AUFENTHALT.test(r.name)) return 'ja';
  if (/bad|wc|dusche|abstell|keller|technik|heiz|hwr|wasch|garage|lager|speicher|spitzboden/i.test(r.name)) return 'nein';
  return r.nutzung === 'NUF1' || r.nutzung === 'NUF2' ? 'ja' : 'nein';
}

/** Anforderung der Bauordnung an die lichte Höhe von Aufenthaltsräumen */
export interface AufenthaltAnforderung {
  /** geforderte lichte Höhe [m] */
  hoehe: number;
  /** über welchen Anteil der Raumfläche (0 … 1) */
  anteil: number;
  /** Raumteile unter dieser lichten Höhe bleiben außer Betracht (BauO NRW: 1,50 m im Dachraum) */
  ohneUnter: number;
  text: string;
}

/**
 * Lichte Höhe von Aufenthaltsräumen nach der maßgebenden Bauordnung:
 *  - BauO NW 1962/1970 (§ 59): 2,50 m, in Einfamilienhäusern und im Dachraum 2,30 m
 *  - BauO NRW 2000/2018 (§ 48 bzw. § 46): 2,40 m; im Dachraum und Kellergeschoss 2,20 m über mindestens die
 *    Hälfte der Netto-Raumfläche, Raumteile bis 1,50 m bleiben außer Betracht; Wohngebäude der
 *    Gebäudeklassen 1 und 2: 2,30 m kann gestattet werden
 */
export function aufenthaltAnforderung(bauo: BauOFassung, o: { dachraumOderKeller: boolean; kleinesWohngebaeude: boolean }): AufenthaltAnforderung {
  if (bauo === 'nw1962') {
    const h = o.dachraumOderKeller || o.kleinesWohngebaeude ? 2.3 : 2.5;
    return {
      hoehe: h,
      anteil: o.dachraumOderKeller ? 2 / 3 : 0.95,
      ohneUnter: 0,
      text: `lichte Höhe ${fmtM(h)} (BauO NW 1962/1970 § 59${o.dachraumOderKeller ? ', Dachraum' : o.kleinesWohngebaeude ? ', Einfamilienhaus' : ''})`,
    };
  }
  if (o.dachraumOderKeller) {
    return { hoehe: 2.2, anteil: 0.5, ohneUnter: 1.5, text: 'lichte Höhe 2,20 m über mindestens die Hälfte der Netto-Raumfläche, Raumteile bis 1,50 m außer Betracht (Dachraum, Kellergeschoss)' };
  }
  const h = o.kleinesWohngebaeude ? 2.3 : 2.4;
  return { hoehe: h, anteil: 0.95, ohneUnter: 0, text: `lichte Höhe ${fmtM(h)}${o.kleinesWohngebaeude ? ' (Wohngebäude Gebäudeklasse 1/2)' : ''}` };
}

export interface RaumPruefung {
  storeyId: string;
  roomId: string;
  name: string;
  /** Vorschlag nach Name und Nutzung */
  nachName: 'ja' | 'nein' | 'treppe';
  anforderung: AufenthaltAnforderung;
  /** Anteil der (maßgebenden) Raumfläche mit der geforderten lichten Höhe */
  anteil: number;
  /** größte lichte Höhe im Raum [m] */
  maxHoehe: number;
  erfuellt: boolean;
  /** nach Nutzung Aufenthaltsraum, aber lichte Höhe nicht erfüllt: nicht still „kein Aufenthaltsraum“, sondern zu prüfen */
  zuPruefen: boolean;
  /** zu prüfen, ändert aber weder Geschossfläche noch Baumasse */
  ohneEinfluss?: boolean;
  /** Ergebnis: Angabe am Raum, sonst Vorschlag (Aufenthaltsraum nur, wenn die lichte Höhe erfüllt ist) */
  ergebnis: 'ja' | 'nein' | 'treppe';
  automatisch: boolean;
  begruendung: string;
}

/**
 * Räume eines Geschosses nach Nutzung und lichter Höhe prüfen. licht: kleinste vertretbare lichte Höhe nach Geschosshöhe und Lage der
 * Decke – wird die Anforderung nur in einer anderen Lesart erfüllt, ist der Raum zu prüfen (GF ohne und mit ihm)
 */
/** Zwischenspeicher je Geschoss: hängt von Geschossen, Dachmodell und den Prüfparametern ab */
const raeumeCache = new WeakMap<Storey, { storeys: Storey[]; dach: Project['dachModell']; schluessel: string; out: RaumPruefung[] }>();

function raeumePruefen(project: Project, st: Storey, floorZ: number, bauo: BauOFassung, aufbau: number, keller: boolean, kleinesWohngebaeude: boolean, licht: number): RaumPruefung[] {
  const schluessel = [floorZ, bauo, aufbau, keller, kleinesWohngebaeude, licht].join('|');
  const c = raeumeCache.get(st);
  if (c && c.storeys === project.storeys && c.dach === project.dachModell && c.schluessel === schluessel) return c.out;
  const out = raeumePruefenRechnen(project, st, floorZ, bauo, aufbau, keller, kleinesWohngebaeude, licht);
  raeumeCache.set(st, { storeys: project.storeys, dach: project.dachModell, schluessel, out });
  return out;
}

function raeumePruefenRechnen(project: Project, st: Storey, floorZ: number, bauo: BauOFassung, aufbau: number, keller: boolean, kleinesWohngebaeude: boolean, licht: number): RaumPruefung[] {
  const hoehe = hoehenFunktion(project, st, floorZ);
  return st.shapes
    .filter((r): r is RoomShape => r.kind === 'room' && !r.subtract && r.points.length >= 3)
    .map((r) => {
      const b = bounds(r.points);
      const res = Math.max(0.1, Math.sqrt((b.maxX - b.minX) * (b.maxY - b.minY)) / 40);
      const hs: { h: number; schraeg: boolean }[] = [];
      for (let y = b.minY + res / 2; y < b.maxY; y += res) {
        for (let x = b.minX + res / 2; x < b.maxX; x += res) {
          const p = { x, y };
          if (!pointInPolygon(p, r.points)) continue;
          const v = hoehe(p);
          // lichte Höhe: bis UK Decke bzw. Dachhaut abzüglich Aufbau
          if (v) hs.push({ h: v.flach ? v.h - st.hoehe + licht : v.h - aufbau, schraeg: v.schraeg });
        }
      }
      const dach = hs.some((x) => x.schraeg);
      const anf = aufenthaltAnforderung(bauo, { dachraumOderKeller: dach || keller, kleinesWohngebaeude });
      const massgebend = hs.filter((x) => x.h >= anf.ohneUnter - 1e-9);
      const anteil = massgebend.length ? massgebend.filter((x) => x.h >= anf.hoehe - 1e-9).length / massgebend.length : 0;
      const erfuellt = hs.length > 0 && anteil >= anf.anteil - 1e-9;
      const nachName = istAufenthaltsraum({ ...r, aufenthalt: undefined });
      const vorschlag = nachName === 'ja' && !erfuellt ? 'nein' : nachName;
      const ergebnis = r.aufenthalt ?? vorschlag;
      const maxHoehe = hs.length ? Math.max(...hs.map((x) => x.h)) : 0;
      const name = [r.nummer, r.name].filter(Boolean).join(' ') || 'Raum';
      const begruendung = r.aufenthalt
        ? 'festgelegt'
        : nachName === 'ja'
          ? erfuellt
            ? `Aufenthaltsraum nach Nutzung; ${anf.text} auf ${pctNah(anteil, anf.anteil)} erfüllt`
            : `${anf.text} nur auf ${pctNah(anteil, anf.anteil)} – nach der Nutzung trotzdem zum Aufenthalt bestimmt, daher zu prüfen`
          : nachName === 'treppe'
            ? 'Treppenraum'
            : 'kein Aufenthaltsraum nach Nutzung';
      const zuPruefen = !r.aufenthalt && nachName === 'ja' && !erfuellt;
      return { storeyId: st.id, roomId: r.id, name, nachName, anforderung: anf, anteil, maxHoehe, erfuellt, zuPruefen, ergebnis, automatisch: !r.aufenthalt, begruendung };
    });
}

/**
 * Räume eines Geschosses, die zur Geschossfläche zählen: Aufenthaltsräume und die „zu ihnen gehörenden“ Treppenräume
 * (§ 20 Abs. 2 BauNVO 1962/1968/1977) – ein Treppenraum zählt nur, wenn im selben Geschoss ein Aufenthaltsraum liegt
 */
export function gezaehlteRaeume(pruefung: RaumPruefung[]): string[] {
  const aufenthalt = pruefung.some((x) => x.ergebnis === 'ja');
  return pruefung.filter((x) => x.ergebnis === 'ja' || (aufenthalt && x.ergebnis === 'treppe')).map((x) => x.roomId);
}

/** Zwischenspeicher je Geschoss (unveränderlich): Der Schlüssel enthält alles Übrige, wovon der Wert abhängt, auch die Umrisse */
function speicherJeGeschoss<T>() {
  const speicher = new WeakMap<Storey, Map<string, T>>();
  return (st: Storey, schluessel: string, rechne: () => T): T => {
    const werte = speicher.get(st) ?? new Map<string, T>();
    speicher.set(st, werte);
    if (!werte.has(schluessel)) {
      // Änderungen an anderen Geschossen ergeben neue Umrisse: nicht unbegrenzt sammeln
      if (werte.size >= 50) werte.clear();
      werte.set(schluessel, rechne());
    }
    return werte.get(schluessel)!;
  };
}
const flaechenSpeicher = speicherJeGeschoss<number>();
const umrissSpeicher = speicherJeGeschoss<MultiPolygon>();
const raumSchluessel = (ids: string[], wand: number, mp: MultiPolygon) => `${wand}|${[...ids].sort().join(',')}|${JSON.stringify(mp)}`;

/**
 * Fläche der Aufenthaltsräume einschließlich zugehöriger Treppenräume und ihrer Umfassungswände:
 * Räume um die Wanddicke erweitert (Raster 5 cm), begrenzt auf den Geschossgrundriss.
 */
function aufenthaltsFlaeche(st: Storey, grundriss: MultiPolygon, wand: number, pruefung: RaumPruefung[]): number {
  const ids = gezaehlteRaeume(pruefung);
  if (!ids.length) return 0;
  return flaechenSpeicher(st, raumSchluessel(ids, wand, grundriss), () => aufenthaltsFlaecheRechnen(st, grundriss, wand, new Set(ids)));
}

/** Umriss zu aufenthaltsFlaeche: gezählte Räume samt Wandzuschlag, begrenzt auf den Grundriss */
function aufenthaltsUmriss(st: Storey, grundriss: MultiPolygon, wand: number, pruefung: RaumPruefung[]): MultiPolygon {
  const ids = gezaehlteRaeume(pruefung);
  if (!ids.length) return [];
  return umrissSpeicher(st, raumSchluessel(ids, wand, grundriss), () => {
    const raeume = unionAll(st.shapes.filter((x) => x.kind === 'room' && ids.includes(x.id)).map((x) => x.points));
    return intersectMP(erweitern(raeume, wand), grundriss);
  });
}

function aufenthaltsFlaecheRechnen(st: Storey, grundriss: MultiPolygon, wand: number, zaehlt: Set<string>): number {
  const rooms = st.shapes.filter((s): s is RoomShape => s.kind === 'room' && zaehlt.has(s.id));
  if (!rooms.length || !grundriss.length) return 0;
  const b = bounds(ringsOf(grundriss).flat());
  const res = 0.05;
  const w = Math.ceil((b.maxX - b.minX) / res) + 1;
  const h = Math.ceil((b.maxY - b.minY) / res) + 1;
  const cell = (i: number, j: number) => ({ x: b.minX + (i + 0.5) * res, y: b.minY + (j + 0.5) * res });
  const raum = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (rooms.some((r) => pointInPolygon(cell(i, j), r.points))) raum[j * w + i] = 1;
  // Wandzuschlag: Abstand zum nächsten Raum ≤ wand
  const k = Math.max(0, Math.round(wand / res));
  const disk: [number, number][] = [];
  for (let dy = -k; dy <= k; dy++) for (let dx = -k; dx <= k; dx++) if (dx * dx + dy * dy <= k * k) disk.push([dx, dy]);
  const erweitert = new Uint8Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      if (!raum[j * w + i]) continue;
      for (const [dx, dy] of disk) {
        const x = i + dx;
        const y = j + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) erweitert[y * w + x] = 1;
      }
    }
  let n = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (erweitert[j * w + i] && inMP(cell(i, j), grundriss)) n++;
  return n * res * res;
}

/* ---------- Nachweis ---------- */

/** fehlt: ohne Grundstücksfläche lässt sich die Kennzahl nicht berechnen */
export type Status = 'ok' | 'ueberschritten' | 'unterschritten' | 'pruefen' | 'offen' | 'fehlt';

export interface Kennzahl {
  /** Kennzahl; fehlt ohne Grundstücksfläche */
  wert?: number;
  /** maßgebende Fläche [m²] (GR, GR II bzw. GF) – direkt aus der Rechnung, auch ohne Grundstücksfläche */
  flaeche: number;
  /** mit den noch offenen Flächen [m²] */
  flaecheMitOffenen?: number;
  /** mit den noch offenen („prüfen“) Flächen */
  mitOffenen?: number;
  zulaessig?: number;
  /** zulässige Fläche = zulässige Kennzahl × Grundstücksfläche [m²] */
  zulaessigFlaeche?: number;
  /** Fläche, die noch zulässig wäre [m²] (negativ bei Überschreitung) */
  reserve?: number;
  status: Status;
  /** warum „prüfen“, wenn es nicht an der Spanne liegt */
  grund?: string;
}

/**
 * Hinweis des Nachweises. sachlich: gehört in Druck und Excel (für die Bauaufsicht); bedienung: nur in der App.
 * tipp: Arbeitsanweisung an die Planerin – nur in der App, hinter dem Text.
 */
export interface Hinweis {
  text: string;
  art: 'sachlich' | 'bedienung';
  tipp?: string;
  /** Feld, auf das der Hinweis verweist (die App fokussiert es per Klick) */
  feld?: 'grundstueck';
}

export interface LageplanPosten {
  id: string;
  name: string;
  nutzung: LageplanNutzung;
  versiegelung: Versiegelung;
  flaeche: number;
  /** davon außerhalb des Gebäudes */
  flaecheAussen: number;
  /**
   * davon nur dieser Fläche zugeordnet: ohne Gebäude und ohne Teile, die eine andere Fläche mit höherem Rang
   * (Anrechnung) bereits abdeckt – Summen über diese Spalte zählen Überlagerungen nie doppelt
   */
  flaecheEindeutig: number;
  /** der eindeutige Anteil als Polygon (Beschriftung im Plan) */
  eindeutig: MultiPolygon;
  /** Fläche, die andere Lageplan-Flächen schon abdecken [m²] */
  ueberlagert: number;
  /**
   * tatsächlich auf die Grundfläche angerechnet [m²] (BauNVO 1990: auf die GR II, sonst auf die GR) – 0 bei „zählt
   * nicht“ und „prüfen“, anteilig bei Garagen bis 0,1 der Grundstücksfläche
   */
  angerechnet: number;
  /** „prüfen“: angerechnet bis zu dieser Fläche, falls die Fläche zählt */
  angerechnetBis?: number;
  /** Gebäudeteil (Umriss), als Garage/Nebenanlage gekennzeichnet – keine Lageplan-Fläche; polygone für Plan und Druck */
  ausGebaeude?: boolean;
  polygone?: Point[][];
  anrechnung: Anrechnung;
  /** Regel ohne Festlegung (für die Anzeige „prüfen“) */
  regel: Anrechnung;
  nachbar: boolean;
}

/** absolute Festsetzung in m² (§ 16 Abs. 2 BauNVO) gegen die vorhandene Fläche */
export interface AbsolutPruefung {
  flaeche: number;
  /** mit den noch offenen („prüfen“) Flächen bzw. Räumen [m²] */
  flaecheMitOffenen?: number;
  zulaessig: number;
  status: Status;
  /** warum „prüfen“, wenn es nicht an der Spanne liegt */
  grund?: string;
}

export interface Nachweis {
  recht: Recht;
  /**
   * Grundstück: Fläche laut Projektdaten (Kataster), sonst aus der gezeichneten Grenze, sonst aus den Lageplan-Flächen;
   * grenze: Fläche der gezeichneten Grundstücksgrenze
   */
  /** flaeche: maßgebende Fläche (mit Anteil an Gemeinschaftsanlagen); basis: ohne diesen Anteil */
  grundstueck: { flaeche?: number; basis?: number; gemeinschaftsanlagen?: number; ausLageplan?: number; grenze?: number; quelle: 'projektdaten' | 'grenze' | 'lageplan' | 'fehlt' };
  /** Grundstückslinie ist die gezeichnete Grenze (sonst Umriss der erfassten Flächen) */
  grenzeGezeichnet: boolean;
  /** Gebäudeteile, die als Garage/Nebenanlage gekennzeichnet sind */
  anlagenPolygone: Point[][];
  /** absolute Festsetzungen GR/GF [m²] gegen die vorhandene GR (1990: GR I) bzw. GF */
  grAbsolut?: AbsolutPruefung;
  /** BauNVO 1990 bei absoluter GR: GR II höchstens 1,5 × GR, höchstens GRZ 0,8 (§ 19 Abs. 4 S. 2) */
  gr2Absolut?: AbsolutPruefung;
  gfAbsolut?: AbsolutPruefung;
  /** Baumasse (vereinfacht: Grundfläche × Geschosshöhe der Vollgeschosse und der Aufenthaltsräume in anderen Geschossen) und Baumassenzahl, falls festgesetzt */
  baumasse: number;
  bmz?: Kennzahl;
  /** Geländeoberfläche im Mittel rund um das Gebäude */
  gelaende: { hoehe: number; quelle: GelaendeQuelle; min?: number; max?: number };
  hauptanlage: number;
  /** Kellergeschosse außerhalb der Hauptanlage (unterirdische Anlagen), soweit nicht schon durch Lageplan-Flächen erfasst */
  unterirdisch?: { flaeche: number; anrechnung: Anrechnung; angerechnet: number; angerechnetBis?: number };
  hauptanlagePolygone: Point[][];
  grundstueckPolygone: Point[][];
  /** GRZ I bzw. GRZ (vor 1990) */
  grz: Kennzahl;
  /** nur BauNVO 1990 ff. */
  grz2?: Kennzahl;
  /** vor 1990: anrechnungsfreie Garagenfläche (§ 19 Abs. 5 Satz 2 BauNVO 1962, § 21a Abs. 3 BauNVO 1968/77) */
  garagenFrei?: number;
  /** Die Wahl „Garagen neben dem Haus“ ändert Geschossfläche bzw. Baumasse */
  garagenWaehlbar: boolean;
  /** Anlagen in Vollgeschossen, deren Anrechnung auf GF und Baumasse offen ist (Spanne) */
  anlagenOffen: ('Nebenanlagen' | 'Garagen')[];
  gf: number;
  gfAufenthalt: number;
  /** Aufenthaltsräume in Nicht-Vollgeschossen zählen zur Geschossfläche (vor 1990, 1990 nur bei Festsetzung nach § 20 Abs. 3 S. 2) */
  aufenthaltZaehlt: boolean;
  gfz: Kennzahl;
  /** anzahl: alle Vollgeschosse; uebereinander: höchstens übereinanderliegende (weniger, wenn Geschosse nebeneinander liegen) */
  vollgeschosse: { anzahl: number; uebereinander: number; zulaessig?: number; mindestens?: number; zwingend?: boolean; status: Status };
  geschosse: VollgeschossPruefung[];
  /**
   * Geschossfläche je Geschoss (R-Umrisse der Vollgeschosse bzw. Aufenthaltsräume); abzug: nicht mitgerechnete
   * Gebäudeteile (Nebenanlagen, nicht angerechnete Garagen) in Vollgeschossen [m²]
   */
  gfJeGeschoss: { storeyId: string; name: string; flaeche: number; art: 'vollgeschoss' | 'aufenthalt' | 'keine'; abzug?: number }[];
  lageplan: LageplanPosten[];
  /**
   * Räume der Nicht-Vollgeschosse: Aufenthaltsraum nach Nutzung und lichter Höhe. Zur Geschossfläche zählen sie nur mit
   * `aufenthaltZaehlt`, zur Baumasse immer (§ 21 Abs. 2 Satz 2) – ohne beides leer
   */
  raeume: RaumPruefung[];
  /** sich überlagernde Lageplan-Flächen (b liegt teilweise auf a, a wird zuerst gezählt) */
  ueberlagerungen: { a: string; b: string; flaeche: number }[];
  bilanz: { gebaeude: number; voll: number; teil: number; gruen: number; summe: number; differenz?: number };
  /** Hinweise der Rechnung (ohne die zur Wahl der Fassung, die stehen in recht.hinweise) */
  hinweise: Hinweis[];
}

/** Hinweise für Druck und Excel: nur die sachlichen, ohne Arbeitsanweisungen */
export const sachlicheHinweise = (n: Pick<Nachweis, 'hinweise'>): string[] => n.hinweise.filter((h) => h.art === 'sachlich').map((h) => h.text);

/** Varianten des Lageplans: „A“ und alle an Flächen vergebenen Namen */
export function varianten(project: Project): string[] {
  const v = new Set(['A', ...(project.lageplan?.flaechen ?? []).flatMap((f) => (f.variante ? [f.variante] : []))]);
  if (project.massNutzung?.variante) v.add(project.massNutzung.variante);
  return [...v].sort((a, b) => a.localeCompare(b, 'de'));
}

/** Variante, für die der Nachweis gerechnet wird */
export const aktiveVariante = (project: Project): string => project.massNutzung?.variante ?? 'A';

/** Lageplan-Flächen der gewählten Variante (ohne Variante: in allen) */
export const flaechenDerVariante = (project: Project) => (project.lageplan?.flaechen ?? []).filter((f) => !f.variante || f.variante === aktiveVariante(project));

/** Kennzahlen je Variante nebeneinander (der Rechenkern wertet jede Variante aus) */
export function variantenVergleich(project: Project): { variante: string; n: Nachweis }[] {
  return varianten(project).map((variante) => ({ variante, n: massNachweis({ ...project, massNutzung: { ...(project.massNutzung ?? {}), variante } }) }));
}

/** Lesart für die Anlagen (Garage, Nebenanlage) in Vollgeschossen */
interface AnlagenFall {
  hauptR: MultiPolygon;
  /** auf die Grundfläche angerechneter Teil der Garagen */
  anteil: number;
  /** Anlagen, deren Anrechnung offen ist: günstige Lesart (frei) oder ungünstige (zählen mit) */
  offenFrei: boolean;
}

function kennzahl(flaeche: number, g: number | undefined, zul: number | undefined, mitOffenen?: number): Kennzahl {
  const offen = mitOffenen !== undefined && Math.abs(mitOffenen - flaeche) > 1e-9 ? mitOffenen : undefined;
  if (g === undefined || !(g > 0)) return { flaeche, flaecheMitOffenen: offen, zulaessig: zul, status: 'fehlt' };
  const wert = flaeche / g;
  const mit = offen !== undefined ? offen / g : undefined;
  let status: Status = 'offen';
  if (zul !== undefined) status = wert > zul + 1e-9 ? 'ueberschritten' : mit !== undefined && mit > zul + 1e-9 ? 'pruefen' : 'ok';
  return {
    wert,
    flaeche,
    flaecheMitOffenen: offen,
    mitOffenen: mit,
    zulaessig: zul,
    zulaessigFlaeche: zul !== undefined ? zul * g : undefined,
    reserve: zul !== undefined ? zul * g - flaeche : undefined,
    status,
  };
}

export function massNachweis(project: Project): Nachweis {
  const m = project.massNutzung ?? {};
  const re = recht(m);
  const hinweise: Hinweis[] = [];
  const aufbau = m.dachaufbau ?? 0.3;
  const elev = storeyElevations(project);
  // Geschosse mit BGF (ein „Dach“-Geschoss ohne Umriss ist kein Geschoss im Sinne des Nachweises)
  const geschosse = project.storeys
    .filter((st) => st.shapes.some((s) => s.kind === 'outline' && !s.subtract))
    .map((st) => ({ st, e: elev[project.storeys.indexOf(st)] }))
    .sort((a, b) => a.e - b.e);
  // Varianten: Flächen ohne Variante gehören zu allen, sonst nur zur gewählten (Vorgabe „A“)
  const variante = aktiveVariante(project);
  const flaechen = (project.lageplan?.flaechen ?? []).filter((f) => !f.variante || f.variante === variante);
  const eigene = flaechen.filter((f) => !f.nachbar);

  // Grundrisse je Geschoss
  const grundriss = new Map(geschosse.map(({ st }) => [st.id, geschossFlaeche(st, false)]));
  const alleGeschosse = unionMP(...grundriss.values());
  // Vollgeschossprüfung nach Außenmaßen ohne Balkone, Loggien und Terrassen (§ 2 Abs. 6 BauO NRW 2018, § 2 Abs. 5
  // BauO NRW 2000): nur Umrisse mit Raumumschließung R
  const grundrissR = new Map(geschosse.map(({ st }) => [st.id, geschossFlaeche(st, true)]));

  // Geländeoberfläche: festgelegt, sonst aus dem Geländemodell (IFC) bzw. den Lageplan-Flächen mit Höhe –
  // je Geschoss entlang seiner eigenen Außenwände (Hanglage: das Gelände steigt oder fällt am Gebäude)
  const b = ringsOf(alleGeschosse).flat();
  const hFn = gelaendeHoeheFn(project, b.length ? boundsOf(b) : undefined);
  const quelleModell: GelaendeQuelle = project.gelaendeModell ? 'modell' : 'lageplan';
  let gelaende: Nachweis['gelaende'];
  if (m.gelaende !== undefined) gelaende = { hoehe: m.gelaende, quelle: 'festgelegt' };
  else {
    const u = gelaendeAmUmfang(alleGeschosse, hFn);
    // ohne ausreichend Stützstellen (z. B. nur eine Zufahrt) sagt der Lageplan nichts über das Gelände
    if (u && u.abdeckung >= 0.5) gelaende = { hoehe: u.mittel, quelle: quelleModell, min: u.min, max: u.max };
    else {
      gelaende = { hoehe: 0, quelle: 'annahme' };
      hinweise.push({
        text: 'Geländeoberfläche unbekannt: ±0,00 angenommen.',
        art: 'bedienung',
        tipp: 'Höhe eintragen, das Gelände mit der IFC übernehmen oder den Lageplan rund um das Gebäude mit Flächen (mit Höhe) vervollständigen.',
      });
    }
  }
  const gelaendeVon = (gr: MultiPolygon): VollgeschossPruefung['gelaende'] => {
    if (gelaende.quelle === 'festgelegt' || gelaende.quelle === 'annahme') return { mittel: gelaende.hoehe, min: gelaende.hoehe, max: gelaende.hoehe, quelle: gelaende.quelle };
    const u = gelaendeAmUmfang(gr, hFn);
    if (u && u.abdeckung >= 0.5) return { mittel: u.mittel, min: u.min, max: u.max, quelle: quelleModell };
    return { mittel: gelaende.hoehe, min: gelaende.min ?? gelaende.hoehe, max: gelaende.max ?? gelaende.hoehe, quelle: gelaende.quelle };
  };

  // Vollgeschossprüfung
  const pruefungen: VollgeschossPruefung[] = [];
  // BauO NW 1970 (in Kraft ab 01.07.1970): Kellergeschosse „im Lichten“ gemessen; ohne Datum (Fassung von Hand) ebenso
  const kellerImLichten = !re.bauoDatum || re.bauoDatum >= '1970-07-01';
  // Baumasse (§ 21 Abs. 2): Außenmaße vom Fußboden des untersten bis zur Decke des obersten Vollgeschosses – vereinfacht
  // als Grundfläche × Geschosshöhe je Vollgeschoss; die Aufenthaltsräume der übrigen Geschosse kommen dazu (unten)
  /** Höhen für die Baumasse der Geschosse, die (noch) nicht als Vollgeschoss zählen; offen: Einstufung offen */
  const uebrigeHoehen = new Map<string, { von: number; bis: number; offen: boolean }>();
  /** Höhen für die Baumasse der Vollgeschosse */
  const vollHoehen = new Map<string, { von: number; bis: number }>();
  /** nicht als Vollgeschoss eingestuft, ohne erfasste Räume, aber hoch genug für Aufenthaltsräume und nicht ganz unter Gelände */
  const ohneRaeume = new Set<string>();
  /** Zuwachs, falls die eingetragene Höhe nur bis Unterkante Decke reicht (ohne Fußboden darüber), je m² Grundfläche */
  const bisOberkante = new Map<string, number>();
  // früherer IFC-Import: Geschosshöhe = Höhenversatz zum nächsthöheren Geschoss, auch wenn es daneben liegt (0,30 m, 1,80 m …).
  // Bis zur üblichen Höhe eines Geschosses – lichte Höhe für Aufenthaltsräume (2,40 m, BauO NW 1962/1970: 2,50 m) und
  // Decken-/Dachaufbau – könnte allein dieser Wert die Einstufung verfälschen; darüber ist die geforderte Höhe erreicht
  const ueblicheHoehe = (re.bauo === 'nw1962' ? 2.5 : 2.4) + aufbau;
  const hoeheFraglich = new Set<string>();
  /** offen nur wegen eines größeren, nicht oberirdischen Geschosses darunter – eigener Hinweis */
  const nurKeller = new Set<string>();
  /** ob es ein Vollgeschoss ist, hängt an der Lage der eigenen Decke */
  const deckeEntscheidet = new Set<string>();
  /** … oder nur daran, ob die eingetragene Höhe oder der Abstand der Fußböden gilt */
  const hoeheEntscheidet = new Set<string>();
  /** … und das, weil ohne Fußboden darüber offen ist, ob die Höhe eine lichte ist */
  const lichtEntscheidet = new Set<string>();
  /** Lage der Decke offen, von Hand entschieden: Die eingetragene Höhe passt zum Fußboden darüber, kein Hinweis zur Höhe */
  const hoeheGeklaert = new Set<string>();
  /** Decke in jeder Lesart über Gelände bzw. nur in einzelnen (Lesarten) */
  const hauptSicher = new Set<string>();
  const hauptMoeglich = new Map<string, Decke[]>();
  /** Geschosse, die je nach Lage der Decke oberirdisch sind oder nicht (Bezugsfläche und Staffelgeschoss darüber) */
  const oberirdischOffen = new Set<string>();
  const oberirdischNachPruefung = (id: string) => !!pruefungen.find((q) => q.storeyId === id)?.oberirdisch;
  /** kleinste vertretbare lichte Höhe je Geschoss (Aufenthaltsräume in Nicht-Vollgeschossen) */
  const kleinsteLichte = new Map<string, number>();
  const lage = (x: (typeof geschosse)[number]) => ({ ...x, mp: grundriss.get(x.st.id)! });
  /** irgendwo im Projekt ist die eingetragene Höhe nach den Fußböden eine lichte */
  const lichtMoeglich = lichteHoehenEingetragen(geschosse.map(lage));
  geschosse.forEach(({ st, e }, idx) => {
    const gr = grundrissR.get(st.id)!;
    const A = areaMP(gr);
    // Höhenraster über dem Grundriss
    const samples = rasterHoehen(project, st, e, gr);
    const schraeg = samples.some((s) => s.schraeg);
    const hoechste = samples.reduce((h, s) => Math.max(h, s.h), st.hoehe);
    // höchster Punkt nach Dach bzw. eigenen Höhen der Umrisse – nur, wenn sie von der Geschosshöhe abweichen können
    const mitEigenerHoehe = outlinesOf(st).some((o) => !o.subtract && o.umschliessung !== 'S' && (!!o.dach || o.hoehe !== undefined));
    const dach = mitEigenerHoehe && samples.length ? samples.reduce((h, s) => Math.max(h, s.h), 0) : undefined;
    // alle vertretbaren Lagen der Decke, die maßgebende zuerst – jede abhängige Größe wird je Lesart ausgewertet
    const decken = deckenLesarten(lage({ st, e }), geschosse.slice(idx + 1).map(lage), { hoechste, dach, aufbau, flach: samples.some((s) => s.flach), licht: lichtMoeglich });
    kleinsteLichte.set(st.id, Math.min(...decken.flatMap((d) => d.raum.map((x) => x.licht))));
    const gel = gelaendeVon(gr);
    // Geschoss darunter: alle Geschosse unmittelbar unter diesem Grundriss (nebeneinanderliegende zählen zusammen, auch mit
    // Höhenversatz); was selbst schon unter einem davon liegt, ist nicht mehr das Geschoss darunter
    const tiefer = geschosse.filter((x) => e - x.e >= GESCHOSSHOCH && uebereinander(gr, grundrissR.get(x.st.id)!));
    // auch ein niedriger Keller, den das Geschoss dicht darüber unter diesem Grundriss ganz überdeckt, ist nicht unmittelbar darunter
    const verdeckt = (x: (typeof geschosse)[number]) => {
      const dazwischen = geschosse.filter((y) => y.e > x.e + 1e-6 && y.e - x.e < GESCHOSSHOCH && e - y.e >= GESCHOSSHOCH);
      return dazwischen.length > 0 && deckungVon(intersectMP(gr, grundrissR.get(x.st.id)!), unionMP(...dazwischen.map((y) => grundrissR.get(y.st.id)!))) >= GANZ_UEBERDECKT;
    };
    const unten = tiefer.filter((x) => !verdeckt(x) && !tiefer.some((y) => y.e - x.e >= GESCHOSSHOCH && uebereinander(grundrissR.get(x.st.id)!, grundrissR.get(y.st.id)!)));
    // Anteil der Rasterpunkte mit der geforderten Höhe, je Raumhöhe einmal gezählt
    const gezaehlt = new Map<string, number>();
    const rasterAnteil = (soll: number, licht: boolean, raum: Raumhoehe) => {
      const schluessel = [soll, licht, raum.h, raum.licht].join('|');
      const da = gezaehlt.get(schluessel);
      if (da !== undefined) return da;
      const hoehe = (s: Probe) => (s.flach ? s.h - st.hoehe + (licht ? raum.licht : raum.h) : licht ? s.h - aufbau : s.h);
      const v = samples.length ? samples.filter((s) => hoehe(s) >= soll - 1e-9).length / samples.length : 0;
      gezaehlt.set(schluessel, v);
      return v;
    };
    // Einstufung für eine Lesart: welche Geschosse unter diesem liegen, wo die Decke liegt, wie hoch der Raum darunter ist
    // und ob das Geschoss darunter oberirdisch ist
    const einstufen = (unten: typeof geschosse, { z: decke, darueber }: Decke, raum: Raumhoehe, istOberirdisch: (id: string) => boolean = oberirdischNachPruefung): Einstufungsergebnis => {
      const anteilVon = (soll: number, licht: boolean, bezug: number) => {
        // Anteil der Rasterpunkte × Außenmaß-Fläche: Die Rasterfläche selbst weicht am Rand ab (sonst z. B. 100,4 %)
        const hoch = rasterAnteil(soll, licht, raum) * A;
        return { hoch, anteil: bezug > 0 ? hoch / bezug : 0 };
      };
      const ueber = decke - gel.mittel;
      const darunter = !unten.length ? A : areaMP(unionMP(...unten.map((x) => grundrissR.get(x.st.id)!)));
      // Staffelgeschoss (BauO NW 1984/1995, BauO NRW 2000): nur das oberste Geschoss, zurückgesetzt gegenüber einem
      // oberirdischen Geschoss darunter – ein EG über größerem Keller bzw. Tiefgarage ist keins
      const untenOberirdisch = unten.length > 0 && unten.every((x) => istOberirdisch(x.st.id));
      const staffel = !darueber && untenOberirdisch && A < darunter - 1 && !schraeg;
      if (re.bauo === 'nrw2019') {
        const ob = ueber > 1.6;
        const { hoch, anteil } = anteilVon(2.3, true, darunter);
        return {
          gelaende: gel,
          ueberGelaende: ueber,
          oberirdisch: ob,
          anteil,
          anteilSoll: 0.75,
          hoeheSoll: 2.3,
          licht: true,
          bezug: 'darunter',
          flaecheHoch: hoch,
          flaeche: A,
          bezugsflaeche: darunter,
          decke,
          raum,
          vg: ob && anteil > 0.75,
          begruendung: !ob
            ? `Decke im Mittel ${fmtM(ueber)} über Gelände (≤ 1,60 m): kein oberirdisches Geschoss`
            : `lichte Höhe ≥ 2,30 m auf ${pctNah(anteil, 0.75)} der Grundfläche des Geschosses darunter (mehr als 75 % gefordert)`,
        };
      } else if (re.bauo === 'nw1985') {
        const ob = ueber > 1.6;
        const bezug = staffel ? darunter : A;
        const soll = staffel ? 2 / 3 : schraeg ? 0.75 : 0;
        const { hoch, anteil } = anteilVon(2.3, false, bezug);
        const vgHoehe = soll === 0 ? rasterAnteil(2.3, false, raum) === 1 : anteil > soll;
        return {
          gelaende: gel,
          ueberGelaende: ueber,
          oberirdisch: ob,
          anteil,
          anteilSoll: soll,
          hoeheSoll: 2.3,
          licht: false,
          bezug: staffel ? 'darunter' : 'eigene',
          flaecheHoch: hoch,
          flaeche: A,
          bezugsflaeche: bezug,
          decke,
          raum,
          vg: ob && vgHoehe,
          begruendung: !ob
            ? `Decke im Mittel ${fmtM(ueber)} über Gelände (≤ 1,60 m)`
            : staffel
              ? `Staffelgeschoss: Höhe ≥ 2,30 m (bis OK Dachhaut/Fußboden darüber) auf ${pctNah(anteil, 2 / 3)} der Grundfläche darunter (mehr als zwei Drittel gefordert)`
              : schraeg
                ? `geneigte Dachflächen: Höhe ≥ 2,30 m bis OK Dachhaut auf ${pctNah(anteil, 0.75)} der eigenen Grundfläche (mehr als drei Viertel gefordert)`
                : `Geschosshöhe ${vgHoehe ? '≥' : '<'} 2,30 m`,
        };
      } else {
        // BauO NW 1962/1970: „vollständig über der festgelegten Geländeoberfläche“ – auch am höchsten Punkt des Geländes
        const vollUeber = e >= gel.max - 0.005;
        const soll = schraeg || m.einfamilienhaus ? 2.3 : 2.5;
        const { hoch, anteil } = anteilVon(soll, true, A);
        // Kellergeschoss: BauO NW 1970 „im Lichten“ (bis UK Decke = OK Decke − Decken-/Dachaufbau), davor bis OK Decke
        const ueberKeller = kellerImLichten ? ueber - aufbau : ueber;
        const keller = !vollUeber && ueberKeller > 1.4;
        return {
          gelaende: gel,
          ueberGelaende: ueber,
          oberirdisch: vollUeber,
          anteil,
          anteilSoll: 2 / 3,
          hoeheSoll: soll,
          licht: true,
          bezug: 'eigene',
          flaecheHoch: hoch,
          flaeche: A,
          bezugsflaeche: A,
          decke,
          raum,
          vg: vollUeber ? anteil >= 2 / 3 - 1e-9 : keller,
          begruendung: vollUeber
            ? `lichte Höhe ≥ ${fmtM(soll)} auf ${pctNah(anteil, 2 / 3)} der eigenen Grundfläche (mindestens zwei Drittel gefordert)`
            : keller
              ? `Kellergeschoss ragt im Mittel ${fmtM(ueberKeller)} ${kellerImLichten ? 'im Lichten ' : ''}über Gelände (mehr als 1,40 m): wird angerechnet`
              : `nicht vollständig über der Geländeoberfläche (Fußboden ${fmtM(e - gel.max)} unter dem höchsten Geländepunkt), ${kellerImLichten ? `im Lichten ${fmtM(ueberKeller)}` : `Decke im Mittel ${fmtM(ueber)}`} darüber: kein Vollgeschoss`,
        };
      }
    };
    let p = einstufen(unten, decken[0], decken[0].raum[0]);
    const vgAuto = p.vg;
    // andere Lesarten bei nur teilweiser Überdeckung: Sie dürfen das Ergebnis nicht ändern, sonst ist es offen
    const teilweise = geschosse
      .filter((x) => e - x.e >= GESCHOSSHOCH)
      .map((x) => ({ x, flaeche: areaMP(intersectMP(gr, grundrissR.get(x.st.id)!)) }))
      .filter((k) => k.flaeche > UEBERDECKUNG_MIN);
    const kandidaten = teilweise.filter(
      ({ x }) => !verdeckt(x) && !teilweise.some(({ x: y }) => y.e - x.e >= GESCHOSSHOCH && ueberdeckung(grundrissR.get(x.st.id)!, grundrissR.get(y.st.id)!) >= UEBERWIEGEND),
    );
    const groesste = Math.max(0, ...kandidaten.map((k) => k.flaeche));
    const untenLesarten = [unten, ...kandidaten.filter((k) => k.flaeche >= UEBERWIEGEND * groesste).map((k) => [k.x]), ...(kandidaten.length ? [kandidaten.map((k) => k.x)] : [])];
    // Ob ein nicht oberirdisches Geschoss darunter (Keller, Tiefgarage) als Bezugsfläche zählt, ist offen, wenn dieses
    // Geschoss nur deshalb kein Vollgeschoss ist (§ 2 Abs. 6 BauO NRW 2018) – ein Staffelgeschoss über einem oberirdischen
    // Geschoss ist dagegen eindeutig
    // hängt es für ein Geschoss darunter selbst von der Lage seiner Decke ab, ob es oberirdisch ist, gelten beide Fälle
    const faelle = unten.some((x) => oberirdischOffen.has(x.st.id))
      ? [true, false].map((fall) => (id: string) => (oberirdischOffen.has(id) ? fall : oberirdischNachPruefung(id)))
      : [oberirdischNachPruefung];
    const ohneKeller =
      re.bauo === 'nrw2019' && !p.vg
        ? faelle.flatMap((fall) => {
            const ohne = unten.filter((x) => fall(x.st.id));
            return ohne.length < unten.length ? decken.flatMap((d) => d.raum.map((raum) => einstufen(ohne, d, raum, fall))) : [];
          })
        : [];
    const uebrige = decken.flatMap((d) => d.raum.flatMap((raum) => faelle.flatMap((fall) => untenLesarten.map((u) => einstufen(u, d, raum, fall)))));
    // zuerst, was sich nur in der Raumhöhe unterscheidet: Kippt schon sie das Ergebnis, ist die eingetragene Höhe der Grund
    const nurHoehe = decken[0].raum.slice(1).map((raum) => einstufen(unten, decken[0], raum));
    const lesarten = [...nurHoehe, ...uebrige, ...ohneKeller];
    const andere = lesarten.find((x) => x.vg !== p.vg);
    const bezugUnklar = st.vollgeschoss === undefined && !!andere;
    const nurWegenKeller = bezugUnklar && ohneKeller.includes(andere!);
    if (bezugUnklar) {
      const [ja, nein] = p.vg ? [p, andere!] : [andere!, p];
      const raumOffen = ja.raum !== nein.raum && (Math.abs(ja.decke - nein.decke) <= 0.005 ? Math.abs(ja.bezugsflaeche - nein.bezugsflaeche) <= 0.005 : ja.oberirdisch && nein.oberirdisch);
      const lesart = (x: Einstufungsergebnis) =>
        [
          Math.abs(ja.bezugsflaeche - nein.bezugsflaeche) > 0.005 && `Bezugsfläche ${fmtA(x.bezugsflaeche)}: ${pctNah(x.anteil, x.anteilSoll)}`,
          Math.abs(ja.decke - nein.decke) > 0.005 && `Decke ${fmtM(x.ueberGelaende)} über Gelände`,
          raumOffen && `${x.licht ? 'lichte Höhe' : 'Höhe'} ${fmtM(x.licht ? x.raum.licht : x.raum.h)}`,
        ]
          .filter(Boolean)
          .join(', ') || x.begruendung;
      // offen ist nur, wo die Decke liegt
      const deckeOffen = Math.abs(ja.decke - nein.decke) > 0.005;
      const bei = (x: Einstufungsergebnis) => decken.find((d) => Math.abs(d.z - x.decke) < 0.005);
      const dicht = deckeOffen ? decken.find((d) => d.art === 'dicht') : undefined;
      const hoch = deckeOffen ? [bei(ja), bei(nein)].find((d) => d?.art === 'geschoss') : undefined;
      const grund = nurWegenKeller
        ? 'das Geschoss darunter größer und nicht oberirdisch ist'
        : dicht && hoch
          ? `„${dicht.an!.name}“ dicht darüber nur einen Teil überdeckt und die Decke dort oder an „${hoch.an!.name}“ liegen kann`
          : deckeOffen
            ? `die Lage der Decke nicht eindeutig ist (über Gelände: ${deckenText(decken, gel.mittel, fmtM)})`
            : raumOffen
              ? !bei(ja)?.an
                ? `ohne Fußboden darüber nicht feststeht, ob die eingetragene Höhe (${fmtM(st.hoehe)}) bis Oberkante oder Unterkante Decke reicht`
                : `die eingetragene Höhe (${fmtM(st.hoehe)}) nicht dem Abstand zum Fußboden von „${bei(ja)!.an!.name}“ (${fmtM(ja.decke - e)}) entspricht`
              : 'Geschosse nur teilweise übereinanderliegen';
      p.begruendung = `Einstufung offen, weil ${grund}: Vollgeschoss (${lesart(ja)}) oder kein Vollgeschoss (${lesart(nein)})`;
      p.vg = false;
    }
    if (st.vollgeschoss !== true && (nurWegenKeller || !bezugUnklar) && re.bauo === 'nrw2019' && p.oberirdisch && !p.vg && A > 0 && (nurWegenKeller ? andere! : p).flaecheHoch / A > 0.75)
      // kein Vollgeschoss nur, weil das Geschoss darunter größer ist (z. B. EG über Tiefgarage)?
      hinweise.push({
        text: `${st.name}: kein Vollgeschoss nur wegen der größeren Grundfläche des Geschosses darunter (${fmtA(p.bezugsflaeche)} gegenüber ${fmtA(A)}); auf die eigene Grundfläche bezogen ${pct((nurWegenKeller ? andere! : p).flaecheHoch / A)}. Ob der Bezug auf ein größeres Geschoss darunter (z. B. Keller, Tiefgarage) so gemeint ist, mit der Bauaufsicht klären (§ 2 Abs. 6 BauO NRW 2018).${nurWegenKeller ? ' GF und Zahl der Vollgeschosse gelten ohne das Geschoss, die Spanne mit ihm.' : ''}`,
        art: 'sachlich',
      });
    if (nurWegenKeller) nurKeller.add(st.id);
    if (bezugUnklar && !nurWegenKeller && Math.abs(andere!.decke - p.decke) > 0.005) deckeEntscheidet.add(st.id);
    if (bezugUnklar && nurHoehe.includes(andere!)) (andere!.raum.art === 'licht' && decken[0].an === undefined ? lichtEntscheidet : hoeheEntscheidet).add(st.id);
    // gespeicherte Höhe = Versatz zu einem Geschoss, das nicht (überwiegend) über diesem liegt – gemessen an DIESEM Grundriss:
    // Eine Galerie oder ein Podest über einem Teil sagt nichts über die Höhe des übrigen Geschosses
    const imVersatz = geschosse.filter((x) => x.e > e + 1e-6 && Math.abs(x.e - e - st.hoehe) < 0.02);
    const imVersatzDeckung = imVersatz.length
      ? deckungVon(grundriss.get(st.id)!, unionMP(...geschosse.filter((x) => x.e > e + 1e-6 && x.e - e < st.hoehe + 0.02).map((x) => grundriss.get(x.st.id)!)))
      : 0;
    // überwiegend, aber nicht ganz überdeckt (große Galerie, Teil-OG): nur fraglich, wenn das Geschoss allein der Höhe wegen nicht zählt
    const hoeheReicht = st.hoehe - (p.licht ? aufbau : 0) >= p.hoeheSoll - 1e-9;
    const versatzPasst = imVersatzDeckung >= GANZ_UEBERDECKT || (imVersatzDeckung >= UEBERWIEGEND && st.hoehe >= GESCHOSSHOCH - 1e-6 && (p.vg || hoeheReicht || !p.oberirdisch));
    // auf einem nicht oberirdischen Geschoss steht nur ein kleineres (Haus auf Tiefgarage): Die Höhe entscheidet dort nichts
    const kannZaehlen = p.oberirdisch || p.vg || e + ueblicheHoehe - gel.mittel > 1.4;
    const traegt = imVersatz.some((x) => ueberdeckung(grundriss.get(st.id)!, grundriss.get(x.st.id)!) >= UEBERWIEGEND);
    const gedeckt = decken[0].an !== undefined;
    // Umrisse mit Dach oder eigener Höhe brauchen die Geschosshöhe nur für die Lage der Decke zum Gelände
    const eigeneHoehen = outlinesOf(st).every((o) => o.subtract || o.umschliessung === 'S' || !!o.dach || o.hoehe !== undefined);
    if (st.hoehe < ueblicheHoehe - 1e-6 && imVersatz.length && !versatzPasst && (kannZaehlen || !traegt) && (!eigeneHoehen || (!gedeckt && !p.vg && !p.oberirdisch))) hoeheFraglich.add(st.id);
    // Hauptanlage (§ 19 BauNVO): Liegt die Decke in jeder Lesart über Gelände, in keiner oder nur in einzelnen? Ist die Höhe nur ein
    // Versatz, kommt die übliche Geschosshöhe dazu
    const zumGelaende: Decke[] = hoeheFraglich.has(st.id) ? [...decken, { z: e + ueblicheHoehe, art: 'ueblich', darueber: false, raum: decken[0].raum }] : decken;
    const ueberGel = (d: Decke) => d.z - gel.mittel > 1e-6;
    const wechselt = (pred: (d: Decke) => boolean, ds = decken) => ds.some(pred) && !ds.every(pred);
    const oberirdischWechselt = re.bauo !== 'nw1962' && wechselt((d) => d.z - gel.mittel > 1.6);
    // Baumasse: Höhe je Lesart. Ein Dach zählt vereinfacht mit der Geschosshöhe, eigene Höhen flacher Umrisse im Mittel
    const nurFlach = !outlinesOf(st).some((o) => !o.subtract && o.umschliessung !== 'S' && !!o.dach);
    const fuerBaumasse = zumGelaende.filter((d) => !d.nurTeil && (d.art !== 'dach' || nurFlach));
    const hoehen = fuerBaumasse.map((d) => (d.art === 'dach' ? samples.reduce((a, s) => a + s.h, 0) / samples.length : d.z - e));
    const hoeheVonBis = [Math.min(...hoehen), Math.max(...hoehen)];
    const baumasseWechselt = m.bmz !== undefined && hoeheVonBis[1] - hoeheVonBis[0] > 0.005;
    // Ohne Fußboden darüber kann die eingetragene Höhe eine lichte sein; die Decke liegt dann um den Aufbau höher
    const lichteLesart = Math.max(0, ...fuerBaumasse.filter((d) => !d.an && d.art !== 'dach').flatMap((d) => d.raum.filter((x) => x.art === 'licht').map((x) => x.h)));
    // Nur mit dieser Lesart ein Vollgeschoss: Dann gehört die höhere Decke zur Baumasse
    if (lichteLesart > hoeheVonBis[1] && !vgAuto && nurHoehe.some((x) => x.vg && x.raum.art === 'licht')) hoeheVonBis[1] = lichteLesart;
    else if (lichteLesart > hoeheVonBis[1] && st.vollgeschoss === undefined) bisOberkante.set(st.id, lichteLesart - hoeheVonBis[1]);
    // Festlegung von Hand entscheidet alle Größen: „ja“ nach der höchsten Lesart, „nein“ nach der niedrigen
    let massgebend = zumGelaende;
    if (st.vollgeschoss !== undefined) {
      const d = deckeVonHand(st.vollgeschoss, decken);
      const raum = d.raum.reduce((a, b) => (b.licht > a.licht === st.vollgeschoss ? b : a));
      const offen = wechselt(ueberGel, zumGelaende) || oberirdischWechselt || !!andere || (st.vollgeschoss && baumasseWechselt);
      massgebend = [st.vollgeschoss ? deckeVonHand(true, zumGelaende) : d];
      if (decken.length > 1 || d.raum.length > 1) p = einstufen(unten, d, raum);
      if (offen && zumGelaende.length > 1) p.begruendung += `; Decke über Gelände nach der Festlegung von Hand: ${deckenText(massgebend, gel.mittel, fmtM)}`;
    }
    if (st.vollgeschoss === false && decken.some((x) => x.art === 'dicht')) hoeheGeklaert.add(st.id);
    const hauptOffen = wechselt(ueberGel, massgebend);
    if (massgebend.every(ueberGel)) hauptSicher.add(st.id);
    else if (hauptOffen) hauptMoeglich.set(st.id, massgebend);
    if (oberirdischWechselt && st.vollgeschoss === undefined) oberirdischOffen.add(st.id);
    const { vg, decke: _d, raum: _r, ...rest } = p;
    pruefungen.push({
      ...rest,
      storeyId: st.id,
      name: st.name,
      automatisch: st.vollgeschoss === undefined,
      vollgeschoss: st.vollgeschoss ?? vg,
      vollgeschossAuto: vgAuto && !andere,
      hoeheUnklar: (st.vollgeschoss === undefined && hoeheFraglich.has(st.id)) || undefined,
      bezugUnklar: bezugUnklar || undefined,
      autoOffen: !!andere || (!vgAuto && hoeheFraglich.has(st.id)) || undefined,
      hauptanlageOffen: undefined, // unten, sobald die sichere Hauptanlage feststeht
    });
    if (st.vollgeschoss) vollHoehen.set(st.id, { von: hoeheVonBis[1], bis: hoeheVonBis[1] });
    else if (st.vollgeschoss === undefined && vg) vollHoehen.set(st.id, { von: hoeheVonBis[0], bis: hoeheVonBis[1] });
    else if (st.vollgeschoss === undefined && !st.shapes.some((s) => s.kind === 'room' && !s.subtract)) {
      const lichte = Math.max(...decken.flatMap((d) => d.raum.map((x) => x.licht)), ...samples.filter((s) => !s.flach).map((s) => s.h - aufbau));
      const noetig = aufenthaltAnforderung(re.bauo, { dachraumOderKeller: true, kleinesWohngebaeude: !!m.einfamilienhaus }).hoehe;
      if (lichte >= noetig - 1e-9 && zumGelaende.some(ueberGel)) ohneRaeume.add(st.id);
    }
    // Baumasse je Lesart: der kleinste Wert gilt, der Rest steht in der Spanne
    if (st.vollgeschoss === undefined && vg && baumasseWechselt) {
      const pr = pruefungen[pruefungen.length - 1];
      pr.baumasseHoeheOffen = true;
      pr.begruendung += `; Höhe für die Baumasse offen, Decke über Gelände: ${deckenText(fuerBaumasse, gel.mittel, fmtM)}`;
    }
    if (!vollHoehen.has(st.id)) uebrigeHoehen.set(st.id, { von: hoeheVonBis[0], bis: hoeheVonBis[1], offen: einstufungOffen(pruefungen[pruefungen.length - 1]) });
  });
  // Lage zum Gelände offen: nur, wo das Geschoss über die sichere Hauptanlage hinausragt – sonst ändert sie nichts
  const sicherMP = unionMP(...geschosse.filter(({ st }) => hauptSicher.has(st.id)).map(({ st }) => geschossFlaeche(st, false, true)));
  for (const pr of pruefungen) {
    const decken = hauptMoeglich.get(pr.storeyId);
    if (!decken) continue;
    if (areaMP(diffMP(grundriss.get(pr.storeyId)!, sicherMP)) <= 0.005) {
      hauptMoeglich.delete(pr.storeyId);
      continue;
    }
    pr.hauptanlageOffen = true;
    pr.begruendung += `; Lage zum Gelände offen, Decke über Gelände: ${deckenText(decken, pr.gelaende.mittel, fmtM)}`;
  }
  const unklar = pruefungen.filter(einstufungOffen);
  const hoeheVon = (x: VollgeschossPruefung) => `${x.name} (${fmtM(project.storeys.find((s) => s.id === x.storeyId)!.hoehe)})`;
  const ohneHoehe = unklar.filter((x) => x.hoeheUnklar);
  if (ohneHoehe.length)
    hinweise.push({
      text: `Geschosshöhe unklar: ${ohneHoehe.map(hoeheVon).join(', ')} – die Höhe entspricht nur dem Versatz zu einem Geschoss daneben oder über einem Teil des Grundrisses. Ob es Vollgeschosse sind, ist zu prüfen; GF und Zahl der Vollgeschosse gelten ohne sie.`,
      art: 'sachlich',
      tipp: 'IFC-Modell erneut einlesen („IFC aktualisieren …“), die Geschosshöhe in QUADRIO eintragen oder das Geschoss von Hand einstufen.',
    });
  // eingestuft, aber die Höhe bleibt falsch: Baumasse und Lage zum Gelände hängen daran
  const hoeheOffen = pruefungen.filter((x) => hoeheFraglich.has(x.storeyId) && !hoeheGeklaert.has(x.storeyId) && !ohneHoehe.includes(x));
  if (hoeheOffen.length)
    hinweise.push({
      text: `Geschosshöhe prüfen: ${hoeheOffen.map(hoeheVon).join(', ')} – die Höhe entspricht nur dem Versatz zu einem Geschoss daneben oder über einem Teil des Grundrisses; Baumasse und Lage zum Gelände sind damit unsicher.`,
      art: 'sachlich',
      tipp: 'IFC-Modell erneut einlesen („IFC aktualisieren …“) oder die Geschosshöhe in QUADRIO eintragen.',
    });
  const ohneBezug = unklar.filter((x) => x.bezugUnklar && !nurKeller.has(x.storeyId));
  const nichtEindeutig = (xs: VollgeschossPruefung[], grund: string, tipp = 'Danach das Geschoss von Hand einstufen.') => {
    if (!xs.length) return;
    hinweise.push({
      text: `Vollgeschoss nicht eindeutig: ${xs.map((x) => x.name).join(', ')} – ${grund}. GF und Zahl der Vollgeschosse gelten ohne sie, die Spanne mit ihnen; mit der Bauaufsicht klären.`,
      art: 'sachlich',
      tipp,
    });
  };
  nichtEindeutig(
    ohneBezug.filter((x) => !deckeEntscheidet.has(x.storeyId) && !hoeheEntscheidet.has(x.storeyId) && !lichtEntscheidet.has(x.storeyId)),
    'Geschosse liegen nur teilweise übereinander, und je nachdem, welche als darunter- bzw. darüberliegend gelten, ist es ein Vollgeschoss oder nicht',
  );
  nichtEindeutig(
    ohneBezug.filter((x) => deckeEntscheidet.has(x.storeyId)),
    'die Lage der Decke ergibt sich nicht eindeutig aus Fußböden und Geschosshöhe (Begründung am Geschoss), und je nach Lage ist es ein Vollgeschoss oder nicht',
  );
  nichtEindeutig(
    ohneBezug.filter((x) => hoeheEntscheidet.has(x.storeyId)),
    'die eingetragene Geschosshöhe weicht vom Abstand der Fußböden ab (etwa als lichte Höhe eingetragen), und je nachdem, welche Höhe gilt, ist es ein Vollgeschoss oder nicht',
    'Die Geschosshöhe (Fußboden bis Fußboden) in QUADRIO berichtigen oder das Geschoss von Hand einstufen.',
  );
  nichtEindeutig(
    ohneBezug.filter((x) => lichtEntscheidet.has(x.storeyId)),
    'ohne Fußboden darüber steht nicht fest, ob die eingetragene Höhe bis Oberkante oder nur bis Unterkante Decke reicht (IFC-Modelle: Wände oft nur bis unter das Flachdach), und je nachdem ist es ein Vollgeschoss oder nicht',
    'Die Geschosshöhe bis Oberkante Decke in QUADRIO eintragen oder das Geschoss von Hand einstufen.',
  );
  const baumasseOffene = pruefungen.filter((x) => x.baumasseHoeheOffen && !hoeheOffen.includes(x));
  if (baumasseOffene.length)
    hinweise.push({
      text: `Baumasse nicht eindeutig: ${baumasseOffene.map((x) => x.name).join(', ')} – die Lage der Decke ergibt sich nicht eindeutig aus Fußböden und Geschosshöhe (Begründung am Geschoss). Gerechnet ist mit der niedrigsten Lage, die Spanne reicht bis zur höchsten.`,
      art: 'sachlich',
      tipp: 'Geschosshöhe in QUADRIO berichtigen oder das Vollgeschoss von Hand festlegen: „ja (von Hand)“ rechnet mit der höchsten Lage.',
    });
  const unterGelaende = pruefungen.filter((x) => !x.automatisch && x.vollgeschoss && !hauptSicher.has(x.storeyId) && !hauptMoeglich.has(x.storeyId));
  if (unterGelaende.length)
    hinweise.push({
      text: `Von Hand als Vollgeschoss festgelegt, die Decke liegt aber nicht über Gelände: ${unterGelaende.map((x) => x.name).join(', ')}. Zur Geschossfläche zählt das Geschoss, zur Hauptanlage nicht; Geländeoberfläche und Höhen prüfen.`,
      art: 'sachlich',
    });
  if (re.bauo === 'nw1962')
    hinweise.push({
      text: 'BauO NW 1962/1970: Geschosse mit mehr als 1,80 m lichter Höhe unterhalb der Traufenoberkante und Garagengeschosse (> 2,00 m über Gelände) werden nicht automatisch angerechnet.',
      art: 'bedienung',
      tipp: 'Bei Bedarf je Geschoss festlegen.',
    });

  // Hauptanlage: Geschosse, deren Decke über dem Gelände liegt (nicht vollständig unter Gelände); vor 1990 ohne Balkone usw. (1968/77)
  const unterirdischAnr = anrechnung('unterirdisch', re.baunvo, m.einstufung, m.gebietsart);
  const flaechenFuer = (oberirdisch: ReadonlySet<string>): LageplanSatz => {
    const hauptTeile = geschosse.filter(({ st }) => oberirdisch.has(st.id)).map(({ st }) => geschossFlaeche(st, re.baunvo === '1968', true));
    const haupt = unionMP(...hauptTeile);
    const hauptR = unionMP(...geschosse.filter(({ st }) => oberirdisch.has(st.id)).map(({ st }) => geschossFlaeche(st, true, true)));
    // Gebäudeteile als Garage/Carport bzw. Nebenanlage (aus der IFC): Anlagen statt Hauptanlage
    const anlagenUmrisse = geschosse.filter(({ st }) => oberirdisch.has(st.id)).flatMap(({ st }) => outlinesOf(st).filter((o) => o.anlage && !o.subtract && o.points.length >= 3));
    const anlagenMP = diffMP(unionAll(anlagenUmrisse.map((o) => o.points)), haupt);
    const gebaeude = unionMP(haupt, anlagenMP);
    const unterirdisch = diffMP(unionMP(...geschosse.filter(({ st }) => !oberirdisch.has(st.id)).map(({ st }) => grundriss.get(st.id)!)), gebaeude);

    // Lageplan-Flächen
    const posten: LageplanPosten[] = flaechen.map((f) => {
      const mp = unionAll([f.points]);
      return {
        id: f.id,
        name: f.name,
        nutzung: f.nutzung,
        versiegelung: f.versiegelung,
        flaeche: areaMP(mp),
        flaecheAussen: areaMP(diffMP(mp, haupt)),
        flaecheEindeutig: 0,
        eindeutig: [],
        ueberlagert: 0,
        angerechnet: 0,
        anrechnung: f.nachbar ? 'nein' : anrechnung(f.nutzung, re.baunvo, m.einstufung, m.gebietsart),
        regel: f.nachbar ? 'nein' : anrechnungRegel(f.nutzung, re.baunvo, m.gebietsart),
        nachbar: !!f.nachbar,
      };
    });
    // gekennzeichnete Gebäudeteile wie Lageplan-Flächen ihrer Nutzung (vor den Lageplan-Flächen)
    const anlagenPosten: LageplanPosten[] = anlagenUmrisse.map((o) => {
      const nutzung: LageplanNutzung = o.anlage === 'garage' ? 'garage' : 'nebenanlage';
      const mp = unionAll([o.points]);
      return {
        id: o.id,
        name: o.name && o.name !== 'BGF' ? o.name : o.anlage === 'garage' ? 'Garage (Gebäudeteil)' : 'Nebenanlage (Gebäudeteil)',
        nutzung,
        versiegelung: 'voll',
        flaeche: areaMP(mp),
        flaecheAussen: areaMP(diffMP(mp, haupt)),
        flaecheEindeutig: 0,
        eindeutig: [],
        ueberlagert: 0,
        angerechnet: 0,
        anrechnung: anrechnung(nutzung, re.baunvo, m.einstufung, m.gebietsart),
        regel: anrechnungRegel(nutzung, re.baunvo, m.gebietsart),
        nachbar: false,
        ausGebaeude: true,
        polygone: [o.points],
      };
    });
    posten.unshift(...anlagenPosten);
    // Überlagerungen eindeutig zuordnen: Flächen nach Rang der Anrechnung, gleiche Ränge in Listenfolge; Kellergeschosse
    // außerhalb der Hauptanlage (unterirdische Anlagen) reihen sich mit ihrer Anrechnung ein, hinter den Lageplan-Flächen
    const RANG: Record<Anrechnung, number> = { hauptanlage: 0, grz2: 1, garage01: 2, pruefen: 3, nein: 4 };
    type Eintrag = LageplanSatz['reihenfolge'][number];
    const keller: Eintrag | null =
      areaMP(unterirdisch) > 1e-6
        ? {
            mp: unterirdisch,
            name: 'Kellergeschoss',
            post: { anrechnung: unterirdischAnr, nachbar: false, flaecheAussen: areaMP(unterirdisch), flaecheEindeutig: 0, eindeutig: [], ueberlagert: 0 },
            i: flaechen.length + anlagenUmrisse.length,
          }
        : null;
    const quellen = [...anlagenUmrisse.map((o) => o.points), ...flaechen.map((f) => f.points)];
    const eintraege: Eintrag[] = [...quellen.map((pts, i) => ({ mp: unionAll([pts]), name: posten[i].name || 'Fläche', post: posten[i], i })), ...(keller ? [keller] : [])];
    const reihenfolge = eintraege.sort((a, b) => Number(a.post.nachbar) - Number(b.post.nachbar) || RANG[a.post.anrechnung] - RANG[b.post.anrechnung] || a.i - b.i);
    let belegt: MultiPolygon = haupt;
    const ueberlagerungen: Nachweis['ueberlagerungen'] = [];
    for (const e of reihenfolge) {
      const { mp, post } = e;
      const rest = diffMP(mp, belegt);
      post.eindeutig = rest;
      post.flaecheEindeutig = areaMP(rest);
      post.ueberlagert = Math.max(0, post.flaecheAussen - post.flaecheEindeutig);
      if (post.ueberlagert > 0.05 && !post.nachbar && e !== keller) {
        // mit welchen Flächen?
        for (const g of reihenfolge) {
          if (g === e) break;
          if (g.post.nachbar || g === keller) continue;
          const a = areaMP(intersectMP(diffMP(mp, haupt), g.mp));
          if (a > 0.05) ueberlagerungen.push({ a: g.name, b: e.name, flaeche: a });
        }
      }
      belegt = unionMP(belegt, mp);
    }
    return { haupt, hauptR, anlagenMP, gebaeude, posten, keller, reihenfolge, ueberlagerungen };
  };
  const stelleUeberlagerung = hinweise.length;

  // Grundstück: Projektdaten (Kataster) vor gezeichneter Grenze vor den erfassten Flächen
  const ausLageplanRoh = eigene.length ? areaMP(unionMP(unionAll(eigene.map((f) => f.points)), alleGeschosse)) : 0;
  const ausLageplan = ausLageplanRoh > 0 ? ausLageplanRoh : undefined;
  const grenzen = (project.lageplan?.grenze ?? []).filter((g) => g.points.length >= 3);
  const grenzeMP = unionAll(grenzen.map((g) => g.points));
  const ausGrenzeRoh = grenzen.length ? areaMP(grenzeMP) : undefined;
  const ausGrenze = ausGrenzeRoh !== undefined && ausGrenzeRoh > 0 ? ausGrenzeRoh : undefined;
  // 0 oder negativ (z. B. aus einer fremden Datei) gilt wie „nicht angegeben“
  const gEingabe = project.meta.grundstueck.flaeche;
  const gProjekt = gEingabe !== undefined && gEingabe > 0 ? gEingabe : undefined;
  const gBasis = gProjekt ?? ausGrenze ?? ausLageplan;
  // § 21a Abs. 2 BauNVO 1968/1977/1990: Anteile an Gemeinschaftsanlagen außerhalb des Baugrundstücks hinzurechnen (1962: keine Regel)
  const gemeinschaft = re.baunvo !== '1962' && gBasis !== undefined && (m.gemeinschaftsanlagen ?? 0) > 0 ? m.gemeinschaftsanlagen : undefined;
  const G = gBasis !== undefined ? gBasis + (gemeinschaft ?? 0) : undefined;
  if (re.baunvo !== '1962' && gBasis === undefined && (m.gemeinschaftsanlagen ?? 0) > 0)
    hinweise.push({ text: 'Anteil an Gemeinschaftsanlagen nicht berücksichtigt: Die Grundstücksfläche fehlt.', art: 'sachlich' });
  if (re.baunvo === '1962' && (m.gemeinschaftsanlagen ?? 0) > 0)
    hinweise.push({ text: 'Anteil an Gemeinschaftsanlagen nicht hinzugerechnet: Die BauNVO 1962 kennt keine Regel wie § 21a Abs. 2 der späteren Fassungen.', art: 'sachlich' });
  const grundstueck: Nachweis['grundstueck'] = {
    flaeche: G,
    basis: gBasis,
    gemeinschaftsanlagen: gemeinschaft,
    ausLageplan,
    grenze: ausGrenze,
    quelle: gProjekt !== undefined ? 'projektdaten' : ausGrenze !== undefined ? 'grenze' : ausLageplan !== undefined ? 'lageplan' : 'fehlt',
  };
  if (gProjekt !== undefined && ausGrenze !== undefined && Math.abs(gProjekt - ausGrenze) > Math.max(0.5, gProjekt * 0.005)) {
    hinweise.push({
      text: `Eingetragene Grundstücksfläche ${fmtA(gProjekt)}, gezeichnete Grenze ${fmtA(ausGrenze)} – maßgebend ist die eingetragene Fläche des Baugrundstücks im Bauland hinter der Straßenbegrenzungslinie (§ 19 Abs. 3 BauNVO).`,
      art: 'sachlich',
    });
  }
  if (G === undefined)
    hinweise.push({
      text: 'Grundstücksfläche fehlt: GRZ und GFZ lassen sich nicht berechnen.',
      art: 'sachlich',
      tipp: 'Im Feld „Grundstücksfläche [m²]“ in den Festsetzungen eintragen oder Lageplan-Flächen anlegen.',
      feld: 'grundstueck',
    });
  else if (ausGrenze === undefined && gProjekt !== undefined && ausLageplan !== undefined && Math.abs(gProjekt - ausLageplan) > Math.max(0.5, gProjekt * 0.005)) {
    hinweise.push({
      text: `Grundstücksfläche laut Projektdaten ${fmtA(gProjekt)}, Lageplan-Flächen mit Gebäude ${fmtA(ausLageplan)} – Lageplan unvollständig oder Flächen überlappen.`,
      art: 'sachlich',
    });
  }
  const grundstueckPolygone = grenzen.length ? ringsOf(grenzeMP) : eigene.length ? ringsOf(unionMP(unionAll(eigene.map((f) => f.points)), alleGeschosse)) : [];

  const kennzahlenFuer = ({ haupt, reihenfolge }: LageplanSatz) => {
    const hauptanlage = areaMP(haupt);
    // Grundfläche: Summe der eindeutigen Anteile (disjunkt) – Summen im Druck stimmen so exakt mit den Kennzahlen überein
    const alle = reihenfolge.map((e) => e.post);
    const summe = (pred: (a: Anrechnung) => boolean, nutzungen?: LageplanNutzung[]) =>
      alle.filter((x) => !x.nachbar && pred(x.anrechnung) && (!nutzungen || (x.nutzung && nutzungen.includes(x.nutzung)))).reduce((a, x) => a + x.flaecheEindeutig, 0);
    const offen = summe((a) => a === 'pruefen');
    const anyOffen = offen > 1e-6;
    // 1990: offene Terrassen und Wege rechnet ein Teil der Praxis der Hauptanlage zu (GRZ I) – auch dort als Spanne
    const offenGrz1 = re.baunvo === '1990' ? summe((a) => a === 'pruefen', ['terrasse', 'weg']) : 0;
    let grz: Kennzahl;
    let grz2: Kennzahl | undefined;
    let garagenFrei: number | undefined;
    /** Anteil der Garagenfläche „bis 0,1 frei“, der angerechnet wird (1962 außerhalb MK/GE/GI, 1968/77) */
    let garagenAnteil = 1;
    if (re.baunvo === '1990') {
      const ii = hauptanlage + summe((a) => a === 'grz2' || a === 'hauptanlage');
      // GRZ I: Hauptanlage und Flächen, die ihr zugerechnet werden (z. B. angebaute Terrasse, Einstufung „GRZ I“)
      const i = hauptanlage + summe((a) => a === 'hauptanlage');
      grz = kennzahl(i, G, m.grz, offenGrz1 > 1e-6 ? i + offenGrz1 : undefined);
      const grz2Max = m.grzIIMax ?? (m.grz !== undefined ? Math.max(m.grz, Math.min(1.5 * m.grz, 0.8)) : undefined);
      grz2 = kennzahl(ii, G, grz2Max, anyOffen ? ii + offen : undefined);
    } else {
      // § 19 Abs. 5 Satz 2 BauNVO 1962 bzw. § 21a Abs. 3 BauNVO 1968/77: Garagen bis 0,1 der Grundstücksfläche nicht angerechnet
      const garagen = summe((a) => a === 'garage01');
      // ohne Grundstücksfläche keine anrechnungsfreie Garagenfläche (die GRZ fehlt dann ohnehin)
      garagenFrei = G !== undefined ? Math.min(garagen, 0.1 * G) : 0;
      garagenAnteil = garagen > 1e-9 ? (garagen - garagenFrei) / garagen : 0;
      const flaeche = hauptanlage + summe((a) => a === 'hauptanlage') + garagen - garagenFrei;
      grz = kennzahl(flaeche, G, m.grz, anyOffen ? flaeche + offen : undefined);
    }
    return { hauptanlage, grz, grz2, garagenFrei, garagenAnteil, anyOffen, offenGrz1 };
  };
  // ohne und mit den Geschossen, deren Decke nur in einzelnen Lesarten über Gelände liegt: Der kleinere Wert gilt, der andere steht in
  // der Spanne (die Grundfläche wächst mit der Hauptanlage; kleiner wird sie nur, wenn dadurch Garagen anrechnungsfrei werden)
  const faelle = [flaechenFuer(hauptSicher), ...(hauptMoeglich.size ? [flaechenFuer(new Set([...hauptSicher, ...hauptMoeglich.keys()]))] : [])]
    .map((satz) => ({ satz, k: kennzahlenFuer(satz) }))
    .sort((x, y) => (Math.abs(x.k.grz.flaeche - y.k.grz.flaeche) > 1e-6 ? x.k.grz.flaeche - y.k.grz.flaeche : 0));
  const { haupt, anlagenMP, gebaeude, posten, keller, ueberlagerungen } = faelle[0].satz;
  const { hauptanlage, garagenFrei, garagenAnteil, anyOffen, offenGrz1 } = faelle[0].k;
  const spanne = (ks: Kennzahl[]): Kennzahl => {
    const [k] = ks;
    const bis = Math.max(...ks.map((x) => x.flaecheMitOffenen ?? x.flaeche));
    return kennzahl(k.flaeche, G, k.zulaessig, bis > k.flaeche + 1e-6 ? bis : undefined);
  };
  const grz = spanne(faelle.map((x) => x.k.grz));
  const grz2 = faelle[0].k.grz2 && spanne(faelle.map((x) => x.k.grz2!));
  if (hauptMoeglich.size && faelle.some((x) => Math.abs(x.k.grz.flaeche - grz.flaeche) > 0.005)) {
    const offene = pruefungen.filter((x) => hauptMoeglich.has(x.storeyId));
    const ausserhalb = Math.max(...faelle.map((x) => x.k.hauptanlage)) - hauptanlage;
    hinweise.push({
      text: `Hauptanlage nicht eindeutig: ${offene.map((x) => `${x.name} – Decke über Gelände: ${deckenText(hauptMoeglich.get(x.storeyId)!, x.gelaende.mittel, fmtM)}`).join('; ')}. Ein Geschoss, dessen Decke nicht über dem Gelände liegt, ist eine unterirdische Anlage und gehört nicht zur Hauptanlage${re.baunvo === '1990' ? ' (§ 19 Abs. 4 BauNVO)' : ''}. Die ${re.baunvo === '1990' ? 'GRZ I' : 'GRZ'} ist ohne und mit den ${fmtA(ausserhalb)} außerhalb der übrigen Hauptanlage angegeben.`,
      art: 'sachlich',
      tipp: 'Geschosshöhe in QUADRIO berichtigen oder das Geschoss unter „Vollgeschosse“ von Hand festlegen – auch wenn „nein (auto)“ dasteht: Mit „nein (von Hand)“ endet es am Fußboden dicht darüber.',
    });
  }
  if (ueberlagerungen.length) {
    hinweise.splice(stelleUeberlagerung, 0, {
      text: `Lageplan-Flächen überlagern sich (${ueberlagerungen.map((u) => `${u.b} mit ${u.a}: ${fmtA(u.flaeche)}`).join('; ')}). Gerechnet wird jede Stelle nur einmal – mit der Fläche, die stärker angerechnet wird.`,
      art: 'sachlich',
    });
  }
  // je Fläche: tatsächlich angerechnet
  const angerechnet = (x: { anrechnung: Anrechnung; flaecheEindeutig: number; nachbar: boolean }): { angerechnet: number; angerechnetBis?: number } =>
    x.nachbar || x.anrechnung === 'nein'
      ? { angerechnet: 0 }
      : x.anrechnung === 'pruefen'
        ? { angerechnet: 0, angerechnetBis: x.flaecheEindeutig }
        : x.anrechnung === 'garage01'
          ? { angerechnet: x.flaecheEindeutig * garagenAnteil }
          : { angerechnet: x.flaecheEindeutig };
  for (const x of posten) Object.assign(x, angerechnet(x));
  const unterirdischPosten: Nachweis['unterirdisch'] = keller ? { flaeche: keller.post.flaecheEindeutig, anrechnung: keller.post.anrechnung, ...angerechnet(keller.post) } : undefined;
  if (anyOffen)
    hinweise.push({
      text: `Einzelne Flächen sind nach der maßgebenden BauNVO-Fassung nicht eindeutig einzustufen („prüfen“). ${re.baunvo !== '1990' ? 'Die GRZ ist' : offenGrz1 > 1e-6 ? 'GRZ I und GRZ II sind' : 'Die GRZ II ist'} ohne und mit ihnen angegeben.`,
      art: 'sachlich',
      tipp: 'Die Einstufung lässt sich je Nutzung unter „Einstufung offener Fälle“ festlegen.',
    });

  // Geschossfläche
  // vor 1990, bzw. 1990 bei Festsetzung nach § 20 Abs. 3 Satz 2: Aufenthaltsräume in Nicht-Vollgeschossen zählen mit
  const vorher1990 = re.baunvo !== '1990' || !!m.aufenthaltNichtVollgeschoss;
  const wand = m.wandzuschlag ?? 0.25;
  // Räume der Nicht-Vollgeschosse nach Nutzung und lichter Höhe: vor 1990 für die Geschossfläche maßgebend, für die
  // Baumasse in jeder Fassung (§ 21 Abs. 2 Satz 2)
  const raeume: RaumPruefung[] =
    vorher1990 || m.bmz !== undefined
      ? geschosse.flatMap(({ st, e }) => {
          const pr = pruefungen.find((x) => x.storeyId === st.id)!;
          return pr.vollgeschoss ? [] : raeumePruefen(project, st, e, re.bauo, aufbau, !pr.oberirdisch && !oberirdischOffen.has(st.id), !!m.einfamilienhaus, kleinsteLichte.get(st.id)!);
        })
      : [];
  // Gebäudeteile in Vollgeschossen, die nicht zur Geschossfläche zählen: Nebenanlagen nach § 14 (§ 20 Abs. 4 BauNVO
  // 1990, § 20 Abs. 3 BauNVO 1962–1977) und Garagen, soweit nicht auf die Grundfläche angerechnet (§ 19 Abs. 5 BauNVO
  // 1962, § 21a Abs. 4 Nr. 2 BauNVO 1968/77) bzw. in den Abstandsflächen zulässig (§ 20 Abs. 4 BauNVO 1990), ganz bei
  // Festsetzung nach § 21a Abs. 4 Nr. 3 (1968/77/90)
  const garageAnr = anrechnung('garage', re.baunvo, m.einstufung, m.gebietsart);
  const garageGanz = !!m.garagenGfFrei && re.baunvo !== '1962';
  // offen ist ab 1968 auch, ob sie in den Abstandsflächen zulässig sind (§ 20 Abs. 3 i. V. m. § 19 Abs. 4 BauNVO 1968/77); die Wahl von Hand entscheidet
  /** Garagen neben dem Haus: günstige Lesart (zählen nicht) oder ungünstige (zählen, soweit auf die Grundfläche angerechnet) */
  const garageGuenstig = (fall: AnlagenFall, wahl = m.garagenAbstand) => (wahl ? wahl === 'frei' : fall.offenFrei);
  /** freier Anteil der Garagen neben dem Haus */
  const garageGfFrei = (fall: AnlagenFall, wahl = m.garagenAbstand): number => {
    if (garageGanz) return 1;
    const guenstig = garageGuenstig(fall, wahl);
    if (re.baunvo === '1990') return guenstig ? 1 : 0;
    if (garageAnr === 'garage01') return guenstig && re.baunvo === '1968' ? 1 : 1 - fall.anteil;
    return garageAnr === 'nein' || (garageAnr === 'pruefen' && guenstig) ? 1 : 0;
  };
  // Eine Garage oder ein Abstellraum unter dem OG ist Teil des Hauptgebäudes und keine Nebenanlage (BVerwG, 14.12.2017, 4 C 9.16);
  // nur die Festsetzung nach § 21a Abs. 4 Nr. 3 nimmt eine Garage auch dort heraus
  /** Geschosse geschosshoch darüber, ohne Balkone und ohne Anlagen */
  const hausUeber = new Map(geschosse.map(({ st, e }) => [st.id, unionMP(...geschosse.filter((x) => x.e - e >= GESCHOSSHOCH).map((x) => geschossFlaeche(x.st, true, true)))]));
  /** Grundriss der Geschossfläche und darin die nicht oder nur teilweise zählenden Anlagen */
  const anlagenVon = (st: Storey, fall: AnlagenFall, wahl = m.garagenAbstand) => {
    const r = grundrissR.get(st.id)!;
    const nurAnlagen = diffMP(r, geschossFlaeche(st, true, true));
    const nebenUmrisse = outlinesOf(st).filter((o) => o.anlage === 'nebenanlage' && !o.subtract);
    const neben = intersectMP(nurAnlagen, unionAll(nebenUmrisse.map((o) => o.points)));
    // sicher Teil des Hauses unter dem OG, vielleicht auch über einem anderen Geschoss der Hauptanlage (Tiefgarage, Keller)
    const haus = (guenstig: boolean) => unionMP(hausUeber.get(st.id)!, guenstig ? [] : fall.hauptR);
    return { r, neben: diffMP(neben, haus(fall.offenFrei)), garage: diffMP(nurAnlagen, neben, garageGanz ? [] : haus(garageGuenstig(fall, wahl))) };
  };
  // Der freie Teil kann schwanken (Lage der Hauptanlage offen, Anlage auf einer Tiefgarage, Garage in den Abstandsflächen): der größte gilt, der kleinste steht in der Spanne
  const vollOderOffen = geschosse.filter(({ st }) => pruefungen.some((x) => x.storeyId === st.id && (x.vollgeschoss || einstufungOffen(x))));
  const garageFreiIn = (fall: AnlagenFall, wahl = m.garagenAbstand) => vollOderOffen.reduce((a, { st }) => a + areaMP(anlagenVon(st, fall, wahl).garage), 0) * garageGfFrei(fall, wahl);
  const freieAnlagen = faelle
    .flatMap((x) => [true, false].map((offenFrei): AnlagenFall => ({ hauptR: x.satz.hauptR, anteil: x.k.garagenAnteil, offenFrei })))
    .map((fall) => {
      const neben = vollOderOffen.reduce((a, { st }) => a + areaMP(anlagenVon(st, fall).neben), 0);
      const garage = garageFreiIn(fall);
      return { fall, neben, garage, frei: neben + garage };
    })
    .sort((a, b) => b.frei - a.frei);
  const freiViel = freieAnlagen[0];
  const freiWenig = freieAnlagen[freieAnlagen.length - 1];
  const nebenSchwankt = freiViel.neben - freiWenig.neben > 1e-6;
  const garageSchwankt = freiViel.garage - freiWenig.garage > 1e-6;
  const freiSchwankt = nebenSchwankt || garageSchwankt;
  const garagenWaehlbar = freieAnlagen.some(({ fall }) => garageFreiIn(fall, 'frei') - garageFreiIn(fall, 'zaehlt') > 1e-6);
  if (nebenSchwankt)
    hinweise.push({
      text: `Nebenanlage über einem Geschoss der Hauptanlage (z. B. Tiefgarage, Keller), aber nicht unter dem Haus: Selbständig zählt sie nicht zur Geschossfläche${m.bmz !== undefined ? ' und Baumasse' : ''}, als Teil des Hauptgebäudes schon. Angegeben ist beides (${fmtA(freiViel.neben - freiWenig.neben)}).`,
      art: 'sachlich',
      tipp: 'Gehört der Gebäudeteil zum Haus, die Kennzeichnung „Nebenanlage“ entfernen.',
    });
  const gfUndBm = `Geschossfläche${m.bmz !== undefined ? ' und Baumasse' : ''}`;
  if (garageSchwankt)
    hinweise.push({
      text: `Garage neben dem Haus: ${
        re.baunvo === '1990'
          ? `Soweit sie in den Abstandsflächen zulässig ist (§ 20 Abs. 4 BauNVO, heute § 6 Abs. 8 BauO NRW) oder nach § 21a Abs. 4 BauNVO außer Betracht bleibt, zählt sie nicht zur ${gfUndBm}, sonst schon.`
          : re.baunvo === '1968'
            ? `Soweit sie nicht auf die Grundfläche angerechnet wird (§ 21a Abs. 3 und 4 BauNVO 1968/1977) oder in den Abstandsflächen zulässig ist (§ 20 Abs. 3; wegen § 21a Abs. 3 strittig, mit der Bauaufsicht klären), zählt sie nicht zur ${gfUndBm}, sonst schon.`
            : `Soweit sie nicht auf die Grundfläche angerechnet wird (§ 19 Abs. 5 BauNVO 1962; in MK, GE und GI nur bei Zulassung), zählt sie nicht zur ${gfUndBm}, sonst schon. Zu klären ist das auch über einer Tiefgarage.`
      } Angegeben ist beides (${fmtA(freiViel.garage - freiWenig.garage)}).`,
      art: 'sachlich',
      tipp: m.garagenAbstand ? undefined : 'Unter „Maß der baulichen Nutzung“ bei „Garagen neben dem Haus“ festlegen.',
    });
  if (garagenWaehlbar && m.garagenAbstand === 'zaehlt')
    hinweise.push({ text: `Von Hand festgelegt: Garagen neben dem Haus zählen zur ${gfUndBm}${re.baunvo === '1990' ? '' : ', soweit sie auf die Grundfläche angerechnet werden'}.`, art: 'sachlich' });
  let gfOhneNeben = 0;
  let gfOhneGarage = 0;
  const gfVollgeschoss = (st: Storey, fall = freiViel.fall) => {
    const { r, neben: nebenMP, garage: garageMP } = anlagenVon(st, fall);
    const neben = areaMP(nebenMP);
    const garage = areaMP(garageMP) * garageGfFrei(fall);
    return { flaeche: areaMP(r) - neben - garage, neben, garage };
  };
  const gfJeGeschoss: Nachweis['gfJeGeschoss'] = geschosse.map(({ st }) => {
    const pr = pruefungen.find((x) => x.storeyId === st.id)!;
    if (pr.vollgeschoss) {
      const { flaeche, neben, garage } = gfVollgeschoss(st);
      gfOhneNeben += neben;
      gfOhneGarage += garage;
      return { storeyId: st.id, name: st.name, flaeche, abzug: neben + garage > 1e-9 ? neben + garage : undefined, art: 'vollgeschoss' as const };
    }
    if (vorher1990) {
      const a = aufenthaltsFlaeche(
        st,
        grundriss.get(st.id)!,
        wand,
        raeume.filter((x) => x.storeyId === st.id),
      );
      if (a > 0) return { storeyId: st.id, name: st.name, flaeche: a, art: 'aufenthalt' as const };
    }
    return { storeyId: st.id, name: st.name, flaeche: 0, art: 'keine' as const };
  });
  const gf = gfJeGeschoss.reduce((a, x) => a + x.flaeche, 0);
  const gfAufenthalt = gfJeGeschoss.filter((x) => x.art === 'aufenthalt').reduce((a, x) => a + x.flaeche, 0);
  // Räume, die nach Nutzung Aufenthaltsräume sind, aber die lichte Höhe nicht erreichen: zum Aufenthalt bestimmt
  // (§ 2 Abs. 7 BauO NRW) – die GF wird ohne und mit ihnen angegeben (Spanne wie bei der GRZ)
  const zuPruefen = raeume.filter((r) => r.zuPruefen);
  const raeumeVon = (storeyId: string) => raeume.filter((x) => x.storeyId === storeyId);
  /** Fläche der Aufenthaltsräume eines Geschosses, wenn auch die zu prüfenden zählen */
  const flaecheMitZuPruefenden = (st: Storey) =>
    aufenthaltsFlaeche(
      st,
      grundriss.get(st.id)!,
      wand,
      raeumeVon(st.id).map((x) => (x.zuPruefen ? { ...x, ergebnis: 'ja' as const } : x)),
    );
  // Baumasse als vereinigte Körper: Vollgeschosse, dann die Aufenthaltsräume der übrigen Geschosse samt Treppenräumen,
  // Umfassungswänden und Decken (§ 21 Abs. 2 Satz 2 BauNVO). bis: höchste Lesart, offene Geschosse und zu prüfende Räume zählen
  // mit; mitAufbau: Höhen ohne Fußboden darüber reichen nur bis Unterkante Decke; ganz: diese Geschosse mit dem ganzen Grundriss
  const mitBmz = m.bmz !== undefined;
  const volumen = ({ bis = false, mitAufbau = false, ganz = new Set<string>() }) => {
    const lesart = bis ? 'bis' : 'von';
    // Nebenanlagen und freigestellte Garagen bleiben wie bei der GF außer Betracht (§ 21 Abs. 3, § 21a Abs. 4 BauNVO)
    const fall = (bis ? freiWenig : freiViel).fall;
    const koerper = geschosse.map(({ st, e }): Koerper & { voll: boolean } => {
      const u = uebrigeHoehen.get(st.id);
      const h = (u ?? vollHoehen.get(st.id)!)[lesart] + (mitAufbau ? (bisOberkante.get(st.id) ?? 0) : 0);
      if (!u || ganz.has(st.id) || (bis && u.offen)) {
        // ohne Balkone, Loggien und Terrassen (§ 21 Abs. 3 mit § 20 Abs. 4)
        const { r: mp, neben, garage } = anlagenVon(st, fall);
        const flaeche = (x: MultiPolygon) => areaMP(x) - areaMP(intersectMP(x, neben)) - areaMP(intersectMP(x, garage)) * garageGfFrei(fall);
        return { voll: true, id: st.id, e, h, mp, belegt: diffMP(mp, neben, ...(garageGfFrei(fall) > 0 ? [garage] : [])), flaeche };
      }
      const mp = grundriss.get(st.id)!;
      const pruefung = mitBmz ? raeumeVon(st.id).map((x) => (bis && x.zuPruefen ? { ...x, ergebnis: 'ja' as const } : x)) : [];
      const flaeche = (x: MultiPolygon) => aufenthaltsFlaeche(st, x, wand, pruefung);
      return { voll: false, id: st.id, e, h, mp, belegt: aufenthaltsUmriss(st, mp, wand, pruefung), flaeche };
    });
    // Räume zuletzt: ihr Anteil ist, was die Vollgeschosse nicht schon enthalten
    return baumassen([...koerper.filter((x) => x.voll), ...koerper.filter((x) => !x.voll)]);
  };
  const summe = (v: Map<string, number>, nur: (id: string) => boolean = () => true) => [...v].reduce((a, [id, x]) => (nur(id) ? a + x : a), 0);
  const vonJe = volumen({});
  const bisJe = mitBmz ? volumen({ bis: true }) : vonJe;
  const baumasse = summe(vonJe);
  // Raster der Raumflächen (5 cm): nie unter den unteren Wert
  const baumasseBis = Math.max(baumasse, summe(bisJe));
  /** ändert ein Raum auf „prüfen“ GF oder Baumasse (nicht, wenn er bei BauNVO 1990 ganz in einer Halle liegt)? */
  const raumInBaumasse = (r: RaumPruefung) => mitBmz && bisJe.get(r.storeyId)! - vonJe.get(r.storeyId)! > 0.005;
  const raeumeInSpanne = zuPruefen.some(raumInBaumasse);

  // Oberer Wert der GF: Geschosse mit offener Einstufung zählen nach Außenmaßen wie ein Vollgeschoss
  const obereFlaeche = (g: Nachweis['gfJeGeschoss'][number]): number => {
    const st = geschosse.find((x) => x.st.id === g.storeyId)!.st;
    if (g.art === 'vollgeschoss') return freiSchwankt ? gfVollgeschoss(st, freiWenig.fall).flaeche : g.flaeche;
    const mitRaeumen = vorher1990 && raeumeVon(st.id).some((x) => x.zuPruefen) ? flaecheMitZuPruefenden(st) : g.flaeche;
    return unklar.some((x) => x.storeyId === g.storeyId) ? Math.max(mitRaeumen, gfVollgeschoss(st, freiWenig.fall).flaeche) : mitRaeumen;
  };
  const gfMitPruefen = (vorher1990 && zuPruefen.length) || unklar.length || freiSchwankt ? gfJeGeschoss.reduce((a, g) => a + obereFlaeche(g), 0) : undefined;
  if (zuPruefen.length && (vorher1990 || raeumeInSpanne)) {
    const beides = vorher1990 && raeumeInSpanne;
    const zaehlenZur = [vorher1990 && 'Geschossfläche', raeumeInSpanne && 'Baumasse (§ 21 Abs. 2 Satz 2 BauNVO)'].filter(Boolean).join(' und zur ');
    const angabe = `${beides ? 'beide sind' : vorher1990 ? 'die GF ist' : 'die Baumasse ist'} ohne und mit ihnen angegeben${vorher1990 ? ` (GF mit: ${fmtA(gfMitPruefen!)})` : ''}`;
    hinweise.push({
      text: `Nach Nutzung Aufenthaltsräume, aber ohne die geforderte lichte Höhe: ${zuPruefen.map((r) => r.name).join(', ')}. Als zum Aufenthalt bestimmte Räume zählen sie zur ${zaehlenZur}; ${angabe}.`,
      art: 'sachlich',
      tipp: 'Einstufung je Raum von Hand festlegen.',
    });
  }
  if (vorher1990 && gfAufenthalt > 0) {
    hinweise.push({
      text: `${baunvoLabel(re.baunvo)}: Aufenthaltsräume in anderen Geschossen samt Treppenräumen und Umfassungswänden (${fmtM(wand)} Wandzuschlag) zählen zur Geschossfläche.`,
      art: 'sachlich',
    });
  }
  if (gfOhneNeben + gfOhneGarage > 0.005) {
    const teile = [
      gfOhneNeben > 0.005 && `Nebenanlagen ${fmtA(gfOhneNeben)} (${re.baunvo === '1990' ? '§ 20 Abs. 4 BauNVO 1990' : `§ 20 Abs. 3 ${baunvoLabel(re.baunvo)}`})`,
      gfOhneGarage > 0.005 &&
        `Garagen ${fmtA(gfOhneGarage)} (${
          garageGanz
            ? '§ 21a Abs. 4 Nr. 3 BauNVO, festgesetzt'
            : {
                '1990': '§ 20 Abs. 4 bzw. § 21a Abs. 4 BauNVO',
                '1968': '§ 20 Abs. 3 bzw. § 21a Abs. 4 Nr. 2 BauNVO 1968/1977',
                '1962': 'nicht auf die Grundfläche angerechnet, § 20 Abs. 3 i. V. m. § 19 Abs. 5 BauNVO 1962',
              }[re.baunvo]
        }${garageSchwankt ? ', zu prüfen' : ''})`,
    ].filter(Boolean);
    hinweise.push({ text: `Nicht zur Geschossfläche${mitBmz ? ' und zur Baumasse (§ 21 Abs. 3 BauNVO)' : ''} gerechnet (Gebäudeteile in Vollgeschossen): ${teile.join('; ')}.`, art: 'sachlich' });
  }
  const gfz = kennzahl(gf, G, m.gfz, gfMitPruefen);

  const anzahl = pruefungen.filter((x) => x.vollgeschoss).length;
  // übereinanderliegende Vollgeschosse: längste Folge von Geschossen, die geschosshoch über dem vorigen liegen; über
  // einem niedrigen Keller, der von Hand als Vollgeschoss festgelegt ist, auch das Geschoss dicht darüber
  const stapel: { e: number; mp: MultiPolygon; n: number; vonHand: boolean }[] = [];
  for (const { st, e } of geschosse) {
    const pr = pruefungen.find((x) => x.storeyId === st.id)!;
    if (!pr.vollgeschoss) continue;
    const mp = grundrissR.get(st.id)!;
    const darunter = stapel.filter((x) => (x.vonHand && e - x.e < GESCHOSSHOCH ? e > x.e + 1e-6 && ueberdeckung(x.mp, mp) >= UEBERWIEGEND : e - x.e >= GESCHOSSHOCH && uebereinander(x.mp, mp)));
    stapel.push({ e, mp, n: 1 + Math.max(0, ...darunter.map((x) => x.n)), vonHand: !pr.automatisch });
  }
  const hoechstensUebereinander = Math.max(0, ...stapel.map((x) => x.n));
  const zwingend = !!m.vollgeschosseZwingend && m.vollgeschosseMax !== undefined;
  const mindestens = zwingend ? m.vollgeschosseMax : m.vollgeschosseMin;
  const vgStatus = (z: number): Status =>
    m.vollgeschosseMax !== undefined && z > m.vollgeschosseMax
      ? 'ueberschritten'
      : mindestens !== undefined && z < mindestens
        ? 'unterschritten'
        : m.vollgeschosseMax === undefined && mindestens === undefined
          ? 'offen'
          : 'ok';
  // nebeneinanderliegende oder unklare Geschosse: Führt die Zählweise zu verschiedenen Ergebnissen, ist zu prüfen
  const vgUnten = vgStatus(hoechstensUebereinander);
  const vgOben = vgStatus(anzahl + unklar.length);
  if (hoechstensUebereinander < anzahl)
    hinweise.push({
      text: `Vollgeschosse liegen teilweise nebeneinander: insgesamt ${anzahl}, übereinander höchstens ${hoechstensUebereinander}. Welche Zahl gegen die Festsetzung zählt (in der Regel die übereinanderliegenden Geschosse), mit der Bauaufsicht klären.`,
      art: 'sachlich',
    });
  const vollgeschosse = {
    anzahl,
    uebereinander: hoechstensUebereinander,
    zulaessig: m.vollgeschosseMax,
    mindestens,
    zwingend: zwingend || undefined,
    status: vgUnten === vgOben ? vgUnten : ('pruefen' as Status),
  };
  // absolute Festsetzungen und Baumassenzahl
  // mit ungeklärten Flächen bzw. Räumen überschritten: „prüfen“ wie bei GRZ und GFZ
  const absolut = (flaeche: number, zul: number | undefined, mitOffenen?: number): AbsolutPruefung | undefined => {
    if (zul === undefined) return undefined;
    const mit = mitOffenen !== undefined && Math.abs(mitOffenen - flaeche) > 1e-9 ? mitOffenen : undefined;
    return { flaeche, flaecheMitOffenen: mit, zulaessig: zul, status: flaeche > zul + 1e-9 ? 'ueberschritten' : mit !== undefined && mit > zul + 1e-9 ? 'pruefen' : 'ok' };
  };
  const grAbsolut = absolut(grz.flaeche, m.grAbsolut, grz.flaecheMitOffenen);
  // § 19 Abs. 4 S. 2: bis 50 % über die GR, höchstens GRZ 0,8 – nie unter der GR selbst; abweichende Festsetzung (S. 3) geht vor
  const gr2Grenze = (gr: number) => (m.grzIIMax !== undefined && G !== undefined ? m.grzIIMax * G : Math.max(gr, Math.min(1.5 * gr, G !== undefined ? 0.8 * G : Infinity)));
  const gr2Absolut = grz2 && m.grAbsolut !== undefined ? absolut(grz2.flaeche, gr2Grenze(m.grAbsolut), grz2.flaecheMitOffenen) : undefined;
  // ohne Grundstücksfläche ist die Kappung bei GRZ 0,8 (bzw. die festgesetzte GRZ II) nicht prüfbar
  if (gr2Absolut?.status === 'ok' && G === undefined && gr2Absolut.flaeche > m.grAbsolut! + 1e-9) gr2Absolut.status = 'pruefen';
  const gfAbsolut = absolut(gf, m.gfAbsolut, gfMitPruefen);
  const m3 = (v: number) => fmtA(v).replace('m²', 'm³');
  const baumasseRaeume = summe(vonJe, (id) => uebrigeHoehen.has(id));
  const bmz = mitBmz ? kennzahl(baumasse, G, m.bmz, baumasseBis) : undefined;
  if (bmz?.status === 'ok' && (ohneHoehe.length || hoeheOffen.some((x) => (x.vollgeschoss ? x.automatisch : bisJe.get(x.storeyId)! > 0.005)))) {
    bmz.status = 'pruefen';
    bmz.grund = 'Geschosshöhe unsicher, siehe Hinweise';
  }
  if (bmz) {
    const namen = project.storeys.filter((s) => uebrigeHoehen.has(s.id) && vonJe.get(s.id)! > 0.005).map((s) => s.name);
    hinweise.push({
      text: `Baumasse vereinfacht aus Grundfläche × Geschosshöhe der Vollgeschosse${baumasseRaeume > 0 ? ` und der Aufenthaltsräume in anderen Geschossen samt Treppenräumen, Umfassungswänden und Decken (${namen.join(', ')}: ${m3(baumasseRaeume)}, § 21 Abs. 2 Satz 2 BauNVO)` : ''}: ${m3(baumasse)}.`,
      art: 'sachlich',
    });
    // „nein (von Hand)“ sagt nichts über die Höhe der Räume darin: Ist sie offen, bleibt die Spanne
    const hoehenOffen =
      bmz.flaecheMitOffenen === undefined
        ? []
        : pruefungen.filter((x) => {
            const u = uebrigeHoehen.get(x.storeyId);
            return !x.automatisch && !!u && u.bis - u.von > 0.005 && gezaehlteRaeume(raeumeVon(x.storeyId)).length > 0 && bisJe.get(x.storeyId)! - vonJe.get(x.storeyId)! > 0.005;
          });
    for (const x of hoehenOffen) x.baumasseHoeheOffen = true;
    if (hoehenOffen.length)
      hinweise.push({
        text: `Baumasse der Aufenthaltsräume nicht eindeutig: ${hoehenOffen.map((x) => x.name).join(', ')} – die Lage der Decke ergibt sich nicht eindeutig aus Fußböden und Geschosshöhe. Gerechnet ist mit der niedrigsten Lage, die Spanne reicht bis zur höchsten.`,
        art: 'sachlich',
        tipp: 'Stimmt die eingetragene Geschosshöhe, gilt der obere Wert; sonst die Höhe in QUADRIO berichtigen.',
      });
    // Kippt allein der Aufbau über einer womöglich lichten Höhe das Ergebnis, ist es nicht „eingehalten“
    const aufbauJe = volumen({ bis: true, mitAufbau: true });
    if (bmz.status === 'ok' && G !== undefined && summe(aufbauJe) > m.bmz! * G + 1e-9) {
      const knapp = project.storeys.filter((s) => aufbauJe.has(s.id) && aufbauJe.get(s.id)! - bisJe.get(s.id)! > 0.005).map((s) => s.name);
      bmz.status = 'pruefen';
      bmz.grund = 'Höhe evtl. nur bis Unterkante Decke, siehe Hinweise';
      hinweise.push({
        text: `Baumasse knapp: Reicht die eingetragene Höhe (${knapp.join(', ')}, ohne Fußboden darüber) nur bis Unterkante Decke, sind es bis zu ${m3(summe(aufbauJe))} und die festgesetzte Baumassenzahl ist überschritten.`,
        art: 'sachlich',
        tipp: 'Die Geschosshöhe bis Oberkante Decke in QUADRIO eintragen. Ist sie das schon, das Geschoss von Hand einstufen; dann gilt die eingetragene Höhe.',
      });
    }
  }
  // Geschosse ohne erfasste Räume: Aufenthaltsräume darin zählten zu GF bzw. Baumasse. Überschritte der ganze Grundriss das Höchstmaß, ist es nicht „eingehalten“
  const ohne = geschosse.filter(({ st }) => ohneRaeume.has(st.id));
  if (ohne.length && (vorher1990 || bmz)) {
    const zusatz = ohne.filter(({ st }) => !unklar.some((x) => x.storeyId === st.id));
    const gfBis = vorher1990 ? (gfMitPruefen ?? gf) + zusatz.reduce((a, { st }) => a + gfVollgeschoss(st, freiWenig.fall).flaeche, 0) : 0;
    const bmBis = bmz ? summe(volumen({ bis: true, mitAufbau: true, ganz: new Set(ohne.map(({ st }) => st.id)) })) : 0;
    const kippt: string[] = [];
    const pruefeBis = (name: string, k: { status: Status; grund?: string } | undefined, bis: number, zulaessig: number | undefined, mass: (v: number) => string) => {
      if (k?.status !== 'ok' || zulaessig === undefined || bis <= zulaessig + 1e-9) return;
      k.status = 'pruefen';
      k.grund = 'Räume nicht erfasst, siehe Hinweise';
      kippt.push(`${name} bis zu ${mass(bis)}`);
    };
    pruefeBis('GF', gfz, gfBis, gfz.zulaessigFlaeche, fmtA);
    pruefeBis('GF', gfAbsolut, gfBis, m.gfAbsolut, fmtA);
    pruefeBis('Baumasse', bmz, bmBis, bmz?.zulaessigFlaeche, m3);
    const groessen = [vorher1990 && 'Geschossfläche', bmz && 'Baumasse'].filter(Boolean).join(' und zur ');
    hinweise.push({
      text: `Keine Räume erfasst: ${ohne.map(({ st }) => st.name).join(', ')}. Aufenthaltsräume dort zählten zur ${groessen}; gerechnet ist ohne sie.${kippt.length ? ` Mit dem ganzen Grundriss wäre das Höchstmaß überschritten (${[...new Set(kippt)].join(', ')}), daher „prüfen“.` : ''}`,
      art: 'sachlich',
      tipp: 'Räume in QUADRIO erfassen oder das Geschoss von Hand einstufen; „nein (von Hand)“ heißt hier auch: keine weiteren Aufenthaltsräume.',
    });
  }
  // Höchstens das Dreieinhalbfache der GFZ als BMZ, wenn Geschosse über 3,50 m hoch sind und BMZ (ab 1990 auch die Höhe) nicht festgesetzt ist
  const hoeheFestgesetzt = m.traufhoeheMax !== undefined || m.firsthoeheMax !== undefined;
  // Vor 1990 nennt § 17 Abs. 1 bzw. Abs. 8 für GI und SO eigene Baumassenzahlen; Abs. 3 gilt nur für die übrigen Gebiete
  const eigeneBmz = re.baunvo !== '1990' && (m.gebietsart === 'GI' || m.gebietsart === 'SO');
  if (m.gfz !== undefined && !mitBmz && !eigeneBmz && !(re.baunvo === '1990' && hoeheFestgesetzt)) {
    const hohe = geschosse.filter(({ st }) => Math.max(st.hoehe, vollHoehen.get(st.id)?.bis ?? 0) > 3.5 + 1e-6);
    if (hohe.length)
      hinweise.push({
        text: `Geschosse über 3,50 m Höhe: ${hohe.map(({ st }) => st.name).join(', ')}. Ohne festgesetzte Baumassenzahl${re.baunvo === '1990' ? ' oder Höhe baulicher Anlagen' : ''} darf die BMZ höchstens das Dreieinhalbfache der zulässigen GFZ betragen: ${zahlText(3.5 * m.gfz, 4, 2)} (${re.baunvo === '1990' ? '§ 21 Abs. 4 BauNVO' : `§ 17 Abs. 3 ${baunvoLabel(re.baunvo)}`}) – hier nicht geprüft.`,
        art: 'sachlich',
        tipp: 'Zum Prüfen diesen Wert als BMZ eintragen; ist eine Höhe baulicher Anlagen festgesetzt, unter Trauf- bzw. Firsthöhe eintragen.',
      });
  }
  if (hoeheFestgesetzt) {
    const t = [m.traufhoeheMax !== undefined && `Traufhöhe höchstens ${fmtM(m.traufhoeheMax)}`, m.firsthoeheMax !== undefined && `Firsthöhe höchstens ${fmtM(m.firsthoeheMax)}`]
      .filter(Boolean)
      .join(', ');
    hinweise.push({ text: `Festgesetzt: ${t} – nicht automatisch geprüft, im Schnitt nachzuweisen.`, art: 'sachlich' });
  }

  // Flächenbilanz: jede Stelle einmal, Gebäude zuerst
  const klasse = (v: Versiegelung) => unionAll(eigene.filter((f) => f.versiegelung === v).map((f) => f.points));
  const vollMP = diffMP(klasse('voll'), gebaeude);
  const teilMP = diffMP(klasse('teil'), gebaeude, vollMP);
  const gruenMP = diffMP(klasse('gruen'), gebaeude, vollMP, teilMP);
  const bilanz = {
    gebaeude: areaMP(gebaeude),
    voll: areaMP(vollMP),
    teil: areaMP(teilMP),
    gruen: areaMP(gruenMP),
    summe: 0,
    differenz: undefined as number | undefined,
  };
  bilanz.summe = bilanz.gebaeude + bilanz.voll + bilanz.teil + bilanz.gruen;
  if (G !== undefined && eigene.length) bilanz.differenz = G - bilanz.summe;

  return {
    recht: re,
    grundstueck,
    gelaende,
    hauptanlage,
    unterirdisch: unterirdischPosten,
    hauptanlagePolygone: ringsOf(haupt),
    anlagenPolygone: ringsOf(anlagenMP),
    grundstueckPolygone,
    grenzeGezeichnet: grenzen.length > 0,
    grAbsolut,
    gr2Absolut,
    gfAbsolut,
    baumasse,
    bmz,
    grz,
    grz2,
    garagenFrei,
    garagenWaehlbar,
    anlagenOffen: [...(nebenSchwankt ? (['Nebenanlagen'] as const) : []), ...(garageSchwankt ? (['Garagen'] as const) : [])],
    gf,
    gfAufenthalt,
    aufenthaltZaehlt: vorher1990,
    gfz,
    vollgeschosse,
    geschosse: pruefungen,
    gfJeGeschoss,
    lageplan: posten,
    ueberlagerungen,
    raeume: raeume.map((r) => (r.zuPruefen && !vorher1990 && !raumInBaumasse(r) ? { ...r, ohneEinfluss: true } : r)),
    bilanz,
    hinweise,
  };
}

/** Höhen über dem Grundriss eines Geschosses in einem Raster (Zellgröße je nach Fläche, mind. 10 cm) */
type Probe = { h: number; schraeg: boolean; flach: boolean };
/**
 * Raster je Geschoss zwischenspeichern: Es hängt nur von den Geschossen (Liste unverändert = Inhalt unverändert),
 * dem Dachmodell und der Fußbodenhöhe ab – Änderungen an Lageplan oder Festsetzungen rechnen es nicht neu.
 */
const rasterCache = new WeakMap<Storey, { storeys: Storey[]; dach: Project['dachModell']; floorZ: number; out: Probe[] }>();

function rasterHoehen(project: Project, st: Storey, floorZ: number, gr: MultiPolygon): Probe[] {
  const c = rasterCache.get(st);
  if (c && c.storeys === project.storeys && c.dach === project.dachModell && c.floorZ === floorZ) return c.out;
  const out = rasterRechnen(project, st, floorZ, gr);
  rasterCache.set(st, { storeys: project.storeys, dach: project.dachModell, floorZ, out });
  return out;
}

function rasterRechnen(project: Project, st: Storey, floorZ: number, gr: MultiPolygon): Probe[] {
  if (!gr.length) return [];
  const b = bounds(ringsOf(gr).flat());
  // etwa 120 × 120 Proben, mindestens 10 cm – genau genug für Flächenanteile von Prozent
  const res = Math.max(0.1, Math.sqrt((b.maxX - b.minX) * (b.maxY - b.minY)) / 120);
  const out: Probe[] = [];
  const hoehe = hoehenFunktion(project, st, floorZ);
  for (let y = b.minY + res / 2; y < b.maxY; y += res) {
    for (let x = b.minX + res / 2; x < b.maxX; x += res) {
      const p = { x, y };
      if (!inMP(p, gr)) continue;
      const hh = hoehe(p);
      if (hh) out.push(hh);
    }
  }
  return out;
}

const fmtM = (v: number) => `${fmt2(v)} m`;
const fmtA = (v: number) => `${fmt2(v)} m²`;
const pct = fmtPercent;
/**
 * Anteil nahe an einer Schwelle (⅔, ¾, ½ …) mit Nachkommastellen, damit nie „75 % (mehr als 75 % gefordert)“ dasteht;
 * innerhalb von ±1 % mit Hinweis auf die Rasterauflösung der Höhenprüfung
 */
export const pctNah = (v: number, soll: number): string => {
  const d = Math.abs(v - soll);
  if (d >= 0.02) return pct(v);
  const stellen = d < 0.001 ? 2 : 1;
  const t = `${(v * 100).toFixed(stellen).replace('.', ',')} %`;
  return d < 0.01 ? `${t} (knapp am Grenzwert – Rasterprüfung)` : t;
};

function boundsOf(pts: Point[]) {
  return bounds(pts);
}
