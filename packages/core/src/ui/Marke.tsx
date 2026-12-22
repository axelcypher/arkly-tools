import type { ReactNode } from 'react';

export type MarkenArt = 'ok' | 'warnung' | 'fehler' | 'info';

/** Marke, die etwas öffnet (Regel, Vorschrift, Dialog): sieht aus wie eine Marke, ist aber ein Knopf */
export function MarkenKnopf({
  art,
  pille = false,
  onClick,
  title,
  dialog = false,
  children,
}: {
  art?: MarkenArt;
  pille?: boolean;
  onClick: () => void;
  title?: string;
  /** öffnet einen Dialog */ dialog?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className={['marke', art, pille && 'pille'].filter(Boolean).join(' ')} onClick={onClick} title={title} aria-haspopup={dialog ? 'dialog' : undefined}>
      {children}
    </button>
  );
}

/** Umschalt-Chip (Filter, Mehrfachauswahl): `an` steht in `aria-pressed`; `zahl` = Treffer rechts im Chip */
export function Chip({
  an,
  onChange,
  zahl,
  title,
  deaktiviert = false,
  children,
}: {
  an: boolean;
  onChange: (an: boolean) => void;
  zahl?: number;
  title?: string;
  deaktiviert?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className="chip" aria-pressed={an} disabled={deaktiviert} title={title} onClick={() => onChange(!an)}>
      {children}
      {zahl !== undefined && <span className="chip-zahl">{zahl}</span>}
    </button>
  );
}
