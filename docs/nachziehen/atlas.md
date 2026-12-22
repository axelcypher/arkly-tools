# ATLAS (`apps/ordner`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Bäume** `po-k-baum` (`OrdnerEditor.tsx`) und `po-baum` (`ProjektBrowser.tsx`) auf `Baum`.
- **Datei-Menü** auf `dateiTeil`; „Projekt öffnen“ mit Strg+O über `useDateiKuerzel` (`App.tsx`).
- `po-chip` auf `Chip`, `po-k-marke` auf `.marke`; Konfliktband auf `.meldung.warnung`.
- Verweise einheitlich „Einrichtung → Struktur“.
- Tote Klassen `po-lph`, `po-start`, `po-karte`, `po-projektliste` löschen.
