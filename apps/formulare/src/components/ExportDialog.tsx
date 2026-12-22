import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { aktiveFassung, exportVorschlag, useAntrag } from '../antragStore';
import type { Eintrag } from '../dateisystem';
import { ablageVon, entwurfVon, useFormulare } from '../store';
import { Symbol } from '@core/ui/Symbol';
import { Modal } from '@core/ui/Dialog';
import type { BaumKnoten } from '@core/ui/Baum';
import { Baum } from '@core/ui/Baum';
import { geklappt, useOrdnerInhalt } from './ordnerInhalt';
import { verbinde } from '@core/platform/pfade';

/** Offener Export-Dialog (auch aus Kontextmenüs, für nicht geöffnete Formulare) */
export const useExportDialog = create<{ pfad: string | null; oeffnen: (pfad: string) => void; schliessen: () => void }>((set) => ({
  pfad: null,
  oeffnen: (pfad) => set({ pfad }),
  schliessen: () => set({ pfad: null }),
}));

const sortiere = (a: Eintrag, b: Eintrag) => a.pfad.localeCompare(b.pfad, 'de', { numeric: true, sensitivity: 'base' });

/**
 * Formular als PDF exportieren: in den voreingestellten Ordner (die aktive Antragsfassung bzw. der Pfad aus den
 * Einstellungen) oder in einen anderen Ordner des Projekts – mit Dateinamen nach der Namensvorlage. „Speichern
 * unter …“ öffnet stattdessen den Speicherdialog von Windows.
 */
export function ExportDialog({ formularPfad, onClose }: { formularPfad: string; onClose: () => void }) {
  const ds = useFormulare((s) => s.ds);
  const projekt = useFormulare((s) => s.projekt);
  const ablage = useFormulare((s) => ablageVon(s, s.projekt));
  const offen = useFormulare((s) => s.offen);
  const fassung = useAntrag((s) => aktiveFassung(s, projekt));
  // Vorschlag folgt den Einstellungen und dem Antragsumfang, bis der Name von Hand geändert wird
  useAntrag((s) => s.dokumente);
  const { exportieren, speichernUnter } = useAntrag.getState();
  const vorschlag = exportVorschlag(formularPfad);
  const [modus, setModus] = useState<'vorgabe' | 'projekt'>('vorgabe');
  const [andererOrdner, setAnderer] = useState<string | null>(null);
  const [eigenerName, setName] = useState<string | null>(null);
  const anderer = andererOrdner ?? vorschlag.ordner;
  const name = eigenerName ?? vorschlag.name;
  const [vorhanden, setVorhanden] = useState(false);
  const [ersetzen, setErsetzen] = useState(false);
  const [ansehen, setAnsehen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const basis = ablage ? verbinde(ablage.root, ablage.pfad) : null;
  const ordner = modus === 'vorgabe' ? vorschlag.ordner : anderer;
  const datei = name.trim() ? (/\.pdf$/i.test(name.trim()) ? name.trim() : `${name.trim()}.pdf`) : '';
  const ungespeichert = offen?.pfad === formularPfad ? Object.keys(offen.aenderungen).length > 0 : !!(projekt && entwurfVon(projekt, formularPfad));

  // gibt es die Datei schon?
  useEffect(() => {
    if (!ds || !basis || !datei) return setVorhanden(false);
    let aktiv = true;
    ds.liste(ordner ? verbinde(basis, ordner) : basis, 1)
      .then((l) => aktiv && setVorhanden(l.some((e) => !e.ordner && e.pfad.toLowerCase() === datei.toLowerCase())))
      .catch(() => aktiv && setVorhanden(false));
    return () => {
      aktiv = false;
    };
  }, [ds, basis, ordner, datei]);

  const los = async () => {
    setLaeuft(true);
    const pfad = await exportieren(formularPfad, { ordner, name: datei }, ersetzen);
    setLaeuft(false);
    if (!pfad) return;
    onClose();
    if (ansehen && basis) void useFormulare.getState().dateiAnsehen(basis, `${ordner ? `${ordner}/` : ''}${datei}`);
  };

  return (
    <Modal titel="Als PDF exportieren" kopf onClose={onClose} breit className="ex">
      {!basis ? (
        <p className="warning small-text">
          Zu diesem Projekt ist kein Projektordner eingestellt bzw. gefunden (Datei › Einstellungen › Pfade und Benennung › Stammordner der Projekte). Mit „Speichern unter …“ lässt sich die PDF trotzdem speichern.
        </p>
      ) : (
        <>
          <label className="ex-feld">
            <span className="field-label">Dateiname</span>
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Dateiname" spellCheck={false} />
          </label>
          <div className="ex-ziele" role="radiogroup" aria-label="Ziel">
            <label className={`ex-ziel${modus === 'vorgabe' ? ' aktiv' : ''}`}>
              <input type="radio" name="ziel" checked={modus === 'vorgabe'} onChange={() => setModus('vorgabe')} />
              <span>
                <strong>Voreingestellter Ordner</strong>
                <span className="ex-pfad" title={verbinde(basis, vorschlag.ordner)}>
                  <Symbol name="ordner" /> {vorschlag.ordner || '(Projektordner)'}
                </span>
                <span className="muted small-text">Aktive Antragsfassung: {fassung} – umschalten oben links am Projekt.</span>
              </span>
            </label>
            <label className={`ex-ziel${modus === 'projekt' ? ' aktiv' : ''}`}>
              <input type="radio" name="ziel" checked={modus === 'projekt'} onChange={() => setModus('projekt')} />
              <span>
                <strong>Anderer Ordner im Projekt</strong>
                <span className="ex-pfad">
                  <Symbol name="ordner" /> {anderer || '(Projektordner)'}
                </span>
              </span>
            </label>
          </div>
          {modus === 'projekt' && <OrdnerWahl basis={basis} gewaehlt={anderer} onWahl={setAnderer} />}
          {vorhanden && (
            <label className="ex-hinweis warning small-text">
              <input type="checkbox" checked={ersetzen} onChange={(e) => setErsetzen(e.target.checked)} /> „{datei}“ gibt es dort schon – ersetzen (die bisherige Datei wird gesichert)
            </label>
          )}
          {ungespeichert && <p className="muted small-text">Die PDF enthält auch die noch nicht gespeicherten Eingaben.</p>}
          <label className="ex-hinweis small-text">
            <input type="checkbox" checked={ansehen} onChange={(e) => setAnsehen(e.target.checked)} /> danach in der App ansehen
          </label>
        </>
      )}
      <div className="dialog-buttons">
        <button
          className="ex-links"
          title="Speicherdialog von Windows öffnen"
          onClick={() =>
            void speichernUnter(formularPfad).then((ok) => {
              if (ok) onClose();
            })
          }
        >
          Speichern unter …
        </button>
        <button onClick={onClose}>Abbrechen</button>
        {basis && (
          <button className="primary" disabled={!datei || laeuft || (vorhanden && !ersetzen)} onClick={() => void los()}>
            {laeuft ? 'Exportiere …' : 'Exportieren'}
          </button>
        )}
      </div>
    </Modal>
  );
}

/** Ordner des Projekts als aufklappbarer Baum – ein Klick wählt, ein Doppelklick klappt auf */
export function OrdnerWahl({ basis, gewaehlt, onWahl }: { basis: string; gewaehlt: string; onWahl: (o: string) => void }) {
  // Ordner auf dem Weg zum gewählten sind offen
  const [offen, setOffen] = useState<ReadonlySet<string>>(() => new Set(['', ...gewaehlt.split('/').slice(0, -1).map((_, i, t) => t.slice(0, i + 1).join('/'))]));
  const inhalt = useOrdnerInhalt(basis, offen);
  const knoten = useMemo(() => {
    const ebene = (rel: string): BaumKnoten[] | undefined => {
      const liste = inhalt.get(rel);
      if (!liste) return undefined;
      if (!Array.isArray(liste)) return [];
      return liste
        .filter((e) => e.ordner)
        .sort(sortiere)
        .map((e) => {
          const id = rel ? `${rel}/${e.pfad}` : e.pfad;
          return { id, name: e.pfad, nachladbar: true, kinder: ebene(id) };
        });
    };
    return [{ id: '', name: '(Projektordner)', nachladbar: true, kinder: ebene('') }];
  }, [inhalt]);
  return (
    <div className="ex-baum">
      <Baum
        name="Ordner im Projekt"
        knoten={knoten}
        offen={offen}
        onOffen={(id, auf) => setOffen((o) => geklappt(o, id, auf))}
        gewaehlt={new Set([gewaehlt])}
        onWahl={(_, id) => onWahl(id)}
        onAktion={(k) => setOffen((o) => geklappt(o, k.id, !o.has(k.id)))}
        // Enter wählt wie ein Klick (aufklappen: → und ←)
        onTaste={(e, k) => {
          if (e.key !== 'Enter') return false;
          onWahl(k.id);
          return true;
        }}
        zeile={(k, { offen: auf }) => (
          <>
            <span className="fo-typ ordner">
              <Symbol name={auf ? 'ordnerOffen' : 'ordner'} />
            </span>
            <span className="kuerzen" title={k.name}>
              {k.name}
            </span>
          </>
        )}
      />
    </div>
  );
}
