import { useEffect, useState } from 'react';
import { dialogOffen, istEingabeZiel } from '../platform/eingabe';
import { Modal } from './Dialog';
import { Symbol } from './Symbol';

/** eine Zeile der Kürzelübersicht: Tasten in deutscher Schreibweise („Strg+Umschalt+Z“) und was sie tun */
export interface KuerzelZeile {
  tasten: string;
  text: string;
}

/**
 * Knopf „?“ in der Fußzeile der Zeichenkarte (`ZeichenFussInhalt` bzw. `fuss`): öffnet die Übersicht aller Tasten und
 * Gesten der Zeichenfläche; dasselbe tut die Taste „?“ – nicht beim Schreiben und nicht hinter Dialogen. Je Fenster nur
 * einmal einhängen. Die Zeichenfläche behandelt „?“ nicht mehr selbst.
 */
export function KuerzelKnopf({ kuerzel, titel = 'Tastenkürzel der Zeichenfläche' }: { kuerzel: KuerzelZeile[]; titel?: string }) {
  const [offen, setOffen] = useState(false);
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || istEingabeZiel(e.target) || dialogOffen()) return;
      e.preventDefault();
      setOffen(true);
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);
  return (
    <>
      <button type="button" className="icon small kuerzel-knopf" title="Alle Tastenkürzel … (?)" aria-label="Alle Tastenkürzel …" aria-haspopup="dialog" onClick={() => setOffen(true)}>
        <Symbol name="frage" />
      </button>
      {offen && (
        <Modal titel={titel} kopf onClose={() => setOffen(false)} breit>
          <table className="summary-table text kuerzel-tabelle">
            <tbody>
              {kuerzel.map((k, i) => (
                <tr key={i}>
                  <th scope="row">{k.tasten}</th>
                  <td>{k.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="dialog-buttons">
            <button type="button" className="primary" autoFocus onClick={() => setOffen(false)}>
              Schließen
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
