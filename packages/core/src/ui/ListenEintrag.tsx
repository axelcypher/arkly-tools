import type { MouseEvent, ReactNode } from 'react';
import type { SymbolName } from './Symbol';
import { Symbol } from './Symbol';

/**
 * Wählbare Zeile einer Liste (`<ul className="list">`): ein echter Knopf über die ganze Breite (`.list-btn`) – mit Enter
 * und Leertaste bedienbar, die Auswahl steht in `aria-current`. Aktionen (Löschen, „⋯“) stehen als eigene Knöpfe daneben.
 */
export function ListenEintrag({
  aktiv = false,
  onWahl,
  onDoppelklick,
  onMenue,
  symbol,
  zusatz,
  rechts,
  aktionen,
  title,
  deaktiviert = false,
  children,
}: {
  /** ausgewählt bzw. angezeigt */
  aktiv?: boolean;
  onWahl: () => void;
  onDoppelklick?: () => void;
  onMenue?: (e: MouseEvent) => void;
  symbol?: SymbolName;
  /** zweite Zeile, klein und gedämpft */
  zusatz?: ReactNode;
  /** rechts im Knopf: Zahl, Marke */
  rechts?: ReactNode;
  /** Knöpfe neben der Zeile */
  aktionen?: ReactNode;
  title?: string;
  deaktiviert?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={aktiv ? 'active' : undefined} onContextMenu={onMenue}>
      <button type="button" className="list-btn" aria-current={aktiv || undefined} disabled={deaktiviert} title={title} onClick={onWahl} onDoubleClick={onDoppelklick}>
        {symbol && <Symbol name={symbol} />}
        <span className="list-btn-text">
          <span className="kuerzen">{children}</span>
          {zusatz && <span className="kuerzen muted small-text">{zusatz}</span>}
        </span>
        {rechts}
      </button>
      {aktionen}
    </li>
  );
}
