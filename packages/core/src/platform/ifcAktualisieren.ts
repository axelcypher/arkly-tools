import type { IfcExtract } from '../ifcData';
import type { IfcImportOptions } from '../ifcImport';
import { buildFromIfc } from '../ifcImport';
import { ifcAbgleichen, wohnflaecheAusProjekt } from '../ifcAbgleich';
import type { Project } from '../model';
import { addDatei } from '../model';
import { openFileWithPath, ordnerVon } from './files';
import { eingabeAbschliessen } from './eingabe';
import { logger } from './log';

const log = logger('ifc');

/** Ersetzt die mitgespeicherte IFC-Datei (gleicher Name bzw. die einzige vorhandene) durch die neue */
export function ifcDateiErsetzen(p: Project, name: string, daten: Uint8Array): Project {
  const ifcs = (p.dateien ?? []).filter((d) => d.art === 'ifc');
  const gleicherName = ifcs.filter((d) => d.name === name);
  const weg = gleicherName.length ? gleicherName : ifcs.length === 1 ? ifcs : [];
  return addDatei({ ...p, dateien: (p.dateien ?? []).filter((d) => !weg.includes(d)) }, name, 'ifc', daten).project;
}

/**
 * IFC-Datei wählen und das Projekt damit aktualisieren (Abgleich über die GlobalIds, siehe ifcAbgleich.ts) –
 * für TERRIO und NUMIO. Liefert null bei Abbruch.
 */
export async function ifcAktualisieren(
  p: Project,
  o: { optionen: IfcImportOptions; datei?: string | null; onProgress?: (msg: string) => void },
): Promise<{ project: Project; bericht: string[]; extract: IfcExtract } | null> {
  const f = await openFileWithPath({ filterName: 'IFC-Modell', extensions: ['ifc'], defaultDir: ordnerVon(o.datei) });
  if (!f) return null;
  o.onProgress?.('IFC-Modell wird gelesen …');
  const { loadIfc } = await import('./ifc');
  const x = await loadIfc(f.bytes.slice(), o.onProgress);
  o.onProgress?.('Abgleich mit dem Projekt …');
  // Wohnfläche wie beim bisherigen Import (sonst entschiede die App, die den Abgleich ausführt)
  const optionen = { ...o.optionen, wohnflaeche: wohnflaecheAusProjekt(p) ?? o.optionen.wohnflaeche };
  const r = buildFromIfc(x, optionen);
  const a = ifcAbgleichen(p, r, { raeume: optionen.rooms, umrisse: optionen.outlines, modelle: optionen.roof, lageplan: true, plaene: false, wohnflaeche: optionen.wohnflaeche });
  log.info(`IFC abgeglichen: ${f.name}`, a.zaehler);
  return { project: ifcDateiErsetzen(a.project, f.name, f.bytes), bericht: [...a.bericht, ...a.hoehenHinweise], extract: x };
}

/** Stand der App, an dem ein IFC-Abgleich beginnt: das Projekt und die Kennung des geöffneten Dokuments (Store) */
export interface IfcAusgangsstand {
  project: Project;
  datei: string | null;
  /** wechselt mit jedem Öffnen bzw. „Neu“ – so gilt auch ein gleich aussehendes anderes Projekt als geändert */
  dokument?: unknown;
}

/**
 * „IFC aktualisieren …“ für alle Apps: begonnene Eingabe übernehmen, Datei wählen, abgleichen und das Ergebnis über
 * `uebernehmen` einsetzen – nur, wenn das Projekt noch dasselbe ist. Wurde während des Lesens weitergearbeitet oder ein
 * anderes Projekt geöffnet, bleibt alles unverändert (Meldung). Fehler werden gemeldet; `fortschritt(null)` am Ende.
 * Liefert true, wenn das Projekt aktualisiert wurde.
 */
export async function ifcAktualisierenAblauf(o: {
  optionen: IfcImportOptions;
  /** aktueller Stand der App; wird vor und nach dem Lesen gefragt */
  stand: () => IfcAusgangsstand;
  uebernehmen: (r: { project: Project; bericht: string[]; extract: IfcExtract }) => void | Promise<void>;
  fortschritt?: (text: string | null) => void;
}): Promise<boolean> {
  eingabeAbschliessen();
  const { meldung, oeffnenFehlgeschlagen } = await import('../ui/Rueckfrage');
  try {
    const vorher = o.stand();
    const r = await ifcAktualisieren(vorher.project, { optionen: o.optionen, datei: vorher.datei, onProgress: o.fortschritt });
    if (!r) return false;
    // auch eine Eingabe, die während des Lesens begonnen wurde, ist eine Änderung
    eingabeAbschliessen();
    const jetzt = o.stand();
    if (jetzt.dokument !== vorher.dokument || jetzt.project !== vorher.project) {
      log.info('IFC-Aktualisierung verworfen – Projekt wurde währenddessen geändert');
      await meldung('IFC nicht übernommen', 'Das Projekt wurde geändert, während das IFC-Modell gelesen wurde. Bitte „IFC aktualisieren …“ erneut aufrufen.');
      return false;
    }
    await o.uebernehmen(r);
    return true;
  } catch (e) {
    log.error('IFC-Aktualisierung fehlgeschlagen', e);
    await oeffnenFehlgeschlagen(e, undefined, 'Das Projekt bleibt unverändert.');
    return false;
  } finally {
    o.fortschritt?.(null);
  }
}
