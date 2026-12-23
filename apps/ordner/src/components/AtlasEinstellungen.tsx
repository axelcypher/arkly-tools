import { useEffect, useId, type ReactNode } from 'react';
import { create } from 'zustand';
import { PfadeVerweis, einstellungenEntwurfMelden, einstellungenStartseite, einstellungsSeiteAnmelden, useEinstellungenGesperrt, type SeitenEntwurf } from '@core/ui/Einstellungen';
import { useMails } from '../mail/mailStore';

/**
 * Seite „ATLAS“ im zentralen Einstellungsdialog (docs/design.md, „Einstellungen“): die eigenen Domains der Mailprüfung
 * (Bereich der Mails). Pfade und Benennung (Stammordner, Vorlagenordner, Projektnummer, Ordner- und Dateinamen, Kürzel
 * und Plannummern) stehen für alle Apps auf „Pfade und Benennung“; die Pflege der Vorlagen-Presets und der
 * Katasterpläne bleibt in ihren Ansichten. Änderungen gelten mit „Übernehmen“; im Notbetrieb gesperrt.
 */

export const ATLAS_SEITE = 'ordner';

interface Entwurf {
  /** eigene Domains als Text (Komma oder Leerzeichen getrennt) */
  domains?: string;
}

export const useAtlasEntwurf = create<{ entwurf: Entwurf }>(() => ({ entwurf: {} }));

/** eingegebene Domains als Liste – klein, ohne „@“, ohne Doppelte */
export const domainsAus = (text: string) => [
  ...new Set(
    text
      .split(/[,;\s]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean),
  ),
];

/** geänderte Domains; null = nichts geändert */
function domainsNeu(): string[] | null {
  const { domains } = useAtlasEntwurf.getState().entwurf;
  if (domains === undefined || domainsAus(domains).join(',') === useMails.getState().eigene.join(',')) return null;
  return domainsAus(domains);
}

export const ATLAS_ENTWURF: SeitenEntwurf = {
  geaendert: () => domainsNeu() !== null,
  uebernehmen: async () => {
    const domains = domainsNeu();
    if (domains) {
      // gewartet wird auf das Schreiben: scheitert es, bleibt der Entwurf stehen und der Dialog zeigt den Fehler
      await useMails.getState().setEigene(domains);
      const fehler = useMails.getState().fehler;
      if (fehler) throw new Error(fehler);
    }
    useAtlasEntwurf.setState({ entwurf: {} });
  },
  verwerfen: () => useAtlasEntwurf.setState({ entwurf: {} }),
};

/** Seite beim Start von ATLAS anmelden – „Datei → Einstellungen …“ öffnet dann auf ihr */
export function atlasSeiteAnmelden(): () => void {
  const abmelden = einstellungsSeiteAnmelden({
    id: ATLAS_SEITE,
    app: 'ordner',
    titel: 'ATLAS',
    text: 'Eigene Domains der Mailprüfung',
    symbol: 'stapel',
    inhalt: () => <AtlasSeite />,
    entwurf: ATLAS_ENTWURF,
  });
  einstellungenStartseite(ATLAS_SEITE);
  return abmelden;
}

const setzeEntwurf = (patch: Entwurf) => {
  useAtlasEntwurf.setState((s) => ({ entwurf: { ...s.entwurf, ...patch } }));
  einstellungenEntwurfMelden();
};

function Abschnitt({ titel, text, children }: { titel: string; text?: ReactNode; children: ReactNode }) {
  const kopfId = useId();
  return (
    <section className="einst-gruppe po-einst-gruppe" aria-labelledby={kopfId}>
      <h4 id={kopfId}>{titel}</h4>
      {text && <p className="muted small-text">{text}</p>}
      {children}
    </section>
  );
}

export function AtlasSeite() {
  const gesperrt = useEinstellungenGesperrt();
  const entwurf = useAtlasEntwurf((s) => s.entwurf);
  const eigene = useMails((s) => s.eigene);
  const geladen = useMails((s) => s.geladen);
  const mailFehler = useMails((s) => s.fehler);
  const domainsId = useId();
  // die eigenen Domains liegen im Bereich der Mails – einmal lesen, falls die Mailprüfung noch nicht offen war
  useEffect(() => {
    if (!useMails.getState().geladen) void useMails.getState().laden();
  }, []);
  const domains = entwurf.domains ?? eigene.join(', ');

  return (
    <>
      <h3>ATLAS</h3>
      <p className="einst-einleitung">Eigene Domains der Mailprüfung. Ordner, Dateinamen und Plannummern stehen für alle Apps auf „Pfade und Benennung“.</p>
      {/* im Notbetrieb sperrt das fieldset alle Felder und Knöpfe der Seite auf einmal */}
      <fieldset className="po-einst-seite" disabled={!!gesperrt} title={gesperrt ?? undefined}>
        <legend className="unsichtbar">Einstellungen von ATLAS</legend>
        <Abschnitt titel="Pfade und Benennung" text="Stammordner der Projekte, Vorlagenordner, Projektnummer, Name des Projektordners, Dateinamen der Pläne und der Vorlagen.">
          <PfadeVerweis fokus="projekt.stammordner" />
        </Abschnitt>

        <Abschnitt titel="Kürzel und Plannummern" text="Planphasen, Antragsarten und Stellen im Dateinamen – daran erkennen alle Apps die Pläne.">
          <PfadeVerweis fokus="plaene.namensschema" text="Kürzel und Plannummern …" />
        </Abschnitt>

        <Abschnitt titel="Eigene Domains" text="Daran erkennt die Mailprüfung, ob eine Mail von außen kam („von“) oder ins Büro hinaus ging („an“). Gilt fürs ganze Büro.">
          <label className="field" htmlFor={domainsId}>
            <span className="field-label">Domains</span>
            <input id={domainsId} value={domains} readOnly={!geladen} placeholder="z. B. architekten-beispiel.example" spellCheck={false} onChange={(e) => setzeEntwurf({ domains: e.target.value })} />
            {mailFehler ? (
              <span className="feld-meldung" role="alert">
                {mailFehler}
              </span>
            ) : (
              <span className="field-hint">{geladen ? 'Mehrere mit Komma getrennt; ohne „@“.' : 'Wird gelesen …'}</span>
            )}
          </label>
        </Abschnitt>

        <Abschnitt titel="Vorlagen und Katasterpläne">
          <p className="muted small-text">Zielordner und Dateinamen je Vorlage: „Einrichtung → Vorlagen“. Katasterpläne: „Einrichtung → Katasterpläne“.</p>
        </Abschnitt>
      </fieldset>
    </>
  );
}
