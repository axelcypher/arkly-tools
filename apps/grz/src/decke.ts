import type { Storey } from '@core/model';
import type { MultiPolygon } from '@core/polygon';
import { areaMP, intersectMP, unionMP } from '@core/polygon';

/**
 * Lage der Geschossdecke: Das Modell kennt nur Fußböden, Grundrisse und eingetragene Höhen. Überdecken sich Geschosse nur
 * teilweise oder passt die Höhe nicht zum Fußboden darüber, gibt es mehrere vertretbare Lesarten. `deckenLesarten` ist die
 * einzige Stelle, die sie bestimmt; Vollgeschoss, Geschossfläche, Baumasse und Hauptanlage werden je Lesart ausgewertet
 * (docs/grz-gfz.md, „Lage der Decke“).
 */

/** Fußböden liegen geschosshoch auseinander [m]; darunter ist es ein Höhenversatz (Split-Level, Anbau), kein Geschoss darüber */
export const GESCHOSSHOCH = 1.5;

/** Überdeckung ohne Zweifel: überwiegend – darunter kommt auch die andere Lesart (Geschoss daneben) in Betracht */
export const UEBERWIEGEND = 0.5;

/** Anteil des unteren Grundrisses, ab dem er als ganz überdeckt gilt (Rest: Zeichenungenauigkeit; wie im IFC-Import) */
export const GANZ_UEBERDECKT = 0.95;

/** Höhen gelten bis zu diesem Unterschied als gleich [m] (Rundung auf cm) */
const GLEICH = 0.02;

/** übliche Deckenstärke mit Fußbodenaufbau [m]: So weit darf die eingetragene Höhe vom Abstand der Fußböden abweichen (lichte statt Geschosshöhe) */
const DECKENSTAERKE = 0.3;

/** gemeinsame Fläche als Anteil des kleineren Grundrisses (0 … 1) */
export function ueberdeckung(a: MultiPolygon, b: MultiPolygon): number {
  const kleiner = Math.min(areaMP(a), areaMP(b));
  return kleiner > 1e-6 ? areaMP(intersectMP(a, b)) / kleiner : 0;
}

/**
 * Grundrisse liegen übereinander: gemeinsame Fläche von mindestens 10 % des kleineren (nicht nur eine gemeinsame Außenwand).
 * Festlegung des Tools, keine Schwelle der Bauordnung: Kippt mit ihr die Einstufung, bleibt sie offen (bezugUnklar)
 */
export const uebereinander = (a: MultiPolygon, b: MultiPolygon): boolean => ueberdeckung(a, b) >= 0.1;

/** Anteil des UNTEREN Grundrisses, den der obere überdeckt (0 … 1) – eine Galerie über 20 % ist keine Decke des ganzen Geschosses */
export function deckungVon(unten: MultiPolygon, oben: MultiPolygon): number {
  const a = areaMP(unten);
  return a > 1e-6 ? areaMP(intersectMP(unten, oben)) / a : 0;
}

/** Geschoss mit Fußbodenhöhe e über ±0,00 und Grundriss */
export interface Lage {
  st: Storey;
  e: number;
  mp: MultiPolygon;
}

/** eine Lesart der Decke: z = Oberkante über ±0,00 */
export interface Decke {
  z: number;
  /**
   * geschoss: Fußboden eines geschosshoch darüberliegenden Geschosses · dicht: Fußboden weniger als 1,50 m darüber ·
   * hoehe: eigener Fußboden + eingetragene Höhe · dach: höchster Punkt von Dach bzw. eigener Höhe der Umrisse ·
   * ueblich: übliche Geschosshöhe, weil die eingetragene nur ein Versatz ist (Lage zum Gelände)
   */
  art: 'geschoss' | 'dicht' | 'hoehe' | 'dach' | 'ueblich';
  /** Geschoss, an dessen Fußboden die Decke liegt */
  an?: Storey;
  /** Es liegt ein Geschoss darüber (sonst ist dieses das oberste – Staffelgeschoss) */
  darueber: boolean;
  /** Galerie: Geschoss über dem kleineren Teil, die Höhe reicht klar darüber hinaus – ohne Einfluss auf die Baumasse */
  nurTeil?: boolean;
}

/**
 * Alle vertretbaren Lesarten der Decke eines Geschosses, die maßgebende zuerst (genau eine: Lage eindeutig).
 *
 *  - Fußböden weniger als 1,50 m darüber (gemeinsam gemessen, das EG kann in Teilen gezeichnet sein) sind die Decke, wenn sie den
 *    Grundriss ganz überdecken; überdecken sie ihn überwiegend, sind sie eine Lesart; überdecken sie weniger, nur, wenn die Höhe nicht klar darüber hinausreicht.
 *  - Reicht die eingetragene Höhe bis zum geschosshohen Geschoss darüber, liegt die Decke dort (Podest, Galerie dazwischen).
 *  - Die eingetragene Höhe selbst ist eine Lesart, wenn kein Fußboden überwiegend darüberliegt oder sie zu ihm nicht passt.
 *
 * hoechste: größte Höhe ab Fußboden (Geschosshöhe, eigene Höhen, Dach); dach: höchster Punkt von Dach/eigener Höhe, falls es sie gibt
 */
export function deckenLesarten(s: Lage, oben: readonly Lage[], o: { hoechste: number; dach?: number }): Decke[] {
  const abstand = (x: Lage) => x.e - s.e;
  const h = s.st.hoehe;
  const ueber = oben.filter((x) => abstand(x) > 1e-6 && uebereinander(s.mp, x.mp)).sort((a, b) => a.e - b.e);
  const gemeinsam = (xs: Lage[]) => (xs.length ? deckungVon(s.mp, unionMP(...xs.map((x) => x.mp))) : 0);

  const hoch = ueber.filter((x) => abstand(x) >= GESCHOSSHOCH);
  // Geschoss, das zusammen mit denen auf etwa gleicher Höhe überwiegend darüberliegt
  const ganzesGeschoss = hoch.find((x) => gemeinsam(hoch.filter((y) => y.e <= x.e && x.e - y.e < GESCHOSSHOCH)) >= UEBERWIEGEND);
  const naechstes = ganzesGeschoss ?? hoch[0];
  const hochDeckung = ganzesGeschoss ? gemeinsam(hoch.filter((y) => y.e <= ganzesGeschoss.e)) : 0;

  const dichte = ueber.filter((x) => abstand(x) < GESCHOSSHOCH);
  const dichtDeckung = gemeinsam(dichte);
  const dichtAbstand = Math.max(0, ...dichte.map(abstand));
  const bisHoch = !!naechstes && o.hoechste >= abstand(naechstes) - DECKENSTAERKE - GLEICH && (!dichte.length || Math.abs(abstand(naechstes) - o.hoechste) < Math.abs(o.hoechste - dichtAbstand));
  const dichtMoeglich = dichte.length > 0 && !bisHoch && (o.hoechste <= dichtAbstand + DECKENSTAERKE + GLEICH || dichtDeckung >= UEBERWIEGEND);
  const dichtGanz = dichtMoeglich && dichtDeckung >= GANZ_UEBERDECKT;

  const an = (x: Lage, art: 'geschoss' | 'dicht'): Decke => ({ z: x.e, art, an: x.st, darueber: true });
  // das größte zuerst: es ist die maßgebende Lesart
  const dichtLesarten = dichtMoeglich ? [...dichte].sort((a, b) => deckungVon(s.mp, b.mp) - deckungVon(s.mp, a.mp)).map((x) => an(x, 'dicht')) : [];
  // Teile darunter (Galerie) sind keine Decke, wenn die Höhe bis zum ganzen Geschoss reicht
  const klarDarueber = (x: Lage) => o.hoechste > abstand(x) + DECKENSTAERKE + GLEICH;
  const allein = !!ganzesGeschoss && deckungVon(s.mp, ganzesGeschoss.mp) >= UEBERWIEGEND;
  const kandidaten = !naechstes ? [] : [naechstes, ...hoch.filter((x) => x !== naechstes && x.e <= naechstes.e && !(allein && bisHoch && klarDarueber(x)))];
  const hochLesarten = dichtGanz ? [] : kandidaten.map((x): Decke => ({ ...an(x, 'geschoss'), nurTeil: (x !== ganzesGeschoss && klarDarueber(x)) || undefined }));

  // passt die eingetragene Höhe zu einem Fußboden, der überwiegend darüberliegt (auch als lichte Höhe ohne Deckenstärke)?
  const passt = (a: number) => h <= a + GLEICH && h >= a - DECKENSTAERKE - GLEICH;
  const erklaert =
    (dichtMoeglich && dichtDeckung >= UEBERWIEGEND && (passt(dichtAbstand) || (dichtGanz && h <= dichtAbstand + GLEICH))) ||
    (!!ganzesGeschoss && !dichtMoeglich && (hochDeckung >= GANZ_UEBERDECKT || passt(abstand(ganzesGeschoss))));
  const eigene: Decke[] = [];
  if (!erklaert) {
    eigene.push({ z: s.e + h, art: 'hoehe', darueber: !!naechstes });
    // das Geschoss darüber überdeckt nur einen Teil: Es kann auch das oberste sein (Staffelgeschoss)
    if (naechstes && !ganzesGeschoss) eigene.push({ z: s.e + h, art: 'hoehe', darueber: false });
  }
  if (!ganzesGeschoss && !dichtGanz && o.dach !== undefined && Math.abs(o.dach - h) > GLEICH) eigene.push({ z: s.e + o.dach, art: 'dach', darueber: !!naechstes });

  if (dichtMoeglich && dichtDeckung >= UEBERWIEGEND) return [...dichtLesarten, ...hochLesarten, ...eigene];
  if (ganzesGeschoss) return [...hochLesarten, ...dichtLesarten, ...eigene];
  return [...eigene, ...hochLesarten, ...dichtLesarten];
}

/** „0,00 m an „EG“ oder 3,00 m an „OG““ – Lesarten in Worten, jede Höhe über Gelände einmal, von unten nach oben */
export function deckenText(decken: readonly Decke[], gelaende: number, fmtM: (v: number) => string): string {
  const je = [...decken].sort((a, b) => a.z - b.z || Number(!a.an) - Number(!b.an)).filter((d, i, alle) => alle.findIndex((x) => Math.abs(x.z - d.z) < 0.005) === i);
  const wo = (d: Decke) =>
    d.an ? ` an „${d.an.name}“` : d.art === 'hoehe' ? ' nach der eingetragenen Höhe' : d.art === 'dach' ? ' am höchsten Punkt des Dachs bzw. der eigenen Höhe' : ' bei üblicher Geschosshöhe';
  return je.map((d) => `${fmtM(d.z - gelaende)}${wo(d)}`).join(' oder ');
}

/**
 * Lesart, die zur Festlegung von Hand passt. „Vollgeschoss“: die höchste, mit der es eines sein kann. „Kein Vollgeschoss“: unter
 * denen, mit denen es keines wäre, der Fußboden dicht darüber, sonst die eingetragene Höhe. kann: Mit dieser Decke hoch genug?
 */
export function deckeVonHand(vollgeschoss: boolean, decken: readonly Decke[], kann: (z: number) => boolean): Decke {
  const passend = decken.filter((d) => kann(d.z) === vollgeschoss);
  const wahl = passend.length ? passend : decken;
  if (vollgeschoss) return wahl.reduce((a, b) => (b.z > a.z ? b : a));
  return wahl.find((d) => d.art === 'dicht') ?? wahl.find((d) => d.art === 'hoehe') ?? wahl[0];
}
