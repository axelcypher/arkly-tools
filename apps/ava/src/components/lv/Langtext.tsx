import type { KeyboardEvent as TastenEreignis, ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Absatz, Formattext, Lauf } from '../../format/rtf';
import { EINZUG_MAX, EINZUG_STUFE, FARBEN, gleicheArt, gleicherText, laufNormal, neueErgaenzung } from '../../format/rtf';
import { xmlSauber } from '../../format/xmlText';
import { Symbol } from '@core/ui/Symbol';
import { entwurfSetzen, useEntwurfAufraeumen } from '../eingaben';

/**
 * Langtext bearbeiten – mit dem, was der Langtext-Editor von AVAPLAN kennt und die LV-Datei verlustfrei aufnimmt:
 * fett, kursiv, unterstrichen, Schriftfarbe, Einzug, Aufzählung, Nummerierung und Textergänzungen für den Bieter.
 * Tabellen, Hoch-/Tiefstellung und Schriftgrößen bietet AVAPLAN nicht – deshalb auch FABRIO nicht; „m²“ und „m³“
 * sind eigene Zeichen (Knöpfe ² und ³). Übernommen wird beim Verlassen des Felds (ein Schritt im Verlauf).
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>').replace(/\t/g, '&emsp;');

/** Farbe im Editor: <font color> wie execCommand('foreColor'); data-farbe hält den Index der Farbtabelle */
const farbeRgb = (index: number) => FARBEN.find((f) => f.index === index)?.rgb;

/** Farbangabe aus dem Editor (#rrggbb, #rgb oder rgb(r, g, b)) als Index der angebotenen Farben */
export function farbIndex(farbe: string | null | undefined): number | undefined {
  if (!farbe) return undefined;
  let hex = farbe.trim().toLowerCase();
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(hex);
  if (rgb) hex = '#' + rgb.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('');
  else if (/^#[0-9a-f]{3}$/.test(hex)) hex = '#' + [...hex.slice(1)].map((c) => c + c).join('');
  return FARBEN.find((f) => f.rgb === hex)?.index;
}

const ERGAENZUNG_TITEL = 'Bieterangabe (Textergänzung): Der Bieter trägt zwischen den Hochkommas ein.';

function laufHtml(l: Lauf): string {
  let t = esc(l.text);
  if (l.unterstrichen) t = `<u>${t}</u>`;
  if (l.kursiv) t = `<i>${t}</i>`;
  if (l.fett) t = `<b>${t}</b>`;
  if (l.farbe) t = `<font data-farbe="${l.farbe}"${farbeRgb(l.farbe) ? ` color="${farbeRgb(l.farbe)}"` : ''}>${t}</font>`;
  if (l.ergaenzung) t = `<mark class="ava-ergaenzung" data-ergaenzung="${esc(l.ergaenzung)}" title="${ERGAENZUNG_TITEL}">${t}</mark>`;
  return t;
}

const einzugAttr = (einzug: number | undefined) => (einzug ? ` data-einzug="${einzug}" style="margin-inline-start: ${(einzug / EINZUG_STUFE) * 2}em"` : '');

export function alsHtml(f: Formattext): string {
  let out = '';
  let liste: 'ul' | 'ol' | null = null;
  for (const a of f) {
    const art = a.liste === 'punkt' ? 'ul' : a.liste === 'nummer' ? 'ol' : null;
    if (liste && art !== liste) {
      out += `</${liste}>`;
      liste = null;
    }
    const inhalt = a.laeufe.map(laufHtml).join('') || '<br>';
    if (art) {
      if (!liste) {
        out += `<${art}>`;
        liste = art;
      }
      out += `<li>${inhalt}</li>`;
    } else out += `<p${einzugAttr(a.einzug)}${!a.laeufe.length && a.ergaenzung ? ` data-ergaenzung="${esc(a.ergaenzung)}"` : ''}>${inhalt}</p>`;
  }
  if (liste) out += `</${liste}>`;
  return out || '<p><br></p>';
}

type Art = Omit<Lauf, 'text'>;

/** Blockelemente im Editor: Absätze, Listen und Listeneinträge – alles andere ist Text bzw. Auszeichnung darin */
const BLOCK = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE']);

/**
 * HTML aus dem Editor zurück in Absätze. Der Editor des Browsers verschachtelt frei: Chrome setzt z. B. eine Liste in den
 * Absatz, in dem sie angelegt wurde (`<p><ol>…</ol></p>`), oder legt neue Zeilen als `<div>` an. Deshalb wird die Struktur
 * rekursiv gelesen – jedes Blockelement beginnt einen eigenen Absatz, Listeneinträge nehmen die Art ihrer Liste mit.
 */
export function ausHtml(wurzel: HTMLElement): Formattext {
  const absaetze: Absatz[] = [];
  /** Läufe des Absatzes, der gerade entsteht */
  let offen: Lauf[] = [];
  type Block = { el: HTMLElement; liste?: Absatz['liste']; einzug: number };
  const ausgeben = (b: Block, leerErlaubt: boolean) => {
    const out = offen;
    offen = [];
    // Zeilenumbruch am Ende (Platzhalter des Editors) entfällt
    while (out.length && out[out.length - 1].text === '\n') out.pop();
    if (!out.length && !leerErlaubt) return;
    const zusammen: Lauf[] = [];
    for (const l of out) {
      const v = zusammen[zusammen.length - 1];
      if (v && gleicheArt(v, l)) v.text += l.text;
      else zusammen.push({ ...l });
    }
    const ergaenzung = !zusammen.length ? b.el.dataset.ergaenzung : undefined;
    absaetze.push({ laeufe: zusammen, ...(b.liste ? { liste: b.liste } : {}), ...(!b.liste && b.einzug > 0 ? { einzug: b.einzug } : {}), ...(ergaenzung ? { ergaenzung } : {}) });
  };
  const lesen = (el: Node, art: Art, b: Block) => {
    for (const k of Array.from(el.childNodes)) {
      if (k.nodeType === 3) {
        let roh = xmlSauber(k.textContent ?? '');
        // Leerraum aus dem Quelltext (Leerzeichen, Zeilenumbrüche) vor oder zwischen Blöcken ist kein Inhalt; mitten im
        // Text zeigt der Browser einen Zeilenumbruch im Quelltext als Leerzeichen (umgebrochen wird mit <br> bzw. Absätzen)
        if (/^[ \n\r]*$/.test(roh)) {
          const danach = k.nextSibling;
          if (!offen.length || !danach || (danach instanceof HTMLElement && BLOCK.has(danach.tagName))) continue;
        }
        roh = roh.replace(/[\r\n]+/g, ' ');
        const t = roh.replace(/\u2003/g, '\t').replace(/\u00a0/g, ' ');
        if (t) offen.push(laufNormal({ text: t, ...art }));
        continue;
      }
      if (!(k instanceof HTMLElement)) continue;
      const tag = k.tagName;
      if (BLOCK.has(tag)) {
        // was bisher im umgebenden Block stand, wird ein eigener Absatz; danach der Block selbst
        ausgeben(b, false);
        const liste = tag === 'UL' ? 'punkt' : tag === 'OL' ? 'nummer' : b.liste;
        const einzug = tag === 'P' || tag === 'DIV' ? Math.min(EINZUG_MAX, Number(k.dataset.einzug) || 0) : b.einzug;
        const innen: Block = { el: k, liste: tag === 'UL' || tag === 'OL' || tag === 'LI' ? liste : b.liste, einzug };
        const vorher = absaetze.length;
        lesen(k, art, innen);
        // ein leerer Absatz mit Platzhalter (<p><br></p>) bleibt als Leerzeile; ganz leere Blöcke und Listen zeigt der
        // Browser nicht an, sie entfallen
        ausgeben(innen, absaetze.length === vorher && tag !== 'UL' && tag !== 'OL' && k.hasChildNodes());
        continue;
      }
      if (tag === 'BR') {
        offen.push(laufNormal({ text: '\n', ergaenzung: art.ergaenzung }));
        continue;
      }
      // leere Bieterangabe (nur das Lesezeichen) bleibt erhalten
      if (tag === 'MARK' && k.dataset.ergaenzung && !k.textContent) {
        offen.push({ text: '', ergaenzung: k.dataset.ergaenzung });
        continue;
      }
      lesen(k, artVon(k, art), b);
    }
  };
  const wurzelBlock: Block = { el: wurzel, einzug: 0 };
  lesen(wurzel, {}, wurzelBlock);
  ausgeben(wurzelBlock, false);
  // leere Schlussabsätze entfallen – außer sie tragen eine (leere) Bieterangabe
  const leer = (a: Absatz) => !a.ergaenzung && !a.laeufe.some((l) => l.text.trim() || l.ergaenzung);
  while (absaetze.length && leer(absaetze[absaetze.length - 1])) absaetze.pop();
  return absaetze;
}

/**
 * Auszeichnung eines Elements auf die geerbte anwenden. Der Editor hebt Formate auch mit Stilangaben auf (z. B. „nicht
 * fett“ als `<span style="font-weight: normal">` in `<b>`) und ändert beim Umfärben die Farbe am vorhandenen `<font>` –
 * deshalb zählt die tatsächliche Farbe vor data-farbe, das nur Farben ohne Bildschirmwert (nicht angeboten) hält.
 */
function artVon(k: HTMLElement, art: Art): Art {
  const tag = k.tagName;
  const s = k.style;
  const gewicht = s.fontWeight === 'bold' || s.fontWeight === 'bolder' ? 700 : s.fontWeight === 'normal' || s.fontWeight === 'lighter' ? 400 : Number(s.fontWeight) || 0;
  const linie = `${s.textDecoration} ${s.getPropertyValue('text-decoration-line')}`;
  const angabe = (k.getAttribute('color') || s.color).trim().toLowerCase();
  const farbangabe = angabe === 'inherit' || angabe === 'currentcolor' ? '' : angabe;
  const farbe = farbangabe ? farbIndex(farbangabe) : k.dataset.farbe ? Number(k.dataset.farbe) : undefined;
  return {
    fett: gewicht ? gewicht >= 600 : !!art.fett || tag === 'B' || tag === 'STRONG',
    kursiv: s.fontStyle ? s.fontStyle === 'italic' || s.fontStyle === 'oblique' : !!art.kursiv || tag === 'I' || tag === 'EM',
    // text-decoration erbt nicht, der Browser zeichnet die Unterstreichung des Vorfahren trotzdem – „none“ hebt sie nicht auf
    unterstrichen: !!art.unterstrichen || tag === 'U' || linie.includes('underline'),
    // eine Farbangabe, die keiner angebotenen Farbe entspricht (z. B. Schwarz), setzt auf Automatisch zurück
    farbe: farbangabe ? farbe : farbe || art.farbe,
    ergaenzung: (tag === 'MARK' && k.dataset.ergaenzung) || art.ergaenzung,
  };
}

/** Absätze (direkte Kinder der Fläche, keine Listen) im markierten Bereich */
function markierteAbsaetze(feld: HTMLElement): HTMLElement[] {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return [];
  const r = sel.getRangeAt(0);
  if (!feld.contains(r.commonAncestorContainer)) return [];
  const block = (n: Node | null): HTMLElement | null => {
    while (n && n.parentNode !== feld) n = n.parentNode;
    return n instanceof HTMLElement ? n : null;
  };
  // Auswahl direkt auf der Fläche (z. B. Strg+A): Grenzen über die Kinder an den Versätzen auflösen
  const von = r.startContainer === feld ? block(feld.childNodes[r.startOffset] ?? feld.lastChild) : block(r.startContainer);
  const bis = r.endContainer === feld ? block(feld.childNodes[Math.max(0, r.endOffset - 1)] ?? null) : block(r.endContainer);
  if (!von) return [];
  const out: HTMLElement[] = [];
  for (let n: Element | null = von; n; n = n.nextElementSibling) {
    if (n instanceof HTMLElement && n.tagName !== 'UL' && n.tagName !== 'OL') out.push(n);
    if (n === bis || !bis) break;
  }
  return out;
}

/** Einzug der markierten Absätze um eine Stufe ändern (Listen haben in AVAPLAN keinen eigenen Einzug) */
export function einzugAendern(feld: HTMLElement, richtung: 1 | -1): boolean {
  const absaetze = markierteAbsaetze(feld);
  // Chrome legt Listen auch in einen Absatz (<p><ol>…</ol></p>); Listen haben keinen Einzug, ein solcher Absatz bleibt daher
  // unverändert (sonst rückte die Liste im Feld ein und spränge beim Verlassen zurück)
  for (const p of absaetze.filter((a) => !a.querySelector('ul, ol'))) {
    const neu = Math.max(0, Math.min(EINZUG_MAX, (Number(p.dataset.einzug) || 0) + richtung * EINZUG_STUFE));
    if (neu) {
      p.dataset.einzug = String(neu);
      p.style.marginInlineStart = `${(neu / EINZUG_STUFE) * 2}em`;
    } else {
      delete p.dataset.einzug;
      p.style.removeProperty('margin-inline-start');
      if (!p.getAttribute('style')) p.removeAttribute('style');
    }
  }
  return absaetze.length > 0;
}

/**
 * Textergänzung für den Bieter wie in AVAPLAN: Beschriftung, die Lücke zwischen Hochkommas und der Hinweis – jedes Mal
 * mit eigener Kennung, damit zwei Bieterangaben nebeneinander getrennt bleiben
 */
export const bieterangabeHtml = (kennung = neueErgaenzung()) =>
  `<mark class="ava-ergaenzung" data-ergaenzung="${esc(kennung)}" title="${ERGAENZUNG_TITEL}">Hersteller / Typ:<br>'..................................................'<br>vom Bieter einzutragen</mark>&nbsp;`;

/** Tabulator an der Schreibmarke einfügen – im Editor als Geviertleerzeichen (alsHtml/ausHtml wandeln es in \t) */
function tabulatorEinfuegen(feld: HTMLElement) {
  // insertText hält den Rückgängig-Stapel des Editors (Strg+Z im Feld); ohne den Befehl über die Auswahl
  if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, '\u2003')) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  if (!feld.contains(r.commonAncestorContainer)) return;
  r.deleteContents();
  const t = document.createTextNode('\u2003');
  r.insertNode(t);
  r.setStartAfter(t);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
}

/**
 * Knopf der Formatleiste: hält die Schreibmarke im Feld (mousedown ohne Fokuswechsel). `name` nur, wenn der sichtbare
 * Inhalt kein Text ist bzw. ergänzt wird – sonst gilt der sichtbare Text als Name (Sprachsteuerung).
 */
function Knopf({ titel, name, aktiv, onClick, children }: { titel: string; name?: string; aktiv?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button className="small" onMouseDown={(e) => e.preventDefault()} onClick={onClick} title={titel} aria-label={name} aria-pressed={aktiv === undefined ? undefined : aktiv}>
      {children}
    </button>
  );
}

export function Langtext({
  wert,
  onChange,
  nurLesen = false,
  zurueck = 'zur Tabelle',
}: {
  wert: Formattext;
  onChange: (f: Formattext) => void;
  nurLesen?: boolean;
  /** wohin das zweite Esc führt – für den Hinweis unter dem Feld (im Dialog z. B. „zur Liste“) */
  zurueck?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const zuletzt = useRef<Formattext>(wert);
  // begonnene Eingabe zählt als ungespeicherte LV-Änderung (●), auch solange die Schreibmarke im Feld steht
  const fokus = useRef(false);
  useEntwurfAufraeumen(fokus);
  /** nach Esc: Tab springt wieder zum nächsten Feld (bis zur nächsten Taste bzw. bis zum Verlassen) – „Esc, dann Tab“ */
  const tabFrei = useRef(false);
  const [tabFreiSichtbar, setTabFreiSichtbar] = useState(false);
  const tabFreiSetzen = (frei: boolean) => {
    tabFrei.current = frei;
    setTabFreiSichtbar(frei);
  };
  const hinweisId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el || document.activeElement === el) return;
    el.innerHTML = alsHtml(wert);
    zuletzt.current = wert;
  }, [wert]);
  const uebernehmen = () => {
    fokus.current = false;
    tabFreiSetzen(false);
    entwurfSetzen(false);
    const el = ref.current;
    if (!el) return;
    const neu = ausHtml(el);
    if (!gleicherText(neu, zuletzt.current)) {
      zuletzt.current = neu;
      onChange(neu);
    }
  };
  const [zustand, setZustand] = useState<Record<string, boolean>>({});
  /** Zustand der Formatknöpfe (aria-pressed) an der Schreibmarke */
  const zustandLesen = () => {
    if (typeof document.queryCommandState !== 'function') return;
    const z: Record<string, boolean> = {};
    for (const b of ['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList']) {
      try {
        z[b] = document.queryCommandState(b);
      } catch {
        z[b] = false;
      }
    }
    setZustand(z);
  };
  /** nach einer Änderung ohne input-Ereignis (Einzug, Ersatzwege): begonnene Eingabe melden */
  const geaendert = () => ref.current && entwurfSetzen(!gleicherText(ausHtml(ref.current), zuletzt.current));
  const befehl = (b: string, wert?: string) => {
    ref.current?.focus();
    if (typeof document.execCommand === 'function') document.execCommand(b, false, wert);
    zustandLesen();
    geaendert();
  };
  /** Formatleiste als eine Station der Tab-Folge: ←/→, Pos1/Ende wechseln den Knopf (roving tabindex) */
  const leiste = useRef<HTMLDivElement>(null);
  const knoepfe = () => Array.from(leiste.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
  const leisteFokus = (ziel: HTMLButtonElement | undefined) => {
    if (!ziel) return;
    for (const k of knoepfe()) k.tabIndex = k === ziel ? 0 : -1;
    ziel.focus();
  };
  useEffect(() => {
    knoepfe().forEach((k, i) => (k.tabIndex = i === 0 ? 0 : -1));
  }, [nurLesen]);
  const leisteTaste = (e: TastenEreignis) => {
    const alle = knoepfe();
    const i = alle.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const ziel = e.key === 'ArrowRight' ? alle[(i + 1) % alle.length] : e.key === 'ArrowLeft' ? alle[(i - 1 + alle.length) % alle.length] : e.key === 'Home' ? alle[0] : e.key === 'End' ? alle[alle.length - 1] : undefined;
    if (!ziel) return;
    e.preventDefault();
    leisteFokus(ziel);
  };
  const einzug = (richtung: 1 | -1) => {
    ref.current?.focus();
    if (ref.current && einzugAendern(ref.current, richtung)) geaendert();
  };
  return (
    <>
      <div className="ava-langtext">
        {!nurLesen && (
          <div ref={leiste} className="ava-langtext-leiste" role="toolbar" aria-label="Format" onKeyDown={leisteTaste}>
            <div className="ava-langtext-gruppe" role="group" aria-label="Schrift">
              <Knopf titel="Fett (Strg+B)" name="Fett" aktiv={!!zustand.bold} onClick={() => befehl('bold')}>
                <b>F</b>
              </Knopf>
              <Knopf titel="Kursiv (Strg+I)" name="Kursiv" aktiv={!!zustand.italic} onClick={() => befehl('italic')}>
                <i>K</i>
              </Knopf>
              <Knopf titel="Unterstrichen (Strg+U)" name="Unterstrichen" aktiv={!!zustand.underline} onClick={() => befehl('underline')}>
                <u>U</u>
              </Knopf>
              {FARBEN.map((f) => (
                <Knopf key={f.index} titel={`Schriftfarbe ${f.name}`} name={`Schriftfarbe ${f.name}`} onClick={() => befehl('foreColor', f.rgb)}>
                  <span className={`ava-farbmuster ava-farbe-${f.index}`} aria-hidden="true">
                    A
                  </span>
                </Knopf>
              ))}
              <Knopf titel="Formatierung entfernen: fett, kursiv, unterstrichen und Farbe zurücksetzen" onClick={() => befehl('removeFormat')}>
                Ohne Format
              </Knopf>
            </div>
            <div className="ava-langtext-gruppe" role="group" aria-label="Absatz">
              <Knopf titel="Aufzählung" aktiv={!!zustand.insertUnorderedList} onClick={() => befehl('insertUnorderedList')}>
                • Liste
              </Knopf>
              <Knopf titel="Nummerierung" aktiv={!!zustand.insertOrderedList} onClick={() => befehl('insertOrderedList')}>
                1. Liste
              </Knopf>
              <Knopf titel="Einzug verkleinern" name="Einzug verkleinern" onClick={() => einzug(-1)}>
                <Symbol name="ausruecken" />
              </Knopf>
              <Knopf titel="Einzug vergrößern" name="Einzug vergrößern" onClick={() => einzug(1)}>
                <Symbol name="einruecken" />
              </Knopf>
            </div>
            <div className="ava-langtext-gruppe" role="group" aria-label="Einfügen">
              <Knopf titel="Hochgestellte Zwei einfügen (m²)" name="Zeichen ² einfügen" onClick={() => befehl('insertText', '²')}>
                ²
              </Knopf>
              <Knopf titel="Hochgestellte Drei einfügen (m³)" name="Zeichen ³ einfügen" onClick={() => befehl('insertText', '³')}>
                ³
              </Knopf>
              <Knopf titel="Bieterangabe einfügen: Textergänzung, in die der Bieter Hersteller, Typ o. Ä. einträgt" name="Bieterangabe einfügen" onClick={() => befehl('insertHTML', bieterangabeHtml())}>
                Bieterangabe
              </Knopf>
            </div>
          </div>
        )}
        <div
          ref={ref}
          className="ava-langtext-flaeche"
          role="textbox"
          aria-multiline="true"
          aria-label="Langtext"
          aria-describedby={nurLesen ? undefined : hinweisId}
          aria-readonly={nurLesen || undefined}
          onKeyUp={zustandLesen}
          onMouseUp={zustandLesen}
          contentEditable={!nurLesen}
          suppressContentEditableWarning
          spellCheck
          lang="de"
          onFocus={() => (fokus.current = true)}
          onInput={() => ref.current && entwurfSetzen(!gleicherText(ausHtml(ref.current), zuletzt.current))}
          onBlur={uebernehmen}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              // zweistufig: erstes Esc gibt Tab frei (weiter zum nächsten Feld), zweites verlässt das Feld (zurück zur Tabelle)
              if (nurLesen || tabFrei.current) ref.current?.blur();
              else {
                e.preventDefault();
                tabFreiSetzen(true);
              }
            } else if (e.key === 'Tab') {
              // Tab setzt einen Tabulator (wie in der LV-Datei); Umschalt+Tab und Tab nach Esc wechseln das Feld
              if (!nurLesen && !tabFrei.current && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.nativeEvent.isComposing && ref.current) {
                e.preventDefault();
                tabulatorEinfuegen(ref.current);
                // für den Ersatzweg ohne insertText (der löst selbst kein input aus)
                geaendert();
              }
            } else if (tabFrei.current && !['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(e.key)) tabFreiSetzen(false);
          }}
        />
      </div>
      {/* unter dem Kasten (als Geschwister in .field); zeigt, was Tab gerade tut */}
      {!nurLesen && (
        <span id={hinweisId} className="field-hint" aria-live="polite">
          {tabFreiSichtbar ? `Tab: weiter zum nächsten Feld. Esc: zurück ${zurueck}.` : `Tab setzt einen Tabulator. Zum nächsten Feld: Esc, dann Tab. Zurück ${zurueck}: zweimal Esc.`}
        </span>
      )}
    </>
  );
}
