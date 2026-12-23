import { zeigeHinweis } from '@core/ui/Hinweis';
import { sichererName } from '@core/platform/pfade';
import { meldung } from '@core/ui/Rueckfrage';
import type { BerichtKopf } from '../../bauleitung/berichte';
import { emlBauen } from '../../abrechnung/mail';
import { bueroAngaben } from '../../buero';
import { bearbeiterVon } from '../../platzhalter';
import { ordnerPfad } from '../../projekt';
import { vollerPfad } from '../../dateien';
import { schreibend, useAva } from '../../store';

export function berichtKopf(): BerichtKopf {
  const { projekt, einstellungen } = useAva.getState();
  return { meta: projekt!.meta, projektName: projekt!.name, buero: bueroAngaben(einstellungen).buero };
}

/** „i.A.“ bzw. Verfasser neuer Berichte: der Bearbeiter des Projekts (siehe `bearbeiterVon`) */
export function verfasserNeu(): string {
  const { projekt, einstellungen } = useAva.getState();
  return bearbeiterVon(projekt!.meta, einstellungen.deckblatt.bearbeiter);
}

/**
 * PDF im Ordner Bauleitung des Projekts ablegen (nie überschreibend – gibt es den Namen schon, mit „(2)“ …).
 * Liefert den Pfad relativ zum Projektordner.
 */
export function berichtAblegen(name: string, pdf: Uint8Array, unterordner?: string): Promise<string> {
  return schreibend(ablegen(name, pdf, unterordner));
}

async function ablegen(name: string, pdf: Uint8Array, unterordner?: string): Promise<string> {
  const { projekt, einstellungen, fs } = useAva.getState();
  const ordner = ordnerPfad(einstellungen.ablage.bauleitung, unterordner);
  const basis = sichererName(name.replace(/\.pdf$/i, ''), { ersatz: ' ' });
  for (let i = 1; i < 50; i++) {
    const pfad = ordnerPfad(ordner, `${basis}${i > 1 ? ` (${i})` : ''}.pdf`);
    if (await fs.anlegen(projekt!.ordner, pfad, pdf)) return pfad;
  }
  throw new Error(`${ordner}/${basis}.pdf: kein freier Dateiname`);
}

/** Bericht im Projekt ablegen und das als Hinweis melden */
export async function berichtAblegenMitHinweis(name: string, pdf: Uint8Array, unterordner?: string): Promise<void> {
  // vor dem Schreiben merken: das Projekt kann inzwischen gewechselt sein
  const { projekt, fs } = useAva.getState();
  const pfad = await berichtAblegen(name, pdf, unterordner);
  const voll = vollerPfad(projekt!.ordner, pfad);
  zeigeHinweis({ id: 'bericht', text: 'PDF im Projekt abgelegt.', pfad, aktionen: [{ text: 'PDF öffnen', aktion: () => fs.oeffnen(voll), schliesst: true }] });
}

/** PDF zum Ansehen bzw. Drucken öffnen (Temp-Ordner) */
export async function pdfZeigen(name: string, pdf: Uint8Array) {
  try {
    await useAva.getState().fs.tempOeffnen(name.endsWith('.pdf') ? name : `${name}.pdf`, pdf);
  } catch (e) {
    await meldung('PDF ließ sich nicht öffnen', name, e);
  }
}

/** Mailentwurf mit PDF im Anhang; liefert, ob der Entwurf entstanden ist (Fehler werden gemeldet) */
export async function mitPdfMailen(o: { an: string[]; betreff: string; text: string; name: string; pdf: Uint8Array }): Promise<boolean> {
  try {
    const eml = emlBauen({ an: o.an, betreff: o.betreff, text: o.text, anhaenge: [{ name: o.name.endsWith('.pdf') ? o.name : `${o.name}.pdf`, daten: o.pdf }] });
    await schreibend(useAva.getState().fs.mailEntwurf(o.name.replace(/\.pdf$/i, ''), eml));
    return true;
  } catch (e) {
    await meldung('Mailentwurf nicht erstellt', String(e instanceof Error ? e.message : e), e);
    return false;
  }
}

/** Abschnitt „ava“ ändern, Fehler als Meldung */
export function speichern(f: Parameters<ReturnType<typeof useAva.getState>['avaAendern']>[0]) {
  return useAva
    .getState()
    .avaAendern(f)
    .catch((e) => meldung('Nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben – die Eingabe ist nicht gesichert.', e));
}
