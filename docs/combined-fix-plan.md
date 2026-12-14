# Markdown Preview Kit — Combined Fix & Improvement Plan

**Status:** Mixed — the CJK include fix is implemented in the working tree; export/preview parity and efficiency work are proposed  
**Target:** `markdown-preview-kit` (`v0.2.1` current; proposed releases `0.2.2`, `0.3.0`, `0.3.x`, `0.4.0`)  
**Date:** 2026-12-14  
**Scope:** PlantUML CJK/Unicode includes, export/preview visual parity, Markdown tables, raw HTML/custom CSS, heading anchors, toolbar UX, PlantUML/Mermaid diagram UX, and runtime efficiency

---

## 0. Executive summary

There are three independent workstreams:

| Workstream | Current state | Why it matters |
| :--- | :--- | :--- |
| **A. PlantUML CJK/Unicode includes** | Implemented in the working tree; pending CI, packaged-VSIX verification, and release | Correctness bug: `!include` fails whenever the document directory contains CJK characters |
| **B. Export & preview visual parity** | Proposed; no code changes yet | The exported HTML is not WYSIWYG: author HTML/CSS is escaped, anchors break, tables and diagrams do not match the preview |
| **C. Efficiency & architecture** | Analysis complete; no code changes yet | Avoidable export-worker boots, repeated hydration work, and synchronous filesystem/config calls |

### Recommended order

1. **Finish and release A (`0.2.2`).** It is already implemented, is a correctness fix, and
   should not wait for the larger UX work.
2. **Build B’s foundation (`0.3.0`)** — shared renderer + document contract + raw
   HTML/CSS/anchors + layout — **and C’s cheap P2 wins.** These touch the same
   rendering/export paths and are best done together.
3. **Add B’s tables and C’s P1 export batching (`0.3.x`).**
4. **Add B’s WYSIWYG settings, toolbar, and diagram UX (`0.4.0`).**

### The one-line diagnosis for each stream

- **A:** `new URL(...).pathname` percent-encodes the CJK `rootBase`; the include map uses raw
  Unicode keys; the lookup never matches.
- **B:** the exporter escapes raw HTML and uses a separate DOM/CSS design system from the
  preview, so author CSS, anchors, tables, and diagrams diverge.
- **C:** the export path boots the offscreen worker twice for mixed diagrams, and the
  preview hydrator does avoidable decoding/parsing/`realpath` work on every update.

---

## 1. Current working-tree status

### 1.1 Workstream A — implemented, pending release

The CJK fix exists in
`/Users/softmobile/Documents/Git/GitHub/a-chhiong/MarkdownPreviewKit` on the current
working tree. Nothing has been committed, version-bumped, or released yet.

Changed/added files:

| File | Change |
| :--- | :--- |
| `src/shared/virtualPath.ts` | **New.** Pure POSIX virtual-path helpers; no `URL`, no percent-encoding. |
| `src/shared/includesPayload.ts` | **New.** Shared `IncludesPayload` and `EMPTY_INCLUDES`. |
| `src/preview/renderQueue.ts` | Removed `new URL(...).pathname`; uses shared resolver and NFC/case fallback; richer lookup-miss error. |
| `src/plantuml/includeResolver.ts` | Uses shared `rootBase`/key helpers; converts `\` before `path.resolve()`; security checks unchanged. |
| `src/plantuml/markdownPlugin.ts` | Uses shared payload types/constants. |
| `src/plantuml/standalonePreview.ts` | Uses shared payload types/constants. |
| `src/preview/hydrator.ts` | Uses shared payload types/constants. |
| `tsconfig.preview.json` | Includes `src/shared/**/*.ts` in the preview build. |
| `test/virtualPath.test.ts` | **New.** ASCII/CJK/spaces/`#`/`?`/`%`/`\`/`..`/NFC/NFD cases. |
| `test/renderQueue.test.ts` | CJK `rootBase`, CJK filename, nested include, Windows separators, space/`#`, NFD fallback. |
| `test/includeResolver.test.ts` | Real temp-dir CJK directory/file, `!includesub`, `!theme ... from`, Windows separators. |
| `test/markdownPlugin.test.ts` | Asserts `data-includes` contains raw Unicode keys, not `%E8`. |
| `test/standalonePreview.test.ts` | Manager flow under `spec/貴賓室人流APP`; asserts raw CJK payload. |
| `test/exportWorker.test.ts` | Real `dist/preview.js` export with a CJK `rootBase` map. |
| `test/engineSmoke.test.ts` | Updated for the pre-existing uncommitted 10th block in `examples/showcase.md`; asserts the new `pax.puml` block renders. |
| `README.md` | Notes Unicode/CJK path support for local includes. |

`tsconfig.json` needed no change: its `src/**/*.ts` glob already covers `src/shared/`.

Verification completed locally:

| Command | Result |
| :--- | :--- |
| `npm run typecheck` | Pass (host, preview, test) |
| `npm run build` | Pass (`extension.js` 218.8 KB, `preview.js` 7.55 MB) |
| `npm run check:bundle` | Pass (CSP and size checks) |
| `npm test` | Pass: 21 files, 112 tests |
| `grep -R "new URL" src/preview src/plantuml` | Only unrelated uses remain; no virtual-path `URL` resolution |

Remaining:

- CI matrix (`ubuntu-latest`, `windows-latest`, `macos-latest`).
- Build the VSIX, install it, and manually render the reported
  `spec/貴賓室人流APP/index.md` fixture on macOS and Windows.
- Version bump and release notes.
- Optional: an end-to-end `htmlExporter.test.ts` assertion; current export coverage uses
  `exportWorker.test.ts` against the real bundled preview.

> **Working-tree note:** `examples/showcase.md` and `examples/puml/` were already
> modified/untracked before the CJK fix. The smoke test was updated to include the new
> 10th block rather than reverting user work. Commit them together with the fix.

### 1.2 Workstream B — proposed

No code changes yet. The plan is based on a real export comparison:

- `.agents/廠商介接確認_精誠隨想回覆.md` — source Markdown
- `.agents/廠商介接確認_精誠隨想回覆@20261214.html` — current MPK export
- `.agents/廠商介接確認_精誠隨想回覆.html` — MPE export of the same source

### 1.3 Workstream C — analysis only

No code changes yet. The findings and recommendations are in §4.

---

## 2. Workstream A — PlantUML CJK/Unicode include fix

### 2.1 Symptom and evidence

Reported symptom:

```text
PlantUML version $version$ / $git.commit.id$ [Unknown compile time]
[From textarea (line 2) ]

@startuml
!include ./puml/pax.puml
 cannot include ./puml/pax.puml
```

The failing document lives under a CJK directory:

```text
spec/貴賓室人流APP/
├── index.md
└── puml/
    ├── pax.puml
    └── 10_華航ESB會員登入.puml
```

`pax.puml` itself is pure ASCII; it fails because the **document directory** becomes the
virtual `rootBase`.

### 2.2 Root cause

The host correctly reads the file and stores it under the raw Unicode key:

```text
rootBase : /__ws__/spec/貴賓室人流APP/
map key  : /__ws__/spec/貴賓室人流APP/puml/pax.puml
lookup   : /__ws__/spec/%E8%B2%B4%E8%B3%93%E5%AE%A4%E4%BA%BA%E6%B5%81APP/puml/pax.puml
match    : false
```

The webview resolved includes with:

```ts
new URL(reqPath, `file://${normalizedBase}`).pathname
```

`URL.pathname` percent-encodes non-ASCII characters. The map keys are raw Unicode, so the
lookup misses and PlantUML reports `cannot include`.

Reproduce in one line:

```bash
node -e "console.log(new URL('./puml/pax.puml','file:///__ws__/spec/貴賓室人流APP/').pathname)"
```

This is **not** a PlantUML engine limitation. The engine supports host-provided files
through `globalThis.PLANTUML_FILE_LOADER(path, from, ok, err, request)`; the host map
already contains the file. The loader callback fails because of the encoding mismatch.

The `$version$` / `$git.commit.id$` banner is upstream `@plantuml/core@1.2026.10` build
metadata, not the cause.

### 2.3 Secondary issues exposed by the same design

| Issue | Current behavior | Consequence |
| :--- | :--- | :--- |
| CJK / emoji / accented names | Percent-encoded by `URL.pathname` | Lookup miss |
| Spaces | `%20` | Lookup miss |
| `#` in a filename | Treated as a URL fragment | Path truncated |
| `?` in a filename | Treated as a URL query | Path truncated |
| `%` in a filename | Interpreted as an escape, or ambiguous | Lookup miss or `decodeURIComponent` throw |
| macOS NFC/NFD | Raw string comparison | Rare miss for decomposed Unicode names |
| Windows-style `\` in directives | `path.resolve` on POSIX treats `\` literally | Windows-authored `.puml` files fail on macOS/Linux |
| Case-insensitive hosts | Raw `toLowerCase()` fallback | No Unicode normalization before comparison |

What is not broken: Node filesystem access to CJK paths, `fs.realpathSync`, workspace
containment, base64/UTF-8 transport, PlantUML CJK labels, and `@startuml`/`@enduml`
handling.

### 2.4 Fix design

**Principle:** virtual workspace paths are filesystem-like POSIX paths, not URLs. Do not
encode them; do not run them through `URL`. Resolve them lexically once in a shared module.

New `src/shared/virtualPath.ts` (browser-safe; no `node:fs`/`node:path`):

```ts
export const VIRTUAL_WS_PREFIX = '/__ws__/';

export function toVirtualSeparators(value: string): string;
export function normalizeVirtualPath(value: string): string;
export function toVirtualRootBase(relativeDir: string): string;
export function resolveVirtualPath(
  reqPath: string,
  from: string | null,
  rootBase: string,
): string;
export function virtualPathComparisonKey(
  value: string,
  caseInsensitive: boolean,
): string;
```

Behavior:

- `\` and `/` are both accepted as separators; virtual paths always use `/`.
- No percent-encoding; Unicode is preserved exactly.
- `.`, `..`, and repeated slashes collapse; `..` never escapes the virtual root.
- `rootBase` is the document directory relative to the allowed root.
- Comparison uses NFC always; case folding only when `payload.caseInsensitive` is true.
- Exact match wins; NFC/case fallback is only for macOS/Windows normalization/case.

New `src/shared/includesPayload.ts`:

```ts
export interface IncludesPayload {
  rootBase: string;
  files: Record<string, string>;
  caseInsensitive?: boolean;
}

export const EMPTY_INCLUDES: IncludesPayload = {
  rootBase: '/__ws__/',
  files: {},
};
```

This removes duplicated payload definitions from `includeResolver.ts`,
`markdownPlugin.ts`, `standalonePreview.ts`, `hydrator.ts`, and `renderQueue.ts`.

Webview resolver (`src/preview/renderQueue.ts`):

```ts
const resolvedPath = resolveVirtualPath(reqPath, from, payload.rootBase);

if (Object.prototype.hasOwnProperty.call(payload.files, resolvedPath)) {
  const text = payload.files[resolvedPath];
  return typeof text === 'string' ? { id: resolvedPath, text } : null;
}

if (payload.caseInsensitive) {
  const targetKey = virtualPathComparisonKey(resolvedPath, true);
  for (const [key, text] of Object.entries(payload.files)) {
    if (
      typeof text === 'string' &&
      virtualPathComparisonKey(key, true) === targetKey
    ) {
      return { id: key, text };
    }
  }
}

return null;
```

Do **not** use `decodeURIComponent` as the final fix: it leaves `#`/`?` truncation,
throws on literal `%`, and makes `%2F` ambiguous.

Host resolver (`src/plantuml/includeResolver.ts`):

1. Replace `toPosix()` with shared separator conversion.
2. Build `rootBase` with `toVirtualRootBase()`.
3. Normalize map keys with `normalizeVirtualPath()`.
4. Normalize directive separators **before** `path.resolve()`.
5. Keep `fs.realpathSync` and `isPathInsideRoot()` exactly as-is.
6. Optionally detect native `C:/...` or UNC absolute targets on non-Windows and skip with
   a clear warning.

Loader diagnostics on a miss should report the virtual path, not only the raw directive:

```text
Include not found in workspace map: "./puml/pax.puml"
  (from "/__ws__/spec/貴賓室人流APP/", resolved "/__ws__/spec/貴賓室人流APP/puml/pax.puml")
```

### 2.5 Alternatives rejected

| Option | Verdict | Reason |
| :--- | :--- | :--- |
| `decodeURIComponent(new URL(...).pathname)` | Reject as final fix | Fixes CJK/spaces only; `#`/`?` already truncated; malformed `%` can throw; `%2F` changes meaning |
| Percent-encode map keys on the host | Reject | Couples payload to URL encoding; complicates NFC/case matching and diagnostics |
| Rename folders to ASCII | Workaround only | Not universal; breaks user content/repository conventions |
| Add `path-browserify` | Reject | New dependency; still splits Windows/POSIX and Unicode rules |
| Shared pure virtual-path resolver | **Adopt** | Deterministic, no encoding, no new dependency, testable on every OS |

### 2.6 Tests and definition of done

New/extended tests:

- `test/virtualPath.test.ts` — ASCII, CJK rootBase, CJK filename, spaces, `#`, `?`, `%`,
  nested `from`, `..` clamping, backslashes, absolute virtual path, NFC/NFD, case fold,
  no percent-encoding.
- `test/renderQueue.test.ts` — CJK `rootBase`, CJK filename, nested include from CJK id,
  Windows separators, spaces/`#`, `%` virtual case, case-insensitive + NFD fallback,
  exact match wins, `../../outside.puml` returns `null`, loader isolation with CJK.
- `test/includeResolver.test.ts` — real temp-dir CJK directory/file, `!includesub`,
  `!theme ... from`, Windows separators, traversal/sibling-prefix/symlink/depth/byte-limit
  tests remain green.
- `test/markdownPlugin.test.ts` — raw CJK keys in `data-includes`.
- `test/standalonePreview.test.ts` — CJK `.puml` document with relative include.
- `test/exportWorker.test.ts` — real bundled `preview.js` with CJK map; SVG contains the
  expected participant.
- Optional `htmlExporter.test.ts` — exported HTML contains the SVG and no error card.

Do not create `?` filenames in filesystem integration tests; Windows forbids them. Cover
`?` only in pure virtual-path unit tests.

Definition of done:

- [x] `npm run typecheck` passes.
- [x] `npm run build` passes.
- [x] `npm test` passes (21 files, 112 tests locally on macOS).
- [x] `grep -R "new URL" src/preview src/plantuml` shows no virtual-path use.
- [x] `data-includes` assertions prove raw Unicode keys.
- [x] Existing security tests (`../`, sibling prefix, symlink escape) still pass.
- [ ] CI matrix green on Ubuntu, Windows, macOS.
- [ ] The reported `spec/貴賓室人流APP/index.md` fixture renders in preview and export
      on both macOS and Windows after installing the packaged VSIX.
- [ ] Version bump and release notes.

### 2.7 Temporary workaround for `v0.2.1` and earlier

Rename the **entire document directory hierarchy** to ASCII, not just the included file:

```text
spec/貴賓室人流APP/  ->  spec/HeadCount/   (already present in the current checkout)
```

Other options: move the Markdown file to an ASCII directory; inline the `.puml` content
temporarily; local hotfix with `decodeURIComponent(...)` (fixes CJK/spaces but not
`#`/`?`/malformed `%`; do not ship as the final solution).

### 2.8 Rollout

1. **PR 1 — shared resolver + tests** (no ASCII behavior change).
2. **PR 2 — webview fix + integration coverage.**
3. **PR 3 — host portability + diagnostics + docs/release notes.**
4. **Release `0.2.2`**, build/install the VSIX, verify on macOS and Windows.

Estimated effort: **0.5–1 engineering day**, plus cross-platform verification. No new
dependencies.

---

## 3. Workstream B — Export & preview visual parity

### 3.1 What the real export comparison shows

Measurements from loading both files in Chromium at a `1000 × 700` viewport (relative
differences hold at desktop widths):

| Area | Current MPK export | MPE export | Consequence |
| :--- | :--- | :--- | :--- |
| Author `<style>` block | Escaped and rendered as visible text | Applied as CSS | The document opens with a wall of CSS text |
| Raw HTML blocks | 20 escaped blocks, including `<div class="if-summary-table">`, `<div class="glossary-table">`, `<a id="if-summary">` | Preserved | Custom table classes, wrappers, and anchors are lost |
| Heading IDs | `0` headings with `id` | `28` headings with `id` | Cross-document anchors do not work |
| In-document anchor links | `32` links, `32` broken (`#if-01`, `#if-02`, …) | `0` broken | Every “IF-01” jump is dead |
| Page width | `max-width: 1012px` | `max-width: 1200px` via author CSS | At `1920px`, MPK leaves ~`454px` per side; MPE leaves ~`360px` |
| PlantUML SVG width | Intrinsic `683 / 761 / 726px` at `968px` content | Stretched to `936px` by author CSS | MPK diagrams look small/left-aligned; MPE fills the column |
| Table layout | `display: block; width: max-content; overflow: auto` | `display: table` via author CSS | MPK loses table semantics and cannot fill the column |
| Table wrappers | Missing (escaped) | Present | Author CSS such as `.if-summary-table th:first-child` cannot match |
| Base typography | `16px / 1.5` | `16px / 1.6` | Small but visible WYSIWYG mismatch |
| Custom CSS selectors | `.markdown-preview`, `.crossnote`, `body[for="html-export"]` do not exist | All match | Even with raw HTML enabled, author CSS would not apply |

### 3.2 Root causes

1. **Raw HTML is disabled in the exporter.** `renderMarkdownForExport()` creates
   `new MarkdownIt({ html: options.allowRawHtml === true, … })`
   ([`src/export/htmlDocumentBuilder.ts`](../src/export/htmlDocumentBuilder.ts#L103-L106)),
   and `exportMarkdownHtml()` never passes `allowRawHtml`. Every raw HTML block becomes
   text. The built-in preview renders with `html: true`, so preview and export disagree.
2. **No heading-anchor plugin in the export.** The preview adds IDs; the export does not.
3. **The export DOM is not MPE-compatible.** MPE uses `<body for="html-export">` and
   `.crossnote.markdown-preview`; MPK uses `<body>` and `.markdown-body`.
4. **Tables are treated as scroll boxes, not tables.** `display: block` on `<table>` and
   no wrapper lose semantics and affordances.
5. **Preview and export are two design systems.** Preview = VS Code CSS + `preview.css`;
   export = `preview.css` + `OFFLINE_GITHUB_MARKDOWN_CSS`/CDN CSS + `EXPORT_BASE_CSS`.
6. **PlantUML’s viewer is not modeled after Mermaid’s block.** Mermaid is full-width,
   centered, resizable, and has compact zoom/pan controls; PlantUML keeps intrinsic width,
   aligns left, and uses a fragile corner drag handle.
7. **The toolbar exposes export in the wrong context.** Export appears in the source
   editor title as well as the preview.

What is already good and must be preserved: offline self-contained export, Strict-CSP,
sanitized PlantUML/Mermaid SVGs, GitHub extras, includes, and the fluid-width direction.

### 3.3 Goals, non-goals, principles

**Goals**

1. WYSIWYG by default: the same Markdown, custom CSS, and raw HTML produce the same
   visual result in preview and export.
2. Safe author HTML/CSS: sanitized, with Strict-CSP guarantees intact.
3. Cheap MPE compatibility: `body[for="html-export"]`, `.markdown-preview`, `.crossnote`,
   `plantuml`/`puml` work without asking users to rewrite CSS.
4. Responsive tables with local scrolling; the page never scrolls horizontally.
5. One diagram-card language for PlantUML and Mermaid.
6. Correct toolbar context: source = preview toggle; preview = source toggle + export.
7. Cross-platform resize and controls (macOS, Windows, Linux).

**Non-goals**

- Reimplementing MPE’s Pandoc, code-chunk, presentation, or image-upload features.
- PDF export.

**Principles**

- One renderer, two shells.
- Sanitize, don’t silently drop; report removed content.
- Progressive enhancement: export readable without JS; preview-only JS for affordances.
- No `!important` in MPK CSS where avoidable; use cascade layers so author CSS wins.

### 3.4 Architecture: one document contract, two renderers

**Current**

```text
VS Code preview
  VS Code MarkdownIt (html: true)
    + GitHub extras + PlantUML + Mermaid includes
  → VS Code markdown.css + preview.css
  → preview.js hydrates .puml-preview

HTML export
  own MarkdownIt (html: false)
    + GitHub extras + PlantUML
  → preview.css + OFFLINE_GITHUB_MARKDOWN_CSS / CDN CSS + EXPORT_BASE_CSS
  → offscreen webview renders PlantUML/Mermaid
```

**Target**

```text
Shared Markdown pipeline
  createMarkdownRenderer({ html, linkify, breaks, typographer, … })
    + GitHub extras + heading anchors + table wrappers + PlantUML/Mermaid includes
  → shared HTML body contract

VS Code preview shell                  Export shell
  body[data-mpk-mode=preview]            body[for=html-export][data-mpk-mode=export]
  .markdown-preview .markdown-body       .markdown-preview .markdown-body
  preview.css + VS Code theme vars       shared document CSS + prefers-color-scheme
  preview.js chrome/hydration            static inline SVG + user CSS
```

New shared modules:

| Module | Responsibility |
| :--- | :--- |
| `src/shared/markdownRenderer.ts` | Create/configure Markdown-it and apply plugins in a fixed order; used by `extendMarkdownIt()` and `renderMarkdownForExport()`. |
| `src/shared/headingAnchors.ts` | VS Code-compatible heading IDs. |
| `src/shared/tablePlugin.ts` | Wrap tables in an accessible scroll container; add `mpk-table-wide` for many columns. |
| `src/shared/documentContract.ts` | Mode/class/attribute constants (`preview`, `export`, `standalone`). |
| `src/shared/htmlSanitizer.ts` | Allowlist sanitizer for author HTML/CSS (DOM-based, usable in the export worker). |
| `src/shared/cssSafety.ts` | Shared dangerous-CSS policy (extracted from `src/preview/svgSanitizer.ts`). |
| `src/shared/documentStyles.ts` | CSS variables and shared typography/table/diagram rules. |

**Approach — keep the built-in preview.** Add shared plugins and CSS via
`extendMarkdownIt()` and `preview.js`; add MPE compatibility classes in `preview.js`.
Preserves VS Code scroll sync, link handling, find, and accessibility.

### 3.5 The DOM contract

**Export shell**

```html
<body for="html-export" data-mpk-mode="export">
  <main class="mpk-export-page">
    <article class="markdown-body markdown-preview crossnote">…</article>
  </main>
  <footer class="mpk-export-footer">Generated by Markdown Preview Kit</footer>
</body>
```

**Preview shell** (injected by `preview.js`):

```html
<body data-mpk-mode="preview">
  <div class="markdown-body markdown-preview crossnote">…</div>
</body>
```

The compatibility classes go on the content container (`.markdown-body`), not `<body>`,
so author rules such as `.crossnote.markdown-preview { max-width: … }` constrain content
without shrinking the webview background.

**Diagram hooks:**

| Diagram | Preview markup | Export markup |
| :--- | :--- | :--- |
| PlantUML | `<div class="puml-preview plantuml puml" …>` | `<figure class="mpk-plantuml plantuml puml">…</figure>` |
| Mermaid | VS Code-owned block; add `mermaid` class if possible | `<figure class="mpk-mermaid mermaid">…</figure>` |

The `for` attribute on `<body>` is a non-standard MPE compatibility hook. Browsers keep
it as an ordinary attribute and CSS can match it; it is not used for form semantics.

Author selector compatibility:

| Author selector | Matches because |
| :--- | :--- |
| `html body[for="html-export"] … .markdown-preview` | Export body has `for`, article has `.markdown-preview` |
| `.crossnote.markdown-preview` | Article/body has both classes |
| `.markdown-preview table` | Article has `.markdown-preview` |
| `.markdown-preview .if-summary-table` | Raw HTML wrapper preserved |
| `.markdown-preview p.plantuml` | PlantUML figure/host has `plantuml` (the export element is a `<figure>`; the author’s `.markdown-preview .puml` rule also matches) |
| `.markdown-preview .puml` | PlantUML host/figure has `puml` |

Add `markdownPreviewKit.compat.mpeDom` (default `true`) so users can disable aliases if
they conflict with another extension’s CSS. Export always uses aliases; preview uses them
when enabled.

**CSS cascade layers:**

```css
@layer mpk.reset, mpk.base, mpk.compat;
```

- `mpk.reset`: box-sizing, margins.
- `mpk.base`: typography, tables, diagrams, alerts.
- `mpk.compat`: MPE alias adjustments only.
- Author CSS (inline `<style>` or `markdown.styles`) is **unlayered**, so it outranks all
  MPK layers.

### 3.6 B1 — Shared renderer and document contract (foundation)

Create `src/shared/markdownRenderer.ts`:

```ts
export interface SharedMarkdownOptions {
  html: boolean;
  linkify: boolean;
  breaks: boolean;
  typographer: boolean;
  github: GithubMarkdownSettings;
  plantuml: PlantUmlSettings;
  allowedRoot?: string;
  onDocumentIncludes?: (docUri: string, paths: readonly string[]) => void;
  renderPlantUmlBlock?: (block: PlantUmlBlockPayload) => string;
}

export function createSharedMarkdownRenderer(options: SharedMarkdownOptions): MarkdownIt;
export function applySharedMarkdownPlugins(md: MarkdownIt, options: SharedMarkdownOptions): MarkdownIt;
```

- `extendMarkdownIt()` calls `applySharedMarkdownPlugins()` and sets
  `md.set({ linkify, breaks, typographer })` from `markdown.preview.*`.
- `renderMarkdownForExport()` calls `createSharedMarkdownRenderer()` with the same options.
- Plugin order: GitHub extras → heading anchors → table wrapper → PlantUML → Mermaid
  includes. Tests assert order because renderer rules are order-sensitive.
- The heading-ID pass is **export-only**; the built-in preview already gets IDs from VS
  Code’s renderer. This avoids overriding the preview’s IDs with a different slugifier.

Settings plumbing — add `getMarkdownPreviewSettings(vscode, scope)`:

| VS Code setting | Used for |
| :--- | :--- |
| `markdown.preview.breaks` | Markdown-it `breaks` |
| `markdown.preview.linkify` | Markdown-it `linkify` |
| `markdown.preview.typographer` | Markdown-it `typographer` |
| `markdown.preview.fontFamily` | Export CSS `--mpk-font-family` |
| `markdown.preview.fontSize` | Export CSS `--mpk-font-size` |
| `markdown.preview.lineHeight` | Export CSS `--mpk-line-height` |
| `markdown.preview.frontMatter` | Frontmatter parity (B5 follow-up) |
| `markdown.styles` | Custom CSS in export (B4) |

Acceptance: a fixture rendered by `extendMarkdownIt()` and by `renderMarkdownForExport()`
produces the same body HTML, except for PlantUML/Mermaid placeholders.

### 3.7 B2 — Fluid responsive layout

The original plan put `max-width: 1680px` and `padding-inline` on the same element. With
`box-sizing: border-box`, content width at `1920px` is `1680 − 2 × 64 = 1552px`, not
`1680px`. Use a full-width page shell plus a content-width article:

```css
:root {
  --mpk-content-max-width: 1680px;
  --mpk-page-pad-inline: clamp(0.25rem, 5vw - 2rem, 4rem);
  --mpk-font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  --mpk-font-size: 16px;
  --mpk-line-height: 1.6;
}

html { -webkit-text-size-adjust: 100%; }

body {
  margin: 0;
  padding: 0;
  background: var(--mpk-page-bg);
  color: var(--mpk-page-fg);
  font-family: var(--mpk-font-family);
  font-size: var(--mpk-font-size);
  line-height: var(--mpk-line-height);
}

.mpk-export-page {
  width: 100%;
  padding-block: clamp(1rem, 2vw, 2rem) clamp(2rem, 3vw, 3rem);
  padding-inline:
    max(var(--mpk-page-pad-inline), env(safe-area-inset-left, 0px))
    max(var(--mpk-page-pad-inline), env(safe-area-inset-right, 0px));
}

.mpk-export-page > .markdown-body {
  max-width: var(--mpk-content-max-width);
  margin-inline: auto;
  padding: 0;
}

.mpk-export-footer {
  max-width: var(--mpk-content-max-width);
  margin-inline: auto;
  padding-block: 0 2rem;
  padding-inline:
    max(var(--mpk-page-pad-inline), env(safe-area-inset-left, 0px))
    max(var(--mpk-page-pad-inline), env(safe-area-inset-right, 0px));
  color: var(--mpk-muted);
  font-size: 0.8rem;
}
```

Viewport behavior:

| Viewport | Horizontal padding (per side) | Content width | Utilization |
| :--- | :--- | :--- | :--- |
| `375px` | `4px` (`0.25rem`) | `367px` | **97.9%** |
| `430px` | `4px` | `422px` | **98.1%** |
| `640px` | `4px` | `632px` | **98.8%** |
| `768px` | `6.4px` | `755px` | **98.3%** |
| `1280px` | `32px` | `1216px` | **95.0%** |
| `1440px` | `40px` | `1360px` | **94.4%** |
| `1920px` (1080p) | `64px` + `56px` centering | **`1680px`** | **87.5%** |
| `2560px` (QHD) | Centered at `1680px` cap | `1680px` | 65.6% (prose cap) |

At `1920px`, the page shell has `64px` padding; the article is `1680px` and centers in the
remaining `1792px`, so total gutter is `120px` per side.

> The reference document’s own `<style>` block caps `.markdown-preview` at `1200px`.
> Once the MPE compatibility shim and raw CSS support land, that author cap applies in both
> preview and export; the `1680px` default is for documents without custom CSS.

Mobile (`@media (max-width: 640px)`): `.mpk-plantuml`/`.mpk-mermaid` padding `0.25rem`,
border-radius `4px`; `pre` horizontal padding `0.5rem`; table cells `0.4rem 0.55rem`.

Print (`@media print`): page/footer `padding-inline: 0; max-width: none;`;
diagram cards/alerts `break-inside: avoid`; `thead { display: table-header-group; }`;
`tr { break-inside: avoid; }`; `@page { margin: 12mm; }`; remove table wrapper
borders/overflow.

Optional content-width setting `markdownPreviewKit.export.maxWidth`: string, default `""`
→ `1680px`; accepts `none` or a validated CSS length (`px`, `rem`, `em`, `vw`, `%`, `ch`);
invalid values fall back; emit `:root { --mpk-content-max-width: …; }` before user CSS.

### 3.8 B3 — Responsive tables with local horizontal scrolling

Current offline CSS uses `display: block` on `<table>`, no wrapper. Problems: lost table
semantics, hard to add sticky headers/columns/edge shadows, narrow tables do not fill the
column, wide tables lack affordances, author CSS fights `display: block`.

**Wrapper markup** (`src/shared/tablePlugin.ts`):

```html
<div class="mpk-table-frame" data-mpk-table>
  <div class="mpk-table-scroll" role="region" aria-label="Table" tabindex="0">
    <table>…</table>
  </div>
</div>
```

- Count header columns; add `mpk-table-wide` when more than four columns.
- Preserve table attributes/classes; do not double-wrap.
- Generated in both preview and export because the plugin is shared.

**CSS:**

```css
.mpk-table-frame {
  position: relative;
  max-width: 100%;
  margin: 1em 0;
}

.mpk-table-scroll {
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-inline: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-gutter: stable;
  border: 1px solid var(--mpk-border);
  border-radius: 8px;
  background: var(--mpk-page-bg);
  box-shadow:
    inset 18px 0 18px -18px rgba(0, 0, 0, 0.22),
    inset -18px 0 18px -18px rgba(0, 0, 0, 0.22);
}

.mpk-table-scroll:focus-visible {
  outline: 2px solid var(--mpk-link);
  outline-offset: 2px;
}

.mpk-table-scroll > table {
  display: table;
  width: max-content;
  min-width: 100%;
  max-width: none;
  margin: 0;
  border-collapse: collapse;
  border-spacing: 0;
}

.mpk-table-scroll > table th,
.mpk-table-scroll > table td {
  padding: 6px 13px;
  border: 1px solid var(--mpk-border);
  vertical-align: top;
}

.mpk-table-wide > table > thead > tr > th:first-child,
.mpk-table-wide > table > tbody > tr > td:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--mpk-page-bg);
  box-shadow: 1px 0 0 var(--mpk-border);
}

.mpk-table-wide > table > tbody > tr:nth-child(2n) > td:first-child {
  background: var(--mpk-code-bg);
}
```

Why `width: max-content; min-width: 100%`: narrow tables stretch to the column; wide
tables keep natural width and scroll locally; `display: table` preserves semantics and
author CSS.

Scroll affordances:

- **Export (no JS):** inset `box-shadow` at the edges.
- **Preview (JS):** `preview.js` uses `ResizeObserver` + `scroll` to set
  `data-mpk-scroll="start|middle|end"`; gradient `::before`/`::after` overlays fade in only
  when there is overflow.
- **Mobile hint:** visually hidden text “Scroll horizontally to see the full table.”;
  optional “Swipe” chip on `@media (max-width: 640px)` when `data-mpk-scroll` is
  `start`/`middle`.

Print: wrapper `overflow: visible; border: 0; box-shadow: none;`; table `width: 100%;
min-width: 0;`; sticky columns static.

Optional card mode (follow-up): for 2–3 column key/value tables on narrow screens, add
`data-label` from the header row and a `mpk-table-stack` class; opt-in via
`markdownPreviewKit.export.tableLayout: "scroll" | "stack"`; not default.

Acceptance: a 10-column table at `375px` scrolls inside `.mpk-table-scroll` and the page’s
`documentElement.scrollWidth === window.innerWidth`; a 2-column table fills the column at
`1920px`; the table remains `display: table`; print does not clip.

### 3.9 B4 — Raw HTML, custom CSS, heading anchors, MPE compatibility

#### Raw HTML policy

Add:

```jsonc
"markdownPreviewKit.export.rawHtml": {
  "type": "string",
  "enum": ["sanitize", "escape"],
  "default": "sanitize",
  "description": "Render author HTML in exported documents. 'sanitize' keeps safe HTML/CSS and strips scripts and unsafe attributes; 'escape' keeps the previous behavior."
}
```

- `sanitize` → `new MarkdownIt({ html: true, … })`, then sanitize the rendered fragment.
- `escape` → `html: false` (current behavior).

Recommended sanitizer placement:

1. Render Markdown to HTML with `html: true`.
2. Send the fragment to the offscreen export worker; parse with `DOMParser` and walk the
   tree with an allowlist (no `jsdom`/DOMPurify host dependency).
3. Replace PlantUML/Mermaid placeholders with already-sanitized SVGs.
4. Assemble the final document.

This reuses the browser DOM and keeps the host bundle small. Host-side fallback:
`sanitize-html` + `npm run check:bundle` size gate. The export worker is currently booted
only when there are diagrams; documents with raw HTML but no diagrams need a short-lived
sanitizer worker or a host-side fallback. Boot it only when `rawHtml === "sanitize"` and the
rendered body contains `<`.

Allowlist:

| Category | Allowed |
| :--- | :--- |
| Structure | `div`, `span`, `p`, `br`, `hr`, `section`, `article`, `details`, `summary`, `blockquote`, `pre`, `code`, `kbd`, `mark`, `sub`, `sup`, `dl`, `dt`, `dd`, `ul`, `ol`, `li` |
| Links/media | `a[href]`, `img[src|alt|title|width|height]` (safe schemes only) |
| Tables | `table`, `thead`, `tbody`, `tfoot`, `tr`, `th`, `td`, `caption`, `colgroup`, `col` |
| Forms | `input[type=checkbox][checked][disabled]` only (task lists) |
| Styling | `style` blocks and `style` attributes with safe CSS |
| Data | `class`, `id`, `data-*`, `aria-*`, `role`, `tabindex`, `open`, `align`, `colspan`, `rowspan` |
| SVG | Safe SVG subset via `parseAndSanitizeSvg()`; user SVG sanitized, not trusted |

Always remove: `script`, `iframe`, `object`, `embed`, `applet`, `base`, `form`, `button`,
`select`, `textarea`, `meta`, `link`, `frame`, `frameset`, `portal`; event-handler
attributes (`on*`); `javascript:`/`vbscript:`/non-image `data:` URLs; `srcdoc`,
`formaction`, unsafe `xlink:href`; comments/processing instructions.

CSS safety (extract `DANGEROUS_CSS_RE` / `CSS_EXTERNAL_URL_RE` from
`src/preview/svgSanitizer.ts` into `src/shared/cssSafety.ts`): remove `@import`,
`expression(...)`, `javascript:`, `vbscript:`, `-moz-binding`, `behavior:`; allow
`url(data:image/...)`, `#fragment`, and (CDN only) `https://cdn.jsdelivr.net`; strip unsafe
declarations or drop the whole `<style>` block with a warning.

Security note: offline CSP (`script-src 'none'`, `object-src 'none'`, `form-action 'none'`,
`base-uri 'none'`) remains the second line of defense. Raw HTML support must not weaken it.

#### Custom CSS

Three sources, increasing priority:

1. MPK base CSS (layered).
2. VS Code `markdown.styles` (standard preview customization).
3. Author `<style>` blocks in the Markdown (MPE-style).

- Read `markdown.styles` in `exportMarkdownHtml()`:
  - Local path → resolve against workspace folder, then document directory.
  - Size cap (e.g. `512 KiB`); sanitize with the CSS policy.
  - Keep reads inside the workspace/document directory; skip outside with a warning.
  - Inline as `<style data-mpk-source="markdown.styles:…">`.
  - Remote URL → CDN mode only; fetch/inline with a cap or skip with a warning. Offline
    always skips remote CSS.
- Author `<style>` blocks: preserve through the sanitizer; hoist top-level `<style>`
  elements into `<head>` after MPK base CSS so they win the cascade and the document stays
  valid; keep original order.
- `markdownPreviewKit.export.maxWidth` emits `--mpk-content-max-width` before user CSS.

The reference document’s CSS then works in both preview and export because the `<style>`
block is preserved, `.markdown-preview`/`.crossnote`/`body[for="html-export"]`/`.puml`
exist, raw wrappers are preserved, and `scroll-behavior`/`scroll-margin-top` apply.

#### Heading anchors

The preview already adds IDs; the export must match. VS Code’s preview slugifier is
**not** `github-slugger`. Its `fromHeading()` does:

```ts
text.trim().toLowerCase().replace(EMOJI_RE, '').replace(/\s/g, '-')
```

It removes emoji, lowercases, and turns whitespace into `-`, but **keeps** punctuation and
CJK. Duplicate headings get `-1`, `-2`, … suffixes. Examples:

| Heading | VS Code preview ID | `github-slugger` ID |
| :--- | :--- | :--- |
| `## IF 回覆總覽` | `if-回覆總覽` | `if-回覆總覽` |
| `### IF-01｜整體架構` | `if-01｜整體架構` | `if-01整體架構` |

Implement a small `vscodeSlugify()` in `src/shared/headingAnchors.ts` mirroring VS Code’s
algorithm (including duplicate-count map). Do not use `github-slugger` unless we
deliberately accept different IDs for punctuation.

- Add IDs to `h1`–`h6` in the export renderer; if a heading already has `id`, keep it.
- Add `[id] { scroll-margin-top: 1.5rem; }`.
- Preserve explicit raw `<a id="…">` anchors through the sanitizer.
- Test reference headings and CJK/emoji/punctuation cases against preview IDs.

#### MPE compatibility shim

Add the classes/attributes from §3.5. This is a compatibility surface, not a promise to
reproduce every MPE DOM detail.

- Export: always `for="html-export"`, `data-mpk-mode="export"`,
  `markdown-preview crossnote` on the article, `plantuml puml`/`mermaid` on figures.
- Preview: `preview.js` adds `data-mpk-mode="preview"` to `<body>` and
  `markdown-preview crossnote` to `.markdown-body` when
  `markdownPreviewKit.compat.mpeDom` is true.
- PlantUML host: add `plantuml puml` classes in `src/plantuml/markdownPlugin.ts`.
- Mermaid: add `mermaid` to the export figure; preview Mermaid is VS Code-owned, so only
  the export hook is guaranteed.

Document the contract in README, including the caveat that MPE-only selectors tied to its
internal markup may still not match.

#### Acceptance and security tests

- Reference Markdown exports without visible CSS text, with table classes and anchors
  intact.
- XSS fixture: `<script>` removed; `<img onerror>` attribute removed;
  `<a href="javascript:...">` href removed; `<iframe srcdoc>` removed;
  `<style>@import url(https://evil.example/x.css)</style>` removed/neutralized;
  `<svg><script>…</script></svg>` removed by the SVG sanitizer.
- `npm run check:bundle` passes; offline export makes no network requests.

### 3.10 B5 — WYSIWYG preview/export parity

- Use the same Markdown-it options from `markdown.preview.*` in both paths.
- Emit the same CSS variables in both:
  - Preview maps `--mpk-font-family`, `--mpk-font-size`, `--mpk-line-height`,
    `--mpk-page-bg`, `--mpk-page-fg`, `--mpk-muted`, `--mpk-border`, `--mpk-code-bg`,
    `--mpk-link` to VS Code theme variables.
  - Export maps them to `prefers-color-scheme` values.
- Move typography, tables, alerts, blockquotes, code, and diagram-card rules into
  `src/shared/documentStyles.ts`; include in both `preview.css` and export `<style>`.

Parity matrix:

| Feature | Preview today | Export today | Target |
| :--- | :--- | :--- | :--- |
| Raw HTML | Yes (VS Code `html: true`) | Escaped | Sanitized HTML in both |
| Author `<style>` | Yes (browser applies it) | Visible text | Preserved/sanitized in both |
| `markdown.styles` | Yes (VS Code) | No | Inlined in export |
| Heading IDs | Yes (VS Code slugifier) | No | Same IDs in both |
| Tables | VS Code CSS (`display: block`) | `display: block` | Shared wrapper + `display: table` |
| PlantUML card | Intrinsic/left | Intrinsic/left | Full-width/centered, fit mode |
| Mermaid card | VS Code full-width/resizable | Inline SVG, centered | Shared card CSS; same fit mode |
| Font size/line height | `markdown.preview.*` | Hard-coded 16/1.5 | Shared variables from settings |
| Diagram theme | Follows VS Code theme | Always light | Add `markdownPreviewKit.export.theme` |
| Frontmatter | `markdown.preview.frontMatter` | Rendered as Markdown | Match the setting (follow-up) |
| Anchor links | Work | Broken | Work |
| Export button | Source + preview | — | Preview only |

Known gaps to decide explicitly:

1. **Diagram theme.** PlantUML/Mermaid colors are baked into SVG. Add
   `markdownPreviewKit.export.theme: "light" | "dark" | "auto"`; `light` default for print;
   `auto` uses OS `prefers-color-scheme` at export time; document that the file does not
   switch diagram colors later. Dual-theme SVGs are a future option.
2. **Frontmatter.** Honor `markdown.preview.frontMatter` (`hide`, `codeBlock`, `table`).
3. **Mermaid theme.** Use the same theme family as preview (`default`/`dark`/`forest`/
   `neutral`) via a setting.

Acceptance: side-by-side screenshots of preview and export for the reference fixture at
`1440px` differ only in expected host chrome; export CSS contains no `display: block` table
rule and no hard-coded `1012px`.

### 3.11 B6 — Preview toolbar and command surface

Current: `package.json` shows **Export HTML…** in the source editor title and the preview
title. Target:

| Context | Title-bar actions |
| :--- | :--- |
| Markdown source editor | **Toggle Preview** (or **Open Preview to the Side**) only |
| Built-in preview (`markdown.preview`) | **Show Source** + **Export HTML…** |
| Markdown preview custom editor (`vscode.markdown.preview.editor`) | **Show Source** + **Export HTML…** |
| Rich Markdown editor (`vscode.markdown.editor`) | **Show Source** + **Export HTML…** |
| PlantUML standalone preview | Existing zoom/reset/export/source actions |

Add a wrapper command with an icon:

```jsonc
{
  "command": "markdownPreviewKit.markdown.togglePreview",
  "title": "Toggle Markdown Preview",
  "category": "Markdown",
  "icon": "$(preview)"
}
```

Register it to delegate to the built-in command:

```ts
vscode.commands.registerCommand('markdownPreviewKit.markdown.togglePreview', () =>
  vscode.commands.executeCommand('markdown.togglePreview'));
```

Menus:

```jsonc
"editor/title": [
  {
    "command": "markdownPreviewKit.markdown.togglePreview",
    "when": "editorLangId =~ /^(markdown|prompt|instructions|chatagent|skill)$/ && !notebookEditorFocused",
    "group": "navigation@1"
  },
  {
    "command": "markdownPreviewKit.markdown.togglePreview",
    "when": "activeWebviewPanelId == 'markdown.preview' || activeCustomEditorId == 'vscode.markdown.preview.editor' || activeCustomEditorId == 'vscode.markdown.editor'",
    "group": "navigation@1"
  },
  {
    "command": "markdownPreviewKit.markdown.exportHtml",
    "when": "activeWebviewPanelId == 'markdown.preview' || activeCustomEditorId == 'vscode.markdown.preview.editor' || activeCustomEditorId == 'vscode.markdown.editor'",
    "group": "navigation@2"
  }
]
```

Remove the `editorLangId =~ …` export title item. Keep Command Palette export commands
and the source `editor/context` offline/CDN export items. The built-in
`markdown.togglePreview` (`Shift+Cmd+V` / `Shift+Ctrl+V`) already toggles; no new
conflicting binding.

If a single toggle with a dynamic icon is preferred, contribute two commands
(`openPreview` with `$(open-preview)`, `showSource` with `$(file-code)`) and show one per
context. The wrapper above is simpler and matches the built-in behavior.

Acceptance: source title has no export button; preview title has source + export; export
still works from Command Palette and context menu; toggle returns to the same source editor
and preserves cursor/scroll.

### 3.12 B7 — PlantUML/Mermaid diagram UX parity

What Mermaid does today: full-width centered container, resizable block, optional
`maxHeight`, controls on hover/focus, zoom out/in, reset pan/zoom, pan toggle, mouse
navigation.

PlantUML currently: left-aligned stage, intrinsic SVG width, `14 × 14px` corner resize
handle, pointer capture only on the handle, text-label toolbar.

**Fit modes** — add:

```jsonc
"markdownPreviewKit.plantuml.fitMode": {
  "type": "string",
  "enum": ["fit", "actual", "stretch"],
  "default": "fit",
  "description": "How inline PlantUML diagrams fill their block. 'fit' scales to the block width and centers; 'actual' uses the intrinsic SVG size; 'stretch' always fills the width."
}
```

```css
.puml-stage {
  display: flex;
  justify-content: center;
  align-items: flex-start;
}

.puml-preview[data-fit="fit"] .puml-stage svg,
.mpk-plantuml[data-fit="fit"] svg {
  width: 100%;
  max-width: 100%;
  height: auto;
}

.puml-preview[data-fit="actual"] .puml-stage svg,
.mpk-plantuml[data-fit="actual"] svg {
  width: auto;
  max-width: 100%;
  height: auto;
}

.puml-preview[data-fit="stretch"] .puml-stage svg,
.mpk-plantuml[data-fit="stretch"] svg {
  width: 100%;
  max-width: none;
  height: auto;
}
```

`fit` is the default to match Mermaid’s full-width behavior while preserving aspect ratio;
`actual` is the escape hatch. Apply the same `data-fit`/CSS to exported PlantUML and
Mermaid figures; override Mermaid inline `max-width` in `fit`/`stretch`.

**Toolbar controls:**

| Group | Buttons |
| :--- | :--- |
| Zoom | Zoom out (`−`), zoom label (`100%`), zoom in (`+`) |
| Reset | Reset zoom/pan |
| Fit | Fit width, Actual size (toggles `data-fit`) |
| Pan | Pan toggle (grab/grabbing cursor) |
| Actions | Copy PlantUML source, Export SVG |

Use inline SVG icons (or guaranteed codicon font) with `aria-label`/`title`; group with
separators; show on hover/focus by default. Add
`markdownPreviewKit.plantuml.controls` (`hover` | `always` | `never`) mirroring
`markdown-mermaid.controls.show`; keep zoom label `aria-live="polite"`.

**Cross-platform resize** — replace corner-only handle with a full-width bottom rail:

```css
.puml-resize-rail {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 10px;
  cursor: ns-resize;
  touch-action: none;
  user-select: none;
  z-index: 3;
}
.puml-resize-rail::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 3px;
  width: 36px;
  height: 3px;
  border-radius: 2px;
  background: var(--vscode-descriptionForeground, #888);
  opacity: 0.55;
}
```

```ts
rail.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  rail.setPointerCapture?.(event.pointerId);
  document.body.classList.add('mpk-resizing');
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onEnd, { once: true });
  window.addEventListener('pointercancel', onEnd, { once: true });
});
```

Rules: `touch-action: none`; `user-select: none` on `body.mpk-resizing`;
`cursor: ns-resize`; measure with `getBoundingClientRect().height`; clamp `minHeight` (80px)
and `maxHeight`; `requestAnimationFrame`; clean up on `lostpointercapture`/`pointerup`/
`pointercancel`/`blur`; fall back to mouse events if `window.PointerEvent` is unavailable;
persist height per block (`vscode.setState` or keyed `Map`; standalone by index); add
**Reset size**; `refreshViewer()` reapplies persisted height/`maxHeight`.

Windows checks: VS Code uses Electron/Chromium; pointer capture can be lost when the cursor
leaves the webview — window-level listeners + `lostpointercapture` cleanup are the fix.
Ensure the rail is above the scrollbar with a non-zero hit area; test 125%/150% scaling and
touch/pen if available.

**Export parity:** both PlantUML and Mermaid use `.mpk-diagram-card` (full width, centered,
border, padding, `overflow-x: auto`); same `fitMode` CSS; print `break-inside: avoid` and
`max-height: none`; no interactive controls in exported HTML.

**Accessibility:** toolbar `role="toolbar"`, `aria-label`, roving tabindex if arrow-key
navigation; zoom label `aria-live`; resize rail `role="separator"`,
`aria-orientation="horizontal"`, `tabindex="0"`, Arrow Up/Down, Home/End; buttons
`type="button"`/`aria-label`/focus ring; respect `prefers-reduced-motion`.

Acceptance: same outer width/centering/border radius/padding for PlantUML and Mermaid at
`1440px`; `fit` fills, `actual` centers; resize works on macOS/Windows with mouse,
trackpad, keyboard; height survives re-render and resets from toolbar; controls keyboard
reachable and accessible.

### 3.13 B — File-level change map

| File | Change |
| :--- | :--- |
| `src/shared/markdownRenderer.ts` | **New.** Shared Markdown-it factory and plugin order. |
| `src/shared/headingAnchors.ts` | **New.** VS Code-compatible heading IDs. |
| `src/shared/tablePlugin.ts` | **New.** Table wrapper and wide-table class. |
| `src/shared/htmlSanitizer.ts` | **New.** Allowlist HTML/CSS sanitizer (DOM-based). |
| `src/shared/cssSafety.ts` | **New.** Extract dangerous-CSS regexes from `svgSanitizer.ts`. |
| `src/shared/documentContract.ts` | **New.** Mode/class/attribute constants. |
| `src/shared/documentStyles.ts` | **New.** Shared CSS tokens and document rules. |
| `src/export/htmlDocumentBuilder.ts` | Use shared renderer; `html` option; heading IDs; table wrapper; compatibility DOM; sanitizer handoff. |
| `src/export/htmlStyles.ts` | New fluid layout, table wrapper CSS, diagram-card CSS, print rules, CSS layers. |
| `src/export/exportCommand.ts` | Read `markdown.styles` and `markdown.preview.*`; pass raw-HTML/theme settings; inline user CSS; warnings. |
| `src/preview/index.ts` | Boot preview chrome; add compatibility classes; table scroll observer. |
| `src/preview/inlineViewer.ts` | Fit modes, icon toolbar, bottom resize rail, persistence, cross-platform events. |
| `src/plantuml/markdownPlugin.ts` | Add `plantuml puml` classes and block identity for persistence. |
| `src/extension.ts` | Register toggle command; apply shared plugins; pass preview settings. |
| `package.json` | New settings, toggle command, revised `editor/title` conditions. |
| `README.md` | Document raw HTML/custom CSS, MPE compatibility, table scrolling, toolbar, fit modes. |
| `test/*` | New fixtures and unit tests; update export/preview tests. |

### 3.14 B — Verification

Automated: `npm run typecheck`, `npm run build`, `npm run check:bundle`, `npm test`.

New tests:

- `test/markdownRenderer.test.ts` — preview/export body parity.
- `test/headingAnchors.test.ts` — CJK, duplicates, punctuation, explicit IDs.
- `test/tablePlugin.test.ts` — wrapper markup, wide class, no double wrapping.
- `test/htmlSanitizer.test.ts` — XSS vectors, safe HTML/CSS preservation, MPE wrappers.
- `test/exportHtml.test.ts` — `for="html-export"`, `.markdown-preview`,
  `markdown.styles`, no visible CSS text, heading IDs, table wrapper.
- `test/exportCommand.test.ts` — raw HTML mode, user CSS inlining, warnings.
- `test/inlineViewer.test.ts` — fit mode, toolbar actions, resize math, persistence.
- `test/toolbarMenus.test.ts` — `package.json` when clauses.
- Visual fixture `test/fixtures/mpe-parity.md` — author CSS, raw wrappers, anchors,
  10-column table, 2-column table, PlantUML, Mermaid, CJK headings.

Manual matrix: macOS/Windows 11/Ubuntu; VS Code Stable/Insiders; `375×812`, `768×1024`,
`1440×900`, `1920×1080`, `2560×1440`; light/dark/high contrast; offline/CDN; reference
fixture/showcase/wide-table; hover/focus toolbar, zoom, pan, fit/actual, resize, reset,
copy, export SVG.

Acceptance checklist:

- [ ] Reference Markdown exports without visible `<style>` text.
- [ ] `.if-summary-table` and `.glossary-table` wrappers present.
- [ ] `#if-01` … `#if-16` links resolve; 0 broken in-document anchors.
- [ ] Content width at `1920px` is `1680px` (87.5%) with symmetric gutters.
- [ ] Wide table scrolls locally; page never scrolls horizontally at `375px`.
- [ ] PlantUML and Mermaid use the same card width/centering.
- [ ] PlantUML `fit` fills; `actual` centers.
- [ ] Resize works on Windows/macOS, survives re-render, resets from toolbar.
- [ ] Source title has no export button; preview title has source + export.
- [ ] Export works from Command Palette and source context menu.
- [ ] XSS fixture neutralized; offline export has no network requests.
- [ ] Typecheck/build/check:bundle/test pass.

### 3.15 B — Known gaps and decisions

- Diagram dark mode is baked into SVG; add an export theme setting and document the
  limitation.
- Frontmatter rendering should honor `markdown.preview.frontMatter`.
- Mermaid theme should match preview.

### 3.16 B — References and what to borrow

**Markdown Preview Enhanced (MPE)** — <https://github.com/shd101wyy/vscode-markdown-preview-enhanced>

- Borrow: `body[for="html-export"]` + `.crossnote.markdown-preview` DOM contract; author
  `<style>`/raw HTML support; one document model for preview/export.
- Do not borrow: Pandoc, code chunks, presentation stack, or expensive MPE internals.

**Markdown Preview Pro (`luongnv89/vscode-markdown-preview`)** — <https://github.com/luongnv89/vscode-markdown-preview>

- Borrow: shared Markdown engine for preview/export (`src/markdownCore.ts`,
  `src/markdownEngine.ts`); DOMPurify/allowlist sanitization before export
  (`src/export/htmlSanitizer.ts`); export-only-from-preview toolbar model.

**VS Code built-ins:** `markdown.styles`, `markdown.preview.*`,
`markdown.preview.frontMatter`, `markdown.togglePreview`, `markdown.showSource`,
`markdown.showPreviewToSide`; custom editor IDs `vscode.markdown.preview.editor`,
`vscode.markdown.editor`; Mermaid settings `controls.show`, `resizable`, `maxHeight`,
`mouseNavigation.enabled`.

---

## 4. Workstream C — Efficiency and architecture

### 4.1 Strengths to preserve

| Area | Implementation | Why it works |
| :--- | :--- | :--- |
| Bundle isolation & security gates | `scripts/build.mjs`, `scripts/check-bundle.mjs` | Keeps `mermaidExport.js` (up to 6 MiB) out of `preview.js` (9.5 MiB limit); enforces Strict-CSP and authored DOM-sink checks. |
| Morphdom-safe hydration | `src/preview/hydrator.ts`, `src/preview/renderQueue.ts` | `WeakMap` state, 100-entry LRU, `preserveStageHeight()`, single-concurrency `RenderQueue`, scoped `PLANTUML_FILE_LOADER`. |
| Deduplicated watchers | `src/plantuml/includeWatcher.ts` | Ref-counted `FileSystemWatcher`s, 200ms debounce, clean disposal. |
| SVG sanitization & confinement | `src/preview/svgSanitizer.ts`, `src/plantuml/includeResolver.ts` | DOMParser + iterative sanitizer; `realpathSync` containment; depth 8 and 512 KiB caps. |

### 4.2 P1 (High) — Double export-worker boot & unconditional `mermaidExport.js` load

**Location:** `src/export/exportCommand.ts` (`exportMarkdownHtml`), `src/export/plantumlBatchRenderer.ts` (`runWorker`).

**Observation:** When a document contains both PlantUML and Mermaid, `exportMarkdownHtml()`
awaits `batchRenderer.render(...)` then `batchRenderer.renderMermaid(...)`. Each call to
`runWorker()` creates/disposes a separate `WebviewPanel` and calls
`buildExportWorkerHtml()` with both `previewJsUri` and `mermaidJsUri`, even for
PlantUML-only or Mermaid-only documents.

**Impact:** Mixed documents pay panel creation, `preview.js` + `mermaidExport.js`
parsing/initialization, and teardown twice; PlantUML-only exports unnecessarily parse
`mermaidExport.js`.

**Recommendation:**

1. Add `renderAll(plantumlBlocks, mermaidBlocks, options)` to `PlantUmlBatchRenderer` so a
   single `WebviewPanel` processes both batches sequentially before disposal.
2. Omit `<script src="${mermaidJsUri}">` from `buildExportWorkerHtml()` when
   `mermaidBlocks.length === 0`.
3. Coordinate with B4’s sanitizer handoff: if the worker also sanitizes HTML, `renderAll`
   should accept an optional `sanitizeHtml` payload so one worker handles diagrams +
   sanitization.

### 4.3 P2 (Medium) — Missing fast path in `hydrateElement()`

**Location:** `src/preview/hydrator.ts` (`hydrateElement`).

**Observation:** On every `vscode.markdown.updateContent`, `hydrateAll()` visits every
`.puml-preview` and executes `decodeUtf8Base64(encodedSource)`, `parseIncludesPayload()`
(base64 + JSON), `parseConfigPayload()` (base64 + JSON), `resolveEffectiveRenderPlan()`
(comment stripping + line scanning), and `computeCacheKey()` before checking
`state.renderedKey === targetKey`.

**Impact:** Editing one paragraph re-decodes/re-parses every unchanged diagram.

**Recommendation:** Store `lastEncodedSource`, `lastEncodedIncludes`, `lastEncodedConfig`,
and `lastThemeMode` on `ElementRenderState`. If all four match via `===` and
`state.renderedKey !== null`, return immediately in `O(1)` before any decoding/parsing/regex.

### 4.4 P2 (Medium) — Unnecessary `fs.realpathSync` and repeated `getSettings()`

**Location:** `src/plantuml/includeResolver.ts` (`resolveLocalIncludes`),
`src/plantuml/markdownPlugin.ts` (`applyPlantUmlPlugin`).

**Observation:**

1. `resolveLocalIncludes()` calls `realpathNative(allowedRoot)` and
   `realpathNative(path.dirname(documentFsPath))` synchronously for every PlantUML fence,
   even when there are no `!include*` or `!theme ... from` directives.
2. `applyPlantUmlPlugin()` calls `deps.getSettings(docUri)` inside the fence rule for every
   fenced block, including non-PlantUML blocks.

**Impact:** Extra synchronous filesystem syscalls and repeated VS Code configuration object
allocations on every render.

**Recommendation:**

1. Run `extractLocalTargets(diagramSource)` first; if empty, return
   `{ payload: { rootBase: VIRTUAL_WS_PREFIX, files: {} }, watchedPaths: [] }` without
   `realpathNative`.
2. In `renderWithWatchSync()`, resolve `deps.getSettings(docUri)` once per render pass and
   cache it in the per-`env` `WeakMap` alongside `watchedPaths`.

### 4.5 P3 (Low) — Export-worker mode runs preview boot setup

**Location:** `src/preview/index.ts` (`boot`).

**Observation:** When `document.documentElement.dataset.mpkMode === 'export'`, `boot()`
still constructs `hydrator`, calls `initStandalonePreview(hydrator)`, runs
`hydrator.hydrateAll()`, and attaches a `MutationObserver` via `observeThemeChanges()`.

**Impact:** Minor allocations and an unused `MutationObserver` in the short-lived worker.

**Recommendation:** Branch on `data-mpk-mode === 'export'` in `boot()` and run only
`initExportWorker(renderToString)`.

### 4.6 P3 (Low / polish) — Deduplication, CSS cache, QuickPick copy

1. **Per-batch diagram deduplication** (`src/preview/exportWorker.ts`): `renderBatch()`
   renders every block. Add a local `Map<string, ExportBlockResult>` keyed by
   `(sourceBase64, includesBase64, configBase64)` to avoid re-rendering duplicates.
2. **Cache `preview.css`** (`src/export/exportCommand.ts`): `readPreviewCss()` reads
   `dist/preview.css` synchronously on every export. Cache in memory or per
   `extensionUri.fsPath`; the asset is immutable per build.
3. **Fix stale QuickPick copy** (`src/export/exportCommand.ts`): the `CDN Hosted` item’s
   detail text is stale relative to the README and actual renderer behavior. Update it to
   describe what is actually loaded.

### 4.7 C — Suggested implementation order

| Priority | Change | Effort | Primary files |
| :--- | :--- | :--- | :--- |
| **1 (P1)** | Single-panel `renderAll()` + conditional `mermaidExport.js` load | Medium | `src/export/plantumlBatchRenderer.ts`, `src/export/exportCommand.ts`, `src/preview/exportWorker.ts` |
| **2 (P2)** | Raw attribute fast-path in `hydrateElement()` | Small | `src/preview/hydrator.ts` |
| **3 (P2)** | Early return before `realpathNative()` + per-render `getSettings()` cache | Small | `src/plantuml/includeResolver.ts`, `src/plantuml/markdownPlugin.ts` |
| **4 (P3)** | Mode branch in `boot()`, batch dedup, `readPreviewCss()` cache, QuickPick copy | Small | `src/preview/index.ts`, `src/preview/exportWorker.ts`, `src/export/exportCommand.ts` |

### 4.8 C — Verification

- Export a mixed PlantUML+Mermaid document; assert one worker boot (instrument
  `runWorker`/panel creation in a test or log).
- Export a PlantUML-only document; assert `mermaidExport.js` is not loaded.
- Hydration test: render a document with N diagrams, edit one paragraph, assert unchanged
  diagrams take the fast path (no decode/parse calls; spy on helpers).
- Include test: a fence with no `!include` does not call `realpathNative`.
- Settings test: one `getSettings` call per render pass.
- Export worker mode test: `boot()` in export mode does not create a hydrator/observer.
- Performance smoke: large document edit/render time before/after (manual or benchmark).
- Bundle check still passes.

---

## 5. Unified roadmap and sequencing

### 5.1 Milestones

| Milestone | Version | Contents | Exit criteria |
| :--- | :--- | :--- | :--- |
| **M0 — CJK correctness** | `0.2.2` | Workstream A verification/release | CI green; packaged VSIX verified on macOS/Windows; CJK fixture renders in preview/standalone/export; release notes |
| **M1 — Parity foundation** | `0.3.0` | B1 shared renderer/contract, B4 raw HTML/CSS/anchors/MPE compat, B2 layout; C P2 hydration fast path + realpath/settings | Reference export has no visible CSS text, anchors work, content width correct; typecheck/build/test/bundle pass |
| **M2 — Tables + export efficiency** | `0.3.x` | B3 tables; C P1 `renderAll`/conditional Mermaid; C P3 dedup/cache/copy | Wide table scrolls locally; mixed export boots one worker; PlantUML-only export skips Mermaid bundle |
| **M3 — WYSIWYG + UX** | `0.4.0` | B5 settings/CSS parity; B6 toolbar; B7 diagram fit/controls/Windows resize | Preview/export screenshots match; export only in preview; resize works on Windows/macOS |

### 5.2 Dependency graph

```text
A (CJK) ── independent ── release 0.2.2
B1 (shared renderer/contract)
  ├── B4 (raw HTML/CSS/anchors/MPE compat)
  ├── B5 (WYSIWYG settings/CSS)
  └── B2 (layout) ── B3 (tables)
B6 (toolbar) ── independent of B1, but ship with B5/B7
B7 (diagram UX) ── uses B1 CSS tokens; independent of B4
C P1 (renderAll) ── coordinate with B4 sanitizer worker
C P2 (hydrator) ── independent
C P2 (realpath/settings) ── independent
C P3 (boot/dedup/cache) ── after C P1
```

### 5.3 Combined priority table

| Priority | Workstream | Item | Effort | Release |
| :--- | :--- | :--- | :--- | :--- |
| P0 | A | CJK fix verification + VSIX | 0.5–1 day | 0.2.2 |
| P1 | B1/B4 | Shared renderer, raw HTML/CSS, anchors, MPE compat | 2–3 days | 0.3.0 |
| P1 | B2 | Fluid layout correction | 0.5–1 day | 0.3.0 |
| P1 | C P1 | Single export worker + conditional Mermaid | 1–2 days | 0.3.x |
| P2 | B3 | Responsive table wrapper | 1–2 days | 0.3.x |
| P2 | C P2 | Hydrator fast path | 0.5 day | 0.3.0 |
| P2 | C P2 | `realpath`/settings early exits | 0.5 day | 0.3.0 |
| P2 | B5 | WYSIWYG settings/CSS parity | 1–2 days | 0.4.0 |
| P3 | B6 | Toolbar toggle/export visibility | 0.5–1 day | 0.4.0 |
| P3 | B7 | Diagram fit/controls/Windows resize | 2–3 days | 0.4.0 |
| P4 | C P3 | Boot branch/dedup/cache/copy | 0.5–1 day | 0.3.x/0.4.0 |

---

## 6. Combined verification plan

### 6.1 Automated

```bash
npm run typecheck
npm run build
npm run check:bundle
npm test
```

CI matrix: `ubuntu-latest`, `windows-latest`, `macos-latest`.

### 6.2 New/updated tests

| Area | Tests |
| :--- | :--- |
| CJK includes | `virtualPath`, `renderQueue`, `includeResolver`, `markdownPlugin`, `standalonePreview`, `exportWorker` |
| Export parity | `markdownRenderer`, `headingAnchors`, `tablePlugin`, `htmlSanitizer`, `exportHtml`, `exportCommand` |
| Diagram UX | `inlineViewer` fit/controls/resize/persistence |
| Toolbar | `package.json` when clauses (source no export; preview source + export) |
| Efficiency | worker boot count, Mermaid script gating, hydrator fast path, `realpath` early exit, settings cache, export-mode boot |

### 6.3 Manual matrix

| Dimension | Values |
| :--- | :--- |
| OS | macOS, Windows 11, Ubuntu |
| Host | VS Code Stable, VS Code Insiders |
| Viewport | `375×812`, `768×1024`, `1440×900`, `1920×1080`, `2560×1440` |
| Theme | Light, dark, high contrast |
| Export mode | Offline, CDN Hosted |
| Documents | Reference CJK fixture, `examples/showcase.md`, wide-table fixture, mixed PlantUML+Mermaid |
| Interaction | Hover/focus toolbar, zoom, pan, fit/actual, resize, reset, copy, export SVG |

### 6.4 Security checklist

- Raw HTML fixture: scripts, event handlers, `javascript:` URLs, iframes, unsafe CSS all
  neutralized.
- Offline export makes no network requests.
- SVG sanitizer still strips active/unsafe nodes.
- Include traversal/symlink/sibling-prefix protections still pass.
- CSP directives unchanged for offline; CDN CSP remains pinned/SRI.

### 6.5 Performance checklist

- Mixed PlantUML+Mermaid export boots one worker and loads `mermaidExport.js` once.
- PlantUML-only export does not load `mermaidExport.js`.
- Editing one paragraph in a many-diagram document does not re-decode/re-parse unchanged
  diagrams.
- PlantUML fences without includes do not call `realpathNative`.
- One `getSettings` per render pass.
- Export worker mode does not construct the preview hydrator/observer.
- `npm run check:bundle` still passes size ceilings.

---

## 7. Combined risks and mitigations

| Risk | Mitigation |
| :--- | :--- |
| CJK NFC/NFD or case-fold collision | Exact match first; NFC/case fallback only when `caseInsensitive`; keep tests |
| POSIX filename legitimately contains `\` | Rare; treat `\` as separator for cross-platform compatibility; document |
| Windows forbids `?` filenames | Cover `?` only in pure virtual tests |
| Raw HTML/CSS injection | Allowlist sanitizer + Strict-CSP + XSS tests |
| Sanitizer adds a large host dependency | Run in export worker with `DOMParser`; no `jsdom`/DOMPurify in host |
| Author CSS conflicts with MPK defaults | Cascade layers; MPK CSS below author CSS; no `!important` by default |
| MPE compatibility classes trigger third-party CSS | Opt-out `markdownPreviewKit.compat.mpeDom`; document contract |
| Table wrapper changes existing custom CSS | Table remains a real table; `.markdown-body table` still matches; document wrapper |
| `fit` mode makes small diagrams huge | Provide `actual`/`stretch`; default `fit` only fills card |
| Resize persistence breaks when blocks move | Key by stable block index/line; reset on document change if needed |
| Windows pointer capture is lost | Window-level listeners, `lostpointercapture` cleanup, mouse fallback |
| Diagram dark mode baked into SVG | Export theme setting; document; dual-SVG future |
| Export worker sanitizer boot for HTML-only docs | Short-lived worker or host-side fallback; boot only when needed |
| Efficiency changes regress behavior | Add worker-boot/hydration spies; keep existing tests green |
| Built-in preview cannot host a rich toolbar | Use the editor title-bar actions |

---

## 8. Release plan and open decisions

### 8.1 Versioning

- **`0.2.2` (patch):** CJK include fix only. Safe, high-value correctness release.
- **`0.3.0` (feature):** parity foundation (shared renderer/contract, raw HTML/CSS,
  anchors, MPE compatibility, layout) + C P2 efficiency wins.
- **`0.3.x` (patch/minor):** tables, single-worker export, C P3 polish.
- **`0.4.0` (feature):** WYSIWYG settings, toolbar toggle/export visibility, diagram UX.

### 8.2 Open decisions

1. **Raw HTML default:** `sanitize` (recommended for parity) vs `escape` (conservative).
2. **MPE compatibility default:** `true` for export; preview opt-in or default-on?
3. **PlantUML `fitMode` default:** `fit` (Mermaid-like) vs `actual` (current behavior).
4. **Diagram export theme:** `light` default vs `auto` from OS preference.
5. **Table card mode:** ship as opt-in or defer.

### 8.3 Definition of done (combined)

- [ ] CJK fix verified in packaged VSIX on macOS and Windows; CI matrix green.
- [ ] Reference export has no visible CSS text; table wrappers/anchors intact; 0 broken
      in-document links.
- [ ] Preview/export screenshots match for the reference fixture at `1440px`.
- [ ] Wide tables scroll locally; page never scrolls horizontally at `375px`.
- [ ] PlantUML/Mermaid card width/centering match; `fit`/`actual` work; resize works on
      Windows and macOS.
- [ ] Source title has no export button; preview title has source + export.
- [ ] Mixed export boots one worker; PlantUML-only export skips Mermaid bundle.
- [ ] Hydration fast path avoids re-decoding unchanged diagrams.
- [ ] `npm run typecheck`, `npm run build`, `npm run check:bundle`, `npm test` pass.
- [ ] Security and performance checklists pass.

---

## Appendix A — CJK resolver API summary

```ts
export const VIRTUAL_WS_PREFIX = '/__ws__/';

export function toVirtualSeparators(value: string): string;
export function normalizeVirtualPath(value: string): string;
export function toVirtualRootBase(relativeDir: string): string;
export function resolveVirtualPath(
  reqPath: string,
  from: string | null,
  rootBase: string,
): string;
export function virtualPathComparisonKey(
  value: string,
  caseInsensitive: boolean,
): string;
```

Rules: no percent-encoding; raw Unicode; POSIX separators; lexical `.`/`..` collapse;
NFC comparison; case-fold only for case-insensitive hosts; exact match wins.

## Appendix B — Export DOM/CSS contract summary

```html
<body for="html-export" data-mpk-mode="export">
  <main class="mpk-export-page">
    <article class="markdown-body markdown-preview crossnote">…</article>
  </main>
  <footer class="mpk-export-footer">Generated by Markdown Preview Kit</footer>
</body>
```

```html
<body data-mpk-mode="preview">
  <div class="markdown-body markdown-preview crossnote">…</div>
</body>
```

```css
@layer mpk.reset, mpk.base, mpk.compat;

.mpk-export-page { width: 100%; padding-inline: …; }
.mpk-export-page > .markdown-body { max-width: var(--mpk-content-max-width); margin-inline: auto; }
.mpk-table-scroll { overflow-x: auto; }
.mpk-table-scroll > table { display: table; width: max-content; min-width: 100%; }
.mpk-plantuml, .mpk-mermaid { /* shared card */ }
```

## Appendix C — Efficiency findings quick reference

| Priority | Finding | Fix |
| :--- | :--- | :--- |
| P1 | Double export worker boot; unconditional `mermaidExport.js` | `renderAll()` single panel; conditional Mermaid script |
| P2 | Hydrator re-decodes unchanged diagrams | Raw-attribute fast path before decoding |
| P2 | `realpathSync` on include-free fences; repeated `getSettings` | Early return; per-render settings cache |
| P3 | Export mode runs preview boot | Branch on `data-mpk-mode === 'export'` |
| P3 | Duplicate diagrams re-render; `preview.css` re-read; stale QuickPick copy | Per-batch dedup; CSS cache; copy fix |

## Appendix D — One-line diagnoses (for quick reference)

- **CJK includes:** `new URL(...).pathname` percent-encodes the CJK `rootBase`; the map
  uses raw Unicode keys; the lookup never matches. Replace URL resolution with a shared,
  pure virtual-path resolver and normalize only for comparison.
- **Export parity:** the exporter escapes author HTML and uses a separate DOM/CSS design
  system; share the renderer/contract, sanitize raw HTML/CSS, add anchors, and use a local
  table-scroll wrapper.
- **Efficiency:** boot one export worker for both diagram types, skip the Mermaid bundle
  when unused, and add O(1) fast paths before decoding/hydrating unchanged diagrams.
