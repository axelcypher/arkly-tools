import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Ansicht, AnsichtAbschnitt, FeldDef, FeldOptionen } from './ansicht';
import {
  abschnittVerschieben,
  BREITEN,
  feldBreite,
  felderDerAnsicht,
  feldEntfernen,
  feldHinzufuegen,
  feldOptionenSetzen,
  feldVerschieben,
  leereAnsicht,
  neueId,
  abschnittEntfernen,
  verknuepfen,
  verknuepfteFelder,
  verknuepfungLoesen,
} from './ansicht';
import { Modal } from './Dialog';
import { EntfernenKnopf } from './EntfernenKnopf';
import { Symbol } from './Symbol';
import { einfuegeStelle, zeigerZiehen } from './ziehen';
import './ansicht.css';

/**
 * Kleiner Editor für eigene Ansichten (siehe ansicht.ts): links die Abschnitte mit ihren Feldern – Reihenfolge per
 * Ziehen am Griff (auch in einen anderen Abschnitt) oder mit ↑/↓ –, rechts der Katalog der verfügbaren Felder mit
 * Suche; ein Haken nimmt ein Feld in den gewählten Abschnitt auf. Jede Änderung wirkt sofort (`onChange`).
 */
export function AnsichtEditor({
  titel,
  text,
  katalog,
  ansicht,
  onChange,
  onSchliessen,
  vorgabe,
  verknuepfbar,
}: {
  titel: string;
  text?: ReactNode;
  katalog: FeldDef[];
  /** null = noch keine eigene Ansicht (der Editor beginnt mit `vorgabe` bzw. einem leeren Abschnitt) */
  ansicht: Ansicht | null;
  onChange: (a: Ansicht | null) => void;
  onSchliessen: () => void;
  /** Ausgangspunkt, wenn es noch keine eigene Ansicht gibt */
  vorgabe?: Ansicht;
  /**
   * Felder lassen sich verknüpfen (gemeinsam ausfüllen) – nur, wenn die App das unterstützt, und nur passende Paare;
   * fehlt = keine Verknüpfungen
   */
  verknuepfbar?: (a: FeldDef, b: FeldDef) => boolean;
}) {
  const a = ansicht ?? vorgabe ?? leereAnsicht();
  const [aktiv, setAktiv] = useState<string>(a.abschnitte[0]?.id ?? '');
  const [suche, setSuche] = useState('');
  const [zug, setZug] = useState<{ feld: string; nach: string; stelle: number } | null>(null);
  const aufbau = useRef<HTMLDivElement>(null);
  const nach = useMemo(() => new Map(katalog.map((f) => [f.id, f])), [katalog]);
  const drin = new Set(felderDerAnsicht(a));
  const aktiverAbschnitt = a.abschnitte.find((x) => x.id === aktiv) ?? a.abschnitte[0];
  const setzen = (neu: Ansicht) => onChange(neu);

  const q = suche.trim().toLowerCase();
  const gruppen = useMemo(() => {
    const m = new Map<string, FeldDef[]>();
    for (const f of katalog) {
      if (q && !`${f.gruppe ?? ''} ${f.titel}`.toLowerCase().includes(q)) continue;
      const g = f.gruppe ?? '';
      m.set(g, [...(m.get(g) ?? []), f]);
    }
    return [...m];
  }, [katalog, q]);

  const umschalten = (f: FeldDef) => {
    if (drin.has(f.id)) setzen(feldEntfernen(a, f.id));
    else if (aktiverAbschnitt) setzen(feldHinzufuegen(a, aktiverAbschnitt.id, f.id));
  };

  /** Feld am Griff ziehen: Ziel ist der Abschnitt unter dem Zeiger, die Stelle nach den Mitten seiner Felder */
  const feldZiehen = (feld: string) => (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    let ziel: { feld: string; nach: string; stelle: number } | null = null;
    zeigerZiehen(e, {
      schwelle: 0,
      bewegen: (ev) => {
        const unter = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-ansicht-abschnitt]');
        if (!unter || !aufbau.current?.contains(unter)) return;
        const zeilen = [...unter.querySelectorAll<HTMLElement>('[data-ansicht-feld]')];
        const ohne = zeilen.findIndex((z) => z.dataset.ansichtFeld === feld);
        ziel = { feld, nach: unter.dataset.ansichtAbschnitt!, stelle: einfuegeStelle(zeilen, ev.clientY, ohne) };
        setZug(ziel);
      },
      ende: (gezogen) => {
        setZug(null);
        if (gezogen && ziel) setzen(feldVerschieben(a, ziel.feld, ziel.nach, ziel.stelle));
      },
    });
  };

  /** ↑/↓ am Griff: innerhalb des Abschnitts, am Rand in den Abschnitt davor bzw. danach */
  const feldTaste = (feld: string, ai: number, i: number) => (e: ReactKeyboardEvent<HTMLElement>) => {
    const abschnitt = a.abschnitte[ai];
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (i > 0) setzen(feldVerschieben(a, feld, abschnitt.id, i - 1));
      else if (ai > 0) setzen(feldVerschieben(a, feld, a.abschnitte[ai - 1].id, a.abschnitte[ai - 1].felder.length));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (i < abschnitt.felder.length - 1) setzen(feldVerschieben(a, feld, abschnitt.id, i + 1));
      else if (ai < a.abschnitte.length - 1) setzen(feldVerschieben(a, feld, a.abschnitte[ai + 1].id, 0));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      setzen(feldEntfernen(a, feld));
    }
  };

  const abschnittNeu = () => {
    const id = neueId();
    setzen({ ...a, abschnitte: [...a.abschnitte, { id, titel: 'Neuer Abschnitt', felder: [] }] });
    setAktiv(id);
  };

  return (
    <Modal titel={titel} className="av-editor" onClose={onSchliessen} klickDaneben={false}>
      <header className="av-ed-titel">
        <h3>{titel}</h3>
        <p className="muted small-text">
          {text ?? 'Rechts anhaken, links am Griff ordnen (oder Griff wählen und ↑/↓, Entf entfernt).'} Beschriftung direkt ändern, Breite wählen; ein Haken bei „neue Zeile“ lässt das Feld eine neue
          Zeile beginnen
          {verknuepfbar && (
            <>
              , <Symbol name="kette" titel="Kette" /> füllt Felder gemeinsam aus
            </>
          )}
          .
        </p>
      </header>
      <div className="av-ed-koerper">
        <div className="av-ed-aufbau" ref={aufbau} aria-label="Aufbau der Ansicht">
          {a.abschnitte.map((x, ai) => {
            const gewaehlt = x.id === aktiverAbschnitt?.id;
            const zielHier = zug?.nach === x.id;
            const uebrige = x.felder.filter((f) => f !== zug?.feld);
            return (
              <section
                key={x.id}
                className={`av-ed-abschnitt${gewaehlt ? ' aktiv' : ''}${zielHier ? ' ziel' : ''}`}
                data-ansicht-abschnitt={x.id}
                onPointerDown={() => setAktiv(x.id)}
                onFocus={() => setAktiv(x.id)}
              >
                <div className="av-ed-kopf">
                  <input
                    className="av-ed-abschnitt-titel"
                    value={x.titel}
                    placeholder="Abschnitt ohne Titel"
                    aria-label={`Titel von Abschnitt ${ai + 1}`}
                    onChange={(e) => setzen({ ...a, abschnitte: a.abschnitte.map((y) => (y.id === x.id ? { ...y, titel: e.target.value } : y)) })}
                  />
                  <button
                    type="button"
                    className="icon"
                    disabled={ai === 0}
                    title="Abschnitt nach oben"
                    aria-label={`Abschnitt ${x.titel || ai + 1} nach oben`}
                    onClick={() => setzen(abschnittVerschieben(a, x.id, ai - 1))}
                  >
                    <Symbol name="nachOben" />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    disabled={ai === a.abschnitte.length - 1}
                    title="Abschnitt nach unten"
                    aria-label={`Abschnitt ${x.titel || ai + 1} nach unten`}
                    onClick={() => setzen(abschnittVerschieben(a, x.id, ai + 1))}
                  >
                    <Symbol name="nachUnten" />
                  </button>
                  <EntfernenKnopf
                    was={`Abschnitt ${x.titel || ai + 1}`}
                    gesperrt={a.abschnitte.length === 1 ? 'Erst einen weiteren Abschnitt hinzufügen' : undefined}
                    aktion={() => setzen(abschnittEntfernen(a, x.id))}
                  />
                </div>
                <ul className="av-ed-felder">
                  {x.felder.map((f, i) => {
                    const def = nach.get(f);
                    const rang = uebrige.indexOf(f);
                    const markierung = zug && zielHier && zug.feld !== f && rang === zug.stelle ? ' davor' : '';
                    return (
                      <li key={f} className={`av-ed-feld${zug?.feld === f ? ' quelle' : ''}${markierung}${def ? '' : ' fehlt'}`} data-ansicht-feld={f}>
                        <button
                          type="button"
                          className="av-griff"
                          title="Ziehen, um zu verschieben – oder wählen und ↑/↓, Entf entfernt"
                          aria-label={`${def?.titel ?? f} verschieben`}
                          onPointerDown={feldZiehen(f)}
                          onKeyDown={feldTaste(f, ai, i)}
                        >
                          <Symbol name="griff" />
                        </button>
                        <span className="av-ed-feld-text">
                          <input
                            className="av-ed-label"
                            value={x.optionen?.[f]?.label ?? ''}
                            placeholder={def?.titel ?? x.optionen?.[f]?.label ?? f}
                            disabled={!def}
                            aria-label={`Beschriftung von ${def?.titel ?? f}`}
                            title={def ? 'Eigene Beschriftung – leer: die Beschriftung aus dem Katalog' : 'Dieses Feld gibt es hier nicht – es lässt sich nur entfernen'}
                            onChange={(e) => setzen(feldOptionenSetzen(a, f, { label: e.target.value }))}
                          />
                          <span className="muted small-text">
                            {!def ? 'gibt es hier nicht – entfernen' : x.optionen?.[f]?.label ? [def.titel, def.gruppe].filter(Boolean).join(' · ') : (def.gruppe ?? '')}
                          </span>
                        </span>
                        {def && <FeldLayout optionen={x.optionen?.[f]} def={def} titel={def.titel} onChange={(patch) => setzen(feldOptionenSetzen(a, f, patch))} />}
                        {verknuepfbar && def && <Verknuepfung a={a} feld={def} nach={nach} passt={verknuepfbar} onChange={setzen} />}
                        <button
                          type="button"
                          className="icon av-ed-weg"
                          title="Aus der Ansicht nehmen"
                          aria-label={`${def?.titel ?? f} aus der Ansicht nehmen`}
                          onClick={() => setzen(feldEntfernen(a, f))}
                        >
                          <Symbol name="schliessen" />
                        </button>
                      </li>
                    );
                  })}
                  {zug && zielHier && zug.stelle >= uebrige.length && <li className="av-ed-einfuegen" aria-hidden />}
                  {!x.felder.length && !zielHier && <li className="av-ed-leer muted small-text">Felder rechts anhaken oder hierher ziehen</li>}
                </ul>
              </section>
            );
          })}
          <button type="button" className="small av-ed-neu" title="Abschnitt hinzufügen" onClick={abschnittNeu}>
            <Symbol name="plus" /> Abschnitt
          </button>
          {/* die Vorschau des gewählten Abschnitts an fester Stelle unter dem Aufbau – beim Wechsel des Abschnitts
              verschiebt sich darüber nichts (ein Klick trifft, was er treffen soll) */}
          {aktiverAbschnitt && aktiverAbschnitt.felder.length > 0 && <LayoutVorschau abschnitt={aktiverAbschnitt} nach={nach} />}
        </div>
        <div className="av-ed-katalog" aria-label="Verfügbare Felder">
          <input type="search" placeholder="Felder suchen …" aria-label="Felder suchen" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <p className="muted small-text">
            {drin.size} von {katalog.length} Feldern in der Ansicht{aktiverAbschnitt ? ` · neue kommen nach „${aktiverAbschnitt.titel || 'ohne Titel'}“` : ''}
          </p>
          <div className="av-ed-liste">
            {gruppen.map(([g, felder]) => (
              <div key={g} className="av-ed-gruppe">
                {g && <div className="av-ed-gruppe-titel">{g}</div>}
                {felder.map((f) => (
                  <label key={f.id} className={`toggle av-ed-kat-feld${drin.has(f.id) ? ' drin' : ''}`} title={f.hinweis}>
                    <input type="checkbox" checked={drin.has(f.id)} onChange={() => umschalten(f)} />
                    <span>{f.titel}</span>
                  </label>
                ))}
              </div>
            ))}
            {!gruppen.length && <p className="muted small-text">Kein Feld passt zu „{suche.trim()}“.</p>}
          </div>
        </div>
      </div>
      <footer className="av-ed-fuss">
        <button type="button" className="small" disabled={!ansicht} title="Eigene Ansicht verwerfen – es gilt wieder die Vorgabe" onClick={() => onChange(null)}>
          Zurücksetzen
        </button>
        <span className="av-ed-abstand" />
        <button type="button" className="primary" onClick={onSchliessen}>
          Fertig
        </button>
      </footer>
    </Modal>
  );
}

/** Breite und Zeilenumbruch eines Felds */
function FeldLayout({ optionen, def, titel, onChange }: { optionen?: FeldOptionen; def?: FeldDef; titel: string; onChange: (patch: Partial<FeldOptionen>) => void }) {
  return (
    <span className="av-ed-layout">
      <select value={feldBreite(optionen, def)} aria-label={`Breite von ${titel}`} title="Breite in der Zeile" onChange={(e) => onChange({ breite: Number(e.target.value) })}>
        {BREITEN.map((b) => (
          <option key={b.wert} value={b.wert}>
            {b.text}
          </option>
        ))}
      </select>
      <label className="toggle av-ed-umbruch" title="Dieses Feld beginnt eine neue Zeile">
        <input type="checkbox" checked={!!optionen?.neueZeile} aria-label={`${titel} beginnt eine neue Zeile`} onChange={(e) => onChange({ neueZeile: e.target.checked })} />
        <span aria-hidden>neue Zeile</span>
      </label>
    </span>
  );
}

/**
 * Verknüpfung eines Felds: es wird mit anderen gemeinsam ausgefüllt. Der Knopf öffnet ein eigenes Auswahlfenster mit
 * **allen** passenden Feldern des Katalogs – auch solchen, die nicht in der Ansicht stehen –, nach Gruppen gegliedert und
 * mit Suche; gewählt wird bewusst per Kästchen. Ohne passendes Feld bleibt nur ein Platzhalter (die Zeilen fluchten weiter).
 */
function Verknuepfung({ a, feld: def, nach, passt, onChange }: { a: Ansicht; feld: FeldDef; nach: Map<string, FeldDef>; passt: (a: FeldDef, b: FeldDef) => boolean; onChange: (a: Ansicht) => void }) {
  const feld = def.id;
  const [offen, setOffen] = useState(false);
  const knopf = useRef<HTMLButtonElement>(null);
  const mit = verknuepfteFelder(a, feld);
  // am Knopf nur: gibt es überhaupt ein passendes Feld (bricht beim ersten ab) – die Liste baut erst das Auswahlfenster
  const moeglich = useMemo(() => mit.length > 0 || [...nach.values()].some((f) => f.id !== feld && passt(def, f)), [nach, feld, def, passt, mit.length]);
  if (!moeglich) return <span className="av-ed-link-platz" aria-hidden />;
  const name = (f: string) => {
    const d = nach.get(f);
    return d ? `${d.titel}${d.gruppe ? ` (${d.gruppe})` : ''}` : f;
  };
  const zustand = mit.length ? ` – verknüpft mit ${mit.length === 1 ? '1 Feld' : `${mit.length} Feldern`}` : '';
  return (
    <>
      <button
        ref={knopf}
        type="button"
        className={`small av-ed-link${mit.length ? ' active' : ''}`}
        aria-label={`${def.titel} verknüpfen${zustand}`}
        aria-haspopup="dialog"
        title={mit.length ? `Verknüpft mit: ${mit.map(name).join(', ')} – wird gemeinsam ausgefüllt` : 'Mit anderen Feldern verknüpfen – sie werden gemeinsam ausgefüllt'}
        onClick={() => setOffen(true)}
      >
        <Symbol name="kette" />
        {mit.length > 0 && ` ${mit.length}`}
      </button>
      {/* außerhalb des Editors eingehängt: sein Container (container-type) wäre sonst der Bezugsrahmen des Hintergrunds */}
      {offen &&
        createPortal(
          <VerknuepfenAuswahl
            a={a}
            def={def}
            nach={nach}
            passt={passt}
            drin={new Set(felderDerAnsicht(a))}
            onChange={onChange}
            onSchliessen={() => {
              setOffen(false);
              // der Editor bleibt offen – der Fokus kehrt zum Knopf zurück (nicht auf die Seite)
              knopf.current?.focus();
            }}
          />,
          document.body,
        )}
    </>
  );
}

/** Auswahlfenster „Gemeinsam ausfüllen“: alle passenden Felder nach Gruppen, mit Suche; Esc schließt nur dieses Fenster */
function VerknuepfenAuswahl({
  a,
  def,
  nach,
  passt,
  drin,
  onChange,
  onSchliessen,
}: {
  a: Ansicht;
  def: FeldDef;
  nach: Map<string, FeldDef>;
  passt: (a: FeldDef, b: FeldDef) => boolean;
  drin: Set<string>;
  onChange: (a: Ansicht) => void;
  onSchliessen: () => void;
}) {
  const [suche, setSuche] = useState('');
  const titelId = useId();
  const mit = verknuepfteFelder(a, def.id);
  // alle passenden Felder des Katalogs (einmal je Öffnen), dazu die schon verknüpften – auch wenn sie nicht mehr passen
  // (neu hinzukommende verknüpfte – etwa beim Verschmelzen zweier Gruppen – stehen sofort mit darin)
  const kandidaten = useMemo(() => [...nach.values()].filter((f) => f.id !== def.id && (mit.includes(f.id) || passt(def, f))), [nach, def, passt, mit.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  // verknüpft, aber im Katalog nicht (mehr) da: zum Lösen angeboten, sonst blieben sie für immer gespeichert
  const unbekannt = mit.filter((f) => !nach.has(f));
  const q = suche.trim().toLowerCase();
  const gruppen = useMemo(() => {
    const m = new Map<string, FeldDef[]>();
    for (const f of kandidaten) {
      if (q && !`${f.gruppe ?? ''} ${f.titel}`.toLowerCase().includes(q)) continue;
      const g = f.gruppe ?? '';
      m.set(g, [...(m.get(g) ?? []), f]);
    }
    return [...m];
  }, [kandidaten, q]);
  return (
    <Modal titel={`Gemeinsam ausfüllen: ${def.titel}${def.gruppe ? ` (${def.gruppe})` : ''}`} className="av-verknuepfen" onClose={onSchliessen}>
      <header className="av-ed-titel">
        <h3 id={titelId}>
          Gemeinsam ausfüllen: {def.titel}
          {def.gruppe ? <span className="muted"> ({def.gruppe})</span> : null}
        </h3>
        <p className="muted small-text">Angehakte Felder bekommen bei jeder Eingabe denselben Wert – auch Felder, die nicht in der Ansicht stehen. Angeboten werden nur passende Felder.</p>
      </header>
      <input type="search" autoFocus placeholder="Felder suchen …" aria-label="Felder suchen" value={suche} onChange={(e) => setSuche(e.target.value)} />
      <p className="muted small-text" aria-live="polite">
        {mit.length ? `verknüpft mit ${mit.length === 1 ? '1 Feld' : `${mit.length} Feldern`}` : 'noch nicht verknüpft'}
      </p>
      <div className="av-ed-liste av-verknuepfen-liste" role="group" aria-labelledby={titelId}>
        {gruppen.map(([g, felder]) => (
          <div key={g} className="av-ed-gruppe">
            {g && <div className="av-ed-gruppe-titel">{g}</div>}
            {felder.map((f) => (
              <label key={f.id} className="toggle av-ed-kat-feld" title={f.hinweis}>
                <input type="checkbox" checked={mit.includes(f.id)} onChange={(e) => onChange(e.target.checked ? verknuepfen(a, def.id, f.id) : verknuepfungLoesen(a, f.id))} />
                <span>{f.titel}</span>
                {drin.has(f.id) && <span className="muted small-text av-verknuepfen-marke">in der Ansicht</span>}
              </label>
            ))}
          </div>
        ))}
        {unbekannt.length > 0 && (
          <div className="av-ed-gruppe">
            <div className="av-ed-gruppe-titel">Nicht mehr in der Projektkarte</div>
            {unbekannt.map((f) => (
              <label key={f} className="toggle av-ed-kat-feld fehlt" title="Dieses Feld gibt es in der Projektkarte nicht mehr – Haken entfernen löst die Verknüpfung">
                <input type="checkbox" checked onChange={() => onChange(verknuepfungLoesen(a, f))} />
                <span>{f}</span>
              </label>
            ))}
          </div>
        )}
        {!gruppen.length && !unbekannt.length && <p className="muted small-text">Kein Feld passt zu „{suche.trim()}“.</p>}
      </div>
      <footer className="av-ed-fuss">
        <span className="av-ed-abstand" />
        <button type="button" className="primary" onClick={onSchliessen}>
          Fertig
        </button>
      </footer>
    </Modal>
  );
}

/** Vorschau der Zeilen eines Abschnitts: Kästchen in der Breite der Felder */
function LayoutVorschau({ abschnitt, nach }: { abschnitt: AnsichtAbschnitt; nach: Map<string, FeldDef> }) {
  return (
    <div className="av-ed-vorschau" aria-hidden title="So stehen die Felder in Zeilen">
      <span className="av-ed-vorschau-titel">Vorschau der Zeilen{abschnitt.titel ? ` von „${abschnitt.titel}“` : ''} – in schmalen Fenstern werden die Felder breiter</span>
      {abschnitt.felder.map((f) => {
        const o = abschnitt.optionen?.[f];
        return (
          <span key={f} className="av-ed-vorschau-feld" data-breite={feldBreite(o, nach.get(f))} data-neue-zeile={o?.neueZeile ? '' : undefined}>
            {o?.label || nach.get(f)?.titel || f}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Eine eigene Ansicht anzeigen: je Abschnitt ein Kasten mit den Feldern im Raster; `feld` zeigt ein Feld so an, wie
 * es die App sonst auch tut (Eingabe, Auswahl, Kästchen …). Felder, die es im Katalog nicht (mehr) gibt, erscheinen
 * als Hinweis.
 */
export function AnsichtAnzeige({
  ansicht,
  katalog,
  feld,
  leer,
}: {
  ansicht: Ansicht;
  katalog: FeldDef[];
  /** Feld anzeigen – mit der eigenen Beschriftung (`label`) und den verknüpften Feldern */
  feld: (f: FeldDef, o: { label: string; verknuepft: string[] }) => ReactNode;
  leer?: ReactNode;
}) {
  const nach = useMemo(() => new Map(katalog.map((f) => [f.id, f])), [katalog]);
  return (
    <div className="av">
      {ansicht.abschnitte.map((x) => (
        <section key={x.id} className="av-abschnitt" aria-label={x.titel || undefined}>
          {x.titel && <h3 className="av-abschnitt-titel">{x.titel}</h3>}
          {x.felder.length ? (
            <div className="av-raster">
              {x.felder.map((id) => {
                const f = nach.get(id);
                const o = x.optionen?.[id];
                return f ? (
                  <div key={id} className="av-feld" data-breite={feldBreite(o, f)} data-neue-zeile={o?.neueZeile ? '' : undefined}>
                    {feld(f, { label: o?.label || f.titel, verknuepft: verknuepfteFelder(ansicht, id) })}
                  </div>
                ) : (
                  <div key={id} className="av-feld av-fehlt muted small-text" title={id}>
                    Feld „{id}“ gibt es hier nicht
                  </div>
                );
              })}
            </div>
          ) : (
            (leer ?? <p className="muted small-text">Noch keine Felder in diesem Abschnitt.</p>)
          )}
        </section>
      ))}
    </div>
  );
}
