# Arkly

Werkzeuge für Architekturbüros: acht Desktop-Apps (Windows, Tauri) mit gemeinsamem Unterbau – einzeln oder alle
zusammen in der Rahmen-App Arkly (Tabs, herauslösbare Fenster). QUADRIO, TERRIO und NUMIO arbeiten mit derselben
Projektdatei (`.oap`). Die Suite heißt wie ihre Rahmen-App; das Repository heißt weiterhin `arch-tools`. Die Apps
haben neue Namen – siehe [Neue Namen](#neue-namen).

| App | Zweck | Dokumentation |
|---|---|---|
| **QUADRIO** – Flächenrechner | Flächen- und Rauminhaltsberechnung nach DIN 277 und WoFlV | unten |
| **TERRIO** – GRZ-Nachweis | GRZ/GFZ-Nachweis nach BauNVO und BauO NRW | [docs/grz-gfz.md](docs/grz-gfz.md) |
| **NUMIO** – Kostenermittlung | Massen- und Kostenermittlung nach DIN 276 | [docs/kosten.md](docs/kosten.md) |
| **ATLAS** – Projektordner | Das Setup-Tool: Projekte mit einem Assistenten anlegen und fortschreiben – Stammdaten, Grundstück, Bauherr, Umfang, Beteiligte in der Projektdatei, Ordner nach der Bürostruktur (Klick-Editor mit Bausteinen), Vorlagen-Presets; Ordner prüfen; Mails prüfen, benennen und aus Outlook ablegen; Katasterpläne aus einer QGIS-Vorlage | [docs/projektordner.md](docs/projektordner.md) |
| **RECTIO** – Entzerrung | Fotos perspektivisch entzerren und darin messen | [docs/entzerrung.md](docs/entzerrung.md) |
| **PERMIO** – Formulare | Bauantragsformulare aus SJ FORMA bequem ausfüllen – die Dateien bleiben im Original lesbar | [docs/formulare.md](docs/formulare.md) |
| **FABRIO** – AVA | Ausschreibung, Vergabe, Abrechnung und Bauleitung: Leistungsverzeichnisse (LV-Dateien des bisherigen LV-Programms oder eigenes Format), Preisspiegel, Aufträge, Rechnungsprüfung mit Deckblatt, Kostenkontrolle (Excel), Bautagebuch, Protokolle, Mängel, Mailverlauf | [docs/ava.md](docs/ava.md) |
| **LEXIO** – Baurecht | Rechtsprüfung vor dem Bauantrag: alle relevanten Vorschriften je Paragraf als Ampel, Gesetzestexte live aus den amtlichen Quellen, Regeln als austauschbares, signiertes Regelpaket (Bund, NRW, Kreis Soest, Stadt Soest) | [docs/baurecht.md](docs/baurecht.md) |
| **Arkly** – Rahmen-App (früher arch-tools) | alle Apps in einem Fenster als Tabs, einzelne in eigene Fenster herauslösen | [docs/suite.md](docs/suite.md) |

## Neue Namen

Die Apps haben eigene Produktnamen bekommen. Kennungen bleiben: Ordner unter `apps/`, Adressen (`?app=…`),
Speicher-Schlüssel, Bundle-Kennungen und die Release-Tags (`grz-v…` usw.).

| Neuer Name | bisher | letzte Version mit altem Namen |
|---|---|---|
| **Arkly** | arch-tools (Rahmen-App) | 0.18.0 |
| **ATLAS** | Projekt (Fenstertitel), Projektordner (Installer) | 0.17.0 |
| **PERMIO** | Formulare | 0.42.0 |
| **QUADRIO** | Flächenrechner | 0.33.0 |
| **TERRIO** | GRZ-Nachweis | 0.22.0 |
| **NUMIO** | Kostenermittlung | 0.19.0 |
| **RECTIO** | Entzerrung | 0.12.0 |
| **FABRIO** | AVA | 0.4.0 |
| **LEXIO** | Baurecht (erstes Release unter dem neuen Namen) | – |

Beim ersten Update unter dem neuen Namen entfernt der Installer die Installation unter dem alten Namen – aber nur,
wenn sie sicher von uns stammt (gleicher Herausgeber, gleiche Programmdatei). Läuft die alte App noch, fragt er wie
sonst auch nach (beim automatischen Update wird sie beendet). Startmenü- und Desktop-Verknüpfung werden unter dem neuen
Namen angelegt, wenn es sie vorher gab; Anheftungen an die Taskleiste löst die alte Deinstallation, sie sind neu
anzuheften. Schlägt die alte Deinstallation fehl, bleibt sie vollständig bestehen, und das nächste Update versucht es
erneut. Einstellungen und Daten bleiben erhalten, weil sie an der App-Kennung hängen, nicht am Namen. Ein MSI-Paket
ersetzt das alte, weil der Upgrade-Code gleich bleibt; Verknüpfungen mit dem alten Namen können dabei stehen bleiben
und sind dann von Hand zu löschen. Details zum Installer-Hook: `apps/<app>/src-tauri/windows/umbenennung.nsh`
(geprüft mit `scripts/nsis-hooks-pruefen.sh` in der CI).

Die Namen stehen an einer Stelle: `packages/core/src/appNamen.ts` (Name und `was` – wofür die App da ist). Regel für
Texte: Ein Verweis auf eine andere App nennt beim ersten Vorkommen in einem Text, Dialog oder einer Regelkarte den
Namen mit Erklärung – „PERMIO (Formulare)“ –, danach den Namen allein; die eigene App steht ohne Erklärung.

## Gemeinsame Bedienung aller Apps

Die Regeln für Oberfläche und Bedienung (Skalen, Fokus, Knöpfe, Überschriften, Meldungen) stehen in der
Designrichtlinie [docs/design.md](docs/design.md).

- **Farbschema** (im Menü „Darstellung und Hilfe“ der Titelleiste bzw. im Menü „Einstellungen und Hilfe“ der Kopfleiste des Rahmens): Hell, Dunkel oder wie das System
  (Auto) – wirkt sofort in allen geöffneten Apps, Fenstern und Tabs der Rahmen-App. „Zeichenfläche abdunkeln“ gibt es
  nur in Apps mit Zeichenfläche bzw. Lageplan.
- **Speicherort der Einstellungen** (in jeder App unter „Datei → Einstellungen …“ auf der Seite „Allgemein“ – sind die Einstellungen nur lesbar, zeigt die Titelleiste die
  Warnung „Einstellungen nur lesbar“, die diese Seite öffnet –, im Rahmen im Menü „Einstellungen und Hilfe“ der Kopfleiste): *Einzelplatz* – die gemeinsamen Einstellungen liegen nur auf diesem Rechner
  (`%APPDATA%\arch-tools`) – oder *Netzwerkinstallation* – sie liegen in einem Ordner auf dem Netzlaufwerk (NAS,
  Server), und alle Rechner, die ihn wählen, haben denselben Stand. Die Wahl gilt je Benutzer für alle Apps und steht
  lokal (`konfig.json`), nie auf dem Netzlaufwerk. Beim Wechsel ziehen die Einstellungen mit; liegen am Ziel schon
  welche, fragt die App: *Vorhandene übernehmen* (sie gelten, Fehlendes kommt dazu – z. B. für einen weiteren
  Rechner), *Mit diesem Rechner überschreiben* (die bisherigen bleiben als `….json.vor-umzug-JJJJ-MM-TT-hhmmss` im Ordner) oder
  *Abbrechen*. Gelöscht wird nichts. Immer nur auf diesem Rechner bleiben zuletzt geöffnete und angeheftete Projekte,
  Fenster, Farbschema und Leistenbreiten. **Ohne Netzlaufwerk** (getrennt, VPN aus) arbeiten die Apps mit der lokalen
  Kopie weiter, die bei jedem Lesen entsteht; gemeinsame Einstellungen sind dann nur lesbar, die Titelleiste zeigt
  „⚠ Einstellungen nur lesbar“, „Erneut versuchen“ prüft neu. **Mehrere Rechner** schreiben ohne sich zu
  überschreiben: Jede Änderung liest frisch und ersetzt die Datei nur, wenn sie seitdem unverändert ist (unter einer
  kurzen Sperrdatei `.<bereich>.json.sperre`); sonst wird die Änderung auf den neuen Stand angewandt, bzw. bei ganzen
  Einstellungsdialogen (FABRIO, Struktur in ATLAS) gemeldet und neu geladen. Alle Rechner einer Netzwerkinstallation
  sollten dafür auf dem aktuellen Stand sein. Im Browser liegen die Einstellungen wie bisher im Speicher des Browsers.
- **Einstellungen** (in jeder App „Datei → Einstellungen …“, in Arkly im Menü „Einstellungen und Hilfe“, überall
  Strg+,): ein gemeinsamer Dialog für alle Apps. Seite *Allgemein*: Speicherort der Einstellungen, Name des Büros,
  Kürzel der Mitarbeiter. Seite *Pfade und Benennung*: alle Pfadvorgaben und Benennungsschemata der Apps auf einer
  Seite, nach Thema gegliedert (Projekt, Ablage, Pläne und Dokumente, Export, Vorlagen) und mit der App gekennzeichnet,
  mit Platzhalter-Chips, Vorschau mit Beispielwerten, Prüfung (ungültige Zeichen, leere Pflichtfelder) und „Vorgabe
  wiederherstellen“. Änderungen gelten erst mit *Übernehmen*, für alle Seiten zugleich. Einzelheiten in
  [docs/suite.md](docs/suite.md#einstellungen-aller-apps).
- **Dialoge**: Esc schließt den obersten Dialog (in einem Eingabefeld verwirft Esc zuerst die Eingabe), der Fokus
  bleibt im Dialog und springt danach zurück.
- **Ungespeicherte Änderungen**: Vor Öffnen, Neu und Beenden fragt die App „Änderungen an ‚…‘ speichern?“ mit
  *Speichern*, *Nicht speichern* und *Abbrechen*; schlägt das Speichern fehl, bleibt das Projekt offen. Löschen und
  Ersetzen fragen mit eigenem Knopf (z. B. *Entfernen*) nach.
- **Eingaben**: Zahlenfelder lesen die deutsche Schreibweise (Komma, Tausenderpunkte „1.234,5“, Einheit „m²“, „%“).
  Ungültige Eingaben und Werte außerhalb des erlaubten Bereichs werden nicht still gekappt oder verworfen: Das Feld
  wird rot, die Meldung steht direkt darunter (z. B. „Höchstens 1,0 – gemeint 0,4?“), die Eingabe bleibt zum
  Korrigieren stehen. Meldungen erscheinen erst nach dem Verlassen des Feldes bzw. nach dem Absenden; Pflichtfelder
  tragen einen Stern. Im Stammdaten-Formular gibt es weiche Hinweise zu PLZ (fünf Ziffern), E-Mail-Adressen und
  Zeichen, die im Ordnernamen entfallen (`/ : ? …`).
- **Stammdaten** (Bauvorhaben, Adresse, Gemarkung/Flur/Flurstück, Bebauungsplan Nr./Name, Bauherr, Bearbeitung)
  stehen einmal in der Projektdatei. Jede App zeigt sie mit demselben Dialog („Stammdaten …“) und lässt sie ändern,
  ohne die App zu wechseln; andere Apps sehen die Änderung, sobald das Projekt dort neu geladen wird. Ausdrucke und
  Excel-Dateien haben denselben Kopf aus diesen Angaben, dazu den Büronamen (ATLAS → Einstellungen) und
  „Seite x von y“.
- **Koordinaten der Projektadresse:** Sobald Straße und PLZ bzw. Ort des Vorhabens eingetragen sind (und bei jeder
  Änderung, spätestens beim Speichern), fragt die App die Lage bei OpenStreetMap (Nominatim) ab und sichert sie in den
  Stammdaten der Projektdatei – in **ETRS89 / UTM 32N (EPSG:25832)** wie ALKIS NRW, dazu geographisch. In den
  Stammdaten stehen sie als „O … · N …“; **Kopieren** liefert „Ost, Nord“ mit Punkt als Dezimalzeichen, z. B. zum
  Springen in QGIS (Projekt-KBS EPSG:25832). Liegt nur ein Treffer für die Straße oder den Ort vor, steht das dabei;
  „Neu abfragen“ fragt erneut. Gesendet wird nur die Adresse des Vorhabens, eine Abfrage je geänderter Adresse; die
  Desktop-Apps erlauben dafür in ihrer CSP genau diesen Dienst (FABRIO und die Rahmen-App zusätzlich den Wetterdienst
  Open-Meteo fürs Bautagebuch, nur auf Knopfdruck). Die Umrechnung rechnet die App selbst (Krüger-Reihen,
  im Millimeterbereich genau); WGS84 und ETRS89 weichen um weniger als einen Meter ab.
- **Einstieg**: „Projekte“ in der Titelleiste aller Apps (auch ATLAS und PERMIO). Ohne geöffnetes Projekt
  zeigt jede App denselben Einstieg mit denselben Aktionen: *Projekt wählen …* (Desktop: Übersicht mit „zuletzt
  geöffnet“), *Datei öffnen …*, *Neues Projekt*. Die Projektübersicht scrollt als Ganzes (aufgeklappte Quellen werden
  nicht mehr auf die Fensterhöhe gequetscht); „Zuletzt geöffnet“ steht auf einem farbigen Streifen.
- **Projektübersicht mit Sammelordnern:** Projekte in Gruppen-, Akquise- und Archivordnern der Stammordner stehen in
  eigenen Abschnitten (Archiv = abgeschlossen, Akquise = Akquise, solange die Projektdatei nichts anderes sagt); die
  Reihenfolge der Stammordner lässt sich per Ziehen ändern – in der Übersicht und unter „Einstellungen“ von ATLAS.
- **Neues Projekt anlegen** aus jeder App (in der Rahmen-App Arkly): Der Knopf auf der Projektübersicht startet
  den Assistenten von ATLAS in dessen Tab; nach dem Anlegen führt „In … öffnen“ zurück, und QUADRIO, TERRIO, NUMIO
  und RECTIO öffnen das neue Projekt gleich. Auch über „+“ und die Startseite des Rahmens. In den einzeln
  installierten Apps gibt es den Knopf nicht (sie können ATLAS nicht starten).
- **Rollbalken** in den Farben des Schemas (schmal, abgerundet); Seitenleisten halten Platz für den Rollbalken frei,
  damit sich ihre Breite beim Wechsel der Ansicht nicht ändert.
- **Eigene Ansichten** (Ansicht-Editor in `packages/core/src/ui/AnsichtEditor.tsx`): aus einem Katalog von Feldern
  Abschnitte mit genau den benötigten Feldern zusammenstellen – Reihenfolge per Ziehen. Genutzt in PERMIO
  (Projektkarte, Antragsmerkmale); für weitere Apps (Startseite, Vorlagen) vorbereitet.
- **Datei ließ sich nicht öffnen**: Die Meldung nennt Datei und Grund in Klartext („Keine gültige Projektdatei
  (.oap) – beschädigt oder aus einer anderen Anwendung.“); technische Einzelheiten stehen aufklappbar darunter und im
  Protokoll. Ein fehlgeschlagenes Öffnen ändert das geöffnete Projekt nicht.

## QUADRIO (Flächenrechner)

Visuell gestützte Flächenberechnung für Gebäude. Grundrisse werden direkt gezeichnet oder auf einem
kalibrierten Planbild nachgezeichnet; die Anwendung ermittelt daraus:

| Kennwert | Grundlage | Ermittlung |
|---|---|---|
| **BGF** – Brutto-Grundfläche | DIN 277 | Σ BGF-Umrisse je Geschoss, getrennt nach Raumumschließung **R** (Regelfall) und **S** (Sonderfall) |
| **BRI** – Brutto-Rauminhalt | DIN 277 | Σ Umrissfläche × Geschosshöhe bzw. Volumen vom Fußboden bis zur Dachhaut (Dachform oder Dach aus IFC), unten ab **Unterkante Bodenplatte einschließlich Dämmung darunter** inkl. tiefer liegender Bereiche |
| **NRF** – Netto-Raumfläche | DIN 277 | Σ Räume = NUF 1–7 + TF 8 + VF 9 |
| **KGF** – Konstruktions-Grundfläche | DIN 277 | BGF − NRF (rechnerisch) |
| **WoFl** – Wohnfläche | WoFlV § 4 | Σ Raumfläche × Anrechnungsfaktor, gruppiert nach Wohnung |

Anrechnungsfaktoren WoFlV: lichte Höhe ≥ 2 m → 100 %, 1–2 m → 50 %, < 1 m → 0 % (auch als Teilflächen eines
Raums nach lichter Höhe), unbeheizbare Wintergärten/Schwimmbäder → 50 %, Balkone/Loggien/Dachgärten/Terrassen →
i. d. R. 25 % (Projektstandard einstellbar, max. 50 %) sowie ein individueller Faktor. Optional eine
**Vergleichsrechnung „II. BV“** (nur zum Vergleich mit Bestandsberechnungen bis 2003): gerechnet wird nach WoFlV,
nur Balkone, Loggien, Dachgärten und Terrassen zählen standardmäßig zur Hälfte; weitere Regeln der II. BV a. F.
(§ 44 Abs. 1 Nr. 2, Abs. 2, Abs. 3) sind nicht nachgebildet – so steht es auch im Bericht. **Messverfahren**
(Maßgrundlage: Planmaß Rohbau, Planmaß Fertigmaß, Aufmaß) und **Planungsunterlagen** (Eingabe, sonst die
hinterlegten Pläne) werden beim Projekt festgehalten und stehen im Kopf von Bericht und Excel (DIN 277:2021-08, 5.1);
fehlen sie, warnt der Bericht am Bildschirm, und im Druck steht im Kopf „nicht angegeben“. Fachliche Mängel
(kein BRI, selbstüberschneidende Flächen) stehen als Warnung auch im Druck.

### Funktionen

- **IFC-Import** (Archicad, Revit, …; zuerst die Art des Imports, dann was übernommen wird; unlesbare Dateien mit
  Klartext-Meldung): Geschosse, Zonen → Räume (inkl. Putzabzug und WoFlV-Faktor aus den
  Raumhöhen), BGF-Umrisse aus den Bauteilen und Dachhaut für den BRI – siehe [docs/archicad-ifc.md](docs/archicad-ifc.md)
- **Dachformen** je BGF-Umriss für den BRI: Flach-, Pult-, Sattel-, Walm-, Krüppelwalm-, Zelt-, Mansard-,
  Mansardwalm-, Tonnen- und Sheddach mit Traufhöhe, Neigungen und Firstrichtung (exakte Volumenberechnung)
- **Gauben** (Schlepp-, Flachdach-, Satteldachgaube) mit den üblichen Formeln, z. B.
  B × T² × (tan α − tan β) / 2 – in BRI, Rechenweg, Excel-Vorlage und 3D-Ansicht
- **Dachform- und Gaubenerkennung aus IFC**: Dachform, Neigung, Traufhöhe und Gauben werden aus der
  Dachhaut abgeleitet und nur übernommen, wenn sie den Rauminhalt des Modells treffen – siehe
  [docs/dach-und-gauben.md](docs/dach-und-gauben.md)
- **3D-Ansicht** der Rauminhalte (Geschosse auseinanderziehbar, Vergleich mit dem IFC-Modell); ein Klick wählt Umriss
  oder Raum, die Legende (einklappbar) erklärt Regelfall/Sonderfall und die Nutzungsgruppen; ohne BGF-Umriss ein Hinweis
  mit „Zum Grundriss“
- Zeichnen von **Polygonen** und **Rechtecken** als BGF-Umriss oder Raum
- **Raum erkennen per Klick** (Werkzeug „Erkennen“): Klick in einen umschlossenen Bereich eines DXF-/PDF-/Bildplans
  oder zwischen bereits gezeichneten Flächen erzeugt die Fläche automatisch
  - Türöffnungen bis zum eingestellten **Lückenschluss** (Standard 1,10 m) werden bündig mit der Wandflucht geschlossen
  - DXF: Kanten werden exakt auf die Plangeometrie eingepasst; Bögen (Türaufschläge) können ignoriert werden
  - PDF/Bild: dünne Linien (Türaufschläge, Möbel) werden ignoriert, solange der Raum geschlossen bleibt;
    Kanten werden auf dem Originalbild subpixelgenau an die Wandkante geschoben
- **BGF-Umriss aus dem Plan**: Werkzeug „Erkennen“ im Modus BGF-Umriss, Klick auf die Außenwand → äußere Kontur
  der zusammenhängenden Wandfläche (Außenkante der Wandschraffur bzw. Außenlinie; Öffnungen bis zum Lückenschluss
  werden überbrückt). Der Umriss ist zum Prüfen markiert (Außenmaße einschließlich Bekleidung, im Dachgeschoss bis
  zum Schnitt der Dachhaut mit der Fußbodenebene). Ohne Plan: „BGF-Umriss aus Räumen + Wanddicke …“ (nur mit
  ausdrücklicher Wanddicke, Vermerk „Näherung“). Kleine Umrisse außen am Gebäude: Hinweis „Balkon oder Loggia? → S“
- **Hintergrundpläne**: **PDF** (Seite wählbar, direkte Maßstabseingabe 1:M), **DXF** (Layer ein-/ausblenden, Einheit
  aus `$INSUNITS`, Blöcke auch gespiegelt und als Raster, Bemaßungen, Texte) sowie **PNG/JPG**; Kalibrierung über eine
  bekannte Strecke (Länge mit Einheit: „12,00 m“, „1200 cm“, „12000 mm“; Fang auf Plankanten und Eckpunkte), danach
  **Kontrollmaß** an einer zweiten Strecke mit Abweichung in % – steht als Maßgrundlage („aus Plan abgegriffen,
  Maßstab kalibriert, Kontrollmaß … Abweichung x %“) im Berichtskopf und in Excel (`projekt.kontrollmass`). Das
  Kontrollmaß gilt nur für den Plan im gemessenen Maßstab: Ein neuer Plan, Neukalibrieren oder ein anderer Planmaßstab
  verwirft es. Wird während des Ladens ein anderes Projekt geöffnet (z. B. aus ATLAS), kommt der Plan nicht hinein,
  sondern wird gemeldet; ebenso fragt der IFC-Import vor „Hinzufügen“ und „Aktualisieren“ dann erneut
- **Fang** auf Raster, Eckpunkte und Kanten (auch DXF-Geometrie und darunterliegendes Geschoss), **Alt** = Fang aus
- **Hilfslinienfang** für schräg stehende (genordete) Gebäude: Verlängerungen der Nachbarkanten, Gebäudeachsen
  und Fluchten bestehender Eckpunkte; **Shift** hält die Linie auf der Gebäudeachse, Rechtecke richten sich an ihr aus
- **Mehrfachauswahl**: Shift+Klick, Shift+Aufziehen, `Strg+A`; gemeinsam verschieben, löschen und gemeinsame Felder bearbeiten
- **Kopieren, Einfügen, Duplizieren** (`Strg+C/V/D`) – auch in ein anderes Geschoss (Regelgeschosse) – und
  Verschieben mit den Pfeiltasten (1 cm, mit Umschalt 10 cm). Beim Einfügen von Räumen in ein anderes Geschoss
  und beim Duplizieren eines Geschosses fragt die App, ob die Raumnummern an das Zielgeschoss angepasst werden und
  welcher Wohnung die Räume angehören (Vorgabe: Wohnung beibehalten)
- **Raumnummern**: Präfix je Geschoss (Vorgabe aus dem Namen: KG → -1, EG → 0, 1. OG → 1; in den
  Geschosseigenschaften einstellbar), neue Räume zählen ab der höchsten vergebenen Nummer weiter. Doppelte Nummern
  werden gemeldet; „Räume neu nummerieren“ (Listenreihenfolge oder im Uhrzeigersinn) nur auf ausdrücklichen Befehl –
  Räume aus dem IFC-Import behalten ihre Nummer, damit sie zu Modell und Plänen passen
- **Höhenlage / Split-Level**: Räume (Höhenlage Fußboden) und Umriss-Körper (Höhenversatz, ganzer Körper samt
  Dach) lassen sich nach oben und unten versetzen; tiefer liegende Räume (aus IFC automatisch erkannt) und die
  Bodenplatte gehen als eigene Posten in den BRI ein
- **IFC aktualisieren**: erneuter Import in ein bestehendes Projekt über die stabilen IFC-GlobalIds – von Hand
  geänderte Werte bleiben erhalten, Konflikte werden gemeldet
- **Nachschlagewerk** der Berechnungsregeln (`F1` bzw. „Berechnungsregeln …“ im Menü „Darstellung und Hilfe“ der Titelleiste, `?` an den Abschnitten) mit Zitaten,
  Quellenangaben, Links und Suche – zentral und je Funktion gefiltert
- **Numerische Eingabe** beim Zeichnen: Länge tippen + Enter (in Mausrichtung), `dx;dy` relativ (wie im Plan nach
  rechts und oben positiv, ebenso die Koordinatenanzeige, die Eckpunkt-Tabelle und das Messen), Rechteck `4,5x3,2`
- **Einstieg**: Ohne geöffnetes Projekt steht statt der Zeichenfläche der gemeinsame Einstieg („Projekt wählen …“ auf
  dem Desktop, „Datei öffnen …“, „Neues Projekt“). Die leere Zeichenfläche bietet dann „Plan laden …“, „IFC
  importieren …“ und Zeichnen an; „Plan laden …“ steht auch im Menü „Datei“ der Werkzeugleiste, „Kalibrieren“ bei den
  Werkzeugen. **Werkzeugleiste**: sichtbar bleiben „Speichern“, Rückgängig/Wiederholen, die Werkzeuge, der Umschalter
  BGF-Umriss | Raum und „Flächenaufstellung …“; Neu, Öffnen …, Speichern unter …, Plan laden …, IFC importieren … und
  Exportieren → Excel …/PDF …/CSV … (mit Dialog) stehen im Menü „Datei“; „Exportieren“ speichert direkt in den
  Berechnungsordner (siehe docs/excel-vorlagen.md, „Direktexport“; wandert in schmalen Fenstern ins Menü „Mehr“).
  Kantenfang rastet bei aktivem Rasterfang entlang der Kante auf das Raster; beim Kalibrieren fängt das Raster nicht.
  Erkannte BGF-Umrisse tragen „prüfen“, bis ein Eckpunkt bearbeitet wurde
- Eckpunkte ziehen, auf Kantenmitte ziehen = Punkt einfügen, Rechtsklick = Menü (am Punkt: Punkt löschen; auf einer Fläche: kopieren, duplizieren, einfügen, löschen; auch per Tastatur), Koordinaten-Tabelle
- **Abzugsflächen**: am BGF-Umriss z. B. Innenhof, Luftraum über einer Galerie oder Deckenöffnung über 1,0 m², im
  Raum z. B. Schornstein, Pfeiler, Schacht im Raum. Wird ein Raum zur Abzugsfläche, erbt er Anrechnung und Wohnung
  des Raums, in dem er liegt (Anrechnung „keine“)
- Mehrere **Geschosse**: „Geschoss …“ fügt über oder unter dem aktiven Geschoss ein (Name und Fußbodenhöhe nach der
  Lage, z. B. KG unter dem EG), Geschoss duplizieren (Regelgeschosse, die Kopie heißt nach ihrer Lage),
  darunterliegendes Geschoss einblenden. **Geschossart** Keller-, Normal- oder Dachgeschoss (ohne Angabe nach Name
  bzw. Dach): Räume im Kellergeschoss werden nicht als Wohnfläche vorgeschlagen – eine Souterrainwohnung liegt in
  einem Geschoss mit der Art „Normalgeschoss“
- **Messen**: Kettenmessung mit Summe, dx/dy und Winkel je Abschnitt, Klick auf den Startpunkt misst die Fläche
  (ohne Raum anzulegen), `Strg+C` kopiert die Messung, sie bleibt beim Werkzeugwechsel stehen (Esc löscht);
  Messungen zählen nie zu BGF, NRF oder Wohnfläche. Maßketten der ausgewählten Fläche, Maßstabsleiste
- **Beschriftung**: BGF-Beschriftung am Rand des Umrisses (außen oben links) statt auf den Räumen; Raumstempel lassen
  sich am Griff unter der Beschriftung verschieben (gespeichert, auch im Grundriss des Berichts; „Beschriftung
  zurücksetzen“ in den Eigenschaften)
- **Raumliste** nach Nummer sortiert (natürliche Sortierung); Strg+Klick wählt einzelne Räume dazu, Umschalt+Klick
  einen Bereich; „Gewählte Räume fortlaufend nummerieren …“. **Raumtabelle** aller Räume des Projekts (oberstes
  Geschoss oben, Summe je Geschoss) mit direkt bearbeitbaren Spalten (Nr., Bezeichnung, R/S, Nutzung,
  WoFlV-Anrechnung, Faktor, Wohnung, Abzug, Putzabzug); Enter bzw. ↓ springt in Nr. und Bezeichnung zur nächsten Zeile
- **Kartenlayout**: links die Karte Projekt · Geschosse · Flächen, in der Mitte die Zeichenkarte (Grundriss oder 3D),
  rechts die Karten der Auswahl bzw. des Geschosses und darunter die **Auswertung**; die Seitenkarten lassen sich in der
  Breite ziehen (bleibt gemerkt). Bedienhinweis, Zahleneingabe, Koordinaten und Maßstab stehen in der Fußzeile der
  Zeichenkarte, nichts verdeckt den Plan
- **Auswertung** rechts unten: Kurzfassung (BGF · NRF · WoFl je Geschoss) oder alle Kennzahlen, der Zustand bleibt;
  NRF/BGF und KGF/BGF in der Fußzeile der Karte; Geschoss umbenennen per Doppelklick oder F2 in der Geschossliste (Enter übernimmt, Esc verwirft)
- **Neues Geschoss**: das darunterliegende wird eingeblendet; „BGF-Umriss aus [Geschoss darunter] übernehmen“
  kopiert nur die Geometrie (ohne Dach, Körperhöhe, Höhenversatz, Umschließung) und markiert den Umriss zum Prüfen
- IFC-Import: das IFC-Modul lädt schon beim Öffnen des Dialogs, das Lesen einer Datei lässt sich abbrechen;
  Bedienhinweise in der Fußzeile der Zeichenkarte lassen sich einklappen (bleibt so); „Neu“ beginnt mit dem BGF-Umriss
- Live-Auswertung je Geschoss und gesamt
- **Flächenaufstellung** zum Drucken/PDF mit **Grundriss je Geschoss** (farbig nach Nutzungsgruppe, beschriftet,
  Maßstabsleiste, Legende, optional mit Hintergrundplan) und Raumliste je Geschoss; auf Wunsch mit **Rechenweg je
  Raum** (L × B bzw. Zerlegung in Rechtecke/Dreiecke oder Gauß’sche Formel, − Putzabzug, − Abzugsflächen,
  × Anrechnung) – die Summe der Zeilen ist exakt das Ergebnis. Im Excel-Standardlayout steht derselbe Rechenweg
  als Formeln (Blatt „Rechenweg Räume“)
- **Dachschrägen nach WoFlV**: Unter Dachformen zeigt der Grundriss die Dachflächen (First, Grate, Kehlen) und die
  Zonen der lichten Höhe (< 1 m schraffiert, 1–2 m getönt; Ansicht „Höhenlinien“). Lichte Höhe = Dachhaut −
  Dachaufbau bis zur Innenbekleidung ÷ cos α − ggf. Fußbodenaufbau (je Geschoss einstellbar) − Höhenlage des Raums.
  „Raum an Höhenlinien teilen“ setzt die Anrechnung „Raumteile nach lichter Höhe“ mit den Teilflächen ≥ 2 m /
  1–2 m / < 1 m – eine Nummer, eine NRF, nur die Wohnfläche ändert sich. Bericht und Excel (`raum.teil_h2` …) weisen
  die Teilflächen in m² aus. Gauben und Kehlbalkendecken werden dabei nicht berücksichtigt (Teilflächen prüfen)
- **Bericht für die Bauvorlage**: Umfang (Auswahl oben links, Abschnitte im Ausklapper; „Anzeige“ mit Grundrissen,
  Hintergrundplan und Rechenweg wird auf dem Rechner gemerkt) „Vollständige Flächenaufstellung“, „Bauantrag NRW (BRI + WoFl)“ und
  freie Auswahl der Abschnitte (Grundflächen und Rauminhalte, BRI-Rechenweg, Nutzungsgruppen, Raumlisten,
  Wohnflächen, Hochbaustatistik). In „Bauantrag NRW“ sind die Tabelle nach DIN 277 mit R/S-Trennung und der
  BRI-Rechenweg nicht abwählbar (§ 6 Nr. 1 BauPrüfVO NRW, Gebührentarif 3.1.1.2). Kopf aus den Stammdaten mit
  Normausgaben („DIN 277:2021-08 (Gebührentarif NRW, Tarifstelle 3.1.1.2; § 6 Nr. 1 BauPrüfVO NRW nennt
  DIN 277-1:2016-01)“, WoFlV vom 25.11.2003), Messverfahren und Planungsunterlagen, „Seite x von y“, Unterschriftszeilen (Aufsteller, Entwurfsverfasser). BGF, BRI, NRF
  und KGF getrennt nach R und S (S-Spalten nur, wenn es einen Sonderfall gibt; ebenso in CSV und Excel:
  `nrf_r`/`nrf_s`, `kgf_r`/`kgf_s`); leere Abschnitte entfallen; ein fehlender BRI, fehlendes Messverfahren bzw.
  fehlende Planungsunterlagen und selbstüberschneidende Flächen erscheinen als Warnung; keine erzwungenen
  Seitenumbrüche mehr. **Angaben für die Hochbaustatistik**: Wohnfläche und Räume je Wohnung (Wohn- und
  Aufenthaltsräume ab 6 m², Küchen unabhängig von der Größe), sonstige Nutzfläche, BRI (Excel `statistik.*`,
  `wohnung.raeume_statistik`; Zählregeln am Erhebungsbogen prüfen)
- **Prüfliste** in der Auswertung (Ampel „Prüfen“): Räume außerhalb bzw. über den Umriss hinaus (je R/S),
  NRF > BGF je Bereich, überlappende Umrisse oder Räume (z. B. versetzt eingefügte Kopie; Abzugsflächen
  ausgenommen), breite Bereiche ohne Raum, doppelte Raumnummern, Räume ohne Wohnung, „keine Wohnfläche“ im
  Wohngeschoss (eine Meldung je Geschoss), „Keine Wohnfläche erfasst“ im ganzen Projekt trotz Wohnräumen nach
  Name, „voll“ im Dachgeschoss, S-Umrisse ohne obere Begrenzung, selbstüberschneidende Flächen,
  Abzugsflächen mit eigener, vom umgebenden Raum abweichender Anrechnung bzw. außerhalb aller Räume (Warnung, wenn sie
  angerechnet, aber anders als der Raum keiner Wohnung zugeordnet sind), Räume nicht im
  Raumkatalog (mit eigenem Katalog), zum Prüfen markierte Umrisse – Warnungen und Hinweise; ein Klick wählt die
  Fläche. Ragt ein Raum über den Umriss, lässt er sich in den Eigenschaften „auf den Umriss beschneiden“
- **Raumkatalog**: Die Bezeichnung schlägt Raumnamen vor; ein Katalogname setzt Nutzungsgruppe (ggf. Nutzungsart)
  und WoFlV-Anrechnung, gekennzeichnet als Vorschlag „aus Katalog“. Der Katalog des Büros liegt im
  Konfigurationsordner (`raumkatalog.json`, Liste aus `{ "name", "nutzung", "nutzungsart", "wofl" }`), sonst gilt
  eine kleine Vorgabe (u. a. getrennt „Abstellraum (in der Wohnung)“ / „Abstellraum/Keller (außerhalb)“,
  „HWR (in der Wohnung)“ / „Waschküche“). Neue Räume übernehmen Nutzung und Anrechnung vom zuletzt angelegten Raum
  des Geschosses; die Wohnung wird aus den vorhandenen gewählt (Schreibvarianten wie „WE01“ werden zu „WE 01“)
- **Nutzungsart** als optionale zweite Ebene unter der Nutzungsgruppe (z. B. 7.1): Liste des Büros in
  `nutzungsarten.json` (`{ "nr", "bezeichnung" }`); die Gruppe folgt der ersten Ziffer, die Auswertung summiert
  weiter je Gruppe. Die vollständige Tabelle der DIN 277 wird nicht mitgeliefert (urheberrechtlich geschützt)
- **Excel-Export** (.xlsx) im Standardlayout oder mit **eigener Vorlage** – siehe [docs/excel-vorlagen.md](docs/excel-vorlagen.md);
  BGF auch je Teilfläche (`{{bgf.name}}`, `{{bgf.flaeche}}` …), leere Blöcke entfallen, bedingte Abschnitte
  mit `{{#wenn raum[nebenflaeche]}}` … `{{/wenn}}`
- **CSV-Export** für das Öffnen in Excel: Semikolon als Trennzeichen, Dezimalkomma ohne Tausenderpunkte, UTF-8 mit
  Kennung (BOM). Eingegebene Texte, die Excel sonst als Zahl, Datum oder Formel läse (Raumnummer `1.05` → 1. Mai,
  `=…`, `+…`), stehen als Textformel `="1.05"` in der Datei – Excel zeigt `1.05`; Texte über 255 Zeichen beginnen
  stattdessen mit einem Hochkomma. Wer die Datei mit einem anderen Programm einliest, muss diese Schreibweise auflösen
- **Dateinamen**: „Speichern“ (`Strg+S`) schreibt in die geöffnete Datei, „Speichern unter“ (`Strg+Shift+S`) fragt neu;
  Exporte heißen `<Projektdatei> WoFl+BGF+BRI`, `<Projektdatei> GRZ+GFZ` bzw. `<Projektdatei> Kosten <Stufe>`
  und landen vorgeschlagen im Ordner der Projektdatei
- **TERRIO** (GRZ/GFZ-Nachweis) als eigene App im selben Repository (`apps/grz`), die dieselbe Projektdatei öffnet –
  siehe [docs/grz-gfz.md](docs/grz-gfz.md)
- **NUMIO** (Massen- und Kostenermittlung nach DIN 276) als eigene App (`apps/kosten`): Mengen aus dem Projekt mit
  Nachweis im Grundriss und im 3D-Modell, Kennwerte mit Bandbreite, Kennwertkatalog, Kostenstände – siehe
  [docs/kosten.md](docs/kosten.md)
- **ATLAS** (Projektordner) als eigene App (`apps/ordner`): Assistent für neue und bestehende Projekte
  (Stammdaten, Grundstück, Bauherr, Umfang, Beteiligte, Vorlagen, Zusammenfassung und Trockenlauf), alles in der
  Projektdatei (`.oap`) des Projektordners, **Struktur-Editor zum Klicken** (Mehrfachauswahl, Ziehen, Kopieren in
  mehrere Ordner, **Bausteine** für wiederkehrende Unterordner wie Gewerke), **Vorlagen-Presets** aus
  einem eigenen Vorlagenordner (Datei oder Ordner → Zielordner, Dateiname nach dem Schema des Büros,
  `.dotx`/`.xltx` werden Dokumente), Ordner prüfen – siehe [docs/projektordner.md](docs/projektordner.md)
- **Gemeinsame Basis aller Apps** (`packages/core`): Konfigurationsordner für übergreifende Einstellungen
  (`platform/konfig.ts`, Einzelplatz oder Netzwerkinstallation, Wahl in `ui/Speicherort.tsx`), die Projektdatei im Projektordner finden, gezielt ergänzen und anlegen
  (`projektdatei.ts`, `platform/projektordner.ts`), Stammdaten-Dialog für Projektordner ohne Projektdatei
  (`ui/Stammdaten.tsx`), Projektübersicht als Startseite (`ui/ProjektUebersicht.tsx`) und Projektwahl für
  QUADRIO, TERRIO, NUMIO und RECTIO (`ui/ProjektWahl.tsx`: Projektordner wählen,
  Projektdatei öffnen oder – wenn sie fehlt – mit den Stammdaten anlegen); unbekannte Abschnitte der Projektdatei
  bleiben erhalten
- **Projektübersicht** beim Start (Desktop, auch über „Projekte“ in der Titelleiste): Projektordner aus den
  Stammordnern der gemeinsamen Einstellungen, zuletzt geöffnete vorne; ein Klick öffnet die Projektdatei des
  Projekts – fehlt sie, werden die Stammdaten erfasst und sie wird angelegt. „Datei öffnen …“ bleibt
- **Projektdaten** (Projektcode, Adresse, Grundstück mit Gemarkung/Flur/Flurstück, Bauherr mit beliebig vielen
  E-Mail-Adressen und Telefonnummern) im Dialog; als Platzhalter für Excel-Vorlagen (`{{bauherr.name}}` …)
- Rückgängig/Wiederholen (QUADRIO nennt den Schritt im Tooltip), automatische Zwischenspeicherung (IndexedDB; ein
  wiederhergestellter ungespeicherter Stand wird mit Zeitpunkt gemeldet und lässt sich verwerfen; QUADRIO sichert vor
  dem Schließen, Andocken oder Update in Arkly noch die letzte Änderung; ist beim Start schon ein anderes Projekt
  offen, bietet QUADRIO ungespeicherte Änderungen der letzten Sitzung an, statt sie zu überschreiben); stürzt eine App kurz nach dem Laden des
  Zwischenstands ab, startet sie beim nächsten Mal ohne ihn und bietet „Trotzdem laden“ an (alle Apps)
- **Projektarchiv** `*.oap` (ZIP): Projekt, Planbilder, Dachmodell sowie die
  Originaldateien der Importe (IFC, DXF, PDF) und die Excel-Vorlage – auf einem anderen Rechner vollständig
  wieder zu öffnen, inkl. IFC-Modell in der 3D-Ansicht. Ältere `*.flaeche.json` lassen sich weiter öffnen.

#### Tastenkürzel

| Taste | Funktion |
|---|---|
| `V` / `P` / `R` / `E` / `M` / `K` | Auswählen / Polygon / Rechteck / Erkennen / Messen / Kalibrieren |
| `?` | alle Tastenkürzel der Zeichenfläche (auch der Knopf in der Fußzeile) |
| `B` / `N` | neue Flächen als BGF-Umriss / Raum zeichnen |
| `Enter` | Polygon schließen bzw. Zahleneingabe übernehmen |
| `Backspace` | letzten Punkt bzw. letzte Ziffer entfernen |
| `Esc` | Eingabe, Entwurf, Messung bzw. Werkzeug verwerfen, zuletzt Auswahl aufheben |
| `Entf` (oder `Backspace` ohne laufende Eingabe) | ausgewählte Fläche(n) löschen |
| `Shift`+Klick / `Shift`+Ziehen | Mehrfachauswahl / Auswahlrahmen |
| `Strg+A` | alle Flächen des Geschosses wählen |
| `Strg+C` / `Strg+V` / `Strg+D` | Flächen kopieren / einfügen (in ein anderes Geschoss deckungsgleich) / duplizieren |
| Pfeiltasten (`Umschalt`) | Auswahl um 1 cm (10 cm) verschieben |
| `Tab` / `Umschalt+Tab` | nächste / vorige Fläche wählen (nach einem Klick in die Zeichenfläche) |
| `Strg+N` / `Strg+O` / `Strg+S` / `Strg+Shift+S` / `Strg+P` | Neu / Öffnen / Speichern / Speichern unter / Flächenaufstellung |
| `F1` | Nachschlagewerk der Berechnungsregeln |
| `F` / `Pos1` | Einpassen (alles zeigen), auch in der 3D-Ansicht |
| `Strg+Z` / `Strg+Y` | Rückgängig (beim Zeichnen zuerst der letzte Punkt) / Wiederholen |
| Mausrad / mittlere Maustaste / `Leertaste`+Ziehen | Zoomen / Verschieben |

## Aufbau des Repositorys

Ein Repository mit npm-Workspaces, acht Apps, einem gemeinsamen Unterbau und dem Regelpaket von LEXIO (Baurecht):

```
packages/core/       gemeinsamer Unterbau (TypeScript-Quelltext, in den Apps als @core/… eingebunden)
  src/               Geometrie, Projektformat (.oap), IFC-Import, Dachformen und Gauben, DIN-277-
                     Berechnung, Lageplan-Flächen, Namensschema des Büros (namensschema.ts: Kürzel, Stellen im
                     Dateinamen, Plannummern, Indizes – für alle Apps, je Projektdatei mit Kopie)
  src/excel/         Excel-Vorlagen-Engine (Platzhalter, Blöcke, Formeln), Vorlagenspeicher
  src/dokumente/     Office-Dateien verlustfrei lesen und zellgenau ändern (XML mit Lage im Quelltext, ZIP, Excel),
                     Formeln einer Mappe nachrechnen (auch blattübergreifend)
  src/platform/      Speichern/Öffnen (Tauri-Dialog bzw. Download), web-ifc, Protokoll, Farbschema
  src/ui/            Titelleiste, Protokoll-Fenster, Excel-Dialog, Eingabefelder, Dialoge (Dialog.tsx: Esc, Modal;
                     Rueckfrage.tsx: Rückfragen und Meldungen), Grund-Styles (base.css), Ansicht-Editor
                     (AnsichtEditor.tsx, ansicht.ts), Ziehen mit dem Zeiger (ziehen.ts), ziehbare Leisten (Leiste.tsx)
  tauri/commands.rs  gemeinsame Tauri-Befehle, per include! in alle Tauri-Hüllen eingebunden
apps/flaechenrechner/  QUADRIO (Flächenrechner, dieses Tool): Zeichenfläche, Bericht, Excel, DXF/PDF, 3D
apps/grz/              TERRIO (GRZ/GFZ-Nachweis): Lageplan, Nachweis zum Drucken, Excel – siehe docs/grz-gfz.md
apps/kosten/           NUMIO (Kostenermittlung nach DIN 276): Mengen, Kennwerte, Kostenstände, Druck, Excel – siehe docs/kosten.md
apps/ordner/           ATLAS (Projektordner): Assistent (neu/fortschreiben), Struktur-Editor, Vorlagen-Presets, Ordner prüfen, Katasterpläne – siehe docs/projektordner.md
apps/entzerrung/       RECTIO (Entzerrung) – Fotos entzerren und messen: Homographie, Fluchtlinien, Verzeichnung, WebGL – siehe docs/entzerrung.md
apps/formulare/        PERMIO (Formulare) – FORMA-Formulare ausfüllen: Formatkern (.frmsjf), Formular- und Feldansicht, Projektkarte, Verlauf, Projektordner – siehe docs/formulare.md
apps/ava/              FABRIO (AVA) – Ausschreibung, Vergabe, Abrechnung, Bauleitung: LV-Formate (.aslv, .oalv, GAEB), Preisspiegel, Kostenkontrolle, Rechnungsprüfung, Bautagebuch – siehe docs/ava.md
apps/baurecht/         LEXIO (Baurecht) – Rechtsprüfung vor dem Bauantrag: Ampel je Paragraf, Rechtsstand, Geodienste, Prüfprotokoll – siehe docs/baurecht.md
packages/baurecht-regeln/  Regelpaket von LEXIO (Module je Gebiet, je Norm und Fassung eine Regeldatei), Werkzeuge, Wächter
apps/suite/            Rahmen-App Arkly: alle Apps in einem Fenster (Tabs, herauslösbare Fenster) – siehe docs/suite.md
```

Jede App hat ihre eigene Tauri-Hülle (`apps/<app>/src-tauri`), eigenen Installer und eigene Releases.
QUADRIO, TERRIO und NUMIO öffnen dieselbe Projektdatei (`.oap`): QUADRIO liefert Gebäude, Geschosse und
Flächen, TERRIO pflegt Lageplan und Festsetzungen, NUMIO Positionen, Kennwerte und
Kostenstände. Was eine App nicht kennt, bewahrt sie beim Speichern. Weil jede App mit ihrer eigenen
Kopie arbeitet, liest sie beim Speichern die Zieldatei neu und führt zusammen (`packages/core/src/zusammenfuehren.ts`):
Was sie seit dem Öffnen nicht geändert hat, kommt aus der Datei – Änderungen anderer Apps gehen nicht verloren.

Die gesamte Berechnung läuft im Frontend. Tauri liefert nur Fenster und nativen Dateidialog; ohne Tauri
fällt `packages/core/src/platform/files.ts` automatisch auf Browser-Mechanismen zurück. Damit ist jeder
Web-Build (`apps/<app>/dist/`) ohne Änderungen als statische Webanwendung einsetzbar.

## Entwicklung

Voraussetzungen: Node.js ≥ 20; für die Desktop-Apps zusätzlich Rust (stable) und unter Windows
die WebView2-Runtime (in Windows 10/11 enthalten) sowie die MSVC-Build-Tools.

```bash
npm install              # alle Workspaces
npm run dev              # QUADRIO unter http://localhost:1420
npm run dev:grz          # TERRIO unter http://localhost:1430
npm run dev:kosten       # NUMIO unter http://localhost:1440
npm run dev:ordner       # ATLAS unter http://localhost:1450
npm run dev:entzerrung   # RECTIO unter http://localhost:1460
npm run dev:formulare    # PERMIO unter http://localhost:1470
npm run dev:ava          # FABRIO unter http://localhost:1490 (Demo-Projekt: http://localhost:1490/?demo)
npm run dev:baurecht     # LEXIO unter http://localhost:1500
npm run dev:suite        # Rahmen-App Arkly unter http://localhost:1480 (nach npm run build)
npm test                 # alle Tests (Unterbau und Apps, vitest)
npm run typecheck        # TypeScript für alle Workspaces
npm run build            # Web-Builds aller Apps nach apps/<app>/dist/

npm run tauri:dev        # QUADRIO als Desktop-App
npm run tauri:dev:grz    # TERRIO als Desktop-App
npm run tauri:dev:kosten # NUMIO als Desktop-App
npm run tauri:dev:ordner # ATLAS als Desktop-App
npm run tauri:dev:entzerrung # RECTIO als Desktop-App
npm run tauri:dev:formulare  # PERMIO als Desktop-App
npm run tauri:dev:ava        # FABRIO als Desktop-App
npm run tauri:dev:baurecht   # LEXIO als Desktop-App
npm run tauri:dev:suite      # Rahmen-App Arkly als Desktop-App
npm run tauri:build -w flaechenrechner   # Windows-Installer unter apps/<app>/src-tauri/target/release/bundle/
```

Der Workflow **Build & Release** (GitHub Actions) baut je App die Windows-Installer und veröffentlicht ein
GitHub-Release (mit Web-Version als ZIP), sobald die Version der App auf `main` erhöht wird:
QUADRIO als `v<version>`, TERRIO als `grz-v<version>`, NUMIO als `kosten-v<version>`,
ATLAS als `ordner-v<version>`, RECTIO als `entzerrung-v<version>`, PERMIO als `formulare-v<version>`,
FABRIO als `ava-v<version>`, LEXIO als `baurecht-v<version>`,
die Rahmen-App Arkly als `suite-v<version>` (die Versionen setzt der Lauf selbst, siehe unten). Das Release trägt den
Produktnamen, das Tag die Kennung.
Die Version steht je App in
`package.json`, `src-tauri/tauri.conf.json` und `src-tauri/Cargo.toml` und muss dort überall gleich sein.
Manuell gestartet wird die gewählte App in ihrer aktuellen Version (neu) gebaut. Die CI prüft zusätzlich
alle Tauri-Hüllen mit `cargo check`. Im PR laufen die Tests auch unter Windows: core, wenn der PR core, die TS-
bzw. Vitest-Konfiguration oder Abhängigkeiten berührt, und jede App, deren Tests er ändert; sonst endet der Check
„Tests (Windows)“ grün ohne Tests.

### Automatische Updates

Die Desktop-Apps suchen kurz nach dem Start und danach alle sechs Stunden nach einer neuen Version. Ist eine
verfügbar, erscheint in der Titelleiste „Update x.y.z“; ein Klick lädt den signierten Installer, installiert
ihn und startet die Anwendung neu. Der Versionsknopf in der Titelleiste sucht auch von Hand. Die Web-Versionen
aktualisieren sich nicht selbst.

- Jede App fragt ihr eigenes Manifest ab: `releases/download/updater/<app>.json` (Release „updater“). Der
  Release-Workflow legt es nach jedem Build aus dem `latest.json` des App-Releases dort ab.
- Die Installer werden mit dem privaten Schlüssel signiert (GitHub-Secrets `TAURI_SIGNING_PRIVATE_KEY` und
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`); der öffentliche Schlüssel steht je App in
  `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`). Der Workflow bricht ab, wenn er vom Secret
  `TAURI_UPDATER_PUBKEY` abweicht.
- **Versionen setzt der Release-Lauf** (nach dem Muster von Changesets): Ein PR ändert keine Version, sondern legt
  eine Notiz `.versionen/<zweig>.json` an – je App die Stufe (`patch`, `minor`, `major`) und ein Satz für die
  Release-Notiz (`.versionen/LIESMICH.md`). Die CI prüft im PR (Schritt „Versionen prüfen“,
  `scripts/versionen-pruefen.mjs`), dass jede geänderte App (Code unter `apps/<app>/` bzw. `packages/core`, dann alle
  Apps außer Arkly; Doku und Tests nicht) in einer gültigen Notiz steht und keine Version geändert ist. Nach dem Merge
  sammelt der Release-Lauf alle Notizen, hebt je App die größte Stufe über die höchste veröffentlichte Version, setzt
  Arkly (Minor, wenn eine App Minor oder Major erhöht, sonst Patch), löscht die Notizen, committet das als
  github-actions nach main und baut daraus; die Sätze stehen in der Release-Notiz (`scripts/versionen-setzen.mjs`).
  Dateien mit verschiedenen Namen kollidieren nie – parallele PRs streiten nicht mehr um Nummern. Dateien im
  Wurzelverzeichnis (`package.json`, `package-lock.json`, `tsconfig*`) prüft die CI nicht: Ändert sich dort
  Ausgeliefertes (etwa eine Abhängigkeit), die betroffenen Apps selbst in die Notiz schreiben. Liegengebliebene Notizen
  arbeitet „Build & Release“ beim nächsten Lauf oder von Hand gestartet ab. Eine neue App gehört
  in beide Listen (`release.yml` und `scripts/versionen-pruefen.mjs`).
- Für einen lokalen `tauri:build` müssen dieselben beiden Variablen gesetzt sein, sonst scheitert das
  Signieren der Update-Dateien. `tauri:dev` braucht sie nicht.
- Versionen ohne Updater (Flächenrechner bis 0.9.4, GRZ-Nachweis bis 0.2.3, Kostenermittlung 0.1.0) müssen
  einmal von Hand über den Installer aktualisiert werden.

## Hinweise zur Normanwendung (QUADRIO)

- Die Raumumschließung R/S wird je BGF-Umriss festgelegt; Räume übernehmen sie vom Umriss, in dem sie liegen
  (ein Balkonraum auf einem S-Umriss zählt zur NRF S), lassen sich aber von Hand festlegen. Der IFC-Import setzt
  Balkone, Loggien und Terrassen auf S und nennt Terrassen im Importbericht. Die Auswertung warnt getrennt, wenn
  NRF (R) > BGF (R) oder NRF (S) > BGF (S).
- **Ebenerdige Terrasse** (nicht unterbaut, nicht konstruktiv fest mit dem Gebäude verbunden): gehört nicht zur BGF
  und NRF (DIN 277:2021-08, 6.1 a), zählt aber zur Wohnfläche (§ 2 Abs. 2 Nr. 2 WoFlV). Im Raum unter
  „Raumumschließung“ „außerhalb der BGF – nur Wohnfläche“ wählen (Katalog: „Terrasse (ebenerdig, nicht
  unterbaut)“); unterbaute Terrassen und Dachterrassen sind S.
- **S-Umrisse** (Balkon, Loggia, Dachterrasse): Die obere Begrenzung ist Pflichtangabe (DIN 277:2021-08, 7.1) –
  überdeckt bis Oberkante der Überdeckung (bei übereinanderliegenden Balkonen i. d. R. die Geschosshöhe: „überdeckt“
  bestätigen), nicht überdeckt bis Oberkante Brüstung bzw. Geländer (Körperhöhe), ohne Umwehrung 0. Ohne Angabe
  rechnet der BRI mit der Geschosshöhe und warnt. Die Bodenplatte wird unter S-Umrissen nur auf ausdrücklichen
  Wunsch angesetzt.
- Geschosshöhe und Bodenplatte beziehen sich auf den Fußboden in derselben Bezugsebene wie die Geschosskoten
  (i. d. R. OK Fertigfußboden); die Bodenplatte zählt von der Unterkante der Boden- bzw. Fundamentplatte
  einschließlich darunter liegender Dämmschichten bis zu dieser Bezugsebene; Einzel- und Streifenfundamente zählen
  nicht.
- KGF wird rechnerisch als BGF − NRF ermittelt; sie ist nur aussagekräftig, wenn alle Räume erfasst sind.
- Dachschrägen: Anrechnung „Raumteile nach lichter Höhe“ mit Teilflächen ≥ 2 m / 1–2 m / < 1 m (aus dem IFC
  automatisch); die Wohnfläche ergibt sich exakt als ≥ 2 m + ½ × 1–2 m. Steht ein Raum im Dachgeschoss auf „voll“,
  erinnert ein Hinweis daran, die lichte Höhe zu prüfen.
- **Abzugsflächen im Raum** (§ 3 Abs. 3 WoFlV): Sie erben die WoFlV-Anrechnung und Wohnung des Raums, in dem sie
  liegen, und mindern wahlweise „NRF und Wohnfläche“ (Schornstein, Pfeiler über 0,1 m² und 1,50 m Höhe, Schacht im
  Raum), „nur Wohnfläche“ (Treppe mit mehr als drei Steigungen samt Absätzen – bleibt in der NRF des Raums; für
  VF 9 die Treppe als eigenen Raum zeichnen) oder
  „nur NRF“ (Pfeiler bis 0,1 m², der zur Wohnfläche zählt).
- „Automatisch nach Raumname“ ist ein Vorschlag: Treppenhaus/Treppenraum zählt nicht, ein Raum mit Treppe
  (z. B. „Diele/Treppe“) zählt ohne die Treppenfläche, Hauswirtschaftsraum zählt, Waschküche nicht; Räume eines
  Kellergeschosses (Geschossart) zählen nicht. Die Nutzungsgruppe entscheidet nicht über die Wohnfläche.
- Beim IFC-Import schlägt QUADRIO die Nutzungsgruppe nach DIN 277:2021-08 vor (u. a. Abstellraum,
  Keller, Garage, Hauswirtschaftsraum → NUF 7, Galerie → NUF 1, Lager/Archiv → NUF 4). Eine kleinere
  IFC-Nettofläche wird als „Abzug aus IFC-Nettofläche“ je Raum übernommen; Werte deutlich abseits von 3 % nennt der
  Importbericht einzeln. Geschosse ohne Wände (z. B. Spitzboden) erhalten keine BGF – der Bericht weist darauf hin.
- Aus dem Modell erkannte Dachformen tragen ihre Abweichung zum Modell als Fußnote im BRI-Rechenweg.
- Automatisch erkannte Flächen immer kontrollieren (Maße der Auswahl werden angezeigt). Bei Rasterplänen hängt die
  Genauigkeit von der Planqualität ab; DXF-Pläne liefern exakte Kanten.
- **Gespiegelte Elemente in DXF-Plänen** (im CAD-Programm gespiegelte Türblöcke, Bögen, Texte): Sie stehen in der Datei in
  ihrem eigenen Koordinatensystem (Normale 0, 0, −1) und werden beim Einlesen an die richtige Stelle zurückgespiegelt.
  Blöcke als Raster werden Zeile für Zeile und Spalte für Spalte dargestellt; ist ein Raster zu groß, erscheint nur das
  erste Element, und beim Laden steht ein Hinweis
- DWG wird nicht direkt unterstützt – bitte als DXF exportieren. Archicad-PLN ist ein geschlossenes Format –
  bitte IFC exportieren.
- Dachformen spannen sich über das umschließende Rechteck in Firstrichtung auf; bei L-/T-Grundrissen mit
  mehreren Firsten den Umriss in Teilflächen mit je eigenem Dach aufteilen.
- Die Ergebnisse ersetzen keine fachliche Prüfung.

## Lizenz

MIT – siehe [LICENSE](LICENSE).
