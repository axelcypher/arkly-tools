/**
 * Ein Projekt aus Sicht der App: der Projektordner mit seinen Gewerkeordnern. Je Gewerk die LV-Dateien (direkt
 * im Gewerkeordner bzw. im eingestellten Unterordner), der Auftragsordner (Auftrag, Nachträge, Rechnungen),
 * die Korrespondenz und die Archive. Dazu die Kostenkontrolle (Excel) und eine .asproj des Originalprogramms,
 * falls vorhanden. Gelesen wird nur die Ordnerliste – die Dateien selbst erst, wenn sie gebraucht werden.
 */

import { dateiname } from '@core/platform/pfade';
import type { OrdnerEintrag } from '@core/projektdatei';
import type { RechnungsName } from './abrechnung/benennung';
import { dateinameSicher, datumAusJJMMTT, nameErkennen } from './abrechnung/benennung';
import { gewerkKennung, gewerkNummer, gewerkZweistellig } from './abrechnung/gewerk';
import type { AvaDateien } from './dateien';
import type { AvaEinstellungen } from './einstellungen';
import { imArchiv } from './einstellungen';

export type LvFormat = 'aslv' | 'oalv';

export interface Datei {
  /** relativ zum Projektordner */
  pfad: string;
  name: string;
  groesse: number;
  geaendert: number;
  /** liegt in einem Archivordner */
  archiv: boolean;
}

export interface LvDatei extends Datei {
  format: LvFormat;
}

export interface RechnungsDatei extends Datei {
  erkannt: RechnungsName & { muster: string };
}

export interface Gewerk {
  /** „G8“ */
  kennung: string;
  /** Ordnername, z. B. „G08 Fenster“ */
  ordner: string;
  /** relativ zum Projektordner */
  pfad: string;
  /** Bezeichnung aus dem Ordnernamen („Fenster“) */
  name: string;
  lvs: LvDatei[];
  /** Dokumente im Auftragsordner, die keine Rechnungen sind (Auftrag, Nachträge, Schriftverkehr) */
  auftrag: Datei[];
  rechnungen: RechnungsDatei[];
  korrespondenz: Datei[];
  /** alle übrigen Dateien des Gewerkeordners */
  sonstige: Datei[];
}

export interface Projektstruktur {
  /** vollständiger Pfad des Projektordners */
  ordner: string;
  gewerkeOrdner: string | null;
  gewerke: Gewerk[];
  /** Kostenkontrolle (Excel) – die aktuelle, dazu weitere zur Auswahl */
  kostenkontrolle: Datei | null;
  kostenkontrollen: Datei[];
  asproj: Datei[];
  /** Mails außerhalb der Gewerke (Projektkorrespondenz) */
  mails: Datei[];
  hinweise: string[];
}

/** Teile eines eingestellten Ordners („Auftrag/Rechnungen“, auch mit „\\“ oder Schrägstrichen am Rand); leer = keiner */
export const ordnerTeile = (s: string | undefined): string[] =>
  (s ?? '')
    .split(/[\\/]+/)
    .map((t) => t.trim())
    .filter((t) => t && t !== '.');

/** eingestellte Ordner zu einem Pfad zusammensetzen („/“-getrennt, leere entfallen) */
export const ordnerPfad = (...teile: (string | undefined)[]): string => teile.flatMap(ordnerTeile).join('/');

const LV_ENDUNG = /\.(aslv|oalv)$/i;
const MAIL_ENDUNG = /\.(eml|msg)$/i;

const datei = (e: OrdnerEintrag, praefix: string, archive: string[]): Datei => {
  const pfad = praefix ? `${praefix}/${e.pfad}` : e.pfad;
  return { pfad, name: dateiname(e.pfad), groesse: e.groesse, geaendert: e.geaendert ?? 0, archiv: imArchiv(e.pfad, archive) };
};

/** Gewerkeordner „G08 Fenster“ → Kennung und Name */
export function gewerkAusOrdner(name: string): { kennung: string; name: string } | null {
  const k = gewerkKennung(name);
  if (!k) return null;
  return { kennung: k, name: name.replace(/^\s*G\s*\d+\s*[-_.]?\s*/i, '').trim() };
}

/** Datum im Dateinamen („K62 260519 Kostenkontrolle …“) */
function datumImNamen(name: string): string | null {
  for (const m of name.matchAll(/(?:^|\D)(\d{6})(?=\D|$)/g)) {
    const d = datumAusJJMMTT(m[1]);
    if (d) return d;
  }
  return null;
}

/**
 * Aktuelle Kostenkontrolle: nicht im Archiv, keine Office-Besitzerdatei; „AKTUELL“ im Namen geht vor, dann das
 * jüngste Datum im Namen, dann die zuletzt geänderte.
 */
export function aktuellsteKostenkontrolle(kandidaten: Datei[]): Datei | null {
  const gueltig = kandidaten.filter((d) => !d.archiv && !d.name.startsWith('~$'));
  if (!gueltig.length) return null;
  return [...gueltig].sort((a, b) => {
    const ak = /aktuell/i.test(a.name) ? 1 : 0;
    const bk = /aktuell/i.test(b.name) ? 1 : 0;
    if (ak !== bk) return bk - ak;
    const ad = datumImNamen(a.name) ?? '';
    const bd = datumImNamen(b.name) ?? '';
    if (ad !== bd) return bd.localeCompare(ad);
    return b.geaendert - a.geaendert;
  })[0];
}

/** Unterordner im Ordner des Gewerks (relativ zum Projektordner); `g` ist das gefundene Gewerk, sonst entsteht sein Ordner neu */
export const unterGewerk = (g: Pick<Gewerk, 'pfad'> | null, gewerkeOrdner: string, gewerk: string, unterordner: string): string =>
  [g ? g.pfad : ordnerPfad(gewerkeOrdner, gewerkZweistellig(gewerk)), ordnerPfad(unterordner)].filter(Boolean).join('/');

/**
 * Ort einer neuen LV-Datei relativ zum Projektordner: im Ordner des Gewerks im Ordner der Gewerke, darin im
 * LV-Unterordner (leer = direkt im Ordner des Gewerks); `g` ist das gefundene Gewerk, sonst entsteht sein Ordner neu.
 */
export function neuesLvPfad(ablage: AvaEinstellungen['ablage'], g: Pick<Gewerk, 'pfad'> | null, gewerk: string, name: string, bezeichnung: string, format: LvFormat): string {
  // „Sanitär/Heizung“ ist ein Name, kein Unterordner
  const datei = dateinameSicher(`${name} ${bezeichnung.replace(/^G\d+\s*/i, '')}`) || 'LV';
  return `${unterGewerk(g, ablage.gewerke, gewerk, ablage.lv)}/${datei}.${format}`;
}

export async function projektLesen(fs: AvaDateien, ordner: string, e: AvaEinstellungen, o: { kostenkontrolle?: string | null } = {}): Promise<Projektstruktur> {
  const hinweise: string[] = [];
  const archive = e.ablage.archive;
  const gewerkeName = ordnerPfad(e.ablage.gewerke);
  const oben = await fs.liste(ordner, Math.max(4, ordnerTeile(gewerkeName).length + 1));
  const gewerkeOrdner = oben.find((x) => x.ordner && x.pfad.toLowerCase() === gewerkeName.toLowerCase())?.pfad ?? (oben.some((x) => x.pfad.toLowerCase().startsWith(`${gewerkeName.toLowerCase()}/`)) ? gewerkeName : null);
  const gewerke: Gewerk[] = [];
  if (gewerkeOrdner) {
    const klein = (s: string) => ordnerTeile(s).map((t) => t.toLowerCase());
    const auftragOrdner = klein(e.ablage.auftrag);
    const korrOrdner = klein(e.ablage.korrespondenz);
    const lvOrdner = klein(e.ablage.lv);
    // unter jedem eingestellten Unterordner (auch „Auftrag/Rechnungen“) noch zwei Ebenen und die Datei
    const eintraege = await fs.liste(`${ordner.replace(/[\\/]+$/, '')}/${gewerkeOrdner}`, 4 + Math.max(1, auftragOrdner.length, korrOrdner.length, lvOrdner.length));
    const ordnerNamen = new Set<string>();
    for (const x of eintraege) ordnerNamen.add(x.pfad.split('/')[0]);
    for (const name of ordnerNamen) {
      const ist = eintraege.find((x) => x.pfad === name);
      if (ist && !ist.ordner) continue;
      const g = gewerkAusOrdner(name);
      if (!g) continue;
      const praefix = `${gewerkeOrdner}/${name}`;
      const inhalt = eintraege.filter((x) => x.pfad.startsWith(`${name}/`) && !x.ordner).map((x) => ({ ...x, pfad: x.pfad.slice(name.length + 1) }));
      const gw: Gewerk = { kennung: g.kennung, ordner: name, pfad: praefix, name: g.name, lvs: [], auftrag: [], rechnungen: [], korrespondenz: [], sonstige: [] };
      for (const x of inhalt) {
        if (dateiname(x.pfad).startsWith('~$')) continue;
        const d = datei(x, praefix, archive);
        const ordnerDatei = x.pfad.toLowerCase().split('/').slice(0, -1);
        const liegtIn = (o: string[]) => o.length > 0 && o.every((t, i) => ordnerDatei[i] === t);
        const direkt = !ordnerDatei.length;
        // liegen die Ordner ineinander („Auftrag“ und „Auftrag/Post“), zählt der innere
        const inKorr = liegtIn(korrOrdner);
        const inAuftrag = liegtIn(auftragOrdner) && !(inKorr && korrOrdner.length > auftragOrdner.length);
        if (LV_ENDUNG.test(x.pfad) && (direkt || (lvOrdner.length ? liegtIn(lvOrdner) : d.archiv))) {
          gw.lvs.push({ ...d, format: x.pfad.toLowerCase().endsWith('.oalv') ? 'oalv' : 'aslv' });
        } else if (inAuftrag || (direkt && !auftragOrdner.length && /\.pdf$/i.test(d.name))) {
          const erkannt = /\.pdf$/i.test(d.name) ? nameErkennen(d.name, e.rechnungen.muster, e.rechnungen.arten) : null;
          if (erkannt) gw.rechnungen.push({ ...d, erkannt });
          else (inAuftrag ? gw.auftrag : gw.sonstige).push(d);
        } else if (inKorr) gw.korrespondenz.push(d);
        else gw.sonstige.push(d);
      }
      gw.lvs.sort((a, b) => Number(a.archiv) - Number(b.archiv) || b.geaendert - a.geaendert);
      gw.rechnungen.sort((a, b) => (a.erkannt.nr ?? 0) - (b.erkannt.nr ?? 0) || (a.erkannt.datum ?? '').localeCompare(b.erkannt.datum ?? ''));
      gewerke.push(gw);
    }
    gewerke.sort((a, b) => gewerkNummer(a.kennung) - gewerkNummer(b.kennung) || a.ordner.localeCompare(b.ordner));
    const doppelt = gewerke.filter((g, i) => gewerke.findIndex((h) => h.kennung === g.kennung) !== i);
    for (const d of doppelt) hinweise.push(`Zwei Ordner für ${d.kennung}: „${gewerke.find((g) => g.kennung === d.kennung)!.ordner}“ und „${d.ordner}“.`);
  } else hinweise.push(`Kein Gewerkeordner „${e.ablage.gewerke}“ im Projekt.`);
  const alle = oben.filter((x) => !x.ordner);
  const kk = alle.filter((x) => /\.xls[xm]$/i.test(x.pfad) && x.pfad.toLowerCase().includes(e.ablage.kostenkontrolle.toLowerCase())).map((x) => datei(x, '', archive));
  const gewaehlt = o.kostenkontrolle ? kk.find((d) => d.pfad === o.kostenkontrolle) ?? null : null;
  const mailOrdner = e.ablage.mailOrdner.map((m) => ordnerTeile(m).map((t) => t.toLowerCase())).filter((m) => m.length);
  /** liegt eine Mail in einem der Mailordner – auf jeder Ebene des Projekts, auch „Schriftverkehr/Mails“ */
  const inMailordner = (pfad: string) => {
    const teile = pfad.toLowerCase().split('/').slice(0, -1);
    return mailOrdner.some((m) => teile.some((_, i) => m.every((t, k) => teile[i + k] === t)));
  };
  const mails = alle
    .filter((x) => MAIL_ENDUNG.test(x.pfad) && !x.pfad.toLowerCase().startsWith(`${(gewerkeOrdner ?? '\u0000').toLowerCase()}/`) && inMailordner(x.pfad))
    .map((x) => datei(x, '', archive));
  return {
    ordner,
    gewerkeOrdner,
    gewerke,
    kostenkontrolle: gewaehlt ?? aktuellsteKostenkontrolle(kk),
    kostenkontrollen: kk.sort((a, b) => b.geaendert - a.geaendert),
    asproj: alle.filter((x) => /\.asproj$/i.test(x.pfad)).map((x) => datei(x, '', archive)),
    mails,
    hinweise,
  };
}

/** aktuelle LV-Dateien eines Gewerks (ohne Archiv) */
export const aktuelleLvs = (g: Gewerk) => g.lvs.filter((l) => !l.archiv);
