import { useEffect, useMemo, useState } from 'react';
import type { SchrittArt } from '../autofill';
import { ART_TEXT } from '../autofill';
import { ignoriert, ignorierenSetzen, planOffen, uebernehmenOffen, unterlagenAktualisieren, useAktualisieren } from '../aktualisieren';
import { useAntrag } from '../antragStore';
import type { OffenesFormular } from '../store';
import { useFormulare } from '../store';
import { Modal } from '@core/ui/Dialog';
import { anzahl } from '@core/format';

const REIHENFOLGE: SchrittArt[] = ['auto', 'leer', 'manuell', 'unbekannt'];

/**
 * Daten aktualisieren im offenen Formular: Vorschau aller Felder, die die Projektdaten (Projektkarte) ändern würden.
 * Vorgewählt sind Felder, die noch den übernommenen Wert tragen, und leere; von Hand überschriebene nur mit „Manuelle
 * Überschreibungen ignorieren“, Felder mit anderem Inhalt ohne gespeicherten Zustand nur auf Wunsch. Übernommen
 * wird in einem Schritt, der sich als Ganzes rückgängig machen lässt.
 */
export function AktualisierenDialog({ offen, onClose }: { offen: OffenesFormular; onClose: () => void }) {
  const karte = useFormulare((s) => s.karte);
  const projektdatei = useAntrag((s) => s.projektdatei);
  const { karteLaden } = useFormulare.getState();
  const [gewaehlt, setGewaehlt] = useState<Set<string> | null>(null);
  const [gelesen, setGelesen] = useState(!!karte);

  useEffect(() => {
    if (!karte) void karteLaden().finally(() => setGelesen(true));
  }, [karte, karteLaden]);

  const plan = useMemo(() => planOffen(), [karte, offen, projektdatei]); // eslint-disable-line react-hooks/exhaustive-deps
  const ignorieren = ignoriert(offen.pfad);
  const liste = plan?.schritte ?? null;
  const auswahl = gewaehlt ?? new Set((liste ?? []).filter((v) => v.vorgewaehlt).map((v) => v.feld.schluessel));

  const umschalten = (s: string) => {
    const neu = new Set(auswahl);
    if (neu.has(s)) neu.delete(s);
    else neu.add(s);
    setGewaehlt(neu);
  };
  const uebernehmen = () => {
    if (!plan) return;
    uebernehmenOffen(
      plan.schritte.filter((v) => auswahl.has(v.feld.schluessel)),
      plan.auto,
    );
    onClose();
  };

  return (
    <Modal titel="Daten aktualisieren" kopf onClose={onClose} breit className="fo-ausfuellen">
      <form
        className="fo-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          uebernehmen();
        }}
      >
        <label className="toggle block">
          <input
            type="checkbox"
            checked={ignorieren}
            onChange={(e) => {
              ignorierenSetzen(e.target.checked);
              setGewaehlt(null);
            }}
          />
          <span>
            Manuelle Überschreibungen ignorieren <span className="muted small-text">(überall der Wert aus den Projektdaten; die Überschreibungen bleiben gemerkt)</span>
          </span>
        </label>
        {!liste && <p className="muted">{gelesen ? 'Dieses Projekt hat keine lesbaren Projektdaten.' : 'Projektdaten werden gelesen …'}</p>}
        {liste && !liste.length && <p>Alle Felder aus den Projektdaten sind aktuell.</p>}
        {liste && liste.length > 0 && (
          <>
            <p className="muted small-text">
              Diese Felder sind Einträgen der Projektdaten zugeordnet. Vorgewählt sind Felder, die noch den bisher übernommenen Wert tragen, und leere. Von Hand überschriebene bleiben, außer sie
              werden angehakt. Ein geleertes Feld bekommt wieder den Wert aus den Projektdaten; bewusst leer bleibt ein Feld mit einem Leerzeichen.
            </p>
            <div className="fo-ausfuellen-liste">
              {[...liste]
                .sort((a, b) => REIHENFOLGE.indexOf(a.art) - REIHENFOLGE.indexOf(b.art))
                .map((v) => (
                  <label key={v.feld.schluessel} className={`toggle block fo-ausfuellen-zeile ${v.art}`}>
                    <input type="checkbox" checked={auswahl.has(v.feld.schluessel)} onChange={() => umschalten(v.feld.schluessel)} />
                    <span className="fo-ausfuellen-text">
                      <strong>{v.feld.beschriftung}</strong> <span className="muted small-text">Seite {v.feld.seite + 1}</span> <span className="fo-ausfuellen-art">{ART_TEXT[v.art]}</span>
                      <span className="fo-ausfuellen-werte">
                        {v.aktuell.trim() ? <del>{v.aktuell}</del> : <span className="muted">{v.aktuell ? '(bewusst leer)' : '(leer)'}</span>} → <ins>{v.neu}</ins>
                      </span>
                      <span className="muted small-text">{v.quelle}</span>
                    </span>
                  </label>
                ))}
            </div>
          </>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!liste || !auswahl.size}>
            {auswahl.size ? `${anzahl(auswahl.size, 'Feld', 'Felder')} übernehmen` : 'Übernehmen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Rückfrage nach geänderten Projektdaten: welche Unterlagen wie aktualisiert würden */
export function UnterlagenDialog() {
  const plaene = useAktualisieren((s) => s.unterlagen);
  const laeuft = useAktualisieren((s) => s.laeuft);
  const schliessen = () => useAktualisieren.getState().unterlagenSchliessen();
  if (!plaene) return null;
  return (
    // während des Aktualisierens nicht schließbar (kein Esc, kein Klick daneben)
    <Modal titel="Projektdaten geändert – Unterlagen aktualisieren?" kopf onClose={laeuft ? undefined : schliessen} breit>
      <form
        className="fo-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!laeuft) void unterlagenAktualisieren();
        }}
      >
        <p className="muted small-text">
          Felder mit dem bisher aus den Projektdaten übernommenen Wert und leere werden aktualisiert. Von Hand überschriebene und anders ausgefüllte bleiben, wie sie sind; nicht geöffnete Formulare
          werden gleich gespeichert (mit ungespeicherten Eingaben: dort hinein).
        </p>
        <ul className="fo-unterlagen">
          {plaene.map((p) => {
            const neu = p.schritte.filter((s) => s.vorgewaehlt).length;
            const bleiben = p.schritte.length - neu;
            return (
              <li key={p.eintrag.pfad}>
                <strong>{p.eintrag.name}</strong>
                {p.offen && <span className="muted small-text"> (geöffnet – als ungespeicherte Eingabe)</span>}
                <span className="small-text">
                  {' '}
                  – {anzahl(neu, 'Feld', 'Felder')} aktualisieren{bleiben ? `, ${anzahl(bleiben, 'bleibt', 'bleiben')}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="dialog-buttons">
          <button type="button" disabled={laeuft} onClick={schliessen}>
            Nicht jetzt
          </button>
          <button type="submit" className="primary" disabled={laeuft}>
            {laeuft ? 'Aktualisiere …' : 'Unterlagen aktualisieren'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
