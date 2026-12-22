import { anzahl } from '@core/format';
import { useMemo } from 'react';
import type { Nachtrag, Position } from '../../lv/modell';
import { aendereElement } from '../../lv/modell';
import { brutto } from '../../lv/rechnen';
import { nachtragPositionNeu, nachtragPruefung } from '../../lv/vertrag';
import { datumDE, euro, zahlDE } from '../../anzeige';
import { useAva } from '../../store';
import { NumberField } from '@core/ui/fields';
import { Unterschriften } from '@core/ui/Druckansicht';
import { Druck, LvDruckKopf } from '../Druck';

const differenz = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.round((b - a) * 100) / 100);
/** Differenz in den Zeilen ohne „€“ (wie die Beträge daneben), in den Summenzeilen mit */
const differenzText = (d: number | null, mitEuro = false) => (d === null ? '' : `${d > 0 ? '+' : ''}${mitEuro ? euro(d) : zahlDE(d, 2)}`);
/** Gesamtbetrag nur, wenn er sich ergibt (Menge oder Pauschale da) – sonst stünde „0,00“ wie ein Ergebnis */
const gbText = (gb: number | null, pos: Position, bieter: string) =>
  gb === null || (pos.menge === null && pos.preise[bieter]?.pauschal == null && pos.preise[bieter]?.menge == null) ? '' : zahlDE(gb, 2);

/** Neue Position eines Nachtrags anlegen und im LV zeigen */
export function nachtragPositionAnlegen(gewerk: string, n: Pick<Nachtrag, 'nr' | 'titel'>) {
  const st = useAva.getState();
  let id = '';
  const ok = st.lvAendern((l) => {
    const r = nachtragPositionNeu(l, n);
    id = r.id;
    return r.lv;
  }, `Position in Nachtrag ${n.nr} angelegt`);
  if (!ok) return;
  st.setAuswahl(id);
  st.setAnsicht({ art: 'gewerk', gewerk, tab: 'lv' });
}

/**
 * Prüfung eines Nachtragsangebots: je Position der angebotene Preis des Auftragnehmers gegen den geprüften Preis
 * (Kostenansatz der Nachtragsposition). Beide Preise lassen sich hier erfassen; der angebotene, solange der Nachtrag
 * nicht beauftragt ist.
 */
export function NachtragPruefungTabelle({ n, druck = false }: { n: Nachtrag; druck?: boolean }) {
  const lv = useAva((s) => s.lv)!.lv;
  const p = useMemo(() => nachtragPruefung(lv, n.nr), [lv, n.nr]);
  const auftrag = lv.auftrag?.bieterId;
  const frei = useAva((s) => s.vertragFrei);
  const angebotFest = n.status === 'beauftragt' && !frei;
  const preisSetzen = (pos: Position, bieter: number, ep: number | null) =>
    useAva.getState().lvAendern((l) => ({
      ...l,
      elemente: aendereElement(l.elemente, pos.id, (e) => ({ ...(e as Position), preise: { ...(e as Position).preise, [String(bieter)]: { ...(e as Position).preise[String(bieter)], ep } } })),
    }), 'Einheitspreis geändert');
  const ust = lv.kopf.mwst;
  if (!p.zeilen.length) return <p className="muted small-text">Noch keine Positionen in diesem Nachtrag.</p>;
  return (
    <>
      <table className={`summary-table text ava-nachtrag-pruefung${druck ? '' : ' felder'}`}>
        <thead>
          <tr>
            <th>OZ</th>
            <th>Kurztext</th>
            <th className="num">Menge</th>
            <th>Einheit</th>
            <th className="num">EP Angebot</th>
            <th className="num">GB Angebot</th>
            <th className="num">EP geprüft</th>
            <th className="num">GB geprüft</th>
            <th className="num">Differenz</th>
          </tr>
        </thead>
        <tbody>
          {p.zeilen.map((z) => (
            <tr key={z.pos.id}>
              <td>{z.oz}</td>
              <td>{z.pos.kurztext}</td>
              <td className="num">
                {druck ? (
                  z.pos.menge !== null ? (
                    zahlDE(z.pos.menge, 3)
                  ) : (
                    ''
                  )
                ) : (
                  <NumberField
                    allowEmpty
                    digits="frei"
                    zelle
                    label={`Menge ${z.oz}`}
                    value={z.pos.menge ?? undefined}
                    nurLesen={angebotFest}
                    onChange={(menge) => useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, z.pos.id, (e) => ({ ...(e as Position), menge: menge ?? null })) }), 'Menge geändert')}
                  />
                )}
              </td>
              <td>{z.pos.einheit}</td>
              <td className="num">
                {druck || auftrag === undefined ? (
                  z.epAngebot !== null ? (
                    zahlDE(z.epAngebot, 2)
                  ) : (
                    ''
                  )
                ) : (
                  <NumberField allowEmpty zelle label={`EP Angebot ${z.oz}`} value={z.epAngebot ?? undefined} digits={2} nurLesen={angebotFest} onChange={(ep) => preisSetzen(z.pos, auftrag, ep ?? null)} />
                )}
              </td>
              <td className="num">{auftrag === undefined ? '' : gbText(z.gbAngebot, z.pos, String(auftrag))}</td>
              <td className="num">
                {druck ? (
                  z.epGeprueft !== null ? (
                    zahlDE(z.epGeprueft, 2)
                  ) : (
                    ''
                  )
                ) : (
                  <NumberField allowEmpty zelle label={`EP geprüft ${z.oz}`} value={z.epGeprueft ?? undefined} digits={2} onChange={(ep) => preisSetzen(z.pos, 0, ep ?? null)} />
                )}
              </td>
              <td className="num">{gbText(z.gbGeprueft, z.pos, '0')}</td>
              <td className="num">
                {auftrag !== undefined && gbText(z.gbAngebot, z.pos, String(auftrag)) && gbText(z.gbGeprueft, z.pos, '0') ? differenzText(differenz(z.gbAngebot, z.gbGeprueft)) : ''}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="summe">
            <td colSpan={5}>Summe netto</td>
            <td className="num">{euro(p.angebot)}</td>
            <td />
            <td className="num">{euro(p.geprueft)}</td>
            <td className="num">{differenzText(differenz(p.angebot, p.geprueft), true)}</td>
          </tr>
          <tr>
            <td colSpan={5}>zzgl. Umsatzsteuer {zahlDE(ust, 0)} %, brutto</td>
            <td className="num">{euro(brutto(p.angebot, ust))}</td>
            <td />
            <td className="num">{euro(brutto(p.geprueft, ust))}</td>
            <td className="num">{differenzText(differenz(brutto(p.angebot, ust), brutto(p.geprueft, ust)), true)}</td>
          </tr>
        </tfoot>
      </table>
      {p.ohnePruefung > 0 && (
        <p className="warning-text small-text">
          {anzahl(p.ohnePruefung, 'Position', 'Positionen')} noch ohne geprüften Preis.
        </p>
      )}
    </>
  );
}

/** Prüfung eines Nachtragsangebots zum Drucken (A4 hoch) */
export function NachtragPruefungDruck({ nr, onClose }: { nr: number; onClose: () => void }) {
  const lv = useAva((s) => s.lv)!.lv;
  const n = lv.nachtraege.find((x) => x.nr === nr);
  if (!n) return null;
  const an = lv.auftrag ? lv.bieter.find((b) => b.id === lv.auftrag!.bieterId)?.name : undefined;
  const fakten: [string, string | undefined][] = [
    ['Nachtrag', `${n.nr}${n.titel && n.titel !== `Nachtrag ${n.nr}` ? ` – ${n.titel}` : ''}`],
    ['Auftragnehmer', an],
    ['Nachtragsangebot vom', n.datum ? datumDE(n.datum) : undefined],
    ['Stand', n.status === 'beauftragt' ? 'beauftragt' : n.status === 'abgelehnt' ? 'abgelehnt' : 'angeboten, in Prüfung'],
  ];
  return (
    <Druck titel={`Prüfung Nachtrag ${n.nr}`} zusatz={`Nachtragsprüfung ${n.nr} ${lv.kopf.bezeichnung}`} onClose={onClose} hoch>
      <LvDruckKopf titel={`Prüfung Nachtrag ${n.nr}`} lv={lv} />
      <table className="summary-table text ava-vergabe-fakten">
        <tbody>
          {fakten
            .filter(([, w]) => w)
            .map(([k, w]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{w}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <NachtragPruefungTabelle n={n} druck />
      <p className="small-text muted">
        Einheitspreise und Beträge in Euro, netto; ein vertraglich vereinbarter Nachlass ist nicht abgezogen. Geprüft = vom Planer als angemessen ermittelter Einheitspreis (Mehr- oder Minderkosten
        bzw. Grundlagen der Preisermittlung, § 2 Abs. 5 und 6 VOB/B; beim Bauvertrag ohne VOB/B § 650c BGB). Geprüft ist die Höhe; die Prüfung dem Grunde nach (Anordnung, Anspruchsgrundlage) ist nicht
        Gegenstand dieses Blatts. Maßgebend für die Vergütung ist die Vereinbarung der Vertragsparteien.
      </p>
      <Unterschriften felder={['Ort, Datum', 'Der Höhe nach geprüft (Planung)', 'Anerkannt (Auftraggeber)']} />
    </Druck>
  );
}
