# QUADRIO (`apps/flaechenrechner`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Kopfleiste:** Datei-Menü, „Speichern“, Verlauf, Tasten und Titel auf die Bausteine; Strg+P für die Flächenaufstellung (`Toolbar.tsx`, `App.tsx`).
- **3D und Einpassen:** `View3D.tsx` auf `Ansicht3D` und `Legende`; „⤢ Alles“ wird „Einpassen“ (`EinpassenKnopf`, auch `Canvas.tsx`).
- **Druck:** `Report.tsx` auf `Druckansicht` und `Unterschriften`.
- **Leerzustände** `canvas-leer`, `view3d-leer`, `leer-hinweis` auf `Leerzustand`; Listenzeilen auf `ListenEintrag`; Ampel der Prüfliste auf `.statuspunkt`.
- **Meldung über der Zeichenfläche:** `.canvas-message.im-fluss` statt eigener Regel in `.canvas-wrap`.
- **Doppelt zu core, löschen:** `.toggle.block`, `.list-btn`, `.canvas-controls`, `.nw-…`, `.modal hr`, `.karte-fuss button:focus-visible`, `.report { color-scheme }`, `.canvas:focus-visible`; tote Klasse `plan-legende`.
- **Tabellen:** `raumtabelle` auf `.summary-table.felder.fest` mit `zelle`; Tabelle ohne Klasse in `Properties.tsx`.
- Feste Schriftgrade und Abstände auf die Skala.
