import { Symbol } from './Symbol';

/**
 * Symbolknopf zum Entfernen in Tabellen- und Listenzeilen, in allen Apps gleich (24px, Symbol `schliessen`). `was` nennt
 * den Gegenstand so, dass man ihn heraushört („Zahlung 2“, „Mangel 14“) – daraus wird „Zahlung 2 entfernen“.
 * Mit `gesperrt` (Grund als Handlung, „Erst …“) bleibt er per Tastatur erreichbar und nennt den Grund.
 */
export function EntfernenKnopf({ was, aktion, gesperrt }: { was: string; aktion: () => void; gesperrt?: string }) {
  const name = `${was} entfernen`;
  return (
    <button
      type="button"
      className="icon small entfernen-knopf"
      aria-label={name}
      title={gesperrt ? `${name} – ${gesperrt}` : name}
      aria-disabled={gesperrt ? true : undefined}
      onClick={(e) => {
        // die Zeile selbst ist oft klickbar (öffnen, wählen)
        e.stopPropagation();
        if (!gesperrt) aktion();
      }}
    >
      <Symbol name="schliessen" />
    </button>
  );
}
