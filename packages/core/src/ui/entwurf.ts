import { useCallback, useEffect, useId } from 'react';
import { create } from 'zustand';

/**
 * Begonnene, noch nicht übernommene Eingaben: Die Felder (fields.tsx) übernehmen erst beim Verlassen oder mit Enter. Wer
 * „ungespeichert“ anzeigt, zählt sie mit (`geaendert || useEntwurf((s) => s.offen)`), damit beim Schließen auch dann
 * nachgefragt wird, wenn der Cursor noch im Feld steht; *Speichern* übernimmt sie über `eingabeAbschliessen`.
 */
export const useEntwurf = create<{ offen: boolean }>(() => ({ offen: false }));

/** Felder mit begonnener Eingabe */
const felder = new Set<string>();

export function entwurfSetzen(feld: string, offen: boolean): void {
  if (offen) felder.add(feld);
  else felder.delete(feld);
  if (useEntwurf.getState().offen !== felder.size > 0) useEntwurf.setState({ offen: felder.size > 0 });
}

/** für ein Feld: meldet begonnene Eingaben; verschwindet das Feld, ohne den Fokus abzugeben, endet auch der Entwurf */
export function useEntwurfFeld(): (offen: boolean) => void {
  const id = useId();
  useEffect(() => () => entwurfSetzen(id, false), [id]);
  return useCallback((offen: boolean) => entwurfSetzen(id, offen), [id]);
}
