import { anzahl } from '@core/format';
import { useId, useMemo, useRef, useState } from 'react';
import { Modal } from '@core/ui/Dialog';
import type { LvElement } from '../../lv/modell';
import { lvPruefen } from '../../lv/pruefen';
import { ersetzen, suchen, type SuchOptionen } from '../../lv/suchen';
import { useAva } from '../../store';

/** Zeilen der LV-Tabelle (für die volle OZ nach der Maske) */
type Zeilen = { el: LvElement; oz: string }[];

const ozText = (zeilen: Zeilen, id: string) => {
  const z = zeilen.find((x) => x.el.id === id);
  return !z ? '' : z.el.art === 'hinweis' ? (z.el.vorbemerkung ? 'VB' : 'H') : z.oz;
};

/**
 * Suchen und Ersetzen im ganzen LV (Strg+H): Kurztexte und Langtexte, mit Groß-/Kleinschreibung und ganzen Wörtern.
 * Ersetzt wird je Formatlauf, die Formatierung bleibt; „Alle ersetzen“ ist ein Schritt im Verlauf (Strg+Z).
 */
export function SuchenErsetzen({ zeilen, onZeigen, onClose }: { zeilen: Zeilen; onZeigen: (id: string) => void; onClose: () => void }) {
  const lv = useAva((s) => s.lv!.lv);
  const [o, setO] = useState<SuchOptionen>({ text: '', grossKlein: false, ganzesWort: false, kurztext: true, langtext: true });
  const [ersatz, setErsatz] = useState('');
  /** Ergebnis der letzten Ersetzung (eigene Meldung unter der Statuszeile) */
  const [meldung, setMeldung] = useState<{ text: string; ok: boolean } | null>(null);
  const ersatzFeld = useRef<HTMLInputElement>(null);
  const treffer = useMemo(() => suchen(lv, o), [lv, o]);
  const fundstellen = treffer.reduce((n, t) => n + t.imKurztext + t.imLangtext, 0);
  const ueberFormat = treffer.reduce((n, t) => n + t.ueberFormat, 0);
  const ersetzbar = fundstellen - ueberFormat;
  const p = (patch: Partial<SuchOptionen>) => {
    setO((x) => ({ ...x, ...patch }));
    setMeldung(null);
  };
  const ausfuehren = (ids?: string[]) => {
    let ersetzt = 0;
    useAva.getState().lvAendern((l) => {
      const r = ersetzen(l, o, ersatz, ids);
      ersetzt = r.anzahl;
      return r.lv;
    }, 'Text ersetzt');
    setMeldung(ersetzt ? { text: `${anzahl(ersetzt, 'Fundstelle', 'Fundstellen')} ersetzt – rückgängig mit Strg+Z.`, ok: true } : { text: 'Nichts ersetzt.', ok: false });
  };
  const statusId = useId();
  const status = !o.text
    ? 'Suchtext eingeben.'
    : !treffer.length
      ? 'Keine Fundstellen.'
      : `${anzahl(fundstellen, 'Fundstelle', 'Fundstellen')} in ${anzahl(treffer.length, 'Element', 'Elementen')}.${
          ueberFormat ? ` ${anzahl(ueberFormat, 'reicht', 'reichen')} über eine Formatgrenze (z. B. halb fett) und ${ueberFormat === 1 ? 'wird' : 'werden'} nicht ersetzt.` : ''
        }`;
  return (
    <Modal kopf titel="Suchen und Ersetzen" onClose={onClose} tabelle beschreibung={statusId} className="ava-suchen-dialog">
      {/* Enter löst „Alle ersetzen“ aus (Hauptknopf) – im Suchfeld springt Enter erst ins Feld „Ersetzen durch“ */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ersetzbar) ausfuehren();
        }}
      >
        <div className="feldraster">
          <label className="field">
            <span className="field-label">Suchen</span>
            <input
              autoFocus
              type="search"
              value={o.text}
              onChange={(e) => p({ text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  ersatzFeld.current?.focus();
                }
              }}
            />
          </label>
          <label className="field">
            <span className="field-label">Ersetzen durch</span>
            <input
              ref={ersatzFeld}
              value={ersatz}
              onChange={(e) => {
                setErsatz(e.target.value);
                setMeldung(null);
              }}
            />
          </label>
        </div>
        <div className="ava-suchen-optionen" role="group" aria-label="Suchoptionen">
          <label className="toggle">
            <input type="checkbox" checked={o.grossKlein} onChange={(e) => p({ grossKlein: e.target.checked })} /> Groß-/Kleinschreibung beachten
          </label>
          <label className="toggle">
            <input type="checkbox" checked={o.ganzesWort} onChange={(e) => p({ ganzesWort: e.target.checked })} /> Nur ganze Wörter
          </label>
          <label className="toggle">
            <input type="checkbox" checked={o.kurztext} onChange={(e) => p({ kurztext: e.target.checked })} /> In Kurztexten
          </label>
          <label className="toggle">
            <input type="checkbox" checked={o.langtext} onChange={(e) => p({ langtext: e.target.checked })} /> In Langtexten
          </label>
        </div>
        <p id={statusId} className="muted small-text" role="status">
          {status}
        </p>
        {meldung && (
          <div className={`meldung${meldung.ok ? ' ok' : ''}`} role="status">
            {meldung.text}
          </div>
        )}
        {treffer.length > 0 && (
          <div className="ava-suchen-liste">
            <table className="summary-table text">
              <thead>
                <tr>
                  <th className="ava-oz">OZ</th>
                  <th>Kurztext</th>
                  <th>Fundstelle</th>
                  <th className="num">Anzahl</th>
                  <th>
                    <span className="unsichtbar">Aktionen</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {treffer.map((t) => {
                  const n = t.imKurztext + t.imLangtext;
                  return (
                    <tr key={t.id}>
                      <td className="ava-oz">{ozText(zeilen, t.id)}</td>
                      <td>{t.kurztext}</td>
                      <td className="muted">{t.auszug}</td>
                      <td className="num" title={t.ueberFormat ? `${t.ueberFormat} über eine Formatgrenze – nur von Hand` : undefined}>
                        {n}
                        {t.ueberFormat ? ` (${t.ueberFormat} von Hand)` : ''}
                      </td>
                      <td className="ava-suchen-knoepfe">
                        <button
                          type="button"
                          className="small"
                          onClick={() => {
                            onZeigen(t.id);
                            onClose();
                          }}
                          title="In der Tabelle wählen und den Dialog schließen"
                        >
                          Zeigen
                        </button>
                        <button type="button" className="small" disabled={n === t.ueberFormat} onClick={() => ausfuehren([t.id])} title={`In ${ozText(zeilen, t.id) || 'diesem Element'} ersetzen`}>
                          Ersetzen
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            Schließen
          </button>
          <button type="submit" className="primary" disabled={!ersetzbar} title={ersetzbar ? undefined : 'Erst einen Suchtext mit Fundstellen eingeben'}>
            Alle ersetzen{ersetzbar ? ` (${ersetzbar})` : ''}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** „LV prüfen“: fehlende Angaben vor dem Versand – je Element, was fehlt; „Zeigen“ wählt es in der Tabelle */
export function LvPruefenDialog({ zeilen, onZeigen, onClose }: { zeilen: Zeilen; onZeigen: (id: string) => void; onClose: () => void }) {
  const lv = useAva((s) => s.lv!.lv);
  // wichtige Befunde (ohne Kurztext, Menge, Einheit) zuerst, sonst in LV-Reihenfolge
  const befunde = useMemo(() => {
    const alle = lvPruefen(lv);
    return [...alle.filter((b) => b.wichtig), ...alle.filter((b) => !b.wichtig)];
  }, [lv]);
  const wichtig = befunde.filter((b) => b.wichtig).length;
  const statusId = useId();
  return (
    <Modal kopf titel="LV prüfen" onClose={onClose} tabelle beschreibung={statusId} className="ava-pruefen-dialog">
      <p id={statusId} role="status" className={`meldung ${!befunde.length ? 'ok' : 'warnung'}`}>
        {!befunde.length
          ? 'Alle Positionen haben Kurztext, Menge, Einheit, Langtext, Kostengruppe und Preis im Kostenansatz; kein Abschnitt ist leer.'
          : `${anzahl(befunde.length, 'Element', 'Elemente')} mit fehlenden Angaben${wichtig ? `, davon ${wichtig} ohne Kurztext, Menge oder Einheit – ohne die können Bieter nicht sinnvoll anbieten` : ''}.`}
      </p>
      {befunde.length > 0 && (
        <div className="ava-suchen-liste">
          <table className="summary-table text">
            <thead>
              <tr>
                <th className="ava-oz">OZ</th>
                <th>Kurztext</th>
                <th>Fehlt</th>
                <th>
                  <span className="unsichtbar">Aktionen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {befunde.map((b) => (
                <tr key={b.id}>
                  <td className="ava-oz">{ozText(zeilen, b.id)}</td>
                  <td>{b.kurztext}</td>
                  <td>
                    {b.wichtig && <span className="marke warnung">wichtig</span>} {b.maengel.join(', ')}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="small"
                      onClick={() => {
                        onZeigen(b.id);
                        onClose();
                      }}
                      title="In der Tabelle wählen und den Dialog schließen"
                    >
                      Zeigen
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="dialog-buttons">
        <button type="button" className="primary" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Modal>
  );
}
