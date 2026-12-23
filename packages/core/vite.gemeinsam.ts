import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import type { ViteUserConfig } from 'vitest/config';

/**
 * Vite- und Testkonfiguration aller Apps (apps/<app>/vite.config.ts): `app` ist der Ordner unter apps/ und zugleich der
 * Name des Testprojekts (der Release-Lauf testet je App danach), `port` der feste Port der Entwicklung – derselbe steht
 * als devUrl in tauri.conf.json, HMR läuft auf dem nächsten. `zusatz` ergänzt, was nur diese App braucht.
 */
export function viteApp(app: string, port: number, zusatz: ViteUserConfig = {}): ViteUserConfig {
  const { version } = JSON.parse(readFileSync(new URL(`../../apps/${app}/package.json`, import.meta.url), 'utf8')) as { version: string };
  // Tauri erwartet einen festen Port und setzt TAURI_ENV_* Variablen beim Build.
  const host = process.env.TAURI_DEV_HOST;
  const gemeinsam: ViteUserConfig = {
    plugins: [react()],
    // gemeinsamer Unterbau (packages/core) als Quelltext
    resolve: { alias: { '@core': fileURLToPath(new URL('./src', import.meta.url)) } },
    // relative Pfade, damit der Web-Build auch in Unterverzeichnissen läuft
    base: './',
    clearScreen: false,
    server: {
      port,
      strictPort: true,
      host: host || false,
      hmr: host ? { protocol: 'ws', host, port: port + 1 } : undefined,
      watch: { ignored: ['**/src-tauri/**'] },
    },
    envPrefix: ['VITE_', 'TAURI_ENV_'],
    define: { __APP_VERSION__: JSON.stringify(version) },
    build: {
      // WebView2 (Windows) ist immergrün; pdf.js benötigt eine aktuelle Engine
      target: 'es2022',
      // ExcelJS, pdf.js und web-ifc werden nur bei Bedarf nachgeladen
      chunkSizeWarningLimit: 4000,
      sourcemap: !!process.env.TAURI_ENV_DEBUG,
    },
    test: { name: app, environment: 'node', include: ['src/**/*.test.ts'] },
  };
  return mergeConfig(gemeinsam, zusatz) as ViteUserConfig;
}
