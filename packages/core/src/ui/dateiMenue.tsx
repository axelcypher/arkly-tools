import type { ReactNode } from 'react';
import { isTauri } from '../platform/files';
import { einstellungenPunkt } from './Einstellungen';
import type { MenuePunkt } from './Menue';
import { MenueKnopf } from './Menue';
import { Symbol } from './Symbol';
import type { LeistenEintrag } from './Werkzeugleiste';

/**
 * Datei-Menü und feste Teile der Kopfleiste (docs/design.md, „Kopf- und Werkzeugleisten“): in allen Apps dieselben
 * Namen, Symbole, Kürzel und dieselbe Reihenfolge. Die Kürzel selbst führt `useDateiKuerzel` aus.
 */

/** Tastenkürzel der Dateibefehle, wie sie angezeigt werden */
export const DATEI_TASTEN = {
  neu: 'Strg+N',
  oeffnen: 'Strg+O',
  speichern: 'Strg+S',
  speichernUnter: 'Strg+Umschalt+S',
  drucken: 'Strg+P',
  rueckgaengig: 'Strg+Z',
  wiederholen: 'Strg+Y',
} as const;

/** ein Dateibefehl der App; `gesperrt` = kurzer Grund („Erst Projekt öffnen“), steht neben dem Punkt */
export interface DateiBefehl {
  aktion: () => void;
  titel?: string;
  gesperrt?: string | null | false;
}

export interface DateiMenueOptionen {
  neu?: DateiBefehl;
  oeffnen?: DateiBefehl;
  /** nur in der Desktop-App gezeigt (im Browser lädt *Speichern* schon jedes Mal eine Datei herunter) */
  speichernUnter?: DateiBefehl;
  /** weitere Punkte zur Projektdatei (z. B. „Zuletzt geöffnet“, „Projektordner öffnen“), direkt nach „Speichern unter …“ */
  zusatz?: MenuePunkt[];
  /** eigene Punkte der App (Importe, Plan laden …), eigene Gruppe */
  eigene?: MenuePunkt[];
  /** Untermenü oder Punkt „Exportieren“ (siehe `exportUntermenue`) */
  exportieren?: MenuePunkt;
  drucken?: DateiBefehl;
  /** eine Dateiaktion läuft: alle Dateibefehle sind gesperrt */
  beschaeftigt?: boolean;
  /** Seite, auf der die Einstellungen aufgehen */
  einstellungenSeite?: string;
}

const GRUND_BESCHAEFTIGT = 'Vorgang läuft';

function befehl(b: DateiBefehl | undefined, fest: Exclude<MenuePunkt, { trenner: true }>, beschaeftigt: boolean): MenuePunkt[] {
  if (!b) return [];
  const grund = beschaeftigt ? GRUND_BESCHAEFTIGT : b.gesperrt;
  return [{ ...fest, titel: b.titel ?? fest.titel, aktion: b.aktion, ...(grund ? { deaktiviert: true, hinweis: grund } : {}) }];
}

/** Gruppen durch Trenner verbinden; leere entfallen */
const gruppiert = (gruppen: MenuePunkt[][]): MenuePunkt[] => gruppen.filter((g) => g.length).flatMap((g, i) => (i ? [{ trenner: true } as const, ...g] : g));

/**
 * Punkte des Menüs „Datei“ in fester Reihenfolge: Neu, Öffnen …, Speichern unter …, Zusatz | eigene Punkte |
 * Exportieren, Drucken … | Einstellungen …. Weggelassene Befehle erscheinen nicht. *Speichern* selbst steht als Knopf
 * daneben (`speichernTeil`).
 */
export function dateiMenue(o: DateiMenueOptionen): MenuePunkt[] {
  const b = !!o.beschaeftigt;
  return gruppiert([
    [
      ...befehl(o.neu, { text: 'Neu', symbol: 'datei', tasten: DATEI_TASTEN.neu, titel: 'Neues Projekt beginnen' }, b),
      ...befehl(o.oeffnen, { text: 'Öffnen …', symbol: 'ordnerOffen', tasten: DATEI_TASTEN.oeffnen, titel: 'Projektdatei öffnen' }, b),
      ...(isTauri()
        ? befehl(o.speichernUnter, { text: 'Speichern unter …', symbol: 'speichern', tasten: DATEI_TASTEN.speichernUnter, titel: 'Projekt unter anderem Namen oder an anderer Stelle speichern' }, b)
        : []),
      ...(o.zusatz ?? []),
    ],
    o.eigene ?? [],
    [
      ...(o.exportieren ? [o.exportieren] : []),
      ...befehl(o.drucken, { text: 'Drucken …', symbol: 'drucken', tasten: DATEI_TASTEN.drucken, titel: 'Druckansicht öffnen – auch zum Speichern als PDF' }, b),
    ],
    [einstellungenPunkt(o.einstellungenSeite)],
  ]);
}

/** Menüknopf „Datei“ – erster Eintrag der Kopfleiste; bleibt immer sichtbar */
export function dateiTeil(o: DateiMenueOptionen | (() => DateiMenueOptionen)): LeistenEintrag {
  return { id: 'datei', inhalt: <MenueKnopf punkte={() => dateiMenue(typeof o === 'function' ? o() : o)}>Datei</MenueKnopf> };
}

export interface SpeichernOptionen {
  /** ungespeicherte Änderungen: der Knopf ist hervorgehoben (`.ungespeichert`) und sagt es im Namen */
  geaendert: boolean;
  aktion: () => void;
  /** Grund, warum gerade nichts zu speichern ist; der Knopf ist dann gesperrt */
  gesperrt?: string | null | false;
  /** was gespeichert wird (Vorgabe „Projekt“) */
  gegenstand?: string;
  /** Gespeichert wird im Browser als Download (Vorgabe: außerhalb der Desktop-App) */
  herunterladen?: boolean;
  /** weitere Knöpfe derselben Gruppe (z. B. Exportieren) */
  danach?: ReactNode;
}

/** Knopf „Speichern“ der Kopfleiste (Strg+S), ohne Rang: bleibt immer sichtbar */
export function speichernTeil({ geaendert, aktion, gesperrt, gegenstand = 'Projekt', herunterladen = !isTauri(), danach }: SpeichernOptionen): LeistenEintrag {
  const was = herunterladen ? `${gegenstand} als Datei herunterladen` : `${gegenstand} speichern`;
  return {
    id: 'speichern',
    gruppe: true,
    inhalt: (
      <>
        <button
          className={geaendert ? 'ungespeichert' : undefined}
          disabled={!!gesperrt}
          onClick={aktion}
          aria-label={geaendert ? 'Speichern – ungespeicherte Änderungen' : 'Speichern'}
          title={gesperrt || `${was} (${DATEI_TASTEN.speichern})${geaendert ? ' – ungespeicherte Änderungen' : ''}`}
        >
          <Symbol name="speichern" /> <span className="tb-text">Speichern</span>
        </button>
        {danach}
      </>
    ),
  };
}

export interface VerlaufOptionen {
  zurueck: () => void;
  vor: () => void;
  kannZurueck: boolean;
  kannVor: boolean;
  /** letzter Schritt, z. B. „Raum gelöscht“ – steht im Tooltip */
  zurueckName?: string;
  vorName?: string;
}

/** Rückgängig und Wiederholen als Symbolknöpfe (Strg+Z, Strg+Y), ohne Rang: bleiben immer sichtbar */
export function verlaufTeil(o: VerlaufOptionen): LeistenEintrag {
  const titel = (text: string, name: string | undefined, tasten: string) => `${text}${name ? `: ${name}` : ''} (${tasten})`;
  return {
    id: 'verlauf',
    gruppe: true,
    inhalt: (
      <>
        <button className="icon" onClick={o.zurueck} disabled={!o.kannZurueck} title={titel('Rückgängig', o.zurueckName, DATEI_TASTEN.rueckgaengig)} aria-label="Rückgängig">
          <Symbol name="rueckgaengig" />
        </button>
        <button className="icon" onClick={o.vor} disabled={!o.kannVor} title={titel('Wiederholen', o.vorName, DATEI_TASTEN.wiederholen)} aria-label="Wiederholen">
          <Symbol name="wiederholen" />
        </button>
      </>
    ),
  };
}

/** laufender Vorgang bzw. Statustext in der Kopfleiste: kürzt sich mit „…“, voller Text im Tooltip */
export function statusTeil(text: string | null | undefined): LeistenEintrag[] {
  if (!text) return [];
  return [
    {
      id: 'status',
      kuerzbar: true,
      inhalt: (
        <span className="busy" role="status" title={text}>
          {text}
        </span>
      ),
    },
  ];
}
