import { LAGEPLAN_NUTZUNGEN } from '@core/lageplan';
import type { LageplanNutzung } from '@core/model';
import type { KuerzelZeile } from '@core/ui/KuerzelHilfe';
import type { MenuePunkt } from '@core/ui/Menue';
import type { SymbolName } from '@core/ui/Symbol';
import { Symbol } from '@core/ui/Symbol';
import type { LeistenEintrag } from '@core/ui/Werkzeugleiste';
import type { Werkzeug } from '../store';
import { useGrz } from '../store';

/** Werkzeuge und Tasten wie in QUADRIO. kurz: die zwei, drei wichtigsten Kürzel für die Fußzeile (alle: `KUERZEL`) */
export const WERKZEUGE: { id: Werkzeug; label: string; symbol: SymbolName; taste: string; kurz: string[]; titel: string }[] = [
  {
    id: 'auswahl',
    label: 'Auswählen',
    symbol: 'auswahl',
    taste: 'V',
    titel: 'Flächen auswählen, verschieben und ändern',
    kurz: ['Klicken: auswählen', 'Ziehen: verschieben', 'Entf: löschen'],
  },
  {
    id: 'polygon',
    label: 'Polygon',
    symbol: 'polygon',
    taste: 'P',
    titel: 'Fläche Punkt für Punkt zeichnen',
    kurz: ['Klicken: Punkt', 'Zahl: Länge eingeben', 'Enter: schließen'],
  },
  {
    id: 'rechteck',
    label: 'Rechteck',
    symbol: 'rechteck',
    taste: 'R',
    titel: 'Rechteck an der Gebäudeachse zeichnen',
    kurz: ['Klicken: erste Ecke', 'Zahl: Breite × Tiefe', 'Klicken: Gegenecke'],
  },
  {
    id: 'grenze',
    label: 'Grenze',
    symbol: 'grenze',
    taste: 'G',
    titel: 'Grundstücksgrenze (Flurstück) als Polygon zeichnen',
    kurz: ['Klicken: Punkt', 'Enter: schließen', 'Esc: abbrechen'],
  },
];

/** alle Tasten und Gesten des Lageplans (Übersicht hinter „?“ in der Fußzeile) */
export const KUERZEL: KuerzelZeile[] = [
  { tasten: 'V · P · R · G', text: 'Werkzeug: Auswählen · Polygon · Rechteck · Grenze' },
  { tasten: 'Klick', text: 'Auswählen: Fläche oder Kante eines Flurstücks wählen (Umschalt+Klick oder Umschalt+Rahmen: mehrere)' },
  { tasten: 'Strg+A', text: 'alle Flächen wählen' },
  { tasten: 'Tab · Umschalt+Tab', text: 'nächste · vorige Fläche' },
  { tasten: 'Pfeiltasten', text: 'Auswahl 1 cm verschieben (Umschalt: 10 cm)' },
  { tasten: 'Strg+C · Strg+V · Strg+D', text: 'kopieren · einfügen · duplizieren' },
  { tasten: 'Punkt ziehen · ◇ ziehen', text: 'Punkt ändern (Umschalt: entlang der Gebäudeachse) · Punkt einfügen' },
  { tasten: 'Entf', text: 'gewählte Flächen bzw. das gewählte Flurstück löschen' },
  { tasten: 'Rechtsklick (oder Kontextmenütaste)', text: 'Menü: Punkt löschen, Flächen kopieren, duplizieren, einfügen, löschen' },
  { tasten: 'Enter · Doppelklick · Startpunkt', text: 'Polygon bzw. Grenze schließen' },
  { tasten: 'Ziffern', text: 'beim Zeichnen: Länge und Winkel bzw. Breite und Tiefe eingeben, Enter übernimmt' },
  { tasten: 'Umschalt', text: 'beim Zeichnen: entlang der Gebäudeachse' },
  { tasten: 'Rücktaste', text: 'letzten Punkt löschen' },
  { tasten: 'Alt', text: 'Fang aus' },
  { tasten: 'Esc', text: 'Zeichnen abbrechen bzw. zurück zu „Auswählen“' },
  { tasten: 'Mausrad', text: 'zoomen' },
  { tasten: 'Mittlere Maustaste · Leertaste+Ziehen', text: 'Ausschnitt verschieben' },
  { tasten: 'F · Pos1', text: 'einpassen' },
  { tasten: '?', text: 'diese Übersicht' },
];

const zeichnetFlaeche = (w: Werkzeug) => w === 'polygon' || w === 'rechteck';

/** Werkzeuge des Lageplans; aus der 3D-Ansicht führt ein Klick zurück in den Plan */
export function Werkzeugknoepfe({ gesperrt }: { gesperrt?: string }) {
  const werkzeug = useGrz((s) => s.werkzeug);
  const imPlan = useGrz((s) => s.ansicht === 'plan') && !gesperrt;
  return (
    <div className="tb-werkzeuge" role="group" aria-label="Werkzeuge">
      {WERKZEUGE.map((w) => {
        const an = imPlan && werkzeug === w.id;
        return (
          <button
            key={w.id}
            className={an ? 'active' : undefined}
            aria-pressed={an}
            aria-label={w.label}
            disabled={!!gesperrt}
            title={gesperrt ?? `${w.titel} (${w.taste})`}
            onClick={() => useGrz.getState().setWerkzeug(w.id)}
          >
            <Symbol name={w.symbol} /> <span className="tb-text">{w.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const NUTZUNG_SPERRE = 'Erst Polygon oder Rechteck wählen';

/** Nutzung, mit der neue Flächen gezeichnet werden */
export function Nutzungswahl({ gesperrt }: { gesperrt?: string }) {
  const nutzung = useGrz((s) => s.nutzungVorlage);
  const zeichnet = useGrz((s) => s.ansicht === 'plan' && zeichnetFlaeche(s.werkzeug));
  const grund = gesperrt ?? (zeichnet ? undefined : NUTZUNG_SPERRE);
  return (
    <label className="lp-nutzung" title={grund ?? 'Nutzung neuer Flächen (Versiegelung passend vorbelegt)'}>
      <span className="muted small-text">Nutzung</span>
      <select aria-label="Nutzung neuer Flächen" value={nutzung} disabled={!!grund} onChange={(e) => useGrz.getState().setNutzungVorlage(e.target.value as LageplanNutzung)}>
        {LAGEPLAN_NUTZUNGEN.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Werkzeuge und Nutzung für die Werkzeugleiste; bei wenig Platz wandert die Nutzung ins Menü „Mehr“ */
export function useWerkzeugTeile(gesperrt?: string): LeistenEintrag[] {
  const nutzung = useGrz((s) => s.nutzungVorlage);
  const zeichnet = useGrz((s) => s.ansicht === 'plan' && zeichnetFlaeche(s.werkzeug));
  const grund = gesperrt ?? (zeichnet ? undefined : NUTZUNG_SPERRE);
  const menue: MenuePunkt = {
    text: 'Nutzung neuer Flächen',
    ...(grund ? { deaktiviert: true, hinweis: grund } : {}),
    unter: LAGEPLAN_NUTZUNGEN.map((x) => ({ text: x.label, gewaehlt: x.id === nutzung, aktion: () => useGrz.getState().setNutzungVorlage(x.id) })),
  };
  return [
    { id: 'werkzeuge', gruppe: true, inhalt: <Werkzeugknoepfe gesperrt={gesperrt} /> },
    { id: 'nutzung', rang: 2, inhalt: <Nutzungswahl gesperrt={gesperrt} />, menue },
  ];
}
