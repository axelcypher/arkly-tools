import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LEISTUNGSPHASEN } from '@core/model';
import { Modal } from '@core/ui/Dialog';
import { FlaechenSpalte, Karte } from '@core/ui/Karte';
import { Leerzustand } from '@core/ui/Leerzustand';
import { BreitenLeiste } from '@core/ui/Leiste';
import { Baum, type BaumKnoten } from '@core/ui/Baum';
import { Chip } from '@core/ui/Marke';
import { TextField } from '@core/ui/fields';
import type { MenuePunkt } from '@core/ui/Menue';
import { MenueKnopf, useMenueOffen, zeigeMenue, zeigeMenueAn } from '@core/ui/Menue';
import { Symbol } from '@core/ui/Symbol';
import { bestaetigen, frageText } from '@core/ui/Rueckfrage';
import type { BaumZeile } from '../baum';
import {
  alleLoeschen,
  ausEingerueckt,
  ausruecken,
  baumZeilen,
  duplizieren,
  einfuegen,
  einruecken,
  hinzufuegen,
  obersteAuswahl,
  teilbaumVon,
  umbenennen,
  unterordnerVon,
  verschieben,
  verschiebenNach,
  zusatzSetzenAlle,
} from '../baum';
import type { Baustein, OrdnerRegel } from '../struktur';
import { lphKette, lphText, ordnerGilt, sichererName } from '../struktur';
import { SPERRGRUND, SPERRGRUND_KURZ } from './StrukturSperre';

const LPH = LEISTUNGSPHASEN.map((l) => l.nr);
const klein = (p: string) => p.toLowerCase();
const elternVon = (p: string) => p.split('/').slice(0, -1).join('/');
const enthalten = (liste: string[], p: string) => liste.some((x) => klein(x) === klein(p));
/** so viele Schritte merkt sich „Rückgängig“ */
const VERLAUF = 100;

/** Beispiel für einen Baustein – ein Gewerkeordner, wie er je Gewerk wiederkehrt */
export const BEISPIEL_GEWERK: Baustein = {
  name: 'Gewerk',
  ordner: [{ pfad: 'Angebote' }, { pfad: 'Vergabe' }, { pfad: 'Verträge' }, { pfad: 'Rechnungen' }, { pfad: 'Schriftverkehr' }],
};

/** Ablagestellen des Baums in der Schreibweise von `verschiebenNach` */
const WO = { davor: 'vor', danach: 'nach', hinein: 'in' } as const;
/** Knoten des Baums: Kennung ist der Pfad */
type Knoten = BaumKnoten<BaumZeile>;
function knotenAus(zeilen: BaumZeile[]): Knoten[] {
  const wurzel: Knoten[] = [];
  const offen: Knoten[] = [];
  for (const z of zeilen) {
    const k: Knoten = { id: z.pfad, name: z.name, daten: z, ...(z.hatKinder ? { kinder: [] } : {}) };
    (z.tiefe ? offen[z.tiefe - 1].kinder! : wurzel).push(k);
    offen[z.tiefe] = k;
  }
  return wurzel;
}

/** Meldung im Editor: Erfolg oder Fehler (Fehler als Warnung gestaltet) */
interface Meldung {
  art: 'ok' | 'fehler';
  text: string;
}

const TRENNER: MenuePunkt = { trenner: true };

/** Trenner nur zwischen Einträgen – nicht am Anfang, am Ende oder doppelt */
function ohneLoseTrenner(liste: MenuePunkt[]): MenuePunkt[] {
  const out: MenuePunkt[] = [];
  for (const m of liste) {
    if (m.trenner && (!out.length || out[out.length - 1].trenner)) continue;
    out.push(m);
  }
  while (out.length && out[out.length - 1].trenner) out.pop();
  return out;
}

/**
 * Zeilenknopf „Aktionen“: öffnet das Kontextmenü der Zeile am Knopf (`zeigeMenueAn`); `aria-expanded` folgt dem Menü
 * über `useMenueOffen`. Kein `MenueKnopf`: die Zeile wird beim Öffnen erst gewählt, der Knopf liegt mit `tabIndex -1`
 * außerhalb der Tab-Reihenfolge und zeigt keinen Aufklapp-Pfeil. Bekommt er den Fokus (Mausdruck, Rückgabe nach Esc oder
 * einer Auswahl), reicht er ihn an seine Zeile weiter – dort wirken die Pfeiltasten.
 */
function ZeilenKnopf({ pfad, onOeffnen }: { pfad: string; onOeffnen: (el: HTMLButtonElement) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const offen = useMenueOffen(ref);
  return (
    <button
      ref={ref}
      className="small icon"
      tabIndex={-1}
      title="Aktionen (wie Rechtsklick)"
      aria-label={`Aktionen für ${pfad}`}
      aria-haspopup="menu"
      aria-expanded={offen}
      onFocus={(e) => e.currentTarget.closest<HTMLElement>('[role="treeitem"]')?.focus()}
      onClick={(e) => onOeffnen(e.currentTarget)}
    >
      <Symbol name="mehr" />
    </button>
  );
}

/**
 * Struktur-Editor zum Klicken: der Ordnerbaum wie im Dateimanager – auswählen (Strg/Umschalt für mehrere), umbenennen
 * (Doppelklick, F2), Unterordner anlegen, ziehen & ablegen, Rechtsklick-Menü, Tastatur. Für wiederkehrende
 * Unterstrukturen (Gewerke …): Kopieren und in beliebig viele markierte Ordner einfügen, Duplizieren, „Mehrere
 * anlegen“ (eingerückte Liste) und **Bausteine** – gespeicherte Unterstrukturen, die sich in alle markierten Ordner
 * auf einmal einfügen lassen. Rechts die Angaben zur Auswahl (Leistungsphasen, Dateischema), auch für mehrere Ordner.
 * Bearbeitet dieselbe Liste (`OrdnerRegel[]`) wie die Textansicht; Rückgängig/Wiederholen für alle Schritte.
 * `gesperrt` (unlesbare Bürostruktur): nur lesen – Baum, Auswahl, Scrollen, Pfeiltasten, Kopieren und die LPh-Vorschau
 * bleiben; was die Liste oder die Bausteine ändert, ist gesperrt, mit dem Grund im Tooltip bzw. im Menü.
 */
export function OrdnerEditor({
  ordner,
  onChange,
  bausteine,
  onBausteine,
  aktuell,
  aktionen,
  vorspann,
  gesperrt = false,
}: {
  ordner: OrdnerRegel[];
  onChange: (ordner: OrdnerRegel[]) => void;
  bausteine: Baustein[];
  onBausteine: (b: Baustein[]) => void;
  /**
   * der jetzige Stand – nach einer Rückfrage zu lesen: Inzwischen kann eine fremde Fassung angekommen sein (anderes
   * Fenster, anderer Rechner), die der Stand der Darstellung überschriebe
   */
  aktuell: () => { ordner: OrdnerRegel[]; bausteine: Baustein[]; gesperrt: boolean };
  /** rechts im Kopf der Karte „Ordner“ (Umschalter Baum/Text) */
  aktionen?: ReactNode;
  /** über dem Baum (z. B. die Zahl der Ordner) */
  vorspann?: ReactNode;
  /** nur lesen (unlesbare Bürostruktur) */
  gesperrt?: boolean;
}) {
  const zeilen = useMemo(() => baumZeilen(ordner), [ordner]);
  const [auswahl, setAuswahl] = useState<string[]>([]);
  const [zu, setZu] = useState<Set<string>>(new Set());
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);
  const [ablage, setAblage] = useState<OrdnerRegel[] | null>(null);
  const [verlauf, setVerlauf] = useState<{ zurueck: OrdnerRegel[][]; vor: OrdnerRegel[][] }>({ zurueck: [], vor: [] });
  const [mehrere, setMehrere] = useState<string[] | null>(null);
  const [vorschau, setVorschau] = useState<number[]>([]);
  const [vorschauModus, setVorschauModus] = useState(false);
  const [meldung, setMeldungZustand] = useState<Meldung | null>(null);
  const ok = (text: string) => setMeldungZustand({ art: 'ok', text });
  const fehler = (text: string) => setMeldungZustand({ art: 'fehler', text });
  /** Grund der Sperre für Tooltips (ohne Sperre nichts) */
  const grund = gesperrt ? SPERRGRUND : undefined;
  const gesperrtMelden = () => fehler(`${SPERRGRUND}.`);
  const flaeche = useRef<HTMLDivElement>(null);
  /** Zeile, die nach dem nächsten Zeichnen den Fokus bekommt (umbenannt, verschoben, eingefügt: neue Kennung) */
  const fokusAuf = useRef<string | null>(null);
  useEffect(() => {
    if (fokusAuf.current === null || bearbeitet) return;
    const pfad = klein(fokusAuf.current);
    fokusAuf.current = null;
    [...(flaeche.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].find((el) => klein(el.dataset.knoten ?? '') === pfad)?.focus();
  });
  /** die Liste, die dieser Editor zuletzt geschrieben hat – ändert sie sich von außen, beginnt der Verlauf neu */
  const eigene = useRef(ordner);

  useEffect(() => {
    if (ordner === eigene.current) return;
    eigene.current = ordner;
    setVerlauf({ zurueck: [], vor: [] });
    const da = new Set(baumZeilen(ordner).map((z) => klein(z.pfad)));
    setAuswahl((a) => a.filter((p) => da.has(klein(p))));
  }, [ordner]);

  // Meldungen verschwinden nach einer Weile (Fehler etwas später)
  useEffect(() => {
    if (!meldung) return;
    const t = setTimeout(() => setMeldungZustand(null), meldung.art === 'fehler' ? 10000 : 6000);
    return () => clearTimeout(t);
  }, [meldung]);

  const zeile = (p: string | null) => (p == null ? undefined : zeilen.find((z) => klein(z.pfad) === klein(p)));
  const knoten = useMemo(() => knotenAus(zeilen), [zeilen]);
  const offen = useMemo(() => new Set(zeilen.filter((z) => z.hatKinder && !zu.has(klein(z.pfad))).map((z) => z.pfad)), [zeilen, zu]);

  /**
   * neue Liste übernehmen (mit Rückgängig); `waehlen` = danach gewählte Ordner – der Fokus folgt ihnen, wenn er im Baum
   * steht. `von`: der Stand, aus dem `neu` entstand (nach einer Rückfrage der aktuelle)
   */
  const aendern = (neu: OrdnerRegel[], waehlen?: string[], fokus = true, von = ordner) => {
    if (gesperrt) return false;
    if (neu === von || JSON.stringify(neu) === JSON.stringify(von)) return false;
    setVerlauf((v) => ({ zurueck: [...v.zurueck.slice(-VERLAUF + 1), von], vor: [] }));
    eigene.current = neu;
    onChange(neu);
    if (waehlen) {
      setAuswahl(waehlen);
      const aktiv = document.activeElement;
      if (fokus && waehlen.length && (!aktiv || aktiv === document.body || flaeche.current?.contains(aktiv))) fokusAuf.current = waehlen[waehlen.length - 1];
      // Elternordner der neu gewählten aufklappen
      setZu((alt) => {
        const n = new Set(alt);
        for (const p of waehlen) {
          const teile = p.split('/');
          for (let i = 1; i < teile.length; i++) n.delete(klein(teile.slice(0, i).join('/')));
        }
        return n;
      });
    }
    return true;
  };
  const rueckgaengig = () => {
    const vorher = verlauf.zurueck[verlauf.zurueck.length - 1];
    if (!vorher || gesperrt) return;
    setVerlauf({ zurueck: verlauf.zurueck.slice(0, -1), vor: [ordner, ...verlauf.vor] });
    eigene.current = vorher;
    onChange(vorher);
  };
  const wiederholen = () => {
    const nachher = verlauf.vor[0];
    if (!nachher || gesperrt) return;
    setVerlauf({ zurueck: [...verlauf.zurueck, ordner], vor: verlauf.vor.slice(1) });
    eigene.current = nachher;
    onChange(nachher);
  };

  const gewaehlt = auswahl.flatMap((p) => zeile(p)?.pfad ?? []);
  const einer = gewaehlt.length === 1 ? zeile(gewaehlt[0]) : undefined;

  /* ---------- Aktionen ---------- */

  const anlegen = (eltern: string) => {
    const r = hinzufuegen(ordner, eltern);
    if (aendern(r.ordner, [r.pfad])) setBearbeitet(r.pfad);
  };
  const namenSetzen = (pfad: string, name: string, fokus = false) => {
    const neu = umbenennen(ordner, pfad, name);
    if (neu === ordner) {
      if (name.trim() && name.trim() !== pfad.split('/').pop()) fehler(`„${name.trim()}“ gibt es in diesem Ordner schon.`);
      return;
    }
    const n = sichererName(name.replace(/[\\/]+/g, ' '));
    const neuerPfad = elternVon(pfad) ? `${elternVon(pfad)}/${n}` : n;
    // Unterordner wandern mit: die Auswahl folgt
    const umschreiben = (p: string) => (klein(p) === klein(pfad) ? neuerPfad : klein(p).startsWith(`${klein(pfad)}/`) ? `${neuerPfad}${p.slice(pfad.length)}` : p);
    aendern(neu, (auswahl.length ? auswahl : [pfad]).map(umschreiben), fokus);
    if (fokus) fokusAuf.current = neuerPfad;
  };
  const loeschenFragen = async (pfade: string[]) => {
    const oben = obersteAuswahl(pfade);
    if (!oben.length) return;
    const mitInhalt = oben.some((p) => zeile(p)?.hatKinder);
    if (
      (mitInhalt || oben.length > 1) &&
      !(await bestaetigen(
        oben.length === 1 ? `„${oben[0]}“ löschen?` : `${oben.length} Ordner löschen?`,
        `${mitInhalt ? 'Die Ordner werden samt Unterordnern' : 'Die Ordner werden'} aus der Struktur genommen. Vorhandene Projektordner bleiben unverändert. „Rückgängig“ holt sie zurück.`,
        'Löschen',
        true,
      ))
    )
      return;
    // auf dem jetzigen Stand löschen; hat sich an diesen Ordnern selbst etwas geändert, galt die Rückfrage etwas anderem
    const jetzt = aktuell();
    if (jetzt.gesperrt) return gesperrtMelden();
    const betroffen = (liste: OrdnerRegel[]) => JSON.stringify(liste.filter((o) => oben.some((p) => klein(o.pfad) === klein(p) || klein(o.pfad).startsWith(`${klein(p)}/`))));
    if (betroffen(jetzt.ordner) !== betroffen(ordner))
      return fehler(`Nicht gelöscht: ${oben.length === 1 ? `„${oben[0]}“ wurde` : 'Die gewählten Ordner wurden'} inzwischen auf einem anderen Rechner geändert. Bitte prüfen und erneut löschen.`);
    aendern(alleLoeschen(jetzt.ordner, oben), [], true, jetzt.ordner);
  };
  const kopieren = (pfade: string[]) => {
    const t = teilbaumVon(ordner, pfade);
    if (!t.length) return;
    setAblage(t);
    ok(`${obersteAuswahl(pfade).length === 1 ? `„${obersteAuswahl(pfade)[0].split('/').pop()}“` : `${obersteAuswahl(pfade).length} Ordner`} kopiert – markierte Ordner wählen und „Einfügen“.`);
  };
  /** Teilbaum (Zwischenablage, Baustein) in die gewählten Ordner einfügen – ohne Auswahl in den Stamm */
  const einfuegenIn = (teil: OrdnerRegel[], wohin: string[], was: string) => {
    const ziele = wohin.length ? wohin : [''];
    const r = einfuegen(ordner, ziele, teil);
    if (!r.neu.length && r.ordner === ordner) return ok(`${was}: alles schon vorhanden – nichts geändert.`);
    aendern(r.ordner, ziele.filter(Boolean).length ? ziele.filter(Boolean) : r.neu.filter((p) => !p.includes('/')));
    ok(`${was} in ${ziele.length === 1 ? (ziele[0] ? `„${ziele[0].split('/').pop()}“` : 'den Stamm') : `${ziele.length} Ordner`} eingefügt – ${r.neu.length} neu.`);
  };
  const dupl = (pfad: string) => {
    const r = duplizieren(ordner, pfad);
    if (r.pfad && aendern(r.ordner, [r.pfad])) setBearbeitet(r.pfad);
  };
  /** was mit dieser Zeile gezogen wird: die Auswahl, wenn sie dazugehört, sonst nur sie */
  const gezogen = (pfad: string) => obersteAuswahl(enthalten(gewaehlt, pfad) ? gewaehlt : [pfad]);
  const ablegen = (quelle: string, zielPfad: string, wo: (typeof WO)[keyof typeof WO]) => {
    const r = verschiebenNach(ordner, gezogen(quelle), zielPfad, wo);
    if (!r) return;
    if (wo === 'in') aufZu(zielPfad, true);
    aendern(r.ordner, r.pfade);
  };
  /** Bausteine ändern (auf dem jetzigen Stand) – gesperrt nicht; true = übernommen */
  const bausteineSetzen = (f: (alt: Baustein[]) => Baustein[]): boolean => {
    const jetzt = aktuell();
    if (jetzt.gesperrt) {
      gesperrtMelden();
      return false;
    }
    onBausteine(f(jetzt.bausteine));
    return true;
  };
  /** Baustein im jetzigen Stand – null, wenn er inzwischen anderswo geändert oder entfernt wurde (mit Meldung) */
  const bausteinJetzt = (b: Baustein): Baustein | null => {
    const da = aktuell().bausteine.find((x) => klein(x.name) === klein(b.name));
    if (da && JSON.stringify(da) === JSON.stringify(b)) return da;
    fehler(`Nichts geändert: Der Baustein „${b.name}“ wurde inzwischen auf einem anderen Rechner ${da ? 'geändert' : 'entfernt'}.`);
    return null;
  };
  const alsBaustein = async (pfad: string) => {
    const teil = unterordnerVon(ordner, pfad);
    if (!teil.length) return fehler('Ein Baustein entsteht aus den Unterordnern – dieser Ordner hat keine.');
    const name = (
      await frageText(
        'Als Baustein speichern',
        pfad.split('/').pop() ?? '',
        'Speichern',
        `Die ${teil.length} Unterordner von „${pfad}“ werden als Baustein gespeichert und lassen sich in beliebig viele Ordner auf einmal einfügen.`,
      )
    )?.trim();
    if (!name) return;
    const da = aktuell().bausteine.find((b) => klein(b.name) === klein(name));
    if (
      da &&
      !(await bestaetigen(
        `Baustein „${da.name}“ ersetzen?`,
        `Den Baustein gibt es schon (${da.ordner.length} Ordner). Er wird durch die ${teil.length} Unterordner von „${pfad}“ ersetzt.`,
        'Ersetzen',
      ))
    )
      return;
    const ziel = da && bausteinJetzt(da);
    if (da && !ziel) return;
    if (bausteineSetzen((alt) => (ziel ? alt.map((b) => (b === ziel ? { name: ziel.name, ordner: teil } : b)) : [...alt, { name, ordner: teil }]))) ok(`Baustein „${name}“ gespeichert.`);
  };
  const lphSetzen = (pfade: string[], nr: number) => {
    const alle = pfade.every((p) => zeile(p)?.regel?.lph?.includes(nr));
    aendern(
      zusatzSetzenAlle(ordner, pfade, (r) => ({ lph: alle ? (r?.lph ?? []).filter((x) => x !== nr) : [...(r?.lph ?? []), nr] })),
      pfade,
    );
  };
  const lphAlle = (pfade: string[], lph: number[]) =>
    aendern(
      zusatzSetzenAlle(ordner, pfade, () => ({ lph })),
      pfade,
    );
  /** eine Stelle nach oben bzw. unten unter den Geschwistern */
  const schieben = (z: BaumZeile, um: -1 | 1) => aendern(verschieben(ordner, z.pfad, um), [z.pfad]);
  /** in den Ordner davor einrücken bzw. eine Ebene ausrücken */
  const einr = (z: BaumZeile) => {
    if (z.erster) return;
    const geschwister = zeilen.filter((x) => x.tiefe === z.tiefe && klein(elternVon(x.pfad)) === klein(elternVon(z.pfad)));
    const davor = geschwister[geschwister.findIndex((x) => x.pfad === z.pfad) - 1];
    aendern(einruecken(ordner, z.pfad), davor ? [`${davor.pfad}/${z.name}`] : undefined);
  };
  const ausr = (z: BaumZeile) => {
    if (z.tiefe === 0) return;
    const oben = elternVon(elternVon(z.pfad));
    aendern(ausruecken(ordner, z.pfad), [oben ? `${oben}/${z.name}` : z.name]);
  };
  const schemaSetzen = (pfade: string[]) => {
    const alle = pfade.every((p) => zeile(p)?.regel?.dateischema);
    aendern(
      zusatzSetzenAlle(ordner, pfade, () => ({ dateischema: !alle })),
      pfade,
    );
  };

  /* ---------- Auswahl ---------- */

  const aufZu = (p: string, auf: boolean) =>
    setZu((alt) => {
      const n = new Set(alt);
      if (auf) n.delete(klein(p));
      else n.add(klein(p));
      return n;
    });
  /** Ordner, denen Menü und Tasten einer Zeile gelten: die Auswahl, wenn sie dazugehört, sonst nur sie (dann auch gewählt) */
  const zielVon = (p: string): string[] => {
    if (enthalten(gewaehlt, p)) return gewaehlt;
    setAuswahl([p]);
    return [p];
  };
  const umbenennenBeginnen = (p: string) => (gesperrt ? gesperrtMelden() : setBearbeitet(p));

  /** Tasten der Zeile, die der Baum nicht selbst kennt; true = verarbeitet */
  const tasten = (e: React.KeyboardEvent, knoten: Knoten): boolean => {
    const z = knoten.daten!;
    const strg = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const tun = (f: () => void) => {
      f();
      return true;
    };
    // nur lesen: Ändern per Taste meldet den Grund (Pfeile, Auswahl, Kopieren und das Menü bleiben)
    if (gesperrt && ((strg && ['z', 'y', 'n', 'v', 'd'].includes(k)) || e.key === 'Delete' || (e.altKey && e.key.startsWith('Arrow')))) return tun(gesperrtMelden);
    if (strg && k === 'z' && !e.shiftKey) return tun(rueckgaengig);
    if (strg && (k === 'y' || (k === 'z' && e.shiftKey))) return tun(wiederholen);
    if (strg && k === 'a') return tun(() => setAuswahl(zeilen.map((x) => x.pfad)));
    if (strg && k === 'n') return tun(() => anlegen(e.shiftKey ? elternVon(z.pfad) : z.pfad));
    if (strg && k === 'c') return tun(() => kopieren(zielVon(z.pfad)));
    if (strg && k === 'v') return tun(() => ablage && einfuegenIn(ablage, zielVon(z.pfad), 'Kopie'));
    if (strg && k === 'd') return tun(() => dupl(z.pfad));
    if (e.key === 'Delete') return tun(() => void loeschenFragen(zielVon(z.pfad)));
    if (e.key === 'F2') return tun(() => umbenennenBeginnen(z.pfad));
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))
      return tun(() => {
        // unter der Zeile, eingerückt wie ihr Name; der Fokus kehrt danach zu ihr zurück
        const r = e.currentTarget.getBoundingClientRect();
        const pfade = zielVon(z.pfad);
        zeigeMenue(new MouseEvent('contextmenu', { clientX: r.left + 24 + z.tiefe * 16 || 1, clientY: r.bottom || 1 }), kontextPunkte(pfade), menueName(pfade));
      });
    if (e.altKey) {
      if (e.key === 'ArrowUp') return tun(() => schieben(z, -1));
      if (e.key === 'ArrowDown') return tun(() => schieben(z, 1));
      if (e.key === 'ArrowRight') return tun(() => einr(z));
      if (e.key === 'ArrowLeft') return tun(() => ausr(z));
    }
    return false;
  };

  /* ---------- Darstellung ---------- */

  const vorschauAktiv = vorschauModus && vorschau.length > 0;
  const entfaellt = (p: string) => vorschauAktiv && !ordnerGilt(ordner, p, vorschau);
  const entstehen = vorschauAktiv ? zeilen.filter((z) => ordnerGilt(ordner, z.pfad, vorschau)).length : zeilen.length;
  const vorschauBeenden = () => {
    setVorschauModus(false);
    setVorschau([]);
  };
  const einfuegenTitel = ablage ? `${ablage.length} kopierte Ordner – gleichnamige werden zusammengeführt` : 'Erst Ordner kopieren';
  const menueName = (sel: string[]) => (sel.length === 1 ? `Aktionen für ${sel[0].split('/').pop()}` : sel.length ? `Aktionen für ${sel.length} Ordner` : 'Aktionen');
  /** gesperrt (nur lesen): Punkte bleiben sichtbar, der Grund steht im Hinweis; `lesend` (Kopieren, Aufklappen) bleibt bedienbar */
  const sperren = (punkte: MenuePunkt[], lesend: MenuePunkt[] = []): MenuePunkt[] =>
    gesperrt ? punkte.map((m) => (m.trenner || lesend.includes(m) ? m : { ...m, deaktiviert: true, tasten: undefined, hinweis: SPERRGRUND_KURZ, titel: SPERRGRUND })) : punkte;
  /** Kontextmenü für die Ordner `sel` (die Auswahl beim Öffnen – sie kann sich im selben Klick erst ändern) */
  const kontextPunkte = (sel: string[]): MenuePunkt[] => {
    const einer = sel.length === 1 ? zeile(sel[0]) : undefined;
    const p = einer?.pfad ?? null;
    /** Kopieren ändert nichts – auch beim Lesen erlaubt */
    const kopierPunkt: MenuePunkt | null = sel.length ? { text: sel.length > 1 ? `${sel.length} Ordner kopieren` : 'Kopieren', symbol: 'kopie', tasten: 'Strg+C', aktion: () => kopieren(sel) } : null;
    const liste = ohneLoseTrenner([
      { text: p ? 'Unterordner anlegen' : 'Ordner anlegen', symbol: 'plus', tasten: 'Strg+N', aktion: () => anlegen(p ?? '') },
      ...(p ? [{ text: 'Ordner daneben anlegen', tasten: 'Strg+Umschalt+N', aktion: () => anlegen(elternVon(p)) }] : []),
      {
        text: sel.length > 1 ? `Unterordner in ${sel.length} Ordnern anlegen …` : sel.length ? 'Mehrere Unterordner anlegen …' : 'Mehrere Ordner anlegen …',
        aktion: () => setMehrere(sel.length ? sel : ['']),
      },
      ...bausteine.map((b) => ({ text: `Baustein „${b.name}“ einfügen`, titel: b.ordner.map((o) => o.pfad).join(', '), aktion: () => einfuegenIn(b.ordner, sel, `Baustein „${b.name}“`) })),
      TRENNER,
      ...(p ? [{ text: 'Umbenennen', symbol: 'stift' as const, tasten: 'F2', aktion: () => umbenennenBeginnen(p) }] : []),
      ...(p ? [{ text: 'Duplizieren', tasten: 'Strg+D', titel: 'Kopie samt Unterordnern direkt dahinter', aktion: () => dupl(p) }] : []),
      ...(kopierPunkt ? [kopierPunkt] : []),
      ...(ablage
        ? [
            {
              text: sel.length > 1 ? `Einfügen in ${sel.length} Ordner` : 'Einfügen',
              symbol: 'einfuegen' as const,
              tasten: 'Strg+V',
              titel: einfuegenTitel,
              aktion: () => einfuegenIn(ablage, sel, 'Kopie'),
            },
          ]
        : []),
      ...(p && einer?.hatKinder ? [{ text: 'Unterordner als Baustein speichern …', aktion: () => void alsBaustein(p) }] : []),
      TRENNER,
      ...(einer
        ? [
            { text: 'Nach oben', symbol: 'nachOben' as const, tasten: 'Alt+↑', aktion: () => schieben(einer, -1) },
            { text: 'Nach unten', symbol: 'nachUnten' as const, tasten: 'Alt+↓', aktion: () => schieben(einer, 1) },
            ...(!einer.erster ? [{ text: 'In den Ordner davor einrücken', tasten: 'Alt+→', aktion: () => einr(einer) }] : []),
            ...(einer.tiefe > 0 ? [{ text: 'Eine Ebene ausrücken', tasten: 'Alt+←', aktion: () => ausr(einer) }] : []),
          ]
        : []),
      TRENNER,
      ...(sel.length
        ? [
            {
              text: sel.length > 1 ? `${sel.length} Ordner löschen …` : zeile(sel[0])?.hatKinder ? 'Löschen …' : 'Löschen',
              symbol: 'muell' as const,
              tasten: 'Entf',
              gefahr: true,
              aktion: () => void loeschenFragen(sel),
            },
          ]
        : []),
    ]);
    return sperren(liste, kopierPunkt ? [kopierPunkt] : []);
  };
  const weiterePunkte = (): MenuePunkt[] => {
    const kopierPunkt: MenuePunkt = {
      text: 'Kopieren',
      symbol: 'kopie',
      titel: 'Markierte Ordner samt Unterordnern kopieren',
      ...(gewaehlt.length ? { tasten: 'Strg+C' } : { deaktiviert: true, hinweis: 'Erst Ordner markieren' }),
      aktion: () => kopieren(gewaehlt),
    };
    const aufklappen: MenuePunkt[] = [
      { text: 'Alle aufklappen', aktion: () => setZu(new Set()) },
      { text: 'Alle zuklappen', aktion: () => setZu(new Set(zeilen.filter((z) => z.hatKinder).map((z) => klein(z.pfad)))) },
    ];
    return sperren(
      ohneLoseTrenner([
        kopierPunkt,
        {
          text: 'Einfügen',
          symbol: 'einfuegen',
          titel: einfuegenTitel,
          ...(ablage ? { tasten: 'Strg+V' } : { deaktiviert: true, hinweis: 'Erst Ordner kopieren' }),
          aktion: () => ablage && einfuegenIn(ablage, gewaehlt, 'Kopie'),
        },
        {
          text: 'Duplizieren',
          titel: 'Kopie samt Unterordnern direkt dahinter',
          ...(einer ? { tasten: 'Strg+D' } : { deaktiviert: true, hinweis: 'Erst einen Ordner markieren' }),
          aktion: () => einer && dupl(einer.pfad),
        },
        TRENNER,
        ...aufklappen,
      ]),
      [kopierPunkt, ...aufklappen],
    );
  };

  return (
    <>
      <Karte als="main" titel="Ordner" aktionen={aktionen} className="po-editor-baum">
        {vorspann}
        <div className="po-werkzeuge" role="toolbar" aria-label="Ordner bearbeiten">
          <div className="po-werkzeuge-gruppe">
            <button className="small" title={grund ?? 'Ordner im Stamm anlegen'} disabled={gesperrt} onClick={() => anlegen('')}>
              <Symbol name="plus" /> Ordner
            </button>
            <button
              className="small"
              title={grund ?? (einer ? 'Unterordner im gewählten Ordner anlegen' : 'Erst einen Ordner markieren')}
              disabled={!einer || gesperrt}
              onClick={() => einer && anlegen(einer.pfad)}
            >
              <Symbol name="plus" /> Unterordner
            </button>
            <button
              className="small"
              title={grund ?? 'Mehrere Ordner auf einmal – eine Zeile je Ordner, eingerückt für Unterordner; in allen markierten Ordnern'}
              disabled={gesperrt}
              onClick={() => setMehrere(gewaehlt.length ? gewaehlt : [''])}
            >
              Mehrere anlegen …
            </button>
          </div>
          <div className="po-werkzeuge-gruppe">
            <button
              className="small icon"
              title={grund ?? 'Rückgängig (Strg+Z)'}
              aria-label="Rückgängig"
              aria-keyshortcuts="Control+Z"
              disabled={!verlauf.zurueck.length || gesperrt}
              onClick={rueckgaengig}
            >
              <Symbol name="rueckgaengig" />
            </button>
            <button
              className="small icon"
              title={grund ?? 'Wiederholen (Strg+Y)'}
              aria-label="Wiederholen"
              aria-keyshortcuts="Control+Y"
              disabled={!verlauf.vor.length || gesperrt}
              onClick={wiederholen}
            >
              <Symbol name="wiederholen" />
            </button>
          </div>
          <div className="po-werkzeuge-gruppe">
            <button
              className={`small${vorschauModus ? ' active' : ''}`}
              aria-pressed={vorschauModus}
              title="Ansehen, welche Ordner bei bestimmten beauftragten Leistungsphasen entstehen – ändert nichts"
              onClick={() => (vorschauModus ? vorschauBeenden() : setVorschauModus(true))}
            >
              LPh-Vorschau
            </button>
            <MenueKnopf className="small" punkte={weiterePunkte} name="Weitere Aktionen">
              Weitere
            </MenueKnopf>
          </div>
        </div>
        {vorschauModus && (
          <div className="po-vorschau-lph" role="group" aria-labelledby="po-vorschau-titel">
            <span id="po-vorschau-titel" className="po-vorschau-titel">
              Vorschau: Welche Ordner entstehen bei LPh …
            </span>
            {LPH.map((n) => (
              <Chip
                key={n}
                an={vorschau.includes(n)}
                title={`Vorschau LPh ${n} ${LEISTUNGSPHASEN[n - 1].label}`}
                onChange={(an) => setVorschau((v) => (an ? [...v, n].sort((a, b) => a - b) : v.filter((x) => x !== n)))}
              >
                {n}
              </Chip>
            ))}
            <span className="small-text po-vorschau-stand">
              {vorschauAktiv ? `${entstehen} von ${zeilen.length} Ordnern entstehen` : 'Leistungsphasen wählen – die übrigen Ordner erscheinen durchgestrichen.'}
            </span>
            <button className="small" onClick={vorschauBeenden}>
              Vorschau beenden
            </button>
          </div>
        )}
        <div className="po-k-rahmen">
          {/* freie Fläche unter dem Baum: Klick hebt die Auswahl auf, Rechtsklick legt im Stamm an */}
          <div
            ref={flaeche}
            className="po-k-flaeche"
            onClick={(e) => !(e.target as Element).closest('[role="treeitem"]') && setAuswahl([])}
            // die Meldung läge beim Ziehen über den untersten Zeilen
            onPointerMove={() => meldung && flaeche.current?.querySelector('[data-ziehen]') && setMeldungZustand(null)}
            onContextMenu={(e) => {
              if ((e.target as Element).closest('[role="treeitem"]')) return;
              setAuswahl([]);
              zeigeMenue(e, kontextPunkte([]), menueName([]));
            }}
          >
            <Baum
              name="Ordnerstruktur"
              mehrfach
              knoten={knoten}
              offen={offen}
              onOffen={aufZu}
              gewaehlt={new Set(gewaehlt)}
              onWahl={setAuswahl}
              onAktion={(k) => umbenennenBeginnen(k.id)}
              onTaste={tasten}
              onMenue={(e, k) => {
                const pfade = zielVon(k.id);
                zeigeMenue(e, kontextPunkte(pfade), menueName(pfade));
              }}
              ziehen={{
                erlaubt: () => !gesperrt && !bearbeitet,
                ziel: (q, z, lage) => !!verschiebenNach(ordner, gezogen(q.id), z.id, WO[lage]),
                ablegen: (q, z, lage) => ablegen(q.id, z.id, WO[lage]),
              }}
              klasse={(k) => (entfaellt(k.id) ? 'entfaellt' : undefined)}
              zeile={(k) =>
                bearbeitet && klein(bearbeitet) === klein(k.id) ? (
                  <>
                    <span className="po-art ordner" aria-hidden />
                    <NamenEingabe
                      name={k.name}
                      onFertig={(v, taste) => {
                        setBearbeitet(null);
                        // mit Enter und Esc zurück zur Zeile; beim Verlassen bleibt der Fokus, wo er hinging
                        fokusAuf.current = taste ? k.id : null;
                        if (v !== null) namenSetzen(k.id, v, taste);
                      }}
                    />
                  </>
                ) : (
                  <ZeilenInhalt z={k.daten!} ordner={ordner} entfaellt={entfaellt(k.id) ? lphText(vorschau) : null} />
                )
              }
              aktionen={(k) => (
                <ZeilenKnopf
                  pfad={k.id}
                  onOeffnen={(el) => {
                    const pfade = zielVon(k.id);
                    zeigeMenueAn(el, kontextPunkte(pfade), menueName(pfade));
                  }}
                />
              )}
              leer={
                <Leerzustand
                  titel="Noch keine Ordner"
                  klein
                  knoepfe={
                    <button className="small" title={grund} disabled={gesperrt} onClick={() => anlegen('')}>
                      <Symbol name="plus" /> Ordner
                    </button>
                  }
                />
              }
            />
          </div>
          {meldung && (
            <p className={`meldung ${meldung.art} po-editor-meldung`} role={meldung.art === 'fehler' ? 'alert' : 'status'}>
              <span>{meldung.text}</span>
              <button className="small icon" aria-label="Meldung schließen" title="Schließen" onClick={() => setMeldungZustand(null)}>
                <Symbol name="schliessen" />
              </button>
            </p>
          )}
        </div>
        <p className="muted small-text po-k-hilfe">
          Rechtsklick oder Umschalt+F10 zeigt alle Aktionen mit ihren Tastenkürzeln. Ziehen verschiebt: auf einen Ordner hinein, an seinen Rand davor bzw. dahinter – am Rand eines obersten Ordners in
          den Stamm.
        </p>
      </Karte>

      <BreitenLeiste schluessel="ordner:leiste-auswahl" vorgabe={340} min={260} max={520} seite="rechts" titel="Breite von Auswahl und Bausteinen" mitteMin={420}>
        <FlaechenSpalte als="aside" ariaLabel="Auswahl und Bausteine" className="po-editor-seite">
          <Karte titel="Auswahl" className="po-auswahl-panel">
            {/* nur lesen: Felder und Knöpfe echt gesperrt (fieldset disabled), Texte bleiben lesbar */}
            <fieldset className="po-sperre" disabled={gesperrt} title={grund}>
              {!gewaehlt.length && (
                <>
                  <p className="muted small-text">Kein Ordner gewählt. Einen Ordner anklicken, um Leistungsphasen und Dateischema festzulegen – mit Strg oder Umschalt auch für mehrere auf einmal.</p>
                </>
              )}
              {einer && (
                <>
                  <h3>{einer.name}</h3>
                  {einer.tiefe > 0 && (
                    <p className="po-k-pfad kuerzen small-text" title={einer.pfad}>
                      {einer.pfad.split('/').join(' › ')}
                    </p>
                  )}
                  <label className="field">
                    <span className="field-label">Name</span>
                    <TextField key={einer.pfad} value={einer.name} label="Name des Ordners" onChange={(v) => namenSetzen(einer.pfad, v)} />
                  </label>
                  <LphWahl
                    titel="Entsteht nur mit Leistungsphase"
                    stand={(n) => (einer.regel?.lph?.includes(n) ? 'ja' : 'nein')}
                    onUmschalten={(n) => lphSetzen([einer.pfad], n)}
                    onAlle={(lph) => lphAlle([einer.pfad], lph)}
                  />
                  <LphHinweis kette={lphKette(ordner, einer.pfad)} pfad={einer.pfad} />
                  <label className="toggle">
                    <input type="checkbox" checked={!!einer.regel?.dateischema} onChange={() => schemaSetzen([einer.pfad])} />
                    Dateinamen prüfen (Dateischema)
                  </label>
                  <p className="muted small-text">
                    {einer.hatKinder ? `${zeilen.filter((x) => klein(x.pfad).startsWith(`${klein(einer.pfad)}/`)).length} Unterordner` : 'keine Unterordner'}
                    {einer.regel ? '' : ' · ohne eigene Regel (entsteht über seine Unterordner)'}
                  </p>
                  <div className="button-row">
                    <button className="small danger" onClick={() => void loeschenFragen([einer.pfad])}>
                      {zeile(einer.pfad)?.hatKinder ? 'Löschen …' : 'Löschen'}
                    </button>
                  </div>
                </>
              )}
              {gewaehlt.length > 1 && (
                <>
                  <h3>{gewaehlt.length} Ordner gewählt</h3>
                  <p className="po-k-pfad kuerzen small-text" title={gewaehlt.join('\n')}>
                    {gewaehlt
                      .slice(0, 6)
                      .map((p) => p.split('/').pop())
                      .join(', ')}
                    {gewaehlt.length > 6 ? ' …' : ''}
                  </p>
                  <LphWahl
                    titel="Leistungsphasen für alle"
                    stand={(n) => {
                      const k = gewaehlt.filter((p) => zeile(p)?.regel?.lph?.includes(n)).length;
                      return k === gewaehlt.length ? 'ja' : k ? 'teils' : 'nein';
                    }}
                    onUmschalten={(n) => lphSetzen(gewaehlt, n)}
                    onAlle={(lph) => lphAlle(gewaehlt, lph)}
                  />
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={gewaehlt.every((p) => zeile(p)?.regel?.dateischema)}
                      ref={(el) => {
                        if (el) el.indeterminate = gewaehlt.some((p) => zeile(p)?.regel?.dateischema) && !gewaehlt.every((p) => zeile(p)?.regel?.dateischema);
                      }}
                      onChange={() => schemaSetzen(gewaehlt)}
                    />
                    Dateinamen prüfen (Dateischema)
                  </label>
                  <div className="button-row">
                    <button className="small danger" onClick={() => void loeschenFragen(gewaehlt)}>
                      {gewaehlt.length} Ordner löschen …
                    </button>
                  </div>
                </>
              )}
            </fieldset>
          </Karte>

          <Karte titel="Bausteine" className="po-bausteine">
            <fieldset className="po-sperre" disabled={gesperrt} title={grund}>
              <p className="muted small-text">
                Wiederkehrende Unterordner, z. B. der Aufbau eines Gewerkeordners: Ordner markieren (auch mehrere) und „Einfügen“ – in jedem entstehen die Unterordner des Bausteins.
              </p>
              {!bausteine.length && (
                <>
                  <p className="muted small-text">Noch keine. Ein Baustein entsteht aus den Unterordnern eines Ordners: Rechtsklick → „Unterordner als Baustein speichern …“.</p>
                  <button className="small" onClick={() => bausteineSetzen((alt) => [...alt, BEISPIEL_GEWERK])}>
                    Beispiel „Gewerk“ anlegen
                  </button>
                </>
              )}
              <ul className="po-baustein-liste">
                {bausteine.map((b) => (
                  <li key={b.name}>
                    <details>
                      <summary>
                        <strong>{b.name}</strong> <span className="muted small-text">{b.ordner.length} Ordner</span>
                      </summary>
                      <pre className="po-baustein-inhalt">
                        {baumZeilen(b.ordner)
                          .map((z) => `${'  '.repeat(z.tiefe)}${z.name}${z.regel?.lph?.length ? ` (LPh ${lphText(z.regel.lph)})` : ''}`)
                          .join('\n')}
                      </pre>
                    </details>
                    <div className="po-baustein-knoepfe">
                      <button
                        className="small primary"
                        title={
                          grund ??
                          (gewaehlt.length ? `In ${gewaehlt.length === 1 ? `„${gewaehlt[0]}“` : `${gewaehlt.length} markierte Ordner`} einfügen` : 'Erst Ordner markieren – ohne Auswahl in den Stamm')
                        }
                        onClick={() => einfuegenIn(b.ordner, gewaehlt, `Baustein „${b.name}“`)}
                      >
                        {gewaehlt.length > 1 ? `In ${gewaehlt.length} einfügen` : 'Einfügen'}
                      </button>
                      <button
                        className="small"
                        title={grund ?? 'Umbenennen'}
                        aria-label={`Baustein ${b.name} umbenennen`}
                        onClick={async () => {
                          const n = (await frageText('Baustein umbenennen', b.name, 'Umbenennen'))?.trim();
                          if (!n || n === b.name) return;
                          const ziel = bausteinJetzt(b);
                          if (!ziel) return;
                          if (aktuell().bausteine.some((x) => x !== ziel && klein(x.name) === klein(n))) return fehler(`Einen Baustein „${n}“ gibt es schon.`);
                          bausteineSetzen((alt) => alt.map((x) => (x === ziel ? { ...ziel, name: n } : x)));
                        }}
                      >
                        <Symbol name="stift" />
                      </button>
                      <button
                        className="small danger"
                        title={grund ?? 'Baustein löschen – die Struktur bleibt unverändert'}
                        aria-label={`Baustein ${b.name} löschen`}
                        onClick={async () => {
                          if (!(await bestaetigen(`Baustein „${b.name}“ löschen?`, 'Eingefügte Ordner bleiben in der Struktur – nur der Baustein entfällt.', 'Löschen', true))) return;
                          const ziel = bausteinJetzt(b);
                          if (ziel) bausteineSetzen((alt) => alt.filter((x) => x !== ziel));
                        }}
                      >
                        <Symbol name="muell" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </fieldset>
          </Karte>
        </FlaechenSpalte>
      </BreitenLeiste>

      {mehrere && (
        <MehrereDialog
          ziele={mehrere}
          onAbbrechen={() => setMehrere(null)}
          onAnlegen={(teil) => {
            setMehrere(null);
            einfuegenIn(teil, mehrere.filter(Boolean), `${teil.length} Ordner`);
          }}
        />
      )}
    </>
  );
}

/** Zeile im Baum: Name und Marken (eigene bzw. geerbte Leistungsphasen, Dateischema) */
function ZeilenInhalt({ z, ordner, entfaellt }: { z: BaumZeile; ordner: OrdnerRegel[]; entfaellt: string | null }) {
  const lph = z.regel?.lph;
  const geerbt = lphKette(ordner, z.pfad)
    .filter((k) => klein(k.pfad) !== klein(z.pfad))
    .at(-1);
  return (
    <>
      <span className="po-art ordner" aria-hidden />
      <span className="kuerzen" title={entfaellt ? `${z.pfad} – entsteht bei LPh ${entfaellt} nicht` : z.regel ? z.pfad : `${z.pfad} – ohne eigene Regel, entsteht über seine Unterordner`}>
        {z.name}
      </span>
      {lph?.length ? (
        <span className="marke pille info" title={`entsteht nur mit LPh ${lphText(lph)}`}>
          LPh {lphText(lph)}
        </span>
      ) : (
        geerbt && (
          <span className="marke pille" title={`erbt die Leistungsphasen von „${geerbt.pfad}“`}>
            LPh {lphText(geerbt.lph)}
          </span>
        )
      )}
      {z.regel?.dateischema && (
        <span className="marke pille ok" title="Dateien darin werden gegen das Dateinamenschema geprüft">
          Schema
        </span>
      )}
    </>
  );
}

/** Name direkt im Baum bearbeiten: Enter übernimmt, Esc bricht ab, Verlassen übernimmt */
function NamenEingabe({ name, onFertig }: { name: string; /** `taste`: mit Enter bzw. Esc beendet */ onFertig: (v: string | null, taste: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const fertig = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const ende = (v: string | null, taste: boolean) => {
    if (fertig.current) return;
    fertig.current = true;
    onFertig(v, taste);
  };
  return (
    <input
      ref={ref}
      className="po-k-eingabe"
      defaultValue={name}
      aria-label="Neuer Name"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') ende(e.currentTarget.value, true);
        if (e.key === 'Escape') ende(null, true);
      }}
      onBlur={(e) => ende(e.currentTarget.value, false)}
    />
  );
}

/** Leistungsphasen 1–9 als Schalter, dazu „immer“ und Schnellwahl */
function LphWahl({ titel, stand, onUmschalten, onAlle }: { titel: string; stand: (n: number) => 'ja' | 'nein' | 'teils'; onUmschalten: (n: number) => void; onAlle: (lph: number[]) => void }) {
  return (
    <div className="po-lph-wahl">
      <span className="field-label">{titel}</span>
      <div role="group" aria-label={titel} className="po-chips">
        {LPH.map((n) => {
          const s = stand(n);
          return (
            <Chip key={n} an={s === 'teils' ? 'mixed' : s === 'ja'} name={`LPh ${n}`} title={`LPh ${n} ${LEISTUNGSPHASEN[n - 1].label}`} onChange={() => onUmschalten(n)}>
              {n}
            </Chip>
          );
        })}
      </div>
      <div className="po-chips-schnell">
        <button className="small" title="Keine Leistungsphase – der Ordner entsteht immer" onClick={() => onAlle([])}>
          immer
        </button>
        <button className="small" onClick={() => onAlle([1, 2, 3, 4])}>
          1–4
        </button>
        <button className="small" onClick={() => onAlle([5, 6, 7, 8])}>
          5–8
        </button>
        <button className="small" onClick={() => onAlle([6, 7])}>
          6–7
        </button>
        <button className="small" onClick={() => onAlle([8])}>
          8
        </button>
      </div>
    </div>
  );
}

/** Hinweis auf geerbte Leistungsphasen */
function LphHinweis({ kette, pfad }: { kette: { pfad: string; lph: number[] }[]; pfad: string }) {
  const oben = kette.filter((k) => klein(k.pfad) !== klein(pfad));
  if (!oben.length) return null;
  return <p className="meldung">Entsteht nur, wenn auch {oben.map((k) => `„${k.pfad}“ (LPh ${lphText(k.lph)})`).join(' und ')} entsteht – Unterordner erben die Leistungsphasen.</p>;
}

/** Mehrere Ordner auf einmal: eingerückte Liste, Vorschau als Baum, in einem oder mehreren Ordnern */
function MehrereDialog({ ziele, onAbbrechen, onAnlegen }: { ziele: string[]; onAbbrechen: () => void; onAnlegen: (teil: OrdnerRegel[]) => void }) {
  const [text, setText] = useState('');
  const gelesen = useMemo(() => ausEingerueckt(text), [text]);
  const wo = ziele.filter(Boolean);
  return (
    <Modal titel="Mehrere Ordner anlegen" kopf onClose={onAbbrechen} klickDaneben={false} breit>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (gelesen.ordner.length) onAnlegen(gelesen.ordner);
        }}
      >
        <p className="muted small-text">
          {wo.length === 0 ? 'Im Stamm des Projektordners' : wo.length === 1 ? `In „${wo[0]}“` : `In jedem der ${wo.length} markierten Ordner`}: eine Zeile je Ordner. Eingerückte Zeilen (Tab oder
          Leerzeichen) werden Unterordner der Zeile darüber, „/“ trennt ebenfalls. Zusätze wie in der Textansicht: <code>| LPh 6-7</code>, <code>| Dateischema</code>. Gleichnamige vorhandene Ordner
          werden zusammengeführt.
        </p>
        <div className="po-mehrere">
          <textarea
            className="po-ordnertext"
            aria-label="Ordner, eine Zeile je Ordner"
            autoFocus
            spellCheck={false}
            value={text}
            placeholder={'Rohbau\n\tAngebote\n\tVergabe\nDach\n\tAngebote\n\tVergabe'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Tab rückt ein statt das Feld zu verlassen
              if (e.key === 'Tab') {
                e.preventDefault();
                const el = e.currentTarget;
                const a = el.selectionStart;
                const b = el.selectionEnd;
                const neu = `${text.slice(0, a)}\t${text.slice(b)}`;
                setText(neu);
                requestAnimationFrame(() => el.setSelectionRange(a + 1, a + 1));
              }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
            }}
          />
          <div className="po-mehrere-vorschau" aria-label="Vorschau">
            <span className="field-label">Vorschau ({gelesen.ordner.length} Ordner)</span>
            <pre>
              {baumZeilen(gelesen.ordner)
                .map((z) => `${'  '.repeat(z.tiefe)}${z.name}${z.regel?.lph?.length ? `  · LPh ${lphText(z.regel.lph)}` : ''}${z.regel?.dateischema ? '  · Schema' : ''}`)
                .join('\n') || '—'}
            </pre>
          </div>
        </div>
        {gelesen.meldungen.length > 0 && (
          <ul className="warning po-ordnermeldungen">
            {gelesen.meldungen.map((m) => (
              <li key={`${m.zeile}:${m.text}`}>{m.text}</li>
            ))}
          </ul>
        )}
        <div className="dialog-buttons">
          <span className="muted small-text po-mehrere-kuerzel">Strg+Enter legt an</span>
          <button type="button" onClick={onAbbrechen}>
            Abbrechen
          </button>
          <button type="submit" className="primary" disabled={!gelesen.ordner.length} title={gelesen.ordner.length ? 'Strg+Enter' : 'Erst einen Ordner eintragen'} aria-keyshortcuts="Control+Enter">
            {wo.length > 1 ? `In ${wo.length} Ordnern anlegen` : 'Anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
