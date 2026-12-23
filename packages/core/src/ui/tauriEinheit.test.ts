// Wächter gegen Drift der Desktop-Hüllen (neben drift.test.ts): Fenster, Rechte, CSP, Updater, Befehlsliste, Port und
// Startdatei sind in allen Apps gleich. Was eine App braucht und die anderen nicht, steht mit Begründung in ABWEICHUNGEN –
// eine Ausnahme, die nicht mehr zutrifft, schlägt fehl.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_NAMEN } from '../appNamen';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const text = (...teile: string[]) => readFileSync(join(wurzel, ...teile), 'utf8').replace(/\r\n/g, '\n');
const APPS = readdirSync(join(wurzel, 'apps'), { withFileTypes: true })
  .filter((e) => e.isDirectory() && existsSync(join(wurzel, 'apps', e.name, 'src-tauri/tauri.conf.json')))
  .map((e) => e.name);

type Json = { [k: string]: unknown };
interface Abweichung {
  app: string;
  /** Pfad der Einstellung (`fenster.minWidth`), `csp`, `rechte` (zusätzliche) oder `rechtedatei` */
  was: string;
  wert: unknown;
  grund: string;
}

const WETTER = ['https://api.open-meteo.com', 'https://archive-api.open-meteo.com'];
const ABWEICHUNGEN: Abweichung[] = [
  { app: 'baurecht', was: 'app.windows.0.minWidth', wert: 1100, grund: 'Prüfansicht mit Paragrafen und Karte braucht mehr Breite' },
  { app: 'baurecht', was: 'app.windows.0.minHeight', wert: 680, grund: 'Prüfansicht mit Paragrafen und Karte braucht mehr Höhe' },
  { app: 'baurecht', was: 'bundle.windows.nsis.installerHooks', wert: undefined, grund: 'erst nach der Umbenennung der Programme entstanden – es gibt keine Installation unter altem Namen' },
  { app: 'ava', was: 'csp', wert: WETTER, grund: 'Wetter für das Bautagebuch (Open-Meteo)' },
  { app: 'suite', was: 'csp', wert: ['ipc:', 'http://ipc.localhost', ...WETTER], grund: 'Tabs und Fenster rufen Befehle über das ipc-Protokoll auf; Wetter von FABRIO' },
  {
    app: 'suite',
    was: 'rechte',
    wert: ['core:window:allow-set-focus', 'core:window:allow-unminimize', 'core:webview:allow-create-webview-window'],
    grund: 'Arkly löst Apps in eigene Fenster heraus und holt sie nach vorn',
  },
  { app: 'suite', was: 'rechtedatei', wert: 'fenster', grund: 'Rechte der herausgelösten App-Fenster (app-*), ohne Updates und Neustart' },
];
const abweichung = (app: string, was: string) => ABWEICHUNGEN.find((a) => a.app === app && a.was === was);

/** je App frei: Name, Version, Kennung, Beschreibung, Anfangsgröße des Fensters – Port und Updater prüft der Test eigens */
const FREI = new Set([
  'productName',
  'version',
  'identifier',
  'build.beforeBuildCommand',
  'build.devUrl',
  'app.windows.0.title',
  'app.windows.0.width',
  'app.windows.0.height',
  'app.security.csp',
  'bundle.shortDescription',
  'bundle.windows.wix.upgradeCode',
  'plugins.updater.endpoints.0',
]);

const sortiert = (x: readonly unknown[]) => x.map(String).sort();

/** Blätter eines JSON-Werts als „a.b.0“ → Wert */
function flach(x: unknown, pfad = ''): [string, unknown][] {
  if (typeof x !== 'object' || x === null) return [[pfad, x]];
  return Object.entries(x).flatMap(([k, v]) => flach(v, pfad ? `${pfad}.${k}` : k));
}
const richtlinien = (csp: string) =>
  new Map(
    csp.split(';').map((r) => {
      const [name, ...werte] = r.trim().split(/\s+/);
      return [name, werte] as const;
    }),
  );
const conf = (app: string) =>
  JSON.parse(text('apps', app, 'src-tauri/tauri.conf.json')) as {
    productName: string;
    build: Json;
    app: { security: { csp: string } };
    bundle: { windows: { wix: { upgradeCode: string } } };
    plugins: { updater: { endpoints: string[] } };
  };
/** Muster ist TERRIO: eine App ohne jede Abweichung */
const MUSTER = 'grz';

describe('Einheit der Tauri-Hüllen', () => {
  it('Ausnahmen sind begründet, das Muster hat keine', () => {
    for (const a of ABWEICHUNGEN) expect(a.grund.length, `${a.app} ${a.was}`).toBeGreaterThan(15);
    expect(ABWEICHUNGEN.filter((a) => a.app === MUSTER)).toEqual([]);
    expect(ABWEICHUNGEN.filter((a) => !APPS.includes(a.app))).toEqual([]);
  });

  it.each(APPS)('%s: tauri.conf.json wie in den anderen Apps', (app) => {
    const soll = new Map(flach(conf(MUSTER)).filter(([k]) => !FREI.has(k)));
    for (const a of ABWEICHUNGEN.filter((x) => x.app === app && x.was.includes('.'))) {
      expect(soll.get(a.was), `Ausnahme ohne Unterschied: ${a.was}`).not.toEqual(a.wert);
      if (a.wert === undefined) soll.delete(a.was);
      else soll.set(a.was, a.wert);
    }
    const ist = new Map(flach(conf(app)).filter(([k]) => !FREI.has(k)));
    expect(Object.fromEntries(ist)).toEqual(Object.fromEntries(soll));
    expect(ist.get('app.windows.0.dragDropEnabled')).toBe(false);
  });

  it.each(APPS)('%s: CSP-Grundgerüst, zusätzliche Adressen nur in connect-src', (app) => {
    const soll = richtlinien(conf(MUSTER).app.security.csp);
    const ist = richtlinien(conf(app).app.security.csp);
    const zusatz = (abweichung(app, 'csp')?.wert ?? []) as string[];
    expect(sortiert(ist.get('connect-src') ?? [])).toEqual(sortiert([...soll.get('connect-src')!, ...zusatz]));
    for (const m of [soll, ist]) m.delete('connect-src');
    expect(Object.fromEntries(ist)).toEqual(Object.fromEntries(soll));
  });

  it.each(APPS)('%s: Rechte (capabilities)', (app) => {
    const ordner = (a: string) => join(wurzel, 'apps', a, 'src-tauri/capabilities');
    const rechte = (a: string, datei = 'default') => JSON.parse(readFileSync(join(ordner(a), `${datei}.json`), 'utf8')) as { windows: string[]; permissions: unknown[] };
    const zusatz = (abweichung(app, 'rechte')?.wert ?? []) as string[];
    expect(rechte(app).windows).toEqual(['main']);
    expect(sortiert(rechte(app).permissions)).toEqual(sortiert([...rechte(MUSTER).permissions, ...zusatz]));
    const datei = abweichung(app, 'rechtedatei')?.wert as string | undefined;
    expect(sortiert(readdirSync(ordner(app)))).toEqual(sortiert(['default.json', ...(datei ? [`${datei}.json`] : [])]));
    // ein weiteres Fenster darf nie mehr als das Hauptfenster
    if (datei) expect(rechte(app, datei).permissions.filter((p) => !rechte(MUSTER).permissions.includes(p))).toEqual([]);
  });

  /** eigene Befehle einer Hülle: was in lib.rs hinter `gemeinsame_befehle![` steht */
  const eigeneBefehle = (app: string) => {
    const lib = text('apps', app, 'src-tauri/src/lib.rs');
    expect(lib, `${app}: eigene Befehlsliste statt gemeinsame_befehle!`).not.toContain('generate_handler!');
    const liste = /\.invoke_handler\(gemeinsame_befehle!\[([\s\S]*?)\]\)/.exec(lib);
    expect(liste, `${app}: invoke_handler(gemeinsame_befehle![…])`).not.toBeNull();
    return liste![1]
      .replace(/\/\/.*$/gm, '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  };

  it.each(APPS)('%s: gemeinsame Befehle über die Liste des Kerns, dieselben Plugins', (app) => {
    const gemeinsam = /generate_handler!\[([\s\S]*?)\$\(/
      .exec(text('packages/core/tauri/commands.rs'))![1]
      .split(',')
      .map((x) => x.trim());
    const eigene = eigeneBefehle(app);
    expect(
      eigene.filter((b, i) => gemeinsam.includes(b) || eigene.indexOf(b) !== i),
      'doppelt angemeldet',
    ).toEqual([]);
    const plugins = (a: string) => [...text('apps', a, 'src-tauri/src/lib.rs').matchAll(/\.plugin\((\w+)/g)].map((m) => m[1]);
    expect(plugins(app)).toEqual(plugins(MUSTER));
  });

  it('Arkly meldet die Befehle aller Apps an', () => {
    const rahmen = eigeneBefehle('suite');
    const fehlt = APPS.filter((a) => a !== 'suite').flatMap((a) =>
      eigeneBefehle(a)
        .filter((b) => !rahmen.includes(b))
        .map((b) => `${a}: ${b}`),
    );
    expect(fehlt).toEqual([]);
  });

  it('Name, Port und Updater passen zur App; upgradeCode je App ein eigener', () => {
    const codes = APPS.map((a) => conf(a).bundle.windows.wix.upgradeCode);
    expect(new Set(codes).size).toBe(APPS.length);
    const ports = APPS.map((app) => {
      const c = conf(app);
      expect(c.productName).toBe(APP_NAMEN[app as keyof typeof APP_NAMEN].name);
      expect(c.plugins.updater.endpoints[0]).toMatch(new RegExp(`/updater/${app}\\.json$`));
      const port = new RegExp(`viteApp\\('${app}', (\\d+)`).exec(text('apps', app, 'vite.config.ts'))?.[1];
      expect(c.build.devUrl, app).toBe(`http://localhost:${port}`);
      return port;
    });
    expect(new Set(ports).size).toBe(APPS.length);
  });

  it.each(APPS)('%s: Start über appStarten, Styles in fester Reihenfolge', (app) => {
    const main = text('apps', app, 'src/main.tsx');
    expect(main).toMatch(/^appStarten\(App[,)]/m);
    const importe = [...main.matchAll(/^import .*?'([^']+)';$/gm)].map((m) => m[1]);
    expect(importe[0]).toBe('./App');
    expect(importe.at(-1)).toBe('./styles.css');
    expect(importe).toContain('@core/ui/appStarten');
  });
});
