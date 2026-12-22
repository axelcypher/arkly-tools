import { Auswahlkarten } from '@core/ui/Auswahlkarte';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { anzahl } from '@core/format';
import { usePfadWert } from '@core/einstellungen/pfade';
import { PfadeVerweis } from '@core/ui/Einstellungen';
import { Flaeche, Karte } from '@core/ui/Karte';
import { NumberField, TextField } from '@core/ui/fields';
import type { DxfStil, KatasterPlan, VorlageInfo } from '../kataster/kataster';
import { ausschnitt, karteVon, planDateiname, planFehler, VORGABE_BESCHRIFTUNG } from '../kataster/kataster';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { ANTRAGSORDNER_EINSTELLUNG, antragsordner, useKataster } from '../kataster/katasterStore';
import { tauriQgis } from '../kataster/qgis';
import { hatDateisystem } from '../dateisystem';

/** Abschnitt der Karte „Katasterpläne“ (Karte mit `abschnitte`): Überschrift h2, rechts daneben Knöpfe */
function Abschnitt({ titel, text, children, kopf }: { titel: string; text?: ReactNode; children: ReactNode; kopf?: ReactNode }) {
  return (
    <section className="ka-abschnitt">
      {kopf ? (
        <div className="section-head">
          <h2>{titel}</h2>
          {kopf}
        </div>
      ) : (
        <h2>{titel}</h2>
      )}
      {text && <p className="muted small-text">{text}</p>}
      {children}
    </section>
  );
}

const STIL: { id: DxfStil; text: string }[] = [
  { id: 'symbollayer', text: 'je Symbolebene (wie in QGIS)' },
  { id: 'objekt', text: 'je Objekt' },
  { id: 'ohne', text: 'ohne Symbolik (nur Geometrie)' },
];

/** Auswahl mit den Werten der Vorlage; ein gespeicherter Wert, den es dort nicht gibt, bleibt sichtbar (markiert) */
function Wahl({ wert, werte, leer, label, onChange }: { wert: string; werte: string[]; leer?: string; label: string; onChange: (v: string) => void }) {
  const alle = wert && !werte.includes(wert) ? [...werte, wert] : werte;
  return (
    <select value={wert} aria-label={label} onChange={(e) => onChange(e.target.value)} className={wert && !werte.includes(wert) && werte.length ? 'feld-fehler' : undefined}>
      {leer !== undefined && <option value="">{leer}</option>}
      {alle.map((w) => (
        <option key={w} value={w}>
          {w}
          {!werte.includes(w) && werte.length ? ' (nicht in der Vorlage)' : ''}
        </option>
      ))}
    </select>
  );
}

function PlanKarte({ plan, info, erster, letzter }: { plan: KatasterPlan; info: VorlageInfo | null; erster: boolean; letzter: boolean }) {
  const { planAendern, planEntfernen, planVerschieben } = useKataster.getState();
  const setzen = (patch: Partial<KatasterPlan>) => void planAendern(plan.id, patch);
  // die Pläne gelten für alle im Büro (gemeinsamer Konfigurationsordner) – vor dem Entfernen nachfragen
  const entfernen = async () => {
    if (await bestaetigen(`„${plan.name}“ entfernen?`, 'Der Plan fehlt danach im Export-Dialog – für alle, die diese Einstellungen gemeinsam nutzen.', 'Entfernen', true)) await planEntfernen(plan.id);
  };
  const layout = info?.layouts.find((l) => l.name === plan.layout);
  const karte = info ? karteVon(info, plan) : null;
  const fehler = planFehler(plan, info);
  const zeigt = karte && karte.breite > 0 ? ausschnitt(karte, plan.massstab) : null;
  const m = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  return (
    <div className={`ka-plan${plan.aktiv ? '' : ' inaktiv'}`}>
      <div className="ka-plan-kopf">
        <label className="toggle" title="Im Export-Dialog vorgewählt">
          <input type="checkbox" checked={plan.aktiv} aria-label={`${plan.name} im Export vorwählen`} onChange={(e) => setzen({ aktiv: e.target.checked })} />
        </label>
        <span className={plan.art === 'dxf' ? 'marke info' : 'marke'}>{plan.art.toUpperCase()}</span>
        <span className="ka-name">
          <TextField value={plan.name} onChange={(v) => setzen({ name: v.trim() || plan.name })} label="Name des Plans" />
        </span>
        <button className="icon" disabled={erster} title="Nach oben" aria-label={`${plan.name} nach oben`} onClick={() => void planVerschieben(plan.id, -1)}>
          <Symbol name="nachOben" />
        </button>
        <button className="icon" disabled={letzter} title="Nach unten" aria-label={`${plan.name} nach unten`} onClick={() => void planVerschieben(plan.id, 1)}>
          <Symbol name="nachUnten" />
        </button>
        <button className="icon" title="Plan entfernen" aria-label={`${plan.name} entfernen`} onClick={() => void entfernen()}>
          <Symbol name="muell" />
        </button>
      </div>
      <div className="feldraster ka-felder">
        {plan.art === 'pdf' && (
          <>
            <label>
              <span className="field-label">Layout</span>
              <Wahl wert={plan.layout} werte={info?.layouts.map((l) => l.name) ?? []} leer="– bitte wählen –" label="Layout" onChange={(v) => setzen({ layout: v, karte: '' })} />
            </label>
            <label>
              <span className="field-label">Kartenobjekt</span>
              <Wahl wert={plan.karte} werte={(layout?.karten.map((k) => k.id) ?? []).filter(Boolean)} leer="das erste" label="Kartenobjekt" onChange={(v) => setzen({ karte: v })} />
            </label>
          </>
        )}
        <label>
          <span className="field-label">Kartenthema</span>
          <Wahl wert={plan.thema} werte={info?.themen ?? []} leer="sichtbare Layer" label="Kartenthema" onChange={(v) => setzen({ thema: v })} />
        </label>
        <label>
          <span className="field-label">{plan.art === 'pdf' ? 'Maßstab 1 :' : 'Symbolmaßstab 1 :'}</span>
          <NumberField value={plan.massstab} digits={0} min={1} max={1000000} label="Maßstab" onChange={(v) => v && setzen({ massstab: v })} />
        </label>
        <label>
          <span className="field-label">Ausschnitt Breite (m)</span>
          <NumberField
            value={plan.breite}
            digits={0}
            min={1}
            max={100000}
            allowEmpty
            placeholder={zeigt ? m(zeigt.breite) : plan.art === 'dxf' ? 'Pflicht' : 'aus Maßstab'}
            label="Breite des Ausschnitts"
            onChange={(v) => setzen({ breite: v })}
          />
        </label>
        <label>
          <span className="field-label">Höhe (m)</span>
          <NumberField
            value={plan.hoehe}
            digits={0}
            min={1}
            max={100000}
            allowEmpty
            placeholder={zeigt ? m(zeigt.hoehe) : plan.art === 'dxf' ? 'Pflicht' : 'aus Maßstab'}
            label="Höhe des Ausschnitts"
            onChange={(v) => setzen({ hoehe: v })}
          />
        </label>
        {plan.art === 'pdf' ? (
          <label>
            <span className="field-label">Auflösung (dpi)</span>
            <NumberField value={plan.dpi} digits={0} min={72} max={1200} label="Auflösung" onChange={(v) => v && setzen({ dpi: v })} />
          </label>
        ) : (
          <>
            <label className="feldraster-zwei">
              <span className="field-label">Stil (Symbolik)</span>
              <select value={plan.stil} aria-label="Stil" onChange={(e) => setzen({ stil: e.target.value as DxfStil })}>
                {STIL.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.text}
                  </option>
                ))}
              </select>
            </label>
            {/* zwei Spalten: in einer Spalte von 160px bräche der Text um */}
            <label className="toggle feldraster-zwei">
              <input type="checkbox" checked={plan.beschriftungen} onChange={(e) => setzen({ beschriftungen: e.target.checked })} />
              <span>Beschriftungen der Layer</span>
            </label>
          </>
        )}
        {/* DXF hat kein Layout – die Beschriftung hätte keine Wirkung */}
        {plan.art === 'pdf' && (
          <label className="feldraster-breit">
            <span className="field-label">
              Beschriftung <code>[% @plan_beschriftung %]</code> – Platzhalter wie im Dateinamen
            </span>
            <TextField value={plan.beschriftung} onChange={(v) => setzen({ beschriftung: v })} label="Beschriftung" placeholder={VORGABE_BESCHRIFTUNG} />
          </label>
        )}
      </div>
      {plan.art === 'pdf' && zeigt && !(plan.breite && plan.hoehe) && (
        <p className="muted small-text">
          Das Kartenobjekt ({m(karte!.breite)} × {m(karte!.hoehe)} mm) zeigt bei 1:{plan.massstab.toLocaleString('de-DE')} einen Ausschnitt von {m(zeigt.breite)} × {m(zeigt.hoehe)} m um die
          Projektadresse.
        </p>
      )}
      {plan.art === 'pdf' && !!(plan.breite && plan.hoehe) && <p className="muted small-text">Mit Breite und Höhe ergibt sich der Maßstab aus dem Ausschnitt – die Maßstabsangabe gilt dann nicht.</p>}
      {fehler.map((f) => (
        <p key={f} className="warning small-text">
          {f}
        </p>
      ))}
    </div>
  );
}

/**
 * Katasterpläne: QGIS-Vorlage (gemeinsam für alle Projekte), Pfad zu qgis_process (je Rechner), Ablage und die
 * Pläne (Layouts bzw. Kartenthemen der Vorlage, Maßstab, Ausschnitt, Stil, Beschriftung).
 */
export function KatasterEinstellungen() {
  const e = useKataster((s) => s.einstellungen);
  const programm = useKataster((s) => s.programm);
  const vi = useKataster((s) => s.vorlageInfo);
  const ladeFehler = useKataster((s) => s.ladeFehler);
  const speicherFehler = useKataster((s) => s.speicherFehler);
  const { aendern, vorlageWaehlen, vorlageInfoLaden, programmSetzen, programmSuchen, planHinzufuegen, vorgabenWiederherstellen } = useKataster.getState();
  const [gefunden, setGefunden] = useState<string[] | null>(null);
  // Desktop-App (Zugriff auf Dateien und Programme) – oder ein Ersatz für QGIS (Tests)
  const eigenerZugriff = useKataster((s) => s.qgis !== tauriQgis);
  const desktop = hatDateisystem() || eigenerZugriff;
  useEffect(() => {
    void useKataster.getState().laden();
  }, []);
  const info = vi?.info ?? null;
  // ersetzt alle Pläne in den gemeinsamen Einstellungen des Büros – nur nach Rückfrage
  const vorgaben = async () => {
    if (
      await bestaetigen(
        'Standardpläne wiederherstellen?',
        'Die vier Standardpläne ersetzen alle eingerichteten Pläne; eigene Pläne und Änderungen entfallen – für alle, die diese Einstellungen gemeinsam nutzen.',
        'Wiederherstellen',
        true,
      )
    )
      await vorgabenWiederherstellen();
  };
  const beispiel = planDateiname(e.dateiname, { name: 'Katasterplan A4', art: 'pdf' }, { kuerzel: 'BS9', art: 'BAUA', datum: new Date() });
  // Antragsordner aus „Pfade und Benennung“ (gemeinsam mit PERMIO)
  const antragsWert = usePfadWert(ANTRAGSORDNER_EINSTELLUNG);

  return (
    <Flaeche>
      <Karte als="main" ariaLabel="Katasterpläne" abschnitte className="po-kataster">
        <section>
          <h2>Katasterpläne</h2>
          {[ladeFehler, speicherFehler].map(
            (f, i) =>
              f && (
                <p key={i} className="meldung fehler" role="alert">
                  {f}
                </p>
              ),
          )}
          <p>Exportiert wird je Projekt auf der Startseite: Rechtsklick auf das Projekt → „Katasterpläne …“.</p>
          <p className="muted small-text">
            Katasterpläne (PDF aus Layouts) und DXF-Pläne (Vektorlayer eines Kartenthemas) kommen aus einem QGIS-Projekt als Vorlage – mit den Diensten (WMS/WFS) und Layouts des Büros. QGIS läuft
            dafür unsichtbar im Hintergrund (<code>qgis_process</code>, ab QGIS 3.28). Der Plan wird um die Koordinaten der Projektadresse gelegt (EPSG:25832). Beim ersten Export wird die Vorlage in
            die Projektdatei (.oap) übernommen und danach von dort verwendet; „Vorlage aktualisieren“ im Export-Dialog holt die aktuelle Fassung.
          </p>
          <p className="muted small-text">
            Die Pläne sind eine Arbeits- und Planungsgrundlage, kein amtlicher Auszug aus dem Liegenschaftskataster. Für den Bauantrag bleibt der amtlich beglaubigte Auszug aus der Flurkarte (§ 2
            BauPrüfVO NRW) bzw. der amtliche Lageplan (§ 3 Abs. 3 BauPrüfVO NRW) nötig.
          </p>
          {!desktop && <p className="warning small-text">Der Export braucht die Desktop-App (QGIS läuft auf diesem Rechner).</p>}
        </section>

        <Abschnitt
          titel="QGIS-Vorlage"
          text={
            <>
              Planköpfe: Projektvariablen <code>@project_title</code> (Vorhaben), <code>@project_identifier</code> (Projektcode), <code>@project_street</code>, <code>@project_city</code>,{' '}
              <code>@project_zip_code</code>; je Plan zusätzlich <code>@plan_name</code>, <code>@plan_massstab</code>, <code>@plan_datum</code> und <code>@plan_beschriftung</code>.
            </>
          }
        >
          <div className="ka-zeile">
            <span className="ka-pfad kuerzen" title={e.vorlage}>
              {e.vorlage || <span className="muted">Keine Vorlage gewählt</span>}
            </span>
            <button className="small" disabled={!desktop} title={desktop ? undefined : 'Nur in der Desktop-App'} onClick={() => void vorlageWaehlen()}>
              <Symbol name="ordner" /> Wählen …
            </button>
            {e.vorlage && (
              <button className="small" disabled={!desktop} title={desktop ? 'Vorlage neu einlesen (nach Änderungen in QGIS)' : 'Nur in der Desktop-App'} onClick={() => void vorlageInfoLaden()}>
                Neu einlesen
              </button>
            )}
          </div>
          {vi?.fehler && <p className="warning small-text">Vorlage nicht lesbar: {vi.fehler}</p>}
          {info && (
            <p className="muted small-text">
              {anzahl(info.layouts.length, 'Layout', 'Layouts')}
              {info.layouts.length ? ` (${info.layouts.map((l) => l.name).join(', ')})` : ''} · {anzahl(info.themen.length, 'Kartenthema', 'Kartenthemen')}
              {info.themen.length ? ` (${info.themen.join(', ')})` : ''}
            </p>
          )}
        </Abschnitt>

        <Abschnitt titel="QGIS auf diesem Rechner" text="Pfad zu qgis_process – unter Windows z. B. C:\Program Files\QGIS 3.40\bin\qgis_process-qgis-ltr.bat. Gilt nur für diesen Rechner.">
          <div className="ka-zeile">
            <span className="ka-name">
              <TextField value={programm} onChange={programmSetzen} label="Pfad zu qgis_process" placeholder="qgis_process-qgis-ltr.bat" />
            </span>
            <button
              className="small"
              disabled={!desktop}
              title={desktop ? undefined : 'Nur in der Desktop-App'}
              onClick={() =>
                void programmSuchen()
                  .then(setGefunden)
                  .catch(() => setGefunden([]))
              }
            >
              <Symbol name="suche" /> Suchen
            </button>
          </div>
          {gefunden && !gefunden.length && <p className="warning small-text">QGIS wurde in den üblichen Installationsordnern nicht gefunden – bitte den Pfad eintragen.</p>}
          {gefunden && gefunden.length > 0 && (
            <ul className="einst-ordnerliste" aria-label="Gefundene Installationen von QGIS">
              {gefunden.map((g) => (
                <li key={g}>
                  <code title={g}>{g}</code>
                  <button className="small" aria-current={g === programm || undefined} onClick={() => g !== programm && programmSetzen(g)}>
                    {g === programm ? 'Gewählt' : 'Verwenden'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Abschnitt>

        <Abschnitt
          titel="Ablage"
          text={
            <>
              Beispiel: <strong>{beispiel}</strong> – Platzhalter wie in allen Apps, zum Anklicken unter den Feldern.
            </>
          }
        >
          <Auswahlkarten
            name="Ablage der Katasterpläne"
            wert={e.ziel}
            aendern={(ziel) => void aendern({ ziel })}
            optionen={[
              { wert: 'pfad', titel: 'Ordner im Projektordner', text: <code>{e.zielpfad}</code> },
              {
                wert: 'antrag',
                titel: 'Ordner des aktiven Antrags',
                text: (
                  <>
                    im Antragsordner (z. B. <code>{antragsordner(String(antragsWert))}/BAUA 2</code>) – der Antrag aus der Projektdatei, gepflegt in PERMIO (Formulare)
                  </>
                ),
              },
            ]}
          />
          <p className="small-text">
            Dateiname: <code>{e.dateiname}</code>
          </p>
          <PfadeVerweis
            fokus="ablage.kataster.zielpfad"
            erklaerung="Ordner und Dateiname der Katasterpläne sowie der Antragsordner stehen in den Einstellungen aller Apps, Seite „Pfade und Benennung“."
          />
        </Abschnitt>

        <Abschnitt
          titel="Pläne"
          kopf={
            <span className="ka-knoepfe">
              <button className="small" onClick={() => void planHinzufuegen('pdf')}>
                <Symbol name="plus" /> PDF
              </button>
              <button className="small" onClick={() => void planHinzufuegen('dxf')}>
                <Symbol name="plus" /> DXF
              </button>
              <button className="small" title="Die vier Standardpläne wiederherstellen (eigene Pläne entfallen)" onClick={() => void vorgaben()}>
                Vorgaben …
              </button>
            </span>
          }
          text="PDF: Layout der Vorlage, das Kartenobjekt wird auf die Projektadresse gesetzt. DXF: die sichtbaren Vektorlayer des Kartenthemas im Ausschnitt um die Projektadresse (WMS-Rasterlayer entfallen)."
        >
          {!e.plaene.length && <p className="muted small-text">Keine Pläne eingerichtet.</p>}
          {e.plaene.map((p, i) => (
            <PlanKarte key={p.id} plan={p} info={info} erster={i === 0} letzter={i === e.plaene.length - 1} />
          ))}
        </Abschnitt>
      </Karte>
    </Flaeche>
  );
}
