// @vitest-environment happy-dom
/**
 * Projektwechsel während langsamer Zugriffe (Netzlaufwerk), gleichnamige Projekte und Dateien, Wiederaufnahme von
 * Entwürfen: Nichts aus einem Projekt landet in einem anderen, nichts Gelöschtes taucht wieder auf.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile, writeArchive } from '@core/archive';
import { createProject, leereMeta } from '@core/model';
import { DateiVonAussenGeaendert, type SaveMergedOptions } from '@core/platform/files';
import { nachKarteGespeichert, planAusfuehren, planFuer, uebernehmenOffen, unterlagenAktualisieren, useAktualisieren } from './aktualisieren';
import { useAntrag } from './antragStore';
import { duplizieren, formularLoeschen, formularUmbenennen, umbenennen } from './dateiAktionen';
import { useDateiMerkmale } from './dateiMerkmale';
import { SpeicherDateisystem } from './dateisystem';
import { cp1252Schreiben } from './forma/cp1252';
import { felderDerSeite } from './forma/felder';
import { parseFormular } from './forma/formular';
import type { Projektkarte } from './forma/projektkarte';
import { sperreSchreiben, sperrPfad } from './forma/sperre';
import { mitZuordnung, zuordnungVon } from './projekte';
import {
  PDF_ENTWURF,
  abdruckVon,
  ablageVon,
  auswahlVon,
  dateiEntwurfVerschieben,
  dateiKopieren,
  dokSchluessel,
  dokumentDateiAnlegen,
  entwurfVon,
  formularDateiAnlegen,
  formularLokalVerschieben,
  hatEntwurf,
  pdfAnbindung,
  sperrAnbindung,
  useFormulare,
  wertVon,
} from './store';

/** Rückfragen beantwortet der Test: Kennung des Knopfs bzw. null (Esc) */
const frage = vi.hoisted(() => ({ antwort: null as string | null, titel: [] as string[] }));
/** im Textdialog eingegebener Name */
const antwortName = vi.hoisted(() => ({ wert: 'Umbenannt.pdf' }));
/** im Speicherdialog gewählter Pfad (null: abgebrochen) */
const ziel = vi.hoisted(() => ({ pfad: null as string | null }));
const datei = vi.hoisted(() => ({ bytes: new Uint8Array() as Uint8Array }));
vi.mock('@core/ui/Rueckfrage', async (original) => ({
  ...(await original<typeof import('@core/ui/Rueckfrage')>()),
  fragen: async (f: { titel: string }) => {
    frage.titel.push(f.titel);
    return frage.antwort;
  },
  bestaetigen: async () => true,
  frageText: async () => antwortName.wert,
  /** „Änderungen speichern?“: antwortet wie `fragen` */
  aenderungenSpeichern: async (name: string, speichern: () => Promise<boolean | void> | boolean | void) => {
    frage.titel.push(name);
    return frage.antwort === 'speichern' ? (await speichern()) !== false : frage.antwort === 'verwerfen';
  },
}));
/** gemeinsame Einstellungen gerade nicht schreibbar (Netzlaufwerk weg) */
const einstellungen = vi.hoisted(() => ({ fehler: null as string | null }));
vi.mock('@core/platform/konfig', async (original) => {
  const echt = await original<typeof import('@core/platform/konfig')>();
  return {
    ...echt,
    konfigAendern: ((...a: Parameters<typeof echt.konfigAendern>) => (einstellungen.fehler ? Promise.reject(new Error(einstellungen.fehler)) : echt.konfigAendern(...a))) as typeof echt.konfigAendern,
  };
});
vi.mock('@core/platform/files', async (original) => ({
  ...(await original<typeof import('@core/platform/files')>()),
  pickFile: async () => new File([datei.bytes as BlobPart], 'Bauantrag.frmsjf'),
  saveBinaryFile: async () => true,
  /** Speicherdialog von Windows: `ziel` ist die Wahl des Nutzers, geschrieben wird wie im Original nur bei passendem Stand */
  saveMergedFile: async (o: SaveMergedOptions) => {
    if (!ziel.pfad) return null;
    if (o.stand === null && ds.dateien.has(ziel.pfad)) throw new DateiVonAussenGeaendert(ziel.pfad);
    ds.dateien.set(ziel.pfad, o.build(null));
    return ziel.pfad;
  },
}));

const MUSTER = new Uint8Array(readFileSync(path.resolve(__dirname, '__fixtures__/muster.frmsjf')));
const ROOT = 'C:/FORMA';
const FORMULAR = (k: string) => `${k}/001-Muster.frmsjf`;
const KARTE = (k: string) => `${ROOT}/${k}/sj_prokarte.sdb`;
const ORDNER: Record<string, string> = { BS9: 'Z:/Projekte/BS9 Musterstraße 9', H24: 'Z:/Projekte/H24 Hofstraße 24' };
const OAP = (k: string) => `${ORDNER[k]}/Planung/${k}.oap`;

const karte = (behoerde: string): Projektkarte => ({
  gruppen: [
    { id: 201, typ: 1, text: 'Bauherr' },
    { id: 231, typ: 1, text: 'Bauaufsichtsbehörde' },
    { id: 301, typ: 16, text: 'Baugrundstücksdaten' },
  ],
  eintraege: [
    ...[30, 40, 70, 90, 110].map((id) => ({ gruppe: 201, id, typ: 1, titel: '', text: '', zahl: null })),
    ...[30, 40, 70, 90, 110].map((id) => ({ gruppe: 231, id, typ: 1, titel: '', text: id === 40 ? behoerde : '', zahl: null })),
    ...[40, 50, 60, 70, 110].map((id) => ({ gruppe: 301, id, typ: 1, titel: '', text: '', zahl: null })),
  ],
});
const oap = (k: string, plz = '', flaeche?: number) => {
  const p = createProject(k);
  p.meta = { ...leereMeta(), projektcode: k };
  p.meta.adresse.plz = plz;
  if (flaeche) p.meta.grundstueck.flaeche = flaeche;
  return writeArchive(p);
};
const metaIn = (k: string) => readProjectFile(ds.dateien.get(OAP(k))!).meta;

let ds: SpeicherDateisystem;
const S = () => useFormulare.getState();
const kurz = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const warte = async () => {
  for (let i = 0; i < 6; i++) await kurz();
};
const projektVon = (k: string, root = ROOT) => S().projekte.find((p) => p.ordner === k && p.root === root)!;
const waehlen = async (k: string, root = ROOT) => {
  await S().projektWaehlen(projektVon(k, root));
  await warte();
};
const oeffnen = async (k: string) => {
  await S().formularOeffnen(S().formulare.find((f) => f.pfad === FORMULAR(k))!);
  return S().offen!;
};
const memo = (name = 'Memo3') =>
  S()
    .offen!.felder.flat()
    .find((f) => f.name === name)!;
const inDatei = (k: string, name: string) => {
  const f = parseFormular(ds.dateien.get(`${ROOT}/${FORMULAR(k)}`)!);
  return felderDerSeite(f.seiten[0], 0).find((x) => x.name === name)!.original;
};
/** hält eine Methode an, bis `weiter()` gerufen wird */
function anhalten<K extends 'projektkarteSchreiben' | 'sperreSetzen' | 'sperreLoesen' | 'sperrePruefen'>(methode: K) {
  const echt = (ds[methode] as (...a: unknown[]) => Promise<unknown>).bind(ds);
  let weiter: () => void = () => undefined;
  const tor = new Promise<void>((r) => (weiter = r));
  (ds as unknown as Record<string, unknown>)[methode] = async (...a: unknown[]) => {
    await tor;
    return echt(...a);
  };
  return weiter;
}

beforeEach(async () => {
  await S().projektWaehlen(null);
  localStorage.clear();
  frage.antwort = null;
  frage.titel = [];
  ziel.pfad = null;
  antwortName.wert = 'Umbenannt.pdf';
  einstellungen.fehler = null;
  datei.bytes = MUSTER;
  ds = new SpeicherDateisystem({ benutzer: 't.test', computer: 'HELEN', prozess: 4242 });
  for (const [k, behoerde] of [
    ['BS9', 'Kreis Soest'],
    ['H24', 'Kreis Unna'],
  ]) {
    ds.dateien.set(`${ROOT}/${FORMULAR(k)}`, MUSTER);
    ds.dateien.set(`${ROOT}/${k}/sj_office.ini`, cp1252Schreiben(`[Allgemeines]\r\nText=${k}\r\n\r\n`));
    ds.dateien.set(KARTE(k), new Uint8Array([1]));
    ds.projektkarten.set(KARTE(k), karte(behoerde));
    ds.dateien.set(OAP(k), oap(k));
  }
  useFormulare.setState({
    ds,
    projektordner: [ROOT],
    ablageordner: ['Z:/Projekte'],
    ablage: [],
    projekte: [],
    ordnerWahl: {},
    oapWahl: {},
    auswahl: {},
    vorgabeAuswahl: ['*'],
    haupt: 'formular',
    meldung: null,
    konflikt: false,
    dateiEntwuerfe: {},
    datei: null,
  });
  useAktualisieren.setState({ unterlagen: null, dialog: false, laeuft: false });
  await S().projekteLaden();
});

describe('Projektwechsel während des Speicherns der Projektdaten (H1)', () => {
  it('die Rückfrage „Unterlagen aktualisieren“ kommt nicht für das andere Projekt, die Projektdatei des bisherigen wird trotzdem mitgeführt', async () => {
    await waehlen('BS9');
    await S().karteLaden();
    S().karteSetzen(231, 40, 'Kreis Neu');
    S().karteSetzen(201, 40, 'Mustermann');
    const weiter = anhalten('projektkarteSchreiben');
    const lauf = S().karteSpeichern();
    await kurz();
    await waehlen('H24');
    weiter();
    await lauf;
    await warte();
    expect(S().projekt!.ordner).toBe('H24');
    expect(useAktualisieren.getState().unterlagen).toBeNull();
    // die Angaben gehören in die Projektdatei von BS9 – nie in die des inzwischen gewählten Projekts
    expect(metaIn('BS9').bauherr.name).toBe('Mustermann');
    expect(metaIn('H24').bauherr.name).toBe('');
    expect(S().meldung?.text).toContain('Projektdaten von BS9 gespeichert');
  });

  it('Wechsel, während die Koordinaten zur Adresse abgefragt werden: geschrieben wird in die Projektdatei des bisherigen', async () => {
    await waehlen('BS9');
    const bs9 = S().oap;
    await waehlen('H24');
    expect(bs9 && bs9 !== 'fehlt').toBeTruthy();
    if (!bs9 || bs9 === 'fehlt') return;
    await S().oapAendern((roh) => ({ ...roh, meta: { ...(roh.meta as object), vorhaben: 'Umbau' } }), bs9);
    expect(metaIn('BS9').vorhaben).toBe('Umbau');
    expect(metaIn('H24').vorhaben).toBeUndefined();
    // angezeigt bleibt die Projektdatei des gewählten Projekts
    expect(S().oap).toMatchObject({ pfad: 'Planung/H24.oap' });
  });

  it('ein Plan gilt nur für sein Projekt – nach dem Wechsel wird nichts eingetragen, die Rückfrage ist weg', async () => {
    await waehlen('BS9');
    const alt = karte('');
    await nachKarteGespeichert(alt, karte('Kreis Neu'), S().projekt!);
    const plaene = useAktualisieren.getState().unterlagen;
    // Memo1 ist mit „Mustermann, Max“ belegt (von Hand) – der Plan entsteht deshalb hier ausdrücklich
    const plan = plaene?.[0] ?? (await planFuer(S().formulare[0], karte('Kreis Neu'), alt))!;
    const mitWahl = { ...plan, schritte: plan.schritte.map((s) => ({ ...s, vorgewaehlt: true })) };
    expect(mitWahl.schritte.length).toBeGreaterThan(0);
    useAktualisieren.setState({ unterlagen: [mitWahl] });
    await waehlen('H24');
    expect(useAktualisieren.getState().unterlagen).toBeNull();
    expect(await planAusfuehren(mitWahl)).toContain('anderes Projekt');
    useAktualisieren.setState({ unterlagen: [mitWahl] });
    await unterlagenAktualisieren();
    expect(inDatei('H24', 'Memo1')).toBe('Mustermann, Max');
    expect(inDatei('BS9', 'Memo1')).toBe('Mustermann, Max');
  });

  it('gesperrtes offenes Formular (N7): weder Werte noch Autofill-Zustand', async () => {
    await waehlen('BS9');
    const o = await oeffnen('BS9');
    const plan = (await planFuer(S().formulare[0], karte('Kreis Neu')))!;
    const zustand = vi.spyOn(useAntrag.getState(), 'zustaendeSetzen');
    const echt = sperrAnbindung.antrag;
    sperrAnbindung.antrag = () => 'Antrag eingereicht.';
    try {
      expect(uebernehmenOffen(plan.schritte, plan.auto)).toBe(false);
      expect(zustand).not.toHaveBeenCalled();
      expect(S().offen!.aenderungen).toEqual(o.aenderungen);
    } finally {
      sperrAnbindung.antrag = echt;
      zustand.mockRestore();
    }
  });
});

describe('Projekt wählen, während anderes läuft', () => {
  it('M2: Formular wird gerade gesperrt, dann anderes Projekt – es öffnet sich dort nicht, seine Sperre ist gelöst', async () => {
    await waehlen('BS9');
    const weiter = anhalten('sperreSetzen');
    const lauf = S().formularOeffnen(S().formulare[0]);
    await warte();
    await waehlen('H24');
    weiter();
    await lauf;
    await warte();
    expect(S().offen).toBeNull();
    expect(S().projekt!.ordner).toBe('H24');
    expect(await ds.sperrePruefen(ROOT, sperrPfad(FORMULAR('BS9')))).toBeNull();
  });

  it('N1: zwei Projekte schnell nacheinander – das zuletzt gewählte gilt', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    const weiter = anhalten('sperreLoesen');
    // der erste Klick wartet auf das Lösen der Sperre, der zweite ist sofort fertig
    const erstes = S().projektWaehlen(projektVon('BS9'));
    await kurz();
    await S().projektWaehlen(projektVon('H24'));
    weiter();
    await erstes;
    await warte();
    expect(S().projekt!.ordner).toBe('H24');
    expect(S().formulare.map((f) => f.pfad)).toEqual([FORMULAR('H24')]);
  });
});

describe('Fremde Sperre prüfen bzw. aufheben, während gewechselt wird', () => {
  const ZWEITES = 'BS9/002-Zweites.frmsjf';
  /** BS9 mit zwei Formularen; das erste ist fremd gesperrt und wird nur angesehen */
  const fremdGesperrt = async () => {
    ds.dateien.set(`${ROOT}/${ZWEITES}`, MUSTER);
    ds.dateien.set(`${ROOT}/${sperrPfad(FORMULAR('BS9'))}`, sperreSchreiben({ benutzer: 'a.beispiel', computer: 'ANDERER', angemeldet: '09.11.2026 10:17:12', inGebrauch: '67802' }));
    await waehlen('BS9');
    expect((await oeffnen('BS9')).sperre.art).toBe('fremd');
  };
  const zweitesOeffnen = () => S().formularOeffnen(S().formulare.find((f) => f.pfad === ZWEITES)!);

  it('„Erneut prüfen“, dann anderes Projekt: das alte Formular öffnet sich dort nicht und wird nicht gesperrt', async () => {
    await fremdGesperrt();
    ds.dateien.delete(`${ROOT}/${sperrPfad(FORMULAR('BS9'))}`);
    const weiter = anhalten('sperrePruefen');
    const lauf = S().sperreNeuPruefen();
    await waehlen('H24');
    weiter();
    await lauf;
    await warte();
    expect(S().projekt!.ordner).toBe('H24');
    expect(S().offen).toBeNull();
    expect(ds.dateien.has(`${ROOT}/${sperrPfad(FORMULAR('BS9'))}`)).toBe(false);
  });

  it('„Erneut prüfen“, dann anderes Formular: das zuletzt gewählte bleibt offen – ohne die fremde Sperre', async () => {
    await fremdGesperrt();
    const weiter = anhalten('sperrePruefen');
    const lauf = S().sperreNeuPruefen();
    await kurz();
    const zweites = zweitesOeffnen();
    weiter();
    await Promise.all([lauf, zweites]);
    await warte();
    expect(S().offen).toMatchObject({ pfad: ZWEITES, sperre: { art: 'eigen' } });
  });

  it('„Erneut prüfen“ bzw. „Sperre aufheben“, dann „Projektdaten“: das Formular springt nicht darüber', async () => {
    await fremdGesperrt();
    const weiter = anhalten('sperreLoesen');
    const aufheben = S().sperreAufheben();
    S().setHaupt('projektkarte');
    weiter();
    await aufheben;
    expect(S()).toMatchObject({ haupt: 'projektkarte', offen: { sperre: { art: 'fremd' } } });
    expect(S().meldung?.text).toBe('Sperre von a.beispiel aufgehoben – „Erneut prüfen“ öffnet 001-Muster zum Bearbeiten.');
    const weiter2 = anhalten('sperrePruefen');
    const pruefen = S().sperreNeuPruefen();
    S().setHaupt('projektkarte');
    weiter2();
    await pruefen;
    expect(S().haupt).toBe('projektkarte');
    // danach geht es wie angesagt
    await S().sperreNeuPruefen();
    expect(S()).toMatchObject({ haupt: 'formular', offen: { sperre: { art: 'eigen' } } });
  });

  it('„Sperre aufheben“, dann anderes Projekt: dort öffnet sich nichts, keine Erfolgsmeldung zum alten Formular', async () => {
    await fremdGesperrt();
    let weiter: () => void = () => undefined;
    const tor = new Promise<void>((r) => (weiter = r));
    const echt = S().sperrdateiAufheben;
    useFormulare.setState({
      sperrdateiAufheben: async () => {
        await tor;
        return true;
      },
    });
    try {
      const lauf = S().sperreAufheben();
      await waehlen('H24');
      weiter();
      await lauf;
      await warte();
      expect(S().projekt!.ordner).toBe('H24');
      expect(S().offen).toBeNull();
      expect(S().meldung?.text ?? '').not.toContain('aufgehoben');
    } finally {
      useFormulare.setState({ sperrdateiAufheben: echt });
    }
  });
});

describe('„Speichern unter …“: das Formular (.frmsjf) unter anderem Namen', () => {
  const NEU = 'BS9/002-Tektur.frmsjf';

  it('im Projekt: neue Datei mit den Eingaben ist geöffnet, die bisherige bleibt auf ihrem gespeicherten Stand', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Nur in der neuen');
    ziel.pfad = `${ROOT}/${NEU}`;
    await S().speichernUnter();
    await warte();
    expect(ds.dateien.get(`${ROOT}/${FORMULAR('BS9')}`)).toBe(MUSTER);
    expect(felderDerSeite(parseFormular(ds.dateien.get(`${ROOT}/${NEU}`)!).seiten[0], 0).find((f) => f.name === 'Memo3')!.original).toBe('Nur in der neuen');
    expect(S().offen).toMatchObject({ pfad: NEU, aenderungen: {}, sperre: { art: 'eigen' } });
    expect(S().meldung).toEqual({ art: 'ok', text: 'Gespeichert als „002-Tektur.frmsjf“ – jetzt geöffnet', gespeichert: true });
    // kein Rest-Entwurf an der bisherigen, ihre Sperre ist gelöst
    expect(hatEntwurf(S().projekt!, FORMULAR('BS9'))).toBe(false);
    expect(await ds.sperrePruefen(ROOT, sperrPfad(FORMULAR('BS9')))).toBeNull();
  });

  it('überschreibt keine vorhandene Datei – auch nicht nach der Rückfrage von Windows', async () => {
    const da = new Uint8Array([...MUSTER]);
    ds.dateien.set(`${ROOT}/${NEU}`, da);
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Meins');
    ziel.pfad = `${ROOT}/${NEU}`;
    await S().speichernUnter();
    expect(ds.dateien.get(`${ROOT}/${NEU}`)).toBe(da);
    expect(S().meldung).toMatchObject({ art: 'fehler', text: expect.stringContaining('gibt es dort schon') });
    expect(S().offen).toMatchObject({ pfad: FORMULAR('BS9'), aenderungen: { [memo().schluessel]: 'Meins' } });
  });

  it('außerhalb des Projekts bzw. abgebrochen: geöffnet bleibt das bisherige samt Eingaben', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Meins');
    await S().speichernUnter();
    expect(S().meldung).toBeNull();
    ziel.pfad = 'D:/Ablage/Kopie.frmsjf';
    await S().speichernUnter();
    expect(ds.dateien.has('D:/Ablage/Kopie.frmsjf')).toBe(true);
    expect(S().meldung).toMatchObject({ art: 'ok', text: expect.stringContaining('außerhalb der Formulare des Projekts') });
    expect(S().offen).toMatchObject({ pfad: FORMULAR('BS9'), aenderungen: { [memo().schluessel]: 'Meins' } });
  });
});

describe('Neue Datei am Namen einer früheren, außerhalb gelöschten oder umbenannten', () => {
  const NEU = 'BS9/002-Tektur.frmsjf';
  const TEXT = 'formulare:entwuerfe';
  /** 002-Tektur mit nicht gespeicherter Eingabe, danach außerhalb von PERMIO gelöscht; 001 ist wieder offen */
  const mitAltemEntwurf = async () => {
    ds.dateien.set(`${ROOT}/${NEU}`, MUSTER);
    await waehlen('BS9');
    await S().formularOeffnen(S().formulare.find((f) => f.pfad === NEU)!);
    S().wertSetzen(memo(), 'UREALT');
    await S().schliessen();
    ds.dateien.delete(`${ROOT}/${NEU}`);
    await S().formulareNeuLesen();
    await oeffnen('BS9');
    expect(hatEntwurf(S().projekt!, NEU)).toBe(true);
  };
  const ohneAltes = () => {
    expect(S().offen).toMatchObject({ pfad: NEU, aenderungen: {} });
    expect(S().offen!.verlauf.schritte).toEqual([]);
    expect(hatEntwurf(S().projekt!, NEU)).toBe(false);
  };

  it('„Speichern unter …“: die neue zeigt, was gespeichert ist – auch bei anderer Schreibweise des Pfads', async () => {
    await mitAltemEntwurf();
    S().wertSetzen(memo(), 'Baugrundstück neu');
    ziel.pfad = `${ROOT}/${NEU}`;
    // der alte Entwurf liegt unter abweichender Groß-/Kleinschreibung – unter Windows dieselbe Datei
    localStorage.setItem(TEXT, localStorage.getItem(TEXT)!.replace('|BS9/002-Tektur', '|bs9/002-TEKTUR'));
    await S().speichernUnter();
    ohneAltes();
    expect(wertVon(S().offen!, memo())).toBe('Baugrundstück neu');
    expect(localStorage.getItem(TEXT)).not.toContain('UREALT');
  });

  it('„Speichern unter …“ bei genau gleichem Namen ebenso; Entwürfe anderer Formulare bleiben', async () => {
    ds.dateien.set(`${ROOT}/BS9/003-Tektur.frmsjf`, MUSTER);
    await mitAltemEntwurf();
    await S().formularOeffnen(S().formulare.find((f) => f.pfad === 'BS9/003-Tektur.frmsjf')!);
    S().wertSetzen(memo(), 'gilt noch');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Baugrundstück neu');
    ziel.pfad = `${ROOT}/${NEU}`;
    await S().speichernUnter();
    ohneAltes();
    expect(wertVon(S().offen!, memo())).toBe('Baugrundstück neu');
    expect(Object.values(entwurfVon(S().projekt!, 'BS9/003-Tektur.frmsjf')!.aenderungen)).toEqual(['gilt noch']);
  });

  it('scheitert das Schreiben, weil es die Datei doch gibt, bleibt ihr Entwurf', async () => {
    await mitAltemEntwurf();
    ds.dateien.set(`${ROOT}/${NEU}`, MUSTER);
    ziel.pfad = `${ROOT}/${NEU}`;
    await S().speichernUnter();
    await expect(formularDateiAnlegen(ds, ROOT, NEU, MUSTER)).rejects.toThrow('gibt es schon');
    await expect(dateiKopieren(ds, ROOT, FORMULAR('BS9'), NEU)).rejects.toThrow('gibt es schon');
    expect(Object.values(entwurfVon(S().projekt!, NEU)!.aenderungen)).toEqual(['UREALT']);
  });

  it('das offene Formular ist außerhalb gelöscht und wird unter seinem Namen gespeichert: nichts geht verloren', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Meins');
    ds.dateien.delete(`${ROOT}/${FORMULAR('BS9')}`);
    ziel.pfad = `${ROOT}/${FORMULAR('BS9')}`;
    const { weiter, gelesen } = lesenAnhalten('001-Muster.frmsjf');
    const lauf = S().speichernUnter();
    await vi.waitFor(() => expect(gelesen.zahl).toBeGreaterThan(0));
    S().wertSetzen(memo('Memo1'), 'NACHGETIPPT');
    weiter();
    await lauf;
    expect(wertVon(S().offen!, memo())).toBe('Meins');
    expect(wertVon(S().offen!, memo('Memo1'))).toBe('NACHGETIPPT');
  });

  it('… ohne Weiterschreiben: gespeichert und geöffnet; die Eingaben des offenen Formulars fallen nicht schon mit dem Anlegen', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Meins');
    ds.dateien.delete(`${ROOT}/${FORMULAR('BS9')}`);
    await formularDateiAnlegen(ds, ROOT, FORMULAR('BS9'), MUSTER);
    expect(Object.values(entwurfVon(S().projekt!, FORMULAR('BS9'))!.aenderungen)).toEqual(['Meins']);
    ds.dateien.delete(`${ROOT}/${FORMULAR('BS9')}`);
    ziel.pfad = `${ROOT}/${FORMULAR('BS9')}`;
    await S().speichernUnter();
    expect(S().offen!.aenderungen).toEqual({});
    expect(wertVon(S().offen!, memo())).toBe('Meins');
    expect(S().meldung?.text).toBe('Gespeichert als „001-Muster.frmsjf“ – jetzt geöffnet');
  });

  it('„Formular hinzufügen“: das neue bekommt nur Leeres bzw. die Projektdaten', async () => {
    await mitAltemEntwurf();
    ds.dateien.set('C:/Vorlagen/Tektur.frmsjf', MUSTER);
    const v = { root: 'C:/Vorlagen', pfad: 'Tektur.frmsjf', datei: 'Tektur.frmsjf', name: 'Tektur', herkunft: 'Vorlagenordner', geaendert: 0 };
    expect(await useAntrag.getState().formularHinzufuegen(v, false)).toBe(NEU);
    ohneAltes();
  });

  it('„Formular anlegen“ aus dem Antragsumfang ebenso', async () => {
    await mitAltemEntwurf();
    ds.dateien.set('C:/Vorlagen/Tektur.frmsjf', MUSTER);
    const a = useAntrag.getState();
    const vorher = a.einstellungen;
    useAntrag.setState({
      einstellungen: { ...a.einstellungen, vorlagenordner: 'C:/Vorlagen' },
      projektdatei: { ...a.projektdatei, umfang: [{ id: 'tektur', titel: 'Tektur', art: 'intern', formular: 'Tektur' }] },
    });
    try {
      expect(await useAntrag.getState().formularAnlegen('tektur')).toBe(NEU);
    } finally {
      useAntrag.setState({ einstellungen: vorher });
    }
    ohneAltes();
  });

  it('das offene Formular ist außerhalb gelöscht: ein neues bekommt nicht seinen Namen (und nicht seine Eingaben)', async () => {
    ds.dateien.set(`${ROOT}/${NEU}`, MUSTER);
    await waehlen('BS9');
    await S().formularOeffnen(S().formulare.find((f) => f.pfad === NEU)!);
    S().wertSetzen(memo(), 'in Arbeit');
    ds.dateien.delete(`${ROOT}/${NEU}`);
    await S().formulareNeuLesen();
    ds.dateien.set('C:/Vorlagen/Tektur.frmsjf', MUSTER);
    const v = { root: 'C:/Vorlagen', pfad: 'Tektur.frmsjf', datei: 'Tektur.frmsjf', name: 'Tektur', herkunft: 'Vorlagenordner', geaendert: 0 };
    expect(await useAntrag.getState().formularHinzufuegen(v, false)).toBe('BS9/003-Tektur.frmsjf');
    expect(S().offen!.aenderungen).toEqual({});
    expect(Object.values(entwurfVon(S().projekt!, NEU)!.aenderungen)).toEqual(['in Arbeit']);
  });

  it('Duplizieren: die Kopie eines Formulars beginnt ohne alte Eingaben', async () => {
    await mitAltemEntwurf();
    const kopie = 'BS9/001-Muster (Kopie).frmsjf';
    localStorage.setItem(TEXT, localStorage.getItem(TEXT)!.replace('BS9/002-Tektur', 'BS9/001-Muster (Kopie)'));
    expect(hatEntwurf(S().projekt!, kopie)).toBe(true);
    await duplizieren(ROOT, FORMULAR('BS9'));
    expect(ds.dateien.has(`${ROOT}/${kopie}`)).toBe(true);
    expect(hatEntwurf(S().projekt!, kopie)).toBe(false);
  });

  it('Umbenennen auf den Namen: der alte Entwurf entfällt – beim Zurücknehmen bleibt, was am alten Namen stehen blieb', async () => {
    await mitAltemEntwurf();
    const p = S().projekt!;
    const verlauf = (pfad: string) => localStorage.getItem(`formulare:verlauf:${ROOT}|${pfad}`);
    expect(verlauf(NEU)).not.toBeNull();
    expect(formularLokalVerschieben(p, FORMULAR('BS9'), NEU)).toBe(true);
    expect(hatEntwurf(p, NEU)).toBe(false);
    expect(verlauf(NEU)).toBeNull();
    // Speicher war beim Umzug voll: Die Eingaben stehen noch am alten Namen, das Umbenennen wird zurückgenommen
    S().wertSetzen(memo(), 'gilt noch');
    await S().schliessen();
    formularLokalVerschieben(p, NEU, FORMULAR('BS9'), true);
    expect(Object.values(entwurfVon(p, FORMULAR('BS9'))!.aenderungen)).toEqual(['gilt noch']);
    expect(verlauf(FORMULAR('BS9'))).not.toBeNull();
  });

  it('Dokumente: Kopie und Umbenanntes erben keinen Entwurf einer früheren Datei, der des gezeigten bleibt', async () => {
    await waehlen('BS9');
    const root = ORDNER.BS9;
    ds.dateien.set(`${root}/a.xlsx`, new Uint8Array([1]));
    ds.dateien.set(`${root}/c.xlsx`, new Uint8Array([1]));
    const gezeigt = { root, pfad: 'offen.xlsx', name: 'offen.xlsx', art: 'excel' as const, bytes: new Uint8Array([1]), inOffice: false, stand: 1 };
    useFormulare.setState({ datei: gezeigt, dateiEntwuerfe: { [`${root}|b.xlsx`]: 'alt', [`${root}|d.xlsx`]: 'alt', [`${root}|offen.xlsx`]: 'in Arbeit' } });
    await dateiKopieren(ds, root, 'a.xlsx', 'b.xlsx');
    dateiEntwurfVerschieben(root, 'c.xlsx', 'd.xlsx');
    await dokumentDateiAnlegen(ds, root, 'offen.xlsx', new Uint8Array([2]));
    expect(S().dateiEntwuerfe).toEqual({ [`${root}|offen.xlsx`]: 'in Arbeit' });
  });

  it('neue Dateien entstehen nur über die Wege, die alte Eingaben entfernen', () => {
    const ordner = (o: string): string[] => readdirSync(o, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? ordner(path.join(o, e.name)) : [path.join(o, e.name)]));
    const quellen = ordner(__dirname).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    const treffer = quellen.flatMap((f) => (readFileSync(f, 'utf8').match(/\bds!?\.(formularAnlegen|dokumentAnlegen|kopieren)\(/g) ?? []).map((m) => `${path.basename(f)}: ${m}`));
    expect(treffer.sort()).toEqual(['store.ts: ds.dokumentAnlegen(', 'store.ts: ds.formularAnlegen(', 'store.ts: ds.kopieren(']);
  });
});

/** hält das Lesen der Dateien an, deren Pfad auf `endung` endet; liefert je Aufruf ein `weiter` */
function lesenAnhalten(endung: string) {
  const echt = ds.lies.bind(ds);
  let weiter: () => void = () => undefined;
  const tor = new Promise<void>((r) => (weiter = r));
  const gelesen = { zahl: 0 };
  ds.lies = async (root, pfad) => {
    if (pfad.endsWith(endung)) {
      gelesen.zahl++;
      await tor;
    }
    return echt(root, pfad);
  };
  return { weiter, gelesen };
}

describe('„Speichern unter …“ und weiterschreiben, während die neue Datei gelesen wird', () => {
  const NEU = 'BS9/002-Tektur.frmsjf';
  it('das zuletzt Eingegebene bleibt als Entwurf des bisherigen Formulars und wird genannt', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'eins');
    ziel.pfad = `${ROOT}/${NEU}`;
    const { weiter, gelesen } = lesenAnhalten('002-Tektur.frmsjf');
    const lauf = S().speichernUnter();
    await vi.waitFor(() => expect(gelesen.zahl).toBeGreaterThan(0));
    expect(S().offen!.pfad).toBe(FORMULAR('BS9'));
    S().wertSetzen(memo('Memo1'), 'NACHGETIPPT');
    weiter();
    await lauf;
    await warte();
    expect(S().offen).toMatchObject({ pfad: NEU, aenderungen: {} });
    expect(Object.values(entwurfVon(S().projekt!, FORMULAR('BS9'))!.aenderungen)).toContain('NACHGETIPPT');
    expect(S().meldung?.text).toContain('Zuletzt Eingegebenes steht nur in 001-Muster (nicht gespeichert)');
    // bleibt stehen, bis man sie schließt (nicht die befristete Rückmeldung)
    expect(S().meldung?.gespeichert).toBeUndefined();
  });
});

describe('Andere Ansicht gewählt, während ein Vorgang läuft, der am Ende ein Formular öffnet', () => {
  const NEU = 'BS9/002-Tektur.frmsjf';
  const VORLAGE = { root: 'C:/Vorlagen', pfad: 'Tektur.frmsjf', datei: 'Tektur.frmsjf', name: 'Tektur', herkunft: 'Vorlagenordner', geaendert: 0 };
  /** hält das nächste Lesen der Formularliste an, sobald es begonnen hat */
  const listeAnhalten = () => {
    const echt = S().formulareNeuLesen;
    let weiter: () => void = () => undefined;
    const tor = new Promise<void>((r) => (weiter = r));
    const begonnen = { ja: false };
    useFormulare.setState({
      formulareNeuLesen: async (o) => {
        begonnen.ja = true;
        await tor;
        return echt(o);
      },
    });
    return { weiter, begonnen, zurueck: () => useFormulare.setState({ formulareNeuLesen: echt }) };
  };
  /** startet den Vorgang und wählt „Projektdaten“, während die Liste gelesen wird */
  const mitWechsel = async (vorgang: () => Promise<unknown>) => {
    const { weiter, begonnen, zurueck } = listeAnhalten();
    try {
      const lauf = vorgang();
      await vi.waitFor(() => expect(begonnen.ja).toBe(true));
      S().setHaupt('projektkarte');
      weiter();
      await lauf;
      await warte();
    } finally {
      zurueck();
    }
    expect(S().haupt).toBe('projektkarte');
    expect(S().formulare.map((f) => f.pfad)).toContain(NEU);
    expect(S().meldung?.text).toContain('steht links bei den Formularen');
  };
  beforeEach(async () => {
    ds.dateien.set('C:/Vorlagen/Tektur.frmsjf', MUSTER);
    await waehlen('BS9');
    await oeffnen('BS9');
  });

  it('„Speichern unter …“: das bisherige Formular bleibt samt Eingaben offen', async () => {
    S().wertSetzen(memo(), 'Meins');
    ziel.pfad = `${ROOT}/${NEU}`;
    await mitWechsel(() => S().speichernUnter());
    expect(S().offen).toMatchObject({ pfad: FORMULAR('BS9'), aenderungen: { [memo().schluessel]: 'Meins' } });
  });

  it('„Formular hinzufügen“', async () => {
    await mitWechsel(() => useAntrag.getState().formularHinzufuegen(VORLAGE, false));
    expect(S().offen?.pfad).toBe(FORMULAR('BS9'));
  });

  it('„Formular anlegen“ aus dem Antragsumfang', async () => {
    const a = useAntrag.getState();
    const vorher = a.einstellungen;
    useAntrag.setState({
      einstellungen: { ...a.einstellungen, vorlagenordner: 'C:/Vorlagen' },
      projektdatei: { ...a.projektdatei, umfang: [{ id: 'tektur', titel: 'Tektur', art: 'intern', formular: 'Tektur' }] },
    });
    try {
      await mitWechsel(() => useAntrag.getState().formularAnlegen('tektur'));
    } finally {
      useAntrag.setState({ einstellungen: vorher });
    }
    expect(S().offen?.pfad).toBe(FORMULAR('BS9'));
  });

  it('Umbenennen: das Formular bleibt geschlossen, seine Eingaben ziehen als Entwurf mit um', async () => {
    S().wertSetzen(memo(), 'Meins');
    antwortName.wert = '002-Tektur';
    await mitWechsel(() => formularUmbenennen(S().formulare.find((f) => f.pfad === FORMULAR('BS9'))!));
    expect(S().offen).toBeNull();
    expect(Object.values(entwurfVon(S().projekt!, NEU)!.aenderungen)).toEqual(['Meins']);
  });

  it('Umbenennen ohne Wechsel: wieder geöffnet', async () => {
    antwortName.wert = '002-Tektur';
    await formularUmbenennen(S().formulare.find((f) => f.pfad === FORMULAR('BS9'))!);
    await warte();
    expect(S()).toMatchObject({ haupt: 'formular', offen: { pfad: NEU } });
    expect(S().meldung?.text).not.toContain('steht links');
  });
});

describe('Dokument ansehen, während anderes gewählt oder geschrieben wird', () => {
  const PDF_A = 'Planung/a.pdf';
  const PDF_B = 'Planung/b.pdf';
  const eintrag = (k: string, pfad: string) => `${ORDNER[k]}|${pfad}`;
  beforeEach(async () => {
    ds.dateien.set(`${ORDNER.BS9}/${PDF_A}`, new Uint8Array([37, 80, 68, 70, 1]));
    ds.dateien.set(`${ORDNER.BS9}/${PDF_B}`, new Uint8Array([37, 80, 68, 70, 2]));
    await waehlen('BS9');
  });
  const ansehen = (pfad: string) => S().dateiAnsehen(ORDNER.BS9, pfad);

  it('in der offenen PDF geschrieben, während die andere gelesen wird: erst fragen – „Abbrechen“ lässt sie stehen', async () => {
    await ansehen(PDF_B);
    const { weiter } = lesenAnhalten('a.pdf');
    const lauf = ansehen(PDF_A);
    await kurz();
    S().setDateiEntwurf(PDF_ENTWURF);
    weiter();
    await lauf;
    expect(frage.titel).toEqual(['b.pdf']);
    expect(S().datei!.name).toBe('b.pdf');
    expect(S().dateiEntwuerfe).toEqual({ [eintrag('BS9', PDF_B)]: PDF_ENTWURF });
  });

  it('dasselbe beim Öffnen eines Formulars: die PDF bleibt offen, das Formular öffnet sich nicht', async () => {
    await ansehen(PDF_B);
    const { weiter } = lesenAnhalten('.frmsjf');
    const lauf = oeffnen('BS9');
    await kurz();
    S().setDateiEntwurf(PDF_ENTWURF);
    weiter();
    await lauf;
    expect(frage.titel).toEqual(['b.pdf']);
    expect(S()).toMatchObject({ haupt: 'datei', offen: null });
    expect(await ds.sperrePruefen(ROOT, sperrPfad(FORMULAR('BS9')))).toBeNull();
  });

  it('… und erst beim Sperren geschrieben: gefragt wird vor dem Wechsel, die eigene Sperre fällt wieder', async () => {
    await ansehen(PDF_B);
    const weiter = anhalten('sperreSetzen');
    const lauf = oeffnen('BS9');
    await warte();
    S().setDateiEntwurf(PDF_ENTWURF);
    weiter();
    await lauf;
    expect(frage.titel).toEqual(['b.pdf']);
    expect(S()).toMatchObject({ haupt: 'datei', offen: null });
    expect(await ds.sperrePruefen(ROOT, sperrPfad(FORMULAR('BS9')))).toBeNull();
  });

  it('„Nicht speichern“, dann lässt sich das Formular nicht sperren: die Eingaben der PDF gelten weiter als ungespeichert', async () => {
    await ansehen(PDF_B);
    S().setDateiEntwurf(PDF_ENTWURF);
    frage.antwort = 'verwerfen';
    ds.sperreSetzen = async () => Promise.reject(new Error('Netz weg'));
    await S().formularOeffnen(S().formulare[0]);
    expect(S().meldung?.text).toContain('Netz weg');
    expect(S().datei!.name).toBe('b.pdf');
    expect(S().dateiEntwuerfe).toEqual({ [eintrag('BS9', PDF_B)]: PDF_ENTWURF });
  });

  it('anderes Projekt gewählt: das Dokument des bisherigen erscheint dort nicht', async () => {
    const { weiter } = lesenAnhalten('a.pdf');
    const lauf = ansehen(PDF_A);
    await waehlen('H24');
    weiter();
    await lauf;
    expect(S()).toMatchObject({ datei: null, haupt: 'formular' });
    expect(S().projekt!.ordner).toBe('H24');
  });

  it('zwei Dokumente kurz nacheinander, danach eine andere Ansicht: es gilt das zuletzt Gewählte', async () => {
    const { weiter } = lesenAnhalten('a.pdf');
    const erstes = ansehen(PDF_A);
    await ansehen(PDF_B);
    weiter();
    await erstes;
    expect(S().datei!.name).toBe('b.pdf');
    const zweites = ansehen(PDF_A);
    S().setHaupt('antrag');
    await zweites;
    expect(S()).toMatchObject({ haupt: 'antrag' });
    expect(S().datei!.name).toBe('b.pdf');
  });

  it('Formular angeklickt, dann ein Dokument: das Formular springt nicht darüber', async () => {
    const { weiter } = lesenAnhalten('.frmsjf');
    const lauf = oeffnen('BS9');
    await ansehen(PDF_A);
    weiter();
    await lauf;
    expect(S()).toMatchObject({ haupt: 'datei', offen: null });
  });

  it('Formular angeklickt, dann „Projektdaten“ gewählt: es springt nicht darüber', async () => {
    const { weiter } = lesenAnhalten('.frmsjf');
    const lauf = oeffnen('BS9');
    S().setHaupt('projektkarte');
    weiter();
    await lauf;
    expect(S()).toMatchObject({ haupt: 'projektkarte', offen: null });
    expect(await ds.sperrePruefen(ROOT, sperrPfad(FORMULAR('BS9')))).toBeNull();
  });

  it('gespeichert wird in das Dokument, aus dem die Bytes stammen – nicht in das inzwischen gezeigte', async () => {
    await ansehen(PDF_A);
    const a = S().datei!;
    await ansehen(PDF_B);
    const neu = new Uint8Array([37, 80, 68, 70, 7]);
    expect(await S().dateiSpeichern(neu, a)).toBe(true);
    expect(ds.dateien.get(`${ORDNER.BS9}/${PDF_A}`)).toEqual(neu);
    expect(ds.dateien.get(`${ORDNER.BS9}/${PDF_B}`)).toEqual(new Uint8Array([37, 80, 68, 70, 2]));
    expect(S().datei!.bytes).toEqual(new Uint8Array([37, 80, 68, 70, 2]));
  });

  it('„Neu laden“ während des Speicherns liest danach – nicht die alte Fassung; zweimal „Speichern“ schreibt einmal', async () => {
    await ansehen(PDF_A);
    const neu = new Uint8Array([37, 80, 68, 70, 9]);
    const echt = ds.dokumentErsetzen.bind(ds);
    let weiter: () => void = () => undefined;
    const tor = new Promise<void>((r) => (weiter = r));
    ds.dokumentErsetzen = async (...a) => {
      await tor;
      return echt(...a);
    };
    const laeufe = [S().dateiSpeichern(neu, S().datei!), S().dateiSpeichern(neu, S().datei!)];
    expect(S().dateiSpeichert).toEqual([eintrag('BS9', PDF_A)]);
    const laden = S().dateiNeuLaden();
    await warte();
    weiter();
    expect(await Promise.all(laeufe)).toEqual([true, true]);
    await laden;
    expect(S().datei!.bytes).toEqual(neu);
    expect(S().dateiSpeichert).toEqual([]);
    expect(ds.schreibvorgaenge.filter((x) => x.startsWith('dokument'))).toHaveLength(1);
    expect(S().meldung).toEqual({ art: 'ok', text: 'Gespeichert', gespeichert: true });
  });

  it('„Neu laden“ einer bearbeiteten PDF, in der Rückfrage gespeichert: gezeigt wird die gespeicherte Fassung', async () => {
    await ansehen(PDF_A);
    S().setDateiEntwurf(PDF_ENTWURF);
    const neu = new Uint8Array([37, 80, 68, 70, 8]);
    frage.antwort = 'speichern';
    pdfAnbindung.speichern = () => S().dateiSpeichern(neu, S().datei!);
    try {
      await S().dateiNeuLaden();
    } finally {
      delete pdfAnbindung.speichern;
    }
    expect(S().datei!.bytes).toEqual(neu);
  });

  it('Umbenennen: die PDF ist schon währenddessen geschlossen; scheitert es, ist sie wieder da', async () => {
    await ansehen(PDF_A);
    const gezeigt: unknown[] = [];
    ds.umbenennen = async () => {
      gezeigt.push(S().datei);
      throw new Error('gesperrt');
    };
    await umbenennen(ORDNER.BS9, PDF_A);
    expect(gezeigt).toEqual([null]);
    expect(S().datei!.name).toBe('a.pdf');
    expect(S().meldung?.text).toContain('gesperrt');
  });

  it('Projektdaten doppelt gelesen: das spätere Ergebnis ersetzt keine inzwischen gespeicherte Karte', async () => {
    const echt = ds.projektkarteLesen.bind(ds);
    let weiter: () => void = () => undefined;
    const tor = new Promise<void>((r) => (weiter = r));
    let nr = 0;
    ds.projektkarteLesen = async (...a) => {
      const k = await echt(...a);
      if (nr++ === 0) {
        const alt = structuredClone(k);
        await tor;
        return alt;
      }
      return k;
    };
    const langsam = S().karteLaden();
    await S().karteLaden();
    S().karteSetzen(231, 40, 'Kreis Neu');
    await S().karteSpeichern();
    weiter();
    await langsam;
    expect(S().karte!.karte.eintraege.find((e) => e.gruppe === 231 && e.id === 40)!.text).toBe('Kreis Neu');
  });
});

describe('Formularordner entfällt aus den Einstellungen', () => {
  it('das Projekt daraus wird geschlossen, eines aus einem anderen Ordner bleibt offen', async () => {
    const { formulareKonfigAendern, formulareKonfigNeuLaden, mitFeld } = await import('./formulareKonfig');
    await formulareKonfigNeuLaden();
    await formulareKonfigAendern(mitFeld('projektordner', [ROOT, 'D:/FORMA2']));
    await warte();
    await waehlen('BS9');
    await formulareKonfigAendern(mitFeld('projektordner', [ROOT]));
    await warte();
    expect(S().projekt?.ordner).toBe('BS9');
    await formulareKonfigAendern(mitFeld('projektordner', ['D:/FORMA2']));
    await warte();
    expect(S().projekt).toBeNull();
  });
});

describe('Projektordner zuordnen', () => {
  const konfig = () => JSON.parse(localStorage.getItem('arch-tools:konfig:formulare') ?? '{}') as { ordnerWahl?: Record<string, string> };

  it('M1: Zuordnungen, die ein anderer Rechner inzwischen eingetragen hat, bleiben', async () => {
    await waehlen('BS9');
    localStorage.setItem('arch-tools:konfig:formulare', JSON.stringify({ ordnerWahl: { X1: 'Z:/Projekte/Anderes' }, adressen: [] }));
    await S().projektordnerWaehlen(ORDNER.BS9);
    expect(konfig()).toEqual({ ordnerWahl: { X1: 'Z:/Projekte/Anderes', BS9: ORDNER.BS9 }, adressen: [] });
    expect(S().ordnerWahl).toEqual({ X1: 'Z:/Projekte/Anderes', BS9: ORDNER.BS9 });
  });

  it('M1: lässt sich die Zuordnung nicht speichern, wird das gemeldet', async () => {
    await waehlen('BS9');
    einstellungen.fehler = 'Das Netzlaufwerk ist nicht erreichbar';
    await S().projektordnerWaehlen(ORDNER.BS9);
    expect(S().meldung).toMatchObject({ art: 'fehler' });
    expect(S().meldung!.text).toContain('Zuordnung des Projektordners zu BS9 nicht gespeichert');
    // bis zum Beenden gilt sie
    expect(S().ordnerWahl).toEqual({ BS9: ORDNER.BS9 });
  });

  it('N5: gleiches Kürzel in zwei Formularordnern – Zuordnung und angezeigte Pfade vermischen sich nicht, alte Einträge gelten weiter', async () => {
    ds.dateien.set(`D:/FORMA2/${FORMULAR('BS9')}`, MUSTER);
    useFormulare.setState({ projektordner: [ROOT, 'D:/FORMA2'], auswahl: { BS9: ['Alt'] } });
    await S().projekteLaden();
    const [a, b] = [projektVon('BS9'), projektVon('BS9', 'D:/FORMA2')];
    expect([auswahlVon(S(), a), auswahlVon(S(), b)]).toEqual([['Alt'], ['Alt']]);
    S().setAuswahl(b, ['Neu']);
    expect([auswahlVon(S(), a), auswahlVon(S(), b)]).toEqual([['Alt'], ['Neu']]);
    await waehlen('BS9', 'D:/FORMA2');
    await S().projektordnerWaehlen('Z:/Projekte/H24 Hofstraße 24');
    expect(ablageVon(S(), b)!.name).toBe('H24 Hofstraße 24');
    expect(ablageVon(S(), a)!.name).toBe('BS9 Musterstraße 9');
  });
});

describe('Projektdatei zuordnen (oapWahl) wie beim Projektordner', () => {
  it('unter anderem Laufwerksbuchstaben eingetragen gilt sie auch hier; beim Ändern bleibt kein zweiter Eintrag', () => {
    const p = { root: 'C:/FORMA', ordner: 'BS9' };
    const wahl = { 'Y:/FORMA|BS9': 'Planung/Alt.oap' };
    expect(zuordnungVon(wahl, p, [p])).toBe('Planung/Alt.oap');
    expect(mitZuordnung(wahl, p, [p], 'Planung/Neu.oap')).toEqual({ BS9: 'Planung/Neu.oap' });
    expect(mitZuordnung({ ...wahl, BS9: 'Planung/Alt.oap' }, p, [p], null)).toEqual({});
  });

  it('gleiches Kürzel in zwei Formularordnern: der Eintrag eines anderen Laufwerks wird nicht geraten, jedes hat seinen eigenen', () => {
    const [a, b] = [
      { root: 'C:/FORMA', ordner: 'BS9' },
      { root: 'D:/FORMA', ordner: 'BS9' },
    ];
    expect(zuordnungVon({ 'Y:/FORMA|BS9': 'x.oap' }, a, [a, b])).toBeUndefined();
    const wahl = mitZuordnung({}, b, [a, b], 'b.oap');
    expect([zuordnungVon(wahl, a, [a, b]), zuordnungVon(wahl, b, [a, b])]).toEqual([undefined, 'b.oap']);
  });

  it('die gewählte Projektdatei wird geladen, auch wenn ein Rechner mit anderem Laufwerksbuchstaben sie gewählt hat', async () => {
    ds.dateien.set(`${ORDNER.BS9}/Planung/Variante.oap`, oap('BS9-V'));
    useFormulare.setState({ oapWahl: { 'Y:/FORMA|BS9': 'Planung/Variante.oap' } });
    await waehlen('BS9');
    expect(S().oap).toMatchObject({ pfad: 'Planung/Variante.oap' });
  });
});

describe('Entwurf und Verlauf', () => {
  it('M3: Formular mit ungespeicherten Eingaben gelöscht – ein neues mit demselben Namen bekommt sie nicht', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Verworfen');
    const p = S().projekt!;
    expect(hatEntwurf(p, FORMULAR('BS9'))).toBe(true);
    await formularLoeschen(S().formulare[0]);
    expect(ds.dateien.has(`${ROOT}/${FORMULAR('BS9')}`)).toBe(false);
    expect(hatEntwurf(p, FORMULAR('BS9'))).toBe(false);
    ds.dateien.set(`${ROOT}/${FORMULAR('BS9')}`, MUSTER);
    await S().formulareNeuLesen();
    const o = await oeffnen('BS9');
    expect(o.aenderungen).toEqual({});
    expect(o.verlauf.schritte).toEqual([]);
  });

  it('M4: eingereichter Antrag bzw. fremde Sperre – auch Rückgängig, Wiederholen und der Verlauf ändern nichts', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Eingereicht');
    const unveraendert = () => {
      expect(S().rueckgaengig()).toBeNull();
      S().zuVerlaufsstand(0);
      expect(S().wiederholen()).toBeNull();
      expect(wertVon(S().offen!, memo())).toBe('Eingereicht');
      expect(S().offen!.verlauf.position).toBe(1);
    };
    const echt = sperrAnbindung.antrag;
    sperrAnbindung.antrag = () => 'Antrag eingereicht.';
    try {
      unveraendert();
    } finally {
      sperrAnbindung.antrag = echt;
    }
    const sperre = { benutzer: 'a', computer: 'B', angemeldet: '', inGebrauch: '1' };
    const eigen = S().offen!.sperre;
    useFormulare.setState({ offen: { ...S().offen!, sperre: { art: 'fremd', sperre, daten: sperreSchreiben(sperre), bewertung: { art: 'benutzt', grund: '', aufhebbar: false, seit: null } } } });
    unveraendert();
    useFormulare.setState({ offen: { ...S().offen!, sperre: eigen } });
    expect(S().rueckgaengig()).toBe(memo().schluessel);
  });

  it('M11: nach „Neu laden“ schreibt Strg+Z keine alten Werte über die fremde Änderung', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Meins');
    await S().speichern();
    // jemand anderes speichert eine andere Fassung (hier: wieder die ursprüngliche)
    ds.dateien.set(`${ROOT}/${FORMULAR('BS9')}`, MUSTER);
    await S().neuLaden();
    const o = S().offen!;
    expect(o.aenderungen).toEqual({});
    expect(o.verlauf.position).toBe(0);
    expect(o.verlauf.frueher).toHaveLength(1);
    expect(S().rueckgaengig()).toBeNull();
  });

  it('N2: voller Speicher beim Aktualisieren eines Entwurfs ist ein Fehler, kein „in den Eingaben“', async () => {
    await waehlen('BS9');
    await oeffnen('BS9');
    S().wertSetzen(memo(), 'Entwurf');
    await S().schliessen();
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      await expect(S().formularAendern(FORMULAR('BS9'), { '0:Memo1': 'Neu' })).rejects.toThrow('nicht lokal sichern');
    } finally {
      setItem.mockRestore();
    }
    expect(entwurfVon(S().projekt!, FORMULAR('BS9'))!.aenderungen).not.toHaveProperty('0:Memo1');
  });
});

describe('Web-Version: gleichnamige Dateien (M6)', () => {
  /** dieselbe Vorlage, anderer Inhalt */
  const anderes = async () => {
    const { mitAenderungen } = await import('./store');
    return mitAenderungen(MUSTER, { '0:Memo3': 'Projekt B' });
  };
  beforeEach(() => {
    useFormulare.setState({ ds: null });
    useDateiMerkmale.setState({ werte: {} });
  });

  it('Eingaben der ersten Datei stehen nicht in der zweiten – und sind in der ersten wieder da', async () => {
    await S().dateiOeffnen();
    S().wertSetzen(memo('Memo1'), 'Bauherrin A');
    await S().schliessen();
    datei.bytes = await anderes();
    await S().dateiOeffnen();
    expect(S().offen!.aenderungen).toEqual({});
    await S().schliessen();
    datei.bytes = MUSTER;
    await S().dateiOeffnen();
    expect(S().offen!.aenderungen).toEqual({ '0:Memo1': 'Bauherrin A' });
    expect(frage.titel).toEqual([]);
  });

  it('Eingaben aus früheren Versionen (nur unter dem Dateinamen) nur nach Rückfrage; ohne Antwort bleiben sie liegen', async () => {
    const alt = { 'datei|Bauantrag.frmsjf': { '0:Memo1': 'Von früher' } };
    localStorage.setItem('formulare:entwuerfe', JSON.stringify(alt));
    await S().dateiOeffnen();
    expect(frage.titel).toEqual(['Frühere Eingaben übernehmen?']);
    expect(S().offen!.aenderungen).toEqual({});
    expect(JSON.parse(localStorage.getItem('formulare:entwuerfe')!)).toEqual(alt);
    frage.antwort = 'uebernehmen';
    await S().dateiOeffnen();
    expect(S().offen!.aenderungen).toEqual({ '0:Memo1': 'Von früher' });
    expect(JSON.parse(localStorage.getItem('formulare:entwuerfe')!)).not.toHaveProperty(['datei|Bauantrag.frmsjf']);
  });

  it('Antragsmerkmale: gelten nicht für die gleichnamige andere Datei, folgen der eigenen nach dem Herunterladen', async () => {
    const merkmale = () => useDateiMerkmale.getState().werte;
    await S().dateiOeffnen();
    useDateiMerkmale.getState().setzen(dokSchluessel(S().offen!), 'Gebäudeklasse', '4');
    S().wertSetzen(memo('Memo1'), 'Bauherrin A');
    await S().speichern();
    const neu = dokSchluessel(S().offen!);
    expect(neu).not.toBe(`datei|Bauantrag.frmsjf|${abdruckVon(MUSTER)}`);
    expect(merkmale()[neu]).toEqual({ Gebäudeklasse: '4' });
    datei.bytes = await anderes();
    await S().dateiOeffnen();
    expect(merkmale()[dokSchluessel(S().offen!)]).toBeUndefined();
  });

  it('Antragsmerkmale aus früheren Versionen (nur unter dem Dateinamen) nur nach Rückfrage', async () => {
    const alt = 'datei|Bauantrag.frmsjf';
    useDateiMerkmale.getState().setzen(alt, 'Gebäudeklasse', '4');
    await S().dateiOeffnen();
    const k = dokSchluessel(S().offen!);
    expect(frage.titel).toEqual(['Frühere Antragsmerkmale übernehmen?']);
    expect(useDateiMerkmale.getState().werte).toEqual({ [alt]: { Gebäudeklasse: '4' } });
    frage.antwort = 'uebernehmen';
    await S().dateiOeffnen();
    expect(useDateiMerkmale.getState().werte).toEqual({ [k]: { Gebäudeklasse: '4' } });
  });
});

describe('Projektdatei (.oap)', () => {
  it('M7: Fläche ohne lesbare Zahl – der Wert der Projektdatei bleibt, die Meldung sagt es', async () => {
    ds.dateien.set(OAP('BS9'), oap('BS9', '', 640));
    await waehlen('BS9');
    await S().karteLaden();
    const { IN_PROJEKTKARTE } = await import('./projektdaten');
    const z = IN_PROJEKTKARTE.grundstuecksflaeche!;
    S().karteSetzen(z.gruppe, z.id, 'ca. 650 m²');
    S().karteSetzen(201, 40, 'Mustermann');
    await S().karteSpeichern();
    await warte();
    expect(metaIn('BS9').grundstueck.flaeche).toBe(640);
    expect(metaIn('BS9').bauherr.name).toBe('Mustermann');
    expect(S().meldung!.text).toContain('„ca. 650 m²“ ist keine Zahl');
    // geleert: auch dort weg
    S().karteSetzen(z.gruppe, z.id, '');
    await S().karteSpeichern();
    await warte();
    expect(metaIn('BS9').grundstueck.flaeche).toBeUndefined();
  });

  it('M9: nicht lesbar ist nicht „keine da“ – kein Stammdaten-Dialog, keine zweite Projektdatei', async () => {
    const gut = ds.dateien.get(OAP('BS9'))!;
    ds.dateien.set(OAP('BS9'), new Uint8Array([1, 2, 3]));
    await waehlen('BS9');
    expect(S().oapFehler).toBeTruthy();
    await S().stammdatenErfassen('Test');
    expect(S().stammdatenDialog).toBeNull();
    await expect(S().projektdateiAnlegen({ ...leereMeta(), projektcode: 'BS9-2' })).rejects.toThrow('nicht lesbar');
    // Projektdaten speichern: gespeichert, aber mit klarer Meldung statt Anlegen
    await S().karteLaden();
    S().karteSetzen(201, 40, 'Mustermann');
    await S().karteSpeichern();
    expect(S().stammdatenDialog).toBeNull();
    expect(S().meldung!.text).toContain('nicht in die Projektdatei übernommen');
    expect([...ds.dateien.keys()].filter((k) => k.endsWith('.oap'))).toHaveLength(2);
    // wieder lesbar
    ds.dateien.set(OAP('BS9'), gut);
    await S().oapLaden();
    expect(S().oapFehler).toBeNull();
    expect(S().oap).toMatchObject({ pfad: 'Planung/BS9.oap' });
  });

  it('M13: die PLZ der Projektdatei geht der hier gemerkten vor; eine hier geänderte gilt sofort und kommt in die Projektdatei', async () => {
    ds.dateien.set(OAP('BS9'), oap('BS9', '59494'));
    localStorage.setItem('formulare:projektkarten-zusatz', JSON.stringify({ [`karte|${ROOT}|BS9`]: { '301:9010': '59000' } }));
    await waehlen('BS9');
    await S().karteLaden();
    const plz = () => S().karte!.karte.eintraege.find((e) => e.id === 9010)!.text;
    expect(plz()).toBe('59494');
    S().karteSetzen(301, 9010, '59505');
    await S().karteSpeichern();
    await warte();
    expect(plz()).toBe('59505');
    expect(S().karte!.aenderungen).toEqual({});
    expect(metaIn('BS9').adresse.plz).toBe('59505');
    // in einer anderen App berichtigt
    ds.dateien.set(OAP('BS9'), oap('BS9', '59500'));
    await S().oapLaden();
    expect(plz()).toBe('59500');
    // ohne Projektdatei gilt die gemerkte
    ds.dateien.delete(OAP('BS9'));
    await waehlen('H24');
    await waehlen('BS9');
    await S().karteLaden();
    expect(plz()).toBe('59505');
  });
});
