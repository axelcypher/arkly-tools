import { Symbol } from './Symbol';

/**
 * Symbolknopf zum Entfernen in Tabellen- und Listenzeilen, in allen Apps gleich (24px, Symbol `schliessen`). `was` nennt
 * den Gegenstand so, dass man ihn heraushört („Zahlung 2“, „Mangel 14“) – daraus wird „Zahlung 2 entfernen“.
 * `hinweis` ergänzt im Tooltip eine Folge, die man nicht sieht („der Ordner selbst bleibt unverändert“).
 * Mit `gesperrt` (Grund als Handlung, „Erst …“) bleibt er per Tastatur erreichbar und nennt den Grund.
 */
export function EntfernenKnopf({ was, aktion, gesperrt, hinweis }: { was: string; aktion: () => void; gesperrt?: string; hinweis?: string }) {
  const name = `${was} entfernen`;
  const zusatz = gesperrt || hinweis;
  return (
    <button
      type="button"
      className="icon small entfernen-knopf"
      aria-label={name}
      title={zusatz ? `${name} – ${zusatz}` : name}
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
