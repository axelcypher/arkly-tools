import { strToU8 } from 'fflate';
import { useMemo, useState } from 'react';
import { anzahl } from '@core/format';
import { saveBinaryFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { EntfernenKnopf } from '@core/ui/EntfernenKnopf';
import { Field, TextField } from '@core/ui/fields';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { Flaeche, Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { Leerzustand } from '@core/ui/Leerzustand';
import { ListenEintrag } from '@core/ui/ListenEintrag';
import { Symbol } from '@core/ui/Symbol';
import { hatDateisystem, SpeicherDateisystem, tauriDateisystem, waehleOrdner } from '../dateisystem';
import { nummerAus, PLATZHALTER_VORLAGE } from '../nummer';
import { SchemaFeld } from './SchemaFeld';
import { PfadeVerweis } from '@core/ui/Einstellungen';
import { kurzeWerte, nichtVorausgewaehlt, presetPruefen, vorlagenDateien, zuordnungAufloesen } from '../plan';
import { bereinigt } from '../stammdaten';
import { useOrdner } from '../store';
import type { VorlagenEintrag, VorlagenPreset } from '../struktur';
import { lphAus, lphText, normPfad, zielordnerAus } from '../struktur';
import { MUSTER_VORLAGEN, PLATZHALTER_DOCS, zielDateiname } from '../vorlagen';
import { abweichungText, PresetAbweichungen, VorlagenordnerZeile } from './gemeinsam';
import { SPERRGRUND, StrukturSperre } from './StrukturSperre';

const log = logger('vorlagen');

/** höchstens so viele Einträge des Vorlagenordners auf einmal zeigen */
const MAX_QUELLEN = 400;
const MAX_VORSCHAU = 4;

/** Name, den es unter den Presets noch nicht gibt */
function freierName(basis: string, presets: VorlagenPreset[]): string {
  const da = new Set(presets.map((p) => p.name.toLowerCase()));
  if (!da.has(basis.toLowerCase())) return basis;
  for (let i = 2; ; i++) if (!da.has(`${basis} ${i}`.toLowerCase())) return `${basis} ${i}`;
}

/**
 * Vorlagen: Vorlagenordner, Dateinamenschema und Presets. Ein Preset ordnet Dateien oder Ordner aus dem
 * Vorlagenordner einer Stelle im Projekt zu und gibt ihnen dort einen Namen nach dem Schema des Büros.
 */
export function VorlagenView() {
  const desktop = hatDateisystem();
  const { struktur, setStruktur, vorlagen, stamm, setVorlagenordner } = useOrdner();
  /** gewähltes Preset: seine Stelle und sein Name – kommt die Liste neu herein (anderer Rechner), folgt die Wahl dem Namen */
  const [gewaehlt, setGewaehlt] = useState(() => ({ index: 0, name: struktur.presets[0]?.name ?? '' }));
  const [filter, setFilter] = useState('');
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string } | null>(null);
  /**
   * zuletzt entfernte Zuordnung – „Rückgängig“ setzt sie wieder an ihre Stelle. Das Preset steht über seine Stelle in der
   * Liste fest (Namen können doppelt vorkommen); der Name dient nur als Gegenprobe, falls die Liste inzwischen anders ist
   */
  const [entfernt, setEntfernt] = useState<{ index: number; preset: string; k: number; eintrag: VorlagenEintrag } | null>(null);
  /** unlesbare Struktur: Presets und Dateinamen nur lesen (siehe StrukturSperre) – echt gesperrt, nicht verborgen */
  const gesperrt = !!useOrdner((s) => s.strukturFehler);
  const grund = gesperrt ? SPERRGRUND : undefined;
  /** Zuordnungen, deren Vorschau ganz aufgeklappt ist */
  const [aufgeklappt, setAufgeklappt] = useState<Set<number>>(new Set());

  const presets = struktur.presets;
  const gleicherName = presets[gewaehlt.index]?.name === gewaehlt.name ? gewaehlt.index : presets.findIndex((p) => p.name === gewaehlt.name);
  const index = gleicherName >= 0 ? gleicherName : Math.min(gewaehlt.index, presets.length - 1);
  const preset = index >= 0 ? presets[index] : null;
  // immer auf den aktuellen Stand, nicht den der Darstellung: nach einer Rückfrage kann er neuer sein (anderer Rechner)
  const setPresets = (f: (alt: VorlagenPreset[]) => VorlagenPreset[]) => {
    const jetzt = useOrdner.getState().struktur;
    setStruktur({ ...jetzt, presets: f(jetzt.presets) });
  };
  const setPreset = (patch: Partial<VorlagenPreset>) => setPresets((alt) => alt.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const setEintrag = (k: number, patch: Partial<VorlagenEintrag>) => preset && setPreset({ eintraege: preset.eintraege.map((e, i) => (i === k ? { ...e, ...patch } : e)) });
  const waehle = (i: number) => {
    setGewaehlt({ index: i, name: useOrdner.getState().struktur.presets[i]?.name ?? '' });
    setEntfernt(null);
    setAufgeklappt(new Set());
  };

  // Beispielwerte für die Vorschau: das angefangene neue Projekt, sonst ein Muster
  const werte = useMemo(() => {
    const s = bereinigt(stamm);
    return kurzeWerte(s.nummer && s.kurzname ? s : { ...s, nummer: nummerAus(struktur.nummernschema, 14), kurzname: 'EFH Musterweg', bearbeiter: s.bearbeiter || 'TP' }, new Date());
  }, [stamm, struktur.nummernschema]);
  const dateien = useMemo(() => vorlagenDateien(vorlagen), [vorlagen]);
  // Prüfmodus-Regeln auf das gewählte Preset: was landete außerhalb der Struktur?
  const abweichung = useMemo(() => (preset ? presetPruefen(preset, dateien, struktur, werte) : null), [preset, dateien, struktur, werte]);
  const nichtAutomatisch = useMemo(() => nichtVorausgewaehlt(struktur, vorlagen), [struktur, vorlagen]);

  // Ordner und Dateien des Vorlagenordners als Baum
  const quellen = useMemo(() => {
    const ordner = new Map<string, number>();
    for (const d of dateien) {
      const teile = d.pfad.split('/');
      for (let i = 1; i < teile.length; i++) {
        const p = teile.slice(0, i).join('/');
        ordner.set(p, (ordner.get(p) ?? 0) + 1);
      }
    }
    const alle = [...[...ordner].map(([pfad, anzahl]) => ({ pfad, ordner: true, anzahl })), ...dateien.map((d) => ({ pfad: d.pfad, ordner: false, anzahl: 1 }))];
    return alle.sort((a, b) => a.pfad.localeCompare(b.pfad, 'de', { numeric: true }));
  }, [dateien]);
  const f = filter.trim().toLowerCase();
  const gefiltert = f ? quellen.filter((q) => q.pfad.toLowerCase().includes(f)) : quellen;
  const imPreset = new Set(preset?.eintraege.map((e) => normPfad(e.quelle).toLowerCase()) ?? []);

  // Zielordner der Struktur: als Vorschläge und um fremde Ziele zu erkennen
  const strukturOrdner = useMemo(() => {
    const set = new Set<string>();
    for (const o of struktur.ordner) {
      const teile = o.pfad.split('/');
      for (let i = 1; i <= teile.length; i++) set.add(teile.slice(0, i).join('/'));
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
  }, [struktur.ordner]);
  const inStruktur = (ziel: string) =>
    !ziel || strukturOrdner.some((o) => o.toLowerCase() === ziel.toLowerCase()) || struktur.ordner.some((o) => ziel.toLowerCase().startsWith(`${o.pfad.toLowerCase()}/`));

  const hinzufuegen = (pfad: string, ordner: boolean) => {
    if (!preset) return;
    // Zielordner vorschlagen: liegt die Vorlage schon in einem Ordner der Struktur, dorthin
    const eltern = ordner ? pfad : pfad.split('/').slice(0, -1).join('/');
    const ziel = strukturOrdner.find((o) => o.toLowerCase() === eltern.toLowerCase()) ?? '';
    setPreset({ eintraege: [...preset.eintraege, { quelle: pfad, ziel }] });
  };

  const neuesPreset = () => {
    const name = freierName('Neues Preset', presets);
    setPresets((alt) => [...alt, { name, eintraege: [] }]);
    waehle(presets.length);
  };
  const duplizieren = () => {
    if (!preset) return;
    setPresets((alt) => [...alt, { ...preset, name: freierName(`${preset.name} Kopie`, alt), standard: false, eintraege: preset.eintraege.map((e) => ({ ...e })) }]);
    waehle(presets.length);
  };
  /** Preset löschen – wie Bausteine und Ordner mit Rückfrage */
  const presetLoeschen = async () => {
    if (!preset) return;
    const n = preset.eintraege.length;
    if (
      !(await bestaetigen(
        `Preset „${preset.name}“ löschen?`,
        `${n ? `Seine ${anzahl(n, 'Zuordnung entfällt', 'Zuordnungen entfallen')}. ` : ''}Projekte, die es gewählt haben, finden es danach nicht mehr; bereits angelegte Dateien bleiben unverändert.`,
        'Löschen',
        true,
      ))
    )
      return;
    // im jetzigen Stand suchen: die Liste kann während der Rückfrage neu hereingekommen sein (Namen können doppelt vorkommen)
    const jetzt = useOrdner.getState().struktur.presets;
    const gleich = (p: VorlagenPreset | undefined) => !!p && JSON.stringify(p) === JSON.stringify(preset);
    const stelle = gleich(jetzt[index]) ? index : jetzt.findIndex(gleich);
    if (stelle < 0) return setMeldung({ art: 'fehler', text: `Nicht gelöscht: Das Preset „${preset.name}“ wurde inzwischen auf einem anderen Rechner geändert oder entfernt.` });
    setMeldung(null);
    setPresets((alt) => alt.filter((_, i) => i !== stelle));
    waehle(Math.max(0, stelle - 1));
  };
  const zuordnungEntfernen = (k: number) => {
    if (!preset) return;
    setEntfernt({ index, preset: preset.name, k, eintrag: preset.eintraege[k] });
    setPreset({ eintraege: preset.eintraege.filter((_, i) => i !== k) });
  };
  /** die entfernte Zuordnung gehört zum gewählten Preset (dieselbe Stelle und derselbe Name) */
  const entferntHier = !!entfernt && !!preset && entfernt.index === index && entfernt.preset === preset.name;
  const entferntZurueck = () => {
    if (!entfernt || !preset || !entferntHier) return;
    const liste = [...preset.eintraege];
    liste.splice(Math.min(entfernt.k, liste.length), 0, entfernt.eintrag);
    setPreset({ eintraege: liste });
    setEntfernt(null);
  };

  const umbenennen = (name: string) => {
    const n = name.trim();
    if (!preset || !n || n === preset.name) return;
    if (presets.some((p, i) => i !== index && p.name.toLowerCase() === n.toLowerCase())) return setMeldung({ art: 'fehler', text: `Ein Preset „${n}“ gibt es schon.` });
    setMeldung(null);
    setPreset({ name: n });
    setGewaehlt({ index, name: n });
  };

  const musterSchreiben = async () => {
    setMeldung(null);
    try {
      if (desktop) {
        const ziel = await waehleOrdner('Ordner für die Muster-Vorlagen wählen');
        if (!ziel) return;
        let neu = 0;
        for (const m of MUSTER_VORLAGEN) if (await tauriDateisystem.dateiAnlegen(ziel, m.pfad, strToU8(m.inhalt))) neu++;
        setVorlagenordner(ziel);
        log.info(`Muster-Vorlagen geschrieben: ${ziel}`, { neu });
        setMeldung({
          art: 'ok',
          text: `${neu} Muster-Vorlagen angelegt${neu < MUSTER_VORLAGEN.length ? `, ${MUSTER_VORLAGEN.length - neu} schon vorhanden` : ''}. Der Ordner ist jetzt als Vorlagenordner eingestellt: ${ziel}`,
        });
      } else {
        const fs = new SpeicherDateisystem();
        for (const m of MUSTER_VORLAGEN) await fs.dateiAnlegen('/zip', `Vorlagen/${m.pfad}`, strToU8(m.inhalt));
        await saveBinaryFile({ defaultName: 'Vorlagen.zip', data: fs.alsZip('/zip'), filterName: 'ZIP-Archiv', extension: 'zip', mime: 'application/zip' });
      }
    } catch (e) {
      setMeldung({ art: 'fehler', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const schemaBeispiel = (schema: string) => zielDateiname('Kostenschätzung.xlsx', undefined, schema || '{Name}', werte);

  return (
    <Flaeche>
      <BreitenLeiste schluessel="ordner:leiste-vorlagen" vorgabe={400} min={280} max={560} titel="Breite der Vorlagen" mitteMin={480}>
        <Karte als="aside" titel="Vorlagen" className="po-vorlagen-links">
          <p className="muted small-text">
            Die Vorlagen des Büros liegen in einem eigenen Ordner, gegliedert, wie es dem Büro passt. Presets legen fest, welche Datei an welche Stelle im Projekt kommt und wie sie dort heißt. Beim
            Anlegen und beim Aktualisieren eines Projekts werden fehlende Dateien ergänzt – vorhandene bleiben unverändert.
          </p>
          <StrukturSperre />

          <h3>Presets</h3>
          <p className="muted small-text">
            Ein Preset fasst Vorlagen zusammen, etwa für jedes Projekt, für den Bauantrag oder die Ausschreibung. Im Assistenten (Projekt) wird gewählt, welche gelten; Presets mit „Standard“ sind bei
            neuen Projekten vorausgewählt. Die Presets gehören zur Struktur und werden mit ihr gespeichert.
          </p>
          <ul className="list po-presets" aria-label="Presets">
            {presets.map((p, i) => (
              <ListenEintrag key={`${i}:${p.name}`} aktiv={i === index} onWahl={() => waehle(i)} zusatz={`${p.standard ? 'Standard · ' : ''}${anzahl(p.eintraege.length, 'Zuordnung', 'Zuordnungen')}`}>
                {p.name}
              </ListenEintrag>
            ))}
          </ul>
          <div className="button-row">
            <button className="small" disabled={gesperrt} title={grund} onClick={neuesPreset}>
              <Symbol name="plus" /> Preset
            </button>
            <button className="small" disabled={!preset || gesperrt} title={grund ?? (preset ? undefined : 'Erst ein Preset wählen')} onClick={duplizieren}>
              Duplizieren
            </button>
            <button className="small danger" disabled={!preset || gesperrt} title={grund ?? (preset ? undefined : 'Erst ein Preset wählen')} onClick={() => void presetLoeschen()}>
              Löschen …
            </button>
          </div>
          {meldung && (
            <p className={`meldung ${meldung.art}`} role={meldung.art === 'fehler' ? 'alert' : 'status'}>
              {meldung.text}
            </p>
          )}

          <h3>Vorlagenordner und Dateinamen</h3>
          <VorlagenordnerZeile leerText="noch nicht gewählt" />
          {[...nichtAutomatisch].map(([name, a]) => (
            <p key={name} className="meldung">
              Der Vorlagenordner ist anders gegliedert als die Struktur: Mit „{name}“ {abweichungText(a)}. Das Preset wird deshalb bei neuen Projekten nicht vorausgewählt – besser seine Ordner gezielt
              einem Zielordner der Struktur zuordnen.
            </p>
          ))}
          <p className="small-text">
            Dateinamen im Projekt: <code>{struktur.vorlagenname}</code> <span className="muted">– z. B. Kostenschätzung.xlsx → {schemaBeispiel(struktur.vorlagenname)}</span>
          </p>
          <PfadeVerweis fokus="vorlagen.vorlagenname" erklaerung="Eingestellt in den Einstellungen aller Apps, Seite „Pfade und Benennung“. {Name} = Name der Vorlage ohne Endung." />

          <h3>Muster und Platzhalter</h3>
          <div className="button-row">
            <button onClick={() => void musterSchreiben()} title="Projektblatt, Planliste und Besprechungsprotokoll als Ausgangspunkt für eigene Vorlagen – aufgebaut wie ein Projektordner">
              {desktop ? 'Muster-Vorlagen in einen Ordner schreiben …' : 'Muster-Vorlagen als ZIP herunterladen'}
            </button>
          </div>
          <details className="po-platzhalter-klapp">
            <summary>Platzhalter in Vorlagen anzeigen</summary>
            <div className="po-platzhalter">
              {PLATZHALTER_DOCS.map((g) => (
                <div key={g.gruppe}>
                  <h4>{g.gruppe}</h4>
                  <table className="summary-table text">
                    <tbody>
                      {g.zeilen.map(([k, d]) => (
                        <tr key={k}>
                          <td>
                            <code>{k}</code>
                          </td>
                          <td>{d}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </details>
        </Karte>
      </BreitenLeiste>

      {/* unlesbare Struktur: das gewählte Preset nur lesen – Felder und Knöpfe gesperrt, Vorschau und Suche bleiben */}
      <Karte als="main" titel={preset ? `Preset „${preset.name}“` : 'Preset'} className="po-preset">
        {!preset && (
          <Leerzustand
            titel="Noch keine Presets"
            symbol="ordner"
            knoepfe={
              <button className="primary" disabled={gesperrt} title={grund} onClick={neuesPreset}>
                <Symbol name="plus" /> Preset
              </button>
            }
          >
            Ein Preset ordnet Vorlagen aus dem Vorlagenordner ihren Stellen im Projekt zu.
          </Leerzustand>
        )}
        {preset && (
          <>
            <fieldset className="po-sperre field-row" disabled={gesperrt} title={grund}>
              <Field label="Name" hint="Projekte merken sich ihre Presets beim Namen (in der Projektdatei)">
                <TextField value={preset.name} onChange={umbenennen} />
              </Field>
              <label className="toggle po-standard" title="Bei neuen Projekten vorausgewählt">
                <input type="checkbox" checked={!!preset.standard} onChange={() => setPreset({ standard: !preset.standard })} />
                Standard für neue Projekte
              </label>
            </fieldset>

            <datalist id="po-strukturordner">
              {strukturOrdner.map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
            {entfernt && entferntHier && (
              <p className="meldung ok po-rueckgaengig" role="status">
                Zuordnung „{entfernt.eintrag.quelle || 'ganzer Vorlagenordner'}“ entfernt.{' '}
                <button className="small" disabled={gesperrt} title={grund} onClick={entferntZurueck}>
                  Rückgängig
                </button>
              </p>
            )}
            {preset.eintraege.length === 0 && <p className="muted small-text">Noch keine Vorlagen zugeordnet – unten aus dem Vorlagenordner hinzufügen.</p>}
            {abweichung && <PresetAbweichungen a={abweichung} />}
            <ul className="po-zuordnungen">
              {preset.eintraege.map((e, k) => {
                const ziele = zuordnungAufloesen(e, dateien, struktur.vorlagenname, werte);
                const istOrdner = !e.quelle || (ziele.length > 0 && ziele.some((z) => z.datei.pfad.toLowerCase() !== normPfad(e.quelle).toLowerCase()));
                const fehlt = dateien.length > 0 && !ziele.length;
                return (
                  <li key={k} className={fehlt ? 'fehlt' : ''}>
                    <fieldset className="po-sperre" disabled={gesperrt} title={grund}>
                      <div className="po-z-kopf">
                        <span className={`po-art ${istOrdner ? 'ordner' : 'datei'}`} aria-hidden />
                        <TextField
                          value={e.quelle}
                          placeholder="ganzer Vorlagenordner"
                          title="Pfad im Vorlagenordner – Datei oder Ordner"
                          label={`Pfad im Vorlagenordner (Zuordnung ${k + 1})`}
                          onChange={(v) => setEintrag(k, { quelle: normPfad(v) })}
                        />
                        <span className="po-z-lph" title="nur, wenn eine dieser Leistungsphasen beauftragt ist – z. B. 4 oder 6-7; leer = immer">
                          <span aria-hidden>LPh</span>
                          <TextField
                            value={lphText(e.lph ?? [])}
                            placeholder="immer"
                            label={`Leistungsphasen (Zuordnung ${k + 1}) – leer = immer`}
                            onChange={(v) => {
                              const lph = lphAus(v);
                              setEintrag(k, { lph: lph.length ? lph : undefined });
                            }}
                          />
                        </span>
                        <EntfernenKnopf was={`Zuordnung ${k + 1}`} aktion={() => zuordnungEntfernen(k)} hinweis="„Rückgängig“ holt sie zurück" />
                      </div>
                      <div className="field-row">
                        <Field label="Zielordner im Projekt">
                          <TextField value={e.ziel} list="po-strukturordner" placeholder="Stamm des Projektordners" onChange={(v) => setEintrag(k, { ziel: zielordnerAus(v) })} />
                        </Field>
                        <Field label={istOrdner ? 'Dateinamen im Projekt (je Datei)' : 'Dateiname im Projekt'}>
                          <SchemaFeld
                            label={`Dateiname im Projekt (Zuordnung ${k + 1})`}
                            value={e.name ?? ''}
                            placeholder={struktur.vorlagenname}
                            platzhalter={PLATZHALTER_VORLAGE}
                            kompakt
                            onChange={(v) => setEintrag(k, { name: v.trim() || undefined })}
                          />
                        </Field>
                      </div>
                    </fieldset>
                    <div className="po-z-vorschau">
                      {fehlt && <span className="po-warn">{e.quelle ? `„${e.quelle}“ gibt es im Vorlagenordner nicht.` : 'Der Vorlagenordner enthält keine Vorlagen.'}</span>}
                      {!dateien.length && <span className="muted">Vorschau, sobald der Vorlagenordner eingelesen ist.</span>}
                      {ziele.slice(0, aufgeklappt.has(k) ? ziele.length : MAX_VORSCHAU).map((z) => (
                        <div key={z.datei.pfad} title={`aus dem Vorlagenordner: ${z.datei.pfad}`}>
                          → {z.pfad}
                        </div>
                      ))}
                      {ziele.length > MAX_VORSCHAU && (
                        <button
                          className="link"
                          aria-expanded={aufgeklappt.has(k)}
                          onClick={() =>
                            setAufgeklappt((alt) => {
                              const neu = new Set(alt);
                              if (!neu.delete(k)) neu.add(k);
                              return neu;
                            })
                          }
                        >
                          {aufgeklappt.has(k) ? 'weniger zeigen' : `… und ${ziele.length - MAX_VORSCHAU} weitere`}
                        </button>
                      )}
                      {!inStruktur(e.ziel) && <div className="muted">Der Zielordner steht nicht in der Struktur – er wird zusätzlich angelegt.</div>}
                      {!e.ziel && !istOrdner && ziele.length > 0 && <div className="muted">Die Datei landet im Stamm des Projektordners – bitte einen Zielordner wählen.</div>}
                    </div>
                  </li>
                );
              })}
            </ul>

            <h3>Aus dem Vorlagenordner hinzufügen</h3>
            {!dateien.length ? (
              <p className="muted small-text">Zuerst den Vorlagenordner wählen (links).</p>
            ) : (
              <>
                <div className="button-row">
                  <input className="po-suche" type="search" value={filter} placeholder="Suchen …" aria-label="Vorlagen durchsuchen" onChange={(e) => setFilter(e.target.value)} />
                  <button className="small" disabled={imPreset.has('') || gesperrt} title={grund ?? 'Alle Dateien an denselben Ort wie im Vorlagenordner'} onClick={() => hinzufuegen('', true)}>
                    <Symbol name="plus" /> Ganzer Vorlagenordner
                  </button>
                </div>
                <div className="po-plan po-quellen">
                  <table className="summary-table text">
                    <tbody>
                      {gefiltert.slice(0, MAX_QUELLEN).map((q) => {
                        const tiefe = f ? 0 : q.pfad.split('/').length - 1;
                        const drin = imPreset.has(q.pfad.toLowerCase());
                        return (
                          <tr key={q.pfad} className={drin ? 'vorhanden' : ''}>
                            <td style={{ paddingLeft: 6 + tiefe * 16 }} title={q.pfad}>
                              <span className={`po-art ${q.ordner ? 'ordner' : 'datei'}`} aria-hidden />
                              {f ? q.pfad : q.pfad.split('/').pop()}
                              {q.ordner && <span className="muted small-text"> ({anzahl(q.anzahl, 'Datei', 'Dateien')})</span>}
                            </td>
                            <td className="num po-status">
                              {drin ? (
                                'im Preset'
                              ) : (
                                <button
                                  className="small icon"
                                  title={grund ?? (q.ordner ? 'Alle Dateien dieses Ordners zuordnen' : 'Diese Datei zuordnen')}
                                  aria-label={`„${q.pfad}“ zuordnen`}
                                  disabled={gesperrt}
                                  onClick={() => hinzufuegen(q.pfad, q.ordner)}
                                >
                                  <Symbol name="plus" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {gefiltert.length > MAX_QUELLEN && <p className="muted small-text">{gefiltert.length - MAX_QUELLEN} weitere Einträge – bitte die Suche eingrenzen.</p>}
              </>
            )}
          </>
        )}
      </Karte>
    </Flaeche>
  );
}
