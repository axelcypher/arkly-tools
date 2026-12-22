import { APP_NAMEN, appMitWas } from '@core/appNamen';
import { Symbol } from '@core/ui/Symbol';
import type { KeyboardEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FAKT_GRUPPEN, faktName, ortsgebunden, wertAnzeige, zaehlEinheit } from '@core/baurecht/typen';
import { aktuelleLage, OHNE_LAGEBEZUG, usePlanungsrechtWirkung } from '../pruefung';
import { textPasst } from '../suche';
import { ortVon } from '@core/baurecht/ort';
import type { FaktDef, FaktWert } from '@core/baurecht/typen';
import { einzelfragenVon, frageGestellt, mitVorfragen, RUECKFRAGE_IDS, RUECKFRAGEN, vorfrageHinweis, vorfrageNein, vorfragenKarte } from '@core/baurecht/fragen';
import { MERKMAL_ERKLAERUNG, VORGABE_MERKMALE } from '@core/bedingung';
import { MERKMAL_TITEL } from '@core/baurecht/fakten';
import { NumberField, TextField } from '@core/ui/fields';
import type { Pruefstand } from '../pruefung';
import { offeneBestaetigungen, PLANUNGSRECHT, useBaurecht } from '../store';
import { Leerzustand } from '@core/ui/Leerzustand';
import { benutzer } from '../benutzer';
import { faktBestaetigenOeffnen, faktSetzenOeffnen, useBelegDialogGeschlossen, vorfragenNeinOeffnen } from './Dialoge';
import { Klaeren } from './Kopf';
import { Karte } from '@core/ui/Karte';
import { datum, inBereichZeigen, nb } from './Ampel';

/**
 * Segmentgruppe mit einem Tabstopp: ←/→ (bzw. ↑/↓) bewegt den Fokus, Leertaste/Eingabe wählt. Tabstopp ist der
 * gewählte Wert, sonst der erste.
 */
export function segmentTaste(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
  const knoepfe = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button')];
  const i = knoepfe.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const ziel = e.key === 'Home' ? 0 : e.key === 'End' ? knoepfe.length - 1 : (i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + knoepfe.length) % knoepfe.length;
  knoepfe[ziel].focus();
}
const tabStopp = (gewaehlt: boolean, erster: boolean, keinerGewaehlt: boolean) => (gewaehlt || (keinerGewaehlt && erster) ? 0 : -1);

/** Angaben, die an der Lage hängen (Schutzgebiete jedes Moduls, Werte aus Geodiensten): an die Lage gebunden */
export const lagebezug = (def: FaktDef, wert: FaktWert | undefined) => ortsgebunden(def, wert);

/** Angaben, die von Hand im Dialog bestätigt werden (Folgen sichtbar, ohne Texteingabe): Schutzgebiete und Werte aus Geodiensten (ja/nein, Auswahl) */
export const mitBeleg = (def: FaktDef, wert: FaktWert | undefined) => (def.typ === 'janein' || def.typ === 'wahl') && (def.gruppe === 'schutz' || !!def.geodienst || wert?.herkunft === 'geodienst' || wert?.herkunft === 'modul');

const HERKUNFT: Record<FaktWert['herkunft'], string> = {
  stammdaten: 'Stammdaten',
  merkmal: 'Merkmal',
  flaechen: APP_NAMEN.flaechenrechner.name,
  grz: APP_NAMEN.grz.name,
  geodienst: 'Geodienst',
  modul: 'Regelmodul',
  abgeleitet: 'abgeleitet',
  manuell: 'von Hand',
};

/** Antragsmerkmale (gemeinsam mit Formulare) als Segmentknöpfe mit Erklärung */
/**
 * Unterzeile eines Merkmals: die Erklärung ohne den Namen davor („Gebäudeklasse (§ 2 …)“ → „(§ 2 …)“) – nur an einer
 * Wortgrenze („Planungsrechtliche Lage …“ bleibt ganz, sonst stünde „liche Lage“ da)
 */
export const merkmalUnterzeile = (name: string, text?: string) => {
  if (!text || text === name) return '';
  const rest = text.startsWith(name) ? text.slice(name.length) : null;
  return ohneKlammer(rest !== null && /^[\s(:–,-]/.test(rest) ? rest.replace(/^[\s:–,-]+/, '').trim() : text);
};

/** eine Unterzeile, die nur aus einer Klammer besteht („(§ 2 Abs. 3 BauO NRW)“), ohne die Klammer */
export const ohneKlammer = (s: string) => {
  const m = /^\((.*)\)$/.exec(s.trim());
  return m && !/[()]/.test(m[1]) ? m[1] : s;
};
/** Merkmale, die zur Suche passen (Name, Erklärung, Werte) */
const merkmalPasst = (m: { name: string; werte: string[] }, suche: string) => textPasst(`${MERKMAL_TITEL[m.name] ?? m.name} ${MERKMAL_ERKLAERUNG[m.name]?.text ?? ''} ${m.werte.join(' ')}`, suche);

// Rückfragen zu einem Antragsmerkmal (Kern: fragen.ts) stehen direkt unter dem Merkmal, nicht tief in ihrer Gruppe

/** offen ist eine Rückfrage ohne Wert oder mit einem Wert, der nur Hinweis ist (z. B. aus einer älteren Angabe) */
export const rueckfrageOffen = (w: FaktWert | undefined) => w?.wert == null || (w.sicherheit === 'hinweis' && !w.bestaetigt);

/** eine Rückfrage wird gestellt, wenn es die Angabe gibt und ihre Bedingung zutrifft – derselbe Kontext wie im Kern */
function rueckfrageSichtbar(id: string, stand: Pruefstand): boolean {
  const d = stand.auswertung.faktDefs[id];
  return !!d && frageGestellt(id, d, stand.auswertung.kontext);
}

/**
 * Planungsrecht für diesen Ort bestätigen – danach Fokus auf das Merkmal (der Knopf verschwindet; eingeklappt klappt die
 * Gruppe auf) und eine Ansage. `ersatz`: das Merkmal ist wegen einer Suche nicht zu sehen – die Suche bleibt, der Fokus
 * geht dorthin (Suchfeld), kein Sprungziel, das die Suche leeren und die Ansage überschreiben würde.
 */
function planungsrechtGiltHier(klaert: number, ersatz?: () => void) {
  const st = useBaurecht.getState();
  st.planungsrechtBestaetigen();
  // die Wirkung ansagen – die Zahl steht schon vorher da („klärt N“)
  st.ansagen(`Planungsrecht für diesen Ort bestätigt${klaert ? ` – ${klaert === 1 ? 'eine Vorschrift entfällt' : `${klaert} Vorschriften entfallen`} jetzt` : ''}`);
  if (ersatz) setTimeout(ersatz, 0);
  else st.fokusSetzen('merkmal:Planungsrecht');
}

function Merkmale({ klaerung, suche = '', planungsrechtOffen, planungsrechtKlaert = 0, stand }: { klaerung: Map<string, number>; suche?: string; planungsrechtOffen?: string; planungsrechtKlaert?: number; stand: Pruefstand }) {
  const eigene = useBaurecht((s) => s.pruefung.fakten);
  const merkmale = useBaurecht((s) => s.merkmale);
  const geaendert = useBaurecht((s) => s.merkmaleDatei);
  // seit dem letzten Speichern für den Ort bestätigt: gilt schon, lässt sich bis zum Speichern zurücknehmen
  const planungsrechtNeu = useBaurecht((s) => offeneBestaetigungen(s).includes(PLANUNGSRECHT));
  const planungsrechtOrt = useBaurecht((s) => s.pruefung.planungsrechtOrt);
  const fokus = useBaurecht((s) => s.fokus);
  const ref = useRef<HTMLElement>(null);
  // ein Wert außerhalb der Werteliste (eigener Wert aus Formulare) zählt als offen – die Auswertung wertet ihn nicht
  const fehlen = VORGABE_MERKMALE.filter((m) => !m.werte.includes(merkmale[m.name] ?? '')).length;
  // beantwortete Merkmale lassen sich einklappen; fehlt eines, ist die Gruppe offen (Zustand im Store: die Gruppe wird
  // bei einer Suche, die sie ausblendet, neu eingehängt)
  const aufGemerkt = useBaurecht((s) => s.merkmaleAuf);
  const aufGewaehlt = aufGemerkt ?? fehlen > 0;
  const setAuf = (a: boolean) => useBaurecht.setState({ merkmaleAuf: a });
  // bei der Suche immer aufgeklappt, nur die passenden Merkmale
  const auf = aufGewaehlt || !!suche;
  const sichtbar = VORGABE_MERKMALE.filter((m) => merkmalPasst(m, suche));
  useEffect(() => {
    if (fehlen > 0) setAuf(true);
  }, [fehlen]);
  useEffect(() => {
    if (fokus?.startsWith('merkmal:')) setAuf(true);
    // Fokus auf eine Rückfrage (z. B. „bestätigen klärt“), die eingeklappt keine eigene Zeile hat: aufklappen
    const rid = fokus?.replace(/:bestaetigen$/, '');
    if (rid && RUECKFRAGE_IDS.has(rid) && !ref.current?.querySelector(`[data-fakt="${CSS.escape(rid)}"]`)) setAuf(true);
  }, [fokus]);
  // Fokus erst setzen, wenn die Gruppe offen ist (sonst gibt es das Merkmal noch nicht – der Fokus fiele auf die Seite)
  useEffect(() => {
    if (!fokus?.startsWith('merkmal:') || !ref.current || !auf) return;
    // „merkmal:<Name>:bestaetigen“ (z. B. „Zum Bestätigen“ in den Einzelheiten): direkt auf „Für diesen Ort bestätigen“
    const [name, ziel] = fokus.slice(8).split(':');
    const el = ref.current.querySelector<HTMLElement>(`[data-merkmal="${CSS.escape(name)}"]`);
    // noch nicht zu sehen (eine Suche blendet es aus – Angaben leert sie gleich): Ziel behalten, nach der Suche erneut
    if (!el) return;
    inBereichZeigen(el.closest<HTMLElement>('.karte-rumpf'), el, 'mitte');
    // auf den gewählten Wert (nicht den ersten Knopf – ein weiteres Enter änderte sonst das Merkmal)
    const knopf = ziel === 'bestaetigen' ? el.querySelector<HTMLElement>('button[data-bestaetigen]') : null;
    (knopf ?? el.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? el.querySelector<HTMLElement>('button'))?.focus();
    useBaurecht.getState().fokusSetzen(null);
  }, [fokus, auf, suche]);
  // offene Rückfragen (z. B. Umfang der Beseitigung) zählen im Kopf mit – sonst stünde dort „alle festgelegt“
  const rueckfragenOffen = Object.values(RUECKFRAGEN)
    .flat()
    .filter((rid) => rueckfrageSichtbar(rid, stand) && rueckfrageOffen(stand.auswertung.fakten[rid])).length;
  const standText = fehlen ? `${fehlen} offen` : rueckfragenOffen ? `${rueckfragenOffen === 1 ? 'eine Rückfrage' : `${rueckfragenOffen} Rückfragen`} offen` : 'alle festgelegt';
  const setzen = (name: string, w: string) => useBaurecht.getState().merkmalSetzen(name, w);
  // eine Rückfrage erscheint (nach einem Merkmal oder einer Antwort, z. B. „Abbruch mit Ersatzbau“ → Altbau): Ansage
  // und in den Blick – nicht still
  const sichtbareRF = Object.values(RUECKFRAGEN)
    .flat()
    .filter((rid) => rueckfrageSichtbar(rid, stand));
  const rfSchluessel = sichtbareRF.join('|');
  const vorherRF = useRef<string[] | null>(null);
  const defsRef = useRef(stand.auswertung.faktDefs);
  defsRef.current = stand.auswertung.faktDefs;
  useEffect(() => {
    const vorher = vorherRF.current;
    vorherRF.current = rfSchluessel ? rfSchluessel.split('|') : [];
    if (!vorher) return;
    const neu = vorherRF.current.filter((r) => !vorher.includes(r));
    if (!neu.length) return;
    useBaurecht.getState().ansagen(`Rückfrage: ${neu.map((r) => faktName(defsRef.current[r], r)).join(', ')}`);
    setTimeout(() => {
      const z = ref.current?.querySelector<HTMLElement>(`[data-fakt="${CSS.escape(neu[0])}"]`);
      if (z) inBereichZeigen(z.closest<HTMLElement>('.karte-rumpf'), z, 'naechst');
    }, 0);
  }, [rfSchluessel]);
  // eingeklappt beantwortete Rückfragen bleiben bis zum Aufklappen kompakt stehen (die Antwort bleibt zu sehen); der
  // Fokus geht auf die nächste offene Rückfrage bzw. den Gruppenknopf – nicht auf die Seite
  const offeneRF = sichtbareRF.filter((rid) => rueckfrageOffen(stand.auswertung.fakten[rid]));
  const offenSchluessel = offeneRF.join('|');
  const [erledigt, setErledigt] = useState<string[]>([]);
  const vorherOffen = useRef<string[]>(offeneRF);
  const faktenRef = useRef(stand.auswertung.fakten);
  faktenRef.current = stand.auswertung.fakten;
  useEffect(() => {
    const vorher = vorherOffen.current;
    const jetzt = offenSchluessel ? offenSchluessel.split('|') : [];
    vorherOffen.current = jetzt;
    if (auf) return setErledigt([]);
    // beantwortet heißt: noch gestellt und jetzt mit Wert (nicht: weggefallen, weil sich das Merkmal geändert hat)
    const gestellt = rfSchluessel.split('|');
    const beantwortet = vorher.filter((r) => !jetzt.includes(r) && gestellt.includes(r) && !rueckfrageOffen(faktenRef.current[r]));
    if (!beantwortet.length) return;
    setErledigt((e) => [...new Set([...e, ...beantwortet])]);
    // neue Rückfragen sagt die Ansage oben an („Rückfrage: …“); sonst hier der Stand
    const neu = jetzt.filter((r) => !vorher.includes(r));
    if (!neu.length) useBaurecht.getState().ansagen(jetzt.length ? `Noch ${jetzt.length === 1 ? 'eine Rückfrage' : `${jetzt.length} Rückfragen`} offen` : 'Rückfragen beantwortet');
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected) return; // der Fokus liegt woanders – nicht wegnehmen
      // ein Sprung läuft (z. B. von einer Marke zu „Bestätigen …“ am Auslöser) – er führt den Fokus, nicht die nächste Rückfrage
      if (useBaurecht.getState().fokus) return;
      const naechste = ref.current?.querySelector<HTMLElement>('.br-rueckfrage .br-fakt.br-offen .segment [tabindex="0"]');
      (naechste ?? ref.current?.querySelector<HTMLElement>('.br-gruppe-knopf'))?.focus();
    }, 0);
  }, [offenSchluessel, auf, rfSchluessel]);
  return (
    <section ref={ref} className="br-angaben-gruppe" aria-labelledby="br-merkmale">
      <h3 id="br-merkmale">
        {/* während der Suche fest aufgeklappt (zeigt die passenden Merkmale) – der Knopf ist dann ohne Wirkung und deshalb aus */}
        {/* aria-disabled statt disabled: die Überschrift bleibt gut lesbar (sie beschriftet die sichtbare Gruppe) */}
        <button type="button" className="br-gruppe-knopf" aria-expanded={auf} aria-disabled={suche ? true : undefined} title={suche ? 'Während der Suche aufgeklappt' : undefined} onClick={() => !suche && setAuf(!auf)}>
          {!suche && <Symbol name={auf ? 'pfeilUnten' : 'pfeilRechts'} />} Antragsmerkmale <span className="br-gruppe-stand">{standText}</span>
        </button>
      </h3>
      {auf && <p className="br-leise">Gemeinsam mit {appMitWas('formulare')} – gilt für den ganzen Antrag.</p>}
      {/* eingeklappt: die offenen Rückfragen; beantwortete derselben Gruppe kompakt darüber (der Anlass, z. B. „Abbruch
          mit Ersatzbau“ vor den Fragen zum Altbau – und die eben gegebene Antwort) */}
      {!auf &&
        Object.entries(RUECKFRAGEN).map(([name, ids]) => {
          const gestellt = ids.filter((rid) => rueckfrageSichtbar(rid, stand));
          const offen = gestellt.filter((rid) => rueckfrageOffen(stand.auswertung.fakten[rid]));
          if (!offen.length && !gestellt.some((rid) => erledigt.includes(rid))) return null;
          return (
            <div key={name} className="br-rueckfrage" role="group" aria-label={`Rückfrage zu ${MERKMAL_TITEL[name] ?? name}`}>
              <p className="br-leise br-rueckfrage-zu">
                Zu {MERKMAL_TITEL[name] ?? name}: „{merkmale[name]}“
              </p>
              {gestellt.map((rid) => {
                const def = stand.auswertung.faktDefs[rid];
                const w = stand.auswertung.fakten[rid];
                // offen oder nur Hinweis (z. B. aus einer älteren Angabe – mit „Bestätigen …“): ganz, sonst kompakt
                if (rueckfrageOffen(w)) return <FaktZeile key={rid} id={rid} def={def} wert={w} klaert={klaerung.get(rid) ?? 0} eigen={!!eigene[rid]} alsKnoepfe defs={stand.auswertung.faktDefs} />;
                return (
                  <p key={rid} className="br-rueckfrage-erledigt">
                    {faktName(def, rid)}: <strong>{wertAnzeige(w.wert, def)}</strong>{' '}
                    <AusloeserMarken name={faktName(def, rid)} wert={w} defs={stand.auswertung.faktDefs} />{' '}
                    <button
                      type="button"
                      className="link"
                      aria-label={`${faktName(def, rid)} ändern`}
                      onClick={() => {
                        setAuf(true);
                        useBaurecht.getState().fokusSetzen(rid);
                      }}
                    >
                      ändern
                    </button>
                  </p>
                );
              })}
            </div>
          );
        })}
      {auf && sichtbar.map((m) => {
        const e = MERKMAL_ERKLAERUNG[m.name];
        const wert = merkmale[m.name] ?? '';
        const fremd = !!wert && !m.werte.includes(wert);
        const n = klaerung.get(`merkmal:${m.name}`);
        return (
          <div key={m.name} data-merkmal={m.name} className={`br-merkmal${wert && !fremd ? '' : ' br-offen'}`} role="group" aria-label={MERKMAL_TITEL[m.name] ?? m.name}>
            <div className="br-fakt-kopf">
              {/* derselbe kurze Name wie im Regelbaum und im Protokoll; die Erklärung darunter */}
              <span className="br-fakt-titel">
                {MERKMAL_TITEL[m.name] ?? m.name}
                {merkmalUnterzeile(MERKMAL_TITEL[m.name] ?? m.name, e?.text) && <span className="br-fakt-frage">{nb(merkmalUnterzeile(MERKMAL_TITEL[m.name] ?? m.name, e?.text))}</span>}
              </span>
              {(!wert || fremd) && n ? <span className="br-klaert" title={`klärt ${n} Paragrafen`}>klärt {n}</span> : null}
              {(geaendert[m.name] ?? '') !== wert && <span className="marke" title="noch nicht gespeichert">geändert</span>}
            </div>
            {/* Stand der Bestätigung des Planungsrechts in einer eigenen Zeile unter dem Titel (die Frage behält die volle Breite) */}
            {m.name === 'Planungsrecht' && wert && !fremd && (planungsrechtOffen || planungsrechtNeu || planungsrechtOrt?.von) && (
              <div className="br-merkmal-marken">
                {/* für diesen Ort bestätigt: wer und wann (gilt sofort); seit dem letzten Speichern „geändert“ und „zurücknehmen“ */}
                {planungsrechtOffen ? (
                  <span className="marke info" title={planungsrechtOffen}>
                    nicht für diesen Ort bestätigt
                  </span>
                ) : (
                  <>
                    <span className="br-leise">
                      für diesen Ort bestätigt ({planungsrechtOrt?.von}
                      {planungsrechtOrt?.am ? `, ${datum(planungsrechtOrt.am)}` : ''})
                    </span>
                    {planungsrechtNeu && (
                      <>
                        <span className="marke" title="gilt schon, noch nicht gespeichert">
                          geändert
                        </span>
                        <button
                          type="button"
                          className="link"
                          aria-label="Bestätigung des Planungsrechts für diesen Ort zurücknehmen"
                          title="Nur die Bestätigung für diesen Ort zurücknehmen – der gewählte Wert bleibt (dann „nicht für diesen Ort bestätigt“)"
                          onClick={() => {
                            useBaurecht.getState().planungsrechtZuruecknehmen();
                            useBaurecht.getState().ansagen('Bestätigung des Planungsrechts zurückgenommen');
                            useBaurecht.getState().fokusSetzen('merkmal:Planungsrecht');
                          }}
                        >
                          zurücknehmen
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
            <div className={`segment${werteSenkrecht(m.werte) ? ' senkrecht' : ''}`} onKeyDown={segmentTaste}>
              {m.werte.map((w, i) => (
                <button
                  key={w}
                  type="button"
                  tabIndex={tabStopp(wert === w, i === 0, !wert || fremd)}
                  className={wert === w ? 'active' : ''}
                  aria-pressed={wert === w}
                  title={e?.werte?.[w] ? `${w}: ${e.werte[w]}` : w}
                  // derselbe Wert erneut gewählt bestätigt das Planungsrecht für diesen Ort
                  onClick={() => {
                    if (wert !== w) return setzen(m.name, w);
                    if (m.name === 'Planungsrecht' && planungsrechtOffen) planungsrechtGiltHier(planungsrechtKlaert);
                  }}
                >
                  {w}
                </button>
              ))}
            </div>
            {fremd && (
              <p className="br-merkmal-fremd" role="note">
                Wert „{wert}“ aus {APP_NAMEN.formulare.name} passt nicht zur Liste – zählt nicht; bitte einen der Werte wählen.
              </p>
            )}
            {wert && (
              <div className="br-merkmal-fuss">
                {/* „leeren“ läuft hinter der Erklärung mit – keine eigene Zeile je Merkmal */}
                <span className="br-leise br-erklaerung">
                  {e?.werte?.[wert] && <>{nb(e.werte[wert])} </>}
                  <button type="button" className="link br-leeren" aria-label={`${MERKMAL_TITEL[m.name] ?? m.name} leeren`} onClick={() => useBaurecht.getState().merkmalSetzen(m.name, '')} title={`Merkmal für den ganzen Antrag leeren – auch in ${appMitWas('formulare')}`}>
                    leeren
                  </button>
                </span>
                {m.name === 'Planungsrecht' && planungsrechtOffen && !fremd && (
                  <span className="br-bestaetigen-zeile">
                    <button type="button" className="small" data-bestaetigen onClick={() => planungsrechtGiltHier(planungsrechtKlaert)} title={planungsrechtOffen}>
                      Für diesen Ort bestätigen
                    </button>
                    {planungsrechtKlaert > 0 && (
                      <span className="br-klaert" title={`Die Bestätigung ändert ${planungsrechtKlaert} Paragrafen`}>
                        klärt {planungsrechtKlaert}
                      </span>
                    )}
                  </span>
                )}
              </div>
            )}
            {/* Rückfrage zum gewählten Wert (z. B. Umfang der Beseitigung) direkt unter der Erklärung des Werts */}
            {(RUECKFRAGEN[m.name] ?? [])
              .filter((rid) => rueckfrageSichtbar(rid, stand))
              .map((rid) => (
                <div key={rid} className="br-rueckfrage">
                  <FaktZeile id={rid} def={stand.auswertung.faktDefs[rid]} wert={stand.auswertung.fakten[rid]} klaert={klaerung.get(rid) ?? 0} eigen={!!eigene[rid]} alsKnoepfe defs={stand.auswertung.faktDefs} />
                </div>
              ))}
          </div>
        );
      })}
    </section>
  );
}

/** Zahl so, wie das Feld sie zeigt (Anzahlen ganz, sonst zwei Nachkommastellen) */
export const wieAngezeigt = (n: number, def: Pick<FaktDef, 'einheit'>): number => (zaehlEinheit(def.einheit) ? Math.round(n) : Math.round(n * 100) / 100);

/** id der Unterzeile (Frage bzw. Rest des Titels) als Beschreibung der Eingabe – nur, wenn es sie gibt */
const beschreibung = (def: FaktDef, id: string) => (def.frage || (def.kurz && def.titel !== def.kurz) ? `br-frage-${id}` : undefined);

/**
 * Merkmalwerte senkrecht untereinander statt in einer Reihe (docs/design.md „Umschalter“): bei langen oder vielen Werten
 * – die gemeinsamen Segmente brechen bewusst nicht um und liefen in der schmalen Leiste sonst über. „Viele“ misst die
 * Länge der ganzen Reihe (Zeichen plus etwa vier je Knopf für den Innenabstand), nicht die Zahl: Gebäudeklasse 1–5 passt
 * in eine Reihe, acht eigene Werte oder zwei sehr lange nicht
 */
export const werteSenkrecht = (werte: readonly string[]) => (werte.length >= 3 && werte.some((w) => w.length > 14)) || werte.join('').length + 4 * werte.length > 52;

/** dritte Antwort einer Vorfrage: „unklar“ – keine Antwort, die Einzelfragen werden gezeigt (und bleiben offen) */
interface Unklar {
  gewaehlt: boolean;
  waehlen: () => void;
}

function FaktEingabe({ id, def, wert, onWert, alsKnoepfe = false, unklar }: { id: string; def: FaktDef; wert: FaktWert | undefined; onWert: (v: FaktWert['wert'] | undefined) => void; alsKnoepfe?: boolean; unklar?: Unklar }) {
  const v = wert?.wert ?? null;
  // eine Angabe von Hand, die nur noch Hinweis ist (z. B. zu einer früheren Lage): derselbe Wert lässt sich erneut setzen
  // (für alle Typen zusätzlich der Knopf „für diese Lage übernehmen“ in der Fußzeile)
  const neuBinden = wert?.herkunft === 'manuell' && wert.sicherheit === 'hinweis' && !wert.bestaetigt;
  if (def.typ === 'janein')
    return (
      <div className="segment" role="group" aria-label={faktName(def, id)} aria-describedby={beschreibung(def, id)} title={def.kurz ? def.titel : undefined} onKeyDown={segmentTaste}>
        {[
          [true, 'ja'],
          [false, 'nein'],
        ].map(([w, t], i) => (
          <button key={String(w)} type="button" tabIndex={tabStopp(v === w, i === 0, v === null && !unklar?.gewaehlt)} aria-pressed={v === w} className={v === w ? 'active' : ''} onClick={() => (v !== w || neuBinden) && onWert(w as boolean)}>
            {t as string}
          </button>
        ))}
        {unklar && (
          <button type="button" tabIndex={unklar.gewaehlt ? 0 : -1} aria-pressed={unklar.gewaehlt} className={unklar.gewaehlt ? 'active' : ''} title="Nicht bekannt – die Einzelfragen werden gezeigt und bleiben offen" onClick={unklar.waehlen}>
            unklar
          </button>
        )}
      </div>
    );
  if (def.typ === 'zahl')
    return (
      <span className="br-zahl">
        {/* gespeichert wird, was das Feld zeigt: Anzahlen ganzzahlig („5,5 Stellplätze“ gibt es nicht), sonst auf zwei
            Stellen – „22,005 m“ stünde sonst als „22,01“ da und zählte doch anders; negative Werte gibt es nicht */}
        <NumberField value={typeof v === 'number' ? v : undefined} allowEmpty min={0} onChange={(n) => onWert(n === undefined ? n : wieAngezeigt(n, def))} label={faktName(def, id)} digits={zaehlEinheit(def.einheit) ? 0 : 2} />
        {def.einheit && <span className="br-leise">{def.einheit}</span>}
      </span>
    );
  // Rückfragen mit langen Werten als senkrechte Knöpfe – eine Auswahlliste schnitte gerade das Unterscheidende ab
  if (def.typ === 'wahl' && alsKnoepfe)
    return (
      <div className="segment senkrecht" role="group" aria-label={faktName(def, id)} aria-describedby={beschreibung(def, id)} onKeyDown={segmentTaste}>
        {(def.werte ?? []).map((w, i) => (
          <button key={w} type="button" tabIndex={tabStopp(v === w, i === 0, v === null)} aria-pressed={v === w} className={v === w ? 'active' : ''} onClick={() => (v !== w || neuBinden) && onWert(w)}>
            {w}
          </button>
        ))}
      </div>
    );
  if (def.typ === 'wahl')
    return (
      <select aria-label={faktName(def, id)} aria-describedby={beschreibung(def, id)} title={def.kurz ? def.titel : undefined} value={v === null ? '' : String(v)} onChange={(e) => onWert(e.target.value || undefined)}>
        <option value="">– nicht festgelegt –</option>
        {(def.werte ?? []).map((w) => (
          <option key={w} value={w}>
            {w}
          </option>
        ))}
      </select>
    );
  return <TextField value={v === null ? '' : String(v)} onChange={(t) => onWert(t.trim() || undefined)} label={faktName(def, id)} placeholder={id === 'lage.ags' ? '8 Ziffern' : undefined} />;
}

/**
 * Antwort auf eine Frage, die nur über einen Hinweis bzw. Widerspruch gestellt wird: so gesichert wie ihr Auslöser –
 * je Auslöser eine Marke („nur Hinweis“ bzw. „Widerspruch“ wie an den Angaben selbst), die zu ihm springt (bei einem
 * Hinweis direkt auf „Bestätigen …“); der Auslöser steht in Tooltip und Name
 */
function AusloeserMarken({ name, wert, defs }: { name: string; wert: FaktWert | undefined; defs: Record<string, FaktDef> }) {
  const widerspruch = (wert?.ueberWiderspruch ?? []).map((a) => [a, 'Widerspruch'] as const);
  const hinweis = (wert?.ueberHinweis ?? []).filter((a) => !wert?.ueberWiderspruch?.includes(a)).map((a) => [a, 'nur Hinweis'] as const);
  return (
    <>
      {[...widerspruch, ...hinweis].map(([a, wie]) => {
        const ausloeser = faktName(defs[a], a);
        const ziel = wie === 'nur Hinweis' ? `zu „${ausloeser}“ bestätigen` : `zu „${ausloeser}“`;
        return (
          <button
            key={a}
            type="button"
            className={`marke br-marke-ziel ${wie === 'Widerspruch' ? 'fehler' : 'warnung'}`}
            title={`Gefragt nur, weil „${ausloeser}“ ${wie === 'Widerspruch' ? 'widersprüchlich' : 'nur Hinweis'} ist – die Antwort zählt erst, wenn das geklärt ist`}
            aria-label={`${name}: ${wie} über „${ausloeser}“ – ${ziel}`}
            onClick={() => useBaurecht.getState().fokusSetzen(wie === 'nur Hinweis' ? `${a}:bestaetigen` : a)}
          >
            {wie}
          </button>
        );
      })}
    </>
  );
}

function FaktZeile({
  id,
  def,
  wert,
  klaert,
  eigen,
  alsKnoepfe = false,
  defs = {},
  unklar,
  belegPflicht = false,
}: {
  id: string;
  def: FaktDef;
  wert: FaktWert | undefined;
  klaert: number;
  eigen: boolean;
  alsKnoepfe?: boolean;
  defs?: Record<string, FaktDef>;
  unklar?: Unklar;
  /** von Hand nur über den Bestätigungsdialog (z. B. ein Wert, der sich aus anderen ergibt, wird überstimmt) */
  belegPflicht?: boolean;
}) {
  const fokus = useBaurecht((s) => s.fokus);
  // weicht die Angabe von einem Wert ab, der sich aus anderen ergibt, gilt eine Antwort ebenfalls nur bestätigt
  const mitBelegPflicht = belegPflicht || !!wert?.gegenFolge;
  // nach dem Bestätigungsdialog neu aufbauen: ein abgebrochener Dialog lässt sonst eine nicht übernommene Zahl im Feld stehen
  const dialogZu = useBelegDialogGeschlossen();
  // seit dem letzten Speichern bestätigt: gilt schon – „geändert“ wie an den Merkmalen
  const neu = useBaurecht((s) => offeneBestaetigungen(s).includes(id));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // „<id>:bestaetigen“: direkt auf „Bestätigen …“ (z. B. vom Hinweis an festen Modulwerten zum Gemeindeschlüssel)
    if ((fokus === id || fokus === `${id}:bestaetigen`) && ref.current) {
      inBereichZeigen(ref.current.closest<HTMLElement>('.karte-rumpf'), ref.current, 'mitte');
      const ziel = fokus.endsWith(':bestaetigen') ? ref.current.querySelector<HTMLElement>('button[data-bestaetigen]') : null;
      (ziel ?? ref.current.querySelector<HTMLElement>('[aria-pressed="true"], .segment [tabindex="0"]') ?? ref.current.querySelector<HTMLElement>('button, input, select'))?.focus();
      useBaurecht.getState().fokusSetzen(null);
    }
  }, [fokus, id]);
  const unsicher = wert?.sicherheit === 'hinweis' && !wert.bestaetigt;
  // feste Werte des Moduls sind nicht änderbar; Werte nach Tabelle (z. B. Landschaftsplan nach Gemeinde) bestätigt schon
  const fest = wert?.herkunft === 'modul' && def.wert !== undefined;
  const name = faktName(def, id);
  // Lagebezug: bestätigen lässt sich nur ein Ergebnis der aktuellen Lage (sonst bliebe die Bestätigung wirkungslos)
  const project = useBaurecht((s) => s.project);
  const lage = aktuelleLage(project).lage;
  const andereLage = !!wert && lagebezug(def, wert) && (!lage || (!!wert.lage && wert.lage !== lage));
  // nach Zurücknehmen/Zurücksetzen verschwindet der Knopf – Fokus auf das erste Bedienelement der Angabe
  // auf den gewählten Wert bzw. den Tabstopp der Gruppe – nicht auf einen beliebigen ersten Knopf
  const fokusZurZeile = () => setTimeout(() => (ref.current?.querySelector<HTMLElement>('[aria-pressed="true"], .segment [tabindex="0"]') ?? ref.current?.querySelector<HTMLElement>('button:not([disabled]), input, select'))?.focus(), 0);
  const hilfeLang = (def.hilfe?.length ?? 0) > 90;
  // Unterzeile: die Frage, sonst der ausführliche Titel – aber nicht, wenn er nur den kurzen Namen wiederholt
  const rest = def.kurz && def.titel.startsWith(def.kurz) ? def.titel.slice(def.kurz.length).trim() : '';
  const unterzeile = def.frage ?? (def.kurz ? (def.titel.startsWith(def.kurz) ? (rest ? ohneKlammer(rest) : undefined) : def.titel) : undefined);
  return (
    <div ref={ref} data-fakt={id} className={`br-fakt${wert?.wert == null ? ' br-offen' : ''}${fokus === id ? ' br-fokus' : ''}`}>
      <div className="br-fakt-kopf">
        {/* überall derselbe kurze Titel (Chips, Protokoll); die Frage als Unterzeile */}
        <span className="br-fakt-titel" title={def.kurz ? def.titel : def.hilfe}>
          {nb(faktName(def, id))}
          {unterzeile && (
            <span className="br-fakt-frage" id={`br-frage-${id}`}>
              {nb(unterzeile)}
            </span>
          )}
        </span>
        {wert?.wert == null && klaert > 0 && <span className="br-klaert" title={`klärt ${klaert} Paragrafen`}>klärt {klaert}</span>}
      </div>
      {/* Wert passte nicht zur Angabe (z. B. umbenannter Auswahlwert): offen, mit Grund */}
      {wert?.wert == null && wert?.grund && <p className="br-merkmal-fremd">{wert.grund}</p>}
      {fest ? (
        <div className="br-fester-wert">
          {typeof wert?.wert === 'boolean' ? (wert.wert ? 'ja' : 'nein') : String(wert?.wert)} <span className="br-leise">– {wert?.quelle}</span>
          {wert?.sicherheit === 'hinweis' && (
            <>
              {' '}
              <span className="marke warnung" title={wert.grund}>
                nur Hinweis
              </span>
              {/* der Grund sichtbar, mit Ausweg: feste Werte eines Gebietsmoduls gelten erst mit gesichertem Gemeindeschlüssel */}
              {/Gemeindeschlüssel/.test(wert.grund ?? '') ? (
                <span className="br-fester-grund">
                  <span className="br-leise">gilt erst mit bestätigtem Gemeindeschlüssel</span>{' '}
                  <button type="button" className="link" aria-label={`${name}: zum Gemeindeschlüssel`} onClick={() => useBaurecht.getState().fokusSetzen('lage.ags:bestaetigen')}>
                    Zum Gemeindeschlüssel
                  </button>
                </span>
              ) : (
                wert.grund && <span className="br-leise br-fester-grund">{wert.grund}</span>
              )}
            </>
          )}
        </div>
      ) : (
        <FaktEingabe
          key={mitBelegPflicht ? `beleg-${dialogZu}` : 'eingabe'}
          id={id}
          def={def}
          wert={wert}
          alsKnoepfe={alsKnoepfe}
          unklar={unklar}
          onWert={(v) => {
            // Schutzgebiete und Geodaten (ja/nein, Auswahl) von Hand über den Bestätigungsdialog
            if (v !== undefined && (mitBeleg(def, wert) || mitBelegPflicht)) faktSetzenOeffnen(id, faktName(def, id), v, lagebezug(def, wert));
            // Angaben zur Lage an die aktuelle Lage binden (ohne gültige Koordinaten: null → nur Hinweis)
            else useBaurecht.getState().faktSetzen(id, v, benutzer(), undefined, lagebezug(def, wert) ? aktuelleLage(useBaurecht.getState().project).lage : undefined);
          }}
        />
      )}
      {wert && wert.wert != null && !fest && (
        <div className="br-fakt-fuss">
          {/* Apps kurz mit Namen, die Erklärung im Tooltip */}
          <span className={`marke${wert.herkunft === 'geodienst' ? ' info' : ''}`} title={wert.herkunft === 'flaechen' ? appMitWas('flaechenrechner') : wert.herkunft === 'grz' ? appMitWas('grz') : undefined}>
            {HERKUNFT[wert.herkunft]}
          </span>
          {wert.quelle && wert.herkunft !== 'manuell' && <span className="br-leise">{wert.quelle}</span>}
          {unsicher && (
            <>
              <span className="marke warnung" title={wert.grund}>
                nur Hinweis
              </span>
              {andereLage ? (
                <>
                  <span className="br-leise" title={wert.grund}>
                    {!lage ? 'ohne gültige Koordinaten nicht bestätigbar' : wert.lage === OHNE_LAGEBEZUG ? 'Angabe ohne Lagebezug (ältere Datei)' : wert.herkunft === 'manuell' && !wert.bestaetigt ? 'Angabe zu einer früheren Lage' : 'Ergebnis einer früheren Lage – „Lage abfragen“'}
                  </span>
                  {/* Angabe von Hand zu einer früheren Lage: für die aktuelle Lage übernehmen (gleicher Wert, neu gebunden) */}
                  {lage && wert.herkunft === 'manuell' && (
                    <button
                      type="button"
                      className="small"
                      aria-label={`${name}: für diese Lage übernehmen`}
                      title="Derselbe Wert gilt auch an der aktuellen Lage – an sie binden"
                      onClick={() => {
                        if (mitBeleg(def, wert) && wert.wert != null) return faktSetzenOeffnen(id, name, wert.wert, true);
                        useBaurecht.getState().faktSetzen(id, wert.wert, benutzer(), undefined, lage);
                        // der Knopf verschwindet – Fokus auf die Angabe selbst, mit Ansage
                        useBaurecht.getState().ansagen(`${name} für diese Lage übernommen`);
                        fokusZurZeile();
                      }}
                    >
                      Für diese Lage übernehmen
                    </button>
                  )}
                </>
              ) : (
                <button type="button" className="small" data-bestaetigen="" aria-label={`${name} bestätigen …`} title={`${wert.grund ?? ''} – als gesichert übernehmen`} onClick={() => faktBestaetigenOeffnen(id, name, wert, lagebezug(def, wert))}>
                  Bestätigen …
                </button>
              )}
            </>
          )}
          {wert.bestaetigt && (
            <>
              <span className="br-leise" title={wert.bestaetigt.grund}>
                {wert.herkunft === 'manuell' ? 'von Hand bestätigt' : 'bestätigt'} ({wert.bestaetigt.von}
                {wert.bestaetigt.am ? `, ${datum(wert.bestaetigt.am)}` : ''})
              </span>
              {neu && (
                <span className="marke" title="gilt schon, noch nicht gespeichert">
                  geändert
                </span>
              )}
              {eigen && (
                <button
                  type="button"
                  className="link"
                  aria-label={`${name}: Bestätigung zurücknehmen`}
                  onClick={() => {
                    useBaurecht.getState().bestaetigungZuruecknehmen(id);
                    fokusZurZeile();
                  }}
                  title="Bestätigung bzw. bestätigte Angabe von Hand zurücknehmen – es gilt wieder der Hinweis"
                >
                  zurücknehmen
                </button>
              )}
            </>
          )}
          {wert.widerspruch && (
            <span className="marke fehler" title={wert.widerspruch}>
              Widerspruch
            </span>
          )}
          <AusloeserMarken name={name} wert={wert} defs={defs} />
          {wert.gegenFolge && wert.herkunft === 'manuell' && !wert.bestaetigt && (
            // die abweichende Angabe behalten: bestätigt (Sonderfall) – dann ohne Widerspruch
            <button type="button" className="small" aria-label={`${name}: als Sonderfall übernehmen …`} title={`Weicht ab von: ${wert.gegenFolge} – als Sonderfall bestätigt übernehmen`} onClick={() => faktSetzenOeffnen(id, name, wert.wert, lagebezug(def, wert))}>
              Als Sonderfall übernehmen …
            </button>
          )}
          {belegPflicht && wert.ausFolge && (
            // Rückweg aus „Überstimmen …“: die Frage verschwindet wieder, der Fokus geht an die Liste ihrer Gruppe
            <button
              type="button"
              className="link"
              aria-label={`${name}: nicht überstimmen`}
              title="Wieder den Wert nehmen, der sich aus anderen Angaben ergibt"
              onClick={() => {
                useBaurecht.setState((s) => ({ ueberstimmen: { ...s.ueberstimmen, [id]: false } }));
                setTimeout(() => document.querySelector<HTMLElement>(`.br-ergibt li[data-fakt="${CSS.escape(id)}"]`)?.closest('details')?.querySelector<HTMLElement>('summary')?.focus(), 0);
              }}
            >
              nicht überstimmen
            </button>
          )}
          {eigen && wert.herkunft === 'manuell' && !wert.bestaetigt && (
            <button
              type="button"
              className="link"
              aria-label={`${name}: Angabe von Hand zurücksetzen`}
              onClick={() => {
                useBaurecht.getState().faktSetzen(id, undefined, '');
                fokusZurZeile();
              }}
              title="Angabe von Hand entfernen"
            >
              zurücksetzen
            </button>
          )}
        </div>
      )}
      {def.hilfe &&
        (alsKnoepfe && wert?.wert == null ? (
          // bei einer offenen Rückfrage sichtbar, aber auf die ersten Sätze gekürzt (ganz stünde sie in einer schmalen
          // Leiste über Bildschirmhöhe); der Rest – z. B. die Abgrenzung „angebaute Garage = vollständiger Abbruch“ –
          // hinter „mehr“
          <ErlaeuterungGekuerzt text={def.hilfe} name={name} />
        ) : hilfeLang || wert?.wert != null ? (
          <details className="br-erklaerung">
            <summary>
              Erläuterung<span className="unsichtbar"> zu {name}</span>
            </summary>
            <div className="br-leise">{nb(def.hilfe ?? '')}</div>
          </details>
        ) : (
          <div className="br-leise br-erklaerung">{nb(def.hilfe ?? '')}</div>
        ))}
    </div>
  );
}

/** Zahlwort für Ansagen und Hinweise: „eine Einzelfrage“, „3 Einzelfragen“ */
const einzelfragen = (n: number) => (n === 1 ? 'eine Einzelfrage' : `${n} Einzelfragen`);

/**
 * Vorfrage oben in ihrer Gruppe (FaktDef.vorfrage, Kern: fragen.ts), die Einzelfragen darunter. Bei „ja“, „unklar“ und bei
 * einem Widerspruch stehen sie offen da, bei „nein“ entfallen sie (genannt, die Vorfrage ist der Grund). Unbeantwortet
 * sind sie eingeklappt; „Einzelfragen zeigen“ klappt nur die Ansicht auf, „unklar“ ist eine Antwort (getrennt gemerkt).
 * `kinder`: die gestellten Einzelfragen (auch die der Einzelfragen, `tiefe` 2 …), schon nach der Suche gefiltert.
 */
function Vorfrage({ id, kinder, stand, klaerung, eigene, suche }: { id: string; kinder: { id: string; tiefe: number }[]; stand: Pruefstand; klaerung: Map<string, number>; eigene: Record<string, FaktWert>; suche: string }) {
  const { faktDefs: defs, fakten } = stand.auswertung;
  const def = defs[id];
  const wert = fakten[id];
  const name = faktName(def, id);
  const aufGemerkt = useBaurecht((s) => !!s.vorfragenAuf[id]);
  const unklarGemerkt = useBaurecht((s) => !!s.vorfragenUnklar[id]);
  const setAuf = (a: boolean) => useBaurecht.setState((s) => ({ vorfragenAuf: { ...s.vorfragenAuf, [id]: a } }));
  const setUnklar = (u: boolean) => useBaurecht.setState((s) => ({ vorfragenUnklar: { ...s.vorfragenUnklar, [id]: u } }));
  const fokus = useBaurecht((s) => s.fokus);
  // dieselbe Vorfrage in einem anderen Projekt bzw. Antrag: kein Anlass für eine Ansage
  const projekt = useBaurecht((s) => `${s.quelle ? (s.quelle.art === 'datei' ? s.quelle.name : s.quelle.datei) : ''}|${s.antrag}`);
  const unklar = wert?.wert == null && unklarGemerkt;
  // eine Antwort ersetzt „unklar“
  useEffect(() => {
    if (wert?.wert != null && unklarGemerkt) setUnklar(false);
  }, [wert?.wert, unklarGemerkt]);
  // offen da, ohne Knopf: „ja“, „unklar“, ein Widerspruch (die Einzelfragen klären ihn) und während der Suche
  const erzwungen = wert?.wert === true || unklar || !!wert?.widerspruch || !!suche;
  const zeigen = erzwungen || aufGemerkt;
  const nein = vorfrageNein(wert);
  // bei „nein“ entfallen: alle Einzelfragen darunter, deren Wert aus einer Vorfrage folgt
  const entfallen = nein ? einzelfragenVon(id, vorfragenKarte(defs)).filter((k) => fakten[k]?.ausVorfrage) : [];
  const hinweis = vorfrageHinweis(id, fakten, defs);
  const kinderSchluessel = kinder.map((k) => k.id).join('|');
  // ein Sprung auf eine eingeklappte Einzelfrage (z. B. „klärt am meisten“): aufklappen, die Zeile fokussiert sich dann selbst
  useEffect(() => {
    const ziel = fokus?.replace(/:bestaetigen$/, '');
    if (ziel && !zeigen && kinder.some((k) => k.id === ziel)) setAuf(true);
  }, [fokus, zeigen, kinderSchluessel]);
  // Wirkung der Antwort ansagen (die Einzelfragen erscheinen bzw. entfallen) – nicht beim ersten Zeichnen, nicht nach einem
  // Wechsel von Projekt bzw. Antrag und nicht nach „Keine davon“ (das sagt einmal für alle an)
  const stufe = nein ? 'nein' : wert?.wert === true ? 'ja' : 'offen';
  const vorher = useRef({ stufe, projekt });
  useEffect(() => {
    const v = vorher.current;
    vorher.current = { stufe, projekt };
    if (v.stufe === stufe || v.projekt !== projekt) return;
    const still = useBaurecht.getState().vorfragenStill;
    if (still.includes(id)) return useBaurecht.setState({ vorfragenStill: still.filter((x) => x !== id) });
    if (stufe === 'nein') useBaurecht.getState().ansagen(`${name}: nein – ${entfallen.length ? `${einzelfragen(entfallen.length)} entfallen` : 'keine Einzelfrage offen'}`);
    else if (stufe === 'ja') useBaurecht.getState().ansagen(`${name}: ja – ${einzelfragen(kinder.length)} darunter`);
  }, [stufe, projekt]);
  const offen = kinder.filter((k) => fakten[k.id]?.wert == null).length;
  // „unklar“: nur, solange die Vorfrage offen ist oder von Hand beantwortet (ein abgeleitetes „ja“ ist keine Antwort)
  const unklarKnopf: Unklar | undefined =
    wert?.wert == null || (eigene[id] && wert.herkunft === 'manuell')
      ? {
          gewaehlt: unklar,
          waehlen: () => {
            // ein zweiter Klick auf das gewählte „unklar“ nimmt es zurück (unbeantwortet, eingeklappt)
            if (unklar) {
              setUnklar(false);
              useBaurecht.getState().ansagen(`${name}: unklar aufgehoben`);
              return;
            }
            if (eigene[id]) useBaurecht.getState().faktSetzen(id, undefined, '');
            setUnklar(true);
            useBaurecht.getState().ansagen(`${name}: unklar – ${kinder.length ? `${einzelfragen(kinder.length)} darunter, offen` : 'keine Einzelfrage gestellt'}`);
          },
        }
      : undefined;
  return (
    <div className="br-vorfrage" data-vorfrage={id}>
      <FaktZeile id={id} def={def} wert={wert} klaert={klaerung.get(id) ?? 0} eigen={!!eigene[id]} defs={defs} unklar={unklarKnopf} />
      {hinweis && <p className="br-leise br-vorfrage-hinweis">{hinweis}</p>}
      {entfallen.length > 0 && (
        <p className="br-leise br-vorfrage-erledigt">
          Entfallen wegen „nein“: {entfallen.map((k) => faktName(defs[k], k)).join(', ')}
        </p>
      )}
      {kinder.length > 0 && !erzwungen && (
        <button type="button" className="link br-einzelfragen-knopf" aria-expanded={zeigen} aria-controls={zeigen ? `br-ez-${id}` : undefined} onClick={() => setAuf(!zeigen)}>
          <Symbol name={zeigen ? 'pfeilUnten' : 'pfeilRechts'} /> {zeigen ? 'Einzelfragen ausblenden' : `Einzelfragen zeigen (${kinder.length}${offen && offen < kinder.length ? `, ${offen} offen` : ''})`}
        </button>
      )}
      {zeigen && kinder.length > 0 && (
        <div id={`br-ez-${id}`} className="br-einzelfragen" role="group" aria-label={`Einzelfragen zu „${name}“`}>
          {kinder.map((k) => (
            <div key={k.id} className={k.tiefe > 1 ? 'br-einzelfrage-tiefer' : undefined}>
              <FaktZeile id={k.id} def={defs[k.id]} wert={fakten[k.id]} klaert={klaerung.get(k.id) ?? 0} eigen={!!eigene[k.id]} defs={defs} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * „Keine davon …“: alle offenen Vorfragen einer Gruppe auf einmal mit „nein“ – Schutzgebiete und Geodaten über einen
 * Dialog, der jede Vorfrage und die Folgen nennt (ein Klick, ohne Texteingabe); sonst sofort.
 * Steht über den Vorfragen der Gruppe, ab zwei offenen. Danach geht der Fokus auf die erste dieser Vorfragen (die Zeile
 * mit dem Knopf verschwindet), angesagt wird einmal für alle.
 */
function VorfragenSammel({ gruppe, titel, ids, stand }: { gruppe: string; titel: string; ids: string[]; stand: Pruefstand }) {
  const { faktDefs: defs, fakten } = stand.auswertung;
  const namen = ids.map((id) => faktName(defs[id], id));
  const textId = `br-sammel-${gruppe}`;
  const keineDavon = () => {
    if (ids.some((id) => mitBeleg(defs[id], fakten[id])))
      return vorfragenNeinOeffnen(
        ids.map((id) => ({ id, titel: faktName(defs[id], id), frage: defs[id].frage })),
        ids.some((id) => lagebezug(defs[id], fakten[id])),
        titel,
      );
    const st = useBaurecht.getState();
    useBaurecht.setState({ vorfragenStill: ids });
    for (const id of ids) st.faktSetzen(id, false, benutzer(), undefined, lagebezug(defs[id], fakten[id]) ? aktuelleLage(st.project).lage : undefined);
    st.ansagen(`${ids.length} Vorfragen mit „nein“ beantwortet – ihre Einzelfragen entfallen`);
    st.fokusSetzen(ids[0]);
  };
  return (
    <div className="br-vorfragen-sammel">
      <span className="br-leise" id={textId}>
        {ids.length} Vorfragen offen – trifft keine zu?
      </span>
      <button type="button" className="small" aria-describedby={textId} title={`Alle mit „nein“ beantworten: ${namen.join(', ')}`} onClick={keineDavon}>
        Keine davon …
      </button>
    </div>
  );
}

/**
 * Werte, die sich aus anderen Angaben ergeben (FaktDef.folgt): keine Fragen, aufklappbar am Ende ihrer Gruppe genannt –
 * mit dem Grund. Ändern heißt die Ausgangsangabe ändern; „Überstimmen …“ (Sonderfall) stellt die Frage, eine Antwort
 * dann über den Bestätigungsdialog.
 */
function ErgibtSich({ ids, stand, suche }: { ids: string[]; stand: Pruefstand; suche: string }) {
  const { faktDefs: defs, fakten } = stand.auswertung;
  return (
    // während der Suche aufgeklappt (wie Vorfragen und Merkmale) – sonst stünde ein Treffer verborgen da
    <details className="br-ergibt" open={suche ? true : undefined}>
      <summary>Ergibt sich aus anderen Angaben ({ids.length})</summary>
      <p className="br-leise">Zum Ändern die Angabe ändern, aus der der Wert folgt. Überstimmen nur in einem Sonderfall.</p>
      <ul>
        {ids.map((id) => {
          const name = faktName(defs[id], id);
          return (
            <li key={id} data-fakt={id}>
              {name}: <strong>{wertAnzeige(fakten[id].wert, defs[id])}</strong> <span className="br-leise">– {fakten[id].ausFolge}</span>{' '}
              {/* eine ersetzte Rechtsfrage (FaktDef.ersetzt) wird nicht überstimmt – geändert werden die Tatsachen */}
              {!defs[id].ersetzt && (
                <button
                  type="button"
                  className="link"
                  aria-label={`${name} überstimmen …`}
                  title="Nur für einen Sonderfall – die Antwort wird dann eigens bestätigt"
                  onClick={() => {
                    useBaurecht.setState((s) => ({ ueberstimmen: { ...s.ueberstimmen, [id]: true } }));
                    useBaurecht.getState().fokusSetzen(id);
                  }}
                >
                  Überstimmen …
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** Abkürzungen, nach denen kein Satz endet („z. B.“, „bzw.“, „Abs.“ …) */
const ABKUERZUNG = /(?:^|[\s(])(?:bzw|usw|ca|vgl|ggf|etc|evtl|inkl|max|min|Nr|Abs|Art|Buchst|Ziff|lit|Anm|sog|[A-Za-zÄÖÜäöü])\.$/;

/** „am 3. Juni“: Ordnungszahl (kein Satzende) – nicht bei zitierten Nummern („Abs. 1.“, „Nr. 3.“, „§ 62.“) und Jahren („2024.“) */
function ordnungszahl(vorn: string): boolean {
  const m = /(\S*)\s*(\d+)\.$/.exec(vorn);
  if (!m) return false;
  return m[2].length < 3 && !/^(?:Nr|Abs|Satz|Art|Buchst|Ziff|§|§§)\.?$/.test(m[1]);
}

/** Text bis zum letzten Satzende vor `max` Zeichen (nicht nach Abkürzungen oder Ordnungszahlen), sonst bis zum letzten Wort */
export function kuerzen(t: string, max: number): string {
  if (t.length <= max) return t;
  let ende = -1;
  for (const m of t.slice(0, max + 1).matchAll(/[.!?](?=\s+[A-ZÄÖÜ„(§])/g)) {
    const vorn = t.slice(0, m.index + 1);
    if (ABKUERZUNG.test(vorn) || ordnungszahl(vorn)) continue;
    ende = m.index + 1;
  }
  if (ende >= max / 2) return t.slice(0, ende);
  return t.slice(0, max).replace(/\s+\S*$/, '');
}

/** Erläuterung einer offenen Rückfrage: sichtbar, lang aber gekürzt mit „mehr“ */
function ErlaeuterungGekuerzt({ text, name }: { text: string; name: string }) {
  const [ganz, setGanz] = useState(false);
  const kurz = kuerzen(text, 240);
  return (
    <div className="br-leise br-erklaerung">
      {nb(ganz || kurz === text ? text : `${kurz} …`)}
      {kurz !== text && (
        <>
          {' '}
          <button type="button" className="link br-mehr" aria-expanded={ganz} onClick={() => setGanz(!ganz)}>
            {ganz ? 'weniger' : 'mehr'}
            <span className="unsichtbar"> Erläuterung zu {name}</span>
          </button>
        </>
      )}
    </div>
  );
}

/** Angaben zum Projekt: Merkmale und Fakten, offene zuerst, sortiert nach „klärt am meisten“ */
export function Angaben({ stand }: { stand: Pruefstand }) {
  const eigene = useBaurecht((s) => s.pruefung.fakten);
  const [alle, setAlle] = useState(false);
  const [suche, setSuche] = useState('');
  const suchfeld = useRef<HTMLInputElement>(null);
  // ein noch nicht erreichtes Fokusziel verfällt, wenn der Nutzer die Suche ändert (sonst spränge der Fokus später weg) –
  // nicht, wenn die Suche geleert wurde, um ein Sprungziel zu zeigen
  const fuerZiel = useRef(false);
  useEffect(() => {
    if (fuerZiel.current) {
      fuerZiel.current = false;
      return;
    }
    if (useBaurecht.getState().fokus) useBaurecht.getState().fokusSetzen(null);
  }, [suche]);
  // ein Sprungziel (Chip, Einzelheiten, Kopf) während einer Suche: Suche leeren, damit das Ziel zu sehen ist – angesagt
  const fokus = useBaurecht((s) => s.fokus);
  useEffect(() => {
    if (!fokus || !suche) return;
    // steht das Ziel auch in der Trefferliste, bleibt die Suche
    const merkmal = fokus.startsWith('merkmal:') ? fokus.slice(8).split(':')[0] : null;
    const sel = merkmal ? `[data-merkmal="${CSS.escape(merkmal)}"]` : `[data-fakt="${CSS.escape(fokus.replace(/:bestaetigen$/, ''))}"]`;
    if (document.querySelector(`.br-angaben ${sel}`)) return;
    fuerZiel.current = true;
    setSuche('');
    useBaurecht.getState().ansagen('Suche geleert, um die Angabe zu zeigen');
  }, [fokus]);
  // ein Fokusziel ohne Zeile (Angabe, an der gerade keine Regel hängt): „alle Angaben“ zeigen; gibt es die Angabe bzw.
  // das Merkmal auch dann nicht (anderes Regelpaket), verfällt das Ziel – es bleibt nicht im Store hängen
  useEffect(() => {
    if (!fokus || suche) return;
    const merkmal = fokus.startsWith('merkmal:') ? fokus.slice(8).split(':')[0] : null;
    const id = fokus.replace(/:bestaetigen$/, '');
    const t = setTimeout(() => {
      if (useBaurecht.getState().fokus !== fokus) return;
      if (merkmal) {
        if (!document.querySelector(`.br-angaben [data-merkmal="${CSS.escape(merkmal)}"]`)) useBaurecht.getState().fokusSetzen(null);
        return;
      }
      if (document.querySelector(`.br-angaben [data-fakt="${CSS.escape(id)}"]`)) return;
      if (!alle) setAlle(true);
      else useBaurecht.getState().fokusSetzen(null);
    }, 60);
    return () => clearTimeout(t);
  }, [fokus, alle, suche]);
  const { auswertung } = stand;
  // Widersprüche ohne den Hinweis zum Planungsrecht (der hat eine eigene Zeile mit „Für diesen Ort bestätigen“)
  const meldungen = stand.widersprueche.map((text, i) => ({ text, zu: stand.widerspruchZu[i] })).filter((m) => m.text !== stand.planungsrechtHinweis);
  // angesagt werden nur neue Sätze (nicht bei jeder Auswertung alle, nicht die beim ersten Zeichnen), entprellt wie die
  // Suche: noch nicht angesagte sammeln sich, bis die Frist abläuft – kein Satz geht verloren; erledigte verschwinden
  // auch aus der (unsichtbaren) Region
  const [angesagt, setAngesagt] = useState<string[]>([]);
  const bekannt = useRef(new Set(meldungen.map((m) => m.text)));
  const ausstehend = useRef<string[]>([]);
  const meldungsSchluessel = meldungen.map((m) => m.text).join('|');
  useEffect(() => {
    const jetzt = new Set(meldungen.map((m) => m.text));
    for (const t of jetzt) if (!bekannt.current.has(t)) ausstehend.current.push(t);
    bekannt.current = jetzt;
    ausstehend.current = ausstehend.current.filter((t) => jetzt.has(t));
    setAngesagt((a) => (a.every((t) => jetzt.has(t)) ? a : a.filter((t) => jetzt.has(t))));
    if (!ausstehend.current.length) return;
    const zeit = setTimeout(() => {
      setAngesagt(ausstehend.current.filter((t) => bekannt.current.has(t)));
      ausstehend.current = [];
    }, 300);
    return () => clearTimeout(zeit);
  }, [meldungsSchluessel]);
  const widerspruchAnsage = angesagt.map(nb).join(' ');
  const klaerung = useMemo(() => new Map(auswertung.klaerung.map((k) => [k.id, k.anzahl])), [auswertung.klaerung]);
  const relevant = useMemo(() => {
    const s = new Set<string>(['lage.ags']);
    for (const p of auswertung.paragrafen) for (const v of [...p.verwendet, ...p.offen]) if (!v.startsWith('merkmal:') && !v.startsWith('paragraf:')) s.add(v);
    // Ziele von „bestätigen klärt“ (z. B. der Bezug einer Tabelle) – an ihnen hängt keine Regel unmittelbar, der Chip
    // führte sonst ins Leere
    for (const k of auswertung.bestaetigen ?? []) s.add(k.id);
    // eine Vorfrage zählt, sobald eine ihrer Einzelfragen zählt (an ihr selbst hängt keine Regel)
    return mitVorfragen(s, auswertung.faktDefs);
  }, [auswertung.paragrafen, auswertung.bestaetigen, auswertung.faktDefs]);
  const merkmale = useBaurecht((s) => s.merkmale);
  const ansage = useBaurecht((s) => s.ansage);
  // so viele Paragrafen ändert die Bestätigung des Planungsrechts für diesen Ort – vorher genannt, nicht erst danach
  // (gedrosselt: höchstens alle 250 ms eine zweite Auswertung)
  const planungsrechtKlaert = usePlanungsrechtWirkung(stand);
  const ortAnzeige = ortVon(useBaurecht((s) => s.project))?.anzeige;
  // Ansagen nach kurzer Zeit leeren – derselbe Text wird dann beim nächsten Mal wieder vorgelesen
  useEffect(() => {
    if (!ansage) return;
    const t = setTimeout(() => useBaurecht.setState({ ansage: '' }), 1500);
    return () => clearTimeout(t);
  }, [ansage]);
  // derselbe Kontext wie im Kern (geprüfte Merkmale, Widersprüche) – „gestellt“ urteilt überall gleich
  const ctx = auswertung.kontext;
  const antrag = useBaurecht((s) => s.antrag);
  const projektKennung = useBaurecht((s) => (s.quelle ? (s.quelle.art === 'datei' ? s.quelle.name : s.quelle.datei) : ''));
  // „offene zuerst, klärt am meisten“ – die Reihenfolge wird beim Öffnen, beim Wechsel von Projekt, Antrag oder
  // Modulsatz, beim Filtern und Suchen gebildet und bleibt dann stehen: eine beantwortete Angabe springt nicht weg
  const vergleich = (a: string, b: string) => {
    const offenA = auswertung.fakten[a]?.wert == null ? 1 : 0;
    const offenB = auswertung.fakten[b]?.wert == null ? 1 : 0;
    return offenB - offenA || (klaerung.get(b) ?? 0) - (klaerung.get(a) ?? 0) || auswertung.faktDefs[a].titel.localeCompare(auswertung.faktDefs[b].titel, 'de');
  };
  // auch ein geändertes Antragsmerkmal (z. B. „Beseitigung“) ordnet neu: seine Folgefragen rücken nach oben
  const schluessel = `${projektKennung}|${antrag}|${alle}|${suche}|${stand.module.map((m) => m.id).join(',')}|${JSON.stringify(merkmale)}`;
  // Schnappschuss der Reihenfolge je Schlüssel – abgeleiteter Zustand (React: „Informationen aus vorigen Renderläufen
  // speichern“), nicht bei jeder Antwort neu
  const rangBilden = () => new Map(Object.keys(auswertung.faktDefs).sort(vergleich).map((id, i) => [id, i]));
  const [ordnung, setOrdnung] = useState(() => ({ schluessel, rang: rangBilden() }));
  if (ordnung.schluessel !== schluessel) setOrdnung({ schluessel, rang: rangBilden() });
  const rang = ordnung.schluessel === schluessel ? ordnung.rang : rangBilden();
  // Rückfragen stehen unter ihrem Merkmal – solange die Merkmale zu sehen sind, nicht noch einmal in der Gruppe
  const merkmaleSichtbar = !suche || VORGABE_MERKMALE.some((m) => merkmalPasst(m, suche));
  const alsRueckfrage = new Set(
    Object.entries(RUECKFRAGEN)
      .filter(([name]) => !suche || VORGABE_MERKMALE.some((m) => m.name === name && merkmalPasst(m, suche)))
      .flatMap(([, ids]) => ids)
      .filter((rid) => rueckfrageSichtbar(rid, stand)),
  );
  // Rückfragen nur, wenn sie gestellt sind, und dann unter ihrem Merkmal (in der Gruppe nur, wenn das Merkmal wegen der
  // Suche nicht zu sehen ist)
  const defs = auswertung.faktDefs;
  const ueberstimmen = useBaurecht((s) => s.ueberstimmen);
  // je Zeichenlauf zwischengespeichert: `oberste` und `kinderVon` fragen dieselben Angaben mehrfach
  const sichtbarCache = new Map<string, boolean>();
  const sichtbar = (id: string) => {
    let s = sichtbarCache.get(id);
    if (s === undefined) {
      const d = defs[id];
      s =
        !!d &&
        id !== 'antrag.einreichung' &&
        (alle || relevant.has(id)) &&
        (!RUECKFRAGE_IDS.has(id) || (!(merkmaleSichtbar && alsRueckfrage.has(id)) && rueckfrageSichtbar(id, stand))) &&
        // ein Wert, der sich aus anderen ergibt, steht als Frage nur da, wenn man ihn überstimmen will
        (frageGestellt(id, d, ctx) || (!!auswertung.fakten[id]?.ausFolge && !!ueberstimmen[id]));
      sichtbarCache.set(id, s);
    }
    return s;
  };
  // gesucht wird im sichtbaren Text, nicht in der internen Kennung („gebaeude.…“ träfe sonst jede Gebäudeangabe)
  const passt = (id: string) => {
    const d = defs[id];
    return textPasst(`${d.kurz ?? ''} ${d.titel} ${d.frage ?? ''} ${(d.werte ?? []).join(' ')}`, suche);
  };
  // Vorfragen: Die Einzelfragen stehen unter der obersten sichtbaren Vorfrage (auch aus einer anderen Gruppe, z. B. „Bäume
  // fällen“ unter „Bäume, Sträucher oder Hecken“), nicht noch einmal in ihrer Gruppe
  const karte = vorfragenKarte(defs);
  const oberste = (id: string) => {
    let top: string | undefined;
    for (let v = defs[id]?.vorfrage?.fakt, n = 0; v && n < 20; v = defs[v]?.vorfrage?.fakt, n++) if (sichtbar(v)) top = v;
    return top;
  };
  const tiefe = (id: string, v: string) => {
    let n = 1;
    for (let x = defs[id]?.vorfrage?.fakt; x && x !== v && n < 20; x = defs[x]?.vorfrage?.fakt) n++;
    return n;
  };
  const kinderCache = new Map<string, { id: string; tiefe: number }[]>();
  const kinderVon = (v: string) => {
    let k = kinderCache.get(v);
    if (!k) {
      k =
        karte.has(v) && !oberste(v)
          ? einzelfragenVon(v, karte)
              .filter((x) => sichtbar(x) && (passt(v) || passt(x)))
              .map((x) => ({ id: x, tiefe: tiefe(x, v) }))
          : [];
      kinderCache.set(v, k);
    }
    return k;
  };
  // würde die Frage ohne den abgeleiteten Wert gestellt? (frageStand verbirgt sie sonst schon wegen `ausFolge`)
  const wuerdeGefragt = (id: string) => frageGestellt(id, { wenn: defs[id].wenn }, { ...ctx, fakten: { ...ctx.fakten, [id]: { ...ctx.fakten[id], ausFolge: undefined } } });
  const gruppen = FAKT_GRUPPEN.map((g) => {
    const ids = Object.entries(defs)
      .filter(([id, d]) => d.gruppe === g.id && sichtbar(id) && !oberste(id) && (passt(id) || kinderVon(id).length > 0))
      .map(([id]) => id)
      // die Vorfragen oben in ihrer Gruppe
      .sort((a, b) => Number(karte.has(b)) - Number(karte.has(a)) || (rang.get(a) ?? Infinity) - (rang.get(b) ?? Infinity) || vergleich(a, b));
    const kinder = new Map(ids.filter((id) => karte.has(id)).map((id) => [id, kinderVon(id)]));
    // Werte, die sich aus anderen ergeben (FaktDef.folgt): keine Frage, aber in der Gruppe genannt
    // nur, wo die Frage sonst gestellt würde (ihr „wenn“ trifft zu oder ist offen)
    const ergibt = Object.keys(defs).filter((id) => defs[id].gruppe === g.id && !!auswertung.fakten[id]?.ausFolge && !ueberstimmen[id] && (alle || relevant.has(id)) && passt(id) && wuerdeGefragt(id));
    return { ...g, ids, kinder, ergibt };
  }).filter((g) => g.ids.length || g.ergibt.length);
  const trefferZahl = suche
    ? gruppen.reduce((n, g) => n + g.ids.length + g.ergibt.length + [...g.kinder.values()].reduce((m, k) => m + k.length, 0), 0) + VORGABE_MERKMALE.filter((m) => merkmalPasst(m, suche)).length + (merkmaleSichtbar ? alsRueckfrage.size : 0)
    : 0;
  const suchText = !suche ? '' : trefferZahl ? `${trefferZahl === 1 ? 'eine Angabe' : `${trefferZahl} Angaben`} zu „${suche}“` : `Keine Angabe zu „${suche}“`;
  const [suchAnsage, setSuchAnsage] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSuchAnsage(suchText), 300);
    return () => clearTimeout(t);
  }, [suchText]);
  return (
    <Karte
      als="aside"
      titel="Angaben"
      className="br-angaben"
      aktionen={
        <label className="toggle" title="auch Angaben zeigen, an denen gerade keine Regel hängt">
          <input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> alle Angaben
        </label>
      }
    >
      <div className="unsichtbar" role="status" aria-live="polite">
        {ansage}
      </div>
      {/* bleibt beim Scrollen oben in der Karte stehen */}
      <div className="br-suche">
        <input ref={suchfeld} type="search" data-f6-ziel="" placeholder="Angabe suchen …" value={suche} onChange={(e) => setSuche(e.target.value)} aria-label="Angaben durchsuchen" />
      </div>
      {/* Suche: Trefferzahl bzw. „keine Angabe“ in einer stehenden Live-Region, entprellt (nicht bei jedem Tastendruck) */}
      <div className="unsichtbar" role="status">
        {suchAnsage}
      </div>
      {/* stehende Live-Region für neue Widersprüche (eine neu eingefügte Region sagen manche Screenreader nicht an) –
          außerhalb der Liste, die sich bei jeder Antwort neu aufbaut */}
      <div className="unsichtbar br-widerspruch-ansage" role="status">
        {widerspruchAnsage}
      </div>
      <div className="br-angaben-liste">
        {!suche && <Klaeren stand={stand} />}
        {/* Widersprüche und Plausibilität: die Meldungen ohne eigene Rolle (die stehende Live-Region steht über der Liste) –
            je Merkmal einmal mit Sprung dorthin (am ersten Satz zu ihm) */}
        {meldungen.map(({ text, zu }, i) => (
          <div key={text} className="meldung warnung br-widerspruch-meldung">
            <span>{nb(text)}</span>
            {zu && meldungen.findIndex((m) => m.zu === zu) === i && (
              <button type="button" className="small" onClick={() => useBaurecht.getState().fokusSetzen(`merkmal:${zu}`)} aria-label={`Zum Merkmal „${MERKMAL_TITEL[zu] ?? zu}“`}>
                Zum Merkmal
              </button>
            )}
          </div>
        ))}
        {stand.planungsrechtHinweis && (
          // knapp (eine Zeile): der häufige Fall „noch nicht bestätigt“ kurz, die Anschrift im Titel und im Namen des Knopfs
          // role="note": ein stehender Hinweis – als Live-Region läse er bei jeder Änderung von „klärt N“ alles neu vor
          <div className="meldung br-planungsrecht-hinweis" role="note">
            <span>{/noch nicht bestätigt$/.test(stand.planungsrechtFrueher ?? '') ? 'Planungsrecht für diesen Ort noch nicht bestätigt.' : `${stand.planungsrechtHinweis}.`}</span>{' '}
            <span className="br-bestaetigen-zeile">
              <button type="button" className="small" onClick={() => planungsrechtGiltHier(planungsrechtKlaert, suche && !VORGABE_MERKMALE.some((m) => m.name === 'Planungsrecht' && merkmalPasst(m, suche)) ? () => suchfeld.current?.focus() : undefined)} aria-label={`Für diesen Ort bestätigen: Planungsrecht „${useBaurecht.getState().merkmale['Planungsrecht'] ?? ''}“, ${ortAnzeige ?? 'dieser Ort'}`} title="Das Planungsrecht gilt so für dieses Grundstück – bis dahin zählt es nicht als gesichert">
                Für diesen Ort bestätigen
              </button>
              {planungsrechtKlaert > 0 && (
                <span className="br-klaert" title={`Die Bestätigung ändert ${planungsrechtKlaert} Paragrafen`}>
                  klärt {planungsrechtKlaert}
                </span>
              )}
            </span>
          </div>
        )}
        {(!suche || VORGABE_MERKMALE.some((m) => merkmalPasst(m, suche))) && <Merkmale klaerung={klaerung} suche={suche} planungsrechtOffen={stand.planungsrechtFrueher} planungsrechtKlaert={planungsrechtKlaert} stand={stand} />}
        {suche && !gruppen.length && !VORGABE_MERKMALE.some((m) => merkmalPasst(m, suche)) && (
          <Leerzustand
            knoepfe={
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSuche('');
                    // der Leerzustand verschwindet – Fokus ins Suchfeld statt auf die Seite
                    setTimeout(() => suchfeld.current?.focus(), 0);
                  }}
                >
                  Suche leeren
                </button>
                {!alle && (
                  <button type="button" onClick={() => setAlle(true)}>
                    In allen Angaben suchen
                  </button>
                )}
              </>
            }
          >
            Keine Angabe zu „{suche}“{alle ? '' : ' unter den Angaben, an denen eine Regel hängt'}.
          </Leerzustand>
        )}
        {gruppen.map((g) => (
          <section key={g.id} className="br-angaben-gruppe" aria-labelledby={`br-g-${g.id}`}>
            <h3 id={`br-g-${g.id}`}>{g.titel}</h3>
            {(() => {
              // „Keine davon“ ab zwei offenen Vorfragen – nicht während der Suche (sie zeigt nur einen Teil)
              // nur Vorfragen des Katalogs (`vorfrage.…`), nicht Einzelfragen, die zugleich Vorfrage sind (Wasserschutzgebiet …)
              const offeneV = suche ? [] : g.ids.filter((id) => id.startsWith('vorfrage.') && karte.has(id) && auswertung.fakten[id]?.wert == null);
              return offeneV.length >= 2 && <VorfragenSammel gruppe={g.id} titel={g.titel} ids={offeneV} stand={stand} />;
            })()}
            {g.ids.map((id) =>
              g.kinder.has(id) ? (
                <Vorfrage key={id} id={id} kinder={g.kinder.get(id)!} stand={stand} klaerung={klaerung} eigene={eigene} suche={suche} />
              ) : (
                <FaktZeile key={id} id={id} def={auswertung.faktDefs[id]} wert={auswertung.fakten[id]} klaert={klaerung.get(id) ?? 0} eigen={!!eigene[id]} defs={auswertung.faktDefs} belegPflicht={!!ueberstimmen[id]} />
              ),
            )}
            {g.ergibt.length > 0 && <ErgibtSich ids={g.ergibt} stand={stand} suche={suche} />}
          </section>
        ))}
      </div>
    </Karte>
  );
}
