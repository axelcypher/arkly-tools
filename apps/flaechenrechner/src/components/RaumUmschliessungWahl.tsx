import { raumUmschliessung } from '@core/calc';
import type { Raumumschliessung, RoomShape, Storey } from '@core/model';
import { UMSCHLIESSUNG } from '@core/norms';

/**
 * Auswahl der Raumumschließung eines Raums (DIN 277): automatisch aus dem Umriss, in dem er liegt, oder von Hand. Eine
 * Komponente für Eigenschaften und Raumtabelle, damit beide zeigen, womit gerechnet und gedruckt wird. `kurz`: knappe
 * Beschriftung für die Tabelle, der Wert vorn (die schmale Spalte schneidet hinten ab); `label`: Name des Felds, wenn keine Beschriftung daneben steht.
 */
export function RaumUmschliessungWahl({ raum, storey, onChange, kurz = false, label }: { raum: RoomShape; storey: Storey; onChange: (fn: (r: RoomShape) => RoomShape) => void; kurz?: boolean; label?: string }) {
  // „S“ ohne Kennzeichen stammt aus älteren Projekten und gilt wie von Hand gewählt (raumUmschliessung)
  const auto = !raum.rsVonHand && raum.umschliessung !== 'S';
  const wert = raumUmschliessung(raum, storey);
  const ausUmriss = raumUmschliessung({ ...raum, rsVonHand: false, umschliessung: 'R' }, storey);
  const draussen = !!raum.ausserhalbBgf && !raum.subtract;
  const waehlen = (v: string) =>
    onChange((r) => {
      if (v === 'aussen') return { ...r, ausserhalbBgf: true };
      const { ausserhalbBgf: _a, ...rest } = r;
      void _a;
      return v === 'auto' ? { ...rest, umschliessung: 'R', rsVonHand: undefined } : { ...rest, umschliessung: v as Raumumschliessung, rsVonHand: true };
    });
  return (
    <select aria-label={label} value={draussen ? 'aussen' : auto ? 'auto' : raum.umschliessung} title={UMSCHLIESSUNG.find((u) => u.id === wert)?.label} onChange={(e) => waehlen(e.target.value)}>
      <option value="auto" title="wie der BGF-Umriss, in dem der Raum liegt">
        {kurz ? `${ausUmriss} (auto)` : `wie der BGF-Umriss (${ausUmriss})`}
      </option>
      {UMSCHLIESSUNG.map((u) => (
        <option key={u.id} value={u.id} title={u.label}>
          {kurz ? u.id : u.kurz}
        </option>
      ))}
      {!raum.subtract && (
        <option value="aussen" title="außerhalb der BGF (z. B. ebenerdige Terrasse) – nur Wohnfläche">
          {kurz ? 'außerhalb BGF' : 'außerhalb der BGF – nur Wohnfläche'}
        </option>
      )}
    </select>
  );
}
