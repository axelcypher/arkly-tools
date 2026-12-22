import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { anschriftEinzeilig } from '@core/model';
import { openFileWithPath, saveBinaryFile } from '@core/platform/files';
import { Modal } from '@core/ui/Dialog';
import { einstellungenOeffnen } from '@core/ui/Einstellungen';
import { meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { liesVollstaendig } from '../../dateien';
import { bueroAngabe } from '../../einstellungen';
import type { LvKopf } from '../../lv/modell';
import type { LvDruckArt, LvDruckOptionen, LvDruckStil, LvPdfDaten } from '../../lv/lvPdf';
import { DRUCK_ARTEN, DRUCK_STILE, logoPruefen, lvPdf, optionenFuer, pdfName, wirksam } from '../../lv/lvPdf';
import { useAva } from '../../store';
import { pdfZeigen } from '../bauleitung/gemeinsam';
import { PdfVorschau } from '../PdfVorschau';
import { DatumEingabe, Feld, TextEingabe } from '../eingaben';
import { VERGABEARTEN } from './LvKopfDialog';

/** zuletzt gewählte Optionen (für die Sitzung); Stil null = Vorgabe aus den Einstellungen */
const useDruckOptionen = create<{ o: LvDruckOptionen; stil: LvDruckStil | null }>(() => ({ o: optionenFuer('langtext'), stil: null }));

/** Bild auf dem Deckblatt je Projekt – auf diesem Rechner gemerkt (kein Feld der LV-Datei) */
const BILD_SCHLUESSEL = 'fabrio:lv-pdf-bild:';
function bildPfadLesen(ordner: string): string {
  if (!ordner) return '';
  try {
    return localStorage.getItem(BILD_SCHLUESSEL + ordner) ?? '';
  } catch {
    return '';
  }
}
function bildPfadMerken(ordner: string, pfad: string) {
  // ohne Projektordner (Demo, Browser) nichts merken – sonst teilten sich alle Projekte ein Bild
  if (!ordner) return;
  try {
    if (pfad) localStorage.setItem(BILD_SCHLUESSEL + ordner, pfad);
    else localStorage.removeItem(BILD_SCHLUESSEL + ordner);
  } catch {
    // ohne Speicher gilt die Wahl nur bis zum Schließen
  }
}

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

/** Ordner einer Datei im Projektordner als vollständiger Pfad (Trenner wie im Projektordner) */
function ordnerVon(projektordner: string, relativ: string): string {
  const trenner = projektordner.includes('\\') ? '\\' : '/';
  const teile = relativ.split('/').slice(0, -1);
  return [projektordner.replace(/[\\/]+$/, ''), ...teile].join(trenner);
}

/**
 * LV als PDF: Art (Langtext-LV, Kurztext-LV, Blankett), Preisspalten, Inhalt und die Angaben des Deckblatts links,
 * rechts die Vorschau. Die Deckblatt-Angaben gehören zum LV-Kopf (wie in den LV-Eigenschaften) und werden mit dem LV
 * gespeichert; Büro, Logo und Bieterfelder stehen in den Einstellungen.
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

  const logoPfad = einst.lvDruck.logo.trim();
  const { bild: logo, fehler: logoFehler } = useBild(logoPfad, 'Logo');
  const [bildPfad, setBildPfad] = useState(() => bildPfadLesen(projekt.ordner));
  /** ohne Pfad gewählt (Browser): Bild nur für diesen Dialog */
  const [bildDirekt, setBildDirekt] = useState<{ daten: Uint8Array } | null>(null);
  const bildSetzen = (pfad: string) => {
    setBildDirekt(null);
    setBildPfad(pfad);
    bildPfadMerken(projekt.ordner, pfad);
  };
  const bildWaehlen = async () => {
    try {
      const d = await openFileWithPath({ filterName: 'Bild', extensions: ['png', 'jpg', 'jpeg'], defaultDir: projekt.ordner || null });
      if (!d) return;
      if (d.pfad) return bildSetzen(d.pfad);
      const grund = await logoPruefen(d.bytes, 'Das Bild');
      if (grund) return void (await meldung('Bild nicht übernommen', grund));
      setBildPfad('');
      setBildDirekt({ daten: d.bytes });
    } catch (e) {
      await meldung('Bild nicht geöffnet', String(e instanceof Error ? e.message : e), e);
    }
  };
  const geladen = useBild(stil === 'modern' && !bildDirekt ? bildPfad : '', 'Bild');
  const bild = stil === 'modern' ? (bildDirekt ?? geladen.bild) : null;
  const bildFehler = bildDirekt ? '' : geladen.fehler;

  const bauherr = [`${m.bauherr.vorname ?? ''} ${m.bauherr.name}`.trim(), m.bauherr.adresse.strasse, `${m.bauherr.adresse.plz} ${m.bauherr.adresse.ort}`.trim()].filter(Boolean).join('\n');
  const buero = bueroAngabe(einst);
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

  const name = pdfName(offen.datei.name.replace(/\.[^.]+$/, ''), optionen, lv);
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
      await saveBinaryFile({ defaultName: `${name}.pdf`, defaultDir: ordnerVon(projekt.ordner, offen.datei.pfad), data: d, filterName: 'PDF', extension: 'pdf', mime: 'application/pdf' });
    } catch (e) {
      await meldung('PDF nicht gespeichert', String(e instanceof Error ? e.message : e), e);
    }
  };
  const oeffnen = async () => {
    const d = await erzeugen();
    if (d) await pdfZeigen(name, d);
  };

  const kopf = (patch: Partial<LvKopf>) => useAva.getState().lvAendern((l) => ({ ...l, kopf: { ...l.kopf, ...patch } }));
  const art = DRUCK_ARTEN.find((a) => a.id === o.art)!;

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
            <Feld label="Preisspalten">
              <select value={String(preise)} onChange={(e) => setO({ preise: e.target.value === 'felder' || e.target.value === 'ohne' ? e.target.value : Number(e.target.value) })}>
                <option value="felder">leere Felder für die Bieter</option>
                <option value="ohne">ohne Preisspalten</option>
                {lv.bieter.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id === 0 ? 'Preise des Kostenansatzes' : `Preise von ${b.name}`}
                  </option>
                ))}
              </select>
            </Feld>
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
            <Feld label="Gewerk / Bezeichnung" breit>
              <TextEingabe wert={k.bezeichnung} onChange={(bezeichnung) => kopf({ bezeichnung })} />
            </Feld>
            <Feld label="LV-Nummer">
              <TextEingabe wert={k.nummer} onChange={(nummer) => kopf({ nummer: nummer || undefined })} />
            </Feld>
            <Feld label="Datum des LV">
              <DatumEingabe wert={k.datum} onChange={(datum) => kopf({ datum })} />
            </Feld>
            <Feld label="Bauvorhaben" breit>
              <TextEingabe wert={k.projektName} placeholder={m.vorhaben || projekt.name} onChange={(projektName) => kopf({ projektName: projektName || undefined })} />
            </Feld>
            <Feld label="Projektbezeichnung, Anschrift" breit>
              <TextEingabe mehrzeilig zeilen={3} wert={k.projekt} placeholder={anschriftEinzeilig(m.adresse)} onChange={(p) => kopf({ projekt: p || undefined })} />
            </Feld>
            <Feld label="Bauherr / Auftraggeber" breit>
              <TextEingabe mehrzeilig zeilen={3} wert={k.auftraggeber} placeholder={bauherr} onChange={(auftraggeber) => kopf({ auftraggeber: auftraggeber || undefined })} />
            </Feld>
            <Feld label="Aufgestellt von" hinweis={stil === 'modern' ? 'im Stil „Modern“ als „Planung“, leer = Büro mit Anschrift' : undefined} breit>
              <TextEingabe mehrzeilig zeilen={2} wert={k.ersteller} placeholder={buero.split('\n')[0]} onChange={(ersteller) => kopf({ ersteller: ersteller || undefined })} />
            </Feld>
            <Feld label="Vergabeart" breit>
              <TextEingabe wert={k.vergabeart} onChange={(vergabeart) => kopf({ vergabeart: vergabeart || undefined })} liste="ava-lvpdf-vergabearten" />
              <datalist id="ava-lvpdf-vergabearten">
                {VERGABEARTEN.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </Feld>
            <Feld label="Angebotsabgabe">
              <DatumEingabe wert={k.eroeffnung?.slice(0, 10)} onChange={(d) => kopf({ eroeffnung: d ? `${d}${k.eroeffnung?.slice(10) ?? ''}` : undefined })} />
            </Feld>
            <Feld label="Uhrzeit">
              <input
                type="time"
                value={k.eroeffnung?.slice(11, 16) ?? ''}
                disabled={!k.eroeffnung}
                title={k.eroeffnung ? undefined : 'Erst das Datum der Angebotsabgabe eintragen'}
                onChange={(e) => kopf({ eroeffnung: k.eroeffnung ? `${k.eroeffnung.slice(0, 10)}${e.target.value ? `T${e.target.value}` : ''}` : undefined })}
              />
            </Feld>
            <Feld label="Ort der Angebotsabgabe" breit>
              <TextEingabe mehrzeilig zeilen={2} wert={k.abgabeort} onChange={(abgabeort) => kopf({ abgabeort: abgabeort || undefined })} />
            </Feld>
            <Feld label="Bindefrist bis">
              <DatumEingabe wert={k.bindefrist} onChange={(bindefrist) => kopf({ bindefrist })} />
            </Feld>
            <Feld label="Ausführung von">
              <DatumEingabe wert={k.ausfuehrungVon} onChange={(ausfuehrungVon) => kopf({ ausfuehrungVon })} />
            </Feld>
            <Feld label="Ausführung bis">
              <DatumEingabe wert={k.ausfuehrungBis} onChange={(ausfuehrungBis) => kopf({ ausfuehrungBis })} />
            </Feld>
            {stil === 'modern' && (
              <Feld label="Bild (PNG oder JPG)" hinweis="z. B. ein Foto des Gebäudes; gilt für dieses Projekt auf diesem Rechner" breit>
                <div className="ava-reihe">
                  <TextEingabe wert={bildPfad} placeholder={bildDirekt ? 'Bild gewählt (nur für diesen Dialog)' : 'ohne Bild'} onChange={(p) => bildSetzen(p.trim())} />
                  <button type="button" onClick={() => void bildWaehlen()}>
                    Datei wählen …
                  </button>
                </div>
              </Feld>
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
            <span className="muted">{logoPfad ? `Logo: ${logoPfad.split(/[\\/]/).pop()}` : 'ohne Logo'}</span>
          </p>
          {logoFehler && (
            <div className="meldung warnung" role="status">
              {logoFehler}
            </div>
          )}
          <div className="einst-verweis">
            <button
              type="button"
              onClick={() => {
                // die Einstellungen liegen nicht über diesem Dialog: erst schließen (die Wahl der Art bleibt erhalten)
                onClose();
                einstellungenOeffnen('ava');
              }}
              title="Schließt diesen Dialog und öffnet Einstellungen › FABRIO › „LV als PDF“: Logo, Fußzeile, Felder und Erklärung des Bieters"
            >
              <Symbol name="zahnrad" /> Büro, Logo und Bieterfelder …
            </button>
          </div>
        </div>

        <div className="ava-lvpdf-vorschau" aria-label="Vorschau" role="region" aria-busy={laeuft}>
          {!fehler && (
            <div className="ava-lvpdf-stand small-text muted" role="status">
              {laeuft ? 'Vorschau wird erstellt …' : pdf ? `${pdf.seiten} ${pdf.seiten === 1 ? 'Seite' : 'Seiten'}${pdf.seiten > 30 ? ' – die Vorschau zeigt die ersten 30' : ''}` : ''}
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
          Öffnen und drucken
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
