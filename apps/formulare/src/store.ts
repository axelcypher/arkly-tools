import { ansichtLesen, verknuepfteFelder } from '@core/ui/ansicht';
import { create } from 'zustand';
import { DateiVonAussenGeaendert, istGeaendert as dateiGeaendert, pickFile, saveBinaryFile, saveMergedFile } from '@core/platform/files';
import { lokalText, lokalTextSchreiben } from '@core/platform/lokal';
import { logger } from '@core/platform/log';
import { APP_NAMEN } from '@core/appNamen';
import { aenderungenSpeichern, fragen } from '@core/ui/Rueckfrage';
import type { AblageOrdner } from './ablage';
import { VORGABE_AUSWAHL, ablageSuchen, auswahlBereinigt, zuordnen } from './ablage';
import type { Dateisystem, PkAenderung } from './dateisystem';
import { hatDateisystem, tauriDateisystem } from './dateisystem';
import type { Feld } from './forma/felder';
import { felderDerSeite } from './forma/felder';
import type { Formular } from './forma/formular';
import { formularBytes, istAngekreuzt, kennung, memoText, parseFormular, setzeAngekreuzt, setzeMemoText } from './forma/formular';
import { summenNachAenderung, summenVon } from './summen';
import type { PkEintrag as PkEintragTyp, PkWert, Projektkarte } from './forma/projektkarte';
import { istWahl, pkAnzeige, pkArt, pkEintrag, pkMoeglichkeiten, pkSchluessel, pkTitel, pkWert, pkWertPasst, pkWertVon, pkZahlAus } from './forma/projektkarte';
import type { Sperre, SperrBewertung, SperrProbe } from './forma/sperre';
import { bewerten, sperreLesen, sperreSchreiben, sperrPfad, zeitstempel } from './forma/sperre';
import { istEigeneSperre, sperreVergessen, sperreVermerken, verwaisteEigeneSperrenAufraeumen } from './eigeneSperren';
import { finde } from './forma/dfm';
import { gleicheFassung } from '@core/fassung';
import { formularSchluessel } from './antrag';
import type { FormularEintrag, Projekt, UnterordnerWahl } from './projekte';
import { formulareMitUnterordner, mitZuordnung, projekteSuchen, projektSchluessel, zuordnungVon } from './projekte';
import { useDateiMerkmale } from './dateiMerkmale';
import type { Adresse, EigeneAdresse } from './adressbuch';
import { adressenAusKarte, eigeneAdressenAus, wirksameAdressen, zusammenfuehren } from './adressbuch';
import { xlsxLesen } from '@core/dokumente/xlsx';
import { bytesGleich as gleich, entfernen, lesen, schreiben } from './speicher';
import { alterWert } from './bueroUebernahme';
import type { KonfigAenderung, KonfigRoh } from './formulareKonfig';
import { formulareKonfigAbonnieren, formulareKonfigAendern, formulareKonfigNeuLaden, formulareKonfigRoh, konfigFeld, mitEintrag } from './formulareKonfig';
import { anzahl } from '@core/format';
import type { Angabe, ProjektdatenEintrag } from './projektdaten';
import { IN_PROJEKTKARTE, projektdatenLesen } from './projektdaten';
import type { OapInhalt } from './oap';
import { OAP_ANGABEN, angabenAus, flaecheUnlesbar, metaMit } from './oap';
import type { Project, ProjectMeta } from '@core/model';
import { createProject, leereMeta } from '@core/model';
import { wirksamesNamensschema } from '@core/namensschema';
import { parseProjectData } from '@core/serialize';
import { VORGABE_OAP_PFAD, projektdateiPfad } from '@core/projektdatei';
import type { DateiStand } from '@core/platform/projektordner';
import { projektdateiAnlegen, projektdateiLaden, projektdateiSchreiben } from '@core/platform/projektordner';
import { allgemeinAendern, konfigBeobachten, konfigLesen, konfigNeuLesen } from '@core/platform/konfig';
import { ordnerName } from '@core/platform/projektordner';
import { sichererDateiname } from '@core/projektdatei';
import type { FormularProfil } from './profil';
import type { FormularZustand } from './autofill';
import { autoWerte, autofillFelder, zustandBeimSpeichern } from './autofill';
import type { Abweichung, Eintrag } from './vorgabe';
import { abweichung, abweichungenAus, istLeer as abweichungLeer, ohneEigenes, vorgabeFuer, wirksam } from './vorgabe';
import type { FeldAenderung, Verlauf } from './verlauf';
import { abgleichen, eintragen, eintragenMehrere, kannRueckgaengig, kannWiederholen, leererVerlauf, springe, verlaufAus } from './verlauf';
import { GRUNDSTUECK, PLZ_GRUNDSTUECK, istZusatz, mitZusatz } from './zusatz';
import { adresseSchluessel, koordinatenVeraltet, mitKoordinaten } from '@core/platform/geokodierung';
import { mitVerfolgung, standSpeichern, vorgang } from './ausstehend';
import { dateiname, ordnerVon, relativ, verbinde } from '@core/platform/pfade';

/**
 * Zustand der App: Einstellungen, die gefundenen Projekte, das geöffnete Formular und die Projektkarte.
 *
 * Eingaben werden nicht sofort in die Datei geschrieben, sondern als Änderungen je Feld gesammelt und nach
 * jeder Eingabe lokal gesichert (Entwurf und Verlauf, beides übersteht Neustarts). Erst beim Speichern wird die
 * Datei frisch eingelesen, mit den Änderungen versehen und ersetzt – vorher wird geprüft, dass sie seit dem
 * Öffnen niemand geändert hat.
 */

const log = logger('formulare');

/**
 * Merker: Die Stammordner der Projekte gelten gemeinsam (allgemein.json) – die eigenen dieser App sind übernommen.
 * Er gilt je Rechner: Ein anderer Rechner, der noch nie gemeinsame Stammordner gesehen hat, übernimmt seine alten
 * einmal, wenn die gemeinsame Liste dann leer ist (wie bisher).
 */
const STAMMORDNER_GETEILT = 'formulare:stammordnerGeteilt';
const stammordnerGeteilt = (): boolean => lokalText(STAMMORDNER_GETEILT) === '1';
const stammordnerGeteiltMerken = () => void lokalTextSchreiben(STAMMORDNER_GETEILT, '1');

export type Ansicht = 'felder' | 'seite';
export type Hauptansicht = 'formular' | 'projektkarte' | 'antrag' | 'datei' | 'projekte';

/** Dokumente aus dem Projektordner, die die App selbst zeigt (und teils bearbeitet) */
export type DateiArt = 'pdf' | 'excel' | 'word' | 'bild';

export function dateiArtVon(name: string): DateiArt | null {
  const e = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
  if (e === 'pdf') return 'pdf';
  if (e === 'xlsx' || e === 'xlsm') return 'excel';
  if (e === 'docx') return 'word';
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'].includes(e)) return 'bild';
  return null;
}

/** Im Projektordner geöffnetes Dokument */
export interface OffeneDatei {
  /** Ordner des Projekts (absolut) */
  root: string;
  /** relativ dazu, mit „/“ */
  pfad: string;
  name: string;
  art: DateiArt;
  /** Inhalt beim Öffnen bzw. nach dem letzten Speichern */
  bytes: Uint8Array;
  /** in Excel/Word geöffnet – nur ansehen */
  inOffice: boolean;
  /** zählt bei jedem Neuladen/Speichern hoch (die Ansicht liest dann neu) */
  stand: number;
}
type Wert = string | boolean;

const EINSTELLUNGEN = 'formulare:einstellungen';
const ENTWUERFE = 'formulare:entwuerfe';
const VERLAEUFE = 'formulare:verlauf';
const PK_ENTWUERFE = 'formulare:projektkarten';
/** Ergänzungen der Projektkarte durch die App (zusatz.ts) je FORMA-Projekt: Schlüssel `<Gruppe>:<Eintrag>` → Text */
const PK_ZUSATZ = 'formulare:projektkarten-zusatz';
const ADRESSBUCH = 'formulare:adressbuch';
const ZULETZT = 'formulare:zuletzt';
/** so viele zuletzt geöffnete Projekte merkt sich die App */
const MAX_ZULETZT = 12;

/** Ein zuletzt geöffnetes Projekt */
export interface ZuletztEintrag {
  root: string;
  ordner: string;
  /** zuletzt geöffnet (ms) */
  zeit: number;
}
/** so viele Formulare behalten ihren Verlauf */
const MAX_VERLAEUFE = 60;

/** Zoom der Formularansicht; 0 = an die Breite anpassen */
export const ZOOMSTUFEN = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

/** Einstellungen fürs Büro aus dem gemeinsamen Speicher (`formulare.json`, formulareKonfig.ts) – für alle Rechner gleich */
interface Bueroeinstellungen {
  /** Ordner mit den FORMA-Projekten */
  projektordner: string[];
  /** Stammdaten: Vorgabe je Rolle (Gruppe der Projektkarte) → Schlüssel einer Adresse im Adressbuch */
  rollenVorgaben: Record<string, string>;
  /** gewählte Projektdatei je Projekt (Pfad relativ zum Projektordner); ältere Einträge stehen unter dem bloßen Kürzel */
  oapWahl: Record<string, string>;
  /** angezeigte Pfade im echten Projektordner: Vorgabe für alle Projekte */
  vorgabeAuswahl: string[];
  /** eigene Einstellungen der Formulare (Gliederung, Füllstand, Bedingungen) je Formular und Stand – als Abweichung von der Vorgabe der App */
  profile: Record<string, Abweichung>;
  /** eigene Adressen des Adressbuchs */
  eigeneAdressen: EigeneAdresse[];
  /** von Hand zugeordnete Projektordner je Kürzel (vollständiger Pfad) */
  ordnerWahl: Record<string, string>;
}

/** Ansicht dieses Rechners („formulare:einstellungen“ im lokalen Speicher) */
interface Gespeichert {
  ansicht: Ansicht;
  zoom: number;
  verlaufOffen: boolean;
  gliederungOffen: boolean;
  /** angezeigte Pfade im echten Projektordner je Projekt, abweichend von der Vorgabe (ältere Einträge unter dem bloßen Kürzel) */
  auswahl: Record<string, string[]>;
  /** Projektkarte: Gruppen (Kennung, z. B. 201 Bauherr), die oben unter „Favoriten“ stehen – für alle Projekte */
  kartenFavoriten: number[];
  /** Projektordner, Ansicht „Ordner“: von Hand gezogene Reihenfolge der Ordner je Ebene (Pfad klein → Namen klein) – für alle Projekte */
  ordnerReihenfolge: Record<string, string[]>;
  /** Projektkarte: Gruppen, die in der Gliederung ausgeblendet sind – für alle Projekte */
  kartenAusgeblendet: number[];
  /**
   * Projektkarte: ausgeblendete Einträge innerhalb der Gruppen – `a:<Eintrag>` für alle Beteiligten (gleicher Aufbau),
   * sonst `<Gruppe>:<Eintrag>`; für alle Projekte
   */
  kartenEintraegeAusgeblendet: string[];
}

export type SperrZustand =
  /** eigene Sperrdatei angelegt (Inhalt zum späteren Löschen) */
  | { art: 'eigen'; daten: Uint8Array }
  /** anderswo geöffnet – nur ansehen */
  | { art: 'fremd'; sperre: Sperre; daten: Uint8Array; bewertung: SperrBewertung }
  /** Browser: einzelne Datei, keine Sperre möglich */
  | { art: 'ohne' };

export interface OffenesFormular {
  /** null im Browser (einzelne Datei) */
  projekt: Projekt | null;
  /** relativ zum Projektordner; im Browser der Dateiname */
  pfad: string;
  /** im Browser: Fingerabdruck des Inhalts – gleichnamige Dateien verschiedener Projekte teilen sich keinen Entwurf */
  abdruck?: string;
  name: string;
  /** Inhalt der Datei beim Öffnen bzw. nach dem letzten Speichern */
  bytes: Uint8Array;
  formular: Formular;
  /** je Seite */
  felder: Feld[][];
  /** geänderte Felder (Schlüssel `<Seite>:<Name>`) */
  aenderungen: Record<string, Wert>;
  verlauf: Verlauf;
  /** Zeitpunkt der letzten lokalen Sicherung (ms) */
  gesichert: number | null;
  sperre: SperrZustand;
  /** Grund, warum nicht gespeichert werden kann (sonst null) */
  nurLesen: string | null;
}

/** Projektkarte des gewählten Projekts mit den noch nicht gespeicherten Änderungen */
export interface OffeneKarte {
  projekt: Projekt;
  karte: Projektkarte;
  /** Schlüssel `<Gruppe>:<Eintrag>` → neuer Wert (Text, Nummer der Wahl, Kästchen 0/1) */
  aenderungen: Record<string, PkWert>;
  verlauf: Verlauf;
  /** Zeitpunkt der letzten lokalen Sicherung (ms) */
  gesichert: number | null;
}

/** Wert für einen Eintrag der Projektkarte */
export interface KartenWert {
  gruppe: number;
  id: number;
  wert: PkWert;
}

/** `info` (nicht getan, abgebrochen, läuft) und `fehler` stehen als Meldung im Inhalt, `ok` (Erfolg) erscheint als Hinweis unten rechts */
export interface Meldung {
  art: 'ok' | 'info' | 'fehler';
  text: string;
  /** Rückmeldung nach ausdrücklichem Speichern – die App zeigt sie über `gespeichertMelden` des Kerns */
  gespeichert?: true;
}

/** Rückmeldung nach ausdrücklichem „Speichern“ bzw. „Speichern unter …“, in allen Apps gleich; `text` nur, wenn „Gespeichert“ nicht reicht. Schließt sich nach wenigen Sekunden – was man lesen muss, ohne `gespeichert` melden */
export const gespeichertMeldung = (text = 'Gespeichert'): Meldung => ({ art: 'ok', text, gespeichert: true });

/** Dialog mit wartender Aktion: Projektordner zuordnen bzw. Projektdatei (Stammdaten) anlegen */
export type DialogArt = 'ordner' | 'oap';

interface FormulareState extends Gespeichert, Bueroeinstellungen {
  /** Ordner mit den echten Projektordnern (Server) – gemeinsam für alle Apps (allgemein.json, projekte) */
  ablageordner: string[];
  /** Ort einer neuen Projektdatei (.oap) im Projektordner – gemeinsam für alle Apps (allgemein.json, oapPfad) */
  oapVorlage: string;
  ds: Dateisystem | null;
  projekte: Projekt[];
  suchfehler: string[];
  sucht: boolean;
  projekt: Projekt | null;
  formulare: FormularEintrag[];
  /**
   * Sammelprojekt (Unterordner je Antrag): Unterordner des aktiven Antrags (null, wenn es für ihn keinen gibt) und alle
   * Antrags-Unterordner; null bei einem gewöhnlichen Projekt
   */
  sammel: { unterordner: string | null; alle: string[] } | null;
  offen: OffenesFormular | null;
  haupt: Hauptansicht;
  /** zuletzt geöffnete Projekte, das neueste zuerst */
  zuletzt: ZuletztEintrag[];
  karte: OffeneKarte | null;
  datei: OffeneDatei | null;
  /** ungespeicherte Bearbeitungen je Dokument (`root|pfad`), nur für diese Sitzung */
  dateiEntwuerfe: Record<string, unknown>;
  /** Dokumente, die gerade gespeichert werden (Schlüssel wie oben) – ihre Ansicht nimmt solange keine Eingaben an */
  dateiSpeichert: readonly string[];
  /** das Adressbuch, wie es gilt: Adressen der Projektkarten aller FORMA-Projekte mit den eigenen zusammengeführt (null = noch nichts da) */
  adressbuch: { adressen: Adresse[]; stand: number } | null;
  /** zuletzt aus den Projektkarten eingelesene Adressen */
  adressbuchKarten: { adressen: Adresse[]; stand: number } | null;
  /** Namensschema des Büros (gemeinsame Einstellungen, roh) – es gilt das der Projektdatei, sonst dieses */
  namensschemaBuero: unknown;
  /** Einlesen läuft: so weit */
  adressbuchLaeuft: { fertig: number; gesamt: number } | null;
  /** Projektdaten.xlsx des gewählten Projekts (nur noch zum Übernehmen alter Angaben); 'fehlt' = keine, null = nicht gesucht */
  projektdaten: ProjektdatenDatei | 'fehlt' | null;
  /** Projektdatei (.oap) des gewählten Projekts – Quelle der Projektstammdaten; 'fehlt' = keine gefunden */
  oap: OapDatei | 'fehlt' | null;
  /** Projektdatei gerade nicht lesbar (Netz weg, gesperrt, defekt) – dann ist `oap` zwar 'fehlt', angelegt wird aber keine neue */
  oapFehler: string | null;
  /** Stammdaten-Dialog zum Anlegen der fehlenden Projektdatei (mit Vorbelegung aus der Projektkarte) */
  stammdatenDialog: { grund: string; meta: ProjectMeta } | null;
  /** Dialog „Projektordner zuordnen“ (wählen oder im Stammordner anlegen) */
  ordnerDialog: { grund: string } | null;
  /** zählt hoch, wenn sich Dateien im Projektordner geändert haben können – der Baum liest dann neu */
  ordnerStand: number;
  /** echte Projektordner (erste und zweite Ebene) */
  ablage: AblageOrdner[];
  ablageFehler: string[];
  /** Datei wurde seit dem Öffnen außerhalb geändert – Speichern verweigert, bis neu geladen wurde */
  konflikt: boolean;
  meldung: Meldung | null;

  setAnsicht: (a: Ansicht) => void;
  setHaupt: (h: Hauptansicht) => void;
  setZoom: (z: number) => void;
  setVerlaufOffen: (o: boolean) => void;
  setGliederungOffen: (o: boolean) => void;
  setMeldung: (m: Meldung | null) => void;
  /** Pfadliste für ein Projekt; `null` = wieder die Vorgabe */
  setAuswahl: (projekt: Projekt, liste: string[] | null) => void;
  projekteLaden: () => Promise<void>;
  /** Ansicht dieses Rechners und Büroeinstellungen neu lesen (nach dem Einspielen einer Datei) */
  einstellungenNeuLesen: () => Promise<void>;
  ablageLaden: () => Promise<void>;
  projektWaehlen: (p: Projekt | null) => Promise<void>;
  /** Projekt aus „Zuletzt geöffnet“ streichen */
  zuletztEntfernen: (p: Pick<Projekt, 'root' | 'ordner'>) => void;
  formularOeffnen: (e: FormularEintrag) => Promise<void>;
  /**
   * Formulare des Projekts neu lesen – im Sammelprojekt mit dem Unterordner des aktiven Antrags. Liefert, ob sich die
   * Liste geändert hat; `still`: ein Lesefehler wird weitergereicht statt gemeldet (regelmäßiges Auffrischen)
   */
  formulareNeuLesen: (o?: { still?: boolean }) => Promise<boolean>;
  /** Browser: einzelne .frmsjf-Datei über den Dateidialog */
  dateiOeffnen: () => Promise<void>;
  schliessen: () => Promise<void>;
  wertSetzen: (feld: Feld, wert: Wert) => void;
  /** Feld verlassen: ein geleertes Feld mit Auto-Wert bekommt ihn wieder (erzwungen leer: ein Leerzeichen) */
  feldVerlassen: (feld: Feld) => void;
  /** nicht geöffnetes Formular ändern: in den Entwurf, falls es einen gibt, sonst in die Datei (mit Sperre) */
  formularAendern: (pfad: string, werte: Record<string, Wert>) => Promise<'entwurf' | 'gespeichert' | 'gesperrt' | 'nurLesen' | 'eingereicht'>;
  /** mehrere Felder in einem Schritt (Ausfüllen aus der Projektkarte) */
  werteSetzen: (werte: { feld: Feld; wert: Wert }[], titel: string) => void;
  /** liefert den Schlüssel des betroffenen Felds (zum Hinspringen) */
  rueckgaengig: () => string | null;
  wiederholen: () => string | null;
  zuVerlaufsstand: (position: number) => void;
  speichern: () => Promise<void>;
  /** offenes Formular unter anderem Namen oder an anderer Stelle speichern (nur Desktop, nur mit Projekt); im Projekt wird die neue Datei geöffnet */
  speichernUnter: () => Promise<void>;
  /** Datei neu einlesen; eigene Änderungen bleiben erhalten */
  neuLaden: () => Promise<void>;
  /** Sperre des offenen Formulars neu bewerten; ist sie weg, wird das Formular zum Bearbeiten geöffnet */
  sperreNeuPruefen: () => Promise<void>;
  /** fremde Sperre des offenen Formulars aufheben und es zum Bearbeiten öffnen */
  sperreAufheben: () => Promise<void>;
  /** alle Sperrdateien des gewählten Projekts mit Bewertung */
  sperrenAuflisten: () => Promise<SperrEintrag[]>;
  /** eine Sperrdatei des Projekts aufheben (nur wenn sie noch genau `daten` enthält) */
  sperrdateiAufheben: (pfad: string, daten: Uint8Array) => Promise<boolean>;
  karteLaden: () => Promise<void>;
  karteSetzen: (gruppe: number, id: number, wert: PkWert) => void;
  /**
   * Mehrere Einträge in einem Schritt (Übernehmen, Leeren, Verwerfen). Verknüpfte Einträge (eigene Ansicht) werden
   * mitgefüllt – außer bei `ohneVerknuepfungen` (Verwerfen, Gruppe leeren: nur die genannten Einträge);
   * `zusammenfassen` führt einen gleichen Schritt beim Tippen fort
   */
  karteMehrere: (werte: KartenWert[], titel: string, o?: { zusammenfassen?: boolean; ohneVerknuepfungen?: boolean }) => void;
  /** liefert den Schlüssel des betroffenen Eintrags (zum Hinspringen) */
  karteRueckgaengig: () => string | null;
  karteWiederholen: () => string | null;
  /** alle ungespeicherten Änderungen zurücknehmen – als ein Schritt, der sich rückgängig machen lässt */
  karteVerwerfen: () => void;
  karteSpeichern: () => Promise<void>;
  /** Dokument aus dem Projektordner in der App zeigen */
  dateiAnsehen: (root: string, pfad: string) => Promise<void>;
  /** Dokument neu einlesen (Bearbeitungen bleiben als Entwurf) */
  dateiNeuLaden: () => Promise<void>;
  /** neue Fassung von `ziel` speichern (dem Dokument, aus dem sie entstand) – vorher prüfen, dass die Datei seit dem Öffnen unverändert ist */
  dateiSpeichern: (neu: Uint8Array, ziel: OffeneDatei) => Promise<boolean>;
  /** Entwurf des gezeigten Dokuments (bzw. von `fuer`) setzen; null = keiner (gespeichert oder verworfen) */
  setDateiEntwurf: (wert: unknown, fuer?: Pick<OffeneDatei, 'root' | 'pfad'>) => void;
  /** wirksames Profil eines Formulars speichern (gespeichert wird die Abweichung von der Vorgabe); null = alles auf die Vorgabe */
  profilSetzen: (schluessel: string, profil: FormularProfil | null) => void;
  /** eigene Einstellungen eines Formulars auch unter einem anderen Schlüssel (umbenanntes Formular ohne Kennung) – nur, wenn dort noch keine stehen */
  profilKopieren: (von: string, nach: string) => void;
  /** eigene Änderungen an einem Abschnitt, Feld oder einer Gruppe verwerfen – es gilt wieder die Vorgabe */
  eigenesVerwerfen: (schluessel: string, eintrag: Eintrag) => void;
  /** Einstellungen als Modal öffnen – die Ansicht darunter bleibt, wie sie ist */
  setRollenVorgabe: (gruppe: number, schluessel: string | null) => void;
  /** Gruppe der Projektkarte als Favorit markieren bzw. die Markierung entfernen */
  kartenFavoritUmschalten: (gruppe: number) => void;
  /** Reihenfolge der Ordner einer Ebene im Projektordner-Baum setzen (Namen); leer = wieder alphabetisch */
  ordnerReihenfolgeSetzen: (ebene: string, namen: string[]) => void;
  /** Gruppe der Projektkarte in der Gliederung aus- bzw. wieder einblenden */
  kartenAusblendenUmschalten: (gruppe: number) => void;
  /** Einträge (Schlüssel siehe `kartenEintraegeAusgeblendet`) aus- bzw. wieder einblenden */
  kartenEintraegeUmschalten: (schluessel: string[]) => void;
  /** Projektdatei für das gewählte Projekt festlegen; null = wieder automatisch */
  oapWaehlen: (pfad: string | null) => Promise<void>;
  /** Büroeinstellungen (formulare.json) und gemeinsame Angaben (allgemein.json: Stammordner, Ort neuer Projektdateien) lesen */
  gemeinsamLaden: () => Promise<void>;
  /** Namensschema des Büros neu lesen (beim Zurückkommen ins Fenster) – gesetzt nur, wenn es sich geändert hat */
  namensschemaNeuLesen: () => Promise<void>;
  /** Projektdatei gezielt ändern (frisch lesen, nur `projekt.json`) – `ziel`, sonst die gerade gelesene; legt sie nicht an – dann false */
  oapAendern: (aendern: (roh: Record<string, unknown>) => Record<string, unknown>, ziel?: OapDatei) => Promise<boolean>;
  /** Stammdaten-Dialog öffnen, um die fehlende Projektdatei anzulegen; `danach` läuft nach dem Anlegen, `abgebrochen` beim Abbrechen (z. B. eine Zusage zurücknehmen) */
  stammdatenErfassen: (grund: string, danach?: () => Promise<void>, abgebrochen?: (art: DialogArt) => void) => Promise<void>;
  /** Projektdatei mit diesen Stammdaten anlegen (aus dem Dialog) */
  projektdateiAnlegen: (meta: ProjectMeta) => Promise<void>;
  stammdatenAbbrechen: () => void;
  /** Dialog öffnen, um dem gewählten Projekt einen Projektordner zuzuordnen; `danach` läuft nach dem Zuordnen (bzw. Anlegen der Projektdatei), `abgebrochen` beim Abbrechen */
  projektordnerZuordnen: (grund: string, danach?: () => Promise<void>, abgebrochen?: (art: DialogArt) => void) => void;
  /** vorhandenen Ordner zuordnen */
  projektordnerWaehlen: (pfad: string) => Promise<void>;
  /** neuen Projektordner im Stammordner anlegen und zuordnen */
  projektordnerAnlegen: (stammordner: string, name: string) => Promise<void>;
  ordnerDialogSchliessen: () => void;
  /** Projektordner-Baum neu lesen lassen */
  ordnerNeuLesen: () => void;
  /** Projektdatei neu lesen, wenn sie sich seitdem geändert hat (oder bisher fehlte) */
  oapAuffrischen: () => Promise<void>;
  /** Projektdatei des gewählten Projekts suchen und lesen */
  oapLaden: () => Promise<void>;
  /** Angaben aus der Projektdatei in die Projektkarte übernehmen (ein Schritt) */
  oapUebernehmen: (angaben: Angabe[]) => void;
  /** Angaben der Projektkarte (mit ungespeicherten Änderungen) in die Projektdatei eintragen – legt sie an, wenn sie fehlt */
  oapEintragen: (angaben: Angabe[]) => Promise<void>;
  /** Adressbuch aus allen FORMA-Projekten neu einlesen */
  adressbuchLaden: () => Promise<void>;
  /** Adressen ins Adressbuch aufnehmen (z. B. eine eben als Vorgabe festgelegte) */
  adressbuchErgaenzen: (adressen: Adresse[]) => void;
  /** eigene Adresse speichern (neu, geänderte Fassung oder ausgeblendet) */
  eigeneAdresseSpeichern: (a: EigeneAdresse) => Promise<void>;
  /** eigene Adresse bzw. eigene Fassung entfernen – bei Adressen aus Projektkarten gilt wieder deren Fassung */
  eigeneAdresseEntfernen: (schluessel: string) => Promise<void>;
  /** Projektdaten.xlsx des gewählten Projekts suchen und lesen */
  projektdatenLaden: () => Promise<void>;
  /** Angaben aus der Projektdaten.xlsx in die Projektkarte übernehmen (ein Schritt) */
  projektdatenUebernehmen: (angaben: Angabe[]) => void;
}


export interface OapDatei {
  /** Projektordner (absolut) */
  root: string;
  pfad: string;
  /** Stand beim Lesen (zum Erkennen fremder Änderungen) */
  stand: DateiStand;
  /** das ganze Projekt, wie es die Apps lesen (auch die Abschnitte anderer Apps unter `erweiterungen`) */
  projekt: Project;
  inhalt: OapInhalt;
  /** alle Projektdateien im Projektordner (für die Wahl) */
  kandidaten: string[];
}

export interface ProjektdatenDatei {
  /** Projektordner (absolut) */
  root: string;
  pfad: string;
  bytes: Uint8Array;
  eintraege: ProjektdatenEintrag[];
  inOffice: boolean;
}

/* ---------- lokaler Speicher ---------- */

const strings = (x: unknown) => (Array.isArray(x) ? x.filter((p): p is string => typeof p === 'string') : []);
const zahlen = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((p): p is number => Number.isInteger(p)))] : []);

/**
 * Bis zum Kartenlayout stand die Breite der Navigation in den Einstellungen (`leisteBreite`); jetzt merkt sie die
 * Seitenkarte selbst (`BreitenLeiste`, Schlüssel `formulare:breite:navigation`). Einmal übernehmen, solange dort noch
 * nichts steht – sonst spränge die Navigation nach dem Update auf die Vorgabe zurück.
 */
export function navigationsBreiteUebernehmen(alt: unknown) {
  if (typeof alt !== 'number' || !Number.isFinite(alt)) return;
  if (lokalText('formulare:breite:navigation') === null) lokalTextSchreiben('formulare:breite:navigation', String(Math.round(Math.min(600, Math.max(220, alt)))));
}

function ladeEinstellungen(): Gespeichert {
  const o = lesen<Partial<Gespeichert>>(EINSTELLUNGEN, {});
  const auswahl: Record<string, string[]> = {};
  if (o.auswahl && typeof o.auswahl === 'object') for (const [k, v] of Object.entries(o.auswahl)) auswahl[k] = strings(v);
  navigationsBreiteUebernehmen((o as { leisteBreite?: unknown }).leisteBreite);
  return {
    ansicht: o.ansicht === 'felder' ? 'felder' : 'seite',
    zoom: typeof o.zoom === 'number' && (o.zoom === 0 || ZOOMSTUFEN.includes(o.zoom)) ? o.zoom : 0,
    verlaufOffen: o.verlaufOffen === true,
    gliederungOffen: o.gliederungOffen !== false,
    auswahl,
    kartenFavoriten: zahlen(o.kartenFavoriten),
    ordnerReihenfolge:
      o.ordnerReihenfolge && typeof o.ordnerReihenfolge === 'object' ? Object.fromEntries(Object.entries(o.ordnerReihenfolge).map(([k, v]) => [k, strings(v).map((x) => x.toLowerCase())])) : {},
    kartenAusgeblendet: zahlen(o.kartenAusgeblendet),
    kartenEintraegeAusgeblendet: [...new Set(strings(o.kartenEintraegeAusgeblendet))],
  };
}

/** Zuordnungen Schlüssel → Text (Rollen, Projektdateien, Projektordner); anderes entfällt */
const zuordnungenAus = (x: unknown): Record<string, string> =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};

/** Büroeinstellungen aus dem gemeinsamen Bereich, je Feld geprüft (fehlt es: Vorgabe der App) */
const BUERO: { [K in keyof Bueroeinstellungen]: (roh: KonfigRoh) => Bueroeinstellungen[K] } = {
  projektordner: (r) => strings(konfigFeld('projektordner', r)),
  rollenVorgaben: (r) => zuordnungenAus(konfigFeld('rollenVorgaben', r)),
  oapWahl: (r) => zuordnungenAus(konfigFeld('oapWahl', r)),
  vorgabeAuswahl: (r) => {
    const w = konfigFeld('vorgabeAuswahl', r);
    return Array.isArray(w) ? strings(w) : VORGABE_AUSWAHL;
  },
  profile: (r) => abweichungenAus(konfigFeld('profile', r)),
  eigeneAdressen: (r) => eigeneAdressenAus(konfigFeld('adressen', r)),
  ordnerWahl: (r) => zuordnungenAus(r.ordnerWahl),
};
const bueroAus = (roh: KonfigRoh) => Object.fromEntries(Object.entries(BUERO).map(([k, f]) => [k, f(roh)])) as unknown as Bueroeinstellungen;

/**
 * Büroeinstellung ändern: gilt sofort, wird im gemeinsamen Speicher geschrieben; scheitert das, gilt wieder der alte
 * Stand und die Meldung sagt, was nicht gespeichert wurde. Liefert, ob es gelang.
 */
export async function bueroAendern(aendern: KonfigAenderung, was: string): Promise<boolean> {
  try {
    await formulareKonfigAendern(aendern);
    return true;
  } catch (e) {
    log.warn(`${was} nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`);
    useFormulare.getState().setMeldung({ art: 'fehler', text: `${was} nicht gespeichert: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}

export { VORGABE_OAP_PFAD };

/** Adressbuch, wie es gilt (Projektkarten + eigene); null, solange beides fehlt */
function wirksamesAdressbuch(karten: { adressen: Adresse[]; stand: number } | null, eigene: EigeneAdresse[]): { adressen: Adresse[]; stand: number } | null {
  if (!karten && !eigene.length) return null;
  return { adressen: wirksameAdressen(karten?.adressen ?? [], eigene), stand: karten?.stand ?? 0 };
}

/** eigene Adressen ändern (Eintrag „adressen“): `aendern` wirkt auf den frisch gelesenen Stand – Adressen anderer Rechner bleiben */
const eigeneAendern = (aendern: (liste: EigeneAdresse[]) => EigeneAdresse[]) =>
  bueroAendern((roh) => ({ ...roh, adressen: aendern(eigeneAdressenAus(konfigFeld('adressen', roh))) }), 'Adressbuch');

/* ---------- Entwürfe und Verlauf ---------- */

export const dokSchluessel = (o: Pick<OffenesFormular, 'projekt' | 'pfad' | 'abdruck'>) => (o.projekt ? `${o.projekt.root}|${o.pfad}` : `datei|${o.pfad}${o.abdruck ? `|${o.abdruck}` : ''}`);

/** Kurzer Fingerabdruck eines Inhalts (Länge und zwei FNV-Prüfsummen) – unterscheidet gleichnamige Dateien */
export function abdruckVon(bytes: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (const x of bytes) {
    a = Math.imul(a ^ x, 0x01000193);
    b = Math.imul(b + x, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${bytes.length.toString(36)}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const karteSchluessel = (p: Projekt) => `karte|${p.root}|${p.ordner}`;

/** Ergänzungen eines Projekts; die PLZ des Grundstücks aus der Projektdatei (.oap), nur ohne sie die gemerkte */
function zusatzWerte(p: Projekt, oap: FormulareState['oap']): Record<string, string> {
  const gemerkt = lesen<Record<string, Record<string, string>>>(PK_ZUSATZ, {})[karteSchluessel(p)] ?? {};
  // die gemeinsame Projektdatei geht vor: Eine dort (andere App, anderer Rechner) berichtigte PLZ gilt auch hier
  const ausOap = oap && oap !== 'fehlt' ? oap.inhalt.meta.adresse.plz.trim() : '';
  return ausOap ? { ...gemerkt, [`${GRUNDSTUECK}:${PLZ_GRUNDSTUECK}`]: ausOap } : gemerkt;
}

function zusatzMerken(p: Projekt, werte: Record<string, string>) {
  const alle = lesen<Record<string, Record<string, string>>>(PK_ZUSATZ, {});
  alle[karteSchluessel(p)] = { ...alle[karteSchluessel(p)], ...werte };
  schreiben(PK_ZUSATZ, alle);
}

const entwuerfe = () => lesen<Record<string, Record<string, Wert>>>(ENTWUERFE, {});

/** dieselben Eingaben, gleich in welcher Reihenfolge */
const gleicheWerte = (a: Record<string, Wert>, b: Record<string, Wert>) => {
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => x in b && a[x] === b[x]);
};

export const hatEntwurf = (projekt: Projekt, pfad: string) => !!entwuerfe()[dokSchluessel({ projekt, pfad })];

/** Ungespeicherte Eingaben irgendwo im Projekt (Formulare oder Projektkarte) */
export function projektHatEntwuerfe(p: Pick<Projekt, 'root' | 'ordner'>): boolean {
  const vorne = `${p.root}|${p.ordner}/`;
  return Object.keys(entwuerfe()).some((k) => k.startsWith(vorne)) || !!lesen<Record<string, unknown>>(PK_ENTWUERFE, {})[`karte|${p.root}|${p.ordner}`];
}

const wirksamCache = new Map<string, { e: Abweichung | undefined; p: FormularProfil }>();
/** Wirksames Profil eines Formulars: Vorgabe der App, darüber die eigenen Einstellungen (gleiches Objekt, solange sich nichts ändert) */
export function profilFuer(profile: Record<string, Abweichung>, schluessel: string): FormularProfil {
  const e = profile[schluessel];
  const c = wirksamCache.get(schluessel);
  if (c && c.e === e) return c.p;
  const p = wirksam(vorgabeFuer(schluessel), e);
  wirksamCache.set(schluessel, { e, p });
  return p;
}

function zuletztLaden(): ZuletztEintrag[] {
  const roh = lesen<unknown>(ZULETZT, []);
  return Array.isArray(roh)
    ? roh.filter((z): z is ZuletztEintrag => !!z && typeof z.root === 'string' && typeof z.ordner === 'string' && typeof z.zeit === 'number').slice(0, MAX_ZULETZT)
    : [];
}

/** Ungespeicherte Eingaben eines (nicht geöffneten) Formulars und wann sie zuletzt geändert wurden */
export function entwurfVon(projekt: Projekt, pfad: string): { aenderungen: Record<string, Wert>; zeit: number } | null {
  const k = dokSchluessel({ projekt, pfad });
  const aenderungen = entwuerfe()[k];
  if (!aenderungen || !Object.keys(aenderungen).length) return null;
  return { aenderungen, zeit: lesen<Record<string, number>>(VERLAEUFE, {})[k] ?? Date.now() };
}

/** Verlauf je Formular unter eigenem Schlüssel; ein Verzeichnis hält fest, wann er zuletzt geändert wurde */
const verlaufSchluessel = (k: string) => `${VERLAEUFE}:${k}`;

function verlaufLaden(schluessel: string): Verlauf {
  return verlaufAus(lesen<unknown>(verlaufSchluessel(schluessel), null));
}

/** Sichert Entwurf und Verlauf eines Formulars bzw. einer Projektkarte; liefert den Zeitpunkt oder null */
function sichern(o: OffenesFormular): number | null {
  return sichernUnter(ENTWUERFE, dokSchluessel(o), o.aenderungen, o.verlauf);
}

function sichernUnter(ablage: string, k: string, aenderungen: Record<string, unknown>, verlauf: Verlauf): number | null {
  const alle = lesen<Record<string, unknown>>(ablage, {});
  if (Object.keys(aenderungen).length) alle[k] = aenderungen;
  else delete alle[k];
  const jetzt = Date.now();
  const verzeichnis = lesen<Record<string, number>>(VERLAEUFE, {});
  let ok = schreiben(ablage, alle);
  if (verlauf.schritte.length || verlauf.frueher?.length) {
    ok = schreiben(verlaufSchluessel(k), verlauf) && ok;
    verzeichnis[k] = jetzt;
  } else {
    delete verzeichnis[k];
    entfernen(verlaufSchluessel(k));
  }
  // nur die zuletzt bearbeiteten Formulare behalten ihren Verlauf
  const reihe = Object.entries(verzeichnis).sort((a, b) => b[1] - a[1]);
  for (const [alt] of reihe.slice(MAX_VERLAEUFE)) {
    entfernen(verlaufSchluessel(alt));
  }
  return schreiben(VERLAEUFE, Object.fromEntries(reihe.slice(0, MAX_VERLAEUFE))) && ok ? jetzt : null;
}

/** Entwurf und Verlauf unter einem Schlüssel entfernen */
function lokalVergessen(k: string) {
  const alle = entwuerfe();
  if (k in alle) {
    delete alle[k];
    schreiben(ENTWUERFE, alle);
  }
  const verzeichnis = lesen<Record<string, number>>(VERLAEUFE, {});
  if (k in verzeichnis) {
    delete verzeichnis[k];
    schreiben(VERLAEUFE, verzeichnis);
  }
  entfernen(verlaufSchluessel(k));
}

/** Gelöschtes Formular: Eingaben und Verlauf auch hier entfernen – sonst bekäme ein neues mit demselben Namen die alten */
export const formularLokalVergessen = (projekt: Projekt, pfad: string) => lokalVergessen(dokSchluessel({ projekt, pfad }));

/** Vollständiger Pfad zum Vergleichen: Trenner und Groß-/Kleinschreibung zählen nicht (Windows) */
const vergleichspfad = (p: string) => p.replace(/[\\/]+/g, '/').toLowerCase();

/**
 * An diesem Pfad ist gerade eine neue Datei entstanden (nur nach erfolgreichem Schreiben ohne Überschreiben rufen): Was
 * hier noch an Eingaben und Verlauf zu diesem Pfad liegt, gehört zu einer früheren, außerhalb gelöschten oder
 * umbenannten Datei – es darf nicht über der neuen erscheinen. Ausgenommen ist, was gerade offen ist: Diese Eingaben
 * sind noch in Arbeit. `ausser`: Schlüssel, der ebenfalls bleibt.
 */
function alteEingabenEntfernen(root: string, pfad: string, ausser?: string) {
  const s = useFormulare.getState();
  const ziel = vergleichspfad(verbinde(root, pfad));
  const trifft = (k: string) => vergleichspfad(k.replace('|', '/')) === ziel;
  const formularBleibt = new Set([ausser, s.offen ? dokSchluessel(s.offen) : undefined]);
  for (const k of new Set([`${root}|${pfad}`, ...Object.keys(entwuerfe()), ...Object.keys(lesen<Record<string, number>>(VERLAEUFE, {}))])) if (trifft(k) && !formularBleibt.has(k)) lokalVergessen(k);
  const gezeigt = s.datei ? dateiSchluessel(s.datei) : undefined;
  const dokumente = Object.entries(s.dateiEntwuerfe);
  const bleiben = dokumente.filter(([k]) => !trifft(k) || k === gezeigt || k === ausser);
  if (bleiben.length < dokumente.length) useFormulare.setState({ dateiEntwuerfe: Object.fromEntries(bleiben) });
}

/**
 * Neue Dateien entstehen nur über diese drei (und „Speichern unter …“, `formularKopieSchreiben`) – so erbt keine den
 * alten Entwurf oder Verlauf einer früheren gleichen Namens.
 */
export async function formularDateiAnlegen(ds: Dateisystem, root: string, pfad: string, daten: Uint8Array): Promise<void> {
  await ds.formularAnlegen(root, pfad, daten);
  alteEingabenEntfernen(root, pfad);
}
/** Neues Dokument (PDF, Excel, Word) – siehe `formularDateiAnlegen` */
export async function dokumentDateiAnlegen(ds: Dateisystem, root: string, pfad: string, daten: Uint8Array): Promise<void> {
  await ds.dokumentAnlegen(root, pfad, daten);
  alteEingabenEntfernen(root, pfad);
}
/** Datei kopieren (auch Formulare) – siehe `formularDateiAnlegen` */
export async function dateiKopieren(ds: Dateisystem, root: string, von: string, nach: string): Promise<void> {
  await ds.kopieren(root, von, nach);
  alteEingabenEntfernen(root, nach);
}

/**
 * Umbenanntes Formular: ungespeicherte Eingaben und Verlauf ziehen unter den neuen Pfad um (Schlüssel root|pfad); was dort
 * von einem früheren Formular gleichen Namens lag, entfällt. Der alte Eintrag fällt erst weg, wenn der neue geschrieben
 * ist – bei vollem Speicher bleibt er stehen (und die Funktion liefert false); verloren geht so nichts.
 * `zurueck`: Das Umbenennen wird zurückgenommen – was beim ersten Umzug am alten Namen stehen blieb, gilt dort weiter.
 */
export function formularLokalVerschieben(projekt: Projekt, von: string, nach: string, zurueck = false): boolean {
  const alt = dokSchluessel({ projekt, pfad: von });
  const neu = dokSchluessel({ projekt, pfad: nach });
  if (alt === neu) return true;
  if (!zurueck) alteEingabenEntfernen(projekt.root, nach, alt);
  let ok = true;
  const alle = entwuerfe();
  if (alt in alle) {
    const mit = { ...alle, [neu]: alle[alt] };
    const ohne = { ...mit };
    delete ohne[alt];
    // in einem Schritt umschreiben; klappt das nicht, bleibt die bisherige Fassung (mit dem alten Schlüssel)
    if (!schreiben(ENTWUERFE, ohne)) ok = false;
  }
  const verlauf = lesen<unknown>(verlaufSchluessel(alt), null);
  if (verlauf !== null) {
    if (schreiben(verlaufSchluessel(neu), verlauf)) {
      entfernen(verlaufSchluessel(alt));
      const verzeichnis = lesen<Record<string, number>>(VERLAEUFE, {});
      if (alt in verzeichnis) {
        verzeichnis[neu] = verzeichnis[alt];
        delete verzeichnis[alt];
        schreiben(VERLAEUFE, verzeichnis);
      }
    } else ok = false;
  }
  if (!ok) log.warn(`Entwurf bzw. Verlauf von ${von} nicht vollständig nach ${nach} umgezogen (Speicher voll?)`);
  return ok;
}

/* ---------- Formular ---------- */

export const istGeaendert = (o: OffenesFormular | null) => !!o && Object.keys(o.aenderungen).length > 0;

export const wertVon = (o: OffenesFormular, f: Feld): Wert => (f.schluessel in o.aenderungen ? o.aenderungen[f.schluessel] : f.original);

/**
 * Anbindung des Autofill-Zustands (liegt im Abschnitt „formulare“ der Projektdatei, den antragStore verwaltet –
 * so entsteht kein Kreis zwischen den Stores): antragStore trägt hier Lesen und Schreiben ein.
 */
export const autofillAnbindung: {
  zustand: (datei: string) => FormularZustand | undefined;
  speichern: (datei: string, z: FormularZustand) => void;
  /** nach dem Speichern der Projektkarte (vorher/nachher) – fragt, ob die Unterlagen aktualisiert werden sollen */
  karteGespeichert?: (alt: Projektkarte, neu: Projektkarte, projekt: Projekt) => void;
} = { zustand: () => undefined, speichern: () => undefined };

/**
 * Nach einer Eingabe von Hand (ein Feld): merkmalAbgleich.ts trägt hier ein, dass beim Ankreuzen einer Gebäudeklasse
 * angeboten wird, sie als Antragsmerkmal zu übernehmen (U-05) – ohne Kreis zwischen den Modulen.
 */
export const eingabeAnbindung: { nachEingabe?: (o: OffenesFormular, feld: Feld, wert: Wert) => void } = {};

/**
 * Sperre durch einen eingereichten Antrag (antragStore.ts trägt sie ein): Formulare des Projekts lassen sich dann nur
 * ansehen – keine Eingaben, kein Speichern, kein „Daten aktualisieren“. Liefert den Grund, sonst null.
 */
export const sperrAnbindung: { antrag: (projekt: Projekt | null) => string | null } = { antrag: () => null };

/**
 * Aktiver Antrag für die Unterordner eines Sammelprojekts (antragStore.ts trägt ihn ein – sobald seine Angaben für das
 * Projekt geladen sind; vorher undefined: dann nur der Stammordner)
 */
export const unterordnerAnbindung: { wahl: (projekt: Projekt) => UnterordnerWahl | undefined } = { wahl: () => undefined };

/**
 * Ordner, in dem neue Formulare des Projekts entstehen: im Sammelprojekt der Unterordner des Antrags `fassung` (der
 * beim Klick angezeigte – auch, wenn inzwischen ein anderer aktiv ist), ohne `fassung` der des aktiven; gibt es keinen,
 * die oberste Ebene
 */
export function formularOrdner(s: Pick<FormulareState, 'sammel'>, projekt: Projekt, fassung?: string): string {
  if (!s.sammel) return projekt.ordner;
  const wahl = unterordnerAnbindung.wahl(projekt);
  const unter = fassung && wahl ? s.sammel.alle.find((u) => gleicheFassung(u, fassung, wahl.antragsarten, wahl.arten)) : s.sammel.unterordner;
  return unter ? `${projekt.ordner}/${unter}` : projekt.ordner;
}

/**
 * Entwurf eines Dokuments mitnehmen, wenn es umbenannt wird (`nach`), bzw. entfernen, wenn es gelöscht wird (null) –
 * sonst hielte ein verwaister Entwurf das ● der Titelleiste. Am neuen Namen entfällt der einer früheren Datei. Der
 * Hinweis auf eine bearbeitete PDF zieht nicht mit: Ihre Eingaben verfallen mit der Ansicht (vorher fragt
 * `dateiVerlassen`).
 */
export function dateiEntwurfVerschieben(root: string, von: string, nach: string | null) {
  const alt = dateiSchluessel({ root, pfad: von });
  if (nach) alteEingabenEntfernen(root, nach, alt);
  const s = useFormulare.getState();
  if (!(alt in s.dateiEntwuerfe)) return;
  const entwuerfe = { ...s.dateiEntwuerfe };
  const wert = entwuerfe[alt];
  delete entwuerfe[alt];
  if (nach && wert !== PDF_ENTWURF) entwuerfe[dateiSchluessel({ root, pfad: nach })] = wert;
  useFormulare.setState({ dateiEntwuerfe: entwuerfe });
}

/** Lauf des Neulesens der Formularliste – ein früher begonnener, später fertiger setzt seinen Stand nicht mehr */
let formulareLeseNr = 0;

/**
 * Lauf des Öffnens eines Formulars – zwei Klicks kurz nacheinander warten beide in `schliessen` (auch auf ein laufendes
 * Speichern); nur der letzte öffnet (auch eine danach gewählte andere Ansicht gilt), ein überholter bricht ab und löst
 * eine schon gesetzte eigene Sperre wieder
 */
let oeffnenNr = 0;

/**
 * Für Vorgänge, die erst am Ende ein Formular öffnen (anlegen, hinzufügen, umbenennen): zu Beginn merken und vor dem Öffnen
 * vergleichen – hat sich die Nummer geändert, hat der Nutzer inzwischen etwas anderes gewählt (Ansicht, Dokument, Formular),
 * dann nicht darüber springen
 */
export const oeffnenStand = () => oeffnenNr;

/**
 * Lauf des Ansehens eines Dokuments – was danach gewählt wird (anderes Dokument, Formular, Projekt, andere Ansicht), gilt:
 * ein überholtes zeigt sein Dokument nicht mehr
 */
let ansehenNr = 0;

/** Lauf der Projektwahl – bei zwei schnellen Klicks gilt der letzte */
let projektNr = 0;

/** Warum ein offenes Formular nicht bearbeitet werden kann (Datei, eingereichter Antrag) – null, wenn es geht */
export const bearbeitungGesperrt = (o: OffenesFormular) => o.nurLesen ?? (o.projekt ? sperrAnbindung.antrag(o.projekt) : null);

/** Nur ansehen: gesperrt wie oben oder anderswo geöffnet (fremde Sperrdatei) */
export const nurAnsehen = (o: OffenesFormular) => !!bearbeitungGesperrt(o) || o.sperre.art === 'fremd';

/** Schlüssel eines Formulars im Formularprojekt (Autofill-Zustand): Pfad ab dem Projektordner, siehe formularSchluessel */
export const formularDatei = formularSchluessel;

/** Auto-Werte des offenen Formulars aus der Projektkarte (mit ihren ungespeicherten Änderungen); null, solange sie nicht gelesen ist */
export function autoWerteVon(o: OffenesFormular, karte: OffeneKarte | null) {
  if (!karte || !o.projekt || karte.projekt.ordner !== o.projekt.ordner || karte.projekt.root !== o.projekt.root) return null;
  return autoWerte(o.formular, o.felder, karteMitAenderungen(karte));
}

export const kannZurueck = (o: OffenesFormular | null) => !!o && kannRueckgaengig(o.verlauf);
export const kannVor = (o: OffenesFormular | null) => !!o && kannWiederholen(o.verlauf);

function aufbereiten(bytes: Uint8Array) {
  const formular = parseFormular(bytes);
  // Summenfelder (summen.ts) sind berechnet – auch wenn ein Vordruck sie nicht sperrt
  const summen = new Set(summenVon(kennung(formular)).map((x) => x.ziel));
  const felder = formular.seiten.map((s, i) => felderDerSeite(s, i).map((f) => (summen.has(f.schluessel) && f.art === 'text' ? { ...f, berechnet: true, summe: true } : f)));
  // Sicherheitsnetz: Was sich nicht unverändert zurückschreiben lässt, wird auch nicht gespeichert
  const nurLesen = gleich(formularBytes(formular), bytes) ? null : 'Die Datei lässt sich nicht verlustfrei zurückschreiben – Speichern ist gesperrt.';
  return { formular, felder, nurLesen };
}

/** Behält nur Änderungen an Feldern, die es gibt und die vom Wert in der Datei abweichen */
function bereinige(aenderungen: Record<string, Wert>, felder: Feld[][]): Record<string, Wert> {
  const out: Record<string, Wert> = {};
  for (const f of felder.flat()) {
    if (!(f.schluessel in aenderungen)) continue;
    const w = aenderungen[f.schluessel];
    if (typeof w === typeof f.original && w !== f.original) out[f.schluessel] = w;
  }
  return out;
}

/**
 * Summenfelder nach einer Änderung neu rechnen (summen.ts): nur Summen, deren Teile sich gegenüber `vorher` (dasselbe
 * Formular) geändert haben. Sind die Teile wieder wie in der Datei (z. B. nach Rückgängig), gilt die Summe der Datei,
 * außer sie steht selbst im Verlauf („Neu berechnen“). Ohne Vorgänger (gerade geöffnet) bleibt alles, wie es ist.
 */
function mitSummen(vorher: OffenesFormular | null, o: OffenesFormular): Record<string, Wert> {
  const summen = summenVon(kennung(o.formular));
  if (!summen.length || !vorher || vorher.formular !== o.formular) return o.aenderungen;
  const felder = new Map(o.felder.flat().map((f) => [f.schluessel, f]));
  const text = (x: OffenesFormular) => (s: string) => {
    const f = felder.get(s);
    if (!f || f.art !== 'text') return undefined;
    const w = wertVon(x, f);
    return typeof w === 'string' ? w : '';
  };
  const datei = (s: string) => {
    const f = felder.get(s);
    return f && typeof f.original === 'string' ? f.original : undefined;
  };
  // ausdrücklich neu berechnete Summen (im Verlauf; fällt ein sehr alter Schritt aus dem Verlauf, gilt er nicht mehr)
  const gesetzt = new Set(o.verlauf.schritte.slice(0, o.verlauf.position).flatMap((x) => x.aenderungen.map((a) => a.feld)));
  const neu = summenNachAenderung(summen, text(vorher), text(o), datei, gesetzt);
  return neu.size ? mitWerten(o, neu) : o.aenderungen;
}

/** Werte eintragen: gleich dem Wert in der Datei → keine Änderung mehr */
function mitWerten(o: OffenesFormular, werte: Map<string, unknown>): Record<string, Wert> {
  const aenderungen = { ...o.aenderungen };
  const felder = new Map(o.felder.flat().map((f) => [f.schluessel, f]));
  for (const [k, w] of werte) {
    const f = felder.get(k);
    if (!f || typeof w !== typeof f.original) continue;
    if (w === f.original) delete aenderungen[k];
    else aenderungen[k] = w as Wert;
  }
  return aenderungen;
}

/** Neue Dateifassung: frisch eingelesen, Änderungen eingetragen und gegengeprüft */
export function mitAenderungen(bytes: Uint8Array, aenderungen: Record<string, Wert>): Uint8Array {
  const f = parseFormular(bytes);
  const eintraege = Object.entries(aenderungen).map(([k, w]) => {
    const i = k.indexOf(':');
    return { seite: Number(k.slice(0, i)), name: k.slice(i + 1), w };
  });
  for (const { seite, name, w } of eintraege) {
    if (typeof w === 'boolean') setzeAngekreuzt(f, seite, name, w);
    else setzeMemoText(f, seite, name, w);
  }
  const neu = formularBytes(f);
  const probe = parseFormular(neu);
  for (const { seite, name, w } of eintraege) {
    const o = finde(probe.seiten[seite].form, name)!;
    const gelesen = typeof w === 'boolean' ? istAngekreuzt(o) : memoText(o);
    const erwartet = typeof w === 'boolean' ? w : memoText(finde(f.seiten[seite].form, name)!);
    if (gelesen !== erwartet) throw new Error(`Gegenprobe fehlgeschlagen bei ${name} (Seite ${seite + 1})`);
  }
  return neu;
}

/** Eine Sperrdatei des Projekts mit Bewertung (Übersicht „Sperren“) */
export interface SperrEintrag {
  /** Pfad der Sperrdatei relativ zum Projektordner */
  pfad: string;
  /** Name des Formulars (ohne Endung) */
  name: string;
  /** es gibt kein Formular dazu (Sperrdatei ohne Formular) */
  waise: boolean;
  sperre: Sperre;
  daten: Uint8Array;
  /** von dieser App in diesem Lauf (das offene Formular) */
  eigen: boolean;
  bewertung: SperrBewertung;
}

/** Fremde Sperre bewerten: offen gehalten? Prozess auf diesem Rechner? Alter? */
async function sperreBewerten(ds: Dateisystem, sperre: Sperre, probe: SperrProbe): Promise<SperrBewertung> {
  const r = await ds.rechner();
  const pid = /^\d+$/.test(sperre.inGebrauch.trim()) ? Number(sperre.inGebrauch) : null;
  const hier = sperre.computer.trim().toLowerCase() === r.computer.trim().toLowerCase();
  const prozess = hier && pid !== null && !probe.offen ? await ds.prozess(pid).catch(() => undefined) : undefined;
  return bewerten(sperre, probe, r.computer, prozess);
}

/**
 * Formular sperren. Liegt schon eine Sperre da: Ist es eine eigene aus einem früheren Lauf (gleicher Inhalt wie
 * vermerkt) und hält sie kein Programm offen, ist sie verwaist und wird ersetzt. Sonst ist das Formular anderswo
 * geöffnet (oder die Sperre verwaist) – bewertet, aber nicht angefasst.
 */
async function sperren(ds: Dateisystem, root: string, pfad: string): Promise<{ zustand: SperrZustand; aufgeraeumt: boolean }> {
  const sp = sperrPfad(pfad);
  let aufgeraeumt = false;
  const probe = await ds.sperrePruefen(root, sp);
  if (probe && !probe.offen && istEigeneSperre(root, sp, probe.inhalt)) {
    aufgeraeumt = await ds.sperreLoesen(root, sp, probe.inhalt);
    sperreVergessen(root, sp);
    if (aufgeraeumt) log.info(`Verwaiste eigene Sperre entfernt: ${sp}`);
  } else if (probe) {
    const sperre = sperreLesen(probe.inhalt);
    return { zustand: { art: 'fremd', sperre, daten: probe.inhalt, bewertung: await sperreBewerten(ds, sperre, probe) }, aufgeraeumt };
  }
  const r = await ds.rechner();
  const daten = sperreSchreiben({ benutzer: r.benutzer, computer: r.computer, angemeldet: zeitstempel(new Date()), inGebrauch: String(r.prozess) });
  if (await ds.sperreSetzen(root, sp, daten)) {
    sperreVermerken(root, sp, daten);
    return { zustand: { art: 'eigen', daten }, aufgeraeumt };
  }
  // in diesem Augenblick hat jemand anderes gesperrt
  const jetzt = await ds.sperrePruefen(root, sp);
  const sperre = jetzt ? sperreLesen(jetzt.inhalt) : { benutzer: '', computer: '', angemeldet: '', inGebrauch: '' };
  const bewertung = jetzt ? await sperreBewerten(ds, sperre, jetzt) : { art: 'unklar' as const, grund: 'Die Sperre ließ sich nicht lesen.', aufhebbar: false, seit: null };
  return { zustand: { art: 'fremd', sperre, daten: jetzt?.inhalt ?? new Uint8Array(), bewertung }, aufgeraeumt };
}

/* ---------- Projektkarte ---------- */

/** Aktueller Wert eines Eintrags (mit ungespeicherter Änderung); null, wenn es ihn nicht gibt */
export function karteWert(k: OffeneKarte, gruppe: number, id: number): PkWert {
  const s = pkSchluessel(gruppe, id);
  if (s in k.aenderungen) return k.aenderungen[s];
  const e = pkEintrag(k.karte, gruppe, id);
  return e ? pkWertVon(e) : null;
}

/** Angezeigter Text eines Eintrags (mit ungespeicherter Änderung) */
export function karteText(k: OffeneKarte, gruppe: number, id: number): string {
  const e = pkEintrag(k.karte, gruppe, id);
  return e ? pkAnzeige(e, karteWert(k, gruppe, id)) : '';
}

/** Projektkarte mit den eingetragenen Änderungen – Grundlage fürs Ausfüllen */
export function karteMitAenderungen(k: OffeneKarte): Projektkarte {
  return {
    gruppen: k.karte.gruppen,
    eintraege: k.karte.eintraege.map((e) => {
      const s = pkSchluessel(e.gruppe, e.id);
      if (!(s in k.aenderungen)) return e;
      const w = k.aenderungen[s];
      return istWahl(e) ? { ...e, zahl: pkZahlAus(e, typeof w === 'number' ? w : null) } : { ...e, text: typeof w === 'string' ? w : '' };
    }),
  };
}

export const karteGeaendert = (k: OffeneKarte | null) => !!k && Object.keys(k.aenderungen).length > 0;

/** Änderungen eintragen: gleich dem gespeicherten Wert → keine Änderung mehr; Unpassendes wird übergangen */
function karteMitWerten(k: OffeneKarte, werte: Map<string, unknown>): Record<string, PkWert> {
  const aenderungen = { ...k.aenderungen };
  for (const [s, w] of werte) {
    const [g, i] = s.split(':').map(Number);
    const e = pkEintrag(k.karte, g, i);
    if (!e || !pkWertPasst(e, w)) continue;
    if (w === pkWertVon(e)) delete aenderungen[s];
    else aenderungen[s] = w;
  }
  return aenderungen;
}

/** Änderungen für die Hülle: Texte mit CR LF wie bei FORMA, Auswahl als Ganzzahl der Datei (pkZahlAus) */
function kartenAenderungen(k: OffeneKarte): PkAenderung[] {
  return Object.entries(k.aenderungen).flatMap(([s, w]): PkAenderung[] => {
    const [gruppe, id] = s.split(':').map(Number);
    const e = pkEintrag(k.karte, gruppe, id);
    if (!e) return [];
    if (istWahl(e)) {
      // „keine Wahl“: was vorher stand (leer oder −1) bleibt so, wenn es schon nichts war
      const neu = typeof w === 'number' ? pkZahlAus(e, w) : e.zahl === null ? null : -1;
      return neu === e.zahl ? [] : [{ gruppe, id, typ: e.typ, spalte: 'ganzzahl', alt: e.zahl, neu }];
    }
    return [{ gruppe, id, typ: e.typ, spalte: 'texte', alt: e.text, ...(e.textRoh ? { altRoh: e.textRoh } : {}), neu: (typeof w === 'string' ? w : '').replace(/\n/g, '\r\n') }];
  });
}

const fehlertext = (e: unknown) => (e instanceof Error ? e.message : String(e));

class KeinFormular extends Error {
  constructor(readonly ursache: unknown) {
    super(fehlertext(ursache));
  }
}

/** Meldung, wenn eine Datei kein lesbares FORMA-Formular ist (die technische Einzelheit steht im Protokoll) */
export const KEIN_FORMULAR = 'Das ist keine Formulardatei (.frmsjf). Bitte ein Formular aus einem Formularprojekt wählen.';

/* ---------- Bearbeitete PDF ---------- */

/**
 * Entwurf einer PDF in `dateiEntwuerfe`: Die Eingaben selbst hält pdf.js in der Ansicht (sie lassen sich nicht in den
 * Store heben); der Eintrag zeigt nur an, dass es ungespeicherte gibt – für das ● der Titelleiste, die Rückfrage beim
 * Beenden und beim Verlassen der PDF.
 */
export const PDF_ENTWURF = Object.freeze({ pdf: true });

/** Speichern der gerade gezeigten PDF (trägt die Ansicht ein, solange sie da ist); liefert, ob gespeichert wurde */
export const pdfAnbindung: { speichern?: () => Promise<boolean> } = {};

/** laufendes Speichern je Dokument (Schlüssel wie `dateiEntwuerfe`) und Zahl der begonnenen – wer liest, vergleicht sie */
const dateiLaeufe = new Map<string, Promise<boolean>>();
let dateiSpeicherNr = 0;

/** wartet, bis ein laufendes Speichern dieses Dokuments fertig ist (vor Umbenennen und Löschen) */
export const dateiSpeichernAbwarten = async (d: Pick<OffeneDatei, 'root' | 'pfad'>): Promise<void> => void (await dateiLaeufe.get(dateiSchluessel(d)));

/** Schlüssel eines Dokuments in `dateiEntwuerfe` */
export const dateiSchluessel = (d: Pick<OffeneDatei, 'root' | 'pfad'>) => `${d.root}|${d.pfad}`;

/** Ist die gezeigte Datei eine PDF mit ungespeicherten Bearbeitungen? */
export const pdfGeaendert = (s: Pick<FormulareState, 'datei' | 'dateiEntwuerfe'>) => s.datei?.art === 'pdf' && !!s.dateiEntwuerfe[dateiSchluessel(s.datei)];

/** Ungespeicherte Bearbeitungen in irgendeinem Dokument (PDF, Excel, Word) – sie gelten nur für diese Sitzung */
export const dokumenteGeaendert = (s: Pick<FormulareState, 'dateiEntwuerfe'>) => dokumenteMitBearbeitung(s) > 0;

/** Zahl der Dokumente mit ungespeicherten Bearbeitungen (für den Satz „… ungespeicherte Änderungen.“) */
export const dokumenteMitBearbeitung = (s: Pick<FormulareState, 'dateiEntwuerfe'>) => Object.keys(s.dateiEntwuerfe).length;

/** Ist das gerade in der Dateiansicht gezeigte Dokument eines mit ungespeicherten Bearbeitungen? („das Dokument“ statt „ein Dokument“) */
export const gezeigtesDokumentBearbeitet = (s: Pick<FormulareState, 'haupt' | 'datei' | 'dateiEntwuerfe'>) => s.haupt === 'datei' && !!s.datei && dateiSchluessel(s.datei) in s.dateiEntwuerfe;

/**
 * Satz „… hat ungespeicherte Änderungen.“ (design.md „Ungespeicherte Änderungen“) – an der Titelleiste und in den
 * eigenen Rückfragen gleich; nichts ungespeichert: undefined. `dokumente`: Zahl der Dokumente mit ungespeicherten
 * Bearbeitungen; `dokumentSichtbar`: genau dieses eine ist gerade zu sehen („das Dokument“ statt „ein Dokument“)
 */
export function ungespeichertText(o: { formular?: boolean; projektdaten?: boolean; dokumente?: number; dokumentSichtbar?: boolean }): string | undefined {
  const n = o.dokumente ?? 0;
  const dokumente = n > 1 ? 'die Dokumente' : n === 1 ? (o.dokumentSichtbar ? 'das Dokument' : 'ein Dokument') : null;
  const teile = [o.formular && 'das Formular', o.projektdaten && 'die Projektdaten', dokumente].filter((t): t is string => !!t);
  if (!teile.length) return undefined;
  const gegenstand = teile.length > 1 ? `${teile.slice(0, -1).join(', ')} und ${teile.at(-1)}` : teile[0];
  const mehrzahl = teile.length > 1 || o.projektdaten || n > 1;
  return `${gegenstand[0].toUpperCase()}${gegenstand.slice(1)} ${mehrzahl ? 'haben' : 'hat'} ungespeicherte Änderungen.`;
}

/** Eingaben einer PDF hält nur die Ansicht – die Folge steht als ein Satz vor der Aussage */
export const PDF_VERLASSEN_SATZ = `Ohne Speichern gehen die Eingaben in der PDF verloren. ${ungespeichertText({ dokumente: 1, dokumentSichtbar: true })}`;

/**
 * Vor dem Verlassen einer bearbeiteten PDF (andere Ansicht, anderes Dokument, Formular, Projekt): „Speichern / Nicht
 * speichern / Abbrechen“. Liefert, ob es weitergehen darf; ohne ungespeicherte PDF sofort true.
 */
export async function dateiVerlassen(): Promise<boolean> {
  const s = useFormulare.getState();
  if (!s.datei || !pdfGeaendert(s)) return true;
  const d = s.datei;
  const weiter = await aenderungenSpeichern(d.name, () => pdfAnbindung.speichern?.() ?? false, PDF_VERLASSEN_SATZ);
  // „Nicht speichern“: die Eingaben verfallen mit der Ansicht – der Hinweis darauf auch
  if (weiter) useFormulare.getState().setDateiEntwurf(null, d);
  return weiter;
}

/** Hinweis auf abweichende Einstellungen dieses Rechners einmal je Sitzung */
let abweichungGemeldet = false;
/** schon einmal nach Projekten gesucht – dann sucht jede Änderung der Ordner neu */
let gesucht = false;

export const useFormulare = create<FormulareState>()((set, get) => {
  const fehler = (text: string, e?: unknown) => {
    const t = e === undefined ? text : `${text}: ${fehlertext(e)}`;
    log.error(t);
    set({ meldung: { art: 'fehler', text: t } });
  };
  /** Datei ließ sich nicht als Formular lesen: Alltagssprache in der Meldung, Technik ins Protokoll */
  const nichtLesbar = (name: string, e: unknown) => {
    log.error(`${name} lässt sich nicht öffnen: ${fehlertext(e)}`);
    set({ meldung: { art: 'fehler', text: `„${name}“ ließ sich nicht öffnen. ${e instanceof KeinFormular ? KEIN_FORMULAR : fehlertext(e)} Das geöffnete Formular bleibt unverändert.` } });
  };
  /** liest das Formular zur Probe; ein Lesefehler heißt: keine FORMA-Formulardatei */
  const pruefen = (bytes: Uint8Array) => {
    try {
      aufbereiten(bytes);
    } catch (e) {
      throw new KeinFormular(e);
    }
  };

  /**
   * Web-Version: Bis 0.67 hingen Entwurf und Verlauf nur am Dateinamen – sie können zu einer gleichnamigen Datei eines
   * anderen Projekts gehören. Deshalb nur nach Rückfrage übernehmen; ohne Antwort bleiben sie liegen.
   */
  const alteEingabenUebernehmen = async (o: OffenesFormular, k: string) => {
    const alt = `datei|${o.pfad}`;
    if (alt === k) return;
    const { werte, kopieren, vergessen } = useDateiMerkmale.getState();
    const eingaben = entwuerfe()[k] ? undefined : entwuerfe()[alt];
    const merkmale = werte[k] ? undefined : werte[alt];
    if (!eingaben && !merkmale) return;
    const was = [
      eingaben && anzahl(Object.keys(eingaben).length, 'nicht gespeicherte Eingabe', 'nicht gespeicherte Eingaben'),
      merkmale && anzahl(Object.keys(merkmale).length, 'festgelegtes Antragsmerkmal', 'festgelegte Antragsmerkmale'),
    ].filter(Boolean);
    const antwort = await fragen({
      titel: eingaben ? 'Frühere Eingaben übernehmen?' : 'Frühere Antragsmerkmale übernehmen?',
      text: `Zu einer Datei „${o.name}“ gibt es ${was.join(' und ')}. Sie können auch zu einer gleichnamigen Datei eines anderen Projekts gehören.`,
      knoepfe: [
        { id: 'verwerfen', label: 'Verwerfen', art: 'danger' },
        { id: 'uebernehmen', label: 'Übernehmen', art: 'primary' },
      ],
    });
    if (antwort !== 'uebernehmen' && antwort !== 'verwerfen') return;
    if (antwort === 'uebernehmen') {
      if (merkmale) kopieren(alt, k);
      if (eingaben && !sichernUnter(ENTWUERFE, k, eingaben, verlaufLaden(alt))) return;
    }
    if (merkmale) vergessen(alt);
    if (eingaben) lokalVergessen(alt);
  };

  const oeffnen = async (projekt: Projekt | null, pfad: string, name: string, bytes: Uint8Array, sperre: SperrZustand) => {
    const { formular, felder, nurLesen } = aufbereiten(bytes);
    const offen: OffenesFormular = { projekt, pfad, ...(projekt ? {} : { abdruck: abdruckVon(bytes) }), name, bytes, formular, felder, aenderungen: {}, verlauf: leererVerlauf(), gesichert: null, sperre, nurLesen };
    const k = dokSchluessel(offen);
    if (!projekt) await alteEingabenUebernehmen(offen, k);
    const entwurf = entwuerfe()[k];
    if (entwurf) offen.aenderungen = bereinige(entwurf, felder);
    // der Verlauf muss zum Inhalt der Datei passen (B-08) – sonst gehören die Schritte zu einer anderen Fassung
    const geladen = verlaufLaden(k);
    const nach = new Map(felder.flat().map((f) => [f.schluessel, f]));
    offen.verlauf = abgleichen(geladen, (s) => (nach.has(s) ? wertVon(offen, nach.get(s)!) : undefined));
    if (offen.verlauf !== geladen) offen.gesichert = sichern(offen);
    const wiederhergestellt = Object.keys(offen.aenderungen).length;
    set({
      offen,
      haupt: 'formular',
      konflikt: false,
      meldung: wiederhergestellt ? { art: 'ok', text: `${anzahl(wiederhergestellt, 'nicht gespeicherte Eingabe', 'nicht gespeicherte Eingaben')} vom letzten Mal wiederhergestellt.` } : null,
    });
  };

  /** Ist das nur angesehene Formular noch offen? Nach dem Warten auf die Sperrdatei kann ein anderes Formular oder Projekt gewählt sein. */
  const nochAnzusehen = (o: OffenesFormular) => {
    const jetzt = get().offen;
    return !!jetzt && get().projekt === o.projekt && jetzt.projekt === o.projekt && jetzt.pfad === o.pfad && jetzt.sperre.art === 'fremd';
  };

  /** Neuer Stand des offenen Formulars: übernehmen und lokal sichern */
  const aktualisieren = (o: OffenesFormular) => {
    const neu = { ...o, aenderungen: mitSummen(get().offen, o) };
    neu.gesichert = sichern(neu);
    if (neu.gesichert === null) sicherungFehlgeschlagen();
    set({ offen: neu });
    return neu;
  };

  /** Laufendes Speichern des Formulars bzw. der Projektkarte – ein weiteres wartet darauf, Schließen ebenso */
  let laufendFormular: Promise<void> | null = null;
  let laufendKarte: Promise<void> | null = null;

  /** Lokale Sicherung gescheitert (Speicher voll o. Ä.): einmal je Sitzung melden, statt still weiterzumachen */
  let sicherungGemeldet = false;
  const sicherungFehlgeschlagen = () => {
    if (sicherungGemeldet) return;
    sicherungGemeldet = true;
    fehler('Die Eingaben lassen sich gerade nicht lokal sichern (Speicher voll?). Bitte bald speichern – bei einem Absturz gingen sie sonst verloren.');
  };

  /**
   * Nach dem Schreiben einer Formulardatei: Die Datei trägt jetzt `gespeichert`. Was während des Schreibens eingegeben
   * wurde, bleibt als Änderung gegenüber der neuen Fassung stehen (auch ein Zurücksetzen auf den alten Dateiwert); der
   * Verlauf von jetzt bleibt. Ist inzwischen ein anderes Formular offen, wird nur dessen gemerkter Entwurf bereinigt –
   * das gespeicherte darf nicht wieder als offen (mit längst gelöster Sperre) erscheinen.
   */
  const nachDemSchreiben = (o: OffenesFormular, gespeichert: Record<string, Wert>, datei: Pick<OffenesFormular, 'bytes' | 'formular' | 'felder' | 'nurLesen'>) => {
    const k = dokSchluessel(o);
    const jetzt = get().offen;
    if (!jetzt || dokSchluessel(jetzt) !== k) {
      const entwurf = entwuerfe()[k];
      if (entwurf) sichernUnter(ENTWUERFE, k, bereinige(entwurf, datei.felder), verlaufLaden(k));
      return;
    }
    const bisher = new Map(jetzt.felder.flat().map((f) => [f.schluessel, f]));
    const stand: Record<string, Wert> = {};
    for (const s of new Set([...Object.keys(gespeichert), ...Object.keys(jetzt.aenderungen)])) {
      const f = bisher.get(s);
      if (f) stand[s] = wertVon(jetzt, f);
    }
    // im Browser hängt der Schlüssel am Inhalt: Entwurf und Verlauf ziehen zur neuen Fassung um
    const abdruck = jetzt.projekt ? undefined : abdruckVon(datei.bytes);
    if (abdruck) useDateiMerkmale.getState().kopieren(k, dokSchluessel({ ...jetzt, abdruck }));
    aktualisieren({ ...jetzt, ...datei, ...(abdruck ? { abdruck } : {}), aenderungen: bereinige(stand, datei.felder) });
    // die geöffnete Datei bleibt, wie sie war – mit ihrem Verlauf (B-08), aber ohne die jetzt gespeicherten Eingaben
    if (abdruck && abdruck !== jetzt.abdruck) sichernUnter(ENTWUERFE, k, {}, jetzt.verlauf);
  };

  /**
   * Angaben in die Projektdatei (.oap) schreiben: frisch einlesen, nur die übergebenen Angaben in `meta` ändern
   * (gemeinsamer Zugriff aus packages/core: atomar, mit Sicherungskopie, nur wenn seitdem niemand die Datei
   * geändert hat). Fehlt die Datei, öffnet sich der Stammdaten-Dialog, der sie anlegt. Liefert eine Meldung oder null.
   * Ist inzwischen ein anderes Projekt gewählt, gehen die Angaben in `gelesen` – die Projektdatei des Projekts, die beim
   * Beginn des Speicherns galt –, nie in die des neuen.
   */
  const inProjektdatei = async (projekt: Projekt, werte: Map<Angabe, string>, gelesen: FormulareState['oap'] = null): Promise<string | null> => {
    const { ds } = get();
    const hier = get().projekt === projekt;
    if (!ds || !werte.size || (hier && !ablageVon(get(), projekt))) return null;
    const o = hier ? get().oap : gelesen;
    if (o === 'fehlt') {
      if (!hier) return null;
      if (get().oapFehler) throw new Error('Die Projektdatei ist gerade nicht lesbar');
      void get().stammdatenErfassen('Die Projektdaten sind gespeichert. Für die Projektstammdaten fehlt im Projektordner noch die Projektdatei (.oap) – mit diesen Angaben wird sie angelegt.');
      return null;
    }
    if (!o) return null;
    // eine Fläche ohne lesbare Zahl („ca. 650 m²“) löscht den Wert der Projektdatei nicht – er bleibt, und das wird gesagt
    const flaeche = werte.get('grundstuecksflaeche');
    const ohneZahl = flaeche !== undefined && flaecheUnlesbar(flaeche) ? `die Grundstücksfläche „${flaeche.trim()}“ ist keine Zahl und bleibt dort unverändert` : null;
    if (ohneZahl) werte = new Map([...werte].filter(([a]) => a !== 'grundstuecksflaeche'));
    if (!werte.size) return ohneZahl;
    let geaendertAnzahl = 0;
    // Koordinaten zur geänderten Adresse des Vorhabens vorab abfragen (das Schreiben selbst liest frisch und ist synchron)
    const lage = (await mitKoordinaten(metaMit(o.inhalt.meta, werte))).meta.koordinaten;
    const geschrieben = await get().oapAendern((roh) => {
      const bisher = parseProjectData(roh).meta;
      // nur, was sich unterscheidet – steht schon alles so darin, bleibt die Datei unberührt
      const vorher = angabenAus(bisher);
      const geaendert = new Map([...werte].filter(([a, w]) => (vorher.get(a) ?? '').trim() !== w.trim()));
      geaendertAnzahl = geaendert.size;
      if (!geaendert.size) return roh;
      const meta = metaMit(bisher, geaendert);
      if (lage && lage.adresse === adresseSchluessel(meta.adresse)) meta.koordinaten = lage;
      else if (koordinatenVeraltet(meta)) delete meta.koordinaten;
      return { ...roh, meta };
    }, o);
    if (!geschrieben) return ohneZahl;
    log.info(`Projektdatei ${o.pfad}: ${anzahl(geaendertAnzahl, 'Angabe', 'Angaben')}`);
    return `Projektdatei mitgeführt (${anzahl(geaendertAnzahl, 'Angabe', 'Angaben')})${ohneZahl ? ` – ${ohneZahl}` : ''}`;
  };

  /** Vorbelegung der Stammdaten aus der Projektkarte (alle Angaben mit Gegenstück) */
  const metaAusKarte = (projekt: Projekt, k: OffeneKarte | null): ProjectMeta => {
    const werte = new Map<Angabe, string>();
    if (k)
      for (const { angabe } of OAP_ANGABEN) {
        const ziel = IN_PROJEKTKARTE[angabe];
        if (ziel && pkEintrag(k.karte, ziel.gruppe, ziel.id)) {
          const t = karteText(k, ziel.gruppe, ziel.id).trim();
          if (t) werte.set(angabe, t);
        }
      }
    const meta = metaMit({ ...leereMeta(), projektcode: projekt.ordner }, werte);
    return projekt.titel ? { ...meta, kurzname: projekt.titel } : meta;
  };
  /** nach dem Anlegen der Projektdatei weitermachen (z. B. den Antragsumfang speichern) */
  let nachAnlegen: (() => Promise<void>) | null = null;
  let beiAbbruch: ((art: DialogArt) => void) | null = null;
  /** Laufende Nummer des letzten `oapLaden` und sein Ende – ein älteres Ergebnis gilt nicht mehr */
  let oapLadeNr = 0;
  let oapLadung: Promise<void> = Promise.resolve();

  /** Projektordner zugeordnet: Projektdatei suchen; fehlt sie, die Stammdaten erfassen (die wartende Aktion bleibt) */
  const nachZuordnen = async (projekt: Projekt) => {
    await get().oapLaden();
    if (get().projekt !== projekt) return;
    const weiter = nachAnlegen;
    // der Abbruch-Rückruf gilt weiter (Projektordner zugeordnet, dann den Stammdaten-Dialog abgebrochen)
    if (get().oap === 'fehlt' && !get().oapFehler) await get().stammdatenErfassen('Im Projektordner gibt es noch keine Projektdatei (.oap). Mit diesen Stammdaten wird sie angelegt.', weiter ?? undefined, beiAbbruch ?? undefined);
    else {
      nachAnlegen = null;
      if (weiter) await weiter();
    }
  };

  /** Neuer Stand der Projektkarte: übernehmen und lokal sichern (Entwurf und Verlauf) */
  const karteAktualisieren = (k: OffeneKarte) => {
    const neu = { ...k, gesichert: sichernUnter(PK_ENTWUERFE, karteSchluessel(k.projekt), k.aenderungen, k.verlauf) };
    if (neu.gesichert === null) sicherungFehlgeschlagen();
    set({ karte: neu });
  };

  /** Was beim Speichern in die Datei kommt: geleerte Felder bekommen den Auto-Wert (erzwungen leer ist ein Leerzeichen) */
  const schreibFassung = (o: OffenesFormular) => {
    const zustand = o.projekt ? autofillAnbindung.zustand(formularDatei(o.pfad)) : undefined;
    const auto = autoWerteVon(o, get().karte);
    const bezug = (k: string) => ({ aktuell: auto?.get(k)?.wert, zuletzt: zustand?.felder[k]?.auto });
    const zugeordnet = autofillFelder(o.formular, o.felder);
    const aenderungen = { ...o.aenderungen };
    for (const [k, w] of Object.entries(aenderungen)) {
      const b = bezug(k);
      if (w === '' && zugeordnet.has(k) && (b.aktuell || b.zuletzt)) aenderungen[k] = (b.aktuell || b.zuletzt)!;
    }
    const geaendert = Object.keys(aenderungen).filter((k) => zugeordnet.has(k));
    /** Autofill-Zustand nach dem Schreiben (unverändert, wenn kein zugeordnetes Feld geändert ist) */
    const danach = geaendert.length ? zustandBeimSpeichern(zustand, geaendert, (k) => (typeof aenderungen[k] === 'string' ? (aenderungen[k] as string) : undefined), bezug) : zustand;
    return { aenderungen, zustand, danach };
  };

  /**
   * „Speichern unter …“: das offene Formular mit den Eingaben als eigene Datei. Eine vorhandene Datei wird nie überschrieben,
   * die bisherige bleibt, wie sie ist. Liefert den Pfad der neuen Datei, sonst null.
   */
  const formularKopieSchreiben = async (o: OffenesFormular, aenderungen: Record<string, Wert>): Promise<string | null> => {
    try {
      const ziel = await saveMergedFile({
        defaultName: `${o.name}.frmsjf`,
        defaultDir: ordnerVon(verbinde(o.projekt!.root, o.pfad)),
        filterName: 'Formular',
        extension: 'frmsjf',
        mime: 'application/octet-stream',
        vorhandenLesen: false,
        stand: null,
        build: () => mitAenderungen(o.bytes, aenderungen),
      });
      // auch bei einem anderen Projekt: verglichen wird der vollständige Pfad
      if (ziel) alteEingabenEntfernen(ordnerVon(ziel) ?? '', dateiname(ziel));
      return ziel;
    } catch (e) {
      if (e instanceof DateiVonAussenGeaendert) fehler('Nicht gespeichert: Eine Datei mit diesem Namen gibt es dort schon – bitte einen anderen Namen wählen');
      else fehler(`${o.name} nicht unter anderem Namen gespeichert`, e);
      return null;
    }
  };

  /** Formular in die Datei schreiben (nur über `speichern`, das parallele Läufe nacheinander abarbeitet); `still`: nichts mehr zu tun ist keine Meldung wert */
  const formularSpeichern = async (still: boolean): Promise<void> => {
    const { ds, konflikt } = get();
    let o = get().offen;
    if (!o) return;
    // im Browser lädt „Speichern“ auch ohne Änderung die Datei herunter
    if (!istGeaendert(o) && (o.projekt || still)) {
      if (!still) set({ meldung: gespeichertMeldung('Gespeichert – keine Änderungen') });
      return;
    }
    if (bearbeitungGesperrt(o)) return fehler(bearbeitungGesperrt(o)!);
    if (o.sperre.art === 'fremd') return fehler(`${o.name} ist bei ${o.sperre.sperre.benutzer || 'jemand anderem'} geöffnet – Speichern nicht möglich`);
    if (konflikt) return fehler('Die Datei wurde inzwischen geändert – bitte erst neu laden');
    try {
      const alt = o.aenderungen;
      const { aenderungen, zustand, danach } = schreibFassung(o);
      if (Object.keys(aenderungen).some((k) => aenderungen[k] !== alt[k])) o = aktualisieren({ ...o, aenderungen });
      // Stand, der jetzt geschrieben wird – Eingaben während des Schreibens kommen danach wieder obenauf
      const gespeichert = o.aenderungen;
      const neu = mitAenderungen(o.bytes, gespeichert);
      if (o.projekt && ds) {
        const aktuell = await ds.lies(o.projekt.root, o.pfad);
        if (!aktuell || !gleich(aktuell, o.bytes)) {
          set({ konflikt: true, meldung: { art: 'fehler', text: 'Die Datei wurde seit dem Öffnen außerhalb geändert (z. B. in einem anderen Programm). Bitte neu laden – die Eingaben bleiben erhalten.' } });
          return;
        }
        await standSpeichern(o.projekt.root, o.pfad, ds.ersetze(o.projekt.root, o.pfad, neu));
      } else {
        const ok = await saveBinaryFile({ defaultName: `${o.name}.frmsjf`, data: neu, filterName: 'Formular', extension: 'frmsjf', mime: 'application/octet-stream' });
        if (!ok) return;
      }
      const { formular, felder, nurLesen } = aufbereiten(neu);
      nachDemSchreiben(o, gespeichert, { bytes: neu, formular, felder, nurLesen });
      // im Browser entsteht eine neue Datei (Download) – die geöffnete bleibt, wie sie war
      set({ meldung: o.projekt && ds ? gespeichertMeldung() : { art: 'ok', text: `${o.name} heruntergeladen als „${o.name}.frmsjf“ – bitte die neue Datei weiterverwenden.` } });
      if (danach && JSON.stringify(danach) !== JSON.stringify(zustand ?? { felder: {} })) autofillAnbindung.speichern(formularDatei(o.pfad), danach);
      log.info(`Gespeichert: ${o.pfad} (${anzahl(Object.keys(gespeichert).length, 'Feld', 'Felder')})`);
    } catch (e) {
      fehler(`${o.name} nicht gespeichert`, e);
    }
  };

  /** Projektkarte schreiben (nur über `karteSpeichern`, das parallele Läufe nacheinander abarbeitet) */
  const karteSchreiben = async (): Promise<void> => {
    const { ds, karte: k, oap } = get();
    if (!ds || !k || !karteGeaendert(k)) return;
    const nochHier = () => get().projekt === k.projekt;
    const pfad = `${k.projekt.ordner}/sj_prokarte.sdb`;
    try {
      // Ergänzungen der App (zusatz.ts) nie in die Projektkarte von FORMA – sie merkt sich die App selbst
      const alle = kartenAenderungen(k);
      const aenderungen = alle.filter((a) => !istZusatz(a.gruppe, a.id));
      const zusatz = Object.fromEntries(alle.filter((a) => istZusatz(a.gruppe, a.id)).map((a) => [pkSchluessel(a.gruppe, a.id), String(a.neu ?? '')]));
      if (Object.keys(zusatz).length) zusatzMerken(k.projekt, zusatz);
      if (aenderungen.length) await standSpeichern(k.projekt.root, pfad, ds.projektkarteSchreiben(k.projekt.root, pfad, aenderungen));
      const gelesen = await ds.projektkarteLesen(k.projekt.root, pfad);
      if (!gelesen) throw new Error('Projektdaten nach dem Speichern nicht lesbar');
      // die eben geänderten Ergänzungen gelten vor der Projektdatei (sie wird erst unten mitgeführt)
      const frisch = mitZusatz(gelesen, { ...zusatzWerte(k.projekt, nochHier() ? get().oap : oap), ...zusatz });
      // Eingaben während des Schreibens bleiben als Änderung gegenüber der neuen Fassung stehen (wie beim Formular);
      // ist inzwischen ein anderes Projekt gewählt, gehört die angezeigte Karte nicht mehr zu diesem Speichern
      const jetzt = get().karte;
      if (jetzt && karteSchluessel(jetzt.projekt) === karteSchluessel(k.projekt)) {
        const stand = new Map<string, unknown>();
        for (const s of new Set([...Object.keys(k.aenderungen), ...Object.keys(jetzt.aenderungen)])) {
          const [g, i] = s.split(':').map(Number);
          stand.set(s, karteWert(jetzt, g, i));
        }
        const neu: OffeneKarte = { ...jetzt, karte: frisch, aenderungen: {} };
        karteAktualisieren({ ...neu, aenderungen: karteMitWerten(neu, stand) });
      } else {
        const gemerkt = lesen<Record<string, Record<string, unknown>>>(PK_ENTWUERFE, {})[karteSchluessel(k.projekt)];
        if (gemerkt) {
          const neu: OffeneKarte = { ...k, karte: frisch, aenderungen: {} };
          sichernUnter(PK_ENTWUERFE, karteSchluessel(k.projekt), karteMitWerten(neu, new Map(Object.entries(gemerkt))), verlaufLaden(karteSchluessel(k.projekt)));
        }
      }
      set({ meldung: gespeichertMeldung(nochHier() ? undefined : `Projektdaten von ${k.projekt.ordner} gespeichert`) });
      if (alle.length && nochHier()) autofillAnbindung.karteGespeichert?.(k.karte, frisch, k.projekt);
      // die Projektdatei (.oap) im Projektordner gleich mitführen: geänderte Angaben mit Gegenstück
      const geaendert = new Set(alle.map((a) => pkSchluessel(a.gruppe, a.id)));
      const werte = new Map<Angabe, string>();
      for (const { angabe } of OAP_ANGABEN) {
        const z = IN_PROJEKTKARTE[angabe];
        if (z && geaendert.has(pkSchluessel(z.gruppe, z.id))) werte.set(angabe, pkWert(frisch, z.gruppe, z.id));
      }
      try {
        const text = await inProjektdatei(k.projekt, werte, oap);
        if (text) set({ meldung: { art: 'ok', text: `${nochHier() ? 'Gespeichert' : `Projektdaten von ${k.projekt.ordner} gespeichert`} – ${text}` } });
      } catch (e) {
        fehler('Projektdaten gespeichert, aber nicht in die Projektdatei übernommen', e);
      }
      log.info(`Projektkarte gespeichert: ${pfad} (${anzahl(aenderungen.length, 'Eintrag', 'Einträge')}${Object.keys(zusatz).length ? `, ${anzahl(Object.keys(zusatz).length, 'Ergänzung', 'Ergänzungen')} der App` : ''})`);
    } catch (e) {
      fehler('Projektdaten nicht gespeichert', e);
    }
  };

  /** Dokument seit dem Öffnen anderswo geändert: nicht speichern, sagen, was zu tun ist */
  const ausserhalbGeaendert = (d: OffeneDatei): false => {
    // Excel/Word: der Entwurf liegt im Store und übersteht das Neuladen; die Eingaben einer PDF hält nur die Ansicht
    const rat = d.art === 'pdf' ? 'Achtung: „Neu laden“ verwirft die Eingaben in dieser PDF.' : 'Bitte neu laden – die Bearbeitungen bleiben erhalten.';
    set({ meldung: { art: 'fehler', text: `${d.name} wurde seit dem Öffnen außerhalb geändert und ist nicht gespeichert. ${rat}` } });
    return false;
  };

  /** Dokument schreiben (nur über `dateiSpeichern`, das parallele Läufe zusammenfasst) */
  const dateiSchreiben = async (neu: Uint8Array, d: OffeneDatei): Promise<boolean> => {
    const { ds } = get();
    if (!ds) return false;
    const k = dateiSchluessel(d);
    // der Entwurf, aus dem `neu` entstand – nur er ist danach gespeichert
    const entwurfVorher = get().dateiEntwuerfe[k];
    try {
      const aktuell = await ds.projektordner.liesMitStand(d.root, d.pfad);
      if (!aktuell || !gleich(aktuell.daten, d.bytes)) return ausserhalbGeaendert(d);
      // ersetzt nur, wenn sie noch diesen Stand hat (sonst hat gerade jemand gespeichert)
      await standSpeichern(d.root, d.pfad, ds.dokumentErsetzen(d.root, d.pfad, neu, aktuell.stand));
      // während des Schreibens weiter bearbeitet: dieser Entwurf bleibt; ein anderes Dokument geöffnet: es bleibt offen
      const entwuerfe = { ...get().dateiEntwuerfe };
      if (entwuerfe[k] === entwurfVorher) delete entwuerfe[k];
      const jetzt = get().datei;
      const gleichesDokument = !!jetzt && jetzt.root === d.root && jetzt.pfad === d.pfad;
      set({
        ...(gleichesDokument ? { datei: { ...jetzt, bytes: neu, stand: jetzt.stand + 1 } } : {}),
        dateiEntwuerfe: entwuerfe,
        meldung: gespeichertMeldung(),
      });
      log.info(`Dokument gespeichert: ${d.pfad}`);
      return true;
    } catch (e) {
      if (dateiGeaendert(e)) return ausserhalbGeaendert(d);
      fehler(`${d.name} nicht gespeichert`, e);
      return false;
    }
  };

  return {
    ...ladeEinstellungen(),
    // bis der gemeinsame Speicher gelesen ist: Vorgaben bzw. die noch nicht übernommenen Werte dieses Rechners
    ...bueroAus(formulareKonfigRoh()),
    ablageordner: stammordnerGeteilt() ? [] : strings(lesen<{ ablageordner?: unknown }>(EINSTELLUNGEN, {}).ablageordner),
    oapVorlage: (alterWert('oapPfad') as string | undefined) ?? VORGABE_OAP_PFAD,
    // Schreibbefehle verfolgt: vor dem Schließen wartet Arkly darauf (ausstehend.ts)
    ds: hatDateisystem() ? mitVerfolgung(tauriDateisystem) : null,
    projekte: [],
    suchfehler: [],
    sucht: false,
    projekt: null,
    formulare: [],
    sammel: null,
    offen: null,
    haupt: 'formular',
    zuletzt: zuletztLaden(),
    karte: null,
    datei: null,
    dateiEntwuerfe: {},
    dateiSpeichert: [],
    adressbuchKarten: lesen<{ adressen: Adresse[]; stand: number } | null>(ADRESSBUCH, null),
    adressbuch: wirksamesAdressbuch(lesen<{ adressen: Adresse[]; stand: number } | null>(ADRESSBUCH, null), []),
    namensschemaBuero: null,
    adressbuchLaeuft: null,
    projektdaten: null,
    oap: null,
    oapFehler: null,
    stammdatenDialog: null,
    ordnerDialog: null,
    ordnerStand: 0,
    ablage: [],
    ablageFehler: [],
    konflikt: false,
    meldung: null,

    setAnsicht: (ansicht) => set({ ansicht }),
    setHaupt: (haupt) => {
      // nie auf eine Ansicht, die es nicht gibt: ohne Projekt keine Projektkarte (sonst verschwände das Formular, B-03)
      if ((haupt === 'projektkarte' || haupt === 'antrag') && !get().projekt) return;
      // ein noch lesendes Dokument oder Formular spränge sonst über die eben gewählte Ansicht
      ansehenNr++;
      oeffnenNr++;
      const wechseln = () => {
        set({ haupt });
        if (haupt === 'projektkarte' && !get().karte) void get().karteLaden();
      };
      // eine bearbeitete PDF ginge beim Verlassen verloren: erst fragen (sonst sofort wechseln)
      if (haupt !== 'datei' && pdfGeaendert(get())) void dateiVerlassen().then((weiter) => weiter && wechseln());
      else wechseln();
    },
    setZoom: (zoom) => set({ zoom }),
    setVerlaufOffen: (verlaufOffen) => set({ verlaufOffen }),
    setGliederungOffen: (gliederungOffen) => set({ gliederungOffen }),
    setMeldung: (meldung) => set({ meldung }),

    setAuswahl: (projekt, liste) => {
      const auswahl = { ...get().auswahl };
      if (liste) auswahl[projektSchluessel(projekt)] = auswahlBereinigt(liste);
      else {
        delete auswahl[projektSchluessel(projekt)];
        delete auswahl[projekt.ordner];
      }
      set({ auswahl });
    },

    projekteLaden: async () => {
      gesucht = true;
      const ds = get().ds;
      if (!ds) return;
      // Sperren, die nach einem Absturz liegen geblieben sind, zuerst wegräumen
      const verwaist = await verwaisteEigeneSperrenAufraeumen(ds);
      if (verwaist.length) {
        const namen = verwaist.map((v) => v.split('/').pop()!.replace(/\.frmtmp$/i, '')).join(', ');
        log.info(`Verwaiste eigene Sperren entfernt: ${verwaist.join(', ')}`);
        set({ meldung: { art: 'ok', text: `Nach einem Absturz liegen gebliebene ${verwaist.length === 1 ? 'Sperre' : 'Sperren'} entfernt: ${namen}.` } });
      }
      set({ sucht: true });
      try {
        const { projekte, fehler: suchfehler } = await projekteSuchen(ds, get().projektordner);
        set({ projekte, suchfehler });
      } finally {
        set({ sucht: false });
      }
      await get().ablageLaden();
    },

    einstellungenNeuLesen: async () => {
      set(ladeEinstellungen());
      await get().gemeinsamLaden();
    },

    ablageLaden: async () => {
      const ds = get().ds;
      if (!ds) return;
      const { ordner, fehler: ablageFehler } = await ablageSuchen(ds, get().ablageordner);
      set({ ablage: ordner, ablageFehler });
    },

    projektWaehlen: async (projekt) => {
      if (!(await dateiVerlassen())) return;
      const nr = ++projektNr;
      // ein noch laufendes Öffnen gehört zum bisherigen Projekt – es bricht ab und löst seine Sperre
      oeffnenNr++;
      ansehenNr++;
      do {
        await get().schliessen();
        if (nr !== projektNr) return;
        // während des Wartens in der PDF weitergeschrieben: erneut fragen – mit dem Projekt fällt auch ihre Ansicht
        if (!(await dateiVerlassen()) || nr !== projektNr) return;
      } while (get().offen);
      oeffnenNr++;
      ansehenNr++;
      nachAnlegen = null;
      beiAbbruch = null;
      set({ projekt, formulare: [], sammel: null, karte: null, datei: null, projektdaten: null, oap: null, oapFehler: null, stammdatenDialog: null, ordnerDialog: null, haupt: 'formular' });
      const ds = get().ds;
      if (!projekt || !ds) return;
      const gleich = (z: Pick<Projekt, 'root' | 'ordner'>) => z.root === projekt.root && z.ordner === projekt.ordner;
      const zuletzt = [{ root: projekt.root, ordner: projekt.ordner, zeit: Date.now() }, ...get().zuletzt.filter((z) => !gleich(z))].slice(0, MAX_ZULETZT);
      schreiben(ZULETZT, zuletzt);
      set({ zuletzt });
      await get().formulareNeuLesen();
      if (get().projekt !== projekt) return;
      void get().oapLaden();
      void get().projektdatenLaden();
    },

    zuletztEntfernen: (p) => {
      const zuletzt = get().zuletzt.filter((z) => z.root !== p.root || z.ordner !== p.ordner);
      schreiben(ZULETZT, zuletzt);
      set({ zuletzt });
    },

    formulareNeuLesen: async (o = {}) => {
      const { ds, projekt } = get();
      if (!ds || !projekt) return false;
      const nr = ++formulareLeseNr;
      try {
        const r = await formulareMitUnterordner(ds, projekt, unterordnerAnbindung.wahl(projekt));
        // inzwischen ein anderes Projekt bzw. ein neueres Lesen (etwa nach einem Wechsel des Antrags): dessen Stand gilt;
        // unverändert: nichts setzen (kein Neuberechnen)
        if (get().projekt !== projekt || nr !== formulareLeseNr) return false;
        const sammel = r.antragsUnterordner.length ? { unterordner: r.unterordner, alle: r.antragsUnterordner } : null;
        const s = get();
        if (JSON.stringify(s.sammel) !== JSON.stringify(sammel)) set({ sammel });
        if (JSON.stringify(s.formulare) === JSON.stringify(r.formulare)) return false;
        set({ formulare: r.formulare });
        return true;
      } catch (e) {
        if (nr !== formulareLeseNr) return false;
        if (o.still) throw e;
        if (get().projekt === projekt) fehler(`Formulare von ${projekt.ordner} nicht lesbar`, e);
        return false;
      }
    },

    formularOeffnen: async (eintrag) => {
      const { ds, projekt } = get();
      if (!ds || !projekt) return;
      const nr = ++oeffnenNr;
      ansehenNr++;
      const ueberholt = () => nr !== oeffnenNr || get().projekt !== projekt;
      // erst lesen und prüfen – ein fehlgeschlagenes Öffnen lässt das geöffnete Formular unverändert
      let bytes: Uint8Array;
      try {
        const b = await ds.lies(projekt.root, eintrag.pfad);
        if (!b) throw new Error('Die Datei wurde nicht gefunden.');
        pruefen(b);
        bytes = b;
      } catch (e) {
        if (!ueberholt()) nichtLesbar(eintrag.name, e);
        return;
      }
      if (ueberholt()) return;
      // erst nach dem Lesen fragen: Bis dahin lässt sich in der PDF weiterschreiben
      const pdf = pdfGeaendert(get()) ? get().datei : null;
      if (!(await dateiVerlassen())) return;
      /** nicht geöffnet: Die PDF steht noch da – ihre „nicht gespeicherten“ Eingaben gelten wieder als solche */
      const pdfBleibt = () => {
        if (pdf && get().datei === pdf) get().setDateiEntwurf(PDF_ENTWURF, pdf);
      };
      if (ueberholt()) return pdfBleibt();
      await get().schliessen();
      // überholt oder inzwischen ein anderes Projekt gewählt: nichts mehr öffnen
      if (ueberholt()) return pdfBleibt();
      let gesperrt: SperrZustand | null = null;
      const sperreLoesen = async () => {
        if (gesperrt?.art !== 'eigen') return;
        const sp = sperrPfad(eintrag.pfad);
        await ds.sperreLoesen(projekt.root, sp, gesperrt.daten).catch(() => false);
        sperreVergessen(projekt.root, sp);
      };
      try {
        const { zustand: sperre, aufgeraeumt } = await sperren(ds, projekt.root, eintrag.pfad);
        gesperrt = sperre;
        // Zwischen Lesen und Sperren könnte FORMA gespeichert haben: mit Sperre noch einmal lesen
        const frisch = sperre.art === 'eigen' ? ((await ds.lies(projekt.root, eintrag.pfad)) ?? bytes) : bytes;
        // inzwischen ein anderes Formular angeklickt: das gilt – die eigene Sperre dieses Laufs wieder lösen
        // (auf dem Netzlaufwerk kann das dauern: das andere hat die Liste womöglich schon gelesen, als die Sperre noch
        // lag – dann stünde hier weiter das Schloss „anderswo geöffnet“; also danach die Liste neu lesen)
        if (ueberholt()) {
          // nur eine eigene Sperre fällt – nach einer fremden ist nichts neu zu lesen
          const eigene = gesperrt?.art === 'eigen';
          await sperreLoesen();
          pdfBleibt();
          if (eigene && get().projekt === projekt) await get().formulareNeuLesen();
          return;
        }
        // während des Schließens und Sperrens (erstmals) in der PDF geschrieben: erneut fragen
        if (!(await dateiVerlassen()) || ueberholt()) {
          await sperreLoesen();
          pdfBleibt();
          if (get().projekt === projekt) await get().formulareNeuLesen();
          return;
        }
        await oeffnen(projekt, eintrag.pfad, eintrag.name, frisch, sperre);
        gesperrt = null;
        const offen = get().offen;
        if (offen && !get().karte && autofillFelder(offen.formular, offen.felder).size) void get().karteLaden();
        if (aufgeraeumt && !get().meldung) set({ meldung: { art: 'ok', text: 'Eine verwaiste Sperre dieser App (nach einem Absturz) wurde entfernt.' } });
        log.info(`Geöffnet: ${eintrag.pfad}${sperre.art === 'fremd' ? ` (nur ansehen: ${sperre.bewertung.art})` : ''}`);
        await get().formulareNeuLesen();
      } catch (e) {
        // gesperrt, aber nicht geöffnet (z. B. das frisch gelesene ist nicht lesbar): die eigene Sperre gleich wieder
        // lösen – sonst bliebe das Formular für FORMA bis zum Beenden der App gesperrt
        await sperreLoesen();
        pdfBleibt();
        if (!ueberholt()) fehler(`${eintrag.name} lässt sich nicht öffnen`, e);
      }
    },

    dateiOeffnen: async () => {
      const datei = await pickFile('.frmsjf');
      if (!datei) return;
      // erst lesen und prüfen, dann das bisherige Formular schließen – bei einem Fehler bleibt es offen
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await datei.arrayBuffer());
        pruefen(bytes);
      } catch (e) {
        nichtLesbar(datei.name, e);
        return;
      }
      await get().schliessen();
      try {
        await oeffnen(null, datei.name, datei.name.replace(/\.frmsjf$/i, ''), bytes, { art: 'ohne' });
      } catch (e) {
        nichtLesbar(datei.name, e);
      }
    },

    schliessen: async () => {
      // erst fertig schreiben lassen: die Sperre darf nicht fallen, solange die Datei noch ersetzt wird
      while (laufendFormular) await laufendFormular;
      const { offen, ds } = get();
      if (!offen) return;
      set({ offen: null, konflikt: false });
      if (offen.sperre.art === 'eigen' && offen.projekt && ds) {
        const sp = sperrPfad(offen.pfad);
        try {
          await ds.sperreLoesen(offen.projekt.root, sp, offen.sperre.daten);
          sperreVergessen(offen.projekt.root, sp);
        } catch (e) {
          // der Vermerk bleibt: beim nächsten Start wird die Sperre aufgeräumt
          fehler(`Sperrdatei von ${offen.name} nicht entfernt`, e);
        }
      }
    },

    sperreNeuPruefen: async () => {
      const { offen: o, ds, formulare } = get();
      if (!o?.projekt || !ds || o.sperre.art !== 'fremd') return;
      const eintrag = formulare.find((f) => f.pfad === o.pfad) ?? { pfad: o.pfad, name: o.name, gesperrt: true };
      const nr = oeffnenNr;
      const probe = await ds.sperrePruefen(o.projekt.root, sperrPfad(o.pfad));
      if (!nochAnzusehen(o)) return;
      // inzwischen etwas anderes gewählt (Ansicht, Dokument, Formular): nicht darüber springen
      if (nr !== oeffnenNr) return;
      if (!probe || (!probe.offen && istEigeneSperre(o.projekt.root, sperrPfad(o.pfad), probe.inhalt))) {
        // Sperre ist weg (Formular dort geschlossen) oder eine verwaiste eigene: jetzt selbst sperren und bearbeiten
        await get().formularOeffnen(eintrag);
        return;
      }
      const sperre = sperreLesen(probe.inhalt);
      const bewertung = await sperreBewerten(ds, sperre, probe);
      const aktuell = get().offen;
      if (aktuell && nochAnzusehen(o)) set({ offen: { ...aktuell, sperre: { art: 'fremd', sperre, daten: probe.inhalt, bewertung } } });
    },

    sperreAufheben: async () => {
      const { offen: o, formulare } = get();
      if (!o?.projekt || o.sperre.art !== 'fremd') return;
      const eintrag = formulare.find((f) => f.pfad === o.pfad) ?? { pfad: o.pfad, name: o.name, gesperrt: true };
      const nr = oeffnenNr;
      const wer = o.sperre.sperre.benutzer || 'unbekannt';
      const aufgehoben = await get().sperrdateiAufheben(sperrPfad(o.pfad), o.sperre.daten);
      if (!nochAnzusehen(o)) return;
      // inzwischen etwas anderes gewählt (Ansicht, Dokument, Formular): nicht darüber springen
      if (nr !== oeffnenNr) {
        if (aufgehoben) set({ meldung: { art: 'ok', text: `Sperre von ${wer} aufgehoben – „Erneut prüfen“ öffnet ${o.name} zum Bearbeiten.` } });
        return;
      }
      if (aufgehoben) {
        await get().formularOeffnen(eintrag);
        const offen = get().offen;
        if (offen?.sperre.art === 'eigen' && offen.projekt === o.projekt && offen.pfad === o.pfad) set({ meldung: { art: 'ok', text: `Sperre von ${wer} aufgehoben – ${o.name} ist jetzt hier zum Bearbeiten geöffnet.` } });
      } else {
        await get().sperreNeuPruefen();
      }
    },

    sperrenAuflisten: async () => {
      const { ds, projekt, sammel } = get();
      if (!ds || !projekt) return [];
      const out: SperrEintrag[] = [];
      // Stammordner und – im Sammelprojekt – der Unterordner des aktiven Antrags
      for (const ordner of [projekt.ordner, ...(sammel?.unterordner ? [`${projekt.ordner}/${sammel.unterordner}`] : [])]) {
        const eintraege = await ds.liste(verbinde(projekt.root, ordner), 1);
        const formulare = new Set(eintraege.filter((e) => !e.ordner && /\.frmsjf$/i.test(e.pfad)).map((e) => e.pfad.toLowerCase()));
        for (const e of eintraege.filter((x) => !x.ordner && /\.frmtmp$/i.test(x.pfad))) {
          const pfad = `${ordner}/${e.pfad}`;
          const probe = await ds.sperrePruefen(projekt.root, pfad);
          if (!probe) continue;
          const sperre = sperreLesen(probe.inhalt);
          const name = e.pfad.replace(/\.frmtmp$/i, '');
          out.push({
            pfad,
            name,
            waise: !formulare.has(`${name}.frmsjf`.toLowerCase()),
            sperre,
            daten: probe.inhalt,
            eigen: probe.eigen,
            bewertung: probe.eigen ? { art: 'benutzt', grund: 'Hier in dieser App geöffnet – wird beim Schließen des Formulars aufgehoben.', aufhebbar: false, seit: null } : await sperreBewerten(ds, sperre, probe),
          });
        }
      }
      return out.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
    },

    sperrdateiAufheben: async (pfad, daten) => {
      const { ds, projekt } = get();
      if (!ds || !projekt) return false;
      try {
        const ok = await ds.sperreLoesen(projekt.root, pfad, daten);
        if (ok) {
          sperreVergessen(projekt.root, pfad);
          log.warn(`Sperre von Hand aufgehoben: ${pfad} (${sperreLesen(daten).benutzer}@${sperreLesen(daten).computer})`);
          await get().formulareNeuLesen();
        } else {
          set({ meldung: { art: 'fehler', text: 'Die Sperre hat sich inzwischen geändert (das Formular wurde dort neu geöffnet) – sie wurde nicht aufgehoben.' } });
        }
        return ok;
      } catch (e) {
        fehler('Sperre nicht aufgehoben', e);
        return false;
      }
    },

    wertSetzen: (feld, wert) => {
      const o = get().offen;
      // berechnete Felder (FORMA bzw. Summen der App, summen.ts) nehmen keine Eingaben an – Summen nur über „Neu berechnen“
      if (!o || bearbeitungGesperrt(o) || feld.berechnet) return;
      const vorher = wertVon(o, feld);
      if (vorher === wert) return;
      const verlauf = eintragen(o.verlauf, feld.schluessel, vorher, wert, Date.now());
      const neu = aktualisieren({ ...o, verlauf, aenderungen: mitWerten(o, new Map([[feld.schluessel, wert]])) });
      eingabeAnbindung.nachEingabe?.(neu, feld, wert);
    },

    feldVerlassen: (feld) => {
      const o = get().offen;
      // berechnete Felder: zweite Sicherung (wertSetzen hält sie ohnehin auf)
      if (!o || feld.art !== 'text' || feld.berechnet || wertVon(o, feld) !== '') return;
      const auto = autoWerteVon(o, get().karte)?.get(feld.schluessel)?.wert ?? autofillAnbindung.zustand(formularDatei(o.pfad))?.felder[feld.schluessel]?.auto;
      if (auto) get().wertSetzen(feld, auto);
    },

    formularAendern: async (pfad, werte) => {
      const { ds, projekt } = get();
      if (!ds || !projekt) return 'gesperrt';
      if (sperrAnbindung.antrag(projekt)) return 'eingereicht';
      const k = dokSchluessel({ projekt, pfad });
      const alle = entwuerfe();
      if (alle[k] && Object.keys(alle[k]).length) {
        alle[k] = { ...alle[k], ...werte };
        if (!schreiben(ENTWUERFE, alle)) throw new Error('Die Eingaben lassen sich gerade nicht lokal sichern (Speicher voll?)');
        return 'entwurf';
      }
      const { zustand } = await sperren(ds, projekt.root, pfad);
      if (zustand.art === 'fremd') return 'gesperrt';
      const sp = sperrPfad(pfad);
      try {
        const bytes = await ds.lies(projekt.root, pfad);
        if (!bytes) throw new Error(`${pfad} nicht gefunden`);
        if (aufbereiten(bytes).nurLesen) return 'nurLesen';
        await ds.ersetze(projekt.root, pfad, mitAenderungen(bytes, werte));
        log.info(`Aktualisiert: ${pfad} (${anzahl(Object.keys(werte).length, 'Feld', 'Felder')})`);
        return 'gespeichert';
      } finally {
        if (zustand.art === 'eigen') {
          await ds.sperreLoesen(projekt.root, sp, zustand.daten).catch(() => false);
          sperreVergessen(projekt.root, sp);
        }
      }
    },

    werteSetzen: (werte, titel) => {
      const o = get().offen;
      if (!o || bearbeitungGesperrt(o)) return;
      const aenderungen: FeldAenderung[] = werte.map(({ feld, wert }) => ({ feld: feld.schluessel, vorher: wertVon(o, feld), nachher: wert }));
      const verlauf = eintragenMehrere(o.verlauf, aenderungen, titel, Date.now());
      if (verlauf === o.verlauf) return;
      aktualisieren({ ...o, verlauf, aenderungen: mitWerten(o, new Map(werte.map(({ feld, wert }) => [feld.schluessel, wert]))) });
    },

    rueckgaengig: () => {
      const o = get().offen;
      if (!o || nurAnsehen(o) || !kannRueckgaengig(o.verlauf)) return null;
      const schritt = o.verlauf.schritte[o.verlauf.position - 1];
      get().zuVerlaufsstand(o.verlauf.position - 1);
      return schritt.aenderungen[0]?.feld ?? null;
    },

    wiederholen: () => {
      const o = get().offen;
      if (!o || nurAnsehen(o) || !kannWiederholen(o.verlauf)) return null;
      const schritt = o.verlauf.schritte[o.verlauf.position];
      get().zuVerlaufsstand(o.verlauf.position + 1);
      return schritt.aenderungen[0]?.feld ?? null;
    },

    zuVerlaufsstand: (position) => {
      const o = get().offen;
      // eingereicht, nicht verlustfrei schreibbar oder anderswo geöffnet: auch über den Verlauf nichts ändern
      if (!o || nurAnsehen(o)) return;
      const { verlauf, werte } = springe(o.verlauf, position);
      aktualisieren({ ...o, verlauf, aenderungen: mitWerten(o, werte) });
    },

    // als ein Vorgang verfolgt, samt Warten auf ein laufendes Speichern (vor dem Schließen wird beides abgewartet)
    speichern: () =>
      vorgang(async () => {
        // läuft schon ein Speichern (Strg+S doppelt, Speichern beim Beenden): abwarten, dann den Rest speichern – was
        // während des Schreibens eingegeben wurde; parallel verglichen beide mit demselben alten Stand
        const gewartet = !!laufendFormular;
        while (laufendFormular) await laufendFormular;
        const lauf = formularSpeichern(gewartet);
        laufendFormular = lauf;
        try {
          await lauf;
        } finally {
          if (laufendFormular === lauf) laufendFormular = null;
        }
      }),

    speichernUnter: () =>
      vorgang(async () => {
        const nr = oeffnenNr;
        while (laufendFormular) await laufendFormular;
        const o = get().offen;
        if (!o?.projekt || !get().ds) return;
        const projekt = o.projekt;
        const { aenderungen, danach } = schreibFassung(o);
        const lauf = formularKopieSchreiben(o, aenderungen);
        // Schließen und Speichern warten wie beim gewöhnlichen Speichern
        const ende = lauf.then(() => undefined);
        laufendFormular = ende;
        const ziel = await lauf;
        if (laufendFormular === ende) laufendFormular = null;
        if (!ziel) return;
        log.info(`Gespeichert unter: ${ziel}`);
        const name = dateiname(ziel);
        // mit Zusatz, den man lesen muss: bleibt stehen (nur die reine Rückmeldung schließt sich von selbst)
        const kopie = (grund: string) => set({ meldung: { art: 'ok', text: `Gespeichert als „${name}“ – ${grund}` } });
        if (get().projekt !== projekt) return;
        await get().formulareNeuLesen();
        // liegt die neue Datei bei den Formularen des Projekts, wird sie dort weiterbearbeitet
        const rel = relativ(projekt.root, ziel)?.toLowerCase();
        const eintrag = get().projekt === projekt && rel ? get().formulare.find((f) => f.pfad.toLowerCase() === rel) : undefined;
        if (!eintrag) return kopie(`außerhalb der Formulare des Projekts, geöffnet bleibt ${o.name}`);
        if (danach) autofillAnbindung.speichern(formularDatei(eintrag.pfad), danach);
        // währenddessen ein anderes Formular oder eine andere Ansicht gewählt oder weitergeschrieben: nicht dazwischenfunken
        const jetzt = get().offen;
        if (nr !== oeffnenNr || jetzt?.pfad !== o.pfad || jetzt.projekt !== projekt || jetzt.aenderungen !== o.aenderungen) return kopie('steht links bei den Formularen');
        await get().formularOeffnen(eintrag);
        if (get().projekt !== projekt) return;
        if (get().offen?.pfad !== eintrag.pfad) {
          // nicht geöffnet (nicht lesbar: das ist schon gemeldet; überholt oder abgebrochen): Der Entwurf des bisherigen bleibt
          if (get().meldung?.art !== 'fehler') kopie('steht links bei den Formularen');
          return;
        }
        // Während die neue Datei gelesen wurde, ließ sich im bisherigen Formular weiterschreiben: Das steht nicht in der
        // neuen – sein Entwurf bleibt dann stehen und wird genannt
        if (!gleicheWerte(entwuerfe()[dokSchluessel(o)] ?? {}, o.aenderungen)) return kopie(`jetzt geöffnet. Zuletzt Eingegebenes steht nur in ${o.name} (nicht gespeichert)`);
        // die Eingaben stehen jetzt in der neuen Datei; die bisherige bleibt auf ihrem gespeicherten Stand
        formularLokalVergessen(projekt, o.pfad);
        set({ meldung: gespeichertMeldung(`Gespeichert als „${name}“ – jetzt geöffnet`) });
      }),

    neuLaden: async () => {
      const { offen: o, ds } = get();
      if (!o?.projekt || !ds) return;
      try {
        const bytes = await ds.lies(o.projekt.root, o.pfad);
        if (!bytes) throw new Error('Datei nicht gefunden');
        const { formular, felder, nurLesen } = aufbereiten(bytes);
        // inzwischen ein anderes Formular offen: nichts übernehmen; sonst die Eingaben von jetzt (nicht die vor dem Lesen)
        const jetzt = get().offen;
        if (!jetzt || dokSchluessel(jetzt) !== dokSchluessel(o)) return;
        const neu = { ...jetzt, bytes, formular, felder, nurLesen, aenderungen: bereinige(jetzt.aenderungen, felder) };
        // der Verlauf muss zur neuen Fassung passen (B-08) – sonst schriebe Strg+Z alte Werte über die fremde Änderung
        const nach = new Map(felder.flat().map((f) => [f.schluessel, f]));
        neu.verlauf = abgleichen(jetzt.verlauf, (s) => (nach.has(s) ? wertVon(neu, nach.get(s)!) : undefined));
        aktualisieren(neu);
        set({ konflikt: false, meldung: { art: 'ok', text: 'Neu geladen – die Eingaben sind wieder eingetragen, aber noch nicht gespeichert.' } });
      } catch (e) {
        fehler(`${o.name} nicht neu geladen`, e);
      }
    },

    karteLaden: async () => {
      const { ds, projekt, karte: vorher } = get();
      if (!ds || !projekt) return;
      try {
        const karte = await ds.projektkarteLesen(projekt.root, `${projekt.ordner}/sj_prokarte.sdb`);
        // ein anderes Lesen war schneller: seine Karte gilt – sie kann inzwischen bearbeitet und gespeichert sein
        if (get().projekt !== projekt || (get().karte && get().karte !== vorher)) return;
        if (!karte) {
          set({ karte: null, meldung: { art: 'info', text: `${projekt.ordner} hat keine Projektdaten (keine Projektkarte im Formularprojekt).` } });
          return;
        }
        const k = karteSchluessel(projekt);
        const geladen = verlaufLaden(k);
        const offen: OffeneKarte = { projekt, karte: mitZusatz(karte, zusatzWerte(projekt, get().oap)), aenderungen: {}, verlauf: geladen, gesichert: null };
        // nur Entwürfe übernehmen, die zum Eintrag passen und noch vom gespeicherten Wert abweichen
        const entwurf = lesen<Record<string, Record<string, unknown>>>(PK_ENTWUERFE, {})[k] ?? {};
        offen.aenderungen = karteMitWerten(offen, new Map(Object.entries(entwurf)));
        // der Verlauf muss zum Inhalt der Karte passen (wie beim Formular, B-08): Hat sie jemand anderes geändert, kommen
        // die alten Schritte unter „frühere Sitzung“ – sonst schriebe Strg+Z alte Werte über die fremde Änderung
        offen.verlauf = abgleichen(geladen, (s) => {
          const [g, i] = s.split(':').map(Number);
          return pkEintrag(offen.karte, g, i) ? karteWert(offen, g, i) : undefined;
        });
        if (offen.verlauf !== geladen) offen.gesichert = sichernUnter(PK_ENTWUERFE, k, offen.aenderungen, offen.verlauf);
        set({ karte: offen });
      } catch (e) {
        fehler(`Projektdaten von ${projekt.ordner} nicht lesbar`, e);
      }
    },

    karteSetzen: (gruppe, id, wert) => {
      const k = get().karte;
      if (!k) return;
      const s = pkSchluessel(gruppe, id);
      const vorher = karteWert(k, gruppe, id);
      if (vorher === wert) return;
      // verknüpfte Einträge (eigene Ansicht der Projektkarte) bekommen denselben Inhalt – beim Tippen ein Schritt im Verlauf
      if (verknuepfteWerte(k, gruppe, id, wert).length) {
        const e = pkEintrag(k.karte, gruppe, id);
        get().karteMehrere([{ gruppe, id, wert }], `${e ? pkTitel(e.titel).replace(/:$/, '') : s} (verknüpft)`, { zusammenfassen: true });
        return;
      }
      const verlauf = eintragen(k.verlauf, s, vorher, wert, Date.now());
      karteAktualisieren({ ...k, verlauf, aenderungen: karteMitWerten(k, new Map([[s, wert]])) });
    },

    karteMehrere: (werte, titel, o = {}) => {
      const k = get().karte;
      if (!k) return;
      const { zusammenfassen = false, ohneVerknuepfungen = false } = o;
      // verknüpfte Einträge mitfüllen (sofern nicht ausdrücklich mitgegeben)
      const schon = new Set(werte.map((w) => pkSchluessel(w.gruppe, w.id)));
      const alle = [...werte];
      if (!ohneVerknuepfungen)
        for (const w of werte)
          for (const v of verknuepfteWerte(k, w.gruppe, w.id, w.wert)) {
            const sv = pkSchluessel(v.gruppe, v.id);
            if (!schon.has(sv)) {
              schon.add(sv);
              alle.push(v);
            }
          }
      const liste = alle.filter((w) => {
        const e = pkEintrag(k.karte, w.gruppe, w.id);
        return !!e && pkWertPasst(e, w.wert);
      });
      const aenderungen: FeldAenderung[] = liste.map((w) => ({ feld: pkSchluessel(w.gruppe, w.id), vorher: karteWert(k, w.gruppe, w.id), nachher: w.wert }));
      const verlauf = eintragenMehrere(k.verlauf, aenderungen, titel, Date.now(), zusammenfassen);
      if (verlauf === k.verlauf) return;
      karteAktualisieren({ ...k, verlauf, aenderungen: karteMitWerten(k, new Map(aenderungen.map((a) => [a.feld, a.nachher]))) });
    },

    karteRueckgaengig: () => {
      const k = get().karte;
      if (!k || !kannRueckgaengig(k.verlauf)) return null;
      const schritt = k.verlauf.schritte[k.verlauf.position - 1];
      const { verlauf, werte } = springe(k.verlauf, k.verlauf.position - 1);
      karteAktualisieren({ ...k, verlauf, aenderungen: karteMitWerten(k, werte) });
      return schritt.aenderungen[0]?.feld ?? null;
    },

    karteWiederholen: () => {
      const k = get().karte;
      if (!k || !kannWiederholen(k.verlauf)) return null;
      const schritt = k.verlauf.schritte[k.verlauf.position];
      const { verlauf, werte } = springe(k.verlauf, k.verlauf.position + 1);
      karteAktualisieren({ ...k, verlauf, aenderungen: karteMitWerten(k, werte) });
      return schritt.aenderungen[0]?.feld ?? null;
    },

    karteVerwerfen: () => {
      const k = get().karte;
      if (!k || !karteGeaendert(k)) return;
      const zurueck = Object.keys(k.aenderungen).map((s) => {
        const [gruppe, id] = s.split(':').map(Number);
        return { gruppe, id, wert: pkWertVon(pkEintrag(k.karte, gruppe, id)!) };
      });
      // nur die geänderten Einträge zurück – nicht über Verknüpfungen auf andere übertragen
      get().karteMehrere(zurueck, 'Änderungen verworfen', { ohneVerknuepfungen: true });
      set({ meldung: { art: 'ok', text: 'Ungespeicherte Änderungen der Projektdaten verworfen – Strg+Z holt sie zurück.' } });
    },

    dateiAnsehen: async (root, pfad) => {
      const ds = get().ds;
      const name = pfad.split('/').pop()!;
      const art = dateiArtVon(name);
      if (!ds || !art) return;
      const projekt = get().projekt;
      const nr = ++ansehenNr;
      // auch ein noch laufendes Öffnen eines Formulars ist überholt – es spränge sonst über das Dokument
      oeffnenNr++;
      const ueberholt = () => nr !== ansehenNr || get().projekt !== projekt;
      try {
        // läuft gerade ein Speichern dieses Dokuments, danach lesen – sonst stünde hier die alte Fassung
        let bytes: Uint8Array | null;
        let inOffice: boolean;
        let stand: number;
        do {
          await dateiLaeufe.get(dateiSchluessel({ root, pfad }));
          if (ueberholt()) return;
          stand = dateiSpeicherNr;
          bytes = await ds.lies(root, pfad);
          inOffice = art === 'excel' || art === 'word' ? await ds.inOffice(root, pfad).catch(() => false) : false;
          if (ueberholt()) return;
        } while (stand !== dateiSpeicherNr);
        if (!bytes) throw new Error('Datei nicht gefunden');
        // Erst nach dem Lesen fragen: Bis dahin lässt sich in der PDF weiterschreiben. Auch beim selben Dokument – neu
        // Einlesen baut die Ansicht neu auf, die Bearbeitungen einer PDF wären weg
        const vorher = get().datei;
        if (!(await dateiVerlassen()) || ueberholt()) return;
        // in der Rückfrage gespeichert: dasselbe Dokument hat jetzt diese Fassung
        const jetzt = get().datei;
        if (jetzt && jetzt !== vorher && jetzt.root === root && jetzt.pfad === pfad) bytes = jetzt.bytes;
        set({ datei: { root, pfad, name, art, bytes, inOffice, stand: (jetzt?.stand ?? 0) + 1 }, haupt: 'datei' });
      } catch (e) {
        if (!ueberholt()) fehler(`${name} lässt sich nicht öffnen`, e);
      }
    },

    dateiNeuLaden: async () => {
      const d = get().datei;
      if (d) await get().dateiAnsehen(d.root, d.pfad);
    },

    // läuft schon ein Speichern dieses Dokuments (Strg+S doppelt), gilt dessen Ergebnis: Die Ansicht nimmt solange keine
    // Eingaben an, und ein zweites hielte die eben geschriebene Fassung für eine fremde Änderung
    // `d`: das Dokument, aus dem die Bytes stammen – nicht das inzwischen gezeigte
    dateiSpeichern: (neu, d) => {
      if (!get().ds) return Promise.resolve(false);
      const k = dateiSchluessel(d);
      const laeuft = dateiLaeufe.get(k);
      if (laeuft) return laeuft;
      dateiSpeicherNr++;
      const lauf = dateiSchreiben(neu, d).finally(() => {
        dateiLaeufe.delete(k);
        set({ dateiSpeichert: [...dateiLaeufe.keys()] });
      });
      dateiLaeufe.set(k, lauf);
      set({ dateiSpeichert: [...dateiLaeufe.keys()] });
      return lauf;
    },

    kartenFavoritUmschalten: (gruppe) => {
      const f = get().kartenFavoriten;
      // ein Favorit ist nie zugleich ausgeblendet
      set({ kartenFavoriten: f.includes(gruppe) ? f.filter((x) => x !== gruppe) : [...f, gruppe], kartenAusgeblendet: get().kartenAusgeblendet.filter((x) => x !== gruppe) });
    },

    ordnerReihenfolgeSetzen: (ebene, namen) => {
      const r = { ...get().ordnerReihenfolge };
      if (namen.length) r[ebene.toLowerCase()] = namen.map((n) => n.toLowerCase());
      else delete r[ebene.toLowerCase()];
      set({ ordnerReihenfolge: r });
    },

    kartenEintraegeUmschalten: (schluessel) => {
      const a = get().kartenEintraegeAusgeblendet;
      const aus = schluessel.every((k) => a.includes(k));
      set({ kartenEintraegeAusgeblendet: aus ? a.filter((k) => !schluessel.includes(k)) : [...new Set([...a, ...schluessel])] });
    },

    kartenAusblendenUmschalten: (gruppe) => {
      const a = get().kartenAusgeblendet;
      set({ kartenAusgeblendet: a.includes(gruppe) ? a.filter((x) => x !== gruppe) : [...a, gruppe], kartenFavoriten: get().kartenFavoriten.filter((x) => x !== gruppe) });
    },

    setRollenVorgabe: (gruppe, schluessel) => void bueroAendern(mitEintrag('rollenVorgaben', String(gruppe), schluessel ?? undefined), 'Vorgabe je Rolle'),

    oapWaehlen: async (pfad) => {
      const p = get().projekt;
      if (!p) return;
      const projekte = get().projekte;
      const gemerkt = await bueroAendern((roh) => ({ ...roh, oapWahl: mitZuordnung(zuordnungenAus(konfigFeld('oapWahl', roh)), p, projekte, pfad) }), `Projektdatei von ${p.ordner}`);
      if (gemerkt && get().projekt === p) await get().oapLaden();
    },
    oapLaden: async () => {
      const { ds, projekt } = get();
      const ablage = ablageVon(get(), projekt);
      if (!ds || !projekt || !ablage) return;
      const root = verbinde(ablage.root, ablage.pfad);
      // Reihenfolge: ein späteres Laden gilt – kommt dieses danach zurück, setzt es nicht seinen älteren Stand, sondern
      // wartet, bis das spätere fertig ist (so liest der Aufrufer danach den neuesten)
      const nr = ++oapLadeNr;
      let fertig!: () => void;
      const lauf = new Promise<void>((r) => (fertig = r));
      oapLadung = lauf;
      try {
        const g = await projektdateiLaden(ds.projektordner, root, { gewaehlt: zuordnungVon(get().oapWahl, projekt, get().projekte) });
        if (get().projekt !== projekt) return;
        if (nr !== oapLadeNr) return void (await oapLadung);
        if (!g) {
          set({ oap: 'fehlt', oapFehler: null });
          return;
        }
        set({ oapFehler: null, oap: { root, pfad: g.pfad, stand: g.stand, projekt: g.projekt, inhalt: { name: g.projekt.name, meta: g.projekt.meta }, kandidaten: g.kandidaten } });
        // wieder lesbar: die eigene Fehlermeldung von vorhin gilt nicht mehr
        const m = get().meldung;
        if (m?.art === 'fehler' && m.text.startsWith(`Projektdatei von ${projekt.ordner} nicht lesbar`)) set({ meldung: null });
        // Ergänzungen der Projektkarte (PLZ des Grundstücks) aus der Projektdatei – sie geht dem hier Gemerkten vor
        const k = get().karte;
        if (k && k.projekt === projekt) {
          const werte = zusatzWerte(projekt, get().oap);
          const eintraege = k.karte.eintraege.map((e) => {
            const w = istZusatz(e.gruppe, e.id) ? werte[pkSchluessel(e.gruppe, e.id)] : undefined;
            return w && w !== e.text ? { ...e, text: w } : e;
          });
          if (eintraege.some((e, i) => e !== k.karte.eintraege[i])) {
            const neu: OffeneKarte = { ...k, karte: { ...k.karte, eintraege }, aenderungen: {} };
            set({ karte: { ...neu, aenderungen: karteMitWerten(neu, new Map(Object.entries(k.aenderungen))) } });
          }
        }
      } catch (e) {
        // inzwischen ein anderes Projekt: nichts melden, nicht auf dessen Laden warten
        if (get().projekt !== projekt) return;
        if (nr !== oapLadeNr) return void (await oapLadung);
        log.warn(`Projektdatei von ${projekt.ordner} nicht lesbar: ${fehlertext(e)}`);
        // nicht lesbar ist nicht „keine da“: Anlegen bleibt gesperrt, sonst entstünde eine zweite Projektdatei
        set({ oap: 'fehlt', oapFehler: fehlertext(e), meldung: { art: 'fehler', text: `Projektdatei von ${projekt.ordner} nicht lesbar: ${fehlertext(e)}` } });
      } finally {
        fertig();
      }
    },
    oapAendern: async (aendern, ziel) => {
      const { ds } = get();
      const o = ziel ?? get().oap;
      if (!ds || !o || o === 'fehlt') return false;
      // liest frisch und versucht es erneut, wenn eine andere App die Datei zwischen Lesen und Schreiben geändert hat
      const geschrieben = await standSpeichern(o.root, o.pfad, projektdateiSchreiben(ds.projektordner, o.root, o.pfad, aendern));
      // neu lesen, wenn sie noch die angezeigte ist (inzwischen kann ein anderes Projekt gewählt sein)
      const jetzt = get().oap;
      if (geschrieben && jetzt && jetzt !== 'fehlt' && jetzt.root === o.root && jetzt.pfad === o.pfad) await get().oapLaden();
      return geschrieben;
    },
    stammdatenErfassen: async (grund, danach, abgebrochen) => {
      const projekt = get().projekt;
      if (!projekt) return;
      // zuletzt nicht lesbar: erst noch einmal versuchen – angelegt wird nur, wenn es wirklich keine gibt
      if (get().oapFehler) {
        await get().oapLaden();
        if (get().projekt !== projekt) return;
        // die Meldung „nicht lesbar“ steht schon da
        if (get().oapFehler) return;
        // jetzt doch lesbar: nichts anzulegen, gleich weiter
        if (get().oap !== 'fehlt') return void (await danach?.());
      }
      if (!get().karte) await get().karteLaden();
      if (get().projekt !== projekt) return;
      nachAnlegen = danach ?? null;
      beiAbbruch = abgebrochen ?? null;
      set({ stammdatenDialog: { grund, meta: metaAusKarte(projekt, get().karte) } });
    },
    stammdatenAbbrechen: () => {
      const abbruch = nachAnlegen ? beiAbbruch : null;
      nachAnlegen = null;
      beiAbbruch = null;
      set({ stammdatenDialog: null });
      abbruch?.('oap');
    },
    projektdateiAnlegen: async (meta) => {
      const { ds, projekt } = get();
      const ablage = ablageVon(get(), projekt);
      if (!ds || !projekt || !ablage) throw new Error('Kein Projektordner zugeordnet.');
      if (get().oapFehler) throw new Error('Die vorhandene Projektdatei ist gerade nicht lesbar – es wird keine zweite angelegt.');
      const root = verbinde(ablage.root, ablage.pfad);
      const pfad = projektdateiPfad(get().oapVorlage, { nummer: meta.projektcode || projekt.ordner, kurzname: meta.kurzname, vorhaben: meta.vorhaben });
      if (!pfad) throw new Error('Kein Ort für neue Projektdateien eingestellt.');
      const p = createProject(meta.kurzname || meta.vorhaben || projekt.titel || projekt.ordner);
      p.meta = meta;
      // wie in ATLAS (Projektordner): jede neue Projektdatei trägt eine Kopie des Namensschemas des Büros
      p.namensschema = wirksamesNamensschema(undefined, get().namensschemaBuero);
      if (!(await projektdateiAnlegen(ds.projektordner, root, pfad, p, APP_NAMEN.formulare.name))) throw new Error(`${pfad}: Dort liegt schon eine Datei – bitte in den Projektdaten auswählen.`);
      log.info(`Projektdatei angelegt: ${pfad}`);
      set({ stammdatenDialog: null, meldung: { art: 'ok', text: `Projektdatei angelegt: ${pfad}` } });
      get().ordnerNeuLesen();
      await get().oapLaden();
      const weiter = nachAnlegen;
      nachAnlegen = null;
      beiAbbruch = null;
      if (weiter) await weiter();
    },
    projektordnerZuordnen: (grund, danach, abgebrochen) => {
      if (!get().projekt) return;
      nachAnlegen = danach ?? null;
      beiAbbruch = abgebrochen ?? null;
      set({ ordnerDialog: { grund } });
    },
    ordnerNeuLesen: () => set((s) => ({ ordnerStand: s.ordnerStand + 1 })),
    oapAuffrischen: async () => {
      const { ds, oap: o } = get();
      if (!ds || !get().projekt) return;
      if (!o || o === 'fehlt') return get().oapLaden();
      const ordner = o.pfad.includes('/') ? o.pfad.slice(0, o.pfad.lastIndexOf('/')) : '';
      try {
        const name = o.pfad.slice(ordner ? ordner.length + 1 : 0).toLowerCase();
        const e = (await ds.liste(ordner ? verbinde(o.root, ordner) : o.root, 1)).find((x) => x.pfad.toLowerCase() === name);
        if (!e || e.groesse !== o.stand.groesse || (e.geaendert ?? 0) !== o.stand.geaendert) await get().oapLaden();
      } catch {
        await get().oapLaden();
      }
    },
    ordnerDialogSchliessen: () => {
      const abbruch = nachAnlegen ? beiAbbruch : null;
      nachAnlegen = null;
      beiAbbruch = null;
      set({ ordnerDialog: null });
      abbruch?.('ordner');
    },
    projektordnerWaehlen: async (pfad) => {
      const projekt = get().projekt;
      if (!projekt) return;
      const projekte = get().projekte;
      const mit = (alt: Record<string, string>) => mitZuordnung(alt, projekt, projekte, pfad);
      const sofort = mit(get().ordnerWahl);
      set({ ordnerWahl: sofort, ordnerDialog: null, oap: null, oapFehler: null });
      let nichtGemerkt: unknown;
      try {
        // nur die eigene Zuordnung in den frisch gelesenen Stand – die der anderen Rechner bleiben
        await formulareKonfigAendern((roh) => ({ ...roh, ordnerWahl: mit(zuordnungenAus(roh.ordnerWahl)) }));
        log.info(`${projekt.ordner}: Projektordner ${pfad} zugeordnet`);
      } catch (e) {
        // die Zuordnung gilt trotzdem bis zum Beenden
        set({ ordnerWahl: sofort });
        nichtGemerkt = e;
      }
      await nachZuordnen(projekt);
      if (nichtGemerkt) fehler(`Zuordnung des Projektordners zu ${projekt.ordner} nicht gespeichert – sie gilt nur bis zum Beenden`, nichtGemerkt);
    },
    projektordnerAnlegen: async (stammordner, name) => {
      const { ds, projekt } = get();
      if (!ds || !projekt) return;
      const sauber = sichererDateiname(name);
      if (!sauber) throw new Error('Bitte einen Namen für den Ordner angeben.');
      if (!(await ds.projektordner.ordnerAnlegen(stammordner, sauber))) throw new Error(`${sauber}: Den Ordner gibt es schon – bitte „Vorhandenen Ordner wählen …“.`);
      log.info(`${projekt.ordner}: Projektordner angelegt: ${verbinde(stammordner, sauber)}`);
      await get().ablageLaden();
      get().ordnerNeuLesen();
      await get().projektordnerWaehlen(verbinde(stammordner, sauber));
    },
    namensschemaNeuLesen: async () => {
      try {
        const roh = ((await konfigLesen('allgemein')) ?? {}) as Record<string, unknown>;
        if (JSON.stringify(roh.namensschema ?? null) !== JSON.stringify(get().namensschemaBuero)) set({ namensschemaBuero: roh.namensschema ?? null });
      } catch {
        // gemeinsame Einstellungen nicht lesbar: der bisherige Stand gilt weiter
      }
    },
    gemeinsamLaden: async () => {
      try {
        const offen = await formulareKonfigNeuLaden();
        if (offen && !abweichungGemeldet) {
          abweichungGemeldet = true;
          set({ meldung: { art: 'info', text: `${anzahl(offen, 'Einstellung', 'Einstellungen')} dieses Rechners ${offen === 1 ? 'weicht' : 'weichen'} von den gemeinsamen ab – bitte unter Datei › Einstellungen › Allgemein entscheiden. Bis dahin gelten die gemeinsamen.` } });
        }
        const roh = ((await konfigLesen('allgemein')) ?? {}) as Record<string, unknown>;
        if (JSON.stringify(roh.namensschema ?? null) !== JSON.stringify(get().namensschemaBuero)) set({ namensschemaBuero: roh.namensschema ?? null });
        const projekte = Array.isArray(roh.projekte) ? roh.projekte.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
        // Stammordner: gemeinsam; gibt es dort noch keine, die bisherigen dieser App übernehmen
        // (einmalig: danach gilt die gemeinsame Liste, auch leer – sonst kehrte ein zentral entfernter Ordner zurück)
        if (projekte.length || stammordnerGeteilt()) {
          if (projekte.length) stammordnerGeteiltMerken();
          if (projekte.join('\n') !== get().ablageordner.join('\n')) {
            set({ ablageordner: projekte });
            await get().ablageLaden();
          }
        } else if (get().ablageordner.length) {
          const eigene = get().ablageordner;
          // unter der Sperre noch einmal: inzwischen kann ein anderer Rechner welche eingetragen haben
          await allgemeinAendern((a) => (a.projekte.length ? {} : { projekte: eigene }));
          stammordnerGeteiltMerken();
        }
        // Ort neuer Projektdateien: gemeinsam; der frühere eigene ist dann schon übernommen (bueroUebernahme.ts)
        set({ oapVorlage: (typeof roh.oapPfad === 'string' && roh.oapPfad.trim()) || (alterWert('oapPfad') as string | undefined) || VORGABE_OAP_PFAD });
      } catch (e) {
        log.warn(`Gemeinsame Einstellungen nicht lesbar: ${fehlertext(e)}`);
      }
    },
    oapUebernehmen: (angaben) => {
      const o = get().oap;
      if (!o || o === 'fehlt') return;
      const werte = angabenAus(o.inhalt.meta);
      const neu: KartenWert[] = [];
      const k = get().karte;
      for (const a of angaben) {
        const ziel = IN_PROJEKTKARTE[a];
        if (ziel && werte.has(a) && k && pkEintrag(k.karte, ziel.gruppe, ziel.id)) neu.push({ gruppe: ziel.gruppe, id: ziel.id, wert: werte.get(a)! });
      }
      get().karteMehrere(neu, 'Aus der Projektdatei übernommen');
    },
    oapEintragen: async (angaben) => {
      const { karte: k, projekt } = get();
      if (!k || !projekt) return;
      const werte = new Map<Angabe, string>();
      for (const a of angaben) {
        const ziel = IN_PROJEKTKARTE[a];
        if (ziel && pkEintrag(k.karte, ziel.gruppe, ziel.id)) werte.set(a, karteText(k, ziel.gruppe, ziel.id));
      }
      try {
        const text = await inProjektdatei(projekt, werte);
        if (text) set({ meldung: { art: 'ok', text } });
      } catch (e) {
        fehler('Nicht in die Projektdatei eingetragen', e);
      }
    },

    adressbuchLaden: async () => {
      const { ds, projekte } = get();
      if (!ds || get().adressbuchLaeuft) return;
      const gesammelt: Adresse[] = [];
      set({ adressbuchLaeuft: { fertig: 0, gesamt: projekte.length } });
      try {
        for (const [i, p] of projekte.entries()) {
          try {
            const pk = await ds.projektkarteLesen(p.root, `${p.ordner}/sj_prokarte.sdb`);
            if (pk) gesammelt.push(...adressenAusKarte(p.ordner, pk));
          } catch {
            // eine unlesbare Projektkarte überspringen
          }
          set({ adressbuchLaeuft: { fertig: i + 1, gesamt: projekte.length } });
        }
        const karten = { adressen: zusammenfuehren(gesammelt), stand: Date.now() };
        schreiben(ADRESSBUCH, karten);
        set({ adressbuchKarten: karten, adressbuch: wirksamesAdressbuch(karten, get().eigeneAdressen) });
        log.info(`Adressbuch: ${karten.adressen.length} Adressen aus ${projekte.length} Projekten`);
      } finally {
        set({ adressbuchLaeuft: null });
      }
    },

    adressbuchErgaenzen: (adressen) => {
      const alt = get().adressbuchKarten?.adressen ?? [];
      const neu = adressen.filter((a) => !alt.some((x) => x.schluessel === a.schluessel));
      if (!neu.length) return;
      const karten = { adressen: zusammenfuehren([...alt, ...neu]), stand: get().adressbuchKarten?.stand ?? Date.now() };
      schreiben(ADRESSBUCH, karten);
      set({ adressbuchKarten: karten, adressbuch: wirksamesAdressbuch(karten, get().eigeneAdressen) });
    },

    eigeneAdresseSpeichern: async (a) => {
      const neu = { ...a, geaendert: Date.now() };
      await eigeneAendern((liste) => [...liste.filter((x) => x.schluessel !== a.schluessel), neu]);
    },
    eigeneAdresseEntfernen: async (schluessel) => {
      await eigeneAendern((liste) => liste.filter((x) => x.schluessel !== schluessel));
    },

    projektdatenLaden: async () => {
      const { ds, projekt } = get();
      const ablage = ablageVon(get(), projekt);
      if (!ds || !projekt || !ablage) return;
      const root = verbinde(ablage.root, ablage.pfad);
      try {
        const eintraege = await ds.liste(verbinde(root, 'Organisation'), 1).catch(() => []);
        const kandidaten = eintraege.filter((e) => !e.ordner && /projektdaten.*\.xlsx$/i.test(e.pfad) && !e.pfad.startsWith('~$'));
        const datei = kandidaten.find((e) => e.pfad.toLowerCase().startsWith(projekt.ordner.toLowerCase())) ?? kandidaten[0];
        if (!datei) {
          if (get().projekt === projekt) set({ projektdaten: 'fehlt' });
          return;
        }
        const pfad = `Organisation/${datei.pfad}`;
        const bytes = await ds.lies(root, pfad);
        if (!bytes) throw new Error('nicht lesbar');
        const inOffice = await ds.inOffice(root, pfad).catch(() => false);
        if (get().projekt === projekt) set({ projektdaten: { root, pfad, bytes, eintraege: projektdatenLesen(xlsxLesen(bytes)), inOffice } });
      } catch (e) {
        log.warn(`Projektdaten.xlsx von ${projekt.ordner} nicht lesbar: ${fehlertext(e)}`);
        if (get().projekt === projekt) set({ projektdaten: 'fehlt' });
      }
    },

    projektdatenUebernehmen: (angaben) => {
      const pd = get().projektdaten;
      if (!pd || pd === 'fehlt') return;
      const werte: KartenWert[] = [];
      for (const a of angaben) {
        const ziel = IN_PROJEKTKARTE[a];
        const e = pd.eintraege.find((x) => x.angabe === a);
        if (ziel && e) werte.push({ gruppe: ziel.gruppe, id: ziel.id, wert: e.wert });
      }
      get().karteMehrere(werte, 'Aus Projektdaten.xlsx übernommen');
    },

    profilSetzen: (schluessel, profil) => {
      const e = profil && abweichung(vorgabeFuer(schluessel), profil);
      void bueroAendern(mitEintrag('profile', schluessel, e && !abweichungLeer(e) ? e : undefined), 'Gliederung des Formulars');
    },
    profilKopieren: (von, nach) => {
      const e = get().profile[von];
      if (!e || von === nach || get().profile[nach]) return;
      void bueroAendern(mitEintrag('profile', nach, structuredClone(e)), 'Gliederung des Formulars');
    },
    eigenesVerwerfen: (schluessel, eintrag) => {
      const e = get().profile[schluessel];
      if (!e) return;
      const n = ohneEigenes(e, eintrag);
      void bueroAendern(mitEintrag('profile', schluessel, abweichungLeer(n) ? undefined : n), 'Gliederung des Formulars');
    },

    setDateiEntwurf: (wert, fuer) => {
      const d = fuer ?? get().datei;
      if (!d) return;
      const k = dateiSchluessel(d);
      if (wert === null || wert === undefined ? !(k in get().dateiEntwuerfe) : get().dateiEntwuerfe[k] === wert) return;
      const entwuerfe = { ...get().dateiEntwuerfe };
      if (wert === null || wert === undefined) delete entwuerfe[k];
      else entwuerfe[k] = wert;
      set({ dateiEntwuerfe: entwuerfe });
    },

    karteSpeichern: () =>
      vorgang(async () => {
        // läuft schon ein Speichern: abwarten, dann den Rest – parallel schickten beide dieselben Änderungen mit veraltetem „alt“
        const gewartet = !!laufendKarte;
        while (laufendKarte) await laufendKarte;
        const k = get().karte;
        if (k && !karteGeaendert(k)) {
          if (!gewartet) set({ meldung: gespeichertMeldung('Gespeichert – keine Änderungen') });
          return;
        }
        const lauf = karteSchreiben();
        laufendKarte = lauf;
        try {
          await lauf;
        } finally {
          if (laufendKarte === lauf) laufendKarte = null;
        }
      }),
  };
});

/** von Hand zugeordnete Ordner als AblageOrdner – je Pfad dasselbe Objekt (stabil für Selektoren) */
const gewaehlteOrdner = new Map<string, AblageOrdner>();

/** Echter Projektordner des gewählten FORMA-Projekts (über das Kürzel bzw. von Hand zugeordnet) */
export function ablageVon(s: Pick<FormulareState, 'ablage' | 'ordnerWahl'>, p: Projekt | null): AblageOrdner | null {
  if (!p) return null;
  const gewaehlt = s.ordnerWahl[projektSchluessel(p)] ?? s.ordnerWahl[p.ordner];
  if (gewaehlt) {
    let a = gewaehlteOrdner.get(gewaehlt);
    if (!a) {
      const name = ordnerName(gewaehlt);
      const root = gewaehlt.replace(/[\\/]+$/, '').slice(0, -name.length).replace(/[\\/]+$/, '') || gewaehlt;
      a = { root, pfad: name, name };
      gewaehlteOrdner.set(gewaehlt, a);
    }
    return a;
  }
  return zuordnen(p.ordner, s.ablage);
}

/** Schlüssel der eigenen Ansicht der Projektkarte (je Benutzer, für alle Projekte) */
export const KARTEN_ANSICHT = 'formulare:ansicht:projektkarte';

const TEXTARTEN = new Set(['text', 'mehrzeilig']);
const WAHLARTEN = new Set(['auswahl', 'optionen']);

/** Lassen sich zwei Einträge der Projektkarte verknüpfen? Text mit Text, Auswahl mit Auswahl, Kästchen mit Kästchen */
export function kartenVerknuepfbar(a: Pick<PkEintragTyp, 'typ' | 'text' | 'titel'> | undefined, b: Pick<PkEintragTyp, 'typ' | 'text' | 'titel'> | undefined): boolean {
  if (!a || !b) return false;
  const [x, y] = [pkArt(a as PkEintragTyp), pkArt(b as PkEintragTyp)];
  return (TEXTARTEN.has(x) && TEXTARTEN.has(y)) || (WAHLARTEN.has(x) && WAHLARTEN.has(y)) || (x === 'kreuz' && y === 'kreuz');
}

/**
 * Werte für die mit einem Eintrag verknüpften Einträge (Verknüpfungen der eigenen Ansicht): Text in Text (einzeilig ohne
 * Zeilenumbrüche); Auswahl und Optionen über den Text der Möglichkeit (fehlt er im Ziel, bleibt es unverändert);
 * Kästchen in Kästchen.
 */
function verknuepfteWerte(k: OffeneKarte, gruppe: number, id: number, wert: PkWert): KartenWert[] {
  const quelle = pkEintrag(k.karte, gruppe, id);
  if (!quelle) return [];
  const qArt = pkArt(quelle);
  return verknuepfteFelder(ansichtLesen(KARTEN_ANSICHT), pkSchluessel(gruppe, id)).flatMap((v) => {
    const [g, i] = v.split(':').map(Number);
    const ziel = pkEintrag(k.karte, g, i);
    if (!ziel) return [];
    const zArt = pkArt(ziel);
    if (TEXTARTEN.has(qArt) && TEXTARTEN.has(zArt)) return [{ gruppe: g, id: i, wert: zArt === 'text' && typeof wert === 'string' ? wert.replace(/\s*\r?\n\s*/g, ' ') : wert }];
    if (WAHLARTEN.has(qArt) && WAHLARTEN.has(zArt)) {
      if (wert === null) return [{ gruppe: g, id: i, wert: null }];
      const text = typeof wert === 'number' ? pkMoeglichkeiten(quelle)[wert] : undefined;
      const n = text ? pkMoeglichkeiten(ziel).indexOf(text) : -1;
      return n >= 0 ? [{ gruppe: g, id: i, wert: n }] : [];
    }
    return qArt === zArt ? [{ gruppe: g, id: i, wert }] : [];
  });
}

/** Angezeigte Pfade im echten Projektordner eines Projekts */
export const auswahlVon = (s: Pick<FormulareState, 'auswahl' | 'vorgabeAuswahl'>, p: Projekt | null) => (p && (s.auswahl[projektSchluessel(p)] ?? s.auswahl[p.ordner])) || s.vorgabeAuswahl;

/** zuletzt geschriebene Ansicht – geschrieben wird nur, wenn sich eine geändert hat (nicht bei jedem Tastendruck) */
let gespeichertZuletzt: Gespeichert | null = null;

useFormulare.subscribe((s) => {
  const z = gespeichertZuletzt;
  if (z && (Object.keys(z) as (keyof Gespeichert)[]).every((k) => z[k] === s[k])) return;
  const g: Gespeichert = {
    ansicht: s.ansicht,
    zoom: s.zoom,
    verlaufOffen: s.verlaufOffen,
    gliederungOffen: s.gliederungOffen,
    auswahl: s.auswahl,
    kartenFavoriten: s.kartenFavoriten,
    ordnerReihenfolge: s.ordnerReihenfolge,
    kartenAusgeblendet: s.kartenAusgeblendet,
    kartenEintraegeAusgeblendet: s.kartenEintraegeAusgeblendet,
  };
  gespeichertZuletzt = g;
  // Übriges bleibt stehen: frühere Büroeinstellungen dieses Rechners (Quelle der Übernahme, ältere Fassungen)
  schreiben(EINSTELLUNGEN, { ...lesen<Record<string, unknown>>(EINSTELLUNGEN, {}), ...g });
});

/** Wirksames Profil eines Formulars (Vorgabe + eigene Einstellungen) */
export const useProfil = (schluessel: string) => useFormulare((s) => profilFuer(s.profile, schluessel));

// Büroeinstellungen folgen dem gemeinsamen Speicher (eigene Änderungen sofort, fremde nach dem Lesen). Verglichen wird mit
// dem zuletzt Übernommenen, je Feld – Unverändertes behält sein Objekt.
let bueroZuletzt = bueroAus(formulareKonfigRoh());
formulareKonfigAbonnieren((roh) => {
  const neu = bueroAus(roh);
  const felder = (Object.keys(neu) as (keyof Bueroeinstellungen)[]).filter((k) => JSON.stringify(neu[k]) !== JSON.stringify(bueroZuletzt[k]));
  if (!felder.length) return;
  bueroZuletzt = { ...bueroZuletzt, ...Object.fromEntries(felder.map((k) => [k, neu[k]])) };
  const teil = Object.fromEntries(felder.map((k) => [k, neu[k]])) as Partial<Bueroeinstellungen>;
  const s = useFormulare.getState();
  useFormulare.setState({ ...teil, ...(teil.eigeneAdressen ? { adressbuch: wirksamesAdressbuch(s.adressbuchKarten, teil.eigeneAdressen) } : {}) });
  // vor der ersten Suche sucht der Start der App selbst
  if (teil.projektordner && gesucht) void s.projekteLaden();
  // der Ordner des geöffneten Projekts ist aus der Liste entfernt („Pfade und Benennung“): Projekt schließen, Eingaben bleiben als Entwurf
  const root = s.projekt?.root;
  if (root && teil.projektordner && s.projektordner.includes(root) && !teil.projektordner.includes(root)) void s.projektWaehlen(null);
});

// Speicherort der Einstellungen gewechselt (auch in einem anderen Fenster) bzw. Netzlaufwerk weg oder wieder da:
// gemeinsame Einstellungen (Adressbuch, Stammordner, Projektordner-Zuordnung) neu lesen
konfigNeuLesen(() => void useFormulare.getState().gemeinsamLaden());
// die zentralen Einstellungen haben gemeinsame Angaben geändert (z. B. den Ort neuer Projektdateien) – übernehmen, ohne
// eigene Werte zurückzuschreiben (das tut nur der erste Start in gemeinsamLaden)
konfigBeobachten('allgemein', () => {
  void konfigLesen('allgemein').then(
    (roh) => {
      const o = (roh ?? {}) as Record<string, unknown>;
      if (typeof o.oapPfad === 'string' && o.oapPfad.trim() && o.oapPfad.trim() !== useFormulare.getState().oapVorlage) useFormulare.setState({ oapVorlage: o.oapPfad.trim() });
      // Stammordner der Projekte (eingestellt auf „Pfade und Benennung“): übernehmen, nie zurückschreiben
      if (Array.isArray(o.projekte)) {
        const projekte = o.projekte.filter((x): x is string => typeof x === 'string' && !!x.trim());
        if (projekte.length) stammordnerGeteiltMerken();
        if (projekte.join('\n') !== useFormulare.getState().ablageordner.join('\n')) {
          useFormulare.setState({ ablageordner: projekte });
          void useFormulare.getState().ablageLaden();
        }
      }
    },
    () => undefined,
  );
});
