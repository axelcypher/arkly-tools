import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { anzeigeName } from '../antrag';
import type { Vorlage } from '../antragStore';
import { useAntrag } from '../antragStore';
import { useFormulare } from '../store';
import { Leerzustand } from '@core/ui/Leerzustand';
import { ListenEintrag } from '@core/ui/ListenEintrag';
import { Modal } from '@core/ui/Dialog';
import { datumText } from '@core/datum';

/** Offener Dialog „Formular hinzufügen“ */
export const useHinzufuegenDialog = create<{ offen: boolean; setOffen: (o: boolean) => void }>((set) => ({ offen: false, setOffen: (offen) => set({ offen }) }));

/**
 * Formular ins Projekt aufnehmen: Auswahl aus dem Vorlagenordner (Einstellungen › Pfade und Benennung) und den
 * Formularen der anderen FORMA-Projekte – je Formular der neueste Stand. Angelegt wird eine Kopie mit geleerten
 * Eingaben; danach füllt „Aus Projektkarte ausfüllen“ die Projektdaten ein.
 */
export function FormularHinzufuegenDialog({ onClose }: { onClose: () => void }) {
  const formulare = useFormulare((s) => s.formulare);
  const umfangDa = useAntrag((s) => !!s.projektdatei?.umfang);
  const vorlagenordner = useAntrag((s) => s.einstellungen.vorlagenordner);
  const { vorlagenAuflisten, formularHinzufuegen } = useAntrag.getState();
  const [vorlagen, setVorlagen] = useState<Vorlage[] | null>(null);
  const [suche, setSuche] = useState('');
  const [wahl, setWahl] = useState<Vorlage | null>(null);
  const [inUmfang, setInUmfang] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  const laeuftJetzt = useRef(false);

  useEffect(() => {
    let aktiv = true;
    void vorlagenAuflisten().then((v) => aktiv && setVorlagen(v));
    return () => {
      aktiv = false;
    };
  }, [vorlagenAuflisten]);

  const vorhanden = useMemo(() => new Set(formulare.map((f) => anzeigeName(f.name).toLowerCase())), [formulare]);
  const q = suche.trim().toLowerCase();
  const liste = (vorlagen ?? []).filter((v) => !q || `${v.name} ${v.datei} ${v.herkunft}`.toLowerCase().includes(q));

  const los = async (v: Vorlage | null = wahl) => {
    // auch nicht zweimal (Doppelklick, während das erste noch angelegt wird)
    if (!v || laeuftJetzt.current) return;
    laeuftJetzt.current = true;
    setLaeuft(true);
    const ok = await formularHinzufuegen(v, umfangDa && inUmfang);
    laeuftJetzt.current = false;
    setLaeuft(false);
    if (ok) onClose();
  };

  return (
    <Modal titel="Formular hinzufügen" kopf onClose={onClose} breit className="fh">
      <form
        className="fo-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void los();
        }}
      >
        <p className="muted small-text">
          Aus {vorlagenordner ? 'dem Vorlagenordner und ' : ''}den Formularen der anderen Projekte – je Formular der neueste Stand. Angelegt wird eine Kopie mit geleerten Eingaben.
          {!vorlagenordner && ' Leere Vorlagen lassen sich unter Datei › Einstellungen › Pfade und Benennung als Vorlagenordner angeben.'}
        </p>
        <input type="search" placeholder="Formular suchen …" value={suche} onChange={(e) => setSuche(e.target.value)} aria-label="Formular suchen" />
        {!vorlagen && <p className="muted small-text">Formulare werden gesucht …</p>}
        {vorlagen && !liste.length && <Leerzustand klein>Keine passenden Formulare gefunden.</Leerzustand>}
        {!!liste.length && (
          <ul className="list fh-liste" aria-label="Verfügbare Formulare">
            {liste.map((v) => (
              <ListenEintrag
                key={`${v.root}|${v.pfad}`}
                aktiv={wahl === v}
                onWahl={() => setWahl(v)}
                onDoppelklick={() => {
                  setWahl(v);
                  void los(v);
                }}
                symbol="formular"
                zusatz={`${v.datei} · ${v.herkunft}${v.geaendert ? ` · ${datumText(v.geaendert)}` : ''}`}
                rechts={vorhanden.has(v.name.toLowerCase()) && <span className="marke">schon im Projekt</span>}
              >
                {v.name}
              </ListenEintrag>
            ))}
          </ul>
        )}
        {umfangDa && (
          <label className="toggle block">
            <input type="checkbox" checked={inUmfang} onChange={(e) => setInUmfang(e.target.checked)} /> <span>in den Antragsumfang aufnehmen</span>
          </label>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!wahl || laeuft}>
            {laeuft ? 'Lege an …' : 'Hinzufügen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
