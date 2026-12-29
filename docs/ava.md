# FABRIO (AVA)

Die App **FABRIO** (`apps/ava`, eigene App mit eigenem Installer, auch als Tab in Arkly, der Rahmen-App) ist für
Ausschreibung, Vergabe, Abrechnung und Bauleitung da und ersetzt das LV-Programm des Büros: Leistungsverzeichnisse
anlegen und bearbeiten, Angebote prüfen, Preisspiegel, Vergabe, Nachträge, Rechnungsprüfung und Kostenkontrolle –
dazu Bauleitung mit Bautagebuch, Protokollen, Mängeln, Notizen, Beteiligten und Mailverlauf. Bis Version 0.4.0
hieß die App „AVA“; Einstellungen und Daten bleiben beim Update erhalten.

Grundsätze:

- **Das Originalprogramm bleibt das Backend, wenn es da ist.** LV-Dateien (`.aslv`) werden in ihrem Format gelesen
  und geschrieben; was die App nicht kennt, bleibt Byte für Byte erhalten, eine unveränderte Datei wird
  unverändert zurückgegeben. Ohne das Originalprogramm arbeitet die App mit ihrem **eigenen Format** (`.oalv`)
  und ist voll nutzbar.
- **Die Kostenkontrolle bleibt die Excel-Mappe des Büros.** Die App liest sie, führt sie mit den LV-Dateien und
  den Rechnungen im Auftragsordner zusammen und schreibt nur in einzelne Zellen – danach funktioniert die Mappe
  ohne die App und sieht aus wie vorher.
- **Metadaten aus der Projektdatei (`.oap`)**: Stammdaten (Projektnummer, Vorhaben, Bauherr, Bearbeiter) wie in
  allen Apps; die Angaben der App zum Projekt stehen im Abschnitt `ava`.
- **Ohne Programmnamen:** Die Oberfläche nennt kein anderes Programm („LV-Datei (.aslv)“; Dateiformate wie PDF, Excel,
  Word ausgenommen, siehe [design.md](design.md) „Begriffe“).
- **Alles einstellbar:** Ablagestruktur, Dateinamen der Rechnungen, Prüfvorgaben, Schlusstext, Scanordner,
  Mailvorlagen und LV-PDF (Stil, Bieterfelder) gelten für das ganze Büro (gemeinsamer Konfigurationsordner, Bereich `ava`) – die App
  funktioniert nicht nur mit der Struktur eines Büros. Büro, Anschrift, Logo, Briefbogen, Fußzeile und Umsatzsteuer kommen aus
  „Allgemein“ und gelten für alle Apps.

## Ablage im Projektordner

Vorgabe (alles unter Einstellungen › Pfade und Benennung änderbar):

| Ort | Inhalt |
|---|---|
| `Gewerke\<GEWERK>\` | ein Ordner je Gewerk, z. B. `G08 Fenster` (Kennung G + Nummer, dann die Bezeichnung) – darin die LV-Dateien |
| `Gewerke\<GEWERK>\Auftrag\` | vergebene Aufträge, Nachträge, Rechnungen (PDF) |
| `Gewerke\<GEWERK>\Korrespondenz\` | Mailverkehr des Gewerks (`.msg`, `.eml`) |
| `…\Archiv`, `…\_archiv` | alte Fassungen – im Gewerk und im Auftragsordner; ihr Inhalt zählt als alt |
| Kostenkontrolle | Excel mit „Kostenkontrolle“ im Namen, irgendwo im Projekt (bis vier Ebenen); „AKTUELL“ im Namen geht vor, dann das jüngste Datum im Namen (JJMMTT), dann die zuletzt geänderte. Je Projekt lässt sich eine andere wählen (Kostenübersicht). |
| `Bauleitung\` | abgelegte PDFs: `Bautagebuch\`, `Protokolle\`, `Mängel\` |

Die Gewerkkennungen werden vereinheitlicht: „G08“, „G8“, „G 8“ und „G1 “ (mit Leerzeichen) sind dasselbe
Gewerk – in Ordnern, Blattnamen und der Rechnungsliste. Auftrags- und Mailordner dürfen mehrteilig sein
(`Auftrag\Rechnungen`); leer heißt: direkt im Gewerkordner.

## Bedienung

- **Projektwahl** wie in allen Apps (Projektübersicht aus den Stammordnern, zuletzt geöffnet); sie liegt über der App, das
  offene Projekt bleibt dahinter stehen. In Arkly öffnet auch ein Doppelklick auf eine
  LV-Datei (`.aslv`, `.oalv`) im Projektbrowser von ATLAS das LV hier: FABRIO öffnet dazu das Projekt (bei
  ungespeicherten Änderungen mit Rückfrage) und wechselt zum Gewerk; LV-Dateien außerhalb der Gewerkeordner meldet es. Gelesen werden
  nur die Ordnerliste, die Kostenkontrolle und die Projektdatei; LV-Dateien erst beim Öffnen. „Datei → Aktualisieren“
  liest neu ein – und automatisch, wenn das Fenster wieder in den Vordergrund kommt.
- **Schließen in Arkly** (Fenster, Tab, Andocken, Herauslösen, Update-Neustart): FABRIO übernimmt vorher die gerade
  laufende Eingabe und wartet auf laufendes Speichern: Projektdatei (auch Stammdaten), Kostenkontrolle, LV (auch neu
  angelegt), Rechnungsablauf, PDF-Ablage und Mailentwürfe der Bauleitung, Vorlagetexte (`vorDemSchliessen`, höchstens
  5 s; `schreibend` und `ausstehendesSchreibenAbwarten` in `schreiben.ts`). Es wird dabei nichts doppelt geschrieben.
  Scheitert dabei ein Speichern, meldet FABRIO „nicht gespeichert“ (Grund im Protokoll) und Arkly fragt nach, statt
  still zu schließen. Ungespeicherte LV-Änderungen sind kein Schreibfehler: FABRIO meldet sie über die Titelleiste als
  geändert (•), Arkly fragt vorher „Änderungen an ‚FABRIO – …‘ speichern?“ und lässt auf *Speichern* das LV speichern
  (bei .aslv mit der Nachfrage, welche Angaben verloren gingen). Bei offenem LV zählt schon eine begonnene Eingabe als
  Änderung (Zahl- und Textfelder, Langtext), auch wenn der Cursor noch darin steht; *Speichern* übernimmt sie mit. Das
  gilt dann auch für Felder außerhalb des LV (Stammdaten, Bauleitung): Arkly fragt nach, obwohl diese Felder sich beim
  Verlassen selbst speichern – verloren geht dabei nichts. Ohne offenes LV übernimmt FABRIO eine laufende Eingabe vor
  dem Schließen und speichert sie.
- **Aufbau** (design.md „Fläche und Karten“): Unter der Titelleiste die Werkzeugleiste der App mit „Datei“ und
  „Speichern“ und dahinter der Laufanzeige (wie in allen Apps), darunter auf der Fläche die Navigation als Seitenkarte
  und die Ansicht als Karten mit Kartenkopf; jede Karte scrollt für sich, Werkzeugleisten stehen fest unter dem
  Kartenkopf. Bautagebuch und Protokolle zeigen links die Liste, rechts den Bericht; der Rechnungseingang Scans,
  Vorschau und Zuordnung als drei Karten (Listen in der Breite ziehbar).
- **Navigation** (links, Breite ziehbar): Kostenübersicht, Kosten nach DIN 276, Rechnungen, Rechnungseingang; die **Gewerke** aus
  Ordnern, Kostenkontrolle und Prüfungen (Zahl der LV-Dateien, wenn es mehr als eine gibt); **Bauleitung**
  (Objektüberwachung nach HOAI Leistungsphase 8); Einstellungen (Strg+,). Die Einträge sind Knöpfe: mit Tab
  erreichbar, Enter öffnet, der aktive Bereich ist für Screenreader markiert.
- **Kostenübersicht:** je Gewerk Kostenschätzung, Kostenanschlag (Aufträge), Abweichung Kostenanschlag zu
  Kostenschätzung (nur für vergebene Gewerke – ein Gewerk ohne Auftrag erscheint nicht als Einsparung),
  **Zahlungsfreigaben** (Summe der geprüften Freigaben, nach Einbehalt, Umlagen und Skonto), offen (rot, wenn mehr
  freigegeben als beauftragt) und ein Balken „freigegeben“; Kennzahlen oben („noch auszuzahlen“), darunter die
  **Hinweise** (siehe Abrechnung). Ein Klick auf die Zeile (oder Enter bzw. Leertaste) führt zu den Rechnungen des Gewerks, der
  Knopf mit der Kennung öffnet das Gewerk. „Kostenkontrolle öffnen“ im Kopf öffnet die Excel-Datei mit dem
  Standardprogramm.
- **Kosten nach DIN 276** (`abrechnung/kostengruppen.ts`, `components/Kostengruppen.tsx`): Kostenverfolgung über
  alle aktuellen LV-Dateien des Projekts (ohne Archiv; das offene LV mit ungespeicherten Änderungen), gegliedert nach
  Kostengruppen in 1., 2. und 3. Ebene (umschaltbar), netto oder brutto (je LV mit dessen Umsatzsteuer). Spalten:
  - **Kostenberechnung** – Mittelwert der Bandbreite aus einem in NUMIO festgehaltenen Stand derselben Projektdatei
    (`kosten.staende`, 1. und 2. Ebene, **ohne Kostenrisiken**, die DIN 276 gesondert ausweist). Vorgeschlagen wird die
    jüngste Kostenberechnung, sonst die jüngste Kostenschätzung, sonst der jüngste übrige Stand; die Spalte heißt nach
    der Stufe des gewählten Stands (Kostenvoranschlag bzw. -anschlag mit „(Stand)“). Brutto im Verhältnis
    brutto/netto des Stands. Ohne Stand entfallen die Vergleichsspalten.
  - **Voranschlag** (Kostenvoranschlag) – Kostenansatz der Positionen, die in die Summe zählen (ohne Bedarfs- und
    Wahlpositionen, ohne Nachtragspositionen).
  - **Anschlag** (Kostenanschlag) – Auftragswert des beauftragten Bieters nach Nachlass, dazu beauftragte Nachträge
    wie auf dem Tab „Auftrag und Nachträge“: ohne Nachlass, ein von Hand eingetragener Nachtragsbetrag geht der Summe seiner
    Positionen vor (ein Nachtrag nur mit Betrag zählt zur Kostengruppe des Gewerks). Ob der Nachlass auch für Nachtragspreise gilt,
    regelt der Vertrag; die App rechnet einheitlich ohne. Ist eine verhandelte
    Auftragssumme vermerkt, werden die Positionen des Hauptauftrags im Verhältnis zur gerechneten Summe angepasst.
  - **Abgerechnet** – Aufmaß bis zur Schlussrechnung, sonst bis zum letzten Abrechnungsstand, zu denselben Preisen
    wie der Anschlag (Nachlass bzw. verhandelte Summe).
  - **Prognose** – je Position der Auftragswert (solange das LV nicht vergeben ist der Kostenansatz), mindestens aber
    das Abgerechnete (Mehrmengen); abgerechnete Bedarfs- und Wahlpositionen zählen mit ihrem Auftragswert, eine
    Grundposition, deren Wahlposition abgerechnet ist, entfällt; mit Schlussrechnung das Abgerechnete (Nachträge nur mit
    Betrag bleiben mit ihrem Betrag stehen, sie haben keine Aufmaßzeilen). **Gruppen
    ohne LV** (noch nicht ausgeschrieben, z. B. KG 700) werden aus dem Stand fortgeschrieben: Sie tragen den
    Vergleichswert als Prognose, die Marke „kein LV“ und keine Abweichung – sonst erschienen sie als Einsparung.
    Ebenso in der 2. Ebene: Gibt es zu KG 440 ein LV, zu KG 410 nicht, geht KG 410 mit dem Stand in die Prognose der
    KG 400 ein. Hält der Stand eine Gruppe nur in der 1. Ebene fest, lässt sich das nicht trennen; die Abweichung
    erhält dann ein Sternchen mit Hinweis.
  - **Abweichung** – Prognose minus Vergleichswert in Euro und Prozent; die Summe im Fuß vergleicht die ganze
    Prognose (mit den fortgeschriebenen Gruppen) mit dem ganzen Stand.

  Die Kostengruppe kommt von der Position, sonst vom Gewerk (Feld „Kostengruppe (DIN 276)“ auf dem Tab „Auftrag und Nachträge“, mit
  Vorschlagsliste und Fehlermeldung bei ungültiger Angabe); gelesen werden die ersten drei Ziffern („345
  Innenwandbekleidungen“, „330.1“). Positionen ohne Kostengruppe stehen in einer eigenen Zeile, darüber ein Hinweis,
  wo sie einzutragen ist; gibt es zugleich fortgeschriebene Gruppen, heißt die Abweichung im Fuß „unsicher“ (die
  Positionen könnten zu einer solchen Gruppe gehören und doppelt zählen). Der Fuß nennt außerdem die LV ohne vermerkten Auftrag. Die Namen der Kostengruppen teilen
  sich FABRIO und NUMIO (`packages/core/src/din276.ts`).

### Gewerk

Eine Karte je Tab: im Kartenkopf Kennung und Bezeichnung, darunter die Tabs mit Auftragnehmer und Ordner, darunter
die Werkzeugleiste des Tabs. Auf den Tabs Leistungsverzeichnis, Angebote, Auftrag und Aufmaß rechts im Kartenkopf der
**LV-Kopf**: die LV-Dateien des Gewerks (aktuelle zuerst, Archiv gekennzeichnet; Format im Tooltip),
ein Menü „LV ▾“ mit den Befehlen für das ganze offene LV (LV-Eigenschaften, Neu nummerieren, Vorlagetexte). Neue LV (leer oder
aus einer GAEB-Datei X81–X86), Exportieren und Drucken stehen unter „Datei“. „Speichern“ steht wie in allen Apps links oben neben
„Datei“ (Strg+S; übernimmt auch die gerade laufende Eingabe; bei ungespeicherten Änderungen mit Punkt am Knopf und im
Namen „Speichern – ungespeicherte Änderungen“; danach kurz der Hinweis „Gespeichert“; ohne offenes LV gesperrt – alles andere speichert FABRIO beim Verlassen
des Felds). Beim Betreten öffnet sich das aktuellste LV. Wer mit ungespeicherten Änderungen das Gewerk
oder Projekt wechselt, wird gefragt. Die Tabs lassen sich mit ←/→ wechseln; bei schmalem Fenster tragen sie
kurze Namen (LV, Angebote, Auftrag, Aufmaß, Rechnungen, Dateien).

Was eine LV-Datei (.aslv) nicht aufnehmen kann – Auftragsdatum, Bieter gewertet/ausgeschlossen,
Angebotsdatum, Preisanteile, Grund-, Wahl- und Zulagepositionen –, ist bei einer .aslv gesperrt und mit dem
Hinweis „wird in LV-Dateien (.aslv) nicht gespeichert – im eigenen Format (.oalv) möglich“ gekennzeichnet.
Nachträge (Nummer, Bezeichnung, Datum, Status, Betrag) einer .aslv stehen in der Projektdatei (`ava.nachtraege`)
und kommen beim Öffnen wieder ins LV; ihre Positionen stehen in der LV-Datei. Angaben zur Vergabe und Nachträge einer
umbenannten oder verschobenen LV-Datei meldet FABRIO wie beim Aufmaß und bietet „Diesem LV zuordnen“ an
(`lv/verwaist.ts`). Beim Speichern einer .aslv bleibt der Dateiwert jeder Angabe stehen, die sich nicht geändert hat.
Die Projektdatei wird vor der LV-Datei geschrieben; bis die LV-Datei steht, trägt der Eintrag den Vermerk `schwebend`
mit dem Stand davor und den Auftragssummen davor und danach. Scheitert das Schreiben der LV-Datei, gilt beim nächsten Öffnen der
Stand, der zu ihr passt – auch wenn ein anderes Programm sie inzwischen noch einmal gespeichert hat. Speichert ein anderer Rechner
mit älterem LV-Inhalt dazwischen nur Nachträge, bleibt der Vermerk stehen, bis sie in der LV-Datei stehen.

**Nachträge auf zwei Rechnern** (`nachtraegeAbgleichen` in `lv/vertrag.ts`): Ändert ein Kollege nur einen Nachtrag, bleibt die
LV-Datei gleich. FABRIO gleicht deshalb beim Öffnen, beim Speichern und nach jedem Lesen der Projektdatei je Nummer mit deren frischem Stand
ab: Änderungen an verschiedenen Nachträgen kommen zusammen (auch „beauftragt“ auf beiden Rechnern), unveränderte Nachträge
folgen der Projektdatei, ohne dass das LV als geändert gilt. Haben beide denselben Nachtrag verschieden geändert, wird nichts gespeichert:
FABRIO meldet die Nummer und zeigt den Stand des anderen Rechners, „Rückgängig“ holt den eigenen zurück. Hat ein anderer die
LV-Datei selbst inhaltlich geändert, lässt sich ein geändertes LV weiterhin erst nach dem Neueinlesen speichern.

**Zwischenspeicher nach Absturz:** Hat ein LV ungespeicherte Änderungen, sichert FABRIO drei Sekunden nach der
letzten Änderung den Stand im Speicher des Programms auf diesem Rechner (IndexedDB, je LV-Datei ein Eintrag; nicht in
der Konfiguration, nicht im gemeinsamen Ordner, nicht im Projekt, `zwischenspeicher.ts`). Lässt er sich nicht
schreiben (z. B. Speicher voll), wird ein älterer Stand derselben Datei gelöscht statt später veraltet angeboten. Öffnet man die Datei
wieder und der Zwischenstand weicht von ihr ab, steht über dem LV „Ungespeicherte Änderungen vom … gefunden“ mit
„Wiederherstellen“ (ungespeichert, Rückgängig führt zum Stand der Datei; wurde die Datei inzwischen anders
gespeichert, sagt der Hinweis das; Nachträge, die ein Kollege seitdem geändert hat, bleiben) und „Verwerfen“ (mit Rückfrage). Bis zu dieser Entscheidung wird der gefundene Stand weder überschrieben noch gelöscht. Speichern, Zurücknehmen bis zum Stand der Datei
sowie Schließen, Wechseln des LV oder des Projekts ohne Speichern löschen den Zwischenstand. Wird das Fenster ohne
Speichern geschlossen, bietet FABRIO ihn beim nächsten Öffnen noch einmal an.

**Leistungsverzeichnis**

- Tabelle der Gliederung: Abschnitte (mit Summe des Kostenansatzes), Positionen, Hinweise und Vorbemerkungen;
  volle OZ nach der OZ-Maske („02.0010“). Menge, Einheit (Vorschläge; „h“ macht die Position zur
  Stundenlohnarbeit) und Einheitspreis des Kostenansatzes lassen sich direkt in der Tabelle ändern (deutsche
  Schreibweise, ungültige Eingaben bleiben rot stehen; übernommen beim Verlassen bzw. mit Enter, Esc verwirft, beide
  führen zurück in die Tabelle). Kurztext bzw. Bezeichnung eines Abschnitts stehen als Text in der Zeile (ein Klick
  wählt nur); F2, Doppelklick oder „Kurztext bearbeiten“ im Kontextmenü machen daraus ein Feld in der Zeile. Die
  OZ-Spalte ist so breit wie die längste OZ der Maske und springt beim Ein- und Ausrücken nicht.
- Positionen liegen nie neben Abschnitten derselben Ebene (GAEB trennt Ebenen mit Abschnitten von Ebenen mit
  Positionen): Eine neue oder eingefügte Position, die hinter einem Abschnitt läge – etwa ohne Wahl am Ende des
  LV –, kommt ans Ende dieses Abschnitts (bzw. seines letzten Unterabschnitts). Ausrücken holt sie ausdrücklich
  heraus. Ein neuer oder eingefügter Abschnitt bei gewählter Position kommt hinter den umgebenden Abschnitt.
- **Kontextmenü** (Rechtsklick auf eine Zeile wählt sie, Kontextmenütaste in der Tabelle): Position hinzufügen
  (Einfg), Hinzufügen (Abschnitt, Unterabschnitt, Hinweis, Vorbemerkung, Aus Vorlage …), Kurztext bzw.
  Bezeichnung bearbeiten (F2, direkt in der Zeile), Eigenschaften (Enter), Art der Position, Ausschneiden,
  Kopieren, Einfügen (Strg+X/C/V; die Ablage bleibt beim Wechsel des LV erhalten, eingefügt wird mit der nächsten
  freien OZ, der Inhalt eines Abschnitts nach der OZ-Maske dieses LV neu nummeriert, von den Preisen nur der
  Kostenansatz, ohne Nachtrag), Duplizieren, Nach oben/unten, Aus-/Einrücken, „LV“
  (Eigenschaften, Neu nummerieren, Vorlagetexte) und zuletzt Entfernen. In einem Feld bleibt das
  Kontextmenü des Systems; gesperrte Punkte nennen den Grund. Mit der Kontextmenütaste erscheint das Menü an der
  gewählten Zeile. „Unterabschnitt“ legt im gewählten Abschnitt einen Abschnitt eine Ebene tiefer an,
  sofern die OZ-Maske diese Ebene hat.
- Werkzeugleiste in einer Zeile (design.md „Kopf- und Werkzeugleisten“): Position mit Plus-Symbol (im gewählten
  Abschnitt bzw. hinter der gewählten Position), „Hinzufügen ▾“ (Abschnitt, Unterabschnitt, Hinweis, Vorbemerkung, „Aus
  Vorlage …“), Nach oben/Nach unten und Ausrücken/Einrücken (aus dem Abschnitt heraus bzw. in den Abschnitt davor;
  Symbole), Kopieren, Einfügen und Duplizieren (Symbole; Strg+C/V/D), das Menü „OZ ▾“ (siehe unten), rechts die Suche und zuletzt „Mehr“ (Symbol ⋯) mit Ausschneiden (Strg+X)
  und, hinter einem Trenner, Entfernen (Entf). Bei schmalem Fenster wandern erst „Hinzufügen“, dann „OZ“,
  Kopieren/Einfügen/Duplizieren und zuletzt die Gliederungsknöpfe ins Menü „Mehr“, und die Suche wird kürzer.
  Rückgängig/Wiederholen (Strg+Z/Y) steht wie in allen Apps links oben neben „Speichern“ und nennt den Schritt. Die Suche findet OZ und Kurztext (Treffer mit ihren Abschnitten; ohne
  Treffer eine Meldung mit „Suche leeren“, Esc leert). Tastatur in der Tabelle (Fokus sichtbar): ↑/↓ wählen, Enter
  springt in den Kurztext der Karte „Eigenschaften“, Esc dort zurück, F2 in den Kurztext der Zeile, Einfg neue
  Position, Strg+X/C/V ausschneiden, kopieren, einfügen. Die Summen stehen fest
  im Fuß der Karte; die OZ-Spalte bleibt beim seitlichen Rollen stehen.
- **Mehrfachauswahl:** Strg+Klick nimmt eine Zeile dazu bzw. weg, Umschalt+Klick und Umschalt+↑/↓ wählen den Bereich
  vom zuletzt einzeln gewählten Element aus, Strg+A alle sichtbaren Zeilen, Esc nur die zuletzt angeklickte.
  Ausschneiden, Kopieren, Einfügen (die Ablage hält dann mehrere Elemente, eingefügt in LV-Reihenfolge hinter der
  gewählten Zeile), Duplizieren (jede Kopie hinter ihr Original) und Entfernen (nach Rückfrage) wirken auf alle; ein
  gewählter Abschnitt nimmt seinen Inhalt mit. Die Karte „Eigenschaften“ zeigt dann die Anzahl sowie Kostengruppe und
  Art der Position für alle gewählten Positionen (verschiedene Werte bleiben leer). Nach oben/unten und Ein-/Ausrücken
  gelten nur für ein Element; mehrere werden gezogen.
- **Ziehen und Ablegen:** Zeilen (bzw. die Mehrfachauswahl) lassen sich mit der Maus verschieben – auf eine Position
  obere Hälfte davor, untere dahinter, auf einen Abschnitt oberes Drittel davor, sonst ans Ende hinein (Linie bzw.
  gestrichelter Rahmen zeigt das Ziel). Ziele, die die Gliederung verletzen (Position hinter einem Abschnitt derselben
  Ebene, mehr Abschnittsebenen als die OZ-Maske, in sich selbst), nehmen nichts an. Aus einem Feld heraus wird Text
  markiert, nicht gezogen. Die OZ werden wie beim Verschieben nachgeführt, wenn eingeschaltet.
- **Suchen und Ersetzen** („Mehr“ › „Suchen und Ersetzen …“, Strg+H in der Tabelle; Strg+F springt in die Suche der
  Leiste): in Kurz- und Langtexten des ganzen LV, mit Groß-/Kleinschreibung und „Nur ganze Wörter“. Die Treffer stehen
  je Element mit Ausschnitt und Anzahl; „Zeigen“ wählt das Element, „Ersetzen“ ersetzt nur dort, „Alle ersetzen“
  überall – ein Schritt im Verlauf. Ersetzt wird je Formatlauf, die Formatierung bleibt; eine Fundstelle, die über eine
  Formatgrenze reicht (z. B. halb fett), wird genannt und bleibt stehen.
- **LV prüfen** („Mehr“ › „LV prüfen …“): listet Positionen ohne Kurztext, Menge oder Einheit (hervorgehoben – ohne
  sie können Bieter nicht sinnvoll anbieten) sowie ohne Langtext, Kostengruppe oder Preis im Kostenansatz und leere
  Abschnitte; „Zeigen“ wählt das Element.
- **Ordnungszahlen** (Menü „OZ ▾“ in der Werkzeugleiste, auch im Kontextmenü): **OZ automatisch nachführen**
  (persönliche Einstellung je Arbeitsplatz, Vorgabe an) – ist das LV fortlaufend nach der OZ-Maske nummeriert, bleibt
  es das: Nach Hinzufügen, Einfügen, Duplizieren, Verschieben, Ein-/Ausrücken und Entfernen werden alle OZ neu vergeben.
  Nicht nachgeführt wird, sobald Bieter eingetragen sind (das LV ist verschickt, die Angebote werden über die OZ
  zugeordnet), Angebote, ein Auftrag oder Nachträge da sind, und nicht in einem
  LV, das schon anders nummeriert ist (aus GAEB übernommen, OZ von Hand gesetzt) – der Menüpunkt nennt dann den Grund.
  Ohne Nachführen bekommt ein neues, eingefügtes oder dupliziertes Element eine OZ zwischen seinen Nachbarn (zwischen
  0010 und 0020 → 0015), sonst hinter der höchsten. „Neu nummerieren …“ vergibt alle OZ neu (nach Rückfrage, mit
  Angeboten mit dem Hinweis, dass die OZ danach von den Unterlagen der Bieter abweichen), „Abschnitt … neu
  nummerieren“ nur den Inhalt des gewählten bzw. umgebenden Abschnitts (bei festen OZ ebenfalls nach Rückfrage). Doppelte OZ und OZ, die im Abschnitt nicht
  aufsteigen, sind in der OZ-Spalte markiert (Farbe, Tooltip und für Screenreader als Text); im Kartenfuß und am Knopf „OZ“
  steht ein Hinweis („2 OZ doppelt“), dazu „Nächste auffällige OZ zeigen“ und
  „Neu nummerieren …“. Lücken und eine andere Schrittweite gelten nicht als Fehler. Ist zwischen den Nachbarn kein
  Platz (01 und 02), kommt das neue Element hinter die höchste OZ und ist markiert – „Abschnitt … neu nummerieren“ ordnet es.
- Zahlenfelder rechnen: „3,5*2,4+1,2“, „2 x 4,5“, „(12-1,5)/2“ oder „=10:4“ werden beim Übernehmen ausgerechnet
  (gerundet auf die angezeigten Stellen, ohne Angabe auf drei) – praktisch für den Mengenansatz.
- Ein Zahlenfeld übernimmt nur, was geändert wurde: Ein Einheitspreis mit drei Nachkommastellen (z. B. aus GAEB),
  der gerundet angezeigt wird, bleibt beim Durchklicken unverändert.
- **Eigenschaften** des gewählten Elements (Seitenkarte rechts, Breite ziehbar): OZ, Kurztext, Langtext (siehe
  „Langtext“ unten; Tab setzt einen Tabulator, zum nächsten Feld Esc und dann Tab, zurück zur Tabelle zweimal Esc;
  der Hinweis steht unter dem Feld – übernommen beim Verlassen, ein Schritt im Verlauf), Menge, Einheit (Vorschläge), Einheitspreis des
  Kostenansatzes, **Art der Position** (Normal-, Bedarfs-, Grund-, Wahl-, Zulageposition), Kostengruppe nach
  DIN 276, Nachtrag (0 = Hauptauftrag) und der Gesamtbetrag. In LV-Dateien des Originalprogramms gibt es nur
  Normal- und Bedarfspositionen (Grund-, Wahl- und Zulagepositionen nur im eigenen Format).
- **Langtext**: Die Formatleiste bietet genau das, was der Langtext-Editor des Originalprogramms kennt und die LV-Datei
  verlustfrei aufnimmt – fett, kursiv, unterstrichen, Schriftfarbe (Rot, Grün, Blau; gespeichert als Index der
  RTF-Farbtabelle), „Ohne Format“ (Formatierung entfernen), Aufzählung, Nummerierung, Einzug in Stufen von 1,27 cm, die
  Zeichen ² und ³ sowie **Bieterangaben** (Textergänzungen: „Hersteller / Typ:“, eine Lücke zwischen Hochkommas und „vom
  Bieter einzutragen“; das Originalprogramm erkennt sie als Textergänzung des Bieters, siehe Formatabschnitt unten). Die
  Leiste ist eine Station der Tab-Folge, ←/→ wechseln den Knopf. Tabellen, Hoch- und Tiefstellung und Schriftgrößen gibt
  es bewusst nicht: Das Originalprogramm kann sie im Langtext nicht darstellen, sie gingen beim Öffnen dort verloren.
  Im Eigenschaftsbereich nimmt das Feld die übrige Höhe der Karte ein. Beim Verlassen liest FABRIO die Struktur, die
  der Browser-Editor tatsächlich baut (Chrome verschachtelt z. B. Listen in Absätze und legt neue Zeilen als `<div>`
  an; „nicht fett“ entsteht als Stilangabe, Umfärben ändert das vorhandene `<font>`) – Absätze, Listen und Formate
  bleiben dabei erhalten.
- **Vorlagetexte** (eigene Datenbank statt externer Textquellen) für Positionen, Vorbemerkungen und Hinweise –
  Bibliothek und Editor in einem Dialog („LV“ › „Vorlagetexte …“, „Hinzufügen“ › „Aus Vorlage …“, „Text aus Vorlage …“
  im Eigenschaftsbereich). Links die **Gruppen** mit Anzahl („Neue Gruppe …“, „Umbenennen …“ – vor dem Zusammenführen
  mit einer gleichnamigen kommt eine Rückfrage –, „Löschen …“ mit Rückfrage samt Anzahl; auch per Kontextmenü,
  Doppelklick zum Umbenennen und Tastatur: ↑/↓, F2 umbenennen, Entf löschen; eine leere Gruppe bleibt nur, bis der
  Dialog schließt), in der Mitte die **Vorlagen** nach Gruppe und Kurztext (Suche in Kurz- und Langtext, Filter nach
  Art; Mehrfachauswahl mit Strg/Umschalt, Strg+A; ↑/↓, Enter übernimmt bzw. springt in den Kurztext, F2 Kurztext,
  Strg+D duplizieren, Entf entfernen, Kontextmenü), rechts der **Editor** der gewählten Vorlage: Art, Gruppe (Auswahl
  oder „Neue Gruppe …“), Kurztext bzw. Überschrift, Langtext mit Formatierung (dieselbe Leiste wie im LV, also nur,
  was die LV-Datei halten kann), bei Positionen Einheit, Kostengruppe und Richtpreis. Jedes Feld gilt beim Verlassen
  und wird sofort gespeichert; im Langtext führt das zweite Esc zurück zur Liste. Ein Wechsel von der Position zur
  Vorbemerkung bzw. zum Hinweis fragt nach, wenn Einheit, Kostengruppe oder Richtpreis wegfielen. „Hinzufügen“ legt
  eine leere Vorlage in der gewählten Gruppe an (bleibt sie leer, fällt sie beim Schließen weg), „Duplizieren“,
  „Verschieben nach …“ (auch per Ziehen auf eine Gruppe) und „Entfernen“ wirken auf die Auswahl. Als Position,
  Vorbemerkung bzw. Hinweis einfügen oder die Texte des gewählten Elements ersetzen (an einer Position nur
  Positionsvorlagen, an einer Vorbemerkung bzw. einem Hinweis nur deren Vorlagen, die eigene Art vorgewählt). Gefüllt
  wird außerdem mit „Als Vorlage speichern …“ im Eigenschaftsbereich und „Aus diesem LV übernehmen …“ (alle
  Positionen, Vorbemerkungen und Hinweise mit Text; gleiche Texte derselben Art nur einmal). Beim Speichern wird die
  **Gruppe aus den vorhandenen gewählt** oder neu angelegt; vorgewählt ist die zur LV-Bezeichnung passende Gruppe,
  sonst die zuletzt benutzte, sonst eine neue nach der LV-Bezeichnung. Gibt es schon eine Vorlage gleicher Art mit
  gleichem Kurztext, lässt sie sich ersetzen statt doppelt anzulegen; die Rückmeldung steht neben dem Knopf. Ältere
  Einträge ohne Art gelten als Positionen; ältere FABRIO-Versionen kennen die Art nicht und zeigen Vorbemerkungen und
  Hinweise als Positionen – alle Arbeitsplätze aktualisieren. Die Vorlagen liegen für das ganze Büro im gemeinsamen
  Konfigurationsordner (Bereich `ava-texte`, weiter eine Liste wie bisher). Einträge, die FABRIO nicht lesen kann, bleiben
  beim Speichern stehen; hat die Datei einen unbekannten Aufbau, wird sie nicht überschrieben.
- **LV-Eigenschaften** (Abbrechen, Esc oder ein Klick daneben verwerfen Änderungen nur nach Rückfrage): Bezeichnung, LV-Nummer, Datum, Vergabeart (Vorschläge nach VOB/A: Öffentliche Ausschreibung, Beschränkte Ausschreibung mit/ohne Teilnahmewettbewerb, Freihändige Vergabe, Direktauftrag, EU-Verfahren, Angebotsanfrage für private Auftraggeber; freie Eingabe bleibt möglich), Angebotsabgabe (Datum, Uhrzeit), Bindefrist,
  Ausführung von/bis, Projekt, Auftraggeber, Aufgestellt von, Ort der Angebotsabgabe, Umsatzsteuer, Währung,
  Preisanteile und die **OZ-Maske** (Ebenen mit Name, Stellen, Schritt, aktiv; Stellen und Schritt der Positionen).
- **PDF und Drucken** („Datei → Exportieren → PDF …“ bzw. „Datei → Drucken …“, Strg+P; `lv/lvPdf.ts`, Dialog `LvPdfDialog`): echtes PDF (pdf-lib, A4 hoch) mit Vorschau, wie es
  AVA-Programme drucken. Drei Arten:
  - **Langtext-LV** (Leistungsbeschreibung mit Leistungsverzeichnis): OZ, Kurztext fett, formatierter Langtext (fett,
    kursiv, unterstrichen, Farbe, Einzug, Listen; leere Textergänzungen des Bieters als Punktlinie), Menge, Einheit
    und Preisspalten in der letzten Zeile der Position.
  - **Kurztext-LV**: eine Zeile je Position, ohne Preisspalten oder mit Preisen.
  - **Blankett**: Kurztext mit leeren Preisfeldern, Angaben und Unterschrift des Bieters.

  Preisspalten: leere Felder für die Bieter, ohne Preisspalten, Kostenansatz oder die Preise eines Bieters. Inhalt
  wählbar: Deckblatt, Vorbemerkungen und Hinweise, Summe je Abschnitt, Zusammenstellung am Ende (Abschnitte mit
  Summen, netto, Nachlass, USt, brutto), Übertrag am Seitenende und -anfang (nur mit Preisen), Angaben und
  Unterschrift des Bieters (nur mit Feldern). Bedarfs- und Wahlpositionen tragen „nur EP“ (mit Preisen den
  Gesamtbetrag in Klammern, Merkmal „Gesamtbetrag nicht in der Summe“; Pauschalpreise als „pauschal“), Zulagen und Wahlpositionen nennen ihre Bezugs-OZ. Kopfzeile mit Projekt, Art,
  Bezeichnung und LV-Nr. (optional mit Logo), Spaltenköpfe auf jeder Seite, Fußzeile mit Büro, Art und Stand des LV
  und „Seite x von y“. Das **Deckblatt** zeigt Büro und Logo, Art, Bezeichnung, LV-Nr., Bauvorhaben, Bauherr /
  Auftraggeber, Aufgestellt von, Vergabeart, Datum, Angebotsabgabe, Ort der Abgabe, Bindefrist, Ausführung und – für
  die Bieter – die Bieterfelder, Angebotssumme, Nachlass, Skonto, Erklärung und Unterschrift; mit Preisen eines
  Bieters dessen Anschrift und Summen.

  Die Deckblatt-Angaben stehen im Dialog zum Bearbeiten und gehören zum **LV-Kopf** (dieselben Felder wie in den
  LV-Eigenschaften, rückgängig zu machen, in der .aslv als LVNr, LVDate, LVPrName, LVPrBez, LVAGAdr, LVErsteller,
  LVVergabeArt, LVDateOffen, LVAdrOffen, LVDateFrist, LVDateBegin/Ende); leere Felder füllt das Projekt
  (Vorhaben, Anschrift, Bauherr, Büro). Büro, Anschrift und Logo
  (PNG/JPG) kommen aus „Einstellungen → Allgemein“ (für alle Apps); Stil, Logo in der Kopfzeile, Fußzeile links, Bieterfelder
  und Erklärung des Bieters stehen auf der Seite FABRIO, „LV als PDF“, und gelten für das ganze Büro. Die Druckeinstellungen des LV-Programms (`BQRPRT`)
  bleiben unberührt. „Als PDF speichern …“ schlägt `<LV-Datei> <Art>[ <Bieter>].pdf` im Ordner des LV vor,
  „Öffnen und drucken …“ öffnet das PDF im PDF-Programm.

  **Vorbemerkungen** (alle Hinweise vor dem ersten Abschnitt bzw. der ersten Position) stehen auf eigenen Seiten ohne Spaltenköpfe; das eigentliche LV
  beginnt danach auf einer neuen Seite (nicht, wenn das LV nur aus Vorbemerkungen besteht). Zwei **Stile**, im
  Dialog wählbar, Vorgabe in den Einstellungen: **Klassisch** (wie oben) und **Modern** – großes Projektkürzel und
  Logo oben, gesperrter Titel in Versalien (Leistungsverzeichnis, Auftrags-Leistungsverzeichnis mit den Preisen des
  beauftragten Bieters, Kurztext-Leistungsverzeichnis, Angebotsblankett), auf den LV-Seiten Spaltenköpfe zwischen zwei
  Linien, auf den Seiten der Vorbemerkungen die Zeile „Vorbemerkungen“; im Langtext-LV Menge und Einheit fett unter
  dem Text mit Einheitspreis und Gesamtbetrag rechts, jeder Titel der obersten Ebene auf einer neuen Seite, Summen
  zwischen zwei Linien („Summe 01“), Fußzeile „Seite x / y“ (auf dem Deckblatt mit dem Datum des LV). Das Deckblatt
  im Stil „Modern“ nennt Projekt, Bauherr, ein optionales **Bild** (z. B. Foto des Gebäudes; im Dialog je Projekt
  gewählt und in der Projektdatei gemerkt, `ava.lvTitelbild`, im Projektordner relativ – nicht in der LV-Datei; ein früher nur auf dem
  Rechner gemerktes Bild wird übernommen), Gewerk, LV-Nummer, Unternehmen (Bieter), Planung
  (Büro), Termine und Ausführungsbeginn / -ende; die Summen stehen dann in der Zusammenstellung. Kopf, Deckblatt mit
  seinen Überschriften und Seitenzahl sind in Poppins gesetzt (SIL Open Font License, `apps/ava/src/lv/schriften/OFL.txt`, eingebettet nur im
  Stil „Modern“), der Text des LV in Helvetica. Zwischen Positionen, Absätzen eines Langtexts, Abschnitten und Summen
  liegen in beiden Stilen deutliche Abstände (im Stil „Modern“ etwas größere).

**Angebote und Preisspiegel**

- Bieter: Name, Angebotsdatum, Nachlass in %, gewertet (ausgeschlossene zählen weder im Preisspiegel noch in der
  Rangfolge), Summe netto, nach Nachlass, brutto, Rang, Abstand zum Ersten, Anzahl der Preise. Der Kostenansatz
  (vom Planer bepreistes LV) steht als erste Zeile, ohne Nachlass.
- **Unvollständige Angebote** (fehlende Preise) sind mit „unvollständig (n fehlende Preise)“ gekennzeichnet und
  stehen in der Rangfolge hinter den vollständigen – auch im Druck und in der Vergabe, die vorher nachfragt
  (Ausschluss prüfen, § 16a Abs. 2 VOB/A). Fehlende Bieterpreise werden nicht aus dem Kostenansatz aufgefüllt.
- **Preise erfassen:** Bieter oben im Kopf wählen; die Einheitspreise in LV-Reihenfolge, Enter springt zur
  nächsten Position; Abweichung zum Kostenansatz, über 30 % hervorgehoben.
- **Angebot aus GAEB (X84)** übernimmt die Einheitspreise einer Angebotsdatei als neuen Bieter – Zuordnung über
  die vollständige OZ, führende Nullen egal; was nicht zugeordnet werden konnte, wird genannt. Gibt es den Bieter
  schon (gleicher Name), fragt die App, ob seine Preise ersetzt werden; bei doppelten Ordnungszahlen im LV warnt
  sie vorher. Der GAEB-Export nennt vorher, was das Programm der Bieter stören kann (doppelte OZ, Positionen neben
  Abschnitten), schlägt bei X84/X86 den ersten echten Bieter vor und warnt, wenn er keine Preise hat.
- **Preisspiegel:** je Position Einheitspreis und Gesamtbetrag aller gewerteten Bieter, Kostenansatz zum
  Vergleich, Mittelwert; günstigster grün, teuerster rot, auffällige (± 30 % vom Mittel bei mindestens drei
  Preisen) umrandet – mit Legende über der Tabelle –, Filter „nur auffällige“; Abschnittssummen, Summe, Nachlass,
  USt, brutto. Druck A4 quer mit Rangfolge („Preisspiegel drucken …“, Hauptknopf rechts in der Leiste; „Angebot
  aus GAEB (X84) …“ steht in „Mehr“). Ohne Bieter erklärt ein Hinweis, wie Angebote hineinkommen. „nur Abschnitte“
  zeigt und druckt einen kurzen Preisspiegel mit den Summen der Abschnitte.
- **Vergabe** (dritte Ansicht, `lv/vergabe.ts`, `components/lv/Vergabe.tsx`):
  - **Öffnungstermin:** Ablauf der Angebotsfrist (aus den LV-Eigenschaften), Ort (leer = Ort der Angebotsabgabe),
    Verhandlungsleitung, Schriftführung, Anwesende und die Feststellung nach § 14a Abs. 3 VOB/A („Verschluss
    unversehrt, elektronische Angebote verschlüsselt“).
  - **Angebote und rechnerische Prüfung:** je Bieter Eingang (Zugang beim Auftraggeber: Datum, Uhrzeit), Endbetrag
    laut Angebot (brutto, vor Nachlass – so, wie er verlesen wird) und Zahl der Nebenangebote; daneben der geprüfte
    Betrag (Einheitspreis × Menge aus den erfassten Preisen, brutto vor Nachlass), die Differenz, der Betrag nach
    Nachlass (nur Nachlässe ohne Bedingungen, kein Skonto), der Rang verlesen (Endbeträge nach Nachlass) und der Rang
    nach Prüfung. Verspätete Angebote bekommen keinen Rang. Kurze Marken unter der Zeile, der volle Satz daneben:
    „verspätet“ (nach VOB/A nicht zu öffnen und auszuschließen, § 14a Abs. 2, § 16 Abs. 1 Nr. 1, außer § 14a Abs. 6;
    ohne Uhrzeit in Eingang oder Frist wird nach Tagen verglichen), „unvollständig“ (§ 16a Abs. 2, außer unwesentliche
    Positionen ohne Einfluss auf Wettbewerb und Rangfolge), „Endbetrag weicht ab“ (Positionen prüfen; bei
    Gesamtbetrag ≠ Menge × Einheitspreis gilt der Einheitspreis, § 16c Abs. 2 Nr. 1; bis 5 Cent gilt als Rundung)
    und „Angaben prüfen“ (die Angaben wurden für einen anderen Bieternamen erfasst, etwa nach Löschen eines Bieters).
    Die Hinweise nennen die VOB/A; für private Auftraggeber gilt sie nur, wenn sie vereinbart ist.
  - **Angaben zum Bieter:** Anschrift, E-Mail, Telefon, Bemerkung für die Niederschrift.
  - **Vergabevorschlag:** vorgeschlagen wird das günstigste vollständige, rechtzeitig eingegangene Angebot (änderbar;
    ein gespeicherter Vorschlag für ein Angebot ohne Rang fällt auf die Vorgabe zurück), mit Datum und Begründung.
    „Begründung vorschlagen“ setzt eine Vorlage ein, die nur die rechnerische Prüfung als erledigt nennt und Lücken
    für Eignung (Fachkunde, Leistungsfähigkeit, Zuverlässigkeit), technische und wirtschaftliche Prüfung,
    Angemessenheit und Zuschlagskriterien lässt. „Vergabe an … vermerken“ trägt den Bieter wie auf dem Tab „Auftrag und
    Nachträge“ ein (bei verspätetem, unvollständigem oder nicht gewertetem Angebot nach Rückfrage).
  - **Drucken** (A4 hoch): „Vergabevorschlag drucken …“ mit rechnerischer Prüfung, Vergleich zum Kostenansatz,
    Begründung und Unterschriften; „Niederschrift über die Öffnung drucken …“ (in „Mehr“) mit den Angaben des
    Termins, je rechtzeitigem Angebot Eingang, Endbetrag, Nachlass, Nebenangebote und Bemerkung, auf Wunsch („mit
    Ergebnis der Prüfung“) den Endsummen nach rechnerischer Prüfung (§ 16c Abs. 3 VOB/A), und einem eigenen Abschnitt
    für verspätete Angebote (Eingang, Bemerkung; § 14a Abs. 5). Den Auftrag erteilt der Auftraggeber; die Vordrucke
    öffentlicher Auftraggeber ersetzt das nicht.

  Gespeichert wird in der Projektdatei (`ava.vergaben`), nicht in der LV-Datei – so bleibt die `.aslv` für das
  Originalprogramm unverändert, und die Angaben gelten für beide Formate. Die Bieter werden über ihre Nummer im LV
  zugeordnet.

**Auftrag und Nachträge**

- Vergabe an einen Bieter vermerken (Spalte „Vergabe“ in der Rangfolge; den Auftrag erteilt der Auftraggeber), Auftragsdatum, Auftragssumme netto (leer = Angebot nach
  Nachlass), brutto. **„In die Kostenkontrolle übernehmen …“** trägt den Auftrag als neue Zeile in den
  Kostenanschlag des Gewerkblatts ein (und den Auftragnehmer, falls er fehlt) – nach einer Rückfrage, die sagt,
  wo.
- Nachträge mit Nummer, Bezeichnung, Datum, Status (angeboten, beauftragt, abgelehnt) und Betrag (leer = Summe
  der Positionen mit dieser Nachtragsnummer); beauftragte lassen sich ebenso in den Kostenanschlag übernehmen.
  Einen Nachtrag gibt es erst nach der Vergabe. **„Position hinzufügen“** legt eine Position des Nachtrags im LV an – im
  Abschnitt „Nachtrag n: Bezeichnung“ am Ende des LV (wird angelegt; ohne Abschnitte am Ende) – und zeigt sie dort.
  **„Prüfen“** klappt die Nachtragsprüfung auf: je Position Menge, Einheitspreis und Gesamtbetrag laut Angebot des
  Auftragnehmers gegen den geprüften Preis, mit Differenz und Summen netto und brutto (ein vertraglich vereinbarter Nachlass ist nicht abgezogen). Beide Preise
  lassen sich dort erfassen; der geprüfte ist der Kostenansatz der Nachtragsposition (im LV „EP geprüft
  (Nachtrag)“), der angebotene ist mit der Beauftragung festgeschrieben. **„Prüfung drucken …“** gibt die Prüfung auf
  A4 hoch aus, mit Unterschriften „Der Höhe nach geprüft (Planung)“ und „Anerkannt (Auftraggeber)“; die Prüfung dem Grunde nach
  (Anordnung, Anspruchsgrundlage nach § 2 Abs. 5, 6, 8 VOB/B bzw. §§ 650b, 650c BGB) ist nicht Gegenstand des Blatts.
- **Auftrags-LV festgeschrieben:** Mit der Vergabe gelten die Positionen des Auftrags und beauftragter Nachträge als
  Vertrag. Ordnungszahl, Kurz- und Langtext, LV-Menge (Vordersatz), Einheit, Art, Nachtragsnummer und der Preis des Auftragnehmers
  dieser Positionen sowie sein Nachlass lassen sich nicht mehr ändern, die Positionen nicht entfernen; neue Positionen
  nur mit Nachtragsnummer (`lv/vertrag.ts`, geprüft bei jeder Änderung im Store). Die Felder zeigen die Angaben nur an,
  über dem LV steht ein Hinweis. Frei bleiben Kostenansatz, Kostengruppe, angebotene Nachträge und alles außerhalb
  der Positionen. Für die Korrektur eines Fehlers hebt „Für Korrektur freigeben …“ (nach Rückfrage) die
  Festschreibung bis zum nächsten Öffnen des LV auf; die Vergabe zu ändern oder aufzuheben und eine Beauftragung
  zurückzunehmen fragt ebenfalls nach. Abweichende Mengen sind kein Nachtrag: Abgerechnet wird nach Aufmaß, die
  LV-Menge bleibt der Vordersatz (§ 2 Abs. 3 VOB/B); „Neu nummerieren“ und „Ermittelte Mengen ins LV übernehmen“
  sind nach der Vergabe gesperrt.
- Stand der Kostenkontrolle für das Gewerk (Aufträge A1 …, Kostenanschlag) mit Hinweis, wenn er von der
  Auftragssumme im LV abweicht.
- Auftragnehmer und Zahlung: Firma, Ansprechpartner, E-Mail, Telefon, und wer die Rechnungen zahlt (für die
  Mailentwürfe; leer = Vorgabe des Projekts, sonst der Bauherr). Dokumente im Auftragsordner mit Knopf „Öffnen“.

**Aufmaß und Abrechnung** (`abrechnung/aufmass.ts`, `components/abrechnung/Aufmass.tsx`): Mengenermittlung und Aufmaß
je LV. In der Leiste der **Stand** – „Mengenermittlung fürs LV“ (vor der Vergabe) oder ein Abrechnungsstand
(Knopf „Abrechnungsstand“ legt die nächste Abschlagsrechnung an; Datum daneben, Umbenennen, „Schlussrechnung“ – nur an
einem Stand – und Löschen im Menü „Mehr“). Links alle Positionen mit Abschnitten als Gruppenzeilen: LV-Menge, bisher (Stände davor), dieser Stand,
gesamt (kumuliert), Abweichung zur LV-Menge, Einheitspreis des Auftragnehmers (ohne Auftrag der Kostenansatz, mit
Hinweis) und Betrag gesamt; in der Mengenermittlung LV-Menge, ermittelt und Abweichung. Rechts die **Aufmaßzeilen**
der gewählten Position im gewählten Stand: Ort/Bauteil und Rechenansatz („2 × 3,50 × 2,75“, „(4,20 + 3,10) * 2“,
Abzüge mit Minus), Ergebnis auf drei Stellen, Summe; frühere Stände als Summe darüber. Eine Zeile mit Ansatz wird erst
nach Rückfrage gelöscht (in der Projektdatei gibt es kein Rückgängig). Im Fuß bisher, dieser Stand und gesamt (netto
ohne Nachlass) sowie Marken für Abweichungen über 10 % (§ 2 Abs. 3 VOB/B, sofern vereinbart: bei einer Mehrmenge über
110 % ein neuer Einheitspreis für die darüber hinausgehende Menge, bei einer Mindermenge über 10 % eine Erhöhung des
Einheitspreises auf Verlangen; Mehrmengen in jedem Stand, Mindermengen erst in der Schlussrechnung und nur bei
Positionen, die in die Summe zählen – nicht bei Pauschalen und nicht bei einer Grundposition, deren Wahlposition
abgerechnet wird), Positionen ohne Preis, gemessene Bedarfs- und Wahlpositionen (nur abrechnen, wenn angeordnet bzw.
gewählt), Pauschalen zum Prüfen und Zeilen ohne Position. Pauschalen werden nach Leistungsstand anteilig zur LV-Menge
abgerechnet (0,4 psch = 40 % des Pauschalpreises), höchstens mit der Pauschale (§ 2 Abs. 7 VOB/B); mehr aufgemessen
heißt „über Pauschale“ (nur mit Nachtrag), in der Schlussrechnung nicht voll abgerechnet „Pauschale offen“ (Teilleistung
entfallen? § 8 Abs. 1, § 2 Abs. 4 VOB/B). Stundenlohnpositionen sind gekennzeichnet – sie werden nach Stundenzetteln
abgerechnet (§ 15 VOB/B). „Ermittelte Mengen ins LV
übernehmen …“ trägt das Ergebnis der Mengenermittlung als LV-Menge ein (ein Schritt im Verlauf), solange das LV nicht
verschickt ist (dieselben Gründe wie bei festen OZ: Bieter, Angebote, Auftrag, Nachträge). Gespeichert wird in der Projektdatei (Abschnitt `ava`, `aufmasse`), nicht in
der LV-Datei – die bleibt für das Originalprogramm unverändert; die Zeilen hängen an der vollen OZ. Ändern sich die OZ
(Nachführen, „Neu nummerieren“, Verschieben, von Hand), gehen die Zeilen mit ihrer Position mit: im offenen LV sofort, in
der Projektdatei beim Speichern des LV. Deshalb fragt FABRIO vor einer neuen Aufmaßzeile „LV zuerst speichern?“, solange
neue, entfernte oder umnummerierte Positionen ungespeichert sind. Wird eine Position entfernt (auch durch Ausschneiden und Einfügen:
die eingefügte ist eine neue Position), stehen ihre Zeilen ohne gewählte Position rechts, die OZ mit dem Zusatz „(ohne
Position)“, und lassen sich mit der richtigen OZ wieder zuordnen. Hat ein anderer Rechner die Datei des offenen LV geändert, zeigt der
Tab das an und blendet die Aufmaßzeilen aus, bis das LV neu geöffnet ist (Knopf „LV neu öffnen“ im Hinweis) – sie könnten zu anderen OZ gehören. „Stand löschen …“ ist
so lange gesperrt. Das Aufmaß hängt am Pfad der LV-Datei: Wird sie umbenannt oder
verschoben, meldet der Tab das Aufmaß der verschwundenen Datei und bietet „Diesem LV zuordnen“ an (solange das offene LV
noch keins hat). In der Rechnungsprüfung schlägt FABRIO die kumulierte Summe des passenden Abrechnungsstands als
Netto-Freigabesumme vor (Abschlagsrechnung Nr. n → Stand n, Schlussrechnung → der als Schlussrechnung gekennzeichnete,
sonst der letzte), mit dem Nachlass aus dem Angebot („Übernehmen“) und mit dem, was darin steckt oder fehlt: Bedarfs-
und Wahlpositionen, Positionen ohne Preis, Abweichungen über 10 %, Pauschalen, fehlendes Kennzeichen „Schlussrechnung“.

**Rechnungen** und **Dateien und Korrespondenz:** siehe unten bzw. alle Dateien des Gewerks (Auftrag,
Rechnungen, LV-Dateien, Mails mit Vorschau, weitere; feste Spalten Datei, Unterordner, Größe, geändert; Archiv
ein- und ausblendbar; ist der Ordner leer, ein Hinweis mit „Ordner öffnen“).

## Abrechnung

### Zusammenführung der Quellen

Je Gewerk werden die Rechnungen aus allen Quellen zusammengeführt (`abrechnung/aggregat.ts`):

| Quelle | Kürzel | Was |
|---|---|---|
| Rechnungsliste der Kostenkontrolle | Liste | laufende Nummer, Gewerk, Firma/Art, Rechnungs- und Freigabedatum, Betrag, Bemerkung |
| Gewerkblatt der Kostenkontrolle | Blatt | Spalte „Kostenfeststellung“ der Mappe: Nummer, Text, Datum, Betrag |
| Auftragsordner | PDF | PDFs, am Dateinamen erkannt (Nummer, Art, Firma, Datum) |
| Projektdatei (`ava`) | Prüfung | Prüfungen der App: Korrektur, Stand (ohne Scan, abgelegt, weitergeleitet) |

Die Art (AB, SR, TSR, R) und die laufende Nummer liest die App aus dem Text der Rechnungsliste nur am Ende
(„Rohbau Muster, AB2“) – ein Firmenname wie „Richter“ ist keine Rechnung „R“. In der Liste der Rechnungen stehen
je Rechnung der **Stand** und die Quellen (grün = vorhanden, gestrichelt = fehlt); ein Doppelklick bzw. „Prüfung“
zeigt eine geprüfte Rechnung zum Ansehen, „PDF“ öffnet die Datei, der Zeilenknopf „Aktionen“ (⋯) bietet das
Deckblatt und die Mail an den Zahler. Über der Liste: Suche, „nur mit Hinweisen“, rechts „Neue Rechnung prüfen …“
und in „Mehr“ „Kostenkontrolle öffnen“ (die Excel-Datei mit dem Standardprogramm). Die Beträge der Mappe sind **Zahlungsfreigaben** (nach Einbehalt, Umlage
und Skonto), die App nennt sie so; „noch auszuzahlen“ = Kostenanschlag − Zahlungsfreigaben.

Zuordnung: Gewerkblatt über Nummer und Betrag, sonst Betrag, sonst Text; PDFs über die Nummer im Dateinamen,
sonst Datum und Art. **Hinweise**, nie blockierend: andere Nummer im Gewerkblatt als in der Rechnungsliste,
abweichende Beträge, fehlt in der Kostenfeststellung, steht nur im Gewerkblatt, PDF ohne Eintrag, keine PDF im
Auftragsordner, Kostenfeststellung ≠ Summe der Rechnungsliste, Gewerkblatt mit falscher Kennung in der
Kopfzeile (Kopierfehler).

### Rechnungsprüfung

Der Ablauf des Büros – Papier prüfen, Korrektur rechnen, nächste freie Nummer, stempeln, unterschreiben, mit
Deckblatt scannen, im Auftragsordner ablegen, an den Zahler weiterleiten – in zwei Schritten
(`abrechnung/ablauf.ts`):

1. **Neue Rechnung prüfen** (Rechnungseingang, Rechnungen, Gewerk): Gewerk, Firma (vom Gewerk), Rechnungsart
   und laufende Nummer (AB 2 folgt auf AB 1), Rechnungsnummer der Firma, Rechnungsdatum, **Eingang** (Zugang; daneben
   die Fälligkeit nach § 16 VOB/B: Abschlag 21 Tage, Schlusszahlung 30 Tage) und Freigabedatum. Mit
   **Rechnungskorrektur** (Vorgabe): Netto-Forderung laut Rechnung, geprüfte Netto-Freigabesumme, Nachlass, USt,
   Gemeinkostenumlage, Einbehalt, Skonto (mit Skontofrist), Anmerkung und **„Davon bisher freigegeben“** – rechts
   die Rechnung Schritt für Schritt bis zur Zahlungsfreigabe. Ohne Korrektur nur der freigegebene Betrag. Unten die
   **nächste freie Nummer** und der künftige Dateiname; was noch fehlt, steht sichtbar neben den Knöpfen. Esc oder
   „Abbrechen“ fragen nach, bevor eingegebene Angaben verloren gehen.
   Vorschlag je Rechnungsart (bei jedem Wechsel von Gewerk, Art und Nummer neu, für das gewählte Gewerk):
   - **Abschlagsrechnung:** Sicherheitseinbehalt nach Vorgabe; ab der zweiten die bisherigen Zahlungen der Reihe.
   - **Schlussrechnung:** alle bisherigen Zahlungen; Einbehalt = **Sicherheit für Mängelansprüche** (§ 17 VOB/B)
     aus dem geöffneten LV des Gewerks (Einbehalt „Gewährleistung“), sonst aus den Einstellungen; ist nirgends ein
     Satz hinterlegt, weist die Prüfung darauf hin (0 % = keine Sicherheit).
   - **Teilschlussrechnung** (§ 16 Abs. 4 VOB/B): wie die Schlussrechnung, aber ohne automatischen Abzug – die
     Zahlungen, die zu diesem Teil gehören, übernimmt man selbst. (Ältere Einstellungen mit „TSR“ als
     Schlussrechnung gelten ebenso.)
   - **Rechnung** (z. B. Stundenlohn): kein Abzug; Einzelrechnungen zählen auch nicht zu den bisherigen Zahlungen.
     Gutschriften (negative Beträge) zählen mit.
   **„Erfassen und Nr. … vergeben“** liest die Kostenkontrolle frisch (keine doppelte Nummer, auch wenn ein Kollege
   gerade eingetragen hat), trägt die Rechnung in die nächste freie Zeile der Rechnungsliste (die Nummer kommt aus
   deren Formel) und in die Kostenfeststellung des Gewerkblatts ein, speichert die Prüfung in der Projektdatei
   und bietet das **Deckblatt** zum Drucken an. Ist die Mappe in Excel geöffnet oder inzwischen von jemand anderem
   gespeichert, wird nichts geschrieben. Lässt sich nach dem Eintrag in die Mappe nur die Projektdatei nicht
   speichern, meldet die App das als Teilerfolg mit der vergebenen Nummer und bietet „Projektdatei erneut
   speichern“ an – nicht neu erfassen, sonst stünde die Rechnung doppelt in der Mappe.
2. **Rechnungseingang:** links die Scans aus dem Scanordner („Pfade und Benennung“; neueste zuerst, alle 10 s neu gelesen), in der Mitte
   die Vorschau, rechts die erfassten Rechnungen ohne Scan (Listen mit ↑/↓ und Enter bedienbar). Die Rechnung wird
   ausdrücklich gewählt – nur bei genau einer offenen ist sie vorbelegt. **„Zuordnen und ablegen …“** benennt den Scan
   nach dem Muster (unzulässige Zeichen wie `/ : ?` fallen weg) und verschiebt ihn in den Auftragsordner des Gewerks
   (nie überschreibend; der Scan verschwindet erst, wenn die Datei vollständig im Projekt liegt, vorher eine
   Sicherungskopie) – auf Wunsch mit dem Deckblatt digital als erster Seite. Liegt die Datei im Projekt, lässt sich
   aber der Scan nicht löschen, gilt sie trotzdem als abgelegt; eine Warnung, die stehen bleibt, nennt
   den Scan und öffnet auf Wunsch den Scanordner (sonst würde er noch einmal zugeordnet). Danach: **Mailentwurf an den Zahler**
   mit der Rechnung als Anhang; die App bestätigt den Entwurf bzw. meldet eine fehlende Vorlage. Unter etwa 1100 px
   rückt die rechte Spalte unter die Vorschau.

Rechnung (jeder Schritt auf Cent gerundet, wie im Deckblatt des Büros): Netto-Freigabesumme − Nachlass =
1. Zwischensumme; + USt = Brutto-Freigabesumme; − Gemeinkostenumlage = 2. Zwischensumme; − Sicherheitseinbehalt =
3. Zwischensumme; − Skonto = Endsumme; − bisher freigegeben = **Zahlungsfreigabe** (so in die Rechnungsliste; negativ
bei Überzahlung). Beispiel aus dem Büro: AB 1 mit 26.110,22 € netto → 27.824,22 €; die SR 1 darüber ohne
Sicherheit, abzüglich der AB 1 → 3.091,58 €. Über eine ganze Reihe AB 1 … SR ist die Summe der Zahlungsfreigaben
gleich der Endsumme der Schlussrechnung (Test).

### Dateinamen der Rechnungen

Muster mit Platzhaltern (Einstellungen › Pfade und Benennung; Schreibweise wie in allen Apps, siehe
[platzhalter.md](platzhalter.md)): global `{PROJEKT_KUERZEL}` Projektnummer (und die übrigen globalen Variablen,
beim Erkennen als beliebiger Text), lokal `{Nr}` bzw. `{Nr:3}` Nummer der Rechnungsliste (dreistellig), `{Art}`
Rechnungsart (AB, SR, TSR, R – einstellbar), `{Lfd}` laufende Nummer der Art, `{Firma}`, `{Rechnungsdatum}` als
JJMMTT, `{Gewerk}` („G08“). Das erste Muster gilt für neue Dateien, alle zum Erkennen vorhandener – die Benennung war
nicht immer einheitlich. Eine umbenannte Rechnungsart (z. B. „ABR“ statt „AB“) behält ihren Typ (Abschlag, Schluss-,
Teilschluss-, Einzelrechnung; in den Einstellungen wählbar) – daran hängen Abzüge und Reihen. Gespeicherte Muster mit `{Kürzel}` und `{Datum}` (= Rechnungsdatum) gelten weiter. Vorgabe:

| Muster | Beispiel |
|---|---|
| `{PROJEKT_KUERZEL} R{Nr:3} {Firma} {Rechnungsdatum} {Art}{Lfd}` | `K62 R021 Musterbau 251024 AB1.pdf` |
| `{PROJEKT_KUERZEL} {Rechnungsdatum} {Lfd}.{Art} Fa. {Firma}` | `HVO 261111 1.AB Fa. Tischer.pdf` |
| `{PROJEKT_KUERZEL} {Rechnungsdatum} {Art}{Lfd} {Firma}` | `K62 251024 SR1 Musterbau.pdf` |

Unterstriche statt Leerzeichen werden erkannt. Die Einstellungen zeigen ein Beispiel und probieren das Erkennen
an einem Dateinamen aus.

### Deckblatt

„Kostenfeststellung / Anhang Rechnungsprüfung“ als PDF im Aufbau des Büro-Vordrucks (`abrechnung/deckblatt.ts`):
Bauherr als Empfänger, Projektnummer, Vorhaben und Adresse, Gewerk, Firma, Zahlungsfreigabe (AB 1), Freigabe-
datum, Rechnungsart, Rechnungsdatum, Netto-Forderung, die Rechnung mit allen Schritten (USt; „vereinbarungsgemäß“
nur vor Sätzen über 0 %, bei Skonto mit Frist), bisher freigegebene Zahlungen (was nicht auf die Seite passt,
meist ab fünf: die ältesten in einer Sammelzeile, alle einzeln auf einer Folgeseite), Überweisungsbetrag, Schlusstext, Gruß, Büro und „i.A. …“. Unter „i.A.“ steht hier wie in
Protokollen, Bautagebuch und Mängelanzeigen der **Bearbeiter des Projekts** (Stammdaten); der büroweite Eintrag auf der Seite FABRIO
gilt nur, wenn im Projekt niemand eingetragen ist (`bearbeiterVon` in `platzhalter.ts`). Mit einem **Briefbogen** (PDF, erste Seite als
Hintergrund) sieht es aus wie bisher; ohne steht der Büroname oben rechts und die Fußzeile unten – alles aus
„Einstellungen → Allgemein“. Die Nummer der Rechnungsliste lässt sich zusätzlich aufdrucken. Das Deckblatt öffnet sich
zum Drucken im PDF-Programm (Temp-Ordner) und lässt sich jederzeit aus der Rechnungsliste neu erzeugen. Zeichen,
die die PDF-Standardschrift nicht kennt (Łukasz, ş), werden durch den Grundbuchstaben ersetzt. Lange Anmerkungen und Schlusstexte laufen auf der Folgeseite weiter; beim
Ablegen mit Deckblatt stehen alle Deckblattseiten vor der Rechnung. Frühere eigene Angaben von FABRIO
(Büro, Logo, Briefbogen, Fußzeile) werden beim Start nach „Allgemein“ übernommen; steht dort schon etwas anderes, gelten sie in FABRIO
weiter, bis auf „Allgemein“ entschieden ist (`buero.ts`).

### Mailentwürfe

Mails entstehen als `.eml` mit `X-Unsent: 1` und eingebettetem Anhang (`abrechnung/mail.ts`) und öffnen sich im
Mailprogramm – Outlook zeigt sie als neue, ungesendete Nachricht mit Empfänger, Betreff, Text und Anhang: nur
noch „Senden“. Vorlagen (Einstellungen › FABRIO › Mailvorlagen) mit den globalen Platzhaltern
(`{PROJEKT_KUERZEL}`, `{PROJEKT_VORHABEN}` – ohne Vorhaben der Projektname –, `{BEARBEITER}` – der Bearbeiter des Projekts,
sonst der büroweite Eintrag – …, siehe [platzhalter.md](platzhalter.md)) und lokal `{Gewerk} {Firma} {FirmaMail} {Rechnung} {Nr}
{Betrag} {Rechnungsdatum} {Zahler}`, in der Protokollvorlage `{Nr} {Protokolldatum} {Teilnehmer}`. Die Chips unter
der Vorlage fügen in das zuletzt bearbeitete Feld ein. Alte Namen (`{Kürzel}`, `{Projekt}`, `{Datum}`, `{Firma-Mail}`,
`{Bearbeiter}`) gelten weiter; „Auf neue Namen umstellen“ stellt um. Mitgeliefert: geprüfte Rechnung an den Zahler, Auftrag
an die Firma, Protokoll an die Teilnehmer.

### Kostenkontrolle (Excel)

Gelesen nach Beschriftungen, nicht nach festen Zellen (`abrechnung/kostenkontrolle.ts`):

- **Rechnungsliste:** Blatt „Rechnungsliste“ (sonst das erste mit „Gewerk“, „Nr.“, „Betrag“ im Kopf); Spalten
  Gewerk, Nr., Rechnung, Rechn. Datum, Freigabe Datum, Betrag €, Bemerkungen; die erste leere Zeile ist die
  nächste, ihre Nummer kommt aus der Formel der Spalte (fortlaufend), sonst die höchste + 1. Nummern wie „18a“
  bleiben Text.
- **Gewerkblätter:** jedes Blatt mit „Kostenanschlag“ und „Kostenfeststellung“; die Zeilen der Bereiche aus den
  SUM-Formeln daneben (`=SUM(D16:D25)`), also auch Blätter mit 15 Aufträgen oder anderen Zeilen; Spalten aus den
  Köpfen „Datum“, „Einzelsummen“, „Gesamtsumme“; Gewerk, Auftragnehmer und Kostenschätzung aus den
  Beschriftungen „Gewerk/Kostengruppe“, „Auftragnehmer“, „Kostenschätzung“.
- **Übersicht:** Blatt „Übersicht“, je Gewerk Kostenschätzung, Kostenanschlag, Kostenfeststellung.

Geschrieben werden nur Werte in einzelne Zellen – Text, Zahl, Datum (als Excel-Datum im Format der Zelle bzw. der
Zeile darüber) –, nie Formeln, Formate, Zeilen oder Blätter. Danach rechnet die App **alle Formeln der Mappe nach**
(auch blattübergreifend wie `='G 8'!E15`, ganze Spalten wie `=SUM(F:F)`, `TODAY()`) und frischt die
zwischengespeicherten Ergebnisse auf – die Datei zeigt überall die neuen Summen, auch in der Vorschau des
Explorers; Excel rechnet beim Öffnen ohnehin neu. Geteilte Formeln (Excel speichert sie nur in der ersten Zelle)
werden ausgeschrieben, falls ihre Hauptzelle geändert wird. Ersetzt wird die Mappe nur, wenn sie seit dem Lesen
niemand geändert hat und sie nicht in Excel geöffnet ist – mit Sicherungskopie im App-Ordner.

## Bauleitung

Gemeint ist die **Objektüberwachung nach HOAI, Leistungsphase 8** (Bauüberwachung und Dokumentation durch das
Büro) – nicht die Bauleitung nach § 56 BauO NRW 2018 (Bauleiterin/Bauleiter mit Erklärung gegenüber der
Bauaufsicht).

- **Bautagebuch:** ein Tagesbericht je Tag mit Nummer, Verfasser, **Wetter** und Temperatur („Wetter abrufen“: Open-Meteo
  am Ort des Vorhabens – gesendet werden nur die Koordinaten aus den Stammdaten und das Datum, erst auf Knopfdruck),
  Firmen auf der Baustelle (aus Kostenkontrolle und Gewerken, mit Personen und Tätigkeit; ein neuer Bericht
  übernimmt die Firmen des letzten), ausgeführte Leistungen, Behinderungen, Anordnungen, Besucher und **Fotos des
  Tages** (aus dem Fotoordner unter „Pfade und Benennung“, nach Aufnahmetag in Ortszeit). PDF ansehen bzw. im
  Projekt ablegen. Ein Eintrag unter „Behinderungen“ ersetzt nicht die schriftliche Behinderungsanzeige des
  Auftragnehmers (§ 6 Abs. 1 VOB/B); das Formular weist darauf hin.
- **Protokolle:** Art (Baubesprechung, Jour fixe, Baustellenbegehung, Abnahmebegehung, Planungsbesprechung),
  Nummer, Datum, Beginn/Ende, Ort, Verfasser, nächster Termin, Teilnehmer (aus den Beteiligten bzw. dem letzten
  Protokoll, anwesend/entschuldigt, E-Mail), Besprechungspunkte mit Zuständigkeit, Frist und „erledigt“; ein neues
  Protokoll übernimmt auf Wunsch die **offenen Punkte** des letzten (mit Vermerk). PDF ansehen, im Projekt ablegen
  oder **an die Teilnehmer mailen** (Entwurf mit PDF). Unter dem Protokoll steht: „Einwände bitten wir innerhalb
  einer Woche nach Zugang mitzuteilen; andernfalls gehen wir davon aus, dass das Protokoll den Besprechungsverlauf
  zutreffend wiedergibt.“ – eine Bitte, keine Anerkennung durch Schweigen.
- **Abnahmebegehung** (früher Art „Abnahme“, alte Protokolle werden genauso behandelt): zusätzlich **Vorbehalt
  bekannter Mängel** (Text, „Aus der Mängelliste übernehmen“ hängt die offenen und angezeigten Mängel an) und
  **Vertragsstrafe vorbehalten**; im PDF mit Unterschriftsfeldern für Auftraggeber, Auftragnehmer und
  Objektüberwachung. Hinweis: Die rechtsgeschäftliche Abnahme erklärt der Auftraggeber (Bauherr); das Büro bereitet
  sie vor und empfiehlt sie. Ohne Vorbehalt entfallen wegen bekannter Mängel die Rechte auf Nacherfüllung,
  Selbstvornahme, Rücktritt und Minderung (§ 640 Abs. 3 BGB, § 12 Abs. 4 und 5 VOB/B), ohne Vorbehalt der
  Vertragsstrafe der Anspruch darauf (§ 341 Abs. 3 BGB, § 11 Abs. 4 VOB/B).
- **Mängel:** Nummer, Gewerk, Firma (aus dem Gewerk) und Ort, Beschreibung, festgestellt und Frist, Status (offen,
  angezeigt, erledigt, abgenommen); überfällige rot. Wer im Filter „offene und angezeigte“ einen Mangel auf erledigt
  setzt, sieht ihn abgeblendet stehen, bis der Filter wechselt. Mängelliste als PDF (ansehen bzw. im Projekt ablegen,
  in „Mehr“), **Mängelanzeige** an die Firma
  eines Gewerks (Mailentwurf mit den offenen Mängeln als PDF). Der Text fordert zur Beseitigung bis zur Frist auf;
  fehlen Fristen, warnt die App vorher (eine angemessene Frist ist nötig, § 4 Abs. 7 bzw. § 13 Abs. 5 VOB/B) und
  lässt im Text eine Lücke. Als **„angezeigt“ mit Datum** gilt ein Mangel erst nach der Bestätigung „versendet“
  (Rückfrage nach dem Entwurf) oder wenn der Status von Hand gesetzt wird.
- **Notizen und Aufgaben:** zum Projekt oder Gewerk, mit Frist als Aufgabe (abhaken, überfällige rot und mit
  „überfällig“ beschriftet, Filter).
- **Beteiligte:** Rolle, Firma, Name, E-Mail, Telefon, Gewerk; „Aus Stammdaten und Gewerken übernehmen“ (in „Mehr“; Bauherr,
  Beteiligte der Stammdaten, Auftragnehmer); wer die Rechnungen zahlt (Vorgabe für alle Gewerke).
- **Mailverlauf:** alle Mails (`.eml`, `.msg`) aus den Korrespondenzordnern der Gewerke und den Mailordnern des
  Projekts, nach Datum, mit Gewerk, Suche in Betreff, Absender und Text (Esc leert), Vorschau mit Anhängen;
  Pfeiltasten wählen, Enter, Leertaste oder Doppelklick öffnet im Mailprogramm.
- **Bedienung:** Listen (Tagesberichte, Protokolle, Scans, erfasste Rechnungen) mit ↑/↓, Pos1 und Ende wählbar; „Öffnen“ an der Vorschau öffnet den Scan; neue Einträge bekommen den Fokus; alle
  Eingaben in Tabellen sind für Screenreader beschriftet. „PDF im Projekt ablegen“ meldet sich als Hinweis mit Pfad und „PDF öffnen“. Änderungen werden auf dem frischen Stand der
  Projektdatei gespeichert – zwei schnelle Eingaben hintereinander überschreiben sich nicht, und Nummern neuer
  Berichte und Protokolle werden erst beim Schreiben vergeben.

## Einstellungen

Seite **FABRIO** im zentralen Einstellungsdialog („Datei → Einstellungen …“, Strg+,; siehe
„Zentrale Einstellungen“ unten) mit den Abschnitten Ablage (Verweis), Rechnungen (Muster als Verweis, Erkennen
ausprobieren, Rechnungsarten, Nummer und Deckblatt), Prüfung (Vorgaben für Umlage, Einbehalt der Abschläge,
Sicherheit für Mängelansprüche bei Schlussrechnungen, Nachlass, Skonto; die Umsatzsteuer steht auf „Allgemein“ und gilt nur beim Anlegen – erfasste
Rechnungen behalten ihren Satz, auch ohne Rechnungskorrektur), Deckblatt der Rechnungsprüfung (Verweis auf Büro, Logo und Briefbogen in „Allgemein“, Unterschrift ohne
Bearbeiter im Projekt, Schlusstext), Scans (Dateiendungen; der Scanordner als Verweis auf „Pfade und Benennung“), Mailvorlagen,
Leistungsverzeichnisse (Format neuer LV-Dateien; der Dateiname als Verweis), LV als PDF (Stil, Logo in der
Kopfzeile, Fußzeile links, Felder für den Bieter, Erklärung des Bieters; ein fehlendes oder unbrauchbares Logo meldet
der Dialog, das PDF entsteht dann ohne) und Vorgabe („Alles auf die Vorgabe …“ nach Rückfrage). Gespeichert wie bisher im
gemeinsamen Konfigurationsordner (`ava.json`), also für das ganze Büro – erst mit „Übernehmen“; Esc, „Abbrechen“
fragen bei Änderungen nach, im Notbetrieb ist die Seite gesperrt. Hat ein anderer Rechner die Einstellungen
inzwischen gespeichert, führt FABRIO beide Änderungen zusammen; nur wenn beide dieselbe Angabe betreffen, überschreibt es
nichts, sondern meldet es im Dialog und zeigt dort den neuen Stand. Wechselt
der Speicherort, verwirft die Seite ihren Entwurf und sagt es.

## Dateiformate

### LV-Datei des Originalprogramms (`.aslv`)

zlib-komprimiertes XML (UTF-8 mit BOM, CRLF), Wurzel `<AVAPLANStudio V="V1.0" T="LV">`. Fast alles steht als
`<Parameter Name="…" Value="…"/>` in ParameterListen; Langtexte als RTF (WPTools) im Attribut, mit `&apos;` und
rohen Zeilenumbrüchen. Im Langtext: Absätze `\wpparid0\plain\fs20 …\par`, Farbe `\cfN`, Einzug `\liN` (bis `\pard`),
Listen `\ls1\ilvl2` (Nummerierung) bzw. `\ls2\ilvl0` (Punkt) mit `{\listtext …}` und Listentabelle hinter dem Kopf,
Textergänzungen als `{\*\bkmkstart APTSE=2_TE=B_NR=n}…{\*\bkmkend …}` (auch über zwei Absätze). Weitere Parameter
der Position (Mengenermittlung `MELinked` mit `QuantityCalc`, `Notiz`) bleiben beim Speichern unangetastet.

| Element | Inhalt |
|---|---|
| `LV` › ParameterList | Text1 (Bezeichnung), LVNr, LVDate, LVDateOffen, LVDateFrist, LVDateBegin/Ende (teils deutsch geschrieben), LVVergabeArt, LVPrName, LVPrBez/LVAGAdr/LVErsteller/LVAdrOffen (RTF), LVWaehrung, LVMwSt, KGRTyp, LVOrderBidderID (beauftragter Bieter, −1 = keiner) |
| `OZMask` | OZ1–OZ4 (Name, Count = Stellen, Step, Enabled), OZP (Positionen), OZL |
| `BieterList` › Bieter | BieterID (0 = Kostenansatz), Name, AUF (Auf-/Abschlag in %, −2 = 2 % Nachlass), GBoA, GB, GBMwSt, GBBrutto; CTR › Address (Name1 …) |
| `ItemList` | PreHint (Vorbemerkung), Folder (Abschnitt: OZ, Text1, Summen je Bieter), Point (Position), Hint (Hinweis) – mit ID |
| Point | OZ, EH (Einheit), Text1/Text2 (Kurz-/Langtext), KostGr, EV=1 (Bedarfsposition), ME (selten; die Menge steht meist beim Kostenansatz, Bieter 0), CONo (Nachtrag); BieterList mit EP, GB, GBoA |
| `Ordering` › Order | OrderID 0 (Auftrag), 2147483647 (mit Nachträgen): GB, GBBrutto |
| `Contract` › HoldList | Einbehalte (Vertragserfüllung htCO, Gewährleistung htWY) |
| `Billing`, `Paying`, `Summary`, `MMC`, `BQRPRT` | Abrechnung, Zahlungen, Druckeinstellungen – bleiben unverändert |

Schreiben (`format/aslv.ts`): Die Datei wird frisch gelesen (verlustfreies XML, `format/xmlDom.ts`: jeder
Start-Tag bleibt, wie er war) und nur geändert, was im Modell anders ist. Texte nur, wenn sich der lesbare Inhalt
ändert – dann RTF im Stil des Originals mit dessen Kopf (Schriften, Farben); Zahlen nur, wenn sich der Wert ändert,
nicht die Schreibweise; **Summen** (Positionen, Abschnitte, Bieter) nur, wo sich Preise, Mengen oder Nachlass
geändert haben. Neue Elemente bekommen den Aufbau des Originals, eine neue ID, Anlage-/Änderungsdatum und eine
Kennung wie „APNSBVTNVFOUTUCD“ (steht eine ID mehrfach in der Datei, ordnet FABRIO nach der Reihenfolge ihres Vorkommens zu); geänderte Elemente ein neues ChangeDate. Komprimiert wird mit zlib (fflate).
Gesamtbeträge werden wie in der App gerechnet (kaufmännisch auf Cent, Brutto = Netto + USt je auf Cent).

**Was eine LV-Datei nicht aufnimmt** (`ASLV_NICHT_GESPEICHERT` in `format/aslv.ts`): Auftragsdatum und -bemerkung, Status „ausgeschlossen“, Angebotsdatum, Anschrift, Skonto, Bemerkung und
Kontakt der Bieter, geänderte Preisanteile, Grund-, Wahl- und Zulagepositionen. Für diese Angaben ist im Format kein
bekanntes Feld vorhanden. Bilder, Objekte, Tabellen, Hoch-/Tiefstellung und Durchstreichung eines Langtexts bleiben, solange der
Text unverändert ist; wird er geändert, entfallen sie – vor dem Speichern gewarnt (auch nach dem Wiederherstellen eines Zwischenstands). Hat ein Kurztext in der Datei weitere Zeilen, zeigt und ändert FABRIO nur die erste, die übrigen bleiben; wird er geleert, entfallen sie mit Warnung. Beim Speichern als `.aslv` gehen sie verloren (`aslvVerluste` meldet, welche geändert
sind). Die Oberfläche sperrt bzw. kennzeichnet sie bei LV-Dateien; voll speicherbar sind sie im eigenen Format.
Nachträge (Titel, Status, Datum, Betrag) speichert FABRIO bei einer LV-Datei in der Projektdatei (`ava.nachtraege`).

### Projektdatei des Originalprogramms (`.asproj`)

Unkomprimiertes XML mit den Projektangaben und je LV-Datei (Dateiname ohne Ordner) den zwischengespeicherten
Summen: Kostenansatz, Auftrag, Auftrag mit Nachträgen, abgerechnet, gezahlt (`format/asproj.ts`). Gelesen wird sie
zum Abgleich; die App braucht sie nicht (im Büro liegen die LV-Dateien in den Gewerkeordnern). Die Summen eines LV
lassen sich darin auffrischen (`asprojSummenSetzen`), alles andere bleibt Byte für Byte.

### Eigenes Format (`.oalv`)

JSON `{ "format": "arch-tools-lv", "version": 1, "app": "…", "gespeichert": "…", "lv": { … } }` mit dem LV-Modell
der App (`lv/modell.ts`): Kopf, OZ-Maske, Preisanteile, Bieter (Nachlass, Skonto, ausgeschlossen), Gliederung mit
formatierten Texten, Positionsarten, Preisen je Bieter, Nachtragsnummern, Einbehalte, Auftrag, Nachträge.
Unbekannte Felder späterer Versionen bleiben beim Speichern erhalten.

### Excel-Export (`.xlsx`)

„Datei → Exportieren → Excel …“ schreibt eine neue Mappe (`format/excel.ts`, `format/xlsxSchreiben.ts`): Blatt „LV“ mit OZ,
Kurztext, wahlweise Langtext, Menge, Einheit, Einheitspreis, Gesamtbetrag und Art (Bedarfs-, Wahl-, Grundposition,
Zulage, Nachtrag, Stundenlohn) mit den Preisen eines Bieters bzw. des Kostenansatzes, darunter Summe, Nachlass, netto,
Umsatzsteuer, brutto; wahlweise Blatt „Preisspiegel“ mit Einheitspreis und Gesamtbetrag aller gewerteten Bieter und
des Kostenansatzes je Position und Abschnitt sowie den Summen. Gesamtbeträge der Positionen stehen als Formel
`ROUND(Menge*EP,2)` (im deutschen Excel `RUNDEN(Menge*EP;2)`) mit dem gerechneten Wert (Pauschalen und abweichende Bietermengen als Wert), Summen als Werte wie in
FABRIO gerechnet. Kopfzeile fest, A4 auf Seitenbreite, Fußzeile mit Blattname und Seitenzahl.

### GAEB DA XML 3.3

Export X81, X83 (ohne Preise), X84, X86 (mit den Preisen eines Bieters bzw. des Auftragnehmers); Import aller
Phasen als neues LV, X84 als Angebot eines Bieters (`format/gaeb.ts`). Abschnitte (`BoQCtgy`), Positionen (`Item`:
`Qty`, `QU`, `UP`, `IT`, `Provis` für Bedarfspositionen, `ALNGroupNo`/`ALNSerNo` für Grund- und Wahlpositionen,
`HourIt`, `LumpSumItem`), Hinweise (`Remark`), Texte als `<p>/<span>` mit Auszeichnung, OZ-Maske (`BoQBkdn`),
Nachlass (`DiscountPcnt`). GAEB 90 (D8x) siehe unten, GAEB 2000 (P8x) wird nicht gelesen.

- **Export nach dem Schema:** Hinweise stehen nur in Positionslisten (`Itemlist`). Vorbemerkungen vor einer
  Gliederung mit Abschnitten kommen in einen eigenen Abschnitt „0 Vorbemerkungen“, der Langtext eines Abschnitts als
  erster Hinweis seiner Positionsliste, Hinweise zwischen Abschnitten an den Anfang des folgenden Abschnitts.
  Positionen neben Abschnitten landen in einem eigenen Abschnitt „Positionen ohne Abschnitt“ (nächste freie Nummer);
  `gaebPruefen` meldet sie vor dem Export, ebenso doppelte Ordnungszahlen. Eigene Exporte werden beim Import an
  ihren Kennungen erkannt und wieder so aufgebaut wie vorher.
- **Grund- und Wahlpositionen:** Gruppen (`ALNGroupNo`) fortlaufend; eine Wahlposition gehört zu ihrer
  Grundposition bzw. zur letzten davor; beim Import wird der Bezug wieder gesetzt.
- **Preise:** `UP` mit allen Nachkommastellen des Einheitspreises, `IT` wie in der App gerundet.
- **Import fremder Dateien:** Texte mit gemischtem Inhalt („Vorher <span>fett</span> nachher“, `<br/>`) in
  Dokumentreihenfolge, Einrückung im XML als ein Leerzeichen; Zeichensatz laut Deklaration (auch in einfachen
  Anführungszeichen), sonst UTF-8 und, wenn das nicht passt, Windows-1252. Abgeschnittene oder beschädigte Dateien
  brechen mit einer Meldung ab. Doppelte Ordnungszahlen werden als Hinweis gemeldet. Wird ein Angebot desselben
  Bieters erneut eingelesen, lässt sich der vorhandene Bieter ersetzen (`gleicherBieter`); dabei verlieren
  Positionen ohne Preis in der neuen Datei ihren alten Preis.
- **Hinweise beim Einlesen:** Bedarfspositionen mit Gesamtbetrag (`Provis` „WithTotal“, GAEB 90 Kennzeichen M) zählen
  hier nicht in die LV-Summe. Ob `DiscountPcnt` Nachlass oder Aufschlag ist, folgt aus den Summen der Datei; ohne Summen
  gilt er als Nachlass (bei einem Minus mit Hinweis). Unzulässige Steuerzeichen in Texten fallen beim Schreiben weg.
- **Rangfolge:** Unvollständige Angebote (fehlende Preise) stehen hinter den vollständigen und sind
  gekennzeichnet (§ 16a Abs. 2 VOB/A prüfen); ihre Summe ist nicht vergleichbar.

### GAEB 90 (D81–D86)

Für Programme ohne GAEB DA XML: Im GAEB-Export „Format → GAEB 90“, eingelesen wird es am Inhalt erkannt wie DA XML
(neues LV, D84 als Angebot; `format/gaeb90.ts`). Sätze zu 80 Zeichen, Satzart in Spalte 1–2, Satznummer in 75–80,
Zeichensatz IBM 850, Zeilenende CR LF. Geschrieben werden 00 (Datenart in 11–12, „L“, OZ-Maske in 63–71, Ausgabejahr
„90“ in 72–73), 01 Datum, 02 Projekt, 03 Auftraggeber, 08 Währung, 11/12/31 LV-Gruppen, 20/26 Hinweise, 21
Position (OZ 3–11, Positionsart 12–13: N/G/A und N/E, Menge mit 3 Nachkommastellen ohne Komma in 24–34, Einheit
35–38), 23 Einheitspreis (13–22 mit 2 Stellen, Zehntelcent in 23) und Gesamtbetrag (25–36), 25 Kurztext, 26
Langtext (55 Zeichen je Zeile), 32 Summe der Gruppe, 99 Abschluss. Die OZ steht ohne Punkte nach der Maske (z. B.
`1122PPPP0`); höchstens 9 Stellen, nur Ziffern – sonst sperrt der Dialog den Export mit Grund (`gaeb90Pruefen`).
Texte ohne Formatierung, Listen als „- “ bzw. „1. “. Lesen nimmt Zahlen auch aus verschobenen Spalten und Dateien
ohne Füllzeichen; Unterbeschreibungen (Satz 24) werden gemeldet, nicht übernommen. **Nach der Feldbeschreibung
gebaut, nicht gegen eine Musterdatei geprüft.**

### GAEB X31 und X89 (Aufmaß, Rechnung)

Im Aufmaß unter „Mehr“: „Als GAEB X31 exportieren …“ schreibt die Aufmaßzeilen des gewählten Stands als
Mengenermittlung (`format/gaebAufmass.ts`): `QtyDeterm` mit `DP` 31 und `MethodDescription` „REB23003-2009“,
darin das LV mit den gemessenen Positionen (`Item` mit `Qty` = Summe des Stands) und je Aufmaßzeile ein
`QDetermItem` mit Zeilen `QTakeoff/@Row` im Aufbau der REB-VB 23.003 (Kennzeichen Spalte 13, Erläuterung 14–22,
Formel 91 in 30–31 mit dem Ansatz in 32–69, Blattnummer, Zeile, Index in 70–75; längerer Ort als Kommentarzeile „*“
davor, Ansätze über 38 Zeichen als Ergebnis mit dem Ansatz im Kommentar). Die erste Zeile ist der Kommentar „Aufmaß
am TT MM JJJJ …“ (ohne Datum nur „Aufmaß …“). Zeilen nur mit Text (Überschriften wie „EG“) stehen als Kommentarzeile.

„GAEB-Aufmaß oder -Rechnung einlesen (X31, X89) …“ legt einen neuen Abrechnungsstand an (vor der Vergabe wahlweise
die Mengenermittlung) und übernimmt die Zeilen über die OZ; Kommentarzeilen werden zum Ort der folgenden Zeile derselben Gruppe
(`QDetermItem`), allein stehende zu einer Textzeile; die erste Kommentarzeile der Datei gilt als Kopf, wenn sie mit
„Aufmaß“ beginnt. Positionen, deren OZ im LV nicht vorkommt (etwa Positionen ohne Abschnitt), meldet die Meldung danach.
Zwischen- und Positionssummen (Z, P) übergangen, Hilfswerte (H) und andere REB-Formeln als 91 gemeldet. Eine
Rechnung (X89) ohne Aufmaßzeilen bringt ihre Mengen als je eine Zeile; vorher fragt FABRIO, ob sie kumuliert sind
(dann zählt nur der Zuwachs gegenüber den Ständen davor; Menge 0 nimmt bisher Abgerechnetes zurück). Die Meldung danach stellt den Rechnungsbetrag laut Datei
der Summe nach Aufmaß mit den Preisen des Auftrags gegenüber. X89 gibt es nur zum Lesen, weil FABRIO keine
Rechnungen ausstellt. **Ohne Schema und Musterdatei gebaut** (Elementnamen nach Fachdokumentation und REB-Buch);
gekürzte Zeilen anderer Programme („ 910,25= 0001D0“) werden nach ihrem Aussehen gelesen.

### Abschnitt `ava` der Projektdatei

`kostenkontrolle` (gewählte Mappe), `zahler`, `gewerke` (je Kennung Firma, Ansprechpartner, E-Mail, Telefon,
Zahler, Kostengruppe), `rechnungen` (Prüfungen: Gewerk, Nummer, Art, laufende Nummer, Firma, Daten, Korrektur,
Betrag, ohne Korrektur der Umsatzsteuersatz, Datei, Status, Versand), `beteiligte`, `bautagebuch`, `protokolle`, `maengel`, `notizen`, `aufmasse` (je Gewerk und LV-Datei die
Abrechnungsstände mit Nummer, Bezeichnung, Datum, Schlussrechnung und die Aufmaßzeilen mit OZ, Stand, Ort und
Rechenansatz), `vergaben` (je Gewerk und LV-Datei Öffnungstermin, je Bieter Eingang, Endbetrag laut Angebot,
Nebenangebote, Anschrift, Kontakt, Bemerkung sowie der Vergabevorschlag), `nachtraege` (je Gewerk und LV-Datei im
Format `.aslv` die Nachträge mit Nummer, Bezeichnung, Datum, Status und Betrag), `lvTitelbild` (Bild auf dem Deckblatt der LV-PDF;
leer = bewusst ohne). Geändert wird
immer auf dem frisch gelesenen Stand der Datei (`avaDaten.ts`), damit Änderungen anderer Apps erhalten bleiben;
Schlüssel, die diese Version nicht kennt (etwa aus einer neueren Version eines Kollegen), bleiben erhalten.

## Umsetzung

| Datei | Inhalt |
|---|---|
| `format/xmlDom.ts` | verlustfreies XML (Start-Tags roh, Einrückung neuer Elemente) |
| `format/rtf.ts` | RTF lesen (Absätze, Auszeichnung, Listen, `\'xx`, `\u`) und im Stil des Originals schreiben |
| `format/aslv.ts`, `asproj.ts`, `eigen.ts`, `gaeb.ts`, `excel.ts`, `xlsxSchreiben.ts` | Dateiformate, Excel-Export |
| `lv/modell.ts`, `lv/rechnen.ts`, `lv/textbibliothek.ts` | LV-Modell, Summen, Preisspiegel, Rangfolge, Vorlagetexte |
| `lv/vergabe.ts`, `lv/vertrag.ts` | Öffnung, rechnerische Prüfung, Vergabevorschlag; festgeschriebenes Auftrags-LV, Nachtragspositionen und -prüfung |
| `lv/lvPdf.ts` | LV als PDF: Langtext-LV, Kurztext-LV, Blankett mit Deckblatt, Seitenfluss, Übertrag, Zusammenstellung; Stile Klassisch und Modern |
| `lv/druckStile.ts` | Stile der LV-PDF (für Dialog und Einstellungen, ohne pdf-lib) |
| `lv/schriften/` | Poppins (Bold, Regular, Light) mit Lizenz (SIL OFL 1.1) für den Stil „Modern“ |
| `abrechnung/kostenkontrolle.ts`, `aggregat.ts`, `ablauf.ts`, `pruefung.ts`, `benennung.ts`, `deckblatt.ts`, `mail.ts` | Kostenkontrolle, Zusammenführung, Prüfablauf, Rechnung, Dateinamen, Deckblatt (pdf-lib), .eml |
| `bauleitung/mails.ts`, `berichte.ts`, `pdfDokument.ts`, `wetter.ts` | .eml/.msg lesen, PDFs der Bauleitung, Wetter |
| `projekt.ts`, `avaDaten.ts`, `einstellungen.ts`, `dateien.ts`, `store.ts` | Projektstruktur, Abschnitt `ava`, Einstellungen, Dateizugriff, Zustand |
| `buero.ts` | Büroangaben aus „Allgemein“, Übernahme der früheren eigenen Angaben und der Umsatzsteuer |
| `platzhalter.ts` | globale Platzhalter und „i.A.“ (`bearbeiterVon`) |
| `lv/titelbild.ts` | Bild auf dem Deckblatt der LV-PDF, je Projekt in der Projektdatei |
| `lvBefehle.ts` | Dateibefehle zum LV (öffnen, neu, aus GAEB, speichern) für Datei-Menü, LV-Kopf und Kontextmenü |
| `components/…` | Oberfläche (Felder, Druckansicht, Kopfleiste aus `packages/core`) |
| `demo.ts` | erfundenes Projekt im Speicher, nur in der Entwicklung (`npm run dev:ava`, Adresse mit `?demo`) |

Gemeinsam mit den anderen Apps (`packages/core`): die Excel-Bausteine `dokumente/xml.ts`, `zip.ts`, `xlsx.ts` (von
PERMIO, der Formular-App, hierher verschoben, mit Zellen mit Typ und dem Nachrechnen `xlsxRechnen.ts`), Projektwahl, Stammdaten,
Projektdatei, Konfigurationsordner. Abgeschnittene XML-Dateien (auch GAEB, Excel, Word) führen zum Fehler „XML: unvollständig“
statt die App einfrieren zu lassen.

Die Tauri-Hülle (`src-tauri/src/befehle.rs`, auch in Arkly eingebunden) ersetzt nur vorhandene Dateien
der App (`.aslv`, `.asproj`, `.oalv`, `.xlsx`, `.xlsm`, `.pdf`, `.json`) – atomar, nach einer Sicherungskopie
(`%LOCALAPPDATA%\de.pendzialek.ava\Sicherungen`), nur mit dem Stand vom Lesen und nicht, solange Excel sie geöffnet
hat; benennt um und verschiebt nie überschreibend; übernimmt Scans aus dem Scanordner (der Scan wird erst
entfernt, wenn die Datei vollständig im Projekt liegt); öffnet Dateien und Mailentwürfe mit ihrem Programm.
Lesen, Auflisten und neue Dateien laufen über die gemeinsamen Befehle; Ersetzen, Sichern und Öffnen teilt sie sich mit
PERMIO (`packages/core/tauri/dateien.rs`).

## Tests

`npx vitest run --project ava` – LV-Format (RTF, verlustfreies XML, Anlegen, Ändern, Verschieben), GAEB,
Kostenkontrolle, Zusammenführung, Benennung, Prüfrechnung, Deckblatt, Mailentwurf, Mails lesen, Wetter, der
ganze Prüfablauf und der Zustand der App mit einem Projekt im Speicher.

Echte Dateien sind das Orakel und gehören nicht ins Repository: `.ref/` im Repository (nicht eingecheckt) bzw.
`AVAPLAN_REF` und `KOSTENKONTROLLE_REF`. Mit einer echten LV-Datei wird geprüft, dass sie unverändert byte-genau
zurückgeschrieben wird, dass die berechneten Summen denen in der Datei entsprechen und dass eine Preisänderung nur
Preis-, Summen- und Datumszeilen ändert; mit einer echten Kostenkontrolle, dass alle Formeln wie in Excel
nachgerechnet werden, alle Gewerkblätter erkannt werden und die Zusammenführung mit den PDFs des Auftragsordners
stimmt.

```bash
npx vitest run --project ava
AVAPLAN_REF=/pfad/zu/lv-dateien npx vitest run --project ava
KOSTENKONTROLLE_REF=/pfad/zur/kostenkontrolle.xlsx npx vitest run --project core --project ava
```

## Offen

- **Gegenprobe im Originalprogramm:** eine hier geänderte und eine hier angelegte LV-Datei dort öffnen, prüfen und
  wieder speichern – besonders neue Positionen, neue Bieter, geänderte Langtexte, die Vergabe (LVOrderBidderID,
  Order-Summen) und eine neue LV-Datei aus der Vorlage.
- **Abrechnung in der LV-Datei:** Aufmaße, Rechnungen und Zahlungen (`Billing`, `Paying`, `Summary`) des
  Originalprogramms werden noch nicht geschrieben, nur unverändert bewahrt – dafür fehlt eine LV-Datei mit
  erfassten Rechnungen als Muster. Bis dahin stehen Aufmaß und Rechnungen in der Projektdatei bzw. der
  Kostenkontrolle.
- **Aufmaß:** Rechenansätze mit Zahlen und Grundrechenarten (im GAEB-Austausch als freie Formel 91); die übrigen
  Formelnummern der REB 23.003 und ein gedrucktes Aufmaßblatt fehlen noch.
- **Nachträge in der LV-Datei:** Nachtragspositionen tragen ihre Nummer (CONo); eigene Order-Einträge je Nachtrag
  werden nicht angelegt, bis ihr Aufbau an einer echten Datei geprüft ist. Bis dahin stehen die Nachträge selbst in
  der Projektdatei.
- **Grund-, Wahl- und Zulagepositionen** gibt es nur im eigenen Format; ihre Kennzeichnung in der LV-Datei ist
  unbekannt.
- **Deckblatt:** mit dem Briefbogen des Büros abgleichen (Lage der Felder); die Excel-Vorlage der
  Rechnungskorrektur des Büros könnte als Vorlage dienen.
- **Mailprogramm:** `.eml` mit `X-Unsent` öffnet in Outlook als Entwurf; andere Programme zeigen die Nachricht
  nur an. Alternative wäre MAPI.
- **Steuern in der Prüfung:** Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG) und Bauabzugsteuer
  (§ 48 EStG, Freistellungsbescheinigung) sind nicht abgebildet – bei Bedarf USt 0 % eintragen und in der
  Anmerkung vermerken.
- **GAEB X31, X89 und GAEB 90** sind ohne Schemadateien und Musterdateien gebaut (aus der Arbeitsumgebung nicht
  erreichbar). Sobald echte Dateien anderer Programme vorliegen: dagegen testen, vor allem die Spalten der GAEB-90-
  Sätze 21/23 und die Elementnamen der Rechnung (X89).

## Zentrale Einstellungen

„Datei“ (Werkzeugleiste oben links, wie in allen Apps; steht auch während der Projektwahl): „Projekt öffnen …“ (Strg+O),
„LV öffnen“ (im Gewerk dessen LV-Dateien, sonst je Gewerk ein Untermenü; bei ungespeicherten Änderungen mit Rückfrage,
danach zeigt FABRIO das LV; während der Projektwahl gesperrt), „Neues LV …“ und „Neues LV aus GAEB-Datei …“ (im gewählten Gewerk),
„Aktualisieren“ (Ordner, Kostenkontrolle und Projektdatei neu einlesen), „Exportieren“ mit „PDF …“, „GAEB …“ und
„Excel …“ und „Drucken …“ (Strg+P) für das offene LV (ohne offenes LV gesperrt), dahinter „Einstellungen …“ (Strg+,).
„Einstellungen …“ öffnet die Einstellungen aller Apps auf der Seite FABRIO; der frühere eigene Dialog („Einstellungen
von FABRIO …“) ist entfallen, seine Inhalte stehen auf der Seite FABRIO. Ablage (Gewerke, Aufträge, Korrespondenz,
Archiv, Bauleitung, Mailordner, Kostenkontrolle), Muster der Rechnungsdateien und Name neuer LV-Dateien stehen dort auf
der Seite „Pfade und Benennung“; gespeichert wie bisher in `ava.json`. Siehe
[suite.md](suite.md#einstellungen-aller-apps).
