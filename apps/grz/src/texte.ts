import type { Anrechnung, GelaendeQuelle, Kennzahl, Nachweis, Status, VollgeschossPruefung } from './massNutzung';
import { einstufungOffen } from './massNutzung';
import type { BauNVOFassung, LageplanNutzung } from '@core/model';
import { nutzungLabel } from '@core/lageplan';
import { fmt2, zahlText } from '@core/format';

/** Bezeichnungen für Ansicht, Druck und Excel */

/** label: Druck und Tooltip; kurz: Marke in der schmalen Kennzahl-Kachel */
export const STATUS: Record<Status, { label: string; kurz?: string }> = {
  ok: { label: 'eingehalten' },
  ueberschritten: { label: 'überschritten' },
  unterschritten: { label: 'unterschritten' },
  pruefen: { label: 'prüfen' },
  offen: { label: 'Festsetzung fehlt', kurz: 'offen' },
  fehlt: { label: 'Grundstücksfläche fehlt', kurz: 'fehlt' },
};

export const ANRECHNUNG: Record<Anrechnung, string> = {
  hauptanlage: 'zählt',
  grz2: 'GRZ II',
  garage01: 'bis 0,1 frei',
  nein: 'zählt nicht',
  pruefen: 'prüfen',
};

export const GELAENDE_QUELLE: Record<GelaendeQuelle, string> = {
  festgelegt: 'festgelegte Höhe',
  modell: 'Geländemodell der IFC',
  lageplan: 'Lageplan-Flächen mit Höhe',
  annahme: 'angenommen',
};

/** Herkunft der Grundstücksfläche */
export const GRUNDSTUECK_QUELLE = { projektdaten: 'Projektdaten (Kataster)', grenze: 'aus der gezeichneten Grenze', lageplan: 'aus dem Lageplan', fehlt: 'fehlt' } as const;

export const AUFENTHALT = { ja: 'Aufenthaltsraum', nein: 'kein Aufenthaltsraum', treppe: 'Treppenraum' } as const;

/** Einstufung eines geprüften Raums; „prüfen“: zählt nur im oberen Wert der Spanne */
export const raumEinstufung = (r: { ergebnis: keyof typeof AUFENTHALT; zuPruefen: boolean; ohneEinfluss?: boolean }): string =>
  r.zuPruefen ? `prüfen – ${r.ohneEinfluss ? 'ohne Einfluss auf das Ergebnis' : 'nur im oberen Wert der Spanne'}` : AUFENTHALT[r.ergebnis];

/** kurz für die schmale Tabelle der App (Langfassung im Tooltip) */
export const GF_ART_KURZ: Record<Nachweis['gfJeGeschoss'][number]['art'], string> = {
  vollgeschoss: 'Vollgeschoss',
  aufenthalt: 'Aufenthaltsräume',
  keine: 'zählt nicht',
};

/** Flächenbilanz: Rest des Grundstücks (Normalfall, nicht gezeichnete Gartenfläche) bzw. Überlappung */
export const BILANZ_REST = 'nicht gezeichnet (Rest des Grundstücks)';
export const BILANZ_UEBER = 'Flächen überlappen bzw. reichen über das Grundstück um';

export const GF_ART: Record<Nachweis['gfJeGeschoss'][number]['art'], string> = {
  vollgeschoss: 'Vollgeschoss, Außenmaße (ohne Balkone, Loggien, Terrassen)',
  aufenthalt: 'Aufenthaltsräume mit Treppenräumen und Umfassungswänden',
  keine: 'zählt nicht',
};

/** zulässige Vollgeschosse als Text: „zulässig II · “, „mind. I, höchstens III · “, „zwingend II · “ */
export function vollgeschosseZulaessig(v: Nachweis['vollgeschosse'], ende = ' · '): string {
  if (v.zwingend && v.zulaessig !== undefined) return `zwingend ${roemisch(v.zulaessig)}${ende}`;
  const t = [v.mindestens !== undefined && `mind. ${roemisch(v.mindestens)}`, v.zulaessig !== undefined && `höchstens ${roemisch(v.zulaessig)}`].filter(Boolean);
  if (!t.length) return '';
  return `${v.mindestens === undefined ? `zulässig ${roemisch(v.zulaessig!)}` : t.join(', ')}${ende}`;
}

export function roemisch(n: number): string {
  const r = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  return n >= 0 && n <= 10 ? r[n] || '0' : String(n);
}

/** Festsetzung (GRZ/GFZ zulässig) wie eingetragen: mindestens zwei, höchstens vier Nachkommastellen */
export const zahl = (v: number) => zahlText(v, 4, 2);

/**
 * Nachkommastellen einer Kennzahl: mindestens drei; liegt sie näher als 0,005 am Grenzwert, vier – und so viele mehr,
 * bis sie sich in der Anzeige vom Grenzwert unterscheidet (nie „überschritten“ neben gleich aussehenden Zahlen)
 */
export function kennzahlStellen(v: number, grenze?: number): number {
  if (grenze === undefined || Math.abs(v - grenze) < 1e-12) return 3;
  let d = Math.abs(v - grenze) < 0.005 ? 4 : 3;
  while (d < 8 && zahlText(v, d) === zahlText(grenze, d)) d++;
  return d;
}

/** Kennzahl (GRZ/GFZ) mit den Stellen nach kennzahlStellen – gleich in Kachel, Druck und Excel */
export const kennzahlText = (v: number, grenze?: number) => zahlText(v, kennzahlStellen(v, grenze));

/** Stellen für Wert und Spanne einer Kennzahl gemeinsam (beide gegen den zulässigen Wert) */
export function kennzahlStellenVon(k: Kennzahl): number {
  if (k.wert === undefined) return 3;
  return Math.max(kennzahlStellen(k.wert, k.zulaessig), k.mitOffenen !== undefined ? kennzahlStellen(k.mitOffenen, k.zulaessig) : 3);
}

/** Wert einer Kennzahl als Text, „–“ ohne Grundstücksfläche */
export const kennzahlWert = (k: Kennzahl, v: number | undefined = k.wert) => (v === undefined ? '–' : zahlText(v, kennzahlStellenVon(k)));

/** Einheit der Fläche einer Kennzahl und was in ihrer Spanne offen ist („mit …“) – Vorgabe: Fläche, „ungeklärten Flächen („prüfen“)“ */
export interface KennzahlArt {
  einheit?: 'm²' | 'm³';
  offen?: string;
}

/** Baumassenzahl: Baumasse in m³ (§ 21 BauNVO); offen sind Aufenthaltsräume bzw. Geschosse, nicht Flächen */
export const bmzArt = (n: SpannenTeile): KennzahlArt => ({ einheit: 'm³', offen: `zu prüfenden ${bmzOffenWas(n)}` });

/** Wozu Aufenthaltsräume in Nicht-Vollgeschossen zählen: Geschossfläche, Baumasse oder beides (nach „zählen zur“) */
export const raeumeZaehlenZur = (n: Pick<Nachweis, 'aufenthaltZaehlt' | 'bmz'>): string =>
  n.aufenthaltZaehlt ? (n.bmz ? 'Geschossfläche und zur Baumasse' : 'Geschossfläche') : 'Baumasse, nicht zur Geschossfläche';

/** Geschossflächenzahl: offen sind Aufenthaltsräume bzw. Geschosse */
export const gfzArt = (n: SpannenTeile & Pick<Nachweis, 'aufenthaltZaehlt'>): KennzahlArt => ({ offen: `zu prüfenden ${gfOffenWas(n)}` });

/**
 * Begründung der Ampel in m² (BMZ: m³), z. B. „GF 307,28 m² > 306,25 m² zulässig“ – die Flächen sind ehrlicher als gerundete
 * Kennzahlen. kurz: GR, GR II bzw. GF
 */
export function flaechenVergleich(kurz: string, k: Kennzahl, { einheit = 'm²', offen = 'ungeklärten Flächen („prüfen“)' }: KennzahlArt = {}): string | undefined {
  if (k.zulaessigFlaeche === undefined) return undefined;
  const z = k.zulaessigFlaeche;
  const mass = (v: number, stellen = 2) => `${zahlText(v, stellen)} ${einheit}`;
  const op = (a: number) => (a > z + 1e-9 ? '>' : a < z - 1e-9 ? '<' : '=');
  const zl = `${mass(z)} zulässig`;
  let t = `${kurz} ${mass(k.flaeche)} ${op(k.flaeche)} ${zl}`;
  if (zahlText(k.flaeche, 2) === zahlText(z, 2) && k.flaeche !== z) t = `${kurz} ${mass(k.flaeche, 4)} ${op(k.flaeche)} ${mass(z, 4)} zulässig`;
  if (k.flaecheMitOffenen !== undefined) t += `; mit ${offen} ${mass(k.flaecheMitOffenen)}`;
  return t;
}

/** „Aufenthaltsräumen, Geschossen und Garagen“ (für „mit zu prüfenden …“) */
const aufzaehlung = (t: string[]): string => (t.length > 1 ? `${t.slice(0, -1).join(', ')} und ${t[t.length - 1]}` : (t[0] ?? 'Geschossen'));

type SpannenTeile = Pick<Nachweis, 'raeume' | 'geschosse' | 'anlagenOffen'>;

/**
 * Was in der GF-Spanne offen ist: Räume mit Aufenthaltsnutzung ohne geforderte lichte Höhe, Geschosse mit offener Einstufung
 * (unklare Höhe bzw. Bezugsfläche) und Anlagen, deren Anrechnung offen ist
 */
export function gfOffenWas(n: SpannenTeile & Pick<Nachweis, 'aufenthaltZaehlt'>): string {
  const raeume = n.aufenthaltZaehlt && n.raeume.some((r) => r.zuPruefen);
  return aufzaehlung([...(raeume ? ['Aufenthaltsräumen'] : []), ...(n.geschosse.some(einstufungOffen) ? ['Geschossen'] : []), ...n.anlagenOffen]);
}

/** Was in der Spanne der Baumasse offen ist: wie bei der GF (Räume in jeder Fassung), dazu die Höhe von Geschossen */
export function bmzOffenWas(n: SpannenTeile): string {
  const raeume = n.raeume.some((r) => r.zuPruefen && !r.ohneEinfluss);
  const geschosse = n.geschosse.some((g) => einstufungOffen(g) || g.baumasseHoeheOffen);
  return aufzaehlung([...(raeume ? ['Aufenthaltsräumen'] : []), ...(geschosse ? ['Geschossen'] : []), ...n.anlagenOffen]);
}

/** Was in der Spanne der GRZ I (BauNVO 1990) offen ist: Terrassen und Wege und/oder Geschosse, deren Decke nur vielleicht über Gelände liegt */
export function grz1OffenWas(n: Pick<Nachweis, 'lageplan' | 'geschosse'>): string {
  const flaechen = n.lageplan.some((l) => !l.nachbar && l.anrechnung === 'pruefen' && (l.nutzung === 'terrasse' || l.nutzung === 'weg') && l.flaecheEindeutig > 0.005);
  const geschosse = n.geschosse.filter((g) => g.hauptanlageOffen).map((g) => g.name);
  return [flaechen && 'Terrassen, Wege', ...geschosse].filter(Boolean).join(', ') || 'Terrassen, Wege';
}

/** Anrechnung des Kellergeschosses außerhalb der Hauptanlage; ist die Lage seiner Decke offen (BauNVO 1990), steht es auch in der Spanne der GRZ I */
export const unterirdischAnrechnung = (n: Pick<Nachweis, 'unterirdisch' | 'geschosse' | 'grz2'>): string =>
  n.unterirdisch ? `${ANRECHNUNG[n.unterirdisch.anrechnung]}${n.grz2 && n.geschosse.some((g) => g.hauptanlageOffen) ? ', GRZ I prüfen' : ''}` : '';

/** Ergebnis der Vollgeschossprüfung in Worten – eine offene Einstufung heißt überall „prüfen“ */
export const einstufungText = (g: VollgeschossPruefung): string => (einstufungOffen(g) ? 'Vollgeschoss prüfen' : g.vollgeschoss ? 'Vollgeschoss' : 'kein Vollgeschoss');

export const HAFTUNG = 'TERRIO rechnet nach und zeigt die angewandte Fassung; die Verantwortung für den Nachweis bleibt bei der Entwurfsverfasserin bzw. dem Entwurfsverfasser.';

/** Regel im Nachschlagewerk, die eine Anrechnung begründet */
export function anrechnungRegelId(a: Anrechnung): string {
  return a === 'garage01' ? 'baunvo-21a' : 'baunvo-19';
}

const FASSUNG_TEXT: Record<BauNVOFassung, string> = { '1962': 'BauNVO 1962', '1968': 'BauNVO 1968/1977', '1990': 'BauNVO 1990' };

/** Begründung der Anrechnung je Nutzung und Fassung – Tooltip der Pille („prüfen“, „zählt nicht“, „GRZ II“ …) */
export function anrechnungErklaerung(n: LageplanNutzung, f: BauNVOFassung, a: Anrechnung, regel: Anrechnung): string {
  const was = `${nutzungLabel(n)} nach ${FASSUNG_TEXT[f]}`;
  const fest = regel === 'pruefen' && a !== 'pruefen' ? ' – so festgelegt unter „Einstufung offener Fälle“' : '';
  switch (a) {
    case 'pruefen':
      if (n === 'garage' && f === '1962')
        return `${was} im Kern-, Gewerbe- oder Industriegebiet: anrechnungsfrei nur bei Zulassung, nur eingeschossig (§ 19 Abs. 5 S. 1 BauNVO 1962) – ohne und mit dieser Fläche gerechnet; Zulassung mit der Bauaufsicht klären.`;
      return n === 'terrasse' && f === '1990'
        ? `${was}: nicht ausdrücklich geregelt. Praxis A: angebaute, ebenerdige Terrasse gehört zur Hauptanlage (GRZ I); Praxis B: Nebenanlage (GRZ II) bzw. nicht überdeckt außer Betracht. Mit der Bauaufsicht klären.`
        : `${was}: nicht eindeutig geregelt – ohne und mit dieser Fläche gerechnet; Einstufung mit der Bauaufsicht klären.`;
    case 'grz2':
      return `${was}: zählt zur GRZ II (§ 19 Abs. 4 BauNVO – Garagen, Stellplätze mit Zufahrten, Nebenanlagen, Unterbauungen)${fest}.`;
    case 'garage01':
      return `${was}: bis 0,1 der Grundstücksfläche anrechnungsfrei (${f === '1962' ? '§ 19 Abs. 5 S. 2 BauNVO 1962' : '§ 21a Abs. 3 BauNVO 1968/1977'}).`;
    case 'hauptanlage':
      return `${was}: zählt zur Grundfläche${f === '1990' ? ' der Hauptanlage (GRZ I)' : ''}${fest}.`;
    default:
      return n === 'garage' && f === '1962'
        ? `${was}: im Kern-, Gewerbe- und Industriegebiet ohne Anrechnung zugelassen (§ 19 Abs. 5 S. 1 BauNVO 1962)${fest}.`
        : `${was}: zählt nicht zur Grundfläche${f === '1968' ? ' (§ 19 Abs. 4 BauNVO 1968/1977)' : n === 'garten' ? ' (nicht überbaut)' : ''}${fest}.`;
  }
}

/** Hinweis zu den anrechnungsfreien Garagen (vor 1990) für Ansicht und Druck */
export const garagenFreiText = (f: BauNVOFassung, frei: number) =>
  `Garagen und überdachte Stellplätze: ${fmt2(frei)} m² anrechnungsfrei (${f === '1962' ? '§ 19 Abs. 5 S. 2 BauNVO 1962' : '§ 21a Abs. 3 BauNVO 1968/1977'}, bis 0,1 der Grundstücksfläche).`;
