import type { ReactNode } from 'react';
import type { SymbolName } from './Symbol';
import { Symbol } from './Symbol';

/**
 * Leerzustand einer Fläche, Karte oder Liste: was fehlt (Titel), warum bzw. wie weiter (Text) und die Knöpfe dazu.
 * `aufFlaeche` legt ihn mittig über eine Zeichenfläche oder 3D-Ansicht (Klicks daneben gehen durch).
 */
export function Leerzustand({
  titel,
  children,
  knoepfe,
  symbol,
  aufFlaeche = false,
  klein = false,
  className,
}: {
  titel?: ReactNode;
  /** Erklärung, ein bis zwei Sätze */
  children?: ReactNode;
  /** Knöpfe; der nächste Schritt als `.primary` zuerst */
  knoepfe?: ReactNode;
  symbol?: SymbolName;
  aufFlaeche?: boolean;
  /** in Listen und Seitenleisten: linksbündig, ohne großen Abstand */
  klein?: boolean;
  className?: string;
}) {
  return (
    <div className={['leerzustand', aufFlaeche && 'auf-flaeche', klein && 'klein', className].filter(Boolean).join(' ')}>
      {symbol && (
        <span className="leerzustand-symbol" aria-hidden="true">
          <Symbol name={symbol} />
        </span>
      )}
      {titel && <p className="leerzustand-titel">{titel}</p>}
      {children && <div className="leerzustand-text">{children}</div>}
      {knoepfe && <div className="button-row">{knoepfe}</div>}
    </div>
  );
}
