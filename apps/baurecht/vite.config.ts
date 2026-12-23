import { fileURLToPath } from 'node:url';
import { viteApp } from '../../packages/core/vite.gemeinsam.ts';

// dazu das Regelpaket (packages/baurecht-regeln) als Quelltext
export default viteApp('baurecht', 1500, {
  resolve: { alias: { '@regeln': fileURLToPath(new URL('../../packages/baurecht-regeln', import.meta.url)) } },
  server: { fs: { allow: ['../..'] } },
});
