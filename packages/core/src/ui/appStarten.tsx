import { StrictMode } from 'react';
import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { isTauri } from '../platform/files';
import { installLogging } from '../platform/log';
import { themeAnwenden } from '../platform/theme';
import { ErrorBoundary } from './Absturz';
import './base.css';

/**
 * Start jeder App (main.tsx): Protokoll, Farbschema, Absturzschutz und die Oberfläche in `#root`. `vorher` läuft
 * unmittelbar vor dem ersten Zeichnen (z. B. ein Haken vor dem Schließen).
 *
 * Reihenfolge der Importe in main.tsx: zuerst `./App`, dann diese Datei, zuletzt `./styles.css` – die Grund-Styles
 * (base.css) stehen so nach denen der Bausteine und vor denen der App.
 */
export function appStarten(App: ComponentType, vorher?: () => void): void {
  installLogging({ version: __APP_VERSION__, desktop: isTauri(), userAgent: navigator.userAgent });
  // Farbschema vor dem ersten Zeichnen setzen (kein helles Aufblitzen)
  themeAnwenden();
  vorher?.();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}
