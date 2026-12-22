# NUMIO (`apps/kosten`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Kopfleiste:** Datei-Menü, „Speichern“, Verlauf, Status (kürzbar), Tasten und Titel auf die Bausteine (`App.tsx`).
- **Bericht und Zwischenstand** (`ko-bericht`) auf `Bericht` und `ZwischenstandHinweis`, `ko-hinweise` auf `Hinweisliste`.
- **3D:** `Mengen3D.tsx` auf `Ansicht3D` und `Legende`; „Alles“ wird „Einpassen“.
- **Druck:** `KostenDruck.tsx` auf `Druckansicht` und `Unterschriften`.
- **Seitenspalten** in `KostenView.tsx` und `MengenView.tsx` ziehbar (`BreitenLeiste`).
- `.toggle.block` löschen; `--accent` als Schrift durch `--accent-text`; Fokus auf Planteilen zusätzlich als Rand in `--fokus`; Katalogtabelle mit `.waehlbar`.
- Feste Schriftgrade und Abstände auf die Skala.
