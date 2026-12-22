import { computeProject } from '@core/calc';
import { excelAnbindung } from '@core/excel/anbindung';
import { vorlagenSpeicher } from '@core/excel/vorlage';
import { buildExportContext } from '../core/exportData';
import { QUADRIO_SCHEMA } from '../core/platzhalterSchema';

/** Zusatz zum Dateinamen der Ausgaben (Excel, PDF, CSV) */
export const EXPORT_ZUSATZ = 'WoFl+BGF+BRI';

/** Excel-Vorlage von QUADRIO (Projektdatei-Art „vorlage“; Schlüssel aus der Zeit vor der Projektdatei) */
export const vorlage = vorlagenSpeicher('vorlage', 'arch-flaechen-tool:excel-template');

/** Excel-Export von QUADRIO: Export-Dialog und Direktexport */
export const excelExport = excelAnbindung({
  app: 'flaechenrechner',
  schema: QUADRIO_SCHEMA,
  speicher: vorlage,
  inhalt: () => 'Flächenaufstellung',
  zusatz: () => EXPORT_ZUSATZ,
  standardText: 'Blätter DIN 277, NRF nach Nutzungsgruppen, Raumliste und Wohnflächen – mit Summenformeln.',
  musterName: 'Flächen-Vorlage.xlsx',
  kontext: (p) => buildExportContext(p, computeProject(p)),
  layout: () => import('./excel'),
});
