import { excelAnbindung } from '@core/excel/anbindung';
import { bauteileLaden } from '../bauteile';
import { stufeLabel } from '../stufen';
import { vorlage } from '../vorlage';
import { buildKostenContext } from './exportData';
import { NUMIO_SCHEMA } from './platzhalterSchema';

/** Excel-Export von NUMIO: Export-Dialog, Direktexport und Füllen der Vorlage (gemeinsam: @core/excel/anbindung) */
export const excel = excelAnbindung({
  app: 'kosten',
  schema: NUMIO_SCHEMA,
  speicher: vorlage,
  // {Inhalt} im Dateinamen: die Stufe der Kostenermittlung, z. B. „Kostenschätzung“
  inhalt: (p) => stufeLabel(p.kosten?.stufe),
  zusatz: (p) => `Kosten ${stufeLabel(p.kosten?.stufe)}`,
  standardText: 'Blatt „Kosten“: Grundlagen, Kostenübersicht nach Kostengruppen mit Bandbreite, Kennwerte des Bauwerks, Positionen, Mengen, Kostenstände und Hinweise – mit Summenformeln.',
  musterName: 'Kosten-Vorlage.xlsx',
  // die Innenwandfläche braucht die Wände des IFC-Modells: ein laufendes Lesen abwarten
  kontext: async (p) => {
    await bauteileLaden(p);
    return buildKostenContext(p);
  },
  layout: () => import('./excel'),
});
