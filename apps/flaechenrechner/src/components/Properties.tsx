import { useDeferredValue, useMemo } from 'react';
import { computeProject, computeStorey, effektiveWofl, raumBodenVersatz, raumUmAbzug, unterbau } from '@core/calc';
import { anzahl, fmt2, parseNum } from '@core/format';
import { isSelfIntersecting, perimeter } from '@core/geometry';
import type { AbzugArt, Nutzungsgruppe, OutlineShape, Raumumschliessung, RoomShape, Shape, WoflKategorie } from '@core/model';
import { istDachgeschoss, istKellergeschoss, shapeArea, storeyElevations } from '@core/model';
import { ABZUG_ARTEN, AUSSERHALB_BGF_HINWEIS, NUTZUNGSGRUPPEN, UMSCHLIESSUNG, WOFL_HINWEIS, WOFL_KATEGORIEN, raumNutzung, woflFaktor, woflHinweis } from '@core/norms';
import { flaechenText, mapShape, mapStorey, useActiveStorey, useEditor, useSelectedShape, useSelectedShapes } from '../store/store';
import { BackgroundPanel } from './BackgroundPanel';
import { Pruefliste } from './Pruefliste';
import { katalogAnwenden, katalogEintrag, nutzungSetzen, useKatalog, wohnungNormalisieren } from '../core/katalog';
import { wohnungenImProjekt } from '../core/geschosse';
import { raumAufUmriss } from '@core/pruefung';
import { gruppeAusNutzungsart } from '@core/norms';
import { raumHoehenAnteile } from '@core/hoehenlinien';
import { naeherungsVermerk, umrissAusRaeumen } from '../core/umriss';
import { geschossDarunter, umrisseUebernehmen } from '../core/geschosse';
import { createOutline } from '@core/model';
import { frageText } from '@core/ui/Rueckfrage';
import { doppelteNummern, nummernAb, raeumeNeuNummerieren, raumNummernPraefix } from '../core/geschosse';
import type { NummerReihenfolge } from '../core/geschosse';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { RoofEditor } from './RoofEditor';
import { Field, NumberField, TextField } from '@core/ui/fields';
import { EntfernenKnopf } from '@core/ui/EntfernenKnopf';
import { HilfeKnopf } from '@core/ui/Nachschlagewerk';
import { abzugSetzen } from '../core/abzug';
import { wohnflaecheVorschlagen } from '../core/woflVorschlag';
import { RaumUmschliessungWahl } from './RaumUmschliessungWahl';
import { FlaechenSpalte, Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { useLokal } from '@core/platform/lokal';

/** Rechte Seitenspalte: oben die Karte der Auswahl bzw. des Geschosses, darunter die Auswertung. */
export function Properties() {
  const shape = useSelectedShape();
  const auswahl = useSelectedShapes();
  return (
    <BreitenLeiste
      seite="rechts"
      schluessel="flaechenrechner:breite:rechts"
      vorgabe={typeof window !== 'undefined' && window.innerWidth <= 1280 ? 270 : 310}
      min={220}
      max={520}
      titel="Breite der Eigenschaften"
      mitteMin={320}
    >
      <FlaechenSpalte className="qu-eigenschaften">
        {auswahl.length > 1 ? (
          <MultiProperties key={auswahl.map((s) => s.id).join('|')} shapes={auswahl} />
        ) : shape ? (
          <ShapeProperties key={shape.id} shape={shape} />
        ) : (
          <StoreyProperties />
        )}
        <Summary />
      </FlaechenSpalte>
    </BreitenLeiste>
  );
}

function ShapeProperties({ shape }: { shape: Shape }) {
  const storey = useActiveStorey();
  const project = useEditor((s) => s.project);
  const st = useEditor.getState();
  const upd = (fn: (s: Shape) => Shape) => st.update((p) => mapShape(p, storey.id, shape.id, fn), shape.kind === 'room' ? 'Raum ändern' : 'BGF-Umriss ändern');

  const area = shapeArea(shape);
  const selfX = isSelfIntersecting(shape.points);
  // S-Umriss ohne obere Begrenzung (weder Körperhöhe noch „überdeckt“): Pflichtangabe offen
  const sOffen = shape.kind === 'outline' && shape.umschliessung === 'S' && !shape.subtract && shape.hoehe === undefined && !shape.ueberdeckt;
  // gesetzte Werte unter „Weitere Angaben“ (in der eingeklappten Zeile sichtbar)
  const weitere = [
    shape.versatz ? `${shape.kind === 'room' ? 'Höhenlage' : 'Versatz'} ${fmt2(shape.versatz)} m` : '',
    shape.kind === 'room' && shape.putzabzug ? `Putzabzug ${fmt2(shape.putzabzug).replace(',00', '')} %` : '',
    shape.bemerkung ? 'Bemerkung' : '',
  ].filter(Boolean);

  return (
    <Karte
      className="qu-auswahl"
      titel={shape.kind === 'outline' ? 'BGF-Umriss' : 'Raum'}
      hilfe={<HilfeKnopf thema={shape.kind === 'outline' ? ['bgf', 'bri', 'splitlevel'] : ['nrf', 'nuf', 'wofl', 'splitlevel']} titel={shape.kind === 'outline' ? 'BGF-Umriss' : 'Raum'} />}
      aktionen={
        <button
          className="small danger"
          onClick={() => {
            st.update((p) => mapStorey(p, storey.id, (s) => ({ ...s, shapes: s.shapes.filter((x) => x.id !== shape.id) })), shape.kind === 'room' ? 'Raum löschen' : 'BGF-Umriss löschen');
            st.select(null);
          }}
        >
          Löschen
        </button>
      }
    >
      <div className="metric-row">
        <div className="metric">
          <span>Fläche</span>
          <strong>
            {shape.subtract ? '−' : ''}
            {fmt2(area)} m²
          </strong>
        </div>
        <div className="metric">
          <span>Umfang</span>
          <strong>{fmt2(perimeter(shape.points))} m</strong>
        </div>
      </div>
      {selfX && <p className="warning">Das Polygon überschneidet sich selbst – die Fläche ist so nicht korrekt.</p>}
      {shape.kind === 'room' && !shape.subtract && <AufUmrissBeschneiden shape={shape} upd={upd} />}

      {shape.kind === 'room' && <RaumBezeichnung shape={shape} upd={upd} />}
      {shape.kind === 'room' && !shape.subtract && shape.nummer.trim() && doppelteNummern(storey).has(shape.nummer.trim()) && (
        <p className="warning small-text">Die Raumnummer {shape.nummer} kommt in diesem Geschoss mehrfach vor.</p>
      )}
      {shape.kind === 'outline' && (
        <Field label="Bezeichnung">
          <TextField value={shape.name} onChange={(v) => upd((s) => ({ ...s, name: v }))} />
        </Field>
      )}

      {shape.kind === 'room' && (
        <>
          <Field label="Nutzungsgruppe (DIN 277)" hint={shape.ausserhalbBgf && !shape.subtract ? 'außerhalb der BGF – zählt nicht zur NRF' : undefined}>
            <select
              value={raumNutzung(shape)}
              disabled={!!shape.ausserhalbBgf && !shape.subtract}
              onChange={(e) => upd((s) => (s.kind === 'room' ? nutzungSetzen(s, e.target.value as Nutzungsgruppe) : s))}
            >
              {NUTZUNGSGRUPPEN.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.kurz} – {n.label}
                </option>
              ))}
            </select>
          </Field>
          <h3>
            Wohnfläche (WoFlV)
            <HilfeKnopf thema={['wofl', 'putzabzug']} titel="Wohnfläche" />
          </h3>
          <WoflHinweise shape={shape} />
          <Field label="Anrechnung">
            <select
              value={shape.wofl.kategorie}
              title={WOFL_HINWEIS[shape.wofl.kategorie]}
              onChange={(e) =>
                upd((s) => {
                  if (s.kind !== 'room') return s;
                  const { katalog: _k, ...rest } = s;
                  void _k;
                  return { ...rest, wofl: { ...s.wofl, kategorie: e.target.value as WoflKategorie, faktor: undefined } };
                })
              }
            >
              {WOFL_KATEGORIEN.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          {(shape.wofl.kategorie === 'freisitz' || shape.wofl.kategorie === 'individuell') && (
            <Field
              label="Faktor"
              hint={shape.wofl.kategorie === 'freisitz' ? `leer = Projektstandard (${fmt2(project.settings.freisitzFaktor)}), max. 0,50` : '0 … 1'}
            >
              <NumberField
                value={shape.wofl.faktor}
                allowEmpty
                min={0}
                max={shape.wofl.kategorie === 'freisitz' ? 0.5 : 1}
                onChange={(v) => upd((s) => (s.kind === 'room' ? { ...s, wofl: { ...s.wofl, faktor: v } } : s))}
              />
            </Field>
          )}
          {shape.wofl.kategorie === 'hoehen' && <HoehenTeile shape={shape} upd={upd} />}
          {!shape.subtract && shape.wofl.kategorie !== 'keine' && <AnHoehenlinienTeilen shape={shape} upd={upd} />}
          {shape.wofl.kategorie !== 'keine' && (
            <>
              <Field label="Wohnung">
                <TextField
                  value={shape.wofl.wohnung}
                  placeholder="z. B. WE 01"
                  title="Vorhandene Wohnung wählen oder eine neue eintippen (gleiche Schreibweise wie vorhandene wird übernommen)"
                  list="fr-wohnungen"
                  onChange={(v) => upd((s) => (s.kind === 'room' ? { ...s, wofl: { ...s.wofl, wohnung: wohnungNormalisieren(v, wohnungenImProjekt(project)) } } : s))}
                />
                <datalist id="fr-wohnungen">
                  {wohnungenImProjekt(project).map((w) => (
                    <option key={w} value={w} />
                  ))}
                </datalist>
              </Field>
              <p className="muted">
                {/* Abzug „nur NRF“ mindert die Wohnfläche nicht (wie in computeStorey) */}
                Anrechenbar: {fmt2(shape.subtract && shape.abzugArt === 'din' ? 0 : area * woflFaktor(shape.wofl, project.settings) * (shape.subtract ? -1 : 1))} m²
                {shape.wofl.kategorie === 'hoehen' ? '' : ` (Faktor ${fmt2(woflFaktor(shape.wofl, project.settings))})`}
              </p>
            </>
          )}
          <h3>Erfassung (DIN 277)</h3>
          <NutzungsartFeld shape={shape} upd={upd} />
        </>
      )}

      {shape.kind === 'room' ? (
        <RaumUmschliessung shape={shape} upd={upd} />
      ) : (
        <Field label="Raumumschließung (DIN 277)">
          <select value={shape.umschliessung} title={UMSCHLIESSUNG.find((u) => u.id === shape.umschliessung)?.label} onChange={(e) => upd((s) => ({ ...s, umschliessung: e.target.value as Raumumschliessung }))}>
            {UMSCHLIESSUNG.map((u) => (
              <option key={u.id} value={u.id} title={u.label}>
                {u.kurz}
              </option>
            ))}
          </select>
        </Field>
      )}

      <label className="toggle block" title={`Wird abgezogen, ${shape.kind === 'outline' ? 'z. B. Innenhof, Luftraum über Galerie' : 'z. B. Schornstein, Pfeiler, Schacht im Raum'}`}>
        <input type="checkbox" checked={shape.subtract} onChange={(e) => upd((s) => abzugSetzen(s, e.target.checked))} />
        Abzugsfläche
      </label>
      {shape.kind === 'room' && shape.subtract && (
        <Field label="Abzug mindert" hint={ABZUG_ARTEN.find((a) => a.id === (shape.abzugArt ?? 'beide'))?.hint}>
          <select value={shape.abzugArt ?? 'beide'} onChange={(e) => upd((s) => (s.kind === 'room' ? { ...s, abzugArt: e.target.value === 'beide' ? undefined : (e.target.value as AbzugArt) } : s))}>
            {ABZUG_ARTEN.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
      )}

      {shape.kind === 'outline' && (
        <Field
          label="Körperhöhe für BRI [m]"
          pflicht={sOffen}
          hint={
            shape.umschliessung === 'S'
              ? 'Sonderfall S (DIN 277, 7.1): nicht überdeckt bis Oberkante Brüstung/Geländer, ohne Umwehrung 0; überdeckt bis Oberkante Überdeckung'
              : `Unterkante bis Oberkante des Körpers (ohne Dach); leer = Geschosshöhe (${fmt2(storey.hoehe)} m)`
          }
        >
          <NumberField value={shape.hoehe} allowEmpty min={0} pflicht={sOffen} onChange={(v) => upd((s) => ({ ...s, hoehe: v }))} placeholder={fmt2(storey.hoehe)} />
        </Field>
      )}
      {shape.kind === 'outline' && shape.umschliessung === 'S' && !shape.subtract && shape.hoehe === undefined && (
        <label className="toggle block">
          <input type="checkbox" checked={!!shape.ueberdeckt} onChange={(e) => upd((s) => (s.kind === 'outline' ? { ...s, ueberdeckt: e.target.checked || undefined } : s))} />
          <span>
            überdeckt – bis Oberkante Überdeckung ({fmt2(storey.hoehe)} m Geschosshöhe)
            <small className="muted"> – z. B. Loggia, Balkon unter dem Balkon darüber</small>
          </span>
        </label>
      )}
      {sOffen && <p className="warning small-text">Sonderfall S ohne obere Begrenzung: überdeckt bestätigen oder die Körperhöhe bis Oberkante Brüstung bzw. Geländer eintragen.</p>}
      {shape.kind === 'outline' && shape.umschliessung === 'S' && !shape.subtract && !!storey.sohle && (
        <label className="toggle block" title="Unter nicht umschlossenen Bereichen (Balkon, Dachterrasse) liegt i. d. R. keine Bodenplatte des Gebäudes">
          <input type="checkbox" checked={!!shape.sohleAnsetzen} onChange={(e) => upd((s) => (s.kind === 'outline' ? { ...s, sohleAnsetzen: e.target.checked || undefined } : s))} />
          Bodenplatte ({fmt2(storey.sohle)} m) auch unter diesem S-Umriss ansetzen
        </label>
      )}
      {shape.kind === 'outline' && <UnterbauInfo shape={shape} />}
      {shape.kind === 'outline' && (
        <RoofEditor shape={shape} storey={storey} project={project} onChange={(dach) => upd((s) => (s.kind === 'outline' ? { ...s, dach } : s))} />
      )}

      {/* Seltenere Angaben eingeklappt; gesetzte Werte stehen in der Zeile, damit nichts Rechenwirksames verborgen bleibt */}
      <details className="weitere-angaben">
        <summary>
          Weitere Angaben
          {weitere.length > 0 && <span className="muted"> ({weitere.join(', ')})</span>}
        </summary>
        <p className="muted small-text">
          Split-Level und Putzabzug: <HilfeKnopf thema={shape.kind === 'room' ? ['splitlevel', 'putzabzug'] : 'splitlevel'} titel="Höhenlage und Putzabzug" />
        </p>
        <Field
          label={shape.kind === 'room' ? 'Höhenlage Fußboden [m]' : 'Höhenversatz Körper [m]'}
          hint={shape.kind === 'room' ? 'gegenüber dem Geschoss, negativ = tiefer (Split-Level); leer = wie Umriss' : 'verschiebt den Körper samt Dach, negativ = tiefer (Split-Level)'}
        >
          <NumberField value={shape.versatz} allowEmpty min={-20} max={20} digits={3} placeholder={shape.kind === 'room' ? 'wie Umriss' : '0,000'} onChange={(v) => upd((s) => ({ ...s, versatz: s.kind === 'room' ? v : v || undefined }))} />
        </Field>
        {shape.kind === 'room' && (
          <Field label="Putzabzug [%]" hint="z. B. 3 % bei Flächen aus Rohbaumaßen (Raumzonen aus dem CAD-Programm)">
            <NumberField value={shape.putzabzug} allowEmpty min={0} max={20} digits={1} onChange={(v) => upd((s) => (s.kind === 'room' ? { ...s, putzabzug: v || undefined } : s))} />
          </Field>
        )}
        <Field label="Bemerkung">
          <TextField value={shape.bemerkung ?? ''} onChange={(v) => upd((s) => ({ ...s, bemerkung: v || undefined }))} />
        </Field>
        {shape.stempel && (
          <div className="button-row">
            <button className="small" onClick={() => upd((s) => ({ ...s, stempel: undefined }))} title="Beschriftung wieder automatisch platzieren">
              Beschriftung zurücksetzen
            </button>
          </div>
        )}
      </details>

      <details className="points-editor">
        <summary>Eckpunkte ({shape.points.length})</summary>
        <table className="summary-table felder">
          <thead>
            <tr>
              <th>#</th>
              <th>X [m]</th>
              <th title="nach oben positiv – wie die Koordinatenanzeige der Zeichenfläche">Y [m]</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shape.points.map((p, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <NumberField
                    label={`Punkt ${i + 1} X`}
                    value={p.x}
                    digits={3}
                    onChange={(v) => v !== undefined && upd((s) => ({ ...s, points: s.points.map((q, j) => (j === i ? { ...q, x: v } : q)) }))}
                  />
                </td>
                <td>
                  <NumberField
                    label={`Punkt ${i + 1} Y`}
                    value={p.y === 0 ? 0 : -p.y}
                    digits={3}
                    onChange={(v) => v !== undefined && upd((s) => ({ ...s, points: s.points.map((q, j) => (j === i ? { ...q, y: v === 0 ? 0 : -v } : q)) }))}
                  />
                </td>
                <td>
                  <EntfernenKnopf
                    was={`Punkt ${i + 1}`}
                    aktion={() => upd((s) => ({ ...s, points: s.points.filter((_, j) => j !== i) }))}
                    gesperrt={shape.points.length <= 3 ? 'Eine Fläche braucht mindestens drei Punkte' : undefined}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Karte>
  );
}

/** gemeinsamer Wert mehrerer Flächen – oder undefined, wenn sie sich unterscheiden */
function gemeinsam<T>(werte: T[]): T | undefined {
  return werte.length && werte.every((v) => v === werte[0]) ? werte[0] : undefined;
}

/** Mehrere gewählte Flächen: Summen und gemeinsame Werte für alle setzen */
function MultiProperties({ shapes }: { shapes: Shape[] }) {
  const storey = useActiveStorey();
  const st = useEditor.getState();
  const ids = new Set(shapes.map((s) => s.id));
  const updAll = (fn: (s: Shape) => Shape) => st.update((p) => mapStorey(p, storey.id, (x) => ({ ...x, shapes: x.shapes.map((sh) => (ids.has(sh.id) ? fn(sh) : sh)) })), flaechenText(shapes.length, 'ändern'));
  const rooms = shapes.filter((s) => s.kind === 'room');
  const outlines = shapes.filter((s) => s.kind === 'outline');
  const summe = (list: Shape[]) => list.reduce((a, s) => a + shapeArea(s) * (s.subtract ? -1 : 1), 0);
  const nutzung = gemeinsam(rooms.map((r) => raumNutzung(r)));
  const kategorie = gemeinsam(rooms.map((r) => r.wofl.kategorie));
  const wohnung = gemeinsam(rooms.map((r) => r.wofl.wohnung));
  const umschliessung = gemeinsam(shapes.map((s) => s.umschliessung));
  // Räume ohne eigene Höhenlage: die des Umrisses, in dem sie liegen
  const versatz = gemeinsam(shapes.map((s) => (s.kind === 'room' ? raumBodenVersatz(s, storey) : (s.versatz ?? 0))));
  const abzug = gemeinsam(shapes.map((s) => s.subtract));
  const faktorGleich = rooms.length > 0 && rooms.every((r) => r.wofl.faktor === rooms[0].wofl.faktor);
  const faktor = faktorGleich ? rooms[0].wofl.faktor : undefined;
  /** gewählte Räume in der Reihenfolge der Auswahl fortlaufend nummerieren (Startnummer erfragen) */
  const nummerieren = async () => {
    const reihe = useEditor
      .getState()
      .selectedIds.map((id) => rooms.find((r) => r.id === id))
      .filter((r): r is RoomShape => !!r && !r.subtract);
    if (!reihe.length) return;
    const start = await frageText(
      'Gewählte Räume nummerieren',
      `${raumNummernPraefix(useEditor.getState().project, storey)}.01`,
      'Nummerieren',
      `Startnummer für ${anzahl(reihe.length, 'Raum', 'Räume')}; die Räume werden in der Reihenfolge nummeriert, in der sie gewählt wurden. Die Raumnummern müssen mit den Bauzeichnungen übereinstimmen.`,
    );
    if (start === null) return;
    const nummern = nummernAb(start, reihe.length);
    if (!nummern) {
      void meldung('Gewählte Räume nummerieren', 'Die Startnummer muss auf Ziffern enden, z. B. 1.01.');
      return;
    }
    const neu = new Map(reihe.map((r, i) => [r.id, nummern[i]]));
    updAll((s) => (s.kind === 'room' && neu.has(s.id) ? { ...s, nummer: neu.get(s.id)! } : s));
  };

  return (
    <Karte
      className="qu-auswahl"
      titel={`${shapes.length} Flächen gewählt`}
      aktionen={
        <button
          className="small danger"
          onClick={() => {
            st.update((p) => mapStorey(p, storey.id, (x) => ({ ...x, shapes: x.shapes.filter((sh) => !ids.has(sh.id)) })), flaechenText(shapes.length, 'löschen'));
            st.select(null);
          }}
        >
          Alle löschen
        </button>
      }
    >
      <div className="metric-row">
        {outlines.length > 0 && (
          <div className="metric">
            <span>BGF ({outlines.length})</span>
            <strong>{fmt2(summe(outlines))} m²</strong>
          </div>
        )}
        {rooms.length > 0 && (
          <div className="metric">
            <span>Räume ({rooms.length})</span>
            <strong>{fmt2(summe(rooms))} m²</strong>
          </div>
        )}
      </div>
      <p className="muted small-text">Gilt für alle gewählten Flächen; „unterschiedlich“ bleibt unverändert.</p>

      {rooms.length > 0 && (
        <>
          <Field label="Nutzungsgruppe (DIN 277)">
            <select value={nutzung ?? ''} onChange={(e) => e.target.value && updAll((s) => (s.kind === 'room' ? nutzungSetzen(s, e.target.value as Nutzungsgruppe) : s))}>
              {nutzung === undefined && <option value="">unterschiedlich</option>}
              {NUTZUNGSGRUPPEN.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.kurz} – {n.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Wohnfläche (WoFlV)">
            <select
              value={kategorie ?? ''}
              onChange={(e) =>
                e.target.value &&
                updAll((s) => {
                  if (s.kind !== 'room') return s;
                  // wie die Einzelbearbeitung: eigene Anrechnung ist kein Katalogvorschlag mehr
                  const { katalog: _k, ...rest } = s;
                  void _k;
                  return { ...rest, wofl: { ...s.wofl, kategorie: e.target.value as WoflKategorie, faktor: undefined } };
                })
              }
            >
              {kategorie === undefined && <option value="">unterschiedlich</option>}
              {WOFL_KATEGORIEN.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          {kategorie !== 'keine' && (
          <Field label="Wohnung">
            <TextField
              value={wohnung ?? ''}
              placeholder={wohnung === undefined ? 'unterschiedlich' : 'z. B. WE 01'}
              onChange={(v) => {
                const w = wohnungNormalisieren(v, wohnungenImProjekt(useEditor.getState().project));
                updAll((s) => (s.kind === 'room' ? { ...s, wofl: { ...s.wofl, wohnung: w } } : s));
              }}
            />
          </Field>
          )}
          {(kategorie === 'freisitz' || kategorie === 'individuell') && (
            <Field label="Faktor" hint={kategorie === 'freisitz' ? 'leer = Projektstandard, max. 0,50' : '0 … 1'}>
              <NumberField
                value={faktor}
                allowEmpty
                min={0}
                max={kategorie === 'freisitz' ? 0.5 : 1}
                placeholder={faktor === undefined && !faktorGleich ? 'unterschiedlich' : undefined}
                onChange={(v) => updAll((s) => (s.kind === 'room' ? { ...s, wofl: { ...s.wofl, faktor: v } } : s))}
              />
            </Field>
          )}
          {rooms.length > 1 && (
            <div className="button-row">
              <button className="small" onClick={() => void nummerieren()} title="Gewählte Räume fortlaufend nummerieren – in der Reihenfolge, in der sie gewählt wurden">
                Nummerieren …
              </button>
            </div>
          )}
          <h3>Alle gewählten Flächen</h3>
        </>
      )}
      <Field label="Raumumschließung (DIN 277)">
        <select
          value={umschliessung ?? ''}
          onChange={(e) =>
            e.target.value &&
            updAll((s) => {
              if (s.kind !== 'room') return { ...s, umschliessung: e.target.value as Raumumschliessung };
              // R bzw. S gewählt: eine Fläche „außerhalb der BGF“ gehört dann wieder zur NRF
              const { ausserhalbBgf: _a, ...rest } = s;
              void _a;
              return { ...rest, umschliessung: e.target.value as Raumumschliessung, rsVonHand: true };
            })
          }
        >
          {umschliessung === undefined && <option value="">unterschiedlich</option>}
          {UMSCHLIESSUNG.map((u) => (
            <option key={u.id} value={u.id} title={u.label}>
              {u.kurz}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Abzugsfläche">
        <select value={abzug === undefined ? '' : abzug ? 'ja' : 'nein'} onChange={(e) => e.target.value && updAll((s) => abzugSetzen(s, e.target.value === 'ja'))}>
          {abzug === undefined && <option value="">unterschiedlich</option>}
          <option value="nein">nein</option>
          <option value="ja">ja (wird abgezogen)</option>
        </select>
      </Field>
      <details className="weitere-angaben">
        <summary>
          Weitere Angaben
          {versatz ? <span className="muted"> (Höhenlage {fmt2(versatz)} m)</span> : null}
        </summary>
        <Field
          label={rooms.length && outlines.length ? 'Höhenlage Fußboden / Höhenversatz Körper [m]' : rooms.length ? 'Höhenlage Fußboden [m]' : 'Höhenversatz Körper [m]'}
          hint={`gegenüber dem Geschoss, negativ = tiefer (Split-Level)${outlines.length ? '; Umrisse: verschiebt den ganzen Körper' : ''}`}
        >
          <NumberField value={versatz} allowEmpty min={-20} max={20} digits={3} placeholder="unterschiedlich" onChange={(v) => v !== undefined && updAll((s) => ({ ...s, versatz: s.kind === 'room' ? v : v || undefined }))} />
        </Field>
      </details>
    </Karte>
  );
}

/** BRI unterhalb des Geschossfußbodens (Bodenplatte, Split-Level) dieses Umrisses */
function UnterbauInfo({ shape }: { shape: OutlineShape }) {
  const storey = useActiveStorey();
  const project = useEditor((s) => s.project);
  const teile = useMemo(() => unterbau(shape, storey, project), [shape, storey, project]);
  if (!teile.length) return null;
  return (
    <div className="field">
      <span className="field-label">BRI unter dem Geschossfußboden</span>
      <ul className="unterbau-liste small-text">
        {teile.map((t, i) => (
          <li key={i}>
            {t.bezeichnung}: {fmt2(t.flaeche)} m² × {fmt2(Math.abs(t.hoehe))} m = {t.hoehe < 0 ? '−' : ''}
            {fmt2(t.flaeche * Math.abs(t.hoehe))} m³
          </li>
        ))}
      </ul>
    </div>
  );
}

function StoreyProperties() {
  const storey = useActiveStorey();
  const project = useEditor((s) => s.project);
  const st = useEditor.getState();
  const upd = (fn: Parameters<typeof mapStorey>[2]) => st.update((p) => mapStorey(p, storey.id, fn), 'Geschoss ändern');
  const elev = storeyElevations(project);
  const e0 = elev[project.storeys.indexOf(storey)] ?? 0;
  const istUnterstes = !elev.some((e, i) => e < e0 - 1e-6 && project.storeys[i].shapes.some((x) => x.kind === 'outline'));
  const leer = storey.shapes.length === 0;
  // Bodenplatte gehört zum untersten Geschoss; sonst nur, wenn schon ein Wert gesetzt ist (z. B. nicht unterkellerter Anbau)
  const sohleOben = istUnterstes || !!storey.sohle;
  const sohleFeld = (
    <Field label="Bodenplatte inkl. Dämmung [m]" hint={istUnterstes ? 'Unterkante bis Fußboden' : 'Unterkante bis Fußboden; nur, wo darunter kein Geschoss liegt'}>
      <NumberField
        value={storey.sohle}
        allowEmpty
        min={0}
        max={3}
        digits={3}
        placeholder={istUnterstes ? 'z. B. 0,300' : ''}
        title="Unterkante Bodenplatte samt Dämmung darunter bis Fußboden: der BRI beginnt dort (DIN 277, 7.1); Streifenfundamente zählen nicht"
        onChange={(v) => upd((s) => ({ ...s, sohle: v || undefined }))}
      />
    </Field>
  );

  return (
    <Karte
      className="qu-auswahl"
      titel="Geschoss"
      hilfe={<HilfeKnopf thema={['sohle', 'bri', 'dach']} titel="Geschoss" />}
    >
      {/* leeres Geschoss: die nächsten Schritte zuerst (Plan laden, Umriss übernehmen) */}
      {leer && (
        <div className="plan-einstieg">
          <UmrissUebernehmen />
          <BackgroundPanel storey={storey} />
        </div>
      )}
      <div className="field-row">
        <Field label="Bezeichnung">
          <TextField value={storey.name} onChange={(v) => upd((s) => ({ ...s, name: v }))} />
        </Field>
        <Field label="Geschosshöhe [m]">
          <NumberField
            value={storey.hoehe}
            min={0}
            title="Für den BRI: Fußboden bis Fußboden darüber bzw. OK Dachhaut (Bezugsebene der Geschosskoten)"
            onChange={(v) => v !== undefined && upd((s) => ({ ...s, hoehe: v }))}
          />
        </Field>
      </div>
      {sohleOben && sohleFeld}
      {istUnterstes && !storey.sohle && storey.shapes.some((s) => s.kind === 'outline') && (
        <p className="warning small-text">Unterstes Geschoss ohne Bodenplatte: der BRI endet am Fußboden statt an der Unterkante der Platte.</p>
      )}
      <Field label="Geschossart">
        <select
          title="Kellergeschoss: keine Wohnfläche vorgeschlagen (Souterrainwohnung: Normalgeschoss). Excel-Filter [normal] / [dg]."
          value={storey.keller ? 'kg' : storey.dachgeschoss ? 'dg' : storey.keller === false || storey.dachgeschoss === false ? 'normal' : 'auto'}
          onChange={(e) => {
            const v = e.target.value;
            upd((s) => ({ ...s, keller: v === 'auto' ? undefined : v === 'kg', dachgeschoss: v === 'auto' ? undefined : v === 'dg' }));
          }}
        >
          <option value="auto">
            automatisch ({istKellergeschoss({ name: storey.name }) ? 'Kellergeschoss' : istDachgeschoss({ ...storey, dachgeschoss: undefined }) ? 'Dachgeschoss' : 'Normalgeschoss'})
          </option>
          <option value="kg">Kellergeschoss</option>
          <option value="normal">Normalgeschoss</option>
          <option value="dg">Dachgeschoss</option>
        </select>
      </Field>
      <RaumNummern />
      {(istDachgeschoss(storey) || storey.shapes.some((s) => s.kind === 'outline' && !!s.dach && s.dach.typ !== 'flach')) && (
        <>
          <Field label="Dachaufbau [m]" hint="bis Innenbekleidung, senkrecht zur Dachfläche">
            <NumberField
              title="Für die Höhenlinien (lichte Höhe unter Schrägen)"
              value={storey.dachaufbau} allowEmpty min={0} max={2} digits={3} placeholder="0,000" onChange={(v) => upd((s) => ({ ...s, dachaufbau: v || undefined }))} />
          </Field>
          <Field label="Fußbodenaufbau [m]" hint="nur bei Geschosskote auf dem Rohfußboden">
            <NumberField
              title="Mindert die lichte Höhe für die Höhenlinien (Fußboden über der Geschosskote)"
              value={storey.fussbodenaufbau} allowEmpty min={0} max={1} digits={3} placeholder="0,000" onChange={(v) => upd((s) => ({ ...s, fussbodenaufbau: v || undefined }))} />
          </Field>
        </>
      )}
      {project.dachModell && (
        <label className="toggle block" title="Ohne Haken reicht der Rauminhalt dort, wo darüber keine BGF liegt (z. B. Dachspitze als eigenes Geschoss), bis unter die Dachhaut.">
          <input type="checkbox" checked={!!storey.geschosshoeheBegrenzt} onChange={(e) => upd((s) => ({ ...s, geschosshoeheBegrenzt: e.target.checked || undefined }))} />
          BRI auf Geschosshöhe begrenzen (nicht bis unter die Dachhaut)
        </label>
      )}

      {storey.shapes.some((s) => s.kind === 'room') && (
        <div className="field">
          <span className="field-label">Wohnfläche aller Räume dieses Geschosses</span>
          <div className="button-row">
            <button
              className="small"
              title="Nach Raumname: Keller, Technik, Treppen, Garage, Dachboden … keine Wohnfläche; Balkon/Terrasse als Freisitz; übrige Räume anrechnen. Rückgängig mit Strg+Z."
              onClick={() => upd(wohnflaecheVorschlagen)}
            >
              Nach Raumnamen vorschlagen
            </button>
            <button
              className="small"
              title="Alle Räume dieses Geschosses auf „keine Wohnfläche“ setzen (rückgängig mit Strg+Z)"
              onClick={() =>
                void bestaetigen(
                  `Alle Räume in „${storey.name}“ auf „keine Wohnfläche“ setzen?`,
                  'Die Anrechnung nach WoFlV aller Räume dieses Geschosses wird überschrieben (rückgängig mit Strg+Z).',
                  'Alle auf „keine Wohnfläche“',
                  true,
                ).then((ok) => ok && upd((s) => ({ ...s, shapes: s.shapes.map((sh) => (sh.kind === 'room' ? { ...sh, wofl: { ...sh.wofl, kategorie: 'keine' as const } } : sh)) })))
              }
            >
              Alle auf „keine Wohnfläche“ setzen …
            </button>
          </div>
        </div>
      )}

      {!leer && <UmrissAusRaeumen />}
      {!sohleOben && (
        <details className="weitere-angaben">
          <summary>Weitere Angaben</summary>
          {sohleFeld}
        </details>
      )}
      {!leer && <BackgroundPanel storey={storey} />}
    </Karte>
  );
}

/** Präfix der Raumnummern und „Räume neu nummerieren“ (nur auf ausdrücklichen Befehl, F-01) */
function RaumNummern() {
  const storey = useActiveStorey();
  const project = useEditor((s) => s.project);
  const st = useEditor.getState();
  const vorschlag = raumNummernPraefix(project, { ...storey, nummernPraefix: undefined });
  const raeume = storey.shapes.filter((s) => s.kind === 'room' && !s.subtract);
  const doppelt = doppelteNummern(storey);
  const neu = async (reihenfolge: NummerReihenfolge) => {
    const ifc = raeume.filter((r) => r.ifcId).length;
    const ok = await bestaetigen(
      `Räume in „${storey.name}“ neu nummerieren?`,
      `Die Räume erhalten fortlaufende Nummern ab ${raumNummernPraefix(project, storey)}.01 (${reihenfolge === 'liste' ? 'Reihenfolge der Liste' : 'im Uhrzeigersinn, oben beginnend'}). Die Raumnummern im Flächennachweis müssen mit den Bauzeichnungen übereinstimmen.${ifc ? ` ${anzahl(ifc, 'Raum aus dem IFC-Import behält seine', 'Räume aus dem IFC-Import behalten ihre')} Nummer – sonst weichen die Nummern vom Modell und den Plänen ab.` : ''}`,
      'Neu nummerieren',
    );
    if (!ok) return;
    const p = useEditor.getState().project;
    const s = p.storeys.find((x) => x.id === storey.id);
    if (!s) return;
    const r = raeumeNeuNummerieren(p, s, reihenfolge);
    if (r.geaendert) st.update((q) => mapStorey(q, storey.id, () => r.storey), 'Räume nummerieren');
    else void meldung('Neu nummerieren', 'Alle Räume tragen schon diese Nummern.');
  };
  return (
    <>
      <Field label="Präfix der Raumnummern">
        <TextField
          value={storey.nummernPraefix ?? ''}
          placeholder={`automatisch (${vorschlag})`}
          title={`Leer = nach dem Geschossnamen bzw. der Lage („${vorschlag}“ → ${vorschlag}.01); neue Räume zählen ab der höchsten Nummer weiter`}
          onChange={(v) => upd(st, storey.id, (s) => ({ ...s, nummernPraefix: v.trim() || undefined }))} />
      </Field>
      {doppelt.size > 0 && <p className="warning small-text">Doppelte Raumnummern: {[...doppelt].join(', ')}</p>}
      {raeume.length > 1 && (
        <>
        <p className="muted small-text nummern-titel">Neu nummerieren:</p>
        <div className="button-row nummern-knoepfe">
          <button className="small" onClick={() => void neu('liste')} title="Räume fortlaufend in der Reihenfolge der Raumliste neu nummerieren">
            Nach Liste
          </button>
          <button className="small" onClick={() => void neu('uhrzeigersinn')} title="Räume fortlaufend im Uhrzeigersinn um die Geschossmitte neu nummerieren, oben beginnend">
            Im Uhrzeigersinn
          </button>
        </div>
        </>
      )}
    </>
  );
}

function upd(st: ReturnType<typeof useEditor.getState>, storeyId: string, fn: Parameters<typeof mapStorey>[2]) {
  st.update((p) => mapStorey(p, storeyId, fn), 'Geschoss ändern');
}

function Summary() {
  // nachrangig rechnen: beim Ziehen bleibt die Zeichenfläche flüssig, die Summen folgen einen Augenblick später
  const project = useDeferredValue(useEditor((s) => s.project));
  const activeId = useEditor((s) => s.activeStoreyId);
  const storey = project.storeys.find((s) => s.id === activeId) ?? project.storeys[0];
  const sr = useMemo(() => computeStorey(storey, project), [storey, project]);
  const pr = useMemo(() => computeProject(project), [project]);

  const rows: [string, number, number, string][] = [
    ['BGF', sr.bgf.total, pr.total.bgf.total, 'm²'],
    ['BRI', sr.bri.total, pr.total.bri.total, 'm³'],
    ['NUF', sr.nuf.total, pr.total.nuf.total, 'm²'],
    ['TF', sr.tf.total, pr.total.tf.total, 'm²'],
    ['VF', sr.vf.total, pr.total.vf.total, 'm²'],
    ['NRF', sr.nrf.total, pr.total.nrf.total, 'm²'],
    ['KGF', sr.kgf.total, pr.total.kgf.total, 'm²'],
    ['WoFl', sr.wofl, pr.total.wofl, 'm²'],
  ];

  // gemerkter Zustand (1 = ausgeklappt), sonst nach der Fensterhöhe: unter 800 px nur die Kurzfassung
  const [gemerkt, setGemerkt] = useLokal<0 | 1 | null>(AUSWERTUNG_KEY, (roh) => (roh === 0 || roh === 1 ? roh : null));
  const offen = gemerkt === null ? window.innerHeight >= 800 : gemerkt === 1;
  const umschalten = () => setGemerkt(offen ? 0 : 1);
  const mehrere = project.storeys.length > 1;

  return (
    <Karte
      className="qu-auswertung"
      titel="Auswertung"
      hilfe={<HilfeKnopf thema={['din277', 'wofl']} titel="Auswertung" />}
      aktionen={
        <button className="small" aria-expanded={offen} aria-controls="fr-auswertung-tabelle" onClick={umschalten} title={offen ? 'Nur die Kurzfassung zeigen' : 'Alle Kennzahlen (BGF, BRI, NUF, TF, VF, NRF, KGF, WoFl) zeigen'}>
          {offen ? 'Kurzfassung' : 'Alle Kennzahlen'}
        </button>
      }
      fuss={
        offen && sr.bgf.total > 0 ? (
          <span className="num">
            NRF/BGF: {fmt2((sr.nrf.total / sr.bgf.total) * 100)} % · KGF/BGF: {fmt2((sr.kgf.total / sr.bgf.total) * 100)} %
          </span>
        ) : undefined
      }
    >
      {offen ? (
        <table className="summary-table" id="fr-auswertung-tabelle">
          <thead>
            <tr>
              <th />
              <th>{storey.name}</th>
              <th>Gesamt</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, a, b, u]) => (
              <tr key={k} className={k === 'NRF' || k === 'BGF' ? 'strong' : ''}>
                <td>{k}</td>
                <td className="num">{fmt2(a)}</td>
                <td className="num">
                  {fmt2(b)} <small>{u}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <dl className="summary-kurz">
          <dt>{storey.name} [m²]</dt>
          <dd>
            <span className="kz">BGF <strong>{fmt2(sr.bgf.total)}</strong></span> · <span className="kz">NRF <strong>{fmt2(sr.nrf.total)}</strong></span> · <span className="kz">WoFl <strong>{fmt2(sr.wofl)}</strong></span>
          </dd>
          {mehrere && (
            <>
              <dt>Gesamt [m²]</dt>
              <dd>
                <span className="kz">BGF <strong>{fmt2(pr.total.bgf.total)}</strong></span> · <span className="kz">NRF <strong>{fmt2(pr.total.nrf.total)}</strong></span> · <span className="kz">WoFl <strong>{fmt2(pr.total.wofl)}</strong></span>
              </dd>
            </>
          )}
        </dl>
      )}
      {sr.bgf.total === 0 && sr.nrf.total > 0 ? (
        <p className="warning">Für dieses Geschoss ist noch kein BGF-Umriss gezeichnet.</p>
      ) : (
        <>
          {sr.kgf.R < -0.005 && <p className="warning">NRF (R) ist größer als BGF (R) – Raumflächen, Umriss oder Raumumschließung prüfen.</p>}
          {sr.kgf.S < -0.005 && (
            <p className="warning">NRF (S) ist größer als BGF (S) – fehlt ein S-Umriss (Balkon, Loggia)? Eine ebenerdige, nicht unterbaute Terrasse gehört nicht zur BGF: im Raum „außerhalb der BGF“ wählen.</p>
          )}
        </>
      )}
      <Pruefliste />
    </Karte>
  );
}

const AUSWERTUNG_KEY = 'arch-flaechen-tool:auswertung-offen';

/** Raumumschließung eines Raums: automatisch aus dem Umriss, in dem er liegt, oder von Hand (FR-02) */
function RaumUmschliessung({ shape, upd }: { shape: RoomShape; upd: (fn: (s: Shape) => Shape) => void }) {
  const storey = useActiveStorey();
  const draussen = !!shape.ausserhalbBgf && !shape.subtract;
  return (
    <Field label="Raumumschließung (DIN 277)" hint={draussen ? AUSSERHALB_BGF_HINWEIS : undefined}>
      <RaumUmschliessungWahl raum={shape} storey={storey} onChange={(fn) => upd((s) => (s.kind === 'room' ? fn(s) : s))} />
    </Field>
  );
}

/** Hinweise zur WoFlV-Einstufung: Abzugsfläche erbt vom Raum, Dachgeschoss mit „voll“, Treppe im Raum (FR-03, FR-07, FR-08) */
function WoflHinweise({ shape }: { shape: RoomShape }) {
  const storey = useActiveStorey();
  const out: string[] = [];
  if (shape.subtract && shape.wofl.kategorie === 'keine') {
    const raum = raumUmAbzug(shape, storey);
    if (raum && (shape.abzugArt ?? 'beide') !== 'din')
      out.push(`Abzug von der Wohnfläche wie „${[raum.nummer, raum.name].filter(Boolean).join(' ')}“ (${WOFL_KATEGORIEN.find((k) => k.id === effektiveWofl(shape, storey).kategorie)?.label}) – eigene Anrechnung wählen, um abzuweichen.`);
  }
  if (!shape.subtract && shape.wofl.kategorie === 'voll' && istDachgeschoss(storey))
    out.push('Dachgeschoss: lichte Höhe prüfen – Raumteile unter 2 m zählen nur zur Hälfte, unter 1 m nicht (§ 4 WoFlV); dann „Raumteile nach lichter Höhe“ wählen.');
  const t = !shape.subtract && shape.wofl.kategorie !== 'keine' ? woflHinweis(shape.name) : undefined;
  if (t) out.push(t);
  if (!out.length) return null;
  return (
    <>
      {out.map((t) => (
        <p key={t} className="meldung">
          {t}
        </p>
      ))}
    </>
  );
}

/** Teilflächen nach lichter Höhe in m² (Summe = Raumfläche) – Wohnfläche = ≥ 2 m + ½ × 1–2 m, exakt */
function HoehenTeile({ shape, upd }: { shape: RoomShape; upd: (fn: (s: Shape) => Shape) => void }) {
  const a = shape.wofl.anteile ?? { h2: 1, h12: 0, h01: 0 };
  const f = shapeArea(shape);
  const setze = (h2: number, h12: number) => {
    if (f <= 0) return;
    const x2 = Math.min(Math.max(h2 / f, 0), 1);
    const x12 = Math.min(Math.max(h12 / f, 0), 1 - x2);
    upd((s) => (s.kind === 'room' ? { ...s, wofl: { ...s.wofl, anteile: { h2: x2, h12: x12, h01: 1 - x2 - x12 } } } : s));
  };
  return (
    <div className="field-row">
      <Field label="≥ 2 m [m²]">
        <NumberField value={a.h2 * f} min={0} max={f} onChange={(v) => v !== undefined && setze(v, Math.min(a.h12 * f, f - v))} />
      </Field>
      <Field label="1–2 m [m²]">
        <NumberField value={a.h12 * f} min={0} max={f} onChange={(v) => v !== undefined && setze(Math.min(a.h2 * f, f - v), v)} />
      </Field>
      <Field label="< 1 m [m²]" hint="Rest der Raumfläche">
        <input className="num berechnet" readOnly value={fmt2(a.h01 * f)} title="Berechnet: Raumfläche abzüglich der Teile ab 1 m" />
      </Field>
    </div>
  );
}

/** Nr. und Bezeichnung mit Vorschlägen aus dem Raumkatalog: ein Katalogname setzt Nutzung und Anrechnung (F-11) */
function RaumBezeichnung({ shape, upd }: { shape: RoomShape; upd: (fn: (s: Shape) => Shape) => void }) {
  const katalog = useKatalog((s) => s.katalog);
  return (
    <>
      <div className="field-row">
        <Field label="Nr.">
          <TextField value={shape.nummer} onChange={(v) => upd((s) => ({ ...s, nummer: v }))} />
        </Field>
        <Field label="Bezeichnung">
          <TextField
            value={shape.name}
            list="fr-raumkatalog"
            onChange={(v) =>
              upd((s) => {
                if (s.kind !== 'room') return s;
                const e = katalogEintrag(katalog, v);
                return e ? katalogAnwenden(s, e) : { ...s, name: v };
              })
            }
          />
          <datalist id="fr-raumkatalog">
            {katalog.map((k) => (
              <option key={k.name} value={k.name} />
            ))}
          </datalist>
        </Field>
      </div>
      {shape.katalog && (
        <p className="muted small-text katalog-hinweis">
          Nutzung und Anrechnung aus dem Raumkatalog („{shape.katalog}“) – Vorschlag, bitte prüfen.
        </p>
      )}
    </>
  );
}

/** Nutzungsart als zweite Ebene (F-14): Nummer aus dem Katalog des Büros, die Gruppe folgt der ersten Ziffer */
function NutzungsartFeld({ shape, upd }: { shape: RoomShape; upd: (fn: (s: Shape) => Shape) => void }) {
  const arten = useKatalog((s) => s.nutzungsarten);
  const passend = arten.filter((a) => gruppeAusNutzungsart(a.nr) === raumNutzung(shape));
  const bez = arten.find((a) => a.nr === shape.nutzungsart)?.bezeichnung;
  return (
    <Field label="Nutzungsart (optional)" hint={bez ? `${shape.nutzungsart} ${bez}` : undefined}>
      <TextField
        value={shape.nutzungsart ?? ''}
        list="fr-nutzungsarten"
        title="Zweite Ebene unter der Nutzungsgruppe, z. B. 7.1 – die Auswertung summiert weiter je Gruppe"
        placeholder={`z. B. ${passend[0]?.nr ?? '1.1'}`}
        onChange={(v) =>
          upd((s) => {
            if (s.kind !== 'room') return s;
            const { nutzungsart: _a, ...rest } = s;
            void _a;
            const nr = v.trim();
            const g = gruppeAusNutzungsart(nr);
            return nr ? { ...rest, nutzungsart: nr, ...(g ? { nutzung: g } : {}) } : rest;
          })
        }
      />
      <datalist id="fr-nutzungsarten">
        {arten.map((a) => (
          <option key={a.nr} value={a.nr} label={a.bezeichnung} />
        ))}
      </datalist>
    </Field>
  );
}

/** Raum ragt über den BGF-Umriss hinaus: auf den Umriss beschneiden (NRF muss innerhalb der BGF liegen) */
function AufUmrissBeschneiden({ shape, upd }: { shape: RoomShape; upd: (fn: (s: Shape) => Shape) => void }) {
  const storey = useActiveStorey();
  const neu = useMemo(() => {
    if (!storey.shapes.some((s) => s.kind === 'outline')) return null;
    const pts = raumAufUmriss(shape, storey);
    if (!pts) return null;
    const vorher = shapeArea({ ...shape, putzabzug: undefined });
    const nachher = shapeArea({ ...shape, points: pts, putzabzug: undefined });
    return vorher - nachher > 0.01 ? { pts, diff: vorher - nachher } : null;
  }, [shape, storey]);
  if (!neu) return null;
  return (
    <p className="warning small-text">
      Der Raum ragt {fmt2(neu.diff)} m² über den BGF-Umriss hinaus.{' '}
      <button className="small" onClick={() => upd((s) => ({ ...s, points: neu.pts }))}>
        Auf Umriss beschneiden
      </button>
    </p>
  );
}

/** „Raum an Höhenlinien teilen“: Teilflächen ≥ 2 m / 1–2 m / < 1 m aus der Dachform (F-12) – nur die Wohnfläche ändert sich */
function AnHoehenlinienTeilen({ shape, upd }: { shape: RoomShape; upd: (fn: (s: Shape) => Shape) => void }) {
  const storey = useActiveStorey();
  const t = useMemo(() => raumHoehenAnteile(shape, storey), [shape, storey]);
  if (!t) return null;
  const f = shapeArea(shape);
  const a = t.anteile;
  const gleich = shape.wofl.kategorie === 'hoehen' && shape.wofl.anteile && Math.abs(shape.wofl.anteile.h2 - a.h2) < 1e-6 && Math.abs(shape.wofl.anteile.h12 - a.h12) < 1e-6;
  if (gleich) return <p className="muted small-text">Teilflächen aus den Höhenlinien der Dachform abgeleitet (Planmaße).</p>;
  return (
    <p className="meldung">
      Unter der Dachform: ≥ 2 m {fmt2(a.h2 * f)} m², 1–2 m {fmt2(a.h12 * f)} m², &lt; 1 m {fmt2(a.h01 * f)} m².{' '}
      <button className="small" onClick={() => upd((s) => (s.kind === 'room' ? { ...s, wofl: { ...s.wofl, kategorie: 'hoehen', faktor: undefined, anteile: a } } : s))}>
        Raum an Höhenlinien teilen
      </button>
    </p>
  );
}

/** „BGF-Umriss aus Räumen + Wanddicke“ – nur mit ausdrücklicher Wanddicke, Vermerk „Näherung“ (F-15) */
function UmrissAusRaeumen() {
  const storey = useActiveStorey();
  const st = useEditor.getState();
  const raeume = storey.shapes.filter((s): s is RoomShape => s.kind === 'room' && !s.subtract);
  if (!raeume.length || storey.shapes.some((s) => s.kind === 'outline')) return null;
  const anlegen = async () => {
    const t = await frageText(
      'BGF-Umriss aus Räumen',
      '',
      'Anlegen',
      'Wanddicke der Außenwände in m (einschließlich Putz/Dämmung). Der Umriss ist eine Näherung – bei ungleichen Wanddicken besser aus dem Plan erkennen (Werkzeug „Erkennen“, Klick auf die Außenwand) oder zeichnen.',
    );
    const d = t ? parseNum(t) : null;
    if (d === null || !(d > 0 && d < 2)) return;
    const polys = umrissAusRaeumen(raeume, d);
    if (!polys.length) return;
    const neu = polys.map((pts, i) => ({ ...createOutline(pts, polys.length > 1 ? `BGF ${i + 1}` : 'BGF'), bemerkung: naeherungsVermerk(d), pruefen: true }));
    st.update((p) => mapStorey(p, storey.id, (s) => ({ ...s, shapes: [...neu, ...s.shapes] })), 'BGF-Umriss anlegen');
  };
  return (
    <div className="button-row">
      <button className="small" onClick={() => void anlegen()} title="Näherung: Räume um die Wanddicke erweitert">
        BGF-Umriss aus Räumen + Wanddicke …
      </button>
    </div>
  );
}

/** Leeres Geschoss: „BGF-Umriss aus [Geschoss darunter] übernehmen“ – nur die Geometrie, zum Prüfen markiert (F-18) */
export function UmrissUebernehmen() {
  const storey = useActiveStorey();
  const project = useEditor((s) => s.project);
  if (storey.shapes.some((s) => s.kind === 'outline')) return null;
  const unten = geschossDarunter(project, storey);
  if (!unten || !unten.shapes.some((s) => s.kind === 'outline')) return null;
  return (
    <div className="button-row">
      <button
        className="small"
        title="Kopiert nur die Umrissgeometrie (ohne Dach, Körperhöhe, Höhenversatz, Umschließung) und markiert sie zum Prüfen"
        onClick={() => {
          const neu = umrisseUebernehmen(unten);
          useEditor.getState().update((p) => mapStorey(p, storey.id, (s) => ({ ...s, shapes: [...neu, ...s.shapes] })), 'BGF-Umriss anlegen');
          useEditor.getState().setView({ showGhost: true });
        }}
      >
        BGF-Umriss aus „{unten.name}“ übernehmen
      </button>
    </div>
  );
}
