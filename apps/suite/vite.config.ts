import { viteApp } from '../../packages/core/vite.gemeinsam.ts';

export default viteApp('suite', 1480, {
  // die eingebetteten Web-Builds der Apps
  server: { watch: { ignored: ['**/public/apps/**'] } },
  // Tabs sind iframes: in Tests nicht laden (happy-dom schreibt dazu je Tab eine Meldung an seine eigene Konsole –
  // die erscheint trotzdem und bedeutet nichts)
  test: { environmentOptions: { happyDOM: { settings: { disableIframePageLoading: true } } } },
});
