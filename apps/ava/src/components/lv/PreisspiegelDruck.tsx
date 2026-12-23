import { useMemo } from 'react';
import { anzahl } from '@core/format';
import { rangfolge, summen, abstandText } from '../../lv/rechnen';
import { euro } from '../../anzeige';
import { useAva } from '../../store';
import { Druck, LvDruckKopf } from '../Druck';
import { Preisspiegel } from './Angebote';

/** Preisspiegel zum Drucken (A4 quer) mit Rangfolge und Vergabevorschlag */
export function PreisspiegelDruck({ onClose, nurAbschnitte = false }: { onClose: () => void; nurAbschnitte?: boolean }) {
  const offen = useAva((s) => s.lv)!;
  const lv = offen.lv;
  const s = useMemo(() => summen(lv), [lv]);
  const rang = useMemo(() => rangfolge(lv, s), [lv, s]);
  return (
    <Druck titel="Preisspiegel" zusatz={`Preisspiegel ${lv.kopf.bezeichnung}`} onClose={onClose}>
      <LvDruckKopf titel={nurAbschnitte ? 'Preisspiegel (Abschnitte)' : 'Preisspiegel'} lv={lv} />
      <Preisspiegel druck nurAbschnitte={nurAbschnitte} />
      <h3>Rangfolge</h3>
      <table className="summary-table text ava-rang-tabelle">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Bieter</th>
            <th className="num">netto nach Nachlass</th>
            <th className="num">brutto</th>
            <th className="num">Abstand zum Ersten</th>
          </tr>
        </thead>
        <tbody>
          {rang.map((r) => (
            <tr key={r.id}>
              <td>{r.rang}.</td>
              <td>
                {lv.bieter.find((b) => b.id === r.id)?.name}
                {r.unvollstaendig ? ` – unvollständig (${anzahl(r.ohnePreis, 'fehlender Preis', 'fehlende Preise')})` : ''}
              </td>
              <td className="num">{euro(r.netto)}</td>
              <td className="num">{euro(s.bieter.get(r.id)?.brutto)}</td>
              <td className="num">{abstandText(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rang.some((r) => r.unvollstaendig) && (
        <p className="small-text">Unvollständige Angebote (fehlende Preise) stehen hinter den vollständigen; ihre Summe ist nicht vergleichbar – Ausschluss prüfen (§ 16a Abs. 2 VOB/A).</p>
      )}
      {s.bieter.get(0) && <p className="muted small-text">Kostenansatz (bepreistes LV): {euro(s.bieter.get(0)!.brutto)} brutto</p>}
    </Druck>
  );
}
