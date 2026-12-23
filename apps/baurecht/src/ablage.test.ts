/** Ablage des Rechtsstands: beschädigte Dateien */
import { expect, it, vi } from 'vitest';

const dateien = vi.hoisted(() => new Map<string, string>());
vi.mock('@core/platform/konfig', async (original) => ({ ...(await original<typeof import('@core/platform/konfig')>()), konfigOrt: async () => ({ ordner: '/k' }) }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (_befehl: string, a: { pfad: string; inhalt?: string }) => (a.inhalt === undefined ? (dateien.get(a.pfad) ?? null) : void dateien.set(a.pfad, a.inhalt)),
}));

const { konfigAblage } = await import('./ablage');

it('beschädigtes Verzeichnis gilt nicht als leer (es würde überschrieben), ein beschädigter Text wird neu geholt', async () => {
  dateien.set('/k/baurecht/recht/g/verzeichnis.json', '{"fassungen": [');
  dateien.set('/k/baurecht/recht/g/2026-01-01_abc.json', '{');
  await expect(konfigAblage.lesen('recht/g/verzeichnis')).rejects.toThrow(/verzeichnis\.json ist beschädigt und wird nicht überschrieben/);
  expect(await konfigAblage.lesen('recht/g/2026-01-01_abc')).toBeNull();
  expect(await konfigAblage.lesen('recht/neu/verzeichnis')).toBeNull();
});
