import { useId } from 'react';
import type { ReactNode } from 'react';

export interface AuswahlkartenOption<T extends string = string> {
  wert: T;
  titel: ReactNode;
  /** Erläuterung unter dem Titel, klein und gedämpft */
  text?: ReactNode;
  /** Grund der Sperre als Handlung („Erst …“, „Nur in der Desktop-App“): nicht wählbar, der Grund steht in der Karte */
  gesperrt?: string;
}

/**
 * Einfachauswahl aus wenigen, erklärungsbedürftigen Möglichkeiten: echte Optionsfelder als Karten (Pfeiltasten und
 * Tab-Stopp kommen vom Browser). `name` benennt die Gruppe für Vorleseprogramme („Ziel der Ausgabe“).
 */
export function Auswahlkarten<T extends string>({ name, wert, aendern, optionen }: { name: string; wert: T | null | undefined; aendern: (wert: T) => void; optionen: AuswahlkartenOption<T>[] }) {
  const id = useId();
  return (
    <div className="auswahlkarten" role="radiogroup" aria-label={name}>
      {optionen.map((o) => (
        <label key={o.wert} className={['auswahlkarte', o.wert === wert && 'gewaehlt', o.gesperrt && 'gesperrt'].filter(Boolean).join(' ')}>
          <input type="radio" name={id} value={o.wert} checked={o.wert === wert} disabled={!!o.gesperrt} onChange={() => aendern(o.wert)} />
          <span className="auswahlkarte-inhalt">
            <span className="auswahlkarte-titel">{o.titel}</span>
            {o.text != null && <span className="auswahlkarte-text">{o.text}</span>}
            {o.gesperrt && <span className="auswahlkarte-text">{o.gesperrt}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}
