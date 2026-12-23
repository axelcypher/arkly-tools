import { useEffect, useState } from 'react';
import type { Eintrag } from '../dateisystem';
import { useFormulare } from '../store';
import { verbinde } from '@core/platform/pfade';

/** Inhalt eines Ordners: seine Einträge oder warum er sich nicht lesen lässt */
export type OrdnerInhalt = Eintrag[] | { fehler: string };

const gleich = (a: OrdnerInhalt | undefined, b: OrdnerInhalt) =>
  !!a &&
  (Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((e, i) => e.pfad === b[i].pfad && e.ordner === b[i].ordner && e.geaendert === b[i].geaendert)
    : JSON.stringify(a) === JSON.stringify(b));

/**
 * Ordner unter `basis` lesen, sobald sie im Baum offen sind (`''` = die Basis selbst, sie wird immer gelesen). Ändert
 * sich `stand`, werden die offenen neu gelesen; bis dahin – und solange ein Ordner geschlossen ist – bleibt der letzte
 * Inhalt stehen.
 */
export function useOrdnerInhalt(basis: string, offen: ReadonlySet<string>, stand = ''): ReadonlyMap<string, OrdnerInhalt> {
  const ds = useFormulare((s) => s.ds);
  const [inhalt, setInhalt] = useState<{ basis: string; ordner: ReadonlyMap<string, OrdnerInhalt> }>({ basis, ordner: new Map() });
  const zuLesen = ['', ...offen].filter((o, i, alle) => alle.indexOf(o) === i).join('\n');
  useEffect(() => {
    if (!ds) return;
    let aktiv = true;
    const merken = (rel: string, neu: OrdnerInhalt) => {
      if (!aktiv) return;
      setInhalt((alt) => {
        const ordner = alt.basis === basis ? alt.ordner : new Map<string, OrdnerInhalt>();
        // nur bei einer Änderung neu zeichnen (wird regelmäßig abgeglichen)
        return alt.basis === basis && gleich(ordner.get(rel), neu) ? alt : { basis, ordner: new Map(ordner).set(rel, neu) };
      });
    };
    for (const rel of zuLesen.split('\n'))
      ds.liste(rel ? verbinde(basis, rel) : basis, 1).then(
        (e) => merken(rel, e),
        (e: unknown) => merken(rel, { fehler: e instanceof Error ? e.message : String(e) }),
      );
    return () => {
      aktiv = false;
    };
  }, [ds, basis, zuLesen, stand]);
  return inhalt.basis === basis ? inhalt.ordner : LEER;
}

const LEER: ReadonlyMap<string, OrdnerInhalt> = new Map();

/** Ordner auf- bzw. zuklappen (für `Baum.onOffen`) */
export const geklappt = (offen: ReadonlySet<string>, id: string, auf: boolean): Set<string> => {
  const neu = new Set(offen);
  if (auf) neu.add(id);
  else neu.delete(id);
  return neu;
};
