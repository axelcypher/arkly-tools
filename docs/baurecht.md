# LEXIO (Baurecht)

Die App **LEXIO** (`apps/baurecht`, eigene App mit eigenem Installer, auch als Tab in Arkly, der Rahmen-App) ist für die
Rechtsprüfung **vor dem Einreichen eines Antrags**: Sie zeigt alle Vorschriften, die für das Vorhaben eine Rolle
spielen, **je Paragraf als Ampel** – mit Begründung, den beteiligten Angaben und dem Text in der maßgeblichen Fassung.
Die Gesetzestexte holt sie live aus den amtlichen Quellen; die Regeln, wann was gilt, kommen aus einem eigenen,
signierten **Regelpaket** mit austauschbaren Modulen je Gebiet (Bund, Land, Kreis, Gemeinde). Hintergrund und
Entscheidungen: [baurecht-konzept.md](baurecht-konzept.md).

| Ampel | Bedeutung |
|---|---|
| **gilt** (rot) | muss beachtet und im Antrag berücksichtigt werden |
| **prüfen** (gelb) | von Hand prüfen – eine Angabe fehlt oder ist unsicher, Einzelfall, Text geändert, keine Regel |
| **entfällt** (grün) | entfällt auf jeden Fall – nur nach gesicherten Angaben oder weil das Gesetz es selbst ausschließt |

Die Ampel steht nie nur als Farbe da, immer auch als Wort.

## Bedienung

- **Datei:** Das Menü „Datei“ hat wie in allen Apps **Neu** (Strg+N, leeres Projekt – den Ort fragt das erste
  Speichern ab), **Öffnen …** (Strg+O), **Speichern unter …** (Strg+Umschalt+S, Desktop: das Projekt samt den Teilen
  der anderen Apps in eine neue Datei, die danach die offene ist; eine ersetzte fremde Datei kommt als Sicherungskopie
  in den App-Ordner; wählt man dort die geöffnete Datei selbst, wird wie beim Speichern zusammengeführt), **Drucken …**
  (Strg+P, dasselbe wie der Hauptknopf „Prüfprotokoll …“) und „Einstellungen …“. Auf dem Desktop speichert
  **Speichern** eine geöffnete Datei an ihrem Ort, im Browser lädt es sie herunter. Eine ältere JSON-Projektdatei lässt
  sich öffnen und bekommt beim Speichern als .oap einen neuen Ort; das Original bleibt.
- **Zwischenstand:** Ungespeicherte Merkmale, Angaben und Festlegungen werden laufend im Browser-Speicher der App gesichert
  (IndexedDB `arch-tools-baurecht`) und nach Absturz, Neuladen oder Update wiederhergestellt, mit der Meldung
  „Ungespeicherter Stand vom …“ (*Speichern* bzw. *Verwerfen …*). Das Projekt selbst wird dabei frisch aus der Datei
  gelesen; was inzwischen anderswo geändert wurde, führt das Speichern wie sonst je Eintrag zusammen. Vor dem Schließen
  mit ungespeicherten Änderungen fragt die App nach. „Neu“, „Öffnen …“, die Projektübersicht und ATLAS warten, bis der
  alte Stand gelesen ist (höchstens 5 s); ist dann schon ein anderes Projekt offen, bietet LEXIO ihn an („Letzte Sitzung laden“ bzw.
  „Änderungen verwerfen“) und überschreibt ihn bis zur Antwort nicht.
- **Projektwechsel während des Speicherns:** Geschrieben wird der Stand vom Beginn des Speicherns, in die Datei, zu der er
  gehört; ein inzwischen geöffnetes Projekt oder ein anderer Antrag bleibt davon unberührt.
- **Projekt öffnen:** „Projekte“ in der Titelleiste (Desktop: Projektübersicht), „Datei → Öffnen …“ bzw. aus dem Projektbrowser von ATLAS. Die
  Angaben kommen aus der Projektdatei (.oap): Stammdaten, **Antragsmerkmale** des aktiven Antrags – gemeinsam mit PERMIO
  (Formulare), eine Änderung hier gilt dort und umgekehrt –, Festsetzungen aus TERRIO (GRZ-Nachweis), Geschosse, Räume
  und Wohnungen aus QUADRIO (Flächenrechner).
- **Kopfleiste** (Werkzeugleiste nach design.md „Kopf- und Werkzeugleisten“): links **Datei** und **Speichern** (Strg+S;
  ungespeicherte Änderungen zeigt der Punkt an der Ecke des Knopfs, wie in allen Apps; die Rückfrage vor dem Verlassen
  sagt „Die Baurechtsprüfung hat ungespeicherte Änderungen.“, denn ungespeichert ist nur der Teil von LEXIO im
  Projekt), dann Antrag, **geplante Einreichung** (Stichtag – z. B. § 42a BauO NRW knüpft an das Datum des Bauantrags
  an, § 90 an das Verfahrensrecht zur Zeit der Antragstellung), die aktiven Regelmodule mit ihren Marken, der
  Rechtsstand (Datum des ältesten Stands der aktiven Normen) mit den Warnmarken (nie geprüft, nicht abrufbar,
  geändert, neue Fassung, nicht abgelegt: geholte Texte, die sich nicht im Konfigurationsordner ablegen ließen – sie
  gelten bis zum Schließen der App, der Grund steht im Tooltip), rechts **Zusammenhänge …** (siehe unten) und der Hauptknopf **Prüfprotokoll …** und zuletzt **Mehr** (Symbol ⋯) mit den seltenen
  Befehlen **Lage abfragen** und **Rechtsstand prüfen** (Desktop; die Web-Version hat keine). „Gemeinde unbestätigt“
  bzw. „widersprüchlich“ ist ein Knopf und springt zum Gemeindeschlüssel, ebenso „Gemeindeschlüssel fehlt“ – eine Marke
  für Land, Kreis und Gemeinde (die Ebenen nennt der Tooltip). Reicht die Breite nicht, kürzen sich die
  Liste der Module und der Rechtsstand (ganz im Tooltip); danach wandert die Wahl des Antrags als Einfachauswahl ins
  Menü „Mehr“. Marken, Einreichung, „Speichern“ und „Prüfprotokoll …“ bleiben immer sichtbar; eine laufende Abfrage
  der Lage steht als „Lage wird abgefragt …“ beim Rechtsstand. Passt nicht alles ungekürzt in
  die Leiste, stehen zuerst die Warnungen zum Rechtsstand als eine Sammelmarke da („2 Warnungen“, vorgelesen „2 Warnungen zum
  Rechtsstand“; Einzelheiten im Tooltip und ihre Zahl als Hinweis an „Rechtsstand prüfen“), die die Befehle aus „Mehr“
  (Lage abfragen, Rechtsstand prüfen) öffnet. Reicht der Platz auch mit dem Antrag im Menü nicht, werden mehrere Marken
  zu Gemeinde und Lage ebenfalls eine („4 Hinweise“, rot, wenn ein Widerspruch dabei ist); ihr Menü führt sie einzeln
  auf. Ein Tastaturfokus auf einer Marke geht beim Zusammenfassen auf die Sammelmarke über und umgekehrt. Maßgebend ist der gemessene Platz, keine feste Breite. Unter 1200 px stehen „Antrag“ und „Einreichung“ nur noch im Feld. Reicht
  der Platz auch dann nicht, wird die Leiste kompakt (`tb-text`, Kompaktstufe der
  Werkzeugleiste): „Speichern“ zeigt nur das Symbol, der Name bleibt in `aria-label` und `title`. So läuft die Leiste
  ab 1000 px Breite nicht über; kompakt wird die Leiste nur im ungünstigsten Fall (viele Marken).
  „Fehlerprotokoll …“ im Menü „Darstellung und Hilfe“ der Titelleiste ist die Fehlersuche der App.
- **Koordinaten:** Ergebnisse der Geodienste und Bestätigungen zur Lage gelten nur, solange die Koordinaten zur Adresse
  in den Stammdaten passen. Fehlen sie oder wurde die Adresse geändert (auch zu einer ohne Straße, für die
  sich keine neuen Koordinaten abfragen lassen), sind sie nur noch Hinweis (auch der
  Gemeindeschlüssel aus ALKIS); der Kopf zeigt „Keine Koordinaten“ bzw. „Koordinaten veraltet“, „Bestätigen …“ wird dann
  nicht angeboten. Ortsgebunden sind alle Angaben zu Lage, Schutzgebieten, Planungsrecht (Pläne, Satzungen, Sperren),
  Grundstück (Straßen, Gewässer, Zufahrten), Ortsrecht und Zuständigkeit – auch von Hand und unbestätigt; nach einem
  Adresswechsel sind sie erneut anzugeben (Knopf „Für diese Lage übernehmen“, bestätigte Angaben erneut bestätigen).
  Die frühere Lage bleibt dabei vermerkt („Angabe zu einer früheren Lage“), auch bei bestätigten Angaben. Gespeichert
  wird, was das Feld zeigt: Anzahlen (z. B. Stellplätze) ganzzahlig, andere Zahlen auf zwei Nachkommastellen, keine
  negativen Werte. Schwellen „über x“ (im Regelschema „x,01“) gelten als echtes „größer als x“ – 22,005 m sind über 22
  m. Das **Planungsrecht** zählt erst als gesichert, wenn es für genau diesen Ort und Wert bestätigt ist: in Baurecht
  gesetzt oder mit „Für diesen Ort bestätigen“ (im Hinweis oben und am Merkmal) bestätigt. Vorher steht dort, wie viel
  die Bestätigung klärt („klärt 30“ – gerechnet wie danach, gedrosselt höchstens alle 250 ms); die Einzelheiten führen
  bei „Nicht gesichert: Planungsrecht …“ mit „Zum Bestätigen“ dorthin. Gespeichert und bestätigt steht am Merkmal „für
  diesen Ort bestätigt (Name, Datum)“. Ein Wert aus Formulare oder einer älteren Datei, ein seither geänderter Wert und
  ein Umzug (Anschrift, Grundstück, Koordinaten) zeigen oben einen Hinweis; was daran hängt, kann bis dahin nicht sicher
  entfallen (in den Begründungen und im Protokoll „Nicht gesichert: Planungsrecht …“). Die Bestätigung sagt ihre Wirkung
  an („30 Vorschriften entfallen jetzt“), gilt sofort („für diesen Ort bestätigt (Name, Datum)“ am Merkmal, bis zum
  Speichern mit „geändert“ und „zurücknehmen“; im Protokoll „für diesen Ort bestätigt …; noch nicht gespeichert“ und beim Ergebnis, wie viele
  Paragrafen an noch nicht Gespeichertem hängen) und steht mit Name und Datum im Protokoll. Gespeichert wird sie wie
  alles andere, ohne Rückfrage. Ein Wert außerhalb der Liste lässt sich nicht für den Ort
  bestätigen – er zählt ohnehin nicht. Angaben von Hand aus älteren Dateien werden wie bei der Eingabe geprüft: negative
  Werte und halbe Anzahlen sind nur Hinweis, Angaben zur Lage ohne Lagebezug ebenso („Für diese Lage übernehmen“).
- **Ergebnis (Karte über den Vorschriften):** Ampelzähler (blenden ein/aus; Häkchen, Statuspunkt, Zahl und Wort im
  Umschalter), Balken, Ordnung (offen zuerst, nach Ebene, nach Thema), Suche und die Kästchen „nur von Hand festgelegte“
  / „nur geänderte/überholte“, darunter die Trefferzahl. Ist die Mitte schmaler als 640 px, wird die Ordnung zur
  Auswahlliste, die Kästchen wandern in **Filter** (ein Menü über der Fläche) und der Balken entfällt; ganz schmal steht
  die Suche über Filter und Ordnung, und das Wort der Ampel steht klein unter Zahl und Punkt. Die Zähler an den Normen
  zählen die sichtbaren Zeilen („11 prüfen von 14“). Beim Wechsel der Ordnung bleibt der gewählte Paragraf im Blick.
- **Rückfrage zum Antragsmerkmal:** Bei „Beseitigung“ steht der **Umfang der Beseitigung** (vollständiger Abbruch ohne
  Ersatzbau, Teilabbruch, Abbruch mit Ersatzbau) direkt unter „Art des Vorhabens“ (als Knöpfe, unter der Erklärung des
  Werts); Teilabbruch wird wie eine Änderung geprüft, Ersatzbau wie Errichtung und Beseitigung; „Erweiterung“ (Anbau,
  Aufstockung) ist bauordnungsrechtlich eine Änderung und wird wie sie geprüft, aber nie milder (als Test festgehalten);
  strenger ist sie bei der PV-Pflicht – entsteht eine neue, für Photovoltaik geeignete Dachfläche (Frage
  `nw.neue_dachflaeche`), steht sie der Neuerrichtung gleich (SAN-VO § 2 Abs. 7) – und beim Artenschutz (§ 44 BNatSchG
  wie beim Neubau); ein „Wohn- und Geschäftshaus“ ist nie milder als das strengere von Mehrfamilienhaus und
  Nichtwohngebäude (Bausteine `wohnnutzung`/`nichtwohnnutzung` in Anforderungen, `wohngebaeude`/`nichtwohngebaeude` nur
  in Ausnahmen; als Test festgehalten; beim GEIG zählen die Stellplätze insgesamt, die überwiegende Nutzung entscheidet
  – Frage `gebaeude.ueberwiegend_wohnen`, § 11 GEIG); beim Ersatzbau folgen dort die Angaben zum Altbau (verfahrensfrei
  zu beseitigen, Abbruch im Bauantrag mitbeantragt). Offene Rückfragen (auch solche, deren Wert nur Hinweis ist, mit
  „Bestätigen …“) stehen auch bei eingeklappten Merkmalen da („eine Rückfrage offen“), mit ihrer Erläuterung (gekürzt,
  „mehr“); eine neue Rückfrage wird angesagt. Eingeklappt Beantwortetes bleibt bis zum Aufklappen kompakt stehen
  („Umfang der Beseitigung: Abbruch mit Ersatzbau – ändern“), der Fokus geht auf die nächste offene Rückfrage bzw. den
  Gruppenknopf („Rückfragen beantwortet“). Auf- bzw. Zugeklappt bleibt auch nach einer Suche. Ändert sich ein Merkmal,
  ordnen sich die Angaben neu. „Klärt am meisten“ zählt eine Angabe bei einem Paragrafen nur, wenn ihre Antwort dort
  etwas ändert (führen alle Antworten zum selben Ergebnis, zählt sie nicht). Eine Angabe, deren Frage gerade nicht
  gestellt wird, fehlt nicht: Sie steht nicht unter „es fehlt“ und nicht unter „klärt am meisten“ – nur wenn sonst kein
  Grund für Gelb bliebe, wird sie genannt. „Gestellt“ heißt für Kern, App und Protokoll dasselbe (`frageGestellt`): ohne
  Bedingung immer, sonst solange das `wenn` nicht sicher „nein“ ergibt (ein „nein“ nur aus Hinweisen verbirgt keine
  Frage, ein Widerspruch bzw. Vorbehalt an einem Merkmal öffnet keine; Kern, Leiste und Protokoll urteilen im selben
  Kontext); eine Rückfrage (Umfang, Angaben zum Altbau) erst, wenn es „ja“ ergibt. Eine gespeicherte Antwort auf eine
  Frage, die gerade nicht gestellt wird (nach einem Ortswechsel, einem zurückgesetzten Auslöser wie dem Umfang der
  Beseitigung), zählt nicht – weder in den Regeln noch für Ableitungen (bis zum Fixpunkt: eine weggelassene Antwort kann
  weitere Fragen verbergen); das Protokoll führt solche Antworten gesondert („Antworten auf derzeit nicht gestellte
  Fragen (ohne Wirkung)“). Wird eine Frage nur wegen eines Hinweises gestellt (z. B. „Altbau verfahrensfrei“, weil der
  Umfang „Abbruch mit Ersatzbau“ nur Hinweis ist), bleibt die Antwort beantwortet; Regeln, die sie verwenden, zählen
  aber den auslösenden Hinweis als nicht gesichert. Der Paragraf steht dann auf „prüfen“ („Nur Hinweis, nicht
  gesichert: Umfang der Beseitigung“), „Bestätigen …“ steht am Umfang; erst wenn er bestätigt ist, zählt die Antwort
  wieder voll – auch über eine Kette solcher Fragen. An der Antwort steht dann eine Marke „nur Hinweis“ (bei einem
  widersprüchlichen Auslöser „Widerspruch“; der Auslöser im Tooltip), die auf „Bestätigen …“ am Auslöser springt; auch
  beim Festlegen von Hand zählt die Antwort nur als Hinweis (faktStatus) – eine ältere Festlegung, die sie noch als
  gesichert führte, gilt deshalb als überholt („… jetzt nur Hinweis“). Ebenso bei einer widersprüchlichen Angabe als Auslöser: die Regel
  trägt deren Widerspruch („Widerspruch: Umfang der Beseitigung“) – nicht bei Merkmalen wie Planungsrecht oder
  Gebäudeklasse, deren Widerspruch bzw. Vorbehalt prüfen die Regeln selbst. Ausgenommen ist eine Antwort mit dem Wert,
  der auch ohne die Frage gälte (`ohneAusloeser` im Regelmodul, nur wo das zwingend folgt): „keine Planreife“, „keine
  Zurückstellung beantragt“ (§ 15 BauGB,
  entsprechend auch bei vorbereitenden Untersuchungen einer Sanierung, § 141 Abs. 4, und einer Erhaltungssatzung in
  Aufstellung, § 172 Abs. 2) und „keine Feuerstätte für feste Brennstoffe über 50 kW“ (Allee, Vogelschutzgebiet
  Hellwegbörde und Heilquellenschutzgebiet Bad Sassendorf hängen seit Regelpaket 2026.11.16.1 an ihrer Vorfrage, siehe
  „Vorfragen“). Die Fragen nach vorbereitenden
  Untersuchungen und einer Erhaltungssatzung in Aufstellung halten §§ 141, 172 BauGB offen („prüfen“), bis sie
  beantwortet sind; beim Flächennutzungsplan mit Konzentrationszonen zählt Windenergie an Land mit (§ 15 Abs. 3
  entsprechend nach § 245e Abs. 2 BauGB, Flächenbeitragswert; § 245e steht nur im Text der Regel zu § 15, seine Änderung
  meldet keine Prüfsumme). Hängt ein Paragraf an einem anderen, der nur „gilt,
  Ausnahme möglich“ ist, und entfiele er mit dessen Ausnahme, nennt er sie („Ausnahme
  möglich über § 14 BNatSchG – es fehlt dort: …“); die Ampel bleibt „gilt“.
  Unter „Ausnahme möglich – es fehlt“ stehen nur Fragen, die gerade gestellt werden (ohne Ausweichen auf nicht
  gestellte: eine Ausnahme, deren Fragen nicht gestellt sind, wird nicht angeboten). Ist die Ausnahme nur über Hinweise
  bzw. widersprüchliche Angaben ausgeschlossen, steht „Ausnahme ausgeschlossen, aber nicht gesichert (beruht auf:
  Wohnungen – nur Hinweis)“ dabei (die Ampel bleibt „gilt“; bei Modulwerten die Quelle, z. B. der Gemeindeschlüssel).
  Einzelfall einer Regel (`pruefen.wenn`): liegt er vor, wird Grün zu „Einzelfall: …“; ist offen, ob er vorliegt, heißt
  es „Einzelfall möglich – es fehlt: …“ bzw. „Einzelfall möglich – hängt an § … – dort offen“ (die Angaben stehen unter
  „es fehlt“ und zählen für „klärt am meisten“ – als eigenes Ergebnis neben rot/grün, eine Angabe, deren Antwort am
  Einzelfall nichts ändert, klärt nichts); beruht das „kein Einzelfall“ nur auf Hinweisen bzw. widersprüchlichen
  Angaben, steht das als „Nur Hinweis, nicht gesichert“ bzw. „Widerspruch“ da (bestätigen klärt). Hinweise, deren
  Bestätigung allein einen Paragrafen entschiede, stehen dort als „bestätigen klärt N“ (Werte eines Gebietsmoduls dort,
  woher die Unsicherheit kommt: beim Gemeindeschlüssel, solange er nicht gesichert ist, beim Bezug der Tabelle, wenn er
  nur Hinweis ist – ist der Bezug selbst ein Modulwert, zählen dessen Quellen –, beim Wert selbst, wenn die Tabelle von
  der Lage abhängt; sind es mehrere Quellen, beim Wert selbst. Werte, die das Bundesmodul liefert, hängen nicht am
  Gemeindeschlüssel). Ziele, an denen keine Regel unmittelbar hängt (der Bezug einer Tabelle), stehen dafür in der
  Liste; ein Sprungziel ohne Zeile schaltet „alle Angaben“ ein; während einer Suche wird die Suche geleert (angesagt),
  wenn das Ziel nicht unter den Treffern steht. „Für diesen Ort bestätigen“ im Hinweis behält dagegen eine Suche, die
  das Merkmal ausblendet: der Fokus geht ins Suchfeld, die Wirkung wird angesagt. Gespeicherte Modulwerte gelten nur,
  solange ein aktives Modul sie für den jetzigen Bezug liefert; beim Speichern fallen die übrigen aus der Datei. Nur
  zulässige Werte zählen: Ein Merkmalwert außerhalb der Werteliste (eigener Wert aus Formulare) und eine Angabe mit
  falschem Typ oder einem Wert außerhalb ihrer Auswahl (ältere Datei, umbenannter Auswahlwert) gelten als offen und sind
  so gekennzeichnet; Zahlen, die als Text gespeichert sind, werden wie im Eingabefeld gelesen.
- **Angaben (links):** oben **„Klärt am meisten“** – die fehlenden Angaben, die die meisten offenen Paragrafen
  entscheiden würden (Klick springt zur Angabe); dann die Antragsmerkmale als Knöpfe mit Erklärung (eingeklappt, wenn
  alle festgelegt sind; „leeren“ setzt ein Merkmal bewusst zurück); darunter alle Angaben, an denen eine Regel hängt,
  offene zuerst (die Reihenfolge entsteht beim Öffnen, Filtern und Suchen und bleibt dann stehen – eine beantwortete
  Angabe springt nicht weg). Jede Angabe trägt überall denselben kurzen Namen (höchstens 40 Zeichen – in der Liste, in
  „Klärt am meisten“, in Begründungen und im Protokoll); Frage bzw. ausführlicher Titel stehen darunter, lange
  Erläuterungen sind einklappbar (auch nach dem Beantworten). Die Antragsmerkmale tragen dieselben kurzen Namen wie im
  Regelbaum und im Protokoll („Gebäudeart“, „Planungsrecht“), die Erklärung steht darunter. Die Suche findet auch die
  kurzen Namen. Zahlen stehen deutsch mit Einheit („139,12 m²“), Anzahlen ganzzahlig. Jede Angabe zeigt ihre Herkunft
  (Stammdaten, QUADRIO, TERRIO, Geodienst, Regelmodul, von Hand – Apps mit Namen, ihre Erklärung im Tooltip). **Nur
  Hinweis** heißt: nicht gesichert (z. B. Geodienst ohne Treffer, Koordinaten nur straßengenau, Gemeindeschlüssel von
  Hand ohne Beleg) – ein solcher Wert kann nie etwas ausschließen, bis er **bestätigt** ist; eine Bestätigung lässt sich
  **zurücknehmen**. „alle Angaben“ zeigt auch Angaben, an denen gerade keine Regel hängt. Widerspricht das Merkmal
  „Planungsrecht“ den Geodaten (Bebauungsplan angegeben, Landschaftsplan gemeldet), wird das als Widerspruch angezeigt
  und macht betroffenes Grün gelb – auch dann, wenn eine Angabe von Hand dem Treffer eines Dienstes widerspricht. Ebenso
  wird eine Angabe von Hand widersprüchlich, wenn ein Dienst über eine Tabelle etwas anderes ergibt (z. B. „nicht im
  Denkmalbereich“ gegen einen Treffer des Denkmal-Dienstes). Plausibilität der Merkmale: Ein Wohngebäude (Ein-, Zwei-,
  Mehrfamilienhaus, Wohn- und Geschäftshaus) bei Errichtung oder Ersatzbau als „verfahrensfrei“ ist ein Widerspruch am
  Merkmal „Verfahren“ – § 62 Abs. 1 BauO NRW nennt keine Wohngebäude. Nötig ist im qualifizierten oder
  vorhabenbezogenen Bebauungsplan mindestens die Genehmigungsfreistellung (§ 63 Abs. 2, mit § 74 Abs. 7, 8 und 9 Satz
  1–2 nach § 63 Abs. 6 Satz 3), sonst mindestens § 64; der Satz richtet sich nach dem Planungsrecht. „verfahrensfrei“
  trägt dann kein „entfällt“ (etwa §§ 63, 74 BauO NRW, die Bauvorlagen der BauPrüfVO). Die erste Warnung je Merkmal hat
  „Zum Merkmal“ (springt auf den gewählten Wert); angesagt wird ein neuer Satz über eine stehende Live-Region. In den
  Sätzen steht bei der Anzeige nach „§“, „Abs.“, „Nr.“ ein geschütztes Leerzeichen.
- **Vorschriften (Mitte):** **offen zuerst** (Vorgabe: prüfen, gilt, entfällt), nach Ebene oder nach Thema; je Norm
  Fassung und Zähler in Worten, darunter die Paragrafen mit Ampel und Hauptgrund (die Angaben, die das Ergebnis tragen).
  Darüber steht die Karte „Ergebnis“ (siehe oben). Marken: „von Hand“ (bis zum Speichern „von Hand · geändert“), „überholt“, „nicht wirksam“,
  „Text geändert“, „eigene Verantwortung“ (prüft die Bauaufsicht nicht). Hängt eine Regel an einem anderen Paragrafen,
  der selbst offen ist, heißt es „hängt an § … – dort offen“; in den Einzelheiten steht das unter „Hängt an“ (getrennt
  von den fehlenden Angaben). Ist die Mitte schmaler als 900 px, steht der Grund unter dem Titel.
- **Einzelheiten (rechts):** im Kartenkopf § und Norm, der Name des Paragrafen und die Ampel (als Wort und als Linie
  oben am Kopf), darunter Begründung in Worten, Hinweise (Ausnahmen, Einzelfall, Vorrang des Ortsrechts,
  Annahmen des Büros), fehlende und unsichere Angaben (Klick springt hin), ob die Bauaufsicht das im Verfahren prüft,
  womit es nachgewiesen wird, Stand der Regel, aufklappbar die **Regel im Einzelnen** (eingerückt, je Bedingung ✓ trifft
  zu, ✗ trifft nicht zu, ? offen, mit dem aktuellen Wert; entschiedene Unterzweige zugeklappt; „keines davon“ für
  verneinte Gruppen; verneinte Blätter positiv, auch durch Bausteine hindurch, z. B. „Gebäudeart: alles außer „EFH“ und
  „ZFH““; Schwellen wie im Gesetz: „über 22 m“, Anzahlen „mehr als 3“, „genau 3“, „vorhanden“, „keine“, die Einheit
  nicht doppelt und bei 1 in der Einzahl; Gemeindeschlüssel als Gemeindename; Verweise mit der Norm vor dem Titel („§ 36
  BauGB – Einvernehmen …“); Folgezeilen hängend eingerückt; ✓/✗ neutral eingefärbt, nicht in Ampelfarben), und der
  **Gesetzestext** mit den Absätzen der Fundstellen hervorgehoben (mit Legende); nach einer Änderung **alt/neu**
  untereinander mit gestrichenen bzw. unterstrichenen Wörtern – verglichen mit der Fassung, an der die Regel geprüft
  ist. „Von Hand festlegen …“ bzw. „Festlegung ändern …“ und „Festlegung aufheben“ stehen fest im Fuß der Karte.
- **Fläche und Karten** (docs/design.md „Fläche und Karten“): Unter der Werkzeugleiste liegt die Fläche mit vier Karten –
  links „Angaben“, in der Mitte „Ergebnis“ über „Vorschriften“, rechts „Einzelheiten“. Jede Karte hat einen Kopf mit
  Überschrift und scrollt für sich, die Fläche nie; in den Angaben bleibt das Suchfeld oben stehen. Die Seitenkarten
  lassen sich am Spalt in der Breite ziehen (auch mit ←/→, Pos1/Ende) und geben in schmalen Fenstern bis zu ihrer
  Mindestbreite nach, die Mitte behält ihre Mindestbreite; Ziehen und Tastatur gehen nie über den verfügbaren Platz
  hinaus. Der Hinweis der Web-Version steht auf der Fläche über den Karten.

## Fragen nach Tatsachen statt nach Rechtsbegriffen

LEXIO fragt nach dem, was ein Architekt über das Vorhaben weiß, nicht nach der rechtlichen Einordnung („Wohnungsbau
nach § 246e?“). Ob eine Vorschrift greift, leitet LEXIO aus den Tatsachen ab (`folgt`); der Paragraf steht höchstens als
Quelle in der Erläuterung.

**§ 246e BauGB (Sonderregelung für den Wohnungsbau, „Bau-Turbo“):** gefragt wird

- **Neue oder wieder nutzbare Wohnungen** – entstehen neue Wohnungen (Neubau, Anbau, Aufstockung, Dachausbau, Umbau
  bzw. Umnutzung zu Wohnungen), oder wird unbewohnbarer Wohnraum wieder nutzbar? (Abs. 1 Nr. 1–3; beim Neubau eines
  Gebäudes mit Wohnungen abgeleitet)
- je nach Planungsrecht: **Bebauungsplan** – hält das Vorhaben eine Festsetzung nicht ein (Nutzung, Geschosse, Höhe,
  Baugrenzen, GRZ/GFZ, Bauweise), oder ist die Nutzung dort nur ausnahmsweise zulässig? Dachform und Gestaltung zählen
  nicht – das sind örtliche Bauvorschriften (Abweichung nach § 69 BauO NRW, davon befreit § 246e nicht).
  **Innenbereich** – fehlt in der näheren Umgebung ein Vorbild (Nutzung, Höhe, Grundfläche, Lage, Bauweise)?
  **Außenbereich** – liegt das Grundstück nahe (etwa bis 100 m) an der zusammenhängenden Bebauung oder einem
  qualifizierten bzw. vorhabenbezogenen Bebauungsplangebiet (Abs. 3)? **Einfacher Bebauungsplan, Satzung nach BauGB**
  – nach „Lage in der zusammenhängenden Bebauung“: ja wie Innenbereich (dazu die Festsetzungen), nein wie Außenbereich.

Neue Wohnungen umfassen auch Wohnräume (Wohnheim- und Appartementzimmer). Daraus folgt „Sonderregelung Wohnungsbau
(§ 246e)“: **ja** bei neuen Wohnungen und einer Abweichung (im Außenbereich: mit Zusammenhang zur Ortslage), **nein**
ohne neue Wohnungen, im Außenbereich ohne Zusammenhang bzw. ohne Abweichung – „keine Abweichung“ aber nur, wenn
weder Veränderungssperre, Erhaltungssatzung (auch in Aufstellung), Sanierungsgebiet noch ein Bebauungsplan in
Aufstellung entgegenstehen (auch davon kann
§ 246e befreien) und beim einfachen Bebauungsplan bzw. einer Satzung Plan **und** Umgebung eingehalten sind. Ist
„Lage in der zusammenhängenden Bebauung“ offen, folgt kein „nein“. Die Begründung sagt, warum („Trifft zu – es entstehen
neue Wohnungen, und für das Vorhaben fehlt ein Vorbild in der näheren Umgebung“ bzw. „Entfällt – das Vorhaben hält den
Bebauungsplan ein …“). Offen bleibt, was fehlt – unter „es fehlt“ stehen die Tatsachenfragen.
Zustimmung der Gemeinde (§ 36a entsprechend), Vereinbarkeit mit den öffentlichen Belangen, Frist bis Ende 2030 (Abs. 4)
und Folgeeinrichtungen (Abs. 5) stehen als Hinweise am Paragrafen; ab einer Einreichung 2031 entfällt er.

**Ersetzte Fragen** (`ersetzt: true` am Fakt, nur mit `folgt`): Die frühere Rechtsfrage wird nicht mehr gestellt und
fehlt nie – an ihrer Stelle stehen die Tatsachenfragen unter „es fehlt“ und „klärt am meisten“. Eine Antwort darauf aus
einer älteren Datei gilt weiter und steht als Frage da („Frühere Angabe: …“), bis sie zurückgenommen wird; ergeben die
Tatsachen dasselbe, geht sie im abgeleiteten Wert auf, ergeben sie etwas anderes, wird sie zum Widerspruch (Hinweis,
nie „entfällt“, nichts wird überschrieben). Ergeben die Tatsachen noch nichts (z. B. Bebauungsplan eingehalten, aber
eine Veränderungssperre), gilt die frühere Antwort weiter.

**Weitere Fragen in Tatsachen** (Teil 2): Fragen, die eine rechtliche Einordnung verlangten, fragen jetzt nach dem
Sachverhalt; Titel, Frage und kurzer Name nennen keinen Paragrafen. Die Erläuterung bringt Beispiele für „ja“ und
„nein“, sagt, wo man es erfährt („Wo erfahre ich das: Planauskunft der Gemeinde …“), und endet mit der Quelle
(„Maßgeblich: § …“) – ein Test prüft Aufbau und Länge für alle diese Fragen.

- **Zerlegt bzw. abgeleitet:**
  - „Privilegiertes Vorhaben mit FNP-Verfahren (§ 15 Abs. 3)“ wird zu zwei Fragen: Gehört die Anlage ihrer Art nach in
    die freie Landschaft (Windrad, Biogas, gewerbliche Tierhaltung, Gärtnerei, Versorgung, Abbau)? Plant die Gemeinde
    dafür Zonen im Flächennutzungsplan? Die frühere Frage ist ersetzt (`planung.fnp_verfahren`).
  - Öffentlich zugänglich heißt jetzt: Können beliebige Menschen – Kunden, Gäste, Besucher,
    Patienten – das Vorhaben aufsuchen (Begriffsbestimmung)? Beim reinen Wohngebäude ohne Praxis, Ferienwohnung und
    andere Nutzung folgt „nein“.
  - Innenbereich beim einfachen Bebauungsplan bzw. bei einer Satzung: Liegt das Grundstück in der zusammenhängenden
    Bebauung des Ortes (Baulücke) und nicht jenseits der letzten Bebauung oder bei einzelnen Höfen?
  - Behelfsbau: nur für begrenzte Zeit, freistehendes eingeschossiges Nebengebäude ohne längeren Aufenthalt oder zum
    wiederholten Auf- und Abbau gemacht, mit Beispielen.
- **In Tatsachen umformuliert, mit Beispielen und „wo erfahre ich das“:** Planreife (Beteiligung zum Entwurf abgeschlossen, Festsetzungen
  anerkannt, Erschließung gesichert), Abweichung von der Bauordnung (Abstandsflächen, Brandschutz, Treppen …), Abweichung
  von örtlicher Bauvorschrift (Dachform, Material, Werbeanlage, Stellplatzzahl), Abbruch einer kleinen Anlage ohne
  Genehmigungspflicht, Abbruch eines freistehenden niedrigen Altbaus (bis 7 m), Höhe (oberster Fußboden mit
  Aufenthaltsraum), Sondergebiet für Erholung, elektrischer Betriebsraum, kleines oder mittleres Unternehmen,
  größere Renovierung, Baulast bzw. Mitbenutzung eines fremden Grundstücks, Veränderungssperre, Erhaltungssatzung (auch
  in Aufstellung), Bebauungsplan in Aufstellung, Zurückstellung, vorbereitende Untersuchungen, Sanierungsgebiet,
  Stellplatzsatzung, Umnutzung zu Wohnraum, Abbruch im Bauantrag mitbeantragt.
- **Alte Projekte:** Wo nur der Wortlaut neu ist, bleibt die Bedeutung gleich – gespeicherte Antworten gelten
  unverändert. Die zerlegte Frage ist ersetzt; ihre frühere Antwort gilt, bis die Tatsachen vorliegen, und wird bei
  Widerspruch nicht überschrieben.

## Vorfragen

Statt vieler Einzelfragen fragt LEXIO je Gegenstand zuerst eine **Vorfrage**; die Einzelfragen braucht es nur bei „ja“
oder „unklar“. Die Vorfrage steht oben in ihrer Gruppe, die Einzelfragen darunter (eingerückt, Akzentlinie wie bei den
Rückfragen; auch Einzelfragen anderer Gruppen, z. B. „Bäume fällen“ unter „Bäume, Sträucher oder Hecken“).

| Vorfrage (Gruppe)                                                              | Einzelfragen                                                                                                           |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Natura 2000 am Standort **oder im Einwirkungsbereich** (Schutzgebiete)         | FFH-Gebiet, Vogelschutzgebiet (→ Hellwegbörde), Natura-2000-Gebiet in der Nähe                                         |
| Schutzgebiet oder -objekt (Naturschutz), am Standort **oder im Einwirkungsbereich** | Natur-, Landschaftsschutzgebiet, Naturdenkmal/Landschaftsbestandteil (auch der Kreisverordnung Soest), geschütztes Biotop |
| Wasserschutz- oder Hochwassergebiet                                            | Wasser-/Heilquellenschutzgebiet (→ Bad Sassendorf → Zonen), Überschwemmungsgebiet, Risikogebiet (HQextrem)             |
| Denkmal am Standort **oder in der Umgebung** (auch vorläufig geschützt; Bodendenkmal, vermutet) | Baudenkmal, Umgebung eines Baudenkmals, Denkmalbereich und seine Umgebung, Gartendenkmal, Bodendenkmal                 |
| Bäume, Sträucher oder Hecken (auch angrenzend und im Bereich der Bauarbeiten)  | geschützte Bäume (→ Allee), Bäume fällen, Baumschutzsatzung Soest, geschützte Hecke/Ausgleichspflanzung                |
| Klassifizierte Straße im Umfeld (Grundstück und Umfeld)                        | an Bundesautobahn/Bundesstraße, Straße außerorts (40 m), Zufahrt bzw. Anschluss an Landes- oder Kreisstraße            |

- **„nein“** (gesichert, ohne Widerspruch) erledigt die Einzelfragen: Sie werden nicht gestellt und gelten als „nein“
  bzw. „außerhalb“, mit der Vorfrage als Quelle (`ausVorfrage`, nur in der Auswertung). Unter der Vorfrage steht
  „Entfallen wegen ‚nein‘: …“, im Protokoll die Tabelle „Wegen ‚nein‘ in der Vorfrage entfallen“. Ein „nein“, das nur
  Hinweis ist (z. B. zu einer früheren Lage), erledigt nichts.
- **„ja“** zeigt die Einzelfragen offen, ebenso **„unklar“** (dritter Knopf: keine Antwort, die Einzelfragen bleiben
  offen; getrennt vom bloßen Aufklappen gemerkt, eine Antwort hebt es auf). „Einzelfragen zeigen“ klappt nur die
  Ansicht auf. Unbeantwortet sind sie eingeklappt („Einzelfragen zeigen (3)“), ein Sprung dorthin (z. B.
  „klärt am meisten“) klappt auf. Die Vorfrage klärt, was ihre Einzelfragen klären, und steht deshalb vorn unter „klärt
  am meisten“. Erscheinen bzw. entfallen Einzelfragen, wird das angesagt.
- **Einzelfrage „ja“** (Treffer der Lage-Abfrage, eine ältere Antwort): Die Vorfrage gilt als „ja“ (so gesichert wie die
  Einzelfrage, Quelle „aus …“). Steht die Vorfrage auf „nein“, ist das ein **Widerspruch** – die Einzelfragen bleiben
  gestellt, nichts wird abgeleitet; ebenso bei einer widersprüchlichen Einzelfrage. So entsteht aus einer übersehenen
  Einzelantwort kein falsches „entfällt“.
- **Ältere Projekte** ohne Vorfrage: Ist eine Einzelfrage „ja“, gilt die Vorfrage als „ja“; sonst wird sie gefragt, die
  gespeicherten Einzelantworten bleiben erhalten und zählen weiter. Nach „nein“ in der Vorfrage gilt derselbe Wert aus
  der Vorfrage (die Antworten bleiben in der Datei). Ein „ja“ bzw. Widerspruch auf einer tieferen Stufe (z. B. Zone des
  Heilquellenschutzgebiets) reicht bis zur obersten Vorfrage.
- **„Keine davon …“** steht über den Vorfragen einer Gruppe, sobald zwei offen sind (nur Vorfragen `vorfrage.…`, keine
  Einzelfragen, die zugleich Vorfrage sind): alle offenen Vorfragen auf einmal „nein“ – bei Schutzgebieten über einen
  Dialog, der jede Vorfrage mit ihrer Frage nennt und zeigt, was alle zusammen herabstufen; ein Klick auf „Übernehmen“
  genügt (kein Textfeld). Jede Angabe steht danach mit Namen und Datum im Protokoll. Danach geht der Fokus auf die erste
  Vorfrage, angesagt wird einmal für alle. Die Liste der Vorfragen steht ohnehin oben in der Gruppe; ein Ankreuzfeld je
  Gegenstand gibt es nicht, weil es „unklar“ und Treffer der Lage-Abfrage je Gegenstand nicht abbilden könnte.
- **Lage-Abfrage:** Ein Treffer macht die Vorfrage zu „ja“ (gesichert). „Kein Treffer“ belegt sie nicht mit „nein“
  vor – die Dienste prüfen nur einen Umkreis von 25 m und nicht jede Einzelfrage (z. B. den Einwirkungsbereich nach
  § 34 BNatSchG, Naturdenkmäler, Bodendenkmäler); an der offenen Vorfrage steht dann ein Hinweis, was die Abfrage
  ergab und was sie nicht prüft.
- **Anwendungsbereich:** Jede Vorfrage umfasst den ihrer Einzelfragen ganz, sonst entstünde aus „nein“ ein falsches
  Grün. Deshalb fragt Natura 2000 auch nach dem Einwirkungsbereich (§ 34 BNatSchG erfasst Vorhaben außerhalb des
  Gebiets), Denkmal nach der engeren Umgebung (§ 9 DSchG NRW) und nach vorläufigem Schutz (§ 4 DSchG NRW, noch nicht
  in der Denkmalliste), Naturschutz nach dem Einwirkungsbereich (§ 30 Abs. 2 BNatSchG verbietet auch Beeinträchtigungen
  von außen), nach einstweilig sichergestellten Gebieten und nach Vorhabenteilen außerhalb des Grundstücks, Gehölze nach Bäumen auf dem Nachbargrundstück und im Straßenraum, Straße nach den Abständen von § 9 FStrG und
  nach mittelbaren Zufahrten. Wasserschutz-, Überschwemmungs- und Risikogebiete wirken nur im Gebiet selbst. Der
  Landschaftsplan ist keine Einzelfrage (sein Geltungsbereich reicht über die Schutzfestsetzungen hinaus), ebenso
  wenig das Gewässer am Grundstück.
- Dieselbe Mechanik trägt auch Teilmengen außerhalb der Schutzgebiete: „Vollständige Erneuerung der Dachhaut“ nur bei
  Arbeiten an Dach oder Fassade, „über 800 m³ Bodenmaterial“ nur bei Erdarbeiten (deren Frage nennt Aufschüttung und
  Abtrag ausdrücklich), „Feststofffeuerung über 50 kW“ nur mit Feuerstätte, die Fragen der Altstadtsatzung Soest
  (Gauben, Solaranlagen, Schaufenster, Vordächer, Einfriedigung, Außenanlagen, Garagen, Freitreppen) nur in der
  Altstadt. Dort steht keine eigene Vorfrage, die Ausgangsfrage selbst ist es.
- Im Regelmodul: `vorfrage: { fakt, sonst }` an der Einzelfrage (Kern: `fragen.ts`, `vorfragenAnwenden`); eine
  Einzelfrage kann selbst Vorfrage sein. `paketPruefen` verlangt eine sichtbare Ja/Nein-Vorfrage, einen passenden Wert
  `sonst` und keinen Kreis. Module, die eine Einzelfrage des Katalogs neu fassen, nennen ihre Vorfrage dort ebenfalls
  (Test). An einer Vorfrage hängt keine Regel.

## Werte, die sich aus anderen Angaben ergeben

Manche Angaben folgen zwingend aus anderen (`folgt: [{ wenn, wert, grund }]` am Fakt, Kern: `fragen.ts`,
`ableitungenAnwenden`): Trifft `wenn` gesichert zu (auch über Merkmale; nie aus Hinweisen oder widersprüchlichen
Merkmalen), gilt der Wert, die Frage entfällt. Die Werte stehen am Ende ihrer Gruppe unter „Ergibt sich aus anderen
Angaben (n)“ mit dem Grund und im Prüfprotokoll („Ergibt sich aus anderen Angaben“). Ändern heißt die Ausgangsangabe
ändern; „Überstimmen …“ stellt in einem Sonderfall die Frage, eine Antwort dann über den Bestätigungsdialog.

| Angabe | ergibt sich | Grund |
| --- | --- | --- |
| Besucher, Verkaufsfläche | 0 bei Ein-, Zwei- oder Mehrfamilienhaus, nicht bei einer Nutzungsänderung | reines Wohngebäude; Läden, Praxen, Säle machen es zum Wohn- und Geschäftshaus |
| Gastbetten | 0 bei reinem Wohngebäude **ohne** Ferienwohnungen, nicht bei einer Nutzungsänderung | Ferienwohnungen können im Einzelfall Beherbergung sein (§ 13a Satz 2 BauNVO) |
| Wohnungen | 1 (Einfamilienhaus), 2 (Zweifamilienhaus), 0 (kein Gebäude) | Gebäudeart |
| Nutzungseinheiten | 1 bzw. 2, nur ohne Räume für freie Berufe | solche Räume können eine eigene Nutzungseinheit sein |
| Aufenthaltsräume | ja bei Gebäuden mit Wohnungen, nein bei „kein Gebäude“ | Wohnräume sind Aufenthaltsräume (§ 2 Abs. 5 BauO NRW) |
| beheizt | nein bei „kein Gebäude“ | das GEG gilt nur für Gebäude |
| land- oder forstwirtschaftlich genutzt oder vergleichbare Nutzung (§ 2 Abs. 3 Nr. 1 b BauO NRW) | nein bei Wohngebäuden | bauordnungsrechtliche Nutzung, „ja“ wäre milder (das Betriebsleiter- bzw. Altenteilerwohnhaus nach § 35 BauGB bleibt unberührt) |
| Stellplätze auf neuer Stellplatzfläche | 0 ohne Stellplätze oder Garagen | nur neue Flächen |
| Neue oder wieder nutzbare Wohnungen | ja beim Neubau eines Gebäudes mit Wohnungen (Ein-, Zwei-, Mehrfamilienhaus, Wohn- und Geschäftshaus), nein bei „kein Gebäude“ | nicht bei Nutzungsänderung oder Nichtwohngebäude – dort eine Angabe |
| Sonderregelung Wohnungsbau (§ 246e BauGB) | aus neuen Wohnungen, Abweichung und Lage, siehe „Fragen nach Tatsachen“ | ersetzte Frage |
| Für Kunden, Besucher oder Patienten zugänglich | nein bei Ein-, Zwei- oder Mehrfamilienhaus ohne Räume für freie Berufe, Ferienwohnungen und gemischte Nutzung, nicht bei einer Nutzungsänderung | Wohnungen suchen nur bestimmte Personen auf (§ 49 Abs. 2 Satz 2 BauO NRW); bauliche Anlagen ohne Gebäude bleiben gefragt |
| Zurückstellung wegen Zonen im Flächennutzungsplan möglich | aus „Anlage, die in die Landschaft gehört“ und „Zonen im Flächennutzungsplan geplant“ | ersetzte Frage |

- **Nie still überschrieben:** Eine abweichende gespeicherte Angabe (auch ein Hinweis aus dem Modell, z. B. zwei
  Wohnungen im Einfamilienhaus) bleibt stehen und wird zum **Widerspruch** (`gegenFolge`, nur in der Auswertung) – die
  Frage steht wieder da, betroffene Vorschriften werden höchstens „prüfen“, nie „entfällt“. „Als Sonderfall übernehmen …“
  behält sie bestätigt als Sonderfall (dann ohne Widerspruch); eine neue Antwort geht dort ebenfalls über den
  Bestätigungsdialog. „nicht überstimmen“ nimmt „Überstimmen …“ zurück. Bricht man den Dialog ab, zeigt das Feld wieder
  den geltenden Wert.
- Die Gebäudeart gilt als Zustand nach dem Vorhaben. Bei einer **Nutzungsänderung** könnte ein Teil zu Gästezimmern,
  Laden o. Ä. werden, ohne dass sie angepasst ist – Besucher, Verkaufsfläche und Gastbetten werden dort nicht
  abgeleitet.
- **Bewusst nicht abgeleitet** (fachlich nicht zwingend): Stellplätze nach GEIG und Garagen-Nutzfläche (auch
  vorhandene, dem Neubau zugeordnete bzw. angrenzende zählen, §§ 6, 7 GEIG), Behelfsbau beim Wohngebäude
  (Wohncontainer, § 51 BauO NRW), gemischt genutzt beim Mehrfamilienhaus (Runde 3: ein Wohn- und
  Geschäftshaus wird oft so angegeben), Arbeitsstätte (Telearbeit), öffentlich zugänglich bei „kein Gebäude“ (Spielplatz, Parkplatz), Versammlungsstätte bei
  „kein Gebäude“ (Freilichtbühne, Stadion), Wohnungen im Nichtwohngebäude (Hausmeisterwohnung), Technik bei einer
  Beseitigung, Öltank ohne neue Heizung, Versickerung ohne geänderte Entwässerung, beheizt beim Wohngebäude
  (Wochenendhaus).
- `paketPruefen` prüft Bedingung (ohne Paragrafen), Art des Werts und Grund; `folgt` nicht zusammen mit festem Wert
  oder Tabelle; die Bedingungen von `folgt` und die Vorfragen gehen in die Prüfung auf Fragen-Zyklen ein (auch die des
  Katalogs).

## Von Hand festlegen

Jeder darf festlegen – mit einem Klick, ohne Begründungstext und ohne weitere Rückfrage beim Speichern (Wunsch der
Nutzer: kein Pflichtfeld, keine doppelte Bestätigung):

1. **Beim Festlegen:** „Von Hand festlegen …“ → Ampel wählen → „Festlegen“. „Festgelegt von“ ist vorbelegt und kein
   Pflichtfeld (leer gilt der Name bzw. das Kürzel aus „Einstellungen → Allgemein“ – für alle Apps dieses Rechners gemeinsam –, sonst der aus den Stammdaten, sonst „Bearbeitung“; ein hier eingetragener Name wird dort nur gemerkt, wenn noch keiner steht; das Feld zeigt ihn als
   Platzhalter). Herabstufungen (gilt → prüfen/entfällt, prüfen → entfällt) nennt der Dialog vorher. Die Festlegung
   gilt sofort (kein Entwurf) und trägt den Zeitpunkt (`bestaetigt`). Bis zum Speichern heißt die Marke „von Hand ·
   geändert“, wie „geändert“ an den Merkmalen; danach „von Hand“.
2. **Beim Speichern:** gespeichert wird ohne Dialog. Aufheben und „Rückgängig“ bleiben möglich, wie im Rest der App.
   Festlegungen ohne Zeitpunkt (aus älteren Dateien, früher „Entwurf“) gelten zur sicheren Seite als **überholt** („ohne
   Zeitpunkt getroffen – ältere Datei“): Sie tragen die Ampel nicht, ein „entfällt“ wird mindestens „prüfen“; erneut
   festlegen oder aufheben.

**Nachvollziehbarkeit:** Jede Festlegung steht weiter mit Ampel, automatischer Ampel, Namen, Datum und Stand
(gespeichert/noch nicht gespeichert, überholt, noch nicht wirksam) im Prüfprotokoll und ist in Liste, Einzelheiten und Protokoll als
„von Hand“ gekennzeichnet. Begründungen aus älteren Dateien (als sie Pflicht war) bleiben erhalten und erscheinen in
Einzelheiten, Liste und Protokoll (Spalte „Begründung“ nur, wenn es eine gibt); „Festlegung ändern …“ nennt sie, bevor
eine neue Festlegung sie ersetzt. Fachlich ersetzt das Protokoll keine Begründung: Wer von Hand abweicht, hält den Grund
weiter in den eigenen Unterlagen fest. Ältere LEXIO-Stände lesen Festlegungen ohne Begründung nicht (sie verwerfen sie
beim Lesen) – im Büro deshalb alle Arbeitsplätze aktualisieren. Beim Lesen braucht eine Festlegung Ampel, Namen und
Datum; unvollständige Einträge fallen weg.

„Festlegung aufheben“ wirkt sofort; daneben steht „Rückgängig“ (stellt sie unverändert wieder her), der Fokus geht auf
„Von Hand festlegen …“.

Eine Festlegung geht der Automatik vor. Sie wird **überholt**, sobald die automatische Ampel danach strenger wird als
damals und als die Festlegung (wird sie schwächer oder kommt sie bei der Festlegung an, bleibt die Festlegung richtig),
sobald sich der **Ort** ändert (Anschrift, Grundstück oder Koordinaten – eine Festlegung gilt für den Ort, an dem sie
getroffen wurde; eine Festlegung ohne Ortsangabe – aus einer älteren Datei – gilt als überholt; über der Liste ordnet
„Für diesen Ort übernehmen“ alle in einem Schritt dem jetzigen Ort zu),
sobald sich eine beteiligte Angabe (auch nur ihre Sicherheit, z. B. ein neuer Widerspruch) oder der Text einer
Fundstelle ändert (oder sie ohne geprüften Text getroffen wurde und der Text jetzt vorliegt) – dann steht die Marke
„überholt“ daran, ein überholtes „entfällt“ zählt mindestens als „prüfen“, ein überholtes „prüfen“ hält ein
automatisches „gilt“ nicht auf (es gilt dann die automatische Ampel), und das Protokoll führt sie als offen. Fehlt
dagegen der Systemstand (Text nicht verfügbar, Rechtsstand nicht aktuell bestätigt, zum Stichtag gilt schon eine neue
Fassung), ist ein festgelegtes „entfällt“ **noch nicht wirksam**: Es zählt als „prüfen“, bis der Text geprüft vorliegt –
erneutes Festlegen hilft dagegen nicht. Verweist eine Regel auf einen anderen Paragrafen, zählt dort nur die
automatische Ampel oder eine bestätigte, nicht überholte Festlegung – und auch die nur als unsicher (ein „entfällt“, das
darauf beruht, wird „prüfen“).

**Festlegen** wird angesagt („§ 6 BauO NRW: von Hand „gilt“ festgelegt“). Wirkte ein „entfällt“ von Hand noch nicht, sagen Dialog und Ansage es vorher bzw. danach („noch nicht
wirksam (Text der Norm nicht verfügbar), es bleibt bei „gilt““) – mit derselben Bedingung wie der Kern
(`entfaelltVorbehalt`: nur bei Regeln mit Prüfsummen; Verweise ohne abrufbaren Text brauchen keinen Text; sonst Text
fehlt, Rechtsstand alt, neuere Fassung zum Stichtag, Text für anderen Stichtag, angekündigte Fassung). **Aufheben** wird
angesagt („Festlegung aufgehoben – automatisch: „gilt““), ebenso „Rückgängig“ („Festlegung wiederhergestellt – „prüfen““,
bei einem noch nicht wirksamen „entfällt“ mit Grund). Die Gruppenüberschrift „Antragsmerkmale“ ist während
einer Suche `aria-disabled` (nicht zuklappbar), bleibt aber voll lesbar.

**Hinweise bestätigen:** Angaben, die nur Hinweis sind (z. B. „kein Treffer im Landschaftsschutzgebiet“, Flächen aus
dem Modell), lassen sich mit „Bestätigen …“ als gesichert übernehmen – ein Klick auf „Bestätigen“ im Dialog genügt,
ohne Begründungstext (der Fokus steht schon darauf). Der Dialog zeigt vorher, wie viele Vorschriften dadurch
herabgestuft werden – mit genau der Rechnung, die danach gilt. Widerspricht ein Dienst der Angabe, bleibt der
Widerspruch auch nach der Bestätigung bestehen; der Dialog sagt das. Die Bestätigung steht mit Namen und Datum im
Prüfprotokoll und gilt sofort (kein Entwurf; bis zum Speichern mit der Marke „geändert“); gespeichert wird ohne Rückfrage. Danach wird angesagt, was übernommen
ist. Ein Beleg aus einer älteren Datei
bleibt lesbar (Protokoll: Spalte „gestützt auf“ bzw. „Beleg: …“, nur wenn es einen gibt). Eine bestätigte Angabe aus
dem Modell bzw. aus einer Tabelle des Regelmoduls gilt nur für genau diesen Wert – ändert sich das Modell bzw. die
Tabelle, ist sie wieder Hinweis.

**Schutzgebiete und Geodaten von Hand** (ja/nein, Auswahl) gehen über denselben Bestätigungsdialog (Folgen sichtbar, ein
Klick) und gelten danach wie eine Bestätigung. Widerspricht die Angabe einem Treffer eines Dienstes, bleibt der
Widerspruch stehen; was nur an ihr hängt, bleibt „prüfen“ (für einen Sonderfall: den Paragrafen von Hand festlegen).

## Lage abfragen (Desktop)

An den Koordinaten der Stammdaten: **Flurstück und Gemeindeschlüssel** aus ALKIS NRW, danach alle Geodienste, die die
aktiven Module nennen (z. B. Schutzgebiete aus LINFOS, Überschwemmungs- und Wasserschutzgebiete, Denkmalbereich und
Bebauungspläne der Stadt Soest) – am **Umring des Flurstücks mit mindestens 25 m Puffer**, auch die Vorstufen (vorläufig
gesichert, geplant). **Ein Treffer gilt als gesichert. Kein Treffer bleibt ein Hinweis**, auch wenn alles andere stimmt:
Ob seit dem Datenstand des Dienstes eine neue Verordnung bekanntgemacht wurde, lässt sich nicht automatisch prüfen –
nach einem Blick ins Amtsblatt bzw. der Auskunft der Behörde „Bestätigen …“. So entsteht kein falsches „entfällt“.

- Der Puffer ist ein Ring senkrecht zu den Kanten des Flurstücks (mit Eckbögen), abgefragt an höchstens 96 Punkten.
- Antwortet ein Dienst nicht, sagt die Meldung „n von m Diensten beantwortet“ und nennt die übrigen als „nicht geprüft“;
  ein Ergebnis von einer früheren Lage zählt dann nicht mehr (jedes Dienstergebnis trägt seine Lage).
- Ein späterer **Treffer geht immer vor** – auch einem bestätigten „kein Treffer“.
- Widerspricht ein Dienst einer Angabe von Hand (z. B. Treffer gegen „nein“), bleibt die Angabe, aber sie ist als
  **Widerspruch** markiert; was nur an ihr hängt, wird „prüfen“, bis sie geändert oder geklärt ist.
- Ergebnisse und Bestätigungen gelten nur für die **Lage**, an der sie ermittelt wurden. Ändern sich die Koordinaten des
  Vorhabens, werden sie wieder zum Hinweis.
- Ein Treffer macht die zugehörige **Vorfrage** zu „ja“; „kein Treffer“ belegt sie nicht vor (siehe „Vorfragen“).

Gesendet werden nur die Lage des Grundstücks (Koordinaten bzw. Umring) und welche Gesetze gebraucht werden – keine
Personendaten.

## Bedienung mit der Tastatur

Die ersten Tabstopps sind die Sprungmarken „Zu den Angaben“, „Zum Ergebnis“, „Zu den Vorschriften“ und „Zu den
Einzelheiten“ (sichtbar, sobald sie den Fokus haben), danach die Titelleiste. Die Vorschriftenliste ist ein Tabstopp:
↑/↓, Pos1/Ende wählen den Paragrafen.
Auswahlgruppen (ja/nein, Merkmale) bedienen sich mit ←/→ bzw. ↑/↓ (mit Umlauf), Pos1/Ende. F6 (Umschalt+F6) springt
zwischen Kopf und den Karten Angaben (auf das Suchfeld), Ergebnis, Vorschriften und Einzelheiten; in den Einzelheiten
landet der Fokus auf der Überschrift im Kartenkopf, auch wenn kein Paragraf gewählt ist (F6 geht weiter). Steht
unten rechts ein Hinweis nach einer Aktion, ist er die letzte Station (ohne Hinweis übersprungen); F6 im Hinweis
springt weiter zum Kopf, Esc zurück an die Stelle davor. Menüs (Mehr, Filter, Farbschema) nehmen beim Öffnen den Fokus,
bedienen sich mit ↑/↓ und Pos1/Ende, schließen mit Esc (Fokus zurück an ihren Knopf) und schließen, sobald der Fokus sie
mit Tab verlässt; ihre Einträge sind keine eigenen Tabstopps; ein zweiter Klick auf den Öffner schließt das Menü. Die
Suche in den Vorschriften findet Zitate genau (Norm nach Kurzform): „§ 6 BauO NRW“, „§ 62 Abs. 1 Satz 1 Nr. 1a BauO
NRW“, „§§ 30, 34 BauGB“, Bereiche „§§ 30 bis 35“, „§§ 30–35“, „§§ 30-35“, „§§ 30 ff.“ und „§ 30 f.“, benannte Einheiten
wie „C.3“. Ein „§“, den die Regeln nicht kennen, zeigt die genannte Norm mit dem Hinweis „§ 248 BauGB ist nicht erfasst
– gezeigt: BauGB“ (bei Bereichen „§ 29 ist nicht erfasst“ in der Trefferzeile, lange Listen zusammengefasst: „32 der 35
§§ sind nicht erfasst“); ohne Norm ergibt er keinen Treffer. Ohne „§“ und ohne Paragrafentreffer sucht sie im Text
(Zahlen als ganzes Wort, ein Bindestrich bleibt Teil des Worts – „DIN 4108-2“; Kürzel bis drei Zeichen wie „GK“, „GRZ“
nur am Wortanfang und auch ausgeschrieben, gängige Synonyme wie Abriss/Rückbau, Einfriedung/Einfriedigung; Umlaute auch
als „a“ bzw. „ae“ – „Stellpla“, „Stellplaetze“, „Ruckbau“). Die Suche in den Angaben geht über den sichtbaren Text
(Kurzname, Titel, Frage, Werte), nicht über interne Kennungen. Die Trefferzahl wird angesagt (Angaben wie Vorschriften);
wer nur sucht, bekommt „Suche leeren“ statt „Filter zurücksetzen“. Nach Suche, Filter und „Filter zurücksetzen“ bleibt
die gewählte Zeile im Blick, der Fokus geht ins Suchfeld. Die Sammelmarke der Warnungen öffnet dasselbe Menü wie „Mehr“ an der Marke selbst (ein zweiter Klick schließt es),
Esc gibt den Fokus an die Marke zurück. Nach „Bestätigen“, „zurücknehmen“ und der Wahl des Farbschemas bleibt der Fokus an
der Angabe bzw. am Knopf. In den Dialogen „von Hand festlegen“, „Angabe bestätigen“ und „Angabe von Hand setzen“ löst
Enter den Hauptknopf aus; Pflichtfelder gibt es dort keine; der Titel steht im Kopf des Dialogs.

## Rechtsstand

- Quellen: Rechtsinformationssystem des Bundes (wo vorhanden), gesetze-im-internet.de, recht.nrw.de (stabiler Link
  „aktuellste Fassung“, Fassungsliste mit künftigen Fassungen), Ortsrecht als PDF/HTML, MVV TB des DIBt.
- Jede Norm wird höchstens einmal am Tag an der Quelle geprüft (bedingte Abfragen), „Rechtsstand prüfen“ sofort. Die
  Fassungen liegen im gemeinsamen Konfigurationsordner unter `baurecht/recht/` – für alle Projekte gleich. Der Text
  einer Fassung wird nie durch einen anderen ersetzt; was die Quelle über ihn sagt (gültig ab/bis, aufgehoben,
  angekündigte Fassungen), wird fortgeschrieben. Kehrt die Quelle zu einem früheren Text zurück, gilt er wieder. Ist eine Quelle nicht erreichbar, arbeitet die App mit dem letzten Stand und sagt es. Ist eine Norm
  seit **14 Tagen** nicht mehr an der Quelle bestätigt (oder nie), wird aus „entfällt“ ein „prüfen“.
- **Fassungsdatum unbekannt:** Nennt die Quelle kein Datum (meist Ortsrecht als PDF), erfindet die App keines, sondern
  zeigt „Fassungsdatum unbekannt, abgerufen am …“. Liegt der Abruf nach dem Stichtag, wird aus „entfällt“ ein „prüfen“.
- **Stand der Datei (gesetze-im-internet.de):** Die XML-Dateien des Bundes nennen nur, wann die Datei erzeugt wurde, nicht
  seit wann ihr Text gilt. LEXIO zeigt dieses Datum deshalb als „Stand der Datei …“, nie als „gültig ab“ und nie als
  neue Fassung. Liegt der Stichtag davor, gilt der Text mit dem Vorbehalt „Stand der Datei … – ob der Text zum Stichtag
  galt, ist offen“ (aus „entfällt“ wird „prüfen“); nennt die Datei selbst eine letzte Änderung („Zuletzt geändert durch
  … v. …“), steht sie dabei.
- **Neu einlesen:** Ändert sich, wie die App eine Quelle einliest (`EINLESEN` in `recht/quellen.ts` erhöhen), oder die
  Adresse bzw. der mitgelieferte Text im Regelpaket, wird der Text ohne bedingte Abfrage neu geholt.
- **Ablage nicht beschreibbar oder nicht lesbar:** Geholte Texte gelten in dieser Sitzung und werden beim nächsten
  Abruf nachgetragen; ein nicht lesbares oder beschädigtes Verzeichnis wird nicht überschrieben. Der Fehler steht im Fehlerprotokoll.
- Die Texte werden zu viert parallel geholt und kommen **gebündelt** in die Ansicht: höchstens alle 250 ms ein
  Zwischenstand, am Ende der Rest – nicht je Text eine neue Auswertung (`TEXTE_BUENDELN_MS` in `pruefung.ts`).
- **Stichtag:** Eine Fassung mit bekanntem Ende vor der Einreichung deckt den Stichtag nicht; gilt zum Stichtag laut
  Quelle schon eine angekündigte Fassung, wird sie geholt – liegt ihr Text nicht vor, wird aus „entfällt“ ein „prüfen“.
  Auch „entfällt mit der Norm“ (Anwendungsbereich) braucht den geprüften Text der Norm.
- **Künftige Fassungen:** Kündigt die Quelle eine neue Fassung an, die innerhalb von sechs Monaten nach der geplanten
  Einreichung gilt (voraussichtlich vor der Entscheidung), wird aus „entfällt“ ein „prüfen“ – an der künftigen Fassung
  prüfen.
- **Prüfsumme je Absatz:** Jede Regel weiß, an welchem Text sie geprüft ist. Ändert sich ein Absatz, wird aus „entfällt“
  ein „prüfen“ (aus „gilt“ wird nichts Schwächeres), bis die Regel nachgezogen ist.
- Ohne Text (Web-Version, Quelle nie erreichbar) bleibt aus demselben Grund alles, was sonst entfiele, gelb.
- **Verbindung in Firmennetzen** (Desktop): Zertifikate werden wie vom Betriebssystem geprüft – unter Windows mit der
  Zertifikatskette von Windows, also auch mit der Stamm-CA einer Firewall oder eines Virenschutzes, die HTTPS selbst
  prüft und neu signiert (dort steht sie im Windows-Zertifikatspeicher); die mitgelieferten Stammzertifikate gelten
  zusätzlich. Proxy: zuerst die Umgebung (`HTTPS_PROXY`, `ALL_PROXY`, `HTTP_PROXY`, `NO_PROXY`), sonst die
  Internetoptionen von Windows (Proxyserver, für https der Eintrag `https=`, Ausnahmen inkl. `<local>`). Ein
  Proxy-Skript (PAC) wird erkannt, aber nicht ausgewertet – die Meldung sagt das; dann den Proxy als `HTTPS_PROXY`
  eintragen; „Einstellungen automatisch erkennen“ (WPAD) wird nicht ausgewertet. Nur http-Proxys (CONNECT), kein SOCKS,
  keine Anmeldung am Proxy (407, z. B. Windows-Anmeldung – die Meldung sagt das). Zugangsdaten in einer Proxy-Adresse
  (`http://name:passwort@host:port`) erscheinen in keinem Text, auch nicht im kopierten Befund.
- **Fehler beim Abruf** stehen als verständlicher Satz da (z. B. „Das Zertifikat der Verbindung zu … ist auf diesem
  Rechner nicht vertrauenswürdig – vermutlich prüft eine Firewall oder ein Virenschutz …“, „… beim Aufbau abgebrochen –
  vermutlich blockiert eine Firewall oder ein Proxy sie“, jeweils mit Host und genutztem Proxy); der Rohfehler ist als
  „Technische Einzelheiten“ aufklappbar (wie in den Rückfragen). Zertifikatsfehler („Zertifikat abgelehnt“) werden nicht
  wiederholt – sie scheiterten jedes Mal gleich; Verbindungsabbrüche und Zeitüberschreitungen schon.
- **„Verbindung prüfen …“** (Menü „Mehr“): je Rechtsquelle bzw. Geodienst erreichbar ja/nein, wer das Zertifikat
  ausgestellt hat (eine Prüfstelle zeigt sich mit eigenem Namen) und welcher Proxy genutzt wird; „Befund kopieren“
  legt alles als Text in die Zwischenablage (für die IT bzw. den Support).

## Zusammenhänge

Manche Fragen beantwortet kein Paragraf allein: Verweise führen durch mehrere Normen, Begriffe stehen in einer DIN,
eine Verwaltungsvorschrift schränkt ein, und je nach Verfahren gilt ein anderer Weg. **Zusammenhänge** zeigen zu einer
solchen Frage den Pfad als Baum von oben nach unten: Ausgangslage, Paragrafen, Quellen außerhalb des Pakets und am Ende
das Ergebnis.

- **Öffnen:** „Zusammenhänge …“ in der Kopfleiste (links die Fragen, rechts der Pfad der gewählten) oder in den
  Einzelheiten eines Paragrafen unter „Zusammenhänge“ (die Fragen, in denen er vorkommt; der Chip öffnet genau diese).
  Gezeigt werden die Zusammenhänge der aktiven Module; fehlt der Gemeindeschlüssel (nur das Bundesmodul aktiv), alle im
  Paket. Die Abzweige werden dann mit den Bausteinen aller Module gewertet; was sich trotzdem nicht werten lässt, bleibt
  offen.
- **Karten:** Jede Karte nennt ihre Fundstelle („§ 63 Abs. 6 Satz 2 BauO NRW“) und ihre **Verbindlichkeit** als Text:
  Gesetz, Verordnung, Verwaltungsvorschrift, Norm, Leitfaden, Rechtsprechung, Fachmeinung. Paragrafen zeigen die
  Aussage in einem Satz, das Zitat aus dem Gesetz und aufklappbar den Absatz in der geltenden Fassung (Desktop, sobald
  der Text geholt ist); hat sich der Absatz seit der Prüfung geändert, steht „Seit der Prüfung geändert“ an der Karte.
  Hat der Paragraf eine Regel, führt „Zum Paragrafen in der Prüfung“ dorthin (der Dialog schließt sich). Quellen
  außerhalb des Pakets (z. B. DIN 277 über den frei verfügbaren Auszug des Landes) nennen Fundstelle, Herausgeber und
  ihre Aussage in eigenen Worten – **Normtexte werden nicht wiedergegeben** –, „Quelle öffnen“ öffnet das Dokument.
- **Kanten** stehen in Worten zwischen den Karten: „verweist auf“, „Begriff bestimmt in“, „eingeschränkt durch“,
  „ergänzt durch“, „gilt an Stelle davon“, „ergibt“.
- **Abzweige:** Hängt die Antwort vom Projekt ab (z. B. vom Verfahren), stehen die Zweige nebeneinander (schmal:
  untereinander). Jeder sagt in Worten, ob er nach den Angaben gilt („gilt nach den Angaben“, durchgezogener grüner
  Rand), nicht gilt (grauer Grund, voll lesbar – im Streitgespräch zählt gerade der Vergleich) oder offen ist,
  mit der Angabe, die entscheidet.
- **Drucken …** druckt den gewählten Zusammenhang (auch als PDF) mit allen Fundstellen und dem Hinweis „Arbeitshilfe –
  ersetzt keine fachliche Prüfung“; Papier bleibt auch im dunklen Schema hell, Knöpfe und aufklappbarer Normtext
  bleiben weg.

Im Paket (Stand 01.12.2026, Modul `nw`): „Wann muss die Bescheinigung der Prüfsachverständigen für Brandschutz
vorliegen?“ (§ 68 Abs. 2 bzw. in der Freistellung § 63 Abs. 6 Satz 2 mit § 87 Abs. 2 BauO NRW) und „Welche Fläche zählt
bei der Deckenöffnung innerhalb einer Nutzungseinheit bis 400 m²?“ (§ 31 Abs. 4 Nr. 2, § 2 Abs. 3 Sätze 3 und 4,
§ 2 Abs. 5, DIN 277 Abschnitt 3.2 und 6.1 e, Baufachliche Mitteilung 02).

**Pflege** (`module/<modul>/zusammenhaenge.json`, eigenes `format: 1`): Knoten `ausgang`, `paragraf` (`ref`
`modul/norm/§`, `fundstelle`, `aussage`, optional `genauer`, `zitat`, `stand`), `quelle` (`titel`,
`verbindlichkeit`, `fundstelle`, `aussage`, optional `herausgeber`, `url` mit https) und `ergebnis`; Kanten mit `art`,
bei `zweig` mit `titel` und Bedingung `wenn` in Kurzform (wie in den Regeln). `paketPruefen` verlangt: Pflichtfelder,
der Pfad ist ein Baum vom Start (jeder andere Knoten genau eine eingehende Kante, alles erreichbar), Abzweige nicht mit
anderen Kanten gemischt, Pfad und jeder Abzweig führen zu einem Ergebnis, Fundstellen gehören zu ihrem Paragrafen, die
Norm ist für das Modul sichtbar (eigene Regel nicht nötig), Bedingungen wie in den Regeln. `npm run stand` trägt die
Prüfsummen der Fundstellen ein, der Wächter meldet Änderungen. Das Paketformat bleibt 1: Ältere App-Versionen übergehen
die Datei beim Laden. Eine Datei mit höherem `format` übergeht auch diese App (statt das Paket abzulehnen) – ein neues
Format der Zusammenhänge braucht also kein neues Paketformat.

## Prüfprotokoll

Kopf aus den Stammdaten, Grundlagen (Stichtag, Module, Regelpaket, Merkmale, Ergebnis), dann **Festlegungen von Hand**
(Ampel, automatisch, Name, Datum, gespeichert/noch nicht gespeichert; Begründung nur aus älteren Dateien) und **gesicherte Angaben**
(Wert, Herkunft, von wem, wann; worauf gestützt nur aus älteren Dateien) als Tabellen, dann die **offenen Punkte** als Tabelle „Was fehlt – Anzahl – Paragrafen“; danach alle
Paragrafen je Ebene mit Ampel, Begründung und Fassung, Quellen der Geodaten, Hinweise und Auskünfte der Module. Angaben
von Hand ohne eigene Bestätigung stehen in einer eigenen Tabelle („Weitere Angaben von Hand“) (mit wer und wann), ebenso die **wegen „nein“ in der
Vorfrage entfallenen Einzelfragen** (je Vorfrage mit Antwort, wer und wann; ein Beleg aus einer älteren Datei dazu). Die offenen Punkte zählen wie „Klärt am meisten“
(ein Paragraf kann unter mehreren Angaben stehen); Punkte mit nur einem Paragrafen stehen gesammelt unter „Weitere“.
Ist etwas noch nicht gespeichert, steht „Nicht gespeichert: …“ als Kopfzeile im oberen Seitenrand jeder Druckseite (überdruckt keinen Text);
Überschriften werden nicht von ihrer Tabelle getrennt. Warum „Prüfung abschließen“ gesperrt ist, steht sichtbar neben
dem Knopf. „Drucken / PDF …“ ist der Hauptknopf rechts außen (wie in allen Druckvorschauen), „Schließen“ steht links
davon. „Drucken / PDF …“ schlägt den Dateinamen `<Projektdatei> Baurecht <Antrag>.pdf` vor. Am Bildschirm klebt die
Aktionsleiste oben und der Tabellenkopf darunter (in sehr niedrigen Fenstern – 400 % Zoom – klebt nur der Tabellenkopf);
Tabellenzellen trennen nach Silben (erst notfalls mitten im Wort), kurze Nummern („§ 248“) und Kennungen („SO‑076“)
bleiben zusammen. Nach dem Speichern bei offenem Protokoll heißt es „Gespeichert – die Prüfung lässt sich jetzt
abschließen.“, wenn nichts mehr sperrt. **„Prüfung abschließen“** legt den Stand (Fassungen, Ampeln, Zähler, Regelpaket)
in der Projektdatei ab – erst, wenn alles gespeichert und jeder Text geladen ist. Danach steht oben
eine Meldung („Prüfung vom … abgelegt (… gilt · … prüfen · … entfällt) – zum Übernehmen in die Datei speichern“,
stehende Live-Region) mit „Jetzt speichern“, der Fokus geht dorthin; „Jetzt speichern“ steht auch neben jedem Sperrtext
„Erst speichern …“. Danach (auch nach Strg+S) „Gespeichert – …“ bzw. „Nicht gespeichert – …“ im Dialog, der Fokus geht
dann auf „Drucken / PDF …“; jedes Speichern bei offenem Protokoll (auch Strg+S) meldet sich in dessen Live-Region, ohne
den Fokus zu verschieben. Eine abgelegte, noch nicht gespeicherte Prüfung ist auch nach dem Wiederöffnen erkennbar
(Meldung mit „Jetzt speichern“, Eintrag „noch nicht in der Datei gespeichert“). Derselbe Stand (gleiche Ampeln,
Fassungen, Regelpaket, Stichtag, Angaben, Merkmale und Festlegungen) wird nicht zweimal abgeschlossen; abgeschlossene Prüfungen stehen mit Datum und
Uhrzeit. Mit „ohne „entfällt““ vermerkt das Ergebnis, dass diese Vorschriften im Ausdruck fehlen. Nach
„Speichern“ bzw. „Speichern unter …“ meldet es sonst wie in allen Apps ein Hinweis („Gespeichert“ bzw. „– keine Änderungen“); einen Dialog beim Speichern gibt es nicht.
„Jetzt speichern“ ist während des Speicherns
`aria-disabled` (fokussierbar, gesperrt dargestellt).

## Daten

In `projekt.json` unter `baurecht.pruefungen[<Antrag>]`: geplante Einreichung, Angaben von Hand bzw. aus Geodiensten,
Festlegungen, abgeschlossene Prüfungen. Die Antragsmerkmale bleiben im Abschnitt `formulare` (eine Quelle mit
Formulare). Geschrieben wird gezielt (nur `projekt.json`): Angaben, Festlegungen und Protokolle werden je Eintrag gegen
den zuletzt gelesenen Stand zusammengeführt, so gehen gleichzeitige Änderungen anderer Instanzen nicht verloren;
unbekannte Felder (neuere App-Versionen) bleiben erhalten.

## Regelpaket

`packages/baurecht-regeln` – Module je Gebiet (`module/<modul>/modul.json`), je Norm und Fassung eine Regeldatei
(`<norm>@<gültig ab>.json`), Texte von Scans (`texte/`). Gepflegt wird **nur im Repo**; in der App wird nur von Hand
festgelegt.

| Werkzeug | Zweck |
|---|---|
| `npm run stand -w @akh/baurecht-regeln` | Prüfsummen der Fundstellen (Regeln und Zusammenhänge) aus den geltenden Texten eintragen (`NUR=<modul>/<norm>`, `UEBERNEHMEN=1` nach Prüfung einer Änderung) |
| `npm run fassung -w @akh/baurecht-regeln` | neue Regeldatei für eine neue Fassung anlegen, geänderte Fundstellen auflisten |
| `npm run texterkennung -w @akh/baurecht-regeln` | Text eines Scans erkennen (Tesseract) und unter `texte/` ablegen |
| `npm run index -w @akh/baurecht-regeln` | Paket ohne Leerraum bauen, Index mit SHA-256, Signatur (Ed25519) |
| `npm run schluessel -w @akh/baurecht-regeln` | Schlüsselpaar für die Signatur erzeugen (einmalig) |

Prüfungen des Pakets (`npm test -w @akh/baurecht-regeln`): Format und Verweise, die **Fallmatrix** (kein falsches Grün
über alle Kombinationen der Merkmale), die Fälle aus den Fachprüfungen und **„Fragen und Regeln“**: Eine Angabe, deren
Frage nicht gestellt wird (Bedingung `wenn` der Angabe ergibt „nein“), darf in keinem Grundfall einen Paragrafen ändern,
offen lassen oder unter „klärt am meisten“ stehen – auch nicht, wenn eine gestellte Angabe fehlt (je Grundfall jede
gestellte Angabe einzeln offen gelassen, dazu Altbau „nein“ und Umfang offen). Eine Norm, die an einer nur bedingt
gestellten Frage hängt, nimmt deshalb deren Bedingung in die Geltung auf (z. B. Heilquellenschutzgebiet Bad Sassendorf
nur im Wasser- oder Heilquellenschutzgebiet, außerhalb von Bad Sassendorf und Soest „nein“ aus dem Gemeindeschlüssel).
Ob nicht gestellt, prüft das Paket mit demselben `frageGestellt` wie die App. Fragebedingungen (`wenn`) dürfen nicht auf
Paragrafen verweisen (`n`) und keine Zyklen bilden (eine Frage, deren Bedingung über Bausteine oder den Bezug
abgeleiteter Werte an ihr selbst hängt) – `paketPruefen` lehnt beides ab, über alle Definitionen einer Angabe (ein Ort
ohne Gemeindemodul nimmt die des Landes). Der Fixpunkt steht nach höchstens Tiefe + 1 Runden (gerechnet wird mit der
Zahl der Antworten + 2). Fände die Auswertung dennoch keinen festen Stand, zählen nur Antworten, die in jeder Runde
gestellt waren (eine weggelassene Antwort führt nur zu „offen“); Antworten auf nicht gestellte Fragen dürfen weder als
„ja“ noch als „nein“ etwas ändern – ausgenommen Einzelfragen unter einer Vorfrage „nein“: Dort ändert „nein“ nichts,
„ja“ macht die Vorfrage widersprüchlich, stellt die Frage wieder und stuft keinen Paragrafen zu „entfällt“ hin ab
(je Grundfall geprüft); ebenso Werte, die sich aus anderen ergeben: derselbe Wert ändert nichts, ein anderer wird zum
Widerspruch, stellt die Frage wieder und führt nie zu „entfällt“. § 36 BauGB (Einvernehmen) entfällt, wo die Gemeinde selbst untere Bauaufsicht ist
(„Gemeinde ist selbst Bauaufsicht“: im Kreis Soest Lippstadt, Soest, Warstein, Werl; in NRW die kreisfreien Städte und
Aachen nach Gemeindeschlüssel; sonst offen – „gilt, Ausnahme möglich“). § 47 Abs. 6 BauO NRW (Fassung ab 01.09.2026):
Bei einer Nutzungsänderung zu Wohnraum wird gefragt, ob Nutzungseinheiten mit Aufenthaltsräumen in einem bestehenden
Gebäude umgenutzt werden (gefragt bei einer Nutzungsänderung an einem Gebäude, das Wohngebäude ist oder mindestens eine
Wohnung hat – bei einem Nichtwohngebäude ohne Wohnung nicht; der Baustein `nw_umnutzung_wohnraum` verlangt nur
Nutzungsänderung, Wohngebäude bzw. Wohnung und „ja“, so bleibt eine offene Gebäudeart ohne Wirkung); dann entfallen §§
29, 34 und 36, § 35 gilt nur noch mit Abs. 2 (Hinweis), §§ 6, 15, 27, 28, 30 bis 32 gelten mit dem Hinweis „nicht für
bestehende Bauteile“. § 35 BauO NRW gilt mit Abs. 2 (Rettungsweglänge 35 m von Aufenthaltsräumen und Kellergeschossen)
in jeder Gebäudeklasse, der notwendige Treppenraum (Abs. 1) erst ab Gebäudeklasse 3; „entfällt“ nur bei Gebäudeklasse
1/2 ohne Aufenthaltsräume und ohne Kellergeschoss (`nw.kellergeschoss`, nur dann gefragt). MVV TB A 1.2.9 wird an der
Fundstelle A 1.2.9.1 (DIN 4149) geprüft; `paketPruefen` lehnt Prüfsummen leerer Texte ab (die Fundstelle wurde beim
Abruf nicht gefunden) und ordnet Unterabschnitte („A 1.2.9.1“) ihrem Abschnitt zu. Die Entwässerungssatzung Soest § 9
bleibt ohne neue Entwässerung ein Einzelfall, wo Niederschlagswasser anfällt (Dach eines Gebäudes ohne Aufenthaltsräume,
befestigte Fläche einer Anlage ohne Gebäude – Stellplätze bzw. Garagen auf dem Grundstück oder sonst eine neue
befestigte Fläche wie Lagerplatz oder Hof –, neue Dach- oder befestigte Fläche einer Änderung wie ein Anbau; gefragt als
`soest.befestigte_flaeche`, wenn keine neue Entwässerung angegeben ist). Einzelfalltexte im Paket tragen kein „im
Einzelfall prüfen“ – das setzt die Auswertung davor.

Die großen Matrizen (Fallmatrix, „neue Merkmalwerte“, „Fragen und Regeln“) rechnen voll über zehn Minuten (ohne Netz).
Voll laufen sie in der CI (GitHub Actions setzt `CI=true`) und mit `VOLL=1 npx vitest run --project regeln`; sonst –
lokal, in Cloud-Sitzungen – prüft eine feste, über alle Merkmalswerte gestreute Stichprobe in unter einer Minute (Zeitgrenze
60 s), die Fallmatrix nur voll. Im PR rechnet die CI nur voll, wenn der PR die Auswertung erreichen kann
(`scripts/regeln-matrix.mjs`): Regelpaket, LEXIO, ihr Kern (über Importe, auch aus Tests), Wurzel-Konfiguration,
Workflows, Skripte und alles nicht sicher Zuordenbare. Nur Doku, Notizen, andere Apps und Kerndateien außerhalb lassen
die Stichprobe zu (`REGELN_STICHPROBE=1`). Auf `main`, im Release-Lauf (LEXIO-Job) und im Regel-Workflow bleibt es
immer voll; der Arkly-Job desselben Release-Laufs nimmt die Stichprobe, statt die volle Matrix ein zweites Mal zu
rechnen. Die Matrizen stehen in eigenen Dateien (`test/fallmatrix.test.ts`, `test/fragen.test.ts`, gemeinsame Hilfen in
`test/gemeinsam.ts`), damit Vitest sie auf mehrere Worker verteilt; der Release-Lauf testet mit so vielen Workern, wie
der Läufer Kerne hat, mindestens zwei (Vitest nähme sonst Kerne − 1, bei zwei Kernen also einen). Ein Release-Lauf nur
für Arkly rechnet die volle Matrix nicht; sie läuft auf `main` (CI) und im Regel-Workflow.

Auslieferung und Wächter: `.github/workflows/regeln.yml` – Prüfen und Bauen in einem Job ohne Schreibrechte und ohne
Schlüssel, Signieren (OpenSSL, Ed25519) und Hochladen in das Release „regeln“ in einem eigenen Job ohne npm; der Wächter
gleicht wöchentlich mit den geltenden Fassungen ab und legt bei Abweichungen ein Issue an. Signiert wird nur von `main`
und nur in der GitHub-Umgebung **„regeln“** – diese Umgebung in den Einstellungen des Repos anlegen (Branch-Regel
`main`, Freigabe durch Reviewer) und das Secret `BAURECHT_REGELN_SCHLUESSEL` dort hinterlegen.

**Einrichten:** `npm run schluessel`, privaten Schlüssel als Secret (in der Umgebung „regeln“)
`BAURECHT_REGELN_SCHLUESSEL`, öffentlichen in `packages/baurecht-regeln/schluessel/regeln.pub`. Solange der öffentliche
Schlüssel fehlt, nutzt die App das Regelpaket ihres Builds.

Übernommen wird ein nachgeladenes Paket nur, wenn die Signatur stimmt, **jede Datei** zu Größe und SHA-256 im Index
passt und alle Regeln zu dieser App-Version passen (sonst bleibt das bisherige Paket – auch für das im
Konfigurationsordner abgelegte). Die Paketversion ist `<version aus package.json>-<Laufnummer>`; gegen den Build zählt
nur eine höhere Version. **Geänderte Regeln brauchen deshalb eine neue Version in `package.json`** – das Ausliefern
bricht sonst ab.

## Technik

- Verbindungsaufbau in `apps/baurecht/src-tauri/src/netz_verbindung.rs` (per `include!` in `netz.rs`, ohne Tauri, mit
  eigenen Rust-Tests): rustls mit `rustls-platform-verifier` und `webpki-root-certs` (ohne OpenSSL bzw. native-tls),
  Proxy-Wahl (Registry-Werte als Eingabe testbar), Übersetzung der Fehler, Aussteller der Kette aus dem Zertifikat
  (`netz_pruefen`).
- Netz nur über den Tauri-Befehl `netz_holen` (`apps/baurecht/src-tauri/src/netz.rs`) zu freigegebenen Hosts; jede
  Umleitung wird einzeln gegen die Liste geprüft; Hosts aus einem gültig signierten Paket kommen dazu. Die CSP der
  Webansicht bleibt unverändert. Die Signatur des Index prüft die Tauri-Hülle beim Freigeben der Hosts selbst
  (öffentlicher Schlüssel einkompiliert). Ablage des Rechtsstands über `baurecht_ablage_*` – nur JSON unter
  `<Konfigurationsordner>/baurecht`, Verknüpfungen werden aufgelöst. Das schützt vor Fehlbedienung, ist aber keine
  Sicherheitsgrenze gegenüber der Webansicht, solange die gemeinsamen Dateibefehle der Suite (`read_binary_file`,
  `write_binary_file`) beliebige Pfade erlauben; die Sicherheit des Regelpakets beruht auf der Signatur.
- Ablage und Speicherort der Einstellungen: Bei einer Netzwerkinstallation liegt die Ablage auf dem Netzlaufwerk und
  gilt für alle Rechner des Büros. Beim Wechsel des Speicherorts zieht sie nicht mit – sie ist nur ein Zwischenspeicher,
  die Fassungen werden am neuen Ort neu geholt. Im Notbetrieb (Netzlaufwerk nicht erreichbar) ist sie nicht verfügbar;
  neu geholte Fassungen gelten dann nur in der laufenden Sitzung.
- Netzfehler: Nur Verbindungsfehler und Zeitüberschreitungen werden wiederholt, nicht „Host nicht freigegeben“ o. Ä.
- Kern im gemeinsamen Unterbau: `packages/core/src/recht/` (Adapter, Prüfsummen, Rechtsstand),
  `packages/core/src/baurecht/` (Format, Bedingungen, Auswertung, Projektdatei, Geodienste).
- Entwicklung: `npm run dev:baurecht` (http://localhost:1500), `npm run tauri:dev:baurecht`; Live-Abgleich der Quellen:
  `LIVE=1 npx vitest run packages/core/src/recht/quellen.live.test.ts`.

Die Ergebnisse sind eine Arbeitshilfe und ersetzen keine fachliche Prüfung; die rechtliche Einordnung bleibt bei den
Entwurfsverfassenden (§ 54 BauO NRW).

## Zentrale Einstellungen

Im Menü „Datei“ links in der Kopfleiste steht „Einstellungen …“ (Strg+,) für die Einstellungen aller Apps (Speicherort,
Büro, Pfade und Benennung). Siehe [suite.md](suite.md#einstellungen-aller-apps).
