import { cleanupPolygon, fitEdges, simplifyClosed, traceOuterContour } from './detect';
import type { Point } from './geometry';
import { distanceToEdges, pointInPolygon, polygonArea, signedArea } from './geometry';
import { nutzungAusText, versiegelungAusText } from './lageplan';
import { clipHalfPlane } from './roof';
import type { IfcExtract, IfcMeshPart } from './ifcData';
import type { DxfPolyline, IfcStand, Lageplan, LageplanFlaeche, Nutzungsgruppe, OutlineShape, Storey, VectorBackground } from './model';
import { createLageplanFlaeche, createOutline, createProject, createRoom, createStorey, istKellergeschoss } from './model';
import { modellRoofParams, sohlenPolygon } from './calc';
import { areaMP, inMP, intersectMP, unionAll } from './polygon';
import type { DachModell } from './roofMesh';
import { meshRoofStats } from './roofMesh';
import { dachAusModell } from './roofFit';
import { woflArt, woflHinweis } from './norms';
import { SegmentGrid } from './spatial';

/**
 * Baut aus IFC-Rohdaten Geschosse, Räume (aus IfcSpace/Archicad-Zonen), BGF-Umrisse
 * (Außenkontur der Bauteile je Geschoss) und das Dach-Höhenfeld für den BRI.
 */

export interface IfcImportOptions {
  rooms: boolean;
  outlines: boolean;
  roof: boolean;
  /** Räume nach Raumname als Wohnfläche anrechnen (Faktor aus den lichten Raumhöhen) */
  wohnflaeche: boolean;
  /**
   * Zuordnung zur Wohnung bei Wohnflächenanrechnung: eine Wohnung für alle Geschosse (Vorgabe, z. B. EFH/Maisonette),
   * je Geschoss eine Wohnung oder aus der Zonenkategorie (IfcSpace.ObjectType)
   */
  wohnung?: 'eine' | 'geschoss' | 'zone';
  /** Name der Wohnung bei „eine“ (Vorgabe „WE 01“) */
  wohnungName?: string;
  /** Geschossschnitt als Vektorplan hinterlegen (Schnitthöhe über Fußboden in m, 0/undefiniert = aus) */
  planSchnitthoehe?: number;
  /** Dachform und Gauben aus dem Modell ableiten (für BRI-Formeln); sonst Dach als Höhenfeld */
  dachform?: boolean;
}

export interface IfcImportResult {
  storeys: Storey[];
  dachModell?: DachModell;
  /** Geländeoberfläche (IFC-Gelände und Geländeelemente, Lageplan-Geschoss) – für die Geschossigkeit */
  gelaendeModell?: DachModell;
  /** Flächen aus dem Geschoss „Lageplan“ und dem IFC-Gelände (für den GRZ/GFZ-Nachweis) */
  lageplan?: Lageplan;
  report: string[];
  /** Teil von `report`, der auch beim Aktualisieren zählt: geschätzte Geschosshöhen (dort nur, wenn sie ins Projekt kamen) */
  hoehenHinweise: HoehenHinweis[];
}

/** Hinweis auf eine unsichere Geschosshöhe; geschoss: `Storey.id` in `IfcImportResult.storeys` */
export interface HoehenHinweis {
  geschoss: string;
  text: string;
}

/** Bauteile, deren Grundriss die BGF-Außenkontur bildet */
const OUTLINE_TYPES = new Set([
  'IFCWALL',
  'IFCWALLSTANDARDCASE',
  'IFCWALLELEMENTEDCASE',
  'IFCCOLUMN',
  'IFCCURTAINWALL',
]);
/** Öffnungen: schließen nur Wandlücken (z. B. raumhohe Fenster), bilden aber nie die Außenkante */
const OPENING_TYPES = new Set(['IFCWINDOW', 'IFCDOOR']);
/** nur als Teil einer Vorhangfassade (sonst z. B. Sparren im Dachüberstand) */
const CURTAIN_PARTS = new Set(['IFCPLATE', 'IFCMEMBER']);
/** Bauteile, die nach ihrem Namen eine Gaube sind */
const GAUBE_NAME = /gaube|dormer/i;
const istGaube = (e: IfcMeshPart) => GAUBE_NAME.test(e.name) || GAUBE_NAME.test(e.predefinedType);
/** Anzahl mit Ein- bzw. Mehrzahl für den Bericht: „1 Raum“, „3 Räume“ */
const anzahl = (n: number, eins: string, mehr: string) => `${n} ${n === 1 ? eins : mehr}`;
const raeume = (n: number) => anzahl(n, 'Raum', 'Räume');

/** Dachbauteile; Gauben als Bibliotheksobjekt (z. B. Archicad → IfcBuildingElementProxy „Gaube“) gehören dazu */
const isRoofPart = (e: IfcMeshPart) =>
  e.type === 'IFCROOF' || (e.type === 'IFCSLAB' && e.predefinedType === 'ROOF') || (e.type === 'IFCCOVERING' && e.predefinedType === 'ROOFING') || istGaube(e);
const isOutlinePart = (e: IfcMeshPart) => OUTLINE_TYPES.has(e.type) || (CURTAIN_PARTS.has(e.type) && e.parentType === 'IFCCURTAINWALL');

/** Geschoss, in dem der Lageplan gezeichnet ist (Archicad: eigenes Geschoss, meist auf Höhe des UG) */
export const LAGEPLAN_NAME = /lageplan/i;

/**
 * Gelände und Geländeelemente gehören immer zum Lageplan, egal in welchem Geschoss sie liegen: Archicad ordnet
 * Freiflächen, die als IfcGeographicElement exportiert werden, nach ihrer Höhe zu (z. B. dem UG), nicht nach dem
 * Geschoss „Lageplan“, auf dem sie gezeichnet sind.
 */
export const istGelaendeElement = (e: { type: string }) => e.type === 'IFCSITE' || e.type === 'IFCGEOGRAPHICELEMENT';

/** Bauteile eines Geschosses, aus denen seine BGF-Umrisse entstehen */
function umrissTeile(x: IfcExtract, storey: number): { teile: Float32Array[]; oeffnungen: Float32Array[] } {
  const im = x.elements.filter((e) => e.storey === storey);
  return {
    teile: [...im.filter(isOutlinePart).map((e) => e.tris), ...x.spaces.filter((sp) => sp.storey === storey).map((sp) => sp.tris)],
    oeffnungen: im.filter((e) => OPENING_TYPES.has(e.type)).map((e) => e.tris),
  };
}

/** so weit liegen Fußböden übereinanderliegender Geschosse mindestens auseinander [m] (wie in TERRIO, massNutzung.ts) */
const GESCHOSSHOCH = 1.5;

/** ab diesem Anteil gilt der untere Grundriss als ganz überdeckt (Rest: Zeichenungenauigkeit) */
const GANZ_UEBERDECKT = 0.95;
/** so weit darf die Oberkante der Wände vom Fußboden darüber abweichen (Decke, Aufbau) [m] */
const DECKE_MAX = 0.6;

/** so weit dürfen Bauteile eines niedrigen Geschosses über den Fußboden darüber hinausreichen und enden doch an ihm [m] */
const UEBERSTAND_MAX = 0.3;
/** Anteil der Bauteile (nach Länge), ab dem ein Geschoss als darüber hinausreichend gilt – ein Schornstein allein genügt nicht */
const UEBERSTAND_ANTEIL = 0.25;

/** Geschosshöhe und – für den Bericht – die Geschosse, die nur über einem Teil des Grundrisses liegen */
interface Hoehenermittlung {
  hoehe: number;
  teilweise: { name: string; anteil: number }[];
  /** Geschoss, bis zu dessen Fußboden die Höhe reicht; fehlt: Oberkante der Wände bzw. Vorgabe */
  bis?: string;
  /** Höhe endet an einem Geschoss dicht darüber, obwohl die Bauteile deutlich über dessen Fußboden hinausreichen */
  reichtWeiter?: boolean;
  /** Höhe endet an einem Fußboden, über den die Bauteile deutlich hinausreichen: Höhe bis zu ihrer Oberkante */
  bisOberkante?: number;
  /** überwiegend überdeckender Fußboden dicht darüber, der als Podest galt, weil die Bauteile weiter reichen */
  podest?: { name: string; hoehe: number };
}

/** Oberkanten der Bauteile und Räume eines Geschosses: z absolut, laenge = größte Ausdehnung im Grundriss */
type Oberkanten = { z: number; laenge: number }[];

function oberkantenVon(x: IfcExtract, storey: number): Oberkanten {
  const t = umrissTeile(x, storey);
  return [...t.teile, ...t.oeffnungen].map((tris) => {
    let [x0, x1, y0, y1, z] = [Infinity, -Infinity, Infinity, -Infinity, -Infinity];
    for (let j = 0; j < tris.length; j += 3) {
      x0 = Math.min(x0, tris[j]);
      x1 = Math.max(x1, tris[j]);
      y0 = Math.min(y0, tris[j + 1]);
      y1 = Math.max(y1, tris[j + 1]);
      z = Math.max(z, tris[j + 2]);
    }
    return { z, laenge: Math.max(x1 - x0, y1 - y0, 0) };
  });
}

/** Oberkante, bis zu der mehr als UEBERSTAND_ANTEIL der Bauteile (nach Länge) reichen – ein Schornstein allein zählt nicht */
function oberkanteUeblich(oberkanten: Oberkanten): number | undefined {
  const laenge = oberkanten.reduce((s, b) => s + b.laenge, 0);
  let summe = 0;
  for (const b of [...oberkanten].sort((a, c) => c.z - a.z)) {
    summe += b.laenge;
    if (summe > UEBERSTAND_ANTEIL * laenge) return b.z;
  }
  return undefined;
}

/**
 * Höhe eines Geschosses: Abstand zum nächsten Geschoss, das mindestens geschosshoch (1,50 m) darüber liegt und SEINEN
 * Grundriss überwiegend überdeckt – eine Galerie, ein Podest oder ein Anbau daneben ist kein Geschoss darüber.
 *
 * Liegt der Fußboden darüber weniger als 1,50 m höher, ist es entweder ein Kriechkeller unter dem EG (Höhe endet dort) oder
 * ein Podest bzw. Splitlevel im Geschoss (Höhe reicht weiter). Das entscheiden die Bauteile: Enden sie an diesem Fußboden, endet
 * das Geschoss dort – gleich, ob es größer oder kleiner ist als das Geschoss darüber. Reichen sie weiter, endet es nur dort,
 * wenn es ganz überdeckt ist (durchlaufende Außenwände); weil das auch anders gemeint sein kann, steht es im Bericht.
 *
 * Ein niedriges Geschoss, von dem nur ein kleiner Teil überbaut ist, endet nur dann dort, wenn kein Geschoss überwiegend unter ihm liegt
 * (Kriechkeller) – über dem Erdgeschoss wäre es z. B. ein Drempel mit Gauben auf einer Ebene „Traufe“.
 *
 * Ohne Grundriss (Dachspitze ohne Wände) entscheidet der Abstand, außer die Wände reichen bis zu einem höheren, überdeckenden
 * Geschoss. Gibt es keines, zählt die Oberkante der Wände; reichen sie bis zu einem Geschoss, das nur auf einem Teil
 * steht (kleines Haus auf großer Tiefgarage), dessen Fußboden. Alle Fälle stehen als Tabelle in ifcImport.test.ts.
 */
function geschossHoehe(
  kote: number,
  umriss: Point[][],
  darueber: { name: string; kote: number; umriss: Point[][] }[],
  darunter: Point[][][],
  wandOben: number,
  oberkanten: Oberkanten,
): Hoehenermittlung {
  const grundriss = unionAll(umriss);
  const flaeche = areaMP(grundriss);
  const laenge = oberkanten.reduce((s, b) => s + b.laenge, 0);
  const kandidaten = darueber.map((g) => {
    const oben = unionAll(g.umriss);
    const gemeinsam = areaMP(intersectMP(grundriss, oben));
    const hinaus = oberkanten.reduce((s, b) => s + (b.z > g.kote + UEBERSTAND_MAX ? b.laenge : 0), 0);
    return {
      name: g.name,
      kote: g.kote,
      abstand: g.kote - kote,
      niedrig: g.kote - kote < GESCHOSSHOCH - 1e-6,
      // undefined: einer von beiden hat keinen Grundriss
      anteil: flaeche > 1e-6 && areaMP(oben) > 1e-6 ? gemeinsam / flaeche : undefined,
      /** steht selbst überwiegend auf diesem Geschoss (nicht nur überkragend) */
      stehtHier: gemeinsam >= 0.5 * areaMP(oben),
      /** die Bauteile dieses Geschosses reichen über den Fußboden darüber hinaus */
      reichtWeiter: hinaus > UEBERSTAND_ANTEIL * laenge,
    };
  });
  type Kandidat = (typeof kandidaten)[number];
  const deckt = (k: Kandidat) => k.anteil !== undefined && (k.anteil >= GANZ_UEBERDECKT || (k.anteil >= 0.5 && !(k.niedrig && k.reichtWeiter)));
  // niedriges Geschoss, von dem nur ein kleiner Teil überbaut ist (Kriechkeller unter einem viel kleineren EG)
  const unterstes = !darunter.some((u) => areaMP(intersectMP(grundriss, unionAll(u))) >= 0.5 * flaeche);
  const kleiner = unterstes ? kandidaten.filter((k) => k.niedrig && !k.reichtWeiter && k.stehtHier && k.anteil !== undefined && k.anteil >= 0.01) : [];
  const deckend = kandidaten.find(deckt);
  const voll = deckend?.niedrig || !kleiner.length ? deckend : kleiner.reduce((a, b) => (b.anteil! > a.anteil! ? b : a));
  const wandBisVoll = !!voll && voll.kote <= wandOben + DECKE_MAX;
  const next = kandidaten.find((k) => k === voll || (k.anteil === undefined && k.abstand > GESCHOSSHOCH && !wandBisVoll));
  // Zeichenungenauigkeit an gemeinsamen Außenwänden (unter 1 %) ist keine Teilüberdeckung
  const teile = kandidaten.filter((k) => k.anteil !== undefined && k.anteil >= 0.01 && k.anteil < GANZ_UEBERDECKT && (!next || k.kote <= next.kote));
  const teilweise = teile.map((k) => ({ name: k.name, anteil: k.anteil! }));
  const p = teile.find((k) => k !== next && k.niedrig && k.reichtWeiter && k.anteil! >= 0.5);
  const podest = p && { name: p.name, hoehe: p.abstand };
  if (next) {
    const oberkante = next.reichtWeiter ? oberkanteUeblich(oberkanten) : undefined;
    return { hoehe: next.abstand, teilweise, bis: next.name, reichtWeiter: next.niedrig && next.reichtWeiter, bisOberkante: oberkante === undefined ? undefined : oberkante - kote, podest };
  }
  const hoch = teile.filter((k) => k.stehtHier && !k.niedrig);
  const wand = wandOben - kote > GESCHOSSHOCH ? wandOben - kote : undefined;
  const amTeil = wand === undefined ? hoch[0] : hoch.find((k) => Math.abs(k.abstand - wand) <= DECKE_MAX);
  // kein Geschoss darüber: Oberkante der Wände, sonst 3 m
  return amTeil ? { hoehe: amTeil.abstand, teilweise, bis: amTeil.name, podest } : { hoehe: wand ?? 3, teilweise, podest };
}

export function buildFromIfc(x: IfcExtract, o: IfcImportOptions): IfcImportResult {
  const report: string[] = [];
  const hoehenHinweise: HoehenHinweis[] = [];
  // Das Lageplan-Geschoss ist kein Gebäudegeschoss – egal, wo es im IFC einsortiert ist
  const lageplanIdx = new Set(x.storeys.map((s, i) => (LAGEPLAN_NAME.test(s.name) ? i : -1)).filter((i) => i >= 0));
  const imGebaeude = (storeyIdx: number) => !lageplanIdx.has(storeyIdx);
  const order = x.storeys
    .map((s, i) => ({ ...s, i }))
    .filter((s) => imGebaeude(s.i))
    .sort((a, b) => a.elevation - b.elevation);
  const storeys: Storey[] = [];
  const storeyByIfcIndex = new Map<number, Storey>();

  /** BGF-Umrisse eines Geschosses aus Wänden, Öffnungen und Räumen (je Geschoss nur einmal ermittelt) */
  const umrisse = new Map<number, Point[][]>();
  const umrisseVon = (i: number): Point[][] => {
    let u = umrisse.get(i);
    if (!u) {
      const t = umrissTeile(x, i);
      u = outlinesFromParts(t.teile, t.oeffnungen);
      umrisse.set(i, u);
    }
    return u;
  };

  order.forEach((s) => {
    let wandOben = -Infinity;
    for (const e of x.elements) {
      if (e.storey !== s.i || !e.type.startsWith('IFCWALL')) continue;
      for (let j = 2; j < e.tris.length; j += 3) wandOben = Math.max(wandOben, e.tris[j]);
    }
    const h = geschossHoehe(
      s.elevation,
      umrisseVon(s.i),
      order.filter((o) => o.elevation > s.elevation + 1e-6).map((o) => ({ name: o.name, kote: o.elevation, umriss: umrisseVon(o.i) })),
      // geschosshoch tiefer: „Fundament“ dicht unter dem Kriechkeller ist kein Geschoss
      order.filter((o) => o.elevation <= s.elevation - GESCHOSSHOCH + 1e-6).map((o) => umrisseVon(o.i)),
      wandOben,
      oberkantenVon(x, s.i),
    );
    const st = createStorey(s.name, round(Math.max(h.hoehe, 0.1), 3));
    const oberkante = h.bisOberkante !== undefined ? ` (bis zur Oberkante der Wände wären es ${fmt(h.bisOberkante)} m)` : '';
    if (h.teilweise.length)
      hoehenHinweise.push({
        geschoss: st.id,
        text: `${s.name}: Darüber liegt teilweise ein anderes Geschoss (${h.teilweise.map((t) => `${t.name} über ${fmt(t.anteil * 100, 0)} %`).join(', ')}) – Geschosshöhe ${fmt(st.hoehe)} m ${h.bis ? `bis zum Fußboden „${h.bis}“` : 'aus dem Modell geschätzt (Oberkante der Wände, sonst 3 m)'} angesetzt, bitte prüfen${h.podest ? ` (bis zum Fußboden „${h.podest.name}“ wären es ${fmt(h.podest.hoehe)} m, z. B. bei einem Kriechkeller)` : ''}${oberkante}.`,
      });
    else if (h.reichtWeiter)
      hoehenHinweise.push({
        geschoss: st.id,
        text: `${s.name}: Der Fußboden „${h.bis}“ liegt nur ${fmt(st.hoehe)} m höher, die Bauteile reichen aber darüber hinaus – Geschosshöhe ${fmt(st.hoehe)} m bis zu diesem Fußboden angesetzt, bitte prüfen${oberkante}.`,
      });
    st.elevation = round(s.elevation, 3);
    if (s.globalId) st.ifcId = s.globalId;
    storeys.push(st);
    storeyByIfcIndex.set(s.i, st);
  });
  report.push(...hoehenHinweise.map((h) => h.text));
  if (!storeys.length) {
    const st = createStorey('EG', 3);
    st.elevation = 0;
    storeys.push(st);
    report.push('Keine Geschosse (IfcBuildingStorey) gefunden – alles wurde einem Geschoss zugeordnet.');
  }
  const storeyFor = (i: number) => storeyByIfcIndex.get(i) ?? storeys[0];

  // Bodenplatte des untersten Geschosses: BRI ab Unterkante Platte einschließlich Dämmung darunter (DIN 277:2021-08, 7.1)
  if (order.length) {
    const unten = order[0];
    const sohle = sohlenDicke(x.elements, unten.elevation);
    if (sohle !== undefined) {
      storeyFor(unten.i).sohle = sohle;
      report.push(
        `${storeyFor(unten.i).name}: Bodenplatte ${fmt(sohle, 3)} m (Unterkante Platte bis Fußboden) – der BRI rechnet ab dieser Unterkante. Dämmschicht unter der Bodenplatte prüfen: sie zählt nach DIN 277 mit.`,
      );
    } else report.push(`${storeyFor(unten.i).name}: keine Bodenplatte gefunden – Dicke inkl. Dämmung darunter im Geschoss eintragen, damit der BRI ab Unterkante Platte rechnet.`);
  }

  // Geschossschnitt als hinterlegter Plan
  if (o.planSchnitthoehe && o.planSchnitthoehe > 0) {
    let n = 0;
    for (const st of storeys) {
      const cut = (st.elevation ?? 0) + o.planSchnitthoehe;
      const bg = sectionPlan(x.elements, cut, `IFC-Schnitt +${o.planSchnitthoehe.toFixed(2).replace('.', ',')} m`);
      if (bg) {
        st.background = bg;
        n++;
      }
    }
    report.push(`${n} Geschossschnitte (${o.planSchnitthoehe.toFixed(2).replace('.', ',')} m über Fußboden) als Plan hinterlegt – Fang und „Erkennen“ arbeiten darauf.`);
  }

  // Räume
  // üblicher Fußboden je Geschoss: Median der Zonenunterseiten (nach Fläche) – Abweichungen sind Split-Level
  const bodenJeGeschoss = new Map<number, number>();
  for (const i of new Set(x.spaces.map((sp) => sp.storey))) {
    const werte = x.spaces
      .filter((sp) => sp.storey === i)
      .map((sp) => ({ z: raumBoden(sp.tris), a: Math.max(polygonArea(footprintFromTriangles(sp.tris) ?? []), 0.01) }))
      .filter((v): v is { z: number; a: number } => v.z !== undefined)
      .sort((a, b) => a.z - b.z);
    const summe = werte.reduce((s, v) => s + v.a, 0);
    let acc = 0;
    for (const v of werte) {
      acc += v.a;
      if (acc >= summe / 2) {
        bodenJeGeschoss.set(i, v.z);
        break;
      }
    }
  }
  const splitLevel: string[] = [];
  if (o.rooms) {
    let n = 0;
    let putz = 0;
    let keineWofl = 0;
    let ohneKategorie = 0;
    const abzugAusreisser: string[] = [];
    const imKeller: string[] = [];
    const treppen: string[] = [];
    const terrassen: string[] = [];
    for (const sp of x.spaces) {
      if (!imGebaeude(sp.storey)) continue; // Zonen im Lageplan werden Lageplan-Flächen
      const pts = footprintFromTriangles(sp.tris);
      if (!pts) {
        report.push(`Raum „${sp.longName || sp.name}“: Grundfläche konnte nicht ermittelt werden.`);
        continue;
      }
      const st = storeyFor(sp.storey);
      const room = createRoom(pts, sp.name, sp.longName || sp.name);
      if (sp.globalId) room.ifcId = sp.globalId;
      // Split-Level: Fußboden des Raums gegenüber dem üblichen Fußboden der Zonen dieses Geschosses
      const boden = raumBoden(sp.tris);
      const ueblich = bodenJeGeschoss.get(sp.storey);
      if (boden !== undefined && ueblich !== undefined && Math.abs(boden - ueblich) >= SPLIT_LEVEL_MIN) {
        room.versatz = round(boden - ueblich, 3);
        splitLevel.push(`${room.nummer} ${room.name} ${room.versatz > 0 ? '+' : ''}${fmt(room.versatz, 2)} m`);
      }
      room.nutzung = guessNutzung(room.name);
      const geo = polygonArea(pts);
      const notes: string[] = [];
      // Nettofläche der Zone kleiner als ihre Geometrie (Archicad: z. B. 3 % Putzabzug bei Rohbaumaßen, aber auch Stützen-
      // oder Nischenabzüge) → als Abzug je Raum übernehmen, neutral benannt; Werte deutlich abseits von 3 % einzeln melden
      if (sp.netFloorArea !== undefined && geo > 0) {
        const r = sp.netFloorArea / geo;
        if (r > 0.94 && r < 0.998) {
          room.putzabzug = round((1 - r) * 100, 1);
          notes.push(`Abzug aus IFC-Nettofläche ${fmt(room.putzabzug, 1)} %`);
          putz++;
          if (Math.abs(room.putzabzug - 3) > 0.5) abzugAusreisser.push(`${room.nummer} ${room.name} ${fmt(room.putzabzug, 1)} %`);
        } else if (Math.abs(r - 1) >= 0.002) notes.push(`IFC-Nettofläche ${fmt(sp.netFloorArea)} m²`);
      }
      // lichte Höhen aus dem Raumkörper (Dachschrägen) für die WoFlV
      const hc = heightClasses(sp.tris);
      const gemischt = !!hc && hc.a2 < 1 - 1e-6;
      if (hc && gemischt) notes.push(`lichte Höhe ≥ 2 m: ${fmt(hc.a2 * 100, 0)} %, 1–2 m: ${fmt(hc.a12 * 100, 0)} %, < 1 m: ${fmt(hc.a01 * 100, 0)} %`);
      const art = woflArt(room.name, st, room.nutzung);
      // Balkone, Loggien, Terrassen: nicht allseitig umschlossen (DIN 277: Sonderfall S). Eine ebenerdige, nicht
      // unterbaute Terrasse gehört gar nicht zur BGF (6.1 a) – das lässt sich am Modell nicht sicher erkennen: nennen
      if (art === 'freisitz') room.umschliessung = 'S';
      if (art === 'freisitz' && /terrasse/i.test(room.name) && !/dach/i.test(room.name)) terrassen.push(`${room.nummer} ${room.name}`.trim());
      if (o.wohnflaeche) {
        const wohnung = o.wohnung === 'geschoss' ? st.name : o.wohnung === 'zone' ? (sp.kategorie ?? '').trim() : o.wohnungName?.trim() || 'WE 01';
        if (o.wohnung === 'zone' && !wohnung && art !== 'keine') ohneKategorie++;
        if (art === 'freisitz') room.wofl = { kategorie: 'freisitz', wohnung };
        else if (art === 'wohnen')
          // gemischte Höhe: Raumteile nach lichter Höhe (Teilflächen) statt gerundetem Mischfaktor – Wohnfläche exakt
          room.wofl = hc && gemischt ? { kategorie: 'hoehen', anteile: { h2: round(hc.a2, 6), h12: round(hc.a12, 6), h01: round(hc.a01, 6) }, wohnung } : { kategorie: 'voll', wohnung };
        else {
          keineWofl++;
          if (istKellergeschoss(st)) imKeller.push(`${room.nummer} ${room.name}`.trim());
        }
        const h = woflHinweis(room.name);
        if (h && art === 'wohnen') treppen.push(`${room.nummer} ${room.name}`.trim());
      }
      if (notes.length) room.bemerkung = notes.join('; ');
      st.shapes.push(room);
      n++;
    }
    report.push(`${raeume(n)} aus IFC-Zonen übernommen.`);
    if (splitLevel.length) report.push(`Split-Level erkannt (Fußboden gegenüber dem Geschoss): ${splitLevel.join(', ')} – im BRI berücksichtigt.`);
    if (o.wohnflaeche && keineWofl) report.push(`${raeume(keineWofl)} nicht als Wohnfläche angerechnet (Keller, Technik, Treppenhaus, Garage, Dachboden …) – Vorschlag nach Raumname, bei Bedarf im Raum ändern.`);
    if (imKeller.length)
      report.push(`Vorschlag „keine Wohnfläche“, weil im Kellergeschoss: ${imKeller.join(', ')} – bei einer Souterrainwohnung die Geschossart auf „Normalgeschoss“ setzen.`);
    if (terrassen.length)
      report.push(
        `Terrassen als Sonderfall S übernommen: ${terrassen.join(', ')} – ist eine davon ebenerdig und nicht unterbaut, gehört sie nicht zur BGF (DIN 277, 6.1 a): im Raum „außerhalb der BGF – nur Wohnfläche“ wählen.`,
      );
    if (treppen.length) report.push(`Räume mit Treppe angerechnet: ${treppen.join(', ')} – die Treppenfläche als Abzugsfläche „nur Wohnfläche“ erfassen (§ 3 Abs. 3 Nr. 2 WoFlV).`);
    if (putz) report.push(`${raeume(putz)} mit Abzug aus der IFC-Nettofläche übernommen (Nettofläche kleiner als die Zonengeometrie, z. B. 3 % Putzabzug bei Rohbaumaßen).`);
    if (abzugAusreisser.length) report.push(`Abzug aus der IFC-Nettofläche deutlich abseits von 3 % – bitte prüfen: ${abzugAusreisser.join(', ')}.`);
    if (ohneKategorie) report.push(`${raeume(ohneKategorie)} ohne Zonenkategorie – keiner Wohnung zugeordnet, bitte im Raum ergänzen.`);
    if (o.wohnflaeche && o.wohnung === 'geschoss')
      report.push('Hinweis: Wohnungen heißen wie die Geschosse – bei Einfamilienhaus oder Maisonette (eine Wohnung über mehrere Geschosse) ist die Wohnfläche so falsch gegliedert (WoFlV: Wohnfläche je Wohnung).');
  }

  // BGF-Umrisse
  if (o.outlines) {
    order.forEach((s, k) => {
      const st = storeyFor(s.i);
      let outlines = umrisseVon(s.i);
      // Dachgeschoss: BGF bis dorthin, wo die Dachhaut die Fußbodenebene schneidet (nicht nur bis zu den Drempel-/Innenwänden)
      const below = k > 0 ? storeyFor(order[k - 1].i).shapes.filter((x): x is OutlineShape => x.kind === 'outline' && !x.subtract).map((x) => x.points) : [];
      const dach = dachUeberFussboden(x.elements.filter((e) => e.storey === s.i && isRoofPart(e)), s.elevation);
      if (outlines.length && below.length && dach.length && anteilUeberdeckt(outlines, dach) > 0.5) {
        const vorher = outlines.reduce((a, q) => a + polygonArea(q), 0);
        const { teile, oeffnungen } = umrissTeile(x, s.i);
        const erweitert = outlinesFromParts(teile, oeffnungen, { flaechen: dach, innerhalb: below });
        const nachher = erweitert.reduce((a, q) => a + polygonArea(q), 0);
        if (nachher > vorher + 0.5) {
          outlines = erweitert;
          report.push(`${st.name}: BGF bis zur Dachhaut erweitert (+${fmt(nachher - vorher)} m² gegenüber den Wänden).`);
        }
      }
      outlines.forEach((pts, k) => {
        const ol: OutlineShape = createOutline(pts, outlines.length > 1 ? `BGF ${k + 1}` : 'BGF');
        st.shapes.unshift(ol);
      });
      if (!outlines.length) report.push(`Geschoss ${st.name} ohne BGF übernommen (keine Wände/Stützen) – falls begehbar und nutzbar (z. B. Spitzboden), BGF-Umriss ergänzen.`);
    });
  }

  // Dach aus Modell
  let dachModell: DachModell | undefined;
  if (o.roof) {
    const roofParts = x.elements.filter((e) => isRoofPart(e) && imGebaeude(e.storey));
    const tris = upwardTriangles(roofParts);
    // Wände und Fenster zum Vermessen der Gauben
    const waende = o.dachform
      ? x.elements.filter((e) => imGebaeude(e.storey) && (e.type.startsWith('IFCWALL') || e.type === 'IFCWINDOW' || istGaube(e))).map((e) => e.tris)
      : [];
    if (tris.length) {
      dachModell = { name: 'IFC-Dach', triangles: tris };
      const tmp = createProject();
      tmp.storeys = storeys;
      tmp.dachModell = dachModell;
      storeys.forEach((st) => {
        for (const s of st.shapes) {
          if (s.kind !== 'outline') continue;
          const probe: OutlineShape = { ...s, dach: { typ: 'modell', traufhoehe: st.hoehe, neigung: 0 } };
          const r = modellRoofParams(tmp, st, probe);
          const m = meshRoofStats(dachModell!, s.points, r.floorZ, st.hoehe, r.cap);
          const full = polygonArea(s.points) * st.hoehe;
          // nur dort, wo das Dach den Körper tatsächlich begrenzt oder darüber kein Geschoss mit BGF liegt
          if (m.abdeckung > 0.02 && Math.abs(m.volumen - full) > 0.01) s.dach = probe.dach;
          // oberster Abschluss: Dachform und Gauben erkennen, damit der BRI mit Formeln ausgewiesen werden kann
          if (o.dachform && s.dach?.typ === 'modell' && r.cap === Infinity) {
            const e = dachAusModell(dachModell!, s.points, r.floorZ, waende);
            if (e.dach) {
              // Abweichung zum Modell als Fußnote im Rechenweg (nachprüfbar)
              s.dach = { ...e.dach, modellAbweichung: round(e.abweichung, 4) };
              report.push(`${st.name}: ${e.text} erkannt (Abweichung zum Modell ${(e.abweichung * 100).toFixed(1).replace('.', ',')} %).`);
            } else report.push(`${st.name}: Dachform nicht übernommen (${e.grund}) – BRI bis zur Dachhaut aus dem Modell.`);
          }
        }
      });
      // Geschosse ohne BGF (z. B. Spitzboden/Dachspitze als eigenes Geschoss)
      for (const st of storeys) {
        if (!st.shapes.some((s) => s.kind === 'outline')) {
          report.push(`${st.name}: ohne BGF-Umriss – der Rauminhalt darüber (z. B. Dachspitze) wird dem Geschoss darunter bis zur Dachhaut zugerechnet.`);
        }
      }
      report.push(`Dach aus ${anzahl(roofParts.length, 'Dachbauteil', 'Dachbauteilen')} übernommen (BRI bis zur Dachhaut).`);
    } else report.push('Keine Dachbauteile (IfcRoof, IfcSlab.ROOF) gefunden – Dachform bei Bedarf manuell wählen.');
  }

  // Bodenplatte höherer Geschosse dort, wo kein Geschoss darunter liegt (nicht unterkellerter Anbau, Erker):
  // Platte am Fußboden dieses Geschosses, deren Grundriss in diesem Teil liegt
  if (o.outlines) {
    const tmp = createProject('tmp');
    tmp.storeys = storeys;
    for (const st of storeys) {
      if (st.sohle !== undefined || st.elevation === undefined) continue;
      const frei = st.shapes.filter((s): s is OutlineShape => s.kind === 'outline' && !s.subtract).map((s) => sohlenPolygon(s, st, tmp)).flat();
      if (!frei.length || storeys.indexOf(st) === 0) continue;
      const d = sohlenDicke(x.elements, st.elevation, (p) => inMP(p, frei));
      if (d !== undefined) {
        st.sohle = d;
        report.push(`${st.name}: Bodenplatte ${fmt(d, 3)} m unter dem nicht unterkellerten Teil – zählt dort zum BRI.`);
      }
    }
  }

  const lageplan = lageplanAusIfc(x, lageplanIdx, storeys, report);
  // Stand der übernommenen Werte merken – für den Abgleich beim erneuten Import (ifcAbgleich.ts)
  for (const st of storeys) {
    st.ifcStand = ifcStandVon(st, STOCKWERK_FELDER);
    for (const sh of st.shapes) {
      sh.ifcStand = ifcStandVon(sh, sh.kind === 'room' ? RAUM_FELDER : UMRISS_FELDER);
      // Wohnfläche nur dann Teil des Stands, wenn dieser Import sie abgeleitet hat (Option „Wohnfläche“)
      if (sh.kind === 'room') {
        if (o.wohnflaeche) sh.ifcStand[WOFL_ABGELEITET] = true;
        else delete sh.ifcStand.wofl;
      }
    }
  }
  for (const f of lageplan?.flaechen ?? []) f.ifcStand = ifcStandVon(f, LAGEPLAN_FELDER);
  // Geländeoberfläche als Höhenfeld: Gelände und Geländeelemente sowie Bauteile des Lageplan-Geschosses
  const gelaendeTeile = x.elements.filter(
    (e) => (istGelaendeElement(e) || lageplanIdx.has(e.storey)) && !e.type.startsWith('IFCFURNISHING') && e.type !== 'IFCOPENINGELEMENT',
  );
  const gelaendeTris = upwardTriangles(gelaendeTeile);
  const gelaendeModell = gelaendeTris.length ? { name: 'IFC-Gelände', triangles: gelaendeTris } : undefined;
  if (gelaendeModell) report.push('Geländeoberfläche aus dem Modell übernommen – TERRIO (GRZ-Nachweis) prüft die Geschossigkeit am tatsächlichen Geländeverlauf.');
  return { storeys, dachModell, gelaendeModell, lageplan, report, hoehenHinweise };
}

/* ---------- Stand für den erneuten Import ---------- */

/** Felder, die aus der IFC kommen und beim erneuten Import abgeglichen werden */
export const STOCKWERK_FELDER = ['name', 'elevation', 'hoehe', 'sohle'] as const;
/** Merker im Stand eines Raums: Die Wohnfläche stammt aus dem Import (sonst ist sie eine Angabe des Nutzers) */
export const WOFL_ABGELEITET = 'woflAusImport';
export const RAUM_FELDER = ['points', 'name', 'nummer', 'nutzung', 'putzabzug', 'versatz', 'wofl', 'bemerkung'] as const;
export const UMRISS_FELDER = ['points', 'dach'] as const;
export const LAGEPLAN_FELDER = ['points', 'name', 'nutzung', 'versiegelung', 'hoehe', 'nachbar'] as const;

/** Kopie der genannten Felder (ohne undefined), unabhängig vom Objekt */
export function ifcStandVon(o: object, felder: readonly string[]): IfcStand {
  const out: IfcStand = {};
  for (const k of felder) {
    const v = (o as Record<string, unknown>)[k];
    if (v !== undefined) out[k] = structuredClone(v);
  }
  return out;
}

/* ---------- Höhenlagen ---------- */

/** kleinster Höhenunterschied, ab dem ein Raum als tiefer/höher liegend gilt (Split-Level) */
const SPLIT_LEVEL_MIN = 0.05;

/** Fußboden eines Raumkörpers: Höhe der größten nach unten zeigenden Fläche (sonst tiefster Punkt) */
export function raumBoden(t: ArrayLike<number>): number | undefined {
  const flaeche = new Map<number, number>();
  let min = Infinity;
  for (let i = 0; i + 8 < t.length; i += 9) {
    const z0 = t[i + 2];
    const z1 = t[i + 5];
    const z2 = t[i + 8];
    min = Math.min(min, z0, z1, z2);
    if (Math.max(z0, z1, z2) - Math.min(z0, z1, z2) > 0.01) continue;
    const a = Math.abs((t[i + 3] - t[i]) * (t[i + 7] - t[i + 1]) - (t[i + 6] - t[i]) * (t[i + 4] - t[i + 1])) / 2;
    const k = Math.round(((z0 + z1 + z2) / 3) * 100);
    flaeche.set(k, (flaeche.get(k) ?? 0) + a);
  }
  if (!Number.isFinite(min)) return undefined;
  // waagerechte Flächen von unten nach oben: die unterste mit nennenswerter Fläche ist der Boden
  const ebenen = [...flaeche.entries()].sort((a, b) => a[0] - b[0]);
  const gross = Math.max(0, ...ebenen.map(([, a]) => a));
  const boden = ebenen.find(([, a]) => a >= 0.25 * gross);
  return boden ? boden[0] / 100 : min;
}

/**
 * Dicke der Bodenplatte unter dem untersten Geschoss: Abstand Fußboden (Geschosskote) bis Unterseite der
 * größten Decke/Bodenplatte, deren Oberseite in Höhe des Fußbodens liegt. Fundamente zählen nicht.
 */
export function sohlenDicke(elements: IfcMeshPart[], fussboden: number, imBereich?: (p: Point) => boolean): number | undefined {
  let best: { flaeche: number; unten: number } | undefined;
  for (const e of elements) {
    if (e.type !== 'IFCSLAB' || e.predefinedType === 'ROOF' || e.predefinedType === 'LANDING') continue;
    let oben = -Infinity;
    let unten = Infinity;
    let flaeche = 0;
    const t = e.tris;
    // nur Platten, deren Mitte im gesuchten Bereich liegt (z. B. Teil ohne Geschoss darunter)
    if (imBereich && t.length >= 9) {
      let sx = 0;
      let sy = 0;
      const n = t.length / 3;
      for (let i = 0; i < t.length; i += 3) {
        sx += t[i];
        sy += t[i + 1];
      }
      if (!imBereich({ x: sx / n, y: sy / n })) continue;
    }
    for (let i = 0; i + 8 < t.length; i += 9) {
      oben = Math.max(oben, t[i + 2], t[i + 5], t[i + 8]);
      unten = Math.min(unten, t[i + 2], t[i + 5], t[i + 8]);
      flaeche += Math.abs((t[i + 3] - t[i]) * (t[i + 7] - t[i + 1]) - (t[i + 6] - t[i]) * (t[i + 4] - t[i + 1])) / 2;
    }
    // Oberseite höchstens 60 cm unter bzw. 5 cm über dem Fußboden (Rohfußboden oder Fertigfußboden als Kote)
    if (oben < fussboden - 0.6 || oben > fussboden + 0.05 || unten >= fussboden - 0.03) continue;
    if (!best || flaeche > best.flaeche) best = { flaeche, unten };
  }
  if (!best) return undefined;
  const d = round(fussboden - best.unten, 3);
  return d >= 0.05 && d <= 1.5 ? d : undefined;
}

/* ---------- Lageplan ---------- */

/**
 * Flächen des Lageplans: Bauteile und Zonen im Geschoss „Lageplan“ sowie Gelände (IfcSite) und
 * Geländeelemente (IfcGeographicElement) aus allen Geschossen.
 * Nutzung und Versiegelung werden aus dem Namen vorgeschlagen, die Höhe der Oberseite übernommen;
 * Flächen ohne Verbindung zum Gebäude (auch über andere Flächen) gelten als Nachbargrundstück.
 */
function lageplanAusIfc(x: IfcExtract, lageplanIdx: Set<number>, storeys: Storey[], report: string[]): Lageplan | undefined {
  const quellen: { id: string; name: string; text: string; tris: ArrayLike<number> }[] = [];
  let ausAnderenGeschossen = 0;
  for (const e of x.elements) {
    const gelaende = istGelaendeElement(e);
    if (!(lageplanIdx.has(e.storey) || gelaende)) continue;
    if (e.type.startsWith('IFCFURNISHING') || e.type === 'IFCOPENINGELEMENT') continue;
    if (gelaende && e.storey >= 0 && !lageplanIdx.has(e.storey)) ausAnderenGeschossen++;
    quellen.push({ id: e.globalId ?? `#${e.expressId}`, name: e.name || (gelaende ? 'Gelände' : e.type), text: `${e.name} ${e.predefinedType} ${gelaende ? '' : e.type}`, tris: e.tris });
  }
  for (const sp of x.spaces) {
    if (!lageplanIdx.has(sp.storey)) continue;
    quellen.push({ id: sp.globalId ?? `#${sp.expressId}`, name: sp.longName || sp.name, text: `${sp.name} ${sp.longName}`, tris: sp.tris });
  }
  if (!quellen.length) return undefined;

  const flaechen: LageplanFlaeche[] = [];
  for (const q of quellen) {
    const tris = Float32Array.from(q.tris as ArrayLike<number>);
    const hoehe = oberflaechenHoehe(tris);
    let teil = 0;
    for (const pts of outlinesFromParts([tris])) {
      if (polygonArea(pts) < 0.2) continue;
      const nutzung = nutzungAusText(q.text);
      flaechen.push({
        ...createLageplanFlaeche(pts, q.name),
        // ein Bauteil kann mehrere getrennte Flächen ergeben: Teilnummer an die GlobalId
        ifcId: `${q.id}/${teil++}`,
        nutzung,
        versiegelung: versiegelungAusText(q.text, nutzung),
        ...(hoehe !== undefined ? { hoehe: round(hoehe, 3) } : {}),
      });
    }
  }
  const haus = storeys.flatMap((s) => s.shapes.filter((sh) => sh.kind === 'outline' && !sh.subtract).map((sh) => sh.points));
  let nachbarn = 0;
  if (haus.length) {
    const eigen = new Set<number>();
    const queue: Point[][] = [...haus];
    while (queue.length) {
      const a = queue.pop()!;
      flaechen.forEach((f, i) => {
        if (!eigen.has(i) && beruehren(a, f.points)) {
          eigen.add(i);
          queue.push(f.points);
        }
      });
    }
    flaechen.forEach((f, i) => {
      if (!eigen.has(i)) {
        f.nachbar = true;
        nachbarn++;
      }
    });
  }
  report.push(
    `Lageplan: ${flaechen.length} Flächen übernommen${nachbarn ? `, davon ${nachbarn} ohne Verbindung zum Gebäude als Nachbargrundstück markiert` : ''}${ausAnderenGeschossen ? `, ${ausAnderenGeschossen} Geländeelemente aus anderen Geschossen zugeordnet` : ''} – für den GRZ/GFZ-Nachweis (Nutzung und Versiegelung aus den Namen vorgeschlagen).`,
  );
  return { flaechen };
}


/**
 * mittlere Höhe der Oberseite, flächengewichtet: ein Dreieck gehört zur Oberseite, wenn an seinem
 * Schwerpunkt kein anderes Dreieck höher liegt (unabhängig vom Umlaufsinn der Dreiecke)
 */
function oberflaechenHoehe(t: Float32Array): number | undefined {
  const tris: { a: number[]; b: number[]; c: number[]; area: number }[] = [];
  for (let i = 0; i + 8 < t.length; i += 9) {
    const a = [t[i], t[i + 1], t[i + 2]];
    const b = [t[i + 3], t[i + 4], t[i + 5]];
    const c = [t[i + 6], t[i + 7], t[i + 8]];
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    if (area > 1e-9) tris.push({ a, b, c, area });
  }
  const zAt = (tr: (typeof tris)[number], x: number, y: number) => {
    const { a, b, c } = tr;
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den;
    const l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den;
    const l3 = 1 - l1 - l2;
    return l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6 ? l1 * a[2] + l2 * b[2] + l3 * c[2] : NaN;
  };
  let sum = 0;
  let w = 0;
  for (const tr of tris) {
    const x = (tr.a[0] + tr.b[0] + tr.c[0]) / 3;
    const y = (tr.a[1] + tr.b[1] + tr.c[1]) / 3;
    const z = (tr.a[2] + tr.b[2] + tr.c[2]) / 3;
    if (tris.some((o) => o !== tr && zAt(o, x, y) > z + 0.01)) continue;
    sum += z * tr.area;
    w += tr.area;
  }
  return w > 0 ? sum / w : undefined;
}

/** berühren oder überlappen sich zwei Polygone (5 cm Toleranz)? */
function beruehren(a: Point[], b: Point[]): boolean {
  const nah = (p: Point, q: Point[]) => pointInPolygon(p, q) || distanceToEdges(p, q) <= 0.05;
  return a.some((p) => nah(p, b)) || b.some((p) => nah(p, a));
}

/* ---------- Raumhöhen ---------- */

/**
 * Flächenanteile nach lichter Höhe, exakt aus den ebenen Deckenflächen des Raumkörpers:
 * jedes Deckendreieck wird an den Höhenlinien 1 m und 2 m über dem Boden geschnitten.
 */
export function heightClasses(tris: Float32Array): { a2: number; a12: number; a01: number } | null {
  let floor = Infinity;
  for (let k = 2; k < tris.length; k += 3) floor = Math.min(floor, tris[k]);
  let total = 0;
  let ge1 = 0;
  let ge2 = 0;
  for (let i = 0; i + 8 < tris.length; i += 9) {
    const P = [0, 1, 2].map((j) => ({ x: tris[i + j * 3], y: tris[i + j * 3 + 1], z: tris[i + j * 3 + 2] - floor }));
    // Bodenflächen und senkrechte Flächen auslassen
    if ((P[0].z + P[1].z + P[2].z) / 3 < 0.05) continue;
    const det = (P[1].x - P[0].x) * (P[2].y - P[0].y) - (P[2].x - P[0].x) * (P[1].y - P[0].y);
    if (Math.abs(det) < 1e-9) continue;
    // Ebene z = a·x + b·y + c
    const a = ((P[1].z - P[0].z) * (P[2].y - P[0].y) - (P[2].z - P[0].z) * (P[1].y - P[0].y)) / det;
    const b = ((P[2].z - P[0].z) * (P[1].x - P[0].x) - (P[1].z - P[0].z) * (P[2].x - P[0].x)) / det;
    const c = P[0].z - a * P[0].x - b * P[0].y;
    const poly = P.map((p) => ({ x: p.x, y: p.y }));
    total += polygonArea(poly);
    ge1 += polygonArea(clipHalfPlane(poly, [-a, -b, 1 - c]));
    ge2 += polygonArea(clipHalfPlane(poly, [-a, -b, 2 - c]));
  }
  if (total < 1e-9) return null;
  return { a2: ge2 / total, a12: (ge1 - ge2) / total, a01: (total - ge1) / total };
}

const fmt = (v: number, d = 2) => v.toFixed(d).replace('.', ',');

/* ---------- Grundfläche eines Raums ---------- */

/**
 * Grundfläche aus einem Raumkörper: Randkanten der nach unten zeigenden Bodendreiecke,
 * zu Linienzügen verkettet; der größte ist der Umriss.
 */
export function footprintFromTriangles(t: Float32Array): Point[] | null {
  let minZ = Infinity;
  for (let k = 2; k < t.length; k += 3) minZ = Math.min(minZ, t[k]);
  const key = (x: number, y: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
  const edges = new Map<string, { a: Point; b: Point; ka: string; kb: string; n: number }>();
  for (let i = 0; i + 8 < t.length; i += 9) {
    const z = [t[i + 2], t[i + 5], t[i + 8]];
    if (z.some((v) => Math.abs(v - minZ) > 0.02)) continue;
    const p = [0, 1, 2].map((j) => ({ x: t[i + j * 3], y: t[i + j * 3 + 1] }));
    if (Math.abs(signedArea(p)) < 1e-10) continue;
    for (let j = 0; j < 3; j++) {
      const a = p[j];
      const b = p[(j + 1) % 3];
      const ka = key(a.x, a.y);
      const kb = key(b.x, b.y);
      if (ka === kb) continue;
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const e = edges.get(id);
      if (e) e.n++;
      else edges.set(id, { a, b, ka, kb, n: 1 });
    }
  }
  const boundary = [...edges.values()].filter((e) => e.n === 1);
  if (boundary.length < 3) return null;
  // ungerichtet verketten
  const adj = new Map<string, { p: Point; other: string; id: number }[]>();
  boundary.forEach((e, id) => {
    if (!adj.has(e.ka)) adj.set(e.ka, []);
    if (!adj.has(e.kb)) adj.set(e.kb, []);
    adj.get(e.ka)!.push({ p: e.b, other: e.kb, id });
    adj.get(e.kb)!.push({ p: e.a, other: e.ka, id });
  });
  const used = new Set<number>();
  let best: Point[] | null = null;
  let bestA = 0;
  for (let s = 0; s < boundary.length; s++) {
    if (used.has(s)) continue;
    const loop: Point[] = [boundary[s].a];
    used.add(s);
    let cur = boundary[s].kb;
    let curP = boundary[s].b;
    const start = boundary[s].ka;
    for (let guard = 0; guard < boundary.length + 2 && cur !== start; guard++) {
      loop.push(curP);
      const nx = adj.get(cur)?.find((c) => !used.has(c.id));
      if (!nx) break;
      used.add(nx.id);
      cur = nx.other;
      curP = nx.p;
    }
    const a = Math.abs(signedArea(loop));
    if (loop.length >= 3 && a > bestA) {
      bestA = a;
      best = loop;
    }
  }
  if (!best) return null;
  const clean = cleanupPolygon(best.map((p) => ({ x: round(p.x, 4), y: round(p.y, 4) })));
  return clean.length >= 3 ? orientCw(clean) : null;
}

/* ---------- BGF-Umriss aus Bauteilen ---------- */

/**
 * BGF-Außenkontur aus Wänden, Stützen und Raumkörpern.
 * Fenster und Türen (openings) zählen nur dort, wo sie eine Lücke zwischen zwei Wandstücken schließen
 * (raumhohe Öffnungen ohne Sturz); Fensterbänke und Rahmen vor bzw. hinter der Fassade bleiben außen vor,
 * sonst entstehen Zacken in der Umrisslinie.
 */
export function outlinesFromParts(parts: Float32Array[], openings: Float32Array[] = [], erweiterung?: Erweiterung): Point[][] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const t of parts) {
    for (let k = 0; k < t.length; k += 3) {
      minX = Math.min(minX, t[k]);
      maxX = Math.max(maxX, t[k]);
      minY = Math.min(minY, t[k + 1]);
      maxY = Math.max(maxY, t[k + 1]);
    }
  }
  for (const pl of erweiterung?.innerhalb ?? []) {
    for (const p of pl) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (!Number.isFinite(minX)) return [];
  const size = Math.max(maxX - minX, maxY - minY);
  const res = Math.max(0.01, size / 2500);
  const pad = 3;
  const w = Math.ceil((maxX - minX) / res) + 2 * pad;
  const h = Math.ceil((maxY - minY) / res) + 2 * pad;
  const ox = minX - pad * res;
  const oy = minY - pad * res;
  const mask = new Uint8Array(w * h);
  const segs: number[] = [];
  for (const t of parts) {
    for (let i = 0; i + 8 < t.length; i += 9) {
      const ax = (t[i] - ox) / res;
      const ay = (t[i + 1] - oy) / res;
      const bx = (t[i + 3] - ox) / res;
      const by = (t[i + 4] - oy) / res;
      const cx = (t[i + 6] - ox) / res;
      const cy = (t[i + 7] - oy) / res;
      fillTriangle(mask, w, h, ax, ay, bx, by, cx, cy);
      // Kanten für die exakte Einpassung (senkrechte Flächen ergeben entartete Dreiecke → auslassen)
      const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area2) > 1e-6) segs.push(t[i], t[i + 1], t[i + 3], t[i + 4], t[i + 3], t[i + 4], t[i + 6], t[i + 7], t[i + 6], t[i + 7], t[i], t[i + 1]);
    }
  }
  if (openings.length) bridgeOpenings(mask, w, h, openings, ox, oy, res);
  if (erweiterung) {
    // Flächen unter der Dachhaut, soweit sie innerhalb des Geschosses darunter liegen
    const tmp = new Uint8Array(w * h);
    for (const pl of erweiterung.flaechen) {
      for (let k = 1; k + 1 < pl.length; k++) {
        const P = (p: Point) => [(p.x - ox) / res, (p.y - oy) / res] as const;
        const [ax, ay] = P(pl[0]);
        const [bx, by] = P(pl[k]);
        const [cx, cy] = P(pl[k + 1]);
        fillTriangle(tmp, w, h, ax, ay, bx, by, cx, cy);
      }
    }
    for (let q = 0; q < w * h; q++) {
      if (!tmp[q] || mask[q]) continue;
      const c = { x: ox + ((q % w) + 0.5) * res, y: oy + (Math.floor(q / w) + 0.5) * res };
      if (erweiterung.innerhalb.some((pl) => pointInPolygon(c, pl))) mask[q] = 1;
    }
    // Kanten des Geschosses darunter zum Einpassen
    for (const pl of erweiterung.innerhalb) for (let i = 0; i < pl.length; i++) segs.push(pl[i].x, pl[i].y, pl[(i + 1) % pl.length].x, pl[(i + 1) % pl.length].y);
  }
  // Löcher füllen: alles, was nicht von außen erreichbar ist, gehört zum Gebäude
  const outside = new Uint8Array(w * h);
  const stack: number[] = [0];
  outside[0] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const j of nb) {
      if (j >= 0 && !outside[j] && !mask[j]) {
        outside[j] = 1;
        stack.push(j);
      }
    }
  }
  // Zusammenhangskomponenten des Gebäudes
  const label = new Int32Array(w * h).fill(-1);
  const grid = new SegmentGrid(segs);
  const result: Point[][] = [];
  let comp = 0;
  for (let s = 0; s < w * h; s++) {
    if (outside[s] || label[s] >= 0) continue;
    const sub = new Uint8Array(w * h);
    const st = [s];
    label[s] = comp;
    let count = 0;
    while (st.length) {
      const i = st.pop()!;
      sub[i] = 1;
      count++;
      const x = i % w;
      const y = (i - x) / w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) {
        if (j >= 0 && !outside[j] && label[j] < 0) {
          label[j] = comp;
          st.push(j);
        }
      }
    }
    comp++;
    if (count * res * res < 1) continue; // kleiner als 1 m² → ignorieren
    const contour = traceOuterContour(sub, w, h);
    const world = contour.map(([px, py]) => ({ x: ox + px * res, y: oy + py * res }));
    const simple = simplifyClosed(world, res * 1.6);
    const fitted = cleanupPolygon(fitEdges(simple, [grid], Math.max(res * 2.5, 0.02), res));
    const eben = rechtwinklig(fitted);
    if (eben.length >= 3) result.push(orientCw(eben.map((p) => ({ x: round(p.x, 4), y: round(p.y, 4) }))));
  }
  return result.sort((a, b) => polygonArea(b) - polygonArea(a));
}

export interface Erweiterung {
  /** Grundriss der Dachflächen, soweit die Dachhaut über der Fußbodenebene liegt */
  flaechen: Point[][];
  /** Umrisse des Geschosses darunter (Grenze der Erweiterung) */
  innerhalb: Point[][];
}

/** Teile der Dachflächen (Grundriss), deren Dachhaut auf oder über dem Fußboden (absolute Höhe) liegt – 2 cm Toleranz */
export function dachUeberFussboden(roofParts: IfcMeshPart[], floorZ: number): Point[][] {
  const t = upwardTriangles(roofParts);
  const out: Point[][] = [];
  for (let i = 0; i + 8 < t.length; i += 9) {
    const [x1, y1, z1, x2, y2, z2, x3, y3, z3] = t.slice(i, i + 9);
    const det = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
    if (Math.abs(det) < 1e-9) continue;
    const a = ((z2 - z1) * (y3 - y1) - (z3 - z1) * (y2 - y1)) / det;
    const b = ((z3 - z1) * (x2 - x1) - (z2 - z1) * (x3 - x1)) / det;
    const c = z1 - a * x1 - b * y1;
    // z ≥ floorZ − 0,02  ⇔  (floorZ − 0,02) − (a·x + b·y + c) ≤ 0
    const poly = clipHalfPlane(
      [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
        { x: x3, y: y3 },
      ],
      [-a, -b, floorZ - 0.02 - c],
    );
    if (poly.length >= 3) out.push(poly);
  }
  return out;
}

/** Anteil der Umrissfläche, über dem eine der Flächen liegt (Stichproben im 25-cm-Raster) */
function anteilUeberdeckt(outlines: Point[][], flaechen: Point[][]): number {
  let n = 0;
  let hit = 0;
  for (const pl of outlines) {
    const xs = pl.map((p) => p.x);
    const ys = pl.map((p) => p.y);
    for (let x = Math.min(...xs) + 0.125; x < Math.max(...xs); x += 0.25) {
      for (let y = Math.min(...ys) + 0.125; y < Math.max(...ys); y += 0.25) {
        const p = { x, y };
        if (!pointInPolygon(p, pl)) continue;
        n++;
        if (flaechen.some((f) => pointInPolygon(p, f))) hit++;
      }
    }
  }
  return n ? hit / n : 0;
}

/**
 * Kanten, die höchstens tolDeg von der Hauptrichtung (längste Kante) bzw. der Senkrechten dazu abweichen,
 * exakt ausrichten und die Ecken neu schneiden. Modelle haben oft Abweichungen im Millimeterbereich –
 * so wird ein Rechteck auch als Rechteck erkannt (Dachformeln, L × B).
 */
export function rechtwinklig(pts: Point[], tolDeg = 0.5): Point[] {
  const n = pts.length;
  if (n < 3) return pts;
  const dir = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
  let longest = 0;
  let haupt = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > longest) {
      longest = len;
      haupt = dir(a, b);
    }
  }
  const tol = (tolDeg * Math.PI) / 180;
  // Kante als Gerade: Punkt (Mitte) + Richtung
  const lines = pts.map((a, i) => {
    const b = pts[(i + 1) % n];
    let r = dir(a, b);
    const k = Math.round((r - haupt) / (Math.PI / 2));
    const snapped = haupt + (k * Math.PI) / 2;
    if (Math.abs(r - snapped) <= tol) r = snapped;
    return { p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d: { x: Math.cos(r), y: Math.sin(r) } };
  });
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n];
    const l2 = lines[i];
    const den = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
    if (Math.abs(den) < 1e-9) {
      out.push(pts[i]);
      continue;
    }
    const t = ((l2.p.x - l1.p.x) * l2.d.y - (l2.p.y - l1.p.y) * l2.d.x) / den;
    const q = { x: l1.p.x + l1.d.x * t, y: l1.p.y + l1.d.y * t };
    // nur übernehmen, wenn sich die Ecke dabei kaum verschiebt
    out.push(Math.hypot(q.x - pts[i].x, q.y - pts[i].y) < 0.05 ? q : pts[i]);
  }
  return out;
}

/** größte Öffnungsbreite [m], die eine Öffnung zwischen zwei Wandstücken überbrücken darf */
const MAX_OEFFNUNG = 8;

/**
 * Zellen von Fenstern/Türen nur übernehmen, wenn sie in Zeilen- oder Spaltenrichtung auf beiden Seiten
 * innerhalb von MAX_OEFFNUNG an Wand grenzen – also in der Wandflucht liegen und eine Lücke schließen.
 */
function bridgeOpenings(mask: Uint8Array, w: number, h: number, openings: Float32Array[], ox: number, oy: number, res: number) {
  const open = new Uint8Array(w * h);
  for (const t of openings) {
    for (let i = 0; i + 8 < t.length; i += 9) {
      fillTriangle(open, w, h, (t[i] - ox) / res, (t[i + 1] - oy) / res, (t[i + 3] - ox) / res, (t[i + 4] - oy) / res, (t[i + 6] - ox) / res, (t[i + 7] - oy) / res);
    }
  }
  const reach = Math.ceil(MAX_OEFFNUNG / res);
  const hit = (x: number, y: number, dx: number, dy: number) => {
    for (let k = 1; k <= reach; k++) {
      const xx = x + dx * k;
      const yy = y + dy * k;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) return false;
      const q = yy * w + xx;
      if (mask[q]) return true;
      if (!open[q]) return false; // Lücke endet außerhalb der Öffnung → keine Wandflucht
    }
    return false;
  };
  const add: number[] = [];
  for (let q = 0; q < w * h; q++) {
    if (!open[q] || mask[q]) continue;
    const x = q % w;
    const y = (q - x) / w;
    if ((hit(x, y, -1, 0) && hit(x, y, 1, 0)) || (hit(x, y, 0, -1) && hit(x, y, 0, 1))) add.push(q);
  }
  for (const q of add) mask[q] = 1;
}

function fillTriangle(mask: Uint8Array, w: number, h: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(den) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const qx = px + 0.5;
      const qy = py + 0.5;
      const l1 = ((by - cy) * (qx - cx) + (cx - bx) * (qy - cy)) / den;
      const l2 = ((cy - ay) * (qx - cx) + (ax - cx) * (qy - cy)) / den;
      if (l1 >= -1e-9 && l2 >= -1e-9 && 1 - l1 - l2 >= -1e-9) mask[py * w + px] = 1;
    }
  }
}

/* ---------- Dach ---------- */

/** Nicht senkrechte Dreiecke der Dachbauteile (flach als number[]); die Dachhaut ist ihr oberer Rand */
export function upwardTriangles(parts: IfcMeshPart[]): number[] {
  const out: number[] = [];
  for (const p of parts) {
    const t = p.tris;
    for (let i = 0; i + 8 < t.length; i += 9) {
      const ux = t[i + 3] - t[i];
      const uy = t[i + 4] - t[i + 1];
      const uz = t[i + 5] - t[i + 2];
      const vx = t[i + 6] - t[i];
      const vy = t[i + 7] - t[i + 1];
      const vz = t[i + 8] - t[i + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-10) continue;
      // senkrechte Flächen auslassen; Ober- und Unterseiten bleiben – das Höhenfeld nimmt ohnehin den höchsten Wert
      if (Math.abs(nz / len) < 0.05) continue;
      for (let k = 0; k < 9; k++) out.push(round(t[i + k], 4));
    }
  }
  return out;
}

/* ---------- Hilfsfunktionen ---------- */

/**
 * Vorschlag der Nutzungsgruppe nach DIN 277:2021-08 aus dem Raumnamen (sinngemäß): Galerie im Wohnungsbau NUF 1,
 * Abstell-, Keller-, Fahrzeugabstellräume und Hauswirtschaftsräume NUF 7, Lager/Archiv NUF 4.
 */
const NUTZUNG_KEYWORDS: [RegExp, Nutzungsgruppe][] = [
  [/galerie/i, 'NUF1'],
  [/flur|diele|treppe|gang|korridor|aufzug|foyer|windfang|eingang|podest/i, 'VF'],
  [/hwr|hauswirtschaft|waschküche|waschkueche|trockenraum/i, 'NUF7'],
  [/technik|heiz|hausanschluss|elektro|lüftung|server|haustechnik/i, 'TF'],
  [/büro|buero|office|besprech|arbeitszimmer/i, 'NUF2'],
  [/abstell|keller|garage|carport|fahrrad|müll|muell/i, 'NUF7'],
  [/lager|archiv/i, 'NUF4'],
  [/wc|bad|dusche|sanitär|umkleide|garderobe/i, 'NUF7'],
];

export function guessNutzung(name: string): Nutzungsgruppe {
  for (const [re, n] of NUTZUNG_KEYWORDS) if (re.test(name)) return n;
  return 'NUF1';
}

function orientCw(pts: Point[]): Point[] {
  return signedArea(pts) < 0 ? [...pts].reverse() : pts;
}

function round(v: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(v * f) / f + 0;
}


/* ---------- Geschossschnitt als Vektorplan ---------- */

const SECTION_LAYERS: { name: string; color: string; visible: boolean; match: (e: IfcMeshPart) => boolean }[] = [
  { name: 'Wände', color: '#1f2328', visible: true, match: (e) => e.type.startsWith('IFCWALL') || e.type === 'IFCCURTAINWALL' || e.parentType === 'IFCCURTAINWALL' },
  { name: 'Stützen/Träger', color: '#1f2328', visible: true, match: (e) => e.type === 'IFCCOLUMN' || e.type === 'IFCBEAM' },
  { name: 'Fenster', color: '#1f6fb2', visible: true, match: (e) => e.type === 'IFCWINDOW' },
  { name: 'Türen', color: '#9a5a17', visible: true, match: (e) => e.type === 'IFCDOOR' },
  { name: 'Treppen/Geländer', color: '#5b6068', visible: true, match: (e) => e.type.startsWith('IFCSTAIR') || e.type.startsWith('IFCRAMP') || e.type === 'IFCRAILING' },
  { name: 'Decken/Dach', color: '#8a8f99', visible: true, match: (e) => ['IFCSLAB', 'IFCROOF', 'IFCCOVERING', 'IFCMEMBER', 'IFCPLATE'].includes(e.type) },
  { name: 'Möblierung', color: '#a0a6ad', visible: false, match: (e) => e.type.startsWith('IFCFURNISHING') || e.type === 'IFCFURNITURE' },
  { name: 'Sonstiges', color: '#6b7280', visible: true, match: () => true },
];

/**
 * Horizontalschnitt durch das Modell auf absoluter Höhe cutZ – ergibt einen Grundriss
 * (Wände, Öffnungen, Treppen …) als Vektorplan in Metern, deckungsgleich mit den Projektkoordinaten.
 */
export function sectionPlan(elements: IfcMeshPart[], cutZ: number, name: string): VectorBackground | null {
  const segsByLayer = SECTION_LAYERS.map(() => [] as number[]);
  for (const e of elements) {
    if (istGelaendeElement(e)) continue;
    const li = SECTION_LAYERS.findIndex((l) => l.match(e));
    const out = segsByLayer[li];
    const t = e.tris;
    for (let i = 0; i + 8 < t.length; i += 9) {
      const z0 = t[i + 2] - cutZ;
      const z1 = t[i + 5] - cutZ;
      const z2 = t[i + 8] - cutZ;
      if ((z0 > 0 && z1 > 0 && z2 > 0) || (z0 < 0 && z1 < 0 && z2 < 0)) continue;
      const pts: number[] = [];
      const edge = (a: number, za: number, b: number, zb: number) => {
        if ((za < 0 && zb >= 0) || (za >= 0 && zb < 0)) {
          const f = za / (za - zb);
          pts.push(t[a] + (t[b] - t[a]) * f, t[a + 1] + (t[b + 1] - t[a + 1]) * f);
        }
      };
      edge(i, z0, i + 3, z1);
      edge(i + 3, z1, i + 6, z2);
      edge(i + 6, z2, i, z0);
      if (pts.length === 4 && Math.hypot(pts[2] - pts[0], pts[3] - pts[1]) > 1e-4) out.push(...pts);
    }
  }
  const polylines: DxfPolyline[] = [];
  segsByLayer.forEach((segs, layer) => {
    for (const pl of chainSegments(segs)) polylines.push({ layer, pts: pl.pts, closed: pl.closed });
  });
  if (!polylines.length) return null;
  const used = new Set(polylines.map((p) => p.layer));
  // nur belegte Layer behalten (Indizes neu vergeben)
  const map = new Map<number, number>();
  const layers = SECTION_LAYERS.filter((_, i) => used.has(i)).map((l, k) => {
    map.set(SECTION_LAYERS.indexOf(l), k);
    return { name: l.name, color: l.color, visible: l.visible };
  });
  for (const p of polylines) p.layer = map.get(p.layer)!;
  return { type: 'vector', source: 'ifc', name, x: 0, y: 0, scale: 1, opacity: 0.85, visible: true, layers, polylines, texts: [] };
}

/** Segmente mit gemeinsamen Endpunkten zu Linienzügen verbinden, kollineare Zwischenpunkte entfernen */
export function chainSegments(segs: number[]): { pts: number[]; closed: boolean }[] {
  const key = (x: number, y: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
  const n = segs.length / 4;
  const seen = new Set<string>();
  const ends = new Map<string, number[]>();
  const valid: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const ka = key(segs[i * 4], segs[i * 4 + 1]);
    const kb = key(segs[i * 4 + 2], segs[i * 4 + 3]);
    const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    valid[i] = ka !== kb && !seen.has(id);
    if (!valid[i]) continue;
    seen.add(id);
    for (const k of [ka, kb]) {
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k)!.push(i);
    }
  }
  const used = new Uint8Array(n);
  const out: { pts: number[]; closed: boolean }[] = [];
  const endpoint = (i: number, first: boolean) => (first ? [segs[i * 4], segs[i * 4 + 1]] : [segs[i * 4 + 2], segs[i * 4 + 3]]);
  for (let s = 0; s < n; s++) {
    if (!valid[s] || used[s]) continue;
    used[s] = 1;
    const line: number[][] = [endpoint(s, true), endpoint(s, false)];
    // in beide Richtungen verlängern
    for (const forward of [true, false]) {
      for (let guard = 0; guard < n; guard++) {
        const tip = forward ? line[line.length - 1] : line[0];
        const cand = ends.get(key(tip[0], tip[1]))?.find((j) => !used[j]);
        if (cand === undefined) break;
        used[cand] = 1;
        const a = endpoint(cand, true);
        const b = endpoint(cand, false);
        const next = key(a[0], a[1]) === key(tip[0], tip[1]) ? b : a;
        if (forward) line.push(next);
        else line.unshift(next);
      }
    }
    let closed = false;
    if (line.length > 3 && key(line[0][0], line[0][1]) === key(line[line.length - 1][0], line[line.length - 1][1])) {
      line.pop();
      closed = true;
    }
    // kollineare Punkte entfernen
    const pts: number[][] = [];
    for (let i = 0; i < line.length; i++) {
      const p = line[i];
      const prev = pts[pts.length - 1];
      const nxt = line[i + 1];
      if (prev && nxt && (!closed || i > 0)) {
        const cross = (p[0] - prev[0]) * (nxt[1] - p[1]) - (p[1] - prev[1]) * (nxt[0] - p[0]);
        if (Math.abs(cross) < 1e-7) continue;
      }
      pts.push(p);
    }
    out.push({ pts: pts.flat().map((v) => Math.round(v * 1e4) / 1e4 + 0), closed });
  }
  return out;
}
