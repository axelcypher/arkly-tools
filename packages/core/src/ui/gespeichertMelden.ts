import { zeigeHinweis } from './Hinweis';

/**
 * Rückmeldung nach ausdrücklichem „Speichern“ bzw. „Speichern unter …“, in allen Apps gleich (docs/design.md, „Meldungen
 * im Inhalt“). Erst aufrufen, wenn wirklich geschrieben ist; nicht beim automatischen Speichern, nicht nach Abbruch oder
 * Fehler. `text` nur, wenn „Gespeichert“ nicht reicht („Gespeichert – keine Änderungen“). Eine neue Meldung ersetzt die alte.
 */
export function gespeichertMelden(text = 'Gespeichert'): void {
  zeigeHinweis({ id: 'gespeichert', art: 'ok', text });
}
