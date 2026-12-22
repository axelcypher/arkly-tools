import { zeigeHinweis } from '@core/ui/Hinweis';
import { anzahl } from '@core/format';
import { useEffect, useId, useState } from 'react';
import { create } from 'zustand';
import { Modal } from '@core/ui/Dialog';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { openFileWithPath, saveBinaryFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import type { GaebPhase } from '../../format/gaeb';
import { angebotUebernehmen, GAEB_PHASEN, gaebLesen, gaebPruefen, gaebSchreiben, gleicherBieter } from '../../format/gaeb';
import { gaeb90Lesen, gaeb90Pruefen, gaeb90Schreiben, istGaeb90 } from '../../format/gaeb90';
import { vollerPfad } from '../../dateien';
import { ozDubletten } from '../../lv/modell';
import type { Lv } from '../../lv/modell';
import { summen } from '../../lv/rechnen';
import { gewerkOrdner, useAva } from '../../store';

const log = logger('gaeb');

/** Text für doppelte Ordnungszahlen (leer = keine) */
export function dublettenText(lv: Lv): string {
  const d = ozDubletten(lv);
  if (!d.length) return '';
  return `Diese Ordnungszahlen kommen mehrfach vor: ${d
    .slice(0, 12)
    .map((x) => `${x.oz} (${x.ids.length}×)`)
    .join(', ')}${d.length > 12 ? ' …' : ''}.`;
}
export const GAEB_ENDUNGEN = ['x81', 'x82', 'x83', 'x84', 'x85', 'x86', 'xml', 'd81', 'd82', 'd83', 'd84', 'd85', 'd86'];

/** Name der Phase einer gelesenen Datei: „X83“ bzw. „D83“ */
export const phasenName = (g: { dp: number; format?: 'xml' | '90' }) => `${g.format === '90' ? 'D' : 'X'}${g.dp}`;

/** GAEB-Datei lesen: GAEB DA XML oder GAEB 90 (am Inhalt erkannt) */
export const gaebDateiLesen = (bytes: Uint8Array) => (istGaeb90(bytes) ? gaeb90Lesen(bytes) : gaebLesen(bytes));

/** Kennung des offenen LV (Gewerk und Datei) – der Dialog gehört zu genau diesem LV */
const lvSchluessel = (lv: { gewerk: string; datei: { pfad: string } } | null) => (lv ? `${lv.gewerk}|${lv.datei.pfad}` : null);

/**
 * GAEB-Export offen? – geöffnet über „Datei → Exportieren“, eingehängt in App.tsx.
 * `fuer` ist die Kennung des LV, für das er geöffnet wurde: wird das LV geschlossen oder gewechselt (auch beim
 * Projektwechsel), schließt der Dialog, statt beim nächsten LV wieder aufzuspringen.
 */
export const useGaebExport = create<{ fuer: string | null; oeffnen: () => void; schliessen: () => void }>((set) => ({
  fuer: null,
  oeffnen: () => set({ fuer: lvSchluessel(useAva.getState().lv) }),
  schliessen: () => set({ fuer: null }),
}));

/** Eingehängt in App.tsx: zeigt den Dialog nur für das LV, für das er geöffnet wurde */
export function GaebExportHost() {
  const fuer = useGaebExport((s) => s.fuer);
  const aktuell = useAva((s) => lvSchluessel(s.lv));
  useEffect(() => {
    if (fuer && fuer !== aktuell) useGaebExport.getState().schliessen();
  }, [fuer, aktuell]);
  return fuer && fuer === aktuell ? <GaebExportDialog key={fuer} onClose={() => useGaebExport.getState().schliessen()} /> : null;
}

/** LV als GAEB exportieren (DA XML oder GAEB 90): Format und Phase wählen, bei Angebot/Auftrag den Bieter */
export function GaebExportDialog({ onClose }: { onClose: () => void }) {
  const offen = useAva((s) => s.lv)!;
  const projekt = useAva((s) => s.projekt)!;
  const lv = offen.lv;
  const [dp, setDp] = useState<GaebPhase>(83);
  const [format, setFormat] = useState<'xml' | '90'>('xml');
  // Vorgabe: Auftragnehmer, sonst der erste echte Bieter (nicht der Kostenansatz)
  const [bieterId, setBieterId] = useState<number>(lv.auftrag?.bieterId ?? lv.bieter.find((b) => b.id !== 0)?.id ?? lv.bieter[0]?.id ?? 0);
  const phase = GAEB_PHASEN.find((p) => p.dp === dp)!;
  // GAEB 90: OZ-Maske und Ordnungszahlen müssen passen, sonst lässt sich die Datei nicht schreiben
  const pruefung = format === '90' ? gaeb90Pruefen(lv) : gaebPruefen(lv).map((text) => ({ text, sperrt: false }));
  const gesperrt = pruefung.some((h) => h.sperrt);
  const ohnePreise = phase.preise && !(summen(lv).bieter.get(bieterId)?.mitPreis ?? 0);
  const warnId = useId();
  const formatHinweisId = useId();
  const exportieren = async () => {
    if (gesperrt) return;
    if (ohnePreise && !(await bestaetigen('Keine Preise', `„${lv.bieter.find((b) => b.id === bieterId)?.name ?? 'Bieter'}“ hat keine Einheitspreise – die Datei enthält dann keine Preise. Trotzdem exportieren?`, 'Trotzdem exportieren'))) return;
    try {
      const o = { dp, bieterId, projektNummer: projekt.meta.projektcode, projektName: projekt.meta.vorhaben || projekt.name };
      const daten = format === '90' ? gaeb90Schreiben(lv, o) : gaebSchreiben(lv, o);
      const g = gewerkOrdner(projekt, offen.gewerk);
      const b = format === '90' ? 'D' : 'X';
      const name = `${offen.datei.name.replace(/\.(aslv|oalv)$/i, '')}.${b}${dp}`;
      const filter = format === '90' ? `GAEB 90 (D${dp})` : `GAEB DA XML (X${dp})`;
      const mime = format === '90' ? 'text/plain' : 'application/xml';
      if (await saveBinaryFile({ defaultName: name, defaultDir: g ? vollerPfad(projekt.ordner, g.pfad) : projekt.ordner, data: daten, filterName: filter, extension: `${b}${dp}`, moreExtensions: [`${b.toLowerCase()}${dp}`], mime })) onClose();
    } catch (e) {
      log.error('GAEB-Export fehlgeschlagen', e);
      await meldung('GAEB-Export fehlgeschlagen', String(e instanceof Error ? e.message : e), e);
    }
  };
  return (
    <Modal kopf titel="GAEB-Export" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void exportieren();
        }}
      >
        <div className="feldraster">
          <label className="field feldraster-breit">
            <span className="field-label">Format</span>
            <select value={format} onChange={(e) => setFormat(e.target.value as 'xml' | '90')} data-startfokus="" aria-describedby={format === '90' ? formatHinweisId : undefined}>
              <option value="xml">GAEB DA XML 3.3 (X81–X86)</option>
              <option value="90">GAEB 90 (D81–D86)</option>
            </select>
            {format === '90' && (
              <span className="field-hint" id={formatHinweisId}>
                Für Programme ohne GAEB DA XML. Ohne Textformatierung; Kurztexte bis 70, Einheiten bis 4 Zeichen.
              </span>
            )}
          </label>
          <label className="field feldraster-breit">
            <span className="field-label">Phase</span>
            <select value={dp} onChange={(e) => setDp(Number(e.target.value) as GaebPhase)}>
              {GAEB_PHASEN.map((p) => (
                <option key={p.dp} value={p.dp}>
                  {format === '90' ? p.name.replace(/^X/, 'D') : p.name} – {p.text}
                </option>
              ))}
            </select>
          </label>
          {phase.preise && (
            <label className="field feldraster-breit">
              <span className="field-label">Preise von</span>
              <select value={bieterId} onChange={(e) => setBieterId(Number(e.target.value))}>
                {lv.bieter.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.id === 0 && !/kostenansatz/i.test(b.name) ? ' (Kostenansatz)' : ''}
                    {lv.auftrag?.bieterId === b.id ? ' (Auftrag)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {pruefung.length > 0 && (
          <div className="warning" id={warnId}>
            <strong>{gesperrt ? 'So nicht als GAEB 90 exportierbar' : 'Vor dem Export prüfen'}</strong>
            <ul>
              {pruefung.map((h) => (
                <li key={h.text}>{h.text}</li>
              ))}
            </ul>
            {gesperrt ? 'Erst die Punkte oben beheben oder GAEB DA XML wählen.' : 'Das Programm der Bieter kann die Datei sonst ablehnen oder Preise falsch zuordnen.'}
          </div>
        )}
        {ohnePreise && <div className="warning-text small-text">Für diesen Bieter sind keine Einheitspreise erfasst.</div>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="submit"
            className="primary"
            aria-disabled={gesperrt || undefined}
            aria-describedby={gesperrt ? warnId : undefined}
            title={gesperrt ? 'Erst die Prüfhinweise beheben oder GAEB DA XML wählen' : undefined}
          >
            Exportieren …
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** GAEB-Datei wählen und lesen; null bei Abbruch */
export async function gaebWaehlen(startOrdner?: string) {
  const d = await openFileWithPath({ filterName: 'GAEB (DA XML, GAEB 90)', extensions: GAEB_ENDUNGEN, defaultDir: startOrdner });
  if (!d) return null;
  return { name: d.name, g: gaebDateiLesen(d.bytes) };
}

/** Angebot (X84) eines Bieters ins geöffnete LV übernehmen – als neuer Bieter */
export async function angebotEinlesen(): Promise<number | null> {
  const { lv, projekt } = useAva.getState();
  if (!lv || !projekt) return null;
  try {
    const g = gewerkOrdner(projekt, lv.gewerk);
    const r = await gaebWaehlen(g ? vollerPfad(projekt.ordner, g.pfad) : projekt.ordner);
    if (!r) return null;
    const dubletten = dublettenText(lv.lv);
    if (dubletten && !(await bestaetigen('Doppelte Ordnungszahlen', `${dubletten}\n\nDie Preise des Angebots werden über die Ordnungszahl zugeordnet und landen dann in mehreren Positionen. Trotzdem einlesen?`, 'Trotzdem einlesen'))) return null;
    if (!r.g.preise.size) {
      await meldung('Keine Preise', `${r.name} enthält keine Einheitspreise (${phasenName(r.g)}). Angebote kommen als X84 bzw. D84.`);
      return null;
    }
    // dasselbe Angebot noch einmal eingelesen? Dann den vorhandenen Bieter ersetzen statt einen zweiten anzulegen
    const vorhanden = gleicherBieter(lv.lv, r.g);
    let ersetzen: number | undefined;
    if (vorhanden) {
      if (await bestaetigen('Bieter schon vorhanden', `„${vorhanden.name}“ steht schon im LV. Seine Einheitspreise durch die aus ${r.name} ersetzen? (Sonst wird ein weiterer Bieter angelegt.)`, 'Preise ersetzen')) ersetzen = vorhanden.id;
    }
    // Dateiauswahl und Rückfragen dauern: auf dem jetzigen Stand rechnen (Nachträge eines Kollegen können dazugekommen sein)
    const jetzt = useAva.getState();
    if (jetzt.projekt?.ordner !== projekt.ordner || jetzt.lv?.datei.pfad !== lv.datei.pfad) return null;
    const u = angebotUebernehmen(jetzt.lv.lv, r.g, ersetzen);
    // abgewiesen (festgeschriebenes Auftrags-LV): die Meldung steht schon
    if (!jetzt.lvAendern(() => u.lv, 'Angebot eingelesen')) return null;
    const ergebnis = `${r.g.bieter?.name ?? 'Bieter'}: ${anzahl(u.zugeordnet, 'Einheitspreis', 'Einheitspreise')} übernommen.`;
    // nicht zugeordnete Preise sind zu prüfen: dafür ein Dialog, sonst genügt der Hinweis
    if (u.ohneZuordnung.length) await meldung('Angebot übernommen', `${ergebnis}\n\nOhne passende Position im LV (OZ): ${u.ohneZuordnung.slice(0, 20).join(', ')}${u.ohneZuordnung.length > 20 ? ' …' : ''}`);
    else zeigeHinweis({ id: 'angebot', text: ergebnis });
    return u.bieterId;
  } catch (e) {
    log.error('GAEB-Import fehlgeschlagen', e);
    await meldung('Angebot nicht gelesen', String(e instanceof Error ? e.message : e), e);
    return null;
  }
}
