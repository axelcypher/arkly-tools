import type { KeyboardEvent } from 'react';
import { useFormulare } from '../store';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { pfadWertLesen } from '@core/einstellungen/pfade';
import { einstellungenOeffnen } from '@core/ui/Einstellungen';
import { Modal } from '@core/ui/Dialog';
import { Leerzustand } from '@core/ui/Leerzustand';
import { Symbol } from '@core/ui/Symbol';
import { freierDokumentname, type DokumentVorlage } from '@core/vorlagen/dokument';
import { oeffnePfad } from '../dateisystem';
import {
  antragsordnerJetzt,
  dateinameFuer,
  dokumentAusVorlage,
  gemerkt,
  mitProjektdatei,
  namenImOrdner,
  oeffnenMerken,
  projektordnerBasis,
  vorlagenLesen,
  zielVorschlag,
  type VorlagenStand,
} from '../neuesDokument';
import { OrdnerWahl } from './ExportDialog';
import { verbinde } from '@core/platform/pfade';
import { datumText } from '@core/datum';

const VORGABE_SCHEMA = '{PROJEKT_KUERZEL} {Name}';
const PROGRAMM = { word: 'Word', excel: 'Excel' } as const;

/**
 * „Neues Dokument aus Vorlage“: Vorlage wählen (Word oder Excel aus dem Vorlagenordner), Dokumentname eingeben, Ordner
 * im Projekt prüfen – angelegt wird nach dem Dateinamenschema für Vorlagen, mit den Projektdaten gefüllt und auf Wunsch
 * gleich in Word bzw. Excel geöffnet. Gibt es den Namen im Ordner schon, entsteht „Name (2)“ – überschrieben wird nie.
 */
export function NeuesDokumentDialog({ kontext, onClose }: { kontext: string | null; onClose: () => void }) {
  const basis = projektordnerBasis();
  const [stand, setStand] = useState<VorlagenStand | null>(null);
  const [schema, setSchema] = useState(VORGABE_SCHEMA);
  const [suche, setSuche] = useState('');
  const [wahl, setWahl] = useState<DokumentVorlage | null>(null);
  const [name, setName] = useState('');
  const [nameGeaendert, setNameGeaendert] = useState(false);
  const [ordner, setOrdner] = useState<string | null>(null);
  const [ordnerWaehlen, setOrdnerWaehlen] = useState(false);
  // Zielordner von Hand gewählt: kein Vorschlag mehr, bis eine andere Vorlage gewählt wird
  const [ordnerVonHand, setOrdnerVonHand] = useState(false);
  const listeRef = useRef<HTMLUListElement>(null);
  const hinweisId = useId();
  const zielId = useId();
  // Dateien im Zielordner; `null`, solange sie gelesen werden
  const [vorhanden, setVorhanden] = useState<string[] | null>(null);
  const [oeffnen, setOeffnen] = useState(() => gemerkt().oeffnen);
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    let aktiv = true;
    void vorlagenLesen().then((s) => aktiv && setStand(s));
    void pfadWertLesen('vorlagen.vorlagenname').then(
      (w) => aktiv && setSchema(String(w).trim() || VORGABE_SCHEMA),
      () => undefined,
    );
    return () => {
      aktiv = false;
    };
  }, []);

  // Zielordner vorschlagen, sobald eine Vorlage gewählt ist (nicht mehr, wenn er von Hand gewählt wurde)
  useEffect(() => {
    if (!basis || !wahl || ordnerVonHand) return;
    let aktiv = true;
    void zielVorschlag(basis, { kontext, zuletzt: gemerkt().ziel[wahl.pfad.toLowerCase()], vorlagenOrdner: wahl.ordner, antragsordner: antragsordnerJetzt() }).then((o) => aktiv && setOrdner(o));
    return () => {
      aktiv = false;
    };
  }, [basis, wahl, kontext, ordnerVonHand]);

  // Dateien im Zielordner – für den Konflikt mit einem vorhandenen Namen
  useEffect(() => {
    setVorhanden(null);
    if (!basis || ordner === null) return;
    let aktiv = true;
    void namenImOrdner(basis, ordner).then((n) => aktiv && setVorhanden(n));
    return () => {
      aktiv = false;
    };
  }, [basis, ordner]);

  const q = suche.trim().toLowerCase();
  const liste = useMemo(() => (stand?.vorlagen ?? []).filter((v) => !q || `${v.datei} ${v.ordner}`.toLowerCase().includes(q)), [stand, q]);
  // eine durch die Suche ausgeblendete Wahl gilt nicht mehr (sonst entstünde ein Dokument aus einer unsichtbaren Vorlage)
  useEffect(() => {
    if (wahl && stand && !liste.some((v) => v.pfad === wahl.pfad)) setWahl(null);
  }, [liste, wahl, stand]);
  const datei = wahl ? dateinameFuer(wahl, name, schema) : '';
  const frei = datei && vorhanden ? freierDokumentname(vorhanden, datei) : '';
  const konflikt = !!frei && frei !== datei;
  const ohneOap = !mitProjektdatei();
  const oapFehler = useFormulare((s) => s.oapFehler);

  const waehle = (v: DokumentVorlage) => {
    if (v.pfad !== wahl?.pfad) {
      setOrdnerVonHand(false);
      // bis zum neuen Vorschlag kein Ziel (sonst läge noch der Ordner der vorigen Vorlage an)
      setOrdner(null);
    }
    setWahl(v);
    if (!nameGeaendert) setName(v.name);
  };

  // Liste mit einem Tab-Halt: ↑/↓, Pos1/Ende wählen und setzen den Fokus auf die Zeile
  const aktivIndex = Math.max(
    0,
    liste.findIndex((v) => v.pfad === wahl?.pfad),
  );
  const listeTaste = (e: KeyboardEvent) => {
    if (!liste.length) return;
    const i = liste.findIndex((v) => v.pfad === wahl?.pfad);
    const ziel = e.key === 'ArrowDown' ? Math.min(liste.length - 1, i + 1) : e.key === 'ArrowUp' ? Math.max(0, i < 0 ? 0 : i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? liste.length - 1 : null;
    if (ziel === null) return;
    e.preventDefault();
    waehle(liste[ziel]);
    listeRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[ziel]?.focus();
  };

  const los = async () => {
    if (!stand || !wahl || !frei || ordner === null || !vorhanden || laeuft) return;
    setLaeuft(true);
    oeffnenMerken(oeffnen);
    const pfad = await dokumentAusVorlage({ vorlagenordner: stand.ordner, vorlage: wahl, ordner, datei: frei, oeffnen });
    setLaeuft(false);
    if (pfad) onClose();
  };

  const ohneOrdner = stand && !stand.ordner;
  return (
    <Modal titel="Neues Dokument aus Vorlage" kopf onClose={laeuft ? undefined : onClose} breit className="fh nd">
      <form
        className="fo-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void los();
        }}
      >
        {!basis ? (
          <div className="meldung warnung" role="status">
            <p>Zu diesem Projekt wurde kein Projektordner gefunden. Neue Dokumente entstehen im Projektordner unter dem Stammordner der Projekte.</p>
            <button
              type="button"
              className="small"
              data-startfokus
              onClick={() => {
                onClose();
                einstellungenOeffnen('pfade', 'projekt.stammordner');
              }}
            >
              Stammordner einstellen …
            </button>
          </div>
        ) : ohneOrdner ? (
          <div className="meldung warnung" role="status">
            <p>Es ist noch kein Vorlagenordner eingestellt. Er ist derselbe wie in ATLAS (Projektordner) und enthält die Word- und Excel-Vorlagen des Büros.</p>
            <button
              type="button"
              className="small"
              data-startfokus
              onClick={() => {
                onClose();
                einstellungenOeffnen('pfade', 'vorlagen.atlas.vorlagenordner');
              }}
            >
              Vorlagenordner einstellen …
            </button>
          </div>
        ) : (
          <>
            <p className="muted small-text">
              Word- und Excel-Vorlagen aus dem Vorlagenordner{stand?.ordner ? <span className="nd-pfad"> ({stand.ordner})</span> : ''}. Platzhalter wie {'{{projekt.adresse}}'} oder{' '}
              {'{{bauherr.name}}'} werden mit den Projektdaten gefüllt.
            </p>
            <input type="search" placeholder="Vorlage suchen …" value={suche} onChange={(e) => setSuche(e.target.value)} aria-label="Vorlage suchen" />
            {!stand && (
              <p className="muted small-text" role="status">
                Vorlagen werden gelesen …
              </p>
            )}
            {stand?.fehler && (
              <p className="meldung fehler" role="alert">
                Der Vorlagenordner ist nicht lesbar: {stand.fehler}
              </p>
            )}
            {stand && !stand.fehler && !stand.vorlagen.length && <p className="muted small-text">Im Vorlagenordner gibt es keine Word- oder Excel-Vorlagen (.docx, .dotx, .xlsx, .xltx).</p>}
            {stand && !!stand.vorlagen.length && !liste.length && <Leerzustand klein>Keine passende Vorlage gefunden.</Leerzustand>}
            {!!liste.length && (
              <ul className="list fh-liste" role="listbox" aria-label="Vorlagen" ref={listeRef} onKeyDown={listeTaste}>
                {liste.map((v, i) => (
                  <li key={v.pfad} role="presentation" className={wahl?.pfad === v.pfad ? 'active' : undefined}>
                    <button type="button" role="option" tabIndex={i === aktivIndex ? 0 : -1} aria-selected={wahl?.pfad === v.pfad} className="list-btn" onClick={() => waehle(v)}>
                      <Symbol name={v.art === 'word' ? 'datei' : 'tabelle'} />
                      <span className="list-btn-text">
                        <span className="kuerzen">{v.name}</span>
                        <span className="kuerzen muted small-text">
                          {v.ordner ? `${v.ordner} · ` : ''}
                          {v.datei}
                          {v.geaendert ? ` · ${datumText(v.geaendert)}` : ''}
                        </span>
                      </span>
                      <span className="marke">{PROGRAMM[v.art]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {wahl && (
              <>
                <label className="field">
                  <span className="field-label">Dokumentname</span>
                  <input
                    aria-label="Dokumentname"
                    aria-describedby={hinweisId}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameGeaendert(true);
                    }}
                    spellCheck={false}
                  />
                  <span className="field-hint" id={hinweisId}>
                    {frei ? (
                      <>
                        Dateiname: <strong>{frei}</strong> – nach dem Dateinamenschema aus Einstellungen › Pfade und Benennung
                      </>
                    ) : datei ? (
                      'Zielordner wird geprüft …'
                    ) : (
                      'Dokumentnamen eingeben'
                    )}
                  </span>
                </label>
                <div className="nd-ziel" role="group" aria-labelledby={zielId}>
                  <span className="field-label" id={zielId}>
                    Ablegen in
                  </span>
                  <span className="ex-pfad" title={ordner !== null ? verbinde(basis, ordner || '.') : undefined}>
                    <Symbol name="ordner" /> {ordner === null ? '…' : ordner || '(Projektordner)'}
                    {ordner !== null && <span className="nur-vorlesen"> – {verbinde(basis, ordner || '.')}</span>}
                  </span>
                  <button type="button" className="small" aria-expanded={ordnerWaehlen} onClick={() => setOrdnerWaehlen(!ordnerWaehlen)} disabled={ordner === null}>
                    <Symbol name={ordnerWaehlen ? 'pfeilUnten' : 'pfeilRechts'} /> Anderer Ordner
                  </button>
                </div>
                {ordnerWaehlen && ordner !== null && (
                  <OrdnerWahl
                    basis={basis}
                    gewaehlt={ordner}
                    onWahl={(o) => {
                      setOrdner(o);
                      setOrdnerVonHand(true);
                    }}
                  />
                )}
                {konflikt && (
                  <div className="meldung warnung nd-konflikt" role="status">
                    <span>
                      „{datei}“ gibt es dort schon. Angelegt wird „{frei}“ – die vorhandene Datei bleibt unverändert.
                    </span>
                    <button type="button" className="small" onClick={() => void oeffnePfad(verbinde(basis, ordner ? `${ordner}/${datei}` : datei)).catch(() => undefined)}>
                      Vorhandene öffnen
                    </button>
                  </div>
                )}
                {ohneOap && (
                  <p className="meldung" role="status">
                    {oapFehler ? 'Die Projektdatei (.oap) dieses Projekts ist gerade nicht lesbar.' : 'Zu diesem Projekt gibt es keine Projektdatei (.oap).'} Eingesetzt werden nur Kürzel, Titel, Datum
                    und Antrag; die übrigen Platzhalter bleiben stehen.
                  </p>
                )}
                <label className="toggle block">
                  <input type="checkbox" checked={oeffnen} onChange={(e) => setOeffnen(e.target.checked)} /> <span>danach in {PROGRAMM[wahl.art]} öffnen</span>
                </label>
              </>
            )}
          </>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose} disabled={laeuft}>
            {!basis || ohneOrdner ? 'Schließen' : 'Abbrechen'}
          </button>
          {basis && !ohneOrdner && (
            <button type="submit" className="primary" disabled={!wahl || !frei || ordner === null || !vorhanden || laeuft}>
              {laeuft ? 'Lege an …' : 'Anlegen'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
