import type { FormEvent } from 'react';
import { useId, useState } from 'react';
import type { Ausnahme } from '../ausnahmen';
import { GRUND_MAX, tagText } from '../ausnahmen';
import { Modal } from '@core/ui/Dialog';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { heuteIso } from '@core/datum';

/** Tooltip bzw. Zeile zur Ausnahme: „Bewusst ausgenommen am 02.12.2026: Abstimmung …“ */
export const ausnahmeText = (a: Ausnahme) => `Bewusst ausgenommen am ${tagText(a.am)}: ${a.grund}`;

/** „Wieder aufnehmen“ mit Rückfrage – die dokumentierte Begründung geht dabei verloren */
export async function wiederAufnehmen(titel: string, aktion: () => Promise<unknown>): Promise<void> {
  if (await bestaetigen(`„${titel}“ wieder aufnehmen?`, `Die Angabe zählt danach wieder als offen. Die Begründung wird gelöscht.`, 'Wieder aufnehmen')) await aktion();
}

/**
 * Dialog „Angabe bewusst ausnehmen“: verlangt eine Begründung (wer hat wann zugestimmt) und nennt die Folgen – die
 * Angabe zählt im Antrag nicht mehr als offen, der Vordruck bleibt unverändert.
 */
export function AusnahmeDialog({ titel, antrag, onAbbrechen, onAusnehmen }: { titel: string; antrag?: string; onAbbrechen: () => void; onAusnehmen: (a: Ausnahme) => Promise<boolean> }) {
  const [grund, setGrund] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const beschreibung = useId();
  const hinweis = useId();
  const sauber = grund.trim();
  const brandschutz = /brandschutz/i.test(titel);
  const los = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!sauber || laeuft) return;
    setLaeuft(true);
    const ok = await onAusnehmen({ grund: sauber.slice(0, GRUND_MAX), am: heuteIso(), titel });
    if (!ok) setLaeuft(false);
  };
  return (
    <Modal titel="Angabe bewusst ausnehmen" kopf onClose={laeuft ? undefined : onAbbrechen} klickDaneben={false} beschreibung={beschreibung} breit className="fo-ausnahme-dialog">
      <form onSubmit={(e) => void los(e)}>
        <p id={beschreibung} className="small-text">
          „{titel}“ zählt {antrag ? `im Antrag ${antrag} ` : ''}nicht mehr als offen. Vordruck, Druck und PDF bleiben unverändert – den Verzicht der Behörde (§ 1 Abs. 2 Satz 3 BauPrüfVO NRW) im
          Anschreiben festhalten.
        </p>
        {brandschutz && (
          <p className="warning small-text">Auf das Brandschutzkonzept bei großen Sonderbauten (§ 50 Abs. 2 BauO NRW 2018) darf die Behörde nicht verzichten (§ 1 Abs. 2 Satz 4 BauPrüfVO NRW).</p>
        )}
        <label className="field">
          <span className="field-label">
            Begründung
            <span className="pflicht" title="Pflichtangabe" aria-hidden>
              {' '}
              *
            </span>
          </span>
          <textarea
            rows={3}
            maxLength={GRUND_MAX}
            value={grund}
            required
            aria-required="true"
            aria-describedby={hinweis}
            placeholder="z. B. Verzicht der Bauaufsicht Musterstadt per E-Mail vom 02.12.2026 (Az. …)"
            onChange={(e) => setGrund(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void los(e);
              // Esc verwirft zuerst die getippte Begründung – erst ein Esc im leeren Feld schließt den Dialog
              if (e.key === 'Escape' && grund) {
                e.preventDefault();
                e.stopPropagation();
                setGrund('');
              }
            }}
          />
          <span id={hinweis} className="field-hint">
            Wird mit Datum in der Projektdatei gespeichert, gilt für alle im Büro und lässt sich jederzeit zurücknehmen.
          </span>
        </label>
        <div className="dialog-buttons">
          <button type="button" disabled={laeuft} onClick={onAbbrechen}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!sauber || laeuft} aria-keyshortcuts="Control+Enter" title={sauber ? 'Ausnehmen (Strg+Enter)' : 'Bitte zuerst eine Begründung eintragen'}>
            Ausnehmen
          </button>
        </div>
      </form>
    </Modal>
  );
}
