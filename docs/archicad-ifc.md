# Archicad → QUADRIO (IFC)

Archicad-Projektdateien (`.pln`) sind ein proprietäres, nicht dokumentiertes Binärformat von
Graphisoft und lassen sich außerhalb von Archicad nicht lesen. Der verlässliche Weg ist der
**IFC-Export**, den Archicad ohne Zusatzsoftware beherrscht. QUADRIO (Flächenrechner) übernimmt daraus:

| Archicad | IFC | QUADRIO |
|---|---|---|
| Geschosse | `IfcBuildingStorey` (Name, Höhe) | Geschosse mit Fußbodenhöhe; Geschosshöhe = Abstand zum nächsten Geschoss darüber (siehe unten) |
| Zonen | `IfcSpace` (Nummer = Name, Zonenname = LongName) | Räume mit Nummer und Bezeichnung, Nutzungsgruppe per Stichwort vorbelegt |
| Nettofläche der Zone | `Qto_SpaceBaseQuantities.NetFloorArea` | Putzabzug je Raum (z. B. 3 % bei Rohbaumaßen) |
| Zonenkörper unter Dachschrägen | 3D-Geometrie der Zone | WoFlV-Faktor aus lichten Höhen (≥ 2 m / 1–2 m / < 1 m), exakt aus den Deckenflächen |
| Wände, Stützen, Fenster, Türen, Vorhangfassaden | Bauteilgeometrie | BGF-Außenumriss je Geschoss, exakt auf die Bauteilkanten eingepasst |
| Dach, Dachdecken | `IfcRoof`, `IfcSlab` (ROOF) | Dachhaut für den BRI („Dach aus Modell“) |
| gesamtes Modell | Bauteilgeometrie | Geschossschnitt (Standard 1,00 m über Fußboden) als hinterlegter Vektorplan je Geschoss |
| Fußbodenhöhe der Zone | 3D-Geometrie der Zone | Höhenlage des Raums (Split-Level), wenn er mindestens 5 cm vom Geschossfußboden abweicht |
| Bodenplatte | `IfcSlab` am Fußboden des untersten Geschosses (Oberseite höchstens 0,60 m darunter) | Bodenplatte (Sohle) des untersten Geschosses – der BRI zählt ab ihrer Unterseite |
| Gelände, Lageplan-Bauteile | `IfcSite`, `IfcGeographicElement`, Bauteile des Lageplan-Geschosses | Lageplan-Flächen und Geländemodell (Höhenfeld) |
| GlobalId | `IfcRoot.GlobalId` | Zuordnung beim erneuten Import („IFC aktualisieren“) |

## Wohnfläche und Wohnung

Mit der Option „als Wohnfläche anrechnen“ schlägt der Import die WoFlV-Einstufung nach dem Raumnamen vor
(Faktor aus den lichten Raumhöhen). Die WoFlV verlangt die Wohnfläche **je Wohnung**; deshalb wählt man, wie
die Räume den Wohnungen zugeordnet werden:

- **eine Wohnung für alle Geschosse** (Vorgabe „WE 01“, z. B. Einfamilienhaus, Maisonette),
- **je Geschoss eine Wohnung** (Wohnung = Geschossname) – der Bericht weist darauf hin, dass das bei
  Wohnungen über mehrere Geschosse falsch gegliedert ist,
- **aus der Zonenkategorie** (IFC-Objekttyp der Zone, `IfcSpace.ObjectType`) – Räume ohne Kategorie bleiben
  ohne Wohnung und werden im Bericht gezählt.

Räume in einem Kellergeschoss werden nicht als Wohnfläche vorgeschlagen; ob ein Geschoss ein Kellergeschoss ist,
richtet sich nach der **Geschossart** (Geschosseigenschaften), ohne Angabe nach dem Namen (KG, UG, Keller).

## Split-Level und Bodenplatte

Die Fußbodenhöhe eines Geschosses ist der flächengewichtete Median der Zonenunterseiten (die Höhe, auf der der größere Teil der Zonenfläche liegt). Liegt eine
Zone mindestens 5 cm tiefer oder höher, erhält der Raum eine **Höhenlage** (z. B. −0,60 m); der Import
meldet das. In QUADRIO lässt sich die Höhenlage auch von Hand eintragen – nach oben wie nach unten.
Bei Umrissen heißt sie **Höhenversatz Körper**: Sie verschiebt den ganzen Körper samt Dach, seine
**Körperhöhe** (leer = Geschosshöhe) bleibt. Ein Raum ohne eigene Höhenlage liegt auf der Unterkante des
Umrisses, in dem er liegt (0,000 heißt ausdrücklich: auf dem Geschossfußboden).

Über einem Geschoss darunter (z. B. Keller) verschiebt eine Absenkung nur die Grenze zwischen den Geschossen –
dieser Rauminhalt steckt schon im Geschoss darunter und wird nicht doppelt gezählt.

Der **BRI** reicht nach DIN 277:2021-08 (7.1) im untersten Geschoss bis zur Unterkante der Boden- bzw.
Fundamentplatte einschließlich darunter liegender Dämmschichten (Einzel- und Streifenfundamente zählen nicht). Die
BGF steht dagegen auf OK Fußboden. Ist die Dämmung unter der Platte im Modell ein eigenes Bauteil, die erkannte Dicke
im Geschoss um ihre Stärke ergänzen – der Importbericht erinnert daran. QUADRIO rechnet deshalb unter dem Geschossfußboden eigene BRI-Teilkörper:

- **Bodenplatte:** Umriss des untersten Geschosses (bzw. der Teil eines Geschosses, unter dem kein anderes liegt)
  × Dicke der Bodenplatte. Die Dicke wird aus den Platten unter dem untersten Geschoss erkannt und lässt sich je
  Geschoss unter „Bodenplatte“ eintragen.
- **Split-Level:** Räume, die tiefer liegen als der Körper ihres Umrisses, mit ihrer Fläche × Absenkung.
  Ein verschobener Umriss-Körper behält seinen Rauminhalt; die Bodenplatte liegt unter seiner Unterkante.

Rechenweg, Excel (`{{bri.unterbau}}`) und 3D-Ansicht weisen diese Teile gesondert aus.

## IFC aktualisieren

Ein neuer Export desselben Modells lässt sich in ein bestehendes Projekt einlesen (Import-Dialog, Modus
„aktualisieren“; in TERRIO (GRZ-Nachweis) und NUMIO (Kostenermittlung) „IFC aktualisieren …“). Archicad behält die
GlobalIds von Geschossen, Zonen und Bauteilen über Exporte hinweg bei; darüber werden Geschosse, Räume und
Lageplan-Flächen zugeordnet (Projekte aus älteren Importen über Nummer/Name bzw. Überdeckung, Umrisse über
Überdeckung). Je Feld gilt:

- unverändert seit dem letzten Import → neuer Wert aus dem IFC,
- von Hand geändert → bleibt; hat sich auch der IFC-Wert geändert, meldet der Bericht einen Konflikt,
- im IFC neu → wird angelegt; im IFC entfallen → wird entfernt, außer er wurde von Hand geändert (dann bleibt er und der Bericht nennt ihn).

Weitere Regeln:

- **Lageplan-Angaben bleiben:** Grundstücksgrenze, hinterlegter Plan und alle übrigen Angaben am Lageplan stammen nicht aus
  der IFC und bleiben beim Abgleich erhalten. Eine Fläche, die von Hand geändert oder einer Variante zugeordnet wurde und in der IFC fehlt,
  bleibt ebenfalls; der Bericht nennt sie.
- **Von Hand Gelöschtes bleibt gelöscht:** Das Projekt merkt sich die GlobalIds und BGF-Umrisse des letzten Imports.
  Was dort steht, im Projekt aber fehlt, wird nicht wieder angelegt (auch nach Teil-Importen, z. B. ohne Räume).
  Ein von Hand neu gezeichneter Umriss an der Stelle eines gelöschten ersetzt diesen – die IFC-Fassung kommt nicht
  dazu. Projekte, die vor QUADRIO 0.12.0 importiert wurden, kennen ihre Umrisse noch nicht: Ein dort gelöschter
  Umriss kommt beim ersten Abgleich einmal wieder. Gelöschtes zurückholen: Rückgängig (Strg+Z) oder neu zeichnen; ein Neu-Import
  (Modus „neu“) setzt das ganze Projekt neu auf – Angaben von Hand gehen dabei verloren.
- **Kopierte Geschosse und Flächen** („Geschoss duplizieren“, Strg+C/V, Strg+D) tragen keine IFC-Herkunft. Steht
  dieselbe GlobalId (aus älteren Versionen) mehrfach im Projekt, wird der Raum nicht verschoben, sondern gemeldet.
- **Raum wechselt das Geschoss:** Liegt eine Zone in der IFC jetzt in einem anderen Geschoss, wandert der Raum mit –
  samt Nutzung, Wohnfläche und Bemerkung. Wurde das Zielgeschoss von Hand gelöscht, bleibt er, wo er war.
- **Wohnfläche:** Der Abgleich leitet sie ab, wenn der bisherige Import es tat – unabhängig davon, in welcher App
  er ausgeführt wird. Abgeglichen wird sie nur bei Räumen, deren Wohnfläche beim ersten Import abgeleitet wurde
  (Option „Wohnfläche“); sonst ist sie eine Angabe des Nutzers und bleibt unberührt. So setzt z. B.
  NUMIO keine geratenen Wohnflächen in ein Projekt, das ohne Wohnfläche importiert wurde.
- **Platzhalter-Geschosse:** Ein von Hand gezeichnetes oder kopiertes Geschoss, das später in der IFC modelliert wird,
  behält seine Flächen; die Flächen aus der IFC kommen hinzu. Liegen sie deckungsgleich, warnt der Bericht – dann die
  Platzhalter löschen, sonst zählen BGF und NRF doppelt.
- **Projekte älterer Versionen** (ohne Vergleichsstand): Räume werden über Nummer und Name bzw. die Überdeckung
  zugeordnet, Umrisse über die Überdeckung; jedes so übernommene Feld steht im Bericht. In neueren Projekten
  bleiben Flächen ohne IFC-Herkunft (von Hand gezeichnet) immer unberührt.

Die gespeicherte IFC-Datei im Projektarchiv wird durch die neue ersetzt.

## BGF-Umriss aus den Bauteilen

Die Außenkontur je Geschoss entsteht aus Wänden, Stützen, Vorhangfassaden und Zonen. **Fenster und
Türen** zählen nur dort, wo sie eine Lücke zwischen zwei Wandstücken schließen (raumhohe Öffnungen ohne
Sturz) – Fensterbänke und Rahmen vor bzw. hinter der Fassade erzeugen so keine Zacken mehr.
Fast rechtwinklige Umrisse werden exakt rechtwinklig ausgerichtet.

Beim **Dachgeschoss** reicht der Umriss bis dorthin, wo die Dachhaut die Fußbodenebene schneidet
(höchstens bis zum Umriss des Geschosses darunter), nicht nur bis zu Drempel- oder Innenwänden – siehe
[Dachform und Gauben](dach-und-gauben.md).

Geschosshöhen ergeben sich aus der Kote des nächsten Geschosses *darüber*. Darüber liegt nur, was mindestens 1,50 m höher
ist und mindestens die Hälfte des unteren Grundrisses überdeckt. Liegt ein Fußboden weniger als 1,50 m höher, entscheiden die
Bauteile (Wände, Stützen, Fenster, Türen, Räume) des unteren Geschosses: Enden sie dort, ist es ein Kriechkeller und seine Höhe
reicht bis zu diesem Fußboden – auch wenn er größer ist als das EG. Reichen sie weiter, ist es ein Podest, das die Höhe nicht
bestimmt; nur wenn der Fußboden den Grundriss ganz überdeckt, endet das Geschoss trotzdem dort. Ein Anbau daneben, ein Podest
oder eine Galerie bestimmt die Höhe also nicht – ohne ein Geschoss darüber zählt die Oberkante der Wände. Überdeckt ein Geschoss
nur einen Teil des Grundrisses oder reichen die Bauteile über einen so nahen Fußboden hinaus, nennt der Importbericht die
angesetzte Höhe zum Prüfen; beim Aktualisieren nur, wenn sie ins Projekt kam (nicht bei einer Höhe von Hand). Reichen die Wände
über den angesetzten Fußboden hinaus, steht auch die Höhe bis zu ihrer Oberkante dabei. Die 1,50 m und die
Hälfte sind Festlegungen des Tools. Geschosse auf gleicher Kote (z. B. „Lageplan“ neben „UG“) zählen nicht.

## Lageplan-Geschoss

Ein Geschoss, dessen Name „Lageplan“ enthält, wird kein Gebäudegeschoss (keine BGF, kein BRI, keine
Geschosshöhe) – egal, wo es im IFC einsortiert ist. Seine Bauteile und das IFC-Gelände werden als
Lageplan-Flächen in die Projektdatei übernommen (Nutzung und Versiegelung aus dem Namen, Höhe der
Oberseite) und in TERRIO ausgewertet: [GRZ, GFZ und Vollgeschosse](grz-gfz.md).

**Freiflächen getrennt exportieren:** Als „Gelände“ klassifizierte Freiflächen legt der IFC-Übersetzer alle
zusammen in den einen Körper des `IfcSite` – Namen und Versiegelung je Fläche gehen dabei verloren. Abhilfe:
ein Export-Übersetzer, der Freiflächen als `IfcGeographicElement` exportiert. Diese Elemente landen im IFC
nach ihrer Höhe in einem Gebäudegeschoss (meist dem UG); der Import erkennt sie trotzdem als Lageplan-Flächen
– jede einzeln mit ihrem Namen – und lässt sie aus dem Gebäude heraus.

## BGF und BRI bei Dachgeschossen

Die **BGF** wird je Grundrissebene (Geschoss) auf Fußbodenhöhe ermittelt. Ein Geschoss ohne Wände
und Zonen – typischerweise der **Spitzboden bzw. die Dachspitze**, die in Archicad oft als eigenes
Geschoss oberhalb der lichten Höhe des DG angelegt ist – erhält keinen BGF-Umriss.

Der **BRI** umfasst dagegen die ganze Gebäudehülle bis zur Dachhaut. Beim „Dach aus Modell“ reicht
der Körper eines Umrisses deshalb nur dort bis zum Fußboden des nächsten Geschosses, wo dieses
Geschoss BGF hat (Umriss abzüglich Abzugsflächen). Überall sonst – über einem Luftraum, unter der
Dachspitze eines Spitzbodens ohne BGF oder neben einem kleineren Obergeschoss – geht er bis zur
Dachhaut. So wird die Dachspitze dem DG zugerechnet, ohne doppelt zu zählen. Eine feste Begrenzung
lässt sich je Umriss unter „Höhe begrenzen auf“ eintragen.

## Dachform und Gauben erkennen

Mit der Option **„Dachform und Gauben erkennen“** (Standard) wird das Dach aus dem Modell für den
obersten Abschluss eines Umrisses in eine Dachform mit Formeln übersetzt – damit der BRI in der
Excel-Vorlage wie gewohnt als z. B. *Walmdach B × H × (3 × L − B) / 6* plus *Schleppgaube
B × T² × (tan α − tan β) / 2* erscheint. Übernommen wird das nur, wenn Dachform und Gauben den
Rauminhalt des Modells auf 3 % treffen; sonst bleibt es beim Dach aus dem Modell. Für bereits
importierte Projekte gibt es im Dach-Editor die Schaltfläche **„Dachform und Gauben erkennen“**.

Formeln, Ablauf der Erkennung und Grenzen: [Dachform und Gauben](dach-und-gauben.md).

## Plan zum Prüfen und Korrigieren

Der Geschossschnitt wird als Vektorplan hinterlegt (Layer Wände, Stützen/Träger, Fenster, Türen,
Treppen/Geländer, Decken/Dach, Möblierung, Sonstiges). Umrisse und Räume lassen sich darauf mit
Punkt- und Kantenfang korrigieren oder mit „Erkennen“ neu erzeugen. Schnitthöhe im Importdialog
einstellbar; Layer in den Geschoss-Eigenschaften ein- und ausblenden.

## Empfohlene Exporteinstellungen

*Datei → Speichern unter… → Dateityp „IFC-Dateien“*, Übersetzer z. B. **„Allgemeiner Übersetzer“**
oder ein eigener Übersetzer „Flächenrechner“ (Datei → Interoperabilität → IFC → IFC-Übersetzer):

1. **Zu exportierende Elemente:** gesamtes Projekt (oder alle Geschosse einer Ansicht)
2. **Zonen exportieren:** ein – Zonen werden als `IfcSpace` geschrieben
3. **IFC-Basismengen (Base Quantities):** ein – liefert die Nettoflächen der Zonen (Putzabzug)
4. **Geometrie:** „Extrudiert/Rotiert“ oder BREP – beides wird gelesen
5. **Zonenkategorien als Klassifikation:** optional
6. Schema IFC4 (Reference View) oder IFC2x3 (Coordination View 2.0)

Das Beispiel `AC20-FZK-Haus.ifc` (KIT, Archicad 20) wurde so importiert: BGF 2 × 120,00 m²,
Raumflächen identisch mit den Archicad-Nettoflächen, Wohnfläche der Galerie im Dachgeschoss
74,51 m² (identisch mit Archicad), BRI bis zur Dachhaut.

## Arbeitsablauf

1. In Archicad Zonen für alle Räume anlegen (Zonenstempel mit Nummer und Name).
2. IFC exportieren.
3. In QUADRIO **IFC-Import** → Datei wählen → Optionen prüfen → Importieren.
4. In der **3D-Ansicht** kontrollieren, ob die Körper (BRI) zum Modell passen („IFC-Modell“ ein-/ausblenden).
5. Nutzungsgruppen (NUF/TF/VF) und R/S bei Bedarf in den Eigenschaften anpassen.

## Grenzen

- Innenhöfe/Lichthöfe werden als Teil der BGF erkannt – bei Bedarf als Abzugsfläche ergänzen.
- Balkone und auskragende Decken werden nicht automatisch als BGF (S) angelegt.
- Die Bodenplatte wird nur erkannt, wenn sie als Platte unter dem untersten Geschoss exportiert wird; sonst
  ihre Dicke unter „Bodenplatte“ eintragen.
- Ein direkter Live-Abgleich mit dem laufenden Archicad (JSON-/Python-Schnittstelle) wäre möglich,
  ist aber noch nicht umgesetzt.
