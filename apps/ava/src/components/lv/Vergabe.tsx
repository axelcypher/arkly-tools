import { useMemo, useState } from 'react';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import type { Lv } from '../../lv/modell';
import { heuteIso } from '../../lv/modell';
import { abstandText, summen } from '../../lv/rechnen';
import type { PruefZeile, Vergabe, VergabeBieter } from '../../lv/vergabe';
import { begruendungVorschlag, mitAuftrag, pruefung, vergabeBieterSetzen, vergabeSetzen, vergabeVon, vorschlagBieter, ABWEICHEND } from '../../lv/vergabe';
import { datumDE, euro } from '../../abrechnung/pruefung';
import { verwaisteVergaben } from '../../lv/verwaist';
import { useAva } from '../../store';
import { useVorhandeneLvs, VerwaistHinweis } from './Verwaist';
import { Angabe, DatumEingabe, Feld, TextEingabe, ZahlEingabe, zahlDE } from '../eingaben';
import { Druck } from '../Druck';

/** Vergabe des offenen LV aus der Projektdatei, mit Schreiben auf dem frischen Stand (kein Rückgängig) */
export function useVergabe(): { v: Vergabe; schreiben: (f: (v: Vergabe) => Vergabe) => Promise<boolean> } {
  const offen = useAva((s) => s.lv)!;
  const vergaben = useAva((s) => s.projekt?.ava.vergaben);
  const gewerk = offen.gewerk;
  const pfad = offen.datei.pfad;
  const v = useMemo(() => vergabeVon(vergaben, gewerk, pfad), [vergaben, gewerk, pfad]);
  const schreiben = (f: (v: Vergabe) => Vergabe) =>
    useAva
      .getState()
      .avaAendern((ava) => ({ ...ava, vergaben: vergabeSetzen(ava.vergaben, f(vergabeVon(ava.vergaben, gewerk, pfad))) }))
      .then(() => true)
      .catch((e) => meldung('Nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben.', e).then(() => false));
  return { v, schreiben };
}

/** Termin als Text: „12.03.2026, 10:00 Uhr“ */
const terminText = (iso: string | undefined) => (!iso ? '' : `${datumDE(iso)}${iso.length >= 16 ? `, ${iso.slice(11, 16)} Uhr` : ''}`);
const nachlassText = (n: number) => (n ? `${zahlDE(n, 2)} %` : '–');
const differenzText = (d: number | null) => (d === null ? '' : Math.abs(d) < 0.005 ? '±0' : `${d > 0 ? '+' : ''}${euro(d)}`);

/** Ist die Vergabe schon an einen anderen vermerkt, erst nachfragen – mit dem Wechsel fällt die Festschreibung weg */
export async function vergabeWechselOk(lv: Lv, id: number): Promise<boolean> {
  if (!lv.auftrag || lv.auftrag.bieterId === id) return true;
  const name = (bid: number) => lv.bieter.find((b) => b.id === bid)?.name ?? `Bieter ${bid}`;
  return bestaetigen(
    'Vergabe ändern?',
    `Die Vergabe ist an „${name(lv.auftrag.bieterId)}“ vermerkt und das Auftrags-LV damit festgeschrieben. Stattdessen die Vergabe an „${name(id)}“ vermerken?`,
    'Vergabe ändern',
  );
}

/** Vergabe vermerken – bei unvollständigem, verspätetem oder nicht gewertetem Angebot erst nach Rückfrage */
export async function vergabeVermerken(z: PruefZeile, nurAslv: boolean) {
  if (!(await vergabeWechselOk(useAva.getState().lv!.lv, z.id))) return;
  const gruende = [
    z.verspaetet && 'Das Angebot ist nach Ablauf der Angebotsfrist eingegangen.',
    z.ausgeschlossen && 'Das Angebot wird nicht gewertet.',
    z.rang?.unvollstaendig && `Im Angebot fehlen ${z.rang.ohnePreis} Preis(e).`,
  ].filter(Boolean);
  if (
    gruende.length &&
    !(await bestaetigen('Angebot prüfen', `${gruende.join(' ')} Solche Angebote sind in der Regel auszuschließen – trotzdem die Vergabe an „${z.name}“ vermerken?`, 'Trotzdem vermerken'))
  )
    return;
  useAva.getState().lvAendern((l) => mitAuftrag(l, z.id, nurAslv));
}

/** Angebote › Vergabe: Öffnungstermin, Angaben der Bieter, rechnerische Prüfung und Vergabevorschlag */
export function VergabeAnsicht() {
  const offen = useAva((s) => s.lv)!;
  const lv = offen.lv;
  const { v, schreiben } = useVergabe();
  const s = useMemo(() => summen(lv), [lv]);
  const zeilen = useMemo(() => pruefung(lv, v, s), [lv, v, s]);
  const vorschlag = vorschlagBieter(zeilen, v);
  const [bieterWahl, setBieterWahl] = useState<number | null>(null);
  const angabenFuer = bieterWahl ?? zeilen[0]?.id ?? null;
  const gewaehlt = zeilen.find((z) => z.id === angabenFuer);
  const vz = zeilen.find((z) => z.id === vorschlag);
  const nurAslv = offen.format === 'aslv';
  const vergaben = useAva((x) => x.projekt?.ava.vergaben);
  const vorhanden = useVorhandeneLvs();
  const verwaist = vorhanden ? verwaisteVergaben(vergaben, offen.gewerk, vorhanden) : [];
  const belegt = (vergaben ?? []).some((x) => !!x && typeof x === 'object' && (x as Vergabe).gewerk === offen.gewerk && (x as Vergabe).lv === offen.datei.pfad);

  const termin = (patch: Partial<Vergabe['termin']>) => void schreiben((x) => ({ ...x, termin: { ...x.termin, ...patch } }));
  const bieter = (z: PruefZeile, patch: Partial<VergabeBieter>) => void schreiben((x) => vergabeBieterSetzen(x, z.id, z.name, patch));
  const vorschlagSetzen = (patch: Partial<NonNullable<Vergabe['vorschlag']>>) =>
    void schreiben((x) => {
      const id = patch.bieterId ?? vorschlag;
      if (id === null || id === undefined) return x;
      return { ...x, vorschlag: { begruendung: '', ...x.vorschlag, ...patch, bieterId: id } };
    });

  if (!zeilen.length) return <div className="ava-leer-hinweis">Noch keine Bieter – mit „Bieter …“ hinzufügen oder „Angebot aus GAEB (X84, D84) …“ einlesen.</div>;

  return (
    <div className="ava-vergabe">
      {verwaist.map((x) => (
        <VerwaistHinweis key={x} was="Vergabe" lv={x} belegt={belegt ? 'zu diesem LV sind schon Angaben zur Vergabe eingetragen; erst diese leeren.' : null} />
      ))}
      <section className="ava-abschnitt">
        <h3>Öffnungstermin</h3>
        <div className="feldraster">
          <Angabe label="Ablauf der Angebotsfrist">{lv.kopf.eroeffnung ? terminText(lv.kopf.eroeffnung) : <span className="muted">in den LV-Eigenschaften eintragen</span>}</Angabe>
          <Feld label="Ort" hinweis={lv.kopf.abgabeort ? `leer = ${lv.kopf.abgabeort.split('\n')[0]}` : undefined}>
            <TextEingabe wert={v.termin.ort} onChange={(ort) => termin({ ort: ort.trim() || undefined })} />
          </Feld>
          <Feld label="Verhandlungsleitung">
            <TextEingabe wert={v.termin.leitung} onChange={(leitung) => termin({ leitung: leitung.trim() || undefined })} />
          </Feld>
          <Feld label="Schriftführung">
            <TextEingabe wert={v.termin.schriftfuehrung} onChange={(schriftfuehrung) => termin({ schriftfuehrung: schriftfuehrung.trim() || undefined })} />
          </Feld>
          <Feld label="Anwesende Bieter bzw. Vertreter" breit>
            <TextEingabe mehrzeilig zeilen={2} wert={v.termin.anwesend} onChange={(anwesend) => termin({ anwesend: anwesend.trim() || undefined })} />
          </Feld>
          <label className="toggle feldraster-breit">
            <input type="checkbox" checked={!!v.termin.verschlossen} onChange={(e) => termin({ verschlossen: e.target.checked || undefined })} /> Der Verschluss der schriftlichen Angebote war
            unversehrt, die elektronischen Angebote waren verschlüsselt (soweit vorhanden)
          </label>
        </div>
      </section>

      <section className="ava-abschnitt">
        <h3>Angebote und rechnerische Prüfung</h3>
        <p className="muted small-text">
          Endbetrag so eintragen, wie ihn der Bieter nennt (brutto, vor Nachlass). Geprüft wird mit Einheitspreis × Menge aus den erfassten Preisen; bei Abweichungen gilt der Einheitspreis.
        </p>
        <table className="summary-table text felder ava-vergabe-tabelle">
          <thead>
            <tr>
              <th>Bieter</th>
              <th>Eingang</th>
              <th className="num" title="Endbetrag laut Angebot, brutto vor Nachlass">
                Endbetrag laut Angebot
              </th>
              <th className="num" title="Nachlass ohne Bedingungen, wie im LV beim Bieter eingetragen (Skonto gehört nicht hierher)">
                Nachlass
              </th>
              <th className="num" title="Anzahl der Nebenangebote">
                Nebenang.
              </th>
              <th className="num" title="Einheitspreis × Menge, brutto vor Nachlass">
                Geprüft
              </th>
              <th className="num" title="Endbetrag laut Angebot minus geprüft">
                Differenz
              </th>
              <th className="num" title="Geprüft nach Nachlass, brutto">
                Nach Nachlass
              </th>
              <th className="num" title="Rang nach den verlesenen Endbeträgen (nach Nachlass)">
                Rang verlesen
              </th>
              <th className="num" title="Rang nach Prüfung, ohne verspätete und nicht gewertete Angebote">
                Rang geprüft
              </th>
            </tr>
          </thead>
          <tbody>
            {zeilen.map((z) => [
              <tr key={z.id} className={`${lv.auftrag?.bieterId === z.id ? 'ava-auftrag ' : ''}${z.ausgeschlossen ? 'ava-vergabe-aus' : ''}`}>
                <td>
                  {z.name}
                  {lv.auftrag?.bieterId === z.id && <span className="marke ok ava-nach-text">Auftrag</span>}
                  {z.ausgeschlossen && <span className="marke ava-nach-text">nicht gewertet</span>}
                </td>
                <td>
                  <span className="ava-reihe ava-vergabe-eingang">
                    <DatumEingabe
                      label={`Eingang, ${z.name}`}
                      wert={z.angaben?.eingang?.slice(0, 10)}
                      onChange={(d) => bieter(z, { eingang: d ? `${d}${z.angaben?.eingang?.slice(10) ?? ''}` : undefined })}
                    />
                    <input
                      type="time"
                      aria-label={`Uhrzeit des Eingangs, ${z.name}`}
                      value={z.angaben?.eingang?.slice(11, 16) ?? ''}
                      disabled={!z.angaben?.eingang}
                      onChange={(e) => bieter(z, { eingang: `${z.angaben!.eingang!.slice(0, 10)}${e.target.value ? `T${e.target.value}` : ''}` })}
                    />
                  </span>
                </td>
                <td className="num">
                  <ZahlEingabe label={`Endbetrag laut Angebot, ${z.name}`} wert={z.angaben?.endbetrag ?? null} stellen={2} onChange={(n) => bieter(z, { endbetrag: n ?? undefined })} />
                </td>
                <td className="num">{nachlassText(z.nachlass)}</td>
                <td className="num ava-vergabe-anzahl">
                  <ZahlEingabe
                    label={`Nebenangebote, ${z.name}`}
                    wert={z.angaben?.nebenangebote ?? null}
                    onChange={(n) => bieter(z, { nebenangebote: n === null ? undefined : Math.max(0, Math.round(n)) })}
                  />
                </td>
                <td className="num">{euro(z.gerechnet)}</td>
                <td className={`num${z.abweichend ? ' ava-ueber' : ''}`} title={z.abweichend ? ABWEICHEND.text : undefined}>
                  {differenzText(z.differenz)}
                </td>
                <td className="num">{euro(z.brutto)}</td>
                <td className="num">{z.rangLaut ? `${z.rangLaut}.` : ''}</td>
                <td className="num">{z.rang ? `${z.rang.rang}.` : ''}</td>
              </tr>,
              z.hinweise.length > 0 && (
                <tr key={`${z.id}h`} className="zusatz">
                  <td colSpan={10}>
                    <span className="ava-vergabe-hinweise">
                      {z.hinweise.map((h) => (
                        <span key={h.kurz} className="marke warnung" title={h.text}>
                          {h.kurz}
                        </span>
                      ))}
                      <span className="small-text muted">{z.hinweise.map((h) => h.text).join(' · ')}</span>
                    </span>
                  </td>
                </tr>
              ),
            ])}
          </tbody>
        </table>
      </section>

      <section className="ava-abschnitt">
        <h3>Angaben zum Bieter</h3>
        <div className="feldraster">
          <Feld label="Bieter">
            <select value={angabenFuer ?? ''} onChange={(e) => setBieterWahl(Number(e.target.value))}>
              {zeilen.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </Feld>
          {gewaehlt && (
            <>
              <Feld label="E-Mail">
                <TextEingabe wert={gewaehlt.angaben?.email} onChange={(email) => bieter(gewaehlt, { email: email.trim() || undefined })} />
              </Feld>
              <Feld label="Telefon">
                <TextEingabe wert={gewaehlt.angaben?.telefon} onChange={(telefon) => bieter(gewaehlt, { telefon: telefon.trim() || undefined })} />
              </Feld>
              <Feld label="Anschrift" breit>
                <TextEingabe mehrzeilig zeilen={3} wert={gewaehlt.angaben?.anschrift} onChange={(anschrift) => bieter(gewaehlt, { anschrift: anschrift.trim() || undefined })} />
              </Feld>
              <Feld label="Bemerkung für die Niederschrift" hinweis="z. B. „Angebot nicht unterschrieben“, „Muster beigefügt“" breit>
                <TextEingabe wert={gewaehlt.angaben?.bemerkung} onChange={(bemerkung) => bieter(gewaehlt, { bemerkung: bemerkung.trim() || undefined })} />
              </Feld>
            </>
          )}
        </div>
      </section>

      <section className="ava-abschnitt">
        <h3>Vergabevorschlag</h3>
        <div className="feldraster">
          <Feld label="Vorgeschlagen wird" hinweis={v.vorschlag ? undefined : 'Vorgabe: das günstigste vollständige, rechtzeitig eingegangene Angebot'}>
            <select value={vorschlag ?? ''} onChange={(e) => vorschlagSetzen({ bieterId: Number(e.target.value) })}>
              {vorschlag === null && <option value="">kein wertbares Angebot</option>}
              {zeilen
                .filter((z) => z.rang)
                .map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.rang!.rang}. {z.name} – {euro(z.brutto)}
                    {z.rang!.unvollstaendig ? ' (unvollständig)' : ''}
                  </option>
                ))}
            </select>
          </Feld>
          <Feld label="Datum des Vorschlags">
            <DatumEingabe wert={v.vorschlag?.datum} onChange={(datum) => vorschlagSetzen({ datum })} />
          </Feld>
          <Feld label="Begründung" breit>
            <TextEingabe
              mehrzeilig
              zeilen={4}
              wert={v.vorschlag?.begruendung}
              placeholder={begruendungVorschlag(zeilen, vorschlag)}
              onChange={(begruendung) => vorschlagSetzen({ begruendung: begruendung.trim() })}
            />
          </Feld>
          <div className="button-row feldraster-breit">
            <button type="button" onClick={() => vorschlagSetzen({ begruendung: begruendungVorschlag(zeilen, vorschlag) })} disabled={vorschlag === null}>
              Begründung vorschlagen
            </button>
            {vz && lv.auftrag?.bieterId !== vz.id && (
              <button type="button" onClick={() => void vergabeVermerken(vz, nurAslv)} title="Vergabe im LV vermerken (Tab „Auftrag & Nachträge“); den Auftrag erteilt der Auftraggeber">
                Vergabe an {vz.name} vermerken
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export function DruckKopf({ titel, lv }: { titel: string; lv: Lv }) {
  const projekt = useAva((s) => s.projekt)!;
  return (
    <div className="ava-lvd-kopf">
      <div>
        <div className="muted">
          {projekt.meta.projektcode} {projekt.meta.vorhaben || projekt.name}
        </div>
        <h1>{titel}</h1>
        <div className="ava-lvd-projekt">
          {lv.kopf.bezeichnung}
          {lv.kopf.nummer ? ` (LV-Nr. ${lv.kopf.nummer})` : ''}
        </div>
      </div>
      <div className="muted">Stand {datumDE(heuteIso())}</div>
    </div>
  );
}

/** Niederschrift über die Öffnung der Angebote (A4 hoch) */
export function NiederschriftDruck({ onClose }: { onClose: () => void }) {
  const lv = useAva((s) => s.lv)!.lv;
  const { v } = useVergabe();
  const zeilen = useMemo(() => pruefung(lv, v), [lv, v]);
  const rechtzeitig = zeilen.filter((z) => !z.verspaetet);
  const verspaetet = zeilen.filter((z) => z.verspaetet);
  // die geprüften Endsummen erst, wenn Preise erfasst sind
  const [mitPruefung, setMitPruefung] = useState(false);
  const k = lv.kopf;
  const fakten: [string, string | undefined][] = [
    ['Vergabeart', k.vergabeart],
    ['Ablauf der Angebotsfrist', terminText(k.eroeffnung)],
    ['Ort', v.termin.ort ?? k.abgabeort?.replace(/\n/g, ', ')],
    ['Verhandlungsleitung', v.termin.leitung],
    ['Schriftführung', v.termin.schriftfuehrung],
    ['Anwesend', v.termin.anwesend?.replace(/\n/g, ', ')],
  ];
  return (
    <Druck
      titel="Niederschrift"
      zusatz={`Niederschrift ${k.bezeichnung}`}
      onClose={onClose}
      hoch
      aktionen={
        <label className="toggle" title="Angebotsendsummen nach rechnerischer Prüfung vermerken (§ 16c Abs. 3 VOB/A)">
          <input type="checkbox" checked={mitPruefung} onChange={(e) => setMitPruefung(e.target.checked)} /> mit Ergebnis der Prüfung
        </label>
      }
    >
      <DruckKopf titel="Niederschrift über die Öffnung der Angebote" lv={lv} />
      <table className="ava-lvd-daten ava-vergabe-fakten">
        <tbody>
          {fakten.map(([a, b]) => (
            <tr key={a}>
              <td>{a}</td>
              <td>{b || '……………………………'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {v.termin.verschlossen ? (
          'Der Verschluss der schriftlichen Angebote war unversehrt, die elektronischen Angebote waren verschlüsselt (soweit vorhanden). Die Angebote wurden geöffnet und in allen wesentlichen Teilen gekennzeichnet.'
        ) : (
          <>
            Der Verschluss der schriftlichen Angebote war unversehrt, die elektronischen Angebote waren verschlüsselt (soweit vorhanden): <span className="ava-kaestchen" /> ja{' '}
            <span className="ava-kaestchen" /> nein
          </>
        )}
      </p>
      <table className="summary-table text ava-vergabe-druck">
        <thead>
          <tr>
            <th>Nr.</th>
            <th>Bieter</th>
            <th>Eingang</th>
            <th className="num">Endbetrag brutto</th>
            <th className="num">Nachlass</th>
            <th className="num">Nebenang.</th>
            <th className="num">Nach Prüfung</th>
            <th>Bemerkung</th>
          </tr>
        </thead>
        <tbody>
          {rechtzeitig.map((z, i) => (
            <tr key={z.id}>
              <td>{i + 1}</td>
              <td>
                {z.name}
                {z.angaben?.anschrift && <div className="muted">{z.angaben.anschrift.replace(/\n/g, ', ')}</div>}
              </td>
              <td>{terminText(z.angaben?.eingang)}</td>
              <td className="num">{z.angaben?.endbetrag !== undefined ? euro(z.angaben.endbetrag) : ''}</td>
              <td className="num">{z.nachlass ? `${zahlDE(z.nachlass, 2)} %` : ''}</td>
              <td className="num">{z.angaben?.nebenangebote ?? ''}</td>
              <td className="num">{mitPruefung && z.gerechnet > 0 ? euro(z.gerechnet) : ''}</td>
              <td>{[z.rang?.unvollstaendig && mitPruefung && 'unvollständig – Summe ohne fehlende Preise', z.angaben?.bemerkung].filter(Boolean).join('; ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small-text muted">
        Endbeträge wie im Angebot genannt (brutto, vor Nachlass).{' '}
        {mitPruefung
          ? '„Nach Prüfung“: Angebotsendsummen nach rechnerischer Prüfung (§ 16c Abs. 3 VOB/A), brutto vor Nachlass.'
          : 'Die Spalte „Nach Prüfung“ wird nach der rechnerischen Prüfung ergänzt (§ 16c Abs. 3 VOB/A).'}
      </p>
      {verspaetet.length > 0 && (
        <>
          <h3>Nach Ablauf der Angebotsfrist eingegangen</h3>
          <table className="summary-table text ava-vergabe-druck">
            <thead>
              <tr>
                <th>Bieter</th>
                <th>Eingang</th>
                <th>Bemerkung</th>
              </tr>
            </thead>
            <tbody>
              {verspaetet.map((z) => (
                <tr key={z.id}>
                  <td>{z.name}</td>
                  <td>{terminText(z.angaben?.eingang)}</td>
                  <td>{z.angaben?.bemerkung || 'Grund: …'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small-text muted">Nicht geöffnet und nicht verlesen (§ 14a Abs. 2 und 5 VOB/A).</p>
        </>
      )}
      <div className="ava-lvd-unterschrift">
        <div>Verhandlungsleitung</div>
        <div>Schriftführung</div>
      </div>
    </Druck>
  );
}

/** Vergabevorschlag mit rechnerischer Prüfung (A4 hoch) */
export function VergabevorschlagDruck({ onClose }: { onClose: () => void }) {
  const lv = useAva((s) => s.lv)!.lv;
  const { v } = useVergabe();
  const s = useMemo(() => summen(lv), [lv]);
  const zeilen = useMemo(() => pruefung(lv, v, s), [lv, v, s]);
  const id = vorschlagBieter(zeilen, v);
  const vz = zeilen.find((z) => z.id === id);
  const sortiert = [...zeilen].sort((a, b) => (a.rang?.rang ?? 999) - (b.rang?.rang ?? 999));
  const ka = s.bieter.get(0)?.brutto;
  const begruendung = v.vorschlag?.begruendung || begruendungVorschlag(zeilen, id);
  return (
    <Druck titel="Vergabevorschlag" zusatz={`Vergabevorschlag ${lv.kopf.bezeichnung}`} onClose={onClose} hoch>
      <DruckKopf titel="Vergabevorschlag" lv={lv} />
      <table className="ava-lvd-daten ava-vergabe-fakten">
        <tbody>
          {lv.kopf.vergabeart && (
            <tr>
              <td>Vergabeart</td>
              <td>{lv.kopf.vergabeart}</td>
            </tr>
          )}
          {lv.kopf.eroeffnung && (
            <tr>
              <td>Ablauf der Angebotsfrist</td>
              <td>{terminText(lv.kopf.eroeffnung)}</td>
            </tr>
          )}
          <tr>
            <td>Angebote</td>
            <td>{zeilen.length}</td>
          </tr>
        </tbody>
      </table>
      <h3>Rechnerische Prüfung</h3>
      <table className="summary-table text ava-vergabe-druck">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Bieter</th>
            <th className="num">Laut Angebot</th>
            <th className="num">Geprüft</th>
            <th className="num">Differenz</th>
            <th className="num">Nachlass</th>
            <th className="num">Nach Nachlass</th>
            <th className="num">Abstand</th>
          </tr>
        </thead>
        <tbody>
          {sortiert.map((z) => (
            <tr key={z.id}>
              <td>{z.rang ? `${z.rang.rang}.` : '–'}</td>
              <td>
                {z.name}
                {z.hinweise.length > 0 && <div className="muted">{z.hinweise.map((h) => h.text).join('; ')}</div>}
                {z.ausgeschlossen && <div className="muted">nicht gewertet</div>}
              </td>
              <td className="num">{z.angaben?.endbetrag !== undefined ? euro(z.angaben.endbetrag) : ''}</td>
              <td className="num">{euro(z.gerechnet)}</td>
              <td className="num">{differenzText(z.differenz)}</td>
              <td className="num">{z.nachlass ? `${zahlDE(z.nachlass, 2)} %` : ''}</td>
              <td className="num">{euro(z.brutto)}</td>
              <td className="num">{z.rang ? abstandText(z.rang) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small-text muted">Beträge brutto. Geprüft = Einheitspreis × Menge (§ 16c Abs. 2 Nr. 1 VOB/A: maßgebend ist der Einheitspreis).</p>
      <h3>Vorschlag</h3>
      {vz ? (
        <>
          <p>
            Es wird vorgeschlagen, den Auftrag an <strong>{vz.name}</strong> zu erteilen – Angebotssumme (geprüft) {euro(vz.brutto)} brutto ({euro(vz.netto)} netto).
            {ka ? ` Kostenansatz ${euro(ka)} brutto, Abweichung ${vz.brutto > ka ? '+' : ''}${zahlDE(((vz.brutto - ka) / ka) * 100, 1)} %.` : ''}
          </p>
          <p className="ava-vergabe-begruendung">{begruendung}</p>
        </>
      ) : (
        <p>Kein wertbares Angebot.</p>
      )}
      <p className="small-text muted">Den Auftrag erteilt der Auftraggeber.</p>
      <div className="ava-lvd-unterschrift">
        <div>Ort, Datum{v.vorschlag?.datum ? `: ${datumDE(v.vorschlag.datum)}` : ''}</div>
        <div>Aufgestellt (Planung)</div>
        <div>Einverstanden (Auftraggeber)</div>
      </div>
    </Druck>
  );
}
