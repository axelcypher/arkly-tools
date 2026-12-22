# FABRIO (`apps/ava`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Projektwahl als Überlagerung:** Die Projektwahl ersetzt die ganze Oberfläche statt sie zu überlagern wie in den
  anderen Apps (`apps/ava/src/App.tsx`, Zweig `projekteOffen || !projekt`).
- **LV-Dateibefehle im Kartenkopf:** „LV ▾“ (Neu, GAEB-Import, Drucken) steht im Kopf der LV-Karte; Dateibefehle
  gehören nach design.md unter „Datei“ (`apps/ava/src/components/GewerkAnsicht.tsx`).
- **Felder:** `ZahlEingabe`, `TextEingabe`, `DatumEingabe`, `Feld`, `Angabe` (`components/eingaben.tsx`) und `lv/ausdruck.ts` auf `NumberField` (`digits="frei"`, `zelle`, `nurLesen`), `TextField`, `DatumField`, `Field`, `Angabe` und `useEntwurf` aus core; Regel für `textarea` löschen.
- **Kopfleiste:** Datei-Menü, „Speichern“, Tasten und Titel („• “ statt „● “) auf die Bausteine (`AppLeiste.tsx`, `App.tsx`).
- **Druck:** `Druck.tsx` auf `Druckansicht` (`hoch`); der Hauptknopf heißt dann „Drucken / PDF …“.
- `ava-leer-hinweis` auf `Leerzustand`, `ava-balken` auf `Balken`, Ziehmarken `ava-ziel-…` auf `data-ziehen`; `ava-ok` auf `.meldung.ok`; tote Klasse `ava-bib-text`.
- Fokus der LV-Tabelle als `outline` in `--fokus` statt `box-shadow` (im Kontrastmodus sonst unsichtbar); „&“ in Registern ausschreiben.
