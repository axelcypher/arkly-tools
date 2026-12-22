import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Karte } from '@core/ui/Karte';
import { Symbol } from '@core/ui/Symbol';
import { einheitName, paragrafName } from '@core/baurecht/typen';
import type { KurzKnoten } from '@core/baurecht/kurz';
import { kurzBaum, offenText } from '@core/baurecht/kurz';
import type { Festlegung, ParagrafErgebnis } from '@core/baurecht/typen';
import type { Paragraf } from '@core/recht/index';
import { absaetze as absaetzeVon, absatzNummer } from '@core/recht/text';
import { Fehlertext } from './Fehlertext';
import { externOeffnen } from '@core/platform/links';
import { isTauri } from '@core/platform/files';
import type { Pruefstand } from '../pruefung';
import { useBaurecht } from '../store';
import { AMPEL_ERKLAERUNG, AMPEL_TEXT, AmpelMarke, datum, nb } from './Ampel';
import { festlegenOeffnen } from './Dialoge';
import { zusammenhaengeFuer } from './Zusammenhaenge';
import { zusammenhaengeMit } from '@core/baurecht/zusammenhang';

/** Text eines Paragrafen; die Absätze der Fundstellen hervorgehoben, geänderte markiert */
function ParagrafText({ p, absaetze, geaendert }: { p: Paragraf; absaetze: Set<string>; geaendert: Set<string> }) {
  let abs = '';
  return (
    <div className="br-text">
      {p.text.map((z, i) => {
        const n = absatzNummer(z);
        if (n) abs = n;
        const hervor = absaetze.has(abs) || absaetze.has('');
        return (
          <p key={i} className={`${hervor ? 'br-text-hervor' : ''}${geaendert.has(abs) ? ' br-text-geaendert' : ''}`}>
            {hervor && n ? <span className="unsichtbar">Fundstelle der Regel: </span> : null}
            {geaendert.has(abs) && n ? <span className="unsichtbar">seit der Prüfung geändert: </span> : null}
            {z}
          </p>
        );
      })}
    </div>
  );
}

/** Wortunterschied (längste gemeinsame Teilfolge): gestrichen / eingefügt – nicht nur als Farbe */
export function wortDiff(alt: string, neu: string): { art: 'gleich' | 'weg' | 'neu'; text: string }[] {
  const a = alt.split(/(\s+)/).filter(Boolean);
  const b = neu.split(/(\s+)/).filter(Boolean);
  if (a.length * b.length > 250000) return [{ art: 'weg', text: alt }, { art: 'neu', text: neu }];
  const l: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) l[i][j] = a[i] === b[j] ? l[i + 1][j + 1] + 1 : Math.max(l[i + 1][j], l[i][j + 1]);
  const out: { art: 'gleich' | 'weg' | 'neu'; text: string }[] = [];
  const dazu = (art: 'gleich' | 'weg' | 'neu', text: string) => {
    const letzt = out[out.length - 1];
    if (letzt?.art === art) letzt.text += text;
    else out.push({ art, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      dazu('gleich', a[i]);
      i++;
      j++;
    } else if (l[i + 1][j] >= l[i][j + 1]) dazu('weg', a[i++]);
    else dazu('neu', b[j++]);
  }
  while (i < a.length) dazu('weg', a[i++]);
  while (j < b.length) dazu('neu', b[j++]);
  return out;
}

/** alt/neu untereinander, Wortunterschiede gestrichen bzw. unterstrichen */
export function Gegenueberstellung({ alt, neu, absatz, paragraf }: { alt: Paragraf | undefined; neu: Paragraf | undefined; absatz: string; /** nur bei Fundstellen eines anderen Paragrafen */ paragraf?: string }) {
  const zeilen = (p: Paragraf | undefined) => {
    if (!p) return '';
    if (!absatz) return p.text.join('\n');
    // fehlt der Absatz in einer der Fassungen, ist er ganz neu bzw. ganz entfallen – nicht mit dem ganzen Paragrafen vergleichen
    return (absaetzeVon(p).get(absatz) ?? []).join('\n');
  };
  const teile = wortDiff(zeilen(alt), zeilen(neu));
  return (
    <div className="br-vergleich">
      <h4>
        {paragraf ? `${paragrafName(paragraf)} ` : ''}
        {absatz ? `Abs. ${absatz}: ` : paragraf ? ': ' : ''}Änderung gegenüber der Fassung, an der die Regel geprüft ist <span className="br-leise">(gestrichen = entfallen, unterstrichen = neu)</span>
      </h4>
      <p className="br-vergleich-text">
        {teile.map((t, i) => (t.art === 'gleich' ? <span key={i}>{t.text}</span> : t.art === 'weg' ? <del key={i}>{t.text}</del> : <ins key={i}>{t.text}</ins>))}
      </p>
    </div>
  );
}

// Zeichen aus dem Symbolsatz
const STAND: Record<'ja' | 'nein' | 'offen', { zeichen: ReactNode; wort: string }> = {
  ja: { zeichen: <Symbol name="haken" />, wort: 'trifft zu' },
  nein: { zeichen: <Symbol name="schliessen" />, wort: 'trifft nicht zu' },
  offen: { zeichen: <Symbol name="frage" />, wort: 'offen' },
};

function Stand({ w, unsicher }: { w?: KurzKnoten['w']; unsicher?: boolean }) {
  if (!w) return null;
  // nur Hinweis: das Zeichen in Klammern – es trägt das Ergebnis nicht (zur sicheren Seite)
  const wort = unsicher ? `${STAND[w].wort}, aber nur Hinweis – zählt nicht als gesichert` : STAND[w].wort;
  return (
    <span className={`br-stand br-stand-${unsicher ? 'unsicher' : w}`} title={wort}>
      <span aria-hidden="true">{unsicher ? <>({STAND[w].zeichen})</> : STAND[w].zeichen}</span>
      <span className="unsichtbar">{wort}: </span>
    </span>
  );
}

/**
 * Regel als eingerückter Baum mit Stand je Knoten (Haken trifft zu, Kreuz nicht, ? offen) und dem aktuellen Wert je Blatt.
 * Entschiedene Unterzweige sind zugeklappt, offene aufgeklappt – so sieht man, was fehlt.
 */
function Baum({ k, tiefe = 0 }: { k: KurzKnoten; tiefe?: number }) {
  if (!k.kinder)
    return (
      <li className="br-haengend">
        <Stand w={k.w} unsicher={k.unsicher} />
        {nb(k.text)}
        {k.ist && <span className="br-ist"> – jetzt: {k.ist}</span>}
      </li>
    );
  const liste = (
    <ul>
      {k.kinder.map((x, i) => (
        <Baum key={i} k={x} tiefe={tiefe + 1} />
      ))}
    </ul>
  );
  if (tiefe < 2)
    return (
      <li className="br-haengend">
        <Stand w={k.w} unsicher={k.unsicher} />
        {nb(k.text)}
        {liste}
      </li>
    );
  return (
    <li>
      <details open={k.w === 'offen' || !k.w}>
        <summary>
          <Stand w={k.w} unsicher={k.unsicher} />
          {k.text} <span className="br-leise">({k.kinder.length})</span>
        </summary>
        {liste}
      </details>
    </li>
  );
}

/** zu einem anderen Paragrafen springen: wählen und den Fokus auf seine Überschrift (sonst fiele er auf die Seite) */
function zuParagraf(id: string) {
  useBaurecht.getState().waehlen(id);
  setTimeout(() => document.querySelector<HTMLElement>('.br-detail [data-f6-ziel]')?.focus(), 0);
}

const BEHOERDE: Record<string, string> = {
  ja: 'Prüft die Bauaufsicht im gewählten Verfahren.',
  nein: 'Prüft die Bauaufsicht nicht – soweit die Vorschrift gilt, liegt sie in der eigenen Verantwortung der Entwurfsverfassenden.',
  offen: 'Ob die Bauaufsicht das prüft, hängt am Verfahren – Verfahren festlegen.',
};

/** Einzelheiten zum gewählten Paragrafen */
export function Detail({ stand }: { stand: Pruefstand }) {
  const auswahl = useBaurecht((s) => s.auswahl);
  const texte = useBaurecht((s) => s.texte);
  const [vergleich, setVergleich] = useState(false);
  // nach „Festlegung aufheben“: Rückgängig anbieten, Fokus auf „Von Hand festlegen …“
  const [aufgehoben, setAufgehoben] = useState<{ id: string; f: Festlegung } | null>(null);
  const festlegenKnopf = useRef<HTMLButtonElement>(null);
  const laedtListe = useBaurecht((s) => s.laedt);
  const p: ParagrafErgebnis | undefined = useMemo(() => stand.auswertung.paragrafen.find((x) => x.id === auswahl), [stand.auswertung.paragrafen, auswahl]);
  const paket = useBaurecht((s) => s.paket);
  const alleZusammenhaenge = useMemo(() => zusammenhaengeFuer(stand, paket), [stand, paket]);
  const zusammenhaenge = useMemo(() => (auswahl ? zusammenhaengeMit(alleZusammenhaenge, auswahl) : []), [alleZusammenhaenge, auswahl]);
  useEffect(() => {
    if (aufgehoben && aufgehoben.id !== auswahl) setAufgehoben(null);
  }, [auswahl, aufgehoben]);
  // alt/neu gilt nur für den Paragrafen, an dem es eingeschaltet wurde
  useEffect(() => setVergleich(false), [auswahl]);
  useEffect(() => {
    if (aufgehoben) festlegenKnopf.current?.focus();
  }, [aufgehoben]);
  if (!p)
    return (
      <Karte
        als="aside"
        className="br-detail br-detail-leer"
        titel={
          // F6 und Sprungmarke landen auf der Überschrift (die leere Karte hat kein Bedienelement)
          <span tabIndex={-1} data-f6-ziel="">
            Einzelheiten
          </span>
        }
      >
        <p>Paragraf in der Liste wählen: Begründung, beteiligte Angaben, Text in der maßgeblichen Fassung und Festlegung von Hand.</p>
        <dl className="br-legende">
          {(['rot', 'gelb', 'gruen'] as const).map((a) => (
            <div key={a}>
              <dt>
                <AmpelMarke ampel={a} />
              </dt>
              <dd>{AMPEL_ERKLAERUNG[a]}</dd>
            </div>
          ))}
        </dl>
      </Karte>
    );
  const norm = stand.auswertung.normen.find((n) => n.id === `${p.modul}/${p.norm}`)!;
  const laedt = laedtListe.includes(norm.id);
  const t = texte[`${p.modul}/${p.norm}`];
  const text = t?.fassung?.paragrafen[p.paragraf];
  // Fundstellen können auch in anderen Paragrafen der Norm stehen – hervorgehoben werden hier nur die eigenen
  const hier = (f: string) => f.split('/')[0] === p.paragraf;
  const absaetze = new Set(p.fundstellen.filter(hier).map((f) => f.split('/')[1] ?? ''));
  const geaendert = new Set(p.geaendert.filter(hier).map((g) => g.split('/')[1] ?? ''));
  const ctx = stand.auswertung.text;
  const einheit = einheitName(p.paragraf, p.titel);
  const titel = `${einheit.nr || paragrafName(p.paragraf)} ${norm.def.kurz}`;
  // „Festlegung überholt“ steht als Meldung oben – nicht noch einmal als Grund
  const gruende = p.gruende.filter((g) => !(p.ueberholt && /^Festlegung „(entfällt|prüfen)“ überholt/.test(g)) && !(p.unwirksam && g.startsWith('Festlegung „entfällt“ noch nicht wirksam')));
  const zeigeVergleich = vergleich && p.geaendert.length > 0 && !!t?.vorige;
  const aufheben = () => {
    if (!p.festlegung) return;
    setAufgehoben({ id: p.id, f: p.festlegung });
    useBaurecht.getState().festlegungAufheben(p.id);
    useBaurecht.getState().ansagen(`Festlegung aufgehoben – automatisch: „${AMPEL_TEXT[p.automatisch]}“`);
  };
  // feste Fußzeile der Karte: Festlegen, Aufheben, Rückgängig
  const fuss = (
    <>
      <button type="button" ref={festlegenKnopf} onClick={() => festlegenOeffnen(p)}>
        {p.festlegung ? 'Festlegung ändern …' : 'Von Hand festlegen …'}
      </button>
      {p.festlegung && (
        <button type="button" className="danger" onClick={aufheben}>
          Festlegung aufheben
        </button>
      )}
      {aufgehoben && !p.festlegung && (
        <span className="br-aufgehoben" role="status">
          Festlegung aufgehoben.{' '}
          <button
            type="button"
            className="small"
            onClick={() => {
              useBaurecht.getState().festlegungWiederherstellen(aufgehoben.id, aufgehoben.f);
              // was jetzt im Stand steht; wie beim
              // Festlegen: ein „entfällt“, das noch nicht wirkt, sagt es dazu
              const wieder = useBaurecht.getState().pruefung.festlegungen[aufgehoben.id] ?? aufgehoben.f;
              const vorbehalt = wieder.ampel === 'gruen' ? p.entfaelltVorbehalt : undefined;
              useBaurecht.getState().ansagen(`Festlegung wiederhergestellt – „${AMPEL_TEXT[wieder.ampel]}“${vorbehalt ? `, noch nicht wirksam (${vorbehalt}), es bleibt bei „${AMPEL_TEXT[p.automatisch === 'gruen' ? 'gelb' : p.automatisch]}“` : ''}`);
              setAufgehoben(null);
              // der Knopf verschwindet – Fokus auf „Festlegung ändern …“
              setTimeout(() => festlegenKnopf.current?.focus(), 0);
            }}
          >
            Rückgängig
          </button>
        </span>
      )}
    </>
  );
  return (
    <Karte
      als="aside"
      className={`br-detail br-detail-${p.ampel}`}
      titel={
        // F6 und Sprungmarke landen hier – immer an derselben Stelle, nicht auf einem zufälligen Knopf; die Überschrift
        // nennt § und Norm mit (optisch als Zeile darüber)
        <span className="br-detail-titel" tabIndex={-1} data-f6-ziel="">
          {/* der Name der Karte für Vorleseprogramme: „Einzelheiten: § … – …“ */}
          <span className="unsichtbar">Einzelheiten: </span>
          <span className="br-detail-nr">{nb(einheit.nr ? titel : norm.def.kurz)}</span>
          <span className="unsichtbar"> – </span>
          <span>{nb(einheit.titel || titel)}</span>
        </span>
      }
      aktionen={<AmpelMarke ampel={p.ampel} />}
      fuss={fuss}
    >
      {p.festlegung && (
        <p className="br-leise br-detail-festlegung">
          {p.ueberholt || p.unwirksam
            ? `Festlegung „${AMPEL_TEXT[p.festlegung.ampel]}“ ${p.ueberholt ? 'überholt' : 'noch nicht wirksam'}`
            : 'von Hand festgelegt'}
        </p>
      )}
      {p.ueberholt && (
        <div className="meldung warnung" role="status">
          <strong>Festlegung überholt:</strong> {nb(p.ueberholt)}. Bitte erneut festlegen oder aufheben.
        </div>
      )}
      {!p.ueberholt && p.unwirksam && (
        <div className="meldung" role="status">
          <strong>Festlegung „entfällt“ noch nicht wirksam:</strong> {nb(p.unwirksam)}. Bis dahin bleibt es bei „{AMPEL_TEXT[p.ampel]}“.{' '}
          {isTauri() ? 'Mit „Rechtsstand prüfen“ den Text an der Quelle holen; liegt er geprüft vor, zählt die Festlegung – wurde sie ohne Text getroffen, dann am Text erneut festlegen.' : 'Die Gesetzestexte gibt es nur in der Desktop-App – dort prüfen und festlegen.'}
        </div>
      )}
      <section>
        <h3>Begründung</h3>
        {p.festlegung && (
          <p className="br-festlegung-text">
            {/* eine Begründung gibt es nur noch aus älteren Dateien */}
            <strong>
              Von Hand „{AMPEL_TEXT[p.festlegung.ampel]}“ ({p.festlegung.von}, {datum(p.festlegung.am)}){p.festlegung.grund ? ':' : ''}
            </strong>
            {p.festlegung.grund ? <> {nb(p.festlegung.grund)}</> : null}
            <br />
            <span className="br-leise">automatisch wäre: {AMPEL_TEXT[p.automatisch]}</span>
          </p>
        )}
        <ul className="br-gruende">
          {gruende.map((g, i) => (
            <li key={i}>
              {nb(g)}
              {/* der Vorbehalt am Planungsrecht mit Ausweg: zum Bestätigen am Merkmal */}
              {/^Nicht gesichert: Planungsrecht/.test(g) && (
                <>
                  {' '}
                  <button type="button" className="link" onClick={() => useBaurecht.getState().fokusSetzen('merkmal:Planungsrecht:bestaetigen')}>
                    Zum Bestätigen
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {p.hinweise.length > 0 && (
          <ul className="br-hinweise">
            {p.hinweise.map((h, i) => (
              <li key={i}>
                <strong>Hinweis:</strong> {nb(h)}
              </li>
            ))}
          </ul>
        )}
      </section>
      {p.offen.some((o) => !o.startsWith('paragraf:')) && (
        <section>
          <h3>Fehlende Angaben</h3>
          <div className="br-chips">
            {p.offen.filter((o) => !o.startsWith('paragraf:')).map((o) => (
              <button
                key={o}
                type="button"
                className="marke info br-chip-knopf"
                onClick={() => (o.startsWith('paragraf:') ? zuParagraf(o.slice(9)) : useBaurecht.getState().fokusSetzen(o))}
                title={o.startsWith('paragraf:') ? 'zum Paragrafen' : 'zur Angabe'}
              >
                {nb(offenText(o, ctx))}
              </button>
            ))}
          </div>
        </section>
      )}
      {p.offen.some((o) => o.startsWith('paragraf:')) && (
        <section>
          <h3>Hängt an</h3>
          <p className="br-leise">Diese Paragrafen sind selbst noch offen – ist dort entschieden, entscheidet sich auch dieser.</p>
          <div className="br-chips">
            {p.offen
              .filter((o) => o.startsWith('paragraf:'))
              .map((o) => (
                <button key={o} type="button" className="marke info br-chip-knopf" onClick={() => zuParagraf(o.slice(9))} title="zum Paragrafen">
                  {nb(offenText(o, ctx))}
                </button>
              ))}
          </div>
        </section>
      )}
      {p.unsicher.length > 0 && (
        <section>
          <h3>Nur Hinweis, nicht gesichert</h3>
          <div className="br-chips">
            {p.unsicher.map((o) => (
              // auch ein anderer Paragraf kann der unsichere Teil sein (Verweis auf eine Festlegung von Hand)
              <button key={o} type="button" className="marke info br-chip-knopf" onClick={() => (o.startsWith('paragraf:') ? zuParagraf(o.slice(9)) : useBaurecht.getState().fokusSetzen(o))}>
                {nb(offenText(o, ctx))}
              </button>
            ))}
          </div>
        </section>
      )}
      {zusammenhaenge.length > 0 && (
        <section>
          <h3>Zusammenhänge</h3>
          <p className="br-leise">Zusammen mit anderen Normen beantwortet dieser Paragraf diese Fragen:</p>
          <div className="br-chips">
            {zusammenhaenge.map((e) => (
              <button key={e.id} type="button" className="marke info br-chip-knopf" onClick={() => useBaurecht.getState().zusammenhangZeigen(e.id)} aria-haspopup="dialog">
                {nb(e.z.frage)}
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="br-fakten-kurz">
        <h3>Prüfung und Nachweis</h3>
        {p.behoerde ? <p>{BEHOERDE[p.behoerde]}</p> : null}
        {p.nachweis?.length ? <p>Nachweis: {nb(p.nachweis.join('; '))}</p> : null}
        {p.verweise?.length ? (
          <>
            <p className="br-verweise-kopf">Siehe auch:</p>
            <ul className="br-verweise">
              {p.verweise.map((v) => (
                <li key={v}>
                  <button type="button" className="link" onClick={() => zuParagraf(v)}>
                    {nb(ctx.paragraf?.(v) ?? v)}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {p.regel && (
          <p className="br-leise" title={p.regel.datei}>
            Regel Stand {datum(p.regel.fassung)} (an dieser Fassung geprüft), Version{'\u00a0'}{p.regel.version}
          </p>
        )}
        {p.annahme && <p className="br-leise">Annahme: {p.annahme}</p>}
        {p.regelteile?.length ? (
          <details className="br-regel-einzeln">
            <summary>Regel im Einzelnen</summary>
            <ul className="br-regel-baum">
              {p.regelteile.map((r) => (
                <Baum key={r.titel} k={{ text: `${r.titel}:`, kinder: [kurzBaum(r.kurz, ctx, stand.auswertung.kontext)] }} />
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      <section>
        <div className="section-head">
          <h3>Gesetzestext</h3>
          <span>
            {p.geaendert.length > 0 && t?.vorige && (
              <button type="button" className="small" aria-pressed={vergleich} onClick={() => setVergleich(!vergleich)} title="Fassung, an der die Regel geprüft ist, und geltende Fassung gegenüberstellen">
                alt/neu vergleichen
              </button>
            )}{' '}
            {text?.url && (
              <button type="button" className="small" onClick={() => void externOeffnen(text.url)} title="Original in der Quelle öffnen">
                <Symbol name="extern" /> Original
              </button>
            )}
          </span>
        </div>
        {t?.fassung && <p className="br-leise">{t.fassung.fassung} · abgerufen {datum(t.fassung.abgerufen)}</p>}
        {text && !zeigeVergleich && (
          <p className="br-text-legende" aria-hidden="true">
            <span className="br-legende-hervor">Fundstelle der Regel</span>
            {geaendert.size > 0 && <span className="br-legende-geaendert">seit der Prüfung geändert</span>}
          </p>
        )}
        {zeigeVergleich && t?.vorige
          ? p.geaendert.map((g) => <Gegenueberstellung key={g} alt={t.vorige!.paragrafen[g.split('/')[0]]} neu={t.fassung?.paragrafen[g.split('/')[0]]} absatz={g.split('/')[1] ?? ''} paragraf={hier(g) ? undefined : g.split('/')[0]} />)
          : text ? <ParagrafText p={text} absaetze={absaetze} geaendert={geaendert} /> : !laedt && norm.def.quelle.art !== 'verweis' && t?.fehler ? <div className="br-leise"><Fehlertext text={t.fehler} vorne="Text nicht verfügbar." /></div> : <p className="br-leise">{laedt ? 'Text wird geholt …' : norm.def.quelle.art === 'verweis' ? 'Nur Fundstelle – der Text ist nicht frei verfügbar.' : 'Text nicht verfügbar (Web-Version oder noch nicht geholt).'}</p>}
      </section>
    </Karte>
  );
}
