import { Symbol } from './Symbol';
import type { MenuePunkt } from './Menue';
import { MenueKnopf } from './Menue';

/** Seitenbreite: der Zoom folgt der Breite der Ansicht */
export const ZOOM_BREITE = 0;
/** Stufen der Seitenansichten (1 = 100 %) */
export const ZOOM_STUFEN = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export const zoomText = (zoom: number): string => (zoom === ZOOM_BREITE ? 'Seitenbreite' : `${Math.round(zoom * 100)} %`);

/** nächste Stufe größer (+1) bzw. kleiner (−1); `ist` = tatsächlicher Maßstab, wenn „Seitenbreite“ gewählt ist */
export function zoomSchritt(zoom: number, richtung: 1 | -1, stufen: readonly number[] = ZOOM_STUFEN, ist = 1): number {
  const von = zoom === ZOOM_BREITE ? ist : zoom;
  const fest = stufen.filter((s) => s !== ZOOM_BREITE);
  if (richtung > 0) return fest.find((s) => s > von + 0.001) ?? fest[fest.length - 1];
  return [...fest].reverse().find((s) => s < von - 0.001) ?? fest[0];
}

/** Zoom als Menüpunkte (für „Mehr“ bzw. ein eigenes Menü) */
export function zoomPunkte(zoom: number, onZoom: (zoom: number) => void, stufen: readonly number[] = ZOOM_STUFEN, breite = true): MenuePunkt[] {
  return [...(breite ? [ZOOM_BREITE] : []), ...stufen.filter((s) => s !== ZOOM_BREITE)].map((s) => ({ text: zoomText(s), gewaehlt: s === zoom, aktion: () => onZoom(s) }));
}

/** Zoom einer Seitenansicht: kleiner, Wahl der Stufe, größer */
export function ZoomWahl({
  zoom,
  onZoom,
  stufen = ZOOM_STUFEN,
  breite = true,
  ist = 1,
}: {
  zoom: number;
  onZoom: (zoom: number) => void;
  stufen?: readonly number[];
  /** „Seitenbreite“ anbieten */ breite?: boolean;
  ist?: number;
}) {
  const kleiner = zoomSchritt(zoom, -1, stufen, ist);
  const groesser = zoomSchritt(zoom, 1, stufen, ist);
  const von = zoom === ZOOM_BREITE ? ist : zoom;
  return (
    <div className="zoomwahl" role="group" aria-label="Zoom">
      <button type="button" className="icon" aria-label="Verkleinern" title={`Verkleinern (${zoomText(kleiner)})`} disabled={kleiner >= von} onClick={() => onZoom(kleiner)}>
        <Symbol name="strich" />
      </button>
      <MenueKnopf punkte={() => zoomPunkte(zoom, onZoom, stufen, breite)} name="Zoom" ariaLabel={`Zoom: ${zoomText(zoom)}`} title="Zoomstufe wählen">
        {zoomText(zoom)}
      </MenueKnopf>
      <button type="button" className="icon" aria-label="Vergrößern" title={`Vergrößern (${zoomText(groesser)})`} disabled={groesser <= von} onClick={() => onZoom(groesser)}>
        <Symbol name="plus" />
      </button>
    </div>
  );
}
