import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Страница программы: https://gdemojno.com/newyear/ (сборка — npm run site, результат в dist-site)
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig({
  root: 'site',
  base: '/newyear/',
  plugins: [{ name: 'version', transformIndexHtml: (html) => html.replaceAll('%VERSION%', version) }],
  build: { target: 'es2022', outDir: '../dist-site', emptyOutDir: true },
});
