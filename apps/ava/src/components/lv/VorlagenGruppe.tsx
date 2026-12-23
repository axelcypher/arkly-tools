import { useEffect, useId, useRef, useState } from 'react';
import { Modal } from '@core/ui/Dialog';
import type { Vorlagetext } from '../../lv/textbibliothek';
import { VORLAGEN_ART_NAME, vorlagenArt } from '../../lv/textbibliothek';

const NEU = '\u0000neu';

/**
 * Gruppe der Vorlagetexte wählen: vorhandene Gruppen als Auswahl, „Neue Gruppe …“ öffnet ein Namensfeld daneben.
 *  - ohne `beimVerlassen` (Dialoge): jede Änderung geht sofort an `onChange` (beim neuen Namen je Taste)
 *  - mit `beimVerlassen` (Editor): eine vorhandene Gruppe gilt sofort, ein neuer Name beim Verlassen bzw. mit Enter;
 *    Esc verwirft ihn
 */
export function GruppenWahl({
  gruppen,
  wert,
  onChange,
  beimVerlassen = false,
  autoFocus,
  startNeu = false,
}: {
  gruppen: readonly string[];
  wert: string;
  onChange: (gruppe: string) => void;
  beimVerlassen?: boolean;
  autoFocus?: boolean;
  /** mit dem Namensfeld beginnen (keine passende Gruppe vorhanden) */
  startNeu?: boolean;
}) {
  const [neu, setNeu] = useState(startNeu || (!!wert && !gruppen.includes(wert)) || !gruppen.length);
  const [text, setText] = useState(neu ? wert : '');
  /** im Editor übernommener neuer Name – bis der gespeicherte Wert nachzieht, zeigt die Auswahl ihn schon */
  const [ausstehend, setAusstehend] = useState<string | null>(null);
  const feld = useRef<HTMLInputElement>(null);
  const id = useId();
  // gespeicherter Wert bzw. Gruppen ändern sich (Schreiben fertig, andere Vorlage im Editor): wieder die Gruppe zeigen
  useEffect(() => {
    if (!beimVerlassen) return;
    setAusstehend(null);
    setNeu(!gruppen.includes(wert) && !!wert);
    setText('');
  }, [wert, gruppen, beimVerlassen]);

  const uebernehmen = () => {
    const name = text.trim();
    setText('');
    setNeu(false);
    // leer: wieder die bisherige Gruppe
    if (!name || name === wert) return;
    setAusstehend(name);
    onChange(name);
  };
  const verwerfen = () => {
    setText('');
    setNeu(false);
  };
  const gezeigt = ausstehend ?? wert;

  return (
    <span className="ava-gruppen-wahl">
      <select
        value={neu ? NEU : gezeigt}
        autoFocus={autoFocus && !neu}
        aria-label="Gruppe"
        aria-controls={neu ? id : undefined}
        onChange={(e) => {
          if (e.target.value === NEU) {
            setNeu(true);
            setText('');
            if (!beimVerlassen) onChange('');
            requestAnimationFrame(() => feld.current?.focus());
          } else {
            setNeu(false);
            onChange(e.target.value);
          }
        }}
      >
        {!neu && !gezeigt && <option value="">– Gruppe wählen –</option>}
        {gezeigt && !gruppen.includes(gezeigt) && <option value={gezeigt}>{gezeigt}</option>}
        {gruppen.map((g) => (
          <option key={g} value={g}>
            {g}
          </option>
        ))}
        <option value={NEU}>Neue Gruppe …</option>
      </select>
      {neu && (
        <input
          id={id}
          ref={feld}
          autoFocus={autoFocus}
          value={text}
          placeholder="Name der neuen Gruppe"
          aria-label="Name der neuen Gruppe"
          onChange={(e) => {
            setText(e.target.value);
            if (!beimVerlassen) onChange(e.target.value.trim());
          }}
          onBlur={beimVerlassen ? uebernehmen : undefined}
          onKeyDown={(e) => {
            if (!beimVerlassen) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              uebernehmen();
            } else if (e.key === 'Escape') {
              // Esc verwirft nur den neuen Namen, der Dialog bleibt offen
              e.preventDefault();
              e.stopPropagation();
              verwerfen();
            }
          }}
        />
      )}
    </span>
  );
}

/**
 * Dialog „Gruppe wählen“ für „Als Vorlage speichern“, „Aus diesem LV übernehmen“ und „Verschieben nach“.
 * `gleiche`: schon vorhandene Vorlage gleicher Art und gleichen Kurztexts – dann lässt sie sich ersetzen.
 */
export function GruppeDialog({
  titel,
  text,
  knopf,
  gruppen,
  vorwahl,
  gleiche,
  onOk,
  onClose,
}: {
  titel: string;
  text: React.ReactNode;
  knopf: string;
  gruppen: readonly string[];
  vorwahl: { gruppe: string; neu: boolean };
  gleiche?: Vorlagetext;
  onOk: (gruppe: string, ersetzen: boolean) => void;
  onClose: () => void;
}) {
  const [gruppe, setGruppe] = useState(vorwahl.gruppe);
  const [ersetzen, setErsetzen] = useState(false);
  const textId = useId();
  const name = (ersetzen && gleiche ? gleiche.gruppe : gruppe).trim();
  const ok = () => name && onOk(name, ersetzen);
  return (
    <Modal kopf titel={titel} onClose={onClose} beschreibung={textId} className="ava-gruppe-dialog">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ok();
        }}
      >
        <p id={textId}>{text}</p>
        {gleiche && (
          <fieldset className="ava-gleiche">
            <legend>
              Es gibt schon {vorlagenArt(gleiche) === 'hinweis' ? 'einen' : 'eine'} {VORLAGEN_ART_NAME[vorlagenArt(gleiche)]} „{gleiche.kurztext}“ in der Gruppe „{gleiche.gruppe}“.
            </legend>
            <label className="toggle">
              <input type="radio" name="ava-gleiche" checked={!ersetzen} onChange={() => setErsetzen(false)} /> Als neue Vorlage speichern
            </label>
            <label className="toggle">
              <input type="radio" name="ava-gleiche" checked={ersetzen} onChange={() => setErsetzen(true)} /> Vorhandene Vorlage ersetzen (Texte und Angaben)
            </label>
          </fieldset>
        )}
        {!(gleiche && ersetzen) && (
          <div className="field">
            <span className="field-label">Gruppe</span>
            <GruppenWahl gruppen={gruppen} wert={gruppe} onChange={setGruppe} startNeu={vorwahl.neu} autoFocus />
          </div>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!name} title={name ? undefined : 'Erst eine Gruppe wählen oder benennen'}>
            {gleiche && ersetzen ? 'Ersetzen' : knopf}
          </button>
        </div>
      </form>
    </Modal>
  );
}
