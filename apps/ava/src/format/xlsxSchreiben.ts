/**
 * Neue Excel-Mappe (.xlsx, Office Open XML) schreiben – schlank: Blätter mit Text, Zahlen und Formeln (mit
 * zwischengespeichertem Ergebnis, damit auch Programme ohne Nachrechnen die Werte zeigen), wenigen festen Stilen,
 * Spaltenbreiten, fester Kopfzeile und Druckeinstellungen. Bestehende Mappen ändert `xlsxAendern` (packages/core).
 */

import { archivSchreiben, textTeil } from '@core/dokumente/zip';
import type { Archiv } from '@core/dokumente/zip';
import { zellName } from '@core/dokumente/xlsx';
import { xmlSauber } from './xmlText';

/** feste Stile (Index in cellXfs) */
export const STIL = {
  normal: 0,
  fett: 1,
  betrag: 2,
  betragFett: 3,
  menge: 4,
  umbruch: 5,
  titel: 6,
  kopf: 7,
  prozent: 8,
  ganz: 9,
  kopfZahl: 10,
  /** Text mit Einzug (Einheit, Art: rückt von der rechtsbündigen Zahl davor ab) */
  einzug: 11,
  kopfEinzug: 12,
} as const;
export type StilName = keyof typeof STIL;

export type XZelle = string | number | null | undefined | { wert: string | number | null; stil?: StilName; formel?: string };

export interface XBlatt {
  name: string;
  zeilen: XZelle[][];
  /** Spaltenbreiten in Zeichen */
  breiten?: number[];
  /** so viele Zeilen oben bleiben beim Rollen stehen (Kopf der Tabelle) */
  kopfZeilen?: number;
  /** Querformat beim Drucken */
  quer?: boolean;
  /** zusammengefasste Bereiche, z. B. „E5:F5“ */
  zusammen?: string[];
}

const esc = (s: string) => xmlSauber(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Blattname nach den Regeln von Excel: ohne : \ / ? * [ ], nicht mit Apostroph am Rand, höchstens 31 Zeichen, nicht „History“ */
export const blattName = (s: string) => {
  const n = s
    .replace(/[:\\/?*[\]]/g, ' ')
    .slice(0, 31)
    .replace(/^[\s']+|[\s']+$/g, '');
  return !n ? 'Blatt' : n.toLowerCase() === 'history' ? 'History (Blatt)' : n;
};

function zelleXml(z: XZelle, zeile: number, spalte: number): string {
  if (z === null || z === undefined || z === '') return '';
  const o = typeof z === 'object' ? z : { wert: z };
  const r = zellName(zeile, spalte);
  // immer mit Stil: ohne s-Attribut nähmen Excel und LibreOffice die Vorlage „Standard“ (unten bündig)
  const s = ` s="${STIL[o.stil ?? 'normal']}"`;
  if (o.formel) {
    const v = typeof o.wert === 'number' && Number.isFinite(o.wert) ? `<v>${o.wert}</v>` : '';
    return `<c r="${r}"${s}><f>${esc(o.formel)}</f>${v}</c>`;
  }
  if (typeof o.wert === 'number') return Number.isFinite(o.wert) ? `<c r="${r}"${s}><v>${o.wert}</v></c>` : '';
  if (o.wert === null || o.wert === '') return s ? `<c r="${r}"${s}/>` : '';
  return `<c r="${r}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(o.wert)}</t></is></c>`;
}

function blattXml(b: XBlatt): string {
  const cols = b.breiten?.length ? `<cols>${b.breiten.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const ansicht = b.kopfZeilen
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${b.kopfZeilen}" topLeftCell="A${b.kopfZeilen + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const zeilen = b.zeilen
    .map((z, i) => {
      const inhalt = z.map((c, j) => zelleXml(c, i + 1, j + 1)).join('');
      return inhalt ? `<row r="${i + 1}">${inhalt}</row>` : '';
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${ansicht}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${zeilen}</sheetData>${b.zusammen?.length ? `<mergeCells count="${b.zusammen.length}">${b.zusammen.map((r) => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>` : ''}` +
    `<pageMargins left="0.6" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `<pageSetup paperSize="9" orientation="${b.quer ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    `<headerFooter><oddFooter>&amp;L&amp;A&amp;RSeite &amp;P von &amp;N</oddFooter></headerFooter>` +
    `</worksheet>`
  );
}

const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.0##"/><numFmt numFmtId="167" formatCode="#,##0"/><numFmt numFmtId="166" formatCode="0.00&quot; %&quot;"/></numFmts>` +
  `<fonts count="3"><font><sz val="10"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="12"/><name val="Arial"/><family val="2"/></font></fonts>` +
  `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" applyAlignment="1"><alignment vertical="top"/></xf></cellStyleXfs>` +
  `<cellXfs count="13">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyAlignment="1" applyFont="1"><alignment vertical="top"/></xf>` +
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1" applyNumberFormat="1"><alignment vertical="top"/></xf>` +
  `<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyAlignment="1" applyNumberFormat="1" applyFont="1"><alignment vertical="top"/></xf>` +
  `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1" applyNumberFormat="1"><alignment vertical="top"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
  `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
  `<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1" applyNumberFormat="1"><alignment vertical="top"/></xf>` +
  `<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="top" indent="1"/></xf>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1" indent="1"/></xf>` +
  `</cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Mappe aus Blättern schreiben (mindestens ein Blatt) */
export function xlsxSchreiben(blaetter: XBlatt[], o: { titel?: string; autor?: string } = {}): Uint8Array {
  if (!blaetter.length) throw new Error('Excel-Mappe ohne Blatt');
  const namen = new Set<string>();
  const eindeutig = blaetter.map((b) => {
    let n = blattName(b.name);
    for (let i = 2; namen.has(n.toLowerCase()); i++)
      n = `${blattName(b.name)
        .slice(0, 31 - ` (${i})`.length)
        .trimEnd()} (${i})`;
    namen.add(n.toLowerCase());
    return n;
  });
  const a: Archiv = new Map();
  a.set(
    '[Content_Types].xml',
    textTeil(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
        blaetter.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
        `</Types>`,
    ),
  );
  a.set(
    '_rels/.rels',
    textTeil(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
        `</Relationships>`,
    ),
  );
  a.set(
    'docProps/core.xml',
    textTeil(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
        (o.titel ? `<dc:title>${esc(o.titel)}</dc:title>` : '') +
        (o.autor ? `<dc:creator>${esc(o.autor)}</dc:creator>` : '') +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`,
    ),
  );
  a.set(
    'xl/workbook.xml',
    textTeil(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<bookViews><workbookView/></bookViews><sheets>${eindeutig.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
        `<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    ),
  );
  a.set(
    'xl/_rels/workbook.xml.rels',
    textTeil(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        blaetter.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${blaetter.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
  );
  a.set('xl/styles.xml', textTeil(STYLES));
  blaetter.forEach((b, i) => a.set(`xl/worksheets/sheet${i + 1}.xml`, textTeil(blattXml(b))));
  return archivSchreiben(a);
}
