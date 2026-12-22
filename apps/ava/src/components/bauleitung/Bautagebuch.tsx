import { Leerzustand } from '@core/ui/Leerzustand';
import { EntfernenKnopf } from '@core/ui/EntfernenKnopf';
import { anzahl } from '@core/format';
import { useEffect, useMemo, useState } from 'react';
import { dateiname } from '@core/platform/pfade';
import { usePfadWert } from '@core/einstellungen/pfade';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import type { Firmeneinsatz, Tagesbericht } from '../../avaDaten';
import { tagesberichtPdf } from '../../bauleitung/berichte';
import { wetterAbrufen } from '../../bauleitung/wetter';
import { gewerkZweistellig } from '../../abrechnung/gewerk';
import { heuteIso } from '@core/datum';
import { neueId } from '../../lv/modell';
import { vollerPfad } from '../../dateien';
import { useAva } from '../../store';
import { DatumField, Field, NumberField, TextField } from '@core/ui/fields';
import { datumDE } from '../../anzeige';
import { listenTaste } from '../tastatur';
import { berichtAblegenMitHinweis, berichtKopf, pdfZeigen, speichern, verfasserNeu } from './gemeinsam';

/** Bautagebuch: ein Tagesbericht je Tag mit Wetter, Firmen, Leistungen, Behinderungen, Anordnungen, Fotos */
export function Bautagebuch() {
  const projekt = useAva((s) => s.projekt)!;
  const liste = useMemo(() => [...projekt.ava.bautagebuch].sort((a, b) => b.datum.localeCompare(a.datum)), [projekt.ava.bautagebuch]);
  const [id, setId] = useState<string | null>(liste[0]?.id ?? null);
  const [neuerBericht, setNeuerBericht] = useState<string | null>(null);
  const t = liste.find((x) => x.id === id) ?? null;

  const neu = async () => {
    const heute = heuteIso();
    if (liste.some((x) => x.datum === heute) && !(await bestaetigen('Weiterer Bericht?', 'Für heute gibt es schon einen Tagesbericht. Trotzdem einen weiteren anlegen?', 'Anlegen'))) return;
    const neuId = neueId('t');
    const verfasser = verfasserNeu();
    // Nummer und Firmen auf dem frischen Stand der Projektdatei (ein Kollege kann gerade einen Bericht angelegt haben)
    await speichern((a) => {
      const vorher = [...a.bautagebuch].sort((x, y) => y.datum.localeCompare(x.datum))[0];
      const n: Tagesbericht = {
        id: neuId,
        datum: heute,
        nr: Math.max(0, ...a.bautagebuch.map((x) => x.nr ?? 0)) + 1,
        firmen: vorher ? vorher.firmen.map((f) => ({ ...f, taetigkeit: '' })) : [],
        leistungen: '',
        fotos: [],
        verfasser,
      };
      return { ...a, bautagebuch: [...a.bautagebuch, n] };
    });
    setId(neuId);
    setNeuerBericht(neuId);
  };

  return (
    <>
      <BreitenLeiste schluessel="ava:breite:bautagebuch" vorgabe={260} titel="Breite der Liste">
        <Karte
          als="aside"
          titel="Bautagebuch"
          buendig
          aktionen={
            <button title="Tagesbericht hinzufügen" className="primary small" onClick={() => void neu()}>
              <Symbol name="plus" /> Tagesbericht
            </button>
          }
        >
          {!liste.length && <Leerzustand klein>Noch keine Tagesberichte.</Leerzustand>}
          <ul className="list ava-liste-zweizeilig" role="listbox" aria-label="Tagesberichte" hidden={!liste.length}>
            {liste.map((x) => (
              <li
                key={x.id}
                role="option"
                aria-selected={x.id === t?.id}
                tabIndex={x.id === (t?.id ?? liste[0]?.id) ? 0 : -1}
                className={x.id === t?.id ? 'active' : ''}
                onClick={() => setId(x.id)}
                onKeyDown={(e) =>
                  listenTaste(
                    e,
                    liste,
                    liste.findIndex((y) => y.id === t?.id),
                    (y) => setId(y.id),
                  )
                }
              >
                <div>
                  <strong>{datumDE(x.datum)}</strong> {x.nr ? <span className="muted">Nr. {x.nr}</span> : null}
                </div>
                <span className="muted small-text">{[x.wetter, anzahl(x.firmen.length, 'Firma', 'Firmen')].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </Karte>
      </BreitenLeiste>
      <Karte als="main" titel={t ? `Tagesbericht ${datumDE(t.datum)}` : 'Tagesbericht'}>{t ? <Bericht key={t.id} t={t} neu={t.id === neuerBericht} /> : <Leerzustand>Mit „Tagesbericht“ beginnen.</Leerzustand>}</Karte>
    </>
  );
}

function Bericht({ t, neu }: { t: Tagesbericht; neu: boolean }) {
  const projekt = useAva((s) => s.projekt)!;
  const [fotos, setFotos] = useState<{ pfad: string; name: string }[]>([]);
  /** Änderung auf dem frischen Stand des Berichts (zwei schnelle Eingaben überschreiben sich nicht) */
  const setze = (patch: Partial<Tagesbericht> | ((x: Tagesbericht) => Partial<Tagesbericht>)) =>
    void speichern((a) => ({ ...a, bautagebuch: a.bautagebuch.map((x) => (x.id === t.id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)) }));
  const firma = (i: number, patch: Partial<Firmeneinsatz>) => setze((x) => ({ firmen: x.firmen.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const firmenVorschlag = useMemo(() => {
    const kk = projekt.kk?.kk;
    const out: Firmeneinsatz[] = [];
    for (const g of kk?.gewerke ?? []) if (g.auftragnehmer && g.gewerk) out.push({ firma: g.auftragnehmer, gewerk: g.gewerk });
    for (const [g, a] of Object.entries(projekt.ava.gewerke)) if (a.firma && !out.some((x) => x.firma === a.firma)) out.push({ firma: a.firma, gewerk: g });
    return out;
  }, [projekt.kk, projekt.ava.gewerke]);

  // Fotos des Tages aus dem Fotoordner des Projekts (gemeinsame Einstellung)
  const fotoordner = String(usePfadWert('ablage.fotoordner') ?? '').trim();
  useEffect(() => {
    let aktuell = true;
    void (async () => {
      try {
        if (!fotoordner) return;
        const liste = await useAva.getState().fs.liste(vollerPfad(projekt.ordner, fotoordner), 3);
        const tag = t.datum;
        const passend = liste
          .filter((e) => !e.ordner && /\.(jpe?g|png|heic)$/i.test(e.pfad) && e.geaendert && heuteIso(new Date(e.geaendert)) === tag)
          .map((e) => ({ pfad: `${fotoordner}/${e.pfad}`, name: dateiname(e.pfad) }));
        if (aktuell) setFotos(passend);
      } catch {
        if (aktuell) setFotos([]);
      }
    })();
    return () => {
      aktuell = false;
    };
  }, [t.datum, projekt.ordner, fotoordner]);

  const wetter = async () => {
    const k = projekt.meta.koordinaten;
    if (!k) {
      await meldung('Keine Koordinaten', 'In den Stammdaten fehlt die Lage des Vorhabens (Adresse eintragen – sie wird automatisch ermittelt).');
      return;
    }
    try {
      const w = await wetterAbrufen(k.lat, k.lon, t.datum);
      setze({ wetter: w.lage, temperatur: w.temperatur });
    } catch (e) {
      await meldung('Wetter nicht abrufbar', String(e instanceof Error ? e.message : e), e);
    }
  };

  const pdf = async (ablegen: boolean) => {
    try {
      const daten = await tagesberichtPdf(berichtKopf(), t);
      const name = `${projekt.meta.projektcode} ${t.datum.replace(/-/g, '').slice(2)} Bautagebuch${t.nr ? ` ${String(t.nr).padStart(3, '0')}` : ''}`;
      if (ablegen) {
        await berichtAblegenMitHinweis(name, daten, 'Bautagebuch');
      } else await pdfZeigen(name, daten);
    } catch (e) {
      await meldung('PDF nicht erzeugt', String(e instanceof Error ? e.message : e), e);
    }
  };

  return (
    <div className="ava-bericht">
      <div className="feldraster">
        <Field label="Datum">
          <DatumField value={t.datum} onChange={(d) => d && setze({ datum: d })} />
        </Field>
        <Field label="Nr.">
          <NumberField allowEmpty digits="frei" value={t.nr} onChange={(n) => setze({ nr: n ? Math.round(n) : undefined })} />
        </Field>
        <Field label="Verfasser">
          <TextField value={t.verfasser ?? ''} onChange={(verfasser) => setze({ verfasser })} />
        </Field>
        <Field label="Wetter">
          <div className="ava-reihe">
            <TextField value={t.wetter ?? ''} onChange={(w) => setze({ wetter: w })} />
            <button className="small" onClick={() => void wetter()} title="Wetter am Ort des Vorhabens für diesen Tag abrufen (Open-Meteo, nur Koordinaten und Datum werden gesendet)">
              abrufen
            </button>
          </div>
        </Field>
        <Field label="Temperatur">
          <TextField value={t.temperatur ?? ''} onChange={(temperatur) => setze({ temperatur })} />
        </Field>
      </div>
      <h3>Firmen auf der Baustelle</h3>
      <table className="summary-table text felder">
        <thead>
          <tr>
            <th>Firma</th>
            <th>Gewerk</th>
            <th className="num">Personen</th>
            <th>Tätigkeit</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {t.firmen.map((f, i) => (
            <tr key={i}>
              <td>
                <TextField value={f.firma} onChange={(x) => firma(i, { firma: x })} list="ava-firmen" label={`Firma ${i + 1}`} />
              </td>
              <td>{f.gewerk ? gewerkZweistellig(f.gewerk) : ''}</td>
              <td className="num">
                <NumberField allowEmpty digits="frei" className="ava-personen" value={f.personen} onChange={(n) => firma(i, { personen: n ?? undefined })} label={`Personen ${f.firma || `Firma ${i + 1}`}`} />
              </td>
              <td>
                <TextField value={f.taetigkeit ?? ''} onChange={(x) => firma(i, { taetigkeit: x })} label={`Tätigkeit ${f.firma || `Firma ${i + 1}`}`} />
              </td>
              <td>
                <EntfernenKnopf was={f.firma || `Firma ${i + 1}`} aktion={() => setze((x) => ({ firmen: x.firmen.filter((_, j) => j !== i) }))} />
              </td>
            </tr>
          ))}
          {!t.firmen.length && (
            <tr>
              <td colSpan={5} className="muted">
                Noch keine Firmen – unten „Firma hinzufügen …“ wählen.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <datalist id="ava-firmen">
        {firmenVorschlag.map((f) => (
          <option key={f.firma} value={f.firma} />
        ))}
      </datalist>
      <div className="button-row">
        <select
          value=""
          aria-label="Firma hinzufügen"
          onChange={(e) => {
            const f = firmenVorschlag.find((x) => x.firma === e.target.value);
            setze((x) => ({ firmen: [...x.firmen, f ? { ...f } : { firma: '' }] }));
          }}
        >
          <option value="">Firma hinzufügen …</option>
          {firmenVorschlag.map((f) => (
            <option key={f.firma} value={f.firma}>
              {f.gewerk ? `${gewerkZweistellig(f.gewerk)} ` : ''}
              {f.firma}
            </option>
          ))}
          <option value="-">andere …</option>
        </select>
      </div>
      <div className="feldraster">
        <Field label="Ausgeführte Leistungen" breite="breit">
          <TextField mehrzeilig zeilen={5} value={t.leistungen} onChange={(leistungen) => setze({ leistungen })} autoFocus={neu} />
        </Field>
        <Field label="Behinderungen, Erschwernisse, Mängel" breite="breit" hint="Ein Eintrag hier ersetzt nicht die schriftliche Behinderungsanzeige des Auftragnehmers (§ 6 Abs. 1 VOB/B).">
          <TextField mehrzeilig zeilen={3} value={t.behinderungen ?? ''} onChange={(behinderungen) => setze({ behinderungen })} />
        </Field>
        <Field label="Anordnungen und Vereinbarungen" breite="breit">
          <TextField mehrzeilig zeilen={3} value={t.anordnungen ?? ''} onChange={(anordnungen) => setze({ anordnungen })} />
        </Field>
        <Field label="Besucher" breite="breit">
          <TextField value={t.besucher ?? ''} onChange={(besucher) => setze({ besucher })} />
        </Field>
      </div>
      <h3>Fotos</h3>
      {fotos.length === 0 && !t.fotos.length && <p className="muted small-text">Keine Fotos von diesem Tag im Fotoordner des Projekts.</p>}
      <ul className="ava-fotos">
        {[...new Set([...t.fotos, ...fotos.map((f) => f.pfad)])].map((p) => (
          <li key={p}>
            <label className="toggle">
              <input type="checkbox" checked={t.fotos.includes(p)} onChange={(e) => { const an = e.target.checked; setze((x) => ({ fotos: an ? [...x.fotos.filter((y) => y !== p), p] : x.fotos.filter((y) => y !== p) })); }} /> {dateiname(p)}
            </label>
            <button className="small ava-link" onClick={() => void useAva.getState().fs.oeffnen(vollerPfad(projekt.ordner, p))}>
              ansehen
            </button>
          </li>
        ))}
      </ul>
      <div className="button-row">
        <button onClick={() => void pdf(false)}>PDF ansehen / drucken</button>
        <button className="primary" onClick={() => void pdf(true)}>
          PDF im Projekt ablegen
        </button>
        <span className="tb-spacer" />
        <button
          className="danger"
          onClick={async () => {
            if (await bestaetigen('Tagesbericht entfernen?', `Bericht vom ${datumDE(t.datum)} entfernen?`, 'Entfernen', true)) await speichern((a) => ({ ...a, bautagebuch: a.bautagebuch.filter((x) => x.id !== t.id) }));
          }}
        >
          Entfernen
        </button>
      </div>
    </div>
  );
}
