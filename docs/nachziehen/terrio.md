# TERRIO (`apps/grz`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Kopfleiste:** Datei-Menü (ohne Rang), „Speichern“, Verlauf, Tasten und Titel auf die Bausteine (`App.tsx`).
- **Bericht und Zwischenstand** (`grz-bericht`) auf `Bericht` und `ZwischenstandHinweis`, `grz-hinweise` auf `Hinweisliste`.
- **3D:** `Gelaende3D.tsx` auf `Ansicht3D` und `Legende`; „Alles“ wird „Einpassen“ (auch `LageplanEditor.tsx`).
- **Druck:** `NachweisDruck.tsx` auf `Druckansicht` und `Unterschriften`.
- **Marken** `.pill` auf `.marke`, `.pill-knopf` auf `MarkenKnopf`; `lp-chip` auf `Chip`.
- **Tabellen:** `.grz-tabelle` auf die Varianten von `.summary-table` (`tr.summe`, `tr.selected`); eigene Regeln für `.num` und `.toggle.block` löschen.
- **Lageplan:** `ZeichenKarte` und `ZeichenFussInhalt` statt eigener Karte, Werkzeuge in die Leiste der Karte.
- Feste Abstände auf die Skala.
