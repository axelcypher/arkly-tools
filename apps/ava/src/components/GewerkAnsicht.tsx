import { useEffect, useState } from 'react';
import { meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { gewerkZweistellig } from '../abrechnung/gewerk';
import { vollerPfad } from '../dateien';
import type { LvDatei } from '../projekt';
import { aktuelleLvs } from '../projekt';
import type { GewerkTab } from '../store';
import { gewerkOrdner, useAva } from '../store';
import { lvAusGaeb, lvDialog, lvNeuAnlegen, lvWechseln } from '../lvBefehle';
import { LvEditor, lvNeuNummerieren } from './lv/LvEditor';
import { Angebote } from './lv/Angebote';
import { AuftragAnsicht } from './lv/Auftrag';
import { RechnungenAnsicht } from './abrechnung/RechnungenAnsicht';
import { AufmassAnsicht } from './abrechnung/Aufmass';
import { Dateiliste } from './Dateiliste';
import { Leerzustand } from '@core/ui/Leerzustand';
import { MenueKnopf, type MenuePunkt } from '@core/ui/Menue';
import { AnsichtKarte, GewerkRahmenKontext, type GewerkRahmen } from './AnsichtKarte';

/** `kurz`: Beschriftung bei schmalem Fenster; `kopf`: der LV-Kopf (Auswahl, Neues LV, LV-Befehle, Speichern) gehört dazu */
const TABS: { id: GewerkTab; text: string; kurz: string; title: string; lv?: boolean; kopf?: boolean }[] = [
  { id: 'lv', text: 'Leistungsverzeichnis', kurz: 'LV', title: 'Gliederung, Positionen, Texte, Mengen', lv: true, kopf: true },
  { id: 'angebote', text: 'Angebote und Preisspiegel', kurz: 'Angebote', title: 'Bieter, Preise erfassen, Preisspiegel, Rangfolge, Vergabe', lv: true, kopf: true },
  { id: 'auftrag', text: 'Auftrag und Nachträge', kurz: 'Auftrag', title: 'Vergabe, Auftragssumme, Nachträge, Übernahme in die Kostenkontrolle', kopf: true },
  { id: 'aufmass', text: 'Aufmaß und Abrechnung', kurz: 'Aufmaß', title: 'Mengenermittlung fürs LV, Aufmaß je Position und Abrechnungsstand, Mengenvergleich', lv: true, kopf: true },
  { id: 'rechnungen', text: 'Rechnungen', kurz: 'Rechnungen', title: 'Rechnungen dieses Gewerks aus allen Quellen, neue Rechnung prüfen' },
  { id: 'dateien', text: 'Dateien und Korrespondenz', kurz: 'Dateien', title: 'Auftrag, Nachträge, Schriftverkehr, Mails' },
];

export function GewerkAnsicht({ gewerk, tab }: { gewerk: string; tab: GewerkTab }) {
  const projekt = useAva((s) => s.projekt)!;
  const lv = useAva((s) => s.lv);
  const g = gewerkOrdner(projekt, gewerk);
  const lvs = g ? g.lvs : [];
  const aktuelle = g ? aktuelleLvs(g) : [];
  const [fehler, setFehler] = useState<string | null>(null);
  const blatt = projekt.kk?.kk.gewerke.find((x) => x.gewerk === gewerk);
  const name = g?.name || blatt?.bezeichnung || '';

  // beim Betreten das aktuellste LV öffnen
  useEffect(() => {
    if (lv?.gewerk === gewerk || !aktuelle.length) return;
    void useAva
      .getState()
      .lvOeffnen(gewerk, aktuelle[0])
      .then(() => setFehler(null))
      .catch((e) => setFehler(`${aktuelle[0].name}: ${e instanceof Error ? e.message : String(e)}`));
  }, [gewerk, aktuelle.length]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Auswahl im LV-Kopf: bleibt auf dem aktuellen Tab; ein abgebrochener Wechsel lässt die Fehlermeldung stehen */
  const wechsle = async (d: LvDatei) => {
    const r = await lvWechseln(gewerk, d, tab);
    if (r.art !== 'abgebrochen') setFehler(r.art === 'fehler' ? r.text : null);
  };

  const offenesLv = lv?.gewerk === gewerk ? lv : null;
  const t = TABS.find((x) => x.id === tab) ?? TABS[0];
  /**
   * Tab wechseln. Jede Ansicht bringt ihre eigene Karte mit (samt Tabs im Kopf), die Karte wird also neu eingehängt –
   * der Fokus geht deshalb auf den neuen Tab, sonst landete er nach Klick, Enter oder Leertaste im Leeren
   */
  const zeigeTab = (id: GewerkTab) => {
    useAva.getState().setAnsicht({ art: 'gewerk', gewerk, tab: id });
    requestAnimationFrame(() => document.getElementById(`ava-tab-${id}`)?.focus());
  };

  /** Befehle für das offene LV – im Menü „LV“ und im Kontextmenü der LV-Liste; Anlegen, Export und Drucken stehen unter „Datei“ */
  const lvBefehle = (): MenuePunkt[] =>
    offenesLv
      ? [
          { text: 'LV-Eigenschaften …', titel: 'Bezeichnung, Termine, Vergabeart, Projekt, Auftraggeber (Deckblatt), OZ-Maske, Umsatzsteuer', aktion: () => lvDialog('kopf') },
          { text: 'Neu nummerieren …', titel: 'Ordnungszahlen nach der OZ-Maske neu vergeben', aktion: () => void lvNeuNummerieren() },
        ]
      : [];

  /** Tabs mit ←/→, Pos1 und Ende wechseln (Fokus wandert mit) */
  const tabTasten = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((x) => x.id === t.id);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (n === null) return;
    e.preventDefault();
    const ziel = TABS[(n + TABS.length) % TABS.length];
    zeigeTab(ziel.id);
  };

  const angaben = [blatt?.auftragnehmer && `Auftragnehmer: ${blatt.auftragnehmer}`, g ? g.pfad : 'Kein Gewerkeordner im Projekt'].filter(Boolean).join(' · ');
  const rahmen: GewerkRahmen = {
    titel: (
      <>
        <span className="ava-kennung">{gewerkZweistellig(gewerk)}</span> {name}
      </>
    ),
    aktionen: t.kopf ? (
      <div className="ava-lv-wahl">
        {lvs.length > 0 && (
          <select
            value={offenesLv?.datei.pfad ?? ''}
            onChange={(e) => void wechsle(lvs.find((l) => l.pfad === e.target.value)!)}
            title={offenesLv ? `${offenesLv.datei.pfad} – ${offenesLv.format === 'aslv' ? 'LV-Datei (.aslv)' : 'eigene LV-Datei (.oalv)'}` : 'LV-Datei dieses Gewerks'}
            aria-label="LV-Datei"
          >
            {!offenesLv && <option value="">LV öffnen …</option>}
            {lvs.map((l) => (
              <option key={l.pfad} value={l.pfad}>
                {l.name}
                {l.archiv ? ' (Archiv)' : ''}
              </option>
            ))}
          </select>
        )}
        {offenesLv?.datei.archiv && (
          <span className="marke" title="Diese LV-Datei liegt in einem Archivordner">
            Archiv
          </span>
        )}
        <MenueKnopf
          title={offenesLv ? 'Befehle für das LV: Eigenschaften, neu nummerieren, Vorlagetexte' : 'Vorlagetexte des Büros'}
          punkte={() => [
            ...lvBefehle(),
            { text: 'Vorlagetexte …', titel: 'Vorlagetexte des Büros ansehen und bearbeiten: Positionen, Vorbemerkungen, Hinweise und ihre Gruppen', aktion: () => lvDialog('vorlagen') },
          ]}
        >
          LV
        </MenueKnopf>
      </div>
    ) : undefined,
    tabs: (
      <div className="ava-tabs">
        <div className="segment" role="tablist" aria-label="Bereiche des Gewerks" onKeyDown={tabTasten}>
          {TABS.map((x) => (
            <button
              key={x.id}
              id={`ava-tab-${x.id}`}
              role="tab"
              aria-label={x.text.includes(x.kurz) ? x.text : `${x.text} (${x.kurz})`}
              aria-selected={x.id === t.id}
              aria-controls="ava-gewerk-inhalt"
              tabIndex={x.id === t.id ? 0 : -1}
              className={x.id === t.id ? 'active' : ''}
              title={`${x.text}: ${x.title}`}
              onClick={() => zeigeTab(x.id)}
            >
              <span className="lang">{x.text}</span>
              <span className="kurz" aria-hidden="true">
                {x.kurz}
              </span>
            </button>
          ))}
        </div>
        <span className="muted small-text ava-gewerk-angaben kuerzen" title={angaben}>
          {angaben}
        </span>
        {g && (
          <button className="ava-link" title="Ordner des Gewerks öffnen" aria-label="Ordner öffnen" onClick={() => void useAva.getState().fs.oeffnen(vollerPfad(projekt.ordner, g.pfad)).catch((e) => meldung('Ordner ließ sich nicht öffnen', g.pfad, e))}>
            <Symbol name="ordnerOffen" /> <span className="ava-ordner-text">Ordner öffnen</span>
          </button>
        )}
      </div>
    ),
    fehler,
    panelId: 'ava-gewerk-inhalt',
    tabId: `ava-tab-${t.id}`,
  };

  return (
    <GewerkRahmenKontext.Provider value={rahmen}>
      {t.lv && !offenesLv ? (
        <AnsichtKarte>
          <Leerzustand
            titel={lvs.length ? 'Kein LV geöffnet' : 'Noch kein Leistungsverzeichnis'}
            knoepfe={
              <>
                <button className="primary" onClick={() => void lvNeuAnlegen(gewerk)}>
                  Neues LV anlegen …
                </button>
                <button onClick={() => void lvAusGaeb(gewerk)}>LV aus GAEB-Datei …</button>
              </>
            }
          >
            {lvs.length ? 'Ein LV dieses Gewerks in der Auswahl „LV-Datei“ wählen oder ein neues anlegen.' : 'In diesem Gewerk gibt es noch kein Leistungsverzeichnis.'}
          </Leerzustand>
        </AnsichtKarte>
      ) : t.id === 'lv' ? (
        <LvEditor lvBefehle={lvBefehle} />
      ) : t.id === 'angebote' ? (
        <Angebote />
      ) : t.id === 'auftrag' ? (
        <AuftragAnsicht gewerk={gewerk} />
      ) : t.id === 'aufmass' ? (
        <AufmassAnsicht />
      ) : t.id === 'rechnungen' ? (
        <RechnungenAnsicht gewerk={gewerk} />
      ) : (
        <Dateiliste gewerk={gewerk} />
      )}
    </GewerkRahmenKontext.Provider>
  );
}
