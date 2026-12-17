import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const outDir = path.resolve('dist');
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: {
    content: 'src/content.ts',
    background: 'src/background.ts',
    popup: 'src/popup.ts',
  },
  outdir: outDir,
  bundle: true,
  format: 'esm',
  target: ['chrome114'],
  sourcemap: false,
});

fs.copyFileSync('manifest.json', path.join(outDir, 'manifest.json'));
fs.copyFileSync('popup.html', path.join(outDir, 'popup.html'));
console.log('Built Chrome MV3 extension bundle in packages/extension/dist/');
