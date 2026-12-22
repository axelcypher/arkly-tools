import { useEffect, useMemo, useState } from 'react';
import { anzahl } from '@core/format';
import { vorschauUrl } from '../bilder';
import { entzerrung } from '../geo/ebene';
import type { Foto } from '../model';
import { fotosHinzufuegen } from '../projekt';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { FlaechenSpalte, Karte } from '@core/ui/Karte';
import { BenannteListe } from './BenannteListe';
import { ebeneHinzufuegen, mitEbene, mitFoto, useEntz } from '../store';

/** Linke Leiste: Fotos des Projekts und Ebenen des gewählten Fotos */
export function FotoLeiste() {
  const fotos = useEntz((s) => s.doc.fotos);
  const fotoId = useEntz((s) => s.fotoId);
  const foto = fotos.find((f) => f.id === fotoId) ?? null;

  return (
    <FlaechenSpalte>
      <Karte
        titel="Fotos"
        hoehe="inhalt"
        aktionen={
          <button className="small" onClick={() => void fotosHinzufuegen()} title="Fotos hinzufügen (JPEG, PNG, WebP)">
            <Symbol name="plus" /> Foto …
          </button>
        }
      >
        <ul className="list ef-fotos">
          {fotos.map((f) => (
            <FotoEintrag key={f.id} foto={f} aktiv={f.id === fotoId} />
          ))}
        </ul>
      </Karte>
      {foto && <EbenenListe foto={foto} />}
    </FlaechenSpalte>
  );
}

function FotoEintrag({ foto, aktiv }: { foto: Foto; aktiv: boolean }) {
  const daten = useEntz((s) => s.bilder[foto.id]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!daten) return;
    const u = vorschauUrl(daten, foto.mime);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [daten, foto.mime]);
  const loeschen = async () => {
    if (!(await bestaetigen(`Foto „${foto.name}“ entfernen?`, 'Das Foto wird mit allen Ebenen und Messungen entfernt.', 'Entfernen', true))) return;
    const s = useEntz.getState();
    const rest = s.doc.fotos.filter((f) => f.id !== foto.id);
    s.aendern((d) => ({ fotos: d.fotos.filter((f) => f.id !== foto.id) }), { aktion: 'Foto entfernt' });
    if (s.fotoId === foto.id) s.waehleFoto(rest[0]?.id ?? null);
  };
  return (
    <li className={aktiv ? 'active' : undefined}>
      <button
        type="button"
        className="list-btn"
        aria-current={aktiv || undefined}
        onClick={() => !aktiv && useEntz.getState().waehleFoto(foto.id)}
        onKeyDown={(e) => {
          if (e.key === 'Delete') void loeschen();
        }}
        title={`${foto.name} (${foto.breite} × ${foto.hoehe} px)`}
      >
        {url ? <img className="ef-vorschau" src={url} alt="" /> : <span className="ef-vorschau" />}
        <span className="list-btn-text">
          <span className="kuerzen">{foto.name}</span>
          <span className="kuerzen muted small-text">{anzahl(foto.ebenen.length, 'Ebene', 'Ebenen')}</span>
        </span>
      </button>
      <button className="icon small danger ef-entfernen" title={`Foto „${foto.name}“ entfernen (Entf)`} aria-label={`Foto ${foto.name} entfernen`} onClick={() => void loeschen()}>
        <Symbol name="muell" />
      </button>
    </li>
  );
}

function EbenenListe({ foto }: { foto: Foto }) {
  const ebeneId = useEntz((s) => s.ebeneId);
  const status = useMemo(() => new Map(foto.ebenen.map((e) => [e.id, entzerrung(foto, e).ok])), [foto]);
  const loeschen = async (id: string, name: string) => {
    if (foto.ebenen.length <= 1) return;
    if (!(await bestaetigen(`Ebene „${name}“ entfernen?`, 'Die Ebene wird mit ihren Messungen entfernt.', 'Entfernen', true))) return;
    const s = useEntz.getState();
    const rest = foto.ebenen.filter((e) => e.id !== id);
    s.aendern(
      mitFoto(foto.id, (f) => ({ ...f, ebenen: rest })),
      { aktion: 'Ebene entfernt' },
    );
    if (s.ebeneId === id) s.waehleEbene(rest[0].id);
  };
  return (
    <Karte
      titel="Ebenen"
      aktionen={
        <button className="small" onClick={() => ebeneHinzufuegen(foto.id)} title="Ebene hinzufügen – weitere Ebene in diesem Foto, z. B. die zweite Fassadenseite an einer Gebäudeecke">
          <Symbol name="plus" /> Ebene
        </button>
      }
    >
      <BenannteListe
        art="Ebene"
        zeilen={foto.ebenen.map((e) => {
          const text = status.get(e.id) ? 'entzerrbar' : 'Referenz unvollständig';
          return {
            id: e.id,
            name: e.name,
            aktiv: e.id === ebeneId,
            onWahl: () => useEntz.getState().waehleEbene(e.id),
            onName: (name) =>
              useEntz.getState().aendern(
                mitEbene(foto.id, e.id, (y) => ({ ...y, name })),
                { aktion: 'Ebene umbenannt' },
              ),
            onEntfernen: foto.ebenen.length > 1 ? () => void loeschen(e.id, e.name) : undefined,
            vorne: <span className={`statuspunkt ${status.get(e.id) ? 'ok' : 'offen'}`} role="img" aria-label={text} title={text} />,
            zusatz: e.messungen.length > 0 && anzahl(e.messungen.length, 'Messung', 'Messungen'),
          };
        })}
      />
      <p className="muted small-text">Jede Ebene ist eine ebene Fläche im Foto (Fassade, Wand, Boden, abfotografierter Plan) mit eigener Referenz und eigenen Messungen.</p>
    </Karte>
  );
}
