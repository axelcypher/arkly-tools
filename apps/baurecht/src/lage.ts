/**
 * „Lage abfragen“: Flurstück und Gemeindeschlüssel aus ALKIS (an den Koordinaten der Stammdaten), danach alle
 * Geodienste, die die aktiven Module für Fakten nennen – am Umring des Flurstücks mit Puffer.
 */

import { faktDefinitionen } from '@core/baurecht/auswertung';
import { alsFakt, dienstAbfragen, flurstueckAbfragen, lageKennung } from '@core/baurecht/geodienste';
import type { FaktWert } from '@core/baurecht/typen';
import { faktName, wertAnzeige } from '@core/baurecht/typen';
import { koordinatenFremd } from '@core/baurecht/ort';
import { aktiveModule } from '@core/baurecht/paket';
import { logger } from '@core/platform/log';
import { holen } from '@core/recht/netz';
import { heute, useBaurecht } from './store';

const log = logger('lage');

export interface LageErgebnis {
  meldung: string;
  fehler: string[];
}

export async function lageAbfragen(): Promise<LageErgebnis> {
  const s = useBaurecht.getState();
  const k = s.project?.meta.koordinaten;
  if (!k) return { meldung: 'Keine Koordinaten in den Stammdaten – bitte die Adresse des Vorhabens eintragen (die Koordinaten werden dann ermittelt).', fehler: [] };
  if (s.project && koordinatenFremd(s.project.meta)) return { meldung: 'Die Koordinaten passen nicht zur Adresse in den Stammdaten (Adresse geändert). Bitte die Koordinaten in den Stammdaten aktualisieren und dann die Lage erneut abfragen.', fehler: [] };
  const punkt = { x: k.ost, y: k.nord };
  // Ergebnisse gelten nur für diese Lage (ändern sich die Koordinaten, werden sie wieder zum Hinweis)
  const lage = lageKennung(k.ost, k.nord);
  const fehler: string[] = [];
  const fakten: Record<string, FaktWert> = {};
  let umring = null as { x: number; y: number }[] | null;
  let ags: string | null = null;
  try {
    const f = await flurstueckAbfragen(holen, punkt);
    if (f) {
      ags = f.ags;
      umring = f.umring.length >= 3 ? f.umring : null;
      const quelle = `ALKIS NRW (Flurstück ${f.gemarkung}, Flur ${f.flur}, ${f.flurstueck})`;
      // ohne Angabe zur Genauigkeit gilt die Lage als ungefähr (zur sicheren Seite)
      const genau = k.genauigkeit === 'adresse';
      const sicherheit = genau ? ({ sicherheit: 'sicher' } as const) : ({ sicherheit: 'hinweis', grund: 'Koordinaten nur auf Straße oder Ort genau – Flurstück bitte prüfen' } as const);
      fakten['lage.ags'] = { wert: f.ags, herkunft: 'geodienst', quelle, stand: heute(), lage, ...sicherheit };
      fakten['lage.gemeinde'] = { wert: f.gemeinde, herkunft: 'geodienst', quelle, stand: heute(), lage, ...sicherheit };
    } else fehler.push('Kein Flurstück an den Koordinaten gefunden (außerhalb NRW?)');
  } catch (e) {
    fehler.push(`ALKIS: ${e instanceof Error ? e.message : String(e)}`);
  }
  const module = aktiveModule(s.paket.module, ags ?? (typeof s.pruefung.fakten['lage.ags']?.wert === 'string' ? (s.pruefung.fakten['lage.ags'].wert as string) : null));
  const defs = faktDefinitionen(module);
  const genau = !!umring && k.genauigkeit === 'adresse';
  // gezählt wird nur, wer vollständig geantwortet hat – „keine Treffer“ darf nichts verdecken, was offen blieb
  let beantwortet = 0;
  const nichtGeprueft: string[] = [];
  const ohneWert: string[] = [];
  for (const [id, def] of Object.entries(defs)) {
    if (!def.geodienst) continue;
    try {
      const e = await dienstAbfragen(holen, def.geodienst, umring, punkt);
      if (e.treffer || e.vollstaendigAbgefragt) beantwortet++;
      else nichtGeprueft.push(faktName(def, id));
      const f = alsFakt(def, def.geodienst, e, { genau, heute: heute(), lage });
      if (f) fakten[id] = f;
      else if (e.treffer) ohneWert.push(`${faktName(def, id)} (ohne Angabe des Dienstes)`);
      if (e.fehler) fehler.push(`${def.titel}: ${e.fehler}`);
    } catch (e) {
      nichtGeprueft.push(faktName(def, id));
      fehler.push(`${def.titel}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // während der Abfrage anderes Projekt, anderer Antrag oder andere Koordinaten: Ergebnisse verwerfen
  const jetzt = useBaurecht.getState();
  const kj = jetzt.project?.meta.koordinaten;
  if (jetzt.quelle !== s.quelle || jetzt.antrag !== s.antrag || !kj || lageKennung(kj.ost, kj.nord) !== lage) {
    log.warn('Lage verworfen – Projekt, Antrag oder Koordinaten haben sich während der Abfrage geändert');
    return { meldung: 'Ergebnisse verworfen: Projekt, Antrag oder Koordinaten haben sich während der Abfrage geändert. Bitte erneut abfragen.', fehler: [] };
  }
  jetzt.geoFakten(fakten);
  log.info('Lage abgefragt', { ags, dienste: beantwortet, ohneAntwort: nichtGeprueft.length, fehler: fehler.length });
  const mitWert = Object.entries(fakten)
    .filter(([id, f]) => !!defs[id]?.geodienst && f.wert !== false && f.wert !== null)
    .map(([id, f]) => (f.wert === true ? faktName(defs[id], id) : `${faktName(defs[id], id)}: ${wertAnzeige(f.wert, defs[id])}`));
  const treffer = [...mitWert, ...ohneWert];
  const teile = [
    ags ? `Gemeindeschlüssel ${ags}` : 'Kein Flurstück',
    `${beantwortet} von ${beantwortet + nichtGeprueft.length} Diensten beantwortet`,
    treffer.length ? `Treffer: ${treffer.join(', ')}` : beantwortet && !nichtGeprueft.length ? 'keine Treffer (nur Hinweis, bitte bestätigen)' : beantwortet ? 'bei den beantworteten keine Treffer (nur Hinweis, bitte bestätigen)' : 'Schutzgebiete nicht geprüft',
    ...(nichtGeprueft.length ? [`nicht geprüft: ${nichtGeprueft.join(', ')}`] : []),
  ];
  return { meldung: teile.join(' · '), fehler };
}
