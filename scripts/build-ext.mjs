import { resolve } from 'node:path';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const isWatch = process.argv.includes('--watch');

const scriptEntries = [
  { entry: 'src/background/index.ts', name: 'BlackwallBackground', fileName: 'background.js' },
  { entry: 'src/interceptor/index.ts', name: 'BlackwallInterceptor', fileName: 'interceptor.js' },
  { entry: 'src/content/index.ts', name: 'BlackwallContent', fileName: 'content.js' },
];

async function buildPages() {
  await build({
    configFile: resolve(root, 'vite.config.ts'),
  });
}

async function buildScripts() {
  for (const item of scriptEntries) {
    await build({
      configFile: false,
      root,
      resolve: {
        alias: {
          '@': resolve(root, 'src'),
        },
      },
      build: {
        outDir: 'dist',
        emptyOutDir: false,
        copyPublicDir: false,
        minify: !isWatch,
        sourcemap: isWatch ? 'inline' : false,
        watch: isWatch ? {} : null,
        lib: {
          entry: resolve(root, item.entry),
          name: item.name,
          formats: ['iife'],
          fileName: () => item.fileName,
        },
        rollupOptions: {
          output: {
            extend: true,
          },
        },
      },
    });
  }
}

async function main() {
  await buildPages();
  await buildScripts();
  console.log('[Blackwall] Extension build completed -> dist/');
}

main().catch((err) => {
  console.error('[Blackwall] Build failed:', err);
  process.exit(1);
});
