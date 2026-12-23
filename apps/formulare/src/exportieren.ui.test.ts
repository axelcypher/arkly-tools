// @vitest-environment happy-dom
/** PDF-Export: gleiche Zielnamen im Sammel-Export, Zeichen, die sich nicht drucken lassen */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VORGABE_EXPORT } from './antrag';
import { exportVorschlag, useAntrag } from './antragStore';
import { SpeicherDateisystem } from './dateisystem';
import { cp1252Schreiben } from './forma/cp1252';
import { useFormulare } from './store';

const frage = vi.hoisted(() => ({ antwort: null as string | null, gestellt: [] as { titel: string; text?: unknown }[] }));
vi.mock('@core/ui/Rueckfrage', async (original) => ({
  ...(await original<typeof import('@core/ui/Rueckfrage')>()),
  fragen: async (f: { titel: string; text?: unknown }) => {
    frage.gestellt.push(f);
    return frage.antwort;
  },
}));

const MUSTER = new Uint8Array(readFileSync(path.resolve(__dirname, '__fixtures__/muster.frmsjf')));
const PROJEKT = 'Z:/Projekte/BS9 Musterstraße 9';
let ds: SpeicherDateisystem;
const S = () => useFormulare.getState();
const pdfs = () => [...ds.dateien.keys()].filter((k) => k.endsWith('.pdf')).sort();
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

async function projekt(formulare: Record<string, Uint8Array>) {
  await S().projektWaehlen(null);
  localStorage.clear();
  frage.antwort = null;
  frage.gestellt = [];
  ds = new SpeicherDateisystem({ benutzer: 't.test', computer: 'HELEN', prozess: 4242 });
  for (const [name, bytes] of Object.entries(formulare)) ds.dateien.set(`C:/FORMA/BS9/${name}`, bytes);
  ds.dateien.set('C:/FORMA/BS9/sj_office.ini', cp1252Schreiben('[Allgemeines]\r\nText=BS9\r\n\r\n'));
  ds.ordner.add(`${PROJEKT}/TÖB/BAUA`);
  useFormulare.setState({ ds, projektordner: ['C:/FORMA'], ablageordner: ['Z:/Projekte'], ablage: [], projekte: [], ordnerWahl: {}, vorgabeAuswahl: ['*'], haupt: 'formular', meldung: null });
  useAntrag.setState({ einstellungen: { ...VORGABE_EXPORT }, projektdatei: null, fassungen: [], dateien: [], ueberschreibungen: {} });
  await S().projekteLaden();
  await S().projektWaehlen(S().projekte[0]);
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
}

describe('Alle Formulare exportieren (M10)', () => {
  beforeEach(() => projekt({ '001-Muster.frmsjf': MUSTER, '002-Muster.frmsjf': MUSTER, '003-Anderes.frmsjf': MUSTER }));

  it('zwei Formulare mit gleichem Zielnamen: das zweite ersetzt die eben erzeugte PDF nicht, sondern wird gemeldet', async () => {
    const [a, b] = ['BS9/001-Muster.frmsjf', 'BS9/002-Muster.frmsjf'].map((p) => exportVorschlag(p));
    expect(a).toEqual(b);
    await useAntrag.getState().alleExportieren();
    expect(pdfs()).toHaveLength(2);
    const m = S().meldung!;
    expect(m.art).toBe('fehler');
    expect(m.text).toContain('2 von 3');
    expect(m.text).toContain('gleicher Dateiname wie „');
    // noch einmal: „Ersetzen“ fragt nach den zwei vorhandenen, das doppelte bleibt gemeldet
    frage.antwort = 'ersetzen';
    await useAntrag.getState().alleExportieren();
    expect(frage.gestellt).toHaveLength(1);
    expect(S().meldung!.text).toContain('gleicher Dateiname wie „');
    expect(pdfs()).toHaveLength(2);
  });
});

describe('Zeichen außerhalb der Standardschriften (M8)', () => {
  const eintragen = async (wert: string) => {
    await projekt({ '001-Muster.frmsjf': MUSTER });
    await S().formularOeffnen(S().formulare[0]);
    S().wertSetzen(
      S()
        .offen!.felder.flat()
        .find((f) => f.name === 'Memo3')!,
      wert,
    );
  };
  const exportieren = () => useAntrag.getState().exportieren('BS9/001-Muster.frmsjf', exportVorschlag('BS9/001-Muster.frmsjf'), false);

  it('„Kovačević“ wird mit eingebetteter Schrift gedruckt – ohne Rückfrage', async () => {
    await eintragen('Kovačević');
    expect(await exportieren()).toBeTruthy();
    expect(frage.gestellt).toEqual([]);
    expect(text(ds.dateien.get(pdfs()[0])!)).toContain('/FontFile2');
  });

  it('nicht druckbar: der Export fragt vorher; Abbrechen legt nichts an, „Trotzdem“ schon; der Sammel-Export meldet es', async () => {
    await eintragen('王');
    expect(await exportieren()).toBeNull();
    expect(frage.gestellt).toMatchObject([{ titel: 'Zeichen lassen sich nicht drucken' }]);
    expect(String(frage.gestellt[0].text)).toContain('王');
    expect(pdfs()).toEqual([]);
    await useAntrag.getState().alleExportieren();
    expect(pdfs()).toEqual([]);
    expect(S().meldung!.text).toContain('Zeichen lassen sich nicht drucken');
    frage.antwort = 'trotzdem';
    expect(await exportieren()).toBeTruthy();
    expect(pdfs()).toHaveLength(1);
  });
});
