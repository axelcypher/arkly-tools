import { excelAnbindung } from '@core/excel/anbindung';
import { vorlage } from '../vorlage';
import { buildGrzContext } from './exportData';
import { TERRIO_SCHEMA } from './platzhalterSchema';

/** Excel-Export von TERRIO: Export-Dialog, Direktexport und Füllen der Vorlage (gemeinsam: @core/excel/anbindung) */
export const excel = excelAnbindung({
  app: 'grz',
  schema: TERRIO_SCHEMA,
  speicher: vorlage,
  // {Inhalt} im Dateinamen
  inhalt: () => 'GRZ-Nachweis',
  zusatz: () => 'GRZ+GFZ',
  standardText: 'Blatt „GRZ GFZ“: Grundlagen, Kennzahlen, Vollgeschosse, Geschossfläche, Flächenbilanz, Lageplan-Flächen und Hinweise – mit Summenformeln.',
  musterName: 'GRZ-Vorlage.xlsx',
  kontext: (p) => buildGrzContext(p),
  layout: () => import('./excel'),
});
