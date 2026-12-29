import { Leerzustand } from '@core/ui/Leerzustand';
import { EntfernenKnopf } from '@core/ui/EntfernenKnopf';
import { anzahl } from '@core/format';
import { useMemo, useRef, useState } from 'react';
import { bestaetigen, fragen, frageText, meldung } from '@core/ui/Rueckfrage';
import { openFileWithPath, saveBinaryFile } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { Symbol } from '@core/ui/Symbol';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import type { MenuePunkt } from '@core/ui/Menue';
import { Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import type { Abschnitt } from '../../lv/modell';
import { heuteIso } from '@core/datum';
import { prozentText } from '@core/format';
import { ohneEndung, sichererName } from '@core/platform/pfade';
import { neueId, ozFestGrund, ozVoll } from '../../lv/modell';
import { euro, zahlDE } from '../../anzeige';
import type { AbrechnungsZeile, Aufmass, AufmassZeile } from '../../abrechnung/aufmass';
import {
  abrechnung,
  abrechnungsSumme,
  aufmassSetzen,
  aufmassVon,
  MENGENERMITTLUNG,
  mengenJeOz,
  mengenUebernehmen,
  ozSchluessel,
  verwaisteAufmasse,
  zeilenMenge,
  zeilenOhnePosition,
} from '../../abrechnung/aufmass';
import { OHNE_POSITION } from '../../abrechnung/aufmassMitfuehren';
import { lvNeuOeffnen, lvSpeichernMitMeldung } from '../../lvBefehle';
import { aufmassOffen, AufmassVeraltet, gewerkOrdner, lvOzGespeichert, lvSpeichernAbwarten, useAva } from '../../store';
import { vollerPfad } from '../../dateien';
import { aufmassAusGaeb, gaebAufmassLesen, x31Schreiben } from '../../format/gaebAufmass';
import { ozBreite } from '../lv/LvEditor';
import { useVorhandeneLvs, VerwaistHinweis } from '../lv/Verwaist';
import { AnsichtKarte } from '../AnsichtKarte';
import { DatumField, TextField } from '@core/ui/fields';

const log = logger('aufmass');
/** Grund für gesperrte Befehle zu einem Abrechnungsstand */
const STAND_HINWEIS = 'Erst einen Abrechnungsstand wählen';
const FREMD_HINWEIS = 'Erst das LV neu öffnen – es wurde an einem anderen Rechner geändert';

/** Abweichung Rechnung gegen Aufmaß in Worten (Richtung nicht nur am Vorzeichen) */
const abweichungText = (d: number) => (Math.abs(d) < 0.005 ? 'Keine Abweichung' : `Abweichung: Rechnung liegt ${euro(Math.abs(d))} ${d > 0 ? 'über' : 'unter'} dem Aufmaß`);

/** „1 Zeile“, „3 Zeilen“ */
const positionenText = (n: number) => anzahl(n, 'Position', 'Positionen');

/** Datum aus „TT.MM.JJJJ“ (auch „T.M.JJ“) bzw. „JJJJ-MM-TT“; null = ungültig */
function datumAus(t: string): string | null {
  const iso = t.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const de = t.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  const [j, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : de ? [de[3].length === 2 ? 2000 + +de[3] : +de[3], +de[2], +de[1]] : [0, 0, 0];
  const x = new Date(j, m - 1, d);
  return j && x.getFullYear() === j && x.getMonth() === m - 1 && x.getDate() === d ? heuteIso(x) : null;
}


/** § 2 Abs. 3 VOB/B, so knapp wie nötig (gilt nur, wenn die VOB/B vereinbart ist) */
const SCHWELLE_TEXT =
  'Abweichung von der LV-Menge über 10 %: bei einer Mehrmenge über 110 % ein neuer Einheitspreis für die darüber hinausgehende Menge, bei einer Mindermenge über 10 % (Schlussrechnung) eine Erhöhung des Einheitspreises auf Verlangen – § 2 Abs. 3 VOB/B, sofern vereinbart';
const PAUSCHAL_TEXT =
  'Pauschale über der LV-Menge aufgemessen (abgerechnet wird höchstens die Pauschale, § 2 Abs. 7 VOB/B – mehr nur mit Nachtrag) bzw. in der Schlussrechnung nicht voll abgerechnet (Teilleistung entfallen? § 8 Abs. 1, § 2 Abs. 4 VOB/B prüfen)';

/**
 * Aufmaß und Abrechnung eines LV: Mengenermittlung fürs LV (Stand 0) und Abrechnungsstände mit Aufmaßzeilen je Position
 * (Rechenansatz wie „2 × 3,50 × 2,75“, Abzüge mit Minus). Links die Positionen mit LV-Menge, bisher, diesem Stand,
 * gesamt und Abweichung, rechts die Zeilen der gewählten Position. Gespeichert wird in der Projektdatei.
 */
export function AufmassAnsicht() {
  const projekt = useAva((s) => s.projekt)!;
  const offen = useAva((s) => s.lv)!;
  const lv = offen.lv;
  const gewerk = offen.gewerk;
  const pfad = offen.datei.pfad;
  const a = useMemo(() => aufmassOffen(projekt.ava.aufmasse, offen), [projekt.ava.aufmasse, offen]);
  const staende = useMemo(() => [...a.staende].sort((x, y) => x.nr - y.nr), [a.staende]);
  const [standWahl, setStandWahl] = useState<number | null>(null);
  // ohne Wahl: der letzte Abrechnungsstand, sonst die Mengenermittlung
  const stand = standWahl !== null && (standWahl === 0 || staende.some((s) => s.nr === standWahl)) ? standWahl : (staende[staende.length - 1]?.nr ?? 0);
  const standInfo = staende.find((s) => s.nr === stand);
  const [nurMitAufmass, setNurMitAufmass] = useState(false);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [neueZeile, setNeueZeile] = useState<string | null>(null);
  const tabelle = useRef<HTMLDivElement>(null);

  const zeilen = useMemo(() => abrechnung(lv, a, stand), [lv, a, stand]);
  const summe = useMemo(() => abrechnungsSumme(zeilen), [zeilen]);
  const ohnePosition = useMemo(() => zeilenOhnePosition(lv, a), [lv, a]);
  const sichtbar = useMemo(() => zeilen.filter((z) => !nurMitAufmass || z.zeilenZahl > 0 || z.pos.id === gewaehlt), [zeilen, nurMitAufmass, gewaehlt]);
  const auswahl = zeilen.find((z) => z.pos.id === gewaehlt) ?? null;
  // dieselben Gründe, aus denen die OZ fest sind: verschickt, Angebote, Auftrag, Nachträge
  const mengenFest = ozFestGrund(lv)?.replace('die OZ bleiben fest', 'die LV-Mengen bleiben fest') ?? null;
  const vorhandeneLvs = useVorhandeneLvs();
  const verwaist = useMemo(() => (vorhandeneLvs ? verwaisteAufmasse(projekt.ava.aufmasse, gewerk, vorhandeneLvs) : []), [projekt.ava.aufmasse, gewerk, vorhandeneLvs?.join('\n')]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Aufmaß auf dem frischen Stand der Projektdatei ändern */
  const schreiben = (f: (x: Aufmass) => Aufmass) =>
    useAva
      .getState()
      .avaAendern((ava) => ({ ...ava, aufmasse: aufmassSetzen(ava.aufmasse, f(aufmassVon(ava.aufmasse, gewerk, pfad))) }))
      .then(() => true)
      .catch((e) => meldung('Nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben.', e).then(() => false));

  const fremdMelden = async () => {
    if (await bestaetigen('LV inzwischen geändert', 'Die LV-Datei wurde an einem anderen Rechner geändert. Erst mit dem neu geöffneten LV lässt sich das Aufmaß sicher zuordnen.', 'LV neu öffnen'))
      await lvNeuOeffnen();
  };
  /**
   * Bevor eine Zeile eine OZ bekommt: Die OZ in der Projektdatei sind die des gespeicherten LV. Hat das offene andere
   * oder neue Positionen, muss es erst gespeichert sein – sonst landete die Zeile bei der falschen Position.
   */
  const ozBereit = async () => {
    await lvSpeichernAbwarten();
    if (await useAva.getState().lvFremdPruefen()) {
      await fremdMelden();
      return false;
    }
    const passt = () => {
      const o = useAva.getState().lv;
      return !!o && o.datei.pfad === pfad && lvOzGespeichert(o);
    };
    if (passt()) return true;
    if (
      !(await bestaetigen(
        'LV zuerst speichern?',
        'Im LV sind neue, entfernte oder umnummerierte Positionen noch nicht gespeichert. Das Aufmaß braucht den gespeicherten Stand des LV.',
        'LV speichern',
      ))
    )
      return false;
    return (await lvSpeichernMitMeldung()) && passt();
  };
  /** Zeilen schreiben, die eine OZ bekommen; vorher `ozBereit` */
  const ozSchreiben = (f: (x: Aufmass) => Aufmass) =>
    useAva
      .getState()
      .aufmassOzSchreiben(f)
      .then(() => true)
      .catch((e) =>
        (e instanceof AufmassVeraltet ? meldung('Nicht gespeichert', `${e.message}. Bitte noch einmal versuchen.`) : meldung('Nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben.', e)).then(() => false),
      );

  const zeileAendern = (id: string, patch: Partial<Omit<AufmassZeile, 'oz'>>) => void schreiben((x) => ({ ...x, zeilen: x.zeilen.map((z) => (z.id === id ? { ...z, ...patch } : z)) }));
  /** Zeile einer (anderen) Position zuordnen */
  const zeileZuordnen = async (id: string, oz: string) => {
    if (await ozBereit()) await ozSchreiben((x) => ({ ...x, zeilen: x.zeilen.map((z) => (z.id === id ? { ...z, oz } : z)) }));
  };
  /** Zeile löschen – mit Rückfrage, wenn schon ein Ansatz darin steht (in der Projektdatei gibt es kein Rückgängig) */
  const zeileLoeschen = async (z: AufmassZeile) => {
    if (
      z.ansatz.trim() &&
      !(await bestaetigen(
        'Aufmaßzeile löschen?',
        `Die Zeile „${[z.text, z.ansatz].filter(Boolean).join(': ')}“ wird aus der Projektdatei entfernt. Das lässt sich nicht rückgängig machen.`,
        'Löschen',
        true,
      ))
    )
      return;
    void schreiben((x) => ({ ...x, zeilen: x.zeilen.filter((y) => y.id !== z.id) }));
  };
  const zeileNeu = async (oz: string) => {
    if (!(await ozBereit())) return;
    const id = neueId('m');
    setNeueZeile(id);
    await ozSchreiben((x) => ({ ...x, zeilen: [...x.zeilen, { id, oz, stand, ansatz: '' }] }));
  };

  /** neuer Stand – die Nummer kommt aus dem frischen Dateistand (ein Kollege könnte inzwischen einen angelegt haben) */
  const standNeu = async () => {
    let nr = 0;
    const ok = await schreiben((x) => {
      nr = Math.max(0, ...x.staende.map((s) => s.nr)) + 1;
      return { ...x, staende: [...x.staende, { nr, bezeichnung: `${nr}. Abschlagsrechnung`, datum: heuteIso() }] };
    });
    if (ok) setStandWahl(nr);
  };
  const standAendern = (patch: Partial<{ bezeichnung: string; datum: string | undefined; schluss: boolean }>) =>
    void schreiben((x) => ({
      ...x,
      // nur ein Stand ist die Schlussrechnung
      staende: x.staende.map((s) => (s.nr === stand ? { ...s, ...patch } : patch.schluss ? { ...s, schluss: undefined } : s)),
    }));
  const datumAendern = async () => {
    const t = await frageText('Datum des Aufmaßes', standInfo?.datum ? standInfo.datum.split('-').reverse().join('.') : '', 'Übernehmen', 'TT.MM.JJJJ');
    if (t === null) return;
    const d = t.trim() ? datumAus(t) : undefined;
    if (d === null) await meldung('Kein gültiges Datum', `„${t}“ – bitte als TT.MM.JJJJ eingeben.`);
    else standAendern({ datum: d });
  };
  const standUmbenennen = async () => {
    const t = await frageText('Abrechnungsstand umbenennen', standInfo?.bezeichnung ?? '', 'Umbenennen');
    if (t?.trim()) standAendern({ bezeichnung: t.trim() });
  };
  const standLoeschen = async () => {
    // sonst fehlten in der Rückfrage die ausgeblendeten Aufmaßzeilen
    if (await useAva.getState().lvFremdPruefen()) return void (await fremdMelden());
    const n = a.zeilen.filter((z) => z.stand === stand).length;
    if (
      !(await bestaetigen(
        'Abrechnungsstand löschen?',
        `„${standInfo?.bezeichnung}“ ${n ? `und ${n === 1 ? 'seine Aufmaßzeile werden' : `seine ${n} Aufmaßzeilen werden`}` : 'wird'} aus der Projektdatei entfernt. Das lässt sich nicht rückgängig machen.`,
        'Löschen',
        true,
      ))
    )
      return;
    setStandWahl(null);
    void schreiben((x) => ({ ...x, staende: x.staende.filter((s) => s.nr !== stand), zeilen: x.zeilen.filter((z) => z.stand !== stand) }));
  };
  const mengenInsLv = async () => {
    if (lv.auftrag && !useAva.getState().vertragFrei) {
      await meldung('Auftrags-LV festgeschrieben', 'Nach der Vergabe bleiben die LV-Mengen (Vordersätze) wie beauftragt; abgerechnet wird die ermittelte Menge über das Aufmaß (§ 2 Abs. 3 VOB/B).');
      return;
    }
    if (await useAva.getState().lvFremdPruefen()) return void (await fremdMelden());
    const r = mengenUebernehmen(lv, a);
    if (!r.anzahl) {
      await meldung('Nichts übernommen', 'Die ermittelten Mengen stimmen schon mit den LV-Mengen überein (oder es gibt keine Mengenermittlung).');
      return;
    }
    if (
      !(await bestaetigen(
        'Mengen ins LV übernehmen?',
        `${anzahl(r.anzahl, 'Position bekommt', 'Positionen bekommen')} die ermittelte Menge als LV-Menge. Rückgängig mit Strg+Z; danach das LV speichern.`,
        'Übernehmen',
      ))
    )
      return;
    // auf dem aktuellen LV rechnen (es kann sich während der Rückfrage nicht geändert haben, aber sicher ist sicher)
    useAva.getState().lvAendern((l) => mengenUebernehmen(l, a).lv, 'Mengen aus der Mengenermittlung übernommen');
  };

  /** ↑/↓ wählen die vorige bzw. nächste sichtbare Position */
  const tasten = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const i = sichtbar.findIndex((z) => z.pos.id === gewaehlt);
    const n = sichtbar[Math.max(0, Math.min(sichtbar.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (n) {
      setGewaehlt(n.pos.id);
      requestAnimationFrame(() => tabelle.current?.querySelector('tr.selected')?.scrollIntoView({ block: 'nearest' }));
    }
  };

  const ordner = () => {
    const g = gewerkOrdner(projekt, gewerk);
    return g ? vollerPfad(projekt.ordner, g.pfad) : projekt.ordner;
  };
  const standName = stand === 0 ? MENGENERMITTLUNG : (standInfo?.bezeichnung ?? `Stand ${stand}`);
  const zeilenImStand = a.zeilen.filter((z) => z.stand === stand).length;

  /** Aufmaß des gewählten Stands als GAEB X31 (für das gemeinsame Aufmaß bzw. den Auftragnehmer) */
  const x31Export = async () => {
    try {
      const daten = x31Schreiben(lv, a, { stand, bezeichnung: standName, datum: standInfo?.datum, projektNummer: projekt.meta.projektcode, projektName: projekt.meta.vorhaben || projekt.name });
      const name = `${ohneEndung(offen.datei.name)} ${sichererName(standName)}.X31`;
      await saveBinaryFile({ defaultName: name, defaultDir: ordner(), data: daten, filterName: 'GAEB DA XML (X31)', extension: 'X31', moreExtensions: ['x31'], mime: 'application/xml' });
    } catch (e) {
      log.error('X31-Export fehlgeschlagen', e);
      await meldung('GAEB-Export fehlgeschlagen', String(e instanceof Error ? e.message : e), e);
    }
  };

  /** Aufmaß (X31) bzw. Rechnung (X89) des Auftragnehmers als neuen Stand einlesen */
  const gaebEinlesen = async () => {
    try {
      if (!(await ozBereit())) return;
      const d = await openFileWithPath({ filterName: 'GAEB-Aufmaß bzw. -Rechnung (X31, X89)', extensions: ['x31', 'x89', 'xml'], defaultDir: ordner() });
      if (!d) return;
      const g = gaebAufmassLesen(d.bytes);
      const mitZeilen = g.positionen.filter((p) => p.zeilen.length).length;
      // Menge 0 in einer Rechnung zählt mit: kumuliert nimmt sie bisher Abgerechnetes zurück
      const nurMenge = g.positionen.filter((p) => !p.zeilen.length && (g.dp === 89 ? p.menge !== null : p.menge)).length;
      if (!mitZeilen && !nurMenge) {
        await meldung('Nichts zu übernehmen', `${d.name} enthält weder Aufmaßzeilen noch Mengen.`);
        return;
      }
      const rechnung = g.rechnung;
      // Ziel: neuer Abrechnungsstand; eine Mengenermittlung (X31) vor der Vergabe auch als Stand 0
      let ziel: 'neu' | 'ermittlung' = 'neu';
      if (g.dp === 31 && !lv.auftrag) {
        const w = await fragen({
          titel: 'Aufmaß einlesen',
          text: `${d.name}: ${anzahl(mitZeilen + nurMenge, 'Position', 'Positionen')}. Wohin sollen die Zeilen?`,
          knoepfe: [
            { id: 'abbrechen', label: 'Abbrechen' },
            { id: 'ermittlung', label: MENGENERMITTLUNG },
            { id: 'neu', label: 'Neuer Abrechnungsstand', art: 'primary' },
          ],
        });
        if (w !== 'neu' && w !== 'ermittlung') return;
        ziel = w;
      }
      // Rechnung nur mit Mengen: kumuliert (bis heute) oder nur diese Rechnung?
      let kumuliert = false;
      if (nurMenge && ziel === 'neu') {
        const w = await fragen({
          titel: 'Mengen der Rechnung',
          text: `${anzahl(nurMenge, 'Position hat', 'Positionen haben')} nur eine Menge, keine Aufmaßzeilen. Sind die Mengen bis heute aufgelaufen (kumuliert, üblich bei Abschlagsrechnungen) oder nur die Leistung dieser Rechnung?`,
          knoepfe: [
            { id: 'abbrechen', label: 'Abbrechen' },
            { id: 'einzeln', label: 'Nur diese Rechnung' },
            { id: 'kumuliert', label: 'Bis heute (kumuliert)', art: 'primary' },
          ],
        });
        if (w !== 'kumuliert' && w !== 'einzeln') return;
        kumuliert = w === 'kumuliert';
      }
      let nr = 0;
      let ergebnis: ReturnType<typeof aufmassAusGaeb> | null = null;
      const bezeichnung = rechnung?.nr ? `Rechnung ${rechnung.nr}` : g.dp === 89 ? 'Rechnung (GAEB)' : `Aufmaß ${ohneEndung(d.name)}`;
      const ok = await ozSchreiben((x) => {
        nr = ziel === 'ermittlung' ? 0 : Math.max(0, ...x.staende.map((s) => s.nr)) + 1;
        const mitStand = nr ? { ...x, staende: [...x.staende, { nr, bezeichnung, datum: rechnung?.datum ?? g.datum ?? heuteIso() }] } : x;
        ergebnis = aufmassAusGaeb(lv, mitStand, g, nr, { kumuliert, quelle: rechnung?.nr ? `laut Rechnung ${rechnung.nr}` : undefined });
        return ergebnis.aufmass;
      });
      if (!ok || !ergebnis) return;
      const r: ReturnType<typeof aufmassAusGaeb> = ergebnis;
      setStandWahl(nr);
      const s = nr ? abrechnungsSumme(abrechnung(lv, r.aufmass, nr)) : null;
      const zeilen = [
        `${anzahl(r.zeilen, 'Zeile', 'Zeilen')} zu ${positionenText(r.positionen)} in „${nr ? bezeichnung : MENGENERMITTLUNG}“ übernommen.`,
        ...(r.ohnePosition.length ? [`Ohne passende Position im LV (OZ): ${r.ohnePosition.slice(0, 15).join(', ')}${r.ohnePosition.length > 15 ? ' …' : ''}`] : []),
        ...(rechnung?.netto !== undefined && s
          ? [
              [
                `Rechnung netto laut Datei: ${euro(rechnung.netto)}`,
                // eine kumulierte Rechnung nennt den Betrag bis heute, sonst nur diese Leistung
                `Nach Aufmaß (Preise des Auftrags, ohne Nachlass): ${euro(kumuliert ? s.gesamt : s.dieser)}${kumuliert ? ' bis heute' : ''}`,
                abweichungText(rechnung.netto - (kumuliert ? s.gesamt : s.dieser)),
              ].join('\n'),
            ]
          : []),
        ...g.hinweise,
      ];
      await meldung(g.dp === 89 ? 'Rechnung eingelesen' : 'Aufmaß eingelesen', zeilen.join('\n\n'));
    } catch (e) {
      log.error('GAEB-Aufmaß nicht gelesen', e);
      await meldung('Datei nicht gelesen', String(e instanceof Error ? e.message : e), e);
    }
  };

  const abrechnen = stand > 0;
  const mehr = (): MenuePunkt[] => [
    {
      text: 'Schlussrechnung',
      haken: !!standInfo?.schluss,
      deaktiviert: !abrechnen,
      hinweis: abrechnen ? undefined : STAND_HINWEIS,
      titel: 'Als Schlussrechnung kennzeichnen (nur ein Stand): dann zählen auch Mindermengen über 10 % und nicht voll abgerechnete Pauschalen',
      aktion: () => standAendern({ schluss: !standInfo?.schluss }),
    },
    { trenner: true },
    { text: 'Stand umbenennen …', deaktiviert: !abrechnen, hinweis: abrechnen ? undefined : STAND_HINWEIS, aktion: () => void standUmbenennen() },
    {
      text: 'Ermittelte Mengen ins LV übernehmen …',
      deaktiviert: !!mengenFest,
      hinweis: mengenFest ?? undefined,
      titel: 'Ergebnis der Mengenermittlung als LV-Menge der Positionen eintragen',
      aktion: () => void mengenInsLv(),
    },
    {
      text: 'Als GAEB X31 exportieren …',
      symbol: 'export',
      deaktiviert: !zeilenImStand,
      hinweis: offen.fremdGeaendert ? FREMD_HINWEIS : zeilenImStand ? undefined : 'Erst Aufmaßzeilen erfassen',
      titel: `Aufmaßzeilen von „${standName}“ als GAEB-Mengenermittlung (X31), z. B. für das gemeinsame Aufmaß mit dem Auftragnehmer`,
      aktion: () => void x31Export(),
    },
    {
      text: 'GAEB-Aufmaß oder -Rechnung einlesen (X31, X89) …',
      titel: 'Aufmaß bzw. Rechnung des Auftragnehmers als Abrechnungsstand (vor der Vergabe auch als Mengenermittlung) übernehmen und prüfen',
      aktion: () => void gaebEinlesen(),
    },
    { trenner: true },
    { text: 'Stand löschen …', symbol: 'muell', gefahr: true, deaktiviert: !abrechnen || !!offen.fremdGeaendert, hinweis: !abrechnen ? STAND_HINWEIS : offen.fremdGeaendert ? FREMD_HINWEIS : undefined, aktion: () => void standLoeschen() },
  ];

  const werkzeuge = (
    <Werkzeugleiste
      name="Werkzeuge Aufmaß"
      className="ava-aufmass-leiste"
      mehr={mehr}
      teile={[
        {
          id: 'stand',
          inhalt: (
            <select value={stand} onChange={(e) => setStandWahl(Number(e.target.value))} aria-label="Stand" title="Mengenermittlung fürs LV oder Abrechnungsstand">
              <option value={0}>{MENGENERMITTLUNG}</option>
              {staende.map((s) => (
                <option key={s.nr} value={s.nr}>
                  {s.bezeichnung}
                  {s.schluss ? ' (Schluss)' : ''}
                </option>
              ))}
            </select>
          ),
        },
        ...(abrechnen
          ? [
              {
                id: 'datum',
                rang: 3,
                inhalt: <DatumField value={standInfo?.datum} onChange={(d) => standAendern({ datum: d })} label="Datum des Aufmaßes" title="Datum des Aufmaßes" />,
                menue: { text: 'Datum des Aufmaßes …', aktion: () => void datumAendern() },
              },
            ]
          : []),
        {
          id: 'neu',
          rang: 2,
          inhalt: (
            <button onClick={() => void standNeu()} title="Abrechnungsstand hinzufügen – die nächste Abschlagsrechnung">
              <Symbol name="plus" /> Abrechnungsstand
            </button>
          ),
          menue: { text: 'Abrechnungsstand hinzufügen', symbol: 'plus', aktion: () => void standNeu() },
        },
        {
          id: 'filter',
          rang: 1,
          inhalt: (
            <label className="toggle">
              <input type="checkbox" checked={nurMitAufmass} onChange={(e) => setNurMitAufmass(e.target.checked)} /> Nur Positionen mit Aufmaß
            </label>
          ),
          menue: { text: 'Nur Positionen mit Aufmaß', haken: nurMitAufmass, aktion: () => setNurMitAufmass(!nurMitAufmass) },
        },
      ]}
    />
  );

  // Abschnitte als Gruppenzeilen vor ihrer ersten sichtbaren Position
  const reihen: ({ art: 'abschnitt'; a: Abschnitt; oz: string; tiefe: number } | { art: 'position'; z: AbrechnungsZeile })[] = [];
  let vorher: Abschnitt[] = [];
  for (const z of sichtbar) {
    z.pfad.forEach((ab, i) => {
      if (vorher[i]?.id !== ab.id) reihen.push({ art: 'abschnitt', a: ab, oz: ozVoll(z.pfad.slice(0, i), ab), tiefe: i });
    });
    vorher = z.pfad;
    reihen.push({ art: 'position', z });
  }
  const spalten = abrechnen ? 10 : 6;

  return (
    <>
      <AnsichtKarte
        buendig
        className="ava-aufmass"
        leiste={werkzeuge}
        fuss={
          <div className="ava-lv-fuss" role="status">
            {offen.fremdGeaendert ? (
              <span>Aufmaßzeilen ausgeblendet</span>
            ) : abrechnen ? (
              <>
                <span title="Leistung bis zum Stand davor, netto ohne Nachlass">bisher {euro(summe.bisher)}</span>
                <span title="Leistung dieses Stands, netto ohne Nachlass">dieser Stand {euro(summe.dieser)}</span>
                <strong title="Leistung kumuliert bis einschließlich dieses Stands, netto ohne Nachlass – Vorschlag für die Netto-Freigabesumme der Rechnungsprüfung">
                  gesamt {euro(summe.gesamt)} netto
                </strong>
              </>
            ) : (
              <span>{anzahl(zeilen.filter((z) => z.ermittelt !== null).length, 'Position', 'Positionen')} ermittelt</span>
            )}
            {abrechnen && summe.ueberSchwelle > 0 && (
              <span className="marke warnung ava-fuss-neben" title={SCHWELLE_TEXT}>
                {positionenText(summe.ueberSchwelle)} über 10 %
              </span>
            )}
            {abrechnen && summe.ohnePreis > 0 && (
              <span className="marke warnung ava-fuss-neben" title="Positionen mit Aufmaß, aber ohne Einheitspreis – gehen nicht in die Summe ein">
                {positionenText(summe.ohnePreis)} ohne Preis
              </span>
            )}
            {abrechnen && summe.bedarfOderWahl > 0 && (
              <span className="marke ava-fuss-neben" title="Bedarfs- oder Wahlpositionen mit Aufmaß – nur abrechnen, wenn sie angeordnet bzw. gewählt wurden">
                {summe.bedarfOderWahl} Bedarf/Wahl
              </span>
            )}
            {abrechnen && summe.pauschalen > 0 && (
              <span className="marke warnung ava-fuss-neben" title={PAUSCHAL_TEXT}>
                {anzahl(summe.pauschalen, 'Pauschale', 'Pauschalen')} prüfen
              </span>
            )}
            {ohnePosition.length > 0 && (
              <span className="marke warnung ava-fuss-neben" title="Aufmaßzeilen, deren OZ zu keiner Position passt – rechts ohne gewählte Position zuordnen">
                {ohnePosition.length} ohne Position
              </span>
            )}
          </div>
        }
      >
        {offen.fremdGeaendert && (
          <div className="meldung warnung ava-aufmass-meldung ava-aufmass-vorschlag" role="status">
            <span>Die LV-Datei wurde an einem anderen Rechner geändert. Die Aufmaßzeilen sind ausgeblendet, bis das LV neu geöffnet ist.</span>
            <button type="button" className="small" onClick={() => void lvNeuOeffnen()}>
              LV neu öffnen
            </button>
          </div>
        )}
        {abrechnen && !lv.auftrag && <div className="meldung warnung ava-aufmass-meldung">Noch kein Auftrag vermerkt – gerechnet wird mit den Preisen des Kostenansatzes.</div>}
        {verwaist.map((v) => (
          <VerwaistHinweis
            key={v.lv}
            was="Aufmaß"
            lv={v.lv}
            umfang={`${anzahl(v.zeilen.length, 'Zeile', 'Zeilen')}, ${anzahl(v.staende.length, 'Abrechnungsstand', 'Abrechnungsstände')}`}
            belegt={a.zeilen.length || a.staende.length ? 'dieses LV hat schon ein Aufmaß; erst dessen Stände löschen.' : null}
          />
        ))}
        <div className="ava-lv-tabelle" ref={tabelle} tabIndex={0} onKeyDown={tasten} aria-label="Positionen mit Mengen – ↑/↓ wählen, rechts die Aufmaßzeilen">
          <table className="summary-table text fest waehlbar ava-lv-zeilen ava-aufmass-zeilen" style={{ '--ava-oz-breite': `${ozBreite(lv)}ch` } as React.CSSProperties}>
            <thead>
              <tr>
                <th className="ava-oz" title="Ordnungszahl">
                  OZ
                </th>
                <th>Kurztext</th>
                <th title="Einheit">Einh.</th>
                <th className="num" title="LV-Menge (Vertragsmenge)">
                  LV
                </th>
                {abrechnen ? (
                  <>
                    <th className="num" title="Menge aus den Ständen davor">
                      bisher
                    </th>
                    <th className="num" title="Menge dieses Stands">
                      Stand
                    </th>
                    <th className="num" title="Menge gesamt (kumuliert)">
                      gesamt
                    </th>
                  </>
                ) : (
                  <th className="num" title="Ergebnis der Mengenermittlung">
                    ermittelt
                  </th>
                )}
                <th className="num" title="Abweichung von der LV-Menge">
                  Abw.
                </th>
                {abrechnen && (
                  <>
                    <th className="num" title="Einheitspreis">
                      EP
                    </th>
                    <th className="num" title="Betrag gesamt (kumuliert), netto ohne Nachlass">
                      Betrag
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {reihen.map((r) =>
                r.art === 'abschnitt' ? (
                  <tr key={`a${r.a.id}`} className="gruppe">
                    <td className="ava-oz">{r.oz}</td>
                    <td colSpan={spalten - 1} style={{ paddingLeft: 4 + r.tiefe * 16 }}>
                      {r.a.kurztext}
                    </td>
                  </tr>
                ) : (
                  <tr key={r.z.pos.id} className={r.z.pos.id === gewaehlt ? 'selected' : ''} aria-selected={r.z.pos.id === gewaehlt} onClick={() => setGewaehlt(r.z.pos.id)}>
                    <td className="ava-oz">{r.z.oz}</td>
                    <td className="ava-kurztext" title={r.z.pos.kurztext} style={{ paddingLeft: 4 + r.z.pfad.length * 16 }}>
                      {r.z.pos.kurztext}
                      {(r.z.art === 'bedarf' || r.z.art === 'wahl') && <span className="marke ava-nach-text">{r.z.art === 'bedarf' ? 'Bedarf' : 'Wahl'}</span>}
                      {r.z.pos.stundenlohn && (
                        <span className="marke ava-nach-text" title="Stundenlohnarbeiten werden nach Stundenzetteln abgerechnet (§ 15 VOB/B), nicht nach Aufmaß">
                          Stundenlohn
                        </span>
                      )}
                      {(r.z.ueberPauschale || r.z.pauschaleOffen) && (
                        <span className="marke warnung ava-nach-text" title={PAUSCHAL_TEXT}>
                          {r.z.ueberPauschale ? 'über Pauschale' : 'Pauschale offen'}
                        </span>
                      )}
                    </td>
                    <td>{r.z.pos.einheit}</td>
                    <td className="num">{zahlDE(r.z.lvMenge, 3)}</td>
                    {abrechnen ? (
                      <>
                        <td className="num">{r.z.bisher ? zahlDE(r.z.bisher, 3) : ''}</td>
                        <td className="num">{r.z.dieser ? zahlDE(r.z.dieser, 3) : ''}</td>
                        <td className="num">{r.z.gesamt ? zahlDE(r.z.gesamt, 3) : ''}</td>
                      </>
                    ) : (
                      <td className="num">{r.z.ermittelt === null ? '' : zahlDE(r.z.ermittelt, 3)}</td>
                    )}
                    <td className={`num${r.z.ueberSchwelle ? ' ava-ueber' : ''}`} title={r.z.ueberSchwelle ? SCHWELLE_TEXT : undefined}>
                      {(abrechnen ? r.z.gesamt : r.z.ermittelt !== null) ? prozentText(r.z.abweichung, { anteil: true, vorzeichen: true }) : ''}
                      {r.z.ueberSchwelle && <span className="unsichtbar"> (über 10 %)</span>}
                    </td>
                    {abrechnen && (
                      <>
                        <td className="num">{r.z.pauschal !== null ? 'psch' : r.z.ep === null ? '' : euro(r.z.ep)}</td>
                        <td className="num">{r.z.gesamt ? r.z.betrag === null ? <span className="muted">ohne Preis</span> : euro(r.z.betrag) : ''}</td>
                      </>
                    )}
                  </tr>
                ),
              )}
              {!reihen.length && (
                <tr className="leer">
                  <td colSpan={spalten} className="muted">
                    {zeilen.length ? 'Noch keine Position mit Aufmaß – den Filter ausschalten und eine Position wählen.' : 'Das LV hat noch keine Positionen.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </AnsichtKarte>
      <BreitenLeiste schluessel="ava:breite:aufmass" vorgabe={380} min={280} seite="rechts" titel="Breite des Aufmaßes">
        <Karte als="aside" titel={auswahl ? `Aufmaß ${auswahl.oz}` : 'Aufmaß'} className="ava-panel-karte">
          {auswahl ? (
            <ZeilenPanel z={auswahl} a={a} ausgeblendet={!!offen.fremdGeaendert} stand={stand} neueZeile={neueZeile} onNeu={() => void zeileNeu(auswahl.oz)} onAendern={zeileAendern} onLoeschen={zeileLoeschen} />
          ) : (
            <OhnePositionPanel zeilen={ohnePosition} onZuordnen={(id, oz) => void zeileZuordnen(id, oz)} onLoeschen={zeileLoeschen} />
          )}
        </Karte>
      </BreitenLeiste>
    </>
  );
}

/** Aufmaßzeilen einer Position im gewählten Stand; frühere Stände als Summe */
function ZeilenPanel({
  z,
  a,
  ausgeblendet,
  stand,
  neueZeile,
  onNeu,
  onAendern,
  onLoeschen,
}: {
  z: AbrechnungsZeile;
  a: Aufmass;
  /** LV an einem anderen Rechner geändert: `a` ist leer, obwohl es Zeilen geben kann */
  ausgeblendet: boolean;
  stand: number;
  neueZeile: string | null;
  onNeu: () => void;
  onAendern: (id: string, patch: Partial<Omit<AufmassZeile, 'oz'>>) => void;
  onLoeschen: (z: AufmassZeile) => void;
}) {
  const k = ozSchluessel(z.oz);
  const eigene = a.zeilen.filter((x) => x.stand === stand && ozSchluessel(x.oz) === k);
  const summe = eigene.reduce((n, x) => n + (zeilenMenge(x.ansatz) ?? 0), 0);
  const frueher = stand > 0 ? [...a.staende].filter((s) => s.nr < stand).sort((x, y) => x.nr - y.nr) : [];
  return (
    <div className="ava-panel ava-aufmass-panel">
      <div className="ava-panel-kopf">
        <strong>{z.pos.kurztext}</strong>
        <span className="muted small-text">
          LV-Menge {zahlDE(z.lvMenge, 3) || '–'} {z.pos.einheit}
        </span>
      </div>
      {frueher.length > 0 && (
        <ul className="ava-aufmass-frueher small-text">
          {frueher.map((s) => {
            const m = mengenJeOz(a, (n) => n === s.nr).get(k);
            return (
              <li key={s.nr}>
                <span className="muted">{s.bezeichnung}</span> <span className="num">{m ? `${zahlDE(m, 3)} ${z.pos.einheit}` : '–'}</span>
              </li>
            );
          })}
        </ul>
      )}
      <table className="summary-table text felder ava-aufmass-ansatz">
        <thead>
          <tr>
            <th>Ort / Bauteil</th>
            <th>Ansatz</th>
            <th className="num">Ergebnis</th>
            <th>
              <span className="unsichtbar">Aktionen</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {eigene.map((x, i) => {
            const n = zeilenMenge(x.ansatz);
            const fehler = !!x.ansatz.trim() && n === null;
            return (
              <tr key={x.id}>
                <td>
                  <TextField value={x.text ?? ''} onChange={(t) => onAendern(x.id, { text: t || undefined })} label={`Ort oder Bauteil, Zeile ${i + 1}`} />
                </td>
                <td>
                  <AnsatzFeld zeile={x} fehler={fehler} autoFocus={x.id === neueZeile} nr={i + 1} onAendern={onAendern} />
                </td>
                <td className="num">{n === null ? '' : zahlDE(n, 3)}</td>
                <td>
                  <EntfernenKnopf was={`Zeile ${i + 1}`} aktion={() => onLoeschen(x)} />
                </td>
              </tr>
            );
          })}
          {!eigene.length && (
            <tr className="leer">
              <td colSpan={4} className="muted">
                {ausgeblendet ? 'Aufmaßzeilen ausgeblendet – erst das LV neu öffnen.' : 'Noch keine Zeile in diesem Stand.'}
              </td>
            </tr>
          )}
        </tbody>
        {eigene.length > 0 && (
          <tfoot>
            <tr className="summe">
              <td colSpan={2}>Summe {stand === 0 ? 'Mengenermittlung' : 'dieser Stand'}</td>
              <td className="num">{zahlDE(Math.round(summe * 1000) / 1000, 3)}</td>
              <td>{z.pos.einheit}</td>
            </tr>
          </tfoot>
        )}
      </table>
      <div className="button-row">
        <button type="button" onClick={onNeu}>
          <Symbol name="plus" /> Zeile hinzufügen
        </button>
      </div>
      <p className="muted small-text">Ansatz als Rechnung, z. B. „2 × 3,50 × 2,75“ oder „(4,20 + 3,10) * 2“; Abzüge mit Minus („-1,01 * 2,135“); erlaubt sind + − × * / : und Klammern.</p>
    </div>
  );
}

/** Rechenansatz: übernimmt beim Verlassen; ungültige Rechnung rot mit Hinweis */
function AnsatzFeld({
  zeile,
  fehler,
  autoFocus,
  nr,
  onAendern,
}: {
  zeile: AufmassZeile;
  fehler: boolean;
  autoFocus: boolean;
  nr: number;
  onAendern: (id: string, patch: Partial<Omit<AufmassZeile, 'oz'>>) => void;
}) {
  return (
    <span title={fehler ? 'Keine gültige Rechnung – erlaubt sind Zahlen, + − × * / : und Klammern' : undefined}>
      <TextField
        value={zeile.ansatz}
        onChange={(t) => onAendern(zeile.id, { ansatz: t })}
        ungueltig={fehler}
        autoFocus={autoFocus}
        label={`Ansatz, Zeile ${nr}`}
      />
    </span>
  );
}

/** ohne gewählte Position: Hinweis und Zeilen, deren OZ zu keiner Position passt (OZ ändern ordnet sie neu zu) */
function OhnePositionPanel({ zeilen, onZuordnen, onLoeschen }: { zeilen: AufmassZeile[]; onZuordnen: (id: string, oz: string) => void; onLoeschen: (z: AufmassZeile) => void }) {
  return (
    <div className="ava-panel ava-aufmass-panel">
      <Leerzustand klein>Links eine Position wählen – hier stehen dann ihre Aufmaßzeilen.</Leerzustand>
      {zeilen.length > 0 && (
        <>
          <div className="meldung warnung">
            {zeilen.length === 1 ? '1 Aufmaßzeile passt' : `${zeilen.length} Aufmaßzeilen passen`} zu keiner Position (z. B. weil die Position entfernt wurde). Mit der richtigen OZ ordnen sie sich wieder zu.
          </div>
          <table className="summary-table text felder">
            <thead>
              <tr>
                <th>OZ</th>
                <th>Ansatz</th>
                <th>
                  <span className="unsichtbar">Aktionen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((x, i) => (
                <tr key={x.id}>
                  <td>
                    <TextField
                      value={x.oz}
                      title={x.oz}
                      onChange={(t) => {
                        // wer nur die Nummer berichtigt, lässt den Zusatz stehen
                        const oz = t.replace(OHNE_POSITION, '').trim();
                        if (oz) onZuordnen(x.id, oz);
                        // das Feld zeigt den gespeicherten Wert, bis die neue OZ geschrieben ist (Rückfrage „LV zuerst speichern?“)
                        return false;
                      }}
                      label={`OZ der Zeile ${i + 1}`}
                    />
                  </td>
                  <td title={x.text}>{x.ansatz}</td>
                  <td>
                    <EntfernenKnopf was={`Zeile ${i + 1}`} aktion={() => onLoeschen(x)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
