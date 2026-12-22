import { anzahl } from '@core/format';
import { Fragment, useMemo, useState } from 'react';
import { AnsichtKarte } from '../AnsichtKarte';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { KOSTENGRUPPEN } from '@core/din276';
import type { GewerkAngaben } from '../../avaDaten';
import { auftragEintragen } from '../../abrechnung/kostenkontrolle';
import { kgAus } from '../../abrechnung/kostengruppen';
import { mitAuftrag } from '../../lv/vergabe';
import { datumDE, euro } from '../../anzeige';
import type { Nachtrag } from '../../lv/modell';
import { heuteIso } from '@core/datum';
import { brutto, rangfolge, summen } from '../../lv/rechnen';
import { ASLV_NICHT_GESPEICHERT } from '../../format/aslv';
import { vollerPfad } from '../../dateien';
import { verwaisteNachtraege } from '../../lv/verwaist';
import { gewerkOrdner, useAva } from '../../store';
import { useVorhandeneLvs, VerwaistHinweis } from './Verwaist';
import { vergabeWechselOk } from './Vergabe';
import { NachtragPruefungDruck, NachtragPruefungTabelle, nachtragPositionAnlegen } from './Nachtrag';
import { Angabe, DatumField, Field, NumberField, TextField } from '@core/ui/fields';

/** Vergabe, Auftragssumme, Nachträge – und die Übernahme in den Kostenanschlag der Kostenkontrolle */
export function AuftragAnsicht({ gewerk }: { gewerk: string }) {
  const projekt = useAva((s) => s.projekt)!;
  const offen = useAva((s) => s.lv);
  const lv = offen?.gewerk === gewerk ? offen.lv : null;
  const s = useMemo(() => (lv ? summen(lv) : null), [lv]);
  const blatt = projekt.kk?.kk.gewerke.find((g) => g.gewerk === gewerk);
  const angaben: GewerkAngaben = projekt.ava.gewerke[gewerk] ?? {};
  const g = gewerkOrdner(projekt, gewerk);
  const [laeuft, setLaeuft] = useState(false);
  /** Nachtrag, dessen Prüfung aufgeklappt ist bzw. gedruckt wird */
  const [offenerNt, setOffenerNt] = useState<number | null>(null);
  const [druckNt, setDruckNt] = useState<number | null>(null);
  const aendern = useAva.getState().lvAendern;
  const ust = lv?.kopf.mwst ?? 19;
  const nurAslv = offen?.format === 'aslv';
  const aslvHinweis = (was: string) => `${was}: wird in LV-Dateien (.aslv) nicht gespeichert – im eigenen Format (.oalv) möglich`;

  const oeffnen = (pfad: string) => void useAva.getState().fs.oeffnen(vollerPfad(projekt.ordner, pfad)).catch((e) => meldung('Datei ließ sich nicht öffnen', pfad, e));

  /** Vergabe vermerken – bei einem unvollständigen Angebot erst nach Rückfrage */
  const vergeben = async (id: number) => {
    const r = rang.find((x) => x.id === id);
    if (!(await vergabeWechselOk(lv!, id))) return;
    if (r?.unvollstaendig && !(await bestaetigen('Unvollständiges Angebot', `Im Angebot von „${lv!.bieter.find((b) => b.id === id)?.name}“ ${r.ohnePreis === 1 ? 'fehlt' : 'fehlen'} ${anzahl(r.ohnePreis, 'Preis', 'Preise')}. Angebote ohne alle geforderten Preise sind in der Regel auszuschließen (§ 16a Abs. 2 VOB/A) – trotzdem die Vergabe an diesen Bieter vermerken?`, 'Trotzdem vermerken'))) return;
    aendern((l) => mitAuftrag(l, id, nurAslv), 'Vergabe vermerkt');
  };

  const angabenSetzen = (patch: Partial<GewerkAngaben>) =>
    void useAva
      .getState()
      .avaAendern((a) => ({ ...a, gewerke: { ...a.gewerke, [gewerk]: { ...a.gewerke[gewerk], ...patch } } }))
      .catch((e) => meldung('Nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben.', e));

  const inKostenkontrolle = async (text: string, datum: string | undefined, betrag: number, firma?: string) => {
    if (!projekt.kk) {
      await meldung('Keine Kostenkontrolle', 'Im Projekt wurde keine Kostenkontrolle gefunden.');
      return;
    }
    try {
      const vorschau = auftragEintragen(projekt.kk.kk, { gewerk, text, datum, betrag, auftragnehmer: firma });
      if (!(await bestaetigen('In die Kostenkontrolle eintragen?', `${text}: ${euro(betrag)} brutto\n\n${vorschau.beschreibung.join('\n')}`, 'Eintragen'))) return;
      setLaeuft(true);
      await useAva.getState().kkSchreiben((kk) => auftragEintragen(kk.kk, { gewerk, text, datum, betrag, auftragnehmer: firma }).aenderungen);
    } catch (e) {
      await meldung('Nicht eingetragen', e instanceof Error ? e.message : String(e), e);
    } finally {
      setLaeuft(false);
    }
  };

  const auftragBieter = lv?.auftrag ? lv.bieter.find((b) => b.id === lv.auftrag!.bieterId) : undefined;
  const auftragNetto = lv?.auftrag ? (lv.auftrag.summeNetto ?? s?.bieter.get(lv.auftrag.bieterId)?.netto ?? 0) : 0;
  /** Soll des Kostenanschlags: Auftrag und beauftragte Nachträge, je Zeile gerundet wie beim Übernehmen */
  const auftragMitNachtraegen = brutto(auftragNetto, ust) + (lv?.nachtraege ?? []).filter((n) => n.status === 'beauftragt').reduce((x, n) => x + brutto(n.betrag ?? s?.nachtraege.get(n.nr) ?? 0, ust), 0);
  const vorhanden = useVorhandeneLvs();
  const verwaist = lv && nurAslv && vorhanden ? verwaisteNachtraege(projekt.ava.nachtraege, gewerk, vorhanden) : [];
  const rang = lv && s ? rangfolge(lv, s) : [];

  /** Beauftragung zurücknehmen gibt die Positionen des Nachtrags wieder frei – erst nachfragen */
  const statusSetzen = async (n: Nachtrag, status: Nachtrag['status']) => {
    if (n.status === 'beauftragt' && status !== 'beauftragt' && !(await bestaetigen('Beauftragung zurücknehmen?', `Nachtrag ${n.nr} ist beauftragt und gehört zum Auftrags-LV. Als „${status}“ vermerken? Seine Positionen sind danach nicht mehr festgeschrieben.`, 'Zurücknehmen', true))) return;
    nachtragSetzen(n.nr, { status });
  };
  const nachtragSetzen = (nr: number, patch: Partial<Nachtrag>) => aendern((l) => ({ ...l, nachtraege: l.nachtraege.map((n) => (n.nr === nr ? { ...n, ...patch } : n)) }), `Nachtrag ${nr} geändert`);

  return (
    <AnsichtKarte titel="Auftrag" className="ava-auftrag-seite">
      <section className="ava-abschnitt">
        <h3>Vergabe</h3>
        {!lv ? (
          <p className="muted">Kein LV geöffnet – Vergabe und Nachträge stehen im LV. Die Kostenkontrolle lässt sich unten trotzdem pflegen.</p>
        ) : (
          <>
            <p className="muted small-text">Bieter wählen, an den vergeben wird. Den Auftrag erteilt der Auftraggeber; hier wird die Vergabe vermerkt.</p>
            <table className="summary-table text">
              <thead>
                <tr>
                  <th>Vergabe</th>
                  <th>Rang</th>
                  <th>Bieter</th>
                  <th className="num">netto nach Nachlass</th>
                  <th className="num">brutto</th>
                </tr>
              </thead>
              <tbody>
                {rang.map((r) => {
                  const b = lv.bieter.find((x) => x.id === r.id)!;
                  return (
                    <tr key={r.id} className={lv.auftrag?.bieterId === r.id ? 'ava-auftrag' : ''}>
                      <td>
                        <input type="radio" name="auftrag" checked={lv.auftrag?.bieterId === r.id} onChange={() => void vergeben(r.id)} title="Vergabe an diesen Bieter vermerken" aria-label={`Vergabe an ${b.name} vermerken`} />
                      </td>
                      <td>{r.rang}.</td>
                      <td>
                        {b.name}
                        {r.unvollstaendig && (
                          <span className="marke warnung ava-nach-text" title="Angebot ohne alle geforderten Preise – Ausschluss prüfen (§ 16a Abs. 2 VOB/A)">
                            unvollständig ({anzahl(r.ohnePreis, 'fehlender Preis', 'fehlende Preise')})
                          </span>
                        )}
                      </td>
                      <td className="num">{euro(r.netto)}</td>
                      <td className="num">{euro(s?.bieter.get(r.id)?.brutto)}</td>
                    </tr>
                  );
                })}
                {!rang.length && (
                  <tr>
                    <td colSpan={5} className="muted">
                      Noch keine Angebote mit Preisen – unter „Angebote und Preisspiegel“ erfassen.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {lv.auftrag && (
              <div className="feldraster">
                <Angabe label="Auftragnehmer">
                  <strong>{auftragBieter?.name}</strong>
                </Angabe>
                <Field label="Auftragsdatum" hint={nurAslv ? 'nur im eigenen Format (.oalv) speicherbar' : undefined}>
                  {nurAslv ? (
                    <input type="date" value={lv.auftrag.datum?.slice(0, 10) ?? ''} disabled title={aslvHinweis(ASLV_NICHT_GESPEICHERT.auftragDatum)} />
                  ) : (
                    <DatumField value={lv.auftrag.datum} onChange={(datum) => aendern((l) => ({ ...l, auftrag: l.auftrag && { ...l.auftrag, datum } }), 'Auftrag geändert')} />
                  )}
                </Field>
                <Field label="Auftragssumme netto" hint="leer = Angebot nach Nachlass">
                  <NumberField allowEmpty value={lv.auftrag.summeNetto} digits={2} onChange={(n) => aendern((l) => ({ ...l, auftrag: l.auftrag && { ...l.auftrag, summeNetto: n ?? undefined } }), 'Auftrag geändert')} placeholder={euro(s?.bieter.get(lv.auftrag.bieterId)?.netto)} />
                </Field>
                <Angabe label="brutto" zahl>
                  <strong>{euro(brutto(auftragNetto, ust))}</strong>
                </Angabe>
                <div className="button-row feldraster-breit">
                  <button disabled={laeuft} onClick={() => void inKostenkontrolle(`${auftragBieter?.name ?? ''} Auftrag`.trim(), lv.auftrag!.datum, brutto(auftragNetto, ust), auftragBieter?.name)} title="Auftrag als neue Zeile in den Kostenanschlag des Gewerkblatts eintragen">
                    In die Kostenkontrolle übernehmen …
                  </button>
                  <button
                    onClick={async () => {
                      if (await bestaetigen('Vergabe aufheben?', `Die Vergabe an „${auftragBieter?.name ?? ''}“ zurücknehmen? Das Auftrags-LV ist danach nicht mehr festgeschrieben.`, 'Vergabe aufheben', true)) aendern((l) => ({ ...l, auftrag: null }), 'Vergabe aufgehoben');
                    }}
                    title="Vergabe zurücknehmen; das Auftrags-LV ist danach nicht mehr festgeschrieben"
                  >
                    Vergabe aufheben
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {lv && (
        <section className="ava-abschnitt">
          <h3>Nachträge</h3>
          {nurAslv && <p className="muted small-text">Die LV-Datei (.aslv) kennt keine Nachträge: Nummer, Bezeichnung, Datum und Status stehen deshalb in der Projektdatei. Die Positionen stehen im LV.</p>}
          {verwaist.map((x) => (
            <VerwaistHinweis
              key={x.lv}
              was="Nachträge"
              lv={x.lv}
              umfang={anzahl(x.anzahl, 'Nachtrag', 'Nachträge')}
              belegt={lv.nachtraege.length ? 'dieses LV hat schon eigene Nachträge.' : null}
            />
          ))}
          {lv.auftrag ? (
            <p className="muted small-text">Neue oder geänderte Leistungen nach der Vergabe: Nachtrag anlegen, mit „Position hinzufügen“ seine Positionen im LV erfassen, unter „Prüfen“ die angebotenen gegen die geprüften Preise stellen.</p>
          ) : (
            <p className="muted small-text">Nachträge gibt es nach der Vergabe – vorher gehört eine Änderung ins LV.</p>
          )}
          <table className="summary-table text felder">
            <thead>
              <tr>
                <th>Nr.</th>
                <th>Bezeichnung</th>
                <th>Datum</th>
                <th>Status</th>
                <th className="num">netto</th>
                <th className="num">brutto</th>
                <th>
                  <span className="nur-vorlesen">Aktionen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lv.nachtraege.map((n) => {
                const netto = n.betrag ?? s?.nachtraege.get(n.nr) ?? 0;
                const offenHier = offenerNt === n.nr;
                return (
                  <Fragment key={n.nr}>
                  <tr>
                    <td>{n.nr}</td>
                    <td>
                      <TextField label={`Bezeichnung Nachtrag ${n.nr}`} value={n.titel} onChange={(titel) => nachtragSetzen(n.nr, { titel })} />
                    </td>
                    <td>
                      <DatumField label={`Datum Nachtrag ${n.nr}`} value={n.datum} onChange={(datum) => nachtragSetzen(n.nr, { datum })} />
                    </td>
                    <td>
                      <select aria-label={`Status Nachtrag ${n.nr}`} value={n.status} onChange={(e) => void statusSetzen(n, e.target.value as Nachtrag['status'])}>
                        <option value="angeboten">angeboten</option>
                        <option value="beauftragt">beauftragt</option>
                        <option value="abgelehnt">abgelehnt</option>
                      </select>
                    </td>
                    <td className="num">
                      <NumberField allowEmpty label={`Betrag netto Nachtrag ${n.nr}`} value={n.betrag} digits={2} onChange={(betrag) => nachtragSetzen(n.nr, { betrag: betrag ?? undefined })} placeholder={s?.nachtraege.get(n.nr) ? euro(s.nachtraege.get(n.nr)) : 'aus Positionen'} />
                    </td>
                    <td className="num">{euro(brutto(netto, ust))}</td>
                    <td className="ava-nachtrag-aktionen">
                      <button className="small" onClick={() => nachtragPositionAnlegen(gewerk, n)} title={`Neue Position in Nachtrag ${n.nr} – im LV, im Abschnitt des Nachtrags am Ende`}>
                        <Symbol name="plus" /> Position hinzufügen
                      </button>
                      <button className="small" aria-expanded={offenHier} aria-controls={`ava-nt-pruefung-${n.nr}`} onClick={() => setOffenerNt(offenHier ? null : n.nr)} title="Angebotene gegen geprüfte Preise">
                        <Symbol name={offenHier ? 'pfeilUnten' : 'pfeilRechts'} /> Prüfen
                      </button>
                      {n.status === 'beauftragt' && (
                        <button className="small" disabled={laeuft} onClick={() => void inKostenkontrolle(`Nachtrag ${n.nr} ${n.titel}`.trim(), n.datum, brutto(netto, ust))}>
                          In die Kostenkontrolle …
                        </button>
                      )}
                    </td>
                  </tr>
                  {offenHier && (
                    <tr className="ava-nachtrag-detail" id={`ava-nt-pruefung-${n.nr}`}>
                      <td colSpan={7}>
                        <NachtragPruefungTabelle n={n} />
                        <div className="button-row">
                          <button className="small" onClick={() => setDruckNt(n.nr)}>
                            <Symbol name="drucken" /> Prüfung drucken …
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
              {!lv.nachtraege.length && (
                <tr>
                  <td colSpan={7} className="muted">
                    Keine Nachträge. Positionen eines Nachtrags tragen im LV seine Nummer (Feld „Nachtrag“).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="button-row">
            <button
              disabled={!lv.auftrag}
              title={lv.auftrag ? undefined : 'Erst die Vergabe vermerken – Nachträge ändern oder ergänzen den Auftrag'}
              onClick={() => {
                const nr = Math.max(0, ...lv.nachtraege.map((n) => n.nr), ...[...(s?.nachtraege.keys() ?? [])]) + 1;
                aendern((l) => ({ ...l, nachtraege: [...l.nachtraege, { nr, titel: `Nachtrag ${nr}`, datum: heuteIso(), status: 'angeboten' }] }), 'Nachtrag angelegt');
              }}
            >
              <Symbol name="plus" /> Nachtrag hinzufügen
            </button>
          </div>
        </section>
      )}
      {druckNt !== null && <NachtragPruefungDruck nr={druckNt} onClose={() => setDruckNt(null)} />}

      <section className="ava-abschnitt">
        <h3>Kostenkontrolle {blatt ? `(Blatt „${blatt.blattName.trim()}“)` : ''}</h3>
        {!projekt.kk ? (
          <p className="muted">Keine Kostenkontrolle im Projekt.</p>
        ) : !blatt ? (
          <p className="muted">Die Kostenkontrolle hat kein Blatt für {gewerk}.</p>
        ) : (
          <>
            <div className="muted small-text">
              Auftragnehmer: {blatt.auftragnehmer || '—'} · Kostenschätzung: {euro(blatt.kostenschaetzung)}
            </div>
            <table className="summary-table text">
              <thead>
                <tr>
                  <th>Nr.</th>
                  <th>Auftrag</th>
                  <th>Datum</th>
                  <th className="num">brutto</th>
                </tr>
              </thead>
              <tbody>
                {blatt.anschlag.eintraege.map((e) => (
                  <tr key={e.zeile}>
                    <td>{e.nr}</td>
                    <td>{e.text}</td>
                    <td>{datumDE(e.datum)}</td>
                    <td className="num">{euro(e.betrag)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="summe">
                  <td colSpan={3}>Kostenanschlag</td>
                  <td className="num">{euro(blatt.anschlag.summe)}</td>
                </tr>
              </tfoot>
            </table>
            {lv?.auftrag && blatt.anschlag.summe !== null && Math.abs(blatt.anschlag.summe - auftragMitNachtraegen) > 0.02 && (
              <div className="warning">Kostenanschlag in der Kostenkontrolle ({euro(blatt.anschlag.summe)}) weicht von Auftrag und beauftragten Nachträgen im LV ({euro(auftragMitNachtraegen)}) ab – Nachträge oder Auftrag noch nicht übernommen?</div>
            )}
          </>
        )}
      </section>

      <section className="ava-abschnitt">
        <h3>Auftragnehmer und Zahlung</h3>
        <div className="feldraster">
          <Field label="Firma">
            <TextField value={angaben.firma ?? blatt?.auftragnehmer ?? auftragBieter?.name ?? ''} onChange={(firma) => angabenSetzen({ firma })} />
          </Field>
          <Field label="Ansprechpartner">
            <TextField value={angaben.ansprechpartner ?? ''} onChange={(ansprechpartner) => angabenSetzen({ ansprechpartner })} />
          </Field>
          <Field label="E-Mail der Firma">
            <TextField value={angaben.email ?? ''} onChange={(email) => angabenSetzen({ email })} />
          </Field>
          <Field label="Telefon">
            <TextField value={angaben.telefon ?? ''} onChange={(telefon) => angabenSetzen({ telefon })} />
          </Field>
          <Field label="Rechnungen zahlt (E-Mail)" hint={`leer = für das Projekt: ${projekt.ava.zahler || projekt.meta.bauherr.kontakte.find((k) => k.art === 'email')?.wert || 'Bauherr'}`}>
            <TextField value={angaben.zahler ?? ''} onChange={(zahler) => angabenSetzen({ zahler })} />
          </Field>
          <Field label="Kostengruppe (DIN 276)" hint={angaben.kostengruppe && !kgAus(angaben.kostengruppe) ? undefined : 'für Positionen ohne eigene Kostengruppe, z. B. 334'}>
            <TextField
              value={angaben.kostengruppe ?? ''}
              onChange={(kostengruppe) => angabenSetzen({ kostengruppe: kostengruppe.trim() || undefined })}
              list="ava-kg-gewerk"
              ungueltig={!!angaben.kostengruppe && !kgAus(angaben.kostengruppe)}
            />
            {!!angaben.kostengruppe && !kgAus(angaben.kostengruppe) && (
              <span className="feld-meldung">
                Dreistellige Kostengruppe angeben, z. B. 334
              </span>
            )}
            <datalist id="ava-kg-gewerk">
              {Object.entries(KOSTENGRUPPEN).map(([kg, name]) => (
                <option key={kg} value={`${kg} ${name}`} />
              ))}
            </datalist>
          </Field>
        </div>
      </section>

      {g && g.auftrag.length > 0 && (
        <section className="ava-abschnitt">
          <h3>Dokumente im Auftragsordner</h3>
          <table className="summary-table text felder ava-dateien">
            <tbody>
              {g.auftrag
                .filter((d) => !d.archiv)
                .map((d) => (
                  <tr key={d.pfad} onDoubleClick={() => oeffnen(d.pfad)}>
                    <td className="ava-datei-name" title={d.pfad}>
                      {d.name}
                    </td>
                    <td className="ava-datei-aktion">
                      <button className="small" onClick={() => oeffnen(d.pfad)} aria-label={`${d.name} öffnen`}>
                        Öffnen
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      )}
    </AnsichtKarte>
  );
}
