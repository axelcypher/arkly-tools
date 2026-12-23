import type { ProjectResult } from '@core/calc';
import { fuelleVorlage } from '@core/excel/fill';
import type { Project } from '@core/model';
import { buildExportContext } from '../../core/exportData';

/** Vorlage mit einem schon gerechneten Projekt und festem Datum füllen */
export const exportWithTemplate = (vorlage: Uint8Array, p: Project, ergebnis: ProjectResult, datum = new Date()): Promise<Uint8Array> => fuelleVorlage(vorlage, buildExportContext(p, ergebnis, datum));
