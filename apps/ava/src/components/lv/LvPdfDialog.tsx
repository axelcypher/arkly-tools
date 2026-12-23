import { anzahl } from '@core/format';
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { anschriftEinzeilig } from '@core/model';
import { openFileWithPath, saveBinaryFile } from '@core/platform/files';
import { dateiname, ohneEndung, ordnerRelativ, verbinde } from '@core/platform/pfade';
import { Modal } from '@core/ui/Dialog';
import { einstellungenOeffnen } from '@core/ui/Einstellungen';
import { meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { liesVollstaendig } from '../../dateien';
import { useBueroAngaben } from '../../buero';
import type { LvKopf } from '../../lv/modell';
import type { LvDruckArt, LvDruckOptionen, LvDruckStil, LvPdfDaten } from '../../lv/lvPdf';
import { DRUCK_ARTEN, DRUCK_STILE, logoPruefen, lvPdf, optionenFuer, pdfName, wirksam } from '../../lv/lvPdf';
import { mitAltemTitelbild, mitTitelbild, titelbildAlt, titelbildPfad } from '../../lv/titelbild';
import { useAva } from '../../store';
import { pdfZeigen, speichern as projektSpeichern } from '../bauleitung/gemeinsam';
import { PdfVorschau } from '../PdfVorschau';
import { DatumField, Field, TextField } from '@core/ui/fields';
import { VERGABEARTEN } from './LvKopfDialog';

/** zuletzt gewählte Optionen (für die Sitzung); Stil null = Vorgabe aus den Einstellungen */
const useDruckOptionen = create<{ o: LvDruckOptionen; stil: LvDruckStil | null }>(() => ({ o: optionenFuer('langtext'), stil: null }));

/** Bild (Logo oder Deckblattbild) laden und prüfen; ein fehlendes oder unbrauchbares Bild meldet der Dialog, das PDF entsteht ohne */
function useBild(pfad: string, was: string): { bild: { daten: Uint8Array } | null; fehler: string } {
  const [bild, setBild] = useState<{ daten: Uint8Array } | null>(null);
  const [fehler, setFehler] = useState('');
  useEffect(() => {
    let aus = false;
    setBild(null);
    setFehler('');
    if (!pfad) return;
    liesVollstaendig(useAva.getState().fs, pfad)
      .then(async (d) => {
        if (aus) return;
        if (!d) return setFehler(`${was} nicht gefunden: ${pfad} – das PDF entsteht ohne ${was}.`);
        const grund = await logoPruefen(d, `Das ${was}`);
        if (aus) return;
        if (grund) setFehler(`${grund} Das PDF entsteht ohne ${was}.`);
        else setBild({ daten: d });
      })
      .catch((e) => !aus && setFehler(`${was} nicht lesbar: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      aus = true;
    };
  }, [pfad, was]);
  return { bild, fehler };
}

/**
 * LV als PDF: Art (Langtext-LV, Kurztext-LV, Blankett), Preisspalten, Inhalt und die Angaben des Deckblatts links,
 * rechts die Vorschau. Die Deckblatt-Angaben gehören zum LV-Kopf (wie in den LV-Eigenschaften) und werden mit dem LV
 * gespeichert; Büro und Logo stehen in den Einstellungen unter „Allgemein“, die Bieterfelder unter „FABRIO“.
 */
export function LvPdfDialog({ onClose }: { onClose: () => void }) {
  const offen = useAva((s) => s.lv)!;
  const projekt = useAva((s) => s.projekt)!;
  const einst = useAva((s) => s.einstellungen);
  const o0 = useDruckOptionen((s) => s.o);
  const stil = useDruckOptionen((s) => s.stil) ?? einst.lvDruck.stil;
  const o = useMemo(() => ({ ...o0, stil }), [o0, stil]);
  const lv = offen.lv;
  const k = lv.kopf;
  const m = projekt.meta;
  const setO = (patch: Partial<LvDruckOptionen>) => useDruckOptionen.setState((s) => ({ o: { ...s.o, ...patch } }));
  // gewählter Bieter gibt es im LV nicht mehr (gelöscht oder anderes LV): wieder Felder
  const preise = typeof o.preise === 'number' && !lv.bieter.some((b) => b.id === o.preise) ? 'felder' : o.preise;
  const optionen = useMemo(() => ({ ...o, preise }), [o, preise]);
  const w = wirksam(optionen);

  const { buero, logo: logoPfad } = useBueroAngaben(einst);
  const { bild: logo, fehler: logoFehler } = useBild(logoPfad, 'Logo');
  const bildPfad = titelbildPfad(projekt.ordner, projekt.ava);
  // früher nur auf diesem Rechner gemerktes Bild: einmal in die Projektdatei übernehmen, dann gilt es für alle
  useEffect(() => {
    if (projekt.ava.lvTitelbild === undefined && titelbildAlt(projekt.ordner)) void projektSpeichern((a) => mitAltemTitelbild(a, projekt.ordner));
  }, [projekt.ordner]); // eslint-disable-line react-hooks/exhaustive-deps
  /** ohne Pfad gewählt (Browser): Bild nur für diesen Dialog */
  const [bildDirekt, setBildDirekt] = useState<{ daten: Uint8Array } | null>(null);
  const bildSetzen = (pfad: string) => {
    setBildDirekt(null);
    void projektSpeichern((a) => mitTitelbild(a, projekt.ordner, pfad));
  };
  const bildWaehlen = async () => {
    try {
      const d = await openFileWithPath({ filterName: 'Bild', extensions: ['png', 'jpg', 'jpeg'], defaultDir: projekt.ordner || null });
      if (!d) return;
      if (d.pfad) return bildSetzen(d.pfad);
      const grund = await logoPruefen(d.bytes, 'Das Bild');
      if (grund) return void (await meldung('Bild nicht übernommen', grund));
      setBildDirekt({ daten: d.bytes });
    } catch (e) {
      await meldung('Bild nicht geöffnet', String(e instanceof Error ? e.message : e), e);
    }
  };
  const geladen = useBild(stil === 'modern' && !bildDirekt ? bildPfad : '', 'Bild');
  const bild = stil === 'modern' ? (bildDirekt ?? geladen.bild) : null;
  const bildFehler = bildDirekt ? '' : geladen.fehler;

  const bauherr = [`${m.bauherr.vorname ?? ''} ${m.bauherr.name}`.trim(), m.bauherr.adresse.strasse, `${m.bauherr.adresse.plz} ${m.bauherr.adresse.ort}`.trim()].filter(Boolean).join('\n');
  const daten = useMemo<LvPdfDaten>(
    () => ({
      lv,
      optionen,
      projekt: { code: m.projektcode, name: projekt.name, vorhaben: m.vorhaben, adresse: anschriftEinzeilig(m.adresse), bauherr },
      buero,
      logo,
      logoInKopf: einst.lvDruck.logoInKopf,
      fusszeile: einst.lvDruck.fusszeile,
      bieterfelder: einst.lvDruck.bieterfelder,
      erklaerung: einst.lvDruck.erklaerung,
      bild,
    }),
    [lv, optionen, m, projekt.name, bauherr, buero, logo, bild, einst.lvDruck],
  );

  // Vorschau: kurz nach der letzten Änderung neu erzeugen
  const [pdf, setPdf] = useState<{ daten: Uint8Array; seiten: number } | null>(null);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(true);
  useEffect(() => {
    let aus = false;
    setLaeuft(true);
    const t = setTimeout(() => {
      lvPdf(daten)
        .then(async (d) => {
          if (aus) return;
          const { PDFDocument } = await import('pdf-lib');
          const seiten = (await PDFDocument.load(d)).getPageCount();
          if (aus) return;
          setPdf({ daten: d, seiten });
          setFehler('');
        })
        .catch((e) => !aus && setFehler(e instanceof Error ? e.message : String(e)))
        .finally(() => !aus && setLaeuft(false));
    }, 250);
    return () => {
      aus = true;
      clearTimeout(t);
    };
  }, [daten]);

  const name = pdfName(ohneEndung(offen.datei.name), optionen, lv);
  const erzeugen = async () => {
    try {
      return await lvPdf(daten);
    } catch (e) {
      await meldung('PDF nicht erzeugt', String(e instanceof Error ? e.message : e), e);
      return null;
    }
  };
  const speichern = async () => {
    const d = await erzeugen();
    if (!d) return;
    try {
      await saveBinaryFile({ defaultName: `${name}.pdf`, defaultDir: verbinde(projekt.ordner, ordnerRelativ(offen.datei.pfad)), data: d, filterName: 'PDF', extension: 'pdf', mime: 'application/pdf' });
    } catch (e) {
      await meldung('PDF nicht gespeichert', String(e instanceof Error ? e.message : e), e);
    }
  };
  const oeffnen = async () => {
    const d = await erzeugen();
    if (d) await pdfZeigen(name, d);
  };

  const kopf = (patch: Partial<LvKopf>) => useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, ...patch } }), 'Deckblatt geändert');
  const art = DRUCK_ARTEN.find((a) => a.id === o.art)!;
  /** die Einstellungen liegen nicht über diesem Dialog: erst schließen (die Wahl der Art bleibt erhalten) */
  const einstellungen = (seite: string) => {
    onClose();
    einstellungenOeffnen(seite);
  };

  return (
    <Modal titel="LV als PDF" kopf tabelle onClose={onClose} klickDaneben={false}>
      <div className="ava-lvpdf">
        <div className="ava-lvpdf-optionen">
          <h4>Art</h4>
          <div className="segment" role="group" aria-label="Art des LV">
            {DRUCK_ARTEN.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={o.art === a.id}
                data-startfokus={o.art === a.id ? '' : undefined}
                title={a.titel}
                onClick={() => useDruckOptionen.setState((s) => ({ o: optionenFuer(a.id as LvDruckArt, s.o) }))}
              >
                {a.name}
              </button>
            ))}
          </div>
          <p className="muted small-text">{art.text}</p>
          <h4>Stil</h4>
          <div className="segment" role="group" aria-label="Stil des PDF">
            {DRUCK_STILE.map((st) => (
              <button key={st.id} type="button" aria-pressed={stil === st.id} title={st.text} onClick={() => useDruckOptionen.setState({ stil: st.id })}>
                {st.name}
              </button>
            ))}
          </div>
          <p className="muted small-text">{DRUCK_STILE.find((st) => st.id === stil)!.text}</p>
          {o.art !== 'blankett' && (
            <Field label="Preisspalten">
              <select value={String(preise)} onChange={(e) => setO({ preise: e.target.value === 'felder' || e.target.value === 'ohne' ? e.target.value : Number(e.target.value) })}>
                <option value="felder">leere Felder für die Bieter</option>
                <option value="ohne">ohne Preisspalten</option>
                {lv.bieter.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id === 0 ? 'Preise des Kostenansatzes' : `Preise von ${b.name}`}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <h4>Inhalt</h4>
          <div className="ava-lvpdf-schalter">
            <label className="toggle">
              <input type="checkbox" checked={o.deckblatt} onChange={(e) => setO({ deckblatt: e.target.checked })} /> Deckblatt
            </label>
            <label className="toggle">
              <input type="checkbox" checked={o.hinweise} onChange={(e) => setO({ hinweise: e.target.checked })} /> Vorbemerkungen und Hinweise
            </label>
            {w.preise !== 'ohne' && (
              <>
                <label className="toggle">
                  <input type="checkbox" checked={o.abschnittSummen} onChange={(e) => setO({ abschnittSummen: e.target.checked })} /> Summe je Abschnitt
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={o.zusammenstellung} onChange={(e) => setO({ zusammenstellung: e.target.checked })} /> Zusammenstellung am Ende
                </label>
              </>
            )}
            {typeof w.preise === 'number' && (
              <label className="toggle">
                <input type="checkbox" checked={o.uebertrag} onChange={(e) => setO({ uebertrag: e.target.checked })} /> Übertrag am Seitenende
              </label>
            )}
            {w.preise === 'felder' && (
              <label className="toggle">
                <input type="checkbox" checked={o.bieterangaben} onChange={(e) => setO({ bieterangaben: e.target.checked })} /> Angaben und Unterschrift des Bieters
              </label>
            )}
          </div>

          <h4>Deckblatt</h4>
          <p className="muted small-text">Gehört zum LV und wird mit ihm gespeichert (auch in LV-Dateien .aslv). Leere Felder füllt das Projekt.</p>
          <div className="feldraster ava-lvpdf-felder">
            <Field label="Gewerk / Bezeichnung" breite="breit">
              <TextField value={k.bezeichnung} onChange={(bezeichnung) => kopf({ bezeichnung })} />
            </Field>
            <Field label="LV-Nummer">
              <TextField value={k.nummer ?? ''} onChange={(nummer) => kopf({ nummer: nummer || undefined })} />
            </Field>
            <Field label="Datum des LV">
              <DatumField value={k.datum} onChange={(datum) => kopf({ datum })} />
            </Field>
            <Field label="Bauvorhaben" breite="breit">
              <TextField value={k.projektName ?? ''} placeholder={m.vorhaben || projekt.name} onChange={(projektName) => kopf({ projektName: projektName || undefined })} />
            </Field>
            <Field label="Projektbezeichnung, Anschrift" breite="breit">
              <TextField mehrzeilig zeilen={3} value={k.projekt ?? ''} placeholder={anschriftEinzeilig(m.adresse)} onChange={(p) => kopf({ projekt: p || undefined })} />
            </Field>
            <Field label="Bauherr / Auftraggeber" breite="breit">
              <TextField mehrzeilig zeilen={3} value={k.auftraggeber ?? ''} placeholder={bauherr} onChange={(auftraggeber) => kopf({ auftraggeber: auftraggeber || undefined })} />
            </Field>
            <Field label="Aufgestellt von" hint={stil === 'modern' ? 'im Stil „Modern“ als „Planung“, leer = Büro mit Anschrift' : undefined} breite="breit">
              <TextField mehrzeilig zeilen={2} value={k.ersteller ?? ''} placeholder={buero.split('\n')[0]} onChange={(ersteller) => kopf({ ersteller: ersteller || undefined })} />
            </Field>
            <Field label="Vergabeart" breite="breit">
              <TextField value={k.vergabeart ?? ''} onChange={(vergabeart) => kopf({ vergabeart: vergabeart || undefined })} list="ava-lvpdf-vergabearten" />
              <datalist id="ava-lvpdf-vergabearten">
                {VERGABEARTEN.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </Field>
            <Field label="Angebotsabgabe">
              <DatumField value={k.eroeffnung?.slice(0, 10)} onChange={(d) => kopf({ eroeffnung: d ? `${d}${k.eroeffnung?.slice(10) ?? ''}` : undefined })} />
            </Field>
            <Field label="Uhrzeit">
              <input
                type="time"
                value={k.eroeffnung?.slice(11, 16) ?? ''}
                disabled={!k.eroeffnung}
                title={k.eroeffnung ? undefined : 'Erst das Datum der Angebotsabgabe eintragen'}
                onChange={(e) => kopf({ eroeffnung: k.eroeffnung ? `${k.eroeffnung.slice(0, 10)}${e.target.value ? `T${e.target.value}` : ''}` : undefined })}
              />
            </Field>
            <Field label="Ort der Angebotsabgabe" breite="breit">
              <TextField mehrzeilig zeilen={2} value={k.abgabeort ?? ''} onChange={(abgabeort) => kopf({ abgabeort: abgabeort || undefined })} />
            </Field>
            <Field label="Bindefrist bis">
              <DatumField value={k.bindefrist} onChange={(bindefrist) => kopf({ bindefrist })} />
            </Field>
            <Field label="Ausführung von">
              <DatumField value={k.ausfuehrungVon} onChange={(ausfuehrungVon) => kopf({ ausfuehrungVon })} />
            </Field>
            <Field label="Ausführung bis">
              <DatumField value={k.ausfuehrungBis} onChange={(ausfuehrungBis) => kopf({ ausfuehrungBis })} />
            </Field>
            {stil === 'modern' && (
              <Field label="Bild (PNG oder JPG)" hint="z. B. ein Foto des Gebäudes; gilt für alle LV dieses Projekts und steht in der Projektdatei" breite="breit">
                <div className="ava-reihe">
                  <TextField value={bildPfad} placeholder={bildDirekt ? 'Bild gewählt (nur für diesen Dialog)' : 'ohne Bild'} onChange={(p) => bildSetzen(p.trim())} />
                  <button type="button" onClick={() => void bildWaehlen()}>
                    Datei wählen …
                  </button>
                </div>
              </Field>
            )}
          </div>
          {bildFehler && (
            <div className="meldung warnung" role="status">
              {bildFehler}
            </div>
          )}

          <h4>Büro und Logo</h4>
          <p className="small-text">
            {buero.split('\n')[0] || <span className="muted">kein Büro eingetragen</span>}
            <br />
            <span className="muted">{logoPfad ? `Logo: ${dateiname(logoPfad)}` : 'ohne Logo'}</span>
          </p>
          {logoFehler && (
            <div className="meldung warnung" role="status">
              {logoFehler}
            </div>
          )}
          <div className="einst-verweis">
            <button type="button" onClick={() => einstellungen('allgemein')} title="Schließt diesen Dialog und öffnet Einstellungen › Allgemein: Name, Anschrift und Logo des Büros – für alle Apps">
              <Symbol name="zahnrad" /> Büro und Logo …
            </button>
            <button type="button" onClick={() => einstellungen('ava')} title="Schließt diesen Dialog und öffnet Einstellungen › FABRIO › „LV als PDF“: Stil, Fußzeile, Felder und Erklärung des Bieters">
              <Symbol name="zahnrad" /> Fußzeile und Bieterfelder …
            </button>
          </div>
        </div>

        <div className="ava-lvpdf-vorschau" aria-label="Vorschau" role="region" aria-busy={laeuft}>
          {!fehler && (
            <div className="ava-lvpdf-stand small-text muted" role="status">
              {laeuft ? 'Vorschau wird erstellt …' : pdf ? `${anzahl(pdf.seiten, 'Seite', 'Seiten')}${pdf.seiten > 30 ? ' – die Vorschau zeigt die ersten 30' : ''}` : ''}
            </div>
          )}
          {fehler ? (
            <div className="meldung fehler ava-lvpdf-fehler" role="alert">
              PDF nicht erzeugt: {fehler}
            </div>
          ) : (
            <PdfVorschau daten={pdf?.daten ?? null} name="lv.pdf" laedt />
          )}
        </div>
      </div>
      <div className="dialog-buttons">
        <button type="button" onClick={() => void oeffnen()} disabled={!!fehler} title="Im PDF-Programm öffnen – zum Ansehen und Drucken">
          Öffnen und drucken …
        </button>
        <span className="tb-spacer" />
        <button type="button" onClick={onClose}>
          Schließen
        </button>
        <button type="button" className="primary" onClick={() => void speichern()} disabled={!!fehler} title={`Als „${name}.pdf“ speichern`}>
          Als PDF speichern …
        </button>
      </div>
    </Modal>
  );
}
