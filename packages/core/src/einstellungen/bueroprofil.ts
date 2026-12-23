import { konfigLesen } from '../platform/konfig';
import { lokaleUebernahmeAnmelden, lokaleUebernahmenAusfuehren, type LokaleAbweichung, type LokaleUebernahme } from './lokaleUebernahme';

/**
 * Büroprofil (`allgemein.buero`, `allgemein.bueroProfil`) aus den früheren Angaben von FABRIO (`ava.json`: Deckblatt und
 * LV-Druck). Einmal für das ganze Büro; die Angaben in `ava.json` bleiben stehen und gelten dort weiter, solange sie
 * ausgefüllt sind. Das Büro stand in einem mehrzeiligen Feld: Die erste Zeile ist der Name, der Rest die Anschrift.
 */

const objekt = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export interface AltesBuero {
  buero?: string;
  anschrift?: string;
  logo?: string;
  briefbogen?: string;
  fusszeile?: string;
}

/** Angaben aus dem Inhalt von `ava.json`; Leeres fehlt */
export function altesBueroAus(ava: unknown): AltesBuero {
  const deckblatt = objekt(objekt(ava).deckblatt);
  const lv = objekt(objekt(ava).lvDruck);
  const [name = '', ...rest] = text(deckblatt.buero).split(/\r?\n/);
  const alle = {
    buero: name.trim(),
    anschrift: rest.join('\n').trim(),
    logo: text(lv.logo),
    briefbogen: text(deckblatt.briefbogen),
    // LV und Deckblatt dürfen verschiedene Fußzeilen haben – Vorgabe des Büros wird die des Deckblatts
    fusszeile: text(deckblatt.fusszeile) || text(lv.fusszeile),
  };
  return Object.fromEntries(Object.entries(alle).filter(([, v]) => v));
}

const FELDER: { k: keyof AltesBuero; titel: string; feld: string[] }[] = [
  { k: 'buero', titel: 'Name des Büros', feld: ['buero'] },
  { k: 'anschrift', titel: 'Anschrift des Büros', feld: ['bueroProfil', 'anschrift'] },
  { k: 'logo', titel: 'Logo des Büros', feld: ['bueroProfil', 'logo'] },
  { k: 'briefbogen', titel: 'Briefbogen des Büros', feld: ['bueroProfil', 'briefbogen'] },
  { k: 'fusszeile', titel: 'Fußzeile des Büros', feld: ['bueroProfil', 'fusszeile'] },
];

for (const { k, titel, feld } of FELDER) {
  const u: LokaleUebernahme<string> = {
    id: `buero.${k}`,
    titel,
    bereich: 'allgemein',
    feld,
    alt: async () => altesBueroAus(await konfigLesen('ava'))[k],
    gleich: (alt, gemeinsam) => alt === text(gemeinsam),
    herkunft: 'in FABRIO',
    vermerk: 'zentral',
  };
  lokaleUebernahmeAnmelden(u);
}

/** alte Büroangaben von FABRIO übernehmen (FABRIO beim Start; der Einstellungsdialog beim Öffnen von selbst) */
export const bueroProfilUebernehmen = (): Promise<readonly LokaleAbweichung[]> => lokaleUebernahmenAusfuehren();
