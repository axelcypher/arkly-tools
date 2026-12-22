/** Abschnitt eines Verteilungsbalkens; `art` färbt nach Bedeutung, `farbe` mit eigener Farbe (Nutzungsart) */
export interface BalkenTeil {
  wert: number;
  name: string;
  art?: 'ok' | 'warnung' | 'fehler' | 'neutral';
  farbe?: string;
}

const prozent = (n: number) => `${Math.round(n * 100)} %`;

/**
 * Balken: Fortschritt (`wert` von 0 bis 1) oder Verteilung (`teile`). Ohne `wert` und `teile` läuft er unbestimmt.
 * `name` beschreibt ihn für Screenreader; die Zahl gehört zusätzlich als Text daneben – Farbe allein trägt nichts.
 */
export function Balken({ wert, teile, name, title }: { wert?: number; teile?: BalkenTeil[]; name: string; title?: string }) {
  if (teile) {
    const summe = teile.reduce((n, t) => n + Math.max(0, t.wert), 0);
    const text = `${name}: ${teile.map((t) => `${t.name} ${t.wert}`).join(', ')}`;
    return (
      <div className="balken" role="img" aria-label={text} title={title ?? text}>
        {summe > 0 && teile.map((t) => t.wert > 0 && <span key={t.name} className={t.art} style={{ width: `${(t.wert / summe) * 100}%`, background: t.farbe }} />)}
      </div>
    );
  }
  const w = wert === undefined || !Number.isFinite(wert) ? undefined : Math.min(1, Math.max(0, wert));
  return (
    <div
      className={`balken${w === undefined ? ' unbestimmt' : ''}`}
      role="progressbar"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={w === undefined ? undefined : Math.round(w * 100)}
      aria-valuetext={w === undefined ? undefined : prozent(w)}
      title={title}
    >
      <span style={w === undefined ? undefined : { width: `${w * 100}%` }} />
    </div>
  );
}
