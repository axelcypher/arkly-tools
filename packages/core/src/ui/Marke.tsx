import type { MouseEvent, ReactNode, Ref } from 'react';

export type MarkenArt = 'ok' | 'warnung' | 'fehler' | 'info';

/** Marke, die etwas öffnet (Regel, Vorschrift, Dialog): sieht aus wie eine Marke, ist aber ein Knopf */
export function MarkenKnopf({
  art,
  pille = false,
  onClick,
  title,
  dialog = false,
  menueOffen,
  deaktiviert = false,
  name,
  knopf,
  children,
}: {
  art?: MarkenArt;
  pille?: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  /** öffnet einen Dialog */ dialog?: boolean;
  /** öffnet ein Menü: ob es gerade offen ist */ menueOffen?: boolean;
  /** gesperrt – den Grund nennt `title` */ deaktiviert?: boolean;
  /** Name für Vorleseprogramme, wenn der sichtbare Text allein nicht reicht (beginnt mit ihm) */ name?: string;
  knopf?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      ref={knopf}
      className={['marke', art, pille && 'pille'].filter(Boolean).join(' ')}
      onClick={onClick}
      disabled={deaktiviert}
      title={title}
      aria-label={name}
      aria-haspopup={dialog ? 'dialog' : menueOffen !== undefined ? 'menu' : undefined}
      aria-expanded={menueOffen}
    >
      {children}
    </button>
  );
}

/**
 * Umschalt-Chip (Filter, Mehrfachauswahl): `an` steht in `aria-pressed`; `'mixed'` = gilt nur für einen Teil der Auswahl,
 * ein Klick schaltet ihn dann ganz ein. `zahl` = Treffer rechts im Chip
 */
export function Chip({
  an,
  onChange,
  zahl,
  title,
  name,
  deaktiviert = false,
  children,
}: {
  an: boolean | 'mixed';
  onChange: (an: boolean) => void;
  zahl?: number;
  /** Name für Vorleseprogramme, wenn der sichtbare Text allein nicht reicht */ name?: string;
  title?: string;
  deaktiviert?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className="chip" aria-pressed={an} disabled={deaktiviert} title={title} aria-label={name} onClick={() => onChange(an !== true)}>
      {children}
      {zahl !== undefined && <span className="chip-zahl">{zahl}</span>}
    </button>
  );
}
