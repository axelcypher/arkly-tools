/**
 * Zwischenstand von LEXIO (IndexedDB): ungespeicherte Merkmale, Angaben und Festlegungen überstehen Absturz, Neuladen und
 * Update. Abgelegt wird nur, was noch nicht in der Projektdatei steht – mit dem Stand der Datei, von dem die Arbeit
 * ausgeht: Beim Speichern wird damit wie sonst je Eintrag zusammengeführt.
 */

import { readProjectFile } from '@core/archive';
import { baurechtAusRoh } from '@core/baurecht/projekt';
import type { BaurechtPruefung } from '@core/baurecht/projekt';
import { leerePruefung } from '@core/baurecht/projekt';
import { logger } from '@core/platform/log';
import { tauriProjektordner } from '@core/platform/projektordner';
import { zwischenspeicher, zwischenstandAutomatik, zwischenstandLaden } from '@core/platform/zwischenstand';
import { projektdateiRoh } from '@core/projektdatei';
import { parseProjectData } from '@core/serialize';
import type { Projektquelle, Zustand, Zwischenstand } from './store';
import { istGeaendert, useBaurecht } from './store';

const log = logger('baurecht');
const DB = 'arch-tools-baurecht';
const KEY = 'stand';
const speicher = zwischenspeicher({ db: DB, stores: ['zwischenstand'] });

const objekt = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const texte = (x: unknown): Record<string, string> => Object.fromEntries(Object.entries(objekt(x) ? x : {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
/** wie beim Lesen der Projektdatei geprüft */
const pruefung = (x: unknown): BaurechtPruefung => baurechtAusRoh({ baurecht: { pruefungen: { a: x } } }).pruefungen.a ?? leerePruefung();

function pruefen(roh: unknown): Zwischenstand | null {
  if (!objekt(roh) || !objekt(roh.quelle) || !objekt(roh.roh) || typeof roh.antrag !== 'string') return null;
  const quelle = roh.quelle as Projektquelle;
  const stand: Zwischenstand = {
    quelle,
    project: quelle.art === 'datei' ? readProjectFile(quelle.bytes) : parseProjectData(roh.project),
    roh: roh.roh,
    antrag: roh.antrag,
    merkmale: texte(roh.merkmale),
    merkmaleDatei: texte(roh.merkmaleDatei),
    pruefung: pruefung(roh.pruefung),
    pruefungDatei: pruefung(roh.pruefungDatei),
    zeit: typeof roh.zeit === 'number' ? roh.zeit : Date.now(),
  };
  return istGeaendert(stand) ? stand : null;
}

/** abgelegter Stand; Projekt und Rohdaten frisch aus der Projektdatei, wenn sie erreichbar ist (andere Apps können sie geändert haben) */
async function lesen(): Promise<unknown> {
  const z = await speicher.lesen<Record<string, unknown>>(KEY);
  const q = z?.quelle as Projektquelle | undefined;
  if (q?.art !== 'ordner') return z;
  try {
    const r = await tauriProjektordner.liesMitStand(q.root, q.pfad);
    if (r) return { ...z, project: readProjectFile(r.daten), roh: projektdateiRoh(r.daten) };
  } catch (e) {
    log.warn('Projektdatei zum Zwischenstand nicht gelesen – es gilt der gemerkte Stand', e);
  }
  return z;
}

/** nur Eigenes löschen: Ein Zwischenstand, der (noch) nicht wiederhergestellt wurde, bleibt liegen */
let eigener = false;

/** Zwischenstand beim Start übernehmen – nie über ein inzwischen geöffnetes Projekt; liefert, ob übernommen wurde */
export const zwischenstandHolen = (): Promise<boolean> =>
  zwischenstandLaden({
    app: DB,
    lesen,
    pruefen,
    darf: () => useBaurecht.getState().quelle === null,
    uebernehmen: (z) => {
      eigener = true;
      useBaurecht.getState().wiederherstellen(z);
    },
  });

async function schreiben(): Promise<void> {
  const { quelle, project, roh, antrag, merkmale, merkmaleDatei, pruefung: p, pruefungDatei } = useBaurecht.getState();
  if (quelle && project && roh && istGeaendert(useBaurecht.getState())) {
    const stand: Omit<Zwischenstand, 'project'> & { project: Zwischenstand['project'] | null } = {
      quelle,
      // steckt bei „datei“ schon in den Bytes
      project: quelle.art === 'datei' ? null : project,
      roh,
      antrag,
      merkmale,
      merkmaleDatei,
      pruefung: p,
      pruefungDatei,
      zeit: Date.now(),
    };
    await speicher.schreiben(KEY, stand);
    eigener = true;
  } else if (eigener) {
    await speicher.loeschen(KEY);
    eigener = false;
  }
}

const TEILE = ['quelle', 'antrag', 'merkmale', 'merkmaleDatei', 'pruefung', 'pruefungDatei'] as const satisfies (keyof Zustand)[];

/** beim Start der App einmal: wiederherstellen und ab dann laufend sichern; liefert das Abmelden (Tests) */
export function zwischenstandEinrichten(): { geholt: Promise<boolean>; beenden: () => void } {
  const automatik = zwischenstandAutomatik({ app: DB, schreiben });
  const ab = useBaurecht.subscribe((s, vorher) => {
    if (TEILE.some((k) => s[k] !== vorher[k]) && (eigener || istGeaendert(s))) automatik.planen();
  });
  return {
    geholt: zwischenstandHolen(),
    beenden: () => {
      ab();
      automatik.beenden();
      eigener = false;
    },
  };
}
