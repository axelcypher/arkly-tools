import type { Workbook, Worksheet } from 'exceljs';
import { APP_NAMEN } from '@core/appNamen';
import { excel, fuelleVorlage, platzhalterBlattAusSchema } from '@core/excel/fill';
import type { Project } from '@core/model';
import { massNachweis } from '../massNutzung';
import { kennzahlStellenVon } from '../texte';
import { buildGrzContext } from './exportData';
import { TERRIO_SCHEMA } from './platzhalterSchema';

/**
 * Excel-Export des GRZ-Nachweises. Das Standardlayout ist die Muster-Vorlage selbst (ohne Hilfeblatt),
 * gefüllt über dieselbe Vorlagen-Engine wie eigene Vorlagen – was die Muster-Vorlage zeigt, kommt auch
 * im Standardexport heraus.
 */

const M2 = '#,##0.00 "m²"';
const M3 = '#,##0.00 "m³"';
const M = '0.00 "m"';
/** zulässige Kennzahl wie eingetragen: zwei bis vier Stellen */
const RATIO_FEST = '0.00##';
const PROZENT = '0 %';
const THIN = { style: 'thin' as const, color: { argb: 'FF1F2328' } };
const GRAU = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFD9D9D9' } };

type Zelle = string | number | { formula: string } | null;

/** über dem Grenzwert erst ab diesem Abstand (wie der Rechenkern, 1e-9) */
const EPS = '0.000000001';

/** Ergebnis-Formel einer Kennzahl wie im Rechenkern: Zeile r, offene Spanne in Zeile o (nur, wenn dort eine Fläche steht) */
function ergebnisFormel(r: number, o?: number): string {
  const offen = o ? `IF(C${o}>0,IF(D${o}>E${r}+${EPS},"prüfen","eingehalten"),"eingehalten")` : '"eingehalten"';
  return `IF(C$12>0,IF(E${r}>0,IF(D${r}>E${r}+${EPS},"überschritten",${offen}),"Festsetzung fehlt"),"Grundstücksfläche fehlt")`;
}

interface BlattOptionen {
  /** Nachkommastellen der Kennzahlen wie in der App (Standardexport), sonst drei */
  stellen?: { grz?: number; grz2?: number; gfz?: number; bmz?: number };
  /** welche Zeilen es im Projekt gibt (Standardexport); ohne Angabe alle (Muster-Vorlage) */
  zeilen?: Record<
    'grz1Offen' | 'grz2' | 'grzOffen' | 'gfzOffen' | 'grAbsolut' | 'gr2Absolut' | 'gfAbsolut' | 'bmz' | 'grAbsolutOffen' | 'gr2AbsolutOffen' | 'gfAbsolutOffen' | 'bmzOffen' | 'unterirdisch',
    boolean
  >;
}

/**
 * Blatt „GRZ GFZ“: Grundlagen, Kennzahlen, Vollgeschosse, Geschossfläche, Flächenbilanz, Lageplan, Hinweise.
 * Kennzahlen, zulässige Flächen und Ergebnis sind Formeln aus den Zellen – Prüfer können nachrechnen.
 */
function nachweisBlatt(wb: Workbook, { stellen = {}, zeilen }: BlattOptionen = {}): Worksheet {
  const ws = wb.addWorksheet('GRZ GFZ');
  [22, 30, 13, 12, 12, 13, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.pageSetup = {
    ...ws.pageSetup,
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.6, right: 0.5, top: 0.6, bottom: 0.7, header: 0.3, footer: 0.3 },
  };
  ws.headerFooter.oddFooter = '&L{{projekt.name}} {{stand.text}}&RSeite &P/&N';
  const SP = 7;
  const letzte = String.fromCharCode(64 + SP);

  const put = (ref: string, v: Zelle, o: { fmt?: string; bold?: boolean; wrap?: boolean; right?: boolean } = {}) => {
    const c = ws.getCell(ref);
    c.value = v as never;
    if (o.fmt) c.numFmt = o.fmt;
    if (o.bold) c.font = { bold: true };
    if (o.wrap || o.right) c.alignment = { wrapText: !!o.wrap, vertical: 'top', horizontal: o.right ? 'right' : undefined };
  };
  const zeile = (r: number, werte: Zelle[], o: { bold?: boolean; fmts?: (string | undefined)[]; wrap?: number[] } = {}) =>
    werte.forEach((v, i) => {
      if (v === null) return;
      put(`${String.fromCharCode(65 + i)}${r}`, v, { bold: o.bold, fmt: o.fmts?.[i], wrap: o.wrap?.includes(i) });
    });
  const kopf = (r: number, werte: string[]) => {
    zeile(r, werte, { bold: true });
    for (let i = 0; i < SP; i++) ws.getCell(r, i + 1).border = { bottom: THIN };
  };
  const abschnitt = (r: number, text: string) => {
    put(`A${r}`, text, { bold: true });
    ws.mergeCells(`A${r}:${letzte}${r}`);
    ws.getCell(`A${r}`).fill = GRAU;
  };
  const summe = (r: number, spalten: string[], von: number, bis: number) => {
    put(`B${r}`, 'Summe', { bold: true });
    for (const spalte of spalten) put(`${spalte}${r}`, { formula: `SUM(${spalte}${von}:${spalte}${bis})` }, { fmt: M2, bold: true });
    for (let i = 0; i < SP; i++) ws.getCell(r, i + 1).border = { top: THIN };
  };
  const ratio = (d: number | undefined) => `0.${'0'.repeat(d ?? 3)}`;

  // Kopf
  put('A1', 'Nachweis des Maßes der baulichen Nutzung');
  put(`${letzte}1`, '{{variante.text}}', { right: true, bold: true });
  ws.getCell('A1').font = { size: 11, color: { argb: 'FF6B7280' } };
  put('A3', '{{projekt.name}}');
  ws.getCell('A3').font = { bold: true, size: 12 };
  put(`${letzte}3`, 'Projekt {{projekt.code}}', { right: true });
  put('A4', '{{projekt.adresse}}');
  put('A5', '{{grundstueck.flurtext}}');
  put('A6', '{{stand.text}}');
  put(`${letzte}6`, '{{projekt.bearbeiter}}', { right: true });
  ws.getCell('A6').font = { size: 9 };
  put('A7', '{{kopf.angaben}}');
  ws.getCell('A7').font = { size: 9 };
  ws.getCell(`${letzte}6`).font = { size: 9 };

  abschnitt(8, 'Grundlagen');
  zeile(9, ['Bebauungsplan', '{{bplan.angabe}}']);
  zeile(10, ['Baunutzungsverordnung', '{{baunvo.fassung}}']);
  zeile(11, ['Vollgeschossbegriff', '{{bauo.fassung}}']);
  zeile(12, ['Grundstücksfläche', '{{grundstueck.quelle}}', '{{grundstueck.flaeche_nachweis}}'], { fmts: [undefined, undefined, M2] });
  zeile(13, ['Geländeoberfläche', '{{gelaende.quelle}}', '{{gelaende}}'], { fmts: [undefined, undefined, M] });
  zeile(14, ['Hauptanlage', 'Grundfläche der Gebäude', '{{hauptanlage}}'], { fmts: [undefined, undefined, M2] });
  zeile(15, ['{{gebietsart.bezeichnung}}', '{{gebietsart.text}}']);

  // Kennzahlen: vorhanden = Fläche / Grundstücksfläche, zulässige Fläche = zulässig × Grundstücksfläche, Ergebnis als
  // Vergleich. Je Kennzahl mit offener Spanne folgt eine Zeile „mit ungeklärten …“, auf die sich das Ergebnis bezieht.
  // Die Muster-Vorlage hat alle Zeilen (leere bleiben leer), der Standardexport nur die, die es im Projekt gibt.
  abschnitt(16, 'Kennzahlen');
  kopf(17, ['', '', 'Fläche', 'vorhanden', 'zulässig', 'zulässig [m²]', 'Ergebnis']);
  let r = 17;
  const nummer = (da: boolean | undefined) => ((da ?? true) ? ++r : undefined);
  const Z = {
    grz: ++r,
    grzOffen1: nummer(zeilen?.grz1Offen),
    grz2: nummer(zeilen?.grz2),
    grzOffen: nummer(zeilen?.grzOffen),
    gfz: ++r,
    gfzOffen: nummer(zeilen?.gfzOffen),
    vg: ++r,
    gr: nummer(zeilen?.grAbsolut),
    grOffen: nummer(zeilen?.grAbsolutOffen),
    gr2: nummer(zeilen?.gr2Absolut),
    gr2Offen: nummer(zeilen?.gr2AbsolutOffen),
    gf: nummer(zeilen?.gfAbsolut),
    gfOffen: nummer(zeilen?.gfAbsolutOffen),
    bmz: nummer(zeilen?.bmz),
    bmzOffen: nummer(zeilen?.bmzOffen),
  };
  const zulM2 = (z: number) => ({ formula: `IF(E${z}>0,E${z}*C$12,"")` });
  const verhaeltnis = (z: number) => ({ formula: `IF(C$12>0,C${z}/C$12,"–")` });
  /** Zeile, die in der Muster-Vorlage leer bleiben kann: rechnet nur mit eigener Fläche */
  const fallsDa = (z: number, f: string) => ({ formula: `IF(C${z}>0,${f},"")` });
  const offenZeile = (z: number | undefined, schluessel: string, stellenZahl: number | undefined) =>
    z && zeile(z, [`{{${schluessel}.bezeichnung}}`, '', `{{${schluessel}.flaeche}}`, fallsDa(z, `IF(C$12>0,C${z}/C$12,"–")`)], { fmts: [undefined, undefined, M2, ratio(stellenZahl)] });
  // GRZ I (1990) gegen ihre eigene Spanne, GRZ (vor 1990) gegen „GRZ mit ungeklärten Flächen“
  const grzErgebnis = zeilen ? ergebnisFormel(Z.grz, Z.grz2 ? Z.grzOffen1 : Z.grzOffen) : `IF(C${Z.grz2}>0,${ergebnisFormel(Z.grz, Z.grzOffen1)},${ergebnisFormel(Z.grz, Z.grzOffen)})`;
  zeile(Z.grz, ['{{grz.bezeichnung}}', 'Grundfläche', '{{grz.flaeche}}', verhaeltnis(Z.grz), '{{grz.zulaessig}}', zulM2(Z.grz), { formula: grzErgebnis }], {
    fmts: [undefined, undefined, M2, ratio(stellen.grz), RATIO_FEST, M2],
  });
  offenZeile(Z.grzOffen1, 'grz.i_offen', stellen.grz);
  if (Z.grz2)
    zeile(
      Z.grz2,
      [
        '{{grz.ii.bezeichnung}}',
        '',
        '{{grz.ii.flaeche}}',
        fallsDa(Z.grz2, `IF(C$12>0,C${Z.grz2}/C$12,"–")`),
        '{{grz.ii.zulaessig}}',
        fallsDa(Z.grz2, `IF(E${Z.grz2}>0,E${Z.grz2}*C$12,"")`),
        fallsDa(Z.grz2, ergebnisFormel(Z.grz2, Z.grzOffen)),
      ],
      { fmts: [undefined, undefined, M2, ratio(stellen.grz2), RATIO_FEST, M2] },
    );
  offenZeile(Z.grzOffen, 'grz.offen', stellen.grz2 ?? stellen.grz);
  zeile(Z.gfz, ['GFZ', 'Geschossfläche', '{{gf}}', verhaeltnis(Z.gfz), '{{gfz.zulaessig}}', zulM2(Z.gfz), { formula: ergebnisFormel(Z.gfz, Z.gfzOffen) }], {
    fmts: [undefined, undefined, M2, ratio(stellen.gfz), RATIO_FEST, M2],
  });
  offenZeile(Z.gfzOffen, 'gfz.offen', stellen.gfz);
  zeile(Z.vg, ['Vollgeschosse', '{{vollgeschosse.namen}}', null, '{{vollgeschosse}}', '{{vollgeschosse.zulaessig}}', null, '{{vollgeschosse.status}}'], {
    fmts: [undefined, undefined, undefined, '0', '0'],
  });
  for (const z of [Z.grz, Z.gfz, Z.vg]) ws.getCell(`D${z}`).font = { bold: true };

  const absolutZeile = (z: number | undefined, p: string) =>
    z && zeile(z, [`{{${p}.bezeichnung}}`, '', `{{${p}}}`, null, null, `{{${p}.zulaessig}}`, `{{${p}.status}}`], { fmts: [undefined, undefined, M2, undefined, undefined, M2] });
  // offene Spanne wie bei GRZ und GFZ in eigener Zeile (in der Muster-Vorlage leer, wenn es keine gibt)
  const absolutOffen = (z: number | undefined, p: string, text: string) => z && zeile(z, [fallsDa(z, `"${text}"`), '', `{{${p}.mit_offenen}}`], { fmts: [undefined, undefined, M2] });
  absolutZeile(Z.gr, 'gr_absolut');
  absolutOffen(Z.grOffen, 'gr_absolut', 'GR mit ungeklärten Flächen („prüfen“)');
  absolutZeile(Z.gr2, 'gr2_absolut');
  absolutOffen(Z.gr2Offen, 'gr2_absolut', 'GR II mit ungeklärten Flächen („prüfen“)');
  absolutZeile(Z.gf, 'gf_absolut');
  absolutOffen(Z.gfOffen, 'gf_absolut', 'GF mit ungeklärten Flächen („prüfen“)');
  if (Z.bmz)
    zeile(Z.bmz, ['{{bmz.bezeichnung}}', '{{bmz.text}}', '{{bmz.baumasse}}', '{{bmz}}', '{{bmz.zulaessig}}', null, '{{bmz.status}}'], {
      fmts: [undefined, undefined, M3, ratio(stellen.bmz), RATIO_FEST],
    });
  if (Z.bmzOffen)
    zeile(Z.bmzOffen, [fallsDa(Z.bmzOffen, '"BMZ mit zu prüfenden Geschossen"'), '', '{{bmz.flaeche_mit_offenen}}', '{{bmz.mit_offenen}}'], { fmts: [undefined, undefined, M3, ratio(stellen.bmz)] });

  // ab hier dynamisch (Wiederholungszeilen); o: letzte Zeile der Kennzahlen und eine Leerzeile
  let o = r + 1;
  abschnitt(o + 1, 'Vollgeschosse');
  kopf(o + 2, ['Geschoss', 'Begründung', 'über Gelände', 'Anteil', 'Ergebnis', '', '']);
  zeile(o + 3, ['{{geschoss.name}}', '{{geschoss.begruendung}}', '{{geschoss.ueber_gelaende}}', '{{geschoss.anteil}}', '{{geschoss.ergebnis}}'], {
    fmts: [undefined, undefined, M, PROZENT],
    wrap: [1],
  });
  ws.mergeCells(`E${o + 3}:${letzte}${o + 3}`);

  abschnitt(o + 5, 'Geschossfläche');
  kopf(o + 6, ['Geschoss', 'Ermittlung', 'Fläche', '', '', '', '']);
  zeile(o + 7, ['{{geschoss.name}}', '{{geschoss.gf_art}}', '{{geschoss.gf}}'], { fmts: [undefined, undefined, M2], wrap: [1] });
  summe(o + 8, ['C'], o + 7, o + 7);

  put(`A${o + 10}`, '{{aufenthalt.titel}}', { bold: true });
  zeile(o + 11, ['{{raum[gf].geschoss}}', '{{raum[gf].nummer}} {{raum[gf].name}}', '{{raum[gf].flaeche}}', '{{raum[gf].aufenthalt}}'], { fmts: [undefined, undefined, M2] });
  ws.mergeCells(`D${o + 11}:${letzte}${o + 11}`);

  abschnitt(o + 13, 'Flächenbilanz des Grundstücks');
  zeile(o + 14, [null, 'Gebäude', '{{bilanz.gebaeude}}'], { fmts: [undefined, undefined, M2] });
  zeile(o + 15, [null, 'vollversiegelt', '{{bilanz.vollversiegelt}}'], { fmts: [undefined, undefined, M2] });
  zeile(o + 16, [null, 'teilversiegelt', '{{bilanz.teilversiegelt}}'], { fmts: [undefined, undefined, M2] });
  zeile(o + 17, [null, 'Grünfläche', '{{bilanz.gruen}}'], { fmts: [undefined, undefined, M2] });
  summe(o + 18, ['C'], o + 14, o + 17);

  // Lageplan: „eindeutig“ zählt Überlagerungen nur einmal – Summe = Wert der App; „angerechnet“ auf GR II bzw. GR
  abschnitt(o + 20, 'Lageplan-Flächen');
  kopf(o + 21, ['Fläche', 'Nutzung', 'Fläche', 'eindeutig', 'Versiegelung', 'angerechnet', 'Anrechnung']);
  zeile(
    o + 22,
    [
      '{{lageplan[eigen].name}}',
      '{{lageplan[eigen].nutzung}}',
      '{{lageplan[eigen].flaeche}}',
      '{{lageplan[eigen].flaeche_eindeutig}}',
      '{{lageplan[eigen].versiegelung}}',
      '{{lageplan[eigen].angerechnet}}',
      '{{lageplan[eigen].anrechnung}}',
    ],
    { fmts: [undefined, undefined, M2, M2, undefined, M2] },
  );
  summe(o + 23, ['D', 'F'], o + 22, o + 22);

  // Kellergeschoss außerhalb der Hauptanlage: keine Lageplan-Fläche, zählt aber zur GR II bzw. GR (wie im Druck)
  if (zeilen?.unterirdisch ?? true) {
    zeile(o + 24, ['{{unterirdisch.bezeichnung}}', null, null, '{{unterirdisch.flaeche}}', null, '{{unterirdisch.angerechnet}}', '{{unterirdisch.anrechnung}}'], {
      fmts: [undefined, undefined, undefined, M2, undefined, M2],
    });
    o++;
  }

  // Rechenweg: Formeln und Teilflächen, deren Fläche als Formel Länge × Breite × Faktor
  abschnitt(o + 25, 'Rechenweg');
  put(`A${o + 26}`, '{{formel.text}}');
  ws.mergeCells(`A${o + 26}:${letzte}${o + 26}`);
  kopf(o + 27, ['Fläche', 'Teilfläche', 'Länge', 'Breite', 'Faktor', 'Fläche', '']);
  zeile(o + 28, ['{{teil.flaeche_nr}} {{teil.flaeche_name}}', '{{teil.name}}', '{{teil.laenge}}', '{{teil.breite}}', '{{teil.faktor}}', { formula: `C${o + 28}*D${o + 28}*E${o + 28}` }], {
    fmts: [undefined, undefined, M, M, '0.0', M2],
  });

  abschnitt(o + 30, 'Hinweise');
  put(`A${o + 31}`, '{{hinweis.text}}', { wrap: true });
  ws.mergeCells(`A${o + 31}:${letzte}${o + 31}`);
  return ws;
}

/** Stellen der Kennzahlen wie in der App und die Zeilen, die es im Projekt gibt (für den Standardexport) */
function optionenVon(project: Project): BlattOptionen {
  const n = massNachweis(project);
  return {
    stellen: { grz: kennzahlStellenVon(n.grz), grz2: n.grz2 ? kennzahlStellenVon(n.grz2) : undefined, gfz: kennzahlStellenVon(n.gfz), bmz: n.bmz ? kennzahlStellenVon(n.bmz) : undefined },
    zeilen: {
      grz1Offen: !!n.grz2 && n.grz.flaecheMitOffenen !== undefined,
      grz2: !!n.grz2,
      grzOffen: (n.grz2 ?? n.grz).flaecheMitOffenen !== undefined,
      gfzOffen: n.gfz.flaecheMitOffenen !== undefined,
      grAbsolut: !!n.grAbsolut,
      gr2Absolut: !!n.gr2Absolut,
      gfAbsolut: !!n.gfAbsolut,
      bmz: !!n.bmz,
      grAbsolutOffen: n.grAbsolut?.flaecheMitOffenen !== undefined,
      gr2AbsolutOffen: n.gr2Absolut?.flaecheMitOffenen !== undefined,
      gfAbsolutOffen: n.gfAbsolut?.flaecheMitOffenen !== undefined,
      bmzOffen: n.bmz?.flaecheMitOffenen !== undefined,
      unterirdisch: !!n.unterirdisch && n.unterirdisch.flaeche > 0.005,
    },
  };
}

async function vorlage(mitHilfe: boolean, optionen?: BlattOptionen): Promise<Uint8Array> {
  const ExcelJS = await excel();
  const wb: Workbook = new ExcelJS.Workbook();
  wb.creator = APP_NAMEN.grz.name;
  wb.created = new Date();
  nachweisBlatt(wb, optionen);
  if (mitHilfe) platzhalterBlattAusSchema(wb, TERRIO_SCHEMA);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/** Erzeugt die Muster-Vorlage (Blatt „GRZ GFZ“ und Platzhalter-Hilfe) – Ausgangspunkt für eigene Vorlagen. */
export const buildSampleTemplate = () => vorlage(true);

export async function exportDefault(project: Project, date = new Date()): Promise<Uint8Array> {
  return fuelleVorlage(await vorlage(false, optionenVon(project)), buildGrzContext(project, date));
}
