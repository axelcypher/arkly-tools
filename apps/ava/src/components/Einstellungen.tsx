import { anzahl } from '@core/format';
import { useId, useState } from 'react';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { KonfigNichtErreichbar, konfigNeuLesen } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { modernisieren } from '@core/platzhalter';
import { PlatzhalterChips, PlatzhalterHinweise, platzhalterEinfuegen } from '@core/ui/Platzhalter';
import { Symbol } from '@core/ui/Symbol';
import { PfadeVerweis, einstellungenEntwurfMelden, einstellungenStartseite, einstellungsSeiteAnmelden, useEinstellungenGesperrt, type SeitenEntwurf } from '@core/ui/Einstellungen';
import { create } from 'zustand';
import type { ArtTyp } from '../abrechnung/benennung';
import { ART_TYPEN, artenAusText, artTyp, mitArtTyp, nameErkennen } from '../abrechnung/benennung';
import { mailVariablen } from '../platzhalter';
import type { AvaEinstellungen, MailVorlage } from '../einstellungen';
import { useBueroAngaben } from '../buero';
import { EinstellungenKonflikt, entwurfAnwenden, VORGABE } from '../einstellungen';
import type { LvDruckStil } from '../lv/druckStile';
import { dateiname } from '@core/platform/pfade';
import { DRUCK_STILE } from '../lv/druckStile';
import { neueId } from '../lv/modell';
import { useAva } from '../store';
import { Field, NumberField, TextField } from '@core/ui/fields';

/**
 * Seite „FABRIO“ im zentralen Einstellungsdialog (docs/design.md, „Einstellungen“): Rechnungen, Prüfung, Deckblatt,
 * Scans, Mailvorlagen, Leistungsverzeichnisse und LV als PDF. Ablage, Scanordner, Rechnungsmuster und der Name neuer LV-Dateien stehen auf
 * „Pfade und Benennung“ (Verweise). Änderungen gelten mit „Übernehmen“ und werden wie bisher mit `einstellungenSetzen`
 * in den Bereich `ava` des gemeinsamen Konfigurationsordners geschrieben; im Notbetrieb ist die Seite gesperrt.
 */

const log = logger('ava-einstellungen');

export const FABRIO_SEITE = 'ava';

const liste = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Entwurf der Seite; null = nichts geändert (es gilt der gespeicherte Stand). `basis` ist der Stand, auf dem der Entwurf
 * begonnen wurde: Der Store liest nach, sobald ein anderer Rechner die Einstellungen ändert – nur gegen `basis` ist zu
 * erkennen, was auf dieser Seite geändert wurde.
 */
export const useFabrioEntwurf = create<{ entwurf: AvaEinstellungen | null; basis: AvaEinstellungen | null }>(() => ({ entwurf: null, basis: null }));
const entwurfLeeren = () => useFabrioEntwurf.setState({ entwurf: null, basis: null });


/**
 * zentral eingestellte Angaben (Pfade und Benennung, Allgemein): es gilt immer der aktuelle Stand, nie der des Entwurfs.
 * Die früheren Büroangaben und die Umsatzsteuer stehen nur noch zum Übernehmen in der Datei – auch „Alles zurücksetzen“
 * lässt sie stehen, sonst ginge ein noch nicht entschiedener Wert verloren.
 */
const mitZentral = (e: AvaEinstellungen, z: AvaEinstellungen): AvaEinstellungen => ({
  ...e,
  ablage: z.ablage,
  scan: { ...e.scan, ordner: z.scan.ordner },
  rechnungen: { ...e.rechnungen, muster: z.rechnungen.muster },
  lv: { ...e.lv, dateiname: z.lv.dateiname },
  deckblatt: { ...e.deckblatt, buero: z.deckblatt.buero, briefbogen: z.deckblatt.briefbogen, fusszeile: z.deckblatt.fusszeile },
  lvDruck: { ...e.lvDruck, logo: z.lvDruck.logo },
  pruefung: { ...e.pruefung, mwstProzent: z.pruefung.mwstProzent },
});

export const FABRIO_ENTWURF: SeitenEntwurf = {
  geaendert: () => {
    const { entwurf: e, basis } = useFabrioEntwurf.getState();
    const b = basis ?? useAva.getState().einstellungen;
    return !!e && JSON.stringify(mitZentral(e, b)) !== JSON.stringify(b);
  },
  uebernehmen: async () => {
    const { entwurf: e, basis } = useFabrioEntwurf.getState();
    if (!e) return;
    try {
      // Erst frisch lesen: „Pfade und Benennung“ kann im selben „Übernehmen“ eben in den Bereich „ava“ geschrieben haben,
      // ein anderer Rechner jederzeit. Geschrieben wird nur, was auf dieser Seite geändert wurde; dieselbe Angabe an
      // beiden Stellen geändert: nichts überschreiben, den fremden Wert zeigen und nachfragen lassen.
      const b = basis ?? useAva.getState().einstellungen;
      await useAva.getState().einstellungenLaden();
      const frisch = useAva.getState().einstellungen;
      const { ergebnis, konflikt } = entwurfAnwenden(b, mitZentral(e, b), frisch);
      if (konflikt) {
        useFabrioEntwurf.setState({ entwurf: ergebnis, basis: frisch });
        einstellungenEntwurfMelden();
        throw new EinstellungenKonflikt(
          'Einstellungen auf der Seite FABRIO wurden inzwischen auf einem anderen Rechner geändert. Dort zeigt die Seite jetzt die Werte des anderen Rechners – bitte prüfen, bei Bedarf noch einmal ändern und erneut übernehmen.',
        );
      }
      await useAva.getState().einstellungenSetzen(mitZentral(ergebnis, frisch));
      entwurfLeeren();
    } catch (x) {
      // anderer Rechner oder Netzlaufwerk weg: die Meldung erklärt es selbst
      if (x instanceof EinstellungenKonflikt || x instanceof KonfigNichtErreichbar) throw x;
      log.error('Einstellungen von FABRIO nicht gespeichert', x);
      throw new Error('Der gemeinsame Konfigurationsordner ließ sich nicht schreiben.');
    }
  },
  verwerfen: entwurfLeeren,
};

/** Seite beim Start von FABRIO anmelden – „Datei → Einstellungen …“ öffnet dann auf ihr */
export function fabrioSeiteAnmelden(): () => void {
  const abmelden = einstellungsSeiteAnmelden({
    id: FABRIO_SEITE,
    app: 'ava',
    titel: 'FABRIO',
    text: 'Rechnungen, Prüfung, Deckblatt, Scans, Mailvorlagen, LV als PDF',
    symbol: 'liste',
    inhalt: () => <FabrioSeite />,
    entwurf: FABRIO_ENTWURF,
  });
  einstellungenStartseite(FABRIO_SEITE);
  // Speicherort gewechselt bzw. Netzlaufwerk weg oder wieder da: der Entwurf stammt vom alten Stand – verwerfen
  const neuLesen = konfigNeuLesen(() => {
    if (!useFabrioEntwurf.getState().entwurf) return;
    entwurfLeeren();
    einstellungenEntwurfMelden();
    void meldung(
      'Einstellungen neu geladen',
      'Der Speicherort der Einstellungen wurde gewechselt bzw. das Netzlaufwerk getrennt oder wieder verbunden. Die Änderungen auf der Seite FABRIO sind verworfen – bitte noch einmal vornehmen.',
    );
  });
  return () => {
    abmelden();
    neuLesen();
  };
}

function Abschnitt({ titel, text, children }: { titel: string; text?: string; children: React.ReactNode }) {
  const kopfId = useId();
  return (
    <section className="einst-gruppe ava-einst-gruppe" aria-labelledby={kopfId}>
      <h4 id={kopfId}>{titel}</h4>
      {text && <p className="muted small-text">{text}</p>}
      {children}
    </section>
  );
}

export function FabrioSeite() {
  const gespeichert = useAva((s) => s.einstellungen);
  const entwurf = useFabrioEntwurf((s) => s.entwurf);
  const gesperrt = useEinstellungenGesperrt();
  const e = entwurf ?? gespeichert;
  const buero = useBueroAngaben(gespeichert);
  const [probe, setProbe] = useState('K62 R021 Musterbau 251024 AB1.pdf');
  const setzeAlles = (neu: AvaEinstellungen) => {
    const { entwurf: alt, basis } = useFabrioEntwurf.getState();
    useFabrioEntwurf.setState({ entwurf: neu, basis: (alt && basis) ?? gespeichert });
    einstellungenEntwurfMelden();
  };
  const setze = <K extends keyof AvaEinstellungen>(k: K, patch: Partial<AvaEinstellungen[K]>) => setzeAlles({ ...e, [k]: { ...e[k], ...patch } });
  const erkannt = nameErkennen(probe, gespeichert.rechnungen.muster, e.rechnungen.arten);

  return (
    <>
      <h3>FABRIO</h3>
      <p className="einst-einleitung">Gilt für das ganze Büro (gemeinsamer Konfigurationsordner). Ablage und Dateinamen stehen auf „Pfade und Benennung“, Büro, Logo, Briefbogen und Umsatzsteuer auf „Allgemein“.</p>
      {/* im Notbetrieb sperrt das fieldset alle Felder und Knöpfe der Seite auf einmal */}
      <fieldset className="ava-einst-seite" disabled={!!gesperrt} title={gesperrt ?? undefined}>
        <legend className="unsichtbar">Einstellungen von FABRIO</legend>
        <Abschnitt titel="Ablage" text="Wo im Projektordner was liegt: Gewerke, LV-Dateien, Aufträge und Rechnungen, Mailverkehr, Archiv, Kostenkontrolle, Bauleitung.">
          <PfadeVerweis fokus="ablage.fabrio.gewerke" erklaerung="Eingestellt auf der Seite „Pfade und Benennung“." />
        </Abschnitt>

        <Abschnitt titel="Rechnungen">
          <p className="muted small-text">
            Muster der Dateinamen im Auftragsordner: <code>{gespeichert.rechnungen.muster[0]}</code>
            {gespeichert.rechnungen.muster.length > 1 && ` und ${anzahl(gespeichert.rechnungen.muster.length - 1, 'weiteres', 'weitere')} zum Erkennen`} – eingestellt auf „Pfade und Benennung“.
          </p>
          <PfadeVerweis fokus="plaene.fabrio.rechnungen" text="Muster der Rechnungen …" />
          <div className="feldraster">
            <Field label="Rechnungsarten" hint="je Zeile: Kürzel = Name (AB = Abschlagsrechnung …)" breite="breit">
              <TextField
                mehrzeilig
                zeilen={4}
                startfokus
                label="Rechnungsarten"
                value={e.rechnungen.arten.map((a) => `${a.kuerzel} = ${a.name}`).join('\n')}
                onChange={(s) => setze('rechnungen', { arten: artenAusText(s, e.rechnungen.arten) })}
              />
            </Field>
            {e.rechnungen.arten.map((a) => (
              <Field key={a.kuerzel} label={`Typ von „${a.kuerzel}“`} hint={a.kuerzel.trim().toUpperCase() === 'TSR' ? 'immer Teilschlussrechnung' : undefined}>
                <select
                  value={artTyp(a)}
                  disabled={a.kuerzel.trim().toUpperCase() === 'TSR'}
                  onChange={(x) => setze('rechnungen', { arten: e.rechnungen.arten.map((b) => (b === a ? mitArtTyp(b, x.target.value as ArtTyp) : b)) })}
                >
                  {ART_TYPEN.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
            <Field label="Erkennen ausprobieren" breite="breit">
              <input value={probe} onChange={(x) => setProbe(x.target.value)} />
              <span className="field-hint">
                {erkannt
                  ? `erkannt: Nr. ${erkannt.nr ?? '–'}, ${erkannt.art ?? ''}${erkannt.lfd ?? ''}, ${erkannt.firma ?? ''}, ${erkannt.datum ?? ''} (Muster „${erkannt.muster}“)`
                  : 'passt zu keinem Muster'}
              </span>
            </Field>
            <label className="toggle feldraster-breit">
              <input type="checkbox" checked={e.rechnungen.nrAufDeckblatt} onChange={(x) => setze('rechnungen', { nrAufDeckblatt: x.target.checked })} /> Nummer der Rechnungsliste auf dem Deckblatt
            </label>
            <label className="toggle feldraster-breit">
              <input type="checkbox" checked={e.rechnungen.deckblattVoranstellen} onChange={(x) => setze('rechnungen', { deckblattVoranstellen: x.target.checked })} /> Deckblatt beim Ablegen digital
              vor den Scan setzen (sonst wird es mit eingescannt)
            </label>
          </div>
        </Abschnitt>

        <Abschnitt titel="Prüfung" text="Vorgaben einer neuen Rechnungsprüfung (lassen sich je Rechnung ändern). Die Umsatzsteuer steht für alle Apps auf „Allgemein“.">
          <PfadeVerweis seite="allgemein" text="Umsatzsteuer …" />
          <div className="feldraster">
            <Field label="Gemeinkostenumlage [%]">
              <NumberField allowEmpty digits="frei" value={e.pruefung.umlageProzent} onChange={(n) => setze('pruefung', { umlageProzent: n ?? 0 })} />
            </Field>
            <Field label="Sicherheitseinbehalt der Abschläge [%]">
              <NumberField allowEmpty digits="frei" value={e.pruefung.einbehaltProzent} onChange={(n) => setze('pruefung', { einbehaltProzent: n ?? 0 })} />
            </Field>
            <Field label="Sicherheit für Mängelansprüche, Schlussrechnung [%]" hint="§ 17 VOB/B; leer = je Rechnung nachfragen (Vorrang hat der Wert im LV)">
              <NumberField allowEmpty digits="frei" value={e.pruefung.sicherheitMaengelProzent} onChange={(n) => setze('pruefung', { sicherheitMaengelProzent: n ?? undefined })} />
            </Field>
            <Field label="Nachlass [%]">
              <NumberField allowEmpty digits="frei" value={e.pruefung.nachlassProzent} onChange={(n) => setze('pruefung', { nachlassProzent: n ?? 0 })} />
            </Field>
            <Field label="Skonto [%]">
              <NumberField allowEmpty digits="frei" value={e.pruefung.skontoProzent} onChange={(n) => setze('pruefung', { skontoProzent: n ?? 0 })} />
            </Field>
          </div>
        </Abschnitt>

        <Abschnitt titel="Deckblatt der Rechnungsprüfung">
          <p className="muted small-text">
            {buero.briefbogen ? `Briefbogen: ${dateiname(buero.briefbogen)}` : 'Ohne Briefbogen: Büroname oben rechts und Fußzeile'} – Büro, Briefbogen, Fußzeile und Logo gelten für alle Apps.
          </p>
          <PfadeVerweis seite="allgemein" text="Büro, Logo und Briefbogen …" />
          <div className="feldraster">
            <Field label="Unterschrift „i.A.“ ohne Bearbeiter im Projekt" hint="gilt nur, wenn in den Stammdaten des Projekts kein Bearbeiter eingetragen ist – für Freigaben, Protokolle, Bautagebuch und Mängelanzeigen">
              <TextField value={e.deckblatt.bearbeiter} onChange={(bearbeiter) => setze('deckblatt', { bearbeiter })} />
            </Field>
            <Field label="Schlusstext" breite="breit">
              <TextField mehrzeilig zeilen={3} value={e.deckblatt.schlusstext} onChange={(schlusstext) => setze('deckblatt', { schlusstext })} />
            </Field>
          </div>
        </Abschnitt>

        <Abschnitt titel="Scans">
          <p className="muted small-text">{gespeichert.scan.ordner ? `Scanordner: ${gespeichert.scan.ordner}` : 'Noch kein Scanordner gewählt'} – eingestellt auf „Pfade und Benennung“.</p>
          <PfadeVerweis fokus="ablage.fabrio.scanordner" text="Scanordner …" />
          <div className="feldraster">
            <Field label="Dateiendungen" hint="durch Komma getrennt">
              <TextField value={e.scan.endungen.join(', ')} onChange={(s) => setze('scan', { endungen: liste(s).map((x) => x.replace(/^\./, '')) })} />
            </Field>
          </div>
        </Abschnitt>

        <Abschnitt titel="Mailvorlagen" text="Die Mail öffnet sich mit Anhang im Mailprogramm als neue Nachricht – nur noch „Senden“. Manche Programme zeigen sie nur an.">
          <MailVorlagen vorlagen={e.mail.vorlagen} onChange={(vorlagen) => setze('mail', { vorlagen })} />
        </Abschnitt>

        <Abschnitt titel="Leistungsverzeichnisse">
          <div className="feldraster">
            <Field label="Format neuer LV-Dateien">
              <select value={e.lv.neuesFormat} onChange={(x) => setze('lv', { neuesFormat: x.target.value as 'aslv' | 'oalv' })}>
                <option value="aslv">LV-Datei (.aslv) – auch im LV-Programm zu öffnen</option>
                <option value="oalv">eigenes Format (.oalv) – alle Positionsarten, ohne LV-Programm</option>
              </select>
            </Field>
          </div>
          <p className="muted small-text">
            Name neuer LV-Dateien: <code>{gespeichert.lv.dateiname}</code> – dahinter folgt die Bezeichnung.
          </p>
          <PfadeVerweis fokus="vorlagen.fabrio.lv" text="Name neuer LV-Dateien …" />
        </Abschnitt>

        <Abschnitt
          titel="LV als PDF"
          text="Für Deckblatt und Seiten der LV-PDF („Datei › Exportieren › PDF …“). Bauvorhaben, Bauherr, Termine und LV-Nummer gehören zum LV und stehen in der LV-Datei; Büro, Anschrift und Logo stehen auf „Allgemein“."
        >
          <div className="feldraster">
            <Field label="Stil" hint={`${DRUCK_STILE.find((st) => st.id === e.lvDruck.stil)?.text ?? ''} – mit diesem Stil öffnet der Dialog; dort lässt er sich je PDF wechseln`} breite="breit">
              <select value={e.lvDruck.stil} onChange={(x) => setze('lvDruck', { stil: x.target.value as LvDruckStil })}>
                {DRUCK_STILE.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </Field>
            <label className="toggle feldraster-breit">
              <input type="checkbox" checked={e.lvDruck.logoInKopf} onChange={(x) => setze('lvDruck', { logoInKopf: x.target.checked })} /> Logo auch in der Kopfzeile jeder Seite
            </label>
            <Field label="Fußzeile links" hint="leer = Name des Büros; im Stil „Modern“ steht ohne eigenen Text unten links das Datum des LV auf dem Deckblatt" breite="breit">
              <TextField value={e.lvDruck.fusszeile} onChange={(fusszeile) => setze('lvDruck', { fusszeile })} />
            </Field>
            <Field label="Felder für den Bieter" hint="je Zeile eine Beschriftung; leere Zeile = weitere Zeile ohne Beschriftung (z. B. zweite Zeile der Anschrift)">
              <TextField
                mehrzeilig
                zeilen={6}
                value={e.lvDruck.bieterfelder.join('\n')}
                onChange={(t) =>
                  setze('lvDruck', {
                    bieterfelder: t
                      .replace(/\s+$/, '')
                      .split('\n')
                      .map((z) => z.trim()),
                  })
                }
              />
            </Field>
            <Field label="Erklärung des Bieters" hint="steht über „Ort, Datum“ und der Unterschrift">
              <TextField mehrzeilig zeilen={6} value={e.lvDruck.erklaerung} onChange={(erklaerung) => setze('lvDruck', { erklaerung })} />
            </Field>
          </div>
        </Abschnitt>

        <Abschnitt titel="Vorgabe" text="Alle Abschnitte dieser Seite auf die Vorgabe zurücksetzen – Ablage, Dateinamen, Büroangaben und Umsatzsteuer nicht, sie stehen auf „Pfade und Benennung“ und „Allgemein“. Wirksam erst mit „Übernehmen“.">
          <button
            type="button"
            className="ava-einst-vorgabe"
            onClick={async () => {
              if (
                await bestaetigen(
                  'Alle Einstellungen von FABRIO zurücksetzen?',
                  'Alle Abschnitte der Seite FABRIO werden auf die Vorgabe zurückgesetzt – Ablage, Dateinamen, Büroangaben und Umsatzsteuer nicht. Wirksam erst mit „Übernehmen“.',
                  'Zurücksetzen',
                  true,
                )
              )
                setzeAlles(mitZentral(VORGABE, gespeichert));
            }}
          >
            Alles zurücksetzen …
          </button>
        </Abschnitt>
      </fieldset>
    </>
  );
}

type MailFeld = 'an' | 'cc' | 'betreff' | 'text';
const MAIL_FELDER: Record<MailFeld, string> = { an: 'An', cc: 'Cc', betreff: 'Betreff', text: 'Text' };

function MailVorlagen({ vorlagen, onChange }: { vorlagen: MailVorlage[]; onChange: (v: MailVorlage[]) => void }) {
  const [id, setId] = useState(vorlagen[0]?.id ?? '');
  /** Feld, in das die Platzhalter-Chips einfügen: das zuletzt bearbeitete */
  const [ziel, setZiel] = useState<MailFeld>('text');
  // gewählte Vorlage nicht mehr da (entfernt, „Alles zurücksetzen“): die erste zeigen
  const v = vorlagen.find((x) => x.id === id) ?? vorlagen[0];
  const aktiv = v?.id ?? '';
  const setze = (patch: Partial<MailVorlage>) => onChange(vorlagen.map((x) => (x.id === aktiv ? { ...x, ...patch } : x)));
  const variablen = mailVariablen(aktiv);
  const alle = v ? [v.an, v.cc, v.betreff, v.text].join('\n') : '';
  return (
    <div className="ava-mailvorlagen">
      <div className="ava-reihe">
        <select value={aktiv} aria-label="Mailvorlage" onChange={(x) => setId(x.target.value)}>
          {vorlagen.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          title="Mailvorlage hinzufügen"
          onClick={() => {
            const n = { id: neueId('m'), name: 'Neue Vorlage', an: '', cc: '', betreff: '{PROJEKT_KUERZEL} {PROJEKT_VORHABEN}', text: '' };
            onChange([...vorlagen, n]);
            setId(n.id);
          }}
        >
          <Symbol name="plus" /> Mailvorlage hinzufügen
        </button>
        {v && !['rechnung', 'auftrag', 'protokoll'].includes(v.id) && (
          <button
            type="button"
            className="danger"
            onClick={async () => {
              if (!(await bestaetigen('Vorlage entfernen?', `Die Mailvorlage „${v.name}“ wird entfernt (wirksam mit „Übernehmen“).`, 'Entfernen', true))) return;
              const rest = vorlagen.filter((x) => x.id !== aktiv);
              onChange(rest);
              setId(rest[0]?.id ?? '');
            }}
          >
            Entfernen …
          </button>
        )}
      </div>
      {v && (
        <div className="feldraster">
          <Field label="Name" breite="breit">
            <TextField value={v.name} onChange={(name) => setze({ name })} />
          </Field>
          <Field label="An">
            <span className="ava-mailfeld" onFocus={() => setZiel('an')}>
              <TextField value={v.an} onChange={(an) => setze({ an })} />
            </span>
          </Field>
          <Field label="Cc">
            <span className="ava-mailfeld" onFocus={() => setZiel('cc')}>
              <TextField value={v.cc} onChange={(cc) => setze({ cc })} />
            </span>
          </Field>
          <Field label="Betreff" breite="breit">
            <span className="ava-mailfeld" onFocus={() => setZiel('betreff')}>
              <TextField value={v.betreff} onChange={(betreff) => setze({ betreff })} />
            </span>
          </Field>
          <Field label="Text" breite="breit">
            <span className="ava-mailfeld" onFocus={() => setZiel('text')}>
              <TextField mehrzeilig zeilen={8} value={v.text} onChange={(text) => setze({ text })} />
            </span>
          </Field>
          <div className="feldraster-breit">
            <PlatzhalterHinweise
              vorlage={alle}
              variablen={variablen}
              onAnpassen={() => setze({ an: modernisieren(v.an, variablen), cc: modernisieren(v.cc, variablen), betreff: modernisieren(v.betreff, variablen), text: modernisieren(v.text, variablen) })}
            />
            <PlatzhalterChips
              variablen={variablen}
              label={`Mailvorlage, eingefügt in „${MAIL_FELDER[ziel]}“`}
              fokusBehalten={false}
              onEinfuegen={(p) => setze({ [ziel]: platzhalterEinfuegen(v[ziel], p).text })}
            />
            <span className="field-hint">Ein Klick fügt den Platzhalter am Ende von „{MAIL_FELDER[ziel]}“ ein (zuletzt bearbeitetes Feld).</span>
          </div>
        </div>
      )}
    </div>
  );
}
