import { useState } from 'react';
import { create } from 'zustand';
import { bgScale, ohneKontrollmass } from '../core/background';
import { DXF_UNITS, decodeDxfText, importDxf } from '../core/dxf';
import { fmt2 } from '@core/format';
import type { Background, DateiArt, Storey } from '@core/model';
import { addDatei } from '@core/model';
import { imageSize, pickFile, readAsDataUrl } from '@core/platform/files';
import type { PDFDocumentProxy } from '@core/platform/pdfjs';
import { pdfOeffnen, pdfSchliessen, pdfSeiteAlsBild } from '@core/platform/pdfjs';
import { mapStorey, useEditor } from '../store/store';
import { Field, NumberField } from '@core/ui/fields';
import { logger } from '@core/platform/log';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { Modal } from '@core/ui/Dialog';

const log = logger('plan');

/** längste Bildseite eines PDF-Plans in Bildpunkten */
const PDF_MAX_PIXEL = 7000;

const ACCEPT = '.pdf,.dxf,image/png,image/jpeg,image/webp,image/gif,image/bmp';

/** Projekt und Geschoss, für die ein Plan geladen wird – gemerkt beim Start, denn Wählen, Lesen und Rendern dauern */
interface Ziel {
  dokument: number;
  storeyId: string;
}

/** Ist das Ziel noch offen? Sonst melden – der Plan gehört nicht in ein anderes, inzwischen geöffnetes Projekt. */
function zielOffen(ziel: Ziel, name: string): boolean {
  const { dokument, project } = useEditor.getState();
  if (dokument === ziel.dokument && project.storeys.some((s) => s.id === ziel.storeyId)) return true;
  const grund = dokument !== ziel.dokument ? 'Inzwischen ist ein anderes Projekt offen.' : 'Das Geschoss gibt es nicht mehr.';
  log.info(`Plan nicht geladen: ${name}`, grund);
  void meldung('Plan nicht geladen', `${grund} „${name}“ wurde deshalb nicht übernommen – bei Bedarf dort erneut laden.`);
  return false;
}

/** Laden eines Plans: Wartezustand und PDF-Seitenwahl – geteilt von Werkzeugleiste, Zeichenfläche und Geschoss-Eigenschaften */
const usePlanLaden = create<{ busy: string | null; pdf: { doc: PDFDocumentProxy; name: string; bytes: Uint8Array; ziel: Ziel } | null }>(() => ({ busy: null, pdf: null }));
const setBusy = (busy: string | null) => usePlanLaden.setState({ busy });

/** Plan ersetzen oder entfernen: das Kontrollmaß des alten Plans entfällt */
function setBg(storeyId: string, b: Background | undefined) {
  useEditor.getState().update((p) => mapStorey(ohneKontrollmass(p, storeyId), storeyId, (s) => ({ ...s, background: b })), b ? 'Plan laden' : 'Plan entfernen');
}

/** Plan setzen und die Originaldatei fürs Projektarchiv mitnehmen */
function setBgMitQuelle(storeyId: string, b: Background, name: string, art: DateiArt, bytes: Uint8Array) {
  useEditor.getState().update((p) => {
    const { project, id } = addDatei(ohneKontrollmass(p, storeyId), name, art, bytes);
    return mapStorey(project, storeyId, (s) => ({ ...s, background: { ...b, quelle: id } }));
  }, 'Plan laden');
}

function afterLoad(calibrate: boolean) {
  const st = useEditor.getState();
  st.requestFit();
  if (calibrate) st.setTool('calibrate');
}

/** Grundriss (PDF, DXF, Bild) für ein Geschoss wählen und laden; ersetzt einen vorhandenen Plan */
export async function planLaden(storeyId: string) {
  if (usePlanLaden.getState().busy) return;
  const ziel: Ziel = { dokument: useEditor.getState().dokument, storeyId };
  const f = await pickFile(ACCEPT);
  if (!f) return;
  const ext = f.name.toLowerCase().split('.').pop();
  try {
    if (ext === 'pdf') {
      setBusy('PDF wird geöffnet …');
      const bytes = new Uint8Array(await f.arrayBuffer());
      const doc = await pdfOeffnen(bytes);
      if (zielOffen(ziel, f.name)) usePlanLaden.setState({ pdf: { doc, name: f.name, bytes, ziel } });
      else void pdfSchliessen(doc);
    } else if (ext === 'dxf') {
      setBusy('DXF wird gelesen …');
      await new Promise((r) => setTimeout(r, 20));
      const bytes = new Uint8Array(await f.arrayBuffer());
      const res = importDxf(decodeDxfText(bytes.buffer), f.name);
      if (!zielOffen(ziel, f.name)) return;
      setBgMitQuelle(storeyId, res.background, f.name, 'dxf', bytes);
      afterLoad(false);
      if (res.hinweise.length) void meldung('DXF-Plan unvollständig', res.hinweise.join('\n'));
      if (!res.unitDetected) {
        void meldung(
          'Einheit der DXF-Datei prüfen',
          `Die DXF-Datei enthält keine Einheitenangabe. Angenommen: ${DXF_UNITS.find((u) => u.scale === res.background.scale)?.label ?? 'Meter'}. Bitte unter „Einheit“ prüfen oder kalibrieren.`,
        );
      }
    } else {
      setBusy('Bild wird geladen …');
      const dataUrl = await readAsDataUrl(f);
      const { width, height } = await imageSize(dataUrl);
      if (!zielOffen(ziel, f.name)) return;
      // Startmaßstab: Bildbreite ≈ 20 m, danach kalibrieren
      setBg(storeyId, { type: 'raster', name: f.name, dataUrl, widthPx: width, heightPx: height, x: 0, y: 0, metersPerPixel: 20 / width, opacity: 0.6, visible: true });
      afterLoad(true);
    }
  } catch (e) {
    log.error('Plan konnte nicht geladen werden', e);
    void meldung('Plan ließ sich nicht laden', `${e instanceof Error ? e.message : String(e)}\nDer bisherige Hintergrundplan bleibt unverändert.`, e);
  } finally {
    setBusy(null);
  }
}

async function importPdfPage(page: number, massstab: number | null) {
  const pdf = usePlanLaden.getState().pdf;
  // läuft das Rendern schon (Doppelklick, Enter), nicht noch einmal starten
  if (!pdf || usePlanLaden.getState().busy) return;
  const schliessen = () => {
    void pdfSchliessen(pdf.doc);
    usePlanLaden.setState({ pdf: null });
  };
  // während der Seitenwahl kann (aus ATLAS) ein anderes Projekt geöffnet worden sein
  if (!zielOffen(pdf.ziel, pdf.name)) return schliessen();
  setBusy(`Seite ${page} wird gerendert …`);
  try {
    const r = await pdfSeiteAlsBild(pdf.doc, page, { maxPixel: PDF_MAX_PIXEL });
    if (!zielOffen(pdf.ziel, pdf.name)) return schliessen();
    const mpp = massstab ? r.meterJePixel * massstab : 20 / r.breite;
    setBgMitQuelle(
      pdf.ziel.storeyId,
      {
        type: 'raster',
        name: pdf.doc.numPages > 1 ? `${pdf.name} (S. ${page})` : pdf.name,
        dataUrl: r.dataUrl,
        widthPx: r.breite,
        heightPx: r.hoehe,
        x: 0,
        y: 0,
        metersPerPixel: mpp,
        opacity: 0.6,
        visible: true,
        pdf: { page, metersPerPixelAt1: r.meterJePixel },
      },
      pdf.name,
      'pdf',
      pdf.bytes,
    );
    schliessen();
    afterLoad(!massstab);
  } catch (e) {
    log.error('PDF konnte nicht gerendert werden', e);
    void meldung('PDF ließ sich nicht darstellen', 'Die gewählte Seite ließ sich nicht als Hintergrundplan aufbereiten.', e);
  } finally {
    setBusy(null);
  }
}

/** Seitenwahl beim PDF-Import – einmal in der App eingebunden (Zeichenfläche) */
export function PlanLadenHost() {
  const pdf = usePlanLaden((s) => s.pdf);
  const busy = usePlanLaden((s) => s.busy);
  if (!pdf) return null;
  return (
    <PdfImportDialog
      doc={pdf.doc}
      name={pdf.name}
      busy={busy}
      onImport={(page, m) => void importPdfPage(page, m)}
      onCancel={() => {
        void pdfSchliessen(pdf.doc);
        usePlanLaden.setState({ pdf: null });
      }}
    />
  );
}

/** Hintergrundplan eines Geschosses: laden (Bild, PDF, DXF), Maßstab, Lage, Layer. */
export function BackgroundPanel({ storey }: { storey: Storey }) {
  const st = useEditor.getState();
  const bg = storey.background;
  const busy = usePlanLaden((s) => s.busy);

  /** Plan ändern (Maßstab, Lage, Layer …): ein Kontrollmaß mit anderem Maßstab gilt dann nicht mehr (gueltigesKontrollmass) */
  const patchBg = (patch: Partial<Background>) => bg && st.update((p) => mapStorey(p, storey.id, (s) => ({ ...s, background: { ...bg, ...patch } as Background })), 'Plan ändern');
  const load = () => planLaden(storey.id);

  return (
    <>
      <h3>Hintergrundplan</h3>
      {busy && <p className="busy">{busy}</p>}
      {!bg && !busy && (
        <>
          <p className="muted small-text">
            Grundriss als <strong>PDF</strong>, <strong>DXF</strong> oder Bild (PNG/JPG) laden und Flächen darauf nachzeichnen oder per Klick erkennen
            lassen.
          </p>
          <button onClick={load}>Plan laden …</button>
        </>
      )}
      {bg && (
        <>
          <p className="small-text">
            <strong>{bg.type === 'vector' ? (bg.source === 'ifc' ? 'IFC' : 'DXF') : bg.pdf ? 'PDF' : 'Bild'}:</strong> {bg.name}
            {bg.type === 'raster' && (
              <span className="muted">
                {' '}
                ({bg.widthPx} × {bg.heightPx} px)
              </span>
            )}
          </p>

          {bg.type === 'raster' && bg.pdf && (
            <Field label="Planmaßstab 1 :" hint="Maßstab, in dem das PDF geplottet wurde">
              <NumberField
                value={bg.metersPerPixel / bg.pdf.metersPerPixelAt1}
                digits={1}
                min={1}
                onChange={(v) => v && bg.pdf && patchBg({ metersPerPixel: bg.pdf.metersPerPixelAt1 * v })}
              />
            </Field>
          )}
          {bg.type === 'raster' && !bg.pdf && (
            <Field label="Auflösung [mm/px]">
              <NumberField value={bg.metersPerPixel * 1000} digits={3} min={0.0001} onChange={(v) => v && patchBg({ metersPerPixel: v / 1000 })} />
            </Field>
          )}
          {bg.type === 'vector' && bg.source !== 'ifc' && (
            <Field label="Einheit der DXF-Zeichnung">
              <select
                value={DXF_UNITS.some((u) => Math.abs(u.scale - bg.scale) < 1e-12) ? bg.scale : 'custom'}
                onChange={(e) => e.target.value !== 'custom' && patchBg({ scale: Number(e.target.value) })}
              >
                {DXF_UNITS.map((u) => (
                  <option key={u.label} value={u.scale}>
                    {u.label}
                  </option>
                ))}
                {!DXF_UNITS.some((u) => Math.abs(u.scale - bg.scale) < 1e-12) && <option value="custom">kalibriert (1 Einheit = {fmt2(bg.scale * 1000)} mm)</option>}
              </select>
            </Field>
          )}

          <div className="field-row">
            <Field label="Versatz X [m]">
              <NumberField value={bg.x} onChange={(v) => v !== undefined && patchBg({ x: v })} />
            </Field>
            <Field label="Versatz Y [m]">
              <NumberField value={bg.y} onChange={(v) => v !== undefined && patchBg({ y: v })} />
            </Field>
          </div>
          <Field label={`Deckkraft (${Math.round(bg.opacity * 100)} %)`}>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={bg.opacity}
              onChange={(e) =>
                st.updateSilent((p) => mapStorey(p, storey.id, (s) => (s.background ? { ...s, background: { ...s.background, opacity: Number(e.target.value) } } : s)))
              }
            />
          </Field>
          <div className="button-row">
            <button className="small" onClick={() => st.setTool('calibrate')} title="Zwei Punkte mit bekanntem Abstand anklicken">
              Kalibrieren
            </button>
            <button className="small" onClick={() => st.setTool('kontrolle')} title="Zweite bekannte Strecke messen – Abweichung in % (steht im Bericht)">
              Kontrollmaß
            </button>
            <button className="small" onClick={() => patchBg({ visible: !bg.visible })}>
              {bg.visible ? 'Ausblenden' : 'Einblenden'}
            </button>
            <button className="small" onClick={load} title="Durch einen anderen Plan ersetzen (PDF, DXF, Bild)">
              Ersetzen …
            </button>
            <button
              className="small danger"
              onClick={() => void bestaetigen('Hintergrundplan entfernen?', 'Der Plan wird aus dem Geschoss entfernt.', 'Entfernen', true).then((ok) => ok && setBg(storey.id, undefined))}
            >
              Entfernen
            </button>
          </div>
          <p className="muted small-text">1 Einheit = {fmt2(bgScale(bg) * 1000)} mm</p>

          {bg.type === 'vector' && (
            <details className="layer-list">
              <summary>Layer ({bg.layers.filter((l) => l.visible).length}/{bg.layers.length} sichtbar)</summary>
              <div className="button-row">
                <button className="small" onClick={() => patchBg({ layers: bg.layers.map((l) => ({ ...l, visible: true })) })}>
                  Alle
                </button>
                <button className="small" onClick={() => patchBg({ layers: bg.layers.map((l) => ({ ...l, visible: false })) })}>
                  Keine
                </button>
              </div>
              <p className="muted small-text">Ausgeblendete Layer werden weder angezeigt noch für Fang und Raumerkennung verwendet (z. B. Möblierung, Bemaßung).</p>
              <ul className="list">
                {bg.layers.map((l, i) => (
                  <li key={l.name}>
                    <label className="toggle grow-text">
                      <input
                        type="checkbox"
                        checked={l.visible}
                        onChange={(e) => patchBg({ layers: bg.layers.map((x, j) => (j === i ? { ...x, visible: e.target.checked } : x)) })}
                      />
                      <span className="swatch" style={{ background: l.color }} />
                      {l.name}
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </>
  );
}

function PdfImportDialog({
  doc,
  name,
  busy,
  onImport,
  onCancel,
}: {
  doc: PDFDocumentProxy;
  name: string;
  /** die Seite wird gerade aufbereitet: weder erneut importieren noch das Dokument schließen */
  busy: string | null;
  onImport: (page: number, massstab: number | null) => void;
  onCancel: () => void;
}) {
  const [page, setPage] = useState(1);
  const [known, setKnown] = useState(true);
  const [massstab, setMassstab] = useState<number | undefined>(100);
  return (
    <Modal titel="PDF importieren" kopf onClose={busy ? undefined : onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onImport(page, known && massstab ? massstab : null);
        }}
      >
        <p className="small-text">{name}</p>
        <Field label={`Seite (1–${doc.numPages})`}>
          <input type="number" min={1} max={doc.numPages} value={page} onChange={(e) => setPage(Math.min(doc.numPages, Math.max(1, Number(e.target.value) || 1)))} />
        </Field>
        <label className="toggle">
          <input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} />
          Plan ist maßstäblich geplottet
        </label>
        {known && (
          <Field label="Maßstab 1 :">
            <NumberField value={massstab} digits={1} min={1} onChange={setMassstab} />
          </Field>
        )}
        <p className="muted small-text">
          {known
            ? 'Der Plan wird direkt im richtigen Maßstab platziert. Zur Kontrolle eine bekannte Strecke nachmessen.'
            : 'Nach dem Import zwei Punkte mit bekanntem Abstand anklicken, um den Plan zu kalibrieren.'}
        </p>
        <div className="dialog-buttons">
          {busy && (
            <span className="busy" role="status">
              {busy}
            </span>
          )}
          <button type="button" onClick={onCancel} disabled={!!busy}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!!busy}>
            Importieren
          </button>
        </div>
      </form>
    </Modal>
  );
}
