import { useEffect, useState } from 'react';
import { APP_NAMEN } from '@core/appNamen';
import { isTauri } from '@core/platform/files';
import { logger } from '@core/platform/log';
import { dateiname, relativ, verbinde } from '@core/platform/pfade';
import { projektdateiSchreiben } from '@core/platform/projektordner';
import { dateiOeffnenHoeren, vorDemSchliessen } from '@core/platform/rahmen';
import { LogDialog } from '@core/ui/LogDialog';
import { ProjektEinstieg, ProjektWahl } from '@core/ui/ProjektWahl';
import { meldung } from '@core/ui/Rueckfrage';
import { useProjektApp } from '@core/ui/useProjektApp';
import { TitleBar } from '@core/ui/TitleBar';
import { AppLeiste } from './components/AppLeiste';
import { Flaeche } from '@core/ui/Karte';
import { Navigation } from './components/Navigation';
import { Uebersicht } from './components/Uebersicht';
import { Kostengruppen } from './components/Kostengruppen';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { RechnungenAnsicht } from './components/abrechnung/RechnungenAnsicht';
import { Eingang } from './components/abrechnung/Eingang';
import { fabrioSeiteAnmelden } from './components/Einstellungen';
import { Bautagebuch } from './components/bauleitung/Bautagebuch';
import { Protokolle } from './components/bauleitung/Protokolle';
import { Maengel } from './components/bauleitung/Maengel';
import { Notizen } from './components/bauleitung/Notizen';
import { Beteiligte } from './components/bauleitung/Beteiligte';
import { Mailverlauf } from './components/bauleitung/Mailverlauf';
import { bueroEinrichten } from './buero';
import { lvAusAtlas, lvDialog, lvSpeichernMitMeldung, lvWeiter, LV_UNGESPEICHERT, useLvUngespeichert } from './lvBefehle';
import { ausstehendesSchreibenAbwarten, lvGeaendert, schreibend, useAva } from './store';
import { LvDialoge } from './components/lv/LvDialoge';
import { GaebExportHost } from './components/lv/Gaeb';
import { ExcelExportHost } from './components/lv/ExcelExport';

const log = logger('app');

export function App() {
  const projekt = useAva((s) => s.projekt);
  const lv = useAva((s) => s.lv);
  const ansicht = useAva((s) => s.ansicht);
  const busy = useAva((s) => s.busy);
  const [logOffen, setLogOffen] = useState(false);
  const [projekteOffen, setProjekteOffen] = useState(() => isTauri());
  // begonnene Eingabe im Feld zählt bei offenem LV mit – sonst fragte Arkly beim Schließen nicht, solange der Cursor im
  // Feld steht, und die Eingabe ginge verloren (vorDemSchliessen übernimmt sie nur in den Speicher)
  const dirty = useLvUngespeichert();
  const name = projekt ? `${projekt.meta.projektcode ? `${projekt.meta.projektcode} ` : ''}${projekt.name}${lv ? ` – ${lv.datei.name}` : ''}` : 'Kein Projekt';

  // Seite „FABRIO“ im zentralen Einstellungsdialog
  useEffect(() => fabrioSeiteAnmelden(), []);

  // LV-Dateien aus dem Projektbrowser von ATLAS (Rahmen-App)
  useEffect(() => dateiOeffnenHoeren((ordner, datei) => void lvAusAtlas(ordner, datei).then((ok) => ok && setProjekteOffen(false))), []);

  useEffect(() => {
    // Entwicklung: erfundenes Projekt im Speicher (Adresse mit ?demo)
    if (import.meta.env.DEV && !isTauri() && new URLSearchParams(location.search).has('demo')) {
      void import('./demo').then((d) => d.demoLaden());
      return;
    }
    void useAva.getState().einstellungenLaden();
    void bueroEinrichten();
  }, []);

  const gewerkOffen = !!projekt && !projekteOffen;
  useProjektApp({
    app: APP_NAMEN.ava.name,
    name,
    geaendert: lvGeaendert(lv),
    kuerzel: {
      oeffnen: busy ? undefined : () => setProjekteOffen(true),
      speichern: lv ? () => void lvSpeichernMitMeldung() : undefined,
      drucken: lv && gewerkOffen ? () => lvDialog('druck') : undefined,
      rueckgaengig: () => useAva.getState().lvRueckgaengig(),
      wiederholen: () => useAva.getState().lvWiederholen(),
    },
  });

  // von außen geänderte Dateien übernehmen: beim Zurückkommen ins Fenster
  useEffect(() => {
    const zurueck = () => {
      if (document.visibilityState !== 'hidden' && useAva.getState().projekt) void useAva.getState().neuLaden();
    };
    window.addEventListener('focus', zurueck);
    return () => window.removeEventListener('focus', zurueck);
  }, []);

  // Arkly (Schließen, Andocken, Herauslösen, Update-Neustart): laufende Eingabe übernehmen und laufendes Schreiben
  // der Projektdatei, Kostenkontrolle bzw. des LV abwarten
  // (Rückgabe false = ein Schreiben ist gescheitert; Arkly fragt dann nach, statt still zu schließen). Ungespeicherte
  // LV-Änderungen (auch eine begonnene Eingabe im Feld) meldet die TitleBar als dirty – Arkly fragt vorher
  // „Änderungen speichern?“ (onSpeichern)
  useEffect(() => vorDemSchliessen(ausstehendesSchreibenAbwarten), []);

  const inhalt = () => {
    switch (ansicht.art) {
      case 'uebersicht':
        return <Uebersicht />;
      case 'kostengruppen':
        return <Kostengruppen />;
      case 'gewerk':
        return <GewerkAnsicht key={ansicht.gewerk} gewerk={ansicht.gewerk} tab={ansicht.tab} />;
      case 'rechnungen':
        return <RechnungenAnsicht />;
      case 'eingang':
        return <Eingang />;
      case 'bautagebuch':
        return <Bautagebuch />;
      case 'protokolle':
        return <Protokolle />;
      case 'maengel':
        return <Maengel />;
      case 'notizen':
        return <Notizen />;
      case 'beteiligte':
        return <Beteiligte />;
      case 'mails':
        return <Mailverlauf />;
    }
  };

  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.ava.name}
        name={name}
        dirty={dirty}
        ungespeichert={LV_UNGESPEICHERT}
        onOpenLog={() => setLogOffen(true)}
        onProjekte={() => setProjekteOffen(true)}
        zeichenflaeche={false}
        onSpeichern={() => lvSpeichernMitMeldung()}
      />
      <AppLeiste onProjekte={() => setProjekteOffen(true)} projektwahlOffen={!gewerkOffen} />
      {projekt ? (
        <Flaeche className="ava-flaeche">
          <Navigation
            onStammdaten={async (meta, neuerName) => {
              try {
                await schreibend(projektdateiSchreiben(useAva.getState().fs.projektordner, projekt.ordner, projekt.oap, (roh) => ({ ...roh, name: neuerName, meta })));
                useAva.getState().setMeta(meta, neuerName);
              } catch (e) {
                await meldung('Stammdaten nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben.', e);
              }
            }}
          />
          {/* die Ansicht steht als Karte(n) auf der Fläche (docs/design.md „Fläche und Karten“) */}
          {inhalt()}
        </Flaeche>
      ) : (
        <ProjektEinstieg
          app="ava"
          als="main"
          text={
            isTauri()
              ? 'Projektordner des Büros öffnen: FABRIO liest Gewerkeordner, LV-Dateien, Kostenkontrolle und Rechnungen daraus.'
              : 'Die App arbeitet mit den Projektordnern des Büros (Gewerkeordner, LV-Dateien, Kostenkontrolle, Rechnungen) und braucht dafür die Desktop-App – im Browser gibt es keinen Ordnerzugriff.'
          }
          onProjekte={isTauri() ? () => setProjekteOffen(true) : undefined}
        />
      )}
      {projekteOffen && isTauri() && (
        <ProjektWahl
          app={APP_NAMEN.ava.name}
          nurOrdner
          offeneDatei={projekt ? verbinde(projekt.ordner, projekt.oap) : null}
          onGewaehlt={async (g) => {
            if (!(await lvWeiter())) return false;
            try {
              await useAva.getState().projektOeffnen({ ordner: g.ordner, oap: relativ(g.ordner, g.datei) ?? dateiname(g.datei), name: g.project.name, meta: g.project.meta });
              setProjekteOffen(false);
            } catch (e) {
              log.error('Projekt nicht lesbar', e);
              await meldung('Projekt ließ sich nicht öffnen', 'Der Projektordner ließ sich nicht lesen.', e);
              return false;
            }
          }}
          onSchliessen={() => setProjekteOffen(false)}
        />
      )}
      {logOffen && <LogDialog onClose={() => setLogOffen(false)} />}
      <LvDialoge />
      <GaebExportHost />
      <ExcelExportHost />
    </div>
  );
}
