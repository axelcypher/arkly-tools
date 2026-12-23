import { createElement } from 'react';
import type { ExportApp } from '../einstellungen/pfade';
import type { Project } from '../model';
import type { ExcelDialogProps } from '../ui/ExcelDialog';
import type { ExportContext, Row } from './context';
import type { DirektExportAuftrag, ExportDialogStart } from './direktExport';
import { mitEingestellterVorlage, werteAusMeta } from './direktExport';
import { PlatzhalterReferenz } from './PlatzhalterReferenz';
import type { VorlagenHinweis } from './pruefung';
import type { PlatzhalterSchema } from './schema';
import type { VorlagenSpeicher } from './vorlage';

/**
 * Excel-Export einer App (QUADRIO, TERRIO, NUMIO): Aus dem, was je App verschieden ist, entstehen Export-Dialog und
 * Direktexport – mit denselben Funktionen, Dateinamen und derselben Vorlagenprüfung.
 *
 *   export const excel = excelAnbindung({ app: 'grz', schema: TERRIO_SCHEMA, speicher: vorlage, inhalt: () => 'GRZ-Nachweis', … });
 *   <ExcelDialog {...excel.dialog({ project, datei, update, onClose, start })} />
 *   direktExportieren(excel.auftrag({ project, datei }), umgebung)
 */
export interface ExcelAnbindungAngaben {
  app: ExportApp;
  /** Platzhalter der App: Referenz im Dialog und Vorlagenprüfung */
  schema: PlatzhalterSchema;
  speicher: VorlagenSpeicher;
  /** {Inhalt} im Dateinamen, z. B. „Flächenaufstellung“ */
  inhalt: (p: Project) => string;
  /** Zusatz zum Dateinamen ohne Einstellungen, z. B. „WoFl+BGF+BRI“ */
  zusatz: (p: Project) => string;
  /** Beschreibung des Standardlayouts im Dialog */
  standardText: string;
  /** Dateiname der Muster-Vorlage */
  musterName: string;
  /** Werte aller Platzhalter für das Projekt; darf auf Daten warten (z. B. das IFC-Modell) */
  kontext: (p: Project) => ExportContext | Promise<ExportContext>;
  /** Standardlayout und Muster der App – erst beim Export geladen: `() => import('./export/excel')` */
  layout: () => Promise<{ exportDefault: (p: Project) => Promise<Uint8Array>; buildSampleTemplate: () => Promise<Uint8Array> }>;
}

export interface ExcelAnbindung {
  exportDefault: (p: Project) => Promise<Uint8Array>;
  /** Vorlage mit den Werten des Projekts füllen */
  exportWithTemplate: (vorlage: Uint8Array, p: Project) => Promise<Uint8Array>;
  /** mögliche Tippfehler der Vorlage (Blatt, Zelle) */
  pruefeVorlage: (vorlage: Uint8Array, p: Project) => Promise<VorlagenHinweis[]>;
  /** Auftrag für `direktExportieren`: aktuelles Projekt mit der eingestellten Vorlage */
  auftrag: (o: { project: Project; datei: string | null }) => DirektExportAuftrag;
  /** Angaben für den gemeinsamen `ExcelDialog` (core/ui) */
  dialog: (o: { project: Project; datei: string | null; update: ExcelDialogProps['update']; onClose: () => void; start?: ExportDialogStart | null }) => ExcelDialogProps;
}

export function excelAnbindung(a: ExcelAnbindungAngaben): ExcelAnbindung {
  // ExcelJS und das Füllen erst beim Export laden
  const fuellen = () => import('./fill');
  const exportDefault = async (p: Project) => (await a.layout()).exportDefault(p);
  const exportWithTemplate = async (v: Uint8Array, p: Project) => (await fuellen()).fuelleVorlage(v, await a.kontext(p));
  const pruefeVorlage = async (v: Uint8Array, p: Project) => (await fuellen()).pruefeVorlage(v, await a.kontext(p), a.schema);
  const benennung = (p: Project) => ({ app: a.app, werte: werteAusMeta(p.meta, p.namensschema), inhalt: a.inhalt(p) });
  return {
    exportDefault,
    exportWithTemplate,
    pruefeVorlage,
    auftrag: ({ project, datei }) => ({
      ...benennung(project),
      datei,
      erzeugen: mitEingestellterVorlage({ vorlage: () => a.speicher.aktuelleLesen(project), projekt: project, exportWithTemplate, exportDefault, pruefeVorlage }),
    }),
    dialog: ({ project, datei, update, onClose, start }) => ({
      project,
      update,
      onClose,
      datei,
      art: start?.art,
      hinweise: start?.hinweise,
      benennung: benennung(project),
      speicher: a.speicher,
      standardText: a.standardText,
      referenz: (zu) => createElement(PlatzhalterReferenz, { schema: a.schema, onClose: zu }),
      pruefeVorlage,
      zusatz: a.zusatz,
      musterName: a.musterName,
      exportDefault,
      exportWithTemplate,
      buildSampleTemplate: async () => (await a.layout()).buildSampleTemplate(),
    }),
  };
}

/** Regel, ob ein Datensatz (`row`) im Block des Eltern-Datensatzes (`eltern`) steht */
export type Zugehoerigkeit = (row: Row, eltern: Row, ctx: ExportContext) => boolean;

/**
 * `belongsTo` für den Kontext aus einer Tabelle „Elternsammlung/Kindsammlung“ → Regel; ohne Regel gehört alles dazu:
 *   zugehoerigkeit({ 'geschoss/raum': (r, g) => r._geschossId === g._id })
 */
export function zugehoerigkeit(regeln: Record<string, Zugehoerigkeit>): NonNullable<ExportContext['belongsTo']> {
  return (kind, row, eltern, e, ctx) => regeln[`${eltern}/${kind}`]?.(row, e, ctx) ?? true;
}
