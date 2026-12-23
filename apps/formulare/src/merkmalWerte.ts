/**
 * Werte der Antragsmerkmale für das offene Formular. Mit Projekt (Desktop) stehen sie in der Projektdatei (.oap,
 * `meta.merkmale`) und gelten für alle Formulare des Projekts. Ohne Projekt (Web-Version, Formular per „Formular
 * öffnen …“) gibt es keine Projektdatei: Dann gelten sie je Datei und liegen im lokalen Speicher des Browsers (U-02).
 */
import { useAntrag } from './antragStore';
import { useDateiMerkmale } from './dateiMerkmale';
import type { OffenesFormular } from './store';
import { dokSchluessel } from './store';

type Datei = Pick<OffenesFormular, 'projekt' | 'pfad' | 'abdruck'>;

const LEER: Record<string, string> = {};

/** Antragsmerkmale (Name → Wert), die für die Bedingungen des offenen Formulars gelten */
export function useMerkmalWerte(offen: Datei | null): Record<string, string> {
  const projekt = useAntrag((s) => s.projektdatei?.merkmale);
  const datei = useDateiMerkmale((s) => (offen && !offen.projekt ? s.werte[dokSchluessel(offen)] : undefined));
  return (offen && !offen.projekt ? datei : projekt) ?? LEER;
}

/** wie useMerkmalWerte, außerhalb von Komponenten */
export function merkmalWerteVon(offen: Datei | null): Record<string, string> {
  if (offen && !offen.projekt) return useDateiMerkmale.getState().werte[dokSchluessel(offen)] ?? LEER;
  return useAntrag.getState().projektdatei?.merkmale ?? LEER;
}

/** Merkmal festlegen: im Projekt (Projektdatei, gilt für alle Formulare) bzw. ohne Projekt für diese Datei */
export async function merkmalFestlegen(offen: Datei, name: string, wert: string): Promise<void> {
  if (offen.projekt) await useAntrag.getState().merkmalSetzen(name, wert);
  else useDateiMerkmale.getState().setzen(dokSchluessel(offen), name, wert);
}
