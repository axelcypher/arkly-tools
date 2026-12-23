import { useState } from 'react';
import { datumText } from '@core/datum';
import { dateigroesse } from '@core/format';
import { Leerzustand } from '@core/ui/Leerzustand';
import { meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { vollerPfad } from '../dateien';
import type { Datei } from '../projekt';
import { gewerkOrdner, useAva } from '../store';
import { MailListe } from './bauleitung/Mailverlauf';
import { AnsichtKarte } from './AnsichtKarte';

/** Dateien des Gewerks: Auftrag und Nachträge, Rechnungen, Korrespondenz (Mails), Archiv */
export function Dateiliste({ gewerk }: { gewerk: string }) {
  const projekt = useAva((s) => s.projekt)!;
  const g = gewerkOrdner(projekt, gewerk);
  const [archiv, setArchiv] = useState(false);
  if (!g)
    return (
      <AnsichtKarte titel="Dateien">
        <Leerzustand>Kein Gewerkeordner im Projekt.</Leerzustand>
      </AnsichtKarte>
    );
  const oeffnen = (d: Datei) => void useAva.getState().fs.oeffnen(vollerPfad(projekt.ordner, d.pfad)).catch((e) => meldung('Datei ließ sich nicht öffnen', d.pfad, e));
  const liste = (titel: string, dateien: Datei[]) => {
    const sichtbar = dateien.filter((d) => archiv || !d.archiv);
    if (!sichtbar.length) return null;
    return (
      <section className="ava-abschnitt">
        <h3>{titel}</h3>
        <table className="summary-table text felder ava-dateien">
          <colgroup>
            <col />
            <col className="ava-dateien-ort" />
            <col className="ava-dateien-groesse" />
            <col className="ava-dateien-datum" />
            <col className="ava-dateien-aktion" />
          </colgroup>
          <thead>
            <tr>
              <th>Datei</th>
              <th>Unterordner</th>
              <th className="num">Größe</th>
              <th>geändert</th>
              <th>
                <span className="nur-vorlesen">Öffnen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sichtbar.map((d) => (
              <tr key={d.pfad} onDoubleClick={() => oeffnen(d)} title={`${d.pfad} – Doppelklick öffnet`}>
                <td className="kuerzen">
                  {d.name}
                  {d.archiv && <span className="marke ava-nach-text">Archiv</span>}
                </td>
                <td className="muted small-text">{d.pfad.slice(g.pfad.length + 1, -d.name.length - 1)}</td>
                <td className="num muted small-text">{dateigroesse(d.groesse)}</td>
                <td className="muted small-text">{d.geaendert ? datumText(d.geaendert) : ''}</td>
                <td>
                  <button className="small" onClick={() => oeffnen(d)} aria-label={`${d.name} öffnen`}>
                    Öffnen
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  };
  const leer = ![g.auftrag, g.rechnungen, g.lvs, g.korrespondenz, g.sonstige].some((l) => l.some((d) => archiv || !d.archiv));
  const imArchiv = [g.auftrag, g.rechnungen, g.lvs, g.korrespondenz, g.sonstige].some((l) => l.some((d) => d.archiv));
  return (
    <AnsichtKarte
      titel="Dateien"
      aktionen={
        <label className="toggle">
          <input type="checkbox" checked={archiv} onChange={(e) => setArchiv(e.target.checked)} /> Archiv zeigen
        </label>
      }
    >
      {leer && (
        <Leerzustand
          titel="Im Gewerkeordner liegen noch keine Dateien"
          knoepfe={
            <button onClick={() => void useAva.getState().fs.oeffnen(vollerPfad(projekt.ordner, g.pfad)).catch((e) => meldung('Ordner ließ sich nicht öffnen', g.pfad, e))}>
              <Symbol name="ordnerOffen" /> Ordner öffnen
            </button>
          }
        >
          {imArchiv && !archiv ? 'Nur im Archiv – oben „Archiv zeigen“ ankreuzen.' : null}
        </Leerzustand>
      )}
      {liste('Auftrag, Nachträge, Schriftverkehr', g.auftrag)}
      {liste('Rechnungen (Auftragsordner)', g.rechnungen)}
      {liste('LV-Dateien', g.lvs)}
      {g.korrespondenz.length > 0 && (
        <section className="ava-abschnitt">
          <h3>Korrespondenz</h3>
          <MailListe dateien={g.korrespondenz.filter((d) => archiv || !d.archiv)} />
        </section>
      )}
      {liste('Weitere Dateien', g.sonstige)}
    </AnsichtKarte>
  );
}
