import { pfadSpeichern } from '@core/einstellungen/pfade';
import { Leerzustand } from '@core/ui/Leerzustand';
import { datumZeit } from '@core/datum';
import { dateigroesse } from '@core/format';
import { zeigeHinweis } from '@core/ui/Hinweis';
import { Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { useCallback, useEffect, useState } from 'react';
import { bestaetigen, fehlerText, frageText, meldung } from '@core/ui/Rueckfrage';
import { logger } from '@core/platform/log';
import { ordnerWaehlen } from '@core/platform/projektordner';
import type { OrdnerEintrag } from '@core/projektdatei';
import { ablageNachtragen, mailEntwurf, rechnungsDateiname, scanAblegen, auftragsordner, TeilweiseAbgelegt, VersandNichtVermerkt } from '../../abrechnung/ablauf';
import { regexText } from '@core/namensschema';
import { dateinameSicher } from '../../abrechnung/benennung';
import { gewerkZweistellig } from '../../abrechnung/gewerk';
import { datumDE, euro } from '../../anzeige';
import type { AvaProjekt, RechnungsDatensatz } from '../../avaDaten';
import { vollerPfad } from '../../dateien';
import { gewerkOrdner, useAva, schreibend } from '../../store';
import { PdfVorschau } from '../PdfVorschau';
import { RechnungPruefen } from './RechnungPruefen';
import { ListenEintrag } from '@core/ui/ListenEintrag';
import { listenTasten } from '../tastatur';

const log = logger('rechnung');

/**
 * Rechnungseingang: die frischen Scans aus dem Scanordner (neueste zuerst) mit Vorschau und die erfassten
 * Rechnungen, die noch keine Datei haben. „Zuordnen und ablegen“ benennt den Scan nach dem Muster und verschiebt
 * ihn in den Auftragsordner des Gewerks; danach lässt sich der Mailentwurf an den Zahler öffnen.
 */
export function Eingang() {
  const projekt = useAva((s) => s.projekt)!;
  const e = useAva((s) => s.einstellungen);
  const fs = useAva((s) => s.fs);
  const [scans, setScans] = useState<OrdnerEintrag[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [vorschau, setVorschau] = useState<Uint8Array | null>(null);
  const [vorschauLaedt, setVorschauLaedt] = useState(false);
  const [datensatz, setDatensatz] = useState<string | null>(null);
  const [deckblatt, setDeckblatt] = useState(e.rechnungen.deckblattVoranstellen);
  const [pruefen, setPruefen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const ordner = e.scan.ordner.trim();
  const offene = projekt.ava.rechnungen.filter((r) => r.status === 'erfasst' && !r.datei);
  const abgelegte = projekt.ava.rechnungen.filter((r) => r.status === 'abgelegt' && r.datei);
  // keine stille Vorauswahl: nur bei genau einer offenen Rechnung ist sie gewählt, sonst ausdrücklich wählen
  const d = offene.find((r) => r.id === datensatz) ?? (offene.length === 1 ? offene[0] : undefined);

  const laden = useCallback(async () => {
    if (!ordner) return;
    try {
      const liste = await fs.liste(ordner, 1);
      const endungen = new RegExp(`\\.(${e.scan.endungen.map((x) => regexText(x.trim().replace(/^\./, ''))).filter(Boolean).join('|')})$`, 'i');
      setScans(liste.filter((x) => !x.ordner && endungen.test(x.pfad)).sort((a, b) => (b.geaendert ?? 0) - (a.geaendert ?? 0)));
      setFehler(null);
    } catch (x) {
      setScans([]);
      setFehler(`Scanordner nicht lesbar: ${x instanceof Error ? x.message : String(x)}`);
    }
  }, [ordner, fs, e.scan.endungen]);

  useEffect(() => {
    void laden();
    const t = setInterval(() => document.visibilityState !== 'hidden' && void laden(), 10_000);
    return () => clearInterval(t);
  }, [laden]);

  useEffect(() => {
    const name = gewaehlt ?? scans?.[0]?.pfad;
    if (!name || !ordner) {
      setVorschau(null);
      return;
    }
    let aktuell = true;
    setVorschauLaedt(true);
    void fs
      .lies(ordner, name)
      .then(
        (r) => aktuell && setVorschau(r?.daten ?? null),
        () => aktuell && setVorschau(null),
      )
      .finally(() => aktuell && setVorschauLaedt(false));
    return () => {
      aktuell = false;
    };
  }, [gewaehlt, scans, ordner, fs]);

  const scan = gewaehlt ?? scans?.[0]?.pfad ?? null;
  const k = useAva.getState().kontext()!;
  const scanOeffnen = (name: string) => void fs.oeffnen(vollerPfad(ordner, name)).catch((x) => meldung('Scan ließ sich nicht öffnen', name, x));

  /** neuen Stand der Projektdatei übernehmen, wenn noch dasselbe Projekt offen ist */
  const avaSetzen = (ava: AvaProjekt) => useAva.setState((s) => (s.projekt?.ordner === projekt.ordner ? { projekt: { ...s.projekt, ava } } : {}));

  const ablegen = async () => {
    if (!scan || !d) return;
    const g = gewerkOrdner(projekt, d.gewerk);
    const zielOrdner = auftragsordner(k, g, d.gewerk);
    const anders = await frageText('Scan ablegen', rechnungsDateiname(k, d), 'Ablegen', `„${scan}“ wird umbenannt und verschoben nach\n${zielOrdner}${deckblatt ? '\n– mit dem Deckblatt als erster Seite' : ''}`);
    if (!anders) return;
    // unzulässige Zeichen (/ \ : * ? …) fallen weg – kein Unterordner, kein Windows-Fehler
    const sicher = dateinameSicher(anders);
    const name = /\.pdf$/i.test(sicher) || !/\.pdf$/i.test(scan) ? sicher : `${sicher}.pdf`;
    setLaeuft(true);
    try {
      const r = await schreibend(scanAblegen(k, d, g, { ordner, datei: scan }, { deckblatt, name }));
      avaSetzen(r.ava);
      setGewaehlt(null);
      setDatensatz(null);
      await laden();
      // der Scan ist abgelegt: scheitert nur das Einlesen des Projekts, ist das kein „nicht abgelegt“
      await useAva
        .getState()
        .neuLaden()
        .catch((x) => log.warn('Projekt nach dem Ablegen nicht neu gelesen', x));
      const abgelegt = r.ava.rechnungen.find((x) => x.id === d.id)!;
      // abgelegt, aber der Scan liegt noch im Scanordner: bleibt als Warnung stehen – sonst wird er noch einmal erfasst
      if (r.warnung)
        zeigeHinweis({
          id: 'scan-rest',
          art: 'warnung',
          text: `Rechnung abgelegt, aber der Scan „${scan}“ liegt noch im Scanordner – bitte dort von Hand löschen, sonst steht er weiter unter „Scans“. ${r.warnung}`,
          pfad: ordner,
          aktionen: [{ text: 'Scanordner öffnen', aktion: () => fs.oeffnen(ordner), schliesst: true }],
        });
      if (await bestaetigen('Abgelegt', `${r.pfad}\n\nMailentwurf an den Zahler öffnen?`, 'Mail öffnen')) await mail(abgelegt);
    } catch (x) {
      if (x instanceof TeilweiseAbgelegt) {
        if (await bestaetigen('Projektdatei nicht gespeichert', `${x.message}\n\nDie Ablage jetzt erneut in der Projektdatei eintragen?`, 'Erneut eintragen')) {
          try {
            avaSetzen(await schreibend(ablageNachtragen(k, d.id, x.pfad)));
          } catch (y) {
            await meldung('Projektdatei nicht gespeichert', y instanceof Error ? y.message : String(y), y);
          }
        }
        await laden();
      } else await meldung('Scan nicht abgelegt', `${zielOrdner}/${name}: ${x instanceof Error ? x.message : String(x)}`, x);
    } finally {
      setLaeuft(false);
    }
  };

  const mail = async (r: RechnungsDatensatz) => {
    const vorlage = e.mail.vorlagen.find((v) => v.id === 'rechnung') ?? e.mail.vorlagen[0];
    if (!vorlage) {
      await meldung('Keine Mailvorlage', 'Es gibt keine Mailvorlage „Rechnung“ – bitte unter Datei › Einstellungen › FABRIO › Mailvorlagen anlegen.');
      return;
    }
    try {
      const ava = await schreibend(mailEntwurf(k, r, useAva.getState().projekt!.ava, vorlage));
      avaSetzen(ava);
      zeigeHinweis({ id: 'mail', text: `Mailentwurf für Nr. ${String(r.nr)} geöffnet – bitte im Mailprogramm prüfen und senden.` });
    } catch (x) {
      await meldung(x instanceof VersandNichtVermerkt ? 'Versand nicht vermerkt' : 'Mailentwurf nicht erstellt', x instanceof Error ? x.message : String(x), x);
    }
  };

  if (!ordner) {
    return (
      <Karte als="main" titel="Rechnungseingang">
        <p>Noch kein Scanordner eingestellt – der Ordner, in dem der Scanner die Dateien ablegt.</p>
        <div className="button-row">
          <button
            className="primary"
            onClick={async () => {
              const o = await ordnerWaehlen('Scanordner wählen');
              if (o) await pfadSpeichern('ablage.fabrio.scanordner', o).catch((x) => meldung('Scanordner nicht gespeichert', fehlerText(x)));
            }}
          >
            Scanordner wählen …
          </button>
          <button onClick={() => setPruefen(true)}>Neue Rechnung prüfen …</button>
        </div>
        {pruefen && <RechnungPruefen onClose={() => setPruefen(false)} onErfasst={(x) => setDatensatz(x.id)} />}
      </Karte>
    );
  }

  return (
    <>
      <BreitenLeiste schluessel="ava:breite:scans" vorgabe={260} titel="Breite der Scanliste">
        <Karte
          als="aside"
          titel="Scans"
          className="ava-eingang-liste"
          aktionen={
            <button className="small" onClick={() => void laden()} title={ordner} aria-label="Neu einlesen: Scanordner">
              Neu einlesen
            </button>
          }
        >
          <div className="muted small-text" title={ordner}>
            {ordner}
          </div>
          {fehler && <div className="meldung fehler" role="alert">{fehler}</div>}
          {scans && !scans.length && <Leerzustand klein>Keine Scans im Scanordner.</Leerzustand>}
          <ul className="list" aria-label="Scans" hidden={!scans?.length} onKeyDown={listenTasten}>
            {scans?.map((s) => (
              <ListenEintrag
                key={s.pfad}
                aktiv={s.pfad === scan}
                onWahl={() => setGewaehlt(s.pfad)}
                onDoppelklick={() => scanOeffnen(s.pfad)}
                title={`${s.pfad} – Doppelklick öffnet den Scan`}
                zusatz={[s.geaendert ? datumZeit(s.geaendert) : '', dateigroesse(s.groesse)].filter(Boolean).join(' · ')}
              >
                {s.pfad}
              </ListenEintrag>
            ))}
          </ul>
        </Karte>
      </BreitenLeiste>
      <Karte
        als="main"
        titel="Vorschau"
        vorschau
        aktionen={
          scan ? (
            <button className="small" onClick={() => scanOeffnen(scan)} title="Scan mit dem Standardprogramm öffnen">
              Öffnen
            </button>
          ) : undefined
        }
      >
        {scan ? <PdfVorschau daten={vorschau} name={scan} laedt={vorschauLaedt} /> : <Leerzustand>Links einen Scan wählen.</Leerzustand>}
      </Karte>
      <BreitenLeiste schluessel="ava:breite:zuordnen" vorgabe={340} seite="rechts" titel="Breite der Zuordnung">
        <Karte
          als="aside"
          titel="Zuordnen"
          className="ava-eingang-ziel"
        >
          <div className="button-row">
            <button onClick={() => setPruefen(true)} title="Erfassen, Korrektur rechnen, Nummer vergeben, in die Kostenkontrolle eintragen">
              Neue Rechnung prüfen …
            </button>
          </div>
          <h3>Erfasst, noch ohne Scan</h3>
          {!offene.length && <Leerzustand klein>Keine – erst „Neue Rechnung prüfen“.</Leerzustand>}
          <ul className="list" aria-label="Erfasste Rechnungen ohne Scan" hidden={!offene.length} onKeyDown={listenTasten}>
            {offene.map((r) => (
              <ListenEintrag key={r.id} aktiv={r.id === d?.id} onWahl={() => setDatensatz(r.id)} zusatz={`${datumDE(r.rechnungsdatum)} · ${euro(r.betrag)}`}>
                <strong>Nr. {String(r.nr)}</strong> {gewerkZweistellig(r.gewerk)} {r.firma} {r.art} {r.lfd ?? ''}
              </ListenEintrag>
            ))}
          </ul>
          {(!d || !scan) && offene.length > 0 && (
            <p className="ava-eingang-hinweis">
              {!scan ? 'Links einen Scan wählen' : 'Oben die Rechnung wählen, zu der der Scan gehört'}, dann „Zuordnen und ablegen“.
            </p>
          )}
          {d && scan && (
            <div className="ava-ablage">
              <div className="small-text">Ablage als</div>
              <div className="ava-dateiname">{rechnungsDateiname(k, d)}</div>
              <div className="muted small-text">in {auftragsordner(k, gewerkOrdner(projekt, d.gewerk), d.gewerk)}</div>
              <label className="toggle">
                <input type="checkbox" checked={deckblatt} onChange={(x) => setDeckblatt(x.target.checked)} disabled={!/\.pdf$/i.test(scan)} title={/\.pdf$/i.test(scan) ? undefined : 'Nur bei PDF-Scans'} /> Deckblatt digital voranstellen
              </label>
              <button className="primary" disabled={laeuft} onClick={() => void ablegen()}>
                {laeuft ? 'Wird abgelegt …' : 'Zuordnen und ablegen …'}
              </button>
            </div>
          )}
          {abgelegte.length > 0 && (
            <>
              <h3>Abgelegt, noch nicht weitergeleitet</h3>
              <ul className="list">
                {abgelegte.map((r) => (
                  <li key={r.id}>
                    <div>
                      Nr. {String(r.nr)} {gewerkZweistellig(r.gewerk)} {r.firma} {r.art} {r.lfd ?? ''}
                    </div>
                    <button className="small" onClick={() => void mail(r)} title="Mailentwurf mit der Rechnung als Anhang öffnen">
                      Mail an Zahler …
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Karte>
      </BreitenLeiste>
      {pruefen && <RechnungPruefen onClose={() => setPruefen(false)} onErfasst={(x) => setDatensatz(x.id)} />}
    </>
  );
}
