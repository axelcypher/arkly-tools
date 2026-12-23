import { useMemo } from 'react';
import { lokaleUebernahmeAnmelden, lokaleUebernahmeEntscheiden, lokaleUebernahmeErledigt, lokaleUebernahmenAusfuehren, useLokaleAbweichungen } from '@core/einstellungen/lokaleUebernahme';
import { konfigAendern, konfigLesen, konfigStand } from '@core/platform/konfig';
import { useKonfigBereich } from '@core/platform/konfigHooks';
import { lokalLesen } from '@core/platform/lokal';
import { APP_NAMEN } from '@core/appNamen';
import type { Katalog } from './katalog';
import { katalogAus } from './katalog';

/**
 * Hinterlegter Kennwertkatalog: einer für das ganze Büro, im gemeinsamen Einstellungsspeicher (Bereich
 * „kostenkatalog“). Der früher je Rechner im Browser-Speicher hinterlegte Katalog zieht einmal um – ohne einen
 * gemeinsamen zu ersetzen (`lokaleUebernahme.ts`); bis dahin gilt er auf diesem Rechner weiter.
 */

const BEREICH = 'kostenkatalog';
const FELD = 'katalog';
const UEBERNAHME = 'kostenkatalog';
/** früherer Schlüssel im Browser-Speicher (bleibt stehen) */
const ALT = 'kostenermittlung:katalog';

const objekt = (roh: unknown): Record<string, unknown> => (roh && typeof roh === 'object' && !Array.isArray(roh) ? (roh as Record<string, unknown>) : {});

/** Katalog aus gespeicherten Daten; ohne brauchbare Einträge null */
function gelesen(roh: unknown): Katalog | null {
  if (!roh || typeof roh !== 'object') return null;
  const k = katalogAus(roh);
  return k.eintraege.length ? k : null;
}
const ausBereich = (roh: unknown): Katalog | null => gelesen(objekt(roh)[FELD]);
const alter = (): Katalog | null => (lokaleUebernahmeErledigt(UEBERNAHME) ? null : lokalLesen(ALT, gelesen));

lokaleUebernahmeAnmelden<Katalog>({
  id: UEBERNAHME,
  titel: `Kennwertkatalog von ${APP_NAMEN.kosten.name}`,
  bereich: BEREICH,
  feld: [FELD],
  alt: () => lokalLesen(ALT, gelesen) ?? undefined,
  gleich: (alt, gemeinsam) => konfigStand(alt) === konfigStand(gelesen(gemeinsam)),
  beschreiben: (w) => {
    const k = gelesen(w);
    return k ? [k.name, k.stand && `Stand ${k.stand}`, `${k.eintraege.length} Einträge`].filter(Boolean).join(', ') : 'unlesbar';
  },
});

/** alten Katalog dieses Rechners übernehmen (beim Start; der Einstellungsdialog wiederholt es beim Öffnen) */
export const katalogUebernehmen = (): Promise<unknown> => lokaleUebernahmenAusfuehren();

/** hinterlegter Katalog, frisch gelesen – vor dem Ersetzen; wirft, wenn die Einstellungen nicht lesbar sind */
export const katalogLesen = async (): Promise<Katalog | null> => ausBereich(await konfigLesen(BEREICH)) ?? alter();

/** Katalog für das ganze Büro hinterlegen bzw. entfernen (`null`) – vorher fragen. Wirft, wenn er sich nicht speichern lässt. */
export async function katalogHinterlegen(k: Katalog | null): Promise<void> {
  await konfigAendern(BEREICH, (roh) => {
    const neu = { ...objekt(roh) };
    if (k) neu[FELD] = k;
    else delete neu[FELD];
    return neu;
  });
  // im Browser meldet der Einstellungsspeicher einen vollen Speicher nicht
  if (k && konfigStand(ausBereich(await konfigLesen(BEREICH))) !== konfigStand(gelesen(k))) throw new Error('Der Katalog ist zu groß für den Speicher dieses Browsers.');
  // bewusst gewählt bzw. entfernt: der alte Katalog dieses Rechners meldet sich nicht mehr
  await lokaleUebernahmeEntscheiden(UEBERNAHME, 'gemeinsam');
}

/** hinterlegter Katalog im Render; folgt Änderungen anderer Fenster und Rechner */
export function useKatalog(): { katalog: Katalog | null; fehler: string | null } {
  const { wert, fehler } = useKonfigBereich(BEREICH, ausBereich);
  // nach einer Entscheidung über den alten Katalog neu bestimmen (Abweichung erledigt)
  const abweichungen = useLokaleAbweichungen();
  const katalog = useMemo(() => wert ?? alter(), [wert, abweichungen]); // eslint-disable-line react-hooks/exhaustive-deps
  return { katalog, fehler };
}
