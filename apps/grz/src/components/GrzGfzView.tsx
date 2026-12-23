import { Fragment, lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { fmt2, fmtPercent, runden } from '@core/format';
import { LAGEPLAN_NUTZUNGEN, VERSIEGELUNGEN } from '@core/lageplan';
import type { BauNVOFassung, BauOFassung, Einstufung, Gebietsart, LageplanFlaeche, LageplanNutzung, MassNutzung, OutlineShape, RoomShape, Versiegelung } from '@core/model';
import { GEBIETSARTEN } from '@core/model';
import type { Point } from '@core/geometry';
import { DatumField, Field, NumberField, TextField } from '@core/ui/fields';
import type { KennzahlArt } from '../texte';
import type { Anrechnung, Kennzahl, Status, VollgeschossPruefung } from '../massNutzung';
import { aktiveVariante, anrechnungRegel, BAUNVO_FASSUNGEN, BAUO_FASSUNGEN, baunvoLabel, bauoLabel, einstufungOffen, massNachweis, recht, varianten, variantenVergleich } from '../massNutzung';
import { flaechenAktion, mapFlaeche, removeFlaeche, setMassNutzung, useGrz } from '../store';
import {
  anrechnungErklaerung,
  anrechnungRegelId,
  AUFENTHALT,
  ANRECHNUNG,
  BILANZ_REST,
  BILANZ_UEBER,
  bmzArt,
  einstufungText,
  flaechenVergleich,
  garagenFreiText,
  GELAENDE_QUELLE,
  GF_ART,
  GF_ART_KURZ,
  gfzArt,
  raeumeZaehlenZur,
  HAFTUNG,
  kennzahlWert,
  roemisch,
  STATUS,
  vollgeschosseZulaessig,
  zahl,
} from '../texte';
import { LageplanEditor } from './LageplanEditor';
import { areaMP, unionAll } from '@core/polygon';
import { polygonArea } from '@core/geometry';
import { HilfeKnopf, useHilfe } from '@core/ui/Nachschlagewerk';
import { StammdatenKnopf } from '@core/ui/Stammdaten';
import { Hinweisliste } from '@core/ui/Bericht';
import { Flaeche, FlaechenSpalte, Karte, ZeichenKarte } from '@core/ui/Karte';
import { Leerzustand } from '@core/ui/Leerzustand';
import { MarkenKnopf } from '@core/ui/Marke';
import { BreitenLeiste } from '@core/ui/Leiste';
import { teilFormel } from '@core/flaechenZerlegung';
import { flaechenNummern, rechenweg, teilName } from '../rechenweg';

/** Sperrgrund in der Flächentabelle: Nutzung und Versiegelung eines Nachbargrundstücks zählen nirgends */
const NACHBAR_GRUND = 'Erst „Nachbar“ abwählen';

const Gelaende3D = lazy(() => import('./Gelaende3D'));

/** Bedeutung der Wahl „Garagen neben dem Haus“ */
const GARAGEN_WAHL = {
  '1990': {
    offen: 'Geschossfläche und Baumasse ohne und mit den Garagen',
    frei: 'in den Abstandsflächen zulässig (§ 20 Abs. 4) oder nach § 21a Abs. 4 außer Betracht',
    zaehlt: 'weder in den Abstandsflächen zulässig noch nach § 21a Abs. 4 außer Betracht',
  },
  '1968': {
    offen: 'Geschossfläche und Baumasse ohne und mit den Garagen',
    frei: 'nicht auf die Grundfläche angerechnet oder in den Abstandsflächen zulässig (strittig, mit der Bauaufsicht klären)',
    zaehlt: 'zählen mit, soweit sie auf die Grundfläche angerechnet werden',
  },
  '1962': {
    offen: 'Geschossfläche und Baumasse ohne und mit den Garagen',
    frei: 'zählen nicht, soweit sie nicht auf die Grundfläche angerechnet werden (§ 19 Abs. 5)',
    zaehlt: 'zählen mit, soweit sie auf die Grundfläche angerechnet werden',
  },
};

/**
 * GRZ/GFZ-Nachweis: Festsetzungen des Bebauungsplans, Lageplan mit Flächen und der Nachweis
 * nach der für das Plandatum maßgebenden BauNVO und Bauordnung NRW.
 */
export function GrzGfzView() {
  const project = useGrz((s) => s.project);
  const selected = useGrz((s) => s.selected);
  const selectedIds = useGrz((s) => s.selectedIds);
  const ansicht = useGrz((s) => s.ansicht);
  const [begruendungen, setBegruendungen] = useState(false);
  // Nachweis nachrangig rechnen: Ziehen und Tippen bleiben flüssig, die Kennzahlen folgen einen Augenblick später
  const nachweisStand = useDeferredValue(project);
  const n = useMemo(() => massNachweis(nachweisStand), [nachweisStand]);
  // Nummern wie im Druck (eigene Flächen in Listenfolge) und Rechenweg
  const nummern = useMemo(() => flaechenNummern(n), [n]);
  const rw = useMemo(() => rechenweg(n, nummern), [n, nummern]);
  // Varianten (Lageplan-Flächen „nur in Variante B“): Kennzahlen nebeneinander, nur wenn es mehr als eine gibt
  const variante = aktiveVariante(nachweisStand);
  const vergleich = useMemo(() => (varianten(nachweisStand).length > 1 ? variantenVergleich(nachweisStand) : []), [nachweisStand]);
  const m = project.massNutzung ?? {};
  const st = useGrz.getState();
  const setM = (patch: Partial<MassNutzung>) => st.update((p) => setMassNutzung(p, patch), undefined, 'Festsetzung ändern');
  const auto = recht({ ...m, baunvo: undefined, bauo: undefined });
  const flaechen = project.lageplan?.flaechen ?? [];
  // offene Fälle aus dem Nachweis selbst: Lageplan-Flächen, Gebäudeteile und Kellergeschosse außerhalb der Hauptanlage – dazu
  // die Flächen anderer Varianten (die Einstufung gilt für alle)
  const regelOffen = (x: LageplanNutzung) => anrechnungRegel(x, n.recht.baunvo, m.gebietsart) === 'pruefen';
  const offeneNutzungen = LAGEPLAN_NUTZUNGEN.filter(
    (x) =>
      regelOffen(x.id) &&
      (n.lageplan.some((l) => !l.nachbar && l.nutzung === x.id) || flaechen.some((f) => !f.nachbar && f.nutzung === x.id) || (x.id === 'unterirdisch' && (n.unterirdisch?.flaeche ?? 0) > 0.005)),
  );
  const updFlaeche = (id: string, patch: Partial<LageplanFlaeche>) => st.update((p) => mapFlaeche(p, id, (f) => ({ ...f, ...patch })), undefined, flaechenAktion(patch));
  const sel = selectedIds.length <= 1 ? flaechen.find((f) => f.id === selected) : undefined;
  const mehrere = selectedIds.length > 1 ? flaechen.filter((f) => selectedIds.includes(f.id)) : [];
  const updAlle = (patch: Partial<LageplanFlaeche>) =>
    st.update(
      (p) => {
        let next = p;
        for (const f of mehrere) next = mapFlaeche(next, f.id, (x) => ({ ...x, ...patch }));
        return next;
      },
      undefined,
      flaechenAktion(patch),
    );
  // Auswahl im Plan: ihre Eigenschaften in der Karte darunter zeigen, auch wenn die Tabelle gerollt ist – bei Auswahl in
  // der Tabelle bleibt sie stehen, sonst verschwände die angeklickte Zeile
  const ausTabelle = useRef(false);
  const eigenschaften = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ausTabelle.current) eigenschaften.current?.scrollIntoView?.({ block: 'nearest' });
    ausTabelle.current = false;
  }, [selected, selectedIds]);
  const gleich = <T,>(werte: T[]): T | undefined => (werte.length && werte.every((v) => v === werte[0]) ? werte[0] : undefined);
  const setVollgeschoss = (storeyId: string, v: boolean | undefined) =>
    st.update((p) => ({ ...p, storeys: p.storeys.map((s) => (s.id === storeyId ? { ...s, vollgeschoss: v } : s)) }), undefined, 'Vollgeschoss festlegen');
  const setBplan = (patch: { nummer?: string; name?: string }) =>
    st.update(
      (p) => {
        const b = { ...(p.meta.bebauungsplan ?? {}), ...patch };
        const leer = !b.nummer?.trim() && !b.name?.trim();
        return { ...p, meta: { ...p.meta, bebauungsplan: leer ? undefined : b } };
      },
      undefined,
      'Bebauungsplan ändern',
    );
  // Gebäudeteile: Umrisse oberirdischer Geschosse, sobald ein Geschoss mehrere hat (oder einer gekennzeichnet ist)
  const gebaeudeteile = project.storeys.flatMap((s) => {
    const os = s.shapes.filter((x): x is OutlineShape => x.kind === 'outline' && !x.subtract);
    return os.length > 1 || os.some((o) => o.anlage) ? os.map((o) => ({ storey: s.name, o })) : [];
  });
  const setAnlage = (id: string, anlage: OutlineShape['anlage']) =>
    st.update(
      (p) => ({ ...p, storeys: p.storeys.map((s) => ({ ...s, shapes: s.shapes.map((x) => (x.id === id && x.kind === 'outline' ? { ...x, anlage } : x)) })) }),
      undefined,
      'Gebäudeteil einstufen',
    );
  const setAufenthalt = (storeyId: string, roomId: string, v: RoomShape['aufenthalt']) =>
    st.update(
      (p) => ({
        ...p,
        storeys: p.storeys.map((s) => (s.id === storeyId ? { ...s, shapes: s.shapes.map((r) => (r.id === roomId && r.kind === 'room' ? { ...r, aufenthalt: v } : r)) } : s)),
      }),
      undefined,
      'Aufenthaltsraum festlegen',
    );
  // Grundstücksfläche im Bauland (§ 19 Abs. 3): eingetragener Wert ist maßgebend; Grenze bzw. Lageplan nur als Vergleich oder Ersatz
  const gEingetragen = project.meta.grundstueck.flaeche !== undefined && project.meta.grundstueck.flaeche > 0;
  const ersatzFlaeche = n.grundstueck.grenze ?? n.grundstueck.ausLageplan;
  const grundstueckHinweis = gEingetragen
    ? n.grundstueck.grenze !== undefined
      ? `maßgebend: eingetragener Wert; gezeichnete Grenze ${fmt2(n.grundstueck.grenze)} m²`
      : 'Nur Bauland hinter der Straßenbegrenzungslinie (§ 19 Abs. 3 BauNVO); bei Bedarf weniger als die Katasterfläche.'
    : n.grundstueck.grenze !== undefined
      ? `leer: gezeichnete Grenze ${fmt2(n.grundstueck.grenze)} m²`
      : n.grundstueck.ausLageplan !== undefined
        ? `leer: Summe der Lageplan-Flächen mit Gebäude ${fmt2(n.grundstueck.ausLageplan)} m² – besser laut Kataster eintragen`
        : 'nur die Fläche im Bauland hinter der Straßenbegrenzungslinie (§ 19 Abs. 3 BauNVO)';
  const vgFehler =
    !m.vollgeschosseZwingend && m.vollgeschosseMin !== undefined && m.vollgeschosseMax !== undefined && m.vollgeschosseMin > m.vollgeschosseMax ? 'Mindestens ist größer als höchstens.' : undefined;
  const vonHand = n.geschosse.filter((g) => !g.automatisch).length;
  // nur bei BauNVO 1990 (dort steht das Feld und die Meldung); ein alter Wert aus 1990 macht andere Fassungen nicht ungültig
  const grz2Fehler = n.recht.baunvo === '1990' && m.grzIIMax !== undefined && m.grz !== undefined && m.grzIIMax < m.grz ? 'Kleiner als die GRZ – die GRZ II umfasst die Hauptanlage mit.' : undefined;
  return (
    // Richtung C (docs/design.md „Fläche und Karten“): drei Karten auf der Fläche, jede scrollt für sich
    <Flaeche className="grz-view">
      <BreitenLeiste schluessel="grz:breite:eingaben" vorgabe={300} min={240} max={440} titel="Breite der Eingaben">
        <Karte titel="Projekt und Grundstück" className="grz-fest">
          <StammdatenKnopf project={project} onAendern={(meta, name) => st.update((p) => ({ ...p, meta, name }), undefined, 'Stammdaten ändern')} />
          <div id="grz-grundstueck">
            <Field label="Grundstücksfläche im Bauland [m²]" hint={grundstueckHinweis}>
              <NumberField
                value={project.meta.grundstueck.flaeche}
                allowEmpty
                min={0}
                placeholder={ersatzFlaeche !== undefined ? fmt2(ersatzFlaeche) : ''}
                onChange={(v) => st.update((p) => ({ ...p, meta: { ...p.meta, grundstueck: { ...p.meta.grundstueck, flaeche: v } } }), undefined, 'Grundstücksfläche ändern')}
              />
            </Field>
          </div>
          {n.recht.baunvo !== '1962' && (
            <Field label="Anteil an Gemeinschaftsanlagen [m²]" hint="nur bei Festsetzung: wird der Grundstücksfläche hinzugerechnet (§ 21a Abs. 2 BauNVO)">
              <NumberField value={m.gemeinschaftsanlagen} allowEmpty min={0} onChange={(v) => setM({ gemeinschaftsanlagen: v || undefined })} />
            </Field>
          )}
          <h3>Bebauungsplan</h3>
          <div className="field-row grz-bplan-zeile">
            <Field label="Nummer">
              <TextField value={project.meta.bebauungsplan?.nummer ?? ''} onChange={(v) => setBplan({ nummer: v })} />
            </Field>
            <Field label="Name">
              <TextField value={project.meta.bebauungsplan?.name ?? ''} onChange={(v) => setBplan({ name: v })} />
            </Field>
          </div>
          <div className="field-row">
            <Field label="Inkrafttreten">
              <DatumField label="Inkrafttreten des Bebauungsplans" title="bestimmt den Vollgeschossbegriff der Bauordnung" value={m.planDatum} onChange={(v) => setM({ planDatum: v })} />
            </Field>
            <Field label="Öffentliche Auslegung">
              <DatumField label="Öffentliche Auslegung des Planentwurfs" value={m.auslegungDatum} onChange={(v) => setM({ auslegungDatum: v })} />
            </Field>
          </div>
          <p className="field-hint grz-hinweis-zeile">Die Auslegung bestimmt die BauNVO-Fassung (§ 25c); leer = wie Inkrafttreten. Ohne beide Daten: aktuelles Recht (z. B. § 34/35 BauGB).</p>

          <h3 className="grz-h-hilfe">
            Festsetzungen
            <HilfeKnopf thema={['baunvo', 'vollgeschoss']} titel="Festsetzungen" />
          </h3>
          <Field label="Baugebiet (Art der Nutzung)">
            <select value={m.gebietsart ?? ''} onChange={(e) => setM({ gebietsart: (e.target.value || undefined) as Gebietsart | undefined })}>
              <option value="">– nicht angegeben –</option>
              {GEBIETSARTEN.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.id} – {g.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="BauNVO-Fassung">
            <select
              value={m.baunvo ?? 'auto'}
              title={m.baunvo ? BAUNVO_FASSUNGEN.find((f) => f.id === m.baunvo)?.label : `automatisch (${baunvoLabel(auto.baunvo)})`}
              onChange={(e) => setM({ baunvo: e.target.value === 'auto' ? undefined : (e.target.value as BauNVOFassung) })}
            >
              <option value="auto">automatisch ({baunvoLabel(auto.baunvo)})</option>
              {BAUNVO_FASSUNGEN.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label} ({f.zeitraum})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Vollgeschossbegriff">
            <select
              value={m.bauo ?? 'auto'}
              title={m.bauo ? BAUO_FASSUNGEN.find((f) => f.id === m.bauo)?.label : `automatisch (${bauoLabel(auto.bauo)})`}
              onChange={(e) => setM({ bauo: e.target.value === 'auto' ? undefined : (e.target.value as BauOFassung) })}
            >
              <option value="auto">automatisch ({bauoLabel(auto.bauo)})</option>
              {BAUO_FASSUNGEN.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label} ({f.zeitraum})
                </option>
              ))}
            </select>
          </Field>
          <h4>Maß der baulichen Nutzung</h4>
          <div className="field-row">
            <Field label={n.recht.baunvo === '1990' ? 'GRZ (I)' : 'GRZ'}>
              <NumberField value={m.grz} allowEmpty min={0} max={1} ungueltig={!!grz2Fehler} fehlerId="grz-grz2-fehler" onChange={(v) => setM({ grz: v })} />
            </Field>
            <Field label="GFZ">
              <NumberField value={m.gfz} allowEmpty min={0} max={10} onChange={(v) => setM({ gfz: v })} />
            </Field>
          </div>
          {n.recht.baunvo === '1990' && (
            <Field label="GRZ II höchstens" hint="leer = 1,5 × GRZ, höchstens 0,8 (§ 19 Abs. 4 S. 2)">
              <NumberField value={m.grzIIMax} allowEmpty min={0} max={1} ungueltig={!!grz2Fehler} fehlerId="grz-grz2-fehler" onChange={(v) => setM({ grzIIMax: v })} />
              {grz2Fehler && (
                <span id="grz-grz2-fehler" className="feld-meldung" role="alert">
                  {grz2Fehler}
                </span>
              )}
            </Field>
          )}
          <div className="field-row">
            <Field label="GR [m²]">
              <NumberField value={m.grAbsolut} allowEmpty min={0} onChange={(v) => setM({ grAbsolut: v })} />
            </Field>
            <Field label="GF [m²]">
              <NumberField value={m.gfAbsolut} allowEmpty min={0} onChange={(v) => setM({ gfAbsolut: v })} />
            </Field>
          </div>
          <p className="field-hint grz-hinweis-zeile">Grund- und Geschossfläche als Höchstmaß in m² (§ 16 Abs. 2) – nur, wenn der Plan sie statt GRZ/GFZ festsetzt.</p>
          {n.recht.baunvo !== '1962' && (
            <label className="toggle block" title="nur, wenn der Bebauungsplan es festsetzt oder als Ausnahme vorsieht und sie zugelassen ist">
              <input type="checkbox" checked={!!m.garagenGfFrei} onChange={(e) => setM({ garagenGfFrei: e.target.checked || undefined })} />
              Garagen in Vollgeschossen zählen nicht zur Geschossfläche und Baumasse (festgesetzt bzw. als Ausnahme zugelassen, § 21a Abs. 4 Nr. 3)
            </label>
          )}
          {n.garagenWaehlbar && (
            <Field label="Garagen neben dem Haus" hint="für Geschossfläche und Baumasse">
              <select
                value={m.garagenAbstand ?? ''}
                title={GARAGEN_WAHL[n.recht.baunvo][m.garagenAbstand ?? 'offen']}
                onChange={(e) => setM({ garagenAbstand: (e.target.value || undefined) as MassNutzung['garagenAbstand'] })}
              >
                <option value="">offen – beides angeben</option>
                <option value="frei">zählen nicht</option>
                <option value="zaehlt">zählen mit</option>
              </select>
            </Field>
          )}
          <div className="field-row">
            <Field label="BMZ" hint="Baumassenzahl (§ 21)">
              <NumberField value={m.bmz} allowEmpty min={0} max={20} onChange={(v) => setM({ bmz: v })} />
            </Field>
            <span className="field grz-platz" aria-hidden />
          </div>
          <h4>Vollgeschosse</h4>
          {m.vollgeschosseZwingend ? (
            <Field label="Anzahl (zwingend)">
              <NumberField value={m.vollgeschosseMax} allowEmpty min={0} max={40} digits={0} onChange={(v) => setM({ vollgeschosseMax: v === undefined ? undefined : Math.round(v) })} />
            </Field>
          ) : (
            <div className="field-row">
              <Field label="mindestens">
                <NumberField
                  value={m.vollgeschosseMin}
                  allowEmpty
                  min={0}
                  max={40}
                  digits={0}
                  ungueltig={!!vgFehler}
                  fehlerId="grz-vg-fehler"
                  onChange={(v) => setM({ vollgeschosseMin: v === undefined ? undefined : Math.round(v) })}
                />
              </Field>
              <Field label="höchstens">
                <NumberField
                  value={m.vollgeschosseMax}
                  allowEmpty
                  min={0}
                  max={40}
                  digits={0}
                  ungueltig={!!vgFehler}
                  fehlerId="grz-vg-fehler"
                  onChange={(v) => setM({ vollgeschosseMax: v === undefined ? undefined : Math.round(v) })}
                />
              </Field>
            </div>
          )}
          {vgFehler && (
            <p id="grz-vg-fehler" className="feld-meldung" role="alert">
              {vgFehler}
            </p>
          )}
          <label className="toggle block">
            <input type="checkbox" checked={!!m.vollgeschosseZwingend} onChange={(e) => setM({ vollgeschosseZwingend: e.target.checked || undefined })} />
            zwingend (genau diese Zahl)
          </label>
          {n.recht.baunvo === '1990' && (
            <label className="toggle block" title="nur, wenn der Bebauungsplan es festsetzt">
              <input type="checkbox" checked={!!m.aufenthaltNichtVollgeschoss} onChange={(e) => setM({ aufenthaltNichtVollgeschoss: e.target.checked || undefined })} />
              Aufenthaltsräume in Nicht-Vollgeschossen zur Geschossfläche rechnen (§ 20 Abs. 3 S. 2 BauNVO)
            </label>
          )}
          <h4>Höhen</h4>
          <div className="field-row">
            <Field label="Traufhöhe [m]">
              <NumberField value={m.traufhoeheMax} allowEmpty min={0} max={100} onChange={(v) => setM({ traufhoeheMax: v })} />
            </Field>
            <Field label="Firsthöhe [m]">
              <NumberField value={m.firsthoeheMax} allowEmpty min={0} max={100} onChange={(v) => setM({ firsthoeheMax: v })} />
            </Field>
          </div>
          <p className="field-hint grz-hinweis-zeile">Höchstmaße erscheinen als Hinweis im Nachweis; sie werden nicht berechnet, sondern im Schnitt nachgewiesen.</p>

          <h3>Annahmen für die Berechnung</h3>
          <Field
            label={n.recht.bauo === 'nw1962' ? 'festgelegte Geländeoberfläche [m]' : 'Geländeoberfläche [m]'}
            hint={
              m.gelaende === undefined
                ? n.gelaende.quelle === 'annahme'
                  ? 'leer: ±0,00 angenommen'
                  : `leer: ${GELAENDE_QUELLE[n.gelaende.quelle]}, im Mittel ${fmt2(n.gelaende.hoehe)} m – je Geschoss entlang seiner Außenwände`
                : 'über ±0,00 – gilt für alle Geschosse'
            }
          >
            <NumberField value={m.gelaende} allowEmpty placeholder={fmt2(n.gelaende.hoehe)} onChange={(v) => setM({ gelaende: v })} />
          </Field>
          <div className="field-row">
            <Field label="Decken-/Dachaufbau [m]" hint="leer = 0,30 m; für die lichte Höhe abgezogen">
              <NumberField value={m.dachaufbau} allowEmpty min={0} max={2} placeholder="0,30" onChange={(v) => setM({ dachaufbau: v })} />
            </Field>
            {(n.aufenthaltZaehlt || n.bmz) && (
              <Field label="Wandzuschlag [m]" hint="leer = 0,25 m">
                <NumberField value={m.wandzuschlag} allowEmpty min={0} max={2} placeholder="0,25" onChange={(v) => setM({ wandzuschlag: v })} />
              </Field>
            )}
          </div>
          {(n.recht.bauo === 'nw1962' || n.aufenthaltZaehlt || n.bmz) && (
            <label className="toggle block" title={n.recht.bauo === 'nw1962' ? 'BauO NW 1962/1970 § 59' : 'nur, wenn die Bauaufsicht es gestattet (z. B. § 46 Abs. 1 S. 3 BauO NRW 2018)'}>
              <input type="checkbox" checked={!!m.einfamilienhaus} onChange={(e) => setM({ einfamilienhaus: e.target.checked || undefined })} />
              {n.recht.bauo === 'nw1962' ? 'Einfamilienhaus (lichte Höhe für Aufenthaltsräume 2,30 statt 2,50 m)' : 'kleines Wohngebäude: lichte Höhe 2,30 statt 2,40 m gestattet'}
            </label>
          )}
          {gebaeudeteile.length > 0 && (
            <>
              <h4>Gebäudeteile</h4>
              <p className="muted small-text">Angebaute Garagen, Carports oder Gartenhäuser aus der IFC zählen als Anlage (§ 19 Abs. 4 bzw. § 21a), nicht als Hauptanlage.</p>
              {gebaeudeteile.map(({ storey, o }) => (
                <Field key={o.id} label={`${storey} · ${o.name || 'Umriss'} · ${fmt2(polygonArea(o.points))} m²`}>
                  <select value={o.anlage ?? ''} onChange={(e) => setAnlage(o.id, (e.target.value || undefined) as OutlineShape['anlage'])}>
                    <option value="">Hauptanlage</option>
                    <option value="garage">Garage / Carport</option>
                    <option value="nebenanlage">Nebenanlage</option>
                  </select>
                </Field>
              ))}
            </>
          )}
          {offeneNutzungen.length > 0 && (
            <>
              <h4>Einstufung offener Fälle</h4>
              <p className="muted small-text">{baunvoLabel(n.recht.baunvo)} regelt diese Nutzungen nicht eindeutig. Mit der Bauaufsicht klären und hier festlegen.</p>
              {offeneNutzungen.map((x) => (
                <Field key={x.id} label={x.label}>
                  <select
                    value={m.einstufung?.[x.id] ?? 'offen'}
                    onChange={(e) => {
                      const einstufung = { ...(m.einstufung ?? {}) };
                      if (e.target.value === 'offen') delete einstufung[x.id];
                      else einstufung[x.id] = e.target.value as Einstufung;
                      setM({ einstufung });
                    }}
                  >
                    <option value="offen">offen – ohne und mit rechnen</option>
                    <option value="ja">{n.recht.baunvo === '1990' ? 'zählt zur GRZ II' : 'zählt zur Grundfläche'}</option>
                    {n.recht.baunvo === '1990' && <option value="grz1">zählt zur Hauptanlage (GRZ I)</option>}
                    <option value="nein">zählt nicht</option>
                  </select>
                </Field>
              ))}
            </>
          )}
        </Karte>
      </BreitenLeiste>

      {/* Mitte: der Plan füllt seine Karte (er zoomt, sie rollt nicht); Eigenschaften und Flächentabelle rollen darunter.
          Beide Karten teilen sich die Höhe fest – der Plan ändert seine Größe beim Auswählen nicht unter dem Mauszeiger */}
      <FlaechenSpalte wachsend als="main" ariaLabel="Lageplan und Flächen">
        <ZeichenKarte
          className="grz-plan"
          titel={ansicht === 'plan' ? 'Lageplan' : '3D-Ansicht'}
          hilfe={<HilfeKnopf thema={['lageplan', 'gelaende']} titel="Lageplan" />}
          aktionen={
            <div className="segment" role="group" aria-label="Ansicht">
              <button aria-pressed={ansicht === 'plan'} onClick={() => st.setAnsicht('plan')}>
                Lageplan
              </button>
              <button aria-pressed={ansicht === '3d'} onClick={() => st.setAnsicht('3d')} title="Gebäude, Gelände und Lageplan-Flächen in 3D – Vollgeschosse farbig">
                3D
              </button>
            </div>
          }
        >
          {ansicht === 'plan' ? (
            <LageplanEditor n={n} />
          ) : (
            <Suspense fallback={<Leerzustand aufFlaeche>3D-Ansicht wird geladen …</Leerzustand>}>
              <Gelaende3D project={project} n={n} />
            </Suspense>
          )}
        </ZeichenKarte>
        <Karte className="grz-flaechen" titel="Flächen" hilfe={<HilfeKnopf thema="ueberlagerung" titel="Überlagerungen" />}>
          {flaechen.length === 0 && <Leerzustand klein>Noch keine Flächen – im Lageplan zeichnen. Hier stehen dann Nutzung, Versiegelung und Anrechnung.</Leerzustand>}
          {mehrere.length > 0 && (
            <div className="lp-eigenschaften" ref={eigenschaften}>
              <strong className="lp-eigenschaften-titel">
                {mehrere.length} Flächen gewählt · {fmt2(areaMP(unionAll(mehrere.map((f) => f.points))))} m²
              </strong>
              <Field label="Nutzung">
                <select value={gleich(mehrere.map((f) => f.nutzung)) ?? ''} onChange={(e) => e.target.value && updAlle({ nutzung: e.target.value as LageplanNutzung })}>
                  {gleich(mehrere.map((f) => f.nutzung)) === undefined && <option value="">unterschiedlich</option>}
                  {LAGEPLAN_NUTZUNGEN.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Versiegelung">
                <select value={gleich(mehrere.map((f) => f.versiegelung)) ?? ''} onChange={(e) => e.target.value && updAlle({ versiegelung: e.target.value as Versiegelung })}>
                  {gleich(mehrere.map((f) => f.versiegelung)) === undefined && <option value="">unterschiedlich</option>}
                  {VERSIEGELUNGEN.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Nachbargrundstück">
                <select
                  value={(() => {
                    const g = gleich(mehrere.map((f) => !!f.nachbar));
                    return g === undefined ? '' : g ? 'ja' : 'nein';
                  })()}
                  onChange={(e) => e.target.value && updAlle({ nachbar: e.target.value === 'ja' || undefined })}
                >
                  {gleich(mehrere.map((f) => !!f.nachbar)) === undefined && <option value="">unterschiedlich</option>}
                  <option value="nein">eigenes Grundstück</option>
                  <option value="ja">Nachbar (zählt nicht)</option>
                </select>
              </Field>
              <Field label="Höhe der Oberfläche [m]" hint="über ±0,00 – für alle gewählten Flächen">
                <NumberField value={gleich(mehrere.map((f) => f.hoehe))} allowEmpty placeholder="unterschiedlich" onChange={(v) => v !== undefined && updAlle({ hoehe: v })} />
              </Field>
              <div className="lp-eigenschaften-fuss">
                <button
                  className="small danger"
                  onClick={() =>
                    st.update(
                      (p) =>
                        removeFlaeche(
                          p,
                          mehrere.map((f) => f.id),
                        ),
                      undefined,
                      'Flächen löschen',
                    )
                  }
                >
                  {mehrere.length} Flächen löschen
                </button>
              </div>
            </div>
          )}
          {sel && (
            <div className="lp-eigenschaften" key={sel.id} ref={eigenschaften}>
              <strong className="lp-eigenschaften-titel">
                {nummern.has(sel.id) ? `Fläche ${nummern.get(sel.id)}` : 'Fläche'} · {sel.name || 'ohne Bezeichnung'}
              </strong>
              <Field label="Bezeichnung">
                <TextField value={sel.name} onChange={(v) => updFlaeche(sel.id, { name: v })} />
              </Field>
              <Field label="Nutzung">
                <select
                  value={sel.nutzung}
                  disabled={sel.nachbar}
                  title={sel.nachbar ? 'Erst „eigenes Grundstück“ wählen' : undefined}
                  onChange={(e) => updFlaeche(sel.id, { nutzung: e.target.value as LageplanNutzung })}
                >
                  {LAGEPLAN_NUTZUNGEN.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Versiegelung">
                <select
                  value={sel.versiegelung}
                  disabled={sel.nachbar}
                  title={sel.nachbar ? 'Erst „eigenes Grundstück“ wählen' : undefined}
                  onChange={(e) => updFlaeche(sel.id, { versiegelung: e.target.value as Versiegelung })}
                >
                  {VERSIEGELUNGEN.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Nachbargrundstück">
                <select value={sel.nachbar ? 'ja' : 'nein'} onChange={(e) => updFlaeche(sel.id, { nachbar: e.target.value === 'ja' || undefined })}>
                  <option value="nein">eigenes Grundstück</option>
                  <option value="ja">Nachbar (zählt nicht)</option>
                </select>
              </Field>
              <Field label="Höhe der Oberfläche [m]" hint="über ±0,00 – für die Geländeoberfläche">
                <NumberField value={sel.hoehe} allowEmpty onChange={(v) => updFlaeche(sel.id, { hoehe: v })} />
              </Field>
              <Field label="Variante" hint="z. B. „mit Terrasse“ nur in Variante B">
                <select value={sel.variante ?? ''} onChange={(e) => updFlaeche(sel.id, { variante: e.target.value || undefined })}>
                  <option value="">alle Varianten</option>
                  {['A', 'B', 'C', 'D'].map((v) => (
                    <option key={v} value={v}>
                      nur Variante {v}
                    </option>
                  ))}
                </select>
              </Field>
              <KantenLaengen pts={sel.points} onChange={(pts) => updFlaeche(sel.id, { points: pts })} />
              <TeilflaechenListe f={rw.flaechen.find((x) => x.id === sel.id)} />
              <div className="lp-eigenschaften-fuss">
                <button className="small danger" onClick={() => st.update((p) => removeFlaeche(p, sel.id), undefined, 'Fläche löschen')}>
                  Fläche löschen
                </button>
              </div>
            </div>
          )}
          {flaechen.length > 0 && (
            <table className="summary-table text felder grz-tabelle grz-flaechen-tabelle">
              <thead>
                <tr>
                  <th className="num" title="Nummer wie im Plan und im Druck">
                    Nr.
                  </th>
                  <th>Fläche</th>
                  <th>Nutzung · Versiegelung</th>
                  <th className="num" title="eindeutig zugeordnete Fläche außerhalb des Gebäudes – Überlagerungen zählen nur einmal">
                    m²
                  </th>
                  <th title="Anrechnung auf die Grundfläche (§ 19 BauNVO)">GR</th>
                </tr>
              </thead>
              <tbody>
                {flaechen.map((f) => {
                  const post = n.lageplan.find((x) => x.id === f.id);
                  return (
                    <tr key={f.id} className={`${f.nachbar || (f.variante && f.variante !== variante) ? 'nachbar' : ''}${selectedIds.includes(f.id) ? ' selected' : ''}`}>
                      <td className="num">{nummern.get(f.id) ?? ''}</td>
                      <td>
                        <button
                          className="link"
                          aria-pressed={selectedIds.includes(f.id)}
                          onClick={(e) => {
                            ausTabelle.current = true;
                            if (e.shiftKey || e.ctrlKey || e.metaKey) st.toggleSelect(f.id);
                            else st.select(f.id);
                          }}
                          title="Im Lageplan auswählen (Umschalt: mehrere)"
                        >
                          {f.name || 'Fläche'}
                        </button>
                        {f.variante && <span className="muted small-text"> · Variante {f.variante}</span>}
                        <label className="toggle small-text">
                          <input type="checkbox" checked={!!f.nachbar} onChange={(e) => updFlaeche(f.id, { nachbar: e.target.checked || undefined })} />
                          Nachbar
                        </label>
                      </td>
                      <td>
                        <select
                          value={f.nutzung}
                          aria-label={`Nutzung ${f.name || 'Fläche'}`}
                          title={f.nachbar ? NACHBAR_GRUND : LAGEPLAN_NUTZUNGEN.find((x) => x.id === f.nutzung)?.label}
                          disabled={f.nachbar}
                          onChange={(e) => updFlaeche(f.id, { nutzung: e.target.value as LageplanNutzung })}
                        >
                          {LAGEPLAN_NUTZUNGEN.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={f.versiegelung}
                          aria-label={`Versiegelung ${f.name || 'Fläche'}`}
                          title={f.nachbar ? NACHBAR_GRUND : VERSIEGELUNGEN.find((x) => x.id === f.versiegelung)?.label}
                          disabled={f.nachbar}
                          onChange={(e) => updFlaeche(f.id, { versiegelung: e.target.value as Versiegelung })}
                        >
                          {VERSIEGELUNGEN.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num" title={post ? `Fläche ${fmt2(post.flaeche)} m², außerhalb des Gebäudes ${fmt2(post.flaecheAussen)} m²` : undefined}>
                        {fmt2(post?.flaecheEindeutig ?? 0)}
                        {post && post.ueberlagert > 0.05 && <div className="muted small-text">{fmt2(post.ueberlagert)} überlagert</div>}
                      </td>
                      <td>
                        {f.nachbar ? (
                          <span className="muted small-text">Nachbar</span>
                        ) : (
                          <AnrechnungMarke a={post?.anrechnung ?? 'nein'} regel={post?.regel ?? 'nein'} nutzung={f.nutzung} baunvo={n.recht.baunvo} />
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr className="summe">
                  <td colSpan={3}>Summe (jede Stelle einmal)</td>
                  <td className="num">{fmt2(n.lageplan.filter((x) => !x.nachbar).reduce((a, x) => a + x.flaecheEindeutig, 0))}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          )}
        </Karte>
      </FlaechenSpalte>

      <BreitenLeiste schluessel="grz:breite:nachweis" vorgabe={380} min={320} max={600} seite="rechts" titel="Breite des Nachweises">
        <Karte className="grz-nachweis" titel="Nachweis" hilfe={<HilfeKnopf thema={['grz', 'gfz', 'baunvo']} titel="GRZ/GFZ" />}>
          <p className="muted small-text">
            {baunvoLabel(n.recht.baunvo)} · Vollgeschosse nach {bauoLabel(n.recht.bauo)}
            {n.grundstueck.flaeche !== undefined &&
              ` · Grundstück ${n.grundstueck.gemeinschaftsanlagen !== undefined ? `${fmt2(n.grundstueck.basis!)} m² + ${fmt2(n.grundstueck.gemeinschaftsanlagen)} m² Gemeinschaftsanlagen` : `${fmt2(n.grundstueck.flaeche)} m²`}${n.grundstueck.quelle === 'lageplan' ? ' (aus dem Lageplan)' : ''}`}
          </p>
          {vergleich.length > 1 && (
            <div>
              <div className="button-row">
                <span className="muted small-text">Variante:</span>
                <div className="segment" role="group" aria-label="Variante">
                  {vergleich.map(({ variante: v }) => (
                    <button key={v} aria-pressed={v === variante} onClick={() => setM({ variante: v === 'A' ? undefined : v })}>
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <table className="summary-table text">
                <thead>
                  <tr>
                    <th>Variante</th>
                    <th className="num">{n.recht.baunvo === '1990' ? 'GRZ I' : 'GRZ'}</th>
                    {n.recht.baunvo === '1990' && <th className="num">GRZ II</th>}
                    <th className="num">GFZ</th>
                  </tr>
                </thead>
                <tbody>
                  {vergleich.map(({ variante: v, n: nv }) => (
                    <tr key={v} className={v === variante ? 'selected' : undefined}>
                      <td>{v}</td>
                      <td className="num">{kennzahlWert(nv.grz)}</td>
                      {n.recht.baunvo === '1990' && <td className="num">{nv.grz2 ? kennzahlWert(nv.grz2) : '–'}</td>}
                      <td className="num">{kennzahlWert(nv.gfz)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="metric-row grz-kennzahlen">
            <KpiZeile titel={n.recht.baunvo === '1990' ? 'GRZ I' : 'GRZ'} k={n.grz} einheit="Grundfläche" kurz={n.recht.baunvo === '1990' ? 'GR I' : 'GR'} />
            {n.grz2 && <KpiZeile titel="GRZ II" k={n.grz2} einheit="mit § 19 Abs. 4" kurz="GR II" />}
            <KpiZeile titel="GFZ" k={n.gfz} einheit="Geschossfläche" kurz="GF" art={gfzArt(n)} />
            {n.bmz && <KpiZeile titel="BMZ" k={n.bmz} einheit="Baumasse" kurz="BM" art={bmzArt(n)} />}
            <div className={kachelKlasse(n.vollgeschosse.status)}>
              <div className="metric-kopf">
                <span>Vollgeschosse</span>
                <StatusMarke s={n.vollgeschosse.status} />
              </div>
              <strong>{roemisch(n.vollgeschosse.anzahl)}</strong>
              <small>{vollgeschosseZulaessig(n.vollgeschosse, '') || 'keine Festsetzung'}</small>
              <small>
                Vollgeschosse:{' '}
                {n.geschosse
                  .filter((g) => g.vollgeschoss)
                  .map((g) => g.name)
                  .join(', ') || 'keine'}
              </small>
              {n.geschosse.some(einstufungOffen) && (
                <small className="grz-metric-offen">
                  prüfen:{' '}
                  {n.geschosse
                    .filter(einstufungOffen)
                    .map((g) => g.name)
                    .join(', ')}
                </small>
              )}
              {vonHand > 0 && <small>davon {vonHand === 1 ? 'eines' : vonHand} von Hand festgelegt</small>}
            </div>
          </div>
          <AbsolutTabelle
            zeilen={[
              { titel: n.recht.baunvo === '1990' ? 'GR I' : 'GR', a: n.grAbsolut },
              { titel: 'GR II', a: n.gr2Absolut, zusatz: '§ 19 Abs. 4 S. 2' },
              { titel: 'GF', a: n.gfAbsolut },
            ]}
          />
          <details className="grz-rechenweg-app">
            <summary>Rechenweg</summary>
            <ul className="grz-formeln">
              {rw.formeln.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </details>
          {n.garagenFrei !== undefined && n.garagenFrei > 0 && <p className="small-text">{garagenFreiText(n.recht.baunvo, n.garagenFrei)}</p>}

          <div className="grz-h3-zeile">
            <h3>
              Vollgeschosse
              <HilfeKnopf thema={['vollgeschoss', 'gelaende']} titel="Vollgeschosse" />
            </h3>
            <label className="toggle small-text">
              <input type="checkbox" checked={begruendungen} onChange={(e) => setBegruendungen(e.target.checked)} />
              Begründungen zeigen
            </label>
          </div>
          <table className="summary-table text felder grz-tabelle grz-vg-tabelle">
            <thead>
              <tr>
                <th>Geschoss</th>
                <th className="num" title="Geländeoberfläche entlang der Außenwände des Geschosses in m: Mittel (tiefster – höchster Punkt), über ±0,00">
                  Gelände
                </th>
                <th className="num" title="Oberkante Fußboden des darüberliegenden Geschosses bzw. Dachhaut über der Geländeoberfläche in m">
                  über Gel.
                </th>
                <th className="num" title="Anteil der Grundfläche mit der geforderten lichten Höhe">
                  Anteil
                </th>
                <th title="Einstufung als Vollgeschoss: automatisch aus der Prüfung oder von Hand festgelegt">Vollgeschoss</th>
              </tr>
            </thead>
            <tbody>
              {n.geschosse.map((g) => (
                <Fragment key={g.storeyId}>
                  <tr>
                    <td>{g.name}</td>
                    <td className="num" title={`Quelle: ${GELAENDE_QUELLE[g.gelaende.quelle]}`}>
                      {fmt2(g.gelaende.mittel)}
                      {g.gelaende.max - g.gelaende.min > 0.05 && (
                        <div className="muted small-text">
                          {fmt2(g.gelaende.min)} – {fmt2(g.gelaende.max)}
                        </div>
                      )}
                    </td>
                    <td className="num">{fmt2(g.ueberGelaende)}</td>
                    <td className="num">{g.oberirdisch ? fmtPercent(g.anteil) : '–'}</td>
                    <td>
                      <select
                        className={g.automatisch ? 'grz-wahl' : 'grz-wahl grz-von-hand'}
                        title={`${g.name}: ${einstufungText(g)} – ${g.automatisch ? 'automatisch eingestuft, von Hand festlegen' : 'von Hand festgelegt'}`}
                        aria-label={`Vollgeschoss ${g.name}`}
                        value={g.automatisch ? 'auto' : g.vollgeschoss ? 'ja' : 'nein'}
                        onChange={(e) => setVollgeschoss(g.storeyId, e.target.value === 'auto' ? undefined : e.target.value === 'ja')}
                      >
                        <option value="auto">{autoVollgeschoss(g)}</option>
                        <option value="ja">ja (von Hand)</option>
                        <option value="nein">nein (von Hand)</option>
                      </select>
                      {(g.hauptanlageOffen || g.baumasseHoeheOffen) && (
                        <div className="grz-vg-marke">
                          <span className="marke warnung" title={g.begruendung}>
                            {g.hauptanlageOffen ? 'Lage prüfen' : 'Höhe prüfen'}
                          </span>
                        </div>
                      )}
                    </td>
                  </tr>
                  {begruendungen && (
                    <tr className="zusatz grz-begruendung">
                      <td colSpan={5}>{g.begruendung}</td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>

          <h3>Geschossfläche</h3>
          <table className="summary-table text">
            <thead>
              <tr>
                <th>Geschoss</th>
                <th>zählt als</th>
                <th className="num">GF</th>
              </tr>
            </thead>
            <tbody>
              {n.gfJeGeschoss.map((g) => (
                <tr key={g.storeyId}>
                  <td>{g.name}</td>
                  <td className="muted" title={GF_ART[g.art]}>
                    {GF_ART_KURZ[g.art]}
                  </td>
                  <td className="num">{fmt2(g.flaeche)} m²</td>
                </tr>
              ))}
              <tr className="summe">
                <td colSpan={2}>Summe</td>
                <td className="num">{fmt2(n.gf)} m²</td>
              </tr>
            </tbody>
          </table>

          {n.raeume.length > 0 && (
            <>
              <h3>
                Räume in Nicht-Vollgeschossen
                <HilfeKnopf thema={['aufenthaltsraum', 'gfz']} titel="Aufenthaltsräume" />
              </h3>
              <p className="muted small-text">
                {baunvoLabel(n.recht.baunvo)}: Aufenthaltsräume samt Treppenräumen zählen zur {raeumeZaehlenZur(n)}. Vorschlag aus Nutzung und lichter Höhe nach {bauoLabel(n.recht.bauo)}.
              </p>
              <table className="summary-table text felder grz-tabelle grz-raum-tabelle">
                <thead>
                  <tr>
                    <th>Geschoss</th>
                    <th>Raum und Einstufung</th>
                    <th className="num" title="größte lichte Höhe im Raum">
                      lichte Höhe
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {n.raeume.map((r) => (
                    <tr key={r.roomId} title={r.anforderung.text}>
                      <td>{project.storeys.find((s) => s.id === r.storeyId)?.name}</td>
                      <td>
                        <div>
                          {r.name}
                          {r.zuPruefen && (
                            <>
                              {' '}
                              <span className="marke warnung" title="nach Nutzung Aufenthaltsraum, aber ohne die geforderte lichte Höhe">
                                prüfen
                              </span>
                            </>
                          )}
                        </div>
                        <select
                          className={r.automatisch ? 'grz-wahl' : 'grz-wahl grz-von-hand'}
                          aria-label={`Einstufung ${r.name}`}
                          title={r.automatisch ? `${AUFENTHALT[r.ergebnis]} – automatisch eingestuft, von Hand festlegen` : `${AUFENTHALT[r.ergebnis]} – von Hand festgelegt`}
                          value={r.automatisch ? 'auto' : r.ergebnis}
                          onChange={(e) => setAufenthalt(r.storeyId, r.roomId, e.target.value === 'auto' ? undefined : (e.target.value as 'ja' | 'nein' | 'treppe'))}
                        >
                          <option value="auto">{AUFENTHALT[r.automatisch ? r.ergebnis : r.nachName]} (auto)</option>
                          <option value="ja">Aufenthaltsraum (von Hand)</option>
                          <option value="treppe">Treppenraum (von Hand)</option>
                          <option value="nein">kein Aufenthaltsraum (von Hand)</option>
                        </select>
                        <div className="muted small-text">{r.begruendung}</div>
                      </td>
                      <td className="num">{fmt2(r.maxHoehe)} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {flaechen.some((f) => !f.nachbar) && (
            <>
              <h3>
                Flächenbilanz
                <HilfeKnopf thema="ueberlagerung" titel="Überlagerungen" />
              </h3>
              <table className="summary-table text grz-bilanz">
                <tbody>
                  <tr>
                    <td>Gebäude</td>
                    <td className="num">{fmt2(n.bilanz.gebaeude)} m²</td>
                  </tr>
                  {VERSIEGELUNGEN.map((v) => (
                    <tr key={v.id}>
                      <td>
                        {/* Farbmarke in der Originalfarbe; der Plan rechnet seine Füllung auf der dunklen Zeichenfläche passend vor (planFuellungDunkel) */}
                        <span className="swatch" style={{ background: v.color }} /> {v.label}
                      </td>
                      <td className="num">{fmt2(n.bilanz[v.id])} m²</td>
                    </tr>
                  ))}
                  <tr className="summe">
                    <td>Summe</td>
                    <td className="num">{fmt2(n.bilanz.summe)} m²</td>
                  </tr>
                  {n.bilanz.differenz !== undefined && n.bilanz.differenz > 0.5 && (
                    <tr>
                      <td className="muted">{BILANZ_REST}</td>
                      <td className="num muted">{fmt2(n.bilanz.differenz)} m²</td>
                    </tr>
                  )}
                  {n.bilanz.differenz !== undefined && n.bilanz.differenz < -0.5 && (
                    <tr>
                      <td className="warning">{BILANZ_UEBER}</td>
                      <td className="num warning">{fmt2(-n.bilanz.differenz)} m²</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </>
          )}

          {n.recht.hinweise.length + n.hinweise.length > 0 && (
            <>
              <h3>Hinweise</h3>
              <Hinweisliste
                name="Hinweise"
                zeilen={[
                  ...n.recht.hinweise,
                  ...n.hinweise.map((h) => ({
                    art: h.art === 'bedienung' ? ('muted' as const) : undefined,
                    text: (
                      <span title={h.art === 'bedienung' ? 'Bedienhinweis – erscheint nicht im Nachweis' : undefined}>
                        {h.text}
                        {h.tipp && <span className="muted"> {h.tipp}</span>}
                        {h.feld === 'grundstueck' && (
                          <>
                            {' '}
                            <button className="link" onClick={() => document.querySelector<HTMLInputElement>('#grz-grundstueck input')?.focus()}>
                              zum Feld
                            </button>
                          </>
                        )}
                      </span>
                    ),
                  })),
                ]}
              />
            </>
          )}
          <p className="muted small-text">{HAFTUNG}</p>
        </Karte>
      </BreitenLeiste>
    </Flaeche>
  );
}

/**
 * Kantenlängen der gewählten Fläche, bearbeitbar: Eine Eingabe verschiebt den Endpunkt entlang der Kante; bei einem
 * Rechteck wandert die gegenüberliegende Ecke mit, damit es ein Rechteck bleibt.
 */
function KantenLaengen({ pts, onChange }: { pts: Point[]; onChange: (pts: Point[]) => void }) {
  return (
    <details className="lp-kanten">
      <summary className="small-text">Kantenlängen</summary>
      <div className="lp-kanten-liste">
        {pts.map((a, i) => {
          const b = pts[(i + 1) % pts.length];
          const l = Math.hypot(b.x - a.x, b.y - a.y);
          return (
            <Field key={i} label={`Kante ${i + 1} [m]`}>
              <NumberField value={runden(l, 4)} min={0.01} onChange={(v) => v !== undefined && onChange(kanteSetzen(pts, i, v))} />
            </Field>
          );
        })}
      </div>
    </details>
  );
}

/** Kante i auf die Länge l bringen: Endpunkt entlang der Kante verschieben (Rechteck: Nachbarecke mit) */
export function kanteSetzen(pts: Point[], i: number, l: number): Point[] {
  const n = pts.length;
  const a = pts[i];
  const j = (i + 1) % n;
  const b = pts[j];
  const alt = Math.hypot(b.x - a.x, b.y - a.y);
  if (alt < 1e-9) return pts;
  const d = { x: ((b.x - a.x) / alt) * (l - alt), y: ((b.y - a.y) / alt) * (l - alt) };
  const recht =
    n === 4 &&
    pts.every((p, k) => {
      const q = pts[(k + 1) % 4];
      const r = pts[(k + 2) % 4];
      return Math.abs((q.x - p.x) * (r.x - q.x) + (q.y - p.y) * (r.y - q.y)) < 1e-6;
    });
  const bewegen = new Set(recht ? [j, (j + 1) % n] : [j]);
  return pts.map((p, k) => (bewegen.has(k) ? { x: p.x + d.x, y: p.y + d.y } : p));
}

type Absolut = NonNullable<ReturnType<typeof massNachweis>['grAbsolut']>;

/** absolute Festsetzungen (GR/GF in m²) als Tabelle unter den Kacheln – die Kacheln bleiben den Kernwerten vorbehalten */
function AbsolutTabelle({ zeilen }: { zeilen: { titel: string; a: Absolut | undefined; zusatz?: string }[] }) {
  const da = zeilen.filter((z): z is { titel: string; a: Absolut; zusatz?: string } => z.a !== undefined);
  if (!da.length) return null;
  return (
    <table className="summary-table text oben grz-absolut-tabelle">
      <caption className="unsichtbar">Absolute Festsetzungen</caption>
      <thead>
        <tr>
          <th>Festsetzung</th>
          <th className="num">vorhanden</th>
          <th className="num">zulässig</th>
        </tr>
      </thead>
      <tbody>
        {da.map((z) => (
          <tr key={z.titel}>
            <td>
              <span className="grz-absolut-name">{z.titel}</span>
              {z.zusatz && <span className="muted small-text"> ({z.zusatz})</span>}
              {/* Ergebnis unter der Bezeichnung statt in eigener Spalte – so passt die Tabelle auch bei 320 px */}
              <div>
                <StatusMarke s={z.a.status} />
              </div>
              {z.a.grund && <div className="muted small-text">{z.a.grund}</div>}
            </td>
            <td className="num">
              {fmt2(z.a.flaeche)} m²
              {z.a.flaecheMitOffenen !== undefined && (
                <div className="muted small-text" title="einschließlich der ungeklärten („prüfen“) Flächen bzw. Räume">
                  bis {fmt2(z.a.flaecheMitOffenen)} m²
                </div>
              )}
            </td>
            <td className="num">{fmt2(z.a.zulaessig)} m²</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Teilflächen der gewählten Fläche (Rechenweg) */
function TeilflaechenListe({ f }: { f: ReturnType<typeof rechenweg>['flaechen'][number] | undefined }) {
  if (!f) return null;
  if (!f.zerlegung.zerlegt) return <p className="grz-teile">Fläche aus Koordinaten: {fmt2(f.zerlegung.flaeche)} m²</p>;
  return (
    <ul className="grz-teile" aria-label="Teilflächen">
      {f.zerlegung.teile.map((t, i) => (
        <li key={i}>
          {teilName(f.nr, i, t)}: {teilFormel(t)}
        </li>
      ))}
    </ul>
  );
}

/** erste Option der Einstufung: was die Prüfung ohne Festlegung ergibt */
const autoVollgeschoss = (g: VollgeschossPruefung) => `${g.autoOffen ? 'prüfen' : g.vollgeschossAuto ? 'ja' : 'nein'} (auto)`;

/** Variante der Marke je Prüfergebnis (offen/fehlt: neutral) */
const MARKE: Record<Status, '' | 'ok' | 'warnung' | 'fehler'> = { ok: 'ok', ueberschritten: 'fehler', unterschritten: 'fehler', pruefen: 'warnung', offen: '', fehlt: '' };

/** Klassen der Kennzahl-Kachel: Zustand als Innenrand aus core (fehler/warnung); er steht zusätzlich als Marke im Kopf */
const kachelKlasse = (s: Status) => ['metric', 'pruefung', MARKE[s] === 'ok' ? '' : MARKE[s]].filter(Boolean).join(' ');

export function StatusMarke({ s }: { s: Status }) {
  return (
    <span className={['marke', MARKE[s]].filter(Boolean).join(' ')} title={STATUS[s].label}>
      {STATUS[s].kurz ?? STATUS[s].label}
    </span>
  );
}

/** Marke der Anrechnung: Tooltip mit Begründung, Klick öffnet die Regel im Nachschlagewerk */
export function AnrechnungMarke({ a, regel, nutzung, baunvo }: { a: Anrechnung; regel: Anrechnung; nutzung: LageplanNutzung; baunvo: BauNVOFassung }) {
  return (
    <MarkenKnopf
      art={a === 'pruefen' ? 'warnung' : a === 'nein' ? undefined : 'ok'}
      title={`${anrechnungErklaerung(nutzung, baunvo, a, regel)} (Klick: Regel nachschlagen)`}
      dialog
      onClick={() => useHilfe.getState().oeffnen(['grz'], 'Anrechnung', anrechnungRegelId(a))}
    >
      {ANRECHNUNG[a]}
    </MarkenKnopf>
  );
}

function KpiZeile({ titel, k, einheit, kurz, art }: { titel: string; k: Kennzahl; einheit: string; kurz: string; art?: KennzahlArt }) {
  const mass = art?.einheit ?? 'm²';
  // Vergleich der Flächen (ehrlicher als die gerundete Kennzahl) im Tooltip; der Rechenweg zeigt die Formel
  const vergleich = flaechenVergleich(kurz, k, art);
  return (
    <div className={kachelKlasse(k.status)} title={vergleich}>
      <div className="metric-kopf">
        <span>{titel}</span>
        <StatusMarke s={k.status} />
      </div>
      <strong>{kennzahlWert(k)}</strong>
      <small>
        <span className="nowrap">
          {einheit} {fmt2(k.flaeche)} {mass}
        </span>
      </small>
      <small>
        {k.status === 'fehlt' ? (
          'Grundstücksfläche fehlt'
        ) : k.zulaessig === undefined ? (
          'keine Festsetzung'
        ) : (
          <>
            zulässig {zahl(k.zulaessig)}
            {k.reserve !== undefined && (
              <>
                {' · '}
                <span className="nowrap">
                  {k.reserve >= 0 ? 'Reserve' : 'Überschreitung'} {fmt2(Math.abs(k.reserve))} {mass}
                </span>
              </>
            )}
          </>
        )}
      </small>
      {k.grund && <small className="grz-metric-offen">{k.grund}</small>}
      {k.mitOffenen !== undefined && (
        <small className="grz-metric-offen">
          mit {art?.offen ?? 'ungeklärten Flächen'} bis {kennzahlWert(k, k.mitOffenen)}
        </small>
      )}
    </div>
  );
}
