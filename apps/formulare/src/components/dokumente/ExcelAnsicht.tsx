import { anzahl } from '@core/format';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Aenderungen, Stil, Zelle } from '@core/dokumente/xlsx';
import { alsZahl, formatieren, spaltenName, xlsxAendern, xlsxLesen, zellName } from '@core/dokumente/xlsx';
import type { OffeneDatei } from '../../store';
import { dateiSchluessel, useFormulare } from '../../store';
import { DateiKopf, schonGespeichert, useSpeichernTaste } from './DateiAnsicht';
import { Ungespeichert } from '../Ungespeichert';

/** höchstens so viele Zeilen/Spalten anzeigen (große Tabellen bleiben bedienbar) */
const MAX_ZEILEN = 1500;
const MAX_SPALTEN = 120;
const TASTEN = 'Pfeiltasten und Tab wechseln die Zelle, Esc verlässt das Blatt.';
/** Excel-Breite (Zeichen) → Pixel */
const px = (zeichen: number) => Math.round(zeichen * 7 + 5);

function zellStil(s: Stil | undefined): CSSProperties {
  if (!s) return {};
  const linie = '1px solid #333';
  return {
    fontWeight: s.fett ? 700 : undefined,
    fontStyle: s.kursiv ? 'italic' : undefined,
    textDecoration: s.unterstrichen ? 'underline' : undefined,
    fontSize: s.groesse ? `${Math.round(s.groesse * 1.25)}px` : undefined,
    color: s.farbe ?? undefined,
    background: s.fuellung ?? undefined,
    textAlign: s.ausrichtung ?? undefined,
    whiteSpace: s.umbruch ? 'pre-wrap' : 'pre',
    borderLeft: s.rahmen.l ? linie : undefined,
    borderRight: s.rahmen.r ? linie : undefined,
    borderTop: s.rahmen.o ? linie : undefined,
    borderBottom: s.rahmen.u ? linie : undefined,
  };
}

/**
 * Excel-Mappe: Blätter als Tabelle mit Spalten- und Zeilenköpfen, Formaten und verbundenen Zellen. Bearbeiten:
 * Zelle wählen, tippen oder doppelklicken, Enter/Tab übernimmt. Formeln in Excel-Schreibweise mit „=“.
 * Gespeichert werden nur die geänderten Zellen; Excel rechnet beim nächsten Öffnen neu.
 */
export function ExcelAnsicht({ datei }: { datei: OffeneDatei }) {
  const { dateiSpeichern, setDateiEntwurf } = useFormulare.getState();
  const entwurf = useFormulare((s) => s.dateiEntwuerfe[dateiSchluessel(datei)]) as Aenderungen | undefined;
  const [fehler, setFehler] = useState('');
  const mappe = useMemo(() => {
    try {
      return xlsxLesen(datei.bytes);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [datei.bytes]);
  const [blattNr, setBlattNr] = useState(0);
  const [auswahl, setAuswahl] = useState('A1');
  const [bearbeiten, setBearbeiten] = useState<string | null>(null);
  /** getippt wird im Feld über dem Blatt, nicht in der Zelle */
  const [inLeiste, setInLeiste] = useState(false);
  const [eingabe, setEingabe] = useState('');
  const aenderungen: Aenderungen = useMemo(() => entwurf ?? new Map(), [entwurf]);
  const tabelle = useRef<HTMLDivElement>(null);
  const reiter = useRef<HTMLElement>(null);
  /** Fokus ist mit Absicht aus dem Blatt gegangen (Tab, Klick auf einen Knopf): nicht zurückholen */
  const fokusLassen = useRef(false);
  const bearbeitbar = !datei.inOffice;
  /** wird gerade gespeichert – die Ansicht nimmt solange keine Eingaben an (danach baut sie sich aus der neuen Fassung auf) */
  const speichert = useFormulare((s) => s.dateiSpeichert.includes(dateiSchluessel(datei)));

  const blatt = mappe?.blaetter[blattNr];
  const geaendertAnzahl = [...aenderungen.values()].reduce((n, m) => n + m.size, 0);

  const eingabeVon = useCallback(
    (r: string) => {
      const neu = aenderungen.get(blattNr)?.get(r);
      return neu ?? blatt?.zellen.get(r)?.eingabe ?? '';
    },
    [aenderungen, blattNr, blatt],
  );

  /** Zelle eintragen; liefert alle Änderungen danach. Unverändertes setzt keinen neuen Entwurf (auch das `blur` nach dem Übernehmen) */
  const setzen = useCallback(
    (r: string, wert: string): Aenderungen => {
      const bisher = (useFormulare.getState().dateiEntwuerfe[dateiSchluessel(datei)] as Aenderungen | undefined) ?? new Map<number, Map<string, string>>();
      const original = blatt?.zellen.get(r)?.eingabe ?? '';
      if ((bisher.get(blattNr)?.get(r) ?? original) === wert) return bisher;
      const neu: Aenderungen = new Map([...bisher].map(([k, v]) => [k, new Map(v)]));
      const m = neu.get(blattNr) ?? new Map<string, string>();
      if (wert === original) m.delete(r);
      else m.set(r, wert);
      if (m.size) neu.set(blattNr, m);
      else neu.delete(blattNr);
      setDateiEntwurf(neu.size ? neu : null, datei);
      return neu;
    },
    [datei, blatt, blattNr, setDateiEntwurf],
  );

  const speichern = useCallback(async () => {
    // die Zelle, in der gerade getippt wird (Strg+S ohne Enter), gehört dazu
    const alle = bearbeiten ? setzen(bearbeiten, eingabe) : aenderungen;
    if (bearbeiten) setBearbeiten(null);
    if (![...alle.values()].some((m) => m.size)) return schonGespeichert();
    try {
      await dateiSpeichern(xlsxAendern(datei.bytes, alle), datei);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  }, [aenderungen, bearbeiten, datei, dateiSpeichern, eingabe, setzen]);
  useSpeichernTaste(() => void speichern(), bearbeitbar);

  // Ansicht fällt weg, während in einer Zelle getippt wird (ein zuvor angeklicktes Dokument ist fertig gelesen): die Eingabe gehört in den Entwurf
  const getippt = useRef<() => void>(() => undefined);
  getippt.current = () => bearbeiten && setzen(bearbeiten, eingabe);
  useEffect(() => () => getippt.current(), []);

  useEffect(() => {
    if (bearbeiten || speichert) return;
    if (fokusLassen.current) fokusLassen.current = false;
    else tabelle.current?.querySelector<HTMLElement>(`[data-zelle="${auswahl}"]`)?.focus({ preventScroll: false });
  }, [auswahl, bearbeiten, blattNr, speichert]);

  if (!mappe || !blatt) {
    return (
      <div className="dok">
        <DateiKopf datei={datei} geaendert={false} bearbeitbar={false} />
        <p className="warning dok-fehler">Die Mappe lässt sich nicht lesen{fehler ? `: ${fehler}` : ''}.</p>
      </div>
    );
  }

  const zeilen = Math.min(MAX_ZEILEN, Math.max(blatt.zeilen + 10, 40));
  const spalten = Math.min(MAX_SPALTEN, Math.max(blatt.spalten + 3, 12));
  // verbundene Zellen: Anker mit Spannweite, überdeckte Zellen entfallen
  const verdeckt = new Set<string>();
  const anker = new Map<string, { zeilen: number; spalten: number }>();
  for (const m of blatt.zusammen) {
    anker.set(zellName(m.z1, m.s1), { zeilen: m.z2 - m.z1 + 1, spalten: m.s2 - m.s1 + 1 });
    for (let z = m.z1; z <= m.z2; z++) for (let s = m.s1; s <= m.s2; s++) if (z !== m.z1 || s !== m.s1) verdeckt.add(zellName(z, s));
  }

  const anzeigeVon = (z: Zelle | undefined, r: string) => {
    const neu = aenderungen.get(blattNr)?.get(r);
    if (neu === undefined) return z?.anzeige ?? '';
    if (neu.startsWith('=')) return neu;
    const n = alsZahl(neu);
    return n !== null ? formatieren(n, mappe.stile[z?.stil ?? 0]?.zahlformat ?? 'General') : neu;
  };

  const starten = (r: string, anfang?: string, leiste = false) => {
    if (!bearbeitbar) return;
    setInLeiste(leiste);
    setAuswahl(r);
    setBearbeiten(r);
    setEingabe(anfang ?? eingabeVon(r));
  };
  const uebernehmen = (weiter?: { dz: number; ds: number }) => {
    if (bearbeiten) setzen(bearbeiten, eingabe);
    setBearbeiten(null);
    if (weiter) bewegen(weiter.dz, weiter.ds);
  };
  /** Verlassen des Eingabefelds: übernehmen; ging der Fokus an ein anderes Element, bleibt er dort */
  const verlassen = (ziel: EventTarget | null) => {
    if (!bearbeiten) return;
    fokusLassen.current = !!ziel;
    uebernehmen();
  };
  const bewegen = (dz: number, ds: number) => {
    const m = /^([A-Z]+)(\d+)$/.exec(auswahl)!;
    const s = [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
    setAuswahl(zellName(Math.max(1, Math.min(zeilen, Number(m[2]) + dz)), Math.max(1, Math.min(spalten, s + ds))));
  };

  const tasten = (e: KeyboardEvent<HTMLDivElement>) => {
    if (bearbeiten) return;
    const pfeile: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [1, 0], Tab: [0, e.shiftKey ? -1 : 1] };
    if (pfeile[e.key]) {
      e.preventDefault();
      bewegen(...pfeile[e.key]);
    } else if (e.key === 'Escape') {
      // Tab bleibt im Blatt (wie in Excel) – Esc führt hinaus, auf den Reiter des Blatts
      e.preventDefault();
      reiter.current?.querySelector<HTMLElement>('[aria-current]')?.focus();
    } else if (e.key === 'F2') {
      e.preventDefault();
      starten(auswahl);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && bearbeitbar) {
      e.preventDefault();
      setzen(auswahl, '');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      starten(auswahl, e.key);
    }
  };

  return (
    <div className="dok">
      <DateiKopf
        datei={datei}
        // auch eine Zelle, in der gerade getippt wird, lässt sich speichern
        geaendert={geaendertAnzahl > 0 || (!!bearbeiten && eingabe !== eingabeVon(bearbeiten))}
        bearbeitbar={bearbeitbar}
        beschaeftigt={speichert}
        hinweis={
          speichert
            ? 'Wird gespeichert …'
            : fehler && !datei.inOffice
              ? fehler
              : `${datei.inOffice ? 'Nur ansehen: Die Mappe ist gerade in Excel geöffnet. ' : geaendertAnzahl ? `${anzahl(geaendertAnzahl, 'Zelle', 'Zellen')} geändert – Formeln rechnet Excel beim nächsten Öffnen neu. ` : ''}${TASTEN}`
        }
        onVerwerfen={() => setDateiEntwurf(null, datei)}
      />
      <div className="xl-leiste" inert={speichert}>
        <span className="xl-adresse">{auswahl}</span>
        <input
          className="xl-eingabe"
          aria-label="Inhalt der Zelle"
          readOnly={!bearbeitbar}
          value={bearbeiten ? eingabe : eingabeVon(auswahl)}
          onFocus={() => !bearbeiten && starten(auswahl, undefined, true)}
          onChange={(e) => setEingabe(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') uebernehmen({ dz: 1, ds: 0 });
            else if (e.key === 'Escape') setBearbeiten(null);
          }}
          onBlur={(e) => verlassen(e.relatedTarget)}
        />
      </div>
      <div className="dok-flaeche xl-flaeche papier-hell" ref={tabelle} onKeyDown={tasten} inert={speichert} aria-busy={speichert}>
        <table className="xl-tabelle">
          <colgroup>
            <col style={{ width: 44 }} />
            {Array.from({ length: spalten }, (_, i) => (
              <col key={i} style={{ width: px(blatt.breiten.get(i + 1) ?? 9.14) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="xl-ecke" />
              {Array.from({ length: spalten }, (_, i) => (
                <th key={i} className={auswahl.replace(/\d+/, '') === spaltenName(i + 1) ? 'aktiv' : ''}>
                  {spaltenName(i + 1)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: zeilen }, (_, zi) => {
              const z = zi + 1;
              const hoehe = blatt.hoehen.get(z);
              return (
                <tr key={z} style={hoehe ? { height: Math.round(hoehe * 1.33) } : undefined}>
                  <th className={Number(auswahl.replace(/^[A-Z]+/, '')) === z ? 'aktiv' : ''}>{z}</th>
                  {Array.from({ length: spalten }, (_, si) => {
                    const r = zellName(z, si + 1);
                    if (verdeckt.has(r)) return null;
                    const zelle = blatt.zellen.get(r);
                    const span = anker.get(r);
                    const geaendert = aenderungen.get(blattNr)?.has(r);
                    const stil = mappe.stile[zelle?.stil ?? 0];
                    const zahl = zelle?.zahl && !stil?.ausrichtung;
                    return (
                      <td
                        key={r}
                        data-zelle={r}
                        tabIndex={auswahl === r ? 0 : -1}
                        rowSpan={span?.zeilen}
                        colSpan={span?.spalten}
                        className={`${auswahl === r ? 'gewaehlt' : ''}${geaendert ? ' geaendert' : ''}${zelle?.formel ? ' formel' : ''}`}
                        style={{ ...zellStil(stil), ...(zahl ? { textAlign: 'right' } : {}) }}
                        title={zelle?.formel ? `=${zelle.formel}` : undefined}
                        onClick={() => {
                          if (bearbeiten && bearbeiten !== r) uebernehmen();
                          setAuswahl(r);
                        }}
                        onDoubleClick={() => starten(r)}
                      >
                        {bearbeiten === r && !inLeiste ? (
                          <input
                            className="xl-zellen-eingabe"
                            autoFocus
                            aria-label={`Zelle ${r}`}
                            value={eingabe}
                            onChange={(e) => setEingabe(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                uebernehmen({ dz: 1, ds: 0 });
                              } else if (e.key === 'Tab') {
                                e.preventDefault();
                                uebernehmen({ dz: 0, ds: e.shiftKey ? -1 : 1 });
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setBearbeiten(null);
                              }
                            }}
                            onBlur={(e) => verlassen(e.relatedTarget)}
                          />
                        ) : (
                          // im Feld über dem Blatt getippt: die Zelle zeigt es mit
                          bearbeiten === r ? eingabe : anzeigeVon(zelle, r)
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {(blatt.zeilen > MAX_ZEILEN || blatt.spalten > MAX_SPALTEN) && <p className="muted small-text">Das Blatt ist größer als die Vorschau – für alles Weitere „Mit Programm öffnen“.</p>}
      </div>
      <nav className="xl-blaetter" ref={reiter} aria-label="Tabellenblätter">
        {mappe.blaetter.map((b, i) => (
          <button
            key={b.teil}
            className={i === blattNr ? 'aktiv' : ''}
            aria-current={i === blattNr || undefined}
            onClick={() => {
              setBlattNr(i);
              setAuswahl('A1');
              setBearbeiten(null);
            }}
          >
            {b.name}
            {aenderungen.get(i)?.size ? <Ungespeichert /> : null}
          </button>
        ))}
      </nav>
    </div>
  );
}
