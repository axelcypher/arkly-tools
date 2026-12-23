import { zeigeHinweis } from '@core/ui/Hinweis';
import { Leerzustand } from '@core/ui/Leerzustand';
import { anzahl } from '@core/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { eingabeAbschliessen } from '@core/platform/eingabe';
import { Modal } from '@core/ui/Dialog';
import { MenueKnopf, zeigeMenue, type MenuePunkt } from '@core/ui/Menue';
import { bestaetigen, frageText, meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { alsText } from '../../format/rtf';
import type { Hinweis, Lv, Position } from '../../lv/modell';
import type { VorlagenArt, Vorlagetext } from '../../lv/textbibliothek';
import {
  gleicheVorlage,
  gruppeUmbenennen,
  gruppeVorschlag,
  gruppeVorwahl,
  neueVorlage,
  VORLAGEN_ART_MEHRZAHL,
  VORLAGEN_ART_NAME,
  vorlageAendern,
  vorlageAusHinweis,
  vorlageAusPosition,
  vorlageDuplizieren,
  vorlageErsetzen,
  vorlagenAendern,
  vorlagenArt,
  vorlagenAusLv,
  vorlagenEntfernen,
  vorlagenGruppen,
  vorlagenLaden,
  vorlagenSortiert,
  vorlagenSuchen,
  vorlagenVerschieben,
  zuletztGruppe,
  zuletztGruppeMerken,
} from '../../lv/textbibliothek';
import { useAva } from '../../store';
import { Field, NumberField, TextField } from '@core/ui/fields';
import { datumDE } from '../../anzeige';
import { EINHEITEN } from './einheiten';
import { Langtext } from './Langtext';
import { GruppeDialog, GruppenWahl } from './VorlagenGruppe';

const ALLE_ARTEN: VorlagenArt[] = ['position', 'vorbemerkung', 'hinweis'];
const kurztextFeld = () => document.querySelector<HTMLInputElement>('.ava-bibliothek [data-feld="vorlage-kurztext"]');
const SCHREIBFEHLER = 'Die Vorlagetexte im gemeinsamen Konfigurationsordner ließen sich nicht schreiben.';

/** „3 Vorlagen“ bzw. „1 Vorlage“ */
const anzahlText = (n: number) => anzahl(n, 'Vorlage', 'Vorlagen');

/** „den Hinweis“ / „die Position“ – für Sätze über eine Vorlage */
const artMitArtikel = (v: Pick<Vorlagetext, 'art'>) => (vorlagenArt(v) === 'hinweis' ? 'den Hinweis' : `die ${VORLAGEN_ART_NAME[vorlagenArt(v)]}`);

/**
 * Vorlagetexte des Büros (Positionen, Vorbemerkungen, Hinweise) – Bibliothek und Editor in einem:
 * links die Gruppen, in der Mitte die Vorlagen (Mehrfachauswahl mit Strg/Umschalt), rechts die gewählte Vorlage zum
 * Bearbeiten (Art, Gruppe, Kurztext, Langtext mit Formatierung, Einheit, Kostengruppe, Richtpreis). Änderungen gelten
 * beim Verlassen eines Felds und landen sofort im gemeinsamen Konfigurationsordner.
 *
 * Mit `onUebernehmen` zusätzlich zum Einfügen ins LV; `arten` beschränkt die Auswahl (z. B. nur Positionen, wenn
 * die Texte einer Position ersetzt werden).
 */
export function Textbibliothek({
  onClose,
  onUebernehmen,
  ersetzen = false,
  arten = ALLE_ARTEN,
  startArt = '',
}: {
  onClose: () => void;
  onUebernehmen?: (v: Vorlagetext) => void;
  ersetzen?: boolean;
  arten?: VorlagenArt[];
  /** vorgewählter Art-Filter (z. B. Vorbemerkungen an einer Vorbemerkung) */
  startArt?: VorlagenArt | '';
}) {
  const [liste, setListe] = useState<Vorlagetext[] | null>(null);
  const [suche, setSuche] = useState('');
  /** gewählte Gruppe; `null` = alle Gruppen (eine leere Gruppe „“ gibt es bei Altdaten) */
  const [gruppe, setGruppe] = useState<string | null>(null);
  const [art, setArt] = useState<VorlagenArt | ''>(startArt);
  const [auswahl, setAuswahl] = useState<string[]>([]);
  /** Anfang (Anker) und bewegtes Ende (Fokus) der Auswahl */
  const anker = useRef<string | null>(null);
  const fokus = useRef<string | null>(null);
  /** angelegte, noch leere Gruppen (Gruppen bestehen sonst nur aus ihren Vorlagen) */
  const [leereGruppen, setLeereGruppen] = useState<string[]>([]);
  const [dialog, setDialog] = useState<{ art: 'ausLv' } | { art: 'verschieben'; ids: string[] } | null>(null);
  /** in diesem Dialog neu angelegte Vorlagen – bleiben sie leer, fallen sie beim Schließen weg */
  const angelegt = useRef<string[]>([]);
  const lv = useAva((s) => s.lv);

  useEffect(() => {
    vorlagenLaden().then(setListe, (e) => {
      setListe([]);
      void meldung('Vorlagetexte nicht lesbar', 'Die Vorlagetexte im gemeinsamen Konfigurationsordner ließen sich nicht lesen.', e);
    });
  }, []);

  /** in den gemeinsamen Ordner schreiben; Fehler melden */
  const schreiben = async (f: (alt: Vorlagetext[]) => Vorlagetext[], titel: string): Promise<Vorlagetext[] | null> => {
    try {
      const neu = await vorlagenAendern(f);
      setListe(neu);
      return neu;
    } catch (e) {
      await meldung(titel, SCHREIBFEHLER, e);
      return null;
    }
  };

  const schliessen = () => {
    // laufende Eingabe (Kurztext, Langtext …) zuerst übernehmen – ihr Schreibvorgang reiht sich vor dem folgenden ein
    eingabeAbschliessen();
    // leer gebliebene neue Vorlagen erst im Schreibvorgang bestimmen: erst dann ist die gerade übernommene Eingabe drin
    const neue = angelegt.current;
    if (neue.length)
      void vorlagenAendern((alt) =>
        vorlagenEntfernen(
          alt,
          alt.filter((x) => neue.includes(x.id) && !x.kurztext.trim() && !alsText(x.langtext).trim()).map((x) => x.id),
        ),
      ).catch(() => undefined);
    onClose();
  };

  const gruppen = useMemo(() => vorlagenGruppen(liste ?? [], leereGruppen), [liste, leereGruppen]);
  const gruppenNamen = useMemo(() => gruppen.map((g) => g.name), [gruppen]);
  const welcheArten = art ? [art] : arten;
  /** Treffer von Suche und Filtern – gewählte Vorlagen bleiben dabei, auch wenn eine Änderung sie aus dem Filter nimmt
   *  (sonst spränge der Editor auf eine andere Vorlage); ein Wechsel von Suche oder Filter setzt die Auswahl zurück */
  const treffer = useMemo(() => {
    const t = vorlagenSuchen(liste ?? [], suche, gruppe ?? undefined, welcheArten);
    const dazu = (liste ?? []).filter((x) => auswahl.includes(x.id) && !t.includes(x) && arten.includes(vorlagenArt(x)));
    return vorlagenSortiert([...t, ...dazu]);
  }, [liste, suche, gruppe, welcheArten, auswahl]);
  const markiert = treffer.filter((x) => auswahl.includes(x.id));
  const v = markiert.length === 1 ? markiert[0] : null;
  // ohne Auswahl die erste Vorlage wählen (sichtbar und verbindlich – Entf und Strg wirken nur auf die Auswahl)
  useEffect(() => {
    if (!markiert.length && treffer.length) {
      setAuswahl([treffer[0].id]);
      anker.current = fokus.current = treffer[0].id;
    }
  }, [markiert.length, treffer]);
  const filtern = (f: () => void) => {
    f();
    setAuswahl([]);
  };
  const gruppeWaehlen = (g: string | null) => gruppe !== g && filtern(() => setGruppe(g));

  /** Mehrfachauswahl wie im Dateimanager: Klick wählt, Strg+Klick schaltet um, Umschalt erweitert vom Anker bis hier */
  const bereich = (von: string | null, bis: string) => {
    const a = treffer.findIndex((x) => x.id === von);
    const b = treffer.findIndex((x) => x.id === bis);
    return a < 0 ? [bis] : treffer.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id);
  };
  const waehlen = (id: string, e?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }) => {
    fokus.current = id;
    if (e?.shiftKey && anker.current) return setAuswahl(bereich(anker.current, id));
    anker.current = id;
    if (e?.ctrlKey || e?.metaKey) setAuswahl(auswahl.includes(id) ? auswahl.filter((x) => x !== id) : [...auswahl, id]);
    else setAuswahl([id]);
  };
  const zeigen = (id: string) => requestAnimationFrame(() => document.getElementById(`ava-vorlage-${id}`)?.scrollIntoView({ block: 'nearest' }));

  const uebernehmen = (x: Vorlagetext) => {
    if (!onUebernehmen) return;
    eingabeAbschliessen();
    onUebernehmen(x);
    schliessen();
  };

  // ---------- Vorlagen ----------

  /** neue, leere Vorlage – in der gewählten Gruppe, sonst der zuletzt benutzten */
  const anlegen = (a: VorlagenArt) => {
    const zuletzt = zuletztGruppe();
    void anlegenIn(a, gruppe ?? ((zuletzt && gruppenNamen.includes(zuletzt) ? zuletzt : gruppenNamen.find(Boolean)) || 'Allgemein'));
  };
  const anlegenIn = async (a: VorlagenArt, g: string) => {
    const neu = neueVorlage(a, g);
    if (!(await schreiben((alt) => [...alt, neu], 'Vorlage nicht angelegt'))) return;
    angelegt.current.push(neu.id);
    setLeereGruppen((l) => l.filter((x) => x !== g));
    setSuche('');
    if (art && art !== a) setArt(a);
    setAuswahl([neu.id]);
    anker.current = fokus.current = neu.id;
    zeigen(neu.id);
    requestAnimationFrame(() => kurztextFeld()?.focus());
  };

  const aendern = (id: string, patch: Parameters<typeof vorlageAendern>[2]) => void schreiben((alt) => vorlageAendern(alt, id, patch), 'Vorlage nicht geändert');

  const duplizieren = async (x: Vorlagetext) => {
    let kopie: Vorlagetext | null = null;
    const neu = await schreiben((alt) => {
      const r = vorlageDuplizieren(alt, x.id);
      kopie = r.kopie;
      return r.liste;
    }, 'Vorlage nicht dupliziert');
    const k = kopie as Vorlagetext | null;
    if (neu && k) {
      setAuswahl([k.id]);
      anker.current = fokus.current = k.id;
      zeigen(k.id);
    }
  };

  const entfernen = async (xs: Vorlagetext[]) => {
    if (!xs.length) return;
    const frage = xs.length === 1 ? `„${xs[0].kurztext || 'Ohne Kurztext'}“ aus den Vorlagetexten des Büros entfernen?` : `${anzahlText(xs.length)} aus den Vorlagetexten des Büros entfernen?`;
    if (!(await bestaetigen(xs.length === 1 ? 'Vorlage entfernen?' : 'Vorlagen entfernen?', `${frage} Das gilt für alle Arbeitsplätze.`, 'Entfernen', true))) return;
    const ids = xs.map((x) => x.id);
    // danach die nächste Vorlage der Liste wählen
    const i = treffer.findIndex((x) => x.id === ids[0]);
    const rest = treffer.filter((x) => !ids.includes(x.id));
    if (await schreiben((alt) => vorlagenEntfernen(alt, ids), 'Vorlagen nicht entfernt')) {
      const naechste = rest[Math.min(Math.max(i, 0), rest.length - 1)];
      setAuswahl(naechste ? [naechste.id] : []);
      anker.current = fokus.current = naechste?.id ?? null;
    }
  };

  const verschieben = async (ids: string[], ziel: string) => {
    if (await schreiben((alt) => vorlagenVerschieben(alt, ids, ziel), 'Vorlagen nicht verschoben')) {
      setLeereGruppen((l) => l.filter((x) => x !== ziel));
      zuletztGruppeMerken(ziel);
    }
  };

  // ---------- Gruppen ----------

  const gruppeAnlegen = async () => {
    const name = (
      await frageText(
        'Neue Gruppe',
        '',
        'Anlegen',
        'Name der Gruppe, z. B. ein Gewerk („Fliesenarbeiten“) oder ein Thema („Allgemeine Vorbemerkungen“). Die Gruppe bleibt erhalten, sobald sie eine Vorlage enthält.',
      )
    )?.trim();
    if (!name) return;
    if (!gruppenNamen.includes(name)) setLeereGruppen((l) => [...l, name]);
    gruppeWaehlen(name);
  };

  const gruppeNeuBenennen = async (alt: string) => {
    const neu = (
      await frageText('Gruppe umbenennen', alt, 'Umbenennen', `Alle Vorlagen der Gruppe „${alt}“ bekommen den neuen Namen. Heißt schon eine Gruppe so, werden beide zusammengeführt.`)
    )?.trim();
    if (!neu || neu === alt) return;
    if (gruppenNamen.includes(neu) && !(await bestaetigen('Gruppen zusammenführen?', `Die Gruppe „${neu}“ gibt es schon. Die Vorlagen aus „${alt}“ kommen dazu.`, 'Zusammenführen'))) return;
    setLeereGruppen((l) => l.map((x) => (x === alt ? neu : x)));
    if (await schreiben((l) => gruppeUmbenennen(l, alt, neu), 'Gruppe nicht umbenannt')) {
      if (gruppe === alt) setGruppe(neu);
    }
  };

  const gruppeLoeschen = async (name: string) => {
    const n = (liste ?? []).filter((x) => x.gruppe === name).length;
    if (
      n &&
      !(await bestaetigen(
        'Gruppe löschen?',
        `Die Gruppe „${name}“ mit ${anzahlText(n)} löschen? Das gilt für alle Arbeitsplätze. Wer die Vorlagen behalten will, verschiebt sie vorher in eine andere Gruppe.`,
        'Löschen',
        true,
      ))
    )
      return;
    setLeereGruppen((l) => l.filter((x) => x !== name));
    if (n && !(await schreiben((alt) => alt.filter((x) => x.gruppe !== name), 'Gruppe nicht gelöscht'))) return;
    if (gruppe === name) gruppeWaehlen(null);
  };

  const gruppenPunkte = (name: string): MenuePunkt[] => [
    { text: 'Umbenennen …', aktion: () => void gruppeNeuBenennen(name) },
    { text: 'Neue Vorlage hier', unter: arten.map((a) => ({ text: VORLAGEN_ART_NAME[a], aktion: () => (gruppeWaehlen(name), void anlegenIn(a, name)) })) },
    { trenner: true },
    { text: 'Gruppe löschen …', gefahr: true, aktion: () => void gruppeLoeschen(name) },
  ];
  // ---------- aus dem LV ----------

  const ausLvUebernehmen = async (g: string) => {
    setDialog(null);
    if (!lv) return;
    let neue: Vorlagetext[] = [];
    // die neuen Einträge im Schreibvorgang zählen (andere Arbeitsplätze können inzwischen geschrieben haben)
    const neu = await schreiben((alt) => {
      neue = vorlagenAusLv(lv.lv, g, alt);
      return [...alt, ...neue];
    }, 'Vorlagetexte nicht ergänzt');
    if (!neu) return;
    zuletztGruppeMerken(g);
    setLeereGruppen((l) => l.filter((x) => x !== g));
    const zahl = (n: number, eins: string, mehr: string) => (n ? anzahl(n, eins, mehr) : '');
    const teile = [
      zahl(neue.filter((x) => vorlagenArt(x) === 'position').length, 'Position', 'Positionen'),
      zahl(neue.filter((x) => vorlagenArt(x) === 'vorbemerkung').length, 'Vorbemerkung', 'Vorbemerkungen'),
      zahl(neue.filter((x) => vorlagenArt(x) === 'hinweis').length, 'Hinweis', 'Hinweise'),
    ].filter(Boolean);
    const aufzaehlung = teile.length > 1 ? `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}` : teile[0];
    if (neue.length) gruppeWaehlen(g);
    zeigeHinweis({
      id: 'vorlagetexte',
      text: neue.length ? `${aufzaehlung} aus „${lv.lv.kopf.bezeichnung}“ in die Gruppe „${g}“ übernommen.` : 'Alle Positionen, Vorbemerkungen und Hinweise dieses LV stehen schon in den Vorlagetexten.',
    });
  };

  // ---------- Bedienung der Liste ----------

  const vorlagenPunkte = (xs: Vorlagetext[]): MenuePunkt[] => {
    const eine = xs.length === 1 ? xs[0] : null;
    return [
      ...(onUebernehmen && eine ? ([{ text: einfuegenText(eine), aktion: () => uebernehmen(eine) }, { trenner: true }] satisfies MenuePunkt[]) : []),
      { text: 'Duplizieren', tasten: 'Strg+D', deaktiviert: !eine, hinweis: eine ? undefined : 'Erst genau eine Vorlage wählen', aktion: () => eine && void duplizieren(eine) },
      { text: 'Verschieben nach …', aktion: () => setDialog({ art: 'verschieben', ids: xs.map((x) => x.id) }) },
      { trenner: true },
      { text: xs.length === 1 ? 'Entfernen' : `${anzahlText(xs.length)} entfernen`, tasten: 'Entf', gefahr: true, aktion: () => void entfernen(xs) },
    ];
  };
  const einfuegenText = (x: Vorlagetext) => (ersetzen ? 'Texte übernehmen' : `Als ${VORLAGEN_ART_NAME[vorlagenArt(x)]} einfügen`);

  /** ↑/↓ (mit Umschalt erweitern), Pos1/Ende – im Suchfeld und in der Liste */
  const bewegen = (e: React.KeyboardEvent) => {
    if (!treffer.length) return false;
    const aktuell = fokus.current && treffer.some((x) => x.id === fokus.current) ? fokus.current : markiert[0]?.id;
    const i = treffer.findIndex((x) => x.id === aktuell);
    const n = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? treffer.length - 1 : null;
    if (n === null) return false;
    e.preventDefault();
    const ziel = treffer[Math.max(0, Math.min(treffer.length - 1, n))].id;
    if (!anker.current || !treffer.some((x) => x.id === anker.current)) anker.current = aktuell ?? ziel;
    waehlen(ziel, { shiftKey: e.shiftKey });
    zeigen(ziel);
    return true;
  };

  const suchTasten = (e: React.KeyboardEvent) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && bewegen(e)) return;
    if (e.key === 'Enter' && v) {
      e.preventDefault();
      if (onUebernehmen) uebernehmen(v);
      else kurztextFeld()?.focus();
    }
  };

  const listenTasten = (e: React.KeyboardEvent) => {
    if (bewegen(e)) return;
    const strg = e.ctrlKey || e.metaKey;
    if (strg && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setAuswahl(treffer.map((x) => x.id));
    } else if (strg && e.key.toLowerCase() === 'd' && v) {
      e.preventDefault();
      void duplizieren(v);
    } else if (e.key === 'Delete' && markiert.length) {
      e.preventDefault();
      void entfernen(markiert);
    } else if (e.key === 'Enter' && v) {
      e.preventDefault();
      if (onUebernehmen) uebernehmen(v);
      else kurztextFeld()?.focus();
    } else if (e.key === 'F2' && v) {
      e.preventDefault();
      kurztextFeld()?.focus();
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      const el = markiert[0] && document.getElementById(`ava-vorlage-${markiert[0].id}`);
      if (!el) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zeigeMenue(
        new MouseEvent('contextmenu', { clientX: r.left + 12, clientY: r.top + Math.min(r.height, 24) }),
        vorlagenPunkte(markiert),
        markiert.length === 1 ? markiert[0].kurztext : anzahlText(markiert.length),
      );
    }
  };

  /** Gruppenliste: ↑/↓, Pos1/Ende wählen; F2 umbenennen, Entf löschen, Kontextmenütaste */
  const gruppenTasten = (e: React.KeyboardEvent) => {
    const eintraege: (string | null)[] = [null, ...gruppenNamen];
    const i = eintraege.indexOf(gruppe);
    const n = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? eintraege.length - 1 : null;
    if (n !== null) {
      e.preventDefault();
      const ziel = Math.max(0, Math.min(eintraege.length - 1, n));
      gruppeWaehlen(eintraege[ziel]);
      requestAnimationFrame(() => document.getElementById(`ava-gruppe-${ziel}`)?.scrollIntoView({ block: 'nearest' }));
    } else if (gruppe !== null && e.key === 'F2') {
      e.preventDefault();
      void gruppeNeuBenennen(gruppe);
    } else if (gruppe !== null && e.key === 'Delete') {
      e.preventDefault();
      void gruppeLoeschen(gruppe);
    } else if (gruppe !== null && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
      const el = document.getElementById(`ava-gruppe-${i}`);
      if (!el) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zeigeMenue(new MouseEvent('contextmenu', { clientX: r.left + 12, clientY: r.top + Math.min(r.height, 24) }), gruppenPunkte(gruppe), gruppe || '(ohne Gruppe)');
    }
  };

  /** Vorlagen per Ziehen in eine Gruppe verschieben */
  const ziehen = useRef<string[] | null>(null);
  /** Gruppe unter den gezogenen Vorlagen */
  const [zielGruppe, setZielGruppe] = useState<string | null>(null);

  /** Leere Liste: „Keine Treffer“ nur, wenn Suche oder Filter etwas wegnehmen, sonst sagen, wie Vorlagen entstehen */
  const leerText = () => {
    if (gruppe !== null && !(liste ?? []).some((x) => x.gruppe === gruppe))
      return `Die Gruppe „${gruppe}“ ist noch leer – „Hinzufügen“ legt hier eine Vorlage an, oder Vorlagen aus der Liste hierher ziehen. Leer bleibt sie nur bis zum Schließen.`;
    if (vorlagenSuchen(liste ?? [], '', gruppe ?? undefined, welcheArten).length) return 'Keine Treffer.';
    if (liste?.length || welcheArten.every((a) => a !== 'position'))
      return `Noch keine Vorlagen für ${welcheArten.map((a) => VORLAGEN_ART_MEHRZAHL[a]).join(' und ')} – mit „Hinzufügen“ anlegen, im Eigenschaftsbereich „Als Vorlage speichern …“ oder „Aus diesem LV übernehmen …“.`;
    return 'Noch keine Vorlagetexte – mit „Hinzufügen“ anlegen, „Aus diesem LV übernehmen …“ oder im Eigenschaftsbereich „Als Vorlage speichern …“.';
  };

  /** Art-Marke in der Liste nur, wenn mehrere Arten gemischt erscheinen */
  const zeigeArt = arten.length > 1 && !art;
  const gesamt = vorlagenSuchen(liste ?? [], '', undefined, welcheArten).length;
  const zaehlen = (g: string) => vorlagenSuchen(liste ?? [], '', g, welcheArten).length;

  return (
    <Modal kopf titel="Vorlagetexte" onClose={schliessen} tabelle className="ava-bibliothek">
      <div className="ava-bib-filter">
        <input
          autoFocus
          type="search"
          placeholder="Suchen in Kurz- und Langtext …"
          aria-label={onUebernehmen ? 'Vorlagetexte durchsuchen – ↑/↓ wählen, Enter übernimmt' : 'Vorlagetexte durchsuchen – ↑/↓ wählen, Enter bearbeitet'}
          aria-controls="ava-vorlagen"
          aria-activedescendant={v ? `ava-vorlage-${v.id}` : undefined}
          value={suche}
          onChange={(e) => {
            const t = e.target.value;
            filtern(() => setSuche(t));
          }}
          onKeyDown={suchTasten}
        />
        {arten.length > 1 && (
          <select
            value={art}
            onChange={(e) => {
              const a = e.target.value as VorlagenArt | '';
              filtern(() => setArt(a));
            }}
            aria-label="Art"
          >
            <option value="">Alle Arten</option>
            {arten.map((a) => (
              <option key={a} value={a}>
                {VORLAGEN_ART_MEHRZAHL[a]}
              </option>
            ))}
          </select>
        )}
        <MenueKnopf
          punkte={() => arten.map((a) => ({ text: VORLAGEN_ART_NAME[a], aktion: () => void anlegen(a) }))}
          title={`Neue, leere Vorlage${gruppe ? ` in der Gruppe „${gruppe}“` : ''} anlegen`}
          name="Vorlage hinzufügen"
        >
          <Symbol name="plus" /> Hinzufügen
        </MenueKnopf>
        {lv && (
          <button onClick={() => setDialog({ art: 'ausLv' })} title="Alle Positionen, Vorbemerkungen und Hinweise des geöffneten LV als Vorlagen aufnehmen (gleiche Texte nur einmal)">
            Aus diesem LV übernehmen …
          </button>
        )}
      </div>
      <div className="ava-bib-koerper">
        <div className="ava-bib-gruppen">
          <ul
            className="list"
            role="listbox"
            aria-label="Gruppen – F2 umbenennen, Entf löschen"
            tabIndex={0}
            aria-activedescendant={`ava-gruppe-${gruppe === null ? 0 : gruppenNamen.indexOf(gruppe) + 1}`}
            onKeyDown={gruppenTasten}
          >
            <li id="ava-gruppe-0" role="option" aria-selected={gruppe === null} className={gruppe === null ? 'active' : ''} onClick={() => gruppeWaehlen(null)}>
              <span>Alle Gruppen</span>
              <span className="muted small-text num">{gesamt}</span>
            </li>
            {gruppen.map((g, i) => (
              <li
                key={g.name}
                id={`ava-gruppe-${i + 1}`}
                role="option"
                aria-selected={gruppe === g.name}
                className={gruppe === g.name ? 'active' : ''}
                title={g.name}
                onClick={() => gruppeWaehlen(g.name)}
                onDoubleClick={() => void gruppeNeuBenennen(g.name)}
                onContextMenu={(e) => (gruppeWaehlen(g.name), zeigeMenue(e, gruppenPunkte(g.name), g.name || '(ohne Gruppe)'))}
                data-ziehen={zielGruppe === g.name ? 'hinein' : undefined}
                onDragOver={(e) => {
                  if (!ziehen.current) return;
                  e.preventDefault();
                  setZielGruppe(g.name);
                }}
                onDragLeave={() => setZielGruppe(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setZielGruppe(null);
                  if (ziehen.current) void verschieben(ziehen.current, g.name);
                  ziehen.current = null;
                }}
              >
                <span className="kuerzen">{g.name || '(ohne Gruppe)'}</span>
                <span className="muted small-text num">{zaehlen(g.name)}</span>
              </li>
            ))}
          </ul>
          <div className="button-row ava-bib-gruppen-knoepfe">
            <button className="small" onClick={() => void gruppeAnlegen()} title="Neue, leere Gruppe anlegen">
              Neue Gruppe …
            </button>
            <button
              className="small"
              disabled={gruppe === null}
              onClick={() => gruppe !== null && void gruppeNeuBenennen(gruppe)}
              title={gruppe !== null ? `Gruppe „${gruppe}“ umbenennen (alle Vorlagen darin; F2)` : 'Erst eine Gruppe wählen'}
            >
              Umbenennen …
            </button>
            <button
              className="small danger"
              disabled={gruppe === null}
              onClick={() => gruppe !== null && void gruppeLoeschen(gruppe)}
              title={gruppe !== null ? `Gruppe „${gruppe}“ mit ihren Vorlagen löschen (Entf)` : 'Erst eine Gruppe wählen'}
            >
              Löschen …
            </button>
          </div>
        </div>
        <ul
          className="list ava-bib-liste"
          id="ava-vorlagen"
          role="listbox"
          aria-multiselectable="true"
          aria-label="Vorlagetexte – Strg/Umschalt für mehrere"
          aria-activedescendant={markiert.length ? `ava-vorlage-${fokus.current && markiert.some((x) => x.id === fokus.current) ? fokus.current : markiert[0].id}` : undefined}
          tabIndex={0}
          onKeyDown={listenTasten}
        >
          {liste === null && (
            <li role="none">
              <Leerzustand klein>Wird gelesen …</Leerzustand>
            </li>
          )}
          {liste && !treffer.length && (
            <li role="none">
              <Leerzustand klein>{leerText()}</Leerzustand>
            </li>
          )}
          {treffer.map((x) => (
            <li
              key={x.id}
              id={`ava-vorlage-${x.id}`}
              role="option"
              aria-selected={markiert.includes(x)}
              className={[markiert.includes(x) && 'active', markiert.length > 1 && fokus.current === x.id && 'fokus'].filter(Boolean).join(' ')}
              draggable
              onDragStart={(e) => {
                ziehen.current = markiert.includes(x) ? markiert.map((m) => m.id) : [x.id];
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', x.kurztext);
              }}
              onDragEnd={() => {
                ziehen.current = null;
                setZielGruppe(null);
              }}
              onClick={(e) => waehlen(x.id, e)}
              onDoubleClick={() => (onUebernehmen ? uebernehmen(x) : kurztextFeld()?.focus())}
              onContextMenu={(e) => {
                const xs = markiert.includes(x) ? markiert : [x];
                if (!markiert.includes(x)) waehlen(x.id);
                zeigeMenue(e, vorlagenPunkte(xs), xs.length === 1 ? x.kurztext : anzahlText(xs.length));
              }}
            >
              <span className="muted small-text">
                {(gruppe === null || x.gruppe !== gruppe) && x.gruppe}
                {zeigeArt && <span className={(gruppe === null || x.gruppe !== gruppe) && x.gruppe ? 'marke ava-nach-text' : 'marke'}>{VORLAGEN_ART_NAME[vorlagenArt(x)]}</span>}
                {x.einheit && <span className="ava-bib-einheit">{x.einheit}</span>}
              </span>
              <div className={x.kurztext ? undefined : 'muted'}>{x.kurztext || '(ohne Kurztext)'}</div>
            </li>
          ))}
        </ul>
        <div className="ava-bib-vorschau">
          {v ? (
            <VorlageEditor key={v.id} v={v} gruppen={gruppenNamen} aendern={(p) => aendern(v.id, p)} zurListe={() => document.getElementById('ava-vorlagen')?.focus()} />
          ) : markiert.length > 1 ? (
            <div className="ava-bib-mehrere">
              <h4>{anzahlText(markiert.length)} gewählt</h4>
              <ul className="muted small-text">
                {markiert.slice(0, 8).map((x) => (
                  <li key={x.id}>{x.kurztext || '(ohne Kurztext)'}</li>
                ))}
                {markiert.length > 8 && <li>… und {markiert.length - 8} weitere</li>}
              </ul>
            </div>
          ) : (
            <Leerzustand>Eine Vorlage wählen – oder mit „Hinzufügen“ anlegen.</Leerzustand>
          )}
        </div>
      </div>
      <div className="dialog-buttons ava-bib-knoepfe">
        <button disabled={!v} onClick={() => v && void duplizieren(v)} title={v ? 'Kopie dieser Vorlage anlegen (Strg+D)' : 'Erst genau eine Vorlage wählen'}>
          Duplizieren
        </button>
        <button
          disabled={!markiert.length}
          onClick={() => setDialog({ art: 'verschieben', ids: markiert.map((x) => x.id) })}
          title={markiert.length ? 'In eine andere oder neue Gruppe verschieben (auch per Ziehen auf eine Gruppe)' : 'Erst Vorlagen wählen'}
        >
          Verschieben nach …
        </button>
        <button className="danger" disabled={!markiert.length} onClick={() => void entfernen(markiert)} title={markiert.length ? 'Aus den Vorlagetexten des Büros entfernen (Entf)' : 'Erst Vorlagen wählen'}>
          {markiert.length > 1 ? `${anzahlText(markiert.length)} entfernen` : 'Entfernen'}
        </button>
        <span className="tb-spacer" />
        <button onClick={schliessen}>Schließen</button>
        {onUebernehmen && (
          <button className="primary" disabled={!v} title={v ? undefined : 'Erst genau eine Vorlage wählen'} onClick={() => v && uebernehmen(v)}>
            {v ? einfuegenText(v) : 'Einfügen'}
          </button>
        )}
      </div>
      {dialog?.art === 'ausLv' && lv && (
        <GruppeDialog
          titel="Aus diesem LV übernehmen"
          text={`Alle Positionen, Vorbemerkungen und Hinweise aus „${lv.lv.kopf.bezeichnung}“ kommen in diese Gruppe. Gleiche Texte, die schon gespeichert sind, werden übersprungen.`}
          knopf="Übernehmen"
          gruppen={gruppenNamen}
          vorwahl={gruppeVorwahl(gruppenNamen, gruppeVorschlag(lv.lv), zuletztGruppe())}
          onOk={(g) => void ausLvUebernehmen(g)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.art === 'verschieben' && (
        <GruppeDialog
          titel="Verschieben nach"
          text={
            dialog.ids.length === 1 ? `In welche Gruppe soll „${(liste ?? []).find((x) => x.id === dialog.ids[0])?.kurztext ?? ''}“?` : `In welche Gruppe sollen die ${anzahlText(dialog.ids.length)}?`
          }
          knopf="Verschieben"
          gruppen={gruppenNamen}
          vorwahl={{ gruppe: '', neu: false }}
          onOk={(g) => {
            setDialog(null);
            void verschieben(dialog.ids, g);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </Modal>
  );
}

/** rechte Seite: eine Vorlage bearbeiten (jedes Feld übernimmt beim Verlassen) */
function VorlageEditor({ v, gruppen, aendern, zurListe }: { v: Vorlagetext; gruppen: string[]; aendern: (p: Parameters<typeof vorlageAendern>[2]) => void; zurListe: () => void }) {
  const a = vorlagenArt(v);
  /** aus der Position wird eine Vorbemerkung bzw. ein Hinweis: Einheit, Kostengruppe und Richtpreis fallen weg – vorher fragen */
  const artWechseln = async (neu: VorlagenArt) => {
    const weg = [v.einheit && 'Einheit', v.kostengruppe && 'Kostengruppe', v.richtpreis !== undefined && 'Richtpreis'].filter(Boolean);
    if (a === 'position' && neu !== 'position' && weg.length) {
      const liste = weg.length > 1 ? `${weg.slice(0, -1).join(', ')} und ${weg[weg.length - 1]}` : weg[0];
      const art = neu === 'hinweis' ? 'ein Hinweis' : 'eine Vorbemerkung';
      if (!(await bestaetigen('Art ändern?', `Vorbemerkungen und Hinweise haben keine Einheit, Kostengruppe und keinen Richtpreis: ${liste} fallen weg, wenn die Vorlage ${art} wird.`, 'Ändern')))
        return;
    }
    aendern({ art: neu });
  };
  return (
    <div className="ava-bib-editor">
      <div className="feldraster buendig fuellend ava-feld-reihe">
        <Field label="Art">
          <select value={a} onChange={(e) => void artWechseln(e.target.value as VorlagenArt)}>
            {ALLE_ARTEN.map((x) => (
              <option key={x} value={x}>
                {VORLAGEN_ART_NAME[x]}
              </option>
            ))}
          </select>
        </Field>
        <div className="field">
          <span className="field-label">Gruppe</span>
          <GruppenWahl gruppen={gruppen} wert={v.gruppe} onChange={(gruppe) => aendern({ gruppe })} beimVerlassen />
        </div>
      </div>
      <Field label={a === 'position' ? 'Kurztext' : 'Überschrift'}>
        <TextField value={v.kurztext} onChange={(kurztext) => aendern({ kurztext })} feld="vorlage-kurztext" placeholder={a === 'position' ? 'Kurztext der Position' : 'Überschrift'} />
      </Field>
      {a === 'position' && (
        <div className="feldraster buendig fuellend ava-feld-reihe">
          <Field label="Einheit">
            <TextField value={v.einheit ?? ''} onChange={(einheit) => aendern({ einheit })} list="ava-vorlage-einheiten" />
            <datalist id="ava-vorlage-einheiten">
              {EINHEITEN.map((e) => (
                <option key={e} value={e} />
              ))}
            </datalist>
          </Field>
          <Field label="Kostengruppe (DIN 276)">
            <TextField value={v.kostengruppe ?? ''} onChange={(kostengruppe) => aendern({ kostengruppe })} />
          </Field>
          <Field label="Richtpreis, EP netto [€]" hint="Vorgabe für den Kostenansatz">
            <NumberField allowEmpty value={v.richtpreis} digits={2} onChange={(richtpreis) => aendern({ richtpreis: richtpreis ?? undefined })} />
          </Field>
        </div>
      )}
      {/* zweites Esc im Langtext verlässt nur das Feld (zurück zur Liste), der Dialog bleibt offen */}
      <div
        className="field"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.defaultPrevented && (e.target as HTMLElement).classList.contains('ava-langtext-flaeche')) {
            e.preventDefault();
            zurListe();
          }
        }}
      >
        <span className="field-label">{a === 'position' ? 'Langtext' : 'Text'}</span>
        <Langtext wert={v.langtext} onChange={(langtext) => aendern({ langtext })} zurueck="zur Liste" />
      </div>
      {v.geaendert && <p className="muted small-text">Zuletzt geändert am {datumDE(v.geaendert)}</p>}
    </div>
  );
}

/** „Als Vorlage speichern …“ im Eigenschaftsbereich: Gruppe aus den vorhandenen wählen oder neu anlegen; gleiche Vorlage ersetzen */
export function AlsVorlageSpeichern({ el, lv, onClose, onGespeichert }: { el: Position | Hinweis; lv: Lv; onClose: () => void; onGespeichert?: (text: string) => void }) {
  const [liste, setListe] = useState<Vorlagetext[] | null>(null);
  useEffect(() => {
    vorlagenLaden().then(setListe, (e) => {
      onClose();
      void meldung('Vorlagetexte nicht lesbar', 'Die Vorlagetexte im gemeinsamen Konfigurationsordner ließen sich nicht lesen.', e);
    });
  }, []); // einmal beim Öffnen
  const kandidat = (g: string) => (el.art === 'position' ? vorlageAusPosition(el, g) : vorlageAusHinweis(el, g));
  if (!liste) return null;
  const gruppen = vorlagenGruppen(liste).map((g) => g.name);
  const gleiche = gleicheVorlage(liste, kandidat(''));
  const ok = async (gruppe: string, ersetzenJa: boolean) => {
    onClose();
    try {
      let ersetzt: Vorlagetext | undefined;
      await vorlagenAendern((alt) => {
        const v = kandidat(gruppe);
        // gleiche Vorlage im Schreibvorgang neu suchen (ein anderer Arbeitsplatz kann sie inzwischen entfernt haben – dann neu)
        ersetzt = ersetzenJa ? gleicheVorlage(alt, v) : undefined;
        return ersetzt ? vorlageErsetzen(alt, ersetzt.id, { ...v, gruppe: ersetzt.gruppe }) : [...alt, v];
      });
      const ziel = (ersetzt as Vorlagetext | undefined)?.gruppe ?? gruppe;
      zuletztGruppeMerken(ziel);
      onGespeichert?.(ersetzt ? `Vorlage „${el.kurztext}“ ersetzt (Gruppe „${ziel}“).` : `Als Vorlage gespeichert (Gruppe „${ziel}“).`);
    } catch (e) {
      await meldung('Vorlage nicht gespeichert', SCHREIBFEHLER, e);
    }
  };
  const v = kandidat('');
  return (
    <GruppeDialog
      titel="Als Vorlage speichern"
      text={`${artMitArtikel(v).replace(/^./, (c) => c.toUpperCase())} „${el.kurztext || 'ohne Kurztext'}“ in die Vorlagetexte des Büros aufnehmen.`}
      knopf="Speichern"
      gruppen={gruppen}
      vorwahl={gruppeVorwahl(gruppen, gruppeVorschlag(lv), zuletztGruppe())}
      gleiche={gleiche}
      onOk={(g, e) => void ok(g, e)}
      onClose={onClose}
    />
  );
}
