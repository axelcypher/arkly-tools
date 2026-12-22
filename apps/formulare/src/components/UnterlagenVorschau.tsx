import type { SyntheticEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import { useEscSchliessen } from '@core/ui/Dialog';
import type { AblageOrdner } from '../ablage';
import { dateiArt } from '../ablage';
import { antragsNameFehler, BEREIT_TEXT, bereitschaft, istHilfsdatei } from '../antrag';
import { aktiveFassung, antragSperre, antragsOrdner, artVonFassung, dateienVon, dokumentZu, namensschemaVon, projektCodes, reihenfolgeBueroVon, useAntrag, wechselLaeuft, zeilenFassung } from '../antragStore';
import type { Eintrag } from '../dateisystem';
import { oeffnePfad } from '../dateisystem';
import { pdfOeffnen, pdfSchliessen } from '@core/platform/pdfjs';
import { useFormulare } from '../store';
import { Leerzustand } from '@core/ui/Leerzustand';
import { ListenEintrag } from '@core/ui/ListenEintrag';
import { Symbol } from '@core/ui/Symbol';
import { ZOOM_BREITE, ZOOM_STUFEN, ZoomWahl, zoomSchritt } from '@core/ui/ZoomWahl';
import { verbinde } from '@core/platform/pfade';

/** Reihenfolge der Antragsunterlagen: zuerst die Dokumente des Antragsumfangs in ihrer Reihenfolge, dann der Rest */
export function unterlagenReihenfolge(dateien: Eintrag[], umfangDateien: string[]): Eintrag[] {
  const nurDateien = dateien.filter((d) => !d.ordner && !istHilfsdatei(d.pfad));
  const rang = (d: Eintrag) => {
    const i = umfangDateien.findIndex((n) => n.toLowerCase() === d.pfad.toLowerCase());
    return i < 0 ? umfangDateien.length : i;
  };
  return nurDateien.sort((a, b) => rang(a) - rang(b) || a.pfad.localeCompare(b.pfad, 'de', { numeric: true, sensitivity: 'base' }));
}

/**
 * Alle Antragsunterlagen (Ordner der aktiven Fassung) groß ansehen und durchblättern: ‹ › bzw. ← → oder Bild↑/↓
 * wechseln das Dokument, − + und die Auswahl zoomen (0 = Seitenbreite), Esc schließt. PDFs werden ganz gezeigt
 * (alle Seiten), Bilder ebenso; andere Dateien lassen sich im Programm öffnen. „Bereit“ lässt sich hier setzen.
 */
export function UnterlagenVorschau({ ablage, start, onClose }: { ablage: AblageOrdner; start?: string; onClose: () => void }) {
  const projekt = useFormulare((s) => s.projekt)!;
  const ds = useFormulare((s) => s.ds);
  useFormulare((s) => s.oap);
  const dateien = useAntrag((s) => s.dokumente);
  const roh = useAntrag((s) => s.dateien);
  const fassung = useAntrag((s) => aktiveFassung(s, projekt));
  const ordner = useAntrag((s) => antragsOrdner(s, projekt));
  const bereitJeFassung = useAntrag((s) => s.projektdatei?.bereit);
  const gesperrt = useAntrag((s) => !!antragSperre(s, projekt));
  const wechsel = useAntrag((s) => !!wechselLaeuft(s, projekt));
  // Fassung der gezeigten Liste – „bereit“ gilt nur für sie
  const listeFassung = useAntrag((s) => zeilenFassung(s, projekt));
  const basis = verbinde(ablage.root, ablage.pfad);
  // Reihenfolge des Antragsumfangs – die Pläne eines Plansatzes an seiner Stelle
  const liste = useMemo(() => unterlagenReihenfolge(roh, dateien.flatMap(dateienVon)), [roh, dateien]);
  // gemerkt ist die Datei, nicht nur ihre Stelle: Kommt beim Neulesen des Ordners eine dazu oder fällt eine weg, bleibt
  // dasselbe Dokument vorn (sonst gälte „Bereit“ plötzlich für ein anderes). Gibt es sie nicht mehr: die an ihrer Stelle
  const [gewaehlt, setGewaehlt] = useState(() => ({ pfad: start ?? liste[0]?.pfad, stelle: Math.max(0, start ? liste.findIndex((d) => d.pfad === start) : 0) }));
  const gefunden = liste.findIndex((d) => d.pfad === gewaehlt.pfad);
  const index = gefunden >= 0 ? gefunden : Math.max(0, Math.min(gewaehlt.stelle, liste.length - 1));
  const setIndex = (i: number) => setGewaehlt({ pfad: liste[i]?.pfad, stelle: i });
  // die Stelle mitführen, falls die Datei später wegfällt
  useEffect(() => {
    if (gefunden >= 0 && gefunden !== gewaehlt.stelle) setGewaehlt({ pfad: gewaehlt.pfad, stelle: gefunden });
  }, [gefunden, gewaehlt]);
  const [zoom, setZoom] = useState(ZOOM_BREITE);
  // Maßstab, mit dem „Seitenbreite“ gerade zeigt – von dort aus geht es mit − und + weiter
  const [ist, setIst] = useState(1);
  const [bytes, setBytes] = useState<{ pfad: string; daten: Uint8Array } | null>(null);
  const [fehler, setFehler] = useState('');
  useEscSchliessen(onClose);

  const aktuell = liste[index];
  const art = aktuell ? dateiArt(aktuell.pfad) : 'sonst';
  const schema = useFormulare(namensschemaVon);
  const reihenfolgeBuero = useFormulare(reihenfolgeBueroVon);
  const artFassung = useAntrag((s) => artVonFassung(s, projekt, fassung));
  const fehlerName = aktuell ? antragsNameFehler(aktuell.pfad, { codes: projektCodes(projekt), art: artFassung, reihenfolge: schema.reihenfolge, schema, reihenfolgeBuero }) : null;
  const zustand = aktuell
    ? bereitschaft(
        aktuell,
        bereitJeFassung?.[fassung]?.find((b) => b.datei.toLowerCase() === aktuell.pfad.toLowerCase()),
        fehlerName,
      )
    : 'offen';
  const dok = aktuell ? dokumentZu(dateien, aktuell.pfad) : undefined;

  // Datei lesen (nur PDFs und Bilder werden gezeigt)
  useEffect(() => {
    setFehler('');
    if (!ds || !aktuell || (art !== 'pdf' && art !== 'bild')) return setBytes(null);
    let aktiv = true;
    ds.lies(basis, `${ordner}/${aktuell.pfad}`)
      .then((d) => {
        if (!aktiv) return;
        setBytes(d ? { pfad: aktuell.pfad, daten: d } : null);
        if (!d) setFehler(`${aktuell.pfad} ist nicht mehr da – inzwischen verschoben oder gelöscht?`);
      })
      .catch((e: unknown) => aktiv && setFehler(e instanceof Error ? e.message : String(e)));
    return () => {
      aktiv = false;
    };
  }, [ds, basis, ordner, aktuell?.pfad, aktuell?.geaendert, aktuell?.groesse, art]); // eslint-disable-line react-hooks/exhaustive-deps

  const blaettern = (d: number) => setIndex(Math.max(0, Math.min(liste.length - 1, index + d)));
  const zoomen = (richtung: 1 | -1) => setZoom((z) => zoomSchritt(z, richtung, ZOOM_STUFEN, ist));
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') blaettern(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') blaettern(-1);
      else if (e.key === '+' || e.key === '=') zoomen(1);
      else if (e.key === '-') zoomen(-1);
      else if (e.key === '0') setZoom(ZOOM_BREITE);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  });

  // per Portal an <body>: die Navigation, in der die Ansicht „Antrag“ steht, ist ein Container (Containerabfrage) –
  // in manchen Browsern wäre position: fixed sonst auf sie beschränkt
  return createPortal(
    // Klasse „modal“: Startfokus, Fokusfang und Fokusrückgabe wie bei allen Dialogen (dialoge.ts)
    <div className="vs-ebene modal" role="dialog" aria-modal="true" aria-label="Antragsunterlagen ansehen">
      <header className="vs-leiste">
        <strong className="vs-titel">
          Antragsunterlagen <span className="muted">{ordner}</span>
        </strong>
        <span className="vs-blaettern">
          <button onClick={() => blaettern(-1)} disabled={index <= 0} title="Vorheriges Dokument (←, Bild↑)" aria-label="Vorheriges Dokument">
            <Symbol name="pfeilLinks" />
          </button>
          <span className="vs-zaehler" aria-live="polite">
            {liste.length ? `${index + 1} / ${liste.length}` : '0 / 0'}
          </span>
          <button onClick={() => blaettern(1)} disabled={index >= liste.length - 1} title="Nächstes Dokument (→, Bild↓)" aria-label="Nächstes Dokument">
            <Symbol name="pfeilRechts" />
          </button>
        </span>
        <ZoomWahl zoom={zoom} onZoom={setZoom} ist={ist} />
        <span className="tb-spacer" />
        {aktuell && (
          <>
            <button
              className={`vs-bereit ${zustand}`}
              aria-pressed={zustand === 'bereit'}
              disabled={!!fehlerName || gesperrt || wechsel}
              title={
                gesperrt
                  ? 'Der Antrag ist eingereicht und gesperrt – „bereit“ bleibt, wie es ist'
                  : wechsel
                    ? 'Der Antrag wird gerade geöffnet – gleich wieder möglich'
                    : fehlerName
                      ? `${BEREIT_TEXT.name}: ${fehlerName}`
                      : BEREIT_TEXT[zustand]
              }
              onClick={() => void useAntrag.getState().bereitUmschalten(aktuell.pfad, { fassung: listeFassung })}
            >
              {zustand === 'bereit' ? (
                <>
                  <Symbol name="haken" /> Bereit
                </>
              ) : (
                'Als bereit markieren'
              )}
            </button>
            <button title="Mit dem zugehörigen Programm öffnen" onClick={() => void oeffnePfad(verbinde(basis, `${ordner}/${aktuell.pfad}`)).catch(() => undefined)}>
              <Symbol name="extern" /> Mit Programm öffnen
            </button>
          </>
        )}
        {/* Startfokus (dialoge.ts fokussiert [autofocus]) – als Attribut, nicht über React-autoFocus: das fokussierte vor dem
            Merken der Rücksprungstelle, und der Fokus käme danach nicht zurück */}
        <button className="primary" ref={startFokus} onClick={onClose} title="Schließen (Esc)">
          Schließen
        </button>
      </header>
      <div className="vs-koerper">
        <nav className="vs-liste" aria-label="Dokumente">
          <ul className="list">
            {liste.map((d, i) => (
              <ListenEintrag key={d.pfad} aktiv={i === index} onWahl={() => setIndex(i)} title={d.pfad}>
                {d.pfad}
              </ListenEintrag>
            ))}
          </ul>
        </nav>
        <main className="vs-flaeche">
          {!aktuell && <Leerzustand titel="Noch keine Dokumente">Im Ordner {ordner} liegt noch nichts.</Leerzustand>}
          {aktuell && (
            <p className="vs-name">
              {aktuell.pfad}
              {dok && <span className="muted"> · {dok.eintrag.titel}</span>}
            </p>
          )}
          {fehler && <p className="warning">{fehler}</p>}
          {aktuell && art === 'pdf' && bytes?.pfad === aktuell.pfad && <PdfSeiten key={aktuell.pfad} daten={bytes.daten} zoom={zoom} onMassstab={setIst} />}
          {aktuell && art === 'bild' && bytes?.pfad === aktuell.pfad && <BildSeite daten={bytes.daten} zoom={zoom} name={aktuell.pfad} onMassstab={setIst} />}
          {aktuell && art !== 'pdf' && art !== 'bild' && <Leerzustand titel="Keine Vorschau für diese Datei">„Mit Programm öffnen“ zeigt sie im zugehörigen Programm.</Leerzustand>}
        </main>
      </div>
    </div>,
    document.body,
  );
}

/** Startfokus eines Dialogs festlegen (ausgewertet von dialoge.ts) */
const startFokus = (el: HTMLElement | null) => el?.setAttribute('autofocus', '');

/** Breite der Fläche verfolgen (für „Seitenbreite“) */
function useBreite() {
  const ref = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setBreite(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBreite(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, breite };
}

function PdfSeiten({ daten, zoom, onMassstab }: { daten: Uint8Array; zoom: number; onMassstab: (massstab: number) => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [seitenBreite, setSeitenBreite] = useState(595);
  const [fehler, setFehler] = useState('');
  const { ref, breite } = useBreite();
  useEffect(() => {
    let d: PDFDocumentProxy | null = null;
    let aus = false;
    pdfOeffnen(daten)
      .then(async (x) => {
        d = x;
        if (aus) return void pdfSchliessen(x);
        setSeitenBreite((await x.getPage(1)).getViewport({ scale: 1 }).width);
        setDoc(x);
      })
      .catch((e: unknown) => !aus && setFehler(e instanceof Error ? e.message : String(e)));
    return () => {
      aus = true;
      if (d) void pdfSchliessen(d);
    };
  }, [daten]);
  const massstab = zoom > 0 ? zoom : breite > 0 ? Math.max(0.3, (breite - 32) / seitenBreite) : 1;
  useEffect(() => onMassstab(massstab), [massstab, onMassstab]);
  return (
    <div className="vs-pdf" ref={ref}>
      {fehler && <p className="warning">Die PDF lässt sich nicht anzeigen: {fehler}</p>}
      {!doc && !fehler && <p className="muted">PDF wird gelesen …</p>}
      {doc && Array.from({ length: doc.numPages }, (_, i) => <PdfSeite key={i} doc={doc} nr={i + 1} massstab={massstab} />)}
    </div>
  );
}

function PdfSeite({ doc, nr, massstab }: { doc: PDFDocumentProxy; nr: number; massstab: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let aufgabe: { cancel: () => void } | null = null;
    let aus = false;
    void doc.getPage(nr).then((seite) => {
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      if (aus || !el || !ctx) return;
      const v = seite.getViewport({ scale: massstab * (window.devicePixelRatio || 1) });
      el.width = v.width;
      el.height = v.height;
      el.style.width = `${v.width / (window.devicePixelRatio || 1)}px`;
      const r = seite.render({ canvasContext: ctx, viewport: v, canvas: el } as Parameters<typeof seite.render>[0]);
      aufgabe = r;
      r.promise.catch(() => undefined);
    });
    return () => {
      aus = true;
      aufgabe?.cancel();
    };
  }, [doc, nr, massstab]);
  return <canvas ref={canvas} className="vs-seite" aria-label={`Seite ${nr}`} />;
}

function BildSeite({ daten, zoom, name, onMassstab }: { daten: Uint8Array; zoom: number; name: string; onMassstab: (massstab: number) => void }) {
  const url = useMemo(() => (typeof URL.createObjectURL === 'function' ? URL.createObjectURL(new Blob([daten as BlobPart])) : ''), [daten]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const [natur, setNatur] = useState(0);
  const geladen = (e: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, clientWidth } = e.currentTarget;
    setNatur(naturalWidth);
    onMassstab(zoom || (naturalWidth && clientWidth ? clientWidth / naturalWidth : 1));
  };
  return (
    <div className="vs-bild">
      {url && <img src={url} alt={name} onLoad={geladen} style={zoom && natur ? { width: `${natur * zoom}px`, maxWidth: 'none' } : { width: '100%' }} />}
    </div>
  );
}
