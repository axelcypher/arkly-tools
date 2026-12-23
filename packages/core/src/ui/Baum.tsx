import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Symbol } from './Symbol';
import { zeigerZiehen } from './ziehen';

/**
 * Baum (Ordner, Gliederung, Ablage) nach dem ARIA-Muster „tree“: eine Tab-Stelle, ↑/↓ wandern, → öffnet bzw. geht zum
 * ersten Kind, ← schließt bzw. geht zum Elternknoten, Pos1/Ende, Buchstaben springen zum Namen, Leertaste wählt, Enter
 * führt die Aktion aus. Mehrfachwahl mit Strg und Umschalt, Umsortieren mit dem Zeiger oder Alt+↑/↓.
 * Offene Knoten und Auswahl hält die App.
 */
export interface BaumKnoten<T = unknown> {
  id: string;
  /** Name für Buchstabensprung und Screenreader; sichtbar, wenn `zeile` fehlt */
  name: string;
  kinder?: BaumKnoten<T>[];
  /** hat Kinder, die erst beim Öffnen geladen werden */
  nachladbar?: boolean;
  daten?: T;
  /** nicht wählbar (reine Überschrift) */
  fest?: boolean;
}

export type AblageLage = 'davor' | 'danach' | 'hinein';

export interface BaumZiehen<T> {
  /** darf dieser Knoten gezogen werden? */
  erlaubt?: (k: BaumKnoten<T>) => boolean;
  /** darf `quelle` hier abgelegt werden? (auf sich selbst und in eigene Kinder ist immer gesperrt) */
  ziel: (quelle: BaumKnoten<T>, ziel: BaumKnoten<T>, lage: AblageLage) => boolean;
  ablegen: (quelle: BaumKnoten<T>, ziel: BaumKnoten<T>, lage: AblageLage) => void;
}

export interface BaumProps<T> {
  /** Name des Baums für Screenreader */
  name: string;
  knoten: BaumKnoten<T>[];
  offen: ReadonlySet<string>;
  onOffen: (id: string, auf: boolean) => void;
  gewaehlt?: ReadonlySet<string>;
  /** neue Auswahl; `id` = der Knoten, der sie ausgelöst hat */
  onWahl?: (ids: string[], id: string) => void;
  mehrfach?: boolean;
  /** Enter, Doppelklick */
  onAktion?: (k: BaumKnoten<T>) => void;
  /** Rechtsklick, Kontextmenütaste */
  onMenue?: (e: ReactMouseEvent, k: BaumKnoten<T>) => void;
  /** weitere Tasten der App (Entf, F2 …); `true` = verarbeitet */
  onTaste?: (e: ReactKeyboardEvent, k: BaumKnoten<T>) => boolean | void;
  /** Inhalt der Zeile (Vorgabe: Name) */
  zeile?: (k: BaumKnoten<T>, zustand: { offen: boolean; gewaehlt: boolean }) => ReactNode;
  /** Knöpfe am Ende der Zeile */
  aktionen?: (k: BaumKnoten<T>) => ReactNode;
  /** weitere Klassen einer Zeile (z. B. „entfällt“) */
  klasse?: (k: BaumKnoten<T>) => string | undefined;
  ziehen?: BaumZiehen<T>;
  /** Inhalt ohne Knoten */
  leer?: ReactNode;
  className?: string;
}

interface Zeile<T> {
  k: BaumKnoten<T>;
  ebene: number;
  eltern: Zeile<T> | null;
  stelle: number;
  anzahl: number;
}

const hatKinder = (k: BaumKnoten<unknown>) => !!k.kinder?.length || (!!k.nachladbar && !k.kinder);

/** sichtbare Zeilen in Anzeigereihenfolge */
export function baumZeilen<T>(knoten: BaumKnoten<T>[], offen: ReadonlySet<string>): Zeile<T>[] {
  const aus: Zeile<T>[] = [];
  const gehe = (liste: BaumKnoten<T>[], ebene: number, eltern: Zeile<T> | null) =>
    liste.forEach((k, i) => {
      const z: Zeile<T> = { k, ebene, eltern, stelle: i + 1, anzahl: liste.length };
      aus.push(z);
      if (k.kinder && offen.has(k.id)) gehe(k.kinder, ebene + 1, z);
    });
  gehe(knoten, 1, null);
  return aus;
}

/** liegt `z` in `quelle` (oder ist es selbst)? */
const innerhalb = <T,>(z: Zeile<T> | null, quelle: string): boolean => !!z && (z.k.id === quelle || innerhalb(z.eltern, quelle));

export function Baum<T = unknown>({ name, knoten, offen, onOffen, gewaehlt, onWahl, mehrfach = false, onAktion, onMenue, onTaste, zeile, aktionen, klasse, ziehen, leer, className }: BaumProps<T>) {
  const zeilen = useMemo(() => baumZeilen(knoten, offen), [knoten, offen]);
  const [cursor, setCursor] = useState<string | null>(null);
  /** Ausgangspunkt einer Bereichswahl mit Umschalt */
  const anker = useRef<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const letzteStelle = useRef(0);
  const hatFokus = useRef(false);
  const suche = useRef({ text: '', zeit: 0 });
  const [ablage, setAblage] = useState<{ quelle: string; ziel?: string; lage?: AblageLage } | null>(null);
  const abbrechen = useRef<(() => void) | null>(null);

  let stelle = zeilen.findIndex((z) => z.k.id === cursor);
  // Knoten mit dem Fokus verschwunden (gelöscht, Eltern geschlossen): die Zeile an seiner Stelle; vorher die Auswahl
  if (stelle < 0)
    stelle =
      cursor === null
        ? Math.max(
            0,
            zeilen.findIndex((z) => gewaehlt?.has(z.k.id)),
          )
        : Math.min(letzteStelle.current, zeilen.length - 1);
  letzteStelle.current = Math.max(0, stelle);
  const aktuell = zeilen[stelle]?.k.id;

  const element = (id: string) => [...(ref.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].find((el) => el.dataset.knoten === id);
  const fokussieren = (id: string | undefined) => {
    if (id === undefined) return;
    setCursor(id);
    element(id)?.focus();
  };
  // ist die fokussierte Zeile verschwunden, fiele der Fokus auf die Seite: weiter mit der Zeile an ihrer Stelle
  useEffect(() => {
    if (hatFokus.current && aktuell !== undefined && document.activeElement === document.body) element(aktuell)?.focus();
  }, [zeilen, aktuell]);
  useEffect(() => () => abbrechen.current?.(), []);

  const waehlen = (id: string, art: 'einzeln' | 'umschalten' | 'bereich') => {
    const z = zeilen.find((x) => x.k.id === id);
    if (!onWahl || !z || z.k.fest) return;
    if (mehrfach && art === 'umschalten') {
      const neu = new Set(gewaehlt);
      if (!neu.delete(id)) neu.add(id);
      anker.current = id;
      onWahl([...neu], id);
      return;
    }
    if (mehrfach && art === 'bereich') {
      const a = zeilen.findIndex((x) => x.k.id === (anker.current ?? aktuell));
      const b = zeilen.indexOf(z);
      const [von, bis] = a < 0 ? [b, b] : a < b ? [a, b] : [b, a];
      onWahl(
        zeilen
          .slice(von, bis + 1)
          .filter((x) => !x.k.fest)
          .map((x) => x.k.id),
        id,
      );
      return;
    }
    anker.current = id;
    onWahl([id], id);
  };

  const darfAblegen = (quelle: string, ziel: Zeile<T>, lage: AblageLage) => {
    const q = zeilen.find((z) => z.k.id === quelle);
    return !!q && !innerhalb(ziel, quelle) && !!ziehen?.ziel(q.k, ziel.k, lage);
  };

  const tasten = (e: ReactKeyboardEvent, z: Zeile<T>) => {
    // Tasten in Feldern und Knöpfen der Zeile gehören diesen
    if (e.target !== e.currentTarget) return;
    if (onTaste?.(e, z.k)) {
      e.preventDefault();
      return;
    }
    const i = zeilen.indexOf(z);
    const zu = (n: number) => {
      const neu = zeilen[n]?.k.id;
      if (neu === undefined) return;
      if (mehrfach && e.shiftKey) {
        anker.current ??= z.k.id;
        waehlen(neu, 'bereich');
      }
      fokussieren(neu);
    };
    const kinder = hatKinder(z.k);
    const auf = offen.has(z.k.id);
    if (e.altKey && ziehen && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const geschwister = zeilen.filter((x) => x.eltern?.k.id === z.eltern?.k.id && x.ebene === z.ebene);
      const lage = e.key === 'ArrowUp' ? 'davor' : 'danach';
      const ziel = geschwister[geschwister.indexOf(z) + (e.key === 'ArrowUp' ? -1 : 1)];
      if (ziel && ziehen.erlaubt?.(z.k) !== false && darfAblegen(z.k.id, ziel, lage)) ziehen.ablegen(z.k, ziel.k, lage);
    } else if (e.altKey) return;
    else if (e.key === 'ArrowDown') zu(i + 1);
    else if (e.key === 'ArrowUp') zu(i - 1);
    else if (e.key === 'Home') zu(0);
    else if (e.key === 'End') zu(zeilen.length - 1);
    else if (e.key === 'ArrowRight') {
      if (kinder && !auf) onOffen(z.k.id, true);
      else if (kinder && z.k.kinder?.length) zu(i + 1);
    } else if (e.key === 'ArrowLeft') {
      if (kinder && auf) onOffen(z.k.id, false);
      else if (z.eltern) fokussieren(z.eltern.k.id);
    } else if (e.key === ' ') waehlen(z.k.id, e.shiftKey ? 'bereich' : e.ctrlKey || e.metaKey ? 'umschalten' : 'einzeln');
    else if (e.key === 'Enter') {
      if (onAktion) onAktion(z.k);
      else waehlen(z.k.id, 'einzeln');
    } else if (mehrfach && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a')
      onWahl?.(
        zeilen.filter((x) => !x.k.fest).map((x) => x.k.id),
        z.k.id,
      );
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const jetzt = Date.now();
      suche.current = { text: (jetzt - suche.current.zeit < 700 ? suche.current.text : '') + e.key.toLowerCase(), zeit: jetzt };
      const t = suche.current.text;
      // derselbe Buchstabe mehrmals: durch die Treffer weitergehen
      const gleich = [...t].every((c) => c === t[0]);
      const muster = gleich ? t[0] : t;
      const start = gleich ? i + 1 : i;
      const treffer = [...zeilen.slice(start), ...zeilen.slice(0, start)].find((x) => x.k.name.toLowerCase().startsWith(muster));
      fokussieren(treffer?.k.id);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const druecken = (e: ReactPointerEvent, z: Zeile<T>) => {
    if (!ziehen || e.button !== 0 || e.pointerType === 'touch' || ziehen.erlaubt?.(z.k) === false) return;
    if ((e.target as Element).closest('button, input, select, textarea, a[href]')) return;
    const quelle = z.k.id;
    let jetzt: { ziel: Zeile<T>; lage: AblageLage } | null = null;
    let aufklappen: { id: string; uhr: ReturnType<typeof setTimeout> } | null = null;
    const uhrAus = () => {
      if (aufklappen) clearTimeout(aufklappen.uhr);
      aufklappen = null;
    };
    abbrechen.current = zeigerZiehen(e, {
      beginn: () => setAblage({ quelle }),
      bewegen: (ev) => {
        const el = (document.elementFromPoint(ev.clientX, ev.clientY) as Element | null)?.closest<HTMLElement>('[data-knoten]');
        const stand = aktuelleZeilen.current;
        const ziel = el && ref.current?.contains(el) ? stand.find((x) => x.k.id === el.dataset.knoten) : undefined;
        jetzt = null;
        if (el && ziel) {
          const r = el.getBoundingClientRect();
          const anteil = r.height ? (ev.clientY - r.top) / r.height : 0.5;
          const rand = anteil < 0.5 ? 'davor' : 'danach';
          // Mitte: hinein; wo das nicht geht, zählt die nähere Kante
          const reihe: AblageLage[] = anteil > 0.25 && anteil < 0.75 ? ['hinein', rand] : [rand, 'hinein'];
          const lage = reihe.find((l) => darfAblegen(quelle, ziel, l));
          if (lage) jetzt = { ziel, lage };
        }
        // über einem geschlossenen Knoten verweilen: er öffnet sich
        const klappt = jetzt?.lage === 'hinein' && hatKinder(jetzt.ziel.k) && !aktuelleOffen.current.has(jetzt.ziel.k.id) ? jetzt.ziel.k.id : null;
        if (aufklappen?.id !== klappt) {
          uhrAus();
          if (klappt !== null) aufklappen = { id: klappt, uhr: setTimeout(() => onOffen(klappt, true), 700) };
        }
        setAblage({ quelle, ziel: jetzt?.ziel.k.id, lage: jetzt?.lage });
      },
      ende: (gezogen) => {
        uhrAus();
        abbrechen.current = null;
        setAblage(null);
        if (gezogen && jetzt) ziehen.ablegen(z.k, jetzt.ziel.k, jetzt.lage);
      },
    });
  };
  const aktuelleZeilen = useRef(zeilen);
  aktuelleZeilen.current = zeilen;
  const aktuelleOffen = useRef(offen);
  aktuelleOffen.current = offen;

  if (!zeilen.length) return <>{leer ?? null}</>;
  return (
    <div
      ref={ref}
      className={`baum${className ? ` ${className}` : ''}`}
      role="tree"
      aria-label={name}
      aria-multiselectable={mehrfach || undefined}
      onFocus={() => {
        hatFokus.current = true;
      }}
      onBlur={(e) => {
        // ohne neues Ziel kann auch die Zeile entfernt worden sein – dann holt der Effekt oben den Fokus zurück
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) hatFokus.current = false;
        else if (!e.relatedTarget && (e.target as Element).isConnected) hatFokus.current = false;
      }}
    >
      {zeilen.map((z) => {
        const { k } = z;
        const kinder = hatKinder(k);
        const auf = kinder && offen.has(k.id);
        const an = !!gewaehlt?.has(k.id);
        const ziehtHier = ablage?.quelle === k.id ? 'quelle' : ablage?.ziel === k.id ? ablage.lage : undefined;
        return (
          <div
            key={k.id}
            role="treeitem"
            aria-label={k.name}
            aria-level={z.ebene}
            aria-setsize={z.anzahl}
            aria-posinset={z.stelle}
            aria-expanded={kinder ? auf : undefined}
            aria-selected={onWahl && !k.fest ? an : undefined}
            tabIndex={k.id === aktuell ? 0 : -1}
            data-knoten={k.id}
            data-ziehen={ziehtHier}
            className={`baum-zeile${klasse?.(k) ? ` ${klasse(k)}` : ''}`}
            style={{ '--ebene': z.ebene - 1 } as CSSProperties}
            onFocus={(e) => e.target === e.currentTarget && setCursor(k.id)}
            onKeyDown={(e) => tasten(e, z)}
            onPointerDown={(e) => druecken(e, z)}
            onClick={(e) => {
              if ((e.target as Element).closest('button, input, select, textarea, a[href]')) return;
              setCursor(k.id);
              if (k.fest && kinder) onOffen(k.id, !auf);
              waehlen(k.id, e.shiftKey ? 'bereich' : e.ctrlKey || e.metaKey ? 'umschalten' : 'einzeln');
            }}
            onDoubleClick={(e) => !(e.target as Element).closest('button, input, select, textarea, a[href]') && onAktion?.(k)}
            onContextMenu={onMenue && ((e) => onMenue(e, k))}
          >
            {/* Pfeil nur für die Maus: mit der Tastatur öffnen → und ← */}
            <span
              className="baum-pfeil"
              aria-hidden="true"
              onClick={(e) => {
                if (!kinder) return;
                e.stopPropagation();
                setCursor(k.id);
                onOffen(k.id, !auf);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              {kinder && <Symbol name={auf ? 'pfeilUnten' : 'pfeilRechts'} />}
            </span>
            <span className="baum-inhalt">{zeile ? zeile(k, { offen: auf, gewaehlt: an }) : <span className="kuerzen">{k.name}</span>}</span>
            {aktionen && <span className="baum-aktionen">{aktionen(k)}</span>}
          </div>
        );
      })}
    </div>
  );
}
