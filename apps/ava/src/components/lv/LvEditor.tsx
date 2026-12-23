import { anzahl } from '@core/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import type { Abschnitt, Hinweis, Lv, LvElement, Position } from '../../lv/modell';
import {
  abschnittNeuNummerieren,
  aendereElement,
  durchlaufen,
  elementKopie,
  entferneElement,
  finde,
  fuegeEin,
  istFortlaufend,
  neueId,
  neuNummerieren,
  ozFestGrund,
  ozFormat,
  ozProbleme,
  POSITIONSARTEN,
  positionsOrt,
  zaehltInSumme,
  zwischenOz,
} from '../../lv/modell';
import { mitOzNachfuehren, useOzAutomatik } from '../../lv/ozAutomatik';
import { ebenen, verschiebe, wurzeln, type Ablage } from '../../lv/mehrfach';
import { useLvAblage } from '../../lv/ablage';
import { summen } from '../../lv/rechnen';
import { euro, zahlDE } from '../../anzeige';
import { useAva } from '../../store';
import { NumberField, TextField } from '@core/ui/fields';
import { useVertragGesperrt, VertragHinweis, ZwischenstandHinweis } from './Vertrag';
import { vertragsPositionen } from '../../lv/vertrag';
import { MenueKnopf, zeigeMenue, zeigeMenueAn, type MenuePunkt } from '@core/ui/Menue';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { AnsichtKarte } from '../AnsichtKarte';
import { einheitPatch, EINHEITEN, ElementPanel } from './ElementPanel';
import { Textbibliothek } from './Textbibliothek';
import { LvPruefenDialog, SuchenErsetzen } from './LvKomfort';

interface Zeile {
  el: LvElement;
  tiefe: number;
  oz: string;
  eltern: string | null;
}

/** Gliederung als Zeilen (Abschnitte, darunter ihre Elemente) mit voller OZ nach der Maske */
export function zeilenVon(lv: Lv): Zeile[] {
  const out: Zeile[] = [];
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  const rek = (liste: LvElement[], tiefe: number, praefix: string[], eltern: string | null) => {
    for (const el of liste) {
      if (el.art === 'abschnitt') {
        const teil = ozFormat(el.oz, ebenen[tiefe]?.stellen ?? 2);
        out.push({ el, tiefe, oz: [...praefix, teil].join('.'), eltern });
        rek(el.kinder, tiefe + 1, [...praefix, teil], el.id);
      } else if (el.art === 'position') {
        out.push({ el, tiefe, oz: [...praefix, ozFormat(el.oz, lv.ozMaske.position.stellen)].join('.'), eltern });
      } else out.push({ el, tiefe, oz: '', eltern });
    }
  };
  rek(lv.elemente, 0, [], null);
  return out;
}

/** Namen für die Schritte im Verlauf */
const ART_NAME = { abschnitt: 'Abschnitt', unterabschnitt: 'Unterabschnitt', position: 'Position', hinweis: 'Hinweis', vorbemerkung: 'Vorbemerkung' } as const;

/** Ablageort als `data-ziehen` (base.css) */
const ZIEL_ART: Record<Ablage, string> = { vor: 'davor', nach: 'danach', in: 'hinein' };

export const ART_KURZ: Record<string, string> = { normal: '', bedarf: 'Bedarf', wahl: 'Wahl', grund: 'Grund', zulage: 'Zulage' };

/** Element für das Einfügen aus der Ablage: neue Kennungen, von den Preisen nur der Kostenansatz (Bieterpreise gehören
 *  zur ursprünglichen Position, im anderen LV auch zu anderen Bietern), ohne Nachtrag (die Kopie ist eine neue Position) */
export function fuerEinfuegen(el: LvElement): LvElement {
  const kopie = elementKopie(el);
  const saeubern = (e: LvElement): LvElement =>
    e.art === 'position' ? { ...e, preise: e.preise['0'] ? { '0': e.preise['0'] } : {}, nachtrag: undefined } : e.art === 'abschnitt' ? { ...e, kinder: e.kinder.map(saeubern) } : e;
  return saeubern(kopie);
}

/**
 * „Neu nummerieren“ für das ganze LV (im Menü „LV“ und im Menü „OZ“) bzw. – mit `abschnitt` – für den Inhalt eines
 * Abschnitts. Das ganze LV immer nach Rückfrage, ein Abschnitt nur, wenn die OZ fest sind (Bieter, Angebote, Auftrag,
 * Nachträge); sonst direkt (Strg+Z macht es rückgängig).
 */
export async function lvNeuNummerieren(abschnitt?: { id: string; oz: string }) {
  const o = useAva.getState().lv;
  if (!o) return;
  const bereich = abschnitt ? (finde(o.lv.elemente, abschnitt.id)?.el as Abschnitt | undefined)?.kinder ?? [] : o.lv.elemente;
  if (o.lv.auftrag && !useAva.getState().vertragFrei && enthaeltVertrag(bereich, vertragsPositionen(o.lv))) {
    await meldung('Auftrags-LV festgeschrieben', 'Die Ordnungszahlen der beauftragten Positionen gehören zum Auftrag und bleiben. Für die Korrektur eines Fehlers lässt sich die Festschreibung über dem LV aufheben.');
    return;
  }
  const fest = ozFestGrund(o.lv);
  if (!abschnitt || fest) {
    const umfang = abschnitt ? `Die Abschnitte und Positionen in Abschnitt ${abschnitt.oz} bekommen` : 'Alle Abschnitte und Positionen bekommen';
    const text = `${umfang} fortlaufende Ordnungszahlen nach der OZ-Maske (Positionen in Schritten von ${o.lv.ozMaske.position.schritt}).${
      fest ? ` ${fest.split(' – ')[0]}: Die Preise bleiben bei ihren Positionen, die OZ weichen danach aber von den Unterlagen der Bieter ab.` : ' Nach dem Versand an die Bieter nicht mehr empfehlenswert.'
    } Rückgängig mit Strg+Z.`;
    if (!(await bestaetigen('Neu nummerieren?', text, 'Neu nummerieren'))) return;
  }
  useAva.getState().lvAendern((l) => (abschnitt ? abschnittNeuNummerieren(l, abschnitt.id) : { ...l, elemente: neuNummerieren(l.elemente, l.ozMaske) }), abschnitt ? `Abschnitt ${abschnitt.oz} neu nummeriert` : 'LV neu nummeriert');
}

/** Längste OZ nach der Maske (in Zeichen) – die OZ-Spalte hält diese Breite, damit sie beim Ein- und Ausrücken nicht springt */
export const ozBreite = (lv: Lv) => {
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  return ebenen.reduce((n, e) => n + e.stellen + 1, 0) + lv.ozMaske.position.stellen;
};

function enthaeltVertrag(el: LvElement[], vertrag: Set<string>): boolean {
  return el.some((e) => vertrag.has(e.id) || (e.art === 'abschnitt' && enthaeltVertrag(e.kinder, vertrag)));
}

export function LvEditor({ lvBefehle }: { lvBefehle?: () => MenuePunkt[] } = {}) {
  const offen = useAva((s) => s.lv)!;
  const auswahl = useAva((s) => s.auswahl);
  const markierung = useAva((s) => s.markierung);
  const lv = offen.lv;
  const zeilen = useMemo(() => zeilenVon(lv), [lv]);
  const s = useMemo(() => summen(lv), [lv]);
  const [bibliothek, setBibliothek] = useState<'einfuegen' | null>(null);
  const [dialog, setDialog] = useState<'suchen' | 'pruefen' | null>(null);
  const [suche, setSuche] = useState('');
  /** Zeile, deren Titel gerade in der Liste bearbeitet wird (F2, Doppelklick, Kontextmenü) – sonst ist der Titel Text,
   *  damit ein Klick nur wählt und die Tastatur der Tabelle bleibt */
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);
  const tabelle = useRef<HTMLDivElement>(null);
  const aendern = useAva.getState().lvAendern;
  /** festgeschriebene Positionen des Auftrags: Felder nur zur Anzeige */
  const gesperrt = useVertragGesperrt();
  /** Änderung der Gliederung (hinzufügen, einfügen, verschieben, entfernen): führt die OZ nach, wenn eingeschaltet */
  const gliederung = (aktion: string, f: (l: Lv) => Lv) => aendern((l) => mitOzNachfuehren(l, f(l)), aktion);
  const ozAutomatisch = useOzAutomatik((z) => z.an);
  const probleme = useMemo(() => ozProbleme(lv), [lv]);
  const problemIds = useMemo(() => new Set([...probleme.dubletten, ...probleme.ungeordnet]), [probleme]);
  const dublettenIds = useMemo(() => new Set(probleme.dubletten), [probleme]);
  const ablageListe = useLvAblage((a) => a.elemente);
  const ablage = ablageListe.length ? ablageListe[0] : null;
  const ablageText = ablageListe.length > 1 ? `${ablageListe.length} Elemente` : ablage ? `„${ablage.kurztext}“` : '';
  const gewaehlt = auswahl ? finde(lv.elemente, auswahl) : null;
  /** alle gewählten Elemente (Mehrfachauswahl) bzw. das eine – nur solche, die es (nach Rückgängig) noch gibt */
  const gewaehlteIds = useMemo(() => (markierung.length ? markierung : auswahl ? [auswahl] : []).filter((id) => finde(lv.elemente, id)), [markierung, auswahl, lv]);
  const gewaehltSet = useMemo(() => new Set(gewaehlteIds), [gewaehlteIds]);
  const mehrere = gewaehlteIds.length > 1;
  /** Wurzeln der Auswahl in LV-Reihenfolge (ein gewählter Abschnitt nimmt seinen Inhalt mit) */
  const auswahlWurzeln = useMemo(() => wurzeln(lv.elemente, gewaehlteIds), [lv, gewaehlteIds]);
  /** Anker der Bereichsauswahl (Umschalt+Klick, Umschalt+↑/↓): die zuletzt einzeln gewählte Zeile */
  const anker = useRef<string | null>(null);
  /** Gegenstand der Symbolknöpfe (Umsortieren, Ein-/Ausrücken); ohne Auswahl sind sie gesperrt */
  const gegenstand = mehrere
    ? `${auswahlWurzeln.length} Elemente`
    : gewaehlt?.el.art === 'abschnitt'
      ? 'Abschnitt'
      : gewaehlt?.el.art === 'hinweis'
        ? gewaehlt.el.vorbemerkung
          ? 'Vorbemerkung'
          : 'Hinweis'
        : 'Position';
  /** eine Zeile allein wählen (Klick, Pfeiltaste) – sie wird Anker der Bereichsauswahl */
  const waehle = (id: string | null) => {
    anker.current = id;
    useAva.getState().setAuswahl(id);
  };
  /** Bereich vom Anker bis `id` in den sichtbaren Zeilen wählen (Umschalt) */
  const bereich = (id: string) => {
    const ankerIndex = sichtbar.findIndex((z) => z.el.id === anker.current);
    const von = ankerIndex >= 0 ? ankerIndex : sichtbar.findIndex((z) => z.el.id === auswahl);
    const bis = sichtbar.findIndex((z) => z.el.id === id);
    if (von < 0 || bis < 0) return waehle(id);
    const [a, b] = von <= bis ? [von, bis] : [bis, von];
    useAva.getState().setMarkierung(sichtbar.slice(a, b + 1).map((z) => z.el.id), id);
  };
  /** Klick auf eine Zeile: allein wählen, mit Strg dazu/weg, mit Umschalt den Bereich */
  const zeilenKlick = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey) return bereich(id);
    if (e.ctrlKey || e.metaKey) {
      const neu = gewaehltSet.has(id) ? gewaehlteIds.filter((x) => x !== id) : [...gewaehlteIds, id];
      anker.current = id;
      return useAva.getState().setMarkierung(neu, gewaehltSet.has(id) ? (neu[neu.length - 1] ?? null) : id);
    }
    waehle(id);
  };
  const sichtbar = useMemo(() => {
    const q = suche.trim().toLowerCase();
    if (!q) return zeilen;
    // Treffer samt ihrer Abschnitte (damit der Zusammenhang sichtbar bleibt)
    const nachId = new Map(zeilen.map((z) => [z.el.id, z]));
    const zeigen = new Set<string>();
    for (const z of zeilen) {
      if (!`${z.oz} ${z.el.kurztext}`.toLowerCase().includes(q)) continue;
      zeigen.add(z.el.id);
      for (let e = z.eltern; e && !zeigen.has(e); e = nachId.get(e)?.eltern ?? null) zeigen.add(e);
    }
    return zeilen.filter((z) => zeigen.has(z.el.id));
  }, [zeilen, suche]);
  /** Element aus einem Dialog (Treffer, Befund) in der Tabelle zeigen: Suche leeren, wählen */
  const zeigen = (id: string) => {
    setSuche('');
    waehle(id);
  };
  const sucheLeeren = () => {
    setSuche('');
    tabelle.current?.focus();
  };

  useEffect(() => {
    if (!bearbeitet) return;
    const feld = tabelle.current?.querySelector<HTMLInputElement>(`[data-id="${bearbeitet}"] input.ava-titel-feld`);
    feld?.focus();
    feld?.select();
  }, [bearbeitet]);

  useEffect(() => {
    if (!auswahl) return;
    tabelle.current?.querySelector(`[data-id="${auswahl}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [auswahl]);

  /** Ort für ein neues Element in `elemente`: im Abschnitt `basis` am Ende, sonst hinter dem Element `basis` */
  const ortFuer = (elemente: LvElement[], gewaehlt: ReturnType<typeof finde>, art: LvElement['art']): { in: string | null; index?: number; geschwister: LvElement[]; tiefe: number } => {
    let o: { in: string | null; index?: number; geschwister: LvElement[]; tiefe: number };
    if (!gewaehlt) o = { in: null, geschwister: elemente, tiefe: 0 };
    else if (gewaehlt.el.art === 'abschnitt' && art !== 'abschnitt') o = { in: gewaehlt.el.id, geschwister: gewaehlt.el.kinder, tiefe: gewaehlt.pfad.length + 1 };
    else if (art === 'abschnitt' && gewaehlt.el.art !== 'abschnitt' && gewaehlt.pfad.length) {
      // Abschnitt bei gewählter Position bzw. gewähltem Hinweis: hinter den umgebenden Abschnitt (nicht neben die Positionen)
      const umgebend = gewaehlt.pfad[gewaehlt.pfad.length - 1];
      const ueber = gewaehlt.pfad[gewaehlt.pfad.length - 2];
      const geschwister = ueber ? ueber.kinder : elemente;
      o = { in: ueber?.id ?? null, index: geschwister.findIndex((e) => e.id === umgebend.id) + 1, geschwister, tiefe: gewaehlt.pfad.length - 1 };
    } else o = { in: gewaehlt.pfad[gewaehlt.pfad.length - 1]?.id ?? null, index: gewaehlt.index + 1, geschwister: gewaehlt.eltern, tiefe: gewaehlt.pfad.length };
    // eine Position nie neben Abschnitte derselben Ebene, sondern in den Abschnitt davor
    return art === 'position' ? positionsOrt(elemente, o.in, o.index) : o;
  };
  /** Ort für ein neues Element: im gewählten Abschnitt am Ende, sonst hinter dem gewählten Element */
  const ort = (art: LvElement['art']) => ortFuer(lv.elemente, gewaehlt, art);
  const aktiveEbenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  /** Unterabschnitt: nur unter einem gewählten Abschnitt und nur, wenn die OZ-Maske eine weitere Ebene hat */
  const kannUnter = gewaehlt?.el.art === 'abschnitt' && !!aktiveEbenen[gewaehlt.pfad.length + 1];

  /** nach der Vergabe: Nachtrag der gewählten Position bzw. des gewählten Abschnitts – eine neue Position dort gehört dazu */
  const nachtragAmOrt = () => {
    if (!lv.auftrag || !gewaehlt) return undefined;
    const el = gewaehlt.el;
    if (el.art === 'position') return el.nachtrag;
    const liste = el.art === 'abschnitt' ? el.kinder : gewaehlt.pfad.length ? gewaehlt.pfad[gewaehlt.pfad.length - 1].kinder : [];
    const nr = new Set(liste.filter((e): e is Position => e.art === 'position').map((p) => p.nachtrag));
    return nr.size === 1 ? [...nr][0] : undefined;
  };

  const neu = (art: 'abschnitt' | 'unterabschnitt' | 'position' | 'hinweis' | 'vorbemerkung', vorlage?: Partial<Position>) => {
    // Vorbemerkung und Hinweis aus einer Vorlage übernehmen nur Überschrift und Text
    const o =
      art === 'vorbemerkung'
        ? { in: null, index: lv.elemente.filter((e) => e.art === 'hinweis' && e.vorbemerkung).length, geschwister: lv.elemente, tiefe: 0 }
        : art === 'unterabschnitt'
          ? gewaehlt?.el.art === 'abschnitt'
            ? { in: gewaehlt.el.id, geschwister: gewaehlt.el.kinder, tiefe: gewaehlt.pfad.length + 1 }
            : ort('abschnitt')
          : ort(art);
    const ebene = aktiveEbenen[o.tiefe];
    let el: LvElement;
    if (art === 'abschnitt' || art === 'unterabschnitt') el = { id: neueId(), art: 'abschnitt', oz: zwischenOz(o.geschwister, o.index, 'abschnitt', ebene?.stellen ?? 2, ebene?.schritt ?? 1), kurztext: 'Neuer Abschnitt', langtext: [], kinder: [] } satisfies Abschnitt;
    else if (art === 'position')
      el = {
        id: neueId(),
        art: 'position',
        oz: zwischenOz(o.geschwister, o.index, 'position', lv.ozMaske.position.stellen, lv.ozMaske.position.schritt),
        kurztext: vorlage?.kurztext ?? 'Neue Position',
        langtext: vorlage?.langtext ?? [],
        einheit: vorlage?.einheit ?? 'm²',
        menge: vorlage?.menge ?? null,
        positionsart: 'normal',
        ...(vorlage?.kostengruppe ? { kostengruppe: vorlage.kostengruppe } : {}),
        ...(nachtragAmOrt() ? { nachtrag: nachtragAmOrt() } : {}),
        preise: vorlage?.preise ?? {},
      } satisfies Position;
    else
      el = {
        id: neueId(),
        art: 'hinweis',
        kurztext: vorlage?.kurztext ?? (art === 'vorbemerkung' ? 'Vorbemerkung' : 'Hinweis'),
        langtext: vorlage?.langtext ?? [],
        ...(art === 'vorbemerkung' ? { vorbemerkung: true } : {}),
      } satisfies Hinweis;
    gliederung(`${ART_NAME[art]} hinzugefügt`, (l) => ({ ...l, elemente: fuegeEin(l.elemente, el, o.in, o.index) }));
    useAva.getState().setAuswahl(el.id);
  };

  /** `fragen`: ein Abschnitt mit Inhalt erst nach Rückfrage (Ausschneiden fragt nicht – der Inhalt liegt in der Ablage) */
  const loeschen = async (fragen = true) => {
    if (mehrere) return mehrereLoeschen(fragen);
    if (!gewaehlt) return;
    const el = gewaehlt.el;
    const enthalten = el.art === 'abschnitt' ? zeilen.filter((z) => z.oz.startsWith(`${zeilen.find((x) => x.el.id === el.id)!.oz}.`)).length : 0;
    if (fragen && el.art === 'abschnitt' && enthalten && !(await bestaetigen('Abschnitt entfernen?', `„${el.kurztext}“ mit ${anzahl(enthalten, 'Element', 'Elementen')} darin entfernen? (Rückgängig mit Strg+Z)`, 'Entfernen', true))) return;
    const i = zeilen.findIndex((z) => z.el.id === el.id);
    gliederung(`${gegenstand} entfernt`, (l) => ({ ...l, elemente: entferneElement(l.elemente, el.id) }));
    const naechste = zeilen.slice(i + 1).find((z) => !z.oz.startsWith(`${zeilen[i].oz}.`) || !zeilen[i].oz) ?? zeilen[i - 1];
    useAva.getState().setAuswahl(naechste?.el.id ?? null);
  };

  /** alle gewählten Elemente entfernen (Abschnitte samt Inhalt); `fragen` wie bei `loeschen` */
  const mehrereLoeschen = async (fragen: boolean) => {
    const w = auswahlWurzeln;
    if (!w.length) return;
    const mitInhalt = w.some((e) => e.art === 'abschnitt' && e.kinder.length);
    if (fragen && !(await bestaetigen(`${w.length} Elemente entfernen?`, `Die ${w.length} gewählten Elemente${mitInhalt ? ' (Abschnitte samt Inhalt)' : ''} entfernen? (Rückgängig mit Strg+Z)`, 'Entfernen', true))) return;
    const weg = new Set([...durchlaufen(w)].map((x) => x.el.id));
    const erste = zeilen.findIndex((z) => weg.has(z.el.id));
    gliederung(`${w.length} Elemente entfernt`, (l) => ({ ...l, elemente: w.reduce((liste, e) => entferneElement(liste, e.id), l.elemente) }));
    const naechste = zeilen.slice(erste + 1).find((z) => !weg.has(z.el.id)) ?? [...zeilen.slice(0, erste)].reverse().find((z) => !weg.has(z.el.id));
    waehle(naechste?.el.id ?? null);
  };

  const verschieben = (richtung: -1 | 1) => {
    if (!gewaehlt || mehrere) return;
    const { index, eltern, pfad } = gewaehlt;
    const ziel = index + richtung;
    if (ziel < 0 || ziel >= eltern.length) return;
    const liste = [...eltern];
    [liste[index], liste[ziel]] = [liste[ziel], liste[index]];
    const elternAbschnitt = pfad[pfad.length - 1];
    gliederung(`${gegenstand} verschoben`, (l) => ({ ...l, elemente: elternAbschnitt ? aendereElement(l.elemente, elternAbschnitt.id, (a) => ({ ...(a as Abschnitt), kinder: liste })) : liste }));
  };

  /** in den Abschnitt davor (eine Ebene tiefer) bzw. aus dem Abschnitt heraus */
  const einruecken = (rein: boolean) => {
    if (!gewaehlt || mehrere) return;
    const el = gewaehlt.el;
    if (rein) {
      const vorher = [...gewaehlt.eltern.slice(0, gewaehlt.index)].reverse().find((e) => e.art === 'abschnitt') as Abschnitt | undefined;
      if (!vorher) return;
      gliederung(`${gegenstand} eingerückt`, (l) => ({ ...l, elemente: fuegeEin(entferneElement(l.elemente, el.id), el, vorher.id) }));
    } else {
      const eltern = gewaehlt.pfad[gewaehlt.pfad.length - 1];
      if (!eltern) return;
      const grosseltern = gewaehlt.pfad[gewaehlt.pfad.length - 2];
      const ohne = entferneElement(lv.elemente, el.id);
      const liste = grosseltern ? (finde(ohne, grosseltern.id)!.el as Abschnitt).kinder : ohne;
      const pos = liste.findIndex((e) => e.id === eltern.id) + 1;
      gliederung(`${gegenstand} ausgerückt`, (l) => ({ ...l, elemente: fuegeEin(entferneElement(l.elemente, el.id), el, grosseltern?.id ?? null, pos) }));
    }
  };

  /** gewählte Elemente duplizieren – jede Kopie direkt hinter ihr Original; die Kopien sind danach gewählt */
  const duplizieren = () => {
    const originale = auswahlWurzeln;
    if (!originale.length) return;
    const kopien: string[] = [];
    gliederung(`${gegenstand} dupliziert`, (l) => {
      let elemente = l.elemente;
      for (const original of originale) {
        const f = finde(elemente, original.id);
        if (!f) continue;
        const kopie = elementKopie(f.el);
        // die Kopie bekommt eine freie OZ direkt dahinter (0010 → 0015), sonst hinter der höchsten – keine doppelte Ordnungszahl
        if (kopie.art === 'position') kopie.oz = zwischenOz(f.eltern, f.index + 1, 'position', l.ozMaske.position.stellen, l.ozMaske.position.schritt);
        else if (kopie.art === 'abschnitt') {
          const ebene = l.ozMaske.ebenen.filter((e) => e.aktiv)[f.pfad.length];
          kopie.oz = zwischenOz(f.eltern, f.index + 1, 'abschnitt', ebene?.stellen ?? 2, ebene?.schritt ?? 1);
        }
        elemente = fuegeEin(elemente, kopie, f.pfad[f.pfad.length - 1]?.id ?? null, f.index + 1);
        kopien.push(kopie.id);
      }
      return { ...l, elemente };
    });
    if (kopien.length > 1) useAva.getState().setMarkierung(kopien, kopien[kopien.length - 1]);
    else waehle(kopien[0] ?? null);
  };

  const kopieren = () => {
    if (auswahlWurzeln.length) useLvAblage.getState().setzen(auswahlWurzeln);
  };
  const ausschneiden = () => {
    if (!auswahlWurzeln.length) return;
    kopieren();
    void loeschen(false);
  };
  /**
   * Elemente aus der Ablage einfügen – das erste an derselben Stelle wie ein neues Element dieser Art, jedes weitere
   * hinter dem vorigen; mit der nächsten freien OZ. Mehrere eingefügte Elemente sind danach gewählt.
   */
  const einfuegen = () => {
    const quellen = useLvAblage.getState().elemente;
    if (!quellen.length) return;
    const kopien = quellen.map(fuerEinfuegen);
    let zuTief = false;
    gliederung(kopien.length > 1 ? `${kopien.length} Elemente eingefügt` : 'Element eingefügt', (l) => {
      let elemente = l.elemente;
      let vorige: string | null = null;
      for (const kopie of kopien) {
        // das erste an die Stelle eines neuen Elements; jedes weitere hinter das vorige, auf dessen Ebene (nicht hinein) –
        // eine Position hinter einem Abschnitt kommt nach der Gliederungsregel in diesen
        let o: ReturnType<typeof ortFuer>;
        const v = vorige ? finde(elemente, vorige) : null;
        if (!v) o = ortFuer(elemente, auswahl ? finde(elemente, auswahl) : null, kopie.art);
        else {
          const inId = v.pfad[v.pfad.length - 1]?.id ?? null;
          o = kopie.art === 'position' ? positionsOrt(elemente, inId, v.index + 1) : { in: inId, index: v.index + 1, geschwister: v.eltern, tiefe: v.pfad.length };
        }
        // nicht tiefer als die OZ-Maske (Abschnitte aus einem anderen LV können mehr Ebenen haben)
        if (o.tiefe + ebenen(kopie) > aktiveEbenen.length) {
          zuTief = true;
          return l;
        }
        if (kopie.art === 'position') kopie.oz = zwischenOz(o.geschwister, o.index, 'position', l.ozMaske.position.stellen, l.ozMaske.position.schritt);
        else if (kopie.art === 'abschnitt') {
          kopie.oz = zwischenOz(o.geschwister, o.index, 'abschnitt', aktiveEbenen[o.tiefe]?.stellen ?? 2, aktiveEbenen[o.tiefe]?.schritt ?? 1);
          // der Inhalt nach der OZ-Maske dieses LV (die Ablage kann aus einem anderen LV stammen)
          kopie.kinder = neuNummerieren(kopie.kinder, l.ozMaske, o.tiefe + 1);
        }
        elemente = fuegeEin(elemente, kopie, o.in, o.index);
        vorige = kopie.id;
      }
      return { ...l, elemente };
    });
    if (zuTief) {
      void meldung('Nicht eingefügt', `An dieser Stelle hätte die Gliederung mehr Abschnittsebenen, als die OZ-Maske dieses LV hat (${aktiveEbenen.length}). Eine Zeile höher in der Gliederung wählen oder die OZ-Maske in den LV-Eigenschaften erweitern.`);
      return;
    }
    if (kopien.length > 1) useAva.getState().setMarkierung(kopien.map((k) => k.id), kopien[kopien.length - 1].id);
    else waehle(kopien[0].id);
  };

  /** Kurztext bzw. Bezeichnung der gewählten Zeile direkt in der Liste bearbeiten (F2); Hinweise im Seitenpanel */
  const titelBearbeiten = () => {
    if (gewaehlt && gewaehlt.el.art !== 'hinweis') setBearbeitet(gewaehlt.el.id);
    else document.querySelector<HTMLElement>('.ava-panel [data-feld="kurztext"]')?.focus();
  };

  /** Enter bzw. Esc in einem Feld der Liste übernimmt bzw. verwirft (das Feld selbst) und führt zurück in die Tabelle –
   *  auf dem Weg nach innen, denn Esc mit geändertem Text behält das Feld für sich */
  const feldEnde = (e: React.KeyboardEvent) => {
    const feld = e.target as HTMLElement;
    const t = tabelle.current;
    if ((e.key !== 'Enter' && e.key !== 'Escape') || !feld.matches('input.zelle') || !t) return;
    requestAnimationFrame(() => {
      // eine ungültige Eingabe bleibt im Feld stehen (rot, Meldung darunter)
      if (document.activeElement === feld || !t.contains(document.activeElement)) t.focus();
    });
  };

  const tasten = (e: React.KeyboardEvent) => {
    const ziel = e.target as HTMLElement;
    if (ziel.closest('input, textarea, [contenteditable="true"], select')) return;
    const strg = e.ctrlKey || e.metaKey;
    if (strg && !e.shiftKey && !e.altKey && ['c', 'x', 'v'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      ({ c: kopieren, x: ausschneiden, v: einfuegen })[e.key.toLowerCase() as 'c' | 'x' | 'v']();
      return;
    }
    if (strg && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      // alle sichtbaren Zeilen (bei aktiver Suche: die Treffer samt Abschnitten)
      e.preventDefault();
      if (sichtbar.length) useAva.getState().setMarkierung(sichtbar.map((z) => z.el.id), auswahl ?? sichtbar[0].el.id);
      return;
    }
    if (strg && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      setDialog('suchen');
      return;
    }
    if (strg && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      document.querySelector<HTMLInputElement>('.ava-lv-leiste .ava-suche')?.focus();
      return;
    }
    if (e.key === 'Escape' && mehrere) {
      // Mehrfachauswahl auf die zuletzt gewählte Zeile zurücknehmen
      e.preventDefault();
      e.stopPropagation();
      waehle(auswahl);
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      titelBearbeiten();
      return;
    }
    const i = sichtbar.findIndex((z) => z.el.id === auswahl);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = sichtbar[Math.max(0, Math.min(sichtbar.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (n) {
        if (e.shiftKey) bereich(n.el.id);
        else waehle(n.el.id);
      }
    } else if (e.key === 'Delete') {
      e.preventDefault();
      void loeschen();
    } else if (e.key.toLowerCase() === 'd' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      duplizieren();
    } else if (e.key === 'Insert') {
      e.preventDefault();
      neu('position');
    } else if (e.key === 'Enter' && auswahl && !mehrere) {
      // zum Bearbeiten ins Seitenpanel (Esc dort führt zurück)
      e.preventDefault();
      document.querySelector<HTMLElement>('.ava-panel [data-feld="kurztext"]')?.focus();
    }
  };

  const ozKlasse = (id: string) => `ava-oz${problemIds.has(id) ? ' ava-oz-problem' : ''}`;
  /** Grund einer auffälligen OZ: als Tooltip und – für Screenreader – als Text in der Zelle (die Farbe allein reicht nicht) */
  const ozGrund = (id: string) => (dublettenIds.has(id) ? 'OZ doppelt' : problemIds.has(id) ? 'OZ nicht aufsteigend' : undefined);
  const ozZelle = (id: string, oz: string) => {
    const grund = ozGrund(id);
    return (
      <td className={ozKlasse(id)} title={grund}>
        {oz}
        {grund && <span className="unsichtbar">, {grund}</span>}
      </td>
    );
  };

  const ka = s.bieter.get(0);
  const positionsZahl = zeilen.filter((z) => z.el.art === 'position').length;

  const kannHoch = !mehrere && !!gewaehlt && gewaehlt.index > 0;
  const kannRunter = !mehrere && !!gewaehlt && gewaehlt.index < gewaehlt.eltern.length - 1;
  const kannAus = !mehrere && !!gewaehlt?.pfad.length;
  const kannEin = !mehrere && !!gewaehlt && gewaehlt.eltern.slice(0, gewaehlt.index).some((e) => e.art === 'abschnitt');
  /** Grund für gesperrte Gliederungsknöpfe bei Mehrfachauswahl */
  const mehrfachHinweis = mehrere ? 'Mehrere gewählt – ziehen oder Strg+X, Ziel wählen, Strg+V' : undefined;
  const hinzufuegenPunkte = (): MenuePunkt[] => [
    { text: 'Abschnitt', titel: 'Abschnitt (Los, Titel) hinter dem gewählten bzw. am Ende', aktion: () => neu('abschnitt') },
    {
      text: 'Unterabschnitt',
      titel: 'Abschnitt eine Ebene tiefer im gewählten Abschnitt',
      deaktiviert: !kannUnter,
      hinweis: kannUnter ? undefined : gewaehlt?.el.art === 'abschnitt' ? 'Erst Ebene in den LV-Eigenschaften einschalten' : 'Erst Abschnitt wählen',
      aktion: () => neu('unterabschnitt'),
    },
    { text: 'Hinweis', titel: 'Hinweistext im Abschnitt', aktion: () => neu('hinweis') },
    { text: 'Vorbemerkung', titel: 'Vorbemerkung vor der Gliederung', aktion: () => neu('vorbemerkung') },
    { text: 'Aus Vorlage …', titel: 'Position, Vorbemerkung oder Hinweis aus den Vorlagetexten des Büros hinzufügen', aktion: () => setBibliothek('einfuegen') },
  ];

  const fortlaufend = useMemo(() => istFortlaufend(lv.elemente, lv.ozMaske), [lv]);
  const fest = useMemo(() => ozFestGrund(lv), [lv]);
  /** Abschnitt für „Abschnitt neu nummerieren“: der gewählte bzw. der um das gewählte Element */
  const ozAbschnitt = gewaehlt ? (gewaehlt.el.art === 'abschnitt' ? gewaehlt.el : gewaehlt.pfad[gewaehlt.pfad.length - 1]) : undefined;
  const ozAbschnittZeile = ozAbschnitt ? zeilen.find((z) => z.el.id === ozAbschnitt.id) : undefined;
  /** zur nächsten doppelten bzw. nicht aufsteigenden OZ (hinter der Wahl, dann wieder von vorn) */
  const naechstesProblem = () => {
    const reihe = zeilen.filter((z) => problemIds.has(z.el.id));
    if (!reihe.length) return;
    const i = zeilen.findIndex((z) => z.el.id === auswahl);
    const ziel = reihe.find((z) => zeilen.indexOf(z) > i) ?? reihe[0];
    if (!sichtbar.includes(ziel)) setSuche('');
    useAva.getState().setAuswahl(ziel.el.id);
    tabelle.current?.focus();
  };
  const problemText = [
    probleme.dubletten.length ? `${probleme.dubletten.length} OZ doppelt` : '',
    probleme.ungeordnet.length ? `${probleme.ungeordnet.length} OZ nicht aufsteigend` : '',
  ]
    .filter(Boolean)
    .join(', ');
  /** Menü „OZ“: automatisch nachführen, neu nummerieren (LV bzw. Abschnitt), auffällige OZ zeigen */
  const ozPunkte = (): MenuePunkt[] => [
    {
      text: 'OZ automatisch nachführen',
      haken: ozAutomatisch,
      titel: fest
        ? fest
        : !fortlaufend
          ? 'Das LV ist nicht fortlaufend nach der OZ-Maske nummeriert – seine OZ bleiben, wie sie sind. Erst „Neu nummerieren“, dann wird nachgeführt.'
          : 'Nach Hinzufügen, Einfügen, Duplizieren, Verschieben, Ein-/Ausrücken und Entfernen fortlaufend nach der OZ-Maske nummerieren (persönliche Einstellung)',
      hinweis: !ozAutomatisch ? undefined : fest ? fest.split(' – ')[0] : !fortlaufend ? 'Erst neu nummerieren' : undefined,
      aktion: () => useOzAutomatik.getState().setzen(!ozAutomatisch),
    },
    { trenner: true },
    { text: 'Neu nummerieren …', titel: 'Alle Ordnungszahlen nach der OZ-Maske neu vergeben', aktion: () => void lvNeuNummerieren() },
    {
      text: ozAbschnittZeile ? `Abschnitt ${ozAbschnittZeile.oz} neu nummerieren` : 'Abschnitt neu nummerieren',
      titel: 'Nur den Inhalt des Abschnitts neu nummerieren – der Abschnitt behält seine OZ',
      deaktiviert: !ozAbschnitt,
      hinweis: ozAbschnitt ? undefined : 'Erst Abschnitt wählen',
      aktion: () => ozAbschnitt && ozAbschnittZeile && void lvNeuNummerieren({ id: ozAbschnitt.id, oz: ozAbschnittZeile.oz }),
    },
    ...(problemIds.size ? ([{ trenner: true }, { text: 'Nächste auffällige OZ zeigen', symbol: 'ziel', titel: problemText, aktion: naechstesProblem }] satisfies MenuePunkt[]) : []),
  ];

  const ablageHinweis = ablage ? undefined : 'Erst etwas kopieren';
  const erstWaehlen = gewaehlt ? undefined : 'Erst wählen';
  /** gewählte Positionen (für „Art der Position“ bei Mehrfachauswahl) */
  const gewaehltePositionen = useMemo(() => gewaehlteIds.map((id) => finde(lv.elemente, id)?.el).filter((e): e is Position => e?.art === 'position'), [gewaehlteIds, lv]);
  /** Art für alle gewählten Positionen setzen (ein Schritt im Verlauf) */
  const artSetzen = (art: Position['positionsart']) =>
    aendern((l) => ({ ...l, elemente: gewaehltePositionen.reduce((liste, p) => aendereElement(liste, p.id, (x) => ({ ...(x as Position), positionsart: art })), l.elemente) }), 'Art der Position geändert');
  const artMenue = (): MenuePunkt => {
    const nurAslv = offen.format === 'aslv';
    const arten = new Set(gewaehltePositionen.map((p) => p.positionsart));
    return {
      text: mehrere ? `Art der Position (${gewaehltePositionen.length})` : 'Art der Position',
      unter: POSITIONSARTEN.map((a) => {
        const gesperrt = nurAslv && !!a.nurEigen && !(arten.size === 1 && arten.has(a.id));
        return { text: a.name, titel: a.text, gewaehlt: arten.size === 1 && arten.has(a.id), deaktiviert: gesperrt, hinweis: gesperrt ? 'Nur im eigenen Format (.oalv)' : undefined, aktion: () => artSetzen(a.id) };
      }),
    };
  };
  /** Kontextmenü der Liste: für die gewählte Zeile bzw. (ohne Wahl) Hinzufügen, Einfügen und die Befehle des LV */
  const kontextPunkte = (): MenuePunkt[] => {
    if (mehrere) return mehrfachPunkte();
    const el = gewaehlt?.el;
    const punkte: MenuePunkt[] = [
      { text: 'Position hinzufügen', symbol: 'plus', tasten: 'Einfg', titel: el?.art === 'abschnitt' ? 'Position am Ende des Abschnitts' : 'Position hinter der gewählten bzw. am Ende', aktion: () => neu('position') },
      { text: 'Hinzufügen', unter: hinzufuegenPunkte() },
    ];
    if (el) {
      punkte.push(
        { trenner: true },
        { text: el.art === 'abschnitt' ? 'Bezeichnung bearbeiten' : el.art === 'position' ? 'Kurztext bearbeiten' : 'Überschrift bearbeiten', symbol: 'stift', tasten: 'F2', aktion: titelBearbeiten },
        { text: 'Eigenschaften', titel: 'Im Seitenpanel bearbeiten (Esc zurück)', tasten: 'Enter', aktion: () => document.querySelector<HTMLElement>('.ava-panel [data-feld="kurztext"]')?.focus() },
      );
      if (el.art === 'position') punkte.push(artMenue());
    }
    punkte.push(
      { trenner: true },
      { text: 'Ausschneiden', tasten: 'Strg+X', deaktiviert: !el, hinweis: erstWaehlen, aktion: ausschneiden },
      { text: 'Kopieren', symbol: 'kopie', tasten: 'Strg+C', deaktiviert: !el, hinweis: erstWaehlen, aktion: kopieren },
      { text: 'Einfügen', symbol: 'einfuegen', tasten: 'Strg+V', titel: ablage ? `${ablageText} einfügen` : undefined, deaktiviert: !ablage, hinweis: ablageHinweis, aktion: einfuegen },
    );
    if (el) {
      punkte.push(
        { text: 'Duplizieren', symbol: 'stapel', tasten: 'Strg+D', aktion: duplizieren },
        { trenner: true },
        { text: 'Nach oben', symbol: 'nachOben', deaktiviert: !kannHoch, hinweis: kannHoch ? undefined : (mehrfachHinweis ?? 'Schon oben'), aktion: () => verschieben(-1) },
        { text: 'Nach unten', symbol: 'nachUnten', deaktiviert: !kannRunter, hinweis: kannRunter ? undefined : (mehrfachHinweis ?? 'Schon unten'), aktion: () => verschieben(1) },
        { text: 'Ausrücken', titel: 'Aus dem Abschnitt heraus (eine Ebene höher)', symbol: 'ausruecken', deaktiviert: !kannAus, hinweis: kannAus ? undefined : (mehrfachHinweis ?? 'Oberste Ebene'), aktion: () => einruecken(false) },
        { text: 'Einrücken', titel: 'In den Abschnitt davor (eine Ebene tiefer)', symbol: 'einruecken', deaktiviert: !kannEin, hinweis: kannEin ? undefined : (mehrfachHinweis ?? 'Erst einen Abschnitt davor anlegen'), aktion: () => einruecken(true) },
      );
    }
    punkte.push({ trenner: true }, { text: 'OZ', unter: ozPunkte() });
    const lvPunkte = lvBefehle?.() ?? [];
    if (lvPunkte.length) punkte.push({ text: 'LV', unter: lvPunkte });
    if (el) punkte.push({ trenner: true }, { text: 'Entfernen', symbol: 'muell', tasten: 'Entf', gefahr: true, aktion: () => void loeschen() });
    return punkte;
  };
  /** Kontextmenü bei Mehrfachauswahl: was für alle gewählten Elemente gilt */
  const mehrfachPunkte = (): MenuePunkt[] => [
    ...(gewaehltePositionen.length ? [artMenue(), { trenner: true } as MenuePunkt] : []),
    { text: 'Ausschneiden', tasten: 'Strg+X', aktion: ausschneiden },
    { text: 'Kopieren', symbol: 'kopie', tasten: 'Strg+C', aktion: kopieren },
    { text: 'Einfügen', symbol: 'einfuegen', tasten: 'Strg+V', titel: ablage ? `${ablageText} hinter der zuletzt gewählten Zeile einfügen` : undefined, deaktiviert: !ablage, hinweis: ablageHinweis, aktion: einfuegen },
    { text: 'Duplizieren', symbol: 'stapel', tasten: 'Strg+D', aktion: duplizieren },
    { trenner: true },
    { text: 'Nur diese Zeile wählen', tasten: 'Esc', aktion: () => waehle(auswahl) },
    { trenner: true },
    { text: `${auswahlWurzeln.length} Elemente entfernen`, symbol: 'muell', tasten: 'Entf', gefahr: true, aktion: () => void loeschen() },
  ];
  const kontext = useRef(kontextPunkte);
  kontext.current = kontextPunkte;
  /** Rechtsklick auf eine Zeile: erst wählen (synchron, damit das Menü schon für die neue Wahl gilt), dann das Menü. In
   *  einem Feld bleibt das Kontextmenü des Systems (Ausschneiden, Kopieren, Einfügen von Text) */
  const zeilenMenue = (e: React.MouseEvent, z: Zeile) => {
    if ((e.target as HTMLElement).closest('input, textarea')) {
      e.stopPropagation();
      return;
    }
    // Fokus in die Tabelle (auch aus einem Feld): dorthin kehrt er nach dem Menü zurück
    if (document.activeElement !== tabelle.current) tabelle.current?.focus();
    // in einer Mehrfachauswahl bleibt sie bestehen (das Menü gilt für alle gewählten), sonst gilt es für diese Zeile
    const inAuswahl = mehrere && gewaehltSet.has(z.el.id);
    if (!inAuswahl) flushSync(() => waehle(z.el.id));
    zeigeMenue(e, kontext.current(), inAuswahl ? `${auswahlWurzeln.length} Elemente` : z.oz ? `${z.oz} ${z.el.kurztext}` : z.el.kurztext);
  };
  /** Ziehen und Ablegen: Ziel unter dem Mauszeiger (vor bzw. hinter einer Zeile, in einen Abschnitt) */
  const [ziel, setZiel] = useState<{ id: string; wo: Ablage } | null>(null);
  const gezogen = useRef<string[] | null>(null);
  /** gezogene Zeilen (zum Kennzeichnen, solange gezogen wird) */
  const [gezogeneIds, setGezogeneIds] = useState<Set<string>>(new Set());
  /** geprüfte Ziele während eines Ziehens (dragover feuert ständig) */
  const zielCache = useRef(new Map<string, boolean>());
  const ziehenEnde = () => {
    gezogen.current = null;
    zielCache.current.clear();
    setZiel(null);
    setGezogeneIds(new Set());
  };
  /**
   * Zeile ziehbar machen: gezogen wird die Mehrfachauswahl (wenn die Zeile darin liegt) bzw. die Zeile. Auf eine Position
   * obere Hälfte = davor, untere = dahinter; auf einen Abschnitt oberes Drittel = davor, sonst ans Ende hinein. Ziele,
   * die die Gliederung verletzen (Position hinter einem Abschnitt, zu tief für die OZ-Maske), nehmen nichts an.
   */
  const ziehen = (id: string, istAbschnitt: boolean) => ({
    // Einfügestelle bzw. gezogene Zeile (Linien und Blässe aus base.css)
    'data-ziehen': ziel?.id === id ? ZIEL_ART[ziel.wo] : gezogeneIds.has(id) ? 'quelle' : undefined,
    draggable: bearbeitet !== id,
    // aus einem Feld heraus wird Text markiert, nicht die Zeile gezogen
    // (bewusst am DOM-Knoten: draggable muss schon beim folgenden dragstart stimmen, ein Neuzeichnen käme zu spät)
    onPointerDown: (e: React.PointerEvent<HTMLTableRowElement>) => {
      e.currentTarget.draggable = bearbeitet !== id && !(e.target as HTMLElement).closest('input, textarea, select, button');
    },
    onDragStart: (e: React.DragEvent<HTMLTableRowElement>) => {
      const mitAuswahl = mehrere && gewaehltSet.has(id);
      const ids = mitAuswahl ? gewaehlteIds : [id];
      if (!mitAuswahl) waehle(id);
      gezogen.current = ids;
      zielCache.current.clear();
      setGezogeneIds(new Set([...durchlaufen(wurzeln(lv.elemente, ids))].map((x) => x.el.id)));
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', mitAuswahl ? `${auswahlWurzeln.length} Elemente` : (finde(lv.elemente, id)?.el.kurztext ?? ''));
    },
    onDragOver: (e: React.DragEvent<HTMLTableRowElement>) => {
      if (!gezogen.current) return;
      const r = e.currentTarget.getBoundingClientRect();
      const y = r.height ? (e.clientY - r.top) / r.height : 0;
      const wo: Ablage = istAbschnitt ? (y < 1 / 3 ? 'vor' : 'in') : y < 0.5 ? 'vor' : 'nach';
      const schluessel = `${id}|${wo}`;
      if (!zielCache.current.has(schluessel)) zielCache.current.set(schluessel, !!verschiebe(lv.elemente, gezogen.current, id, wo, aktiveEbenen.length));
      if (!zielCache.current.get(schluessel)) {
        if (ziel) setZiel(null);
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (ziel?.id !== id || ziel.wo !== wo) setZiel({ id, wo });
    },
    onDrop: (e: React.DragEvent<HTMLTableRowElement>) => {
      e.preventDefault();
      const ids = gezogen.current;
      const z = ziel;
      ziehenEnde();
      if (!ids || !z) return;
      // ohne gültiges Ziel kein Schritt im Verlauf
      gliederung(ids.length > 1 ? `${ids.length} Elemente verschoben` : 'Element verschoben', (l) => {
        const neu = verschiebe(l.elemente, ids, z.id, z.wo, aktiveEbenen.length);
        return neu ? { ...l, elemente: neu } : l;
      });
    },
    onDragEnd: ziehenEnde,
  });

  /** Titel (Kurztext bzw. Bezeichnung) direkt in der Zeile ändern */
  const titelSetzen = (id: string, kurztext: string) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, id, (x) => ({ ...x, kurztext })) }), 'Kurztext geändert');
  /** Titelzelle: Text (Doppelklick bearbeitet) bzw. während der Bearbeitung das Feld; Verlassen übernimmt und beendet */
  const titelInhalt = (el: Position | Abschnitt, label: string, marke?: React.ReactNode) =>
    bearbeitet === el.id ? (
      <div className="ava-titel-zelle" onBlur={() => setBearbeitet(null)}>
        <TextField zelle className="ava-titel-feld" label={label} nurLesen={gesperrt.has(el.id)} value={el.kurztext} onChange={(t) => titelSetzen(el.id, t)} />
        {marke}
      </div>
    ) : (
      <div className="ava-titel-zelle" onDoubleClick={() => setBearbeitet(el.id)} title={`${el.kurztext} – Doppelklick oder F2: bearbeiten`}>
        <span className="ava-titel-text">{el.kurztext}</span>
        {marke}
      </div>
    );
  /** Kontextmenütaste in der Tabelle: Menü an der gewählten Zeile (der Fokus kehrt danach in die Tabelle zurück) */
  const tabellenMenue = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    const z = sichtbar.find((x) => x.el.id === auswahl);
    const tr = z ? e.currentTarget.querySelector(`[data-id="${z.el.id}"]`) : null;
    if (tr && e.clientX === 0 && e.clientY === 0) {
      tr.scrollIntoView({ block: 'nearest' });
      const r = tr.getBoundingClientRect();
      const tabellenRand = e.currentTarget.getBoundingClientRect();
      zeigeMenue(
        { preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation(), currentTarget: e.currentTarget, clientX: tabellenRand.left + 24, clientY: r.bottom } as unknown as MouseEvent,
        kontextPunkte(),
        z!.oz ? `${z!.oz} ${z!.el.kurztext}` : z!.el.kurztext,
      );
    } else zeigeMenue(e, kontextPunkte(), 'Leistungsverzeichnis');
  };

  const werkzeuge = (
    <Werkzeugleiste
      name="Werkzeuge Leistungsverzeichnis"
      className="ava-lv-leiste"
      teile={[
        {
          id: 'position',
          inhalt: (
            <button onClick={() => neu('position')} title="Position hinzufügen – im gewählten Abschnitt bzw. hinter der gewählten Position (Einfg)">
              <Symbol name="plus" /> Position
            </button>
          ),
        },
        {
          id: 'hinzufuegen',
          gruppe: true,
          rang: 5,
          inhalt: (
            <MenueKnopf title="Abschnitt, Hinweis, Vorbemerkung oder Position aus den Vorlagetexten hinzufügen" punkte={hinzufuegenPunkte}>
              <Symbol name="plus" /> Hinzufügen
            </MenueKnopf>
          ),
          menue: { text: 'Hinzufügen', unter: hinzufuegenPunkte() },
        },
        {
          id: 'gliederung',
          gruppe: true,
          rang: 2,
          inhalt: (
            <>
              <button className="icon" onClick={() => verschieben(-1)} disabled={!kannHoch} title={`${gegenstand} nach oben`} aria-label={`${gegenstand} nach oben`}>
                <Symbol name="nachOben" />
              </button>
              <button className="icon" onClick={() => verschieben(1)} disabled={!kannRunter} title={`${gegenstand} nach unten`} aria-label={`${gegenstand} nach unten`}>
                <Symbol name="nachUnten" />
              </button>
              <button className="icon" onClick={() => einruecken(false)} disabled={!kannAus} title={`${gegenstand} ausrücken: aus dem Abschnitt heraus (eine Ebene höher)`} aria-label={`${gegenstand} ausrücken`}>
                <Symbol name="ausruecken" />
              </button>
              <button className="icon" onClick={() => einruecken(true)} disabled={!kannEin} title={`${gegenstand} einrücken: in den Abschnitt davor (eine Ebene tiefer)`} aria-label={`${gegenstand} einrücken`}>
                <Symbol name="einruecken" />
              </button>
            </>
          ),
          menue: [
            { text: `${gegenstand} nach oben`, symbol: 'nachOben', deaktiviert: !kannHoch, aktion: () => verschieben(-1) },
            { text: `${gegenstand} nach unten`, symbol: 'nachUnten', deaktiviert: !kannRunter, aktion: () => verschieben(1) },
            { text: `${gegenstand} ausrücken`, symbol: 'ausruecken', deaktiviert: !kannAus, aktion: () => einruecken(false) },
            { text: `${gegenstand} einrücken`, symbol: 'einruecken', deaktiviert: !kannEin, aktion: () => einruecken(true) },
          ],
        },
        {
          id: 'ablage',
          gruppe: true,
          rang: 3,
          inhalt: (
            <>
              <button className="icon" onClick={kopieren} disabled={!gewaehlt} title={`${gegenstand} kopieren (Strg+C)`} aria-label={`${gegenstand} kopieren`} aria-keyshortcuts="Control+C">
                <Symbol name="kopie" />
              </button>
              <button
                className="icon"
                onClick={einfuegen}
                disabled={!ablage}
                title={ablage ? `${ablageText} einfügen (Strg+V)` : 'Einfügen (Strg+V) – erst etwas kopieren'}
                aria-label="Einfügen"
                aria-keyshortcuts="Control+V"
              >
                <Symbol name="einfuegen" />
              </button>
              <button className="icon" onClick={duplizieren} disabled={!gewaehlt} title={`${gegenstand} duplizieren (Strg+D)`} aria-label={`${gegenstand} duplizieren`} aria-keyshortcuts="Control+D">
                <Symbol name="stapel" />
              </button>
            </>
          ),
          menue: [
            { text: 'Kopieren', symbol: 'kopie', tasten: 'Strg+C', deaktiviert: !gewaehlt, hinweis: erstWaehlen, aktion: kopieren },
            { text: 'Einfügen', symbol: 'einfuegen', tasten: 'Strg+V', deaktiviert: !ablage, hinweis: ablageHinweis, aktion: einfuegen },
            { text: 'Duplizieren', symbol: 'stapel', tasten: 'Strg+D', deaktiviert: !gewaehlt, hinweis: erstWaehlen, aktion: duplizieren },
          ],
        },
        {
          id: 'oz',
          gruppe: true,
          rang: 4,
          inhalt: (
            <MenueKnopf
              title={`Ordnungszahlen: automatisch nachführen (${ozAutomatisch ? 'an' : 'aus'}), neu nummerieren${problemIds.size ? ` – ${problemText}` : ''}`}
              ariaLabel={problemIds.size ? `OZ – ${problemText}` : undefined}
              punkte={ozPunkte}
            >
              OZ{problemIds.size ? (
                <>
                  {' '}
                  <span className="ava-oz-warnsymbol">
                    <Symbol name="warnung" />
                  </span>
                </>
              ) : null}
            </MenueKnopf>
          ),
          menue: { text: 'OZ', unter: ozPunkte() },
        },
        { abstand: true },
        {
          id: 'suche',
          kuerzbar: true,
          inhalt: (
            <input
              className="ava-suche"
              type="search"
              placeholder="Suchen (OZ, Kurztext) …"
              aria-label="LV durchsuchen"
              value={suche}
              onChange={(e) => setSuche(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && suche) {
                  e.preventDefault();
                  e.stopPropagation();
                  sucheLeeren();
                }
              }}
            />
          ),
        },
      ]}
      mehr={() => [
        { text: 'Suchen und Ersetzen …', titel: 'In Kurz- und Langtexten des ganzen LV suchen und ersetzen', tasten: 'Strg+H', aktion: () => setDialog('suchen') },
        { text: 'LV prüfen …', titel: 'Positionen ohne Menge, Einheit, Langtext, Kostengruppe oder Preis und leere Abschnitte auflisten', aktion: () => setDialog('pruefen') },
        { trenner: true },
        { text: 'Ausschneiden', titel: `${gegenstand} ausschneiden`, tasten: 'Strg+X', deaktiviert: !gewaehlt, hinweis: erstWaehlen, aktion: ausschneiden },
        { trenner: true },
        { text: 'Entfernen', titel: `${gegenstand} entfernen`, tasten: 'Entf', gefahr: true, deaktiviert: !gewaehlt, hinweis: gewaehlt ? undefined : 'Erst wählen', aktion: () => void loeschen() },
      ]}
    />
  );

  return (
    <>
      <AnsichtKarte
        buendig
        className="ava-lv"
        leiste={
          <>
            {werkzeuge}
            <ZwischenstandHinweis />
            <VertragHinweis />
          </>
        }
        fuss={
          <div className="ava-lv-fuss">
            <span className="ava-fuss-neben" title={anzahl(positionsZahl, 'Position', 'Positionen')}>
              {anzahl(positionsZahl, 'Position', 'Positionen')}
            </span>
            <span title="Kostenansatz netto">netto {euro(ka?.netto ?? 0)}</span>
            <span title={`Umsatzsteuer ${lv.kopf.mwst} %`}>
              USt {lv.kopf.mwst} % {euro(ka?.mwst ?? 0)}
            </span>
            <strong title="Kostenansatz brutto">brutto {euro(ka?.brutto ?? 0)}</strong>
            {problemIds.size > 0 && (
              <button
                className="small ava-oz-warnung ava-fuss-neben"
                aria-haspopup="menu"
                title={`${problemText} – zeigen oder neu nummerieren`}
                onClick={(e) =>
                  zeigeMenueAn(
                    e.currentTarget,
                    [
                      { text: 'Nächste auffällige OZ zeigen', symbol: 'ziel', titel: problemText, aktion: naechstesProblem },
                      { text: 'Neu nummerieren …', aktion: () => void lvNeuNummerieren() },
                    ],
                    problemText,
                  )
                }
              >
                <Symbol name="warnung" /> <span className="kuerzen">{problemText}</span>
              </button>
            )}
            {(ka?.ohnePreis ?? 0) > 0 && (
              <span className="muted ava-fuss-neben" title={`${anzahl(ka!.ohnePreis, 'Position', 'Positionen')} ohne Preis im Kostenansatz`}>
                {ka!.ohnePreis} ohne Preis
              </span>
            )}
          </div>
        }
      >
        <div
          className="ava-lv-tabelle"
          ref={tabelle}
          tabIndex={0}
          onKeyDownCapture={feldEnde}
          onKeyDown={tasten}
          onContextMenu={tabellenMenue}
          aria-label="Leistungsverzeichnis – ↑/↓ wählen, Umschalt+↑/↓ oder Strg+Klick mehrere, Strg+A alle, F2 Kurztext ändern, Enter bearbeiten, Einfg neue Position, Entf entfernen, Strg+H suchen und ersetzen, Kontextmenütaste für weitere Befehle"
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setZiel(null);
          }}
        >
          <datalist id="ava-lv-einheiten">
            {EINHEITEN.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <table className="summary-table text felder fest waehlbar ava-lv-zeilen" style={{ '--ava-oz-breite': `${ozBreite(lv)}ch` } as React.CSSProperties}>
            <thead>
              <tr>
                <th className="ava-oz" title="Ordnungszahl">
                  OZ
                </th>
                <th>Kurztext</th>
                <th className="num">Menge</th>
                <th>Einheit</th>
                <th className="num" title="Einheitspreis des Kostenansatzes">EP Kostenansatz</th>
                <th className="num" title="Gesamtbetrag">GB</th>
                <th title="Art der Position">Art</th>
                <th title="Kostengruppe nach DIN 276">KG</th>
              </tr>
            </thead>
            <tbody>
              {sichtbar.map((z) => {
                const el = z.el;
                const aktiv = gewaehltSet.has(el.id);
                const kl = `${aktiv ? 'selected ' : ''}${el.art === 'abschnitt' ? 'gruppe ' : ''}ava-z-${el.art}${el.art === 'hinweis' && el.vorbemerkung ? ' ava-z-vorbemerkung' : ''}`;
                const einzug = { paddingLeft: 4 + z.tiefe * 16 };
                // Zellen mit Feld: das Feld bringt die 4px Abstand selbst mit (Rand und Innenabstand)
                const einzugFeld = { paddingLeft: z.tiefe * 16 };
                if (el.art === 'position') {
                  const gb = s.positionen.get(el.id)?.get(0);
                  return (
                    <tr
                      key={el.id}
                      data-id={el.id}
                      className={`${kl}${zaehltInSumme(el.positionsart) ? '' : ' ava-z-ohne-summe'}`}
                      aria-selected={aktiv}
                      onClick={(e) => zeilenKlick(e, el.id)}
                      onContextMenu={(e) => zeilenMenue(e, z)}
                      {...ziehen(el.id, false)}
                    >
                      {ozZelle(el.id, z.oz)}
                      <td style={bearbeitet === el.id ? einzugFeld : einzug} className="ava-kurztext" title={el.kurztext}>
                        {titelInhalt(el, `Kurztext ${z.oz}`, el.nachtrag ? <span className="marke">NT {el.nachtrag}</span> : null)}
                      </td>
                      <td className="num">
                        <NumberField
                          allowEmpty
                          digits="frei"
                          zelle
                          label={`Menge ${z.oz}`}
                          nurLesen={gesperrt.has(el.id)}
                          value={el.menge ?? undefined}
                          onChange={(n) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (p) => ({ ...(p as Position), menge: n ?? null })) }), 'Menge geändert')}
                        />
                      </td>
                      <td>
                        <TextField
                          zelle
                          className="ava-einheit-feld"
                          label={`Einheit ${z.oz}`}
                          nurLesen={gesperrt.has(el.id)}
                          value={el.einheit}
                          list="ava-lv-einheiten"
                          onChange={(t) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (p) => ({ ...(p as Position), ...einheitPatch(t) })) }), 'Einheit geändert')}
                        />
                      </td>
                      <td className="num">
                        <NumberField
                          allowEmpty
                          zelle
                          label={`EP Kostenansatz ${z.oz}`}
                          value={el.preise['0']?.ep ?? undefined}
                          digits={2}
                          onChange={(n) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (p) => ({ ...(p as Position), preise: { ...(p as Position).preise, '0': { ...(p as Position).preise['0'], ep: n ?? null } } })) }), 'Einheitspreis geändert')}
                        />
                      </td>
                      <td className="num">{gb !== undefined ? zahlDE(gb, 2) : ''}</td>
                      <td>{ART_KURZ[el.positionsart] ? <span className="marke">{ART_KURZ[el.positionsart]}</span> : null}</td>
                      <td>{el.kostengruppe}</td>
                    </tr>
                  );
                }
                if (el.art === 'abschnitt') {
                  const summe = s.abschnitte.get(el.id)?.get(0);
                  return (
                    <tr key={el.id} data-id={el.id} className={kl} aria-selected={aktiv} onClick={(e) => zeilenKlick(e, el.id)} onContextMenu={(e) => zeilenMenue(e, z)} {...ziehen(el.id, true)}>
                      {ozZelle(el.id, z.oz)}
                      <td style={bearbeitet === el.id ? einzugFeld : einzug} colSpan={4} title={el.kurztext}>
                        {titelInhalt(el, `Bezeichnung ${z.oz}`)}
                      </td>
                      <td className="num">{summe ? zahlDE(summe, 2) : ''}</td>
                      <td colSpan={2} />
                    </tr>
                  );
                }
                return (
                  <tr key={el.id} data-id={el.id} className={kl} aria-selected={aktiv} onClick={(e) => zeilenKlick(e, el.id)} onContextMenu={(e) => zeilenMenue(e, z)} {...ziehen(el.id, false)}>
                    <td className="ava-oz">{el.vorbemerkung ? 'VB' : 'H'}</td>
                    <td style={einzug} colSpan={7} className="ava-hinweis-text">
                      {el.kurztext}
                    </td>
                  </tr>
                );
              })}
              {zeilen.length > 0 && !sichtbar.length && (
                <tr className="leer">
                  <td colSpan={8} className="muted">
                    Keine Treffer für „{suche.trim()}“.{' '}
                    <button className="small" onClick={sucheLeeren}>
                      Suche leeren
                    </button>
                  </td>
                </tr>
              )}
              {!zeilen.length && (
                <tr className="leer">
                  <td colSpan={8} className="muted">
                    Das LV ist leer – mit „Abschnitt“ und „Position“ beginnen oder über „Hinzufügen“ › „Aus Vorlage …“ Positionen übernehmen.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </AnsichtKarte>
      <BreitenLeiste schluessel="ava:breite:eigenschaften" vorgabe={320} min={240} seite="rechts" titel="Breite der Eigenschaften">
        <Karte als="aside" titel="Eigenschaften" className="ava-panel-karte">
          <ElementPanel onZurueck={() => tabelle.current?.focus()} />
        </Karte>
      </BreitenLeiste>
      {dialog === 'suchen' && <SuchenErsetzen zeilen={zeilen} onZeigen={zeigen} onClose={() => setDialog(null)} />}
      {dialog === 'pruefen' && <LvPruefenDialog zeilen={zeilen} onZeigen={zeigen} onClose={() => setDialog(null)} />}
      {bibliothek && (
        <Textbibliothek
          onClose={() => setBibliothek(null)}
          onUebernehmen={(v) => {
            if (v.art) return neu(v.art, { kurztext: v.kurztext, langtext: v.langtext });
            neu('position', { kurztext: v.kurztext, langtext: v.langtext, einheit: v.einheit ?? '', kostengruppe: v.kostengruppe, preise: v.richtpreis !== undefined ? { '0': { ep: v.richtpreis } } : {} });
          }}
        />
      )}
    </>
  );
}
