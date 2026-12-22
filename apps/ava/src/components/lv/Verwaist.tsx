import { meldung } from '@core/ui/Rueckfrage';
import { gewerkOrdner, useAva } from '../../store';

/**
 * Dateien des Gewerks (mit dem offenen LV, auch wenn die Projektstruktur gerade nicht aktuell ist); null = noch nicht
 * gelesen. Auch LV-Dateien, die nur nicht in der LV-Liste stehen (z. B. im Archiv), gibt es noch.
 */
export function useVorhandeneLvs(): string[] | null {
  const projekt = useAva((s) => s.projekt);
  const lv = useAva((s) => s.lv);
  if (!projekt?.struktur || !lv) return null;
  const g = gewerkOrdner(projekt, lv.gewerk);
  return [...(g ? [...g.lvs, ...g.sonstige, ...g.auftrag, ...g.korrespondenz].map((d) => d.pfad) : []), lv.datei.pfad];
}

/** Hinweis auf Angaben einer verschwundenen LV-Datei mit Knopf zum Zuordnen; `belegt` = warum es gerade nicht geht */
export function VerwaistHinweis({ was, lv, umfang, belegt }: { was: string; lv: string; umfang?: string; belegt: string | null }) {
  const pfad = useAva((s) => s.lv!.datei.pfad);
  return (
    <div className="meldung warnung ava-aufmass-meldung ava-aufmass-vorschlag">
      <span>
        {was} zur LV-Datei „{lv}“, die es nicht mehr gibt (umbenannt oder verschoben?){umfang ? `: ${umfang}` : ''}
        {belegt ? ` – ${belegt}` : '.'}
      </span>
      <button
        type="button"
        className="small"
        disabled={!!belegt}
        title={belegt ?? `Dem LV „${pfad}“ zuordnen – mit Aufmaß, Vergabe und Nachträgen dieser Datei, soweit das LV noch keine hat`}
        onClick={() =>
          void useAva
            .getState()
            .lvAngabenZuordnen(lv)
            .catch((e) => meldung('Nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben.', e))
        }
      >
        Diesem LV zuordnen
      </button>
    </div>
  );
}
