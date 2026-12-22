/**
 * Wer festlegt: Name bzw. Kürzel aus den Einstellungen dieses Rechners („Benutzer“, für alle Apps gleich). Ist dort
 * nichts eingetragen, gilt die Bearbeitung aus den Stammdaten des Projekts.
 *
 * Früher merkte sich LEXIO den Namen selbst (`baurecht:benutzer`). Er wird einmal übernommen; steht gemeinsam schon ein
 * anderer, entscheidet der Nutzer in den Einstellungen – bis dahin gilt hier weiter der bisherige.
 */

import { lokaleUebernahmeAnmelden, lokaleUebernahmeErledigt, lokaleUebernahmenAusfuehren } from '@core/einstellungen/lokaleUebernahme';
import { APP_NAMEN } from '@core/appNamen';
import { benutzerAendern, benutzerLaden, benutzer as gemeinsam } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { lokalText } from '@core/platform/lokal';
import { useBaurecht } from './store';

const log = logger('baurecht');

const UEBERNAHME = 'baurecht-benutzer';
const bisher = () => lokalText('baurecht:benutzer')?.trim() || undefined;
lokaleUebernahmeAnmelden<string>({ id: UEBERNAHME, titel: `Name der Bearbeitung in ${APP_NAMEN.baurecht.name}`, bereich: 'benutzer', feld: ['name'], alt: bisher });

/** noch nicht übernommener bisheriger Name */
const bisherOffen = () => (lokaleUebernahmeErledigt(UEBERNAHME) ? undefined : bisher());
const gemeinsamerName = () => gemeinsam().name.trim() || gemeinsam().kuerzel.trim();

/**
 * in einem Dialog eingetragener Name, solange die App offen ist – ein gemeinsam eingetragener wird davon nie ersetzt.
 * Ändert der Nutzer danach den gemeinsamen, gilt dieser.
 */
let sitzung: { name: string; gemeinsam: string } | null = null;

export function benutzer(): string {
  const g = gemeinsamerName();
  const hier = sitzung?.gemeinsam === g ? sitzung.name : '';
  return hier || bisherOffen() || g || useBaurecht.getState().project?.meta.bearbeiter?.trim() || 'Bearbeitung';
}

/** beim Start: bisherigen Namen übernehmen und den gemeinsamen lesen */
export async function benutzerBereitstellen(): Promise<void> {
  await lokaleUebernahmenAusfuehren();
  try {
    await benutzerLaden();
  } catch (e) {
    log.warn('Benutzer nicht gelesen – es gilt die Bearbeitung aus den Stammdaten', e);
  }
}

/** eingetragenen Namen merken: für diese Sitzung und – nur, wenn dort noch keiner steht – gemeinsam für alle Apps */
export async function benutzerMerken(name: string): Promise<void> {
  const neu = name.trim();
  if (!neu || neu === benutzer()) return;
  sitzung = { name: neu, gemeinsam: gemeinsamerName() };
  try {
    await benutzerLaden();
    if (!gemeinsamerName() && !bisherOffen()) await benutzerAendern({ name: neu });
    sitzung = { name: neu, gemeinsam: gemeinsamerName() };
  } catch (e) {
    log.warn('Name nicht gemerkt – er gilt nur bis zum Schließen', e);
  }
}
