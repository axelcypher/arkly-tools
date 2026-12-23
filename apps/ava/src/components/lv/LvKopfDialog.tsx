import { useState } from 'react';
import { Modal } from '@core/ui/Dialog';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import type { LvKopf, OzMaske } from '../../lv/modell';
import { useAva } from '../../store';
import { DatumField, Field, NumberField, TextField } from '@core/ui/fields';

/** Vorschläge nach VOB/A (Abschnitt 1 und EU) und für private Auftraggeber; freie Eingabe bleibt möglich, vorhandene Werte bleiben erhalten */
export const VERGABEARTEN = [
  'Öffentliche Ausschreibung',
  'Beschränkte Ausschreibung mit Teilnahmewettbewerb',
  'Beschränkte Ausschreibung ohne Teilnahmewettbewerb',
  'Freihändige Vergabe',
  'Direktauftrag',
  'Offenes Verfahren (EU)',
  'Nicht offenes Verfahren (EU)',
  'Verhandlungsverfahren (EU)',
  'Angebotsanfrage (privater Auftraggeber)',
];

/** Eigenschaften des LV: Kopfangaben, Termine, OZ-Maske, Umsatzsteuer */
export function LvKopfDialog({ onClose }: { onClose: () => void }) {
  const offen = useAva((s) => s.lv)!;
  const [k, setK] = useState<LvKopf>(offen.lv.kopf);
  const [m, setM] = useState<OzMaske>(offen.lv.ozMaske);
  const [anteile, setAnteile] = useState(offen.lv.preisanteile.join(', '));
  const p = (patch: Partial<LvKopf>) => setK((x) => ({ ...x, ...patch }));
  const geaendert = JSON.stringify([k, m, anteile]) !== JSON.stringify([offen.lv.kopf, offen.lv.ozMaske, offen.lv.preisanteile.join(', ')]);
  /** Abbrechen, Esc: geänderte Angaben nicht ohne Rückfrage verwerfen */
  const abbrechen = async () => {
    if (geaendert && !(await bestaetigen('Änderungen verwerfen?', 'Die geänderten LV-Eigenschaften werden nicht übernommen.', 'Verwerfen', true))) return;
    onClose();
  };
  const uebernehmen = () => {
    useAva.getState().lvAendern((l) => ({
      ...l,
      kopf: k,
      ozMaske: m,
      preisanteile: anteile
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    }), 'LV-Eigenschaften geändert');
    onClose();
  };
  return (
    <Modal kopf titel="LV-Eigenschaften" onClose={() => void abbrechen()} breit klickDaneben={false}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          uebernehmen();
        }}
      >
        <div className="feldraster">
          <Field label="Bezeichnung" breite="breit">
            <TextField value={k.bezeichnung} onChange={(bezeichnung) => p({ bezeichnung })} />
          </Field>
          <Field label="LV-Nummer">
            <TextField value={k.nummer ?? ''} onChange={(nummer) => p({ nummer: nummer || undefined })} />
          </Field>
          <Field label="Datum des LV">
            <DatumField value={k.datum} onChange={(datum) => p({ datum })} />
          </Field>
          <Field label="Vergabeart">
            <TextField value={k.vergabeart ?? ''} onChange={(vergabeart) => p({ vergabeart: vergabeart || undefined })} list="ava-vergabearten" />
            <datalist id="ava-vergabearten">
              {VERGABEARTEN.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </Field>
          <Field label="Angebotsabgabe (Datum)">
            <DatumField value={k.eroeffnung?.slice(0, 10)} onChange={(d) => p({ eroeffnung: d ? `${d}${k.eroeffnung?.slice(10) ?? ''}` : undefined })} />
          </Field>
          <Field label="Uhrzeit">
            <input type="time" value={k.eroeffnung?.slice(11, 16) ?? ''} onChange={(e) => p({ eroeffnung: k.eroeffnung ? `${k.eroeffnung.slice(0, 10)}${e.target.value ? `T${e.target.value}` : ''}` : undefined })} disabled={!k.eroeffnung} title={k.eroeffnung ? undefined : 'Erst das Datum der Angebotsabgabe eintragen'} />
          </Field>
          <Field label="Bindefrist bis">
            <DatumField value={k.bindefrist} onChange={(bindefrist) => p({ bindefrist })} />
          </Field>
          <Field label="Ausführung von">
            <DatumField value={k.ausfuehrungVon} onChange={(ausfuehrungVon) => p({ ausfuehrungVon })} />
          </Field>
          <Field label="Ausführung bis">
            <DatumField value={k.ausfuehrungBis} onChange={(ausfuehrungBis) => p({ ausfuehrungBis })} />
          </Field>
          <Field label="Projekt (Name)" breite="breit">
            <TextField value={k.projektName ?? ''} onChange={(projektName) => p({ projektName: projektName || undefined })} />
          </Field>
          <Field label="Projektbezeichnung" breite="breit">
            <TextField mehrzeilig value={k.projekt ?? ''} onChange={(projekt) => p({ projekt: projekt || undefined })} />
          </Field>
          <Field label="Auftraggeber">
            <TextField mehrzeilig value={k.auftraggeber ?? ''} onChange={(auftraggeber) => p({ auftraggeber: auftraggeber || undefined })} />
          </Field>
          <Field label="Aufgestellt von">
            <TextField mehrzeilig value={k.ersteller ?? ''} onChange={(ersteller) => p({ ersteller: ersteller || undefined })} />
          </Field>
          <Field label="Ort der Angebotsabgabe" breite="breit">
            <TextField mehrzeilig zeilen={2} value={k.abgabeort ?? ''} onChange={(abgabeort) => p({ abgabeort: abgabeort || undefined })} />
          </Field>
          <Field label="Umsatzsteuer [%]">
            <NumberField digits="frei" value={k.mwst} onChange={(n) => p({ mwst: n ?? 19 })} />
          </Field>
          <Field label="Währung">
            <TextField value={k.waehrung} onChange={(waehrung) => p({ waehrung: waehrung || 'EUR' })} />
          </Field>
          <Field label="Preisanteile" hint={offen.format === 'aslv' ? 'wird in LV-Dateien (.aslv) nicht gespeichert – im eigenen Format (.oalv) möglich' : 'durch Komma getrennt'} breite="breit">
            {offen.format === 'aslv' ? <input value={anteile} disabled /> : <TextField value={anteile} onChange={setAnteile} />}
          </Field>
        </div>
        <h4>OZ-Maske</h4>
        <table className="summary-table text felder ava-oz-maske">
          <thead>
            <tr>
              <th>Ebene</th>
              <th>Name</th>
              <th className="num">Stellen</th>
              <th className="num">Schritt</th>
              <th>aktiv</th>
            </tr>
          </thead>
          <tbody>
            {m.ebenen.map((e, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <input aria-label={`Name Ebene ${i + 1}`} value={e.name} onChange={(x) => setM({ ...m, ebenen: m.ebenen.map((y, j) => (j === i ? { ...y, name: x.target.value } : y)) })} />
                </td>
                <td className="num">
                  <input aria-label={`Stellen Ebene ${i + 1}`} type="number" min={1} max={6} value={e.stellen} onChange={(x) => setM({ ...m, ebenen: m.ebenen.map((y, j) => (j === i ? { ...y, stellen: Number(x.target.value) || 1 } : y)) })} />
                </td>
                <td className="num">
                  <input aria-label={`Schritt Ebene ${i + 1}`} type="number" min={1} max={100} value={e.schritt} onChange={(x) => setM({ ...m, ebenen: m.ebenen.map((y, j) => (j === i ? { ...y, schritt: Number(x.target.value) || 1 } : y)) })} />
                </td>
                <td>
                  <input aria-label={`Ebene ${i + 1} aktiv`} type="checkbox" checked={e.aktiv} onChange={(x) => setM({ ...m, ebenen: m.ebenen.map((y, j) => (j === i ? { ...y, aktiv: x.target.checked } : y)) })} />
                </td>
              </tr>
            ))}
            <tr>
              <td>Position</td>
              <td />
              <td className="num">
                <input aria-label="Stellen der Positionen" type="number" min={1} max={6} value={m.position.stellen} onChange={(x) => setM({ ...m, position: { ...m.position, stellen: Number(x.target.value) || 4 } })} />
              </td>
              <td className="num">
                <input aria-label="Schritt der Positionen" type="number" min={1} max={100} value={m.position.schritt} onChange={(x) => setM({ ...m, position: { ...m.position, schritt: Number(x.target.value) || 10 } })} />
              </td>
              <td>
                <Symbol name="haken" titel="immer aktiv" />
              </td>
            </tr>
          </tbody>
        </table>
        <div className="dialog-buttons">
          <button type="button" onClick={() => void abbrechen()}>Abbrechen</button>
          <button type="submit" className="primary">
            Übernehmen
          </button>
        </div>
      </form>
    </Modal>
  );
}
