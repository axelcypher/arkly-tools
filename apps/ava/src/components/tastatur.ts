import type { KeyboardEvent } from 'react';

/**
 * Auswahlliste aus `ListenEintrag` per Tastatur (am `<ul className="list">`): ↑/↓ wechseln, Pos1/Ende springen an Anfang
 * und Ende; der Eintrag wird dabei gewählt. Enter und Leertaste bedient der Knopf selbst.
 */
export function listenTasten(e: KeyboardEvent<HTMLElement>) {
  const eintraege = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.list-btn')];
  const i = eintraege.indexOf(e.target as HTMLButtonElement);
  if (i < 0) return;
  const j = { ArrowDown: Math.min(eintraege.length - 1, i + 1), ArrowUp: Math.max(0, i - 1), Home: 0, End: eintraege.length - 1 }[e.key];
  if (j === undefined) return;
  e.preventDefault();
  if (j === i) return;
  eintraege[j].focus();
  eintraege[j].click();
}
