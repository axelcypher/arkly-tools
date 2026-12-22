import { anzahl } from '@core/format';
import type { AblageOrdner } from '../ablage';
import { dateiArt } from '../ablage';
import type { Bereitschaft } from '../antrag';
import {
  antragsMuster,
  antragsNameFehler,
  aufnahmeVorschlag,
  BEREIT_TEXT,
  bereitschaft,
  eingereichtVon,
  entferntSeitEinreichung,
  istHilfsdatei,
  nameNachFormat,
  SCHEMA_VERALTET,
  seitEinreichung,
  standBezug,
  standFestgehaltenText,
} from '../antrag';
import { SPERR_HANDLUNG, aktiveFassung, antragSperre, antragsOrdner, artVonFassung, dokumentZu, namensschemaVon, projektCodes, reihenfolgeBueroVon, useAntrag, wechselLaeuft, zeilenFassung } from '../antragStore';
import { umbenennen } from '../dateiAktionen';
import { oeffnePfad } from '../dateisystem';
import { dateiArtVon, useFormulare } from '../store';
import { dateiMenue, SYMBOL } from './AblageBaum';
import { StatusPunkt } from './Antrag';
import { PLAN_ZUSTAND_KURZ, PLAN_ZUSTAND_TEXT } from '../plansatz';
import { zeitKurz, zeitLang } from '../zeit';
import type { MenuePunkt } from '@core/ui/Menue';
import { useMenueOffen, zeigeMenue, zeigeMenueAn } from '@core/ui/Menue';
import { Balken } from '@core/ui/Balken';
import { Leerzustand } from '@core/ui/Leerzustand';
import type { SymbolName } from '@core/ui/Symbol';
import { Symbol } from '@core/ui/Symbol';
import { useEffect, useRef, useState } from 'react';
import { UnterlagenVorschau } from './UnterlagenVorschau';
import { verbinde } from '@core/platform/pfade';

/** Alle Formulare des Projekts (ohne Archivordner) auf einmal als PDF exportieren – mit Fortschritt */
export function SammelExportKnopf({ mitText = false }: { mitText?: boolean }) {
  const laeuft = useAntrag((s) => s.sammelExport);
  const anzahl = useFormulare((s) => s.formulare.length);
  return (
    <button
      className={mitText ? 'small' : 'icon'}
      disabled={!!laeuft || !anzahl}
      aria-label={mitText ? undefined : 'Alle Formulare als PDF exportieren'}
      title="Alle Formulare des Projekts als PDF exportieren – Name und Ziel wie beim einzelnen Export (Formulare in _archiv bzw. archiv ausgenommen)"
      onClick={() => void useAntrag.getState().alleExportieren()}
    >
      <Symbol name="formular" />
      {mitText && (laeuft ? ` Export ${laeuft.fertig} von ${laeuft.gesamt} …` : ' Alle Formulare exportieren')}
      {!mitText && laeuft && (
        <span className="fo-sammel-zahl">
          {laeuft.fertig}/{laeuft.gesamt}
        </span>
      )}
    </button>
  );
}

/** Symbol des Zustands einer Datei im Antragsordner (offen: leerer Kreis – der Knopf selbst ist rund) */
const ZEICHEN: Record<Bereitschaft, SymbolName | null> = { bereit: 'haken', offen: null, name: 'warnung', geaendert: 'neuLaden' };

/**
 * Projektordner, Ansicht „Antrag“: nur die Dokumente im Ordner der aktiven Antragsfassung (z. B. TÖB/BAUA 2) mit
 * Vollständigkeit. „Bereit“ markiert man von Hand – nur Dateien im Namensformat `<Projektcode> <Antragsart> <JJMMTT> …`;
 * wird eine Datei danach geändert, gilt sie nicht mehr als bereit. Dazu die Dokumente des Antragsumfangs, die im
 * Antragsordner noch fehlen, und Quick-Add (+) für Dateien, die zu keinem Dokument des Antragsumfangs gehören.
 */
export function AntragsAblage({ ablage }: { ablage: AblageOrdner }) {
  const projekt = useFormulare((s) => s.projekt)!;
  useFormulare((s) => s.oap); // Projektcode der Projektdatei
  const offenPfad = useFormulare((s) => (s.haupt === 'datei' ? s.datei?.pfad : null));
  const dateien = useAntrag((s) => s.dateien);
  const lesefehler = useAntrag((s) => s.dateienLesefehler);
  const dokumente = useAntrag((s) => s.dokumente);
  const umfangDa = useAntrag((s) => !!s.projektdatei?.umfang);
  const fassung = useAntrag((s) => aktiveFassung(s, projekt));
  const ordner = useAntrag((s) => antragsOrdner(s, projekt));
  const bereitJeFassung = useAntrag((s) => s.projektdatei?.bereit);
  // eingereicht: „bereit“ bleibt, wie es ist (Knopf und Menü ausgegraut, mit Grund)
  const gesperrt = useAntrag((s) => !!antragSperre(s, projekt));
  // ein Antrag wird gerade geöffnet: „bereit“ so lange auch nicht (wie bei der Sperre, mit eigenem Grund)
  const wechsel = useAntrag((s) => !!wechselLaeuft(s, projekt));
  // Fassung der angezeigten Liste – „bereit“ gilt nur für sie
  const listeFassung = useAntrag((s) => zeilenFassung(s, projekt));
  // Antragsstand bei der Einreichung – er gilt nur, solange der Antrag als eingereicht gilt
  const stand = useAntrag((s) => {
    const a = s.projektdatei?.antraege?.[aktiveFassung(s, projekt)];
    return eingereichtVon(a) ? a?.stand : undefined;
  });
  // Bezug der Kennzeichen: „seit der Einreichung“ bzw. nach dem Neu-Festhalten „seit dem Festhalten“
  const bezug = standBezug(stand);
  const markiert = bereitJeFassung?.[fassung] ?? [];
  const { bereitUmschalten } = useAntrag.getState();
  const [vorschau, setVorschau] = useState<string | null | undefined>(undefined);
  const [alleEntfernt, setAlleEntfernt] = useState(false);
  // „Erneut versuchen“: läuft gerade bzw. Zeit des letzten vergeblichen Versuchs
  const [versuch, setVersuch] = useState<'laeuft' | number | null>(null);
  const erneutVersuchen = async () => {
    if (versuch === 'laeuft') return;
    setVersuch('laeuft');
    try {
      await useAntrag.getState().aktualisieren();
    } finally {
      setVersuch(useAntrag.getState().dateienLesefehler ? Date.now() : null);
    }
  };
  // wieder erreichbar (auch von selbst): die Zeit des letzten Versuchs gilt nicht mehr
  useEffect(() => {
    if (!lesefehler) setVersuch(null);
  }, [lesefehler]);
  // Ordner nicht lesbar und noch keine Liste von vorher: nichts zählen, nichts als fehlend melden
  const ohneListe = lesefehler && !dateien.length;
  const basis = verbinde(ablage.root, ablage.pfad);
  const codes = projektCodes(projekt);
  // Stellen von Projektcode, Antragsart und Datum nach dem Namensschema (der Projektdatei bzw. des Büros)
  const schema = useFormulare(namensschemaVon);
  const art = useAntrag((s) => artVonFassung(s, projekt, fassung));
  const reihenfolge = schema.reihenfolge;
  const reihenfolgeBuero = useFormulare(reihenfolgeBueroVon);

  const liste = dateien
    .filter((d) => !d.ordner && !istHilfsdatei(d.pfad))
    .sort((a, b) => a.pfad.localeCompare(b.pfad, 'de', { numeric: true, sensitivity: 'base' }))
    .map((d) => {
      const fehler = antragsNameFehler(d.pfad, { codes, art, reihenfolge, schema, reihenfolgeBuero });
      const m = markiert.find((b) => b.datei.toLowerCase() === d.pfad.toLowerCase());
      // zugehöriges Dokument: die verknüpfte bzw. gefundene Datei – bei einem Plansatz jede seiner Plandateien
      const dok = dokumentZu(dokumente, d.pfad);
      return { d, fehler, zustand: bereitschaft(d, m, fehler), dok, seit: seitEinreichung(d, stand, { schema, codes }) };
    });
  const seitNeu = liste.filter((x) => x.seit === 'neu').length;
  const seitGeaendert = liste.filter((x) => x.seit === 'geaendert').length;
  // eingereichte Dateien, die seitdem aus dem Ordner verschwunden sind (gelöscht oder verschoben) – beim Lesefehler aus
  // der zuletzt gelesenen Liste, ohne Liste gar nicht
  const entfernt = ohneListe
    ? []
    : entferntSeitEinreichung(
        liste.map((x) => x.d.pfad),
        stand,
      );
  const seitText = [seitNeu ? `${seitNeu} neu` : '', seitGeaendert ? `${seitGeaendert} geändert` : '', entfernt.length ? `${entfernt.length} entfernt` : ''].filter(Boolean).join(', ');
  const bereit = liste.filter((x) => x.zustand === 'bereit').length;
  // fehlt ganz: ein Dokument ohne Datei, ein Plansatz ohne einen einzigen Plan
  const fehlend = dokumente.filter((x) => x.status !== 'entfaellt' && (x.plansatz ? !x.plansatz.plaene.length : !x.datei));
  // Plansätze: fehlende Nummern und noch nicht verschobene Pläne einzeln
  const fehlendePlaene = dokumente.flatMap((x) =>
    x.status !== 'entfaellt' && x.plansatz ? x.plansatz.plaene.filter((p) => p.zustand === 'fehlt' || p.zustand === 'quelle').map((p) => ({ dok: x, p })) : [],
  );
  const vollstaendig = liste.length > 0 && bereit === liste.length && !fehlend.length && !fehlendePlaene.length;
  // Umbenennen: Kopf nach dem Namensschema vor die Bezeichnung, Vorhandenes übernehmen (antrag.ts)
  const vorschlag = (name: string, geaendert?: number) => nameNachFormat(name, { codes, art, datum: new Date(geaendert || Date.now()), reihenfolge, schema });
  const muster = antragsMuster(codes, art, reihenfolge);

  // „bereit“ aus dem Menü: für die Fassung der Liste beim Öffnen des Menüs
  const bereitAktion = (pfad: string) => {
    const fassung = zeilenFassung(useAntrag.getState(), projekt);
    return () => void bereitUmschalten(pfad, { fassung });
  };
  // Quick-Add: eine Datei ohne Dokument im Antragsumfang als neues aufnehmen bzw. mit einem fehlenden verknüpfen – für
  // die Fassung der Liste beim Öffnen des Menüs; eingereicht bzw. gerade geöffnet: gesperrt, mit Grund
  const sperrHinweis = gesperrt ? { hinweis: SPERR_HANDLUNG } : wechsel ? { hinweis: 'Antrag wird geöffnet' } : {};
  // verknüpfen lässt sich ein Dokument ohne Datei (ein Plansatz sammelt seine Pläne selbst)
  const ohneDatei = fehlend.filter((x) => !x.plansatz);
  const verknuepfenMitFehlendem = async (pfad: string, eintrag: { id: string; titel: string }, ansicht: string) => {
    const info = await useAntrag.getState().verknuepfen(eintrag.id, pfad, { ansicht, titel: eintrag.titel });
    // Rückmeldung wie beim Aufnehmen – nur, wenn die Verknüpfung jetzt so im Store steht
    const st = useAntrag.getState().projektdatei;
    if (info.geschrieben && useFormulare.getState().projekt === projekt && st?.ansicht === ansicht && st.umfang?.find((u) => u.id === eintrag.id)?.dateien?.[ansicht] === pfad)
      useFormulare.getState().setMeldung({ art: 'ok', text: `„${pfad}“ mit „${eintrag.titel}“ verknüpft.` });
  };
  const aufnehmenMenue = (pfad: string): MenuePunkt[] => {
    const ansicht = zeilenFassung(useAntrag.getState(), projekt);
    const { titel, nr } = aufnahmeVorschlag(pfad, { codes, reihenfolge });
    // Verb vorn: wird ein langer Titel gekürzt, bleibt lesbar, was geschieht (voller Text im Tooltip)
    const text = `Als neues Dokument aufnehmen: „${titel}“`;
    return [
      {
        text,
        titel: text,
        symbol: 'plus',
        deaktiviert: gesperrt || wechsel,
        ...sperrHinweis,
        aktion: () => void useAntrag.getState().dateiAufnehmen(pfad, { titel, nr, ansicht }),
      },
      ...(ohneDatei.length
        ? [
            {
              text: 'Mit fehlendem Dokument verknüpfen',
              symbol: 'link' as const,
              deaktiviert: gesperrt || wechsel,
              ...sperrHinweis,
              unter: ohneDatei.map((x) => ({ text: x.eintrag.titel, titel: x.eintrag.titel, aktion: () => void verknuepfenMitFehlendem(pfad, x.eintrag, ansicht) })),
            },
          ]
        : []),
    ];
  };
  const menue = (pfad: string, zustand: Bereitschaft, fehler: string | null, geaendert?: number, ohneDokument = false): MenuePunkt[] => [
    ...(ohneDokument ? [...aufnehmenMenue(pfad), { trenner: true as const }] : []),
    {
      // Befehl mit wechselndem Text, kein Umschalter: ohne Haken (der stünde im Menü für „an“)
      text: zustand === 'bereit' || zustand === 'geaendert' ? 'Nicht mehr bereit' : 'Als bereit markieren',
      deaktiviert: gesperrt || wechsel,
      ...(gesperrt ? { hinweis: SPERR_HANDLUNG } : wechsel ? { hinweis: 'Antrag wird geöffnet' } : fehler ? { hinweis: 'Namensformat passt nicht' } : {}),
      aktion: bereitAktion(pfad),
    },
    // nur, wenn der Vorschlag etwas ändert (fehlt bloß die Bezeichnung, ist er der Name selbst)
    ...(fehler && vorschlag(pfad, geaendert) !== pfad
      ? [
          {
            text: 'Umbenennen nach Namensformat …',
            symbol: 'stift' as const,
            aktion: () => void umbenennen(basis, `${ordner}/${pfad}`, vorschlag(pfad, geaendert), `Dateien im Antragsordner heißen „${muster} …“.`),
          },
        ]
      : []),
    { text: 'In der Vorschau durchblättern …', symbol: 'auge', aktion: () => setVorschau(pfad) },
    { trenner: true },
    ...dateiMenue(basis, `${ordner}/${pfad}`),
  ];

  return (
    <div className="fo-antrag-ablage">
      <p className="nav-ablage-name kuerzen" title={verbinde(basis, ordner)}>
        {ordner}
      </p>
      {lesefehler && (
        <p className="warning small-text fo-lesefehler">
          {/* nur der Text ist Statusmeldung, nicht der Knopf */}
          <span role="status">
            Ordner gerade nicht erreichbar (z. B. Netzlaufwerk nicht verbunden).
            {liste.length ? ' Angezeigt wird der zuletzt gelesene Stand; die' : ' Die'} Liste aktualisiert sich von selbst, sobald er wieder erreichbar ist.
            {typeof versuch === 'number' && ` Letzter Versuch ${new Date(versuch).toLocaleTimeString('de-DE')} – ohne Erfolg.`}
          </span>{' '}
          {/* aria-disabled statt disabled: der Fokus bleibt am Knopf, wenn man ihn per Tastatur auslöst */}
          <button className="small" aria-disabled={versuch === 'laeuft' || undefined} onClick={() => void erneutVersuchen()}>
            {versuch === 'laeuft' ? 'Wird versucht …' : 'Erneut versuchen'}
          </button>
        </p>
      )}
      {/* ohne lesbare Liste keine Zählung – „0 von 0 bereit · 2 fehlen“ wäre eine falsche Aussage */}
      {!ohneListe && (
        <div className={`fo-bereit-kopf${vollstaendig ? ' vollstaendig' : ''}`} role="group" aria-label="Vollständigkeit des Antragsordners">
          <span>
            <strong>
              {bereit} von {liste.length}
            </strong>{' '}
            bereit
            {umfangDa && fehlend.length + fehlendePlaene.length > 0 && ` · ${anzahl(fehlend.length + fehlendePlaene.length, 'fehlt', 'fehlen')}`}
          </span>
          <Balken wert={liste.length ? bereit / liste.length : 0} name="Bereite Dokumente" />
          {vollstaendig && <span className="fo-bereit-fertig">Alles bereit</span>}
        </div>
      )}
      {stand && (
        <p
          className={`fo-stand${seitText ? ' abweichend' : ''}`}
          role="status"
          title={entfernt.length ? `${bezug[0].toUpperCase()}${bezug.slice(1)} nicht mehr im Ordner:\n${entfernt.map((x) => x.pfad).join('\n')}` : undefined}
        >
          <Symbol name="schloss" /> Eingereicht am {stand.tag.split('-').reverse().join('.')} – {standFestgehaltenText(stand)}
          {lesefehler
            ? seitText
              ? ` · beim letzten Lesen: ${seitText} ${bezug} (Ordner gerade nicht erreichbar)`
              : ' · Vergleich mit dem Ordner gerade nicht möglich'
            : seitText
              ? ` · ${seitText} ${bezug}`
              : ' · seitdem unverändert'}
        </p>
      )}
      {stand && entfernt.length > 0 && (
        <ul className="fo-stand-entfernt" aria-label={`Entfernt ${bezug}`}>
          {/* bis zu drei Namen; mehr lassen sich aufklappen (alle auch im Tooltip der Summe) */}
          {(entfernt.length > 3 && !alleEntfernt ? entfernt.slice(0, 2) : entfernt).map((x) => (
            <li key={x.pfad}>
              <span className="marke warnung" title={`entfernt ${bezug}`}>
                entfernt
              </span>{' '}
              <span className="fo-stand-name">{x.pfad}</span>
            </li>
          ))}
          {entfernt.length > 3 && (
            <li>
              <button className="link small-text" aria-expanded={alleEntfernt} onClick={() => setAlleEntfernt(!alleEntfernt)}>
                {entfernt.length - 2} weitere – {alleEntfernt ? 'verbergen' : 'zeigen'}
              </button>
            </li>
          )}
        </ul>
      )}
      <div className="fo-bereit-knoepfe">
        <button className="small" disabled={!liste.length} title="Alle Antragsunterlagen groß ansehen und durchblättern (mit Zoom)" onClick={() => setVorschau(null)}>
          <Symbol name="auge" /> Ansehen …
        </button>
        <SammelExportKnopf mitText />
      </div>
      {vorschau !== undefined && <UnterlagenVorschau ablage={ablage} start={vorschau ?? undefined} onClose={() => setVorschau(undefined)} />}
      {!lesefehler && !liste.length && <Leerzustand klein>Im Ordner {ordner} liegen noch keine Dokumente.</Leerzustand>}
      <ul className="list fo-bereit-liste">
        {liste.map(({ d, fehler, zustand, dok, seit }) => (
          <li key={d.pfad} className={`fo-bereit-zeile ${zustand}${seit ? ` seit-${seit}` : ''}${offenPfad === `${ordner}/${d.pfad}` ? ' active' : ''}`}>
            <button
              className="fo-bereit-knopf"
              aria-pressed={zustand === 'bereit'}
              aria-label={`${d.pfad}: ${BEREIT_TEXT[zustand]}`}
              title={
                gesperrt
                  ? 'Der Antrag ist eingereicht und gesperrt – „bereit“ bleibt, wie es ist'
                  : wechsel
                    ? 'Der Antrag wird gerade geöffnet – gleich wieder möglich'
                    : fehler
                      ? `${BEREIT_TEXT.name}: ${fehler}`
                      : zustand === 'bereit'
                        ? 'Bereit – Klick hebt die Markierung auf'
                        : `${BEREIT_TEXT[zustand]} – Klick markiert als bereit`
              }
              disabled={!!fehler || gesperrt || wechsel}
              onClick={() => void bereitUmschalten(d.pfad, { fassung: listeFassung })}
            >
              {ZEICHEN[zustand] && <Symbol name={ZEICHEN[zustand]} />}
            </button>
            <button
              className="list-btn"
              aria-current={offenPfad === `${ordner}/${d.pfad}` || undefined}
              title={`${d.pfad}${dok ? ` – ${dok.eintrag.titel}` : umfangDa ? ' – nicht im Antragsumfang' : ''}${fehler ? `\n${fehler}` : ''}\n${zeitLang(d.geaendert)}`}
              onClick={() => dateiArtVon(d.pfad) && void useFormulare.getState().dateiAnsehen(basis, `${ordner}/${d.pfad}`)}
              onDoubleClick={() => void oeffnePfad(verbinde(basis, `${ordner}/${d.pfad}`)).catch(() => undefined)}
              onContextMenu={(e) => zeigeMenue(e, menue(d.pfad, zustand, fehler, d.geaendert, umfangDa && !dok), d.pfad)}
            >
              <span className={`fo-typ ${dateiArt(d.pfad)}`}>
                <Symbol name={SYMBOL[dateiArt(d.pfad)]} />
              </span>
              <span className="fo-bereit-name">
                {d.pfad}
                {(dok || fehler || umfangDa) && <span className="fo-bereit-unter">{fehler ? (fehler.startsWith(SCHEMA_VERALTET) ? 'Namensschema der Projektdatei veraltet – in ATLAS abgleichen' : 'Namensformat passt nicht') : dok ? dok.eintrag.titel : 'nicht im Antragsumfang'}</span>}
                {/* kurz – der Bezug („seit der Einreichung“ bzw. „seit dem Festhalten“) steht in der Zeile darüber, voll im Tooltip */}
                {seit && (
                  <span className="marke warnung fo-seit" title={`${seit === 'neu' ? 'neu' : 'geändert'} ${bezug}`}>
                    {seit === 'neu' ? 'neu' : 'geändert'}
                  </span>
                )}
              </span>
              {d.geaendert ? <span className="nav-zeit">{zeitKurz(d.geaendert)}</span> : null}
            </button>
            {umfangDa && !dok && (
              <AufnehmenKnopf
                name={d.pfad}
                title={
                  gesperrt
                    ? 'Der Antrag ist eingereicht und gesperrt – der Antragsumfang bleibt, wie er ist'
                    : wechsel
                      ? 'Der Antrag wird gerade geöffnet – gleich wieder möglich'
                      : `Nicht im Antragsumfang – als neues Dokument aufnehmen${ohneDatei.length ? ' oder mit einem fehlenden verknüpfen' : ''}`
                }
                disabled={gesperrt || wechsel}
                punkte={() => aufnehmenMenue(d.pfad)}
              />
            )}
            {/* Zeilen mit Dokument halten den Platz frei – so bleibt die Zeitspalte bündig */}
            {umfangDa && dok && <span className="fo-aufnehmen-platz" aria-hidden />}
          </li>
        ))}
      </ul>
      {umfangDa && !ohneListe && fehlend.length + fehlendePlaene.length > 0 && (
        <>
          <p className="fo-bereit-titel">Fehlt im Antragsordner</p>
          <ul className="fo-bereit-fehlt">
            {fehlend.map((x) => (
              <li key={x.eintrag.id} title={`${x.eintrag.titel}: noch keine Datei im Ordner ${ordner}`}>
                <StatusPunkt status={x.status === 'aktuell' ? 'offen' : x.status} />
                <span className="fo-bereit-name">{x.eintrag.titel}</span>
              </li>
            ))}
            {fehlendePlaene.map(({ dok, p }) => (
              <li key={`${dok.eintrag.id}|${p.schluessel}`} title={`${dok.eintrag.titel}: ${p.schluessel} – ${PLAN_ZUSTAND_TEXT[p.zustand]}`}>
                <StatusPunkt status={p.zustand === 'fehlt' ? 'unvollstaendig' : 'offen'} titel={PLAN_ZUSTAND_TEXT[p.zustand]} />
                <span className="fo-bereit-name">
                  {p.schluessel}
                  {p.bezeichnung ? ` ${p.bezeichnung}` : ''}
                  <span className="fo-bereit-unter">{PLAN_ZUSTAND_KURZ[p.zustand]}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Plus-Knopf einer Datei ohne Dokument: klappt das Menü „in den Antragsumfang aufnehmen“ auf und meldet, ob es offen ist */
function AufnehmenKnopf({ name, title, disabled, punkte }: { name: string; title: string; disabled: boolean; punkte: () => MenuePunkt[] }) {
  const ref = useRef<HTMLButtonElement>(null);
  const offen = useMenueOffen(ref);
  return (
    <button
      ref={ref}
      className="icon fo-aufnehmen"
      aria-haspopup="menu"
      aria-expanded={offen}
      aria-label={`${name} in den Antragsumfang aufnehmen`}
      title={title}
      disabled={disabled}
      onClick={(e) => zeigeMenueAn(e.currentTarget, punkte())}
    >
      <Symbol name="plus" />
    </button>
  );
}
