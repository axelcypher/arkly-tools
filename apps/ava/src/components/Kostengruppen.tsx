import { anzahl } from '@core/format';
import { useEffect, useMemo, useState } from 'react';
import { prozentText } from '@core/format';
import type { KostenStand } from '@core/model';
import { KOSTEN_STUFEN } from '@core/model';
import { projektdateiRoh } from '@core/projektdatei';
import { Karte } from '@core/ui/Karte';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { euro, datumDE } from '../anzeige';
import type { KgZeile, LvQuelle } from '../abrechnung/kostengruppen';
import { kbStaende, kostenVerfolgung } from '../abrechnung/kostengruppen';
import { gewerkZweistellig } from '../abrechnung/gewerk';
import { aslvLesen } from '../format/aslv';
import { eigenLesen } from '../format/eigen';
import { aktuelleLvs } from '../projekt';
import { aufmassOffen, aufmassZurLvDatei, avaAuffrischen, useAva } from '../store';

type Ebene = 1 | 2 | 3;

const prozent = (a: number | null, b: number | null) => (a === null || !b ? '' : prozentText(a / b, { anteil: true, vorzeichen: true }));
const abwText = (x: number) => `${x > 0 ? '+' : ''}${euro(x)}`;
const betrag = (x: number | null) => (x === null ? '' : x ? euro(x) : '–');

/**
 * Kosten nach DIN 276: Kostenverfolgung je Kostengruppe über alle aktuellen LV des Projekts – Kostenberechnung (aus
 * einem in NUMIO festgehaltenen Stand), Kostenvoranschlag (Kostenansatz der LV), Kostenanschlag (Aufträge),
 * abgerechnet (Aufmaß) und Prognose mit Abweichung zur Kostenberechnung.
 */
export function Kostengruppen() {
  const projekt = useAva((s) => s.projekt)!;
  const offen = useAva((s) => s.lv);
  const [geladen, setGeladen] = useState<{ quellen: LvQuelle[]; fehler: string[]; staende: KostenStand[] } | null>(null);
  const [standId, setStandId] = useState<string | null>(null);
  const [brutto, setBrutto] = useState(false);
  const [ebene, setEbene] = useState<Ebene>(2);

  // alle aktuellen LV lesen (das offene aus dem Speicher, mit ungespeicherten Änderungen) und die Stände aus der Projektdatei
  useEffect(() => {
    let aktiv = true;
    void (async () => {
      const { fs } = useAva.getState();
      const gelesen: (Omit<LvQuelle, 'aufmass'> & { aufmass: (aufmasse: unknown) => LvQuelle['aufmass'] })[] = [];
      const fehler: string[] = [];
      for (const g of projekt.struktur?.gewerke ?? []) {
        for (const d of aktuelleLvs(g)) {
          try {
            let lv;
            let aufmass: (aufmasse: unknown) => LvQuelle['aufmass'];
            if (offen && offen.gewerk === g.kennung && offen.datei.pfad === d.pfad) {
              lv = offen.lv;
              aufmass = (x) => aufmassOffen(x, offen);
              if (offen.fremdGeaendert) fehler.push(`${d.pfad}: an einem anderen Rechner geändert – ohne Aufmaß, bis das LV neu geöffnet ist`);
            } else {
              const r = await fs.lies(projekt.ordner, d.pfad);
              if (!r) throw new Error('nicht gefunden');
              lv = d.format === 'aslv' ? aslvLesen(r.daten).lv : eigenLesen(r.daten).lv;
              aufmass = (x) => aufmassZurLvDatei(x, g.kennung, d.pfad, r.daten);
            }
            gelesen.push({ gewerk: g.kennung, name: d.pfad, lv, aufmass, gewerkKg: projekt.ava.gewerke[g.kennung]?.kostengruppe });
          } catch (e) {
            fehler.push(`${d.pfad}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
      // Projektdatei nach den LV-Dateien frisch lesen, sonst passt ihr Aufmaß nicht zu einem inzwischen umnummerierten LV
      const { aufmasse } = await avaAuffrischen(projekt);
      const quellen = gelesen.map((q) => ({ ...q, aufmass: q.aufmass(aufmasse) }));
      let staende: KostenStand[] = [];
      try {
        const oap = await fs.lies(projekt.ordner, projekt.oap);
        const kosten = oap ? (projektdateiRoh(oap.daten).kosten as { staende?: KostenStand[] } | undefined) : undefined;
        staende = kbStaende(Array.isArray(kosten?.staende) ? kosten.staende : []);
      } catch {
        // ohne lesbare Kostenermittlung bleibt die Spalte Kostenberechnung leer
      }
      if (aktiv) setGeladen({ quellen, fehler, staende });
    })();
    return () => {
      aktiv = false;
    };
  }, [projekt.struktur, projekt.ava.aufmasse, projekt.ava.gewerke, projekt.ordner, projekt.oap, offen]);

  const stand = geladen?.staende.find((s) => s.id === standId) ?? geladen?.staende[0] ?? null;
  const v = useMemo(() => (geladen ? kostenVerfolgung(geladen.quellen, stand, brutto) : null), [geladen, stand, brutto]);
  const sichtbar = v?.zeilen.filter((z) => z.ebene <= ebene) ?? [];
  const stufe = (s: KostenStand) => KOSTEN_STUFEN.find((x) => x.id === s.stufe)?.label ?? s.stufe;
  // Vergleichsgrundlage nach der Stufe des gewählten Stands (in der Regel die Kostenberechnung)
  const vergleich = stand ? stufe(stand) : 'Kostenberechnung';
  const gehe = (gewerk: string) => useAva.getState().setAnsicht({ art: 'gewerk', gewerk, tab: 'lv' });

  const leiste = (
    <Werkzeugleiste
      name="Werkzeuge Kosten nach DIN 276"
      teile={[
        {
          id: 'stand',
          inhalt: (
            <select
              value={stand?.id ?? ''}
              onChange={(e) => setStandId(e.target.value || null)}
              disabled={!geladen?.staende.length}
              aria-label="Vergleichsgrundlage"
              title={geladen?.staende.length ? 'Festgehaltener Stand der Kostenermittlung (NUMIO) als Vergleichsgrundlage' : 'Erst in NUMIO einen Stand der Kostenermittlung festhalten'}
            >
              {!geladen?.staende.length && <option value="">keine festgehaltene Kostenermittlung</option>}
              {geladen?.staende.map((s) => (
                <option key={s.id} value={s.id}>
                  {stufe(s)} vom {datumDE(s.datum)}
                  {s.bemerkung ? ` – ${s.bemerkung}` : ''}
                </option>
              ))}
            </select>
          ),
        },
        {
          id: 'ebene',
          rang: 2,
          inhalt: (
            <div className="segment" role="group" aria-label="Gliederungstiefe">
              {([1, 2, 3] as Ebene[]).map((e) => (
                <button key={e} type="button" className={ebene === e ? 'active' : ''} aria-pressed={ebene === e} onClick={() => setEbene(e)} title={`bis zur ${e}. Ebene der DIN 276`}>
                  {e}. Ebene
                </button>
              ))}
            </div>
          ),
          menue: ([1, 2, 3] as Ebene[]).map((e) => ({ text: `${e}. Ebene`, gewaehlt: ebene === e, aktion: () => setEbene(e) })),
        },
        {
          id: 'brutto',
          rang: 1,
          inhalt: (
            <label className="toggle">
              <input type="checkbox" checked={brutto} onChange={(e) => setBrutto(e.target.checked)} /> Brutto
            </label>
          ),
          menue: { text: 'Brutto', haken: brutto, aktion: () => setBrutto(!brutto) },
        },
      ]}
    />
  );

  const mitStand = !!stand;
  const abwKlasse = (x: number | null) => (x !== null && x > 0 ? ' ava-ueber' : x !== null && x < 0 ? ' ava-unter' : '');
  const fortTitel = `aus der ${vergleich} fortgeschrieben – zu dieser Gruppe gibt es noch kein LV`;
  const prognoseZelle = (z: KgZeile) =>
    z.ohneLv ? (
      <td className="num muted" title={fortTitel}>
        {betrag(z.prognose)}
      </td>
    ) : (
      <td className="num" title={z.fortgeschrieben ? `darin ${euro(z.fortgeschrieben)} aus der ${vergleich} fortgeschrieben für Gruppen ohne LV` : undefined}>
        {betrag(z.prognose)}
      </td>
    );
  const zeile = (z: KgZeile) => (
    <tr key={z.kg} className={z.ebene === 1 ? 'gruppe' : ''}>
      <td className="ava-kg">{z.kg}</td>
      <td style={{ paddingLeft: 4 + (z.ebene - 1) * 16 }} title={z.name ? undefined : 'Bezeichnung der 3. Ebene nicht hinterlegt'}>
        {z.name || <span className="muted">–</span>}
        {z.ohneLv && <span className="marke ava-nach-text">kein LV</span>}
      </td>
      {mitStand && <td className="num">{betrag(z.kb)}</td>}
      <td className="num">{betrag(z.kv)}</td>
      <td className="num">{betrag(z.ka)}</td>
      <td className="num">{betrag(z.abgerechnet)}</td>
      {prognoseZelle(z)}
      {mitStand && (
        <td className={`num${abwKlasse(z.abweichung)}`} title={z.nurErsteEbene ? `Der Stand hält diese Gruppe nur in der 1. Ebene fest – Gewerke ohne LV fehlen in der Prognose` : undefined}>
          {z.abweichung === null ? '' : abwText(z.abweichung)}
          {z.nurErsteEbene && <sup aria-hidden="true">*</sup>}
        </td>
      )}
      {mitStand && <td className="num">{prozent(z.abweichung, z.kb)}</td>}
    </tr>
  );
  const spalten = mitStand ? 9 : 6;
  const nurErsteEbene = !!v?.zeilen.some((z) => z.nurErsteEbene && z.abweichung !== null);

  return (
    <Karte
      als="main"
      titel="Kosten nach DIN 276"
      leiste={leiste}
      buendig
      className="ava-kostengruppen"
      fuss={
        v ? (
          <div className="ava-lv-fuss" role="status">
            <span>{brutto ? 'brutto' : 'netto'}</span>
            {v.summe.kb !== null && (
              <span className="ava-fuss-neben" title={`${vergleich} laut Stand, ohne Kostenrisiken`}>
                {vergleich} {euro(v.summe.kb)}
              </span>
            )}
            <strong title="Auftragswerte (mindestens das Abgerechnete), ohne Auftrag der Kostenansatz, für Gruppen ohne LV der Stand">Prognose {euro(v.summe.prognose)}</strong>
            {v.summe.abweichung !== null && (
              <span className={`ava-fuss-neben${abwKlasse(v.summe.abweichung)}`}>
                Abweichung {abwText(v.summe.abweichung)} ({prozent(v.summe.abweichung, v.summe.kb)}){v.summe.unsicher && ' – unsicher'}
              </span>
            )}
            {v.nichtVergeben.length > 0 && (
              <span className="marke ava-fuss-neben" title={`Ohne vermerkten Auftrag – Prognose aus dem Kostenansatz: ${v.nichtVergeben.join(', ')}`}>
                {v.nichtVergeben.length} LV nicht vergeben
              </span>
            )}
          </div>
        ) : undefined
      }
    >
      {!v ? (
        <p className="muted ava-kosten-hinweis">LV werden gelesen …</p>
      ) : (
        <>
          {!geladen!.staende.length && (
            <div className="meldung ava-kosten-hinweis" role="status">
              Zum Vergleich mit der Kostenberechnung in NUMIO „Stand festhalten“ – der Stand wird in derselben Projektdatei gespeichert.
            </div>
          )}
          {geladen!.fehler.length > 0 && (
            <div className="meldung warnung ava-kosten-hinweis" role="status">
              Nicht gelesen: {geladen!.fehler.join('; ')}
            </div>
          )}
          {v.ohneKg.positionen > 0 && (
            <div className="meldung warnung ava-kosten-hinweis" role="status">
              {anzahl(v.ohneKg.positionen, 'Position hat', 'Positionen haben')} keine Kostengruppe. Kostengruppe an der Position eintragen oder für das ganze Gewerk unter
              „Auftrag und Nachträge“ › Auftragnehmer und Zahlung.
              {v.summe.unsicher && ' Gehören sie zu einer Gruppe ohne LV, zählen Prognose und Abweichung in der Summe doppelt.'}
            </div>
          )}
          <table className="summary-table text fest ava-kostengruppen-tabelle">
            <thead>
              <tr>
                <th className="ava-kg">KG</th>
                <th>Kostengruppe</th>
                {mitStand && (
                  <th className="num" title={`${vergleich} laut festgehaltenem Stand (Mittelwert der Bandbreite, ohne Kostenrisiken)`}>
                    {stand && !['rahmen', 'schaetzung', 'berechnung'].includes(stand.stufe) ? `${vergleich} (Stand)` : vergleich}
                  </th>
                )}
                <th className="num" title="Kostenvoranschlag: bepreiste LV (Kostenansatz, ohne Bedarfs- und Wahlpositionen)">
                  Voranschlag
                </th>
                <th className="num" title="Kostenanschlag: Aufträge nach Nachlass, mit beauftragten Nachträgen">
                  Anschlag
                </th>
                <th className="num" title="Abgerechnet laut Aufmaß (bis zur Schlussrechnung bzw. zum letzten Abrechnungsstand, zu Auftragspreisen)">
                  Abgerechnet
                </th>
                <th className="num" title="Auftragswerte (mindestens das Abgerechnete), ohne Auftrag der Kostenansatz, für Gruppen ohne LV der Stand">
                  Prognose
                </th>
                {mitStand && (
                  <th className="num" title={`Prognose minus ${vergleich}`}>
                    Abw.
                  </th>
                )}
                {mitStand && (
                  <th className="num" title={`Abweichung in Prozent der ${vergleich}`}>
                    %
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {sichtbar.map(zeile)}
              {v.ohneKg.positionen > 0 && (
                <tr className="gruppe">
                  <td className="ava-kg">–</td>
                  <td>
                    ohne Kostengruppe <span className="marke warnung ava-nach-text">{anzahl(v.ohneKg.positionen, 'Position', 'Positionen')}</span>
                  </td>
                  {mitStand && <td />}
                  <td className="num">{betrag(v.ohneKg.kv)}</td>
                  <td className="num">{betrag(v.ohneKg.ka)}</td>
                  <td className="num">{betrag(v.ohneKg.abgerechnet)}</td>
                  <td className="num">{betrag(v.ohneKg.prognose)}</td>
                  {mitStand && <td />}
                  {mitStand && <td />}
                </tr>
              )}
              {!sichtbar.length && !v.ohneKg.positionen && (
                <tr className="leer">
                  <td colSpan={spalten} className="muted">
                    Keine LV mit Positionen im Projekt.
                  </td>
                </tr>
              )}
            </tbody>
            {(sichtbar.length > 0 || v.ohneKg.positionen > 0) && (
              <tfoot>
                <tr className="summe">
                  <td />
                  <td>Summe</td>
                  {mitStand && <td className="num">{betrag(v.summe.kb)}</td>}
                  <td className="num">{betrag(v.summe.kv)}</td>
                  <td className="num">{betrag(v.summe.ka)}</td>
                  <td className="num">{betrag(v.summe.abgerechnet)}</td>
                  <td className="num">{betrag(v.summe.prognose)}</td>
                  {mitStand && <td className={`num${abwKlasse(v.summe.abweichung)}`}>{v.summe.abweichung === null ? '' : abwText(v.summe.abweichung)}</td>}
                  {mitStand && <td className="num">{prozent(v.summe.abweichung, v.summe.kb)}</td>}
                </tr>
              </tfoot>
            )}
          </table>
          {nurErsteEbene && (
            <p className="muted small-text ava-kosten-hinweis">
              * Der Stand hält diese Gruppe nur in der 1. Ebene fest. Gewerke, zu denen es noch kein LV gibt, fehlen in der Prognose – die Abweichung kann eine Einsparung vortäuschen.
            </p>
          )}
          <details className="ava-kosten-grundlagen small-text">
            <summary>Grundlage: {anzahl(geladen!.quellen.length, 'LV-Datei', 'LV-Dateien')} (ohne Archiv)</summary>
            <ul>
              {geladen!.quellen.map((q) => (
                <li key={q.name}>
                  <button type="button" className="link" onClick={() => gehe(q.gewerk)} title="Gewerk öffnen">
                    {gewerkZweistellig(q.gewerk)}
                  </button>{' '}
                  {q.name}
                  {!q.lv.auftrag && <span className="muted"> – nicht vergeben</span>}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </Karte>
  );
}
