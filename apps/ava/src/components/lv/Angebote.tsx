import { Leerzustand } from '@core/ui/Leerzustand';
import { useMemo, useState } from 'react';
import { bestaetigen, frageText } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { AnsichtKarte } from '../AnsichtKarte';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import type { Bieter, Position } from '../../lv/modell';
import { heuteIso } from '@core/datum';
import { aendereElement } from '../../lv/modell';
import { ASLV_NICHT_GESPEICHERT } from '../../format/aslv';
import { auffaellig, gewerteteBieter, rangfolge, spiegelzeile, summen, abstandText } from '../../lv/rechnen';
import { euro, zahlDE } from '../../anzeige';
import { useAva } from '../../store';
import { DatumField, NumberField, TextField } from '@core/ui/fields';
import { zeilenVon } from './LvEditor';
import { PreisspiegelDruck } from './PreisspiegelDruck';
import { angebotEinlesen } from './Gaeb';
import { NiederschriftDruck, VergabeAnsicht, VergabevorschlagDruck } from './Vergabe';
import { useVertragGesperrt } from './Vertrag';

type Modus = 'spiegel' | 'erfassen' | 'vergabe';
type DruckArt = 'spiegel' | 'niederschrift' | 'vorschlag';

/** Angebotsprüfung: Bieter verwalten, Einheitspreise erfassen, Preisspiegel mit Rangfolge, Vergabe (Niederschrift, Prüfung, Vorschlag) */
export function Angebote() {
  const offen = useAva((s) => s.lv)!;
  const lv = offen.lv;
  const [modus, setModus] = useState<Modus>('spiegel');
  /** festgeschriebene Positionen: Preise des Auftragnehmers nur zur Anzeige, ebenso sein Nachlass */
  const gesperrt = useVertragGesperrt();
  const anFest = (id: number) => lv.auftrag?.bieterId === id && gesperrt.size > 0;
  const [bieterId, setBieterId] = useState<number>(() => lv.bieter.find((b) => b.id !== 0)?.id ?? 0);
  const [druck, setDruck] = useState<DruckArt | null>(null);
  const [nurAuffaellige, setNurAuffaellige] = useState(false);
  const [nurAbschnitte, setNurAbschnitte] = useState(false);
  const s = useMemo(() => summen(lv), [lv]);
  const rang = useMemo(() => rangfolge(lv, s), [lv, s]);
  const gewertet = gewerteteBieter(lv);
  const aendern = useAva.getState().lvAendern;
  const zeilen = useMemo(() => zeilenVon(lv), [lv]);
  const nurAslv = offen.format === 'aslv';
  const aslvHinweis = (was: string) => `${was}: wird in LV-Dateien (.aslv) nicht gespeichert – im eigenen Format (.oalv) möglich`;

  const bieterSetzen = (id: number, patch: Partial<Bieter>) => aendern((l) => ({ ...l, bieter: l.bieter.map((b) => (b.id === id ? { ...b, ...patch } : b)) }), 'Bieter geändert');

  const neuerBieter = async () => {
    const name = await frageText('Bieter hinzufügen', '', 'Hinzufügen', 'Name des Bieters (Firma)');
    if (!name?.trim()) return;
    const id = Math.max(9, ...lv.bieter.map((b) => b.id)) + 1;
    aendern((l) => ({ ...l, bieter: [...l.bieter, { id, name: name.trim(), ...(nurAslv ? {} : { angebotsdatum: heuteIso() }) }] }), 'Bieter hinzugefügt');
    setBieterId(id);
    setModus('erfassen');
  };

  const bieterEntfernen = async (b: Bieter) => {
    if (b.id === 0) return;
    if (lv.auftrag?.bieterId === b.id) return;
    if (!(await bestaetigen('Bieter entfernen?', `„${b.name}“ mit allen Preisen aus dem LV entfernen? (Rückgängig mit Strg+Z)`, 'Entfernen', true))) return;
    const ohnePreise = (el: typeof lv.elemente): typeof lv.elemente =>
      el.map((e) => {
        if (e.art === 'abschnitt') return { ...e, kinder: ohnePreise(e.kinder) };
        if (e.art !== 'position') return e;
        const preise = { ...e.preise };
        delete preise[String(b.id)];
        return { ...e, preise };
      });
    aendern((l) => ({ ...l, bieter: l.bieter.filter((x) => x.id !== b.id), elemente: ohnePreise(l.elemente) }), 'Bieter entfernt');
  };

  const preisSetzen = (pos: Position, id: number, ep: number | null) =>
    aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, pos.id, (p) => ({ ...(p as Position), preise: { ...(p as Position).preise, [String(id)]: { ...(p as Position).preise[String(id)], ep } } })) }), 'Einheitspreis geändert');

  const b = lv.bieter.find((x) => x.id === bieterId);

  const werkzeuge = (
    <Werkzeugleiste
      name="Werkzeuge Angebote"
      teile={[
        {
          id: 'ansicht',
          gruppe: true,
          inhalt: (
            <div className="segment" role="group" aria-label="Ansicht">
              <button className={modus === 'spiegel' ? 'active' : ''} aria-pressed={modus === 'spiegel'} onClick={() => setModus('spiegel')}>
                Preisspiegel
              </button>
              <button className={modus === 'erfassen' ? 'active' : ''} aria-pressed={modus === 'erfassen'} onClick={() => setModus('erfassen')}>
                Preise erfassen
              </button>
              <button className={modus === 'vergabe' ? 'active' : ''} aria-pressed={modus === 'vergabe'} onClick={() => setModus('vergabe')}>
                Vergabe
              </button>
            </div>
          ),
        },
        {
          id: 'bieter',
          inhalt: (
            <button onClick={() => void neuerBieter()} title="Bieter hinzufügen">
              <Symbol name="plus" /> Bieter …
            </button>
          ),
        },
        ...(modus === 'spiegel'
          ? [
              {
                id: 'auffaellig',
                rang: 1,
                inhalt: (
                  <label className="toggle">
                    <input type="checkbox" checked={nurAuffaellige} onChange={(e) => setNurAuffaellige(e.target.checked)} /> nur auffällige Preise (±30 % vom Mittel)
                  </label>
                ),
                menue: { text: 'Nur auffällige Preise (±30 % vom Mittel)', haken: nurAuffaellige, aktion: () => setNurAuffaellige(!nurAuffaellige) },
              },
              {
                id: 'abschnitte',
                rang: 2,
                inhalt: (
                  <label className="toggle" title="Kurzer Preisspiegel: nur die Summen der Abschnitte">
                    <input type="checkbox" checked={nurAbschnitte} onChange={(e) => setNurAbschnitte(e.target.checked)} /> nur Abschnitte
                  </label>
                ),
                menue: { text: 'Nur Abschnitte (Summen)', haken: nurAbschnitte, aktion: () => setNurAbschnitte(!nurAbschnitte) },
              },
            ]
          : []),
        { abstand: true },
        {
          id: 'drucken',
          inhalt:
            modus === 'vergabe' ? (
              <button className="primary" onClick={() => setDruck('vorschlag')} disabled={!gewertet.length} title={gewertet.length ? 'Vergabevorschlag mit rechnerischer Prüfung drucken bzw. als PDF' : 'Erst Preise erfassen'}>
                Vergabevorschlag drucken …
              </button>
            ) : (
              <button className="primary" onClick={() => setDruck('spiegel')} disabled={!gewertet.length} title={gewertet.length ? 'Preisspiegel drucken bzw. als PDF' : 'Erst Preise erfassen'}>
                Preisspiegel drucken …
              </button>
            ),
        },
      ]}
      mehr={() => [
        {
          text: 'Angebot aus GAEB (X84, D84) …',
          titel: 'Angebot eines Bieters als GAEB-Datei (X84 bzw. D84) einlesen – Preise über die Ordnungszahl',
          aktion: () =>
            void angebotEinlesen().then((id) => {
              if (id !== null) setBieterId(id);
            }),
        },
        { trenner: true as const },
        { text: 'Niederschrift über die Öffnung drucken …', titel: 'Niederschrift über die Öffnung der Angebote drucken bzw. als PDF', aktion: () => setDruck('niederschrift'), deaktiviert: lv.bieter.every((x) => x.id === 0), hinweis: lv.bieter.every((x) => x.id === 0) ? 'keine Bieter' : undefined },
        ...(modus === 'vergabe' ? [{ text: 'Preisspiegel drucken …', aktion: () => setDruck('spiegel'), deaktiviert: !gewertet.length }] : [{ text: 'Vergabevorschlag drucken …', aktion: () => setDruck('vorschlag'), deaktiviert: !gewertet.length }]),
      ]}
    />
  );

  return (
    <>
      <AnsichtKarte titel="Angebote" className={`ava-angebote ava-angebote-${modus}`} leiste={werkzeuge}>
        <div className="ava-bieter-liste">
          <table className={`summary-table text felder fest${modus === 'erfassen' ? ' waehlbar' : ''}`}>
            <thead>
              <tr>
                <th>Rang</th>
                <th>Bieter</th>
                <th>Angebot vom</th>
                <th className="num">Summe netto</th>
                <th className="num">Nachlass %</th>
                <th className="num">nach Nachlass</th>
                <th className="num">brutto</th>
                <th className="num">Abstand</th>
                <th>Preise</th>
                <th title={nurAslv ? aslvHinweis(ASLV_NICHT_GESPEICHERT.bieterStatus) : 'Im Preisspiegel und in der Rangfolge werten'}>gewertet</th>
                <th>
                  <span className="nur-vorlesen">Entfernen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lv.bieter.map((x) => {
                const sb = s.bieter.get(x.id);
                const r = rang.find((y) => y.id === x.id);
                return (
                  <tr
                    key={x.id}
                    className={`${modus === 'erfassen' && x.id === bieterId ? 'selected ' : ''}${lv.auftrag?.bieterId === x.id ? 'ava-auftrag ' : ''}${x.ausgeschlossen ? 'ava-ausgeschlossen' : ''}`}
                    aria-selected={modus === 'erfassen' ? x.id === bieterId : undefined}
                    onClick={modus === 'erfassen' ? () => setBieterId(x.id) : undefined}
                  >
                    <td>{x.id === 0 ? '—' : (r?.rang ?? '')}</td>
                    <td>
                      {x.id === 0 ? (
                        <span title="Vom Planer bepreistes LV (Kostenansatz) – kein Angebot">{x.name}</span>
                      ) : (
                        <TextField className="ava-bieter-name" label="Name des Bieters" value={x.name} onChange={(name) => bieterSetzen(x.id, { name: name.trim() || x.name })} />
                      )}
                      {lv.auftrag?.bieterId === x.id && <span className="marke ok ava-nach-text">Auftrag</span>}
                      {r?.unvollstaendig && (
                        <span className="marke warnung ava-nach-text" title="Angebot ohne alle geforderten Preise – Ausschluss prüfen (§ 16a Abs. 2 VOB/A); steht hinter den vollständigen Angeboten">
                          unvollständig ({r.ohnePreis} fehlende Preise)
                        </span>
                      )}
                    </td>
                    <td>
                      {x.id !== 0 &&
                        (nurAslv ? (
                          <span className="muted" title={aslvHinweis(ASLV_NICHT_GESPEICHERT.bieterAngebotsdatum)}>
                            {x.angebotsdatum ? x.angebotsdatum.split('-').reverse().join('.') : '—'}
                          </span>
                        ) : (
                          <DatumField label={`Angebot vom, ${x.name}`} value={x.angebotsdatum} onChange={(angebotsdatum) => bieterSetzen(x.id, { angebotsdatum })} />
                        ))}
                    </td>
                    <td className="num">{euro(sb?.ohneNachlass)}</td>
                    <td className="num">
                      {x.id !== 0 && (
                        <span className="ava-prozent">
                          <NumberField allowEmpty digits="frei" label={`Nachlass in Prozent, ${x.name}`} value={x.nachlass ? -x.nachlass : undefined} nurLesen={anFest(x.id)} onChange={(n) => bieterSetzen(x.id, { nachlass: n ? -Math.abs(n) : undefined })} title="Nachlass in Prozent (z. B. 3 für 3 %)" placeholder="0" />
                          <span aria-hidden="true">%</span>
                        </span>
                      )}
                    </td>
                    <td className="num">{euro(sb?.netto)}</td>
                    <td className="num">{euro(sb?.brutto)}</td>
                    <td className="num">{r ? abstandText(r) : ''}</td>
                    <td className={sb && sb.ohnePreis > 0 && x.id !== 0 ? 'ava-ueber' : ''} title={sb && sb.ohnePreis > 0 ? `${sb.ohnePreis} Position(en) ohne Preis` : undefined}>
                      {sb ? `${sb.mitPreis}/${sb.mitPreis + sb.ohnePreis}` : ''}
                    </td>
                    <td>
                      {x.id !== 0 && (
                        <input
                          type="checkbox"
                          checked={!x.ausgeschlossen}
                          disabled={nurAslv}
                          onChange={(e) => bieterSetzen(x.id, { ausgeschlossen: !e.target.checked || undefined })}
                          title={nurAslv ? aslvHinweis(ASLV_NICHT_GESPEICHERT.bieterStatus) : 'Im Preisspiegel und in der Rangfolge werten'}
                          aria-label={`${x.name} werten`}
                        />
                      )}
                    </td>
                    <td>
                      {x.id !== 0 && lv.auftrag?.bieterId !== x.id && (
                        <button className="small icon danger" onClick={(e) => (e.stopPropagation(), void bieterEntfernen(x))} title="Bieter entfernen" aria-label={`Bieter ${x.name} entfernen`}>
                          <Symbol name="schliessen" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {modus === 'erfassen' ? (
          <div className="ava-erfassen">
            <div className="ava-erfassen-kopf">
              <label className="ava-erfassen-wahl">
                <strong>Einheitspreise von</strong>
                <select value={bieterId} onChange={(e) => setBieterId(Number(e.target.value))} aria-label="Bieter, dessen Preise erfasst werden">
                  {lv.bieter.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                      {x.id === 0 ? ' (bepreistes LV)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <span className="muted small-text">Enter springt zur nächsten Position.</span>
            </div>
            <table className="summary-table text felder fest ava-erfassen-tabelle">
              <thead>
                <tr>
                  <th title="Ordnungszahl">OZ</th>
                  <th>Kurztext</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th className="num">EP Kostenansatz</th>
                  <th className="num">EP {b?.name}</th>
                  <th className="num" title="Gesamtbetrag">GB</th>
                  <th className="num" title="Abweichung vom Kostenansatz">Abw.</th>
                </tr>
              </thead>
              <tbody>
                {zeilen.map((z, i) => {
                  const el = z.el;
                  if (el.art !== 'position')
                    return el.art === 'abschnitt' ? (
                      <tr key={el.id} className="gruppe ava-z-abschnitt">
                        <td>{z.oz}</td>
                        <td colSpan={7}>{el.kurztext}</td>
                      </tr>
                    ) : null;
                  const ep = el.preise[String(bieterId)]?.ep ?? null;
                  const ka = el.preise['0']?.ep ?? null;
                  const abw = ep !== null && ka ? ((ep - ka) / ka) * 100 : null;
                  return (
                    <tr key={el.id}>
                      <td className="ava-oz">{z.oz}</td>
                      <td className="ava-kurztext" title={el.kurztext}>
                        {el.kurztext}
                      </td>
                      <td className="num">{zahlDE(el.menge)}</td>
                      <td>{el.einheit}</td>
                      <td className="num">{zahlDE(ka, 2)}</td>
                      <td className="num">
                        <NumberField
                          allowEmpty
                          zelle
                          value={ep ?? undefined}
                          digits={2}
                          label={`EP ${z.oz}`}
                          nurLesen={anFest(bieterId) && gesperrt.has(el.id)}
                          onChange={(n) => preisSetzen(el, bieterId, n ?? null)}
                          onEnter={() => {
                            const naechste = document.querySelectorAll<HTMLInputElement>('.ava-erfassen-tabelle input.zelle');
                            const liste = Array.from(naechste);
                            const hier = liste.findIndex((x) => x === document.activeElement);
                            liste[hier + 1]?.focus();
                          }}
                          placeholder={i === 1 ? '0,00' : undefined}
                        />
                      </td>
                      <td className="num">{s.positionen.get(el.id)?.get(bieterId) !== undefined ? zahlDE(s.positionen.get(el.id)!.get(bieterId)!, 2) : ''}</td>
                      <td className={`num ${abw !== null && Math.abs(abw) > 30 ? 'ava-ueber' : ''}`}>{abw !== null ? `${abw > 0 ? '+' : ''}${zahlDE(abw, 0)} %` : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : modus === 'vergabe' ? (
          <VergabeAnsicht />
        ) : (
          <Preisspiegel nurAuffaellige={nurAuffaellige} nurAbschnitte={nurAbschnitte} />
        )}
      </AnsichtKarte>
      {druck === 'spiegel' && <PreisspiegelDruck onClose={() => setDruck(null)} nurAbschnitte={nurAbschnitte} />}
      {druck === 'niederschrift' && <NiederschriftDruck onClose={() => setDruck(null)} />}
      {druck === 'vorschlag' && <VergabevorschlagDruck onClose={() => setDruck(null)} />}
    </>
  );
}

/** Preisspiegel: Einheitspreise und Gesamtbeträge je Position und Bieter, günstigster grün, auffällige markiert */
export function Preisspiegel({ nurAuffaellige = false, nurAbschnitte = false, druck = false }: { nurAuffaellige?: boolean; nurAbschnitte?: boolean; druck?: boolean }) {
  const offen = useAva((s) => s.lv)!;
  const lv = offen.lv;
  const s = useMemo(() => summen(lv), [lv]);
  const zeilen = useMemo(() => zeilenVon(lv), [lv]);
  const ids = gewerteteBieter(lv);
  const mitKa = lv.bieter.some((b) => b.id === 0);
  const spalten = [...(mitKa ? [0] : []), ...ids];
  const rang = rangfolge(lv, s);
  if (!druck && !ids.length)
    return (
      <Leerzustand titel={lv.bieter.some((b) => b.id !== 0) ? 'Kein Bieter wird gewertet' : 'Noch keine Angebote'}>
        {lv.bieter.some((b) => b.id !== 0) ? 'In der Tabelle oben „gewertet“ ankreuzen.' : 'Mit „Bieter …“ hinzufügen oder „Angebot aus GAEB (X84, D84) …“ einlesen.'}
      </Leerzustand>
    );
  return (
    <div className={`ava-spiegel${druck ? ' ava-spiegel-druck' : ''}`}>
      {!druck && (
        <ul className="legende ava-legende" aria-label="Legende">
          <li>
            <i className="ava-min" /> günstigster EP
          </li>
          <li>
            <i className="ava-legende-max" /> teuerster EP
          </li>
          <li>
            <i className="ava-legende-auffaellig" /> mehr als 30 % vom Mittel (ab drei Preisen)
          </li>
          <li>Bedarfs- und Wahlpositionen grau – zählen nicht zur Summe</li>
        </ul>
      )}
      <table className={`summary-table text${druck ? '' : ' fest'} ava-spiegel-tabelle`}>
        <thead>
          <tr>
            <th rowSpan={2} title="Ordnungszahl">OZ</th>
            <th rowSpan={2}>Kurztext</th>
            <th rowSpan={2} className="num">
              Menge
            </th>
            <th rowSpan={2} title="Einheit">Einh.</th>
            {spalten.map((id) => (
              <th key={id} colSpan={2} className={`ava-spiegel-bieter${id === 0 ? ' ava-spiegel-ka' : ''}`}>
                {lv.bieter.find((b) => b.id === id)?.name}
                {id !== 0 && rang.find((r) => r.id === id) ? (
                  <span className="ava-rang">
                    {' '}
                    {rang.find((r) => r.id === id)!.rang}.{rang.find((r) => r.id === id)!.unvollstaendig ? <span title="Angebot ohne alle geforderten Preise (§ 16a Abs. 2 VOB/A)"> unvollständig</span> : null}
                  </span>
                ) : null}
              </th>
            ))}
            <th rowSpan={2} className="num" title="Mittlerer Einheitspreis der Bieter">
              Mittel EP
            </th>
          </tr>
          <tr>
            {spalten.map((id) => [
              <th key={`${id}e`} className="num" title="Einheitspreis">
                EP
              </th>,
              <th key={`${id}g`} className="num" title="Gesamtbetrag">
                GB
              </th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z) => {
            const el = z.el;
            if (el.art === 'abschnitt') {
              if (nurAuffaellige && !nurAbschnitte) return null;
              return (
                <tr key={el.id} className="gruppe ava-z-abschnitt">
                  <td>{z.oz}</td>
                  <td colSpan={3}>{el.kurztext}</td>
                  {spalten.map((id) => [
                    <td key={`${id}e`} />,
                    <td key={`${id}g`} className="num">
                      {zahlDE(s.abschnitte.get(el.id)?.get(id), 2)}
                    </td>,
                  ])}
                  <td />
                </tr>
              );
            }
            if (el.art !== 'position' || nurAbschnitte) return null;
            const sz = spiegelzeile(el, ids);
            if (nurAuffaellige && !ids.some((id) => auffaellig(sz, id))) return null;
            const ohne = el.positionsart === 'bedarf' || el.positionsart === 'wahl';
            return (
              <tr key={el.id} className={ohne ? 'ava-z-ohne-summe' : ''}>
                <td className="ava-oz">{z.oz}</td>
                <td className="ava-kurztext" title={el.kurztext}>
                  {el.kurztext}
                  {ohne && <span className="marke ava-nach-text">{el.positionsart === 'bedarf' ? 'Bedarf' : 'Wahl'}</span>}
                </td>
                <td className="num">{zahlDE(el.menge)}</td>
                <td>{el.einheit}</td>
                {spalten.map((id) => {
                  const ep = el.preise[String(id)]?.ep;
                  const kl = id === 0 ? 'ava-spiegel-ka' : sz.guenstigster.includes(id) && sz.ep.size > 1 ? 'ava-min' : sz.max === ep && sz.ep.size > 1 ? 'ava-max' : '';
                  return [
                    <td key={`${id}e`} className={`num ${kl}${id !== 0 && auffaellig(sz, id) ? ' ava-auffaellig' : ''}`} title={id !== 0 && sz.abweichung.has(id) ? `${zahlDE(sz.abweichung.get(id)!, 0)} % vom Mittel` : undefined}>
                      {ep != null ? zahlDE(ep, 2) : <span className="muted">–</span>}
                    </td>,
                    <td key={`${id}g`} className={`num ${id === 0 ? 'ava-spiegel-ka' : ''}`}>
                      {zahlDE(s.positionen.get(el.id)?.get(id), 2)}
                    </td>,
                  ];
                })}
                <td className="num muted">{zahlDE(sz.mittel, 2)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          {[
            ['Summe netto', (id: number) => s.bieter.get(id)?.ohneNachlass],
            ['Nachlass', (id: number) => (s.bieter.get(id)?.netto ?? 0) - (s.bieter.get(id)?.ohneNachlass ?? 0) || null],
            ['nach Nachlass', (id: number) => s.bieter.get(id)?.netto],
            [`USt ${lv.kopf.mwst} %`, (id: number) => s.bieter.get(id)?.mwst],
            ['brutto', (id: number) => s.bieter.get(id)?.brutto],
          ].map(([text, f], i) => (
            <tr key={text as string} className={i === 0 || i === 4 ? 'summe' : i === 2 ? 'strong' : undefined}>
              <td colSpan={4}>{text as string}</td>
              {spalten.map((id) => (
                <td key={id} colSpan={2} className={`num${id === 0 ? ' ava-spiegel-ka' : ''}`}>
                  {euro((f as (id: number) => number | null | undefined)(id) ?? null)}
                </td>
              ))}
              <td />
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
}
