import type { ReactNode } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { APP_NAMEN } from '@core/appNamen';
import type { Beteiligter, ProjektStatus } from '@core/model';
import { anschriftEinzeilig, bebauungsplanText, flurText, LEISTUNGSPHASEN } from '@core/model';
import { zuletztMerken } from '@core/platform/konfig';
import { projekteAuflisten } from '@core/platform/projektordner';
import { saveBinaryFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { anRahmen, ZUR_APP } from '@core/platform/rahmen';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { StammdatenFelder } from '@core/ui/Stammdaten';
import { Flaeche, Karte } from '@core/ui/Karte';
import { Symbol } from '@core/ui/Symbol';
import type { Dateisystem } from '../dateisystem';
import { hatDateisystem, SpeicherDateisystem, tauriDateisystem, verbinde, waehleOrdner } from '../dateisystem';
import { ausOrdnername, naechsteNummer, nummerPasst } from '../nummer';
import type { Ergebnis, Plan } from '../plan';
import { ausfuehren, nichtVorausgewaehlt, ohne, planen, tutEtwas, zielordnerVorhanden } from '../plan';
import type { GeladenerOrdner, GeladenesProjekt } from '../projekt';
import { beteiligteSammeln, projektEinlesen } from '../projekt';
import type { Stammdaten } from '../stammdaten';
import { bereinigt, formularMeta, leereStammdaten, stammAusMeta } from '../stammdaten';
import { useOrdner } from '../store';
import { aktivePresets } from '../struktur';
import { ErgebnisAnzeige, PlanMeldungen, PlanTabelle, PresetAuswahl, VorlagenordnerZeile } from './gemeinsam';

const log = logger('assistent');

type Modus = 'neu' | 'ergaenzen';
type SchrittId = 'stammdaten' | 'grundstueck' | 'bauherr' | 'umfang' | 'beteiligte' | 'vorlagen' | 'ausfuehren';

const ANGABEN: { id: SchrittId; label: string }[] = [
  { id: 'stammdaten', label: 'Stammdaten' },
  { id: 'grundstueck', label: 'Grundstück' },
  { id: 'bauherr', label: 'Bauherr' },
  { id: 'umfang', label: 'Umfang' },
  { id: 'beteiligte', label: 'Beteiligte' },
  { id: 'vorlagen', label: 'Vorlagen' },
];
/** Assistent (nur für ein neues Projekt): Schritt für Schritt, zum Schluss „Anlegen“ */
const SCHRITTE: { id: SchrittId; label: string }[] = [...ANGABEN, { id: 'ausfuehren', label: 'Anlegen' }];
/** Abgleich eines bestehenden Projekts: Reiter, vorne die Übersicht (was fehlt, was sich ändert) – alle frei wählbar */
const REITER: { id: SchrittId; label: string }[] = [{ id: 'ausfuehren', label: 'Übersicht' }, ...ANGABEN];

/** Desktop: Projektordner einlesen (`fs` ersetzt das Dateisystem des Desktops, etwa in Tests) */
export async function ladeProjektordner(pfad: string, fs: Dateisystem = tauriDateisystem): Promise<GeladenerOrdner> {
  const name =
    pfad
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? pfad;
  return { pfad, name, eintraege: await fs.liste(pfad, 12), lies: (p) => fs.lies(pfad, p) };
}

/** Auftrag aus einer anderen App (Rahmen-App): neues Projekt anlegen und danach dorthin zurück */
export interface Auftrag {
  /** Kennung der App, aus der der Auftrag kommt (null = vom Rahmen selbst) */
  von: string | null;
  vonName?: string;
  /** die App öffnet das neue Projekt selbst */
  kannOeffnen?: boolean;
}

/** so lange lässt sich der geleerte Entwurf nach dem Anlegen wiederherstellen */
const RUECKGAENGIG_MS = 10_000;

/** „1 Datei“, „2 Dateien“ */
const anzahlDateien = (n: number) => `${n} ${n === 1 ? 'Datei' : 'Dateien'}`;

/**
 * Satz zur Projektdatei je Lage: neu angelegt, auf dem Desktop gezielt ergänzt, nicht lesbar (bleibt unverändert); im
 * Browser (ZIP) kein Satz zum Ergänzen
 */
function projektdateiSatz(modus: Modus | null, desktop: boolean, neu: boolean, nichtLesbar = false): string {
  if (neu) return 'Die Projektdatei wird neu angelegt.';
  if (nichtLesbar) return 'Die Projektdatei ist nicht lesbar und bleibt unverändert – die Stammdaten werden nicht gespeichert.';
  if (modus === 'ergaenzen' && desktop) return 'Die Projektdatei wird gezielt ergänzt (vorher gesichert).';
  return '';
}

/** Meldungen, die an einem Feld stehen, mit dem Index des Felds in den Stammdaten (Nummer, Kurzname) und dem Kurznamen für „Noch offen“ */
const AM_FELD: Record<string, { feld: number; kurz: string }> = {
  'Die Projektnummer fehlt.': { feld: 0, kurz: 'Projektnummer' },
  'Der Kurzname fehlt.': { feld: 1, kurz: 'Kurzname' },
};
/** „Noch offen: …“ – kurz; was nicht an einem Feld steht, betrifft den Ordnernamen (die Meldung steht darüber) */
const offenKurz = (f: string) => AM_FELD[f]?.kurz ?? (f.endsWith('…') ? f : 'Ordnername (siehe Meldung)');

/** Felder der Stammdaten, die gegenüber `basis` geändert sind (mit dem neuen Wert) – null, wenn nichts geändert ist */
function geaenderteAngaben(basis: Stammdaten | null, jetzt: Stammdaten | null): Partial<Stammdaten> | null {
  if (!basis || !jetzt) return null;
  const felder = ([...new Set([...Object.keys(basis), ...Object.keys(jetzt)])] as (keyof Stammdaten)[]).filter((k) => JSON.stringify(basis[k]) !== JSON.stringify(jetzt[k]));
  return felder.length ? (Object.fromEntries(felder.map((k) => [k, jetzt[k]])) as Partial<Stammdaten>) : null;
}

/** nur, was etwas tut (Neues anlegen, die Projektdatei ergänzen) */
const nurWasEtwasTut = (plan: Plan): Plan => ({ ...plan, schritte: plan.schritte.filter(tutEtwas) });

/**
 * Assistent und Abgleich: Ein **neues** Projekt legt der Assistent Schritt für Schritt an – Stammdaten, Umfang
 * (Leistungsphasen, Beteiligte) und Vorlagen, zum Schluss die Vorschau „Anlegen“. Ein **bestehendes** Projekt
 * (`abgleich`) gleicht dieselbe Ansicht mit Reitern ab: vorne die Übersicht, was im Projektordner fehlt und was sich in
 * der Projektdatei ändert, daneben die Angaben zum Nachtragen. Alles landet in der Projektdatei (.oap) des
 * Projektordners; fehlt sie, wird sie angelegt. Gelöscht wird nichts.
 */
export function AssistentView({
  sichtbar = true,
  abgleich,
  auftrag,
  onProjektOeffnen,
  onAbgeglichen,
  onOffen,
}: {
  /** ausgeblendet (andere Ansicht der App): bleibt eingehängt, damit Schritt und Eingaben erhalten bleiben – setzt aber keinen Fokus */
  sichtbar?: boolean;
  /** bestehendes Projekt abgleichen (statt ein neues anzulegen) */
  abgleich?: GeladenerOrdner | null;
  /** neues Projekt im Auftrag einer anderen App: danach zurück */
  auftrag?: Auftrag | null;
  /** ein Projekt in ATLAS öffnen (vollständiger Pfad) – das eben angelegte bzw. ein schon vorhandenes; `abgleichen`: gleich im Abgleich */
  onProjektOeffnen?: (pfad: string, abgleichen?: boolean) => void;
  /** das Projekt wurde abgeglichen (Ordner, Vorlagen, Projektdatei) – der Projektordner hat sich geändert */
  onAbgeglichen?: () => void;
  /**
   * meldet, was im Assistenten noch nicht angelegt ist und bei einem Neustart verloren ginge (z. B. „die geänderten
   * Angaben zu ‚X‘“), sonst null – damit „Projekte“ in der Titelleiste vorher fragen kann
   */
  onOffen?: (was: string | null) => void;
}) {
  const desktop = hatDateisystem();
  const { stamm: entwurf, struktur, stammordner, vorlagen, allgemein, setStamm, setStammordner, neuesProjekt } = useOrdner();
  const modus: Modus = abgleich ? 'ergaenzen' : 'neu';
  const schritte = abgleich ? REITER : SCHRITTE;
  const [schritt, setSchritt] = useState<SchrittId>(abgleich ? 'ausfuehren' : 'stammdaten');
  /** zurück zur App, aus der der Auftrag kam */
  const zurueckZu = auftrag?.von && auftrag.vonName ? { id: auftrag.von, name: auftrag.vonName, oeffnen: !!auftrag.kannOeffnen } : null;
  const zurueck = (ordner?: string) => zurueckZu && anRahmen({ typ: ZUR_APP, an: zurueckZu.id, ...(ordner ? { ordner } : {}) });
  const [ordner, setOrdner] = useState<GeladenerOrdner | null>(abgleich ?? null);
  const [geladen, setGeladen] = useState<GeladenesProjekt | null>(null);
  const [stammE, setStammE] = useState<Stammdaten | null>(null);
  /** Stammdaten beim Ergänzen so, wie sie gelesen wurden – zum Erkennen eigener, noch nicht angelegter Änderungen */
  const [stammEBasis, setStammEBasis] = useState<Stammdaten | null>(null);
  const [projekte, setProjekte] = useState<string[]>([]);
  const [abgewaehlt, setAbgewaehlt] = useState<Set<string>>(new Set());
  const [nurNeu, setNurNeu] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const [ergebnis, setErgebnis] = useState<{ ordner: string; liste: Ergebnis[] } | null>(null);
  /** neues Projekt erfolgreich angelegt: Abschlussseite; der Entwurf ist geleert und lässt sich kurz wiederherstellen */
  const [abschluss, setAbschluss] = useState<{ ordner: string; pfad: string; liste: Ergebnis[]; entwurf: Stammdaten; rueckgaengig: boolean } | null>(null);
  /** hochgezählt, um die Projektordner neu aufzulisten (nach dem Anlegen, beim Neubeginn) */
  const [auflistung, setAuflistung] = useState(0);
  /** die Liste der Projektordner ist aktuell – erst dann taugt der Nummernvorschlag zum Vorbelegen */
  const namenAktuell = useRef(false);
  /** Ordnernamen aller Stammordner – für den Nummernvorschlag */
  const [alleNamen, setAlleNamen] = useState<string[]>([]);
  /** Projektnummer beim neuen Projekt schon einmal vorausgefüllt (danach nicht mehr überschreiben) */
  const [vorbelegt, setVorbelegt] = useState(false);
  /** „Weiter“ trotz offener Angaben gedrückt: Meldungen an den Feldern zeigen */
  const [versucht, setVersucht] = useState(false);
  const [beteiligtVorschlaege, setBeteiligtVorschlaege] = useState<Beteiligter[] | null>(null);
  const weiterKnopf = useRef<HTMLButtonElement>(null);
  /** besuchte Schritte – nur sie gelten in der Schrittleiste als erledigt */
  const [besucht, setBesucht] = useState<Set<SchrittId>>(() => new Set(abgleich ? REITER.map((r) => r.id) : ['stammdaten']));
  const bereich = useRef<HTMLDivElement>(null);
  /** Schritt, für den der Fokus schon gesetzt ist (nur einmal je Schrittwechsel) */
  const fokusBei = useRef<string | null>(null);

  // Projektordner im Stammordner: gibt es den Ordner des neuen Projekts schon?
  useEffect(() => {
    if (!desktop || !stammordner) return setProjekte([]);
    let aktuell = true;
    tauriDateisystem.liste(stammordner, 1).then(
      (l) =>
        aktuell &&
        setProjekte(
          l
            .filter((e) => e.ordner)
            .map((e) => e.pfad)
            .sort((a, b) => b.localeCompare(a, 'de', { numeric: true })),
        ),
      (e) => aktuell && setFehler(`Stammordner: ${e instanceof Error ? e.message : String(e)}`),
    );
    return () => {
      aktuell = false;
    };
  }, [desktop, stammordner, ergebnis, auflistung]);

  // Nummernvorschlag aus den Ordnern ALLER Stammordner (auch Archiv, Akquise …)
  const stammordnerSchluessel = allgemein.projekte.join('|');
  useEffect(() => {
    if (!desktop || !allgemein.projekte.length) return setAlleNamen([]);
    let aktuell = true;
    // auch Projekte in Gruppen-, Akquise- und Archivordnern zählen mit
    void projekteAuflisten(tauriDateisystem, allgemein.projekte).then(
      (r) => {
        if (!aktuell) return;
        namenAktuell.current = true;
        setAlleNamen(r.projekte.map((p) => p.name));
      },
      () => aktuell && setAlleNamen([]),
    );
    return () => {
      aktuell = false;
    };
  }, [desktop, stammordnerSchluessel, ergebnis, auflistung]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Projektordner frisch auflisten – die eben vergebene Nummer (hier oder bei Kollegen) zählt dann mit */
  const neuAuflisten = () => {
    namenAktuell.current = false;
    setAlleNamen([]);
    setAuflistung((n) => n + 1);
  };

  // Beteiligte früherer Projekte als Vorschläge (im Hintergrund, sobald die Beteiligten dran sind)
  useEffect(() => {
    if (schritt !== 'beteiligte' || beteiligtVorschlaege || !desktop || !allgemein.projekte.length) return;
    let aktuell = true;
    void beteiligteSammeln(tauriDateisystem, allgemein.projekte).then(
      (l) => aktuell && setBeteiligtVorschlaege(l),
      () => aktuell && setBeteiligtVorschlaege([]),
    );
    return () => {
      aktuell = false;
    };
  }, [schritt, desktop, stammordnerSchluessel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Abgleich: ATLAS hat den Projektordner neu gelesen (Projektbrowser, „fehlende Ordner anlegen“ unter „Ordner prüfen“) –
  // die Übersicht zeigt den neuen Stand; eingegebene Angaben bleiben (die Projektdatei wird nur beim Wechsel des Ordners neu gelesen)
  useEffect(() => {
    if (abgleich) setOrdner((alt) => (alt && alt.pfad === abgleich.pfad && alt.name === abgleich.name ? { ...alt, eintraege: abgleich.eintraege } : abgleich));
  }, [abgleich]);

  const stammERef = useRef(stammE);
  stammERef.current = stammE;
  const stammEBasisRef = useRef(stammEBasis);
  stammEBasisRef.current = stammEBasis;
  /** Stammdaten eines gelesenen Projekts – ohne Projektdatei Nummer und Kurzname aus dem Ordnernamen als Vorschlag */
  const basisAus = (g: GeladenesProjekt, ordnerName: string): Stammdaten => {
    if (!g.angaben) return { ...leereStammdaten(), ...ausOrdnername(struktur.ordnername, ordnerName), bearbeiter: entwurf.bearbeiter };
    const { angelegt: _a, struktur: _s, dateischema: _d, ...stamm } = g.angaben;
    return stamm;
  };

  // bestehendes Projekt: Projektdatei (oder alte projekt.json) lesen
  const ordnerSchluessel = ordner ? `${ordner.pfad}|${ordner.name}` : '';
  useEffect(() => {
    setGeladen(null);
    setStammE(null);
    setStammEBasis(null);
    setAbgewaehlt(new Set());
    if (!ordner) return;
    let aktuell = true;
    projektEinlesen(ordner).then(
      (g) => {
        if (!aktuell) return;
        const basis = basisAus(g, ordner.name);
        setGeladen(g);
        setStammE(basis);
        setStammEBasis(basis);
      },
      (e) => aktuell && setFehler(`Der Projektordner ließ sich nicht lesen: ${e instanceof Error ? e.message : String(e)}`),
    );
    return () => {
      aktuell = false;
    };
  }, [ordnerSchluessel]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * nach dem Abgleich die Projektdatei neu lesen. Stehen die Angaben `gespeichert` in ihr, gilt der neue Stand; Angaben,
   * die nicht hineinkamen (Schreiben gescheitert, Schritt abgewählt) bzw. erst danach eingetippt wurden, bleiben im
   * Formular und werden auf den neuen Stand gesetzt. Lässt sich die Datei gerade nicht lesen, bleibt mit offenen Angaben
   * alles, wie es ist.
   */
  const nachAbgleichLesen = async (o: GeladenerOrdner, gespeichert: Stammdaten | null) => {
    const g = await projektEinlesen(o);
    const offen = geaenderteAngaben(gespeichert ?? stammEBasisRef.current, stammERef.current);
    if (offen && (g.quelle.fehler || (!g.projektdatei && geladen?.projektdatei))) return;
    const basis = basisAus(g, o.name);
    setGeladen(g);
    setStammEBasis(basis);
    setStammE({ ...basis, ...offen });
  };

  const stamm = modus === 'ergaenzen' ? stammE : entwurf;
  // Was ginge bei einem Neustart des Assistenten verloren? Der Entwurf eines neuen Projekts nicht (er liegt im Store),
  // wohl aber geänderte Angaben beim Ergänzen und im letzten Schritt („Anlegen“ bzw. „Ergänzen“) abgewählte Einträge –
  // benannt wie in der Oberfläche
  const stammOffen = modus === 'ergaenzen' && !!geaenderteAngaben(stammEBasis, stammE);
  const nichtAngelegt = useMemo(() => {
    if (abschluss) return null;
    const teile: string[] = [];
    if (stammOffen) teile.push(`die geänderten Angaben zu „${ordner?.name ?? ''}“`);
    if (abgewaehlt.size) teile.push(`${abgewaehlt.size} unter „${modus === 'ergaenzen' ? 'Übersicht' : 'Anlegen'}“ ${abgewaehlt.size === 1 ? 'abgewählter Eintrag' : 'abgewählte Einträge'}`);
    return teile.length ? teile.join(' und ') : null;
  }, [modus, abschluss, stammOffen, abgewaehlt, ordner?.name]);
  const onOffenRef = useRef(onOffen);
  onOffenRef.current = onOffen;
  useEffect(() => {
    onOffenRef.current?.(nichtAngelegt);
  }, [nichtAngelegt]);
  // abgebaut (Neustart über den key): nichts mehr offen
  useEffect(() => () => onOffenRef.current?.(null), []);
  const aendereStamm = (patch: Partial<Stammdaten>) => {
    if (modus === 'ergaenzen') setStammE((s) => (s ? { ...s, ...patch } : s));
    else setStamm(patch);
  };

  // neues Projekt: gibt es den Ordner im Stammordner schon? Dann nicht hineinlegen, sondern das Projekt ergänzen
  const neuerName = useMemo(() => (modus === 'neu' ? planen(entwurf, struktur, []).ordner : ''), [modus, entwurf, struktur]);
  const gibtEsSchon = modus === 'neu' && !!neuerName && projekte.some((p) => p.toLowerCase() === neuerName.toLowerCase());

  const jahr = geladen?.angaben && /^\d{4}/.test(geladen.angaben.angelegt) ? Number(geladen.angaben.angelegt.slice(0, 4)) : undefined;
  const plan = useMemo(() => {
    if (!stamm) return null;
    if (modus === 'ergaenzen') {
      if (!ordner || !geladen) return null;
      return planen(stamm, struktur, vorlagen, ordner.eintraege, new Date(), {
        ordner: ordner.name,
        jahr,
        oapPfad: allgemein.oapPfad,
        namensschema: allgemein.namensschema,
        projektdatei: geladen.projektdatei,
        ...(ordner.pfad ? { ort: ordner.pfad } : {}),
      });
    }
    return planen(stamm, struktur, vorlagen, [], new Date(), { oapPfad: allgemein.oapPfad, namensschema: allgemein.namensschema, ...(desktop && stammordner ? { ort: stammordner } : {}) });
  }, [modus, stamm, struktur, vorlagen, ordner, geladen, jahr, allgemein.oapPfad, allgemein.namensschema, desktop, stammordner]);
  const auszufuehren = useMemo(() => (plan ? nurWasEtwasTut(ohne(plan, abgewaehlt)) : null), [plan, abgewaehlt]);
  const offen = auszufuehren?.schritte ?? [];
  const vorschlag = useMemo(() => naechsteNummer(struktur.nummernschema, alleNamen), [struktur.nummernschema, alleNamen]);
  // neues Projekt: den Vorschlag einmal ins Feld übernehmen (bleibt änderbar)
  useEffect(() => {
    if (vorbelegt || abschluss || modus !== 'neu' || !desktop || !namenAktuell.current || !alleNamen.length || entwurf.nummer.trim()) return;
    setStamm({ nummer: vorschlag });
    setVorbelegt(true);
  }, [vorbelegt, abschluss, modus, desktop, alleNamen, vorschlag]); // eslint-disable-line react-hooks/exhaustive-deps
  const nummerBeispiel = vorschlag;
  const nummerPruefen = (v: string) => (!v.trim() || nummerPasst(struktur.nummernschema, v) ? null : `Passt nicht zum Schema ${struktur.nummernschema} – erwartet z. B. ${nummerBeispiel}.`);

  /* ---------- Aktionen ---------- */

  /** neues Projekt: von vorn bei den Stammdaten (der Entwurf bleibt, „Leer beginnen“ auf der Startseite verwirft ihn) */
  const neuBeginnen = () => {
    setBesucht(new Set(['stammdaten']));
    setVorbelegt(false);
    setVersucht(false);
    setErgebnis(null);
    setFehler(null);
    setAbgewaehlt(new Set());
    setSchritt('stammdaten');
    neuAuflisten();
  };
  const stammWaehlen = async () => {
    const p = await waehleOrdner('Stammordner für Projekte wählen');
    if (p) setStammordner(p);
  };

  const umschalten = (pfad: string) =>
    setAbgewaehlt((alt) => {
      const neu = new Set(alt);
      if (!neu.delete(pfad)) neu.add(pfad);
      return neu;
    });

  // „Rückgängig“ für den geleerten Entwurf nur kurz anbieten
  useEffect(() => {
    if (!abschluss?.rueckgaengig) return;
    const t = setTimeout(() => setAbschluss((a) => (a ? { ...a, rueckgaengig: false } : a)), RUECKGAENGIG_MS);
    return () => clearTimeout(t);
  }, [abschluss?.rueckgaengig]);
  /** neues Projekt angelegt: Entwurf leeren, Abschlussseite zeigen – bei Fehlern einzelner Schritte bleibt alles stehen */
  const fertig = (ordnerName: string, pfad: string, liste: Ergebnis[]) => {
    if (liste.some((x) => x.status === 'fehler')) return setErgebnis({ ordner: pfad, liste });
    setAbschluss({ ordner: ordnerName, pfad, liste, entwurf, rueckgaengig: true });
    neuesProjekt();
  };
  /** Anlegen bzw. Abgleichen läuft – gegen einen zweiten Start, bevor der Knopf gesperrt ist */
  const gestartet = useRef(false);
  const naechstesProjekt = () => {
    setAbschluss(null);
    neuBeginnen();
  };

  /**
   * unmittelbar vor dem Anlegen: Trägt schon ein anderer Projektordner (gleich in welchem Stammordner) diese Nummer –
   * etwa von einem Kollegen, mit anderem Kurznamen? Liefert seinen Namen, sonst null. Ein nicht erreichbarer Stammordner
   * hält das Anlegen nicht auf (`projekteAuflisten` übergeht ihn).
   */
  const nummerSchonVergeben = async (): Promise<string | null> => {
    const nummer = entwurf.nummer.trim().toLowerCase();
    if (!nummer) return null;
    const { projekte: alle } = await projekteAuflisten(tauriDateisystem, [...new Set([stammordner, ...allgemein.projekte])]);
    return alle.find((p) => (ausOrdnername(struktur.ordnername, p.name).nummer ?? p.name.trim().split(/\s+/)[0]).toLowerCase() === nummer)?.name ?? null;
  };

  const ausfuehrenJetzt = async () => {
    // läuft schon (Doppelklick, solange noch geprüft wird)
    if (!auszufuehren || gestartet.current) return;
    gestartet.current = true;
    setFehler(null);
    setErgebnis(null);
    try {
      if (modus === 'neu') {
        if (desktop) {
          setLaeuft('Projektordner wird angelegt …');
          // frisch nachsehen: Ein Kollege kann den Ordner inzwischen angelegt haben (gleiche Nummer) – dann nichts hineinlegen
          const schonDa = await zielordnerVorhanden(tauriDateisystem, stammordner, auszufuehren.ordner);
          if (schonDa) {
            setProjekte((l) => (l.some((p) => p.toLowerCase() === schonDa.toLowerCase()) ? l : [schonDa, ...l]));
            setFehler(
              `Den Ordner „${schonDa}“ gibt es inzwischen im Stammordner – vermutlich hat ihn gerade jemand anderes angelegt. Es wurde nichts angelegt. Bitte die Projektnummer prüfen oder das vorhandene Projekt abgleichen.`,
            );
            return;
          }
          const gleicheNummer = await nummerSchonVergeben();
          if (
            gleicheNummer &&
            !(await bestaetigen(`Projektnummer ${entwurf.nummer.trim()} trotzdem verwenden?`, `Es gibt schon ein Projekt mit dieser Nummer: „${gleicheNummer}“.`, 'Trotzdem anlegen'))
          ) {
            neuAuflisten();
            return;
          }
          const liste = await ausfuehren(tauriDateisystem, stammordner, auszufuehren, { fortschritt: (i, n) => setLaeuft(`Projektordner wird angelegt … ${i} / ${n}`) });
          log.info(`Projektordner angelegt: ${auszufuehren.ordner}`, {
            angelegt: liste.filter((x) => x.status === 'angelegt').length,
            fehler: liste.filter((x) => x.status === 'fehler').length,
            presets: auszufuehren.presets,
          });
          neuAuflisten();
          fertig(auszufuehren.ordner, verbinde(stammordner, auszufuehren.ordner), liste);
          void zuletztMerken(verbinde(stammordner, auszufuehren.ordner), APP_NAMEN.ordner.name).catch(() => undefined);
        } else {
          setLaeuft('ZIP wird erstellt …');
          const fs = new SpeicherDateisystem();
          const liste = await ausfuehren(fs, '/zip', auszufuehren);
          const ok = await saveBinaryFile({ defaultName: `${auszufuehren.ordner}.zip`, data: fs.alsZip('/zip'), filterName: 'ZIP-Archiv', extension: 'zip', mime: 'application/zip' });
          if (ok) fertig(auszufuehren.ordner, '', liste);
        }
      } else if (ordner) {
        if (desktop && ordner.pfad) {
          setLaeuft('Projekt wird ergänzt …');
          const liste = await ausfuehren(tauriDateisystem, ordner.pfad, auszufuehren, { imProjektordner: true, fortschritt: (i, n) => setLaeuft(`Projekt wird ergänzt … ${i} / ${n}`) });
          log.info(`Projekt ergänzt: ${ordner.name}`, {
            angelegt: liste.filter((x) => x.status === 'angelegt').length,
            ergaenzt: liste.some((x) => x.status === 'ergaenzt'),
            fehler: liste.filter((x) => x.status === 'fehler').length,
          });
          setErgebnis({ ordner: ordner.pfad, liste });
          setAbgewaehlt(new Set());
          // neu einlesen, damit die Vorschau den neuen Stand zeigt – nicht gespeicherte Angaben bleiben stehen
          const frisch = { ...ordner, eintraege: await tauriDateisystem.liste(ordner.pfad, 12) };
          setOrdner(frisch);
          const oap = liste.find((x) => x.schritt.herkunft === 'projektdatei' && x.schritt.art === 'datei');
          const gespeichert = oap && (oap.status === 'angelegt' || oap.status === 'ergaenzt' || (oap.status === 'vorhanden' && !!oap.schritt.aenderung));
          await nachAbgleichLesen(frisch, gespeichert ? stamm : null);
          onAbgeglichen?.();
        } else {
          // Browser: nur Neues als ZIP – die vorhandene Projektdatei lässt sich hier nicht ändern
          setLaeuft('ZIP wird erstellt …');
          const fs = new SpeicherDateisystem();
          const nurNeues = { ...auszufuehren, schritte: auszufuehren.schritte.filter((s) => !s.vorhanden) };
          const liste = await ausfuehren(fs, '/zip', nurNeues, { imProjektordner: true });
          const ok = await saveBinaryFile({ defaultName: `${ordner.name} Ergänzung.zip`, data: fs.alsZip('/zip'), filterName: 'ZIP-Archiv', extension: 'zip', mime: 'application/zip' });
          if (ok) setErgebnis({ ordner: '', liste });
        }
      }
    } catch (e) {
      log.error('Ausführen fehlgeschlagen', e instanceof Error ? e.message : String(e));
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      gestartet.current = false;
      setLaeuft(null);
    }
  };

  /* ---------- Prüfen je Schritt ---------- */

  const stammFehler = !stamm ? ['Die Stammdaten werden gelesen …'] : modus === 'neu' ? (plan?.fehler ?? []) : stamm.nummer.trim() ? [] : ['Die Projektnummer fehlt.'];
  const kannWeiter = (id: SchrittId) => (id === 'stammdaten' ? !stammFehler.length : true);
  const index = schritte.findIndex((s) => s.id === schritt);
  // nur im Assistenten: Zurück und Weiter – im Abgleich sind die Reiter frei wählbar
  const naechster = abgleich ? undefined : schritte[index + 1];
  const voriger = abgleich ? undefined : schritte[index - 1];
  // ein Schritt ist erreichbar, wenn alle davor taugen – nach dem Anlegen (Abschlussseite) keiner mehr; im Abgleich jeder, sobald gelesen
  const erreichbar = (i: number) => !abschluss && (abgleich ? !!stamm : schritte.slice(0, i).every((s) => kannWeiter(s.id)));
  // warum ein Schritt gesperrt ist (als Hinweis an der Schrittleiste)
  const gesperrtGrund = abschluss ? 'Das Projekt ist angelegt – „Nächstes Projekt“ beginnt von vorn' : !stamm ? 'Die Stammdaten werden gelesen …' : 'Erst Projektnummer und Kurzname eintragen';

  /** ein Feld der Stammdaten fokussieren (0 = Projektnummer, 1 = Kurzname) */
  const feldFokussieren = (i: number) => bereich.current?.querySelectorAll<HTMLInputElement>('.sd-felder input')[i]?.focus();
  const geheZu = (id: SchrittId) => {
    setSchritt(id);
    setBesucht((b) => (b.has(id) ? b : new Set(b).add(id)));
  };
  /** Registerleiste des Abgleichs: ←/→ (ringsum), Pos1/Ende – wählt den Reiter sofort; ein gesperrter bekommt nur den
   *  Fokus (sein Grund steht im Namen), gewechselt wird nicht */
  const reiterTasten = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const knoepfe = [...ev.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const jetzt = knoepfe.indexOf(document.activeElement as HTMLButtonElement);
    const von = jetzt >= 0 ? jetzt : index;
    const n = schritte.length;
    let ziel: number | null = null;
    if (ev.key === 'ArrowRight') ziel = (von + 1) % n;
    else if (ev.key === 'ArrowLeft') ziel = (von - 1 + n) % n;
    else if (ev.key === 'Home') ziel = 0;
    else if (ev.key === 'End') ziel = n - 1;
    if (ziel === null) return;
    ev.preventDefault();
    if (erreichbar(ziel)) geheZu(schritte[ziel].id);
    knoepfe[ziel]?.focus();
  };
  const weiterGehen = () => {
    if (!naechster) return;
    if (!kannWeiter(schritt)) {
      setVersucht(true);
      // zum ersten Feld, an dem etwas fehlt
      const erstes = stammFehler.map((f) => AM_FELD[f]?.feld).find((x) => x !== undefined);
      if (erstes !== undefined) feldFokussieren(erstes);
      return;
    }
    setVersucht(false);
    geheZu(naechster.id);
  };

  // Fokus nach jedem Schrittwechsel: in den Stammdaten das erste offene Feld, sonst die Überschrift des Schritts
  // (nicht, solange der Assistent ausgeblendet ist – dann beim nächsten Wechsel)
  const idBasis = useId();
  const fokusZiel = `${schritt}${abschluss ? ':fertig' : ''}`;
  useEffect(() => {
    if (!fokusZiel) {
      fokusBei.current = null;
      return;
    }
    if (!sichtbar || fokusBei.current === fokusZiel || !bereich.current) return;
    // Abgleich: Registerleiste – der Fokus bleibt auf dem Reiter
    if (abgleich) {
      fokusBei.current = fokusZiel;
      return;
    }
    let ziel: HTMLElement | null | undefined;
    if (schritt === 'stammdaten' && !abschluss) {
      const felder = bereich.current.querySelectorAll<HTMLInputElement>('.sd-felder input');
      // die Stammdaten werden noch gelesen: später
      if (!felder.length) return;
      ziel = stamm?.nummer.trim() && felder[1] ? felder[1] : felder[0];
    } else ziel = bereich.current.closest('.karte')?.querySelector<HTMLElement>('.po-schritt-titel');
    if (!ziel) return;
    ziel.focus();
    fokusBei.current = fokusZiel;
  });
  // Strg+Enter = „Weiter“ – nach dem Übernehmen des Feldes, in dem der Fokus steht (Enter verlässt das Feld)
  const tasten = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || abgleich) return;
    e.preventDefault();
    setTimeout(() => weiterKnopf.current?.click(), 0);
  };
  const neueEintraege = (plan?.schritte ?? []).filter((x) => !x.vorhanden).map((x) => x.pfad);
  /** warum „Anlegen“ bzw. „Ergänzen“ gesperrt ist – null = es kann losgehen */
  const anlegenSperre = !plan
    ? null
    : plan.fehler.length
      ? `Noch offen: ${plan.fehler.map(offenKurz).join(', ')}`
      : modus === 'neu' && desktop && !stammordner
        ? 'Erst den Stammordner für Projekte wählen.'
        : modus === 'neu' && gibtEsSchon
          ? 'Den Projektordner gibt es schon – das Projekt abgleichen oder Nummer bzw. Kurzname ändern.'
          : !offen.length
            ? abgewaehlt.size
              ? 'Nichts anzulegen – alle neuen Einträge sind abgewählt.'
              : 'Nichts anzulegen – alles ist schon vorhanden.'
            : null;

  const nichtAutomatisch = useMemo(() => nichtVorausgewaehlt(struktur, vorlagen), [struktur, vorlagen]);
  const presetsAktiv = aktivePresets(struktur, stamm?.presets, nichtAutomatisch.keys()).presets;
  // Projektdatei vorhanden, aber nicht lesbar: Sie bleibt unverändert – die Stammdaten werden nicht gespeichert
  const oapNichtLesbar = modus === 'ergaenzen' && !!geladen?.quelle.fehler;
  const ohneProjektdatei = modus === 'ergaenzen' && geladen && !geladen.projektdatei && !oapNichtLesbar;

  /* ---------- Darstellung ---------- */

  // Überschrift der Karte: der Schritt bzw. Reiter – sie bekommt beim Wechsel den Fokus (Hilfsmittel lesen sie vor)
  const schrittTitel =
    schritt === 'ausfuehren'
      ? abgleich
        ? 'Abgleich'
        : abschluss
          ? desktop
            ? 'Projekt angelegt'
            : 'Projekt als ZIP heruntergeladen'
          : 'Anlegen'
      : (schritte.find((x) => x.id === schritt)?.label ?? 'Stammdaten');

  return (
    <Flaeche className="po-assistent">
      {/* Strg+Enter auf der ganzen Karte – auch im Kopf, wo der Fokus nach dem Schrittwechsel steht. Die Hülle (display: contents)
          steht zwischen Fläche und Karte: `.flaeche > .karte` greift deshalb nicht – unschädlich, solange die Karte allein auf der Fläche steht */}
      <div className="po-assistent-tasten" onKeyDown={tasten}>
        <Karte
          als="main"
          titel={
            <span className="po-schritt-titel" tabIndex={-1}>
              {schrittTitel}
            </span>
          }
          leiste={
            abgleich ? (
              // Abgleich: Reiter statt Schritte – frei wählbar, ohne Nummern und Häkchen; Registerleiste mit Pfeiltasten
              <div className="po-reiter segment" role="tablist" aria-label="Abgleich" onKeyDown={reiterTasten}>
                {schritte.map((s, i) => (
                  <button
                    key={s.id}
                    id={`${idBasis}-reiter-${s.id}`}
                    role="tab"
                    aria-selected={s.id === schritt}
                    aria-controls={`${idBasis}-inhalt`}
                    aria-disabled={!erreichbar(i) || undefined}
                    tabIndex={s.id === schritt ? 0 : -1}
                    title={!erreichbar(i) ? gesperrtGrund : undefined}
                    aria-description={!erreichbar(i) ? gesperrtGrund : undefined}
                    onClick={() => erreichbar(i) && geheZu(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        >
          <div className="po-assistent-inhalt" ref={bereich} {...(abgleich ? { id: `${idBasis}-inhalt`, role: 'tabpanel', 'aria-labelledby': `${idBasis}-reiter-${schritt}` } : {})}>
            {abgleich ? null : (
              <ol className="po-schritte" aria-label="Schritte">
                {schritte.map((s, i) => {
                  const aktiv = s.id === schritt;
                  // nach dem Anlegen ist die Schrittleiste nur noch Rückblick
                  const gesperrt = !!abschluss || (!erreichbar(i) && !aktiv);
                  // erledigt: besucht und vollständig – nicht schon, weil der Schritt vor dem aktuellen liegt
                  const erledigt = !aktiv && (abschluss ? true : besucht.has(s.id) && kannWeiter(s.id) && erreichbar(i));
                  return (
                    <li key={s.id} className={`${aktiv ? 'aktiv' : ''}${erledigt ? ' erledigt' : ''}`} aria-current={aktiv ? 'step' : undefined} title={gesperrt ? gesperrtGrund : undefined}>
                      <button disabled={gesperrt} onClick={() => geheZu(s.id)} aria-label={erledigt ? `${s.label} (erledigt)` : undefined}>
                        <span className="po-schritt-nr" aria-hidden>
                          {erledigt ? <Symbol name="haken" /> : i + 1}
                        </span>
                        {s.label}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            {!abschluss && (
              <p className="po-kontext">
                {modus === 'neu' ? (
                  <>
                    Neues Projekt: <strong>{plan?.ordner || 'noch ohne Namen'}</strong>
                    {zurueckZu && (
                      <>
                        {' '}
                        · aus {zurueckZu.name}{' '}
                        <button className="small" onClick={() => zurueck()} title={`Zurück zu ${zurueckZu.name} – der Entwurf bleibt hier stehen`}>
                          Zurück zu {zurueckZu.name}
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    Abgleich: <strong>{ordner?.name}</strong>
                    {geladen &&
                      (geladen.projektdatei ? (
                        <span title={geladen.projektdatei.pfad}> · Projektdatei vorhanden</span>
                      ) : oapNichtLesbar ? (
                        <span title={geladen.quelle.pfad}> · Projektdatei nicht lesbar – sie bleibt unverändert</span>
                      ) : (
                        ' · noch ohne Projektdatei – sie wird angelegt'
                      ))}
                  </>
                )}
              </p>
            )}
            {fehler && (
              <p className="meldung fehler" role="alert">
                {fehler}
              </p>
            )}

            {schritt === 'stammdaten' && stamm && (
              <>
                {ohneProjektdatei && (
                  <p className="meldung">
                    In diesem Ordner liegt noch keine Projektdatei (.oap).{' '}
                    {geladen?.quelle.alteProjektJson
                      ? 'Die Stammdaten stammen aus der alten projekt.json, die liegen bleibt.'
                      : geladen?.quelle.alteProjektJsonDefekt
                        ? 'Die alte projekt.json im Ordner ist nicht lesbar (sie bleibt unverändert liegen) – bitte die Stammdaten neu erfassen.'
                        : 'Bitte die Stammdaten erfassen.'}{' '}
                    Die Projektdatei wird damit angelegt.
                  </p>
                )}
                {geladen?.quelle.fehler && (
                  <p className="warning">
                    Die Projektdatei {geladen.quelle.pfad} ist nicht lesbar: {geladen.quelle.fehler}
                    {oapNichtLesbar && (
                      <>
                        {' '}
                        Sie bleibt unverändert. Was hier an Stammdaten steht, wird <strong>nicht gespeichert</strong> – es dient nur den Namen neuer Ordner und Vorlagen. Ergänzt werden nur fehlende
                        Ordner und Vorlagen.
                      </>
                    )}
                  </p>
                )}
                <StammdatenFelder
                  meta={formularMeta(stamm)}
                  onChange={(m) => aendereStamm(stammAusMeta(m, stamm.presets ? { presets: stamm.presets } : undefined))}
                  bereiche={['projekt']}
                  nummerHinweis={modus === 'neu' ? `z. B. ${nummerBeispiel}` : undefined}
                  nummerVorschlag={modus === 'neu' && desktop && alleNamen.length ? vorschlag : undefined}
                  nummerPruefen={modus === 'neu' ? nummerPruefen : undefined}
                  // beim Ergänzen wird der vorhandene Ordner nicht umbenannt
                  kurznameHinweis={modus === 'neu' ? undefined : 'Der Ordner wird nicht umbenannt.'}
                  kurznamePflicht={modus === 'neu'}
                  ordnerName={modus === 'neu' ? (plan?.ordner ?? '') : undefined}
                  fehlerZeigen={versucht}
                />
                <StatusWahl status={stamm.status} onChange={(status) => aendereStamm({ status })} />
                {modus === 'neu' && gibtEsSchon && (
                  <p className="meldung">
                    Den Ordner „{neuerName}“ gibt es im Stammordner schon.{' '}
                    <button className="small" onClick={() => onProjektOeffnen?.(verbinde(stammordner, neuerName), true)}>
                      Dieses Projekt abgleichen
                    </button>
                  </p>
                )}
                {stammFehler
                  .filter((f) => !AM_FELD[f])
                  .map((f) => (
                    <p key={f} className="warning">
                      {f}
                    </p>
                  ))}
              </>
            )}

            {schritt === 'grundstueck' && stamm && (
              <>
                <p className="muted small-text">
                  Flurstück, Bebauungsplan und Aktenzeichen – Grundlage für Katasterpläne, Nachweise und Formulare. Was noch nicht bekannt ist, lässt sich später ergänzen.
                </p>
                <StammdatenFelder
                  meta={formularMeta(stamm)}
                  onChange={(m) => aendereStamm(stammAusMeta(m, stamm.presets ? { presets: stamm.presets } : undefined))}
                  bereiche={['grundstueck']}
                  fehlerZeigen={versucht}
                />
              </>
            )}

            {schritt === 'bauherr' && stamm && (
              <>
                <p className="muted small-text">Name, Anschrift und Kontakt – für Bauantrag, Formulare und Schreiben. Was noch nicht bekannt ist, lässt sich später ergänzen.</p>
                <StammdatenFelder
                  meta={formularMeta(stamm)}
                  onChange={(m) => aendereStamm(stammAusMeta(m, stamm.presets ? { presets: stamm.presets } : undefined))}
                  bereiche={['bauherr']}
                  fehlerZeigen={versucht}
                />
              </>
            )}

            {schritt === 'umfang' && stamm && (
              <>
                <p className="muted small-text">
                  Beauftragte Leistungsphasen: Ordner und Vorlagen, die an Leistungsphasen gebunden sind, entstehen nur für die beauftragten. Keine Auswahl = alle Ordner.
                </p>
                <StammdatenFelder
                  meta={formularMeta(stamm)}
                  onChange={(m) => aendereStamm(stammAusMeta(m, stamm.presets ? { presets: stamm.presets } : undefined))}
                  bereiche={['leistungen']}
                  bearbeiterVorschlaege={allgemein.mitarbeiter}
                />
              </>
            )}

            {schritt === 'beteiligte' && stamm && (
              <>
                <p className="muted small-text">Fachplaner, Gutachter, Behörden – mit Vorschlägen aus früheren Projekten. Später jederzeit ergänzbar.</p>
                <StammdatenFelder
                  meta={formularMeta(stamm)}
                  onChange={(m) => aendereStamm(stammAusMeta(m, stamm.presets ? { presets: stamm.presets } : undefined))}
                  bereiche={['beteiligte']}
                  beteiligtVorschlaege={beteiligtVorschlaege ?? undefined}
                  rollenSchnell
                />
              </>
            )}

            {schritt === 'vorlagen' && stamm && (
              <>
                <VorlagenordnerZeile />
                <fieldset className="po-vorlagenwahl">
                  <legend>Welche Vorlagen?</legend>
                  <PresetAuswahl struktur={struktur} auswahl={stamm.presets} onChange={(presets) => aendereStamm({ presets })} nichtAutomatisch={nichtAutomatisch} />
                </fieldset>
                <p className="muted small-text">Welche Datei wohin kommt und wie sie heißt, steht unter „Einrichtung“ → „Vorlagen“. Die Auswahl wird in der Projektdatei vermerkt.</p>
              </>
            )}

            {schritt === 'ausfuehren' && modus === 'neu' && abschluss && (
              <div className="po-abschluss">
                <p className="po-abschluss-name">
                  <strong>{abschluss.ordner}</strong>
                  {!desktop && <span className="muted small-text"> ({abschluss.ordner}.zip – entpacken, wo das Projekt liegen soll)</span>}
                </p>
                <ErgebnisAnzeige ordner={abschluss.pfad} liste={abschluss.liste}>
                  {zurueckZu && desktop && abschluss.pfad && (
                    <button
                      className="small primary"
                      onClick={() => zurueck(abschluss.pfad)}
                      title={zurueckZu.oeffnen ? `Das neue Projekt in ${zurueckZu.name} öffnen` : `Zurück zu ${zurueckZu.name} – das Projekt steht dort in der Übersicht`}
                    >
                      {zurueckZu.oeffnen ? `In ${zurueckZu.name} öffnen` : `Zurück zu ${zurueckZu.name}`}
                    </button>
                  )}
                  {desktop && abschluss.pfad && onProjektOeffnen && (
                    <button className={`small${zurueckZu ? '' : ' primary'}`} title="Das neue Projekt in ATLAS öffnen – im Projektbrowser" onClick={() => onProjektOeffnen(abschluss.pfad)}>
                      Projekt öffnen
                    </button>
                  )}
                  <button className={`small${(zurueckZu || onProjektOeffnen) && desktop ? '' : ' primary'}`} onClick={naechstesProjekt}>
                    Nächstes Projekt
                  </button>
                </ErgebnisAnzeige>
                {abschluss.rueckgaengig && (
                  <p className="meldung ok po-rueckgaengig">
                    Das Formular ist für das nächste Projekt geleert.{' '}
                    <button
                      className="small"
                      onClick={() => {
                        setStamm(abschluss.entwurf);
                        setAbschluss({ ...abschluss, rueckgaengig: false });
                      }}
                    >
                      Rückgängig
                    </button>
                  </p>
                )}
                {desktop && <p className="muted small-text">Das Projekt steht in allen Apps unter „Zuletzt geöffnet“ – etwa in QUADRIO (Flächenrechner) zum Weiterarbeiten.</p>}
              </div>
            )}

            {schritt === 'ausfuehren' && !(modus === 'neu' && abschluss) && (
              <>
                {modus === 'neu' && (
                  <div className="po-ort">
                    <div>
                      <span className="field-label">{desktop ? 'Stammordner für Projekte' : 'Ausgabe'}</span>
                      {desktop ? (
                        <code title={stammordner}>{stammordner || 'noch nicht gewählt'}</code>
                      ) : (
                        <span className="muted small-text">Im Browser entsteht der Projektordner als ZIP-Datei zum Herunterladen – entpacken, wo das Projekt liegen soll.</span>
                      )}
                    </div>
                    {desktop && (
                      <button className="small" onClick={() => void stammWaehlen()}>
                        Wählen …
                      </button>
                    )}
                  </div>
                )}
                {stamm && <Steckbrief stamm={stamm} presets={presetsAktiv.map((p) => p.name)} onSchritt={geheZu} nichtGespeichert={oapNichtLesbar} />}
                {plan && (
                  <>
                    <h3>
                      {plan.ordner || 'Projektordner'}
                      <span className="muted small-text">
                        {' '}
                        – {offen.filter((s) => s.art === 'ordner').length} Ordner und {anzahlDateien(offen.filter((s) => s.art === 'datei' && !s.vorhanden).length)} neu
                        {desktop && plan.projektdatei.teile.length && !abgewaehlt.has(plan.projektdatei.pfad) ? `, Projektdatei ergänzt (${plan.projektdatei.teile.join(', ')})` : ''}
                      </span>
                    </h3>
                    {modus === 'ergaenzen' && !stamm?.leistungsphasen.length && (
                      <p className="meldung">
                        Keine Leistungsphasen gewählt – alle Ordner werden vorgeschlagen, auch die für Ausschreibung und Bauleitung.{' '}
                        <button className="small" onClick={() => setSchritt('umfang')}>
                          Leistungsphasen wählen
                        </button>
                      </p>
                    )}
                    {modus === 'ergaenzen' && (
                      <label className="toggle po-nurneu">
                        <input type="checkbox" checked={nurNeu} onChange={() => setNurNeu(!nurNeu)} />
                        nur zeigen, was sich ändert
                      </label>
                    )}
                    {/* „alles abwählen“ nur beim Ergänzen – beim neuen Projekt hieße das: nichts anlegen */}
                    {((modus === 'ergaenzen' && neueEintraege.length > 1) || abgewaehlt.size > 0) && (
                      <div className="button-row po-auswahl">
                        {modus === 'ergaenzen' && neueEintraege.length > 1 && (
                          <button className="small" title="Nichts Neues anlegen – dann einzelne Einträge wieder anwählen" onClick={() => setAbgewaehlt(new Set(neueEintraege))}>
                            Alle neuen Einträge abwählen
                          </button>
                        )}
                        {abgewaehlt.size > 0 && (
                          <button className="small" onClick={() => setAbgewaehlt(new Set())}>
                            Alle wieder wählen
                          </button>
                        )}
                      </div>
                    )}
                    <PlanTabelle plan={plan} abgewaehlt={abgewaehlt} onUmschalten={umschalten} nurNeu={modus === 'ergaenzen' && nurNeu} neuOhneVermerk={modus === 'neu'} />
                    <PlanMeldungen plan={plan} />
                    {modus === 'ergaenzen' && !desktop && plan.projektdatei.teile.length > 0 && (
                      <p className="muted small-text">Die vorhandene Projektdatei lässt sich nur in der Desktop-App ergänzen; die ZIP-Datei enthält nur Neues.</p>
                    )}
                    {modus === 'neu' && gibtEsSchon && (
                      <p className="meldung">
                        Den Ordner „{neuerName}“ gibt es im Stammordner schon – hier entsteht kein zweites Projekt darin.{' '}
                        <button className="small" onClick={() => onProjektOeffnen?.(verbinde(stammordner, neuerName), true)}>
                          Dieses Projekt abgleichen
                        </button>
                      </p>
                    )}
                    <p className="muted small-text">
                      Ordner und Dateien werden nur neu angelegt; Vorhandenes bleibt unverändert, nichts wird verschoben oder gelöscht.{' '}
                      {projektdateiSatz(modus, desktop, plan.projektdatei.neu, oapNichtLesbar)} Einzelne Einträge lassen sich abwählen.
                    </p>
                  </>
                )}
                {ergebnis && modus === 'ergaenzen' && desktop && stammOffen && !oapNichtLesbar && (
                  <p className="meldung">Die geänderten Angaben stehen noch nicht in der Projektdatei – sie bleiben hier stehen, bis Sie erneut abgleichen.</p>
                )}
                {ergebnis && (
                  <ErgebnisAnzeige ordner={ergebnis.ordner} liste={ergebnis.liste}>
                    {modus === 'neu' && (
                      <button
                        className="small"
                        onClick={() => {
                          neuesProjekt();
                          naechstesProjekt();
                        }}
                      >
                        Nächstes Projekt
                      </button>
                    )}
                  </ErgebnisAnzeige>
                )}
              </>
            )}

            {/* nach dem Anlegen (Abschlussseite) keine Navigation mehr – sie führte in den schon geleerten Entwurf */}
            {!abschluss && (
              <div className="button-row po-navigation">
                {voriger && (
                  <button onClick={() => geheZu(voriger.id)}>
                    <Symbol name="pfeilLinks" /> {voriger.label}
                  </button>
                )}
                {/* Grund, warum es nicht weitergeht – dauerhaft im DOM, damit Hilfsmittel die Meldung ansagen */}
                <span className="po-weiter-grund" role="status">
                  {versucht && !kannWeiter(schritt) && (
                    <>
                      Noch offen:{' '}
                      {stammFehler.map((f, i) => (
                        <span key={f}>
                          {i > 0 && ', '}
                          {AM_FELD[f] ? (
                            <button className="po-mehr" onClick={() => feldFokussieren(AM_FELD[f].feld)}>
                              {offenKurz(f)}
                            </button>
                          ) : (
                            offenKurz(f)
                          )}
                        </span>
                      ))}
                    </>
                  )}
                </span>
                {naechster && (
                  <button
                    ref={weiterKnopf}
                    className="primary"
                    title={`${schritt === 'stammdaten' && stammFehler.length ? `Noch offen: ${stammFehler.map(offenKurz).join(', ')} ` : ''}(Strg+Enter)`}
                    aria-keyshortcuts="Control+Enter"
                    onClick={weiterGehen}
                  >
                    Weiter: {naechster.label} <Symbol name="pfeilRechts" />
                  </button>
                )}
                {/* letzter Schritt: die Hauptaktion steht wie „Weiter“ rechts in der Navigation, mit dem Grund, falls gesperrt */}
                {/* im Abgleich auf jedem Reiter: nach dem Nachtragen gleich abgleichen */}
                {(schritt === 'ausfuehren' || abgleich) && plan && (
                  <>
                    {laeuft ? (
                      <span className="busy">{laeuft}</span>
                    ) : (
                      anlegenSperre && (
                        // offene Fehler wie „Noch offen“ der anderen Schritte in Fehlerfarbe, sonst (Hinweis) grau
                        <span className={`po-sperr-grund${plan.fehler.length ? ' fehler' : ''}`} id="po-anlegen-grund">
                          {anlegenSperre}
                        </span>
                      )
                    )}
                    <button
                      className="primary"
                      disabled={!!laeuft || !!anlegenSperre}
                      title={anlegenSperre ?? undefined}
                      aria-describedby={anlegenSperre ? 'po-anlegen-grund' : undefined}
                      onClick={() => void ausfuehrenJetzt()}
                    >
                      {modus === 'neu' ? (desktop ? 'Projektordner anlegen' : 'Als ZIP herunterladen') : desktop ? 'Abgleichen' : 'Neues als ZIP herunterladen'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </Karte>
      </div>
    </Flaeche>
  );
}

/** Stand des Projekts beim Anlegen: Akquise oder beauftragt */
function StatusWahl({ status, onChange }: { status?: ProjektStatus; onChange: (s: ProjektStatus | undefined) => void }) {
  const akquise = status === 'akquise';
  return (
    <div className="po-statuswahl" role="radiogroup" aria-label="Stand des Projekts">
      <span className="field-label">Stand</span>
      <label className="toggle">
        <input type="radio" name="po-status" checked={!akquise && status !== 'abgeschlossen'} onChange={() => onChange(undefined)} />
        beauftragt (aktiv)
      </label>
      <label className="toggle">
        <input type="radio" name="po-status" checked={akquise} onChange={() => onChange('akquise')} />
        Akquise – noch nicht beauftragt
      </label>
      {status === 'abgeschlossen' && <span className="muted small-text">abgeschlossen (über die Projektübersicht wieder aktiv setzen)</span>}
    </div>
  );
}

/** Zusammenfassung vor dem Anlegen bzw. Ergänzen: was in der Projektdatei steht – je Abschnitt mit „ändern“ */
function Steckbrief({ stamm, presets, onSchritt, nichtGespeichert = false }: { stamm: Stammdaten; presets: string[]; onSchritt: (s: SchrittId) => void; nichtGespeichert?: boolean }) {
  const s = bereinigt(stamm);
  const leer = <span className="muted">–</span>;
  const kontakte = s.bauherr.kontakte.map((k) => k.wert).join(', ');
  const zeilen: { titel: string; schritt: SchrittId; inhalt: ReactNode }[] = [
    {
      titel: 'Projekt',
      schritt: 'stammdaten',
      inhalt: (
        <>
          <strong>{[s.nummer, s.kurzname].filter(Boolean).join(' ') || '–'}</strong>
          {s.bezeichnung && <div>{s.bezeichnung}</div>}
          <div className="muted">
            {anschriftEinzeilig(s.adresse) || 'ohne Adresse'} · {s.status === 'akquise' ? 'Akquise' : s.status === 'abgeschlossen' ? 'abgeschlossen' : 'beauftragt'}
          </div>
        </>
      ),
    },
    {
      titel: 'Grundstück',
      schritt: 'grundstueck',
      inhalt:
        flurText(s.grundstueck) || s.bebauungsplan || s.aktenzeichen || s.grundstueck.flaeche ? (
          <>
            {flurText(s.grundstueck) && <div>{flurText(s.grundstueck)}</div>}
            {s.grundstueck.flaeche ? <div>{s.grundstueck.flaeche.toLocaleString('de-DE')} m²</div> : null}
            {s.bebauungsplan && <div>Bebauungsplan {bebauungsplanText(s.bebauungsplan)}</div>}
            {s.aktenzeichen && <div>Aktenzeichen {s.aktenzeichen}</div>}
          </>
        ) : (
          leer
        ),
    },
    {
      titel: 'Bauherr',
      schritt: 'bauherr',
      inhalt: s.bauherr.name ? (
        <>
          <div>{[s.bauherr.vorname, s.bauherr.name].filter(Boolean).join(' ')}</div>
          {(anschriftEinzeilig(s.bauherr.adresse) || kontakte) && <div className="muted">{[anschriftEinzeilig(s.bauherr.adresse), kontakte].filter(Boolean).join(' · ')}</div>}
        </>
      ) : (
        leer
      ),
    },
    {
      titel: 'Umfang',
      schritt: 'umfang',
      inhalt: (
        <>
          <div>
            {s.leistungsphasen.length
              ? `LPh ${s.leistungsphasen.join(', ')} (${LEISTUNGSPHASEN.filter((l) => s.leistungsphasen.includes(l.nr))
                  .map((l) => l.label)
                  .join(', ')})`
              : 'keine Leistungsphasen gewählt – alle Ordner'}
          </div>
          {s.bearbeiter && <div className="muted">Bearbeitung {s.bearbeiter}</div>}
        </>
      ),
    },
    {
      titel: 'Beteiligte',
      schritt: 'beteiligte',
      inhalt: s.beteiligte.length ? (
        <ul>
          {s.beteiligte.map((b, i) => (
            <li key={i}>
              {[b.rolle, b.name].filter(Boolean).join(': ')}
              {b.kontakt && <span className="muted"> ({b.kontakt})</span>}
            </li>
          ))}
        </ul>
      ) : (
        leer
      ),
    },
    { titel: 'Vorlagen', schritt: 'vorlagen', inhalt: presets.length ? presets.join(', ') : leer },
  ];
  return (
    <details className="po-steckbrief" open>
      <summary>{nichtGespeichert ? 'Zusammenfassung – wird nicht gespeichert (die Projektdatei ist nicht lesbar)' : 'Zusammenfassung – so steht es in der Projektdatei'}</summary>
      <table className="summary-table text">
        <tbody>
          {zeilen.map((z) => (
            <tr key={z.titel}>
              <th>{z.titel}</th>
              <td>{z.inhalt}</td>
              <td>
                <button className="small" onClick={() => onSchritt(z.schritt)} aria-label={`${z.titel} ändern`}>
                  ändern
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
