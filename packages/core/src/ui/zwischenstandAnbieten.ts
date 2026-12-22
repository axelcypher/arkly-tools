import { fragen } from './Rueckfrage';

/**
 * Ungespeicherter Stand der letzten Sitzung, der nicht geladen wurde, weil inzwischen etwas anderes offen ist: anbieten
 * statt still verlieren. Für `abgelehnt` in `zwischenstandLaden` – bis zur Antwort bleibt der Stand in der Datenbank
 * unangetastet. Nur die ausdrückliche Wahl verwirft; nach Esc oder „Abbrechen“ beim Speichern wird erneut gefragt.
 */
export async function zwischenstandAnbieten(o: {
  /** Projekt- oder Dateiname des alten Stands */
  name: string;
  /** Rückfrage der App nach ungespeicherten Änderungen am offenen Projekt */
  verwerfenOk: () => boolean | Promise<boolean>;
  /** den alten Stand übernehmen */
  laden: () => void;
}): Promise<void> {
  for (;;) {
    const wahl = await fragen({
      titel: 'Ungespeicherte Änderungen der letzten Sitzung',
      text: `Von der letzten Sitzung gibt es ungespeicherte Änderungen an „${o.name.trim() || 'Unbenannt'}“. Sie wurden nicht geladen, weil inzwischen ein anderes Projekt offen ist.`,
      knoepfe: [
        { id: 'verwerfen', label: 'Änderungen verwerfen', art: 'danger' },
        { id: 'laden', label: 'Letzte Sitzung laden', art: 'primary' },
      ],
    });
    if (wahl === 'verwerfen') return;
    if (wahl === 'laden' && (await o.verwerfenOk())) return o.laden();
  }
}
