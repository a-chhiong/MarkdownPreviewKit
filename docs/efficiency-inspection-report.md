# Markdown Preview Kit — Efficiency & Architecture Inspection Report

**Target:** `markdown-preview-kit` (`v0.2.1`)  
**Scope:** Extension host, Markdown-it pipeline, live preview hydrator, include resolution/watching, and offscreen HTML export worker.

---

## 1. Executive Summary

`MarkdownPreviewKit` is cleanly structured with strong separation of concerns, strict TypeScript compiler enforcement (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` in [`tsconfig.json`](../tsconfig.json)), automated Strict-CSP and bundle-size gates, and morphdom-safe preview hydration.

The largest runtime efficiency opportunities sit in two places:
1. **HTML export batching**, which currently boots the offscreen `WebviewPanel` and parses multi-megabyte bundles twice for mixed PlantUML + Mermaid documents.
2. **Per-update / per-fence overhead** in `hydrateElement()` and the `markdown-it` fence pipeline, where cheap early-exit checks can avoid repeated base64 decoding, JSON parsing, configuration lookups, and synchronous `fs.realpathSync` syscalls.

---

## 2. Architectural Strengths to Preserve

| Area | Implementation | Why It Works Well |
| :--- | :--- | :--- |
| **Bundle Isolation & Security Gates** | [`scripts/build.mjs`](../scripts/build.mjs), [`scripts/check-bundle.mjs`](../scripts/check-bundle.mjs) | Keeps `mermaidExport.js` (up to `6 MiB` limit) out of `preview.js` (`9.5 MiB` limit), and enforces post-build Strict-CSP (`eval`, `new Function`, `WebAssembly`, CDN URLs) and authored DOM-sink checks (`innerHTML`, `fetch`). |
| **Morphdom-Safe Hydration & Anti-Jank** | [`src/preview/hydrator.ts`](../src/preview/hydrator.ts), [`src/preview/renderQueue.ts`](../src/preview/renderQueue.ts) | Combines `WeakMap` per-element state, a 100-entry `LruCache`, `preserveStageHeight()` across re-renders, and a single-concurrency `RenderQueue` that coalesces rapid edits and scopes `globalThis.PLANTUML_FILE_LOADER`. |
| **Deduplicated File Watchers** | [`src/plantuml/includeWatcher.ts`](../src/plantuml/includeWatcher.ts) | `IncludeWatcherManager` ref-counts `FileSystemWatcher` handles across open documents (`watchersByPath`), debounces refreshes (`200ms`), and disposes unused watchers cleanly. |
| **SVG Sanitization & Workspace Confinement** | [`src/preview/svgSanitizer.ts`](../src/preview/svgSanitizer.ts), [`src/plantuml/includeResolver.ts`](../src/plantuml/includeResolver.ts) | Uses `DOMParser` (`image/svg+xml`) + iterative tree sanitization without `innerHTML`, and confines `!include*` resolution via `fs.realpathSync` with depth (`8`) and byte (`512 KiB`) caps. |

---

## 3. Prioritized Findings & Recommendations

### P1 (High Impact): Double Export-Worker Boot & Unconditional `mermaidExport.js` Load
- **Location:** [`src/export/exportCommand.ts#L250-L305`](../src/export/exportCommand.ts#L250-L305), [`src/export/plantumlBatchRenderer.ts#L150-L319`](../src/export/plantumlBatchRenderer.ts#L150-L319)
- **Observation:**
  - When a Markdown document contains both PlantUML and Mermaid blocks, `exportMarkdownHtml()` awaits `batchRenderer.render(...)` and then immediately awaits `batchRenderer.renderMermaid(...)`.
  - Each call to `runWorker()` creates and disposes a separate `WebviewPanel` and calls `buildExportWorkerHtml()` with **both** `previewJsUri` and `mermaidJsUri` (`L308-L309`), even when exporting PlantUML-only or Mermaid-only documents.
- **Impact:** Mixed documents pay panel creation, `preview.js` + `mermaidExport.js` script parsing/initialization, and teardown costs twice; PlantUML-only exports unnecessarily parse `mermaidExport.js`.
- **Recommendation:**
  1. Add a combined `renderAll(plantumlBlocks, mermaidBlocks, options)` method on `PlantUmlBatchRenderer` so a single `WebviewPanel` processes both batches sequentially before disposing.
  2. Omit `<script src="${mermaidJsUri}">` from `buildExportWorkerHtml()` whenever `mermaidBlocks.length === 0`.

---

### P2 (Medium Impact): Missing Fast-Path in `hydrateElement()` for Unchanged Diagrams
- **Location:** [`src/preview/hydrator.ts#L126-L155`](../src/preview/hydrator.ts#L126-L155)
- **Observation:**
  - On every `vscode.markdown.updateContent` event, `hydrateAll()` visits every `.puml-preview` element and executes `decodeUtf8Base64(encodedSource)`, `parseIncludesPayload()` (base64 decode + `JSON.parse`), `parseConfigPayload()` (base64 decode + `JSON.parse`), `resolveEffectiveRenderPlan()` (comment stripping + line scanning), and `computeCacheKey()` *before* checking `state.renderedKey === targetKey`.
- **Impact:** In Markdown files with many diagrams, editing a single paragraph re-decodes and re-parses every unchanged diagram in the document.
- **Recommendation:**
  - Store `lastEncodedSource`, `lastEncodedIncludes`, `lastEncodedConfig`, and `lastThemeMode` on `ElementRenderState`.
  - If all four values match via `===` and `state.renderedKey !== null`, return immediately in `O(1)` before any base64 decoding, `JSON.parse`, or regex scanning.

---

### P2 (Medium Impact): Unnecessary `fs.realpathSync` & Repeated `getSettings()` in Markdown Rendering
- **Location:** [`src/plantuml/includeResolver.ts#L130-L140`](../src/plantuml/includeResolver.ts#L130-L140), [`src/plantuml/markdownPlugin.ts#L99`](../src/plantuml/markdownPlugin.ts#L99)
- **Observation:**
  1. `resolveLocalIncludes()` invokes `realpathNative(allowedRoot)` and `realpathNative(path.dirname(documentFsPath))` synchronously for every PlantUML fence—even diagrams with no `!include*` or `!theme ... from` directives.
  2. In `applyPlantUmlPlugin()`, `deps.getSettings(docUri)` is invoked inside `md.renderer.rules.fence` for **every** fenced code block in the document (including non-PlantUML blocks such as `ts`, `bash`, `json`).
- **Impact:** Extra synchronous filesystem syscalls and repeated VS Code configuration object allocations on every Markdown preview render.
- **Recommendation:**
  1. In `resolveLocalIncludes()`, run `extractLocalTargets(diagramSource)` first; if empty, return `{ payload: { rootBase: VIRTUAL_WS_PREFIX, files: {} }, watchedPaths: [] }` immediately without calling `realpathNative`.
  2. In `renderWithWatchSync()` ([`src/plantuml/markdownPlugin.ts#L66-L84`](../src/plantuml/markdownPlugin.ts#L66-L84)), resolve `deps.getSettings(docUri)` once per render pass and cache it in the per-`env` `WeakMap` state alongside `watchedPaths`.

---

### P3 (Low Impact): Export-Worker Mode Runs Preview Boot Setup
- **Location:** [`src/preview/index.ts#L39-L48`](../src/preview/index.ts#L39-L48)
- **Observation:** When `document.documentElement.dataset.mpkMode === 'export'`, `boot()` still constructs `hydrator`, invokes `initStandalonePreview(hydrator)`, runs `hydrator.hydrateAll()` (querying the DOM), and attaches a `MutationObserver` via `observeThemeChanges()`.
- **Impact:** Minor extra allocations and an unused `MutationObserver` in the short-lived export worker.
- **Recommendation:** Branch on `document.documentElement.dataset.mpkMode === 'export'` in `boot()` to run only `initExportWorker(renderToString)`.

---

### P3 (Low Impact / Polish): Export Deduplication, CSS Caching & Stale QuickPick Copy
1. **Per-batch diagram deduplication ([`src/preview/exportWorker.ts#L168-L183`](../src/preview/exportWorker.ts#L168-L183)):**
   - `renderBatch()` renders every block unconditionally. Adding a local `Map<string, ExportBlockResult>` keyed by `(sourceBase64, includesBase64, configBase64)` avoids re-rendering duplicate diagrams in the same export.
2. **Cache `preview.css` ([`src/export/exportCommand.ts#L153-L162`](../src/export/exportCommand.ts#L153-L162)):**
   - `readPreviewCss()` reads `dist/preview.css` synchronously from disk on every export. Caching it in memory (or per `extensionUri.fsPath`) avoids repeated sync reads of an immutable extension asset.
3. **Stale `CDN Hosted` QuickPick description ([`src/export/exportCommand.ts#L41`](../src/export/exportCommand.ts#L41)):**
   - The `CDN Hosted` item `detail` states *"Loads pinned, SRI-verified CDN assets for math, Mermaid, and syntax highlighting"*, whereas [`README.md`](../README.md#L121) and `renderMermaidBatch()` render Mermaid **offline** as inline `<svg>` in both modes (CDN only loads GitHub Markdown CSS, `highlight.js`, and KaTeX). Update the `detail` text to reflect actual behavior.

---

## 4. Suggested Implementation Order

| Priority | Change | Effort | Primary File(s) |
| :--- | :--- | :--- | :--- |
| **1 (P1)** | Single-panel `renderAll()` + conditional `mermaidExport.js` load | Medium | `src/export/plantumlBatchRenderer.ts`, `src/export/exportCommand.ts`, `src/preview/exportWorker.ts` |
| **2 (P2)** | Raw attribute fast-path in `hydrateElement()` | Small | `src/preview/hydrator.ts` |
| **3 (P2)** | Early return before `realpathNative()` + per-render `getSettings()` cache | Small | `src/plantuml/includeResolver.ts`, `src/plantuml/markdownPlugin.ts` |
| **4 (P3)** | Mode branch in `boot()`, batch dedup, `readPreviewCss()` cache, QuickPick copy fix | Small | `src/preview/index.ts`, `src/preview/exportWorker.ts`, `src/export/exportCommand.ts` |
