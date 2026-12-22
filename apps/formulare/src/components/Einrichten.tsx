import { useEffect, useMemo, useState } from 'react';
import { useAntrag } from '../antragStore';
import type { Bedingung } from '@core/bedingung';
import { bedingungText, erfuellt, hatBedingung } from '@core/bedingung';
import { abschnittAuswahl, feldId, gruppeAuswahl, useEinrichten } from '../einrichten';
import type { Abschnitt, Feld } from '../forma/felder';
import { abschnitte } from '../forma/felder';
import { useHervorheben } from '../markierung';
import type { FormularProfil, Gruppe, Regel } from '../profil';
import {
  abschnittErforderlich,
  abschnittId,
  alleFelder,
  ausGruppe,
  ausgefuellt,
  einheiten,
  feldTitel,
  formularKontext,
  gruppeAufloesen,
  gruppeBilden,
  gruppeHoch,
  gruppeVon,
  gruppenIm,
  leeresProfil,
  liegtIn,
  obereGruppe,
  profilKopie,
  profilSchluessel,
  REGELN,
  untergruppen,
  zaehltMit,
} from '../profil';
import type { Eintrag } from '../vorgabe';
import { herkunft, vorgabeFuer } from '../vorgabe';
import type { OffenesFormular } from '../store';
import { profilFuer, useFormulare, useProfil, wertVon } from '../store';
import { konfigSperrgrund, useFormulareKonfig } from '../formulareKonfig';
import { useAusnahmen } from '../ausnahmenAntrag';
import { useMerkmalWerte } from '../merkmalWerte';
import type { FeldWahl } from './BedingungEditor';
import { BedingungEditor } from './BedingungEditor';
import { geklappt } from './ordnerInhalt';
import type { BaumKnoten } from '@core/ui/Baum';
import { Baum } from '@core/ui/Baum';
import { Karte } from '@core/ui/Karte';
import { Leerzustand } from '@core/ui/Leerzustand';
import { Symbol } from '@core/ui/Symbol';

/**
 * Einrichten eines Formulars: links die Gliederung als Baum (Abschnitte, Gruppen, Felder), im Formular lassen sich
 * Felder anklicken (mit Strg/Umschalt mehrere), rechts stehen alle Einstellungen der Auswahl – Titel, Füllstand,
 * Gruppe und Bedingung. Gilt für das Formular in allen Projekten (Profil je Kennung und Stand).
 */

const abschnittTitel = (a: Abschnitt, p: FormularProfil) => p.abschnitte[abschnittId(a)]?.titel?.trim() || a.titel || a.felder[0].beschriftung;

/** kurzer Inhalt eines Felds zum Wiedererkennen */
function vorschau(o: OffenesFormular, f: Feld): string {
  const w = wertVon(o, f);
  if (typeof w === 'boolean') return w ? 'angekreuzt' : '';
  const t = w.replace(/\s+/g, ' ').trim();
  return t.length > 28 ? `${t.slice(0, 27)}…` : t;
}

/** Was Baum und Einstellungen brauchen: Profil, Abschnitte, Felder zur Wahl, Bedingungskontext, Ändern */
export function useAufbau(offen: OffenesFormular) {
  const schluessel = profilSchluessel(offen.formular, offen.name);
  const gespeichert = useFormulare((s) => s.profile[schluessel]);
  const wirksames = useProfil(schluessel);
  const profil = useMemo(() => ({ ...leeresProfil(), ...wirksames }), [wirksames]);
  const merkmalWerte = useMerkmalWerte(offen);
  const ausnahmen = useAusnahmen(offen);
  const merkmale = useAntrag((s) => s.merkmalDefinitionen);
  const k = useMemo(() => formularKontext(merkmalWerte, offen.felder.flat(), (f) => wertVon(offen, f), ausnahmen), [merkmalWerte, offen, ausnahmen]);
  const seiten = useMemo(() => offen.felder.map((felder, i) => ({ i, abschnitte: abschnitte(felder) })), [offen.felder]);
  const felderWahl: FeldWahl[] = useMemo(
    () =>
      seiten.flatMap((s) =>
        s.abschnitte.flatMap((a) =>
          a.felder.map((f) => ({
            feld: f,
            titel: feldTitel(f, profil),
            ort: `Seite ${s.i + 1} · ${abschnittTitel(a, profil)}`,
          })),
        ),
      ),
    [seiten, profil],
  );
  const aendern = (f: (p: FormularProfil) => FormularProfil | void) => {
    // der Stand jetzt, nicht der beim Zeichnen: „Feld im Formular wählen“ endet erst später – was inzwischen eingestellt
    // wurde, bliebe sonst nicht stehen
    const kopie = profilKopie({ ...leeresProfil(), ...profilFuer(useFormulare.getState().profile, schluessel) });
    useFormulare.getState().profilSetzen(schluessel, f(kopie) ?? kopie);
  };
  return {
    schluessel,
    gespeichert,
    vorgabe: vorgabeFuer(schluessel),
    profil,
    k,
    merkmale,
    seiten,
    felderWahl,
    aendern,
  };
}

type Aufbau = ReturnType<typeof useAufbau>;

/** Woher die Einstellungen kommen: Vorgabe der App oder eigene Änderung (mit „Vorgabe wiederherstellen“) */
function HerkunftZeile({ a, eintrag }: { a: Aufbau; eintrag: Eintrag }) {
  const h = herkunft(a.vorgabe, a.gespeichert, eintrag);
  if (h === 'vorgabe') return <p className="fo-ein-herkunft muted small-text">Vorgabe der App (nach BauO NRW / BauPrüfVO) – eigene Änderungen gehen vor</p>;
  if (h !== 'eigen' || !a.vorgabe) return null;
  return (
    <p className="fo-ein-herkunft small-text">
      Eigene Einstellung{' '}
      <button className="small" onClick={() => useFormulare.getState().eigenesVerwerfen(a.schluessel, eintrag)}>
        Vorgabe wiederherstellen
      </button>
    </p>
  );
}

/* ---------- Baum (in der Gliederung) ---------- */

/** Seiten und Gruppen sind offen, bis man sie zuklappt; Abschnitte geschlossen, bis man sie öffnet */
const seiteId = (i: number) => `s:${i}`;

type EinrichtenKnoten = { art: 'seite' } | { art: 'abschnitt'; ab: Abschnitt; felder: string[] } | { art: 'gruppe'; g: Gruppe; felder: string[] } | { art: 'feld'; f: Feld; felder: string[] };

export function EinrichtenBaum({ offen }: { offen: OffenesFormular }) {
  const a = useAufbau(offen);
  const auswahl = useEinrichten((s) => s.auswahl);
  const { setAuswahl } = useEinrichten.getState();
  const hervor = useHervorheben();
  const [auf, setAuf] = useState<ReadonlySet<string>>(() => new Set());
  const [zu, setZu] = useState<ReadonlySet<string>>(() => new Set());

  // wird im Formular ein Feld gewählt, klappt auf, worin es liegt: Abschnitt, Seite und Gruppen
  useEffect(() => {
    const felder = auswahl.filter((x) => x.startsWith('f:')).map((x) => x.slice(2));
    if (!felder.length) return;
    const hatFeld = (schluessel: string[]) => schluessel.some((s) => felder.includes(s));
    const ids = a.seiten.flatMap((s) => s.abschnitte.filter((ab) => hatFeld(ab.felder.map((f) => f.schluessel))).map((ab) => abschnittAuswahl(abschnittId(ab))));
    setAuf((alt) => (ids.every((id) => alt.has(id)) ? alt : new Set([...alt, ...ids])));
    const eltern = new Set([
      ...a.seiten.filter((s) => s.abschnitte.some((ab) => hatFeld(ab.felder.map((f) => f.schluessel)))).map((s) => seiteId(s.i)),
      ...(a.profil.gruppen ?? []).filter((g) => hatFeld(alleFelder(a.profil, g))).map((g) => gruppeAuswahl(g.id)),
    ]);
    setZu((alt) => ([...alt].some((id) => eltern.has(id)) ? new Set([...alt].filter((id) => !eltern.has(id))) : alt));
    document.querySelector(`.fo-ein-baum [data-auswahl="${CSS.escape(auswahl[auswahl.length - 1])}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [auswahl, a.seiten]); // eslint-disable-line react-hooks/exhaustive-deps

  const feldKnoten = (f: Feld): BaumKnoten<EinrichtenKnoten> => {
    const inhalt = vorschau(offen, f);
    return {
      id: feldId(f.schluessel),
      name: [feldTitel(f, a.profil), inhalt, erfuellt(a.profil.bedingungen?.[f.schluessel], a.k) ? '' : 'entfällt', zaehltNicht(f) ? 'zählt nicht' : ''].filter(Boolean).join(', '),
      daten: { art: 'feld', f, felder: [f.schluessel] },
    };
  };
  const zaehltNicht = (f: Feld) => a.profil.zaehlt[f.schluessel] === false && !gruppeVon(a.profil, f.schluessel);

  // eine Gruppe mit ihren Untergruppen und ihren Feldern
  const gruppeKnoten = (g: Gruppe, ab: Abschnitt, gesehen: Set<string>): BaumKnoten<EinrichtenKnoten>[] => {
    if (gesehen.has(g.id)) return [];
    gesehen.add(g.id);
    const alle = alleFelder(a.profil, g);
    const titel = gruppenTitel(
      g,
      ab.felder.filter((f) => alle.includes(f.schluessel)),
      a.profil,
    );
    return [
      {
        id: gruppeAuswahl(g.id),
        name: [`Gruppe ${titel}`, REGELN.find((r) => r.id === g.regel)?.text, erfuellt(g.bedingung, a.k) ? '' : 'entfällt'].filter(Boolean).join(', '),
        daten: { art: 'gruppe', g, felder: alle },
        kinder: [...untergruppen(a.profil, g.id).flatMap((u) => gruppeKnoten(u, ab, gesehen)), ...ab.felder.filter((f) => g.felder.includes(f.schluessel)).map(feldKnoten)],
      },
    ];
  };

  const abschnittKnoten = (ab: Abschnitt): BaumKnoten<EinrichtenKnoten> => {
    const gruppen = gruppenIm(ab, a.profil);
    const gruppiert = new Set(gruppen.flatMap((g) => alleFelder(a.profil, g)));
    const gesehen = new Set<string>();
    const p = a.profil.abschnitte[abschnittId(ab)];
    return {
      id: abschnittAuswahl(abschnittId(ab)),
      name: [abschnittTitel(ab, a.profil), fuellstand(a, ab, offen).lang, p?.sichtbar === false ? 'ausgeblendet' : ''].filter(Boolean).join(', '),
      daten: { art: 'abschnitt', ab, felder: ab.felder.map((f) => f.schluessel) },
      kinder: [...gruppen.flatMap((g) => gruppeKnoten(g, ab, gesehen)), ...ab.felder.filter((f) => !gruppiert.has(f.schluessel)).map(feldKnoten)],
    };
  };

  const knoten = a.seiten.map((s): BaumKnoten<EinrichtenKnoten> => ({ id: seiteId(s.i), name: `Seite ${s.i + 1}`, fest: true, daten: { art: 'seite' }, kinder: s.abschnitte.map(abschnittKnoten) }));
  const immerOffen = [...a.seiten.map((s) => seiteId(s.i)), ...(a.profil.gruppen ?? []).map((g) => gruppeAuswahl(g.id))];

  const waehlen = (ids: string[], id: string) => {
    const vorher = new Set(auswahl);
    const nurUmgeschaltet = ids.length <= 1 || (Math.abs(ids.length - vorher.size) === 1 && ids.every((x) => x === id || vorher.has(x)));
    // Bereich (Umschalt): nur Felder und Gruppen lassen sich gemeinsam einstellen, und was in einer gewählten Gruppe
    // steckt, zählt mit ihr
    const inGruppe = new Set(ids.flatMap((x) => (x.startsWith('g:') ? alleFelder(a.profil, a.profil.gruppen!.find((g) => g.id === x.slice(2))!) : [])));
    const ohneAbschnitte = ids.filter((x) => !x.startsWith('a:') && !inGruppe.has(x.slice(2)));
    setAuswahl(nurUmgeschaltet || !ohneAbschnitte.length ? ids : ohneAbschnitte);
    const erstes = id.startsWith('f:') ? id.slice(2) : id.startsWith('g:') ? alleFelder(a.profil, a.profil.gruppen!.find((g) => g.id === id.slice(2))!)[0] : felderImAbschnitt(a, id)[0];
    if (erstes) document.querySelector(`[data-ein="${CSS.escape(erstes)}"]`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  };

  const zeile = (k: BaumKnoten<EinrichtenKnoten>) => {
    const d = k.daten!;
    if (d.art === 'seite') return <span className="fo-ein-seite-kopf">{k.name}</span>;
    const teil =
      d.art === 'feld'
        ? { bedingung: a.profil.bedingungen?.[d.f.schluessel], blass: zaehltNicht(d.f), weg: !erfuellt(a.profil.bedingungen?.[d.f.schluessel], a.k), versteckt: false }
        : d.art === 'gruppe'
          ? { bedingung: d.g.bedingung, blass: d.g.regel === 'nie', weg: !erfuellt(d.g.bedingung, a.k), versteckt: false }
          : {
              bedingung: a.profil.abschnitte[abschnittId(d.ab)]?.bedingung,
              blass: false,
              weg: !abschnittErforderlich(d.ab, a.profil, a.k),
              versteckt: a.profil.abschnitte[abschnittId(d.ab)]?.sichtbar === false,
            };
    const inhalt = d.art === 'feld' ? vorschau(offen, d.f) : '';
    const titel =
      d.art === 'feld'
        ? feldTitel(d.f, a.profil)
        : d.art === 'abschnitt'
          ? abschnittTitel(d.ab, a.profil)
          : gruppenTitel(
              d.g,
              offen.felder.flat().filter((f) => d.felder.includes(f.schluessel)),
              a.profil,
            );
    return (
      <span
        data-auswahl={k.id}
        className={`fo-ein-zeile ${d.art}${teil.blass ? ' zaehlt-nicht' : ''}${teil.weg ? ' entfaellt' : ''}${teil.versteckt ? ' versteckt' : ''}`}
        {...hervor({ felder: d.felder })}
      >
        {d.art === 'feld' && <Symbol name={d.f.art === 'kreuz' ? 'kaestchen' : 'textfeld'} />}
        {d.art === 'gruppe' && <Symbol name="gruppe" />}
        <span className="fo-ein-name kuerzen" title={titel}>
          {titel}
          {inhalt && <span className="fo-ein-inhalt"> · {inhalt}</span>}
        </span>
        {teil.versteckt && <Symbol name="augeZu" titel="in der Gliederung ausgeblendet" />}
        {hatBedingung(teil.bedingung) && <Symbol name="bedingung" titel={`nur wenn ${bedingungText(teil.bedingung, nameIn(a))}`} />}
        {d.art === 'abschnitt' && <Fuellstand a={a} ab={d.ab} offen={offen} />}
        {d.art === 'gruppe' && <span className="marke pille">{REGELN.find((r) => r.id === d.g.regel)?.text}</span>}
        {d.art === 'feld' && teil.blass && <span className="marke pille">zählt nicht</span>}
      </span>
    );
  };

  return (
    <Baum<EinrichtenKnoten>
      name="Aufbau des Formulars"
      className="fo-ein-baum"
      knoten={knoten}
      offen={new Set([...auf, ...immerOffen.filter((id) => !zu.has(id))])}
      onOffen={(id, neu) => (id.startsWith('a:') ? setAuf((s) => geklappt(s, id, neu)) : setZu((s) => geklappt(s, id, !neu)))}
      gewaehlt={new Set(auswahl)}
      mehrfach
      onWahl={waehlen}
      zeile={zeile}
    />
  );
}

const felderImAbschnitt = (a: Aufbau, auswahl: string) =>
  a.seiten
    .flatMap((s) => s.abschnitte)
    .find((ab) => abschnittAuswahl(abschnittId(ab)) === auswahl)
    ?.felder.map((f) => f.schluessel) ?? [];

/** Füllstand eines Abschnitts wie in der Gliederung: „3/5“, Haken oder „entfällt“ */
function fuellstand(a: Aufbau, ab: Abschnitt, offen: OffenesFormular): { kurz: string; lang: string; voll: boolean } {
  if (!abschnittErforderlich(ab, a.profil, a.k)) return { kurz: 'entfällt', lang: 'entfällt', voll: false };
  const zaehlen = einheiten(ab, a.profil, a.k).filter(zaehltMit);
  const gefuellt = zaehlen.filter((e) => ausgefuellt(e, (f) => wertVon(offen, f))).length;
  if (!zaehlen.length) return { kurz: '–', lang: '', voll: false };
  return { kurz: `${gefuellt}/${zaehlen.length}`, lang: `${gefuellt} von ${zaehlen.length} Angaben ausgefüllt`, voll: gefuellt === zaehlen.length };
}

function Fuellstand({ a, ab, offen }: { a: Aufbau; ab: Abschnitt; offen: OffenesFormular }) {
  const f = fuellstand(a, ab, offen);
  return (
    <span className={`marke pille fo-ein-zahl${f.voll ? ' ok' : ''}`} title={f.lang || undefined}>
      {f.voll ? <Symbol name="haken" titel="vollständig" /> : f.kurz}
    </span>
  );
}

const gruppenTitel = (g: Gruppe, felder: Feld[], p: FormularProfil) => g.titel?.trim() || felder.map((f) => feldTitel(f, p)).join(' / ');
const nameIn = (a: Aufbau) => {
  const nach = new Map(a.felderWahl.map((f) => [f.feld.schluessel, f]));
  return (s: string) => (nach.has(s) ? { titel: nach.get(s)!.titel, kreuz: nach.get(s)!.feld.art === 'kreuz' } : undefined);
};

/* ---------- Einstellungen der Auswahl (rechts) ---------- */

export function EinrichtenPanel({ offen }: { offen: OffenesFormular }) {
  const a = useAufbau(offen);
  const auswahl = useEinrichten((s) => s.auswahl);
  const waehlt = useEinrichten((s) => !!s.waehlen);
  // die Gliederung gilt fürs ganze Büro: ohne lesbaren Einstellungsspeicher (Notbetrieb) nur ansehen
  const gesperrt = useFormulareKonfig(konfigSperrgrund);
  const { setAktiv, setAuswahl, feldWaehlen, waehlenAbbrechen } = useEinrichten.getState();
  // Esc bricht das Wählen eines Felds ab
  useEffect(() => {
    if (!waehlt) return;
    const taste = (e: KeyboardEvent) => e.key === 'Escape' && waehlenAbbrechen();
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [waehlt, waehlenAbbrechen]);

  const alleFelder = useMemo(() => new Map(a.seiten.flatMap((s) => s.abschnitte.flatMap((ab) => ab.felder.map((f) => [f.schluessel, { f, ab, seite: s.i }] as const)))), [a.seiten]);
  const alleAbschnitte = useMemo(() => new Map(a.seiten.flatMap((s) => s.abschnitte.map((ab) => [abschnittId(ab), { ab, seite: s.i }] as const))), [a.seiten]);
  const felder = auswahl
    .filter((x) => x.startsWith('f:'))
    .map((x) => alleFelder.get(x.slice(2)))
    .filter((x): x is NonNullable<typeof x> => !!x);
  const abschnitt = auswahl.length === 1 && auswahl[0].startsWith('a:') ? alleAbschnitte.get(auswahl[0].slice(2)) : undefined;
  const gewaehlteGruppen = auswahl
    .filter((x) => x.startsWith('g:'))
    .map((x) => a.profil.gruppen?.find((g) => g.id === x.slice(2)))
    .filter((g): g is Gruppe => !!g);
  const gruppe = auswahl.length === 1 ? gewaehlteGruppen[0] : undefined;
  const mehrfach = auswahl.length > 1 && !auswahl.some((x) => x.startsWith('a:'));
  const editor = (wert: Bedingung | undefined, onChange: (b: Bedingung | undefined) => void, ohne: string[]) => (
    <BedingungEditor
      wert={wert}
      onChange={onChange}
      merkmale={a.merkmale}
      felder={a.felderWahl}
      ohne={ohne}
      kontext={a.k}
      // von sich selbst kann nichts abhängen (in der Liste stehen diese Felder auch nicht)
      imFormularWaehlen={(fertig) =>
        feldWaehlen((s) => (ohne.includes(s) ? useFormulare.getState().setMeldung({ art: 'info', text: 'Eine Angabe kann nicht von sich selbst abhängen – bitte ein anderes Feld wählen.' }) : fertig(s)))
      }
    />
  );

  return (
    <Karte
      className="fo-ein-panel"
      titel="Formular einrichten"
      buendig
      aktionen={
        <button className="primary small" onClick={() => setAktiv(false)}>
          Fertig
        </button>
      }
    >
      <p className="fo-ein-gilt muted small-text">Gilt für „{offen.name}“ in allen Projekten.</p>
      {gesperrt && (
        <p className="meldung warnung fo-ein-sperre" role="status">
          {gesperrt}. Ändern geht wieder, sobald sie erreichbar sind.
        </p>
      )}
      {waehlt && (
        <div className="fo-ein-waehlen" role="status">
          <Symbol name="ziel" /> Im Formular auf das Feld klicken, von dem es abhängt …
          <button className="small" onClick={waehlenAbbrechen}>
            Abbrechen
          </button>
        </div>
      )}

      <fieldset className="fo-ein-panel-inhalt" disabled={!!gesperrt} aria-label="Einstellungen der Auswahl">
        {!auswahl.length && (
          <Leerzustand
            klein
            titel="Feld im Formular anklicken"
            knoepfe={
              a.gespeichert && (
                <button className="small" onClick={() => useFormulare.getState().profilSetzen(a.schluessel, null)}>
                  Alles auf die Vorgabe zurücksetzen
                </button>
              )
            }
          >
            <p>
              Oder links einen Abschnitt oder eine Gruppe. Mit <kbd>Strg</kbd> bzw. <kbd>Umschalt</kbd> mehrere Felder wählen, etwa um sie zu einer Angabe zusammenzufassen.
            </p>
            <ul className="fo-ein-hilfe small-text">
              <li>Titel: wie das Feld in der Gliederung heißt</li>
              <li>Füllstand: ob es für „3 von 5“ mitzählt</li>
              <li>Gruppe: mehrere Felder zählen als eine Angabe (z. B. Auswahl) – verschachtelbar: im Baum mit Strg Gruppen und Felder wählen</li>
              <li>Bedingung: nur erforderlich, wenn … (Antragsmerkmal oder anderes Feld, mit und/oder, auch in Gruppen)</li>
            </ul>
          </Leerzustand>
        )}

        {abschnitt && <AbschnittEinstellungen a={a} ab={abschnitt.ab} seite={abschnitt.seite} editor={editor} />}

        {gruppe && <GruppeEinstellungen a={a} g={gruppe} editor={editor} onFeld={(s) => setAuswahl([feldId(s)])} onGruppe={(id) => setAuswahl([gruppeAuswahl(id)])} />}

        {felder.length === 1 && auswahl.length === 1 && (
          <FeldEinstellungen a={a} offen={offen} f={felder[0].f} ab={felder[0].ab} seite={felder[0].seite} editor={editor} onGruppe={(id) => setAuswahl([gruppeAuswahl(id)])} />
        )}

        {mehrfach && <Mehrfach a={a} felder={felder.map((x) => ({ f: x.f, ab: x.ab }))} gruppen={gewaehlteGruppen} editor={editor} onGruppe={(id) => setAuswahl([gruppeAuswahl(id)])} />}

        {auswahl.length > 1 && !mehrfach && <p className="muted small-text">Für gemeinsame Einstellungen nur Felder und Gruppen auswählen (keine Abschnitte).</p>}
      </fieldset>
    </Karte>
  );
}

type Editor = (wert: Bedingung | undefined, onChange: (b: Bedingung | undefined) => void, ohne: string[]) => React.ReactNode;

function Abschnitt_({ titel, children }: { titel: string; children: React.ReactNode }) {
  return (
    <section className="fo-ein-teil">
      <h4>{titel}</h4>
      {children}
    </section>
  );
}

function TitelFeld({ wert, vorschlag, label, onSetzen }: { wert: string; vorschlag: string; label: string; onSetzen: (t: string) => void }) {
  return (
    <input
      key={`${label}|${wert}`}
      className="fo-ein-eingabe"
      defaultValue={wert}
      placeholder={vorschlag}
      aria-label={label}
      onBlur={(e) => e.target.value.trim() !== wert && onSetzen(e.target.value.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function Schalter({ an, onChange, children, label }: { an: boolean; onChange: (an: boolean) => void; children: React.ReactNode; label: string }) {
  return (
    <label className="fo-ein-schalter">
      <input type="checkbox" role="switch" checked={an} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function AbschnittEinstellungen({ a, ab, seite, editor }: { a: Aufbau; ab: Abschnitt; seite: number; editor: Editor }) {
  const id = abschnittId(ab);
  const p = a.profil.abschnitte[id];
  const erkannt = ab.titel || ab.felder[0].beschriftung;
  const setzen = (teil: Partial<NonNullable<typeof p>>) =>
    a.aendern((pr) => {
      pr.abschnitte[id] = { ...pr.abschnitte[id], ...teil };
    });
  return (
    <>
      <div className="fo-ein-was">
        <span className="marke info pille fo-ein-typ">Abschnitt</span>
        <strong>{abschnittTitel(ab, a.profil)}</strong>
        <span className="muted small-text">
          Seite {seite + 1} · {ab.felder.length} Felder
        </span>
      </div>
      <HerkunftZeile a={a} eintrag={{ art: 'abschnitt', id }} />
      <Abschnitt_ titel="Titel in der Gliederung">
        <TitelFeld wert={p?.titel ?? ''} vorschlag={erkannt} label={`Titel für Abschnitt ${erkannt}`} onSetzen={(titel) => setzen({ titel })} />
      </Abschnitt_>
      <Abschnitt_ titel="Anzeige">
        <Schalter an={p?.sichtbar !== false} onChange={(an) => setzen({ sichtbar: an })} label={`${erkannt} in der Gliederung zeigen`}>
          In der Gliederung zeigen
        </Schalter>
      </Abschnitt_>
      <Abschnitt_ titel="Erforderlich">
        {editor(
          p?.bedingung,
          (bedingung) => setzen({ bedingung }),
          ab.felder.map((f) => f.schluessel),
        )}
      </Abschnitt_>
    </>
  );
}

function GruppeEinstellungen({ a, g, editor, onFeld, onGruppe }: { a: Aufbau; g: Gruppe; editor: Editor; onFeld: (s: string) => void; onGruppe: (id: string) => void }) {
  const felder = a.felderWahl.filter((x) => g.felder.includes(x.feld.schluessel));
  const alle = alleFelder(a.profil, g);
  const unter = untergruppen(a.profil, g.id);
  const oben = obereGruppe(a.profil, g);
  const name = (x: Gruppe) =>
    x.titel?.trim() ||
    a.felderWahl
      .filter((f) => alleFelder(a.profil, x).includes(f.feld.schluessel))
      .map((f) => f.titel)
      .join(' / ');
  // mögliche übergeordnete Gruppen: im selben Abschnitt, nicht sie selbst und keine ihrer Untergruppen
  const ort = (s: string) => a.felderWahl.find((f) => f.feld.schluessel === s)?.ort;
  const hier = ort(alle[0] ?? '');
  const moeglich = (a.profil.gruppen ?? []).filter((x) => x.id !== g.id && !liegtIn(a.profil, x.id, g.id) && alleFelder(a.profil, x).some((s) => ort(s) === hier));
  const setzen = (teil: Partial<Gruppe>) =>
    a.aendern((p) => {
      p.gruppen = p.gruppen!.map((x) => (x.id === g.id ? { ...x, ...teil } : x));
    });
  const vorschlag = felder.map((f) => f.titel).join(' / ');
  return (
    <>
      <div className="fo-ein-was">
        <span className="marke info pille fo-ein-typ">Gruppe</span>
        <strong>{g.titel?.trim() || vorschlag}</strong>
        <span className="muted small-text">
          {alle.length} Felder{unter.length ? ` in ${unter.length + (felder.length ? 1 : 0)} Teilen` : ''} zählen als eine Angabe
        </span>
      </div>
      <HerkunftZeile a={a} eintrag={{ art: 'gruppe', id: g.id }} />
      <Abschnitt_ titel="Name">
        <TitelFeld wert={g.titel ?? ''} vorschlag={vorschlag} label="Name der Gruppe" onSetzen={(titel) => setzen({ titel })} />
      </Abschnitt_>
      <Abschnitt_ titel="Ausgefüllt, wenn …">
        <div className="fo-ein-regeln" role="radiogroup" aria-label="Wann die Gruppe ausgefüllt ist">
          {REGELN.map((r) => (
            <label key={r.id} className={`fo-ein-regel${g.regel === r.id ? ' an' : ''}`}>
              <input type="radio" name={`regel-${g.id}`} checked={g.regel === r.id} onChange={() => setzen({ regel: r.id as Regel })} />
              <span>
                <strong>{r.text}</strong>
                <span className="muted small-text">{r.lang}</span>
              </span>
            </label>
          ))}
        </div>
      </Abschnitt_>
      <Abschnitt_ titel="Teil von">
        <div className="fo-ein-zeilen">
          <select
            value={g.in ?? ''}
            aria-label="Übergeordnete Gruppe"
            onChange={(e) =>
              a.aendern((p) => {
                p.gruppen = p.gruppen!.map((x) => (x.id === g.id ? { ...x, in: e.target.value || undefined } : x));
              })
            }
          >
            <option value="">– keiner Gruppe (zählt selbst als Angabe) –</option>
            {moeglich.map((x) => (
              <option key={x.id} value={x.id}>
                {name(x)}
              </option>
            ))}
          </select>
          {oben && (
            <button className="small" onClick={() => onGruppe(oben.id)}>
              Zur übergeordneten
            </button>
          )}
        </div>
      </Abschnitt_>
      {unter.length > 0 && (
        <Abschnitt_ titel="Untergruppen">
          <ul className="fo-ein-liste">
            {unter.map((u) => (
              <li key={u.id}>
                <button className="link" onClick={() => onGruppe(u.id)}>
                  {name(u)} <span className="muted small-text">({REGELN.find((r) => r.id === u.regel)?.text})</span>
                </button>
                <button className="icon" aria-label={`${name(u)} herausnehmen`} title="Aus dieser Gruppe nehmen" onClick={() => a.aendern((p) => gruppeHoch(p, u.id))}>
                  <Symbol name="schliessen" />
                </button>
              </li>
            ))}
          </ul>
        </Abschnitt_>
      )}
      <Abschnitt_ titel="Felder">
        <ul className="fo-ein-liste">
          {!felder.length && <li className="muted small-text">keine direkt – nur Untergruppen</li>}
          {felder.map((f) => (
            <li key={f.feld.schluessel}>
              <button className="link" onClick={() => onFeld(f.feld.schluessel)}>
                {f.feld.art === 'kreuz' && (
                  <>
                    <Symbol name="kaestchen" />{' '}
                  </>
                )}
                {f.titel}
              </button>
              <button className="icon" aria-label={`${f.titel} aus der Gruppe nehmen`} title="Aus der Gruppe nehmen" onClick={() => a.aendern((p) => ausGruppe(p, f.feld.schluessel))}>
                <Symbol name="schliessen" />
              </button>
            </li>
          ))}
        </ul>
      </Abschnitt_>
      <Abschnitt_ titel="Erforderlich">{editor(g.bedingung, (bedingung) => setzen({ bedingung }), alle)}</Abschnitt_>
      <button className="small danger" onClick={() => a.aendern((p) => gruppeAufloesen(p, g.id))}>
        Gruppe auflösen – {oben ? 'ihre Teile kommen in die übergeordnete' : 'Felder und Untergruppen zählen wieder einzeln'}
      </button>
    </>
  );
}

function bedingungFuer(a: Aufbau, felder: string[], b: Bedingung | undefined) {
  a.aendern((p) => {
    p.bedingungen = { ...p.bedingungen };
    for (const s of felder) {
      if (b) p.bedingungen[s] = b;
      else delete p.bedingungen[s];
    }
  });
}

function FeldEinstellungen({ a, offen, f, ab, seite, editor, onGruppe }: { a: Aufbau; offen: OffenesFormular; f: Feld; ab: Abschnitt; seite: number; editor: Editor; onGruppe: (id: string) => void }) {
  const g = gruppeVon(a.profil, f.schluessel);
  const zaehlt = a.profil.zaehlt[f.schluessel] !== false;
  const inhalt = vorschau(offen, f);
  return (
    <>
      <div className="fo-ein-was">
        <span className="marke info pille fo-ein-typ">{f.art === 'kreuz' ? 'Kästchen' : 'Textfeld'}</span>
        <strong>{feldTitel(f, a.profil)}</strong>
        <span className="muted small-text">
          Seite {seite + 1} · {abschnittTitel(ab, a.profil)} · Feldname „{f.name}“{inhalt ? ` · ${inhalt}` : ''}
        </span>
      </div>
      <HerkunftZeile a={a} eintrag={{ art: 'feld', id: f.schluessel }} />
      <Abschnitt_ titel="Titel in der Gliederung">
        <TitelFeld
          wert={a.profil.feldTitel?.[f.schluessel] ?? ''}
          vorschlag={f.beschriftung}
          label={`Feldtitel für ${f.beschriftung}`}
          onSetzen={(t) =>
            a.aendern((p) => {
              p.feldTitel = { ...p.feldTitel, [f.schluessel]: t };
            })
          }
        />
      </Abschnitt_>
      <Abschnitt_ titel="Füllstand">
        {g ? (
          <p className="small-text">
            Zählt über die Gruppe{' '}
            <button className="link" onClick={() => onGruppe(g.id)}>
              „{g.titel?.trim() || 'ohne Namen'}“
            </button>{' '}
            ({REGELN.find((r) => r.id === g.regel)?.text}).{' '}
            <button className="small" onClick={() => a.aendern((p) => ausGruppe(p, f.schluessel))}>
              Aus der Gruppe nehmen
            </button>
          </p>
        ) : (
          <Schalter
            an={zaehlt}
            label="Zählt für den Füllstand"
            onChange={(an) =>
              a.aendern((p) => {
                p.zaehlt[f.schluessel] = an;
              })
            }
          >
            Zählt für den Füllstand
          </Schalter>
        )}
      </Abschnitt_>
      <Abschnitt_ titel="Erforderlich">{editor(a.profil.bedingungen?.[f.schluessel], (b) => bedingungFuer(a, [f.schluessel], b), [f.schluessel])}</Abschnitt_>
    </>
  );
}

function Mehrfach({ a, felder, gruppen, editor, onGruppe }: { a: Aufbau; felder: { f: Feld; ab: Abschnitt }[]; gruppen: Gruppe[]; editor: Editor; onGruppe: (id: string) => void }) {
  const [regel, setRegel] = useState<Regel>('eins');
  const schluessel = felder.map((x) => x.f.schluessel);
  const ort = (s: string) => a.felderWahl.find((f) => f.feld.schluessel === s)?.ort;
  const einAbschnitt = new Set([...schluessel, ...gruppen.flatMap((g) => alleFelder(a.profil, g))].map(ort)).size === 1;
  const bedingungen = schluessel.map((s) => JSON.stringify(a.profil.bedingungen?.[s] ?? null));
  const gleich = bedingungen.every((b) => b === bedingungen[0]);
  const bilden = () => {
    let neueId = '';
    a.aendern((p) => {
      const neu = gruppeBilden(
        p,
        schluessel,
        regel,
        gruppen.map((g) => g.id),
      );
      neueId = neu.gruppen![neu.gruppen!.length - 1].id;
      return neu;
    });
    if (neueId) onGruppe(neueId);
  };
  return (
    <>
      <div className="fo-ein-was">
        <span className="marke info pille fo-ein-typ">Auswahl</span>
        <strong>
          {[felder.length && `${felder.length} ${felder.length === 1 ? 'Feld' : 'Felder'}`, gruppen.length && `${gruppen.length} ${gruppen.length === 1 ? 'Gruppe' : 'Gruppen'}`]
            .filter(Boolean)
            .join(', ')}
        </strong>
        <span className="muted small-text">{[...gruppen.map((g) => g.titel?.trim() || 'Gruppe'), ...felder.map((x) => feldTitel(x.f, a.profil))].join(', ')}</span>
      </div>
      <Abschnitt_ titel="Als eine Angabe zählen">
        {einAbschnitt ? (
          <div className="fo-ein-zeilen">
            <select value={regel} aria-label="Wann die neue Gruppe ausgefüllt ist" onChange={(e) => setRegel(e.target.value as Regel)}>
              {REGELN.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.text}
                </option>
              ))}
            </select>
            <button className="primary small" onClick={bilden}>
              <Symbol name="gruppe" /> Gruppe bilden
            </button>
          </div>
        ) : (
          <p className="muted small-text">Nur Felder und Gruppen desselben Abschnitts lassen sich gruppieren.</p>
        )}
        {gruppen.length > 0 && <p className="muted small-text">Die gewählten Gruppen werden Untergruppen der neuen.</p>}
      </Abschnitt_>
      {felder.length > 0 && (
        <Abschnitt_ titel="Füllstand">
          <div className="fo-ein-zeilen">
            <button className="small" onClick={() => a.aendern((p) => void schluessel.forEach((s) => (p.zaehlt[s] = true)))}>
              Alle zählen
            </button>
            <button className="small" onClick={() => a.aendern((p) => void schluessel.forEach((s) => (p.zaehlt[s] = false)))}>
              Keins zählt
            </button>
          </div>
        </Abschnitt_>
      )}
      {felder.length > 0 && (
        <Abschnitt_ titel="Erforderlich – für alle gewählten Felder">
          {!gleich && <p className="muted small-text">Die Felder haben unterschiedliche Bedingungen – eine neue ersetzt sie bei allen.</p>}
          {editor(gleich ? a.profil.bedingungen?.[schluessel[0]] : undefined, (b) => bedingungFuer(a, schluessel, b), schluessel)}
        </Abschnitt_>
      )}
    </>
  );
}
