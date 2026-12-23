import { anzahl } from '@core/format';
import { useMemo, useState } from 'react';
import { bedingungText, fehlendeMerkmale } from '@core/bedingung';
import { useEinrichten } from '../einrichten';
import type { Feld } from '../forma/felder';
import { abschnitte } from '../forma/felder';
import { useHervorheben } from '../markierung';
import { springeZuFeld } from '../navigation';
import type { FormularProfil } from '../profil';
import { abschnittZustand, einheitTitel, feldTitel, formularKontext, leeresProfil, profilSchluessel } from '../profil';
import type { AbschnittStand } from '../pruefliste';
import { abschnittStand, offeneAngaben } from '../pruefliste';
import { useFeldFilter, zurNaechstenOffenen } from '../pruefen';
import { useMerkmalWerte } from '../merkmalWerte';
import { useAusnahmen } from '../ausnahmenAntrag';
import { ausnahmeText } from './Ausnahme';
import type { OffenesFormular } from '../store';
import { useFormulare, useProfil, wertVon } from '../store';
import { umfangZeigen } from './Antrag';
import { EinrichtenBaum } from './Einrichten';
import { usePlausibel } from './Hinweise';
import { MerkmalWahl } from './MerkmalWahl';
import { Balken } from '@core/ui/Balken';
import { Karte } from '@core/ui/Karte';
import { Symbol } from '@core/ui/Symbol';
import { Ungespeichert } from './Ungespeichert';

interface Punkt extends AbschnittStand {
  geaendert: boolean;
}

const schluesselVon = (felder: Feld[]) => felder.map((f) => f.schluessel);

/**
 * Gliederung des offenen Formulars: Seiten und Abschnitte mit Füllstand – ein Klick springt hin, Zeigen hebt die
 * Felder im Formular hervor, aufgeklappt erscheinen die einzelnen Angaben. Steht als eigener Bereich am Formular
 * (nicht in der Navigation). Im Einrichten-Modus (Werkzeugleiste) zeigt sie den Aufbau als Baum zum Auswählen.
 */
export function Gliederung({ offen }: { offen: OffenesFormular }) {
  const schluessel = profilSchluessel(offen.formular, offen.name);
  const wirksames = useProfil(schluessel);
  const { setGliederungOffen } = useFormulare.getState();
  const profil: FormularProfil = useMemo(() => ({ ...leeresProfil(), ...wirksames }), [wirksames]);
  const anpassen = useEinrichten((s) => s.aktiv);
  const [offeneAbschnitte, setOffeneAbschnitte] = useState<Set<string>>(() => new Set());
  const merkmalWerte = useMerkmalWerte(offen);
  const hervor = useHervorheben();
  const ausnahmen = useAusnahmen(offen);
  const k = useMemo(() => formularKontext(merkmalWerte, offen.felder.flat(), (f) => wertVon(offen, f), ausnahmen), [merkmalWerte, offen, ausnahmen]);

  const seiten = useMemo(
    () =>
      offen.felder.map((felder, i) => ({
        i,
        punkte: abschnitte(felder).map((a): Punkt => ({
          ...abschnittStand(a, profil, k, (f) => wertVon(offen, f)),
          geaendert: a.felder.some((f) => f.schluessel in offen.aenderungen),
        })),
      })),
    [offen, profil, k],
  );

  // Namen der Felder für die Beschreibung von Bedingungen
  const name = useMemo(() => {
    const nach = new Map(offen.felder.flat().map((f) => [f.schluessel, f]));
    return (x: string) => (nach.has(x) ? { titel: feldTitel(nach.get(x)!, profil), kreuz: nach.get(x)!.art === 'kreuz' } : undefined);
  }, [offen.felder, profil]);

  // Bedingungen, deren Antragsmerkmal im Projekt noch fehlt
  const fehlend = [
    ...new Set(
      [...Object.values(profil.abschnitte).map((a) => a.bedingung), ...(profil.gruppen ?? []).map((g) => g.bedingung), ...Object.values(profil.bedingungen ?? {})].flatMap((b) =>
        fehlendeMerkmale(b, merkmalWerte),
      ),
    ),
  ];

  const sichtbare = seiten.flatMap((s) => s.punkte.filter((p) => p.sichtbar && p.erforderlich));
  const gesamt = sichtbare.reduce((n, p) => n + p.gesamt, 0);
  const gefuellt = sichtbare.reduce((n, p) => n + p.gefuellt, 0);
  // ungeklärte Angaben zählen wie erforderliche – kein voller Balken, solange etwas ungeklärt ist
  const ungeklaert = sichtbare.reduce((n, p) => n + p.offen, 0);
  // im Antrag bewusst ausgenommene Angaben (zählen nicht)
  const ausgenommen = sichtbare.reduce((n, p) => n + p.ausgenommen, 0);
  // Prüfliste: fehlende Pflichtangaben und ungeklärte (hängen an Antragsmerkmalen)
  const liste = useMemo(() => offeneAngaben(offen.felder, profil, k, (f) => wertVon(offen, f)), [offen, profil, k]);
  const fehlen = liste.filter((x) => !x.ungeklaert).length;
  // Hinweise: Widersprüche (U-04) und Abweichungen von den Antragsmerkmalen (U-05)
  const hinweise = usePlausibel(offen);
  const zeigeOffene = () => {
    useFormulare.getState().setAnsicht('felder');
    useFeldFilter.getState().setFilter('offen');
  };

  const umschalten = (id: string) =>
    setOffeneAbschnitte((s) => {
      const neu = new Set(s);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });

  return (
    <Karte
      className={`fo-gliederung${anpassen ? ' anpassen' : ''}`}
      titel="Inhalt des Formulars"
      buendig
      aktionen={
        anpassen ? (
          // Einrichten: der Baum lässt sich einklappen (Werkzeugleiste „Gliederung“ zeigt ihn wieder) – Platz für das Papier
          <button
            className="icon"
            title="Aufbau ausblenden – „Gliederung“ in der Werkzeugleiste zeigt ihn wieder"
            aria-label="Aufbau ausblenden"
            onClick={() => useEinrichten.getState().setBaumOffen(false)}
          >
            <Symbol name="schliessen" />
          </button>
        ) : (
          <button className="icon" title="Gliederung ausblenden" aria-label="Gliederung ausblenden" onClick={() => setGliederungOffen(false)}>
            <Symbol name="schliessen" />
          </button>
        )
      }
    >
      <nav className="fo-gl" aria-label="Gliederung">
        <div className="fo-gl-kopf">
          <strong className="kuerzen" title={offen.name}>{offen.name}</strong>
          <div className="fo-gl-fortschritt" title="Ausgefüllte Angaben in den angezeigten Abschnitten">
            <Balken wert={gesamt ? gefuellt / gesamt : 0} name="Ausgefüllte Angaben" />
            {gefuellt} von {gesamt}
            {ungeklaert > 0 && (
              <span className="marke warnung fo-gl-offen" title="Diese Angaben hängen an Antragsmerkmalen, die noch nicht festgelegt sind – sie zählen wie erforderliche Angaben.">
                {ungeklaert} ungeklärt
              </span>
            )}
          </div>
        </div>

        {!anpassen && (
          <div className="fo-gl-pruefliste" role="group" aria-label="Prüfliste">
            {liste.length || hinweise.length || ausgenommen ? (
              <button
                className="fo-gl-pruef-zahl"
                title={`Was fehlt noch? – offene Angaben, Hinweise und ausgenommene Angaben in der Feldansicht zeigen${ausgenommen ? `. ${ausgenommen} ausgenommen: Pflichtangaben, auf die die Behörde verzichtet – sie zählen nicht` : ''}`}
                onClick={zeigeOffene}
              >
                {(liste.length > 0 || hinweise.length > 0) && `${fehlen} offen`}
                {liste.length > fehlen && <span className="marke warnung fo-gl-offen">{liste.length - fehlen} ungeklärt</span>}
                {hinweise.length > 0 && (
                  <span className={`marke pille fo-gl-hinweise ${hinweise.some((h) => h.art === 'fehler') ? 'fehler' : 'warnung'}`}>{anzahl(hinweise.length, 'Hinweis', 'Hinweise')}</span>
                )}
                {ausgenommen > 0 && <span className="marke info fo-gl-ausgenommen">{ausgenommen} ausgenommen</span>}
              </button>
            ) : null}
            {liste.length > 0 && (
              <button className="small" title="Zur nächsten offenen Angabe springen (F8)" onClick={() => zurNaechstenOffenen()}>
                Nächste offene Angabe
              </button>
            )}
            {!liste.length && <span className="muted small-text">Nach den Vorgaben der App keine offenen Angaben</span>}
          </div>
        )}

        {fehlend.length > 0 && (
          <div className="fo-gl-merkmal">
            <span>
              Für die Bedingungen dieses Formulars fehlt {offen.projekt ? 'im Projekt' : 'für diese Datei'}: <strong>{fehlend.join(', ')}</strong>
            </span>
            <MerkmalWahl offen={offen} namen={fehlend} />
            {offen.projekt && (
              <button className="small" onClick={umfangZeigen}>
                Alle Antragsmerkmale
              </button>
            )}
          </div>
        )}

        {anpassen && <EinrichtenBaum offen={offen} />}

        {!anpassen &&
          seiten.map((s) => {
            const punkte = s.punkte.filter((p) => p.sichtbar);
            return (
              <div key={s.i} className="fo-gl-gruppe">
                <button className="fo-gl-seite" onClick={() => document.querySelector(`[data-seite="${s.i}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
                  Seite {s.i + 1}
                </button>
                {punkte.map((p) => (
                  <div key={p.id} className={`fo-gl-punkt${p.erforderlich ? '' : ' entfaellt'}`}>
                    <div className="fo-gl-zeile">
                      <button
                        className="fo-gl-abschnitt"
                        title={
                          p.erforderlich
                            ? p.titel
                            : profil.abschnitte[p.id]?.bedingung && abschnittZustand(p.abschnitt, profil, k) === 'nein'
                              ? `${p.titel} – entfällt: nur wenn ${bedingungText(profil.abschnitte[p.id]?.bedingung, name)}`
                              : `${p.titel} – entfällt: keine der Angaben ist erforderlich`
                        }
                        onClick={() => springeZuFeld(p.abschnitt.felder[0].schluessel)}
                        {...hervor({ felder: schluesselVon(p.abschnitt.felder) })}
                      >
                        <span className="fo-gl-titel kuerzen">{p.titel}</span>
                        {p.geaendert && <Ungespeichert />}
                        {!p.erforderlich ? (
                          <span className="marke fo-gl-entfaellt">entfällt</span>
                        ) : p.freiwillig ? (
                          <span className="marke fo-gl-freiwillig" title="Zählt nicht für den Füllstand (freiwillig oder von der Behörde auszufüllen)">
                            freiwillig
                          </span>
                        ) : (
                          <>
                            <Zahl punkt={p} />
                            {hinweise.some((h) => h.abschnitt === p.id) && (
                              <span
                                className={`marke pille fo-gl-hinweise ${hinweise.some((h) => h.abschnitt === p.id && h.art === 'fehler') ? 'fehler' : 'warnung'}`}
                                role="img"
                                aria-label="Hinweise"
                                title={hinweise
                                  .filter((h) => h.abschnitt === p.id)
                                  .map((h) => h.text)
                                  .join('\n')}
                              >
                                <Symbol name="warnung" />
                              </span>
                            )}
                            {p.offen > 0 && (
                              <span className="marke warnung fo-gl-offen" title={`${p.offen} ungeklärt – hängt ab von: ${p.fehlend.join(', ')} (nicht festgelegt)`}>
                                {p.abschnittOffen && p.offen === p.gesamt - p.gefuellt ? 'ungeklärt' : `${p.offen} ungeklärt`}
                              </span>
                            )}
                          </>
                        )}
                      </button>
                      {p.einheiten.length > 1 ? (
                        <button
                          className="icon fo-gl-auf"
                          aria-expanded={offeneAbschnitte.has(p.id)}
                          aria-label={`Angaben in ${p.titel}`}
                          title={offeneAbschnitte.has(p.id) ? 'Angaben zuklappen' : 'Angaben zeigen'}
                          onClick={() => umschalten(p.id)}
                        >
                          <Symbol name={offeneAbschnitte.has(p.id) ? 'pfeilUnten' : 'pfeilRechts'} />
                        </button>
                      ) : (
                        <span className="fo-gl-auf" />
                      )}
                    </div>
                    {offeneAbschnitte.has(p.id) && p.einheiten.length > 1 && (
                      <div className="fo-gl-unter">
                        {p.einheiten.map(({ einheit: e, voll }) => {
                          const titel = einheitTitel(e, profil);
                          const weg = !p.erforderlich || !!e.entfaellt;
                          const aus = !weg ? e.ausgenommen : undefined;
                          const ungeklaert = !weg && !aus && !voll && (p.abschnittOffen || !!e.offen);
                          return (
                            <button
                              key={e.id}
                              className={`fo-gl-einheit${weg ? ' entfaellt' : ''}${ungeklaert ? ' offen' : ''}${aus ? ' ausgenommen' : ''}`}
                              title={
                                weg
                                  ? `${titel} – entfällt (Bedingung trifft nicht zu)`
                                  : aus
                                    ? `${titel} – ${ausnahmeText(aus)}`
                                    : ungeklaert
                                      ? `${titel} – ungeklärt, hängt ab von: ${(e.fehlend ?? p.fehlend).join(', ')}`
                                      : titel
                              }
                              onClick={() => springeZuFeld(e.felder[0].schluessel)}
                              {...hervor({ felder: schluesselVon(e.felder) })}
                            >
                              <span className="fo-gl-titel kuerzen">{titel}</span>
                              {weg ? (
                                <span className="marke fo-gl-entfaellt">entfällt</span>
                              ) : aus ? (
                                <span className="marke info fo-gl-ausgenommen">ausgenommen</span>
                              ) : ungeklaert ? (
                                <span className="marke warnung fo-gl-offen">ungeklärt</span>
                              ) : (
                                <span className={`fo-gl-status${voll ? ' voll' : ''}`} role="img" aria-label={voll ? 'ausgefüllt' : 'nicht ausgefüllt'}>
                                  {voll && <Symbol name="haken" />}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
      </nav>
    </Karte>
  );
}

/** Füllstand eines Abschnitts: „2/5“ bzw. ✓ (ausgenommene Angaben nur im Tooltip; sind es alle: „ausgenommen“) */
function Zahl({ punkt: p }: { punkt: Punkt }) {
  if (!p.gesamt)
    return p.ausgenommen ? (
      <span className="marke info fo-gl-ausgenommen" title="Alle Angaben dieses Abschnitts sind im Antrag bewusst ausgenommen">
        ausgenommen
      </span>
    ) : null;
  const voll = p.gefuellt === p.gesamt;
  const zusatz = p.ausgenommen ? ` · ${p.ausgenommen} bewusst ausgenommen` : '';
  return (
    <span
      className={`marke pille fo-gl-zahl${voll ? ' ok' : ''}`}
      role={voll ? 'img' : undefined}
      aria-label={voll ? 'vollständig ausgefüllt' : undefined}
      title={`${p.gefuellt} von ${p.gesamt} Angaben ausgefüllt${zusatz}`}
    >
      {voll ? <Symbol name="haken" /> : `${p.gefuellt}/${p.gesamt}`}
    </span>
  );
}
