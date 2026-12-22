import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ListenEintrag } from '@core/ui/ListenEintrag';
import { Symbol } from '@core/ui/Symbol';

export interface BenannteZeile {
  id: string;
  name: string;
  aktiv: boolean;
  onWahl: () => void;
  onName: (name: string) => void;
  /** fehlt, wenn sich die Zeile nicht entfernen lässt (letzte Ebene) */
  onEntfernen?: () => void;
  /** vor dem Namen (Statuspunkt) */
  vorne?: ReactNode;
  zusatz?: ReactNode;
  rechts?: ReactNode;
}

/**
 * Liste mit umbenennbaren Zeilen (Ebenen, Messungen). Maus: Klick wählt, Doppelklick benennt um. Tastatur auf der Zeile:
 * Enter wählt, F2 benennt um, Entf entfernt; Enter übernimmt den Namen, Esc verwirft ihn.
 */
export function BenannteListe({ art, zeilen }: { /** „Ebene“, „Messung“ */ art: string; zeilen: BenannteZeile[] }) {
  const [umbenennen, setUmbenennen] = useState<string | null>(null);
  const liste = useRef<HTMLUListElement>(null);
  /** Zeile, die nach Enter bzw. Esc den Fokus zurückbekommt */
  const zurueck = useRef<string | null>(null);
  const knopf = (id: string | null) => liste.current?.children[zeilen.findIndex((z) => z.id === id)]?.querySelector<HTMLButtonElement>('.list-btn');
  useEffect(() => {
    if (umbenennen || !zurueck.current) return;
    knopf(zurueck.current)?.focus();
    zurueck.current = null;
  });
  const taste = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const z = zeilen.find((x) => knopf(x.id) === e.target);
    if (!z || (e.key !== 'F2' && e.key !== 'Delete')) return;
    e.preventDefault();
    if (e.key === 'F2') setUmbenennen(z.id);
    else z.onEntfernen?.();
  };
  if (!zeilen.length) return null;
  return (
    <ul className="list" ref={liste} onKeyDown={taste}>
      {zeilen.map((z) =>
        z.id === umbenennen ? (
          <li key={z.id} className={z.aktiv ? 'active' : undefined}>
            {z.vorne}
            <span className="grow-text">
              <input
                autoFocus
                aria-label={`Name der ${art}`}
                defaultValue={z.name}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  setUmbenennen(null);
                  const name = e.target.value.trim();
                  if (name && name !== z.name) z.onName(name);
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== 'Escape') return;
                  if (e.key === 'Escape') e.currentTarget.value = z.name;
                  zurueck.current = z.id;
                  e.currentTarget.blur();
                }}
              />
            </span>
            {z.rechts}
          </li>
        ) : (
          <ListenEintrag
            key={z.id}
            aktiv={z.aktiv}
            onWahl={z.onWahl}
            onDoppelklick={() => setUmbenennen(z.id)}
            title={`${z.name} – Doppelklick oder F2 zum Umbenennen`}
            zusatz={z.zusatz}
            rechts={z.rechts}
            aktionen={
              <>
                <button className="icon small ef-entfernen" title={`${art} „${z.name}“ umbenennen (F2)`} aria-label={`${art} ${z.name} umbenennen`} onClick={() => setUmbenennen(z.id)}>
                  <Symbol name="stift" />
                </button>
                {z.onEntfernen && (
                  <button className="icon small danger ef-entfernen" title={`${art} „${z.name}“ entfernen (Entf)`} aria-label={`${art} ${z.name} entfernen`} onClick={z.onEntfernen}>
                    <Symbol name="muell" />
                  </button>
                )}
              </>
            }
          >
            {z.vorne} {z.name}
          </ListenEintrag>
        ),
      )}
    </ul>
  );
}
