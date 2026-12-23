import { lvDialog, useLvDialog } from '../../lvBefehle';
import { useAva } from '../../store';
import { LvKopfDialog } from './LvKopfDialog';
import { LvPdfDialog } from './LvPdfDialog';
import { Textbibliothek } from './Textbibliothek';

/** Dialoge zum LV, einmal je Fenster (App.tsx) – geöffnet mit `lvDialog(…)` aus „Datei“, „LV ▾“ und dem Kontextmenü */
export function LvDialoge() {
  const offen = useLvDialog((s) => s.offen);
  const lvOffen = useAva((s) => !!s.projekt && !!s.lv);
  const zu = () => lvDialog(null);
  if (offen === 'vorlagen') return <Textbibliothek onClose={zu} />;
  if (!lvOffen) return null;
  return offen === 'kopf' ? <LvKopfDialog onClose={zu} /> : offen === 'druck' ? <LvPdfDialog onClose={zu} /> : null;
}
