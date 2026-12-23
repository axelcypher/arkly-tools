import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { druckenAls } from '../platform/projektDatei';
import { useEscSchliessen } from './Dialog';
import { Symbol } from './Symbol';

/**
 * Druckansicht auf dem Bildschirm (auch als PDF über den Druckdialog). Liegt direkt unter `.app`, damit die gemeinsame
 * Druckregel nur sie druckt. Esc, Klick daneben und *Schließen* beenden sie; Strg+P druckt. Den Kopf liefert die App
 * mit `DruckKopf`, Unterschriften mit `Unterschriften`.
 */
export function Druckansicht({
  titel,
  onClose,
  dateiname,
  onDrucken,
  hoch = false,
  optionen,
  aktionen,
  gesperrt,
  className,
  children,
}: {
  /** Name der Ansicht für Screenreader, z. B. „Kostenaufstellung“ */
  titel: string;
  onClose: () => void;
  /** Vorschlag für den Dateinamen der PDF (siehe `druckenAls`) */
  dateiname?: Parameters<typeof druckenAls>[0];
  /** eigener Druck statt `druckenAls` (z. B. mehrere Dokumente) */
  onDrucken?: () => void;
  /** A4 hochkant (Protokolle, Verzeichnisse); sonst quer */
  hoch?: boolean;
  /** Umschalter links in der Bedienzeile (was gedruckt wird) */
  optionen?: ReactNode;
  /** weitere Knöpfe vor „Schließen“ */
  aktionen?: ReactNode;
  /** Grund, warum gerade nicht gedruckt werden kann */
  gesperrt?: string | null | false;
  /** Klasse am Blatt (`.report`) */
  className?: string;
  children: ReactNode;
}) {
  useEscSchliessen(onClose);
  const [ziel] = useState(() => document.querySelector('.app') ?? document.body);
  const drucken = () => {
    if (gesperrt) return;
    if (onDrucken) onDrucken();
    else if (dateiname) druckenAls(dateiname);
    else window.print();
  };
  const ref = useRef(drucken);
  ref.current = drucken;
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'p') return;
      e.preventDefault();
      // liegt ein Dialog darüber, gehört ihm die Tastatur
      if (!e.repeat && !document.querySelector('.modal-backdrop')) ref.current();
    };
    // Erfassungsphase: vor den Kürzeln der App (useDateiKuerzel), die hinter der Druckansicht ruhen, Strg+P aber abfangen
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, []);
  return createPortal(
    <div className={`report-backdrop${hoch ? ' druck-hoch' : ''}`} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`report druckansicht${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={titel}>
        <div className="report-actions no-print">
          {optionen && <div className="druck-optionen">{optionen}</div>}
          <div className="druck-knoepfe">
            {aktionen}
            <button type="button" onClick={onClose}>
              Schließen
            </button>
            <button type="button" className="primary" onClick={drucken} disabled={!!gesperrt} title={gesperrt || 'Drucken oder als PDF speichern (Strg+P)'}>
              <Symbol name="drucken" /> Drucken / PDF …
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>,
    ziel,
  );
}

/** Unterschriftszeilen am Ende eines Ausdrucks: Linie, darunter wer unterschreibt */
export function Unterschriften({ felder = ['Ort, Datum', 'Unterschrift'] }: { felder?: ReactNode[] }) {
  return (
    <div className="unterschriften">
      {felder.map((f, i) => (
        <div key={i}>
          <span aria-hidden="true" />
          {f}
        </div>
      ))}
    </div>
  );
}
