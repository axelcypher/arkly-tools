import type { KuerzelZeile } from '@core/ui/KuerzelHilfe';
import type { SymbolName } from '@core/ui/Symbol';
import { entzerrung } from './geo/ebene';
import { aktuell, MESSWERKZEUGE, useEntz } from './store';
import type { Werkzeug } from './store';

/** Name, Symbol, Erklärung und Taste je Werkzeug – für Knöpfe, Tastatur und Kürzelübersicht dieselbe Quelle */
export const WERKZEUGE: Record<Werkzeug, { name: string; symbol: SymbolName; /** Symbol um 90° gedreht */ gedreht?: boolean; titel: string; taste: string }> = {
  auswahl: { name: 'Auswählen', symbol: 'auswahl', titel: 'Auswählen, Punkte ziehen, Ansicht verschieben', taste: 'V' },
  // Fotoansicht
  ecken: { name: 'Ecken setzen', symbol: 'rechteck', titel: 'Ecken der Reihe nach anklicken: links unten, rechts unten, rechts oben, links oben', taste: 'R' },
  passpunkt: { name: 'Passpunkt setzen', symbol: 'ziel', titel: 'Punkt mit bekannten Koordinaten anklicken, dann x und y eintragen', taste: 'P' },
  waagerecht: { name: 'Waagerechte', symbol: 'strich', titel: 'In Wirklichkeit waagerechte Kante nachziehen – Anfangs- und Endpunkt', taste: 'W' },
  senkrecht: { name: 'Senkrechte', symbol: 'strich', gedreht: true, titel: 'In Wirklichkeit senkrechte Kante nachziehen – Anfangs- und Endpunkt', taste: 'S' },
  mass: { name: 'Bekanntes Maß', symbol: 'kalibrieren', titel: 'Strecke mit bekannter Länge anklicken, dann die Länge eintragen', taste: 'K' },
  hilfslinie: { name: 'Hilfslinie', symbol: 'stift', titel: 'Punkte entlang einer in Wirklichkeit geraden Kante setzen – für die Verzeichnung', taste: 'H' },
  // entzerrte Ansicht
  strecke: { name: 'Strecke', symbol: 'lineal', titel: 'Strecke zwischen zwei Punkten messen', taste: 'M' },
  linienzug: { name: 'Linienzug', symbol: 'stift', titel: 'Länge über mehrere Punkte messen', taste: 'L' },
  flaeche: { name: 'Fläche', symbol: 'polygon', titel: 'Geometrische Fläche in der entzerrten Ebene (z. B. Fassaden- oder Wandfläche) – keine Fläche nach DIN 277 oder WoFlV', taste: 'P' },
  ausschnitt: { name: 'Ausschnitt ziehen', symbol: 'rechteck', titel: 'Rechteck in der entzerrten Ansicht aufziehen – nur dieser Teil wird exportiert', taste: 'A' },
};

/** Werkzeuge, deren Knöpfe gerade zu sehen sind (Ansicht, Art der Referenz) – nur diese wählt auch die Taste */
export function verfuegbareWerkzeuge(): Werkzeug[] {
  const s = useEntz.getState();
  const { foto, ebene } = aktuell(s);
  if (!foto || !ebene) return [];
  if (s.ansicht === 'entzerrt' && entzerrung(foto, ebene).ok) return ['auswahl', ...MESSWERKZEUGE];
  const referenz: Record<typeof ebene.methode, Werkzeug[]> = {
    rechteck: ebene.rechteck.ecken.length < 4 ? ['ecken'] : [],
    passpunkte: ['passpunkt'],
    fluchtlinien: ['waagerecht', 'senkrecht', 'mass'],
  };
  return ['auswahl', ...referenz[ebene.methode], 'hilfslinie'];
}

/** Werkzeug zur Taste wählen; false, wenn es in dieser Ansicht keines dazu gibt */
export function werkzeugPerTaste(taste: string): boolean {
  const w = verfuegbareWerkzeuge().find((x) => WERKZEUGE[x].taste === taste.toUpperCase());
  if (!w) return false;
  if (useEntz.getState().werkzeug !== w) useEntz.getState().setze({ werkzeug: w, entwurf: [] });
  return true;
}

const tastenVon = (...w: Werkzeug[]) => ({ tasten: w.map((x) => WERKZEUGE[x].taste).join(' · '), namen: w.map((x) => WERKZEUGE[x].name).join(' · ') });
const zeile = (kopf: string, ...w: Werkzeug[]): KuerzelZeile => ({ tasten: tastenVon(...w).tasten, text: `${kopf}: ${tastenVon(...w).namen}` });

/** alle Tasten und Gesten der Zeichenfläche (Knopf und Taste „?“) */
export const KUERZEL: KuerzelZeile[] = [
  { tasten: 'V', text: 'Auswählen' },
  zeile('Foto', 'ecken', 'passpunkt', 'waagerecht', 'senkrecht', 'mass', 'hilfslinie'),
  zeile('Entzerrt', 'strecke', 'linienzug', 'flaeche', 'ausschnitt'),
  { tasten: 'E', text: 'zwischen Foto und entzerrter Ansicht wechseln' },
  { tasten: 'F · Pos1', text: 'einpassen: alles zeigen' },
  { tasten: 'Mausrad · Leertaste/mittlere Maustaste + Ziehen', text: 'zoomen · Ansicht verschieben' },
  { tasten: 'Umschalt', text: 'beim Messen waagerecht bzw. senkrecht' },
  { tasten: 'Enter · Doppelklick · Rechtsklick', text: 'Linienzug, Fläche bzw. Hilfslinie abschließen' },
  { tasten: 'Strg+Z · Strg+Y', text: 'rückgängig (beim Zeichnen zuerst der letzte Punkt) · wiederholen' },
  { tasten: 'Entf · Rücktaste', text: 'Auswahl löschen · letzten Punkt des Entwurfs bzw. Auswahl löschen' },
  { tasten: 'Esc', text: 'Zeichnen abbrechen, Auswahl aufheben, zurück zu „Auswählen“' },
  { tasten: 'F2', text: 'gewählte Ebene bzw. Messung in der Liste umbenennen' },
  { tasten: '?', text: 'diese Übersicht' },
];
