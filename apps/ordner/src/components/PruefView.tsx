import { useEffect, useRef, useState } from 'react';
import { anzahl } from '@core/format';
import { heuteIso } from '@core/datum';
import { saveTextFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { Flaeche, Karte } from '@core/ui/Karte';
import { Symbol } from '@core/ui/Symbol';
import type { Dateisystem } from '../dateisystem';
import { hatDateisystem, oeffneOrdner, tauriDateisystem } from '../dateisystem';
import type { GeladenerOrdner } from '../projekt';
import { projektEinlesen } from '../projekt';
import type { BefundArt, Pruefergebnis } from '../pruefung';
import { pruefe } from '../pruefung';
import type { SammelZeile } from '../sammel';
import { allePruefen, BEFUND_ART, berichtCsv, sammelCsv } from '../sammel';
import { useOrdner } from '../store';
import { sichererName } from '../struktur';
import { ladeProjektordner } from './AssistentView';

const log = logger('pruefen');

/** Zählung in der Kopfzeile des Berichts, Fehler zuerst */
const ZAEHLUNG: { art: BefundArt; eins: string; mehr: string }[] = [
  { art: 'fehler', eins: 'Fehler', mehr: 'Fehler' },
  { art: 'warnung', eins: 'Abweichung', mehr: 'Abweichungen' },
  { art: 'hinweis', eins: 'Hinweis', mehr: 'Hinweise' },
];
const MAX_PFADE = 40;
/** längere Pfadlisten sind eingeklappt */
const PFADE_OFFEN = 5;
const CSV_KNOPF = 'Als CSV speichern …';
/** Art des Befunds als Marke aus core (Varianten .fehler, .warnung, .info, .ok; „hinweis“ heißt dort .info) */
const MARKE: Record<BefundArt, string> = { fehler: 'fehler', warnung: 'warnung', hinweis: 'info', ok: 'ok' };

interface Geprueft extends GeladenerOrdner {
  ergebnis: Pruefergebnis;
}

/** Ausgabe des gerade gezeigten Berichts für „Datei → Exportieren“ (null: kein Bericht) */
export interface CsvAusgabe {
  /** was ausgegeben wird, für den Tooltip im Menü */
  titel: string;
  aktion: () => void;
}

/**
 * Prüfmodus: das aktive Projekt einlesen und Abweichungen von der Struktur melden – dazu „Alle Projekte prüfen“ mit
 * Übersicht und CSV (ein Klick auf ein Projekt der Übersicht öffnet es). Nur lesend; einzig „fehlende Ordner anlegen“
 * legt auf Wunsch Ordner an. `fs` ersetzt das Dateisystem des Desktops (Tests).
 */
export function PruefView({
  projekt,
  onAbgleich,
  onMails,
  onOeffnen,
  onGeaendert,
  liest,
  onCsv,
  uebersicht,
  onUebersicht,
  fs: fsVorgabe,
}: {
  /** das aktive Projekt (schon eingelesen) */
  projekt: GeladenerOrdner;
  /** zum Abgleich des aktiven Projekts */
  onAbgleich: () => void;
  /** zu den Mails des aktiven Projekts */
  onMails?: () => void;
  /** ein anderes Projekt öffnen (aus der Übersicht aller Projekte) */
  onOeffnen?: (pfad: string) => void;
  /** im Projektordner wurde etwas angelegt (fehlende Ordner) */
  onGeaendert?: () => void;
  /** ATLAS liest das aktive Projekt gerade neu ein (etwa nach „Erneut prüfen“) */
  liest?: boolean;
  /** meldet, welcher Bericht als CSV ausgegeben werden kann – für „Datei → Exportieren → CSV …“ */
  onCsv?: (csv: CsvAusgabe | null) => void;
  /** Übersicht aller Projekte – von ATLAS gehalten, damit sie den Wechsel des Projekts übersteht (sonst hier) */
  uebersicht?: SammelZeile[] | null;
  onUebersicht?: (z: SammelZeile[] | null) => void;
  fs?: Dateisystem;
}) {
  const desktop = hatDateisystem();
  const fs = fsVorgabe ?? (desktop ? tauriDateisystem : null);
  const struktur = useOrdner((s) => s.struktur);
  const roots = useOrdner((s) => s.allgemein.projekte);
  const [g, setG] = useState<Geprueft | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState<string | null>(null);
  // die Übersicht aller Projekte überdauert den Wechsel des Projekts (ein Klick darin öffnet ein Projekt): ATLAS hält sie
  const [alleHier, setAlleHier] = useState<SammelZeile[] | null>(null);
  const alle = uebersicht !== undefined ? uebersicht : alleHier;
  const setAlle = (z: SammelZeile[] | null) => (onUebersicht ? onUebersicht(z) : setAlleHier(z));
  /** die Übersicht aller Projekte statt des Berichts zeigen */
  const [zeigeAlle, setZeigeAlle] = useState(false);

  const auswerten = async (o: GeladenerOrdner) => {
    const g = await projektEinlesen(o);
    const ergebnis = pruefe(o.name, o.eintraege, struktur, g.angaben, g.quelle);
    log.info(`Ordner geprüft: ${o.name}`, { ordner: ergebnis.ordner, dateien: ergebnis.dateien, befunde: ergebnis.befunde.filter((b) => b.art !== 'ok').length });
    setG({ ...o, ergebnis });
  };

  // das aktive Projekt gleich prüfen – es ist schon eingelesen
  useEffect(() => {
    setLaeuft('Ordner wird geprüft …');
    auswerten(projekt)
      .catch((e) => setFehler(e instanceof Error ? e.message : String(e)))
      .finally(() => setLaeuft(null));
  }, [projekt]); // eslint-disable-line react-hooks/exhaustive-deps

  /** erneut prüfen: den Projektordner frisch lesen (Desktop) */
  const pruefenPfad = async (pfad: string) => {
    if (!fs) return;
    setLaeuft('Ordner wird gelesen …');
    setFehler(null);
    try {
      await auswerten(await ladeProjektordner(pfad, fs));
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      setLaeuft(null);
    }
  };

  const allePruefenJetzt = async () => {
    if (!fs) return;
    setFehler(null);
    setLaeuft('Projekte werden geprüft …');
    try {
      const zeilen = await allePruefen(fs, roots, struktur, (i, n) => setLaeuft(`Projekte werden geprüft … ${i} / ${n}`));
      log.info('Alle Projekte geprüft', { projekte: zeilen.length, mitAbweichungen: zeilen.filter((z) => z.abweichungen).length });
      setAlle(zeilen);
      setZeigeAlle(true);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      setLaeuft(null);
    }
  };

  const fehlendeAnlegen = async () => {
    if (!g?.pfad || !fs) return;
    setLaeuft('Ordner werden angelegt …');
    let angelegt = 0;
    try {
      for (const p of g.ergebnis.fehlendeOrdner) {
        await fs.ordnerAnlegen(g.pfad, p);
        angelegt++;
      }
      log.info(`Fehlende Ordner angelegt: ${g.name}`, g.ergebnis.fehlendeOrdner);
      // neu prüfen – über das aktive Projekt, wenn ATLAS es neu liest (dann prüft die Ansicht von selbst), sonst hier
      if (onGeaendert) {
        onGeaendert();
        setLaeuft(null);
      } else await pruefenPfad(g.pfad);
    } catch (e) {
      // Teilstand: neu prüfen, damit der Bericht zeigt, was schon angelegt ist – dann den Fehler nennen
      const text = `${angelegt} von ${g.ergebnis.fehlendeOrdner.length} Ordnern angelegt, dann Fehler: ${e instanceof Error ? e.message : String(e)}`;
      log.warn(`Fehlende Ordner nur teilweise angelegt: ${g.name}`, text);
      await pruefenPfad(g.pfad);
      onGeaendert?.();
      setFehler(text);
    }
  };

  const csvSpeichern = (name: string, inhalt: string) =>
    void saveTextFile({ defaultName: `${sichererName(name)}.csv`, contents: inhalt, filterName: 'CSV (Excel)', extension: 'csv', mime: 'text/csv' }).catch((e) =>
      setFehler(e instanceof Error ? e.message : String(e)),
    );
  // gemeinsam für die Knöpfe „Als CSV speichern …“ und „Datei → Exportieren → CSV …“
  const berichtSpeichern = (b: Geprueft) => csvSpeichern(`Prüfbericht ${b.name}`, berichtCsv(b.ergebnis));
  const uebersichtSpeichern = (liste: SammelZeile[]) => csvSpeichern(`Prüfung aller Projekte ${heuteIso()}`, sammelCsv(liste));

  // „Datei → Exportieren → CSV …“: der Einzelbericht, sonst die Übersicht aller Projekte; beim Verlassen nichts mehr
  const csvRef = useRef(onCsv);
  csvRef.current = onCsv;
  useEffect(() => {
    const melden = csvRef.current;
    if (!melden) return;
    if (zeigeAlle && alle) melden({ titel: 'Übersicht aller Projekte als CSV-Datei speichern', aktion: () => uebersichtSpeichern(alle) });
    else if (g) melden({ titel: `Prüfbericht „${g.name}“ als CSV-Datei speichern`, aktion: () => berichtSpeichern(g) });
    else melden(null);
  }, [g, alle, zeigeAlle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => csvRef.current?.(null), []);

  const zaehlung = g
    ? ZAEHLUNG.map(({ art, eins, mehr }) => [g.ergebnis.befunde.filter((b) => b.art === art).length, eins, mehr] as const)
        .filter(([n]) => n)
        .map(([n, eins, mehr]) => `${n} ${n === 1 ? eins : mehr}`)
        .join(' · ')
    : '';

  return (
    <Flaeche>
      <Karte als="main" titel="Ordner prüfen" className="po-pruefen">
        <p className="muted small-text">
          Vergleicht den Projektordner mit der Struktur „{struktur.name}“: Projektdatei (.oap) mit den Stammdaten, fehlende und zusätzliche Ordner, Dateinamen in den Planordnern, lose Dateien und
          überlange Pfade. Das Tool meldet nur – es verschiebt, benennt und löscht nichts.
          {!desktop && ' Im Browser werden leere Ordner nicht erkannt.'}
        </p>
        <div className="button-row">
          {g?.pfad && (
            <>
              {/* das aktive Projekt: ATLAS liest es frisch ein (die Prüfung folgt dem neuen Stand) – sonst nur den Bericht */}
              <button disabled={!!laeuft || liest} onClick={() => (onGeaendert && g.pfad === projekt.pfad ? onGeaendert() : void pruefenPfad(g.pfad))}>
                Erneut prüfen
              </button>
              <button onClick={() => void oeffneOrdner(g.pfad).catch((e) => setFehler(String(e)))}>
                <Symbol name="ordnerOffen" /> Projektordner öffnen
              </button>
            </>
          )}
          {fs && roots.length > 0 && (
            <button disabled={!!laeuft || liest} onClick={() => void allePruefenJetzt()} title="Alle Projektordner der Stammordner prüfen – nur lesend – mit Übersicht und CSV">
              Alle Projekte prüfen
            </button>
          )}
          {(laeuft || liest) && <span className="busy">{laeuft ?? 'Projektordner wird gelesen …'}</span>}
        </div>
        {fehler && (
          <p className="meldung fehler" role="alert">
            {fehler}
          </p>
        )}

        {zeigeAlle && alle && (
          <>
            <h3>
              Alle Projekte
              <span className="muted small-text">
                {' '}
                – {alle.length} geprüft, {alle.filter((z) => z.abweichungen || z.lesefehler).length} mit Abweichungen
              </span>
            </h3>
            <table className="summary-table text po-sammel">
              <thead>
                <tr>
                  <th>Projekt</th>
                  <th>Abweichungen</th>
                  <th>Projektdatei</th>
                  <th className="num" title="Zeichen ab dem Projektordner">
                    Längster Pfad
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...alle]
                  .sort((a, b) => b.fehler - a.fehler || b.abweichungen - a.abweichungen || a.projekt.localeCompare(b.projekt, 'de', { numeric: true }))
                  .map((z) => (
                    <tr key={z.pfad}>
                      <td>
                        <button
                          className="link"
                          title={`${z.pfad} – öffnen und den Bericht zeigen`}
                          onClick={() => (z.pfad.toLowerCase() === projekt.pfad.toLowerCase() ? setZeigeAlle(false) : onOeffnen?.(z.pfad))}
                        >
                          {z.projekt}
                        </button>
                      </td>
                      <td>{z.lesefehler ? <span className="po-warn">nicht lesbar</span> : `${z.abweichungen}${z.fehler ? ` (${z.fehler} Fehler)` : ''}`}</td>
                      <td>{z.projektdatei ? 'ja' : 'nein'}</td>
                      <td className="num">{z.laengsterPfad || ''}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <div className="button-row">
              <button onClick={() => uebersichtSpeichern(alle)}>{CSV_KNOPF}</button>
              <button onClick={() => setZeigeAlle(false)}>
                <Symbol name="pfeilLinks" /> Zum Bericht „{projekt.name}“
              </button>
            </div>
          </>
        )}

        {g && !zeigeAlle && (
          <>
            <div className="po-bericht-kopf">
              <h3>
                {g.name}
                <span className="muted small-text">
                  {' '}
                  – {g.ergebnis.ordner} Ordner, {g.ergebnis.dateien} Dateien · {zaehlung || 'keine Abweichungen'}
                </span>
              </h3>
              {alle && (
                <button className="small" onClick={() => setZeigeAlle(true)}>
                  <Symbol name="pfeilLinks" /> Zur Übersicht aller Projekte
                </button>
              )}
            </div>
            {g.pfad && (
              <code className="po-pfad kuerzen" title={g.pfad}>
                {g.pfad}
              </code>
            )}
            <ul className="po-befunde">
              {g.ergebnis.befunde.map((b, i) => (
                <li key={i}>
                  <span className={`marke ${MARKE[b.art]} po-befund-art`}>{BEFUND_ART[b.art]}</span>
                  <div className="po-befund-inhalt">
                    <strong>{b.titel}</strong>
                    {b.text && <div className="small-text">{b.text}</div>}
                    {b.pfade && b.pfade.length > PFADE_OFFEN ? (
                      <details className="po-pfade-klapp">
                        <summary>
                          {b.pfade.length} {b.pfade.every((p) => !/\.[^/.]+$/.test(p)) ? 'Ordner' : 'Pfade'} anzeigen
                        </summary>
                        <Pfade pfade={b.pfade} />
                      </details>
                    ) : (
                      b.pfade && <Pfade pfade={b.pfade} />
                    )}
                    {b.aktion === 'ordnerAnlegen' && fs && g.pfad && g.ergebnis.fehlendeOrdner.length > 0 && (
                      <button
                        className="small po-befund-aktion"
                        disabled={!!laeuft || liest}
                        onClick={() => void fehlendeAnlegen()}
                        title="Legt nur die fehlenden Ordner der Struktur an – sonst wird nichts verändert"
                      >
                        {g.ergebnis.fehlendeOrdner.length === 1 ? 'Fehlenden Ordner anlegen' : `${g.ergebnis.fehlendeOrdner.length} fehlende Ordner anlegen`}
                      </button>
                    )}
                    {b.aktion === 'mailsBenennen' && onMails && g.pfad && g.ergebnis.falscheMails.length > 0 && (
                      <button className="small po-befund-aktion" onClick={() => onMails()} title="Zu den Mails: lesen und nach dem Schema benennen">
                        {anzahl(g.ergebnis.falscheMails.length, 'Mail', 'Mails')} benennen
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="button-row">
              <button onClick={() => berichtSpeichern(g)}>{CSV_KNOPF}</button>
              <button onClick={onAbgleich} title="Im Abgleich fehlende Ordner, Vorlagen und die Projektdatei ergänzen – vorhandene Dateien bleiben unverändert">
                Zum Abgleich
              </button>
            </div>
          </>
        )}
      </Karte>
    </Flaeche>
  );
}

/** Pfadliste eines Befunds – sehr lange Listen gekürzt (vollständig in der CSV) */
function Pfade({ pfade }: { pfade: string[] }) {
  return (
    <ul className="po-pfade">
      {pfade.slice(0, MAX_PFADE).map((p) => (
        <li key={p}>{p}</li>
      ))}
      {pfade.length > MAX_PFADE && <li className="muted">… und {pfade.length - MAX_PFADE} weitere (vollständig in der CSV)</li>}
    </ul>
  );
}
