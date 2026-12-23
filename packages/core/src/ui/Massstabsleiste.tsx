import { zahlText } from '../format';

/** Maßstabsleiste in der Fußzeile der Zeichenkarte: runde Länge in m, Balken in Bildschirmpixeln */
export function Massstabsleiste({ laenge, breite }: { laenge: number; breite: number }) {
  const text = `${zahlText(laenge, 3, 0)} m`;
  return (
    <div className="massstab" role="img" aria-label={`Maßstab: ${text}`} data-laenge={laenge}>
      <div className="massstab-balken" style={{ width: breite }} />
      <span>{text}</span>
    </div>
  );
}
