import { eingabeAbschliessen } from '@core/platform/eingabe';
import { gleicheDatei } from '@core/platform/konfig';
import { logger } from '@core/platform/log';
import { zwischenstandErsetzt } from '@core/platform/startschutz';
import { verzoegertesSchreiben, zwischenspeicherVorhanden, zwischenstandAbwarten, zwischenstandLaden } from '@core/platform/zwischenstand';
import { dateiname, ordnerVon } from '@core/platform/pfade';
import { DateiVonAussenGeaendert, isTauri, istPfad, openFileWithPath, pickFile, saveMergedFile } from '@core/platform/files';
import type { ProjektordnerZugriff } from '@core/platform/projektordner';
import { vorDemSchliessen } from '@core/platform/rahmen';
import { ordnerZeigen, verbinde } from '@core/platform/projektordner';
import { fotoEinlesen } from './bilder';
import { ENDUNG, entpacken, packen } from './datei';
import { neueId, neuesFoto } from './model';
import type { Dokument } from './model';
import { fotoSchreiben, schreibenAbgeschlossen, schreibenGescheitert, standLesen, standSchreiben } from './speicher';
import type { Stand } from './speicher';
import { useEntz } from './store';
import { gespeichertMelden } from '@core/ui/gespeichertMelden';
import { zwischenstandAnbieten } from '@core/ui/zwischenstandAnbieten';
import { aenderungenSpeichern, fragen, meldung, oeffnenFehlgeschlagen } from '@core/ui/Rueckfrage';
import { dateiStandLesen } from './dateistand';

/** Projekt neu, öffnen, speichern, Fotos hinzufügen und automatisch zwischenspeichern */

const log = logger('projekt');

/** vor Neu/Öffnen: ungespeicherte Änderungen speichern, verwerfen oder abbrechen; true = weiter */
export async function verwerfenOk(): Promise<boolean> {
  // erst wenn der Zwischenstand der letzten Sitzung gelesen ist, stimmt „ungespeichert“
  await zwischenstandAbwarten();
  for (;;) {
    // ein gerade bearbeitetes Feld zuerst übernehmen – sonst ginge die Eingabe ohne Rückfrage verloren
    eingabeAbschliessen();
    const s = useEntz.getState();
    if (!s.dirty) return true;
    let gespeichert = false;
    const weiter = await aenderungenSpeichern(s.dateiname ? dateiname(s.dateiname) : (s.doc.fotos[0]?.name ?? 'Entzerrung'), async () => (gespeichert = await speichern()));
    // „Nicht speichern“ bzw. Abbrechen; nach „Speichern“ erneut prüfen: während des Schreibens kann etwas dazugekommen sein
    if (!weiter || !gespeichert) return weiter;
  }
}

/**
 * Während die neue Datei gewählt und gelesen wurde, kam eine Änderung dazu (weitergearbeitet, Zwischenstand geladen):
 * erneut fragen, sonst ginge sie verloren. `beiFrage` = Dokument, als die Rückfrage beantwortet war.
 */
async function weiterhinOk(beiFrage: Dokument): Promise<boolean> {
  return useEntz.getState().doc === beiFrage || verwerfenOk();
}

type GespeicherterStand = Pick<ReturnType<typeof useEntz.getState>, 'basis' | 'dateiStand'> & { nr: number };

/** vor dem Lesen einer Datei: ein laufendes Speichern abwarten (es kann dieselbe Datei schreiben) und den Dateistand merken */
async function gespeicherterStand(): Promise<GespeicherterStand> {
  while (speichertGerade) await speichertGerade;
  const { basis, dateiStand } = useEntz.getState();
  return { basis, dateiStand, nr: dokumentNr };
}

/**
 * Wurde das offene Dokument seit `vorher` in dieselbe Datei gespeichert, ist das Gelesene der ältere Stand: Das offene
 * bleibt (true), was danach noch geändert und mit „Nicht speichern“ beantwortet wurde, entfällt.
 */
function inzwischenGespeichert(pfad: string, vorher: GespeicherterStand): boolean {
  const s = useEntz.getState();
  if (!gleicheDatei(s.dateiname, pfad) || dokumentNr !== vorher.nr || (s.basis === vorher.basis && s.dateiStand === vorher.dateiStand)) return false;
  if (s.dirty) zumDateistand();
  return true;
}

export async function neu() {
  if (!(await verwerfenOk())) return;
  dokumentLaden({ fotos: [] }, {}, null);
  log.info('Neues Projekt');
}

/** Projektdatei öffnen: aus dem Dateidialog (auf dem Desktop mit Pfad, damit „Speichern“ in dieselbe Datei schreibt) oder abgelegt */
export async function oeffnen(datei?: File) {
  if (!(await verwerfenOk())) return;
  const beiFrage = useEntz.getState().doc;
  const vorher = await gespeicherterStand();
  let name = datei?.name ?? '';
  try {
    let gewaehlt: { name: string; pfad: string | null; bytes: Uint8Array } | null;
    if (datei) {
      // abgelegte Datei: auf dem Desktop trägt sie ihren Pfad mit (Tauri/Electron), im Browser nicht
      const pfad = (datei as File & { path?: string }).path;
      gewaehlt = { name: datei.name, pfad: pfad && istPfad(pfad) ? pfad : null, bytes: new Uint8Array(await datei.arrayBuffer()) };
    } else gewaehlt = await openFileWithPath({ filterName: 'Entzerrung', extensions: [ENDUNG] });
    if (!gewaehlt) return;
    name = gewaehlt.name;
    const { doc, fotos } = entpacken(gewaehlt.bytes);
    // Stand merken: „Speichern“ schreibt später ohne Dialog hierher und darf eine inzwischen außen geänderte Datei nicht
    // überschreiben. Der Stand wird nach dem Lesen geholt; der Dateidialog liest selbst, ein Stand davor ist nicht zu bekommen.
    const stand = gewaehlt.pfad ? await dateiStandLesen(gewaehlt.pfad) : undefined;
    if (gewaehlt.pfad && stand === undefined) log.warn('Stand der Datei unbekannt – beim Speichern keine Prüfung auf Änderungen von außen', gewaehlt.pfad);
    if (!(await weiterhinOk(beiFrage))) return;
    if (gewaehlt.pfad && inzwischenGespeichert(gewaehlt.pfad, vorher)) return;
    dokumentLaden(doc, fotos, gewaehlt.pfad ?? gewaehlt.name, false, stand);
    for (const [id, d] of Object.entries(fotos)) await fotoSchreiben(id, d);
    log.info(`Geöffnet: ${gewaehlt.pfad ?? gewaehlt.name}`, { fotos: doc.fotos.length });
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    log.error(`Öffnen fehlgeschlagen: ${name}`, text);
    await oeffnenFehlgeschlagen(e, name || 'Projektdatei', 'Die geöffnete Entzerrung bleibt unverändert.');
  }
}

let speichertGerade: Promise<boolean> | null = null;
/** das letzte Speichern der .entz ist an einem Fehler gescheitert (nicht abgebrochen) */
let speichernGescheitert = false;

/** zählt die Dokumentwechsel: ein Speichern, das erst nach einem Wechsel fertig wird, betrifft das neue Dokument nicht */
let dokumentNr = 0;

/** anderes Dokument (neu, geöffnet, Foto aus dem Projekt): ein gescheitertes Speichern des vorigen zählt nicht mehr */
function dokumentLaden(...args: Parameters<ReturnType<typeof useEntz.getState>['laden']>) {
  dokumentNr++;
  speichernGescheitert = false;
  useEntz.getState().laden(...args);
}

/**
 * true, wenn gespeichert wurde. Ändert sich das Projekt während des Schreibens, bleibt es als ungespeichert markiert. Ein
 * zweiter Aufruf während des Speicherns wartet auf das erste und speichert dann den aktuellen Stand, sofern noch dasselbe
 * Dokument offen und etwas ungespeichert ist. `unterNeuemNamen`: immer mit Dateidialog, auch ohne Änderungen.
 */
export function speichern(unterNeuemNamen = false): Promise<boolean> {
  // ein gerade bearbeitetes Feld zuerst übernehmen (Strg+S ohne Verlassen des Felds)
  eingabeAbschliessen();
  return speichernNacheinander(unterNeuemNamen);
}

/** „Speichern“ bzw. „Speichern unter …“ auf ausdrücklichen Befehl: mit Rückmeldung */
export async function speichernBefehl(unterNeuemNamen = false): Promise<void> {
  if (await speichern(unterNeuemNamen)) gespeichertMelden();
}

function speichernNacheinander(unterNeuemNamen: boolean): Promise<boolean> {
  if (speichertGerade) {
    const nr = dokumentNr;
    return speichertGerade.then((ok) => {
      if (nr !== dokumentNr) return ok && !unterNeuemNamen;
      return unterNeuemNamen || useEntz.getState().dirty ? speichernNacheinander(unterNeuemNamen) : ok;
    });
  }
  speichernGescheitert = false;
  speichertGerade = speichernJetzt(unterNeuemNamen).finally(() => (speichertGerade = null));
  return speichertGerade;
}

async function speichernJetzt(unterNeuemNamen: boolean): Promise<boolean> {
  const s = useEntz.getState();
  const nr = dokumentNr;
  // inzwischen ein anderes Dokument (z. B. „Neu“ mit „Nicht speichern“ während des Schreibens): Dateiname, Stand und
  // Fehler des alten nicht auf das neue übertragen – sonst schriebe „Speichern“ das neue ohne Dialog in die alte Datei
  const gewechselt = () => nr !== dokumentNr;
  if (!s.doc.fotos.length) return false;
  // ohne Dialog direkt in die geöffnete Datei (z. B. neben dem Foto im Projekt) – nur, wenn sie noch den gemerkten Stand hat
  const direkt = !unterNeuemNamen && !!s.dateiname && istPfad(s.dateiname);
  const vorschlag = s.dateiname ? dateiname(s.dateiname) : `${s.doc.fotos[0].name}.${ENDUNG}`;
  try {
    const name = await saveMergedFile({
      pfad: direkt ? s.dateiname : null,
      defaultName: unterNeuemNamen ? vorschlag.replace(new RegExp(`\\.${ENDUNG}$`, 'i'), ` (Kopie).${ENDUNG}`) : vorschlag,
      defaultDir: ordnerVon(s.dateiname),
      filterName: 'Entzerrung',
      extension: ENDUNG,
      mime: 'application/zip',
      // die bisherige Datei wird nicht gebraucht (die Fotos stecken im Projekt) – bei großen .entz spart das Zeit
      vorhandenLesen: false,
      // im Dialog gewählte Dateien hat man selbst bestätigt; geprüft wird nur das Schreiben ohne Dialog
      ...(direkt && s.dateiStand !== undefined ? { stand: s.dateiStand } : {}),
      build: () => packen(s.doc, s.bilder),
    });
    if (name && gewechselt()) {
      log.info(`Gespeichert: ${name} (inzwischen ein anderes Dokument geöffnet)`);
      return true;
    }
    if (name) {
      const stand = istPfad(name) ? await dateiStandLesen(name) : undefined;
      if (istPfad(name) && stand === undefined) log.warn('Stand nach dem Speichern unbekannt – beim nächsten Speichern keine Prüfung', name);
      if (gewechselt()) {
        log.info(`Gespeichert: ${name} (inzwischen ein anderes Dokument geöffnet)`);
        return true;
      }
      useEntz.getState().gespeichert(name, s.doc, stand);
      log.info(`Gespeichert: ${name}`);
    }
    return !!name;
  } catch (e) {
    if (gewechselt()) {
      log.warn('Speichern des vorigen Dokuments fehlgeschlagen', e instanceof Error ? e.message : String(e));
      return false;
    }
    if (e instanceof DateiVonAussenGeaendert) {
      log.warn('Speichern abgelehnt: Datei von außen geändert', s.dateiname);
      // „Ordner öffnen“ zeigt den Ordner der Datei (Desktop), danach kommt die Rückfrage wieder – entschieden wird erst dann
      const ordner = ordnerVon(s.dateiname);
      for (;;) {
        const wahl = await fragen({
          titel: 'Datei wurde inzwischen geändert',
          text: `${
            s.dateiStand === null
              ? `„${dateiname(s.dateiname ?? '')}“ wurde inzwischen außerhalb von RECTIO angelegt, z. B. auf einem anderen Rechner im Büro.`
              : `„${dateiname(s.dateiname ?? '')}“ wurde nach dem Öffnen außerhalb von RECTIO geändert, z. B. auf einem anderen Rechner im Büro.`
          } Sie wurde deshalb nicht überschrieben; Ihre Änderungen sind noch in RECTIO. Unter neuem Namen speichern und danach beide Fassungen vergleichen.`,
          knoepfe: [
            { id: 'abbrechen', label: 'Abbrechen' },
            ...(ordner && isTauri() ? [{ id: 'ordner' as const, label: 'Ordner öffnen' }] : []),
            { id: 'neu', label: 'Unter neuem Namen speichern …', art: 'primary' as const },
          ],
        });
        if (wahl !== 'ordner' || !ordner) return wahl === 'neu' ? speichernJetzt(true) : false;
        try {
          await ordnerZeigen(ordner);
        } catch (err) {
          log.warn('Ordner ließ sich nicht öffnen', { ordner, fehler: String(err) });
          await meldung('Ordner ließ sich nicht öffnen', ordner, err);
        }
      }
    }
    const text = e instanceof Error ? e.message : String(e);
    log.error('Speichern fehlgeschlagen', text);
    speichernGescheitert = true;
    await meldung('Speichern fehlgeschlagen', 'Die Entzerrung ließ sich nicht speichern. Die Änderungen bleiben in der App erhalten.', e);
    return false;
  }
}

/**
 * Fotos ins offene Dokument aufnehmen. Wird währenddessen ein anderes geöffnet oder begonnen, landen die übrigen nicht
 * dort, sondern werden gemeldet.
 */
export async function fotosHinzufuegen(dateien?: File[]) {
  let liste = dateien;
  if (!liste) {
    liste = await pickFile('image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp', { mehrere: true });
  }
  if (!liste.length) return;
  // der Zwischenstand der letzten Sitzung gehört vor die neuen Fotos
  await zwischenstandAbwarten();
  const nr = dokumentNr;
  let erstes: string | null = null;
  let gelesen = 0;
  const fehler: string[] = [];
  for (const d of liste) {
    try {
      const b = await fotoEinlesen(d);
      if (nr !== dokumentNr) break;
      const id = neueId();
      // erst ins Dokument, dann in den Zwischenspeicher (so räumt ein laufendes Zwischenspeichern es nicht weg)
      useEntz.getState().fotoHinzufuegen(id, b.name, b.mime, b.breite, b.hoehe, b.daten);
      erstes ??= id;
      await fotoSchreiben(id, b.daten);
      log.info(`Foto hinzugefügt: ${d.name}`, { breite: b.breite, hoehe: b.hoehe });
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      log.error('Foto konnte nicht hinzugefügt werden', text);
      fehler.push(text.startsWith(d.name) ? text : `${d.name}: ${text}`);
    }
    gelesen++;
    if (nr !== dokumentNr) break;
  }
  if (nr !== dokumentNr) {
    const uebrig = liste.length - gelesen;
    log.info('Fotos nicht hinzugefügt – inzwischen ein anderes Dokument geöffnet', { uebrig });
    if (uebrig || fehler.length) {
      const zahl = uebrig + fehler.length;
      const text = uebrig ? [`Inzwischen ist eine andere Entzerrung offen. ${uebrig === 1 ? 'Das Foto' : 'Die Fotos'} bei Bedarf dort erneut hinzufügen.`, ...fehler] : fehler;
      await meldung(zahl === 1 ? 'Foto nicht hinzugefügt' : `${zahl} Fotos nicht hinzugefügt`, text.join('\n'));
    }
    return;
  }
  // bei mehreren: das erste der Auswahl zeigen, nicht das zuletzt gelesene
  if (erstes) useEntz.getState().waehleFoto(erstes);
  // eine Meldung für alle Fehler statt einer je Datei
  if (fehler.length) {
    const titel = liste.length === 1 ? 'Foto ließ sich nicht hinzufügen' : `${fehler.length} von ${liste.length} Fotos ließen sich nicht hinzufügen`;
    await meldung(titel, fehler.join('\n'));
  }
}

/* ---------- Fotos im Projektordner ---------- */

/** Fotos, die RECTIO lesen kann */
export const FOTO_ENDUNG = /\.(jpe?g|png|webp)$/i;

/** die Entzerrungsdatei eines Fotos: daneben, gleicher Name, Endung .entz */
export const entzZuFoto = (fotoPfad: string) => `${fotoPfad.replace(/\.[^./\\]+$/, '')}.${ENDUNG}`;

/**
 * eigene Entzerrungsdatei, wenn `IMG.entz` schon zu einem anderen Foto gleichen Namens gehört (IMG.jpg und IMG.png): mit
 * der Endung des Fotos, `IMG.png.entz`
 */
export const entzMitEndung = (fotoPfad: string) => `${fotoPfad}.${ENDUNG}`;

/** Steckt dieses Foto in der Entzerrung? Die .entz enthält die unveränderten Originaldaten. */
const enthaeltFoto = (fotos: Record<string, Uint8Array>, daten: Uint8Array) => Object.values(fotos).some((f) => f.length === daten.length && f.every((v, i) => v === daten[i]));

/**
 * Foto aus dem Projekt öffnen: Gibt es daneben schon seine Entzerrung (.entz), wird sie geöffnet; sonst beginnt
 * eine neue mit diesem Foto. „Speichern“ schreibt die .entz neben das Foto – ohne Rückfrage. Enthält die gefundene .entz
 * das Foto nicht (anderes Foto gleichen Namens oder seither geändert), fragt die Anwendung, was gemeint ist.
 * `root` ist der Fotoordner, `pfad` das Foto darin, `projekt` das Projekt des Fotos (Nummer · Vorhaben) für den Plankopf –
 * es gilt nur für dieses Dokument.
 */
export async function fotoImProjektOeffnen(fs: ProjektordnerZugriff, root: string, pfad: string, projekt: string | null = null): Promise<void> {
  if (!(await verwerfenOk())) return;
  const beiFrage = useEntz.getState().doc;
  const vorher = await gespeicherterStand();
  const name = pfad.split('/').pop()!;
  try {
    // die eigene Datei mit Endung gibt es nur nach einer solchen Rückfrage; sie geht vor
    let entz = entzMitEndung(pfad);
    let vorhanden = await fs.liesMitStand(root, entz);
    let daten: Uint8Array | null = null;
    if (!vorhanden) {
      entz = entzZuFoto(pfad);
      vorhanden = await fs.liesMitStand(root, entz);
      if (vorhanden) {
        const { fotos } = entpacken(vorhanden.daten);
        daten = await fs.lies(root, pfad).catch((e) => (log.warn('Foto nicht lesbar – Zuordnung der Entzerrung ungeprüft', e), null));
        if (daten && !enthaeltFoto(fotos, daten)) {
          const wahl = await fragen({
            titel: 'Entzerrung gehört zu einem anderen Foto',
            text: `„${dateiname(entz)}“ enthält „${name}“ nicht – sie gehört zu einem anderen Foto gleichen Namens oder das Foto wurde seither geändert. Eine neue Entzerrung wird als „${dateiname(entzMitEndung(pfad))}“ neben dem Foto gespeichert.`,
            knoepfe: [
              { id: 'abbrechen', label: 'Abbrechen' },
              { id: 'oeffnen', label: 'Vorhandene öffnen' },
              { id: 'neu', label: 'Neue Entzerrung', art: 'primary' as const },
            ],
          });
          if (wahl !== 'oeffnen' && wahl !== 'neu') return;
          if (wahl === 'neu') {
            vorhanden = null;
            entz = entzMitEndung(pfad);
          }
        }
      }
    }
    const ziel = verbinde(root, entz);
    /** dieselbe .entz ist offen und inzwischen gespeichert: sie bleibt, der Plankopf nennt das gewählte Projekt */
    const bleibt = () => {
      if (!inzwischenGespeichert(ziel, vorher)) return false;
      useEntz.setState({ projekt });
      return true;
    };
    if (vorhanden) {
      const { doc, fotos } = entpacken(vorhanden.daten);
      if (!(await weiterhinOk(beiFrage)) || bleibt()) return;
      dokumentLaden(doc, fotos, ziel, false, vorhanden.stand, { projekt });
      for (const [id, d] of Object.entries(fotos)) await fotoSchreiben(id, d);
      log.info(`Geöffnet: ${ziel}`, { fotos: doc.fotos.length });
      return;
    }
    daten ??= await fs.lies(root, pfad);
    const b = await fotoEinlesen(new File([daten as BlobPart], name));
    const id = neueId();
    if (!(await weiterhinOk(beiFrage)) || bleibt()) return;
    // die .entz gibt es noch nicht (Stand null): legt sie inzwischen jemand anders an, wird sie nicht überschrieben
    dokumentLaden({ fotos: [neuesFoto(id, b.name, b.mime, b.breite, b.hoehe)] }, { [id]: b.daten }, ziel, false, null, { projekt });
    await fotoSchreiben(id, b.daten);
    log.info(`Foto geöffnet: ${verbinde(root, pfad)}`, { breite: b.breite, hoehe: b.hoehe });
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    log.error(`Öffnen fehlgeschlagen: ${pfad}`, text);
    await oeffnenFehlgeschlagen(e, pfad, 'Die geöffnete Entzerrung bleibt unverändert.');
  }
}

/** Dateien aus Ziehen & Ablegen: Projektdatei öffnen oder Fotos hinzufügen */
export async function ablegen(dateien: File[]) {
  const projekt = dateien.find((d) => d.name.toLowerCase().endsWith(`.${ENDUNG}`));
  if (projekt) {
    const uebrig = dateien.length - 1;
    await oeffnen(projekt);
    if (uebrig)
      await meldung(
        'Nur die Projektdatei geöffnet',
        `${uebrig === 1 ? 'Die übrige Datei wurde' : `Die übrigen ${uebrig} Dateien wurden`} nicht hinzugefügt – Fotos bitte nach dem Öffnen getrennt ablegen.`,
      );
    return;
  }
  return fotosHinzufuegen(dateien);
}

/** Startschutz: nach einem Absturz beim letzten Laden wird der Zwischenstand nicht erneut geladen */
const APP = 'entzerrung';

type Gelesen = { stand: Stand; bilder: Record<string, Uint8Array> };

function zwischenstandUebernehmen({ stand, bilder }: Gelesen) {
  dokumentLaden(stand.doc, bilder, stand.dateiname, stand.dirty, stand.dateiStand, stand);
  log.info('Zwischenstand geladen', { fotos: stand.doc.fotos.length });
}

/** zurück zum Stand der Datei bzw. zum leeren Projekt */
function zumDateistand() {
  const s = useEntz.getState();
  if (s.basis?.fotos.length) dokumentLaden(s.basis, s.bilder, s.dateiname, false, s.dateiStand, { projekt: s.projekt });
  else dokumentLaden({ fotos: [] }, {}, null);
}

/** wiederhergestellten Zwischenstand verwerfen; ein laufendes Speichern abwarten – ist er danach gespeichert, gibt es nichts zu verwerfen */
export async function zwischenstandVerwerfen(): Promise<void> {
  const nr = dokumentNr;
  const { wiederhergestellt } = useEntz.getState();
  while (speichertGerade) await speichertGerade;
  if (nr !== dokumentNr || useEntz.getState().wiederhergestellt !== wiederhergestellt) return;
  zumDateistand();
  log.info('Zwischenstand verworfen');
}

/**
 * Zwischenstand laden (nur in ein leeres, unverändertes Dokument) und danach jede Änderung zwischenspeichern. Wurde
 * während des Lesens schon ein Dokument begonnen, bleibt es; ungespeicherte Änderungen der letzten Sitzung gehen dabei
 * nicht still verloren, sondern werden angeboten – bis zur Antwort überschreibt sie nichts.
 */
export async function zwischenspeicherStarten(): Promise<() => void> {
  const nr = dokumentNr;
  const anfangs = useEntz.getState().doc;
  const begonnen = () => {
    const jetzt = useEntz.getState();
    return nr !== dokumentNr || jetzt.doc !== anfangs || jetzt.dirty || jetzt.doc.fotos.length > 0;
  };
  /** schon geladen (React startet die App in der Entwicklung zweimal) */
  const schonGeladen = (z: Gelesen) => {
    const alt = JSON.stringify(z.stand.doc);
    const jetzt = useEntz.getState();
    return [jetzt.doc, ...jetzt.past].some((d) => JSON.stringify(d) === alt);
  };
  /** der abgelehnte Stand wird gerade angeboten; endet mit der Antwort */
  let angebot: Promise<void> | null = null;
  const geladen = await zwischenstandLaden<Gelesen>({
    app: APP,
    lesen: standLesen,
    pruefen: (roh) => ((roh as Gelesen).stand.doc.fotos.length ? (roh as Gelesen) : null),
    darf: () => !begonnen(),
    uebernehmen: zwischenstandUebernehmen,
    abgelehnt: (z, laden) => {
      if (!z.stand.dirty || schonGeladen(z)) return;
      const name = z.stand.dateiname ? dateiname(z.stand.dateiname) : z.stand.doc.fotos[0].name;
      angebot = zwischenstandAnbieten({ name, verwerfenOk, laden }).finally(() => (angebot = null));
      return angebot;
    },
  });
  /** ein Schreiben des Stands ist angestoßen und noch nicht fertig */
  let standLaeuft = false;
  const schreiben = verzoegertesSchreiben(async () => {
    if (angebot) {
      // nach der Antwort nachholen; bis dahin gilt der Stand als nicht gesichert (das Schließen fragt nach)
      void angebot.then(() => schreiben.jetzt());
      throw new Error('Der Zwischenstand der letzten Sitzung ist noch nicht entschieden');
    }
    standLaeuft = true;
    try {
      const { doc, dateiname, dateiStand, dirty, basis, projekt, bilder } = useEntz.getState();
      const stand: Stand = { doc, dateiname, dateiStand, dirty, basis, projekt, zeit: new Date().toISOString() };
      if (!(await standSchreiben(stand, bilder, () => verwendeteFotos(useEntz.getState())))) throw new Error('Stand nicht geschrieben');
      // den Startschutz-Vermerk erst nach gelungenem Stand ersetzen – sonst lädt der nächste Start den ausgesetzten alten
      zwischenstandErsetzt(APP);
    } finally {
      standLaeuft = false;
    }
  });
  const planen = () => {
    if (zwischenspeicherVorhanden()) schreiben.planen();
  };
  // beim Verlassen der Seite den ausstehenden Stand noch anstoßen
  const sofort = () => void schreiben.jetzt();
  window.addEventListener('pagehide', sofort);
  // vor dem Schließen, Andocken, Herauslösen und Update-Neustart in Arkly: erst ein laufendes Speichern der .entz abwarten
  // (es ändert danach noch den Stand), dann den ausstehenden – oder zuletzt gescheiterten – Zwischenstand sofort schreiben
  // und alles laufende Schreiben abwarten. Ein zweiter Aufruf wartet nur, statt erneut zu schreiben; nach einem Fehler
  // („Erneut versuchen“) schreibt er den Zwischenstand noch einmal. false (der Grund steht im Protokoll), solange ein
  // Schreiben gescheitert ist – beim Zwischenstand bis zum nächsten gelungenen, bei der .entz, bis wieder gespeichert ist
  // (die .entz wird nicht von selbst erneut gespeichert, das braucht womöglich einen Dialog). Dann fragt Arkly nach.
  const vorbereiten = async (): Promise<boolean> => {
    // auch eines, das erst danach an der Reihe ist (zweites Strg+S während des ersten)
    while (speichertGerade) await Promise.allSettled([speichertGerade]);
    // auch nach einem gescheiterten Foto: der neue Stand trägt seine Bilddaten nach
    if (schreibenGescheitert() && !standLaeuft) {
      standLaeuft = true;
      schreiben.planen();
    }
    const geschrieben = await schreiben.jetzt();
    const ok = await schreibenAbgeschlossen();
    return geschrieben && ok && !(speichernGescheitert && useEntz.getState().dirty);
  };
  const abmelden = vorDemSchliessen(vorbereiten);
  const ende = useEntz.subscribe((s, vorher) => {
    if (s.doc === vorher.doc && s.dateiname === vorher.dateiname && s.dateiStand === vorher.dateiStand && s.dirty === vorher.dirty) return;
    planen();
  });
  // schon vor der Anmeldung begonnen: diesen Stand ebenfalls zwischenspeichern
  if (!geladen && begonnen()) planen();
  return () => {
    ende();
    abmelden();
    schreiben.absagen();
    window.removeEventListener('pagehide', sofort);
  };
}

/** Fotos, die das Dokument, der Stand der Datei oder der Rückgängig-Verlauf noch braucht (die übrigen darf der Zwischenspeicher löschen) */
export function verwendeteFotos(s: Pick<ReturnType<typeof useEntz.getState>, 'doc' | 'basis' | 'past' | 'future'>): Set<string> {
  return new Set([s.doc, ...(s.basis ? [s.basis] : []), ...s.past, ...s.future].flatMap((d) => d.fotos.map((f) => f.id)));
}
