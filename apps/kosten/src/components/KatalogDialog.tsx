import { useId, useState } from 'react';
import { anzahl, zahlText } from '@core/format';
import { pickFile, saveTextFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { safeFileName } from '@core/platform/projektDatei';
import { kgName } from '@core/din276';
import type { Katalog } from '../katalog';
import { katalogAusProjekt, katalogCsv, katalogJson, leseKatalog, textAusBytes, uebernahmeAus } from '../katalog';
import { katalogHinterlegen, katalogLesen, useKatalog } from '../katalogSpeicher';
import { MENGEN_INFO } from '../mengen';
import { datumText } from '@core/datum';
import type { MengenBezug } from '../mengen';
import { addPositionen, mitUmsatzsteuer, setKosten, useKosten } from '../store';
import { Modal } from '@core/ui/Dialog';
import { Leerzustand } from '@core/ui/Leerzustand';
import { bestaetigen } from '@core/ui/Rueckfrage';

const log = logger('katalog');
const fehlerText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const bezugKurz = (b: string, einheit?: string) =>
  b === 'pauschal' ? 'psch' : b === 'prozent' ? '%' : b === 'menge' ? (einheit ?? 'Stk') : `${MENGEN_INFO[b as MengenBezug].einheit} ${MENGEN_INFO[b as MengenBezug].kurz}`;
const wert = (v: number | undefined) => (v === undefined ? '' : zahlText(v, 2, 0));

/**
 * Kennwertkatalog: laden (JSON/CSV), als Datei speichern, aus den Positionen des Projekts erstellen
 * und Einträge als Positionen übernehmen.
 */
export function KatalogDialog({ onClose }: { onClose: () => void }) {
  const hinterlegt = useKatalog();
  /** nur für diese Sitzung: der Katalog ließ sich nicht hinterlegen (Laufwerk nicht erreichbar, Speicher voll) */
  const [sitzung, setSitzung] = useState<{ katalog: Katalog | null } | null>(null);
  const katalog = sitzung ? sitzung.katalog : hinterlegt.katalog;
  // die Auswahl gehört zu genau diesem Katalog: ersetzt ihn ein anderer Rechner, passen die Nummern nicht mehr
  const [gewaehlt, setGewaehlt] = useState<{ katalog: Katalog | null; nummern: Set<number> }>({ katalog: null, nummern: new Set() });
  const auswahl = gewaehlt.katalog === katalog ? gewaehlt.nummern : new Set<number>();
  const setAuswahl = (nummern: Set<number>) => setGewaehlt({ katalog, nummern });
  const [fehler, setFehler] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const project = useKosten((s) => s.project);

  const hinterlegen = async (k: Katalog | null) => {
    setFehler(null);
    try {
      await katalogHinterlegen(k);
      setSitzung(null);
    } catch (e) {
      log.error('Kennwertkatalog nicht hinterlegt', fehlerText(e));
      setSitzung({ katalog: k });
      setFehler(`Der Katalog ließ sich nicht für das Büro hinterlegen – er gilt nur, bis dieser Dialog geschlossen wird. (${fehlerText(e)})`);
    }
  };

  /** vor dem Ersetzen fragen – nach dem Katalog, der jetzt hinterlegt ist (ein anderer Rechner kann ihn geändert haben) */
  const ersetzenErlaubt = async (womit: string): Promise<boolean> => {
    const jetzt = sitzung ? sitzung.katalog : await katalogLesen().catch(() => katalog);
    return !jetzt || (await bestaetigen('Katalog ersetzen?', `Der hinterlegte Katalog „${jetzt.name}“ wird für das ganze Büro durch ${womit} ersetzt.`, 'Ersetzen', true));
  };

  const laden = async () => {
    const f = await pickFile('.json,.csv,application/json,text/csv');
    if (!f) return;
    try {
      const k = leseKatalog(textAusBytes(new Uint8Array(await f.arrayBuffer())), f.name);
      if (!(await ersetzenErlaubt(`„${k.name}“`))) return;
      await hinterlegen(k);
      log.info(`Kennwertkatalog geladen: ${k.name}`, { eintraege: k.eintraege.length });
    } catch (e) {
      setFehler(fehlerText(e));
    }
  };

  const speichern = async (art: 'csv' | 'json') => {
    if (!katalog) return;
    const name = safeFileName(katalog.name);
    try {
      await saveTextFile(
        art === 'csv'
          ? { defaultName: `${name}.csv`, contents: katalogCsv(katalog), filterName: 'CSV (Excel)', extension: 'csv', mime: 'text/csv' }
          : { defaultName: `${name}.json`, contents: katalogJson(katalog), filterName: 'Kennwertkatalog', extension: 'json', mime: 'application/json' },
      );
    } catch (e) {
      log.error('Katalog speichern fehlgeschlagen', fehlerText(e));
      setFehler(`Der Katalog ließ sich nicht speichern: ${fehlerText(e)}`);
    }
  };

  const ausProjekt = async () => {
    const k = project.kosten;
    if (!k?.positionen.length) return;
    if (!(await ersetzenErlaubt('die Kennwerte dieses Projekts'))) return;
    await hinterlegen(katalogAusProjekt(project.name, k, datumText));
  };

  const uebernehmen = async (welche: Set<number> = auswahl) => {
    if (!katalog || !welche.size) return;
    const eintraege = [...welche].sort((a, b) => a - b).map((i) => katalog.eintraege[i]);
    const { meldungen } = uebernahmeAus(mitUmsatzsteuer(useKosten.getState().project).kosten, katalog, eintraege);
    if (meldungen.length && !(await bestaetigen('Kennwerte übernehmen?', meldungen.join(' '), 'Übernehmen'))) return;
    useKosten.getState().update((alt) => {
      // Projekt ohne Kosten: der Satz des Büros gilt schon für die Umrechnung des Katalogs
      const p = mitUmsatzsteuer(alt);
      const u = uebernahmeAus(p.kosten, katalog, eintraege);
      return setKosten(addPositionen(p, u.positionen), u.patch);
    }, 'Kennwerte übernehmen');
    onClose();
  };

  const formular = useId();
  // Suche nach Kostengruppe (Anfang) oder Bezeichnung; „alle“ bezieht sich auf die gefundenen Einträge
  const s = suche.trim().toLowerCase();
  const treffer = katalog
    ? katalog.eintraege.map((e, i) => ({ e, i })).filter(({ e }) => !s || e.kg.startsWith(s) || e.bezeichnung.toLowerCase().includes(s) || kgName(e.kg).toLowerCase().includes(s))
    : [];
  const alle = treffer.map(({ i }) => i);
  const alleGewaehlt = alle.length > 0 && alle.every((i) => auswahl.has(i));
  const toggle = (i: number) => {
    const s = new Set(auswahl);
    if (s.has(i)) s.delete(i);
    else s.add(i);
    setAuswahl(s);
  };

  return (
    <Modal titel="Kennwertkatalog" tabelle kopf onClose={onClose}>
      {/* Enter übernimmt die Auswahl; das Formular steht neben Tabelle und Knöpfen (Attribut form), damit die Knöpfe zum
          Laden und Speichern nicht dazugehören */}
      <form
        id={formular}
        onSubmit={(ev) => {
          ev.preventDefault();
          void uebernehmen();
        }}
      />
      <p className="muted small-text">
        Eigene Kennwerte als Datei (JSON oder CSV aus Excel). Der zuletzt geladene Katalog gilt für das ganze Büro; übernommene Kennwerte stehen mit Quelle im Projekt.
      </p>
      <details className="ko-format small-text">
        <summary>Dateiformat</summary>
        <p className="muted">
          CSV mit Semikolon und Dezimalkomma, Spalten <code>KG; Bezeichnung; Bezug; Grundlage; von; Mittel; bis; Bemerkung</code>, davor optional die Zeilen <code># Name:</code>,{' '}
          <code># Quelle:</code>, <code># Stand:</code>, <code># Index:</code> und <code># Umsatzsteuer:</code> („netto“ oder „brutto 19 %“). Bezug als Kürzel (BGF, AWF …), „psch“ oder „%“ (dann
          Grundlage, z. B. „300 + 400“); ein anderer Text gilt als eigene Einheit.
        </p>
      </details>
      <div className="button-row">
        <button className="small" onClick={laden}>
          Katalog laden …
        </button>
        <button
          className="small"
          onClick={() => void ausProjekt()}
          disabled={!project.kosten?.positionen.length}
          title={project.kosten?.positionen.length ? 'Kennwerte der Positionen dieses Projekts als Katalog für das nächste Projekt' : 'Erst Positionen anlegen'}
        >
          Aus Projektpositionen erstellen
        </button>
        {katalog && (
          <>
            <button className="small" onClick={() => void speichern('csv')}>
              Als CSV speichern …
            </button>
            <button className="small" onClick={() => void speichern('json')}>
              Als JSON speichern …
            </button>
            <button
              className="small danger"
              onClick={async () => {
                if (
                  await bestaetigen(
                    'Katalog entfernen?',
                    `Der hinterlegte Katalog „${katalog.name}“ wird für das ganze Büro entfernt. Bereits übernommene Positionen bleiben im Projekt.`,
                    'Entfernen',
                    true,
                  )
                )
                  await hinterlegen(null);
              }}
            >
              Katalog entfernen
            </button>
          </>
        )}
      </div>
      {(fehler ?? hinterlegt.fehler) && (
        <p className="meldung fehler" role="alert">
          {fehler ?? hinterlegt.fehler}
        </p>
      )}
      {katalog ? (
        <>
          <p className="small-text">
            <strong>{katalog.name}</strong>
            {katalog.quelle && ` · Quelle: ${katalog.quelle}`}
            {katalog.stand && ` · Stand: ${katalog.stand}`}
            {katalog.index !== undefined && ` · Baupreisindex ${zahlText(katalog.index, 3, 0)}`}
            {katalog.brutto !== undefined && ` · ${katalog.brutto ? 'brutto' : 'netto'}`} · {anzahl(katalog.eintraege.length, 'Eintrag', 'Einträge')}
          </p>
          <input
            type="search"
            className="ko-katalog-suche"
            value={suche}
            autoFocus
            aria-label="Katalog durchsuchen"
            placeholder="Suchen: Kostengruppe oder Bezeichnung"
            onChange={(ev) => setSuche(ev.target.value)}
            onKeyDown={(ev) => {
              // Enter: bei genau einem Treffer diesen übernehmen, sonst die Auswahl
              if (ev.key !== 'Enter') return;
              ev.preventDefault();
              void uebernehmen(!auswahl.size && treffer.length === 1 ? new Set([treffer[0].i]) : auswahl);
            }}
          />
          <div className="ko-katalog">
            <table className="summary-table text oben waehlbar fest">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      checked={alleGewaehlt}
                      aria-label={s ? 'Alle gefundenen Einträge auswählen' : 'Alle Einträge auswählen'}
                      onChange={(ev) => {
                        const n = new Set(auswahl);
                        for (const i of alle)
                          if (ev.target.checked) n.add(i);
                          else n.delete(i);
                        setAuswahl(n);
                      }}
                    />
                  </th>
                  <th>KG</th>
                  <th>Bezeichnung</th>
                  <th>Bezug</th>
                  <th className="num">von</th>
                  <th className="num">Mittel</th>
                  <th className="num">bis</th>
                </tr>
              </thead>
              <tbody>
                {treffer.map(({ e, i }) => (
                  <tr
                    key={i}
                    onClick={() => toggle(i)}
                    onDoubleClick={() => void uebernehmen(new Set([i]))}
                    className={auswahl.has(i) ? 'selected' : ''}
                    aria-selected={auswahl.has(i)}
                    title="Klick: auswählen · Doppelklick: sofort übernehmen"
                  >
                    <td>
                      <input
                        type="checkbox"
                        form={formular}
                        checked={auswahl.has(i)}
                        aria-label={`KG ${e.kg} ${e.bezeichnung} auswählen`}
                        onChange={() => toggle(i)}
                        onClick={(ev) => ev.stopPropagation()}
                      />
                    </td>
                    <td>{e.kg}</td>
                    <td>
                      {e.bezeichnung}
                      {e.bezeichnung !== kgName(e.kg) && kgName(e.kg) && <div className="muted small-text">{kgName(e.kg)}</div>}
                    </td>
                    <td>
                      {bezugKurz(e.bezug, e.einheit)}
                      {e.basis && ` von ${e.basis.join(' + ')}`}
                    </td>
                    <td className="num">{wert(e.von)}</td>
                    <td className="num">{wert(e.mittel)}</td>
                    <td className="num">{wert(e.bis)}</td>
                  </tr>
                ))}
                {!treffer.length && (
                  <tr className="leer">
                    <td colSpan={7}>Kein Eintrag passt zu „{suche}“.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <Leerzustand titel="Noch kein Katalog hinterlegt">Einen Katalog laden oder aus den Positionen eines fertigen Projekts erstellen.</Leerzustand>
      )}
      <div className="dialog-buttons">
        {katalog && <span className="muted small-text ko-katalog-info">{auswahl.size ? `${auswahl.size} ausgewählt` : 'Einträge ankreuzen oder doppelklicken'}</span>}
        <button onClick={onClose}>Schließen</button>
        <button type="submit" form={formular} className="primary" disabled={!auswahl.size} title={auswahl.size ? undefined : 'Erst Einträge auswählen'}>
          Als Positionen übernehmen{auswahl.size ? ` (${auswahl.size})` : ''}
        </button>
      </div>
    </Modal>
  );
}
