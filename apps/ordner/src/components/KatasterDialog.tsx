import { useEffect, useState } from 'react';
import { anzahl } from '@core/format';
import { usePfadWert } from '@core/einstellungen/pfade';
import { Modal } from '@core/ui/Dialog';
import { Symbol } from '@core/ui/Symbol';
import { oeffneOrdner, verbinde } from '../dateisystem';
import { planFehler } from '../kataster/kataster';
import { ANTRAGSORDNER_EINSTELLUNG, useKataster } from '../kataster/katasterStore';

/** Meldung über Fehlendes – mit dem Ort, an dem es sich beheben lässt */
interface Fehlt {
  text: string;
  ziel?: 'einstellungen' | 'stammdaten';
}

/**
 * Katasterpläne eines Projekts exportieren (Startseite, Rechtsklick auf ein Projekt): Pläne wählen, QGIS-Vorlage des
 * Projekts (aus der Projektdatei) prüfen oder aktualisieren, exportieren – mit Ergebnis je Plan. `onEinstellungen` bzw.
 * `onStammdaten` führen von einer Meldung über Fehlendes dorthin, wo es sich beheben lässt.
 */
export function KatasterDialog({ basis, name, onClose, onEinstellungen, onStammdaten }: { basis: string; name: string; onClose: () => void; onEinstellungen?: () => void; onStammdaten?: () => void }) {
  const e = useKataster((s) => s.einstellungen);
  const programm = useKataster((s) => s.programm);
  const laeuft = useKataster((s) => s.laeuft);
  const ausgang = useKataster((s) => s.ausgang);
  const globalInfo = useKataster((s) => s.vorlageInfo);
  const projekt = useKataster((s) => s.projekt);
  const oap = projekt?.basis === basis ? projekt.oap : null;
  const { exportieren, projektVorlage, projektVorlageInfo, projektVorlageAktualisieren, zielOrdner } = useKataster.getState();
  const [gewaehlt, setGewaehlt] = useState<string[] | null>(null);
  const [aktualisiert, setAktualisiert] = useState(false);
  useEffect(() => {
    void useKataster.getState().laden();
    void useKataster.getState().projektWaehlen(basis, name);
    return () => void useKataster.getState().projektWaehlen(null);
  }, [basis, name]);
  const wechseln = (ziel: () => void) => {
    onClose();
    ziel();
  };

  const auswahl = gewaehlt ?? e.plaene.filter((p) => p.aktiv).map((p) => p.id);
  const umschalten = (id: string) => setGewaehlt(auswahl.includes(id) ? auswahl.filter((x) => x !== id) : [...auswahl, id]);
  const geladen = projekt?.basis === basis;
  const oapDa = !!oap;
  const koordinaten = oap?.projekt.meta.koordinaten;
  const pv = oapDa ? projektVorlage() : null;
  const info = pv ? projektVorlageInfo() : (globalInfo?.info ?? null);
  // den Antragsordner abonnieren: ändert er sich bei offenem Dialog, zeigt „Ablage“ gleich den neuen Ordner
  usePfadWert(ANTRAGSORDNER_EINSTELLUNG);
  const ordner = zielOrdner();
  const fehlt: Fehlt[] = [
    geladen && !oapDa && { text: 'Keine Projektdatei (.oap) im Projektordner.' },
    oapDa && !koordinaten && { text: 'Keine Koordinaten – bitte die Projektadresse in den Stammdaten speichern (die Koordinaten werden dabei abgefragt).', ziel: 'stammdaten' as const },
    !pv && !e.vorlage && { text: 'Keine QGIS-Vorlage – bitte unter „Einrichtung → Katasterpläne“ wählen.', ziel: 'einstellungen' as const },
    !programm && { text: 'Pfad zu qgis_process fehlt – bitte unter „Einrichtung → Katasterpläne“ wählen.', ziel: 'einstellungen' as const },
    geladen &&
      oapDa &&
      ordner === null && {
        text: 'Kein aktiver Antrag in der Projektdatei – bitte unter „Einrichtung → Katasterpläne“ einen festen Ordner für die Ablage wählen.',
        ziel: 'einstellungen' as const,
      },
  ].filter((x): x is Fehlt => !!x);
  const ersterPlan = e.plaene[0]?.id;
  /** warum gerade nichts exportiert wird */
  const sperre = laeuft ? 'Vorgang läuft' : fehlt.length ? 'Erst Fehlendes ergänzen (oben)' : !auswahl.length ? 'Erst einen Plan wählen' : undefined;

  return (
    <Modal titel={`Katasterpläne exportieren – ${name}`} kopf onClose={laeuft ? undefined : onClose} breit className="ka-dialog" klickDaneben={!laeuft}>
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!sperre) void exportieren(auswahl);
        }}
      >
        {koordinaten && (
          <p className="muted small-text">
            Mittelpunkt (die geokodierte Projektadresse, nicht das Flurstück): E {koordinaten.ost.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · N{' '}
            {koordinaten.nord.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (EPSG:25832) · Ablage: {ordner === null ? '–' : ordner || 'Projektordner'}
          </p>
        )}
        {fehlt.map((f) => (
          <p key={f.text} className="warning small-text ka-fehlt">
            {f.text}
            {/* Leerzeichen statt Außenabstand: bricht der Knopf um, steht er bündig am Zeilenanfang */}
            {f.ziel === 'einstellungen' && onEinstellungen && (
              <>
                {' '}
                <button type="button" className="link" onClick={() => wechseln(onEinstellungen)}>
                  Einstellungen öffnen
                </button>
              </>
            )}
            {f.ziel === 'stammdaten' && onStammdaten && (
              <>
                {' '}
                <button type="button" className="link" onClick={() => wechseln(onStammdaten)}>
                  Stammdaten öffnen
                </button>
              </>
            )}
          </p>
        ))}

        <ul className="ka-wahl">
          {e.plaene.map((p) => {
            const f = planFehler(p, info);
            const a = ausgang?.plaene.find((x) => x.id === p.id);
            return (
              <li key={p.id}>
                <label>
                  {/* erster Fokus auf dem ersten Plan – nicht auf „Vorlage übernehmen“, das die Vorlage der Projektdatei ersetzt */}
                  <input type="checkbox" checked={auswahl.includes(p.id)} disabled={laeuft} autoFocus={p.id === ersterPlan} onChange={() => umschalten(p.id)} />
                  <span className={p.art === 'dxf' ? 'marke info' : 'marke'}>{p.art.toUpperCase()}</span>
                  <span className="ka-name">
                    {p.name}
                    <span className="muted small-text">
                      {p.art === 'pdf' ? p.layout || '–' : p.thema || 'sichtbare Layer'} · 1:{p.massstab.toLocaleString('de-DE')}
                      {p.breite && p.hoehe ? ` · ${p.breite} × ${p.hoehe} m` : ''}
                    </span>
                  </span>
                </label>
                {f.length > 0 && <span className="warning small-text ka-eingerueckt">{f.join(' ')}</span>}
                {a && (
                  <span className={`ka-ergebnis ${a.ok ? 'ok' : 'fehler'} small-text`}>
                    {a.ok ? (
                      <button
                        type="button"
                        className="link"
                        title="Ordner öffnen"
                        aria-label={`Ordner öffnen: ${a.datei}`}
                        onClick={() => a.datei && void oeffneOrdner(verbinde(basis, a.datei.split('/').slice(0, -1).join('/') || '.')).catch(() => undefined)}
                      >
                        <Symbol name="haken" /> {a.datei}
                      </button>
                    ) : (
                      <>
                        <Symbol name="warnung" /> {a.fehler}
                      </>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {!e.plaene.length && <p className="muted small-text">Keine Pläne eingerichtet („Katasterpläne“).</p>}
        <div className="ka-status">
          <div>
            <span className="field-label">QGIS-Vorlage des Projekts</span>
            {pv ? (
              <span>
                <strong>{pv.name}</strong> <span className="muted small-text">übernommen am {pv.datum}</span>
              </span>
            ) : (
              <span className="muted">{e.vorlage ? `Noch keine – beim Export wird ${e.vorlage.split(/[\\/]/).pop()} übernommen.` : 'Noch keine.'}</span>
            )}
          </div>
          {oapDa && e.vorlage && (
            <button
              type="button"
              className="small"
              disabled={laeuft}
              title={`Die Vorlage der Projektdatei durch die aktuelle Fassung von ${e.vorlage} ersetzen`}
              onClick={() => void projektVorlageAktualisieren().then((ok) => ok && setAktualisiert(true))}
            >
              {pv ? 'Vorlage aktualisieren' : 'Vorlage übernehmen'}
            </button>
          )}
          {aktualisiert && (
            <span className="ka-ok small-text">
              <Symbol name="haken" /> übernommen
            </span>
          )}
        </div>
        {ausgang?.meldung && <pre className="ka-meldung warning small-text">{ausgang.meldung}</pre>}

        <div className="dialog-buttons">
          {onEinstellungen && (
            <button type="button" className="ex-links" disabled={laeuft} onClick={() => wechseln(onEinstellungen)}>
              <Symbol name="zahnrad" /> Einstellungen
            </button>
          )}
          <button type="button" onClick={onClose} disabled={laeuft}>
            {ausgang ? 'Schließen' : 'Abbrechen'}
          </button>
          <button type="submit" className="primary" disabled={!!sperre} title={sperre}>
            {laeuft ? 'QGIS exportiert …' : `${anzahl(auswahl.length, 'Plan', 'Pläne')} exportieren`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
