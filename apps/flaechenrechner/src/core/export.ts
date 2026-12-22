import type { ProjectResult, RS } from '@core/calc';
import { fmtPlain } from '@core/format';
import type { Project } from '@core/model';
import { anschriftEinzeilig, flurText } from '@core/model';
import { NUF_IDS, nutzungInfo, WOFL_KATEGORIEN } from '@core/norms';

/**
 * CSV-Export der Flächenaufstellung. Semikolon als Trennzeichen und Dezimalkomma,
 * damit die Datei in einem deutschsprachigen Excel direkt korrekt geöffnet wird. Eingegebene Texte laufen durch
 * `csvText`, damit Excel sie nicht umdeutet.
 */
export function projectToCsv(project: Project, result: ProjectResult): string {
  const rows: (string | number)[][] = [];
  const n = (v: number, d = 2) => fmtPlain(v, d);

  rows.push(['Projekt', csvText(project.name)]);
  if (project.meta.projektcode) rows.push(['Projektcode', csvText(project.meta.projektcode)]);
  const adresse = anschriftEinzeilig(project.meta.adresse);
  if (adresse) rows.push(['Adresse', csvText(adresse)]);
  const flur = flurText(project.meta.grundstueck);
  if (flur) rows.push(['Grundstück', csvText(flur)]);
  if (project.meta.grundstueck.flaeche) rows.push(['Grundstücksfläche [m²]', n(project.meta.grundstueck.flaeche)]);
  if (project.meta.bauherr.name) rows.push(['Bauherr', csvText([project.meta.bauherr.name, anschriftEinzeilig(project.meta.bauherr.adresse)].filter(Boolean).join(', '))]);
  if (project.meta.bearbeiter) rows.push(['Bearbeiter', csvText(project.meta.bearbeiter)]);
  rows.push([]);

  rows.push(['Flächen und Rauminhalte nach DIN 277']);
  rows.push([
    'Geschoss',
    'Höhe [m]',
    'BGF R [m²]',
    'BGF S [m²]',
    'BGF [m²]',
    'BRI R [m³]',
    'BRI S [m³]',
    'BRI [m³]',
    'NUF [m²]',
    'TF [m²]',
    'VF [m²]',
    'NRF R [m²]',
    'NRF S [m²]',
    'NRF [m²]',
    'KGF R [m²]',
    'KGF S [m²]',
    'KGF [m²]',
  ]);
  const line = (name: string, h: string, t: { bgf: RS; bri: RS; nuf: RS; tf: RS; vf: RS; nrf: RS; kgf: RS }) => [
    name,
    h,
    n(t.bgf.R),
    n(t.bgf.S),
    n(t.bgf.total),
    n(t.bri.R),
    n(t.bri.S),
    n(t.bri.total),
    n(t.nuf.total),
    n(t.tf.total),
    n(t.vf.total),
    n(t.nrf.R),
    n(t.nrf.S),
    n(t.nrf.total),
    n(t.kgf.R),
    n(t.kgf.S),
    n(t.kgf.total),
  ];
  for (const s of result.storeys) rows.push(line(csvText(s.name), n(s.hoehe), s));
  rows.push(line('Summe', '', result.total));
  rows.push([]);

  rows.push(['Netto-Raumfläche nach Nutzungsgruppen']);
  rows.push(['Geschoss', ...NUF_IDS.map((id) => nutzungInfo(id).kurz), 'TF 8', 'VF 9']);
  for (const s of result.storeys) rows.push([csvText(s.name), ...NUF_IDS.map((id) => n(s.nutzung[id])), n(s.nutzung.TF), n(s.nutzung.VF)]);
  rows.push(['Summe', ...NUF_IDS.map((id) => n(result.total.nutzung[id])), n(result.total.nutzung.TF), n(result.total.nutzung.VF)]);
  rows.push([]);

  rows.push(['Raumliste']);
  rows.push(['Geschoss', 'Nr.', 'Raum', 'Nutzungsgruppe', 'R/S', 'Fläche [m²]', 'WoFlV-Anrechnung', 'Faktor', 'Wohnfläche [m²]', 'Wohnung']);
  for (const s of result.storeys) {
    for (const r of s.rooms) {
      rows.push([
        csvText(r.storeyName),
        csvText(r.nummer),
        csvText(r.subtract ? `${r.name} (Abzug)` : r.name),
        // außerhalb der BGF (ebenerdige Terrasse): keine Nutzungsgruppe der NRF, wie in Bericht und Excel
        r.ausserhalbBgf ? 'außerhalb BGF' : nutzungInfo(r.nutzung).kurz,
        r.ausserhalbBgf ? '' : r.umschliessung,
        n(r.area),
        WOFL_KATEGORIEN.find((k) => k.id === r.woflKategorie)?.label ?? '',
        n(r.woflFaktor),
        n(r.woflArea),
        csvText(r.wohnung),
      ]);
    }
  }
  rows.push([]);

  rows.push(['Wohnflächen nach WoFlV']);
  rows.push(['Wohnung', 'Grundfläche [m²]', 'Wohnfläche [m²]']);
  for (const w of result.wohnungen) rows.push([csvText(w.wohnung), n(w.grundflaeche), n(w.wofl)]);
  rows.push(['Summe', '', n(result.total.wofl)]);

  // BOM, damit Excel UTF-8 erkennt (Umlaute, m²)
  return '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

const MONAT = 'jan(uar)?|feb(ruar)?|märz?|mrz|apr(il)?|mai|juni?|juli?|aug(ust)?|sep(t|tember)?|okt(ober)?|nov(ember)?|dez(ember)?';
/** nur Ziffern und Trennzeichen (1.05, 2026-14, 1/2, 1E5) */
const WIE_ZAHL = /^[\d.,:/\s%€-]*\d[\d.,:/\s%€-]*$|^\d+([.,]\d+)?e[+-]?\d+$/i;
/** Datum mit Monatsnamen: „3. Mai“, „1-Jan-26“, „Mai 2026“ */
const WIE_DATUM = new RegExp(`^\\d{1,2}[.\\s/-]*(${MONAT})\\.?([.\\s/-]*\\d*)?$|^(${MONAT})[.\\s/-]*\\d+$`, 'i');

/**
 * Eingegebener Text für die CSV: Was Excel beim Öffnen als Zahl oder Datum läse (Raumnummer „1.05“ → 1. Mai) oder als
 * Formel ausführte (führendes = + - @, Tabulator, Zeilenumbruch), wird als Textformel `="1.05"` geschrieben – angezeigt
 * wird der Text selbst. Texte über 255 Zeichen erlaubt Excel in Formeln nicht; dort steht ein Hochkomma davor.
 */
export function csvText(s: string): string {
  if (!/^\s*[=+\-@]|^[\t\r\n]/.test(s) && !WIE_ZAHL.test(s.trim()) && !WIE_DATUM.test(s.trim())) return s;
  return s.length > 255 ? `'${s}` : `="${s.replace(/"/g, '""')}"`;
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
