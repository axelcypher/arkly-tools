import { useEffect, useMemo } from 'react';
import { Modal } from '@core/ui/Dialog';
import { Symbol } from '@core/ui/Symbol';
import { offenText } from '@core/baurecht/kurz';
import type { KurzKontext, TextKontext } from '@core/baurecht/kurz';
import type { TextStand } from '@core/baurecht/auswertung';
import type { Paket } from '@core/baurecht/paket';
import type { Kurz, NormDef, Verbindlichkeit } from '@core/baurecht/typen';
import { fundstelleName, KANTEN_ARTEN, VERBINDLICHKEITEN } from '@core/baurecht/typen';
import type { ZusammenhangEintrag, ZusammenhangZweig } from '@core/baurecht/zusammenhang';
import { aktiveZusammenhaenge, normVerbindlichkeit, zusammenhangBaum } from '@core/baurecht/zusammenhang';
import { absaetze } from '@core/recht/text';
import { druckenAls } from '@core/platform/projektDatei';
import { externOeffnen } from '@core/platform/links';
import type { Pruefstand } from '../pruefung';
import { useBaurecht } from '../store';
import { nb } from './Ampel';

const KANTE = Object.fromEntries(KANTEN_ARTEN.map((k) => [k.id, k.titel]));
const STUFE = Object.fromEntries(VERBINDLICHKEITEN.map((v) => [v.id, v.titel])) as Record<Verbindlichkeit, string>;

/** Zusammenhänge zum Projekt: die der aktiven Module – fehlt das Land (kein Gemeindeschlüssel), alle im Paket */
export function zusammenhaengeFuer(stand: Pick<Pruefstand, 'module'>, paket: Pick<Paket, 'module' | 'zusammenhaenge'>): ZusammenhangEintrag[] {
  const aktiv = stand.module.some((m) => m.ebene !== 'bund') ? stand.module : paket.module;
  return aktiveZusammenhaenge(
    paket.zusammenhaenge.map((d) => d.inhalt),
    aktiv,
  );
}

/**
 * Kontext zum Werten der Abzweige: ohne aktives Landesmodul zeigt der Dialog die Zusammenhänge aller Module (siehe
 * oben), der Kontext der Prüfung kennt dann aber nur die Bausteine der aktiven Module. Die Bausteine aller Module des
 * Pakets kommen deshalb hinzu (die der aktiven haben Vorrang); fehlende Angaben bleiben offen.
 */
export function kontextFuer(kontext: KurzKontext, paket: Pick<Paket, 'module'>): KurzKontext {
  const alle: Record<string, Kurz> = Object.assign({}, ...paket.module.map((m) => m.bausteine ?? {}));
  return { ...kontext, bausteine: { ...alle, ...kontext.bausteine } };
}

/** Kennzeichen der Verbindlichkeit (Text, nicht nur Farbe) */
function Stufe({ v }: { v: Verbindlichkeit }) {
  const bindend = v === 'gesetz' || v === 'verordnung';
  return <span className={`marke br-zh-stufe${bindend ? ' info' : ''}`}>{STUFE[v]}</span>;
}

interface Umfeld {
  normen: Map<string, NormDef>;
  texte: Record<string, TextStand>;
  /** Paragrafen mit Regel (dorthin kann man springen) */
  mitRegel: Set<string>;
  text: TextKontext;
  zuParagraf: (id: string) => void;
}

/** Stand eines Abzweigs nach den Angaben – in Worten */
function zweigStand(z: ZusammenhangZweig, u: Umfeld): { klasse: string; text: string } {
  if (z.gilt === 'ja') return { klasse: 'gilt', text: 'gilt nach den Angaben' };
  if (z.gilt === 'nein') return { klasse: 'nicht', text: 'gilt nach den Angaben nicht' };
  const fehlt = (z.offen ?? []).map((o) => offenText(o, u.text));
  return { klasse: 'offen', text: fehlt.length ? `offen – entscheidet: ${fehlt.join(', ')}` : 'offen' };
}

function Karte({ z, u }: { z: ZusammenhangZweig; u: Umfeld }) {
  const k = z.knoten;
  if (k.art === 'ausgang')
    return (
      <div className="br-zh-karte br-zh-ausgang">
        <span className="br-zh-art">Ausgangslage</span>
        <p>{nb(k.text)}</p>
      </div>
    );
  if (k.art === 'ergebnis')
    return (
      <div className="br-zh-karte br-zh-ergebnis">
        <span className="br-zh-art">Ergebnis</span>
        <p>{nb(k.text)}</p>
      </div>
    );
  if (k.art === 'quelle')
    return (
      <div className="br-zh-karte br-zh-quelle">
        <div className="br-zh-karte-kopf">
          <strong>{nb(k.titel)}</strong>
          <Stufe v={k.verbindlichkeit} />
        </div>
        <p className="br-leise">
          {nb(k.fundstelle)}
          {k.herausgeber ? ` · ${k.herausgeber}` : ''}
        </p>
        <p>{nb(k.aussage)}</p>
        {k.url && (
          <button type="button" className="small no-print" onClick={() => void externOeffnen(k.url!)} title={k.url}>
            <Symbol name="extern" /> Quelle öffnen
          </button>
        )}
      </div>
    );
  const [modul, norm, nr] = k.ref.split('/');
  const def = u.normen.get(`${modul}/${norm}`);
  const t = u.texte[`${modul}/${norm}`];
  const p = t?.fassung?.paragrafen[nr];
  const abs = k.fundstelle.split('/')[1];
  const absatzText = p ? (abs ? absaetze(p).get(abs) : p.text) : undefined;
  const summe = t?.fassung?.summen[k.fundstelle];
  const geaendert = !!t?.fassung && !!k.stand?.[k.fundstelle] && k.stand[k.fundstelle] !== summe;
  const kopf = `${fundstelleName(k.fundstelle)}${k.genauer ? ` ${k.genauer}` : ''} ${def?.kurz ?? norm}`;
  return (
    <div className={`br-zh-karte br-zh-paragraf${geaendert ? ' br-zh-geaendert' : ''}`}>
      <div className="br-zh-karte-kopf">
        <strong>{nb(kopf)}</strong>
        <Stufe v={def ? normVerbindlichkeit(def) : 'gesetz'} />
      </div>
      {p?.titel && <p className="br-leise">{nb(p.titel)}</p>}
      {geaendert && (
        <p className="meldung warnung">
          <strong>Seit der Prüfung geändert:</strong> {summe ? 'Der Absatz lautet in der geltenden Fassung anders' : 'Die Fundstelle steht nicht mehr in der geltenden Fassung'} – Zusammenhang prüfen.
        </p>
      )}
      <p>{nb(k.aussage)}</p>
      {k.zitat && <blockquote className="br-zh-zitat">{nb(k.zitat)}</blockquote>}
      {absatzText && (
        <details className="br-zh-text">
          <summary>{abs ? `Abs. ${abs}` : 'Text'} in der geltenden Fassung</summary>
          <div className="br-text">
            {absatzText.map((z, i) => (
              <p key={i}>{z}</p>
            ))}
          </div>
        </details>
      )}
      {u.mitRegel.has(k.ref) && (
        <button type="button" className="small no-print br-zh-zum" onClick={() => u.zuParagraf(k.ref)}>
          Zum Paragrafen in der Prüfung
        </button>
      )}
    </div>
  );
}

/** ein Knoten mit der Kante dorthin und seinen Kindern; Abzweige nebeneinander, sonst untereinander */
function Knoten({ z, u }: { z: ZusammenhangZweig; u: Umfeld }) {
  const zweig = z.kante?.art === 'zweig';
  const st = zweig ? zweigStand(z, u) : undefined;
  const abzweige = z.kinder.length > 0 && z.kinder.every((c) => c.kante?.art === 'zweig');
  return (
    <li className={`br-zh-knoten${st ? ` br-zh-zweig br-zh-zweig-${st.klasse}` : ''}`}>
      {z.kante && (
        <div className="br-zh-kante">
          {zweig ? (
            <>
              <span className="br-zh-kante-art">Wenn: {nb(z.kante.titel ?? '')}</span>
              <span className={`br-zh-zweig-stand br-zh-zweig-stand-${st!.klasse}`}>
                <Symbol name={st!.klasse === 'gilt' ? 'haken' : st!.klasse === 'nicht' ? 'schliessen' : 'frage'} /> {nb(st!.text)}
              </span>
            </>
          ) : (
            <span className="br-zh-kante-art">{KANTE[z.kante.art]}</span>
          )}
          {z.kante.grund && <span className="br-zh-kante-grund">{nb(z.kante.grund)}</span>}
        </div>
      )}
      <Karte z={z} u={u} />
      {z.kinder.length > 0 && (
        <ul className={abzweige ? 'br-zh-zweige' : 'br-zh-kinder'} aria-label={abzweige ? 'Abzweige' : undefined}>
          {z.kinder.map((c) => (
            <Knoten key={c.id} z={c} u={u} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Dialog „Zusammenhänge“: links die Fragen, rechts der Pfad der gewählten */
export function ZusammenhaengeDialog({ stand }: { stand: Pruefstand }) {
  const offen = useBaurecht((s) => s.zusammenhang);
  const paket = useBaurecht((s) => s.paket);
  const texte = useBaurecht((s) => s.texte);
  const project = useBaurecht((s) => s.project);
  const quelle = useBaurecht((s) => s.quelle);
  const liste = useMemo(() => zusammenhaengeFuer(stand, paket), [stand, paket]);
  const gewaehlt = liste.find((e) => e.id === offen) ?? liste[0];
  const kontext = useMemo(() => kontextFuer(stand.auswertung.kontext, paket), [stand.auswertung.kontext, paket]);
  // nur bei offenem Dialog werten – der Dialog hängt mit jedem Projekt im Baum
  const baum = useMemo(() => (offen !== null && gewaehlt ? zusammenhangBaum(gewaehlt.z, kontext) : undefined), [offen, gewaehlt, kontext]);
  // Papier bleibt hell, auch im dunklen Schema: die hellen Farben des Kerns nur für den Druck
  const istOffen = offen !== null;
  useEffect(() => {
    if (!istOffen) return;
    const hell = (an: boolean) => () => document.querySelector('.br-zh-dialog')?.classList.toggle('papier-hell', an);
    const [vorher, nachher] = [hell(true), hell(false)];
    window.addEventListener('beforeprint', vorher);
    window.addEventListener('afterprint', nachher);
    return () => {
      window.removeEventListener('beforeprint', vorher);
      window.removeEventListener('afterprint', nachher);
    };
  }, [istOffen]);
  if (offen === null) return null;
  const schliessen = () => useBaurecht.getState().zusammenhangZeigen(null);
  const u: Umfeld = {
    normen: new Map(paket.module.flatMap((m) => Object.entries(m.normen).map(([n, d]) => [`${m.id}/${n}`, d] as const))),
    texte,
    mitRegel: new Set(stand.auswertung.paragrafen.map((p) => p.id)),
    text: stand.auswertung.text,
    zuParagraf: (id) => {
      schliessen();
      useBaurecht.getState().waehlen(id);
      setTimeout(() => document.querySelector<HTMLElement>('.br-detail [data-f6-ziel]')?.focus(), 0);
    },
  };
  return (
    <Modal titel="Zusammenhänge" onClose={schliessen} tabelle kopf className="br-zh-dialog" beschreibung="br-zh-einleitung">
      <p id="br-zh-einleitung" className="br-leise no-print">
        Der Weg durch die Normen zu Fragen, die sich nicht aus einem Paragrafen allein beantworten. Jede Karte nennt ihre Fundstelle und wie verbindlich sie ist. Wo die Antwort vom Projekt abhängt,
        steht beim Abzweig, ob er nach den Angaben gilt.
      </p>
      {!gewaehlt || !baum ? (
        <p>
          Für dieses Projekt gibt es keine Zusammenhänge. Bisher gibt es sie für:{' '}
          {paket.zusammenhaenge.map((d) => paket.module.find((m) => m.id === d.inhalt.modul)?.name ?? d.inhalt.modul).join(', ')}.
        </p>
      ) : (
        <div className="br-zh">
          {liste.length > 1 && (
            <nav className="br-zh-fragen no-print" aria-label="Fragen">
              <ul>
                {liste.map((e) => (
                  <li key={e.id}>
                    <button type="button" className="br-zh-frage-knopf" aria-current={e.id === gewaehlt.id ? 'true' : undefined} onClick={() => useBaurecht.getState().zusammenhangZeigen(e.id)}>
                      {nb(e.z.frage)}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <article className="br-zh-pfad" aria-labelledby="br-zh-frage">
            <h4 id="br-zh-frage">{nb(gewaehlt.z.frage)}</h4>
            <ul className="br-zh-baum">
              <Knoten z={baum} u={u} />
            </ul>
            <p className="br-leise br-zh-fuss">Arbeitshilfe – ersetzt keine fachliche Prüfung. Normtexte (DIN) werden nicht wiedergegeben, nur ihre Aussage mit Fundstelle.</p>
          </article>
        </div>
      )}
      <div className="dialog-buttons no-print">
        {gewaehlt && (
          <button type="button" onClick={() => druckenAls({ datei: quelle?.art === 'ordner' ? quelle.datei : null, projektName: project?.name ?? 'Zusammenhang', zusatz: 'Zusammenhang' })}>
            Drucken …
          </button>
        )}
        <span className="tb-spacer" />
        <button type="button" className="primary" onClick={schliessen} data-startfokus="">
          Schließen
        </button>
      </div>
    </Modal>
  );
}
