# Designrichtlinie

Gemeinsame Regeln für die Oberfläche aller Apps der Suite Arkly. Grundlage ist `packages/core/src/ui/base.css`;
App-eigenes steht in `apps/<app>/src/styles.css`. An dieser Richtlinie messen sich die App-Sitzungen und der
Review-Agent `review-design`.

> Stand: Grundlagen (Skalen, Fokus, Zielgrößen, Überschriften, Meldungen) und gemeinsame Komponenten (Dialoge,
> Druckvorschau, Felder, Umschalter), Aufbau der Kopf- und Werkzeugleisten. Gestaltungsrichtung: C „Kachel“ – Farben,
> App-Farbe, Knopfstufen der Werkzeugleiste, Titelleiste und das Kartenlayout („Fläche und Karten“) stehen hier. Alle
> Apps sind umgestellt; einzelne offene Punkte stehen in `docs/nachziehen/`.

## Grundsätze

- **Die Arbeit steht im Vordergrund.** Plan, Zahlen und Formular bekommen den Platz; Rahmen, Leisten und Hinweise treten
  zurück.
- **Eine Gestalt je Rolle.** Gleiches sieht in allen Apps gleich aus: Abschnittsüberschrift, Feld, Knopf, Tabelle,
  Meldung. Keine App baut eine eigene Variante, wenn es in `base.css` eine gibt.
- **Nur Variablen, keine festen Farben.** Farben kommen aus den Variablen in `base.css`, damit Hell und Dunkel stimmen.
  Ausnahmen: Zeichenfläche und Papier (Druck), die immer mit hellen Farben arbeiten, und der Schließen-Knopf der
  Titelleiste (siehe „Farben“, feste Farben).
- **Tastatur zählt.** Alles, was mit der Maus geht, geht auch mit der Tastatur, und der Fokus ist sichtbar.

## Skalen

Werte nicht frei wählen, sondern aus der Skala nehmen.

| Variable | Wert | Verwendung                                                                       |
| -------- | ---- | -------------------------------------------------------------------------------- |
| `--s1`   | 4px  | Abstand innerhalb einer Gruppe (Knopf zu Knopf)                                  |
| `--s2`   | 8px  | Feld zu Feld, Überschrift zu Inhalt                                              |
| `--s3`   | 12px | Innenabstand von Abschnitten                                                     |
| `--s4`   | 16px | Abschnitt zu Abschnitt                                                           |
| `--s5`   | 24px | große Gliederung, waagerechter Innenabstand von Dialogen (oben und unten `--s4`) |
| `--s6`   | 32px | Leerzustände, Abstand zum Fensterrand bei Seiten                                 |

Feinwerte unter `--s1` (1–3px) dürfen zur Feinausrichtung fest bleiben, etwa der Abstand zwischen Beschriftung und
Feld (2px), ein Ausgleich für einen Rahmen oder das Versetzen eines Symbols um einen Pixel. Abstände zwischen Elementen
nehmen ab 4px die Skala.

| Variable  | Wert | Verwendung                                             |
| --------- | ---- | ------------------------------------------------------ |
| `--fs-xs` | 11px | Feldbeschriftung, Hinweis unter dem Feld, Tabellenkopf |
| `--fs-s`  | 12px | Nebentext, kleine Knöpfe, dichte Tabellen              |
| `--fs-m`  | 13px | Grundschrift, Abschnitt in der Karte (`h3`)            |
| `--fs-l`  | 15px | Kartenkopf (`h2`), Dialogtitel                         |
| `--fs-xl` | 18px | Seitentitel (Einstieg, Bericht), Kennzahl              |

Radien: `--radius` 8px für Flächen (Karte, Dialog), `--radius-s` 6px für Knöpfe, Segmente und kartenartige Kästen
innerhalb einer Karte (Kennzahl, Planeintrag, Ziel, Meldung im Inhalt), `--radius-xs` 4px für Felder, Code, Listen und
kleine Kästen (Protokoll, Codeblock). Schwebende Ebenen (Menü, Aufklappfeld, Popover, schwebender Hinweis) runden wie
Flächen mit `--radius`, kleine Tooltips (eine, zwei Zeilen Erklärung) mit `--radius-s`. Verschachtelte Kästen runden
kleiner als ihre Umgebung, damit die Ecken ineinander liegen; es zählt die Ebene, nicht das Element (eine Liste in einem
Dialog ist ein Kasten in einer Fläche: `--radius-s`). Hat ein Aufbau mehr Ebenen als Stufen, nehmen innere Ebenen
dieselbe Stufe wie die nächst äußere, nie eine größere (Editor der Ansichten: Katalog und Abschnitt `--radius-s`, Felder
darin `--radius-xs`). Kleiner als 4px nur für Kleinstteile (Farbfeld, Einfügemarke); Pillen (Zähler, Balken, Marken mit
runden Enden) mit `999px`.

Weitere: `--ctl-h` 30px und `--ctl-h-s` 24px (Höhe der Bedienelemente).

Zahlen in Tabellen und Feldern stehen rechtsbündig in Tabellenziffern (`.num`, `input.num`).

Kennzahlentabellen nehmen `.summary-table` (Spaltenköpfe rechtsbündig, passend zu Zahlenspalten); `.text` für reine
Texttabellen: Spaltenköpfe linksbündig (`.summary-table.text`, z. B. Platzhalter-Referenz). Gemischte Tabellen (Text-
und Zahlenspalten, z. B. Kostengruppe | von | Mittel | bis) nehmen `.text` und markieren die Zahlenspalten mit `th.num`
und `td.num`. Zeilen mit Feldern (Eingaben je Zeile) bekommen `.felder`: oben bündig, Text ohne Feld oder Knopf fluchtet
mit dem Feldtext. Gruppenzeilen `tr.gruppe` (getönt mit `--tabelle-gruppe`, halbfett), Summenzeilen `tr.summe`
(halbfett, kräftigere Linie darüber); `tr.strong` bleibt für einzelne hervorgehobene Zeilen, `tr.selected` bzw.
`tr[aria-selected="true"]` (getönt mit `--accent-soft`, Akzentlinie links) für die gewählte Zeile – der Zustand auch für
Hilfsmittel (`aria-selected` an der Zeile oder `aria-pressed`/`aria-current` am Knopf darin). Eine Zusatzzeile unter
einer Zeile (Hinweis, Kennzeichen, Handwert) bekommt `tr.zusatz`: ohne eigene Trennlinie, knapp darunter, und mit der
Zeile darüber gewählt (Tönung und Akzentlinie). Beginnt eine Zelle im Grid eine eigene Zeile (Zeile als Grid, Zelle über
die ganze Breite), trägt sie `td.zeilenanfang` und bekommt in der gewählten Zeile ebenfalls die Akzentlinie. Je Zeile
höchstens eine Zusatzzeile. Tabellen ohne Felder mit mehrzeiligen Zellen (Rechenweg, Katalog) bekommen `.oben` (oben
bündig, ohne den Ausgleich der Feldzeilen). Ein Verweisknopf im Text (`button.link`, z. B. ein Wert, der seine Prüfung
öffnet) zählt in Feldzeilen als Text. Eigene Tabellenklassen der Apps
kommen nur dazu, wo eine Tabelle mehr braucht (Spaltenbreiten, Zeile als Grid) – neben `.summary-table`, nicht statt ihrer.

Marken (`.marke`, z. B. das Kennzeichen „festgelegt“ in einer Zeile, die Marken der Projektübersicht): klein
(`--fs-xs`), getönt mit `--chip-bg` und Text in `--muted`; Varianten `.warnung`, `.fehler`, `.ok`, `.info` (nicht
`.hinweis` – das ist die schwebende Hinweis-Meldung; in der Projektübersicht heißt die Art weiter `hinweis`). `.pille`
gibt runde Enden und mehr Innenabstand – für Zuordnungen (welche App, welches Schlagwort) und Zähler; Status-Marken
(„festgelegt“, „offen“) behalten die kleine Rundung (`--radius-s`). Die Information steht immer im Text der Marke, die
Fläche ist nur Schmuck. Auf getönten Gründen – gewählte Zeile samt `tr.zusatz` (`tr.selected` oder
`tr[aria-selected="true"]`), überfahrene Zeile, `tr.gruppe`, `aria-selected`/`aria-current`, überfahrene Projektkachel –
verschwände jede Fläche (etwa 1 : 1); dort trägt die Marke einen Rahmen in ihrer Textfarbe (mindestens 4,9 : 1, hell wie
dunkel). Beim Überfahren jeder Tabellenzeile erscheint der Rahmen, auch wo die Zeile nicht getönt wird – gewollt, damit
es keine eigene Klasse für überfahrbare Zeilen braucht.

Lange Datentabellen (LV, Rechnungen, Mängel) und ihre Bausteine; die ganze Zahlentabelle hat Ziffern gleicher Breite
(auch OZ, Datum, Nummern):

- `.fest`: Der Spaltenkopf bleibt beim Rollen des Kartenrumpfs stehen (sticky am `thead`, so bleibt auch ein
  mehrzeiliger Kopf zusammen), mit dem Grund der Karte und einer Linie darunter; die Köpfe brechen nicht um – lange
  Köpfe kürzen, den vollen Namen in `title`. Was den Fokus bekommt, rollt nicht unter den Kopf (`scroll-padding-top`,
  Vorgabe eine Kopfzeile; ein mehrzeiliger Kopf setzt `--tabelle-kopf-h`). Der Kopf klebt am nächsten Rollbehälter:
  Breite Tabellen stehen deshalb ohne eigene rollende Hülle im bündigen Rumpf, der in beide Richtungen rollt; eine Hülle
  um die Tabelle (Tastaturbereich, Abschnitt, Raster neben einer Vorschau) ist erlaubt, darf aber nicht selbst rollen.
  Inhalt über einer breiten Tabelle (Kennzahlen, Hinweise) rollt dann waagerecht mit; ist das störend, bekommt die
  Tabelle eine eigene Karte.
- `.waehlbar` (nur, wenn alle Zeilen wählbar sind): Überfahren und Fokus in der Zeile tönen sie leicht in der
  Akzentfarbe, dazu eine Linie links in abgeschwächter Akzentfarbe (die Tönung allein wäre von der Gruppenzeile kaum zu
  unterscheiden), leiser als die Akzentlinie der gewählten Zeile; Gruppen-, Summen- und gewählte Zeilen bleiben, wie sie
  sind; Leer- und Hinweiszeilen („Keine Mails.“) bekommen `tr.leer` und sind nicht wählbar (oder stehen im `tfoot`). Die
  Zeilen sind per Tastatur wählbar (Knopf in der Zeile oder `tabindex` mit Enter/Leertaste, Zustand über
  `aria-selected`); der Fokusrahmen einer fokussierbaren Zeile liegt innen, sonst schnitte ihn der Kartenrand ab
  (siehe auch „Fokus und Tastatur“).
- `.felder`: Kästchen und Optionsfelder lösen den Ausgleich nicht aus und behalten ihre Breite; kleine und Symbolknöpfe
  (× zum Entfernen) stehen mittig zur Feldhöhe.
- `input.zelle` (Feld in der Zelle, z. B. Menge und Einheitspreis im LV): randlos, so hoch wie eine Textzeile und so
  breit wie ein Betrag (7,5em; die Spalte hält diese Breite, ein bündiger Rumpf rollt dann waagerecht), fluchtet also
  ohne Ausgleich; Rahmen beim Überfahren, beim
  Fokus Rand in `--accent` und Saum wie bei allen Feldern; ein Fehler (`feld-fehler`, `aria-invalid`) zeigt den roten
  Rand auch ohne Fokus. Der Spaltenkopf sagt, dass die Werte bearbeitbar sind (z. B. „Menge“ über Eingaben) – ohne Maus
  sieht man es dem Feld sonst nicht an.

Kennzahlen als Kacheln (`.metric-row` mit `.metric`): oben die Bezeichnung (`span`, `--fs-xs`, `--muted`), darunter der
Wert (`strong`, `--fs-xl`, Tabellenziffern), wahlweise eine Zeile Nebentext (`small`, wie die Bezeichnung). Die Kacheln
stehen auf `--bg` mit `--radius-s`; bricht eine Bezeichnung um, bleiben die Werte einer Zeile auf einer Linie (Wert und
Nebentext unten bündig; Kacheln ohne Nebentext halten dessen Zeile frei). Sie brechen in schmalen Karten um
(Wunschbreite 9em, nie schmaler als ihr Inhalt). Ergänzungen:

- **Einheit am Wert:** `small` im `strong` (`<strong>0,42 <small>m²</small></strong>`), `--fs-s`, normal, `--muted`.
- **Kennzahl mit Prüfergebnis** (`.metric.pruefung`, Wunschbreite 12em): oben der Kopf `.metric-kopf` aus Bezeichnung
  und Marke rechts (`<div class="metric-kopf"><span>GRZ</span><span class="marke ok">eingehalten</span></div>`), gleich
  darunter der Wert, dann beliebig viele Nebenzeilen (`small`). Der Wert steht oben, damit er bei unterschiedlich vielen
  Nebenzeilen auf einer Linie bleibt; dafür die Bezeichnung kurz und einzeilig halten und in einer Zeile nicht mit
  einfachen Kacheln mischen.
- **Zustand:** `.metric.warnung` bzw. `.metric.fehler` (wie bei `.marke`) als Innenrand in `--warn-text` bzw.
  `--fehler-text`; er verschiebt nichts. Der Zustand steht immer auch als Text (Marke oder Nebentext), die Farbe allein
  reicht nicht.
- **Anzahl:** Mehr als vier oder fünf Kacheln gehören nicht nebeneinander – die wichtigsten Werte als Kacheln, die
  übrigen in einer Tabelle darunter.

## Überschriften

- **Karte (Richtung C):** Der Kartenkopf ist die oberste Stufe – `h2` in `--fs-l`, halbfett (`Karte`, siehe „Fläche und
  Karten“). Abschnitte in der Karte `h3` in `--fs-m`, Unterabschnitte `h4` in `--fs-s`, beide halbfett. Karten mit
  `ebene={3}` (rollende Spalte, siehe dort) rücken eine Stufe tiefer: Kopf `h3` (gleich gestaltet wie `h2` – die Stufe
  ist strukturell, nicht sichtbar), Abschnitte `h4`, Unterabschnitte `h5`.
- Keine Versalien – sie lesen sich langsamer, besonders bei langen Titeln.
- Überschriften nicht über die Browser-Vorgabe laufen lassen (ein `h2` ohne Regel wird 22px groß), sondern in einer
  `Karte` oder mit der Größe aus der Skala.

## Fokus und Tastatur

- `base.css` zeigt bei Tastaturbedienung an allen Knöpfen, Links, `summary`, Kästchen, Optionsfeldern, Reglern und
  fokussierbaren Elementen einen Rahmen in `--fokus` (2px, 2px Abstand). Bei Mausbedienung erscheint er nicht
  (`:focus-visible`).
- Der Abstand trennt **Fokus** von **aktiv**: Ein aktiver Knopf hat einen Rand in `--accent` direkt am Knopf (in der
  Werkzeugleiste stattdessen Tönung und Strich unten, siehe „Knopfstufen“), der Fokusrahmen steht 2px davon ab.
- In der farbigen Titelleiste ist der Fokusrahmen weiß (siehe „Titelleiste“).
- Textfelder und Auswahllisten bekommen beim Fokus einen Rand in `--accent` und einen Saum in `--fokus-saum`.
- Auf Papier (`.report`) und Zeichenfläche (`.canvas`) ist `--fokus` das helle Blau, auch im dunklen Schema.
- **Nicht** `outline: none` setzen, ohne einen gleichwertigen Ersatz zu zeigen.
- Ausnahme: In Leisten, die überstehenden Inhalt abschneiden (`overflow: hidden`, z. B. die Tableiste von Arkly), und an
  fokussierbaren Tabellenzeilen (`.summary-table.waehlbar`, siehe „Lange Datentabellen“) liegt der Fokusrahmen innen
  (`outline-offset: -2px`), weiterhin in `--fokus`.
- Umschalter (Werkzeug, Ansicht) tragen `aria-pressed`; Menüknöpfe `aria-haspopup` und `aria-expanded`.
- Menüs mit `role="menu"` brauchen die Menübedienung: beim Öffnen Fokus auf den aktuellen Eintrag, ↑/↓ (Pos1/Ende)
  wechseln, Esc schließt und gibt den Fokus an den Knopf zurück. Esc über `useEscSchliessen`, damit Dialoge darunter
  offen bleiben. Andere Elemente (Kästchen, Text) stehen außerhalb der Menürolle. Fertig in
  `Menue.tsx` (`MenueKnopf`, `zeigeMenue`, `zeigeMenueAn`) – keine eigenen Menüs bauen.
- Text nur für Screenreader (Tabellentitel `caption.unsichtbar`, Beschriftungen ohne sichtbaren Platz, Live-Regionen)
  bekommt `.unsichtbar` aus core (gleichwertig `.nur-vorlesen`) – keine eigenen Regeln je App. Nicht `display: none`,
  `visibility: hidden` oder das Attribut `hidden`: das nähme den Text auch dem Screenreader. Sprunglinks, die beim Fokus
  erscheinen, blenden nur mit `:not(:focus)` aus und werden beim Fokus voll sichtbar, mit Fokusrahmen und über dem
  Inhalt (Vorbild `.br-sprung` in LEXIO).
- Symbolknöpfe ohne Text brauchen `aria-label` und `title`. Symbole lieber als SVG zeichnen als Schriftzeichen
  (◐ ☀ ☾ fallen je nach Schrift winzig oder gar nicht aus).

## Zielgrößen

- Knöpfe in `.toolbar`, `.button-row`, `.dialog-buttons` und `.section-head` sowie Felder und Auswahllisten in
  `.toolbar`, `.field` und `.feldraster` sind mindestens `--ctl-h` (30px) hoch, `button.small` und `button.icon` dort
  `--ctl-h-s` (24px). Steuerzeilen außerhalb einer `.toolbar` – der feste Kopf der rollenden Spalte (`.rollend-kopf`)
  und die Leiste unter dem Kartenkopf (`.karte-leiste`) – zählen wie `.toolbar`: Suchfeld, Segment und Knöpfe sind
  `--ctl-h` hoch, `button.small` und `button.icon` `--ctl-h-s`. Soll eine Steuerzeile durchgehend eine Höhe haben,
  steht dort kein `small`.
  Ausnahme Werkzeugleiste (`Werkzeugleiste`): Dort sind auch `button.icon` (Rückgängig, „Mehr“) und die Symbolknöpfe
  der Kompaktstufe `--ctl-h` hoch und mindestens so breit – eine Leiste hat nur eine Knopfgröße, weil Symbol- und
  Textknöpfe dort nebeneinander stehen. App-Regeln mit eigener Größe für `button.icon` nehmen die Werkzeugleiste aus
  (z. B. `button.icon:not(.werkzeugleiste *)`) – sonst schlägt ihre `min-width` die Regel der Leiste.
- Die Regel hat die Spezifität null (`:where`): Eine App-Regel mit eigener `min-height` geht vor. Feste `height`
  allein reicht dafür nicht; wer kleinere Knöpfe braucht, setzt `min-height` mit.
- Kleiner als 24px nur, wo es nicht anders geht (Hilfe-Knopf „?“, Griffe auf der Zeichenfläche) und beim Verweisknopf
  `button.link` im Fließtext oder in einer Tabellenzelle; in `.toolbar`, `.button-row`, `.dialog-buttons` und
  `.section-head` kein `.link`.

## Farben

| Variable                           | Bedeutung                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--bg`, `--panel`                  | Fensterhintergrund, Flächen (Leisten, Dialoge)                                                                                                     |
| `--text`, `--muted`                | Text, Nebentext (`--muted` hält auch auf Tönungen und `--bg` mindestens 4,5 : 1)                                                                   |
| `--border`, `--line-soft`          | Linien, feine Trennlinien in Tabellen                                                                                                              |
| `--app`                            | Kachelfarbe der App aus dem Iconset – nur Titelleiste (siehe „App-Farbe“)                                                                          |
| `--accent`, `--accent-soft`        | Akzent (aktive Werkzeuge, primärer Knopf, Akzentlinien), Tönung                                                                                    |
| `--ausgabe`, `--on-ausgabe`        | Bernstein für die eine Ausgabe-Aktion (Hauptknopf der Werkzeugleiste) sowie Update und Speicherort-Warnung in der Titelleiste, mit dunkler Schrift |
| `--accent-text`                    | Akzent als Schrift: auf getönten Flächen (aktive Knöpfe, Chips) sowie Verweisknöpfe und Links (`button.link`) auf jedem Grund – mindestens 4,5:1   |
| `--ok-*`, `--warn-*`, `--fehler-*` | Status: eingehalten, prüfen, überschritten/Fehler; `--ok-punkt` usw. für Statuspunkte (Ampel)                                                      |
| `--sel`                            | Auswahl auf Plänen (Orange); auch ungespeicherte Änderungen (Punkt in Titelleiste und an „Speichern“)                                              |
| `--sel-foto`                       | Auswahl auf Fotos (Magenta, in beiden Schemata gleich) – Orange kollidiert dort mit Mess- und Markierungsfarben                                    |
| `--danger`                         | zerstörende Aktionen (Löschen)                                                                                                                     |

**App-Farbe:** Die Titelleiste setzt `data-app` (Kennung aus `APP_NAMEN`) am Wurzelelement; `base.css` hält je App
die Kachelfarbe `--app`. Sie trägt die Titelleiste (dunkel: mit Schwarz gemischt) – sonst nichts Flächiges. Als Akzent
dient sie nur, wenn ihr Farbton mindestens 35° von ok, Warnung und Fehler entfernt ist und sie hell wie dunkel 4,5 : 1
hält: QUADRIO, RECTIO, FABRIO und LEXIO. TERRIO (Grün), NUMIO (Rot), PERMIO (Braun) und ATLAS (Türkis, nah an ok)
behalten den neutralen Akzent Schiefer-Blaugrau, ebenso Arkly. `appFarben.test.ts` prüft Kontrast und Abstand je App;
eine neue App bekommt dort ihren Eintrag. **Bernstein** (`--ausgabe`) gibt es nur für die eine Ausgabe je Bildschirm
(„Flächenaufstellung …“, „Nachweis drucken …“) sowie, auf der farbigen Titelleiste, für Update und Speicherort-Warnung
(diese mit dunklem Rand), immer mit dunkler Schrift – nie als Schrift auf Weiß.

**Feste Farben – begründete Ausnahmen:** Zeichenfläche und Papier (siehe Grundsätze) sowie der Schließen-Knopf der
Titelleiste (`.wc-close:hover` in `#c42b1c` mit weißem Symbol), weil Windows ihn in jedem Schema so zeigt und man ihn
daran erkennt. Ebenso der Saum von Statuspunkt und Ampel (`rgba(0, 0, 0, 0.2)`): Er soll auf jedem Grund leicht
dunkler sein als der Punkt selbst. Und die Schriftfarben im Langtext von FABRIO (`--ava-schrift-rot`, `-gruen`,
`-blau` in `apps/ava/src/styles.css`): Sie sind Inhalt eines gespeicherten Dokuments, keine Status- oder App-Farbe,
und haben je Schema einen eigenen Wert mit mindestens 4,5:1 auf `--input-bg`.

**Auswahl auf Fotos** immer mit Saum zeichnen: Magenta allein hat auf mittleren Fototönen (Putz, Ziegel, Himmel) kaum
Helligkeitskontrast. Unter der Linie in `--sel-foto` liegt ein Doppelsaum, außen 1px weiß, innen 1px `rgba(0, 0, 0, 0.5)`.

**Planfarben auf der dunklen Zeichenfläche:** Ist „Zeichenfläche im dunklen Schema abdunkeln“ gewählt, wird die
Zeichenfläche im dunklen Schema als Ganzes gefiltert (`--canvas-filter`). Raumfüllungen in Nutzungsfarbe sähen danach dunkel und im Ton verschoben aus,
anders als die Farbmarke derselben Nutzung in der Liste. Deshalb Füllungen vorrechnen, solange
`useZeichenflaecheGefiltert()` (`@core/platform/theme`) wahr ist – als Hook, damit bei jedem Wechsel neu gezeichnet
wird: `planFuellungDunkel(farbe, deckung)` aus `@core/planFarbe` liefert Farbe und Deckung zum Zeichnen. Die Fläche
sieht danach aus wie die Farbmarke mit der gewünschten Deckung über dem dunklen Grund: gleicher Farbton, dunkler und
matter (Gelb erscheint als Ocker). Linien, Auswahl und Schraffuren werden nicht vorgerechnet; sie bleiben in den hellen
Planfarben und laufen durch den Filter. Über einer Unterlage (PDF, Bild) ist der Grund nicht die helle Planfarbe: dort
`grund` übergeben oder die Abweichung hinnehmen. Die Apps übernehmen das nach und nach (`docs/nachziehen/`). Farbmarken in
Listen und Legenden bleiben in der Originalfarbe und bekommen nie `--canvas-filter` oder einen eigenen Filter (ihr
Kontrast zur Seitenleiste fiele unter 3 : 1). `ZEICHENFLAECHE_INVERT`
und `ZEICHENFLAECHE_GRUND` in `planFarbe.ts` müssen zu `--canvas-filter` und `--canvas` in `base.css` passen; wer eines
ändert, ändert das andere mit.

## Dialoge

- Immer `Modal` aus `ui/Dialog.tsx` statt eines eigenen `div.modal`: Esc, Klick daneben, Rolle, Name und Fokusfalle
  kommen dann mit.
- **Titel:** `kopf` zeigt ihn sichtbar als Kopf und benennt damit den Dialog. Nicht zusätzlich als `h3` im Inhalt
  wiederholen. Ohne `kopf` ist `titel` nur der Name für Screenreader. Unterabschnitte im Dialog sind `h4` (`--fs-s`,
  halbfett).
- **Ausnahmen mit eigenem Kopf:** Ein Dialog mit Erklärung unter dem Titel (Ansicht-Editor) oder mit Navigation links
  (Einstellungen) setzt den Titel als `h3` in seinen eigenen Kopf bzw. Navigationskopf und benennt den Dialog darüber
  (`aria-labelledby` auf diese Überschrift oder `titel`). Vollbild-Ebenen mit eigener Leiste (z. B. die
  Unterlagen-Vorschau in PERMIO) sind kein `Modal`, tragen aber `role="dialog"`, `aria-modal` und einen Namen und
  schließen mit Esc über `useEscSchliessen`.
- **Breite:** Standard 380px, `breit` 620px (Formulare), `tabelle` bis 1200px (Vorschauen, Zuordnungen).
- **Erstfokus** (automatisch, `ui/dialoge.ts`): `autoFocus` bzw. `data-startfokus` (der Dialog bestimmt selbst, z. B.
  ein Häkchen), sonst das erste Textfeld, sonst der Hauptknopf (`.primary`), sonst das gewählte Optionsfeld – nie eine
  Aufklappzeile (`summary`), nie „Abbrechen“: Enter darf nichts verwerfen.
- **Fokus beim Schließen** (automatisch, `ui/dialoge.ts`): Ob über Esc, einen Knopf oder weil die App den Dialog
  aushängt – der Fokus geht an das vorher fokussierte Element zurück, z. B. den Knopf, der den Dialog geöffnet hat, oder
  die Zeichenfläche bei Öffnen per Tastenkürzel. Schließt ein Dialog über einem anderen, geht er an die Stelle im
  äußeren. Hat die App diese Stelle inzwischen neu gerendert, wird nur im selben Bereich (bis zu drei Ebenen, höchstens
  bis zur nächsten Leiste, Karte, zum nächsten Abschnitt oder zum äußeren Dialog) nach dem Gegenstück gesucht – gleiche
  id, Beschriftung, `title` oder Text, bei mehreren gleich beschrifteten das an der alten Stelle; ohne Gegenstück
  dasselbe Element an derselben Stelle oder das erste sichtbare, aber nur, wenn die Suche an einem solchen Bereich
  endet; findet sich dort nichts, bleibt der Fokus unverändert. Ausgehängte, versteckte oder `inert` Elemente zählen
  nicht.
- **Knöpfe** in `.dialog-buttons` als letztes Kind des Dialogs (oder seines `<form>`, das dann selbst letztes Kind
  ist): rechtsbündig, Hauptknopf rechts außen, „Abbrechen“ links davon. In langen Dialogen bleiben sie unten stehen
  (sticky).
- Werkzeug-Dialoge mit Nebenaktionen (z. B. Fehlerprotokoll: „Kopieren“, „Speichern …“, „Leeren“): Nebenaktionen
  links, dann ein Abstandhalter (`.tb-spacer`), der Hauptknopf („Schließen“) rechts – alles in `.dialog-buttons`.
- **Enter** löst den Hauptknopf aus: Inhalt in `<form onSubmit>`, Hauptknopf `type="submit"`, alle anderen
  `type="button"`. Ausnahme Suchen & Ersetzen (FABRIO): Enter im Suchfeld springt ins Feld „Ersetzen durch“, damit
  beim Tippen des Suchbegriffs nichts ersetzt wird; erst Enter dort löst „Alle ersetzen“ aus (rückgängig mit Strg+Z).
  Ausnahme: Export-Dialoge mit Vorschau, deren Felder sofort in das Dokument schreiben (FABRIO „LV als PDF“): Enter
  löst dort nichts aus, damit eine Eingabe in einem Feld nicht den Speichern-Dialog des Hauptknopfs öffnet.
- Optionen, die nur zu einer Wahl gehören, erst bei dieser Wahl zeigen (Beispiel: Vorlagen-Knöpfe im Excel-Dialog nur
  bei „Eigene Vorlage“).
- In Rückfragen mit Gefahr-Knopf (`art: 'danger'`, z. B. „Löschen“, „Verwerfen“) liegen Erstfokus und Enter nie auf
  ihm, sondern auf dem Hauptknopf bzw. „Abbrechen“ (ohne beide: auf dem letzten ungefährlichen Knopf). Gibt es nur
  Gefahr-Knöpfe, tut Enter nichts, und Esc oder ein Klick daneben schließen wie „Abbrechen“.
  Ungespeicherte Änderungen verwerfen: siehe „Ungespeicherte Änderungen“.

## Einstellungen

Ein Einstellungsdialog für alle Apps: in jeder App „Datei → Einstellungen …“, in Arkly im Menü „Einstellungen und
Hilfe“, überall auch mit Strg+, ohne offenes Menü. Er zeigt die Einstellungen der ganzen Suite, nicht nur der App, aus
der er geöffnet wurde. Den Dialog stellt `packages/core/src/ui/Einstellungen.tsx`; Apps hängen ihre Seite mit
`einstellungsSeiteAnmelden` an (Inhalt, `entwurf` mit `einstellungenEntwurfMelden`, Sperre über
`useEinstellungenGesperrt`).

- **Aufbau:** `Modal` mit `tabelle` und Klasse `einst`; der Titel „Einstellungen“ steht als `h3` im Navigationskopf
  über der Seitenliste (Ausnahme mit eigenem Kopf, siehe „Dialoge“), rechts der Inhalt der gewählten Seite.
  Gemeinsames Muster in `base.css`: `.einst-form`, `.einst-nav` (Seitenliste, Einträge `.einst-nav-eintrag` mit
  Symbol, Titel und kurzem Text), `.einst-inhalt`, `.einst-gruppe`, für gemeinsame Angaben `.einst-abweichungen`,
  `.einst-aufklappen`, `.einst-unter` und `.einst-wirksam`, für den Baum der Pfade `.einst-baum`, `.einst-bezug` und
  `.einst-bezugseintrag`; dazu `.einst-verweis` (`PfadeVerweis`) für den umgekehrten Weg, aus einem Dialog der App auf
  eine Seite der Einstellungen. Unterabschnitte einer Seite sind `h4`.
- **Seitenliste:** eine senkrechte Registerleiste wie unter „Umschalter“ (`role="tablist"`,
  `aria-orientation="vertical"`, Einträge `role="tab"` mit `aria-selected`, ↑/↓ wandern, Pos1/Ende, automatische
  Aktivierung, nur der gewählte Eintrag mit `tabIndex` 0); der Inhalt ist `role="tabpanel"` mit `aria-labelledby` auf
  seinen Eintrag. Die Liste hat eine Mindestbreite, lange Namen brechen um.
- **Seiten in fester Reihenfolge:** „Allgemein“ (Speicherort der Einstellungen, Büro, Arbeitsplatz, Vorgaben), „Pfade und Benennung“ (alle
  Pfadvorgaben und Benennungsschemata auf einer Seite, nach Thema gegliedert mit `h4` – Projekt, Ablage, Export …;
  jede Einstellung nennt die App bzw. Apps, die sie nutzen, als Text neben dem Feld, und ein Filter „App“ über der Seite
  zeigt nur die Einstellungen einer App), dann je App eine Seite mit ihrem
  Namen, so geschrieben wie die App (QUADRIO), in alphabetischer Reihenfolge. Die öffnende App bestimmt nur die
  Startseite: ihre eigene; Arkly öffnet „Allgemein“, die Warnung zum Notbetrieb ebenfalls „Allgemein“. Die Seite einer
  App gibt es nur in dieser App (ATLAS, PERMIO, FABRIO) – was mehrere Apps betrifft, gehört auf die gemeinsamen Seiten.
- **Abweichende alte Angaben:** `.meldung.warnung.einst-abweichung` oben auf der Seite, zwei Knöpfe mit `aria-pressed`;
  die Wahl gilt mit „Übernehmen“. Nicht Lesbares steht als `.meldung.fehler.einst-lesefehler` mit „Erneut lesen“.
- **CSS:** Grundgerüst in `base.css` (`.einst-…`), Ergänzungen (Namensschema, Dateiwahl, Übernahme) in
  `ui/einstellungen.css`.
- **Erstfokus:** das erste Feld der Startseite (`data-startfokus`), nicht die Seitenliste; im Notbetrieb (alles
  gesperrt) der gewählte Eintrag der Seitenliste.
- **Übernehmen:** Fußzeile `.dialog-buttons` mit Abbrechen | Übernehmen (Hauptknopf). Änderungen gelten erst mit
  „Übernehmen“, für alle Seiten zugleich. Schließen mit Änderungen – Esc, „Abbrechen“, Klick daneben – fragt nach
  (`aenderungenVerwerfen`, siehe „Ungespeicherte Änderungen“). Ist der Speicherort nur lesbar (Notbetrieb), stehen die
  Felder und „Übernehmen“ gesperrt (Grund im `title`), oben ein Hinweis `.meldung.warnung`.
- **Felder:** die gemeinsamen Bausteine (`.field`, Pfadwahl mit „Ordner wählen …“, Platzhalter mit Vorschau des
  Ergebnisses); Fehler an der Stelle (`.feld-meldung`), nicht als Rückfrage.
- **Baum der Pfade:** Jeder Eintrag sagt, wovon er abhängt (`bezug` in `einstellungen/eintraege.ts`: Projektordner,
  vollständiger Ordner, ein anderer Eintrag – ggf. mit Ordner dazwischen, etwa je Gewerk –, überall gesucht oder
  anderswo festgelegt; wo die App in einem anderen Modus woanders ablegt, sagt die Zeile auch das). Die erste Zeile
  der Erklärung nennt das als Satz (`.einst-bezug`, `--fs-s` in `--muted`, Teil von `aria-describedby`, z. B. „Relativ
  zu „Ordner der Gewerke“ › je Gewerk ein Ordner.“). Was von einem Eintrag abhängt, steht als eigene Karte darunter,
  je Ebene um `--s5` eingerückt mit Linie links (1px `--border`; `.einst-baum`, Abstand `--s2` wie zwischen den Karten
  der Gruppe; die Linie ist nur Schmuck, die Gliederung trägt `role="group"` mit „Unterordner von „…““, „Dateien in
  „…““ bzw. „Abhängig von „…““). Dateinamen stehen unter dem Ordner, in den sie schreiben, und damit in dessen Gruppe.
  Die Vorschau zeigt den vollständigen Pfad mit Beispielwerten („Projektordner / Gewerke / G08 Fenster / Auftrag“,
  Monoschrift, lange Pfade brechen um) und folgt Änderungen der Eltern sofort. Wird ein Kind absolut angegeben, gilt
  die Feldfehler-Regel (`.feld-meldung` mit Abhilfe „Relativ zu „…“ angeben …“); die Bezugszeile nennt den Zustand im
  Text („Absolut angegeben – gehört unter „…“ und gilt nur relativ dazu.“), `--warn-text` kommt nur hinzu. Beim Tippen
  bleibt die Karte an ihrem Platz (Fokus). Ist ein absoluter Wert gespeichert, löst sich die Karte aus dem Baum und
  steht auf oberster Ebene der Gruppe; die Vorschau beginnt dann beim absoluten Wert. Der Filter „App“ zeigt Eltern,
  die die App nicht selbst nutzt, ohne Feld in `--muted` (`.einst-bezugseintrag`: „Gilt:“ mit Vorschau, „Alle Apps
  zeigen“ – danach steht der Fokus in deren Feld), nicht über `opacity`. Keine eigene Ausklapp-Bedienung: Der Baum
  gliedert nur, die Tab-Reihenfolge bleibt (gleich der Lesereihenfolge, eingerückte Karten werden nicht übersprungen).
  Ersetzt ein anderer Eintrag den Wert (`giltNichtWenn`, etwa ein übernommener Zielordner außerhalb des
  Antragsordners), nennt die Bezugszeile auch das im Text („Gilt nicht, solange „…“ gesetzt ist.“, dazu
  `--warn-text`), ohne Vorschau; der ersetzende Eintrag steht direkt hinter dem Baum seines Bezugs.
- **Gemeinsame Angaben:** Was mehrere Apps gleich nutzen (Ordner, Dateinamen), steht einmal; die Karte nennt alle Apps
  als Marken (`.marke.info.pille`). Nicht: dieselbe Angabe je App als eigenes Feld wiederholen. Abweichungen je App gibt
  es nur, wo sie fachlich nötig sind, und nur auf Wunsch: unter dem Fuß der Karte, abgesetzt durch eine Linie
  (`--line-soft`), ein Knopf `small` mit Aufklapp-Pfeil (`pfeilRechts`/`pfeilUnten`, `aria-expanded`, `aria-controls`) –
  „Je App abweichend“ bzw. bei Ordnern „Unterordner je App“, mit der Zahl der gesetzten in Klammern, eingeklappt mit „·
  geändert“, wenn darin etwas geändert ist. Er öffnet die Felder je App, um `--s5` eingerückt mit Linie links (1px
  `--border`; `.einst-unter`, `role="group"` mit Namen, ohne eigenen Rahmen); leer heißt „wie die gemeinsame Angabe“
  (sie steht als Platzhalter im Feld). Offen ist er, wenn eine Abweichung gesetzt ist oder ein Sprung ein Feld darin
  ansteuert. Unterscheidet sich etwas je App, zeigt die Karte unter dem Feld statt einer Vorschau „Gilt je App:“ mit
  App-Marke und Ergebnis (`.einst-wirksam`). Der Filter „App“ zeigt die gemeinsame Angabe und nur die Abweichung dieser
  App.
- **Ordnerliste** (Listen vollständiger Ordner, `zeilen: 'ordner'` – z. B. „Stammordner der Projekte“): Liste statt
  Textfeld (`.einst-ordnerliste`), bei den Stammordnern der Projekte der erste Eintrag mit dem Hinweis „neue Projekte“; je Zeile Symbolknöpfe „Nach
  oben“, „Nach unten“ (`nachOben`, `nachUnten`), „Entfernen“ (`schliessen`: aus der Liste, der Ordner bleibt;
  `aria-label` „‹Pfad› nach oben“ …), nach dem Verschieben bleibt der Fokus am Ordner. Darunter ein Feld zum Eintragen
  mit „Ordner hinzufügen“ (`plus`) und in der Desktop-App „Ordner wählen …“; Enter trägt ein (statt zu übernehmen).
  Keine Vorschau; nicht vollständig oder schon vorhanden als `.feld-meldung` am Feld.
- **Ausnahme „Angezeigte Pfade“ (PERMIO):** bleibt auf der Seite der App, obwohl Pfade darin stehen. Es ist ein
  Anzeigefilter für die Navigation (mehrere Muster mit `*` und `?` je Ebene, je Projekt änderbar), kein Ablageort: Er
  legt nichts an, keine andere App liest ihn, und die Pfadprüfung der gemeinsamen Seite lehnt Platzhalter zu Recht ab.
  Die Ordner der Formularprojekte sind dagegen Pfade und stehen auf „Pfade und Benennung“.
- **Was keine Einstellung ist, bleibt in seinem Dialog:** was nur ein Werkzeug betrifft (z. B. Vorlagen eines Exports)
  und Datenpflege mit eigenem Speichern je Eintrag (z. B. das Adressbuch von PERMIO). Der Einstellungsdialog kopiert
  es nicht, sondern verweist darauf: ein kurzer Satz (`muted small-text`) und ein Knopf mit dem Objekt und „ …“
  (gleicher Aufbau wie `.einst-verweis`) („Adressbuch …“, `type="button"`, damit Enter nicht „Übernehmen“ auslöst).
  Der Dialog der App liegt dann als eigene Ebene über den Einstellungen (er steht im DOM nach der Titelleiste mit dem
  `EinstellungenHost`); Esc und Klick daneben schließen nur ihn, der Fokus kehrt auf den Knopf zurück. Was dort
  gespeichert wird, gilt sofort: „Übernehmen“ und „Abbrechen“ der Einstellungen betreffen es nicht, es zählt nicht als
  ungespeicherte Änderung der Seite, und ein offener Entwurf der Einstellungen bleibt erhalten. Ist der Speicherort
  nur lesbar, folgt der Dialog der App derselben Sperre (nur lesend, Grund sichtbar). Den eigenen Einstieg in der App
  (z. B. „Adressbuch …“ in „Mehr“, „Adressbuch öffnen …“ in der Projektkarte) behält die Datenpflege; der
  Knopf in den Einstellungen ist ein Verweis, kein doppelter Einstieg.

## Druckvorschau

- `.report-backdrop > .report` gilt als Dialog (Rolle, Name aus der ersten Überschrift, Fokus hinein, Tab bleibt
  drin).
- `.report-actions` ist eine eigene Zeile über dem Blatt und bleibt beim Blättern oben: Optionen links, Knöpfe rechts.
  Sie wird nie mitgedruckt. Hauptknopf (`.primary`) ist **„Drucken / PDF …“** (mit Auslassungspunkten, weil sich der
  Druckdialog öffnet), „Schließen“ ein normaler Knopf links davon.
- Der Ausdruck hat immer weißen Grund (base.css, `@media print`); Apps setzen ihn nicht selbst. Zahlenspalten in
  `.report-table` tragen `.num` an `th` und `td` und stehen rechtsbündig.
- Hülle, Bedienzeile, Esc, Klick daneben und Strg+P liefert `Druckansicht`, die Unterschriftszeilen `Unterschriften`
  (siehe „Bausteine“).

## Felder

- **Rechnen im Feld:** `NumberField` rechnet Ausdrücke wie „3,5\*2,4+1,2“ oder „(12-1,5)/2“ beim Übernehmen aus und
  rundet auf die Stellen des Felds; `rechnen={false}` schaltet es ab (Kennungen, Jahreszahlen).
- **In Tabellen** `zelle` (randlos, der Wert ist beim Fokussieren markiert), festgeschriebene Werte mit `nurLesen`: im
  Formular wie ein berechnetes Feld, in der Tabelle reiner Text ohne Tab-Stopp. Weist die App einen Wert ab, gibt
  `onChange` `false` zurück; das Feld zeigt dann wieder den gespeicherten.
- **Weitere Felder:** `TextField` mit `mehrzeilig` (jedes `textarea` sieht aus wie ein Feld), `DatumField`, `Angabe` für
  einen schreibgeschützten Wert neben Feldern.
- **Begonnene Eingabe:** Solange ein Feld noch nicht übernommen ist, meldet es `useEntwurf` – `useProjektApp` zählt das
  als ungespeichert.
- `NumberField` zeigt Zahlen mit Nachkommastellen gruppiert (45.000,00). Beim Fokussieren bleibt der Text
  unverändert (Cursor und Auswahl stimmen); Punkte vor dem Komma werden beim Lesen immer als Tausendertrenner
  verstanden, auch wenn nach dem Bearbeiten die Dreiergruppen nicht mehr stimmen. Ganze Zahlen (`digits={0}`) stehen
  ohne Punkte, weil „45.00“ dort mehrdeutig wäre.
- **Enter** übernimmt die Eingabe und verlässt das Feld, damit Strg+Z (Rückgängig der App), Entf und die Werkzeugtasten
  wieder der Arbeitsfläche gehören und nicht ins leere Rückgängig des Browsers gehen. In einem `<form>` wird danach
  über den Hauptknopf abgesendet (nicht, wenn er gesperrt ist). Weiter zum nächsten Feld mit Tab. **Esc** verwirft eine
  Eingabe; ohne Eingabe schließt Esc den Dialog.
- In `.toolbar` und `.report-actions` füllen Felder nicht die Zeile: Auswahllisten sind so breit wie ihr Inhalt,
  Textfelder haben die Standardbreite des Browsers (etwa 20 Zeichen; kürzer mit dem Attribut `size`), Regler 120px.
  Sonst füllen Felder ihre Spalte.
- **Fehler über mehrere Felder** (z. B. „Summe der Teilflächen > Grundstücksfläche“): die Meldung einmal neben die
  Felder (`.meldung.fehler` oder `.feld-meldung` mit `id`), an jedem betroffenen `NumberField`/`TextField`
  `ungueltig` und `fehlerId` setzen – das Feld wird rot markiert, `aria-invalid` und von der Meldung beschrieben. Die
  gemeinsame Meldung trägt `role="alert"` und erscheint erst, wenn der Fehler besteht.
- **Berechnete Felder** (`input.berechnet` bzw. `textarea.berechnet`, z. B. Summen): Der Wert folgt aus anderen Angaben.
  Das Feld ist schreibgeschützt (`readOnly`, nicht `disabled`), bleibt also fokussierbar, kopierbar und wird vorgelesen;
  Grund `--bg`, gestrichelter Rahmen, Schrift in Textfarbe. Auf `--bg` als Grund fehlte der Unterschied zur Fläche; das
  Feld steht deshalb in einer Karte oder einem Kasten auf `--panel`. Darunter steht die Herkunft (`.feld-herkunft` mit
  `.field-hint`; sie ersetzt den Hinweis unter dem Feld, z. B. „Summe aus Zeile 3 bis 5“, am Feld über
  `aria-describedby`); weicht der eingetragene Wert ab (etwa aus einer Datei), steht daneben ein Knopf `small` „Neu
  berechnen“. Abgrenzung: `.feld-wert` ist eine schreibgeschützte Angabe ohne Feld (Text neben Feldern), `.berechnet`
  ein Feld, dessen Wert sich ändern kann und das wie die anderen Felder in der Reihe steht (zu vorgegebenen Feldern mit
  derselben Klasse siehe den nächsten Punkt).
- **Von außen vorgegebene Felder** (im Vordruck gesperrt, z. B. von der Behörde auszufüllen) sind schreibgeschützt
  (`readOnly`, nicht `disabled`) und tragen ebenfalls `.berechnet` – die Klasse steht hier für die Gestalt „nicht
  einzutragen“, nicht für eine Berechnung –, darunter `.feld-herkunft` mit `.field-hint` (z. B. „Im Vordruck gesperrt“,
  am Feld über `aria-describedby`; in einer papiergetreuen Ansicht ohne Platz dafür steht die Herkunft im `title`).
  Kommen solche Felder gehäuft vor (Tabellen, Vordrucke) und wird ihr Inhalt für die Eingabe nicht gebraucht, sind sie
  kein Tab-Stopp (`tabIndex={-1}`, auch die Weiterschaltung mit Enter überspringt sie); sonst stünden Dutzende
  Tab-Stopps zwischen den Eingaben. Ein einzelnes vorgegebenes Feld außerhalb solcher Tabellen und Vordrucke bleibt
  Tab-Stopp; in Vordrucken (PERMIO) gilt das grundsätzlich, ohne zu zählen. Erreichbar sind sie per Klick und über
  Sprünge, die genau dieses Feld ansteuern (Prüfliste, Gliederung, Hinweis); dann werden sie samt Herkunft vorgelesen,
  im Lesemodus des Screenreaders ohnehin. Summenfelder, deren Wert die App selbst berechnet (bei Abweichung mit „Neu
  berechnen“), bleiben Tab-Stopps, weil sich ihr Wert mit den Eingaben ändert. Kästchen kennen kein `readOnly` und
  bleiben `disabled`; ein ganz gesperrtes Formular sperrt alle Felder mit `disabled`. `.feld-wert` ist kein Feld und nie
  fokussierbar.
- `.toggle` (Kästchen oder Optionsfeld mit Text): das Kästchen wird nie gestaucht; gesperrt (auch mit `aria-disabled`)
  ohne Zeiger und mit Text in `--muted` – statt der Deckkraft gesperrter Knöpfe, damit der Text lesbar bleibt; rechts
  hält es `--s2` Abstand (am Ende von `.karte-aktionen` keinen, dort schließt es bündig ab).
- **Feldraster** (`.feldraster`) für Formulare mit mehreren Angaben nebeneinander (Planangaben, Antragsdaten,
  Adressen):
  - Kinder: beschriftete Felder – `label` mit `.field-label` und genau einem Feld, `Field`, oder für schreibgeschützte
    Angaben ein `div` mit `.field-label` und `.feld-wert` (mittig zur Feldhöhe, mit `.num` rechtsbündig für Beträge samt
    der Beschriftung darüber, wie der Kopf einer Zahlenspalte; `.feld-wert` taugt auch außerhalb des Rasters für einen
    Wert neben Feldern). Die Beschriftung steht über dem Feld, darunter wahlweise `.field-hint` und `.feld-meldung`;
    weitere Elemente (Einheit, Knopf) lägen in der Spur des Felds übereinander und gehören mit dem Feld in eine Hülle.
    Ein `label.toggle` (Kästchen mit Text) steht in der Spur der Felder.
  - Spalten und Abstände: so viele Spalten, wie Platz ist (Mindestbreite 200px, abweichend über `--feld-min`, auch für
    eine schmale Seitenleiste statt fester Spaltenzahl); Felder füllen ihre Spalte und sind `--ctl-h` hoch. Mit
    `.fuellend` füllen wenige Felder die Breite (leere Spalten fallen zusammen, z. B. in einer aufziehbaren
    Seitenkarte); ohne bleibt ein einzelnes Feld in einer breiten Fläche so schmal wie eine Spalte. Ein Feld über die
    ganze Zeile (`-breit` oder `-zwei` in einem Raster mit nur einer Spalte) belegt alle Spalten, dann füllt `.fuellend`
    nicht – solche Felder gehören unter das Raster. Die Felder einer Zeile fluchten, auch wenn eine Beschriftung
    umbricht oder nur ein Feld einen Hinweis hat. `--s3` zwischen den Spalten, `--s2` zwischen den Zeilen und unter der
    letzten (darauf verlassen sich Behälter mit Rahmen oder Innenabstand). Steht das Raster in einem Behälter mit `gap`,
    der den Abstand selbst setzt, nimmt es `.buendig`: dann ohne Abstand unter der letzten Zeile (nicht als letztes Kind
    eines Rollbehälters ohne Innenabstand unten, sonst schnitte er den Fokusrahmen der letzten Felder ab – außer im
    Rumpf von `Karte buendig`, dort liegen die Fokusrahmen innen).
  - `.feldraster-breit` (bzw. `Field breite="breit"`) nimmt die ganze Zeile, z. B. für Textbereiche oder eine
    Knopfzeile. `.feldraster-zwei` (`breite="zwei"`) nimmt zwei Spalten, z. B. für Auswahlen mit langen Einträgen
    oder ein `label.toggle`, dessen Text in einer Spalte umbräche (ein ganzer Satz neben dem Kästchen nimmt
    `-breit`); passt nur eine Spalte, nimmt es die ganze Zeile. Das gilt für `--feld-min` bis 200px, wer mehr setzt,
    braucht eine eigene `@container feldraster`-Abfrage.
  - Mit `.feldraster-zwei` wird das Raster zum Container: Es braucht dann seine Breite vom Elternteil (in einem
    Flex-Elternteil `flex: 1` oder volle Breite), und Menüs (`MenueKnopf`) oder Dialoge (`Modal`) gehören nicht
    hinein, weil sie mit `position: fixed` am Raster statt am Fenster hingen.
  - Abgrenzung: `.field-row` ist eine feste Zeile ohne Umbruch, `.einst-feldzeile` ein Feld mit Knopf in einer Zeile,
    `.av-raster` ein Layout mit Breiten pro Feld.

## Umschalter

`.segment` für eine Wahl aus wenigen (Ansicht, Modus): Knöpfe direkt nebeneinander in einem Rahmen, der gewählte mit
`aria-pressed="true"` in Akzent-Tönung. Höhe 24px, in `.toolbar` und den Steuerzeilen (`.rollend-kopf`, `.karte-leiste`)
30px wie die übrigen Knöpfe dort; der Rahmen des Segments zählt mit (die Höhe kommt aus `min-height`, nicht aus dem
Innenabstand). Statt eigener Varianten je App (`.mv-umschalter`, `.ava-tabs`, `.view-switch`).

Als Registerleiste (Bereiche wechseln, der Inhalt darunter tauscht sich) mit `role="tablist"`, Knöpfen mit
`role="tab"` und `aria-selected`; `.segment` färbt `aria-selected="true"` wie `aria-pressed`. ←/→ wechseln zwischen den
Registern, Pos1/Ende springen zum ersten bzw. letzten; der Wechsel wirkt sofort (automatische Aktivierung). Nur das
gewählte Register liegt in der Tab-Reihenfolge (`tabIndex` 0, die übrigen -1).

```html
<div class="segment" role="group" aria-label="Ansicht">
  <button aria-pressed="true">Grundriss</button>
  <button aria-pressed="false">3D</button>
</div>
```

Register in der Leiste einer Karte (`leiste`) dürfen einen kurzen Namen haben: im Knopf `<span class="lang">` und
`<span class="kurz" aria-hidden="true">`. Ist die Inhaltsbreite der Kartenleiste (ohne ihren Innenabstand
`--karte-pad`) kleiner als 640px, zeigt das Register nur den kurzen Namen – gemessen an der Leiste, nicht am Fenster,
denn neben der Karte können Seitenkarten stehen. Viele Register brauchen eine höhere Schwelle: dann eine eigene Abfrage
`@container karte-leiste (max-width: …)` in der App. Außerhalb einer Kartenleiste bleibt der lange Name.

- Der kurze Name ist möglichst ein Wort oder der Anfang des langen („Angebote“ für „Angebote und Preisspiegel“).
- Der volle Name steht als `aria-label` am Register, damit Vorleseprogramme immer ihn hören. Ist der kurze Name eine
  Abkürzung, enthält das `aria-label` beide Formen („Leistungsverzeichnis (LV)“) – sonst reagiert die Sprachsteuerung
  nicht auf das, was zu sehen ist.
- Der volle Name steht auch im `title` (oder eine vorhandene Beschreibung im `title` beginnt mit ihm), damit ihn
  Mausnutzer erfahren, solange nur der kurze zu sehen ist.

```html
<div class="segment" role="tablist" aria-label="Bereiche des Gewerks">
  <button role="tab" aria-selected="true" tabindex="0" aria-label="Leistungsverzeichnis (LV)" title="Leistungsverzeichnis">
    <span class="lang">Leistungsverzeichnis</span><span class="kurz" aria-hidden="true">LV</span>
  </button>
  <button role="tab" aria-selected="false" tabindex="-1" aria-label="Angebote und Preisspiegel" title="Angebote und Preisspiegel">
    <span class="lang">Angebote und Preisspiegel</span><span class="kurz" aria-hidden="true">Angebote</span>
  </button>
</div>
```

Lange oder viele Werte (z. B. Antworten im Regelbaum von LEXIO) mit `.segment.senkrecht`: die Knöpfe untereinander,
linksbündig, Text darf umbrechen; die Wahl zeigt Tönung und eine Akzentlinie links, ohne halbfette Schrift (sonst
springt der Umbruch). Eine umbrechende Variante gibt es bewusst nicht – umbrechende Segmente lesen sich
treppenartig, und welcher Knopf zu welcher Zeile gehört, ist nicht mehr klar. Dient die Variante als Registerleiste
oder Auswahlgruppe, wechseln ↑/↓ statt ←/→ (`aria-orientation="vertical"`).

## Begriffe

- Befehle, die einen Dialog öffnen, enden auf „ …“ („Öffnen …“, „Excel …“); Befehle, die sofort wirken, nicht
  („Speichern“, „Neu“).
- Gleiches Verb überall: Werkzeugleiste „Öffnen …“, Einstieg „Datei öffnen …“ (mit Objekt, weil der Zusammenhang
  fehlt); „Neu“ bzw. „Neues Projekt“.
- Hinzufügen-Knöpfe und Platzhalter in Auswahllisten: siehe „Listen“.
- Ansicht auf den ganzen Inhalt bringen heißt überall „Einpassen“ (Symbol `einpassen`, Taste F, Pos1 zusätzlich) – nicht
  „Alles“ oder „Alles zeigen“ (`EinpassenKnopf`).
- Gründe für Gesperrtes sagen, was zu tun ist, und beginnen groß: „Erst Projekt öffnen“, „Erst ein Foto hinzufügen“ –
  nicht den Zustand („Kein Gebäude“). Gibt es etwas nur in der Desktop-App: „Nur in der Desktop-App“. Das gilt auch für den
  kurzen Grund im Menü (`hinweis`).
- Einzahl und Mehrzahl ausschreiben (`anzahl(3, 'Raum', 'Räume')`), nicht „Raum/Räume“ oder „Datei(en)“. Einheiten in der
  Beschriftung stehen in eckigen Klammern: „Breite [m]“.
- Maßstab eines Bildes heißt überall „mm/px“, nicht „mm je Pixel“.
- Anrede: möglichst unpersönlich („Erst Projekt öffnen“, „Datei wählen“), wo eine Anrede nötig ist „Sie“ und „Ihr“ – nie
  „du“. Das gilt auch für Fehlermeldungen und Rückfragen.
- Texte sagen, was zu tun ist, nicht was fehlt; was es nur in der Desktop-App gibt, steht als Fußnote darunter.
- Ordner im Dateimanager zeigen (`ordnerZeigen`): „Ordner öffnen“, Symbol `ordnerOffen` – nicht „Im Explorer öffnen“
  (hängt an Windows). Ist der Gegenstand nicht klar, mit Objekt: „Projektordner öffnen“.
- Programmnamen anderer Hersteller kommen in der Bedienung nicht vor – auch nicht in Hinweisen und Tooltips („aus dem
  CAD-Programm“, „im E-Mail-Programm“). Ausnahmen: Dateiformate heißen, wie man sie im Büro nennt und wiedererkennt –
  „PDF“, „Excel“, „Word“, „IFC“, „DWG“ („PDF-, Excel- und Word-Dokumente“, Befehl „Excel …“); eine Anleitung, die den
  Export aus einem bestimmten anderen Programm Schritt für Schritt erklärt, darf dieses nennen; ebenso ein Programm, das
  die App selbst startet oder voraussetzt (ATLAS: QGIS), und die Herkunft von Daten, die nur ein bestimmtes Programm
  liefert (ATLAS: Mails aus Outlook ziehen).

## Symbole

Gemeinsamer Satz in `ui/Symbol.tsx` (Raster 24, Linie 2, runde Enden, Farbe des Textes, Größe 1em):
`<Symbol name="lineal" />`. Ohne `titel` ist das Symbol dekorativ, dann trägt der Knopf den Namen (Text oder
`aria-label`); mit `titel` ist es ein benanntes Bild.

- Werkzeuge: `auswahl`, `polygon`, `rechteck`, `erkennen` (Fläche aus dem Plan), `lineal` (Messen), `kalibrieren`, `einpassen`, `raster`,
  `grenze` (Grundstücksgrenze mit Grenzpunkten), `ausrichten` (Unterlage auf einen Punkt schieben). Das Werkzeug
  `auswahl` (Taste V) heißt in jeder App „Auswählen“.
- Befehle: `speichern`, `drucken`, `export`, `kopie`, `einfuegen`, `muell`, `rueckgaengig`, `wiederholen`, `plus`,
  `suche`, `stift`, `neuLaden` (neu einlesen), `zahnrad` (einstellen), `stapel` (Duplizieren).
- Ausgaben, in jeder App gleich: PDF `formular`, Excel `tabelle`, Drucken `drucken` (auch der Hauptknopf, der die
  Druckvorschau öffnet); `export` für „Exportieren“.
- Entfernen als Symbolknopf in einer Zeile ist `schliessen` (`EntfernenKnopf`); `muell` steht in Menüs und an Knöpfen mit Text.
- Weitere Befehle: `uebertragen` (Werte in eine andere Stelle übernehmen), `extern` (in einem anderen Programm oder Fenster
  öffnen), `link` (zuordnen), `kette` (Felder verknüpft).
- Zustand: `haken` (trifft zu), `schliessen` (trifft nicht zu; als Knopf Schließen bzw. Entfernen), `frage` (offen,
  unbekannt), `warnung`, `info`, `auge`, `augeZu`, `stern`, `schloss` (gesperrt), `bedingung` (gilt nur unter einer
  Bedingung), `ziel` (Fundstelle, Sprungziel); `punkt` (gewählte Einfachauswahl im Menü).
- Gegenstände: `formular`, `tabelle`, `bild`, `karte`, `adressen`, `buero`, `gruppe`, `liste`; für Formulare und Pläne:
  `textfeld`, `kaestchen`, `kreuz`, `strich` (Linie, auch „kleiner“ beim Zoom).
- Navigation: `pfeilRechts`, `pfeilLinks`, `pfeilUnten`, `ordner`, `ordnerOffen`, `datei`, `verlauf` (zuletzt
  geöffnet); `menue` (drei Striche) nur für das
  Menü der Titelleiste (siehe „Titelleiste“).
- Listen: `einruecken`, `ausruecken` (Gliederungsebene), `nachOben`, `nachUnten` zum Umsortieren (statt ↑/↓ als Schriftzeichen), `griff` (Zeile ziehen); `mehr` (drei Punkte, Knopf mit `aria-label="Aktionen"` und `title`; auch „Mehr“ am Ende einer Werkzeugleiste) für
  Zeilenknöpfe „Aktionen“, die ein Menü öffnen – `pfeilUnten` bleibt dem Aufklapp-Pfeil an Knöpfen mit Text vorbehalten.

Neue Symbole kommen in diesen Satz, nicht in die App. Keine Emoji (📏 ✂ 🗑) und keine Schriftzeichen als Symbol.

## Menüs

`ui/Menue.tsx`: Kontextmenü mit `zeigeMenue(e, punkte, name)` im `onContextMenu`, Aufklappmenü mit `<MenueKnopf>`.
`name` benennt das Menü für Screenreader (z. B. „Projekt 2019-003“); der Aufklappknopf nimmt seinen eigenen Namen. Punkte
mit `text`, optional `symbol`, `hinweis` (rechts, z. B. der Grund einer Sperre), `tasten` (Tastenkürzel, siehe unten),
`haken` (Umschalter), `gewaehlt` (Einfachauswahl; nicht zusammen mit `haken`), `bild` (Bild statt Symbol, 16px, z. B. das Symbol einer App), `titel`, `gefahr`, `deaktiviert`, `unter` (Untermenü), Trenner mit `{ trenner: true }`.

- Tastatur: der erste Punkt hat den Fokus, ↑/↓ und Pos1/Ende wandern, → bzw. Enter öffnet ein Untermenü, ← führt
  zurück. Esc schließt nur das Menü (ein Dialog darunter bleibt offen), Tab schließt und gibt den Fokus an den
  Auslöser zurück.
- `MenueHost` steckt schon in der Titelleiste jeder App und in der Rahmen-App; nicht selbst einhängen.
- Gesperrte Punkte (`deaktiviert`) mit Grund im `hinweis` („Antrag eingereicht“), statt sie wegzulassen. Sie bleiben
  per Tastatur erreichbar (`aria-disabled`), damit der Grund vorgelesen wird, und führen nichts aus.
- Ohne Mausposition (Kontextmenütaste) erscheint das Menü am Auslöser.
- Gefahr-Punkte (Löschen) ans Ende, abgesetzt durch einen Trenner. Der Erstfokus liegt nie auf einem Gefahr-Punkt,
  sondern auf dem ersten bedienbaren anderen – Rechtsklick plus Enter löscht so nichts. Gibt es nur Gefahr-Punkte,
  liegt der Fokus auf dem Menü selbst; ↓ bzw. Pos1 erreichen den Punkt.
- Menüs liegen über Dialogen und Rückfragen; Schatten schwebender Flächen über `--schatten-schwebend`.
- Tastenkürzel in `tasten` in der Schreibweise deutscher Windows-Menüs: Strg, Umschalt, Alt, Entf, Einfg, Pos1, Ende,
  Bild↑/Bild↓, Pfeile als ↑ ↓ ← →, Buchstaben groß, verbunden mit „+“ ohne Leerzeichen („Strg+Umschalt+Z“),
  Alternativen mit „/“ („Entf / Rücktaste“). Sie stehen rechts und werden als `aria-keyshortcuts` vorgelesen (`tastenAria`), nicht als
  Teil des Namens. `hinweis` nicht mehr für Tastenkürzel verwenden.
- Umschalter im Menü (an/aus, z. B. „Raster zeigen“) mit `haken: true | false`: Der Punkt wird ein Kästchen
  (`menuitemcheckbox`, `aria-checked`) und zeigt den Haken anstelle des Symbols. Das Menü schließt nach dem Umschalten
  wie bei jedem Befehl. Mehrere Schalter, die man oft nacheinander umlegt (Ebenen, Spalten), gehören nicht ins Menü,
  sondern in eine Seitenleiste oder ein `.segment`.
- Einfachauswahl im Menü (eine Fassung, eine Zuordnung aus mehreren) mit `gewaehlt: true | false`: `menuitemradio`
  mit `aria-checked`, der gewählte Punkt zeigt `punkt` anstelle des Symbols. Haken nur für An/Aus.
- Eigene Öffner ohne `MenueKnopf` (z. B. Zeilenknopf „⋯“ mit `zeigeMenueAn`) tragen `aria-haspopup="menu"`; dann
  setzt das Menü `aria-expanded` am Öffner selbst. Wer den Zustand im Render braucht, nimmt `useMenueOffen(ref)`.
- Ein zweiter Klick auf den Öffner eines offenen Menüs schließt es (Knopf wie Zeilenknopf).
- `MenueKnopf` zeigt hinter dem Text den Aufklapp-Pfeil; reine Symbolknöpfe wie „Mehr“ (Symbol `mehr`) setzen
  `pfeil={false}` und tragen ihren Namen in `ariaLabel` und `title`. Passt ein Untermenü rechts nicht mehr ins
  Fenster, klappt es links neben dem Menü auf.

## Kopf- und Werkzeugleisten

„Datei“, „Speichern“, Rückgängig/Wiederholen und der Statustext kommen aus core (`dateiTeil`, `speichernTeil`,
`verlaufTeil`, `statusTeil`), die Tasten dazu aus `useDateiKuerzel` (siehe „Bausteine“) – Reihenfolge, Namen, Symbole
und Kürzel sind damit überall gleich: Strg+N, Strg+O, Strg+S, Strg+Umschalt+S, Strg+P, Strg+Z, Strg+Y bzw.
Strg+Umschalt+Z. Hinter Dialogen ruhen sie. Strg+S, Strg+O, Strg+N und Strg+P fängt `useDateiKuerzel` immer ab, auch wenn
die App gerade keine Aktion dafür hat – sonst speicherte, öffnete oder druckte der Browser die Oberfläche selbst.
„Speichern“ steht in jeder App mit einem speicherbaren Dokument in der Leiste und ist nie nur deshalb gesperrt, weil nichts
geändert ist.

Was sichtbar ist und was ins Menü gehört – für die Werkzeugleisten aller Apps; die Titelleiste regelt „Titelleiste“.

**Sichtbar bleibt**, was man im Arbeitsablauf ständig braucht: „Speichern“ (mit dem Punkt für ungespeicherte
Änderungen), Rückgängig/Wiederholen, die Werkzeuge der Zeichenfläche, der Haupt-Umschalter der App (Kosten | Mengen,
Foto | Entzerrt, BGF | Raum) und der Hauptknopf (`.primary`, z. B. „Flächenaufstellung …“, „Drucken / PDF …“).
**Knopfstufen:** In der Werkzeugleiste sind Knöpfe ruhig (ohne Rahmen und Fläche, beim Überfahren getönt); das aktive
Werkzeug (`.active` bzw. `aria-pressed`) zeigt die Akzent-Tönung mit einem Strich unten. Der Hauptknopf (`.primary`) ist
dort die Ausgabe der App in Bernstein – deshalb ist ein Knopf in einer Werkzeugleiste, der nichts ausgibt (Hinzufügen,
Prüfen), kein `.primary`, sondern ein Standardknopf. Außerhalb der Leiste bleiben Standardknöpfe mit Rahmen, `.primary` in der
Akzentfarbe (Hauptknopf eines Dialogs) und `.danger` für Gefahr. `.segment` behält seinen Rahmen. `.link` ist ein
Verweis im Text (ohne Rahmen und Fläche, `--accent-text`, immer dezent unterstrichen, beim Überfahren und Fokus voll) –
für Werte und Namen in Tabellen oder Sätzen, die etwas öffnen; ein eigenständiger Befehl bleibt ein Knopf (`.small`).

Richtwert: höchstens sieben, besser fünf Knöpfe bzw. Gruppen je Leiste; „Datei“ und „Speichern“ zählen mit, die
Werkzeuge als eine Gruppe, „Mehr“ nicht. Status- und Hinweismarken (Warnungen, Module) gehören nicht ins Menü – sie
bleiben sichtbar, solange sie etwas melden.

**Ins Menü** kommen seltene und einmalige Befehle: Import und Export, Vorlagen, Einstellungen, Protokoll, Hilfe,
Zurücksetzen, Sonderfunktionen. Feste Namen, in allen Apps gleich:

| Menü          | Inhalt                                                                                                                                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| „Datei“       | in jeder App: Neu, Öffnen …, Speichern unter …, Import … bzw. Aktualisieren (ohne „ …“, wenn es sofort wirkt), „Exportieren“ (Untermenü), Drucken … (in jeder App, die druckt; Strg+P), Trenner, „Einstellungen …“ (Strg+,) |
| „Exportieren“ | Untermenü in „Datei“ (Punkt mit `unter`, den Pfeil zeichnet das Menü – kein „▸“ im Text): Excel …, PDF …, CSV … – je mit Dialog (Ziel, bei Excel und PDF auch Vorlage); kein eigener Menüknopf in der Leiste                |
| „Ansicht“     | Schalter der Darstellung (`haken`: Raster, Beschriftung) und Einfachauswahl (`gewaehlt`)                                                                                                                                    |
| „Hinzufügen“  | Varianten eines Eintrags (siehe „Listen“); der häufigste bleibt daneben als eigener Knopf                                                                                                                                   |
| „Mehr“        | alles Übrige, als letztes Element der Leiste                                                                                                                                                                                |

- **„Einstellungen …“** steht in jeder App als letzter Punkt von „Datei“, hinter einem Trenner, mit `tasten: 'Strg+,'`
  (in keiner App anders belegt; das Kürzel wirkt auch ohne offenes Menü), und öffnet den app-übergreifenden
  Einstellungsdialog auf der Seite der App (siehe „Einstellungen“). In Arkly gilt Strg+, einmal: Ist ein App-Tab
  aktiv, öffnet es den Dialog auf der Seite dieser App, sonst auf „Allgemein“.
  Auch FABRIO hat diese durchgehende Werkzeugleiste mit „Datei“ und „Speichern“ (für das offene LV); die Leisten der
  Ansichten stehen darunter in ihren Karten.
- **Direkter Export:** Wo eine App eine eingestellte Vorlage und einen Zielordner hat (QUADRIO, TERRIO, NUMIO), steht
  in der Leiste der Knopf „Exportieren“ (Symbol `export`, ohne „ …“, weil er sofort wirkt). Er speichert mit der
  eingestellten Vorlage in den Berechnungsordner – als Excel, auf Wunsch zusätzlich als PDF. `title` nennt Ziel und
  Formate („Als Excel und PDF in ‹Ordner› speichern“); ob zusätzlich PDF entsteht, stellt die Seite der App im
  Einstellungsdialog ein.
  - Fehlt etwas (keine Vorlage, kein Berechnungsordner, Projekt noch nie gespeichert), ist der Knopf gesperrt
    (`aria-disabled`, damit er per Tastatur erreichbar bleibt und den Grund vorliest), der Grund steht im `title`; „Datei → Exportieren → Excel …“ bleibt möglich. Während des Exports ist er gesperrt.
  - Gibt es die Datei schon, fragt eine Rückfrage „‚Name.xlsx‘ ersetzen?“ bzw. „‚Name.xlsx‘ und ‚Name.pdf‘ ersetzen?“
    mit dem Satz „Die Datei gibt es schon in ‚Ordner‘.“ bzw. „Die Dateien …“ (Abbrechen | Ersetzen; „Ersetzen“ ist ein
    Gefahr-Knopf, Erstfokus und Enter auf „Abbrechen“, siehe „Dialoge“).
  - Danach meldet ein Hinweis (`zeigeHinweis`, siehe „Meldungen im Inhalt“) den Erfolg mit „Ordner öffnen“; hat die
    Vorlagenprüfung etwas gefunden, ist es derselbe Hinweis als `.meldung.warnung` mit dem Knopf „Prüfhinweise …“ (die
    Liste steht in einem `Modal`), und der Export ist trotzdem geschehen. Scheitert das Schreiben
    (z. B. Datei in Excel geöffnet), meldet ein Hinweis den Fehler.
  - Wer Vorlage oder Ziel wählen will, nimmt „Datei → Exportieren → Excel …“.
- Weitere sprechende Menünamen („Unterlage“, „Einrichtung“, „LV“) nur für eine Gruppe von mindestens drei
  zusammengehörigen Befehlen. Menüknöpfe zum selben Gegenstand zusammenlegen („Neues LV ▾“ und „LV ▾“ → „LV ▾“).
  Keine geteilten Knöpfe (Befehl plus Pfeil in einem): Hauptbefehl als Knopf, Varianten im Menü daneben – in einer
  Leiste etwa „Position“ (mit Symbol `plus`) und „Hinzufügen ▾“, außerhalb einer Leiste (`.button-row`) mit Verb
  „Position hinzufügen“ und „Weitere … ▾“ mit Kostenrisiko und Gliederung (siehe „Listen“).
- Menüknöpfe tragen Text und Aufklapp-Pfeil (`MenueKnopf`), „Mehr“ nur das Symbol `mehr` (`className="icon"`,
  `pfeil={false}`, `ariaLabel="Mehr"`, `title` „Mehr – weitere Befehle“); Größe siehe „Zielgrößen“.
- Schaltet ein Menü zwischen Ansichten um (ATLAS: „Einrichtung“ mit Struktur, Vorlagen, Einstellungen), zeigt der
  Menüknopf mit `.active`, dass eine seiner Ansichten offen ist, und nennt sie im Namen (`ariaLabel` und `title`
  „Einrichtung: Vorlagen“); im Menü ist sie `gewaehlt`.
- Reihenfolge im Menü: Schalter und Einfachauswahl, dann Befehle, Gefahr-Punkte (Zurücksetzen, Entfernen) am Ende
  hinter einem Trenner. Tastenkürzel in `tasten`, Punkte mit Dialog auf „ …“ (siehe „Menüs“ und „Begriffe“).
- Doppelte Einstiege vermeiden: Steht ein Befehl schon an naheliegender Stelle (Listenkopf, Seitenleiste), fällt sein
  Einstieg in der Leiste weg (NUMIO: Kennwertkatalog). „Einstellungen …“ steht nur in „Datei“, nicht zusätzlich im
  Menü der Titelleiste; das Farbschema nur im Menü der Titelleiste, nicht im Einstellungsdialog. Bewusste Ausnahmen:
  der Update-Punkt im Menü der Titelleiste (siehe „Titelleiste“) und in Arkly „Einstellungen …“ im Menü des Rahmens
  neben „Datei“ der App im Tab (Arkly hat kein eigenes „Datei“; Strg+, gilt einmal, siehe oben). Verweise aus den
  Einstellungen auf einen Dialog der App (Werkzeug, Datenpflege) zählen nicht als doppelter Einstieg (siehe
  „Einstellungen“).
  Bewusste Ausnahme ist auch „Datei → LV öffnen“ in FABRIO: Öffnen steht in jeder App unter „Datei“, die Auswahl im
  LV-Kopf bleibt als Schnellwahl im Gewerk. Neue LV (auch aus einer GAEB-Datei) legt man
  ebenfalls unter „Datei“ an; Ziel ist der Ordner des geöffneten Gewerks.
  Bewusste Ausnahme ist auch „Datei → Exportieren“: Jede Ausgabe in eine Datei (Excel, PDF, CSV) steht dort, auch wenn
  sie zugleich der Hauptknopf oder der Knopf „Exportieren“ in der Leiste ist – so findet man jede Ausgabe in jeder App
  an derselben Stelle. Der Knopf „Exportieren“ gibt ohne den Exportdialog mit der eingestellten Vorlage aus, der
  Menüpunkt öffnet den Dialog; ist der Hauptknopf selbst eine Ausgabe mit Dialog („Als PDF exportieren …“), führen beide
  zum selben Dialog, und sein Tastenkürzel steht auch am Menüpunkt (`tasten`). Dasselbe gilt für „Drucken …“ (Strg+P):
  Es steht in jeder App, die druckt, in „Datei“, auch wenn es der Hauptknopf ist (LEXIO: „Prüfprotokoll …“); beide öffnen
  dieselbe Druckvorschau. Drucken ist keine Ausgabe in eine Datei und bringt deshalb keinen Punkt unter „Exportieren“ mit;
  gibt eine App nichts in eine Datei aus, entfällt „Exportieren“ ganz (LEXIO).
- **Aufbau:** links „Datei“ und „Speichern“, in der Mitte die Werkzeuge bzw. Hauptschritte, rechts der Hauptknopf,
  zuletzt „Mehr“.
- **Zeilen:** Seltene Aktionen einer Tabellen- oder Listenzeile (FABRIO-Rechnung: Deckblatt, Mail an den Zahler)
  kommen in den Zeilenknopf „Aktionen“ (Symbol `mehr`, siehe „Menüs“ und „Listen“); häufige bleiben als Knopf.
- **Schmale Fenster:** Einträge mit Rang wandern nach ihrem Rang ins Menü „Mehr“ (Überlauf), statt nur auf Symbole zu
  schrumpfen. Dafür `Werkzeugleiste` (`ui/Werkzeugleiste.tsx`): `teile` in Leistenreihenfolge, je Eintrag `inhalt`
  (ein Knopf oder mehrere), `gruppe` (Trennstrich zum nächsten Eintrag), `menue` (dasselbe als Menüpunkt bzw.
  Punkte) und `rang` (höher = wandert früher); `{ abstand: true }` schiebt den Rest nach rechts; `mehr` liefert die
  festen Punkte des Menüs „Mehr“, `name` benennt die Leiste. Ohne `rang` oder `menue` bleibt ein Eintrag immer
  sichtbar – so der Hauptknopf und die Werkzeuge. Übergelaufene Einträge stehen in „Mehr“ oben, in ihrer Reihenfolge,
  getrennt von den festen Punkten; hatte ein übergelaufener Knopf den Fokus, bekommt ihn „Mehr“. Einträge
  behalten ihre Breite (`flex: none`) und wandern ins Menü, statt zu schrumpfen; ein Eintrag, der sich kürzen darf
  (Statustext), bekommt `kuerzbar` – er schrumpft bis auf eine Mindestbreite, der Text endet auf „…“; erst danach wandern Einträge
  mit Rang ins Menü. Reicht der Platz auch dann nicht, wenn alle Einträge mit Rang im Menü stehen, wird die Leiste
  kompakt (Klasse `.kompakt`): Knopftexte in `<span className="tb-text">` verschwinden, es bleiben die Symbole. `tb-text`
  nur in Knöpfen mit Symbol, und diese tragen den vollen Namen in `aria-label` und `title` (sonst hätten sie kompakt
  keinen Namen); reine Textknöpfe wie „Datei“ bekommen kein `tb-text`. Die Leiste bleibt kompakt, bis die volle
  Fassung wieder passt. Eigene Media-Queries für `.tb-text` braucht es dann nicht – anders als die Titelleiste, die
  keinen Überlauf hat und deshalb eine feste Grenze nutzt (siehe „Titelleiste“). Einträge ohne
  Rang (Werkzeuge, Hauptknopf) und „Mehr“ müssen bei der Mindestbreite des Fensters zusammen hineinpassen. Die Leiste nimmt die
  volle Breite ihres Elternelements (wächst oder schrumpft in einer Spalte aber nicht in der Höhe) und braucht keine eigene
  `.toolbar` darum; sie steht in einer Spalte (über der Arbeitsfläche) oder allein in einer Zeile.

```tsx
<Werkzeugleiste
  name="Werkzeugleiste"
  teile={[
    { id: 'datei', inhalt: <MenueKnopf punkte={dateiPunkte}>Datei</MenueKnopf> },
    { id: 'speichern', gruppe: true, inhalt: speichernKnopf },
    { id: 'werkzeuge', gruppe: true, inhalt: werkzeuge },
    { id: 'export', rang: 2, inhalt: exportKnopf, menue: { text: 'Exportieren', symbol: 'export', aktion: direktExportieren, deaktiviert: !bereit, hinweis: grund } },
    { id: 'ansicht', rang: 1, inhalt: <MenueKnopf punkte={ansichtPunkte}>Ansicht</MenueKnopf>, menue: { text: 'Ansicht', unter: ansichtPunkte() } },
    { abstand: true },
    { id: 'haupt', inhalt: <button className="primary">Flächenaufstellung …</button> },
  ]}
  mehr={() => [{ text: 'Vorlagen verwalten …', aktion: vorlagen }]}
/>
```

## Listen

- Hinzufügen-Knöpfe mit `<Symbol name="plus" />` und dem Gegenstand als Text, ohne „+“ als Schriftzeichen.
  Rechenzeichen in Summenzeilen („+ 19 % USt.“) sind keine Knöpfe und bleiben.
- Verb: Für Einträge einer Liste (Positionen, Punkte, Firmen, Merkmale) „hinzufügen“, nicht „neu“ oder „einfügen“.
  Eigenständige Gegenstände wie Projekt, Formular, Ordner oder Datei bleiben bei „Neu“ bzw. „anlegen“ (siehe
  „Begriffe“), ebenfalls mit Symbol `plus` („Neues Projekt anlegen …“).
- Leiste heißt in diesem Abschnitt nur: `.toolbar` und die Kopfzeile eines Abschnitts (`.section-head`) – in einer
  `.section-head` auch dann, wenn der Hinzufügen-Knopf dort der Hauptknopf (`.primary`) ist; in der Werkzeugleiste ist
  er ein Standardknopf (siehe „Knopfstufen“). Dort knapp nur der Gegenstand mit `title` der vollen Aktion, z. B.
  „Mangel“ mit `title` „Mangel hinzufügen“. App-eigene Kopfzeilen gelten nur als Leiste,
  wenn sie `.toolbar` bzw. `.section-head` tragen.
- Keine Leisten sind `.button-row`, `.dialog-buttons`, Seitenleisten und Tabellenzeilen – dort fehlt der Zusammenhang
  einer Werkzeugleiste, der den knappen Text erklärt: dort gleich mit Verb („Beteiligten hinzufügen“).
- Ein `aria-label` enthält den sichtbaren Text wörtlich (sonst trifft Sprachsteuerung den Knopf nicht); geht das nur
  mit Beugung, nur `title` setzen.
- Öffnet der Knopf einen Dialog oder eine Rückfrage, endet er auf „ …“ („Geschoss …“).
- In Auswahllisten (`<option>`) geht kein Symbol: dort als Platzhalter „Firma hinzufügen …“ – mit „ …“, weil die
  eigentliche Wahl erst folgt (Ausnahme zu „Begriffe“).
- Hinweistexte nennen den Knopf so, wie er heißt: „mit ‚Abschnitt‘ beginnen“.
- Ein Menüknopf, der verschiedene Einträge hinzufügt, heißt „Hinzufügen“ mit `<Symbol name="plus" />`; seine Punkte
  tragen nur den Gegenstand („Hinweis“, „Vorbemerkung“, „Aus Vorlage …“), ohne „+“ und ohne eigenes Symbol.
- Gliederungsebenen (einrücken, ausrücken) mit `einruecken` und `ausruecken` – nicht mit Schriftzeichen wie ⇤/⇥ und
  nicht mit `pfeilLinks`/`pfeilRechts`, die sich wie Zurück und Weiter lesen. Umsortieren mit `nachOben`/`nachUnten`,
  Zeilenaktionen mit `mehr`.
- Symbolknöpfe ohne Text (in Zeilen wie in Leisten) brauchen `aria-label` und `title` mit Gegenstand („Position
  einrücken“).

## Fläche und Karten

Das Layout aller Apps (Richtung C): Unter der Werkzeugleiste liegt eine ruhige **Fläche** (`--bg`); Seitenleisten,
Hauptbereich und Zeichenfläche stehen darauf als **Karten** mit weichem Schatten und 8 px Spalt (`--spalt`). Die
Werkzeugleiste liegt mit auf der Fläche (gleicher Grund, keine Linie). Bausteine in `ui/Karte.tsx`:

- `Flaeche` (`.flaeche`): Karten nebeneinander mit Spalt und Innenabstand `--spalt`; sie scrollt nie.
- `Karte` (`.karte`): Kopf, wahlweise Leiste, der Inhalt, der **in der Karte** scrollt, wahlweise eine feste Fußzeile
  (`fuss`, Summen).
  - **Kopf** (`.karte-kopf`): Überschrift `h2` in `--fs-l`, direkt dahinter `hilfe` für das „?“ (`HilfeKnopf`), rechts
    `aktionen` wie Umschalter oder „Hinzufügen“. In schmalen Karten rücken die Aktionen rechtsbündig in eine zweite
    Zeile; der Titel wird nie schmaler als sein längstes Wort samt „?“, das „?“ liegt also nie über dem Text. Ebenso
    bricht eine `.section-head` um, ihr Knopf bleibt rechts (mehrere Knöpfe dort in einem Element bündeln). Ein Titel
    aus einem sehr langen Wort würde in einer schmalen Seitenkarte abgeschnitten – Kartentitel kurz halten. Mit Titel
    ist die Karte ein benannter Bereich (`aria-labelledby` auf das `h2`); die Hilfe steht außerhalb des `h2` und gehört
    nicht zum Namen. Ohne sichtbaren Titel braucht die Karte `ariaLabel`. Ausnahme rollende Spalte: `ebene={3}` setzt
    die Überschrift als `h3`, `als="div"` macht die Karte zu keinem Bereich (dann wirkt auch `ariaLabel` nicht).
  - **Leiste** (`leiste`): Hat eine Ansicht eine eigene Werkzeugleiste, die zu breit für den Kopf ist (z. B. FABRIO je
    Ansicht), steht sie fest zwischen Kopf und Inhalt, im Grund der Karte, mit einer Linie zum scrollenden Inhalt; sie
    gehört damit zu ihrer Karte und steht nicht über der ganzen Fläche. Wechselt die Leiste mit der Ansicht, bekommt
    die `Werkzeugleiste` einen eigenen Namen (`name="Werkzeuge Rechnungen"`). Nur an `Karte`; die `ZeichenKarte` nutzt
    die Werkzeugleiste der App.
  - **Inhalt** (`.karte-rumpf`): beginnt und endet immer im Abstand des Rumpfs, gleich ob vorn ein `p`, eine Liste oder
    ein `h3` steht (Außenabstand des ersten und letzten Kindes entfällt). `buendig` lässt Tabellen und Listen bis an
    den Rand laufen; Fokusrahmen liegen dort innen. Breite Tabellen scrollen mit dem Inhalt der Karte, sie laufen nie
    aus ihr heraus. Der Rumpf ist positioniert: absolut gesetzte Elemente darin bleiben in seinem Rollbereich.
    Klappmenüs, Vorschlagslisten und Hinweise, die über die Karte hinausragen sollen, deshalb als Portal bzw. mit
    `position: fixed` ausführen.
  - **Vorschau** (`vorschau`, Druckvorschau, PDF-Seiten, Blatt): Der Rumpf ist bündig und hat den Grund der Fläche
    (`--bg`); darauf liegt das Blatt hell wie `.report`, auch im dunklen Schema (siehe „Farben“, feste Farben). Ein
    Leertext („Noch keine Seiten“) steht als `.muted` direkt im Rumpf (mit dem Innenabstand der Karte), nicht auf dem
    Blatt; auf dem Blatt gelten die Papierfarben, nie `--muted` oder andere Farben des Schemas.
  - **Abschnitte** (`abschnitte`): Bündelt eine Karte ohne Kopf mehrere Themen (z. B. Projekt, Geschosse, Flächen), je
    Thema ein `<section>` direkt im Rumpf mit `h2` (wie die Kopfüberschrift, `--fs-l`), Trennlinien bis an den Rand, in
    einer `.section-head` mit Knopf ohne eigenen Abstand.
  - **Maße:** Innenabstand waagerecht `--karte-pad` (14px, aus der gewählten Vorschau), Kopfhöhe `--karte-kopf-h` (ein
    Knopf in `--ctl-h` mit `--s2` darüber und darunter), Fußzeile in `--ctl-h`.
- `FlaechenSpalte` (`.flaechen-spalte`): mehrere Karten untereinander (z. B. „Geschoss“ über „Auswertung“), sie teilen
  sich die Höhe; `wachsend` lässt die Spalte die Restbreite nehmen. Eine kurze Karte unter einer langen bekommt
  `hoehe="inhalt"`: Sie ist so hoch wie ihr Inhalt (höchstens die halbe Spalte, darüber scrollt sie), die übrigen Karten
  teilen sich den Rest. Mehrere Inhaltskarten in einer Spalte sind erlaubt; die teilende Karte zeigt dann immer
  mindestens ihren Kopf und einige Zeilen (Mindesthöhe `--karte-kopf-h` + 6 × `--s4`), notfalls scrollen die
  Inhaltskarten (ihr Kopf bleibt stehen). `hoehe` wirkt nur in einer `FlaechenSpalte`, nicht in einer `BreitenLeiste`
  oder direkt auf der Fläche. Nur für Karten mit weitgehend festem Inhalt – wächst der Inhalt (Aufklappen, Bild lädt),
  springt die Höhe der Nachbarkarte mit.
- **Rollende Spalte** (`FlaechenSpalte wachsend rollend`): Die Spalte rollt als Ganzes, die Karten darin sind so hoch
  wie ihr Inhalt – für viele gleichartige Karten untereinander (z. B. die Abschnitte der Felderansicht von PERMIO). Die
  Spalte hat rundum `--s1` Luft, damit Kartenschatten und Fokusrahmen am Rand nicht abgeschnitten werden (`breite`
  bleibt die Breite der Karten; zum Ausgleich siehe „Ränder“). Solche Karten bekommen `ebene={3}` und
  `als="div"` (keine eigene Region – sonst entstünden Dutzende Bereiche); darüber steht ein sichtbares `h2`, das die
  Ansicht liefert (z. B. der Titel des Formulars als erste Karte mit normaler Ebene oder ein Kopf über der Spalte). Im
  Rumpf dieser Karten `h4`/`h5`; `abschnitte` (mit `h2`) und `hoehe` passen nicht dazu – `hoehe` wirkt in der rollenden
  Spalte nicht.
  - **Fester Kopf** (`.rollend-kopf`): Suche und Filter über den Karten bleiben beim Rollen oben. Der Kopf steht
    zuoberst in der Spalte – direkt oder im ersten Element (etwa einer Hülle mit begrenzter Breite) – und deckt den
    Innenabstand der Spalte mit dem Grund der Fläche ab, sonst liefe der Inhalt durch einen Streifen darüber (in einer
    Hülle über deren Breite – daneben liegt ohnehin kein Inhalt, solange die Karten in derselben Hülle stehen). Ein Kopf
    mit Suche ist ein benannter Suchbereich (`role="search"` mit `aria-label`). Was den Fokus bekommt, rollt nicht unter
    ihn (`scroll-padding-top`): `--rollend-kopf-h` ist die sichtbare Höhe des Kopfs plus Platz für den Fokusrahmen,
    Vorgabe eine Zeile Bedienelemente (`--ctl-h` + `--s2` + 2 × `--s1`). Ein höherer Kopf setzt den Wert selbst; bricht
    er in schmalen Fenstern um, setzt die App ihn je Umbruchstufe (Container- oder Media-Abfrage) oder lässt den Kopf
    nicht umbrechen. Hängt der Umbruch vom Inhalt ab (Filter, Trefferzahl, Breite der Seitenkarten), misst
    `useRollendKopf(ref)` den Kopf und setzt den Wert selbst (Höhe des Kopfs + `--s1`; ein fester Kopf je Spalte).
    Ebenen in den Karten (Aufklapplisten, Hinweise) bleiben unter dem Kopf; was über die Karte hinausragen soll, kommt
    wie überall als Portal (siehe „Inhalt“).
  - **Ränder:** Oben und seitlich reicht die Spalte um `--s1` in den Spalt, damit die Karten mit den Nachbarkarten
    fluchten; unten endet sie bündig mit ihnen. Die Rollleiste hat ihren Platz von Anfang an (`scrollbar-gutter`), die
    Breite springt also nicht, und sie liegt im Spalt zur Nachbarkarte rechts. Dieser Spalt ist deshalb um die Breite
    der Rollleiste breiter als `--spalt` – gewollt, denn die Breite der Rollleiste hängt vom System ab.
- `ZeichenKarte` (`.zeichen-karte`): Die Zeichenfläche füllt die Karte und bleibt hell (`.canvas`); Bedienhinweis,
  Koordinaten und Maßstab stehen in der Fußzeile der Karte, nicht über dem Plan: aus `fuss` oder, wenn sie tief in der
  Zeichenkomponente entstehen, über `ZeichenFussInhalt` (Portal in die Fußzeile der umgebenden Karte). „?“
  (`KuerzelKnopf`) steht direkt nach dem Bedienhinweis; sein Dialog hängt als Portal unter `.app`, nicht in der
  Fußzeile (sonst erbte er deren gedämpfte Schrift). Ohne Inhalt
  bleibt die Fußzeile unsichtbar; was über `ZeichenFussInhalt` kommt, bleibt deshalb dauerhaft eingehängt (Koordinaten
  außerhalb des Plans als „–“, nicht ausgehängt), sonst springt die Höhe der Zeichenfläche. Je Fußzeile möglichst nur
  eine Einhängung: mehrere stehen in der Reihenfolge des Einhängens. `als="main"`, wenn die Zeichenfläche der
  Hauptbereich der App ist – je Fenster nur ein `main`, die App legt dann kein eigenes `<main>` um die Fläche. Kopf wie
  bei `Karte` (`titel`, `aktionen`), meist ohne – die Werkzeuge stehen in der Werkzeugleiste.
- Seitenkarten mit ziehbarer Breite: `BreitenLeiste` mit einer `Karte` (oder `FlaechenSpalte`) als Kind; auf der Fläche
  liegt der Griff im Spalt (Linie beim Überfahren in voller Akzentfarbe, weil der Spalt sonst keinen Rand zeigt), und
  Innenabstand und Spalt zählen bei der Höchstbreite mit.
- **Hauptbereich:** Die Mitte ist `<main>`, damit Vorleseprogramme sie finden: `als="main"` an der wachsenden
  `FlaechenSpalte`, an einer `Karte` oder an der `ZeichenKarte` (Vorgabe `div` bzw. `section`; `aside` an
  `FlaechenSpalte` oder `Karte` für eine Nebenspalte oder -karte; `div` an einer `Karte` ohne eigene Region, siehe
  „Rollende Spalte“). Je Fenster nur ein `main`, und zwar an genau einem Element (Spalte oder Karte darin, nicht
  beides); die App legt dann kein eigenes `<main>` um die Fläche und setzt keine Bausteinklassen von Hand. Jedes `aside`
  braucht einen eigenen Namen (`Karte` über `titel` oder `ariaLabel`, `FlaechenSpalte` über `ariaLabel`). `main` und
  `aside` nicht ineinander schachteln: die Karten in der Mitte bleiben `section`, viele gleichartige Karten in einer
  rollenden Spalte `div` (siehe „Rollende Spalte“).
- **Schmale Fenster:** Die Fläche scrollt nie. Fehlt Platz, geben zuerst die Seitenkarten bis zu ihrer Mindestbreite
  (`--leiste-min`, 180px) nach, solange die Mitte (eine `Karte` direkt auf der Fläche oder eine wachsende Spalte) unter
  ihrer Wunschbreite `--karte-mitte-wunsch` (480px) bliebe; erst dann schrumpft die Mitte bis `--karte-mitte-min`
  (280px). Breiter ziehen lässt sich eine Seitenkarte auf der Fläche nur, solange der Mitte die Wunschbreite bleibt
  (oder `mitteMin`, wenn größer). Die gemerkte Breite bleibt und gilt wieder, sobald Platz ist. Das gilt auch für eine
  Seitenspalte (`FlaechenSpalte` ohne `wachsend`). Gibt eine `BreitenLeiste` ein eigenes `min` an, ist das zugleich ihre
  Untergrenze beim Nachgeben statt `--leiste-min` – auch nach unten, wenn es kleiner ist. Es gilt nur für die Leiste
  selbst: jede `.flaeche` setzt es zurück (`--leiste-eigen-min: initial`), sonst erbten Karten einer verschachtelten
  Fläche das `min` der äußeren Leiste. Die Mindestbreiten müssen in ein Fenster von 1000px passen: Seitenkarten plus
  `--karte-mitte-min` plus Innenabstand und Spalt der Fläche (2 × `--spalt` und ein `--spalt` je weitere Karte); passt
  es nicht, das `min` der Seitenkarten senken, nicht die Mitte. Darunter wird abgeschnitten – für Desktop-Fenster
  vertretbar.

Alle Apps stehen auf Karten; eigene Spalten-Layouts und feste Farben je App gibt es nicht mehr. Ausgenommen ist die
Rahmen-App Arkly: Sie hat keine Arbeitsfläche, sondern Tableiste und Startseite; ihre Seiten zeigen die Apps, die selbst
auf Karten stehen.

## Startseite

**Die Startseite ist in allen Apps derselbe Baustein; Apps liefern nur Daten in Slots.** Ohne geöffnetes Projekt bzw.
über „Projekte“ zeigt jede App die Projektübersicht aus core (`ui/ProjektUebersicht.tsx`, in den Apps mit
Projektdatei über `ProjektWahl`) bzw. den Einstieg `ProjektEinstieg` – keine eigene Startseite, keine eigene Startkarte.
`ui/startseite.test.ts` prüft, dass jede App den Baustein nutzt und keine App-CSS Klassen der Übersicht und des
Einstiegs (`.pa…`, `.pw…`) umgestaltet.

- **Übersicht:** eine `Karte` auf der `Flaeche`. Kopf: Überschrift „Projekte“, rechts die Knöpfe in fester Reihenfolge –
  „Zurück zu ‹Kürzel›“ (mit geöffnetem Projekt) bzw. „Schließen“, seltene weitere (`weitere`, z. B. „Leeres Projekt“,
  „Anderen Ordner …“), „Datei öffnen …“ (`dateiOeffnen`), rechts außen der Hauptknopf (`neu`; Vorgabe in der Rahmen-App
  „Neues Projekt anlegen …“ mit dem Assistenten von ATLAS, sonst z. B. „Neues Projekt“ ohne „…“, wenn es sofort
  anlegt). Darunter die feste Leiste (`leiste`): Suche, Sortierung, Statusfilter, rechts die Anzahl, „Neu einlesen“
  und „Quellen einstellen“. Im Inhalt „Angeheftet“ (Stern), „Zuletzt geöffnet“ (Verlauf) und je Quelle ein
  aufklappbarer Abschnitt mit Linie bis an den Kartenrand; Meldungen (`meldung`) stehen oben im Inhalt.
- **Kacheln:** Kürzel (`--fs-l`), Titel, Info und Zeit, darunter Marken (`marken`: Warnung, Hinweis, ok, neutral) und
  wahlweise eine Statuszeile (`status`: Punkt, Balken je Stufe, Text) – überall gleich, nur die Daten kommen aus der
  App. Rechtsklick öffnet das Kontextmenü (`kontextMenue`). Symbole aus dem gemeinsamen Satz, eines je Bedeutung. Die
  App-Farbe nur als Akzent (Fokus, aktive Kachel, Hauptknopf), nie als Fläche.
- **Einstieg und Leerzustand:** `ProjektEinstieg` – eine Karte mittig auf der Fläche. Titel ist immer der Name der App
  (`app`), darunter wofür sie da ist (aus `APP_NAMEN`), dann ein Satz der App (`text`, unpersönlich formuliert, z. B.
  „Ein Projekt … öffnen“). Die Knöpfe stehen wie im Kopf der Übersicht: „Schließen“ links, dann „Neues Projekt“,
  „Datei öffnen …“, „Projekt wählen …“, rechts außen der Hauptknopf (der erste vorhandene aus Stammordner wählen,
  Neues Projekt anlegen …, Projekt wählen, Datei öffnen, Neues Projekt). App-eigene Ergänzungen nur unter den
  Knöpfen (`children`, z. B. die Ampel-Legende von LEXIO) und als Fußnote; `als="main"`, wo der Einstieg der
  Hauptbereich ist.
- **Arkly:** Die Startseite der Rahmen-App folgt demselben Muster – eine Karte auf der Fläche, Hauptknopf „Neues Projekt
  anlegen …“ im Kopf, die Apps als Kacheln im selben Stil (Rahmen, Radius, Abstände, Hover) mit dem Symbol der App.

## Seitenleisten

`BreitenLeiste` (`ui/Leiste.tsx`) mit gemerkter, ziehbarer Breite. Der Griff sitzt am Rand zur Arbeitsfläche: links
stehende Leiste (Vorgabe) rechts, rechts stehende Leiste mit `seite="rechts"` links. Tastatur ←/→ bewegen den Griff,
Doppelklick setzt die Vorgabe. Keine eigenen Leisten-Komponenten je App. Auf einer `Flaeche` ist die Leiste eine
Seitenkarte (siehe „Fläche und Karten“).

## Meldungen im Inhalt

`.meldung` (neutral, leicht im Akzent getönt, damit sie sich von Eingabefeldern abhebt) mit `.ok`, `.warnung` oder
`.fehler` für Meldungen in Dialogen und Seitenleisten; `role="status"`
für Rückmeldungen, `role="alert"` für Fehler. `.warning` bleibt als Hinweis in Warnfarben.

**Rückmeldung nach „Speichern“:** Nach ausdrücklichem „Speichern“ oder „Speichern unter …“ (Knopf, Menü, Strg+S) meldet
jede App den Erfolg gleich über `gespeichertMelden()` – ein Hinweis „Gespeichert“ (siehe unten), der den vorigen ersetzt.
Ein eigener Text nur, wenn das nicht reicht („Gespeichert – keine Änderungen“); keine eigene Meldung in der Leiste. Nicht
gemeldet werden automatisches Speichern und ein Abbruch. Ein Fehler steht wie bisher als Fehlermeldung mit Grund.
Dieser Hinweis ist als einziger befristet, denn er kommt bei jedem Speichern, nennt nichts zum Nachlesen und stimmt nach
der nächsten Änderung nicht mehr: Er schließt nach 4 Sekunden – angehalten, solange Maus oder Fokus auf den Hinweisen
liegt – und sofort bei der nächsten Eingabe außerhalb (Mausklick oder Taste; Umschalttasten allein, gehaltene Tasten und
F6, das in den Hinweis führt, zählen nicht).

**Hinweis nach einer Aktion** (`zeigeHinweis`, z. B. „Gespeichert unter …“ nach dem direkten Export):

- **Aussehen:** unten rechts im Fenster, Abstand `var(--s4)` zum Rand und oberhalb einer Statusleiste, Breite
  höchstens `min(28rem, 100vw - 2 * var(--s4))`; eine App mit Statusleiste hebt ihn über `--hinweis-unten`.
  `.meldung.ok`, bei Warnungen `.meldung.warnung`, bei einem Fehler `.meldung.fehler`. Darin der Text (ein Pfad bricht
  um statt abzuschneiden), höchstens zwei Aktionen und ein Symbolknopf `schliessen` mit `aria-label`/`title` „Hinweis
  schließen“ (mindestens `--ctl-h-s`).
- **Aktionen:** nach dem Inhalt benannt, z. B. „Ordner öffnen“; „Prüfhinweise …“ erscheint nur, wenn es welche gibt,
  und öffnet die Liste in einem `Modal`; der Hinweis bleibt dabei stehen, damit der Dialog den Fokus an den Knopf
  zurückgeben kann und „Ordner öffnen“ erreichbar bleibt. Abschließende Aktionen wie „Ordner öffnen“ schließen ihn
  (`schliesst: true`).
- **Dauer:** Er hält nichts auf, nimmt keinen Fokus und verschwindet nicht von selbst (WCAG 2.2.1; einzige Ausnahme:
  „Gespeichert“ aus `gespeichertMelden()`, siehe „Rückmeldung nach ‚Speichern‘“). Er bleibt, bis man
  ihn schließt oder ein neuer Hinweis mit demselben Schlüssel (`id`, z. B. `'export'`) ihn ersetzt; der neue Text wird
  wieder angesagt.
- **Stapel:** Verschiedene Hinweise stapeln sich, der neueste unten. Ab dem vierten fällt der älteste weg, aber nie
  einer, in dem gerade der Fokus steht. Ist das Fenster zu niedrig, wird der Stapel in sich scrollbar; er verdeckt
  höchstens die untere rechte Ecke, nie das fokussierte Element (WCAG 2.4.11): Liegt es darunter, wird es per
  `scrollIntoView` über den Stapel geschoben, und geht das nicht, weicht der Stapel nach links unten aus. Der Stapel
  ist ein Bereich mit Namen (`role="region"`, `aria-label` „Hinweise“) und immer im DOM; darin sagen zwei stets
  vorhandene Live-Regionen jeden neuen Hinweis an (`role="status"`, bei einem Fehler `role="alert"`).
- **Tastatur:** F6 springt in den neuesten Hinweis (ohne Hinweis tut F6 nichts), F6 im Hinweis wieder zurück; Tab und
  Umschalt+Tab gehen durch die Knöpfe aller Hinweise des Stapels. Esc springt nur zurück an das zuvor fokussierte
  Element (ersatzweise den Hauptbereich) und schließt den Hinweis nicht – anders als in Dialogen und Menüs; zum
  Schließen dient der Knopf. Schließt man einen Hinweis mit Fokus, geht der Fokus an den nächsten Hinweis im Stapel,
  sonst zurück wie bei Esc. Ersetzt ein neuer Hinweis einen fokussierten, bleibt der Fokus im neuen. Hat eine App
  schon einen F6-Kreis zwischen ihren Bereichen (LEXIO), nimmt sie den Stapel mit `hinweisFokussieren()` als letzte
  Station auf (sie liefert `false`, wenn kein Hinweis da ist; dann wird die Station übersprungen); F6 im Hinweis geht
  dann im Kreis weiter zur ersten Station, nicht zurück an die Stelle davor.

Baustein: `ui/Hinweis.tsx` – `zeigeHinweis({ id, art, text, pfad, aktionen })` liefert die id, `schliesseHinweis(id)`
schließt ihn; der Stapel (`HinweisHost`) steckt in der Titelleiste, also in jeder App. Solange ein Dialog offen ist,
lässt er F6 und den Fokus in Ruhe. Während eine Aktion läuft, ist ihr Knopf mit `aria-disabled` gesperrt (er behält den
Fokus); scheitert sie, ersetzt ein Fehler-Hinweis den alten. Apps mit eigenem F6-Kreis rufen beim Start
`hinweisF6Eigen()` und nehmen den Stapel mit `hinweisFokussieren()` auf. `--hinweis-unten` (Vorgabe `0px`) hebt den
Stapel über eine Statusleiste. Texte nur für Vorleseprogramme tragen die gemeinsame Klasse `.nur-vorlesen`.

**Statuspunkt (Ampel):** `<span class="statuspunkt ok"></span> gilt` (bzw. `.warnung`, `.fehler`) – ein Punkt (10px,
Abstand zum Wort per Leerzeichen bzw. `gap: var(--s1)`) in
`--ok-punkt`, `--warn-punkt` oder `--fehler-punkt` mit dunklem Saum, immer neben dem Wort, nie allein (Gelb hat auf
hellem Grund nur 2,2 : 1). Dazu als Ring `.offen` (noch zu tun) und `.leer` (nicht betroffen, nicht geprüft). Der Text daneben in `--ok-text` usw. bzw. `--text`.

## Meldungen auf der Zeichenfläche

- `.canvas-message` ist eine Warnung oben mittig (Warnfarben).
- `.canvas-message.ok` (Erfolg) und `.canvas-message.info` (neutral, Text in `--text`) als weitere Varianten.
- `.canvas-message.leer` ist ein Leerzustand mittig auf der Fläche, neutral („Foto hinzufügen …“).
- `.canvas-message.im-fluss` steht in einer eigenen Zeile statt schwebend über der Fläche (`--radius-s`, ohne Schatten).
- Die Hand als Mauszeiger nur, wenn die Meldung per Klick schließt: `.canvas-message.klickbar` oder mit `title`.

## Titelleiste

Die Titelleiste steht in der Kachelfarbe der App (`--app`, siehe „App-Farbe“) mit heller Schrift; darin sind der
Fokusrahmen weiß, der Punkt für ungespeicherte Änderungen hellgelb, Update-Knopf und Warnung zum Speicherort Bernstein
mit dunkler Schrift und die Fehlermarke am Menüknopf mit weißem Saum. Dialoge, die aus der Leiste kommen (Update,
Berechnungsregeln), behalten die Farben des Schemas. Links Symbol und Name
der App, „Projekte“ und das geöffnete Projekt (mit dem Punkt ● für ungespeicherte Änderungen).
Rechts nur, was gerade zählt – Version bzw. Update, im Notbetrieb die Warnung zum Speicherort –, dann das Menü der
Titelleiste und die Fensterknöpfe. Das Menü heißt in den Apps „Darstellung und Hilfe“ (Symbol `menue`, drei Striche;
Name in `ariaLabel` und `title`), damit es sich vom „Mehr“ der Werkzeugleiste darunter unterscheidet; „Einstellungen …“
steht in „Datei“, nicht hier (siehe „Doppelte Einstiege vermeiden“). Es enthält, in dieser Reihenfolge: solange ein
Update bereitliegt „Update auf ‹Version› …“ mit Trenner (`updatePunkt`) – zusätzlich zur Anzeige rechts in der
Titelleiste, damit man es auch dort findet, wo die seltenen Befehle stehen (bewusste Ausnahme von „Doppelte Einstiege
vermeiden“); dann „Farbschema“ (aktuelle Wahl als Hinweis; Untermenü mit Auto/Hell/Dunkel als Einfachauswahl und, wenn
die App eine Zeichenfläche hat, dem Schalter „Zeichenfläche im dunklen Schema abdunkeln“ – `farbschemaPunkt`, Untermenü
`farbschemaPunkte`), im herausgelösten Fenster „Andocken“, Trenner, „Berechnungsregeln …“ (F1) und „Fehlerprotokoll …“.
Neue Fehler zählt eine Marke am Menüknopf, ebenso sein Name („Darstellung und Hilfe – 2 neue Fehler im Fehlerprotokoll“)
und der Hinweis am Punkt („2 neue“). Der Speicherort der Einstellungen steht im Einstellungsdialog (Seite „Allgemein“);
sichtbar in der Titelleiste bleibt nur die Warnung im Notbetrieb, sie öffnet den Dialog auf dieser Seite. Das Farbschema
bleibt nur hier (schneller Wechsel, keine Kopie im Dialog). Die Kopfleiste von Arkly hat kein „Datei“: Ihr Menü heißt
weiter „Einstellungen und Hilfe“ und beginnt nach dem Update-Punkt mit „Einstellungen …“ (Strg+,), dann Farbschema und
Fehlerprotokoll, ohne „Berechnungsregeln …“. Unter 960px Fensterbreite (feste Grenze, weil die Titelleiste keinen
Überlauf hat; die Werkzeugleiste regelt das selbst, siehe „Kopf- und Werkzeugleisten“) zeigen Knöpfe mit Symbol nur noch
das Symbol: Text in `<span className="titlebar-text">`, der Name bleibt über `aria-label`. Die Tableiste von Arkly zeigt
unter 1100px am Tab nur Symbol und Namen der App (das Projekt steht im Tooltip); eine Fläche zum Ziehen des Fensters
bleibt immer frei.

## Ungespeicherte Änderungen

Der Knopf „Speichern“ in der Werkzeugleiste bekommt bei ungespeicherten Änderungen die Klasse `ungespeichert`: ein
Punkt (8px, `--sel` mit Rand in `--text`) außen an der oberen rechten Ecke, der die Breite der Leiste nicht ändert.
Dazu sagt es der Knopf im `aria-label` („Speichern – ungespeicherte Änderungen“) und im `title`. Der Punkt ● hinter dem
Namen in der Titelleiste (`TitleBar`, Feld `dirty`) bleibt davon unberührt. Der Fenstertitel lautet
„• Projekt – APP“, der Punkt nur bei Änderungen (`useProjektApp`).

Findet die App beim Start einen Zwischenstand, während schon ein anderes Projekt offen ist, verwirft sie ihn nicht still:
`zwischenstandLaden` übergibt ihn an `abgelehnt` (Pflicht), und `zwischenstandAnbieten` fragt nach. Bis zur Antwort überschreibt die
Automatik ihn nicht. Vor Öffnen und Neu wartet die App mit `zwischenstandAbwarten()`, bis der alte Stand gelesen ist.

Vor einer Aktion, die das Projekt verlässt (Öffnen, Neu, Tab schließen, Beenden, Herauslösen oder Andocken, Neustart für
ein Update), fragt `aenderungenSpeichern` „Änderungen an ‚`Name`‘ speichern?“ (im Dialog mit einfachen Anführungszeichen
um den Namen) – in den Apps mit dem Projekt- oder Dateinamen, im Rahmen Arkly mit „`App – Projekt`“ – und bietet
Abbrechen | Nicht speichern | Speichern. „Nicht speichern“ ist hier bewusst kein Gefahr-Knopf; Erstfokus und Enter
liegen auf „Speichern“. Darunter steht eine Aussage, keine zweite Frage, die sagt, was ungespeichert ist: „`Gegenstand`
hat (bzw. haben) ungespeicherte Änderungen.“ – ein kurzer, ganzer Satz mit Punkt, der Gegenstand in Nutzersprache mit
Artikel („Das LV …“, „Das Formular …“, „Die Ordnerstruktur …“, „Die Angaben haben …“), ohne weitere Erklärung. Ohne
eigenen Satz gilt „Das Projekt hat ungespeicherte Änderungen.“ Hat die Aktion eine weitere Folge, darf ein Satz dazu
davorstehen (Herauslösen: „Beim Herauslösen startet die App neu.“). Meint „ungespeichert“ nur einen Teil des Projekts
(FABRIO: nur das LV), setzt die App den Satz an der `TitleBar` (Eigenschaft `ungespeichert`) und als dritten Parameter
ihrer eigenen Aufrufe von `aenderungenSpeichern(name, speichern, satz)`, damit alle ihre Wege gleich lauten.

Kann die App gerade nicht speichern (keine Speicherfunktion `onSpeichern` an der `TitleBar`, z. B. LEXIO ohne
Projektdatei), fragt `aenderungenVerwerfen` „Änderungen an ‚`Name`‘ verwerfen?“ mit Abbrechen | „Verwerfen und
`Verb`“. „Verwerfen …“ ist ein Gefahr-Knopf, Erstfokus und Enter liegen auf „Abbrechen“. Verb und Satz darunter (der
Verlust als Aussage) je Aktion:

| Aktion                                                  | Knopf                                                  | Satz darunter                                                                 |
| ------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Tab schließen                                           | „Verwerfen und schließen“                              | „Die Änderungen gehen beim Schließen verloren.“                               |
| Beenden                                                 | „Verwerfen und beenden“                                | „Die Änderungen gehen beim Beenden verloren.“                                 |
| Neustart (Update)                                       | „Verwerfen und neu starten“                            | „Die Änderungen gehen beim Neustart für das Update verloren.“                 |
| Herauslösen                                             | „Verwerfen und herauslösen“                            | „Beim Herauslösen startet die App neu, die Änderungen gehen verloren.“        |
| Andocken                                                | „Verwerfen und andocken“                               | „Beim Andocken startet die App neu, die Änderungen gehen verloren.“           |
| Öffnen, Neu (App)                                       | „Verwerfen und öffnen“ bzw. „Verwerfen und fortfahren“ | „Die Änderungen gehen verloren.“                                              |
| Einstellungen schließen (Esc, Abbrechen, Klick daneben) | „Verwerfen und schließen“                              | „Die Änderungen an den Einstellungen gehen verloren.“ (Name: „Einstellungen“) |

Geht beim Herauslösen oder Andocken nichts verloren (die App behält ungespeicherte Änderungen als Zwischenstand), fragt
sie nicht nach dem Speichern, sondern „`App` herauslösen?“ mit „Beim Herauslösen startet die App neu. Ungespeicherte
Änderungen bleiben als Zwischenstand erhalten.“ und Abbrechen | Herauslösen bzw. „`App` andocken?“ mit „Beim Andocken
startet die App neu. Ungespeicherte Änderungen bleiben als Zwischenstand erhalten.“ und Abbrechen | Andocken.
„Herauslösen“ bzw. „Andocken“ ist der Hauptknopf (Erstfokus, Enter). PERMIO erklärt dort zusätzlich, was mit Entwurf
und Dokumenten geschieht.

## Bausteine

Diese Muster gibt es fertig in core. Apps bauen sie nicht nach und gestalten sie nicht um; fehlt etwas, wird der
Baustein erweitert.

| Wofür                                       | Baustein (`packages/core/src/ui/`)                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Kopfleiste                                  | `dateiTeil`, `dateiMenue`, `speichernTeil`, `verlaufTeil`, `statusTeil` (`dateiMenue.tsx`)   |
| Start der App (main.tsx)                    | `appStarten.tsx`: `appStarten(App, vorher?)`                                                 |
| Tasten, Fenstertitel, Schutz beim Schließen | `useDateiKuerzel`, `useProjektApp` (Schließschutz ist Vorgabe)                               |
| nichts da                                   | `Leerzustand` (`aufFlaeche` über einer Zeichenfläche, `klein` in Listen)                     |
| wählbare Zeile in `.list`                   | `ListenEintrag` (`.list-btn`); `mehrfach`, wenn mehrere Zeilen gewählt sein können           |
| Wahl mit Titel und Erklärung                | `Auswahlkarten` (Breite über `--auswahlkarte-min`); `wert` `null`, solange nichts gewählt ist |
| Zeile entfernen                             | `EntfernenKnopf` (Name „… entfernen“, `gesperrt` mit Grund, `hinweis` zur Folge)             |
| Rückmeldung nach „Speichern“                | `gespeichertMelden(text?)`, befristet (siehe „Meldungen im Inhalt“)                          |
| Maßstab in der Fußzeile, Werkzeuggruppe     | `Massstabsleiste`, `.tb-werkzeuge`                                                           |
| Tastenkürzel der Zeichenfläche              | `KuerzelKnopf` (Knopf, Taste „?“ und Liste), in der Fußzeile direkt nach dem Bedienhinweis   |
| Ordner, Gliederung                          | `Baum`                                                                                       |
| 3D-Ansicht, Legende                         | `Ansicht3D`, `EinpassenKnopf`, `Legende` (`.canvas-controls`, `.legende`)                    |
| Ausdruck                                    | `Druckansicht`, `Unterschriften`, dazu `DruckKopf`                                           |
| Bericht nach dem Öffnen, Hinweise           | `Bericht`, `Hinweisliste` (`.hinweisliste`), `ZwischenstandHinweis`                          |
| Marke als Knopf, Umschalt-Chip              | `MarkenKnopf`, `Chip` (`an: 'mixed'` = gilt nur für einen Teil der Auswahl)                  |
| Fortschritt, Verteilung                     | `Balken`                                                                                     |
| Zoom einer Seitenansicht                    | `ZoomWahl`, `zoomPunkte`, `zoomSchritt`                                                      |
| Felder                                      | `NumberField`, `TextField`, `DatumField`, `Angabe` (siehe „Felder“)                          |
| Kästchen in eigener Zeile                   | `label.toggle.block`                                                                         |
| eine Zeile mit „…“                          | `.kuerzen` (voller Text im `title`)                                                          |
| Umsortieren                                 | `data-ziehen="quelle"`, `davor`, `danach`, `hinein` an der Zeile, Zeiger über `zeigerZiehen` |
| Papier im dunklen Schema                    | `.papier-hell` (helle Werte samt App-Akzent), Blattschatten `--schatten-blatt`               |
| Dateitypen                                  | `--typ-pdf`, `--typ-excel`, `--typ-word`, `--typ-ordner`, Schrift darauf `--on-typ`          |
| Schatten                                    | `--schatten-dialog`, `--schatten-schwebend`, `--schatten-leicht`, `--karte-schatten`         |

Ohne Oberfläche (`packages/core/src/`):

| Wofür                                      | Baustein                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Datum, Uhrzeit (Ortszeit, nie UTC)         | `datum.ts`: `heuteIso`, `datumText`, `datumZeit`, `zeitpunkt`, `jjmmtt`                  |
| Zahlen                                     | `format.ts`: `zahlText`, `prozentText`, `anzahl`, `dateigroesse`, `runden`, `parseNum`   |
| Pfade, Dateinamen                          | `platform/pfade.ts`: `dateiname`, `ordnerVon`, `verbinde`, `relativ`, `sichererName` …   |
| Rückgängig, Wiederholen, „ungespeichert“   | `verlauf.ts`: `verlauf`, `weichtAb`, `naechsterSchritt`                                  |
| Zwischenstand (IndexedDB)                  | `platform/zwischenstand.ts`: `zwischenspeicher`, `zwischenstandAutomatik`, `…Laden`, `…Abwarten` |
| Zwischenstand anbieten (mit Rückfrage)     | `ui/zwischenstandAnbieten.ts`: `zwischenstandAnbieten`                                   |
| Bytes als Base64                           | `base64.ts`: `bytesToBase64`, `base64ToBytes`                                            |
| Schutz beim Verlassen der Seite            | `platform/schliessenSchutz.ts`: `schliessenSchutz`, `useSchliessenSchutz`                |
| IFC aktualisieren                          | `platform/ifcAktualisieren.ts`: `ifcAktualisierenAblauf`                                 |
| Excel-Export (Dialog, Direktexport)        | `excel/anbindung.ts`: `excelAnbindung`, `zugehoerigkeit`                                 |
| PDF lesen, PDF-Seite als Bild              | `platform/pdfjs.ts`: `pdfOeffnen`, `pdfSeiteAlsBild`, `pdfSchliessen`                    |
| Text in selbst geschriebenen PDFs          | `dokumente/pdfText.ts`: `textBreite`, `zeilenUmbrechen`, `pdfZeichenkette`               |

**Kopfleiste einer Projekt-App.** Weggelassene Befehle erscheinen nicht, `gesperrt` nennt den Grund; „Speichern unter …“
zeigt nur die Desktop-App.

```tsx
const offen = useProjektApp({
  app: APP_NAMEN.kosten.name,
  name,
  geaendert,
  schutz,
  kuerzel: { neu, oeffnen, speichern, speichernUnter, drucken, rueckgaengig, wiederholen },
});

<Werkzeugleiste
  teile={[
    dateiTeil({
      neu: { aktion: neu },
      oeffnen: { aktion: oeffnen },
      speichernUnter: { aktion: speichernUnter, gesperrt: !projekt && 'Erst Projekt öffnen' },
      eigene: [{ text: 'IFC importieren …', symbol: 'stapel', aktion: ifc }],
      exportieren: exportUntermenue({ dialogOeffnen }),
    }),
    speichernTeil({ geaendert: offen, aktion: speichern, gesperrt: !projekt && 'Erst Projekt öffnen' }),
    verlaufTeil({ zurueck: rueckgaengig, vor: wiederholen, kannZurueck, kannVor }),
    ...statusTeil(vorgang),
  ]}
/>;
```

`schutz` richtet den Schutz beim Schließen ein: Es bekommt eine Abfrage „ungespeichert?“ und liefert die Abmeldung.

**Leerzustand und Liste.**

```tsx
<Leerzustand titel="Noch keine Räume" knoepfe={<button className="primary">Zum Grundriss</button>}>
  Räume im Grundriss zeichnen oder aus einem IFC-Modell übernehmen.
</Leerzustand>

<ul className="list">
  {raeume.map((r) => (
    <ListenEintrag key={r.id} aktiv={r.id === wahl} onWahl={() => setWahl(r.id)} zusatz={r.geschoss} aktionen={loeschen(r)}>
      {r.name}
    </ListenEintrag>
  ))}
</ul>
```

**Baum.** Offene Knoten und Auswahl hält die App. Tasten: ↑/↓, →/← öffnen und schließen, Pos1/Ende, Buchstaben springen,
Leertaste wählt, Enter führt `onAktion` aus, Alt+↑/↓ sortiert um; mit `mehrfach` dazu Strg, Umschalt und Strg+A. Kinder,
die erst beim Öffnen gelesen werden: `nachladbar`, solange `kinder` fehlt.

```tsx
<Baum
  name="Ablage"
  knoten={knoten}
  offen={offen}
  onOffen={umklappen}
  gewaehlt={wahl}
  onWahl={(ids) => setWahl(new Set(ids))}
  onMenue={(e, k) => zeigeMenue(e, punkte(k))}
  onTaste={(e, k) => e.key === 'Delete' && (loeschen(k), true)}
  ziehen={{ ziel: (quelle, ziel, lage) => darf(quelle, ziel, lage), ablegen: verschieben }}
/>
```

**3D-Ansicht und Druck.** `Ansicht3D` liefert Bedienleiste, „Einpassen“ (F, Pos1), Legende und Leerzustand; three.js
zeichnet in `flaeche`. `Druckansicht` legt sich selbst unter `.app`, `hoch` druckt hochkant.

```tsx
<Ansicht3D flaeche={hostRef} name="3D-Ansicht der Rauminhalte" onEinpassen={einpassen} steuerung={umschalter}
  legende={<Legende titel="Rauminhalt" einklappbar kurz={summe} eintraege={[{ farbe: FARBE.abzug, text: 'Abzug' }]} />}
  leer={!hatUmriss && <Leerzustand aufFlaeche titel="Noch keine BGF-Umrisse" />} />

<Druckansicht titel="Kostenaufstellung" onClose={zu} dateiname={{ datei, projektName, zusatz: 'Kosten' }}>
  <DruckKopf titel="Kostenaufstellung" project={projekt} />
  …
  <Unterschriften felder={['Ort, Datum', 'Entwurfsverfasser']} />
</Druckansicht>
```

**Bericht und Zwischenstand** stehen über der Fläche, direkt unter der Werkzeugleiste.

```tsx
{
  stand && <ZwischenstandHinweis stand={stand} datei={datei} onSpeichern={speichern} onVerwerfen={verwerfen} />;
}
{
  bericht && <Bericht titel="IFC-Import" zusammenfassung="12 Räume" zeilen={bericht.zeilen} warnung onSchliessen={zu} />;
}
```

## Drift-Prüfung

`ui/drift.test.ts` zählt in jeder App und in core, was am gemeinsamen Bausatz vorbei gebaut ist: feste Schriftgrade,
Abstände und Farben, umgerechnete Skalenwerte (`calc(var(--fs-xl) * 1.5)`; ganze Vielfache und Summen von `--s…` sind
erlaubt), Text mit Deckkraft unter 0,7 (statt `--muted`), tote Klassen, Regeln, die nur Kernklassen treffen, Regeln auf
`h2`–`h4` in jedem `.modal`, eigene Fassungen von `.field`, `.toggle` und Auswahlkarten (Kästchen im `label` mit eigener Klasse), `localStorage`/`indexedDB` ohne Kern-Helfer,
eigene Datei-Menüs, Tasten, Dialog-Abfragen, Druckhüllen, Fenstertitel und Schließschutz. Die Obergrenzen je App stehen
in `ui/drift/<app>.json` und **sinken nur**: Mehr Funde schlagen fehl, weniger auch – dann die Grenze mitsenken.

- Die Desktop-Hüllen hält `ui/tauriEinheit.test.ts` gleich: Fenster (`dragDropEnabled`), Rechte, CSP, Updater,
  Befehlsliste, Port und Start. Was nur eine App braucht, steht dort mit Begründung in `ABWEICHUNGEN`. Vite und Tests
  aller Apps richtet `packages/core/vite.gemeinsam.ts` ein (`viteApp(app, port, zusatz?)`).
- Eine neue Regel kommt erst dazu, wenn alle Apps sie halten: jede Regel gilt sofort überall mit Grenze 0.
- Alle Fundstellen einer App: `DRIFT_LISTE=grz npx vitest run --project core packages/core/src/ui/drift.test.ts`
- Grenzen auf den Bestand senken (hebt nie an): dieselbe Zeile mit `DRIFT_SENKEN=1`
- Was bleiben muss (Papier, Zeichenfläche, Klassen fremder Bibliotheken), steht als Eintrag in `ausnahmen` mit `regel`,
  `muster` (regulärer Ausdruck auf den Fund), wahlweise `datei` und einer Begründung in `grund`. Eine Ausnahme, auf die
  nichts mehr zutrifft, schlägt ebenfalls fehl.

## Richtig und falsch

| Richtig                                                                                                | Falsch                                                         |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Abstände und Schriftgrade aus der Skala (`var(--s2)`, `var(--fs-s)`)                                   | freie Werte wie `margin: 7px`, `font-size: 12.5px`             |
| Farben über Variablen (`var(--muted)`, `var(--warn-bg)`)                                               | feste Farben (`#888`, `orange`) in App-CSS                     |
| `:focus-visible` mit sichtbarem Rahmen                                                                 | `outline: none` ohne Ersatz                                    |
| Überschriften in Satzschreibung                                                                        | Versalien mit Sperrung (`text-transform: uppercase`)           |
| Symbole als SVG, mit `aria-label` am Knopf                                                             | Schriftzeichen wie ◐ ◂ 📏 als einziges Erkennungsmerkmal       |
| gemeinsame Klassen und Bausteine (`.field`, `.toolbar`, `Leerzustand`)                                 | App-eigene Kopien mit leicht anderen Abständen                 |
| `--sel-foto` mit hellem und dunklem Saum                                                               | Magenta-Linie allein auf dem Foto                              |
| Enter übernimmt und verlässt das Feld; Esc verwirft eine Eingabe, ohne Eingabe schließt Esc den Dialog | Esc muss zweimal gedrückt werden, um einen Dialog zu schließen |

## Was die Apps nachziehen

Je App eine Datei in [`docs/nachziehen/`](nachziehen/) (`quadrio.md`, `terrio.md`, `numio.md`, `atlas.md`,
`rectio.md`, `permio.md`, `fabrio.md`, `lexio.md`, `arkly.md`). Neue Punkte trägt das Designsystem dort ein, die App löscht erledigte
Punkte in ihrem eigenen PR (löschen, nicht abhaken). Diese Richtlinie ändert sich dafür nicht – so kommen sich
App-PRs und Designsystem nicht in die Quere.
