import { useState } from 'react';
import { AnsichtKarte } from '../AnsichtKarte';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import type { Beteiligter } from '../../avaDaten';
import { gewerkZweistellig } from '../../abrechnung/gewerk';
import { neueId } from '../../lv/modell';
import { useAva } from '../../store';
import { TextField } from '@core/ui/fields';
import { speichern } from './gemeinsam';

/** Beteiligte des Projekts: Bauherr, Planer, Firmen – mit Kontakt (für Protokolle, Mails, Mängelanzeigen) */
export function Beteiligte() {
  const projekt = useAva((s) => s.projekt)!;
  const liste = projekt.ava.beteiligte;
  const [neuerEintrag, setNeuerEintrag] = useState<string | null>(null);
  const setze = (id: string, patch: Partial<Beteiligter>) => void speichern((a) => ({ ...a, beteiligte: a.beteiligte.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));

  const uebernehmen = async () => {
    const neu: Beteiligter[] = [];
    const m = projekt.meta;
    const da = (firma?: string, name?: string) => [...liste, ...neu].some((b) => (firma && b.firma === firma) || (name && b.name === name));
    const bauherr = `${m.bauherr.vorname ?? ''} ${m.bauherr.name}`.trim();
    if (bauherr && !da(undefined, bauherr)) neu.push({ id: neueId('b'), rolle: 'Bauherr', name: bauherr, email: m.bauherr.kontakte.find((k) => k.art === 'email')?.wert, telefon: m.bauherr.kontakte.find((k) => k.art === 'telefon')?.wert });
    for (const b of m.beteiligte ?? []) if (!da(undefined, b.name)) neu.push({ id: neueId('b'), rolle: b.rolle, name: b.name, ...(b.kontakt.includes('@') ? { email: b.kontakt } : { telefon: b.kontakt }) });
    for (const g of projekt.kk?.kk.gewerke ?? []) {
      const a = g.gewerk ? projekt.ava.gewerke[g.gewerk] : undefined;
      const firma = a?.firma || g.auftragnehmer;
      if (firma && !da(firma)) neu.push({ id: neueId('b'), rolle: g.bezeichnung || 'Firma', firma, name: a?.ansprechpartner, email: a?.email, telefon: a?.telefon, gewerk: g.gewerk ?? undefined });
    }
    if (!neu.length) {
      await meldung('Nichts zu übernehmen', 'Bauherr, Beteiligte der Stammdaten und Auftragnehmer stehen schon in der Liste.');
      return;
    }
    await speichern((a) => ({ ...a, beteiligte: [...a.beteiligte, ...neu] }));
  };

  const werkzeuge = (
    <Werkzeugleiste
      name="Werkzeuge Beteiligte"
      teile={[
        {
          id: 'beteiligter',
          inhalt: (
            <button
              title="Beteiligten hinzufügen"
              onClick={() => {
                const id = neueId('b');
                setNeuerEintrag(id);
                void speichern((a) => ({ ...a, beteiligte: [...a.beteiligte, { id, rolle: '' }] }));
              }}
            >
              <Symbol name="plus" /> Beteiligter
            </button>
          ),
        },
      ]}
      mehr={() => [{ text: 'Aus Stammdaten und Gewerken übernehmen', titel: 'Bauherr und Beteiligte aus den Stammdaten, Auftragnehmer aus der Kostenkontrolle', aktion: () => void uebernehmen() }]}
    />
  );

  return (
    <AnsichtKarte titel="Beteiligte" leiste={werkzeuge}>
      <table className="summary-table text felder fest">
        <thead>
          <tr>
            <th>Rolle</th>
            <th>Firma</th>
            <th>Name</th>
            <th>E-Mail</th>
            <th>Telefon</th>
            <th>Gewerk</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {liste.map((b, i) => {
            const wer = [b.rolle, b.firma, b.name].filter(Boolean).join(' – ') || `Beteiligter ${i + 1}`;
            return (
            <tr key={b.id}>
              <td>
                <TextField value={b.rolle} onChange={(rolle) => setze(b.id, { rolle })} label={`Rolle ${wer}`} autoFocus={b.id === neuerEintrag} />
              </td>
              <td>
                <TextField value={b.firma ?? ''} onChange={(firma) => setze(b.id, { firma })} label={`Firma ${wer}`} />
              </td>
              <td>
                <TextField value={b.name ?? ''} onChange={(name) => setze(b.id, { name })} label={`Name ${wer}`} />
              </td>
              <td>
                <TextField value={b.email ?? ''} onChange={(email) => setze(b.id, { email })} label={`E-Mail ${wer}`} />
              </td>
              <td>
                <TextField value={b.telefon ?? ''} onChange={(telefon) => setze(b.id, { telefon })} label={`Telefon ${wer}`} />
              </td>
              <td>{b.gewerk ? gewerkZweistellig(b.gewerk) : ''}</td>
              <td>
                <button
                  className="small icon"
                  title="Beteiligten entfernen"
                  aria-label={`${wer} entfernen`}
                  onClick={async () => {
                    if (await bestaetigen('Beteiligten entfernen?', [b.rolle, b.firma, b.name].filter(Boolean).join(' – '), 'Entfernen', true)) await speichern((a) => ({ ...a, beteiligte: a.beteiligte.filter((x) => x.id !== b.id) }));
                  }}
                >
                  <Symbol name="schliessen" />
                </button>
              </td>
            </tr>
            );
          })}
          {!liste.length && (
            <tr>
              <td colSpan={7} className="muted">
                Noch keine Beteiligten – „Aus Stammdaten und Gewerken übernehmen“.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="feldraster">
        <label className="field">
          <span className="field-label">Rechnungen zahlt (E-Mail, Vorgabe für alle Gewerke)</span>
          <TextField value={projekt.ava.zahler ?? ''} onChange={(zahler) => void speichern((a) => ({ ...a, zahler: zahler || undefined }))} />
          <span className="field-hint">leer = E-Mail des Bauherrn aus den Stammdaten</span>
        </label>
      </div>
    </AnsichtKarte>
  );
}
