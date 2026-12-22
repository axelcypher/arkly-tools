import type { ReactNode } from 'react';
import { DruckKopf } from '@core/ui/DruckKopf';
import { Druckansicht } from '@core/ui/Druckansicht';
import type { Lv } from '../lv/modell';
import { useAva } from '../store';

/** Druckansicht des Projekts (gemeinsame Hülle); `zusatz` steht im Dateinamen der PDF hinter dem Projekt */
export function Druck({ titel, zusatz, onClose, hoch, children, optionen }: { titel: string; zusatz: string; onClose: () => void; hoch?: boolean; children: ReactNode; optionen?: ReactNode }) {
  const projekt = useAva((s) => s.projekt);
  const projektName = projekt ? `${projekt.meta.projektcode} ${projekt.name}`.trim() : '';
  return (
    <Druckansicht titel={titel} onClose={onClose} hoch={hoch} dateiname={{ projektName, zusatz }} optionen={optionen}>
      {children}
    </Druckansicht>
  );
}

/** gemeinsamer Druckkopf mit dem LV darunter */
export function LvDruckKopf({ titel, lv }: { titel: string; lv: Lv }) {
  const projekt = useAva((s) => s.projekt)!;
  return (
    <DruckKopf
      titel={titel}
      project={projekt}
      zusatz={
        <p className="ava-druck-lv">
          Leistungsverzeichnis: {lv.kopf.bezeichnung}
          {lv.kopf.nummer ? ` (LV-Nr. ${lv.kopf.nummer})` : ''}
        </p>
      }
    />
  );
}
