/**
 * Daten aktualisieren: Auto-Werte aus der Projektkarte in Formulare übernehmen – im offenen Formular (Dialog,
 * ungespeichert und rückgängig zu machen), in nicht geöffneten (Entwurf bzw. Datei mit Sperre) und nach dem
 * Speichern der Projektkarte für alle Unterlagen des Projekts (mit Rückfrage). Regeln siehe autofill.ts.
 */

import { create } from 'zustand';
import type { AutoWert, FormularZustand, Schritt } from './autofill';
import { aktualisierung, autoWerte, beimIgnorieren, nachUebernahme } from './autofill';
import { useAntrag } from './antragStore';
import { felderDerSeite } from './forma/felder';
import type { Feld } from './forma/felder';
import { parseFormular } from './forma/formular';
import type { Projektkarte } from './forma/projektkarte';
import type { FormularEintrag, Projekt } from './projekte';
import { autofillAnbindung, autoWerteVon, bearbeitungGesperrt, entwurfVon, formularDatei, karteMitAenderungen, nurAnsehen, sperrAnbindung, useFormulare, wertVon } from './store';
import { anzahl } from '@core/format';

/** Plan für ein Formular des Projekts */
export interface UnterlagenPlan {
  /** Projekt, aus dessen Projektkarte die Werte stammen – nur dort werden sie eingetragen */
  projekt: Projekt;
  eintrag: FormularEintrag;
  /** das gerade geöffnete Formular (Werte gehen als ungespeicherte Eingaben hinein) */
  offen: boolean;
  schritte: Schritt[];
  auto: Map<string, AutoWert>;
  wert: (f: Feld) => string;
}

interface AktualisierenZustand {
  /** Dialog „Daten aktualisieren“ für das offene Formular */
  dialog: boolean;
  /** Rückfrage nach geänderten Projektdaten: was in welchen Unterlagen aktualisiert würde */
  unterlagen: UnterlagenPlan[] | null;
  laeuft: boolean;
  dialogOeffnen: () => void;
  dialogSchliessen: () => void;
  unterlagenSchliessen: () => void;
}

export const useAktualisieren = create<AktualisierenZustand>((set) => ({
  dialog: false,
  unterlagen: null,
  laeuft: false,
  dialogOeffnen: () => set({ dialog: true }),
  dialogSchliessen: () => set({ dialog: false }),
  unterlagenSchliessen: () => set({ unterlagen: null }),
}));

const zustandVon = (pfad: string): FormularZustand | undefined => useAntrag.getState().projektdatei?.felder?.[formularDatei(pfad)];
const text = (w: string | boolean | undefined) => (typeof w === 'string' ? w : '');

/** Projektkarte des gewählten Projekts (mit ungespeicherten Änderungen) – liest sie bei Bedarf */
async function projektkarte(): Promise<Projektkarte | null> {
  const f = useFormulare.getState();
  if (!f.karte) await f.karteLaden();
  const k = useFormulare.getState().karte;
  return k ? karteMitAenderungen(k) : null;
}

/* ---------- offenes Formular ---------- */

/** Was „Daten aktualisieren“ im offenen Formular ändern würde; null, solange die Projektkarte nicht gelesen ist */
export function planOffen(): { schritte: Schritt[]; auto: Map<string, AutoWert> } | null {
  const { offen, karte } = useFormulare.getState();
  if (!offen) return null;
  const auto = autoWerteVon(offen, karte);
  if (!auto) return null;
  return { schritte: aktualisierung(auto, (f) => text(wertVon(offen, f)), zustandVon(offen.pfad)), auto };
}

/**
 * Gewählte Auto-Werte ins offene Formular übernehmen (ein Schritt im Verlauf) und den Zustand merken; false, wenn es
 * sich gerade nur ansehen lässt (dann bleibt auch der Zustand, wie er ist)
 */
export function uebernehmenOffen(schritte: Schritt[], auto: Map<string, AutoWert>, titel = 'Daten aktualisiert'): boolean {
  const { offen, werteSetzen } = useFormulare.getState();
  if (!offen || nurAnsehen(offen)) return false;
  const wert = (f: Feld) => text(wertVon(offen, f));
  const z = nachUebernahme(zustandVon(offen.pfad), schritte, auto, wert);
  if (schritte.length)
    werteSetzen(
      schritte.map((s) => ({ feld: s.feld, wert: s.neu })),
      `${titel} (${schritte.length})`,
    );
  void useAntrag.getState().zustaendeSetzen({ [formularDatei(offen.pfad)]: z });
  return true;
}

/** „Manuelle Überschreibungen ignorieren“ für das offene Formular umschalten: an = Auto-Werte, aus = Überschreibungen zurück */
export function ignorierenSetzen(an: boolean) {
  const { offen, karte, werteSetzen } = useFormulare.getState();
  if (!offen || nurAnsehen(offen)) return;
  const alt = zustandVon(offen.pfad);
  const auto = autoWerteVon(offen, karte) ?? new Map();
  const felder = new Map(offen.felder.flat().map((f) => [f.schluessel, f]));
  const werte = beimIgnorieren(alt, an, auto).flatMap(({ schluessel, wert }) => {
    const feld = felder.get(schluessel);
    return feld && text(wertVon(offen, feld)) !== wert ? [{ feld, wert }] : [];
  });
  if (werte.length) werteSetzen(werte, an ? 'Manuelle Überschreibungen ignoriert' : 'Manuelle Überschreibungen wiederhergestellt');
  const z: FormularZustand = { felder: { ...alt?.felder } };
  if (an) z.ignorieren = true;
  void useAntrag.getState().zustaendeSetzen({ [formularDatei(offen.pfad)]: z });
}

export const ignoriert = (pfad: string) => !!zustandVon(pfad)?.ignorieren;

/* ---------- nicht geöffnete Formulare ---------- */

/** Plan für ein Formular des Projekts (geöffnet oder nicht); `alt` = Projektkarte vor einer Änderung */
export async function planFuer(eintrag: FormularEintrag, pk: Projektkarte, alt?: Projektkarte): Promise<UnterlagenPlan | null> {
  const s = useFormulare.getState();
  const { ds, projekt, offen } = s;
  if (!ds || !projekt) return null;
  const zustand = zustandVon(eintrag.pfad);
  if (offen && offen.projekt === projekt && offen.pfad === eintrag.pfad) {
    const auto = autoWerte(offen.formular, offen.felder, pk);
    const wert = (f: Feld) => text(wertVon(offen, f));
    const alteAuto = alt ? autoWerte(offen.formular, offen.felder, alt) : undefined;
    return { projekt, eintrag, offen: true, schritte: aktualisierung(auto, wert, zustand, alteAuto), auto, wert };
  }
  const bytes = await ds.lies(projekt.root, eintrag.pfad);
  if (!bytes) return null;
  const formular = parseFormular(bytes);
  const felder = formular.seiten.map((seite, i) => felderDerSeite(seite, i));
  const auto = autoWerte(formular, felder, pk);
  if (!auto.size) return { projekt, eintrag, offen: false, schritte: [], auto, wert: () => '' };
  const entwurf = entwurfVon(projekt, eintrag.pfad)?.aenderungen ?? {};
  const wert = (f: Feld) => text(f.schluessel in entwurf ? entwurf[f.schluessel] : f.original);
  const alteAuto = alt ? autoWerte(formular, felder, alt) : undefined;
  return { projekt, eintrag, offen: false, schritte: aktualisierung(auto, wert, zustand, alteAuto), auto, wert };
}

/** Vorgewählte Schritte eines Plans ausführen; liefert eine kurze Beschreibung des Ergebnisses */
export async function planAusfuehren(p: UnterlagenPlan): Promise<string> {
  // Werte aus dem Projekt des Plans – nie in ein inzwischen geöffnetes anderes
  const passt = () => useFormulare.getState().projekt === p.projekt;
  if (!passt()) return `${p.eintrag.name}: inzwischen ist ein anderes Projekt offen – nicht aktualisiert`;
  const wahl = p.schritte.filter((s) => s.vorgewaehlt);
  const bleiben = p.schritte.length - wahl.length;
  const rest = bleiben ? `, ${anzahl(bleiben, 'von Hand bzw. anders ausgefülltes Feld bleibt', 'von Hand bzw. anders ausgefüllte Felder bleiben')}` : '';
  const felder = anzahl(wahl.length, 'Feld', 'Felder');
  // geöffnet oder nicht, wie es jetzt ist (seit dem Plan kann es geöffnet oder geschlossen worden sein)
  const { offen } = useFormulare.getState();
  if (offen && offen.projekt === p.projekt && offen.pfad === p.eintrag.pfad) {
    if (!uebernehmenOffen(wahl, p.auto)) return `${p.eintrag.name}: ${bearbeitungGesperrt(offen) ? 'gesperrt' : 'anderswo geöffnet'} – nicht aktualisiert`;
    return `${p.eintrag.name}: ${felder} eingetragen (noch nicht gespeichert)${rest}`;
  }
  const z = nachUebernahme(zustandVon(p.eintrag.pfad), wahl, p.auto, p.wert);
  if (!wahl.length) {
    await useAntrag.getState().zustaendeSetzen({ [formularDatei(p.eintrag.pfad)]: z });
    return `${p.eintrag.name}: nichts zu aktualisieren${rest}`;
  }
  const ergebnis = await useFormulare.getState().formularAendern(p.eintrag.pfad, Object.fromEntries(wahl.map((s) => [s.feld.schluessel, s.neu])));
  if (ergebnis === 'gesperrt') return `${p.eintrag.name}: anderswo geöffnet – nicht aktualisiert`;
  if (ergebnis === 'nurLesen') return `${p.eintrag.name}: lässt sich nicht verlustfrei schreiben – nicht aktualisiert`;
  if (ergebnis === 'eingereicht') return `${p.eintrag.name}: Antrag eingereicht und gesperrt – nicht aktualisiert`;
  if (passt())
    await useAntrag.getState().zustaendeSetzen({ [formularDatei(p.eintrag.pfad)]: z });
  return `${p.eintrag.name}: ${felder} aktualisiert${ergebnis === 'entwurf' ? ' (in den ungespeicherten Eingaben)' : ''}${rest}`;
}

/** „Daten aktualisieren“ für ein Formular aus dem Kontextmenü: geöffnet → Dialog, sonst gleich ausführen */
export async function formularAktualisieren(eintrag: FormularEintrag) {
  const s = useFormulare.getState();
  const sperre = sperrAnbindung.antrag(s.projekt);
  if (sperre) return s.setMeldung({ art: 'info', text: sperre });
  if (s.offen?.projekt === s.projekt && s.offen?.pfad === eintrag.pfad) {
    if (!s.karte) await s.karteLaden();
    useAktualisieren.getState().dialogOeffnen();
    return;
  }
  try {
    const pk = await projektkarte();
    if (!pk) return;
    // während des Lesens ein anderes Projekt gewählt: die Projektkarte gehört nicht mehr dazu
    if (useFormulare.getState().projekt !== s.projekt) return;
    const p = await planFuer(eintrag, pk);
    if (!p) return;
    if (!p.auto.size) return s.setMeldung({ art: 'info', text: `${eintrag.name}: keine Felder aus den Projektdaten.` });
    const text = await planAusfuehren(p);
    useFormulare.getState().setMeldung({ art: 'ok', text: `${text}.` });
    useFormulare.getState().ordnerNeuLesen();
    void useAntrag.getState().aktualisieren();
  } catch (e) {
    useFormulare.getState().setMeldung({ art: 'fehler', text: `${eintrag.name} nicht aktualisiert: ${e instanceof Error ? e.message : String(e)}` });
  }
}

/* ---------- nach dem Speichern der Projektkarte ---------- */

/** Nach geänderten Projektdaten: Pläne für alle Formulare des Projekts – gibt es etwas zu tun, fragt die App nach */
export async function nachKarteGespeichert(alt: Projektkarte, neu: Projektkarte, projekt: Projekt) {
  const passt = () => useFormulare.getState().projekt === projekt;
  // inzwischen ein anderes Projekt gewählt: Seine Formulare bekommen diese Werte nicht
  if (!passt()) return;
  const { formulare } = useFormulare.getState();
  // eingereichter Antrag: die Formulare bleiben, wie sie eingereicht wurden
  if (sperrAnbindung.antrag(projekt)) return;
  const plaene: UnterlagenPlan[] = [];
  for (const f of formulare) {
    try {
      const p = await planFuer(f, neu, alt);
      if (!passt()) return;
      if (p && p.schritte.length) plaene.push(p);
    } catch {
      // unlesbares Formular: übergehen
    }
  }
  if (plaene.some((p) => p.schritte.some((s) => s.vorgewaehlt))) useAktualisieren.setState({ unterlagen: plaene });
}

/** Die Unterlagen aus der Rückfrage aktualisieren */
export async function unterlagenAktualisieren() {
  const plaene = useAktualisieren.getState().unterlagen ?? [];
  useAktualisieren.setState({ laeuft: true });
  const ergebnisse: string[] = [];
  let gescheitert = 0;
  for (const p of plaene) {
    try {
      ergebnisse.push(await planAusfuehren(p));
    } catch (e) {
      gescheitert++;
      ergebnisse.push(`${p.eintrag.name} nicht aktualisiert: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  useAktualisieren.setState({ laeuft: false, unterlagen: null });
  useFormulare.getState().setMeldung({
    art: gescheitert ? 'fehler' : 'ok',
    text: `${!gescheitert ? 'Unterlagen aktualisiert' : gescheitert < plaene.length ? 'Unterlagen nur zum Teil aktualisiert' : 'Unterlagen nicht aktualisiert'} – ${ergebnisse.join('; ')}.`,
  });
  useFormulare.getState().ordnerNeuLesen();
  void useAntrag.getState().aktualisieren();
}

autofillAnbindung.karteGespeichert = (alt, neu, projekt) => void nachKarteGespeichert(alt, neu, projekt);

// Vorschau und Rückfrage gelten für das Projekt, für das sie entstanden sind
useFormulare.subscribe((s, vorher) => {
  if (s.projekt !== vorher.projekt) useAktualisieren.setState({ unterlagen: null, dialog: false });
});
