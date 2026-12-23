import { hinweisDa, imHinweisStapel, schliesseHinweis, zeigeHinweis } from './Hinweis';

const ID = 'gespeichert';
/** so lange steht „Gespeichert“ ohne weitere Eingabe */
export const GESPEICHERT_MS = 4000;

/** Umschalttasten für sich allein sind noch keine Eingabe */
const UMSCHALTTASTEN: readonly string[] = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn'];

/** beendet die laufende Befristung (Uhr und Beobachter); null = keine */
let ende: (() => void) | null = null;

/**
 * Rückmeldung nach ausdrücklichem „Speichern“ bzw. „Speichern unter …“, in allen Apps gleich (docs/design.md, „Meldungen
 * im Inhalt“). Erst aufrufen, wenn wirklich geschrieben ist; nicht beim automatischen Speichern, nicht nach Abbruch oder
 * Fehler. `text` nur, wenn „Gespeichert“ nicht reicht („Gespeichert – keine Änderungen“). Eine neue Meldung ersetzt die alte.
 *
 * Als einziger Hinweis befristet: Er schließt nach `GESPEICHERT_MS` (angehalten, solange Maus oder Fokus auf den Hinweisen
 * liegt) und sofort bei der nächsten Eingabe außerhalb – danach stimmt „Gespeichert“ womöglich nicht mehr, und er
 * verdeckt keine Knöpfe.
 */
export function gespeichertMelden(text = 'Gespeichert'): void {
  ende?.();
  zeigeHinweis({ id: ID, art: 'ok', text });
  befristen();
}

function befristen() {
  let rest = GESPEICHERT_MS;
  let seit = 0;
  let uhr: ReturnType<typeof setTimeout> | undefined;
  let maus = false;

  const schliessen = () => {
    ende?.();
    schliesseHinweis(ID);
  };
  const anhalten = () => {
    if (uhr === undefined) return;
    clearTimeout(uhr);
    uhr = undefined;
    rest = Math.max(0, rest - (Date.now() - seit));
  };
  const laufen = () => {
    if (uhr !== undefined) return;
    seit = Date.now();
    uhr = setTimeout(schliessen, rest);
  };
  const pruefen = () => {
    // von Hand oder von der App geschlossen: nichts mehr zu befristen
    if (!hinweisDa(ID)) ende?.();
    else if (maus || imHinweisStapel(document.activeElement)) anhalten();
    else laufen();
  };
  const zeiger = (e: Event) => {
    // „out“ ohne neues Ziel: Die Maus hat das Fenster verlassen
    maus = imHinweisStapel(e.type === 'pointerout' ? (e as PointerEvent).relatedTarget : e.target);
    pruefen();
  };
  const eingabe = (e: Event) => {
    // im Stapel nicht: Dort verschöbe das Schließen die Knöpfe der übrigen Hinweise unter der Maus
    if (imHinweisStapel(e.target)) return;
    if (e instanceof KeyboardEvent) {
      // gehaltene Tasten (Strg+S) sind keine neue Eingabe; F6 führt in den Hinweis
      if (e.repeat || UMSCHALTTASTEN.includes(e.key) || (e.key === 'F6' && !e.ctrlKey && !e.altKey && !e.metaKey)) return;
    }
    schliessen();
  };

  // Erfassungsphase: vor den Apps, die Ereignisse anhalten
  const beobachter: [string, (e: Event) => void][] = [
    ['pointerover', zeiger],
    ['pointerout', zeiger],
    ['focusin', pruefen],
    ['focusout', pruefen],
    ['pointerdown', eingabe],
    ['keydown', eingabe],
  ];
  const fenster = window;
  ende = () => {
    ende = null;
    clearTimeout(uhr);
    for (const [art, f] of beobachter) fenster.removeEventListener(art, f, true);
  };
  for (const [art, f] of beobachter) fenster.addEventListener(art, f, true);
  pruefen();
}
