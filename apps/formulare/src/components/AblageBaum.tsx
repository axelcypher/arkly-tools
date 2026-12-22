import { useMemo, useState } from 'react';
import type { BaumKnoten } from '@core/ui/Baum';
import { Baum } from '@core/ui/Baum';
import { Leerzustand } from '@core/ui/Leerzustand';
import type { AblageOrdner } from '../ablage';
import { dateiArt, ebenenSchluessel, nachReihenfolge, sichtbarkeit } from '../ablage';
import { istHilfsdatei } from '../antrag';
import { oeffnePfad } from '../dateisystem';
import { dateiArtVon, dateiSchluessel, useFormulare } from '../store';
import { SPERR_HANDLUNG, aktiveFassung, antragsOrdner, antragSperre, useAntrag, wechselLaeuft } from '../antragStore';
import { duplizieren, einfuegen, loeschen, ordnerNeu, umbenennen, useDateiAktionen, verknuepfen } from '../dateiAktionen';
import type { MenuePunkt } from '@core/ui/Menue';
import { zeigeMenue } from '@core/ui/Menue';
import type { SymbolName } from '@core/ui/Symbol';
import { Symbol } from '@core/ui/Symbol';
import { zeitKurz, zeitLang } from '../zeit';
import { useNeuesDokument } from '../neuesDokument';
import { geklappt, useOrdnerInhalt } from './ordnerInhalt';
import { Ungespeichert } from './Ungespeichert';
import { verbinde } from '@core/platform/pfade';

export const SYMBOL: Record<ReturnType<typeof dateiArt>, SymbolName> = {
  pdf: 'datei',
  berechnung: 'tabelle',
  tabelle: 'tabelle',
  text: 'datei',
  plan: 'datei',
  bild: 'bild',
  formular: 'formular',
  sonst: 'datei',
};

/** Kontextmenü einer Datei im Projektordner */
export function dateiMenue(basis: string, pfad: string): MenuePunkt[] {
  const st = useAntrag.getState();
  const projekt = useFormulare.getState().projekt;
  const umfang = st.projektdatei?.umfang ?? [];
  const imAntrag = !!projekt && pfad.slice(0, pfad.lastIndexOf('/')).toLowerCase() === antragsOrdner(st, projekt).toLowerCase();
  const name = pfad.split('/').pop() ?? pfad;
  return [
    ...(dateiArtVon(pfad) ? [{ text: 'Ansehen', symbol: 'datei' as const, aktion: () => void useFormulare.getState().dateiAnsehen(basis, pfad) }] : []),
    { text: 'Mit Programm öffnen', symbol: 'extern', aktion: () => void oeffnePfad(verbinde(basis, pfad)).catch(() => undefined) },
    { text: 'Ordner öffnen', symbol: 'ordnerOffen', aktion: () => void oeffnePfad(verbinde(basis, pfad.slice(0, Math.max(0, pfad.lastIndexOf('/'))) || '.')).catch(() => undefined) },
    { trenner: true },
    { text: 'Kopieren', symbol: 'kopie', hinweis: 'zum Einfügen in einen Ordner', aktion: () => useDateiAktionen.getState().merken({ basis, pfad }) },
    { text: 'Duplizieren', symbol: 'kopie', aktion: () => void duplizieren(basis, pfad) },
    { text: 'Umbenennen …', symbol: 'stift', aktion: () => void umbenennen(basis, pfad) },
    ...(umfang.length && projekt
      ? [
          { trenner: true as const },
          {
            text: imAntrag ? 'Mit Antragsdokument verknüpfen' : `In ${aktiveFassung(st, projekt)} kopieren und verknüpfen`,
            symbol: 'link' as const,
            // eingereicht bzw. gerade geöffnet: gesperrt (wie die übrigen Änderungen am Antrag), mit Grund
            deaktiviert: !!antragSperre(st, projekt) || !!wechselLaeuft(st, projekt),
            ...(antragSperre(st, projekt) ? { hinweis: SPERR_HANDLUNG } : wechselLaeuft(st, projekt) ? { hinweis: 'Antrag wird geöffnet' } : {}),
            unter: umfang.map((u) => ({
              text: u.titel,
              // Einfachauswahl: das Dokument, mit dem diese Datei schon verknüpft ist
              gewaehlt: imAntrag && u.dateien?.[aktiveFassung(st, projekt)]?.toLowerCase() === name.toLowerCase(),
              // die Fassung des Menütexts („In BAUA 2 …“) – verknüpft wird nur für sie
              aktion: () => void verknuepfen(basis, pfad, u.id, { fassung: aktiveFassung(st, projekt), titel: u.titel }),
            })),
          },
        ]
      : []),
    { trenner: true },
    { text: 'Pfad kopieren', symbol: 'kopie', aktion: () => void navigator.clipboard?.writeText(verbinde(basis, pfad)) },
    { trenner: true },
    { text: 'Löschen …', symbol: 'muell', gefahr: true, aktion: () => void loeschen(basis, pfad) },
  ];
}

/** Kontextmenü eines Ordners im Projektordner */
function ordnerMenue(basis: string, pfad: string): MenuePunkt[] {
  const z = useDateiAktionen.getState().ablage;
  const gemerkt = !!useFormulare.getState().ordnerReihenfolge[ebenenSchluessel(pfad.slice(0, Math.max(0, pfad.lastIndexOf('/'))))];
  return [
    {
      text: z ? `„${z.pfad.split('/').pop()}“ einfügen` : 'Einfügen',
      symbol: 'einfuegen',
      deaktiviert: !z || z.basis !== basis,
      ...(!z ? { hinweis: 'Erst eine Datei kopieren' } : z.basis !== basis ? { hinweis: 'Erst eine Datei aus diesem Projekt kopieren' } : {}),
      aktion: () => void einfuegen(basis, pfad),
    },
    { text: 'Neuer Ordner …', symbol: 'plus', aktion: () => void ordnerNeu(basis, pfad) },
    { text: 'Neues Dokument aus Vorlage …', symbol: 'plus', titel: 'Word oder Excel aus dem Vorlagenordner, mit den Projektdaten gefüllt', aktion: () => useNeuesDokument.getState().oeffnen(pfad) },
    { trenner: true },
    {
      text: 'Reihenfolge dieser Ebene zurücksetzen',
      hinweis: gemerkt ? 'alphabetisch' : 'Schon alphabetisch',
      deaktiviert: !gemerkt,
      aktion: () => useFormulare.getState().ordnerReihenfolgeSetzen(ebenenSchluessel(pfad.slice(0, Math.max(0, pfad.lastIndexOf('/')))), []),
    },
    { text: 'Ordner öffnen', symbol: 'ordnerOffen', aktion: () => void oeffnePfad(verbinde(basis, pfad)).catch(() => undefined) },
    { text: 'Pfad kopieren', symbol: 'kopie', aktion: () => void navigator.clipboard?.writeText(verbinde(basis, pfad)) },
  ];
}

/** Was eine Zeile des Baums zeigt; `ebene` = Ordner, in dem sie liegt */
type Zeile = { art: 'ordner' | 'datei'; name: string; ebene: string; geaendert?: number } | { art: 'fehler'; name: string; ebene: string };

const oeffne = (basis: string, pfad: string) => void oeffnePfad(verbinde(basis, pfad)).catch(() => undefined);

/**
 * Der echte Projektordner auf dem Server, beschränkt auf die ausgewählten Pfade. Ordner werden erst beim
 * Aufklappen gelesen; ein Klick auf eine Datei zeigt sie in der App, ein Doppelklick öffnet sie mit ihrem Programm,
 * Rechtsklick zeigt die Dateibefehle. Die Reihenfolge der Ordner einer Ebene lässt sich per Ziehen ändern (Alt+↑/↓ mit
 * der Tastatur) – gemerkt je Ebene, für alle Projekte.
 */
export function AblageBaum({ ordner, auswahl }: { ordner: AblageOrdner; auswahl: string[] }) {
  const basis = verbinde(ordner.root, ordner.pfad);
  const gezeigt = useFormulare((s) => (s.haupt === 'datei' && s.datei?.root === basis ? s.datei.pfad : null));
  const entwuerfe = useFormulare((s) => s.dateiEntwuerfe);
  const reihen = useFormulare((s) => s.ordnerReihenfolge);
  const stand = useDateiAktionen((s) => s.stand);
  const ordnerStand = useFormulare((s) => s.ordnerStand);
  const { dateiAnsehen, ordnerReihenfolgeSetzen } = useFormulare.getState();
  const [offen, setOffen] = useState<ReadonlySet<string>>(() => new Set());
  const inhalt = useOrdnerInhalt(basis, offen, `${stand}|${ordnerStand}`);

  const knoten = useMemo(() => {
    const ebene = (rel: string, ganz: boolean): BaumKnoten<Zeile>[] | undefined => {
      const liste = inhalt.get(rel);
      if (!liste) return undefined;
      if (!Array.isArray(liste)) return [{ id: `${rel}/\n`, name: `Nicht lesbar: ${liste.fehler}`, fest: true, daten: { art: 'fehler', name: liste.fehler, ebene: rel } }];
      return (
        nachReihenfolge(liste, reihen[ebenenSchluessel(rel)])
          // Besitzerdateien von Office (~$…), Sperrdateien von LibreOffice und Systemdateien sind nur vorübergehend da
          .filter((e) => !istHilfsdatei(e.pfad))
          .map((e) => ({ e, pfad: rel ? `${rel}/${e.pfad}` : e.pfad }))
          .map((x) => ({ ...x, s: ganz ? ('ganz' as const) : sichtbarkeit(x.pfad, auswahl) }))
          // Dateien nur, wenn ihr Ordner ganz ausgewählt ist (oder sie selbst)
          .filter((x) => x.s === 'ganz' || (x.s === 'teil' && x.e.ordner))
          .map(({ e, pfad, s }) =>
            e.ordner
              ? { id: pfad, name: e.pfad, fest: true, nachladbar: true, kinder: ebene(pfad, s === 'ganz'), daten: { art: 'ordner', name: e.pfad, ebene: rel } }
              : { id: pfad, name: e.pfad, daten: { art: 'datei', name: e.pfad, ebene: rel, geaendert: e.geaendert } },
          )
      );
    };
    return ebene('', false);
  }, [inhalt, reihen, auswahl]);

  /** Ordner vor bzw. nach einen anderen derselben Ebene stellen – nicht sichtbare behalten ihren Platz dahinter */
  const verschieben = (quelle: Zeile, ziel: Zeile, danach: boolean) => {
    const liste = inhalt.get(quelle.ebene);
    if (!Array.isArray(liste)) return;
    const reihe = reihen[ebenenSchluessel(quelle.ebene)];
    const namen = nachReihenfolge(liste, reihe)
      .filter((e) => e.ordner && !istHilfsdatei(e.pfad))
      .map((e) => e.pfad);
    const neu = namen.filter((n) => n !== quelle.name);
    neu.splice(neu.indexOf(ziel.name) + (danach ? 1 : 0), 0, quelle.name);
    if (neu.join('\n') === namen.join('\n')) return;
    const rest = (reihe ?? []).filter((n) => !neu.some((x) => x.toLowerCase() === n));
    ordnerReihenfolgeSetzen(ebenenSchluessel(quelle.ebene), [...neu, ...rest]);
  };
  const ansehen = (k: BaumKnoten<Zeile>) => k.daten?.art === 'datei' && dateiArtVon(k.name) && void dateiAnsehen(basis, k.id);

  if (!knoten) return <p className="muted small-text">Ordner wird gelesen …</p>;
  return (
    <Baum<Zeile>
      name="Projektordner"
      className="fo-ablage-baum"
      knoten={knoten}
      offen={offen}
      onOffen={(id, auf) => setOffen((o) => geklappt(o, id, auf))}
      gewaehlt={gezeigt === null ? undefined : new Set([gezeigt])}
      onWahl={(_, id) => {
        if (dateiArtVon(id)) void dateiAnsehen(basis, id);
      }}
      // Doppelklick: im Programm öffnen; Enter bleibt wie ein Klick
      onAktion={(k) => k.daten?.art === 'datei' && oeffne(basis, k.id)}
      onTaste={(e, k) => {
        if (e.altKey || (e.key !== 'Enter' && !(e.key === ' ' && k.daten?.art === 'ordner'))) return false;
        if (k.daten?.art === 'ordner') setOffen((o) => geklappt(o, k.id, !o.has(k.id)));
        else ansehen(k);
        return true;
      }}
      onMenue={(e, k) => k.daten?.art !== 'fehler' && zeigeMenue(e, k.daten?.art === 'ordner' ? ordnerMenue(basis, k.id) : dateiMenue(basis, k.id), k.name)}
      ziehen={{
        erlaubt: (k) => k.daten?.art === 'ordner',
        ziel: (q, z, lage) => lage !== 'hinein' && z.daten?.art === 'ordner' && z.daten.ebene === q.daten?.ebene,
        ablegen: (q, z, lage) => verschieben(q.daten!, z.daten!, lage === 'danach'),
      }}
      zeile={(k, { offen: auf }) => {
        const d = k.daten!;
        if (d.art === 'fehler') return <span className="fo-ablage-fehler">{k.name}</span>;
        if (d.art === 'ordner')
          return (
            <>
              <span className="fo-typ ordner">
                <Symbol name={auf ? 'ordnerOffen' : 'ordner'} />
              </span>
              <span className="kuerzen" title={`${k.name} – ziehen ändert die Reihenfolge (Alt+↑/↓)`}>
                {k.name}
              </span>
            </>
          );
        return (
          <>
            <span className={`fo-typ ${dateiArt(k.name)}`}>
              <Symbol name={SYMBOL[dateiArt(k.name)]} />
            </span>
            <span
              className="kuerzen"
              title={`${dateiArtVon(k.name) ? `${k.name} – Klick: hier ansehen, Doppelklick: im Programm öffnen` : `${k.name} – Doppelklick öffnet`}\n${zeitLang(d.geaendert)}`}
            >
              {k.name}
            </span>
            {dateiSchluessel({ root: basis, pfad: k.id }) in entwuerfe && <Ungespeichert />}
            {d.geaendert ? <span className="nav-zeit">{zeitKurz(d.geaendert)}</span> : null}
          </>
        );
      }}
      aktionen={(k) =>
        k.daten?.art === 'ordner' && (
          <button className="icon fo-ablage-oeffnen" title="Ordner öffnen" aria-label={`Ordner „${k.name}“ öffnen`} onClick={() => oeffne(basis, k.id)}>
            <Symbol name="ordnerOffen" />
          </button>
        )
      }
      leer={<Leerzustand klein>Keine ausgewählten Ordner gefunden.</Leerzustand>}
    />
  );
}
