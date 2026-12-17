/**
 * esbuild build orchestrator for the VS Code extension host and webview bundles.
 *
 * Each bundle has one responsibility:
 * - extension.js        Extension host (Node/CJS)
 * - plantuml.js         PlantUML engine (TeaVM + Graphviz wasm2js)
 * - plantumlPreview.js  PlantUML preview hydration/runtime
 * - mermaid.js          Mermaid engine
 * - mermaidPreview.js   Mermaid preview hydration/runtime
 * - exportWorker.js     Offscreen HTML export worker
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { ensureVizGlobalNoWasm } from './build-viz-nowasm.mjs';
import { checkBuiltBundles } from './check-bundle.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(repoRoot, 'dist');
const isWatch = process.argv.includes('--watch');

function copyPreviewCss() {
  const srcCss = path.join(repoRoot, 'src', 'webview', 'preview', 'preview.css');
  const destCss = path.join(distDir, 'preview.css');
  fs.mkdirSync(distDir, { recursive: true });
  fs.copyFileSync(srcCss, destCss);
}

/**
 * Resolves the generated pure-JS Viz bundle and stubs dead Node builtin branches in Emscripten glue.
 * @param {string} vizNowasmPath
 */
function createPlantUmlEnginePlugin(vizNowasmPath) {
  return {
    name: 'plantuml-nowasm-and-browser-stubs',
    setup(build) {
      build.onResolve({ filter: /^@internal\/viz-global-nowasm$/ }, () => ({
        path: vizNowasmPath,
      }));
      build.onResolve({ filter: /^(url|fs|path|module|crypto)$/ }, (args) => ({
        path: args.path,
        namespace: 'browser-node-stub',
      }));
      build.onLoad({ filter: /.*/, namespace: 'browser-node-stub' }, () => ({
        contents: 'module.exports = {};',
        loader: 'js',
      }));
    },
  };
}

function browserBundle(entryPoint, outfile, extraOptions = {}) {
  return {
    entryPoints: [path.join(repoRoot, ...entryPoint)],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: !isWatch,
    sourcemap: isWatch,
    outfile: path.join(distDir, outfile),
    ...extraOptions,
  };
}

async function run() {
  const vizNowasmPath = ensureVizGlobalNoWasm(repoRoot);
  fs.mkdirSync(distDir, { recursive: true });
  // Remove artifacts from the old combined preview.js / mermaidExport.js layout.
  for (const stale of ['preview.js', 'mermaidExport.js']) {
    fs.rmSync(path.join(distDir, stale), { force: true });
  }
  copyPreviewCss();

  const hostOptions = {
    entryPoints: [path.join(repoRoot, 'src', 'extension.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    minify: !isWatch,
    sourcemap: isWatch,
    outfile: path.join(distDir, 'extension.js'),
  };

  const plantumlEngineOptions = browserBundle(
    ['src', 'webview', 'plantuml', 'engineEntry.ts'],
    'plantuml.js',
    {
      // Preserve TeaVM & wasm2js identifiers/structure while keeping single-line compactness.
      minifyWhitespace: true,
      sourcemap: false,
      plugins: [createPlantUmlEnginePlugin(vizNowasmPath)],
    },
  );
  const plantumlPreviewOptions = browserBundle(
    ['src', 'webview', 'plantuml', 'previewEntry.ts'],
    'plantumlPreview.js',
  );
  const mermaidEngineOptions = browserBundle(
    ['src', 'webview', 'mermaid', 'engineEntry.ts'],
    'mermaid.js',
  );
  const mermaidPreviewOptions = browserBundle(
    ['src', 'webview', 'mermaid', 'previewEntry.ts'],
    'mermaidPreview.js',
  );
  const exportWorkerOptions = browserBundle(
    ['src', 'webview', 'export', 'workerEntry.ts'],
    'exportWorker.js',
  );

  const allOptions = [
    hostOptions,
    plantumlEngineOptions,
    plantumlPreviewOptions,
    mermaidEngineOptions,
    mermaidPreviewOptions,
    exportWorkerOptions,
  ];

  if (isWatch) {
    const contexts = await Promise.all(allOptions.map((options) => esbuild.context(options)));
    await Promise.all(contexts.map((context) => context.watch()));
    const cssPath = path.join(repoRoot, 'src', 'webview', 'preview', 'preview.css');
    fs.watch(cssPath, () => {
      try {
        copyPreviewCss();
      } catch (err) {
        console.error('Failed to copy preview.css:', err);
      }
    });
    console.log('Watching extension host, preview bundles, and preview.css...');
    return;
  }

  await Promise.all(allOptions.map((options) => esbuild.build(options)));
  const sizes = checkBuiltBundles(distDir);
  console.log(
    `Build succeeded: extension.js=${(sizes.extSize / 1024).toFixed(1)} KB, plantuml.js=${(sizes.plantumlJsSize / 1048576).toFixed(2)} MB, plantumlPreview.js=${(sizes.plantumlPreviewJsSize / 1024).toFixed(1)} KB, mermaid.js=${(sizes.mermaidJsSize / 1048576).toFixed(2)} MB, mermaidPreview.js=${(sizes.mermaidPreviewJsSize / 1024).toFixed(1)} KB, exportWorker.js=${(sizes.exportWorkerJsSize / 1024).toFixed(1)} KB, preview.css=${(sizes.previewCssSize / 1024).toFixed(1)} KB`,
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
