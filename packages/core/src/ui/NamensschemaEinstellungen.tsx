import type { FocusEvent } from 'react';
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { create } from 'zustand';
import { APP_NAMEN, type AppKennung } from '../appNamen';
import type { Kuerzel, Namensschema, NamensTeil } from '../namensschema';
import { alleKuerzel, dateinameZerlegen, KUERZEL_MUSTER, NAMENS_TEILE, namensschemaAus, VORGABE_NAMENSSCHEMA } from '../namensschema';
import { allgemeinAendern } from '../platform/konfig';
import { useAllgemein } from '../platform/konfigHooks';
import { EntfernenKnopf } from './EntfernenKnopf';
import { Symbol } from './Symbol';
import './einstellungen.css';

/** Apps, die das Namensschema anwenden – Marken am Eintrag und Filter „App“ */
export const SCHEMA_APPS: readonly AppKennung[] = ['ordner', 'formulare', 'ava', 'flaechenrechner', 'grz', 'kosten'];

/* ---------- Entwurf (gilt mit „Übernehmen“) ---------- */

const text = (s: Namensschema) => JSON.stringify(s);
const gilt = (s: Namensschema | undefined) => s ?? VORGABE_NAMENSSCHEMA;

/**
 * Entwurf des Namensschemas: `basis` ist der Stand, auf dem er aufbaut – hat ihn inzwischen jemand geändert, wird nicht
 * still überschrieben. `offen`: unfertige Eingaben (je Feld), sie sperren „Übernehmen“.
 */
const useSchemaEntwurf = create<{ basis: string | null; entwurf: Namensschema | null; offen: Record<string, string> }>(() => ({ basis: null, entwurf: null, offen: {} }));

export const schemaEntwurf = {
  geaendert: () => {
    const { basis, entwurf } = useSchemaEntwurf.getState();
    return !!entwurf && text(entwurf) !== basis;
  },
  fehler: () => {
    const offen = Object.values(useSchemaEntwurf.getState().offen)[0];
    return offen ? `Kürzel und Plannummern: ${offen}` : null;
  },
  uebernehmen: async () => {
    const { basis, entwurf } = useSchemaEntwurf.getState();
    if (!entwurf || !schemaEntwurf.geaendert()) return;
    let inzwischen: string | null = null;
    await allgemeinAendern((aktuell) => {
      const jetzt = text(gilt(aktuell.namensschema));
      if (jetzt !== basis && jetzt !== text(entwurf)) {
        inzwischen = jetzt;
        throw new Error('Das Namensschema wurde inzwischen an anderer Stelle geändert. „Übernehmen“ ersetzt es jetzt durch Ihre Fassung, „Abbrechen“ behält die andere.');
      }
      return { namensschema: entwurf };
    }).catch((e: unknown) => {
      // der Hinweis ist gezeigt: Ein weiteres „Übernehmen“ ersetzt bewusst
      if (inzwischen) useSchemaEntwurf.setState({ basis: inzwischen });
      throw e;
    });
    schemaEntwurf.verwerfen();
  },
  verwerfen: () => useSchemaEntwurf.setState({ basis: null, entwurf: null, offen: {} }),
};

/** unfertige Eingabe eines Felds melden (leer = fertig) */
const OffenMelden = createContext<(feld: string, grund: string) => void>(() => undefined);
function useOffen(grund: string) {
  const feld = useId();
  const melden = useContext(OffenMelden);
  useEffect(() => melden(feld, grund), [melden, feld, grund]);
  useEffect(() => () => melden(feld, ''), [melden, feld]);
}

/** Reihenfolge im Dateischema der Planordner (nur die Teile, die auch das Namensschema kennt) */
const TEIL_ZU_PLATZHALTER: [RegExp, NamensTeil][] = [
  [/\{(PROJEKT_KUERZEL|Projekt|Projektcode)\}/i, 'code'],
  [/\{PHASE\}/i, 'art'],
  [/\{DATUM\}/i, 'datum'],
  [/\{Plannummer\}/i, 'nummer'],
];
export function reihenfolgeWiderspricht(dateischema: string, reihenfolge: readonly NamensTeil[]): boolean {
  const stellen = TEIL_ZU_PLATZHALTER.map(([m, teil]) => ({ teil, i: dateischema.search(m) }))
    .filter((x) => x.i >= 0)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.teil);
  return stellen.join() !== reihenfolge.filter((t) => stellen.includes(t)).join();
}

/**
 * Eintrag „Kürzel und Plannummern“ der Seite „Pfade und Benennung“. `dateischema`: geltendes Schema der Planordner, für
 * den Hinweis, wenn beide die Teile verschieden ordnen. `onEntwurf`: Entwurf geändert (Knopf „Übernehmen“).
 */
export function NamensschemaEintrag({ dateischema, gesperrt, onEntwurf }: { dateischema: string; gesperrt: string | null; onEntwurf: () => void }) {
  const { wert, geladen } = useAllgemein();
  const { entwurf } = useSchemaEntwurf();
  const gespeichert = gilt(wert.namensschema);
  const s = entwurf ?? gespeichert;
  const geaendert = schemaEntwurf.geaendert();
  const melden = useRef((feld: string, grund: string) => {
    const { offen } = useSchemaEntwurf.getState();
    if ((offen[feld] ?? '') === grund) return;
    const { [feld]: _, ...rest } = offen;
    useSchemaEntwurf.setState({ offen: grund ? { ...rest, [feld]: grund } : rest });
    onEntwurf();
  });
  const setzen = (neu: Namensschema) => {
    const { basis } = useSchemaEntwurf.getState();
    useSchemaEntwurf.setState({ basis: basis ?? text(gespeichert), entwurf: neu });
    onEntwurf();
  };
  const istVorgabe = text(s) === text(VORGABE_NAMENSSCHEMA);
  return (
    <div className={`einst-eintrag${geaendert ? ' geaendert' : ''}`} id="einst-plaene.namensschema">
      <div className="einst-eintrag-kopf">
        <h5 className="einst-eintrag-titel">Kürzel und Plannummern</h5>
        <span className="einst-apps" title={`genutzt von ${SCHEMA_APPS.map((a) => APP_NAMEN[a].name).join(', ')}`}>
          {SCHEMA_APPS.map((a) => (
            <span key={a} className="marke info pille">
              {APP_NAMEN[a].name}
            </span>
          ))}
        </span>
      </div>
      <p className="muted small-text einst-erklaerung">
        Daran erkennen die Apps Pläne und Antragsordner im Projekt. Wie ATLAS neue Pläne in den Planordnern benennt, steht darunter bei „Dateinamen der Pläne“.
      </p>
      <p className="small-text einst-projekt">
        <span className="einst-projekt-marke">Je Projekt</span> Jede Projektdatei trägt eine Kopie; beim Ergänzen des Projekts in ATLAS kommt sie auf den Stand des Büros. Hier steht die Vorgabe des
        Büros.
      </p>
      {reihenfolgeWiderspricht(dateischema, s.reihenfolge) && (
        <p className="meldung warnung" role="status">
          „Dateinamen der Pläne“ ordnet die Teile anders (<code>{dateischema}</code>) – bitte prüfen, welche Reihenfolge gelten soll.
        </p>
      )}
      <OffenMelden.Provider value={melden.current}>
        <fieldset className="einst-namensschema" disabled={!!gesperrt || !geladen} title={gesperrt ?? undefined}>
          <NamensschemaEinstellungen wert={s} onChange={setzen} />
        </fieldset>
      </OffenMelden.Provider>
      <div className="einst-eintrag-fuss">
        <span className="muted small-text">{geaendert ? 'Geändert – gilt mit „Übernehmen“' : istVorgabe ? 'Vorgabe' : 'Eigener Wert'}</span>
        {!istVorgabe && (
          <button
            type="button"
            className="small"
            disabled={!!gesperrt}
            title={gesperrt ?? 'Kürzel, Stellen und Index der eingebauten Vorgabe'}
            onClick={() => setzen(structuredClone(VORGABE_NAMENSSCHEMA))}
          >
            Vorgabe wiederherstellen
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- Felder ---------- */

/** Schreibweisen aus der Eingabe: groß, ohne Doppelte und ohne das Kürzel selbst */
const schreibweisenAus = (text: string, kuerzel: string) => [
  ...new Set(
    text
      .split(',')
      .map((x) => x.trim().toUpperCase())
      .filter((x) => x && x !== kuerzel),
  ),
];

/**
 * Felder des Namensschemas: Planphasen und Antragsarten mit ihren Kürzeln, die Stellen der Teile im Dateinamen und ab
 * welcher Leistungsphase Pläne einen Index tragen.
 */
function NamensschemaEinstellungen({ wert, onChange }: { wert: Namensschema; onChange: (s: Namensschema) => void }) {
  const s = wert;
  const setzen = (patch: Partial<Namensschema>) => onChange(namensschemaAus({ ...s, ...patch }) ?? VORGABE_NAMENSSCHEMA);
  // Beispiel mit den Kürzeln des Schemas (GP, sonst die erste Phase; die erste Antragsart)
  const phase = s.phasen.find((k) => k.kuerzel === 'GP')?.kuerzel ?? s.phasen[0]?.kuerzel ?? 'GP';
  const antragsart = s.antragsarten[0]?.kuerzel ?? 'BAUA';
  const name = (art: string) => {
    const teile: Record<NamensTeil, string> = { code: 'HVO', art, datum: '261111', nummer: `${phase}-04` };
    return `${s.reihenfolge.map((t) => teile[t]).join(' ')} Grundriss OG.pdf`;
  };
  const beispiel = name(phase);
  const indexId = useId();
  const zerlegt = dateinameZerlegen(beispiel, s);

  const stelleSetzen = (i: number, teil: NamensTeil) => {
    const neu = [...s.reihenfolge];
    const alt = neu.indexOf(teil);
    [neu[i], neu[alt]] = [teil, neu[i]];
    setzen({ reihenfolge: neu });
  };

  return (
    <>
      <h6>Stellen der Teile im Dateinamen</h6>
      <p className="muted small-text">Wählt man für eine Stelle einen anderen Teil, tauschen die beiden ihre Plätze.</p>
      <div className="einst-stellen">
        {s.reihenfolge.map((t, i) => (
          <label key={i}>
            <span className="field-label">Stelle {i + 1}</span>
            <select value={t} onChange={(e) => stelleSetzen(i, e.target.value as NamensTeil)}>
              {NAMENS_TEILE.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p className="muted small-text">
        Beispiel: <code>{beispiel}</code> – Projektcode {zerlegt.code}, Phase {zerlegt.art}, Datum {zerlegt.datum}, Plannummer {zerlegt.nummer}, Bezeichnung „{zerlegt.rest}“. Im Antragsordner steht
        statt der Phase die Antragsart: <code>{name(antragsart).replace(/ Grundriss OG\.pdf$/, ' …')}</code> – die Plannummer bleibt.
      </p>
      {/* die Meldung des Felds steht unter ihm, nicht im Label (sonst wäre sie Teil seines Namens) */}
      <div className="einst-index">
        <label className="field-label" htmlFor={indexId}>
          Pläne mit Index (z. B. AP-03a) ab Leistungsphase
        </label>
        <LphFeld id={indexId} wert={s.indexAbLph} onChange={(n) => n !== undefined && setzen({ indexAbLph: n })} />
        <span className="field-hint">Die HOAI kennt die Leistungsphasen 1 bis 9; 0 heißt „von Anfang an“ (immer mit Index).</span>
      </div>

      <KuerzelListe
        titel="Planphasen"
        text="Kürzel der Planungsphase im Dateinamen und vor der Plannummer (GP-01)."
        liste={s.phasen}
        fremde={alleKuerzel(s.antragsarten)}
        mitLph
        onChange={(phasen) => setzen({ phasen })}
      />
      <KuerzelListe
        titel="Antrags- und Verfahrensarten"
        text="Kürzel der Antrags- bzw. Verfahrensart – Name der Antragsordner (BAUA, BAUA 2 …) und im Dateinamen statt der Phase. Gleichwertige Schreibweisen mit Komma (z. B. BVA)."
        liste={s.antragsarten}
        fremde={alleKuerzel(s.phasen)}
        onChange={(antragsarten) => setzen({ antragsarten })}
      />
    </>
  );
}

/**
 * Leistungsphase 0 bis 9 (ganze Zahl): übernommen beim Verlassen (oder Enter), Esc verwirft. Eine ungültige Eingabe
 * wird nicht gekappt oder verworfen, sondern bleibt zum Korrigieren stehen – mit Meldung am Feld (wie NumberField).
 * Leer heißt „keine“, wo das erlaubt ist (Phase ohne LPh).
 */
function LphFeld({
  id,
  wert,
  leerErlaubt = false,
  label,
  onChange,
  meldung,
}: {
  id?: string;
  wert: number | undefined;
  leerErlaubt?: boolean;
  label?: string;
  onChange: (n: number | undefined) => void;
  /** in einer Tabelle: die Meldung steht nicht am Feld, sondern in der Meldungszeile darunter (Kennung und Weitergabe) */
  meldung?: { id: string; setzen: (text: string) => void };
}) {
  const text = wert === undefined ? '' : String(wert);
  const eigeneId = useId();
  const meldungId = meldung?.id ?? eigeneId;
  const [eingabe, setEingabe] = useState(text);
  const [fehler, setFehlerZustand] = useState('');
  const setFehler = (f: string) => {
    setFehlerZustand(f);
    meldung?.setzen(f);
  };
  useEffect(() => {
    setEingabe(text);
    setFehlerZustand('');
  }, [text]);
  useOffen(fehler);
  const uebernehmen = () => {
    const t = eingabe.trim();
    if (t === '') {
      if (leerErlaubt) {
        setFehler('');
        if (wert !== undefined) onChange(undefined);
      } else setFehler('Bitte eine Leistungsphase von 0 bis 9 eintragen.');
      return;
    }
    if (!/^\d$/.test(t)) return setFehler(`„${t}“: Leistungsphase 0 bis 9 (ganze Zahl).`);
    setFehler('');
    if (Number(t) !== wert) onChange(Number(t));
  };
  return (
    <>
      <input
        id={id}
        className={`num${fehler ? ' feld-fehler' : ''}`}
        inputMode="numeric"
        value={eingabe}
        aria-label={label}
        aria-invalid={fehler ? true : undefined}
        aria-describedby={fehler ? meldungId : undefined}
        onChange={(e) => setEingabe(e.target.value)}
        onBlur={uebernehmen}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            // Enter übernimmt das Feld, nicht den Dialog
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            setEingabe(text);
            setFehler('');
          }
        }}
      />
      {fehler && !meldung && (
        <span className="feld-meldung" role="alert" id={meldungId}>
          {fehler}
        </span>
      )}
    </>
  );
}

function KuerzelListe({
  titel,
  text,
  liste,
  fremde,
  mitLph = false,
  onChange,
}: {
  titel: string;
  text: string;
  liste: Kuerzel[];
  /** Kürzel und Schreibweisen der anderen Liste – auch dort darf es keine Doppelten geben */
  fremde: string[];
  mitLph?: boolean;
  onChange: (l: Kuerzel[]) => void;
}) {
  // ein neues Kürzel kommt erst in den Entwurf, wenn es gültig eingetragen ist (vorher gilt es in keiner App)
  const [neu, setNeu] = useState(false);
  const zeile = (i: number, patch: Partial<Kuerzel>) => onChange(liste.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const belegtOhne = (i: number) => [...fremde, ...alleKuerzel(liste.filter((_, j) => j !== i))];
  const entfernen = (i: number) => onChange(liste.filter((_, j) => j !== i));
  return (
    <div className="einst-kuerzel">
      <h6>{titel}</h6>
      <p className="muted small-text">{text}</p>
      <table className="summary-table text felder einst-kuerzel-tabelle">
        <colgroup>
          <col className="einst-kuerzel-spalte" />
          <col />
          <col className={mitLph ? 'einst-kuerzel-lph' : 'einst-kuerzel-zusatz'} />
          <col className="einst-kuerzel-weg" />
        </colgroup>
        <thead>
          <tr>
            <th>Kürzel</th>
            <th>Bedeutung</th>
            <th>{mitLph ? 'LPh' : 'Schreibweisen'}</th>
            <th>
              <span className="unsichtbar">Entfernen</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {liste.map((k, i) => (
            // fester Schlüssel je Zeile: beim Umbenennen eines Kürzels bleibt die Zeile (und der Fokus beim Tab)
            <KuerzelZeile key={i} titel={titel} k={k} andere={belegtOhne(i)} mitLph={mitLph} onChange={(patch) => zeile(i, patch)} onEntfernen={() => entfernen(i)} />
          ))}
          {neu && (
            <KuerzelZeile
              titel={titel}
              k={{ kuerzel: '', name: '' }}
              andere={belegtOhne(-1)}
              mitLph={mitLph}
              neu
              onChange={(k) => {
                onChange([...liste, { kuerzel: k.kuerzel!, name: k.name ?? '', ...(k.lph !== undefined ? { lph: k.lph } : {}), ...(k.synonyme?.length ? { synonyme: k.synonyme } : {}) }]);
                setNeu(false);
              }}
              onEntfernen={() => setNeu(false)}
            />
          )}
        </tbody>
      </table>
      <button type="button" className="small" disabled={neu} title={neu ? 'Erst das neue Kürzel eintragen' : undefined} onClick={() => setNeu(true)}>
        <Symbol name="plus" /> Kürzel hinzufügen
      </button>
    </div>
  );
}

/**
 * Eine Zeile: Eingaben werden beim Verlassen übernommen. Ein ungültiges oder schon vergebenes Kürzel (bzw. eine solche
 * Schreibweise) wird nicht gespeichert – das Feld zeigt wieder den gespeicherten Stand, die Meldung nennt den Grund.
 * Ändert sich das Schema von außen (Vorgabe wiederhergestellt), folgen die Felder. Eine neue Zeile (`neu`) wird
 * gespeichert, wenn man sie mit einem gültigen Kürzel verlässt (oder Enter drückt); Esc oder × verwirft sie.
 */
function KuerzelZeile({
  titel,
  k,
  andere,
  mitLph,
  neu = false,
  onChange,
  onEntfernen,
}: {
  titel: string;
  k: Kuerzel;
  /** schon vergebene Kürzel und Schreibweisen (alle anderen Einträge beider Listen) */
  andere: string[];
  mitLph: boolean;
  neu?: boolean;
  onChange: (p: Partial<Kuerzel>) => void;
  onEntfernen: () => void;
}) {
  const meldungId = useId();
  const synonymText = (k.synonyme ?? []).join(', ');
  const [kuerzel, setKuerzel] = useState(k.kuerzel);
  const [name, setName] = useState(k.name);
  const [synonyme, setSynonyme] = useState(synonymText);
  // LPh der neuen Zeile: auch als Ref, weil die Zeile beim Verlassen im selben Ereignis gespeichert wird
  const [lph, setLphZustand] = useState<number | undefined>(k.lph);
  const lphRef = useRef<number | undefined>(k.lph);
  const setLph = (n: number | undefined) => {
    lphRef.current = n;
    setLphZustand(n);
  };
  const [fehler, setFehler] = useState('');
  useEffect(() => {
    // anderer Eintrag in dieser Zeile (umbenannt, entfernt, zurückgesetzt): Feld und Meldung folgen
    setKuerzel(k.kuerzel);
    setFehler('');
  }, [k.kuerzel]);
  useEffect(() => setName(k.name), [k.name]);
  useEffect(() => setSynonyme(synonymText), [synonymText]);

  const grundGegen = (wert: string) => (!KUERZEL_MUSTER.test(wert) ? 'nur Großbuchstaben und Ziffern, höchstens 8 Zeichen' : andere.includes(wert) ? 'gibt es schon' : '');
  /** ungültige Schreibweisen mit Grund (die eigene Abkürzung zählt als vergeben) */
  const falscheSchreibweisen = (liste: string[], eigenes: string) => liste.map((x) => ({ x, grund: x === eigenes ? 'ist das Kürzel selbst' : grundGegen(x) })).filter((f) => f.grund);
  const kuerzelUebernehmen = () => {
    const getippt = kuerzel.trim();
    const wert = getippt.toUpperCase();
    if (neu && !wert) return setKuerzel('');
    if (wert === k.kuerzel) return setKuerzel(wert);
    const grund = grundGegen(wert) || (schreibweisenAus(synonyme, '').includes(wert) ? 'steht schon bei den Schreibweisen' : '');
    if (grund) {
      // in der neuen Zeile bleibt die Eingabe zum Korrigieren stehen (wie bei LPh und Schreibweisen)
      if (!neu) setKuerzel(k.kuerzel);
      return setFehler(neu ? `„${getippt}“: ${grund} – noch nicht übernommen.` : `„${getippt}“: ${grund} – es bleibt ${k.kuerzel}.`);
    }
    setFehler('');
    if (neu) setKuerzel(wert);
    else onChange({ kuerzel: wert });
  };
  /** neue Zeile verlassen: mit gültigem Kürzel (und gültigen Schreibweisen) speichern */
  const neuSpeichern = (e: FocusEvent<HTMLTableRowElement>) => {
    if (!neu || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    const wert = kuerzel.trim().toUpperCase();
    if (!wert || grundGegen(wert)) return;
    const liste = schreibweisenAus(synonyme, wert);
    if (falscheSchreibweisen(liste, wert).length) return;
    onChange({ kuerzel: wert, name: name.trim(), lph: lphRef.current, synonyme: liste });
  };
  const schreibweisenUebernehmen = () => {
    const eigenes = neu ? kuerzel.trim().toUpperCase() : k.kuerzel;
    const liste = schreibweisenAus(synonyme, eigenes);
    const falsch = falscheSchreibweisen(liste, eigenes);
    if (falsch.length) {
      if (!neu) setSynonyme(synonymText);
      return setFehler(`${falsch.map((f) => `„${f.x}“: ${f.grund}`).join('; ')} – ${neu ? 'noch nicht übernommen' : `es bleibt ${synonymText ? `„${synonymText}“` : 'keine Schreibweise'}`}.`);
    }
    setFehler('');
    setSynonyme(liste.join(', '));
    if (!neu && liste.join(', ') !== synonymText) onChange({ synonyme: liste });
  };
  useOffen(neu && (kuerzel.trim() || name.trim() || synonyme.trim()) ? 'Das neue Kürzel ist noch nicht fertig eingetragen.' : '');
  const bezeichnung = neu ? 'neues Kürzel' : k.kuerzel;
  /** das getippte (neue) Kürzel ist ungültig oder schon vergeben */
  const kuerzelFalsch = !!fehler && !!kuerzel.trim() && !!grundGegen(kuerzel.trim().toUpperCase());
  /** die getippten (neuen) Schreibweisen sind ungültig – die Marke nur am Feld, das den Fehler hat */
  const schreibweisenFalsch = !!fehler && falscheSchreibweisen(schreibweisenAus(synonyme, kuerzel.trim().toUpperCase()), kuerzel.trim().toUpperCase()).length > 0;

  return (
    <>
      <tr
        className={neu ? 'einst-kuerzel-neu' : undefined}
        onBlur={neuSpeichern}
        onKeyDown={(e) => {
          if (!neu || e.key !== 'Escape') return;
          e.stopPropagation();
          onEntfernen();
        }}
      >
        <td>
          <input
            value={kuerzel}
            autoFocus={neu}
            placeholder={neu ? (mitLph ? 'z. B. VP' : 'z. B. ABBR') : undefined}
            aria-label={`${titel}: Kürzel ${bezeichnung}`}
            aria-describedby={fehler ? meldungId : undefined}
            aria-invalid={neu && kuerzelFalsch ? true : undefined}
            className={neu && kuerzelFalsch ? 'feld-fehler' : undefined}
            onChange={(e) => {
              setKuerzel(e.target.value);
              setFehler('');
            }}
            onBlur={kuerzelUebernehmen}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              e.currentTarget.blur();
            }}
          />
        </td>
        <td>
          <input
            value={name}
            aria-label={`${titel}: Bedeutung von ${bezeichnung}`}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => !neu && name.trim() !== k.name && onChange({ name: name.trim() })}
          />
        </td>
        <td>
          {mitLph ? (
            <LphFeld
              wert={neu ? lph : k.lph}
              leerErlaubt
              label={`${titel}: Leistungsphase von ${bezeichnung}`}
              meldung={{ id: meldungId, setzen: setFehler }}
              onChange={(n) => (neu ? setLph(n) : onChange({ lph: n }))}
            />
          ) : (
            <input
              value={synonyme}
              aria-label={`${titel}: Schreibweisen von ${bezeichnung}`}
              aria-describedby={fehler ? meldungId : undefined}
              // in der neuen Zeile bleibt eine ungültige Eingabe zum Korrigieren stehen – dann als fehlerhaft markiert
              aria-invalid={neu && schreibweisenFalsch ? true : undefined}
              className={neu && schreibweisenFalsch ? 'feld-fehler' : undefined}
              onChange={(e) => {
                setSynonyme(e.target.value);
                setFehler('');
              }}
              onBlur={schreibweisenUebernehmen}
            />
          )}
        </td>
        <td>
          {neu ? (
            <button type="button" className="icon small" title="Verwerfen (Esc)" aria-label="Neues Kürzel verwerfen" onClick={onEntfernen}>
              <Symbol name="schliessen" />
            </button>
          ) : (
            <EntfernenKnopf was={k.kuerzel} aktion={onEntfernen} hinweis="gilt mit „Übernehmen“; Projektdateien behalten ihre Kopie" />
          )}
        </td>
      </tr>
      {(fehler || neu) && (
        <tr>
          <td colSpan={4}>
            {fehler ? (
              <span className="feld-meldung" role="alert" id={meldungId}>
                {fehler}
              </span>
            ) : (
              <span className="muted small-text">Neues Kürzel – kommt dazu, sobald die Zeile mit einem gültigen Kürzel verlassen wird; Esc verwirft es.</span>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
