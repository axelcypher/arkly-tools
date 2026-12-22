# LEXIO (`apps/baurecht`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Kopfleiste:** `dateiTeil` mit „Öffnen …“ (Strg+O), „Speichern“, Tasten und Titel aus den Bausteinen; „Prüfprotokoll …“ mit Symbol und Strg+P (`Kopf.tsx`, `App.tsx`).
- **Druck:** Hülle in `Protokoll.tsx` auf `Druckansicht`; Druckfarben des Zusammenhänge-Dialogs (20 kopierte Werte) durch `.papier-hell`.
- `br-leer-zustand` auf `Leerzustand`, `br-balken` auf `Balken`, `br-chip-knopf` auf `MarkenKnopf`, `br-marke`/`br-hinweis-marke` auf `.marke`, `br-link` auf `button.link`, `br-kopf-label` auf `.unsichtbar`.
- Eigene Regeln für `.toggle`, `.meldung` und Felder in Dialogen löschen; tote Klassen `br-protokoll-liste`, `br-weitere`.
