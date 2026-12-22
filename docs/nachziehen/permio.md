# PERMIO (`apps/formulare`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Skala:** feste Schriftgrade (bis 8,5px) und Abstände auf `--fs-…` und `--s…` (Fundstellen: `DRIFT_LISTE=formulare`).
- **Kopfleiste:** Datei-Menü, „Speichern“, Verlauf und Tasten auf `dateiTeil`, `speichernTeil`, `verlaufTeil`, `useDateiKuerzel`; „Speichern“ bleibt immer sichtbar, Strg+O ergänzen (`App.tsx`).
- **Bäume** `fo-baum` (`AblageBaum.tsx`), `ex-baum` (`ExportDialog.tsx`) und `fo-ein-baum` auf `Baum`.
- **Listenzeilen** `nav-eintrag`, `sw-eintrag`, `pk-nav-eintrag`, `es-adress-eintrag` auf `ListenEintrag`; Leertexte (`nav-leer`, `pu-leer`, `pk-eigen-leer`, `fo-ein-leer`, `es-leer`) auf `Leerzustand`.
- **Zoom** dreifach (`App.tsx`, `UnterlagenVorschau.tsx`, `PdfAnsicht.tsx`) auf `ZoomWahl`; Chips `es-chip` auf `Chip` bzw. `.marke.pille`; Statuspunkte `st-punkt` auf `.statuspunkt` (`.offen`, `.leer`).
- **Doppelt zu core, löschen:** Regeln `textarea`, `[data-ziehen]`, Variablen `--typ-*`/`--on-typ`, Blattschatten (→ `--schatten-blatt`), globales `button.icon`, `.toolbar button`; einzelne „…“-Regeln durch `.kuerzen`.
- **Zeichen statt Symbol** (● ✓ ○ ! ↻) durch `Symbol`; Meldungsleiste durch `.meldung`; `fo-klein` durch `button.small`; tote Klassen löschen.
