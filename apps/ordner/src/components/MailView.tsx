import { anzahl } from '@core/format';
import { datumZeit, jjmmtt } from '@core/datum';
import { PfadeVerweis } from '@core/ui/Einstellungen';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { MsgKopf } from '@core/mail/msg';
import { msgKopf } from '@core/mail/msg';
import { dateiOeffnen } from '@core/platform/projektordner';
import { logger } from '@core/platform/log';
import { bestaetigen, meldung as fehlerMelden } from '@core/ui/Rueckfrage';
import { Flaeche, Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { Symbol } from '@core/ui/Symbol';
import type { Dateisystem } from '../dateisystem';
import { hatDateisystem, oeffneOrdner, tauriDateisystem, verbinde } from '../dateisystem';
import type { MailTeile, MailVorschlag, NamensBefund, Richtung } from '../mail/mailname';
import { datumGueltig, domainVon, MAIL_SCHEMA, mailName, mailNamePruefen, mailVorschlag, nachname, weiterleitungText } from '../mail/mailname';
import { eigeneDomainRaten, useMails } from '../mail/mailStore';
import type { Glied, Korrektur, Person, Ursprung } from '../mail/ursprung';
import { personAus, personText } from '../mail/ursprung';
import { ausOrdnername } from '../nummer';
import type { GeladenerOrdner } from '../projekt';
import { projektEinlesen } from '../projekt';
import { pfadGrenze, pfadZuLang } from '../plan';
import { useOrdner } from '../store';
import { ladeProjektordner } from './AssistentView';

const log = logger('mails');

interface Zeile {
  /** Pfad im Projektordner */
  pfad: string;
  /** Ordner im Projektordner ('' = Stamm) */
  ordner: string;
  datei: string;
  befund: NamensBefund;
  /** Abweichungen, die erst die Nachricht zeigt (Datum, von/an) */
  inhalt: Abweichung[];
  kopf?: MsgKopf;
  lesefehler?: string;
  vorschlag?: MailVorschlag;
  /** die Teile des neuen Namens – vorgeschlagen, von Hand änderbar */
  teile?: MailTeile;
  /** ohne Eingriff geltende Teile (aus Nachricht und bisherigem Namen) – weicht `teile` davon ab, ist die Zeile `bearbeitet` */
  vorgabe?: MailTeile;
  bearbeitet: boolean;
  gewaehlt: boolean;
  offen: boolean;
  status?: { art: 'ok' | 'fehler'; text: string };
}

/** aus Outlook hereingezogene (oder gewählte) Mail, die noch nicht im Projekt liegt */
interface NeueMail {
  id: number;
  /** Name, unter dem sie ankam (Outlook: „<Betreff>.msg“) */
  herkunft: string;
  daten: Uint8Array;
  kopf?: MsgKopf;
  lesefehler?: string;
  vorschlag?: MailVorschlag;
  teile?: MailTeile;
  /** Zielordner im Projekt ('' = Stamm) */
  ordner: string;
  /** dieselbe Mail liegt schon im Projekt (gleicher Betreff und Versand) */
  schonDa?: string;
  /** dieselbe Mail ist in dieser Ablage schon dabei (Name, unter dem sie ankam) */
  doppelt?: string;
  status?: { art: 'ok' | 'fehler'; text: string };
}

const name = (pfad: string) => pfad.split('/').pop() ?? pfad;
const ordnerVon = (pfad: string) => pfad.split('/').slice(0, -1).join('/');
/**
 * von Hand geändert? Nur, wenn sich der Name wirklich von der Vorgabe unterscheidet – wer etwas tippt und zurückstellt, hat
 * nichts Offenes. Der Projektcode zählt nicht (er gilt für alle Zeilen); ohne Vorgabe (noch nicht gelesen) gilt es als geändert
 */
const vonHandAnders = (teile: MailTeile, vorgabe: MailTeile | undefined) => !vorgabe || (['richtung', 'name', 'datum', 'thema'] as const).some((k) => teile[k] !== vorgabe[k]);
/** neu gelesene Zeile einsetzen: Was inzwischen von Hand geändert ist, bleibt */
const mitHandarbeit = (alt: Zeile, neu: Zeile): Zeile => {
  const teile = alt.bearbeitet && alt.teile ? alt.teile : neu.teile;
  return { ...neu, teile, bearbeitet: !!teile && alt.bearbeitet && vonHandAnders(teile, neu.vorgabe), offen: alt.offen };
};
const istFalsch = (z: Zeile) => !z.befund.ok || z.inhalt.length > 0;
/** dieselbe Nachricht? Betreff und Versandzeit gleich – ohne Versandzeit (Entwurf) nie */
const gleicheMail = (a: MsgKopf, b: MsgKopf) => !!a.gesendet && !!b.gesendet && a.gesendet.getTime() === b.gesendet.getTime() && a.betreff === b.betreff;
/** JJMMTT eines Tages und der Nachbartage – zum Vorfiltern der Mails, deren Kopf für den Abgleich gelesen wird */
const tageUm = (d?: Date) => (d ? [-1, 0, 1].map((v) => jjmmtt(d.getTime() + v * 86400000)) : []);
/** Klartext statt der technischen Meldung des Lesers (die steht im Tooltip und im Protokoll) */
const LESEFEHLER = 'Die Datei ist keine lesbare Outlook-Mail.';
let naechsteId = 1;
/** so viele Namen zeigt die Rückfrage vor dem Sammel-Umbenennen */
const VORSCHAU = 4;
/**
 * Desktop: Ist der vollständige Zielpfad einer Mail unter Windows zu lang? Dann ein Klartext statt der Fehlermeldung des
 * Betriebssystems beim Umbenennen bzw. Ablegen (Grenze für Dateien wie im Plan: 260 Zeichen).
 */
const zuLangText = (fs: Dateisystem | null, basis: string, pfad: string): string | null => {
  if (!fs || !basis) return null;
  const voll = verbinde(basis, pfad);
  return pfadZuLang(voll) ? `Pfad zu lang (${voll.length} Zeichen, Windows erlaubt höchstens ${pfadGrenze(false) - 1}) – Thema oder Name kürzen` : null;
};
const tag = (d?: Date) => (d ? datumZeit(d) : '–');

/**
 * Abweichung eines korrekt benannten Namens von der Nachricht: Datum, Richtung, Absender (der Name nennt die interne
 * Weiterleitung statt des ursprünglichen Absenders) bzw. ursprünglicher Absender unklar
 */
interface Abweichung {
  art: 'datum' | 'richtung' | 'absender' | 'unklar';
  text: string;
}
/** Name nennt die interne Weiterleitung statt des ursprünglichen Absenders (aus „Absender neu bestimmen“) */
const absenderFalsch = (z: Zeile) => z.inhalt.some((x) => x.art === 'absender');
/** Quelle von außen: weitergeleitet bzw. von Hand festgelegt */
const quelleAussen = (u: Ursprung) => u.art === 'weitergeleitet' || (u.art === 'korrigiert' && !u.intern);
/** Ursprung, der eine Auswahl zum Korrigieren bekommt (alle internen Weiterleitungen) */
const mitAuswahl = (u?: Ursprung): u is Ursprung => !!u && u.art !== 'direkt';

/**
 * Teile vergleichen, die aus der Nachricht folgen: Datum, Richtung bzw. – bei einer internen Weiterleitung – der
 * ursprüngliche Absender; ist der unklar, wird nichts geändert, nur darauf hingewiesen
 */
function inhaltPruefen(bisher: MailTeile | null, v: MailVorschlag, mitRichtung: boolean): Abweichung[] {
  if (!bisher) return [];
  const out: Abweichung[] = [];
  const u = v.ursprung;
  if (v.teile.datum && bisher.datum !== v.teile.datum)
    out.push({ art: 'datum', text: `Datum ${bisher.datum} – die Mail ist vom ${v.teile.datum} (${bisher.richtung === 'an' ? 'Versand' : 'Empfang'})` });
  // nennt der Name die Weiterleitung? Nur wenn dort wirklich der Weiterleiter steht (bzw. „an“) – ein von Hand anders, aber
  // richtig benannter Absender („Bauamt“ statt „Musterstadt“) bleibt unangetastet
  const weiterleiterImNamen = !!u.weiterleiter && (bisher.richtung === 'an' || bisher.name.toLowerCase() === nachname(u.weiterleiter.name, u.weiterleiter.mail).toLowerCase());
  if (u.art === 'unklar') out.push({ art: 'unklar', text: 'intern weitergeleitet – ursprünglicher Absender unklar' });
  else if (quelleAussen(u) && weiterleiterImNamen && (bisher.richtung !== 'von' || bisher.name.toLowerCase() !== v.teile.name.toLowerCase()))
    out.push({ art: 'absender', text: `Absender „${bisher.richtung} ${bisher.name}“ nennt die interne Weiterleitung – ursprünglich von ${personText(u.quelle)}` });
  else if (mitRichtung && !quelleAussen(u) && bisher.richtung !== v.teile.richtung) out.push({ art: 'richtung', text: `„${bisher.richtung}“ statt „${v.teile.richtung}“ (${v.herkunft})` });
  return out;
}

/**
 * Ursprünglicher Absender einer intern weitergeleiteten Mail: Hinweis, wenn er unklar ist, und eine Auswahl zum
 * Korrigieren (Absender aus der Kette, Treffer aus den Kontakten, „kein Absender von außen“, „andere Person …“). Die
 * Wahl wird erst mit „Übernehmen“ (oder Enter) gespeichert – Blättern mit den Pfeiltasten speichert nichts – und gilt
 * fürs ganze Büro.
 */
function UrsprungAuswahl({ u, mail, onWahl }: { u: Ursprung; mail: string; onWahl: (k: Korrektur | null) => void }) {
  const id = useId();
  /** vorgemerkte Wahl (Wert der Liste); null = keine */
  const [wahl, setWahl] = useState<string | null>(null);
  const [andere, setAndere] = useState('');
  const liste = useRef<HTMLSelectElement>(null);
  const gleich = (a: Person, b: Person) => (a.mail && b.mail ? a.mail.toLowerCase() === b.mail.toLowerCase() : !a.mail && !b.mail && a.name === b.name);
  // die von Hand gewählte Person steht vorn, die erkannte steckt in „(erkannt)“
  const personen: Person[] = [];
  for (const p of [...(u.art === 'korrigiert' && !u.intern ? [u.quelle] : []), ...u.kandidaten])
    if (!personen.some((x) => gleich(x, p)) && !(u.art === 'weitergeleitet' && gleich(p, u.quelle))) personen.push(p);
  const wert = u.art === 'korrigiert' ? (u.intern ? 'intern' : `p${personen.findIndex((p) => gleich(p, u.quelle))}`) : u.art === 'unklar' ? '' : 'auto';
  const weiterleiter = u.weiterleiter ? u.weiterleiter.name.split('|')[0].trim() || u.weiterleiter.mail : 'der Absender';
  const offen = wahl !== null && wahl !== wert;
  const andereP = personAus(andere);
  const bereit = offen && (wahl !== 'andere' || !!(andereP.name || andereP.mail));
  const zurueck = () => {
    setWahl(null);
    setAndere('');
    liste.current?.focus();
  };
  const uebernehmen = () => {
    if (!bereit || wahl === null) return;
    const k: Korrektur | null = wahl === 'auto' ? null : wahl === 'intern' ? { intern: true } : wahl === 'andere' ? { name: andereP.name, mail: andereP.mail } : personen[Number(wahl.slice(1))];
    zurueck();
    onWahl(k);
  };
  const tasten = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && bereit) {
      e.preventDefault();
      uebernehmen();
    } else if (e.key === 'Escape' && offen) {
      // nur zurücksetzen – kein übergeordneter Esc-Handler (Dialog, Rahmen) soll mit auslösen
      e.preventDefault();
      e.stopPropagation();
      zurueck();
    }
  };
  return (
    <div className={`po-mail-ursprung${u.art === 'unklar' ? ' meldung warnung' : ''}`}>
      {u.art === 'unklar' && (
        <p className="po-mail-ursprung-text">
          <strong>Intern weitergeleitet – ursprünglicher Absender unklar</strong>
          {u.hinweis ? ` (${u.hinweis})` : ''}. Bitte den Absender wählen – geraten wird nicht.
        </p>
      )}
      <div className="po-mail-ursprung-wahl">
        <label className="field-label" htmlFor={id}>
          Ursprünglicher Absender
        </label>
        <select ref={liste} id={id} value={wahl ?? wert} aria-label={`Ursprünglicher Absender für ${mail}`} onChange={(e) => setWahl(e.target.value)} onKeyDown={tasten}>
          {u.art === 'unklar' && (
            <option value="" disabled>
              – bitte wählen –
            </option>
          )}
          {u.art === 'weitergeleitet' && <option value="auto">{personText(u.quelle)} (erkannt)</option>}
          {u.art === 'intern' && <option value="auto">kein Absender von außen – {weiterleiter} (erkannt)</option>}
          {u.art === 'korrigiert' && <option value="auto">automatisch bestimmen</option>}
          {personen.map((p, i) => (
            <option key={`${p.mail}|${p.name}`} value={`p${i}`}>
              {personText(p)}
              {p.mail ? '' : ' (ohne Adresse)'}
              {u.art === 'korrigiert' && !u.intern && i === 0 ? ' (von Hand)' : ''}
            </option>
          ))}
          {u.art !== 'intern' && <option value="intern">kein Absender von außen – {weiterleiter} gilt</option>}
          <option value="andere">andere Person …</option>
        </select>
        {wahl === 'andere' && (
          <input
            className="po-mail-ursprung-andere"
            value={andere}
            aria-label="Name und Adresse des ursprünglichen Absenders"
            placeholder="Name <adresse@beispiel.example>"
            onChange={(e) => setAndere(e.target.value)}
            onKeyDown={tasten}
          />
        )}
        {offen && (
          <span className="po-mail-ursprung-knoepfe">
            <button className="small primary" disabled={!bereit} title={bereit ? undefined : 'Erst Name oder Adresse eintragen'} onClick={uebernehmen}>
              Übernehmen
            </button>
            <button className="small" onClick={zurueck}>
              Abbrechen
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

/** Datum eines Kettenglieds wie die übrigen Angaben („10.11.2026, 11:00“); nicht lesbar: wie in der Mail */
const gliedDatum = (g: Glied) => (g.datum ? tag(g.datum) : (g.datumText ?? ''));

/** ursprünglicher Absender und Weiterleitung in der Vorschau „Mail ansehen“ */
function UrsprungAngaben({ u }: { u?: Ursprung }) {
  if (!mitAuswahl(u)) return null;
  const w = u.weiterleiter;
  return (
    <>
      <dt>Ursprünglich</dt>
      <dd>
        {u.art === 'unklar' ? <span className="po-mail-problem">unklar</span> : u.art === 'intern' || u.intern ? 'aus dem Büro' : personText(u.quelle)}
        {u.hinweis && <span className="muted"> · {u.hinweis}</span>}
      </dd>
      {w && (
        <>
          <dt>Weitergeleitet</dt>
          <dd>
            von {personText(w)}
            {w.datum ? ` am ${tag(w.datum)}` : ''}
          </dd>
        </>
      )}
      {/* ein Glied wäre nur der ursprüngliche Absender noch einmal */}
      {u.kette.length > 1 && (
        <>
          <dt>Kette</dt>
          <dd>{u.kette.map((g) => `${personText(g)}${gliedDatum(g) ? ` (${gliedDatum(g)})` : ''}${g.quelle === 'anhang' ? ' – angehängte Mail' : ''}`).join(' ← ')}</dd>
        </>
      )}
    </>
  );
}

/** Herkunftszeile: steht die Auswahl darunter, nur die Weiterleitung – der ursprüngliche Absender steht in der Auswahl */
const herkunftText = (v: MailVorschlag) => (mitAuswahl(v.ursprung) ? weiterleitungText(v.ursprung) : v.herkunft);

/**
 * Mails im Projektordner prüfen und benennen: sucht alle Outlook-Nachrichten (.msg) im Projektordner (mit
 * Unterordnern), zeigt die, die nicht nach dem Schema `<Projektcode> von|an <Name> <JJMMTT> <Thema>.msg` heißen, und
 * schlägt aus der Nachricht selbst den richtigen Namen vor – Datum aus Empfang bzw. Versand, Name des Gegenübers (auch
 * aus einer Weiterleitung), Thema aus dem Betreff. Der Vorschlag lässt sich ändern; umbenannt wird nur auf Klick, im
 * selben Ordner, nie überschreibend. Die Mails stehen nach Ordnern gruppiert – so ist klar, was wo liegt. Es gilt das
 * aktive Projekt von ATLAS (`projekt`, schon eingelesen).
 */
export function MailView({
  fs: fsVorgabe,
  projekt: aktiv,
  sichtbar: ansichtSichtbar = true,
  onGeaendert,
  onOffen,
}: {
  fs?: Dateisystem;
  projekt: GeladenerOrdner;
  /** ausgeblendet (andere Ansicht der App): bleibt eingehängt, damit bereite Mails und Namen von Hand erhalten bleiben */
  sichtbar?: boolean;
  /** meldet, was hier noch nicht abgelegt bzw. umbenannt ist und verloren ginge (z. B. „2 Mails zum Ablegen“), sonst null */
  onOffen?: (was: string | null) => void;
  /** nach Umbenennen bzw. Ablegen: ATLAS liest das aktive Projekt neu ein (die Ansicht hier behält ihren Stand) */
  onGeaendert?: () => void;
}) {
  const desktop = hatDateisystem();
  const fs = fsVorgabe ?? (desktop ? tauriDateisystem : null);
  const struktur = useOrdner((s) => s.struktur);
  const { eigene, geladen: einstellungenGeladen, fehler: einstellungenFehler, setEigene } = useMails();
  const [projekt, setProjekt] = useState<(GeladenerOrdner & { code: string }) | null>(null);
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [nurFalsche, setNurFalsche] = useState(true);
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [neue, setNeue] = useState<NeueMail[]>([]);
  const [ziehtDrueber, setZiehtDrueber] = useState(false);
  /** Ergebnis von „Absender neu bestimmen“ */
  const [absenderMeldung, setAbsenderMeldung] = useState<string | null>(null);
  const dateiWahl = useRef<HTMLInputElement>(null);
  /** Kennung des Einlesens: nach einem Projektwechsel verwirft ein noch laufender alter Lauf seine Ergebnisse */
  const lauf = useRef(0);
  const zeilenRef = useRef<Zeile[]>([]);
  zeilenRef.current = zeilen;
  const neueRef = useRef<NeueMail[]>([]);
  neueRef.current = neue;
  /** Stand des Projektordners, der zuletzt ausgewertet wurde – ATLAS kann ihn inzwischen neu eingelesen haben */
  const ausgewertet = useRef<GeladenerOrdner | null>(null);
  /** von Hand gesetzter Projektcode – bleibt beim Neueinlesen desselben Projekts */
  const codeVonHand = useRef<string | null>(null);

  // Was ginge beim Wechsel des Projekts bzw. beim Beenden verloren? (Lesefehler nicht: solche Mails lassen sich ohnehin nur verwerfen)
  const zumAblegen = neue.filter((m) => m.teile).length;
  const vonHand = zeilen.filter((z) => z.bearbeitet).length;
  const offenText =
    [...(zumAblegen ? [`${anzahl(zumAblegen, 'Mail', 'Mails')} zum Ablegen`] : []), ...(vonHand ? [`${vonHand} von Hand ${vonHand === 1 ? 'geänderter Name' : 'geänderte Namen'}`] : [])].join(
      ' und ',
    ) || null;
  const onOffenRef = useRef(onOffen);
  onOffenRef.current = onOffen;
  useEffect(() => {
    onOffenRef.current?.(offenText);
  }, [offenText]);
  // abgebaut (anderes Projekt): nichts mehr offen
  useEffect(() => () => onOffenRef.current?.(null), []);

  useEffect(() => {
    if (!einstellungenGeladen) void useMails.getState().laden();
  }, [einstellungenGeladen]);

  // das aktive Projekt gleich prüfen – es ist schon eingelesen. Nur bei einem anderen Projekt von vorn: liest ATLAS
  // dasselbe neu ein (etwa nach dem Umbenennen hier), bleiben Zeilen, Eingaben und Rückmeldungen stehen
  useEffect(() => {
    codeVonHand.current = null;
    setNeue([]);
    einlesenAktiv(false);
  }, [aktiv.pfad, aktiv.name]); // eslint-disable-line react-hooks/exhaustive-deps
  // wieder sichtbar und ATLAS hat den Ordner inzwischen neu gelesen: mit dem neuen Stand prüfen – Bereitgestelltes und Namen
  // von Hand bleiben. Läuft hier noch etwas (Lesen, Umbenennen), nicht dazwischenfahren.
  useEffect(() => {
    if (ansichtSichtbar && !laeuft && ausgewertet.current && ausgewertet.current !== aktiv) einlesenAktiv(true);
  }, [ansichtSichtbar]); // eslint-disable-line react-hooks/exhaustive-deps
  const einlesenAktiv = (behalten: boolean) => {
    const kennung = ++lauf.current;
    setFehler(null);
    auswerten(aktiv, kennung, behalten).catch((e) => {
      if (kennung !== lauf.current) return;
      setFehler(e instanceof Error ? e.message : String(e));
      setLaeuft(null);
    });
  };

  /* ---------- Einlesen ---------- */

  /** Kontakte zum Abgleich von Namen ohne Adresse: Absender und Empfänger der gelesenen Mails, dazu das Adressbuch */
  const kontakteJetzt = (): Person[] => {
    const out: Person[] = [...useMails.getState().adressbuch];
    const dazu = (k: MsgKopf, tiefe = 0) => {
      out.push({ name: k.vonName, mail: k.vonMail }, ...k.empfaenger);
      if (tiefe < 3) for (const a of k.angehaengt ?? []) dazu(a, tiefe + 1);
    };
    for (const z of zeilenRef.current) if (z.kopf) dazu(z.kopf);
    for (const m of neueRef.current) if (m.kopf) dazu(m.kopf);
    return out.filter((p) => p.name && p.mail);
  };
  /** was zum Bestimmen des Absenders gilt – aus dem Speicher, nicht aus dem Stand beim Rendern */
  const optionen = (vorgabe?: string[]) => ({ eigene: vorgabe ?? useMails.getState().eigene, kontakte: kontakteJetzt(), korrekturen: useMails.getState().korrekturen });

  /**
   * eine Nachricht lesen und daraus den Vorschlag bilden – mit den eigenen Domains, die beim Lesen gelten (aus dem
   * Speicher, nicht aus dem Stand beim Rendern: ein laufendes Einlesen sieht so auch inzwischen gespeicherte Domains)
   */
  const lesen = async (o: GeladenerOrdner & { code: string }, z: Zeile, vorgabe?: string[]): Promise<Zeile> => {
    try {
      const kopf = z.kopf ?? msgKopf(await o.lies(z.pfad), { mitText: true });
      // erst nach dem Lesen nachsehen – das Lesen kann dauern
      const opt = optionen(vorgabe);
      const vorschlag = mailVorschlag(kopf, { ...opt, code: o.code, bisher: z.befund.teile });
      const bisher = z.befund.ok ? z.befund.teile : null;
      const inhalt = inhaltPruefen(bisher, vorschlag, opt.eigene.length > 0);
      // korrekt benannt: das Thema von Hand bleibt; nur Datum bzw. Richtung und Name kommen aus der Nachricht
      const teile = bisher
        ? {
            ...bisher,
            datum: vorschlag.teile.datum || bisher.datum,
            ...(inhalt.some((x) => x.art === 'richtung' || x.art === 'absender') ? { richtung: vorschlag.teile.richtung, name: vorschlag.teile.name } : {}),
          }
        : vorschlag.teile;
      return { ...z, kopf, vorschlag, inhalt, vorgabe: teile, teile: z.bearbeitet && z.teile ? z.teile : teile, gewaehlt: z.gewaehlt || !z.befund.ok || inhalt.length > 0 };
    } catch (e) {
      return { ...z, lesefehler: e instanceof Error ? e.message : String(e), gewaehlt: false };
    }
  };

  /** Nachrichten nacheinander lesen (die falsch benannten zuerst); `kennung` = Lauf, zu dem das Einlesen gehört */
  const allesLesen = async (o: GeladenerOrdner & { code: string }, liste: Zeile[], auchRichtige: boolean, kennung = lauf.current) => {
    // noch nicht bewertet (ein nur zum Raten bzw. Abgleich gelesener Kopf zählt nicht)
    const offen = liste.filter((z) => !z.vorschlag && !z.lesefehler && (auchRichtige || !z.befund.ok));
    let i = 0;
    for (const z of offen) {
      if (kennung !== lauf.current) return;
      setLaeuft(`Mails werden gelesen … ${++i} / ${offen.length}`);
      const neu = await lesen(o, z);
      if (kennung !== lauf.current) return;
      setZeilen((alt) => alt.map((x) => (x.pfad === z.pfad ? mitHandarbeit(x, neu) : x)));
    }
    setLaeuft(null);
  };

  /** Projektordner auswerten; `behalten` (dasselbe Projekt neu eingelesen): Namen und Projektcode von Hand bleiben */
  const auswerten = async (o: GeladenerOrdner, kennung: number, behalten: boolean) => {
    ausgewertet.current = o;
    const g = await projektEinlesen(o);
    if (kennung !== lauf.current) return;
    const code = (behalten && codeVonHand.current) || g.angaben?.nummer || ausOrdnername(struktur.ordnername, o.name).nummer || o.name.split(' ')[0];
    const p = { ...o, code };
    const liste: Zeile[] = o.eintraege
      .filter((e) => !e.ordner && /\.msg$/i.test(e.pfad) && !/^~\$/.test(name(e.pfad)))
      .map((e) => {
        const befund = mailNamePruefen(name(e.pfad), code);
        const alt = behalten ? zeilenRef.current.find((z) => z.pfad === e.pfad && z.bearbeitet && z.teile) : undefined;
        return {
          pfad: e.pfad,
          ordner: ordnerVon(e.pfad),
          datei: name(e.pfad),
          befund,
          inhalt: [],
          ...(alt ? { teile: alt.teile, bearbeitet: true, gewaehlt: alt.gewaehlt } : { bearbeitet: false, gewaehlt: !befund.ok }),
          offen: false,
        };
      });
    log.info(`Mails eingelesen: ${o.name}`, { mails: liste.length, falsch: liste.filter((z) => !z.befund.ok).length });
    setProjekt(p);
    setZeilen(liste);
    setAbsenderMeldung(null);
    await allesLesen(p, liste, false, kennung);
    // ohne eigene Domain: ein paar korrekt benannte Mails lesen, um sie zu erraten (nur den Kopf, ohne sie zu bewerten)
    if (!useMails.getState().eigene.length) {
      for (const z of liste.filter((x) => x.befund.ok).slice(0, 6)) {
        try {
          const kopf = msgKopf(await p.lies(z.pfad), { mitText: true });
          if (kennung !== lauf.current) return;
          setZeilen((alt) => alt.map((x) => (x.pfad === z.pfad ? { ...x, kopf } : x)));
        } catch {
          // nicht lesbar: zählt beim Raten nicht
        }
      }
    }
  };

  const ladenPfad = async (pfad: string) => {
    if (!fs) return;
    const kennung = ++lauf.current;
    setFehler(null);
    setLaeuft('Projektordner wird gelesen …');
    try {
      const o = await ladeProjektordner(pfad, fs);
      if (kennung === lauf.current) await auswerten(o, kennung, true);
    } catch (e) {
      if (kennung !== lauf.current) return;
      setFehler(e instanceof Error ? e.message : String(e));
      setLaeuft(null);
    }
  };

  /* ---------- Bearbeiten und Umbenennen ---------- */

  const aendern = (pfad: string, patch: Partial<MailTeile>) =>
    setZeilen((alt) =>
      alt.map((z) => {
        if (z.pfad !== pfad || !z.teile) return z;
        const teile = { ...z.teile, ...patch };
        return { ...z, teile, bearbeitet: vonHandAnders(teile, z.vorgabe), status: undefined };
      }),
    );
  const umschalten = (pfad: string, patch: Partial<Zeile>) => setZeilen((alt) => alt.map((z) => (z.pfad === pfad ? { ...z, ...patch } : z)));

  /** neuer Name einer Zeile und ob er taugt */
  const ziel = (z: Zeile, liste = zeilen): { name: string; pfad: string; problem: string | null } | null => {
    if (!z.teile) return null;
    const n = mailName({ ...z.teile, code: projekt?.code ?? z.teile.code });
    const pfad = z.ordner ? `${z.ordner}/${n}` : n;
    const b = mailNamePruefen(n, projekt?.code ?? '');
    let problem: string | null = null;
    if (!z.teile.name.trim()) problem = 'Name fehlt';
    else if (!datumGueltig(z.teile.datum)) problem = 'Datum als JJMMTT';
    else if (!z.teile.thema.trim()) problem = 'Thema fehlt';
    else if (!b.ok) problem = b.gruende[0];
    else if (n === z.datei) problem = 'unverändert';
    else if (liste.some((x) => x !== z && x.pfad.toLowerCase() === pfad.toLowerCase()) || projekt?.eintraege.some((e) => e.pfad.toLowerCase() === pfad.toLowerCase() && e.pfad !== z.pfad))
      problem = 'diesen Namen gibt es in dem Ordner schon';
    else problem = zuLangText(fs, projekt?.pfad ?? '', pfad);
    return { name: n, pfad, problem };
  };

  const umbenennen = async (liste: Zeile[]) => {
    if (!projekt || !fs?.umbenennen) return;
    const kennung = lauf.current;
    // mehrere auf einmal: vorher fragen – mit Anzahl und den ersten Namen (ein Rückgängig gibt es nicht)
    const bereit = liste.flatMap((z) => {
      const t = ziel(z);
      return t && !t.problem ? [{ alt: z.datei, neu: t.name }] : [];
    });
    // mehrere – oder eine schon abgelegte, deren Absender neu bestimmt wurde: vorher fragen
    if (bereit.length > 1 || (bereit.length === 1 && liste.some(absenderFalsch))) {
      const vorschau = bereit.slice(0, VORSCHAU).map((b) => `${b.alt}\n   → ${b.neu}`);
      const rest = bereit.length - vorschau.length;
      const ausgelassen = liste.length - bereit.length;
      const text = [
        ...vorschau,
        ...(rest > 0 ? [`… und ${rest} weitere`] : []),
        '',
        `Umbenannt wird im selben Ordner, nie überschreibend – rückgängig machen lässt es sich nicht.${ausgelassen ? ` ${ausgelassen} gewählte ${ausgelassen === 1 ? 'Mail bleibt' : 'Mails bleiben'} unverändert – der Grund steht in der Zeile.` : ''}`,
      ].join('\n');
      if (!(await bestaetigen(bereit.length === 1 ? 'Mail umbenennen?' : `${bereit.length} Mails umbenennen?`, text, 'Umbenennen'))) return;
      // während der Rückfrage ein anderes Projekt gewählt: nichts tun
      if (kennung !== lauf.current) return;
    }
    setFehler(null);
    let i = 0;
    let erfolgreich = 0;
    for (const z of liste) {
      const t = ziel(z);
      if (!t || t.problem) continue;
      if (kennung !== lauf.current) return;
      setLaeuft(`Mails werden umbenannt … ${++i} / ${liste.length}`);
      try {
        const ok = await fs.umbenennen(projekt.pfad, z.pfad, t.pfad);
        // inzwischen ein anderes Projekt gewählt: dessen Zeilen nicht anfassen (umbenannt ist trotzdem)
        if (kennung !== lauf.current) return log.info(`Mail umbenannt: ${z.pfad} → ${t.pfad}`);
        if (!ok) {
          umschalten(z.pfad, { status: { art: 'fehler', text: 'Den Namen gibt es schon – nichts geändert.' } });
          continue;
        }
        erfolgreich++;
        log.info(`Mail umbenannt: ${z.pfad} → ${t.pfad}`);
        const befund = mailNamePruefen(t.name, projekt.code);
        setZeilen((alt) =>
          alt.map((x) =>
            x.pfad === z.pfad
              ? { ...x, pfad: t.pfad, datei: t.name, befund, inhalt: [], gewaehlt: false, vorgabe: x.teile, bearbeitet: false, status: { art: 'ok', text: `umbenannt (vorher: ${z.datei})` } }
              : x,
          ),
        );
        setProjekt((p) => (p ? { ...p, eintraege: p.eintraege.map((e) => (e.pfad === z.pfad ? { ...e, pfad: t.pfad } : e)) } : p));
      } catch (e) {
        umschalten(z.pfad, { status: { art: 'fehler', text: e instanceof Error ? e.message : String(e) } });
      }
    }
    setLaeuft(null);
    if (erfolgreich) {
      log.info(`${erfolgreich} Mails umbenannt in ${projekt.name}`);
      onGeaendert?.();
    }
  };

  /** Projektcode geändert: Namen neu prüfen, Vorschläge nachführen */
  const codeSetzen = (code: string) => {
    if (!projekt) return;
    const c = code.trim();
    codeVonHand.current = c;
    setProjekt({ ...projekt, code: c });
    setZeilen((alt) =>
      alt.map((z) => {
        const befund = mailNamePruefen(z.datei, c);
        return { ...z, befund, teile: z.teile ? { ...z.teile, code: c } : z.teile, gewaehlt: z.gewaehlt || !befund.ok };
      }),
    );
  };

  /**
   * eigene Domains geändert (hier oder in den Einstellungen): Vorschläge der gelesenen Zeilen neu bilden. Funktional nachgeführt – was ein noch
   * laufendes Einlesen oder eine Eingabe inzwischen geändert hat, bleibt erhalten; nach einem Projektwechsel nichts.
   */
  const eigeneSetzen = (liste: string[]) => setEigene(liste);
  // geändert hier (Vorschlag) oder in den Einstellungen (Seite ATLAS): die Vorschläge folgen
  const eigeneSchluessel = eigene.join(',');
  const eigeneVorher = useRef(eigeneSchluessel);
  useEffect(() => {
    if (eigeneVorher.current === eigeneSchluessel) return;
    eigeneVorher.current = eigeneSchluessel;
    void vorschlaegeNeu();
  }, [eigeneSchluessel]); // eslint-disable-line react-hooks/exhaustive-deps
  const vorschlaegeNeu = async () => {
    const kennung = lauf.current;
    if (!projekt) return;
    const neu = useMails.getState().eigene;
    const ergebnis = await Promise.all(zeilenRef.current.filter((z) => z.kopf).map((z) => lesen(projekt, { ...z, inhalt: [] }, neu)));
    if (kennung !== lauf.current) return;
    const nachPfad = new Map(ergebnis.map((z) => [z.pfad, z]));
    setZeilen((alt) =>
      alt.map((x) => {
        const n = nachPfad.get(x.pfad);
        if (!n) return x;
        return { ...mitHandarbeit(x, n), status: x.status, gewaehlt: x.gewaehlt || n.gewaehlt };
      }),
    );
  };

  /**
   * ursprünglichen Absender von Hand festlegen bzw. die Korrektur zurücknehmen (`null`): speichern und die Vorschläge
   * aller Mails mit diesem Schlüssel neu bilden – Richtung und Name kommen aus der Korrektur, andere Änderungen bleiben
   */
  const korrekturSetzen = async (schluessel: string, k: Korrektur | null) => {
    const kennung = lauf.current;
    await useMails.getState().setKorrektur(schluessel, k);
    if (!projekt || kennung !== lauf.current) return;
    const betroffen = zeilenRef.current.filter((z) => z.kopf && z.vorschlag?.ursprung.schluessel === schluessel);
    const ergebnis = await Promise.all(betroffen.map((z) => lesen(projekt, { ...z, inhalt: [], bearbeitet: false })));
    if (kennung !== lauf.current) return;
    const nachPfad = new Map(ergebnis.map((z) => [z.pfad, z]));
    setZeilen((alt) =>
      alt.map((x) => {
        const n = nachPfad.get(x.pfad);
        if (!n?.teile) return x;
        const vonHand = x.teile && { ...x, teile: { ...x.teile, richtung: n.teile.richtung, name: n.teile.name } };
        return { ...mitHandarbeit(vonHand ?? x, n), status: undefined, gewaehlt: x.gewaehlt || n.gewaehlt };
      }),
    );
    const opt = optionen();
    setNeue((alt) =>
      alt.map((m) => {
        if (!m.kopf || m.vorschlag?.ursprung.schluessel !== schluessel) return m;
        const vorschlag = mailVorschlag(m.kopf, { ...opt, code: projekt.code });
        return { ...m, vorschlag, teile: m.teile ? { ...m.teile, richtung: vorschlag.teile.richtung, name: vorschlag.teile.name } : vorschlag.teile, status: undefined };
      }),
    );
  };

  /**
   * „Absender neu bestimmen“: alle Mails lesen (auch die korrekt benannten) und die wählen, deren Name die interne
   * Weiterleitung statt des ursprünglichen Absenders nennt. Umbenannt wird nichts von selbst – erst „Umbenennen“, mit
   * Vorschau und Rückfrage.
   */
  const absenderNeu = async () => {
    if (!projekt) return;
    const kennung = lauf.current;
    setAbsenderMeldung(null);
    await allesLesen(projekt, zeilenRef.current, true, kennung);
    if (kennung !== lauf.current) return;
    const liste = zeilenRef.current;
    const falsch = liste.filter(absenderFalsch);
    const unklar = liste.filter((z) => z.vorschlag?.ursprung.art === 'unklar');
    // zur Auswahl hinzufügen – was vorher gewählt war, bleibt gewählt
    setZeilen((alt) => alt.map((z) => ({ ...z, gewaehlt: z.gewaehlt || (absenderFalsch(z) && !!z.teile) })));
    setNurFalsche(true);
    const teile = [
      falsch.length
        ? `${anzahl(falsch.length, 'Mail nennt', 'Mails nennen')} eine interne Weiterleitung als Absender – gewählt. Vor dem Umbenennen zeigt die App die neuen Namen und fragt nach.`
        : 'Keine Mail nennt eine interne Weiterleitung als Absender.',
      ...(unklar.length ? [`Bei ${anzahl(unklar.length, 'Mail', 'Mails')} ist der ursprüngliche Absender unklar – dort bitte wählen.`] : []),
    ];
    setAbsenderMeldung(teile.join(' '));
    log.info('Absender neu bestimmt', { projekt: projekt.name, falsch: falsch.length, unklar: unklar.length });
  };

  /* ---------- Aus Outlook ablegen ---------- */

  /** Ordner im Projekt, in die Mails abgelegt werden können; vorne der, in dem die meisten Mails liegen */
  const ordnerListe = useMemo(() => {
    if (!projekt) return [] as string[];
    const zahl = new Map<string, number>();
    for (const z of zeilen) zahl.set(z.ordner, (zahl.get(z.ordner) ?? 0) + 1);
    const alle = ['', ...projekt.eintraege.filter((e) => e.ordner).map((e) => e.pfad)];
    return alle.sort((a, b) => (zahl.get(b) ?? 0) - (zahl.get(a) ?? 0) || a.localeCompare(b, 'de', { numeric: true }));
  }, [projekt, zeilen]);
  const vorgabeOrdner = () => {
    if (!projekt) return '';
    const mitMails = zeilen.length ? ordnerListe[0] : undefined;
    return mitMails ?? ordnerListe.find((o) => /schriftverkehr|korrespondenz|mail/i.test(o)) ?? '';
  };

  /**
   * Köpfe der Mails im Projekt, die dieselbe Nachricht sein könnten: schon gelesene, dazu die noch ungelesenen, deren
   * Name nicht dem Schema folgt oder deren Datum im Namen zum Versand bzw. Empfang passt (± ein Tag). Nachgelesene Köpfe
   * kommen in die Zeilen (ohne sie zu bewerten).
   */
  const koepfeZumAbgleich = async (o: GeladenerOrdner & { code: string }, mails: MsgKopf[], kennung: number): Promise<{ pfad: string; kopf: MsgKopf }[]> => {
    const tage = new Set(mails.flatMap((k) => [...tageUm(k.gesendet), ...tageUm(k.empfangen)]));
    const out: { pfad: string; kopf: MsgKopf }[] = [];
    const gelesen = new Map<string, MsgKopf>();
    for (const z of zeilenRef.current) {
      if (z.kopf) out.push({ pfad: z.pfad, kopf: z.kopf });
      else if (!z.lesefehler && (!z.befund.teile || tage.has(z.befund.teile.datum))) {
        try {
          const kopf = msgKopf(await o.lies(z.pfad), { mitText: true });
          if (kennung !== lauf.current) return [];
          gelesen.set(z.pfad, kopf);
          out.push({ pfad: z.pfad, kopf });
        } catch {
          // nicht lesbar: taugt nicht zum Abgleich
        }
      }
    }
    if (gelesen.size) setZeilen((alt) => alt.map((x) => (gelesen.has(x.pfad) && !x.kopf ? { ...x, kopf: gelesen.get(x.pfad) } : x)));
    return out;
  };

  /** Dateien aus Outlook (Ziehen) oder dem Dateidialog: lesen und Vorschläge bilden */
  const hinzufuegen = async (dateien: File[]) => {
    if (!projekt) return;
    const kennung = lauf.current;
    const msg = dateien.filter((f) => /\.msg$/i.test(f.name));
    if (!msg.length) return setFehler(dateien.length ? 'Nur Outlook-Mails (.msg) lassen sich hier ablegen – aus dem klassischen Outlook direkt hierher ziehen.' : null);
    setFehler(null);
    const ordner = vorgabeOrdner();
    const neu: NeueMail[] = [];
    for (const f of msg) {
      const daten = new Uint8Array(await f.arrayBuffer());
      const m: NeueMail = { id: naechsteId++, herkunft: f.name, daten, ordner };
      try {
        m.kopf = msgKopf(daten, { mitText: true });
        m.vorschlag = mailVorschlag(m.kopf, { ...optionen(), code: projekt.code });
        m.teile = m.vorschlag.teile;
      } catch (e) {
        m.lesefehler = e instanceof Error ? e.message : String(e);
        log.warn(`Mail nicht lesbar: ${f.name}`, m.lesefehler);
      }
      neu.push(m);
    }
    // Doppelte: gegen alle Mails im Projekt, gegen die schon zum Ablegen bereiten und innerhalb dieses Drops
    const gelesen = neu.filter((m) => m.kopf);
    if (gelesen.length) {
      // nur eine eigene Meldung setzen bzw. wegnehmen – eine laufende (Einlesen, Umbenennen) bleibt stehen
      const meldung = 'Mails im Projekt werden abgeglichen …';
      setLaeuft((l) => l ?? meldung);
      const imProjekt = await koepfeZumAbgleich(
        projekt,
        gelesen.map((m) => m.kopf!),
        kennung,
      );
      setLaeuft((l) => (l === meldung ? null : l));
      if (kennung !== lauf.current) return;
      // schon bereite Mails aus dem aktuellen Stand (nicht aus dem beim Drop), damit ein zweiter, schneller Drop sie sieht
      const vorher: { herkunft: string; kopf: MsgKopf }[] = neueRef.current.filter((m) => m.kopf).map((m) => ({ herkunft: m.herkunft, kopf: m.kopf! }));
      for (const m of gelesen) {
        const da = imProjekt.find((z) => gleicheMail(z.kopf, m.kopf!));
        if (da) m.schonDa = da.pfad;
        const dabei = vorher.find((x) => gleicheMail(x.kopf, m.kopf!));
        if (dabei) m.doppelt = dabei.herkunft;
        vorher.push({ herkunft: m.herkunft, kopf: m.kopf! });
      }
    }
    if (kennung !== lauf.current) return;
    log.info(`Mails zum Ablegen: ${neu.length}`, { projekt: projekt.name });
    setNeue((alt) => [...alt, ...neu]);
  };

  const neuZiel = (m: NeueMail): { name: string; pfad: string; problem: string | null } | null => {
    if (!m.teile || !projekt) return null;
    const n = mailName({ ...m.teile, code: projekt.code });
    const pfad = m.ordner ? `${m.ordner}/${n}` : n;
    const b = mailNamePruefen(n, projekt.code);
    const problem = !m.teile.name.trim()
      ? 'Name fehlt'
      : !datumGueltig(m.teile.datum)
        ? 'Datum als JJMMTT'
        : !b.ok
          ? b.gruende[0]
          : projekt.eintraege.some((e) => e.pfad.toLowerCase() === pfad.toLowerCase()) || neue.some((x) => x !== m && x.status?.art !== 'ok' && neuZielName(x) === pfad.toLowerCase())
            ? 'diesen Namen gibt es in dem Ordner schon'
            : zuLangText(fs, projekt.pfad, pfad);
    return { name: n, pfad, problem };
  };
  const neuZielName = (m: NeueMail) => (m.teile && projekt ? (m.ordner ? `${m.ordner}/` : '') + mailName({ ...m.teile, code: projekt.code }) : '').toLowerCase();

  const ablegen = async (liste: NeueMail[]) => {
    if (!projekt || !fs) return;
    const kennung = lauf.current;
    let abgelegt = 0;
    for (const m of liste) {
      const t = neuZiel(m);
      if (!t || t.problem || m.status?.art === 'ok') continue;
      if (kennung !== lauf.current) return;
      try {
        const ok = await fs.dateiAnlegen(projekt.pfad, t.pfad, m.daten);
        if (kennung !== lauf.current) return log.info(`Mail abgelegt: ${t.pfad}`);
        if (!ok) {
          setNeue((alt) => alt.map((x) => (x.id === m.id ? { ...x, status: { art: 'fehler', text: 'Den Namen gibt es schon – nichts geändert.' } } : x)));
          continue;
        }
        log.info(`Mail abgelegt: ${t.pfad}`);
        const befund = mailNamePruefen(t.name, projekt.code);
        const zeile: Zeile = {
          pfad: t.pfad,
          ordner: m.ordner,
          datei: t.name,
          befund,
          inhalt: [],
          kopf: m.kopf,
          vorschlag: m.vorschlag,
          teile: m.teile,
          vorgabe: m.teile,
          bearbeitet: false,
          gewaehlt: false,
          offen: false,
          status: { art: 'ok', text: `abgelegt (aus Outlook: ${m.herkunft})` },
        };
        setZeilen((alt) => [...alt, zeile]);
        setProjekt((p) => (p ? { ...p, eintraege: [...p.eintraege, { pfad: t.pfad, ordner: false, groesse: m.daten.length, geaendert: Date.now() }] } : p));
        setNeue((alt) => alt.filter((x) => x.id !== m.id));
        abgelegt++;
      } catch (e) {
        setNeue((alt) => alt.map((x) => (x.id === m.id ? { ...x, status: { art: 'fehler', text: e instanceof Error ? e.message : String(e) } } : x)));
      }
    }
    if (abgelegt && kennung === lauf.current) onGeaendert?.();
  };
  /** alle bereiten Mails verwerfen – ab zwei mit Rückfrage (in Outlook bleiben sie, aber die Namen von Hand wären weg) */
  const alleVerwerfen = async () => {
    // nur die Mails, die beim Klick da waren – was während der Rückfrage dazukommt, bleibt
    const ids = new Set(neue.map((m) => m.id));
    if (ids.size > 1 && !(await bestaetigen(`${ids.size} Mails verwerfen?`, 'Sie werden nicht abgelegt; in Outlook bleiben sie. Von Hand geänderte Namen gehen verloren.', 'Verwerfen', true))) return;
    setNeue((alt) => alt.filter((m) => !ids.has(m.id)));
  };
  const neuAendern = (id: number, patch: Partial<MailTeile> | { ordner: string }) =>
    setNeue((alt) =>
      alt.map((m) => (m.id !== id ? m : 'ordner' in patch ? { ...m, ordner: patch.ordner, status: undefined } : m.teile ? { ...m, teile: { ...m.teile, ...patch }, status: undefined } : m)),
    );

  /* ---------- Darstellung ---------- */

  const falsch = zeilen.filter(istFalsch);
  const sichtbar = nurFalsche ? zeilen.filter((z) => istFalsch(z) || z.status) : zeilen;
  const auswahl = zeilen.filter((z) => z.gewaehlt && z.teile && !ziel(z)?.problem);
  const gelesen = zeilen.filter((z) => z.kopf);
  const vorschlagDomain = useMemo(
    () => (eigene.length ? null : eigeneDomainRaten(gelesen.map((z) => ({ domains: [z.kopf!.vonMail, ...z.kopf!.empfaenger.map((e) => e.mail)].map(domainVon) })))),
    [eigene.length, gelesen.length], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Themen, die im Projekt schon vorkommen – als Vorschläge für einheitliche Namen
  const themen = useMemo(() => [...new Set(zeilen.filter((z) => z.befund.ok && z.befund.teile).map((z) => z.befund.teile!.thema))].sort((a, b) => a.localeCompare(b, 'de')), [zeilen]);
  const ohneDomain = !eigene.length && zeilen.some((z) => z.vorschlag);
  const gruppeId = useId();
  // nach Ordnern gruppiert (so ist klar, was wo liegt) – der Projektordner selbst zuerst, dann alphabetisch
  const gruppen = useMemo(() => {
    const m = new Map<string, Zeile[]>();
    for (const z of sichtbar) m.set(z.ordner, [...(m.get(z.ordner) ?? []), z]);
    return [...m.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' })));
  }, [sichtbar]);

  return (
    <Flaeche className="po-mails-view">
      <BreitenLeiste schluessel="ordner:leiste-mails" vorgabe={340} min={260} max={520} titel="Breite der Mails" mitteMin={480}>
        <Karte als="aside" titel="Mails">
          <p className="muted small-text">
            Sucht im Projektordner (mit allen Unterordnern) nach Outlook-Mails (.msg), die nicht nach dem Schema <code>{MAIL_SCHEMA}</code> heißen, und schlägt den richtigen Namen vor – aus der Mail
            selbst: Datum aus Empfang bzw. Versand (nicht das Dateidatum), Name des Gegenübers (bei Weiterleitungen aus dem Büro der ursprüngliche Absender – aus der angehängten Mail bzw. dem Kopf der
            weitergeleiteten; ist er unklar, wird nicht geraten), Thema aus dem Betreff. Umbenannt wird erst auf Klick, im selben Ordner und nie überschreibend.
          </p>
          {!fs && <p className="muted small-text">Im Browser lassen sich die Mails nur prüfen; umbenennen kann die Desktop-App.</p>}

          <h3>Eigene Domains</h3>
          <p className="muted small-text">
            Daran erkennt die App, ob eine Mail von außen kam („von“) oder ins Büro hinaus ging („an“): {eigene.length ? <code>{eigene.join(', ')}</code> : 'noch keine eingetragen'}.
          </p>
          <PfadeVerweis seite="ordner" text="Eigene Domains …" />
          {vorschlagDomain && (
            <p className="meldung">
              Erkannt aus den Mails: <strong>{vorschlagDomain}</strong>{' '}
              <button className="small" onClick={() => void eigeneSetzen([vorschlagDomain])}>
                Übernehmen
              </button>
            </p>
          )}
          {einstellungenFehler && (
            <p className="meldung fehler" role="alert">
              {einstellungenFehler}
            </p>
          )}
        </Karte>
      </BreitenLeiste>

      <Karte
        als="main"
        titel={projekt ? projekt.name : 'Mails im Projekt'}
        className="po-mails"
        aktionen={
          projekt && (
            <label className="field po-mails-code">
              <span className="field-label">Projektcode</span>
              <input
                defaultValue={projekt.code}
                key={projekt.pfad}
                aria-label="Projektcode"
                onBlur={(e) => e.target.value.trim() !== projekt.code && codeSetzen(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </label>
          )
        }
      >
        {fehler && (
          <p className="meldung fehler" role="alert">
            {fehler}
          </p>
        )}
        {laeuft && <p className="busy">{laeuft}</p>}
        {projekt && (
          <>
            <p className="small-text">
              <strong>{zeilen.length}</strong> {zeilen.length === 1 ? 'Mail' : 'Mails'}, davon <strong>{falsch.length}</strong> nicht nach dem Schema
              {zeilen.some((z) => z.lesefehler) && <> · {zeilen.filter((z) => z.lesefehler).length} nicht lesbar</>}
            </p>
            <div className="button-row po-mails-knoepfe">
              <div className="po-mails-gruppe" role="group" aria-label="Ansicht und Einlesen">
                <label className="toggle">
                  <input type="checkbox" checked={nurFalsche} onChange={() => setNurFalsche(!nurFalsche)} />
                  nur abweichende
                </label>
                <button className="small" disabled={!!laeuft} title="Auch die korrekt benannten Mails lesen: stimmen Datum und von/an?" onClick={() => void allesLesen(projekt, zeilen, true)}>
                  Auch korrekt benannte prüfen
                </button>
                <button
                  className="small"
                  disabled={!!laeuft}
                  title="Mails finden, deren Name die interne Weiterleitung statt des ursprünglichen Absenders nennt – umbenannt wird erst nach Rückfrage"
                  onClick={() => void absenderNeu()}
                >
                  Absender neu bestimmen
                </button>
                <button className="small" disabled={!!laeuft} onClick={() => projekt.pfad && void ladenPfad(projekt.pfad)}>
                  Neu einlesen
                </button>
              </div>
              {/* Auswahl und Umbenennen nur, wenn es etwas umzubenennen gibt */}
              {falsch.length > 0 && (
                <div className="po-mails-gruppe po-mails-auswahl" role="group" aria-label="Auswahl und Umbenennen">
                  <button className="small" onClick={() => setZeilen((alt) => alt.map((z) => ({ ...z, gewaehlt: istFalsch(z) && !!z.teile })))}>
                    Alle abweichenden wählen
                  </button>
                  <button className="small" onClick={() => setZeilen((alt) => alt.map((z) => ({ ...z, gewaehlt: false })))}>
                    Keine
                  </button>
                  <button
                    className="primary small"
                    disabled={!auswahl.length || !!laeuft || !fs?.umbenennen}
                    title={!fs?.umbenennen ? 'Nur in der Desktop-App' : laeuft ? 'Vorgang läuft' : auswahl.length ? undefined : 'Erst eine Mail wählen'}
                    onClick={() => void umbenennen(auswahl)}
                  >
                    {auswahl.length ? `${anzahl(auswahl.length, 'Mail', 'Mails')} umbenennen` : 'Umbenennen'}
                  </button>
                </div>
              )}
            </div>
            {/* dauerhaft da, damit Screenreader die Meldung vorlesen, sobald sie erscheint */}
            <div role="status">{absenderMeldung && <p className="meldung">{absenderMeldung}</p>}</div>
            <div
              className={`po-ablage${ziehtDrueber ? ' drueber' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                // kopieren, nie verschieben – sonst entfernt Outlook die Mail aus dem Postfach
                e.dataTransfer.dropEffect = 'copy';
                setZiehtDrueber(true);
              }}
              onDragLeave={() => setZiehtDrueber(false)}
              onDrop={(e) => {
                e.preventDefault();
                setZiehtDrueber(false);
                void hinzufuegen([...e.dataTransfer.files]);
              }}
            >
              <strong>Mails aus Outlook hierher ziehen</strong>
              <span className="muted small-text">
                Aus dem klassischen Outlook direkt hierher – sie werden mit dem richtigen Namen im gewählten Ordner abgelegt (kopiert, in Outlook bleiben sie). Oder gespeicherte .msg-Dateien{' '}
                <button className="link" onClick={() => dateiWahl.current?.click()}>
                  wählen …
                </button>
                <input
                  ref={dateiWahl}
                  type="file"
                  accept=".msg"
                  multiple
                  hidden
                  aria-hidden="true"
                  tabIndex={-1}
                  onChange={(e) => {
                    void hinzufuegen([...(e.target.files ?? [])]);
                    e.target.value = '';
                  }}
                />
              </span>
            </div>
            {neue.length > 0 && (
              <div className="po-neue">
                <div className="po-mails-kopf">
                  <h3>{anzahl(neue.length, 'Mail', 'Mails')} zum Ablegen</h3>
                  <div className="button-row">
                    <button className="small" title={neue.length > 1 ? 'Alle nicht ablegen (mit Rückfrage)' : 'Nicht ablegen'} onClick={() => void alleVerwerfen()}>
                      Verwerfen
                    </button>
                    <button
                      className="primary small"
                      disabled={!fs || !neue.some((m) => neuZiel(m) && !neuZiel(m)!.problem)}
                      title={!fs ? 'Nur in der Desktop-App' : neue.some((m) => neuZiel(m) && !neuZiel(m)!.problem) ? undefined : 'Erst die Namen vervollständigen'}
                      onClick={() => void ablegen(neue)}
                    >
                      Alle ablegen
                    </button>
                  </div>
                </div>
                <ul className="po-mailliste">
                  {neue.map((m) => {
                    const t = neuZiel(m);
                    return (
                      <li key={m.id} className="po-mail neu">
                        <div className="po-mail-kopf">
                          <span className="po-mail-name">{m.herkunft}</span>
                          {/* nicht lesbar: kein Ordner zu wählen – nur verwerfen */}
                          {!m.lesefehler && (
                            <select className="po-mail-zielordner" value={m.ordner} aria-label={`Ordner für ${m.herkunft}`} onChange={(e) => neuAendern(m.id, { ordner: e.target.value })}>
                              {ordnerListe.map((o) => (
                                <option key={o} value={o}>
                                  {o || '(Stamm des Projektordners)'}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            className={`icon po-mail-verwerfen${m.lesefehler ? ' rechts' : ''}`}
                            title="Nicht ablegen"
                            aria-label={`${m.herkunft} verwerfen`}
                            onClick={() => setNeue((alt) => alt.filter((x) => x.id !== m.id))}
                          >
                            <Symbol name="schliessen" />
                          </button>
                        </div>
                        {m.lesefehler && (
                          <p className="warning small-text" title={m.lesefehler}>
                            {LESEFEHLER}
                          </p>
                        )}
                        {m.schonDa && <p className="meldung">Diese Mail liegt schon im Projekt: {m.schonDa}</p>}
                        {m.doppelt && <p className="meldung">Diese Mail ist in dieser Ablage doppelt – schon dabei als {m.doppelt}</p>}
                        {m.teile && (
                          <>
                            <div className="po-mail-teile" role="group" aria-label={`Name für ${m.herkunft}`}>
                              <code>{projekt.code}</code>
                              <select value={m.teile.richtung} aria-label="von oder an" onChange={(e) => neuAendern(m.id, { richtung: e.target.value as Richtung })}>
                                <option value="von">von</option>
                                <option value="an">an</option>
                              </select>
                              <input className="po-mail-gegenueber" value={m.teile.name} aria-label="Name" onChange={(e) => neuAendern(m.id, { name: e.target.value })} />
                              <input className="po-mail-datum" value={m.teile.datum} aria-label="Datum (JJMMTT)" maxLength={6} onChange={(e) => neuAendern(m.id, { datum: e.target.value.trim() })} />
                              {/* Thema und Knopf brechen gemeinsam um – der Knopf steht nie allein in einer Zeile */}
                              <span className="po-mail-thema-knopf">
                                <input className="po-mail-thema" value={m.teile.thema} aria-label="Thema" list="po-mail-themen" onChange={(e) => neuAendern(m.id, { thema: e.target.value })} />
                                <button className="small" disabled={!fs || !!t?.problem} title={!fs ? 'Nur in der Desktop-App' : (t?.problem ?? `→ ${t?.pfad}`)} onClick={() => void ablegen([m])}>
                                  Ablegen
                                </button>
                              </span>
                            </div>
                            <p className="small-text po-mail-neu">
                              → <strong>{t?.pfad}</strong>
                              {t?.problem && <span className="po-mail-problem"> · {t.problem}</span>}
                              {m.vorschlag && herkunftText(m.vorschlag) && <span className="muted"> · {herkunftText(m.vorschlag)}</span>}
                            </p>
                            {mitAuswahl(m.vorschlag?.ursprung) && (
                              <UrsprungAuswahl u={m.vorschlag.ursprung} mail={m.herkunft} onWahl={(k) => void korrekturSetzen(m.vorschlag!.ursprung.schluessel, k)} />
                            )}
                          </>
                        )}
                        {m.status && <p className={m.status.art === 'ok' ? 'meldung ok' : 'meldung fehler'}>{m.status.text}</p>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {ohneDomain && (
              <p className="meldung">
                Ohne eigene Domain gilt die Richtung (von/an) aus dem bisherigen Namen – unter „Eigene Domains“ eintragen (Datei › Einstellungen › ATLAS), dann erkennt die App sie selbst.
              </p>
            )}
            {!sichtbar.length && <p className="meldung ok">{zeilen.length ? 'Alle Mails sind nach dem Schema benannt.' : 'In diesem Projektordner gibt es keine Mails (.msg).'}</p>}
            {gruppen.map(([ordner, liste], gi) => (
              <section key={ordner} className="po-mail-gruppe" aria-labelledby={`${gruppeId}-${gi}`}>
                <div className="po-mail-gruppe-kopf">
                  <h3 id={`${gruppeId}-${gi}`} title={ordner ? verbinde(projekt.pfad || projekt.name, ordner) : projekt.pfad || projekt.name}>
                    <Symbol name="ordner" /> {ordner ? ordner.split('/').join(' › ') : 'Projektordner (oberste Ebene)'}
                    <span className="muted small-text"> – {anzahl(liste.length, 'Mail', 'Mails')}</span>
                  </h3>
                  {desktop && !fsVorgabe && projekt.pfad && (
                    <button
                      className="small"
                      title="Diesen Ordner im Dateimanager öffnen"
                      onClick={() =>
                        void oeffneOrdner(ordner ? verbinde(projekt.pfad, ordner) : projekt.pfad).catch(
                          (e) => void fehlerMelden('Ordner ließ sich nicht öffnen', e instanceof Error ? e.message : String(e)),
                        )
                      }
                    >
                      <Symbol name="ordnerOffen" /> Ordner öffnen
                    </button>
                  )}
                </div>
                <ul className="po-mailliste">
                  {liste.map((z) => {
                    const t = ziel(z);
                    const mail = z.kopf;
                    return (
                      <li key={z.pfad} className={`po-mail${istFalsch(z) ? ' falsch' : ''}${z.status?.art === 'ok' ? ' erledigt' : ''}`}>
                        <div className="po-mail-kopf">
                          <input type="checkbox" aria-label={`${z.datei} umbenennen`} checked={z.gewaehlt} disabled={!z.teile} onChange={() => umschalten(z.pfad, { gewaehlt: !z.gewaehlt })} />
                          <span className="po-mail-name" title={z.pfad}>
                            {z.datei}
                          </span>
                        </div>
                        {/* „Absender unklar“ steht ausführlich an der Auswahl darunter */}
                        {(z.befund.gruende.length > 0 || z.inhalt.some((g) => g.art !== 'unklar')) && (
                          <ul className="po-mail-gruende">
                            {[...z.befund.gruende, ...z.inhalt.filter((g) => g.art !== 'unklar').map((g) => g.text)].map((g) => (
                              <li key={g}>{g}</li>
                            ))}
                          </ul>
                        )}
                        {z.lesefehler && (
                          <p className="warning small-text" title={z.lesefehler}>
                            {LESEFEHLER}
                          </p>
                        )}
                        {!z.teile && !z.lesefehler && !z.befund.ok && <p className="muted small-text">wird gelesen …</p>}
                        {z.teile && (
                          <>
                            <div className="po-mail-teile" role="group" aria-label={`Neuer Name für ${z.datei}`}>
                              <code>{projekt.code}</code>
                              <select value={z.teile.richtung} aria-label="von oder an" onChange={(e) => aendern(z.pfad, { richtung: e.target.value as Richtung })}>
                                <option value="von">von</option>
                                <option value="an">an</option>
                              </select>
                              <input className="po-mail-gegenueber" value={z.teile.name} aria-label="Name" placeholder="Nachname" onChange={(e) => aendern(z.pfad, { name: e.target.value })} />
                              <input
                                className="po-mail-datum"
                                value={z.teile.datum}
                                aria-label="Datum (JJMMTT)"
                                placeholder="JJMMTT"
                                maxLength={6}
                                onChange={(e) => aendern(z.pfad, { datum: e.target.value.trim() })}
                              />
                              <span className="po-mail-thema-knopf">
                                <input
                                  className="po-mail-thema"
                                  value={z.teile.thema}
                                  aria-label="Thema"
                                  placeholder="Thema"
                                  list="po-mail-themen"
                                  onChange={(e) => aendern(z.pfad, { thema: e.target.value })}
                                />
                                <button
                                  className="small"
                                  disabled={!!t?.problem || !!laeuft || !fs?.umbenennen}
                                  title={!fs?.umbenennen ? 'Nur in der Desktop-App' : (t?.problem ?? `→ ${t?.name}`)}
                                  onClick={() => void umbenennen([z])}
                                >
                                  Umbenennen
                                </button>
                              </span>
                            </div>
                            <p className="small-text po-mail-neu">
                              → <strong>{t?.name}</strong>
                              {t?.problem && t.problem !== 'unverändert' && <span className="po-mail-problem"> · {t.problem}</span>}
                              {z.vorschlag && herkunftText(z.vorschlag) && <span className="muted"> · {herkunftText(z.vorschlag)}</span>}
                            </p>
                            {mitAuswahl(z.vorschlag?.ursprung) && <UrsprungAuswahl u={z.vorschlag.ursprung} mail={z.datei} onWahl={(k) => void korrekturSetzen(z.vorschlag!.ursprung.schluessel, k)} />}
                          </>
                        )}
                        {z.status && <p className={z.status.art === 'ok' ? 'meldung ok' : 'meldung fehler'}>{z.status.text}</p>}
                        {mail && (
                          <details className="po-mail-vorschau" open={z.offen} onToggle={(e) => umschalten(z.pfad, { offen: (e.target as HTMLDetailsElement).open })}>
                            <summary>Mail ansehen</summary>
                            <dl>
                              <dt>Betreff</dt>
                              <dd>{mail.betreff || '–'}</dd>
                              <UrsprungAngaben u={z.vorschlag?.ursprung} />
                              <dt>Von</dt>
                              <dd>{[mail.vonName, mail.vonMail && `<${mail.vonMail}>`].filter(Boolean).join(' ')}</dd>
                              <dt>An</dt>
                              <dd>
                                {mail.empfaenger
                                  .filter((e) => e.art === 'an')
                                  .map((e) => e.name || e.mail)
                                  .join('; ') ||
                                  mail.anText ||
                                  '–'}
                              </dd>
                              {mail.empfaenger.some((e) => e.art === 'cc') && (
                                <>
                                  <dt>Cc</dt>
                                  <dd>
                                    {mail.empfaenger
                                      .filter((e) => e.art === 'cc')
                                      .map((e) => e.name || e.mail)
                                      .join('; ')}
                                  </dd>
                                </>
                              )}
                              <dt>Gesendet</dt>
                              <dd>{tag(mail.gesendet)}</dd>
                              <dt>Empfangen</dt>
                              <dd>{tag(mail.empfangen)}</dd>
                              {mail.anhaenge.length > 0 && (
                                <>
                                  <dt>Anhänge</dt>
                                  <dd>{mail.anhaenge.join(', ')}</dd>
                                </>
                              )}
                            </dl>
                            {mail.text && <pre className="po-mail-text">{mail.text.trim().slice(0, 3000)}</pre>}
                            {desktop && !fsVorgabe && projekt.pfad && (
                              <button
                                className="small"
                                title="Die Mail mit dem Standardprogramm öffnen"
                                onClick={() => void dateiOeffnen(projekt.pfad, z.pfad).catch((e) => setFehler(e instanceof Error ? e.message : String(e)))}
                              >
                                <Symbol name="extern" /> Mail öffnen
                              </button>
                            )}
                          </details>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            <datalist id="po-mail-themen">
              {themen.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </>
        )}
      </Karte>
    </Flaeche>
  );
}
