import { dateiTeil, speichernTeil, statusTeil, verlaufTeil } from '@core/ui/dateiMenue';
import type { MenuePunkt } from '@core/ui/Menue';
import { meldung } from '@core/ui/Rueckfrage';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { naechsterSchritt, naechsteWiederholung } from '@core/verlauf';
import { alleGewerke } from '../abrechnung/aggregat';
import { gewerkZweistellig } from '../abrechnung/gewerk';
import { gewerkOrdner, useAva } from '../store';
import { lvAusGaeb, lvDialog, lvNeuAnlegen, lvSpeichernMitMeldung, lvWechseln, useLvUngespeichert } from '../lvBefehle';
import type { LvDatei } from '../projekt';
import { useGaebExport } from './lv/Gaeb';
import { useExcelExport } from './lv/ExcelExport';

/**
 * Werkzeugleiste der App unter der Titelleiste – wie in allen Apps (docs/design.md „Kopf- und Werkzeugleisten“): links
 * „Datei“ (Projekt öffnen, LV neu anlegen und öffnen, Exportieren, Drucken, Einstellungen) und „Speichern“ für das
 * offene LV samt Rückgängig/Wiederholen, dahinter die Laufanzeige. Steht auch während der Projektwahl (Punkte ohne Projekt gesperrt, mit Grund).
 * `projektwahlOffen`: die Projektwahl liegt über der App – dort öffnet „LV öffnen“ nichts Sichtbares und ist gesperrt.
 */
export function AppLeiste({ onProjekte, projektwahlOffen = false }: { onProjekte: () => void; projektwahlOffen?: boolean }) {
  const lv = useAva((s) => s.lv);
  const ansicht = useAva((s) => s.ansicht);
  const projekt = useAva((s) => s.projekt);
  const busy = useAva((s) => s.busy);
  const geaendert = useLvUngespeichert();
  const gewerk = ansicht.art === 'gewerk' ? ansicht.gewerk : null;
  const g = gewerk ? gewerkOrdner(projekt, gewerk) : null;

  /** LV-Datei öffnen – derselbe Ablauf wie die Auswahl im LV-Kopf (fragt bei ungespeicherten Änderungen) */
  const lvOeffnen = async (kennung: string, d: LvDatei) => {
    const r = await lvWechseln(kennung, d);
    if (r.art === 'fehler') await meldung('LV ließ sich nicht öffnen', r.text);
  };
  const dateiPunkt = (kennung: string, l: LvDatei): MenuePunkt => ({
    text: `${l.name}${l.archiv ? ' (Archiv)' : ''}`,
    symbol: 'datei',
    titel: l.pfad,
    gewaehlt: l.pfad === lv?.datei.pfad,
    aktion: () => void lvOeffnen(kennung, l),
  });
  /** im Gewerk dessen LV-Dateien, sonst je Gewerk ein Untermenü */
  const lvPunkte = (): MenuePunkt[] => {
    if (!projekt) return [];
    if (gewerk) return (g?.lvs ?? []).map((l) => dateiPunkt(gewerk, l));
    return alleGewerke(projekt.kk?.kk ?? null, projekt.struktur?.gewerke ?? [], projekt.ava.rechnungen)
      .map((k) => gewerkOrdner(projekt, k))
      .filter((x): x is NonNullable<typeof x> => !!x?.lvs.length)
      .map((x) => ({ text: `${gewerkZweistellig(x.kennung)} ${x.name}`.trim(), unter: x.lvs.map((l) => dateiPunkt(x.kennung, l)) }));
  };
  const ohneProjekt = !projekt ? 'Erst Projekt öffnen' : projektwahlOffen ? 'Erst die Projektwahl schließen' : null;
  const ohneLv = ohneProjekt ?? (lv ? null : 'Erst ein LV öffnen');
  const imGewerk = ohneProjekt ?? (gewerk ? null : 'Erst ein Gewerk wählen');
  /** Grund, warum ein Punkt gesperrt ist – ein laufender Vorgang geht vor */
  const sperre = (grund: string | null | undefined) => {
    const g = busy ? 'Vorgang läuft' : grund;
    return g ? { deaktiviert: true, hinweis: g } : {};
  };

  const lvUntermenue = (): MenuePunkt => {
    const unter = lvPunkte();
    return {
      text: 'LV öffnen',
      symbol: 'datei',
      titel: gewerk ? `LV-Dateien von ${gewerkZweistellig(gewerk)}` : 'LV-Dateien je Gewerk',
      unter,
      ...sperre(ohneProjekt ?? (unter.length ? null : gewerk ? 'Erst ein LV anlegen' : 'Erst im Gewerk ein LV anlegen')),
    };
  };

  return (
    <Werkzeugleiste
      name="Werkzeugleiste"
      teile={[
        dateiTeil(() => ({
          oeffnen: { aktion: onProjekte, titel: 'Anderes Projekt wählen (fragt bei ungespeicherten Änderungen nach)' },
          zusatz: [
            {
              text: 'Aktualisieren',
              symbol: 'neuLaden',
              titel: 'Ordner, Kostenkontrolle und Projektdatei neu einlesen (geschieht auch automatisch, wenn das Fenster wieder in den Vordergrund kommt)',
              aktion: () => void useAva.getState().neuLaden(),
              ...sperre(projekt ? null : ohneProjekt),
            },
          ],
          eigene: [
            { text: 'Neues LV …', symbol: 'plus', titel: 'Neues, leeres LV im gewählten Gewerk anlegen', aktion: () => void lvNeuAnlegen(gewerk!), ...sperre(imGewerk) },
            {
              text: 'Neues LV aus GAEB-Datei …',
              symbol: 'einfuegen',
              titel: 'LV aus einer GAEB-Datei (GAEB DA XML X81–X86 oder GAEB 90 D81–D86) als neue LV-Datei im gewählten Gewerk anlegen',
              aktion: () => void lvAusGaeb(gewerk!),
              ...sperre(imGewerk),
            },
            lvUntermenue(),
          ],
          // jede Ausgabe in eine Datei steht hier und nur hier (design.md „Doppelte Einstiege vermeiden“)
          exportieren: {
            text: 'Exportieren',
            symbol: 'export',
            ...sperre(ohneLv),
            unter: [
              { text: 'PDF …', symbol: 'formular', titel: 'Langtext-LV, Kurztext-LV oder Blankett als PDF – mit Deckblatt, Seitenzahlen und Summen', aktion: () => lvDialog('druck') },
              { text: 'GAEB …', symbol: 'export', titel: 'Das offene LV als GAEB DA XML oder GAEB 90 für die Bieter bzw. andere AVA-Software (X81–X86, D81–D86)', aktion: () => useGaebExport.getState().oeffnen() },
              { text: 'Excel …', symbol: 'tabelle', titel: 'Das offene LV mit Preisen und Preisspiegel als Excel-Mappe (.xlsx)', aktion: () => useExcelExport.getState().oeffnen() },
            ],
          },
          drucken: { aktion: () => lvDialog('druck'), gesperrt: ohneLv, titel: 'Das offene LV als PDF ansehen und drucken – Langtext-LV, Kurztext-LV oder Blankett' },
          beschaeftigt: !!busy,
        })),
        speichernTeil({
          geaendert,
          aktion: () => void lvSpeichernMitMeldung(),
          gesperrt: !lv && 'Erst ein LV öffnen – alles andere speichert FABRIO beim Verlassen des Felds',
          gegenstand: 'LV',
          // auch ohne Desktop-App schreibt FABRIO in den Projektordner (Demo), nie als Download
          herunterladen: false,
        }),
        ...(lv
          ? [
              verlaufTeil({
                zurueck: () => useAva.getState().lvRueckgaengig(),
                vor: () => useAva.getState().lvWiederholen(),
                kannZurueck: lv.past.length > 0,
                kannVor: lv.future.length > 0,
                zurueckName: naechsterSchritt(lv) ?? undefined,
                vorName: naechsteWiederholung(lv) ?? undefined,
              }),
            ]
          : []),
        ...statusTeil(busy),
      ]}
    />
  );
}
