/**
 * Dateibefehle zum LV – einmal für „Datei“, LV-Kopf, Kontextmenü und die Sprünge aus ATLAS: öffnen, wechseln, neu
 * anlegen, aus GAEB, speichern. Jeder Wechsel fragt bei ungespeicherten Änderungen nach.
 */

import { anzahl } from '@core/format';
import { dateiname } from '@core/platform/pfade';
import { create } from 'zustand';
import { eingabeAbschliessen } from '@core/platform/eingabe';
import { logger } from '@core/platform/log';
import type { ProjektordnerZugriff } from '@core/platform/projektordner';
import { projektdateiFinden, projektdateiKopf, tauriProjektordner } from '@core/platform/projektordner';
import { gespeichertMelden } from '@core/ui/gespeichertMelden';
import { useEntwurf } from '@core/ui/entwurf';
import { aenderungenSpeichern, aenderungenVerwerfen, bestaetigen, frageText, meldung } from '@core/ui/Rueckfrage';
import { gewerkZweistellig } from './abrechnung/gewerk';
import { gaebWaehlen, phasenName } from './components/lv/Gaeb';
import { vollerPfad } from './dateien';
import { ASLV_NICHT_GESPEICHERT, aslvVerluste } from './format/aslv';
import { leeresLv } from './lv/modell';
import { NachtragKonflikt } from './lv/vertrag';
import type { LvDatei, LvFormat } from './projekt';
import { gewerkOrdner, lvGeaendert, LvNichtGeoeffnet, lvSpeichernAbwarten, useAva, type GewerkTab } from './store';

const log = logger('lv');

/** Satz für Rückfragen bei ungespeicherten Änderungen: in FABRIO ist nur das LV „ungespeichert“ (alles andere speichert sofort) */
export const LV_UNGESPEICHERT = 'Das LV hat ungespeicherte Änderungen.';

/** Dialoge zum LV – geöffnet aus „Datei“, dem Menü „LV“ und dem Kontextmenü, eingehängt in App.tsx */
export type LvDialog = 'kopf' | 'druck' | 'vorlagen';
export const useLvDialog = create<{ offen: LvDialog | null }>(() => ({ offen: null }));
export const lvDialog = (offen: LvDialog | null) => useLvDialog.setState({ offen });

/** ungespeicherte LV-Änderungen – auch eine begonnene Eingabe im Feld zählt bei offenem LV mit (Titelleiste, Speichern) */
export function useLvUngespeichert(): boolean {
  const lv = useAva((s) => s.lv);
  const entwurfOffen = useEntwurf((s) => s.offen);
  return lvGeaendert(lv) || (!!lv && entwurfOffen);
}

export async function lvSpeichernMitMeldung(): Promise<boolean> {
  // laufende Eingabe (Langtext, Zahl- oder Textfeld) zuerst übernehmen – sonst fehlt sie in der Datei
  eingabeAbschliessen();
  // .aslv kann manche Angaben nicht halten: vor dem Schreiben sagen, was verloren ginge
  const offen = useAva.getState().lv;
  if (offen?.format === 'aslv') {
    const verluste = aslvVerluste(offen.basis, offen.lv, offen.bytes);
    if (
      verluste.length &&
      !(await bestaetigen(
        'Angaben gehen verloren',
        `Eine LV-Datei (.aslv) kann folgende geänderte Angaben nicht speichern: ${verluste.map((v) => ASLV_NICHT_GESPEICHERT[v]).join(', ')}. Sie fehlen nach dem nächsten Öffnen. Trotzdem speichern?`,
        'Trotzdem speichern',
      ))
    )
      return false;
  }
  try {
    const ok = await useAva.getState().lvSpeichern();
    if (ok) gespeichertMelden();
    return ok;
  } catch (e) {
    if (e instanceof NachtragKonflikt) {
      await meldung('Nachträge inzwischen geändert', e.message);
      return false;
    }
    log.error('LV speichern fehlgeschlagen', e);
    await meldung('Speichern fehlgeschlagen', 'Das LV ließ sich nicht speichern. Die Änderungen bleiben in der App erhalten.', e);
    return false;
  }
}

/** ungespeicherte Änderungen am LV vorher speichern, verwerfen oder abbrechen */
export async function lvWeiter(): Promise<boolean> {
  eingabeAbschliessen();
  // läuft gerade ein Speichern, entscheidet erst sein Ergebnis, ob noch etwas ungespeichert ist
  await lvSpeichernAbwarten();
  const { lv } = useAva.getState();
  if (!lvGeaendert(lv)) return true;
  return aenderungenSpeichern(lv!.datei.name, () => lvSpeichernMitMeldung(), LV_UNGESPEICHERT);
}

/** Ergebnis eines LV-Wechsels: geöffnet, vom Nutzer abgebrochen oder Fehlertext (Datei nicht lesbar) */
export type LvWechsel = { art: 'geoeffnet' } | { art: 'abgebrochen' } | { art: 'fehler'; text: string };

/**
 * LV-Datei eines Gewerks öffnen und zeigen – aus „Datei → LV öffnen“ und der Auswahl im LV-Kopf. Fragt bei
 * ungespeicherten Änderungen nach. `tab` ist der Tab, auf dem das Gewerk danach steht: die Auswahl im LV-Kopf bleibt
 * auf dem aktuellen Tab (z. B. Preisspiegel), „Datei → LV öffnen“ zeigt den LV-Editor.
 */
export async function lvWechseln(gewerk: string, d: LvDatei, tab: GewerkTab = 'lv'): Promise<LvWechsel> {
  const zeigen = () => useAva.getState().setAnsicht({ art: 'gewerk', gewerk, tab });
  if (d.pfad === useAva.getState().lv?.datei.pfad) {
    zeigen();
    return { art: 'geoeffnet' };
  }
  if (!(await lvWeiter())) return { art: 'abgebrochen' };
  zeigen();
  try {
    await useAva.getState().lvOeffnen(gewerk, d);
    return { art: 'geoeffnet' };
  } catch (e) {
    return { art: 'fehler', text: `${d.name}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Das offene LV noch einmal aus der Datei lesen, nachdem ein anderer Rechner sie geändert hat. Eine .oalv lässt sich dann
 * nicht mehr speichern, ungespeicherte Änderungen gehen nach Rückfrage verloren; eine .aslv wird vorher auf Wunsch gespeichert.
 */
export async function lvNeuOeffnen(): Promise<void> {
  eingabeAbschliessen();
  await lvSpeichernAbwarten();
  const o = useAva.getState().lv;
  if (!o) return;
  const weiter =
    o.format === 'aslv'
      ? await lvWeiter()
      : !lvGeaendert(o) || (await aenderungenVerwerfen(o.datei.name, `${LV_UNGESPEICHERT} Sie gehen verloren, weil die Datei an einem anderen Rechner geändert wurde.`, 'neu öffnen'));
  // während der Rückfrage kann ein anderes LV geöffnet worden sein
  if (!weiter || useAva.getState().lv?.datei.pfad !== o.datei.pfad) return;
  try {
    await useAva.getState().lvOeffnen(o.gewerk, o.datei);
  } catch (e) {
    log.error('LV neu öffnen fehlgeschlagen', e);
    await meldung('LV nicht neu geöffnet', `${o.datei.name} ließ sich nicht lesen. Das LV bleibt geöffnet, wie es ist.`, e);
  }
}

/** Gewerkeordner und Bezeichnung „01 Rohbau“ als Vorschlag für ein neues LV */
function gewerkAngaben(gewerk: string) {
  const { projekt } = useAva.getState();
  const g = gewerkOrdner(projekt, gewerk);
  const name = g?.name || projekt?.kk?.kk.gewerke.find((x) => x.gewerk === gewerk)?.bezeichnung || '';
  return { g, bezeichnung: `${gewerkZweistellig(gewerk)} ${name}`.trim() };
}
const formatText = (f: LvFormat) => (f === 'aslv' ? 'LV-Datei (.aslv)' : 'eigene LV-Datei (.oalv)');

/** Meldung zu einem gescheiterten Anlegen – liegt die Datei schon da, sagt sie das statt „nicht angelegt“ */
const anlegenGescheitert = (titel: string, e: unknown) =>
  e instanceof LvNichtGeoeffnet ? meldung('LV angelegt, aber nicht geöffnet', e.message, e.ursache) : meldung(titel, String(e instanceof Error ? e.message : e), e);

/** neues, leeres LV im Gewerk anlegen und öffnen */
export async function lvNeuAnlegen(gewerk: string): Promise<void> {
  if (!(await lvWeiter())) return;
  const { neuesFormat } = useAva.getState().einstellungen.lv;
  const { g, bezeichnung } = gewerkAngaben(gewerk);
  const bez = await frageText('Neues Leistungsverzeichnis', bezeichnung, 'Anlegen', `Wird im Gewerkeordner als ${formatText(neuesFormat)} angelegt.`);
  if (!bez) return;
  try {
    await useAva.getState().lvNeu(g, gewerk, neuesFormat, bez);
  } catch (e) {
    await anlegenGescheitert('LV ließ sich nicht anlegen', e);
  }
}

/** neues LV im Gewerk aus einer GAEB-Datei anlegen und öffnen */
export async function lvAusGaeb(gewerk: string): Promise<void> {
  if (!(await lvWeiter())) return;
  const { projekt, einstellungen } = useAva.getState();
  if (!projekt) return;
  const { g, bezeichnung } = gewerkAngaben(gewerk);
  try {
    const r = await gaebWaehlen(g ? vollerPfad(projekt.ordner, g.pfad) : projekt.ordner);
    if (!r) return;
    // Grund-, Wahl- oder Zulagepositionen o. Ä. hält die .aslv nicht: dann im eigenen Format anlegen (nach Rückfrage)
    let format = einstellungen.lv.neuesFormat;
    const verluste = format === 'aslv' ? aslvVerluste(leeresLv(''), r.g.lv) : [];
    if (verluste.length) {
      const frage = `Die GAEB-Datei enthält Angaben, die eine LV-Datei (.aslv) nicht speichern kann: ${verluste.map((v) => ASLV_NICHT_GESPEICHERT[v]).join(', ')}. Als .aslv würden sie verloren gehen und Summen könnten sich ändern. Stattdessen als eigene LV-Datei (.oalv) anlegen?`;
      if (!(await bestaetigen('Als eigene LV-Datei anlegen?', frage, 'Als .oalv anlegen'))) return;
      format = 'oalv';
    }
    const bez = await frageText(
      'LV aus GAEB anlegen',
      r.g.lv.kopf.bezeichnung || bezeichnung,
      'Anlegen',
      `${r.name} (${phasenName(r.g)}): ${anzahl(r.g.lv.elemente.length, 'Element', 'Elemente')} auf oberster Ebene. Wird als ${formatText(format)} angelegt.`,
    );
    if (!bez) return;
    await useAva.getState().lvNeu(g, gewerk, format, bez, r.g.lv);
  } catch (e) {
    await anlegenGescheitert('GAEB-Import fehlgeschlagen', e);
  }
}

/**
 * LV-Datei aus dem Projektbrowser von ATLAS öffnen (Rahmen-App): Gehört sie zu einem anderen Projekt, wird erst dieses
 * geöffnet (nach Rückfrage bei ungespeicherten Änderungen am LV); dann das LV in seinem Gewerk. Liegt es in keinem
 * Gewerkeordner, sagt eine Meldung das. Liefert true, wenn das LV offen ist.
 */
export async function lvAusAtlas(ordner: string, datei: string, fs: ProjektordnerZugriff = tauriProjektordner): Promise<boolean> {
  const gleich = (a: string, b: string) => a.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === b.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const name = dateiname(datei);
  const offen = useAva.getState().projekt;
  try {
    if (!offen || !gleich(offen.ordner, ordner)) {
      if (!(await lvWeiter())) return false;
      const oap = await projektdateiFinden(fs, ordner);
      const kopf = oap && (await projektdateiKopf(fs, ordner, oap.pfad));
      if (!oap || !kopf) {
        await meldung('LV nicht geöffnet', `Der Projektordner von „${name}“ hat keine Projektdatei (.oap). Bitte das Projekt einmal in FABRIO über die Projektübersicht öffnen.`);
        return false;
      }
      await useAva.getState().projektOeffnen({ ordner, oap: oap.pfad, name: kopf.name, meta: kopf.meta });
    }
    const gewerke = useAva.getState().projekt?.struktur?.gewerke ?? [];
    for (const g of gewerke) {
      const d = g.lvs.find((l) => l.pfad.toLowerCase() === datei.toLowerCase());
      if (!d) continue;
      const r = await lvWechseln(g.kennung, d);
      if (r.art === 'fehler') await meldung('LV ließ sich nicht öffnen', r.text);
      return r.art === 'geoeffnet';
    }
    await meldung('LV nicht geöffnet', `„${name}“ liegt in keinem Gewerkeordner des Projekts – FABRIO öffnet LV-Dateien aus den Gewerkeordnern.`);
    return false;
  } catch (e) {
    log.error('LV aus ATLAS nicht geöffnet', e);
    await meldung('LV ließ sich nicht öffnen', `„${name}“ ließ sich nicht öffnen.`, e);
    return false;
  }
}
