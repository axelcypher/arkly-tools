import type { KeyboardEvent, ReactNode } from 'react';
import { datumText } from './DruckKopf';
import { bestaetigen } from './Rueckfrage';
import { Symbol } from './Symbol';

/** Zeile eines Berichts bzw. einer Hinweisliste; `art` hebt sie hervor (Vorgabe: gewöhnlicher Text) */
export type HinweisZeile = string | { text: ReactNode; art?: 'warnung' | 'fehler' | 'muted' };

/** Liste kurzer Hinweise (`.hinweisliste`) – in Karten, Berichten und im Druck */
export function Hinweisliste({ zeilen, name }: { zeilen: HinweisZeile[]; name?: string }) {
  if (!zeilen.length) return null;
  return (
    <ul className="hinweisliste" aria-label={name}>
      {zeilen.map((z, i) =>
        typeof z === 'string' ? (
          <li key={i}>{z}</li>
        ) : (
          <li key={i} className={z.art}>
            {z.text}
          </li>
        ),
      )}
    </ul>
  );
}

/**
 * Bericht nach dem Öffnen oder Importieren, oben über der Fläche: was übernommen wurde und was zu prüfen ist. Esc (Fokus
 * im Bericht) und der Knopf rechts schließen ihn. Für kurze Bestätigungen gibt es `zeigeHinweis`.
 */
export function Bericht({
  titel,
  zusammenfassung,
  zeilen = [],
  warnung = false,
  knoepfe,
  onSchliessen,
  children,
}: {
  titel: string;
  zusammenfassung?: ReactNode;
  zeilen?: HinweisZeile[];
  /** etwas ist zu prüfen */
  warnung?: boolean;
  knoepfe?: ReactNode;
  onSchliessen?: () => void;
  children?: ReactNode;
}) {
  const taste = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !onSchliessen) return;
    e.stopPropagation();
    onSchliessen();
  };
  return (
    <div className={`meldung bericht${warnung ? ' warnung' : ''}`} role="status" onKeyDown={taste}>
      <div className="bericht-kopf">
        <span>
          <strong>
            {titel}
            {zusammenfassung ? ':' : ''}
          </strong>{' '}
          {zusammenfassung}
        </span>
        {onSchliessen && (
          <button type="button" className="icon small" aria-label="Bericht schließen" title="Bericht schließen (Esc)" onClick={onSchliessen}>
            <Symbol name="schliessen" />
          </button>
        )}
      </div>
      <Hinweisliste zeilen={zeilen} />
      {children}
      {knoepfe && <div className="button-row">{knoepfe}</div>}
    </div>
  );
}

/**
 * Hinweis nach dem Start: Ein ungespeicherter Stand wurde wiederhergestellt. *Speichern* übernimmt ihn, *Verwerfen* geht
 * nach Rückfrage auf den Stand der Datei zurück.
 */
export function ZwischenstandHinweis({
  stand,
  datei,
  onSpeichern,
  onVerwerfen,
}: {
  /** Zeitpunkt des Zwischenstands */
  stand: Date | string | number;
  /** Name der geöffneten Datei; ohne = nach dem Verwerfen ein leeres Projekt */
  datei?: string | null;
  onSpeichern: () => void;
  onVerwerfen: () => void;
}) {
  const d = new Date(stand);
  const verwerfen = async () => {
    const ziel = datei ? `der Stand der Datei „${datei}“` : 'ein leeres Projekt';
    if (await bestaetigen('Zwischenstand verwerfen?', `Die wiederhergestellten Änderungen gehen verloren; geöffnet bleibt ${ziel}.`, 'Verwerfen', true)) onVerwerfen();
  };
  return (
    <div className="meldung warnung bericht" role="status">
      <div className="bericht-kopf">
        <span>
          Ungespeicherter Stand vom {datumText(d)}, {d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr wiederhergestellt.
        </span>
        <span className="bericht-knoepfe">
          <button type="button" className="small" onClick={onSpeichern}>
            Speichern
          </button>
          <button type="button" className="small" onClick={() => void verwerfen()}>
            Verwerfen …
          </button>
        </span>
      </div>
    </div>
  );
}
