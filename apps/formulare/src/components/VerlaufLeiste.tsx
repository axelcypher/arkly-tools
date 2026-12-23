import { useMemo } from 'react';
import type { OffenesFormular } from '../store';
import { nurAnsehen, useFormulare } from '../store';
import { antragSperre, useAntrag } from '../antragStore';
import { Karte } from '@core/ui/Karte';
import { Symbol } from '@core/ui/Symbol';
import { uhrzeit } from '@core/datum';
import { anzahl } from '@core/format';

const zeit = (ms: number) => {
  const d = new Date(ms);
  const heute = new Date().toDateString() === d.toDateString();
  return heute ? uhrzeit(ms) : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const kurz = (w: string | boolean | number | null) => (typeof w === 'boolean' ? (w ? '☒' : '☐') : typeof w !== 'string' ? String(w ?? '–') : w.trim() ? (w.length > 40 ? `${w.slice(0, 40).replace(/\n/g, ' ')}…` : w.replace(/\n/g, ' ')) : '(leer)');

/**
 * Verlauf rechts: alle Eingaben dieses Formulars, neueste oben – auch von früheren Sitzungen. Ein Klick stellt
 * den Stand nach diesem Schritt wieder her (alles danach ist zurückgenommen, lässt sich aber wiederholen).
 */
export function VerlaufLeiste({ offen }: { offen: OffenesFormular }) {
  const { zuVerlaufsstand, setVerlaufOffen } = useFormulare.getState();
  const beschriftung = useMemo(() => new Map(offen.felder.flat().map((f) => [f.schluessel, f.beschriftung])), [offen.felder]);
  // eingereicht bzw. anderswo geöffnet: der Verlauf lässt sich nur ansehen
  useAntrag((s) => antragSperre(s, offen.projekt));
  const gesperrt = nurAnsehen(offen);
  const { schritte, position, frueher = [] } = offen.verlauf;
  const titelVon = (s: (typeof schritte)[number]) => s.titel ?? beschriftung.get(s.aenderungen[0].feld) ?? s.aenderungen[0].feld;
  const werte = (s: (typeof schritte)[number]) =>
    s.aenderungen.length === 1 ? (
      <span className="fo-verlauf-werte kuerzen">
        {kurz(s.aenderungen[0].vorher)} → {kurz(s.aenderungen[0].nachher)}
      </span>
    ) : (
      <span className="fo-verlauf-werte kuerzen">{anzahl(s.aenderungen.length, 'Feld', 'Felder')}</span>
    );

  return (
    <Karte
      className="fo-verlauf"
      titel="Verlauf"
      aktionen={
        <button className="icon" title="Verlauf ausblenden" aria-label="Verlauf ausblenden" onClick={() => setVerlaufOffen(false)}>
          <Symbol name="schliessen" />
        </button>
      }
    >
      <p className="muted small-text">{offen.gesichert ? `Lokal gesichert ${zeit(offen.gesichert)}. ` : ''}Jede Eingabe wird sofort lokal gesichert; in die Formulardatei kommt sie mit „Speichern“.</p>
      <ol className="fo-verlauf-liste" reversed>
        {[...schritte.keys()].reverse().map((i) => {
          const s = schritte[i];
          const zurueckgenommen = i >= position;
          const titel = titelVon(s);
          return (
            <li key={i}>
              <button
                className={`fo-verlauf-schritt${zurueckgenommen ? ' zurueck' : ''}${i === position - 1 ? ' aktuell' : ''}`}
                disabled={gesperrt}
                title={gesperrt ? 'Das Formular lässt sich gerade nur ansehen' : zurueckgenommen ? 'Zurückgenommen – Klick stellt diesen Stand wieder her' : 'Klick: Stand nach diesem Schritt'}
                onClick={() => zuVerlaufsstand(i + 1)}
              >
                <span className="fo-verlauf-zeit">{zeit(s.zeit)}</span>
                <span className="fo-verlauf-titel kuerzen">{titel}</span>
                {werte(s)}
              </button>
            </li>
          );
        })}
      </ol>
      {schritte.length > 0 && (
        <button className={`fo-verlauf-schritt${position === 0 ? ' aktuell' : ''}`} disabled={gesperrt} onClick={() => zuVerlaufsstand(0)}>
          <span className="fo-verlauf-titel kuerzen">Anfang (vor der ersten Eingabe)</span>
        </button>
      )}
      {!schritte.length && <p className="muted small-text">Noch keine Eingaben.</p>}
      {frueher.length > 0 && (
        <div className="fo-verlauf-frueher">
          <h3>Frühere Sitzung – nicht in dieser Datei</h3>
          <p className="muted small-text">Diese Eingaben stehen nicht in der geöffneten Datei (z. B. heruntergeladen, aber die ältere Datei geöffnet). Sie lassen sich hier nicht zurücknehmen.</p>
          <ol className="fo-verlauf-liste" reversed>
            {[...frueher].reverse().map((s, i) => (
              <li key={i}>
                <div className="fo-verlauf-schritt zurueck frueher" title="Frühere Sitzung – nicht in dieser Datei">
                  <span className="fo-verlauf-zeit">{zeit(s.zeit)}</span>
                  <span className="fo-verlauf-titel kuerzen">{titelVon(s)}</span>
                  {werte(s)}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Karte>
  );
}
