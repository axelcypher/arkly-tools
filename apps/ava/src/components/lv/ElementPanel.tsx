import { Leerzustand } from '@core/ui/Leerzustand';
import { anzahl } from '@core/format';
import { useState } from 'react';
import type { Abschnitt, Hinweis, Lv, LvElement, Position, PositionsArt } from '../../lv/modell';
import { aendereElement, finde, POSITIONSARTEN } from '../../lv/modell';
import { summen } from '../../lv/rechnen';
import { euro } from '../../anzeige';
import { useAva } from '../../store';
import { Field, NumberField, TextField } from '@core/ui/fields';
import { EINHEITEN } from './einheiten';
import { Langtext } from './Langtext';
import { AlsVorlageSpeichern, Textbibliothek } from './Textbibliothek';
import { useVertragGesperrt } from './Vertrag';

export { EINHEITEN };

/** Änderung der Einheit; Stunden (h, Std.) machen die Position zur Stundenlohnarbeit */
export const einheitPatch = (einheit: string): Partial<Position> => ({ einheit, ...(/^(h|std\.?)$/i.test(einheit.trim()) ? { stundenlohn: true } : {}) });

/** Eigenschaften des gewählten LV-Elements: Texte, Menge, Einheit, Art, Kostengruppe */
export function ElementPanel({ onZurueck }: { onZurueck?: () => void } = {}) {
  const offen = useAva((s) => s.lv)!;
  const auswahl = useAva((s) => s.auswahl);
  const markierung = useAva((s) => s.markierung);
  const [bibliothek, setBibliothek] = useState(false);
  const [speichern, setSpeichern] = useState(false);
  /** Rückmeldung nach „Als Vorlage speichern“ (gilt für das Element, an dem gespeichert wurde) */
  const [gespeichert, setGespeichert] = useState<{ id: string; text: string } | null>(null);
  const lv = offen.lv;
  const f = auswahl ? finde(lv.elemente, auswahl) : null;
  const el = f?.el;
  /** beauftragte Position: Angaben des Vertrags nur zur Anzeige */
  const gesperrt = useVertragGesperrt();
  const fest = gesperrt.has(el?.id ?? '');
  /** Abschnitt mit beauftragten Positionen: seine OZ ist Teil ihrer OZ */
  const ozFest = fest || (el?.art === 'abschnitt' && enthaeltGesperrte(el.kinder, gesperrt));
  const setze = <T extends LvElement>(patch: Partial<T>) => {
    if (!el) return false;
    return useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (e) => ({ ...e, ...patch }) as LvElement) }), el.art === 'position' ? 'Position geändert' : el.art === 'abschnitt' ? 'Abschnitt geändert' : 'Hinweis geändert');
  };
  const nurAslv = offen.format === 'aslv';

  // Esc im Panel führt zurück in die Tabelle (die Felder setzen ihren Wert dabei selbst zurück)
  const tasten = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented && onZurueck) onZurueck();
  };

  // nur, was es (nach Rückgängig) noch gibt – wie die Tabelle
  const vorhanden = markierung.filter((id) => finde(lv.elemente, id));
  if (vorhanden.length > 1) return <MehrfachPanel ids={vorhanden} lv={lv} nurAslv={offen.format === 'aslv'} />;
  if (!el) {
    return (
      <div className="ava-panel">
        <Leerzustand klein>Ein Element in der Tabelle wählen, um Kurz- und Langtext, Menge, Einheit und Art zu bearbeiten.</Leerzustand>
        <p className="muted small-text">Tastatur in der Tabelle: ↑/↓ wählen, Enter bearbeiten (Esc zurück), Einfg neue Position, Strg+D duplizieren, Entf entfernen, Strg+Z rückgängig, Strg+S speichern.</p>
      </div>
    );
  }
  const pfadText = f!.pfad.map((a) => `${a.oz} ${a.kurztext}`).join(' › ');

  return (
    <div className="ava-panel" onKeyDown={tasten}>
      <div className="ava-panel-kopf">
        <span className="marke">{el.art === 'position' ? 'Position' : el.art === 'abschnitt' ? 'Abschnitt' : (el as Hinweis).vorbemerkung ? 'Vorbemerkung' : 'Hinweis'}</span>
        {pfadText && <span className="muted small-text">{pfadText}</span>}
      </div>
      {fest && (
        <p className="meldung ava-panel-fest" id="ava-panel-fest">
          Beauftragte Position: Text, LV-Menge (Vordersatz), Einheit, Art und OZ gehören zum Auftrag. Geänderte oder zusätzliche Leistungen über einen Nachtrag; abweichende Mengen werden im Aufmaß abgerechnet (§ 2 Abs. 3 VOB/B).
        </p>
      )}
      {el.art !== 'hinweis' && (
        <Field label="OZ" hint={el.art === 'position' ? `Stellen nach der Maske: ${lv.ozMaske.position.stellen}` : undefined}>
          <TextField value={el.oz} nurLesen={ozFest} beschreibung={fest ? 'ava-panel-fest' : undefined} title={ozFest && !fest ? 'Der Abschnitt enthält beauftragte Positionen – seine OZ gehört zu ihren' : undefined} onChange={(oz) => setze<Position | Abschnitt>({ oz })} className="ava-oz-eingabe" />
        </Field>
      )}
      <Field label={el.art === 'position' ? 'Kurztext' : el.art === 'abschnitt' ? 'Bezeichnung' : 'Überschrift'}>
        <TextField value={el.kurztext} nurLesen={fest} beschreibung={fest ? 'ava-panel-fest' : undefined} onChange={(kurztext) => setze({ kurztext })} feld="kurztext" />
      </Field>
      {el.art === 'position' && <PositionFelder pos={el} setze={setze} nurAslv={nurAslv} fest={fest} />}
      {el.art === 'hinweis' && (
        <label className="toggle">
          <input type="checkbox" checked={!!el.vorbemerkung} onChange={(e) => setze<Hinweis>({ vorbemerkung: e.target.checked })} /> Vorbemerkung (vor der Gliederung)
        </label>
      )}
      {el.art === 'abschnitt' && <AbschnittInfo a={el} />}
      <div className="field ava-langtext-feld">
        <span className="field-label">{el.art === 'position' ? 'Langtext' : 'Text'}</span>
        <Langtext key={el.id} wert={el.langtext} nurLesen={fest} onChange={(langtext) => setze({ langtext })} />
      </div>
      {el.art !== 'abschnitt' && (
        <div className="button-row">
          <button className="small" disabled={fest} onClick={() => setBibliothek(true)} title={fest ? 'Beauftragte Position – Änderungen über einen Nachtrag' : el.art === 'position' ? 'Kurz- und Langtext aus den Vorlagetexten übernehmen' : 'Überschrift und Text aus den Vorlagetexten übernehmen'}>
            Text aus Vorlage …
          </button>
          <button
            className="small"
            onClick={() => setSpeichern(true)}
            title={`${el.art === 'position' ? 'Diese Position' : el.vorbemerkung ? 'Diese Vorbemerkung' : 'Diesen Hinweis'} in die Vorlagetexte des Büros aufnehmen`}
          >
            Als Vorlage speichern …
          </button>
          <span className="field-hint" role="status">
            {gespeichert?.id === el.id ? gespeichert.text : ''}
          </span>
        </div>
      )}
      {speichern && el.art !== 'abschnitt' && <AlsVorlageSpeichern el={el} lv={lv} onClose={() => setSpeichern(false)} onGespeichert={(text) => setGespeichert({ id: el.id, text })} />}
      {bibliothek && el.art === 'position' && (
        <Textbibliothek
          ersetzen
          arten={['position']}
          onClose={() => setBibliothek(false)}
          onUebernehmen={(v) => setze<Position>({ kurztext: v.kurztext, langtext: v.langtext, ...(v.einheit ? { einheit: v.einheit } : {}), ...(v.kostengruppe ? { kostengruppe: v.kostengruppe } : {}) })}
        />
      )}
      {bibliothek && el.art === 'hinweis' && (
        <Textbibliothek ersetzen arten={['vorbemerkung', 'hinweis']} startArt={el.vorbemerkung ? 'vorbemerkung' : 'hinweis'} onClose={() => setBibliothek(false)} onUebernehmen={(v) => setze<Hinweis>({ kurztext: v.kurztext, langtext: v.langtext })} />
      )}
    </div>
  );
}

function PositionFelder({ pos, setze, nurAslv, fest }: { pos: Position; setze: (p: Partial<Position>) => boolean; nurAslv: boolean; fest: boolean }) {
  const offen = useAva((s) => s.lv)!;
  const gb = summen(offen.lv).positionen.get(pos.id)?.get(0);
  const kgs = [...new Set(collectKg(offen.lv.elemente))].sort();
  return (
    <>
      <div className="feldraster buendig fuellend ava-feld-reihe">
        <Field label="Menge">
          <NumberField allowEmpty digits="frei" value={pos.menge ?? undefined} nurLesen={fest} beschreibung={fest ? 'ava-panel-fest' : undefined} onChange={(menge) => setze({ menge: menge ?? null })} />
        </Field>
        <Field label="Einheit">
          <TextField value={pos.einheit} nurLesen={fest} beschreibung={fest ? 'ava-panel-fest' : undefined} onChange={(einheit) => setze(einheitPatch(einheit))} list="ava-einheiten" />
          <datalist id="ava-einheiten">
            {EINHEITEN.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
        </Field>
        <Field label={pos.nachtrag && offen.lv.auftrag ? 'EP geprüft (Nachtrag)' : 'EP Kostenansatz'}>
          <NumberField allowEmpty value={pos.preise['0']?.ep ?? undefined} digits={2} onChange={(ep) => setze({ preise: { ...pos.preise, '0': { ...pos.preise['0'], ep: ep ?? null } } })} />
        </Field>
      </div>
      <div className="feldraster buendig fuellend ava-feld-reihe">
        <Field label="Art der Position" hint={POSITIONSARTEN.find((a) => a.id === pos.positionsart)?.text}>
          <select value={pos.positionsart} disabled={fest} title={fest ? 'Beauftragte Position – Änderungen über einen Nachtrag' : undefined} onChange={(e) => setze({ positionsart: e.target.value as PositionsArt })}>
            {POSITIONSARTEN.map((a) => (
              <option key={a.id} value={a.id} disabled={nurAslv && a.nurEigen && a.id !== pos.positionsart} title={nurAslv && a.nurEigen ? 'Nur im eigenen LV-Format – die LV-Datei kennt nur Normal- und Bedarfspositionen' : a.text}>
                {a.name}
                {nurAslv && a.nurEigen ? ' (nur eigenes Format)' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Kostengruppe (DIN 276)">
          <TextField value={pos.kostengruppe ?? ''} onChange={(kostengruppe) => setze({ kostengruppe: kostengruppe.trim() || undefined })} list="ava-kg" />
          <datalist id="ava-kg">
            {kgs.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </Field>
        <Field label="Nachtrag" hint="0 = Hauptauftrag">
          <NumberField allowEmpty digits="frei" value={pos.nachtrag ?? 0} nurLesen={fest} beschreibung={fest ? 'ava-panel-fest' : undefined} onChange={(n) => setze({ nachtrag: n ? Math.round(n) : undefined })} />
        </Field>
      </div>
      <div className="ava-panel-summe">
        Gesamtbetrag Kostenansatz: <strong>{gb !== undefined ? euro(gb) : '—'}</strong>
      </div>
    </>
  );
}

function enthaeltGesperrte(el: LvElement[], gesperrt: Set<string>): boolean {
  return el.some((e) => gesperrt.has(e.id) || (e.art === 'abschnitt' && enthaeltGesperrte(e.kinder, gesperrt)));
}

function collectKg(el: LvElement[]): string[] {
  return el.flatMap((e) => (e.art === 'abschnitt' ? collectKg(e.kinder) : e.art === 'position' && e.kostengruppe ? [e.kostengruppe] : []));
}

function AbschnittInfo({ a }: { a: Abschnitt }) {
  const offen = useAva((s) => s.lv)!;
  const s = summen(offen.lv).abschnitte.get(a.id);
  const anzahlPositionen = (function zaehle(el: LvElement[]): number {
    return el.reduce((n, e) => n + (e.art === 'position' ? 1 : e.art === 'abschnitt' ? zaehle(e.kinder) : 0), 0);
  })(a.kinder);
  return (
    <div className="ava-panel-summe">
      {anzahl(anzahlPositionen, 'Position', 'Positionen')} · Summe Kostenansatz: <strong>{euro(s?.get(0) ?? 0)}</strong>
    </div>
  );
}

/**
 * Eigenschaften bei Mehrfachauswahl: was für alle gewählten Positionen gemeinsam gilt – Kostengruppe und Art (ein
 * Schritt im Verlauf). Ein Feld mit verschiedenen Werten bleibt leer und nennt das.
 */
function MehrfachPanel({ ids, lv, nurAslv }: { ids: string[]; lv: Lv; nurAslv: boolean }) {
  const elemente = ids.map((id) => finde(lv.elemente, id)?.el).filter((e): e is LvElement => !!e);
  const pos = elemente.filter((e): e is Position => e.art === 'position');
  const kgs = new Set(pos.map((p) => p.kostengruppe ?? ''));
  const arten = new Set(pos.map((p) => p.positionsart));
  const fuerAlle = (patch: Partial<Position>) =>
    useAva.getState().lvAendern((l) => ({ ...l, elemente: pos.reduce((liste, p) => aendereElement(liste, p.id, (e) => ({ ...(e as Position), ...patch })), l.elemente) }), `${pos.length} Positionen geändert`);
  const abschnitte = elemente.filter((e) => e.art === 'abschnitt').length;
  const sonst = elemente.length - pos.length - abschnitte;
  const teile = [pos.length && anzahl(pos.length, 'Position', 'Positionen'), abschnitte && anzahl(abschnitte, 'Abschnitt', 'Abschnitte'), sonst && anzahl(sonst, 'Hinweis', 'Hinweise')].filter(Boolean);
  return (
    <div className="ava-panel">
      <div className="ava-panel-kopf">
        <span className="marke">{elemente.length} gewählt</span>
        <span className="muted small-text">{teile.join(', ')}</span>
      </div>
      {pos.length > 0 ? (
        <>
          <Field label="Kostengruppe (DIN 276)" hint={kgs.size > 1 ? 'verschieden – eine Eingabe gilt für alle gewählten Positionen' : 'gilt für alle gewählten Positionen'}>
            <TextField value={kgs.size === 1 ? [...kgs][0] : ''} placeholder={kgs.size > 1 ? 'verschieden' : undefined} onChange={(kg) => fuerAlle({ kostengruppe: kg.trim() || undefined })} />
          </Field>
          <Field label="Art der Position" hint={arten.size > 1 ? 'verschieden' : undefined}>
            <select value={arten.size === 1 ? [...arten][0] : ''} onChange={(e) => e.target.value && fuerAlle({ positionsart: e.target.value as PositionsArt })}>
              {arten.size > 1 && <option value="">verschieden</option>}
              {POSITIONSARTEN.map((a) => (
                <option key={a.id} value={a.id} disabled={nurAslv && !!a.nurEigen && !(arten.size === 1 && arten.has(a.id))}>
                  {a.name}
                  {nurAslv && a.nurEigen ? ' (nicht in .aslv)' : ''}
                </option>
              ))}
            </select>
          </Field>
        </>
      ) : (
        <p className="muted">Keine Position gewählt – Kostengruppe und Art gelten nur für Positionen.</p>
      )}
      <p className="muted small-text">
        Strg+C/X/V, Strg+D und Entf wirken auf alle gewählten Elemente. Verschieben: ziehen – oder Strg+X, Zielzeile wählen, Strg+V. Esc wählt nur die zuletzt angeklickte Zeile.
      </p>
    </div>
  );
}
