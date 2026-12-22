import type { ReactNode, Ref } from 'react';
import { useEffect, useRef, useState } from 'react';
import { zeichenKuerzelErlaubt } from '../platform/eingabe';
import { Symbol } from './Symbol';

/** Eintrag der Legende: Farbfeld und Text */
export interface LegendeEintrag {
  farbe: string;
  text: ReactNode;
  title?: string;
  /** Rahmenfarbe des Farbfelds (Plan: Umriss statt Fläche) */
  rand?: string;
}

/**
 * Legende (Farbfeld und Text) unter einem Plan, im Ausdruck oder – mit `titel` als eigene Tafel – auf einer Zeichenfläche.
 * `einklappbar`: der Kopf mit `kurz` (z. B. der Summe) bleibt stehen.
 */
export function Legende({
  eintraege = [],
  titel,
  einklappbar = false,
  kurz,
  children,
}: {
  eintraege?: LegendeEintrag[];
  titel?: string;
  einklappbar?: boolean;
  kurz?: ReactNode;
  children?: ReactNode;
}) {
  const [zu, setZu] = useState(false);
  const liste = eintraege.length > 0 && (
    <ul className="legende">
      {eintraege.map((e, i) => (
        <li key={i} title={e.title}>
          <i style={{ background: e.farbe, borderColor: e.rand }} aria-hidden="true" />
          {e.text}
        </li>
      ))}
    </ul>
  );
  if (!titel) return liste || null;
  const knopfText = zu ? 'Legende aufklappen' : 'Legende einklappen';
  return (
    <section className="legende-tafel" aria-label={titel}>
      <div className="legende-kopf">
        <strong>{titel}</strong>
        {einklappbar && (
          <button type="button" className="icon" onClick={() => setZu(!zu)} aria-expanded={!zu} title={knopfText} aria-label={knopfText}>
            <Symbol name={zu ? 'pfeilRechts' : 'pfeilUnten'} />
          </button>
        )}
      </div>
      {zu ? (
        kurz
      ) : (
        <>
          {children}
          {liste}
        </>
      )}
    </section>
  );
}

/** Knopf „Einpassen“ (Taste F) – in allen Zeichenflächen, Plänen und 3D-Ansichten gleich benannt */
export function EinpassenKnopf({ onClick, className = 'small' }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" className={className} onClick={onClick} title="Alles in die Ansicht einpassen (F)" aria-keyshortcuts="F">
      <Symbol name="einpassen" /> Einpassen
    </button>
  );
}

/**
 * Hülle einer 3D-Ansicht: Zeichenfläche (three.js hängt die App über `flaeche` ein), Bedienleiste oben (`steuerung`,
 * dazu immer „Einpassen“), Legende unten links, Leerzustand bzw. Fehler darüber. F und Pos1 passen ein, solange kein
 * Feld und kein Dialog die Tastatur hat.
 */
export function Ansicht3D({
  flaeche,
  name,
  onEinpassen,
  steuerung,
  legende,
  leer,
  fehler,
  className,
  children,
}: {
  /** Element, in das three.js zeichnet */
  flaeche: Ref<HTMLDivElement>;
  /** Beschreibung für Screenreader, z. B. „3D-Ansicht der Rauminhalte“ */
  name: string;
  onEinpassen: () => void;
  /** Umschalter und Regler (`.toggle`), stehen vor „Einpassen“ */
  steuerung?: ReactNode;
  legende?: ReactNode;
  /** nichts zu zeigen: `<Leerzustand aufFlaeche …>`; Bedienleiste und Legende entfallen */
  leer?: ReactNode;
  /** 3D lässt sich nicht darstellen (kein WebGL) */
  fehler?: string | null;
  className?: string;
  children?: ReactNode;
}) {
  const huelle = useRef<HTMLDivElement>(null);
  const einpassen = useRef(onEinpassen);
  einpassen.current = onEinpassen;
  const ruht = !!leer || !!fehler;
  useEffect(() => {
    if (ruht) return;
    const taste = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.key.toLowerCase() !== 'f' && e.key !== 'Home')) return;
      if (!zeichenKuerzelErlaubt(e, huelle.current)) return;
      // Pos1 gehört in Listen und Bäumen der Zeilenwahl
      if (e.key === 'Home' && e.target !== document.body && !huelle.current?.contains(e.target as Node)) return;
      e.preventDefault();
      einpassen.current();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [ruht]);
  return (
    <div ref={huelle} className={`ansicht3d${className ? ` ${className}` : ''}`}>
      <div ref={flaeche} className="ansicht3d-flaeche" role="img" aria-label={`${name} (Maus: drehen, Mausrad: zoomen, F: einpassen)`} />
      {!ruht && (
        <div className="canvas-controls">
          {steuerung}
          <EinpassenKnopf onClick={onEinpassen} />
        </div>
      )}
      {!ruht && legende && <div className="ansicht3d-legende">{legende}</div>}
      {fehler ? (
        <div className="canvas-message" role="alert">
          {fehler}
        </div>
      ) : (
        leer
      )}
      {children}
    </div>
  );
}
