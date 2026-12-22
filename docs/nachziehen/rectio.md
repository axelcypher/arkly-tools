# RECTIO (`apps/entzerrung`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Kopfleiste:** Datei-Menü (Symbole, Strg+Umschalt+S), „Speichern“, Verlauf (direkt danach), Tasten und Titel („• “) auf die Bausteine; „Exportieren …“ als Hauptknopf (`App.tsx`).
- „Alles zeigen“ wird „Einpassen“ (`EinpassenKnopf`).
- **Messungsliste** (`Eigenschaften.tsx`): Zeile nur per Maus wählbar – `ListenEintrag`; ebenso die Fotowahl (`FotoWahl.tsx`).
- `ef-tabelle` auf `.summary-table`, `ef-ok` auf `.meldung.ok`.
- Farben auf Foto und Zeichenfläche als benannte Variablen am Kopf der `styles.css`.
