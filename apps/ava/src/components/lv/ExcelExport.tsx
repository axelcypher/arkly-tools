import { useEffect, useId, useState } from 'react';
import { create } from 'zustand';
import { Modal } from '@core/ui/Dialog';
import { meldung } from '@core/ui/Rueckfrage';
import { saveBinaryFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { lvAlsExcel } from '../../format/excel';
import { gewerteteBieter } from '../../lv/rechnen';
import { heuteIso } from '@core/datum';
import { datumDE } from '../../anzeige';
import { vollerPfad } from '../../dateien';
import { gewerkOrdner, useAva } from '../../store';

const log = logger('excel');

const lvSchluessel = (lv: { gewerk: string; datei: { pfad: string } } | null) => (lv ? `${lv.gewerk}|${lv.datei.pfad}` : null);

/** Excel-Export offen? – geöffnet über „Datei → Exportieren“, eingehängt in App.tsx, wie beim GAEB-Export */
export const useExcelExport = create<{ fuer: string | null; oeffnen: () => void; schliessen: () => void }>((set) => ({
  fuer: null,
  oeffnen: () => set({ fuer: lvSchluessel(useAva.getState().lv) }),
  schliessen: () => set({ fuer: null }),
}));

/** Eingehängt in App.tsx: zeigt den Dialog nur für das LV, für das er geöffnet wurde (schließt bei LV-Wechsel) */
export function ExcelExportHost() {
  const fuer = useExcelExport((s) => s.fuer);
  const aktuell = useAva((s) => lvSchluessel(s.lv));
  useEffect(() => {
    if (fuer && fuer !== aktuell) useExcelExport.getState().schliessen();
  }, [fuer, aktuell]);
  return fuer && fuer === aktuell ? <ExcelExportDialog key={fuer} onClose={() => useExcelExport.getState().schliessen()} /> : null;
}

/** LV als Excel-Mappe: Preise eines Bieters bzw. des Kostenansatzes, wahlweise mit Langtext und Preisspiegel */
export function ExcelExportDialog({ onClose }: { onClose: () => void }) {
  const offen = useAva((s) => s.lv)!;
  const projekt = useAva((s) => s.projekt)!;
  const lv = offen.lv;
  const [bieterId, setBieterId] = useState<number>(lv.auftrag?.bieterId ?? 0);
  const [langtext, setLangtext] = useState(false);
  const mitBietern = gewerteteBieter(lv).length > 0;
  const [preisspiegel, setPreisspiegel] = useState(mitBietern);
  const grundId = useId();
  const exportieren = async () => {
    try {
      const daten = lvAlsExcel(lv, {
        bieterId,
        langtext,
        preisspiegel,
        projekt: [projekt.meta.projektcode, projekt.meta.vorhaben || projekt.name].filter(Boolean).join(' '),
        stand: datumDE(heuteIso()),
      });
      const g = gewerkOrdner(projekt, offen.gewerk);
      const name = `${offen.datei.name.replace(/\.(aslv|oalv)$/i, '')}.xlsx`;
      const ok = await saveBinaryFile({
        defaultName: name,
        defaultDir: g ? vollerPfad(projekt.ordner, g.pfad) : projekt.ordner,
        data: daten,
        filterName: 'Excel-Mappe',
        extension: 'xlsx',
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      if (ok) onClose();
    } catch (e) {
      log.error('Excel-Export fehlgeschlagen', e);
      await meldung('Excel-Export fehlgeschlagen', String(e instanceof Error ? e.message : e), e);
    }
  };
  return (
    <Modal kopf titel="Excel-Export" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void exportieren();
        }}
      >
        <div className="feldraster">
          <label className="field feldraster-breit">
            <span className="field-label">Preise von</span>
            <select value={bieterId} onChange={(e) => setBieterId(Number(e.target.value))} data-startfokus="">
              {lv.bieter.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.id === 0 && !/kostenansatz/i.test(b.name) ? ' (Kostenansatz)' : ''}
                  {lv.auftrag?.bieterId === b.id ? ' (Auftrag)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="toggle feldraster-breit">
            <input type="checkbox" checked={langtext} onChange={(e) => setLangtext(e.target.checked)} /> Langtexte in eigener Spalte
          </label>
          <div className="feldraster-breit">
            <label className="toggle">
              <input
                type="checkbox"
                checked={preisspiegel && mitBietern}
                disabled={!mitBietern}
                aria-describedby={mitBietern ? undefined : grundId}
                onChange={(e) => setPreisspiegel(e.target.checked)}
              />{' '}
              Preisspiegel aller Bieter als zweites Blatt
            </label>
            {!mitBietern && (
              <div className="field-hint" id={grundId}>
                Erst mit Angeboten von Bietern.
              </div>
            )}
          </div>
        </div>
        <p className="muted small-text">Gesamtbeträge der Positionen stehen als Formel (Menge × Einheitspreis) und rechnen in Excel nach; Summen sind Werte wie in FABRIO gerechnet.</p>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="primary">
            Exportieren …
          </button>
        </div>
      </form>
    </Modal>
  );
}
