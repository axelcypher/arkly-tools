import type { RefObject } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { MenuePunkt } from '@core/ui/Menue';
import { useMenueOffen, zeigeMenueAn } from '@core/ui/Menue';
import { dateiTeil, speichernTeil } from '@core/ui/dateiMenue';
import { datumZeit } from '@core/datum';
import { anzahl } from '@core/format';
import { MarkenKnopf } from '@core/ui/Marke';
import { Symbol } from '@core/ui/Symbol';
import type { LeistenTeil } from '@core/ui/Werkzeugleiste';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { isTauri } from '@core/platform/files';
import type { Pruefstand } from '../pruefung';
import { aktuelleLage } from '../pruefung';
import { heute, useBaurecht } from '../store';
import { aufzaehlen, datum, EBENE_TEXT } from './Ampel';

const MODUL_TEXT = { land: 'Landesmodul', kreis: 'Kreismodul', gemeinde: 'Gemeindemodul' } as const;

/** Marke der Module (Gemeinde, Lage, fehlende Ebene): einzeln in der Leiste oder gesammelt in einem Menü */
interface KopfMarke {
  text: string;
  art: 'fehler' | 'warnung';
  titel: string;
  aktion?: () => void;
  gesperrt?: boolean;
}

/** 0: alle Marken einzeln, 1: Warnungen zum Rechtsstand gesammelt, 2: auch die Marken zu Gemeinde und Lage */
type MarkenStufe = 0 | 1 | 2;
const STUFEN = ['br-marken-0', 'br-marken-1', 'br-marken-2'];

/**
 * Lag der Fokus in einer Markengruppe, die der Stufenwechsel verbirgt, auf ihr Gegenstück setzen (sonst fiele er auf die
 * Seite): einzelne Marken ↔ Sammelmarke; die Warnungen zum Rechtsstand sind einzeln keine Knöpfe – dann „Mehr“ (dasselbe Menü)
 */
function fokusNachStufe(leiste: HTMLElement, gruppe: HTMLElement, stufe: MarkenStufe) {
  const ziel =
    stufe === 2 && gruppe.matches('.br-marken-einzeln')
      ? '.br-marken-gesammelt button'
      : stufe !== 2 && gruppe.matches('.br-marken-gesammelt')
        ? '.br-marken-einzeln > :is(button:not(:disabled), [tabindex])'
        : stufe === 0 && gruppe.matches('.br-warnungen-gesammelt')
          ? '.werkzeugleiste-mehr > button'
          : null;
  const aktiv = document.activeElement;
  // inzwischen steht der Fokus woanders: dort lassen
  if (ziel && (!aktiv || aktiv === document.body || gruppe.contains(aktiv))) leiste.querySelector<HTMLElement>(ziel)?.focus();
}

/**
 * Wie weit die Marken zusammengefasst werden – nach dem Platz, nicht nach einer festen Breite: Stufe 0, wenn alles
 * ungekürzt passt; Stufe 1, wenn es mit gesammelten Warnungen, gekürzten Texten und den Einträgen mit Rang im Menü passt
 * (dann bleibt „Speichern“ beschriftet); sonst 2. Gemessen wird am Element selbst, im selben Takt und ohne dass gezeichnet
 * wird; das Ergebnis hängt nur von Inhalt und Breite ab, nicht von der gerade gezeigten Stufe.
 */
function useMarkenStufe(anker: RefObject<HTMLElement | null>, inhalt: string): MarkenStufe {
  const [stufe, setStufe] = useState<MarkenStufe>(0);
  /** Markengruppe mit dem Fokus bei der letzten Messung – gemerkt, bevor etwas verborgen wird */
  const fokusGruppe = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const leiste = anker.current?.closest<HTMLElement>('.br-kopf');
    if (!leiste) return;
    const messen = () => {
      const fokus = document.activeElement?.closest<HTMLElement>('.br-kopf-marken') ?? null;
      fokusGruppe.current = fokus && leiste.contains(fokus) ? fokus : null;
      const klasse = leiste.className;
      const teile = [...leiste.querySelectorAll<HTMLElement>(':scope > [data-eintrag], :scope > .werkzeugleiste-mehr')];
      const versteckt = teile.map((t) => t.hidden);
      const passt = (s: MarkenStufe, voll: boolean) => {
        leiste.className = [...klasse.split(' ').filter((k) => k !== 'kompakt' && !STUFEN.includes(k)), STUFEN[s], ...(voll ? ['br-misst-voll'] : [])].join(' ');
        for (const t of teile) t.hidden = !voll && MIT_RANG.includes(t.dataset.eintrag ?? '');
        return leiste.scrollWidth <= leiste.clientWidth;
      };
      const neu: MarkenStufe = passt(0, true) ? 0 : passt(1, false) ? 1 : 2;
      leiste.className = klasse;
      teile.forEach((t, i) => (t.hidden = versteckt[i]));
      setStufe(neu);
    };
    messen();
    // Breite der Leiste und später geladene Schrift; die Einträge selbst ändern sich mit `inhalt`
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(messen) : null;
    ro?.observe(leiste);
    let da = true;
    void document.fonts?.ready.then(() => da && messen());
    return () => {
      da = false;
      ro?.disconnect();
    };
  }, [anker, inhalt]);
  useLayoutEffect(() => {
    const leiste = anker.current?.closest<HTMLElement>('.br-kopf');
    if (leiste && fokusGruppe.current) fokusNachStufe(leiste, fokusGruppe.current, stufe);
  }, [anker, stufe]);
  return stufe;
}

/** Einträge, die bei Platzmangel ins Menü „Mehr“ wandern (`rang`) */
const MIT_RANG = ['antrag', 'zusammenhaenge'];

/**
 * Kopfleiste (Werkzeugleiste, design.md „Kopf- und Werkzeugleisten“): links „Datei“ und „Speichern“, dann Antrag, Einreichung,
 * Module und Rechtsstand mit ihren Marken, rechts der Hauptknopf „Prüfprotokoll …“, zuletzt „Mehr“ mit den seltenen
 * Befehlen „Lage abfragen“ und „Rechtsstand prüfen“ (Desktop). Reicht die Breite nicht, werden zuerst die Warnungen zum
 * Rechtsstand zu einer Sammelmarke (öffnet dasselbe Menü), dann kürzen sich Module und Rechtsstand, „Zusammenhänge …“ und
 * die Wahl des Antrags wandern ins Menü, zuletzt werden auch die Marken zu Gemeinde und Lage eine (`useMarkenStufe`).
 */
export function Kopf({
  stand,
  geaendert,
  onNeu,
  onOeffnen,
  onSpeichern,
  onSpeichernUnter,
  onRechtsstand,
  onVerbindung,
  onLage,
  onProtokoll,
  onAntrag,
  lageLaeuft,
}: {
  stand: Pruefstand;
  /** ungespeicherte Änderungen, auch eine begonnene Eingabe */
  geaendert: boolean;
  onNeu: () => void;
  onOeffnen: () => void;
  onSpeichern: () => void;
  onSpeichernUnter: () => void;
  onRechtsstand: () => void;
  /** „Verbindung prüfen …“: Dialog mit Erreichbarkeit, Zertifikat und Proxy je Rechtsquelle */
  onVerbindung: () => void;
  onLage: () => void;
  onProtokoll: () => void;
  onAntrag: (antrag: string) => void;
  lageLaeuft: boolean;
}) {
  const antrag = useBaurecht((s) => s.antrag);
  const antraege = useBaurecht((s) => s.antraege);
  const einreichung = useBaurecht((s) => s.pruefung.einreichung);
  const laedt = useBaurecht((s) => s.laedt);
  const paket = useBaurecht((s) => s.paket);
  const paketMeldung = useBaurecht((s) => s.paketMeldung);
  const ablageFehler = useBaurecht((s) => s.ablageFehler);
  const normen = stand.auswertung.normen.filter((n) => n.def.quelle.art !== 'verweis');
  const fehler = normen.filter((n) => n.fehler).length;
  const textGeaendert = stand.auswertung.paragrafen.filter((p) => p.geaendert.length || p.ueberholt).length;
  const kuenftig = normen.filter((n) => n.kuenftige?.length).length;
  // Rechtsstand: der älteste Stand der aktiven Normen (nicht die Uhrzeit des letzten Laufs)
  const zeiten = normen
    .map((n) => n.geprueft)
    .filter((x): x is string => !!x)
    .sort();
  const nie = normen.length - zeiten.length;
  const ags = stand.auswertung.fakten['lage.ags'];
  const agsVorschlag = ags?.sicherheit === 'hinweis' && !ags.bestaetigt && !ags.widerspruch;
  const agsWiderspruch = !!ags?.widerspruch;
  // die Gemeinde zuerst: kürzt sich die Zeile, fällt der Bund weg, nicht die Gemeinde
  const moduleText = [...stand.module]
    .reverse()
    .map((m) => m.name)
    .join(' · ');
  const desktop = isTauri();
  const ungeprueft = desktop && !laedt.length && !zeiten.length;
  // „nie geprüft“ nur, wenn ein Teil geprüft ist – sonst sagt „Rechtsstand nicht geprüft“ dasselbe
  const warnungen =
    !laedt.length && desktop
      ? [nie && !ungeprueft ? `${nie} nie geprüft` : '', fehler ? `${fehler} nicht abrufbar` : '', textGeaendert ? `${textGeaendert} geändert` : '', kuenftig ? `${kuenftig} neue Fassung` : '', ablageFehler ? `${ablageFehler.anzahl} nicht abgelegt` : ''].filter(Boolean)
      : [];
  // die Texte gelten trotzdem – sie werden nur bei jedem Start neu geholt und fehlen ohne Netz
  const ablageText = ablageFehler ? `Geholte Gesetzestexte ließen sich nicht im Konfigurationsordner ablegen und gelten nur bis zum Schließen der App (${ablageFehler.grund})` : '';
  const warnText = [ungeprueft ? 'Rechtsstand noch nicht geprüft' : '', ...warnungen].filter(Boolean);
  const zurAgs = () => useBaurecht.getState().fokusSetzen('lage.ags');
  const project = useBaurecht((s) => s.project);
  const lageProblem = aktuelleLage(project).problem;
  const lageText = lageProblem === 'fehlen' ? 'Keine Koordinaten' : lageProblem === 'veraltet' ? 'Koordinaten veraltet' : '';
  const lageTitel =
    lageProblem === 'veraltet'
      ? 'Die Adresse wurde geändert, die Koordinaten passen nicht mehr dazu. Ergebnisse der Geodienste und Bestätigungen zur Lage gelten bis zur Aktualisierung nur als Hinweis.'
      : 'Keine Koordinaten zum Vorhaben (Adresse in den Stammdaten eintragen). Ergebnisse der Geodienste und Bestätigungen zur Lage gelten nur als Hinweis.';
  // feste Punkte von „Mehr“ (nur Desktop – die Web-Version holt keine Texte und fragt keine Lage ab); dieselben öffnet
  // auch die Sammelmarke der Warnungen; die Warnungen stehen als Hinweis an „Rechtsstand prüfen“ (dort ist der Weg, sie
  // zu beheben)
  const mehrPunkte = (): MenuePunkt[] =>
    !desktop
      ? []
      : [
          {
            text: 'Lage abfragen',
            aktion: onLage,
            deaktiviert: lageLaeuft,
            hinweis: lageLaeuft ? 'Vorgang läuft' : undefined,
            titel: 'Gemeindeschlüssel, Flurstück und Schutzgebiete aus den Geodiensten am Grundstück',
          },
          {
            text: 'Rechtsstand prüfen',
            aktion: onRechtsstand,
            deaktiviert: laedt.length > 0,
            // kurz im Menü (sonst wird es sehr breit), alle Warnungen im Tooltip
            // „N nicht abrufbar“ allein steht an „Verbindung prüfen …“ (dort ist der Weg zur Ursache) – nicht doppelt
            hinweis: laedt.length
              ? 'Texte werden geholt'
              : warnText.length > 1
                ? `${warnText.length} Warnungen`
                : warnText[0] && !(fehler && warnText[0] === `${fehler} nicht abrufbar`)
                  ? warnText[0]
                  : undefined,
            titel: ['Alle Texte sofort an der Quelle prüfen', ...warnText, ablageText].filter(Boolean).join(' · '),
          },
          {
            text: 'Verbindung prüfen …',
            aktion: onVerbindung,
            // nicht abrufbare Texte: hier steht der Weg, die Ursache zu finden
            hinweis: fehler ? `${fehler} nicht abrufbar` : undefined,
            titel: 'Erreichbarkeit der Rechtsquellen und Geodienste, Aussteller der Zertifikate und genutzter Proxy – wenn Texte nicht laden',
          },
        ];
  const anker = useRef<HTMLLabelElement>(null);
  const marke = useRef<HTMLButtonElement>(null);
  const markeOffen = useMenueOffen(marke);
  // Marken der Module (Gemeinde, Lage, fehlende Ebene), das Wichtigste zuerst. Ohne Gemeindeschlüssel fehlen Land, Kreis und
  // Gemeinde zugleich – eine Marke, die Ebenen nennt der Tooltip
  const marken: KopfMarke[] = [];
  if (agsWiderspruch)
    marken.push({
      text: 'Gemeinde widersprüchlich',
      art: 'fehler',
      titel: `Gemeindeschlüssel widersprüchlich: ${ags?.widerspruch ?? ''} – bis zur Klärung gelten die Werte der Gebietsmodule nur als Hinweis. Klick: zur Angabe.`,
      aktion: zurAgs,
    });
  if (agsVorschlag)
    marken.push({
      text: 'Gemeinde unbestätigt',
      art: 'warnung',
      titel: `Der Gemeindeschlüssel ist nur vorgeschlagen – bis zur Bestätigung gelten die Werte der Gebietsmodule nur als Hinweis. Klick: zur Angabe${desktop ? ' (oder „Lage abfragen“)' : ''}.`,
      aktion: zurAgs,
    });
  if (lageText)
    marken.push({
      text: lageText,
      art: 'warnung',
      titel: !desktop ? lageTitel : lageLaeuft ? `${lageTitel} Die Lage wird gerade abgefragt.` : `${lageTitel} Klick: Lage abfragen.`,
      ...(desktop ? { aktion: onLage, gesperrt: lageLaeuft } : {}),
    });
  if (stand.fehlend.length && !stand.ags)
    marken.push({
      text: 'Gemeindeschlüssel fehlt',
      art: 'warnung',
      titel: `Ohne Gemeindeschlüssel fehlen die Regelmodule für ${aufzaehlen(stand.fehlend.map((e) => EBENE_TEXT[e]))} – ${desktop ? '„Lage abfragen“ oder ' : ''}in den Angaben eintragen. Klick: zur Angabe.`,
      aktion: zurAgs,
    });
  else
    for (const e of stand.fehlend)
      marken.push({ text: `kein ${MODUL_TEXT[e]}`, art: 'warnung', titel: `Für diesen Gemeindeschlüssel gibt es kein ${MODUL_TEXT[e]} – die Vorschriften dieser Ebene von Hand prüfen.` });
  const modulMarke = useRef<HTMLButtonElement>(null);
  const modulMarkeOffen = useMenueOffen(modulMarke);
  const rechtsstandTitel = `${paket.herkunft === 'nachgeladen' ? 'Regelpaket nachgeladen' : 'Regelpaket des Builds'} ${paket.version}${paketMeldung ? ` – ${paketMeldung}` : ''}${zeiten.length ? ` · Normen zuletzt an der Quelle bestätigt zwischen ${datumZeit(zeiten[0])} und ${datumZeit(zeiten[zeiten.length - 1])}` : ''}`;
  const teile: LeistenTeil[] = [
    // „Drucken …“ steht wie in jeder druckenden App auch hier (derselbe Weg wie der Hauptknopf „Prüfprotokoll …“); kein
    // „Exportieren“: eine andere Ausgabe in eine Datei als den Druck (auch PDF) gibt es nicht
    dateiTeil({
      neu: { aktion: onNeu, titel: 'Neues, leeres Projekt (fragt bei ungespeicherten Änderungen nach)' },
      oeffnen: { aktion: onOeffnen },
      speichernUnter: { aktion: onSpeichernUnter },
      drucken: { aktion: onProtokoll, titel: 'Prüfprotokoll ansehen, drucken oder als PDF speichern' },
    }),
    speichernTeil({ geaendert, aktion: onSpeichern }),
    {
      id: 'antrag',
      // wandert als Erstes ins Menü (als Einfachauswahl), wenn Module und Rechtsstand schon gekürzt sind
      rang: 1,
      menue: { text: `Antrag: ${antrag}`, unter: antraege.map((a) => ({ text: a, gewaehlt: a === antrag, aktion: () => onAntrag(a) })) },
      inhalt: (
        <label className="br-kopf-feld">
          <span className="tb-label br-kopf-label">Antrag</span>
          <select className="br-antrag-wahl" value={antrag} onChange={(e) => onAntrag(e.target.value)} aria-label="Antrag" title={antrag}>
            {antraege.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      ),
    },
    {
      id: 'einreichung',
      inhalt: (
        <label ref={anker} className="br-kopf-feld" title="Stichtag der Prüfung: Fassung der Gesetze am Tag der Einreichung (z. B. § 42a, § 90 BauO NRW)">
          <span className="tb-label br-kopf-label">Einreichung</span>
          <input
            type="date"
            value={einreichung ?? heute()}
            min="2018-01-01"
            aria-label="Geplante Einreichung (Stichtag)"
            onChange={(e) => useBaurecht.getState().einreichungSetzen(e.target.value === heute() ? '' : e.target.value)}
          />
        </label>
      ),
    },
    {
      // Liste der Module: kürzt sich zuerst (ganz im Tooltip)
      id: 'module',
      kuerzbar: true,
      inhalt: (
        <span
          className="br-module-text"
          title={`Regelmodule: ${[...stand.module]
            .reverse()
            .map((m) => `${m.name} (Stand ${/^\d{4}-\d\d-\d\d$/.test(m.version) ? datum(m.version) : m.version})`)
            .join(', ')}`}
        >
          {moduleText}
        </span>
      ),
    },
    // Marken der Module (Gemeinde, Lage, fehlende Ebene): Status, bleiben sichtbar und werden nie gekürzt
    ...(marken.length
      ? [
          {
            id: 'modul-marken',
            inhalt: (
              <>
                <span className={`br-kopf-marken${marken.length > 1 ? ' br-marken-einzeln' : ''}`}>
                  {marken.map((m) =>
                    m.aktion ? (
                      <MarkenKnopf key={m.text} art={m.art} onClick={m.aktion} deaktiviert={m.gesperrt} title={m.titel}>
                        {m.text}
                      </MarkenKnopf>
                    ) : (
                      <span key={m.text} className={`marke ${m.art}`} title={m.titel} tabIndex={0}>
                        {m.text}
                      </span>
                    ),
                  )}
                </span>
                {marken.length > 1 && (
                  <span className="br-kopf-marken br-marken-gesammelt">
                    <MarkenKnopf
                      knopf={modulMarke}
                      art={marken[0].art}
                      title={marken.map((m) => m.text).join(' · ')}
                      menueOffen={modulMarkeOffen}
                      name={`${marken.length} Hinweise zu Gemeinde und Lage`}
                      onClick={(e) =>
                        zeigeMenueAn(
                          e.currentTarget,
                          marken.map((m) => ({
                            text: m.text,
                            titel: m.titel,
                            ...(m.aktion && !m.gesperrt ? { aktion: m.aktion } : { deaktiviert: true, hinweis: m.gesperrt ? 'Vorgang läuft' : undefined }),
                          })),
                          'Gemeinde und Lage',
                        )
                      }
                    >
                      {marken.length} Hinweise
                    </MarkenKnopf>
                  </span>
                )}
              </>
            ),
          },
        ]
      : []),
    {
      // Rechtsstand (und eine laufende Abfrage der Lage): Status, kürzt sich (ganz im Tooltip); eine stehende
      // Live-Region – auch leer im DOM, damit „Texte werden geholt …“ verlässlich angesagt wird
      id: 'rechtsstand',
      kuerzbar: true,
      inhalt: (
        <span className="br-rechtsstand" aria-live="polite" title={rechtsstandTitel}>
          {lageLaeuft ? (
            <span className="br-laedt">Lage wird abgefragt …</span>
          ) : laedt.length ? (
            <span className="br-laedt">{anzahl(laedt.length, 'Text wird', 'Texte werden')} geholt …</span>
          ) : !desktop ? (
            <span className="br-leise">Web-Version: ohne Gesetzestexte</span>
          ) : zeiten.length ? (
            <span className="br-rechtsstand-zeit">Rechtsstand {datumZeit(zeiten[0])}</span>
          ) : null}
        </span>
      ),
    },
    // Warnungen zum Rechtsstand: breit einzeln, schmal als Sammelmarke – nie gekürzt
    ...(ungeprueft || warnungen.length
      ? [
          {
            id: 'warnungen',
            inhalt: (
              <>
                <span className="br-kopf-marken br-warnungen-einzeln" role="group" aria-label="Warnungen zum Rechtsstand">
                  {ungeprueft && <span className="marke warnung">Rechtsstand nicht geprüft</span>}
                  {warnungen.map((w) => (
                    <span key={w} className="marke warnung" title={w.endsWith('nicht abgelegt') ? ablageText : undefined}>
                      {w}
                    </span>
                  ))}
                </span>
                <span className="br-kopf-marken br-warnungen-gesammelt">
                  {/* Sammelmarke als Knopf: öffnet die festen Punkte von „Mehr“ (Warnungen im Einzelnen an „Rechtsstand prüfen“) */}
                  <MarkenKnopf
                    knopf={marke}
                    art="warnung"
                    title={[...warnText, ablageText].filter(Boolean).join(' · ')}
                    menueOffen={markeOffen}
                    // kurz „N Warnungen“ (die Marke steht beim Rechtsstand); der Name beginnt mit dem sichtbaren Text
                    name={warnText.length === 1 ? undefined : `${warnText.length} Warnungen zum Rechtsstand`}
                    onClick={(e) => zeigeMenueAn(e.currentTarget, mehrPunkte(), 'Rechtsstand')}
                  >
                    {warnText.length === 1 ? warnText[0] : `${warnText.length} Warnungen`}
                  </MarkenKnopf>
                </span>
              </>
            ),
          },
        ]
      : []),
    { abstand: true },
    // Zusammenhänge: Pfade durch mehrere Normen zu einer Frage (nur, wenn das Regelpaket welche hat)
    ...(paket.zusammenhaenge.length
      ? [
          {
            id: 'zusammenhaenge',
            rang: 2,
            menue: { text: 'Zusammenhänge …', aktion: () => useBaurecht.getState().zusammenhangZeigen('') },
            inhalt: (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => useBaurecht.getState().zusammenhangZeigen('')}
                title="Wege durch mehrere Normen zu Fragen, die sich nicht aus einem Paragrafen allein beantworten"
              >
                Zusammenhänge …
              </button>
            ),
          },
        ]
      : []),
    {
      id: 'protokoll',
      inhalt: (
        <button type="button" className="primary" onClick={onProtokoll} title="Prüfprotokoll ansehen, drucken, abschließen (Strg+P)">
          <Symbol name="drucken" /> Prüfprotokoll …
        </button>
      ),
    },
  ];
  // was die Breite der Einträge bestimmt: ändert es sich, wird neu gemessen
  const inhalt = [moduleText, ...marken.map((m) => m.text), '|', ...warnText, '|', zeiten[0], laedt.length, lageLaeuft, geaendert, ...antraege].join('·');
  const stufe = useMarkenStufe(anker, inhalt);
  return <Werkzeugleiste teile={teile} mehr={mehrPunkte} name="Werkzeugleiste" className={`br-kopf br-marken-${stufe}`} />;
}

/** „Klärt am meisten“: die Angaben, die die meisten offenen Paragrafen entscheiden (oben in den Angaben) */
export function Klaeren({ stand }: { stand: Pruefstand }) {
  // fehlende Angaben und Hinweise, deren Bestätigung entscheidet – zusammen nach Wirkung geordnet (das Planungsrecht steht
  // mit „klärt N“ im Hinweis direkt darunter, nicht noch einmal als Chip)
  const liste = [...stand.auswertung.klaerung.map((k) => ({ ...k, bestaetigen: false })), ...(stand.auswertung.bestaetigen ?? []).map((k) => ({ ...k, bestaetigen: true }))]
    .sort((a, b) => b.anzahl - a.anzahl)
    .slice(0, 4);
  if (!liste.length) return null;
  return (
    <div className="br-klaeren" role="group" aria-label="Angaben, die am meisten klären">
      <h3 className="br-klaeren-titel">Klärt am meisten</h3>
      {liste.map((k) => (
        <MarkenKnopf
          key={k.id}
          art="info"
          onClick={() => useBaurecht.getState().fokusSetzen(k.bestaetigen ? `${k.id}:bestaetigen` : k.id)}
          title={k.bestaetigen ? `Bestätigen entscheidet ${k.anzahl} Paragrafen, ${k.anzahl === 1 ? 'der nur wegen dieses Hinweises offen ist' : 'die nur wegen dieses Hinweises offen sind'}` : `Diese Angabe entscheidet ${k.anzahl} ${k.anzahl === 1 ? 'offenen' : 'offene'} Paragrafen`}
        >
          {/* bei schmaler Leiste wird nur der Name gekürzt – die Zahl bleibt stehen */}
          <span className="br-chip-name">{k.titel}</span>{' '}
          <span className="br-chip-zahl">
            {k.bestaetigen ? 'bestätigen klärt' : 'klärt'} {k.anzahl}
          </span>
        </MarkenKnopf>
      ))}
    </div>
  );
}
