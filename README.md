# Markdown Preview Kit

A lightweight, **100% offline** companion extension to VS Code's built-in Markdown preview (`markdown-language-features`):

- **Single `.vsix` install:** Zero external dependencies — no Java, Graphviz binary, or PicoWeb server required.
- **Offline PlantUML & Mermaid diagrams:** Render diagrams directly inside VS Code's native Markdown preview and standalone `.puml` / `.mmd` files.
- **GitHub Markdown extras:** Adds Alerts, Task Lists, Footnotes, and Emoji shortcodes.
- **Standalone HTML export:** Export rendered Markdown—including inline PlantUML and Mermaid diagrams—to fully offline or CDN-hosted `.html` files.

> [!NOTE]
> VS Code already ships native preview support for GFM tables, strikethrough, autolinks, and KaTeX math. Markdown Preview Kit adds offline PlantUML and Mermaid rendering, GitHub Markdown extras, standalone diagram previews, and standalone HTML export.

---

## Features

### PlantUML Diagrams

| Feature | Details |
| --- | --- |
| **Offline Engine** | Bundled `@plantuml/core` (TeaVM) + pure-JS Graphviz (`wasm2js`); no Java, Graphviz binary, Wasm, or network calls. |
| **`Strict` Preview Security** | Runs under VS Code's default `Strict` CSP with no `'unsafe-eval'` or `'wasm-unsafe-eval'`. |
| **Shadow DOM `<svg>`** | Inline vector output with text selection, `Ctrl+F` / `Cmd+F` search, clickable `[[...]]` links, and isolated `<defs>`/`<style>`. |
| **Inline Diagram Viewer** | Hover toolbar with icon buttons and tooltips for zoom in/out/reset, **Fit** / **Actual** size, **Copy** PlantUML source, and **Export SVG**. `Alt`/`Ctrl` + wheel zooms and drag to pan when zoomed. Diagram height is controlled by `markdownPreviewKit.plantuml.maxHeight`. |
| **Live Theme Switching** | Adapts to Light, Dark, and High-Contrast (Dark & Light) themes (`!theme` > `defaultTheme` > `autoDarkMode`). |
| **Local `!include` & Refresh** | Workspace-confined `!include*`, `!includesub`, and `!theme ... from` resolution with auto-refresh on `.puml` edits. Unicode/CJK file and directory names are supported on macOS, Windows, and Linux. |

### Standalone PlantUML Files

| Feature | Details |
| --- | --- |
| **Syntax Highlighting** | TextMate highlighting (grammar vendored from [jebbs/vscode-plantuml](https://github.com/qjebbs/vscode-plantuml), MIT — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)), comment toggling (`'` / `/' ... '/`), and code folding for `.puml` files and `plantuml` / `puml` Markdown code blocks. |
| **Side-by-Side Preview** | Preview `.puml`, `.plantuml`, `.wsd`, `.pu`, and `.iuml` files directly via `Ctrl+K V` / `Cmd+K V`, `Ctrl+Shift+V` / `Cmd+Shift+V`, or the editor title preview button. |
| **Live Refresh & Includes** | Debounced live updates on `.puml` edits and watched `!include` changes using the same offline TeaVM + `wasm2js` engine. |
| **Zoom & Export SVG** | Built-in VS Code editor-title toolbar actions (`-`, `100%`, `+`, **Export SVG**, **Show Source**) plus `Ctrl+=` / `Ctrl+-` / `Ctrl+0` shortcuts (`Cmd` on macOS). |

### Mermaid Diagrams

| Feature | Details |
| --- | --- |
| **Offline Engine** | Bundled Mermaid engine renders `mermaid` fences in the Markdown preview and standalone `.mmd` files completely offline. |
| **Shared Renderer & Theme** | Preview, standalone `.mmd` preview, and HTML export use the same renderer configuration (`classic` look, `dagre` layouts), themes (`vscode`, `default`, `base`, `forest`, `dark`, `neutral`), and sanitized SVG output. |
| **Inline Diagram Viewer** | Hover toolbar with zoom, reset, **Fit** / **Actual** size, **Copy** Mermaid source, and **Export SVG**; theme colors update live when VS Code switches light/dark themes. |
| **Local `!include` & Refresh** | Workspace-confined `!include ./diagram.mmd` expansion with nested includes, cycle detection, and auto-refresh when included files change. |

### Standalone Mermaid Files

| Feature | Details |
| --- | --- |
| **Language Support** | `.mmd` and `.mermaid` files use the `mermaid` language ID. |
| **Syntax Highlighting** | TextMate grammar vendored from [bpruitt-goddard/vscode-mermaid-syntax-highlight](https://github.com/bpruitt-goddard/vscode-mermaid-syntax-highlight) (MIT) highlights standalone `.mmd`/`.mermaid` files and fenced `mermaid` blocks in Markdown. |
| **Side-by-Side Preview** | Preview standalone Mermaid files via `Ctrl+K V` / `Cmd+K V`, `Ctrl+Shift+V` / `Cmd+Shift+V`, the editor title preview button, or the Command Palette (`MPK: Open Mermaid Preview to the Side` / `MPK: Open Mermaid Preview`). |
| **Viewer Controls** | Same arrangement as the PlantUML standalone viewer: plain canvas with editor-title **Zoom Out**, **Reset Zoom**, **Zoom In**, **Export SVG**, and **Show Source** actions (plus `Ctrl+=` / `Ctrl+-` / `Ctrl+0`). |
| **Live Refresh & Includes** | Debounced live updates on edits and watched `!include` changes, with the same theme settings as the Markdown preview. |

### GitHub Markdown Extras

| Feature | Details |
| --- | --- |
| **Alerts** | `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]` callouts with inline SVG Octicons and theme styling. |
| **Task Lists** | `- [ ]` / `- [x]` and ordered task items rendered as GitHub-style checkboxes: visible gray borders, vibrant blue checked state, and a white tick. |
| **Footnotes** | `[^1]` inline references and `[^1]: ...` definitions with back-reference navigation. |
| **Emoji Shortcodes** | Expands `:rocket:`, `:+1:`, etc. to Unicode emoji while preserving ASCII emoticons (`:)`) and URLs. |

### Standalone HTML Export

| Feature | Details |
| --- | --- |
| **Offline Export** | Writes a self-contained `.html` file with inline CSS, sanitized inline PlantUML and Mermaid `<svg>` diagrams, and embedded local/remote images. Zero external scripts, stylesheets, or network requests. |
| **CDN-Hosted Export** | Writes a lightweight `.html` file that references pinned, SRI-verified CDN assets for GitHub Markdown CSS, syntax highlighting, and KaTeX—while PlantUML, Mermaid, and images remain inline and offline-rendered. |
| **GitHub Markdown Fidelity** | Alerts, task lists, footnotes, emoji shortcodes, tables, and code blocks are included in the exported document. |
| **Mermaid Theme Parity** | Exported Mermaid diagrams use the same `markdownPreviewKit.mermaid.*` renderer, themes, fit mode, and error-card styling as the Markdown preview and standalone `.mmd` preview. |

---

## Installation (from GitHub Releases)

Download `markdown-preview-kit-<version>.vsix` (and optional `.sha256`) from [GitHub Releases](../../releases).

### Option 1 — VS Code UI
1. Open the **Extensions** view (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Click the **`...`** menu in the top-right corner of the Extensions panel.
3. Choose **Install from VSIX...** and select the downloaded `.vsix` file.

### Option 2 — CLI
```bash
code --install-extension markdown-preview-kit-<version>.vsix
```

Optional integrity verification:
```bash
sha256sum -c markdown-preview-kit-<version>.vsix.sha256
```

### Conflicting PlantUML Extensions
If PlantUML blocks show `No PlantUML server, specify one with "plantuml.server"` instead of rendering offline, another Markdown PlantUML extension (such as `jebbs.plantuml`) is intercepting `plantuml` / `puml` fences first in VS Code's Markdown preview.

Disable or uninstall `jebbs.plantuml` in VS Code (Extensions → `jebbs.plantuml` → **Disable** or **Uninstall**, then reload the window), or via CLI:
```bash
code --uninstall-extension jebbs.plantuml
```

---

## Configuration

All PlantUML, Mermaid, GitHub Markdown, and table style features can be configured individually via `markdownPreviewKit.*` settings without reloading VS Code.

### PlantUML Settings

PlantUML fences are recognized from `plantuml` and `puml` code blocks (case-insensitive).

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `markdownPreviewKit.plantuml.enabled` | `boolean` | `true` | Enable offline rendering for PlantUML fenced code blocks. |
| `markdownPreviewKit.plantuml.maxSvgSize` | `number` | `8192` | Maximum allowed SVG width/height in pixels before failing safely (`0` disables the limit). |
| `markdownPreviewKit.plantuml.maxHeight` | `string` | `""` | CSS `max-height` for inline diagrams in the Markdown preview (for example `400px` or `50vh`). Empty means unlimited. |
| `markdownPreviewKit.plantuml.fitMode` | `string` | `"actual"` | How diagrams fill their block: `actual` keeps the intrinsic SVG size (default), `fit` scales to the available width, and `stretch` always fills the width. |
| `markdownPreviewKit.plantuml.defaultTheme` | `string` | `""` | Fallback `!theme` applied when a diagram has no explicit `!theme` directive. |
| `markdownPreviewKit.plantuml.autoDarkMode` | `boolean` | `true` | Automatically render in dark mode when VS Code uses a dark or high-contrast dark theme. |
| `markdownPreviewKit.plantuml.enableLocalIncludes` | `boolean` | `true` | Resolve local `!include*` and `!theme ... from` directives inside the workspace boundary. |
| `markdownPreviewKit.plantuml.includeMaxDepth` | `number` | `8` | Maximum nesting depth (`1`–`20`) for local `!include` resolution. |

### GitHub Markdown Settings

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `markdownPreviewKit.github.alerts` | `boolean` | `true` | Render GitHub Alert blockquotes (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`). |
| `markdownPreviewKit.github.taskLists` | `boolean` | `true` | Render Markdown task list items (`- [ ]`, `- [x]`) with styled checkboxes. |
| `markdownPreviewKit.github.footnotes` | `boolean` | `true` | Render Markdown footnotes (`[^1]` and `[^1]: ...`). |
| `markdownPreviewKit.github.emoji` | `boolean` | `true` | Render `:shortcode:` GitHub emojis without converting ASCII emoticons like `:)`. |

### Table Settings

Markdown tables use the same visual style in the built-in preview and exported HTML. Every preset keeps the shared responsive scroll frame, so wide tables scroll horizontally inside the page.

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `markdownPreviewKit.table.style` | `string` | `"unified"` | Table appearance: `unified` (clean horizontal row separators, default), `github` (full cell borders, alternating row shading, content-sized width, bold header), `striped` (tinted header and zebra rows without vertical borders), `bordered` (full cell grid with tinted header), or `minimal` (header underline only). |

### Mermaid Settings

Mermaid fences are recognized from `mermaid` code blocks. The same settings drive Markdown preview, standalone `.mmd` preview, and HTML export, and are available in VS Code's Settings UI:

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `markdownPreviewKit.mermaid.enabled` | `boolean` | `true` | Enable offline Mermaid rendering in Markdown preview, standalone `.mmd` preview, and HTML export. |
| `markdownPreviewKit.mermaid.lightModeTheme` | `string` | `"vscode"` | Mermaid theme for light color mode: `vscode`, `base`, `forest`, `dark`, `default`, or `neutral`. |
| `markdownPreviewKit.mermaid.darkModeTheme` | `string` | `"vscode"` | Mermaid theme for dark color mode: `vscode`, `base`, `forest`, `dark`, `default`, or `neutral`. |
| `markdownPreviewKit.mermaid.fitMode` | `string` | `"actual"` | How inline Mermaid diagrams in Markdown preview and exported HTML fill their block: `actual` keeps the intrinsic SVG size (default), `fit` scales to the available width, and `stretch` always fills the width. |
| `markdownPreviewKit.mermaid.enableLocalIncludes` | `boolean` | `true` | Resolve local `!include` directives inside Mermaid fences and standalone `.mmd` files within the workspace boundary. |
| `markdownPreviewKit.mermaid.includeMaxDepth` | `number` | `10` | Maximum nesting depth (`1`–`20`) for local Mermaid `!include` resolution. |

`vscode` derives a Mermaid `base` theme from the active VS Code color theme in preview and standalone preview. In HTML export, `light` uses `lightModeTheme`, `dark` uses `darkModeTheme`, and `auto` uses the theme for the current VS Code color mode; the `vscode`-derived theme is reproduced from the active VS Code theme when the export color mode matches it, otherwise export falls back to Mermaid's `default` (light) or `dark` (dark) theme.

### Export Settings

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `markdownPreviewKit.export.rawHtml` | `string` | `"sanitize"` | `sanitize` keeps safe author HTML/CSS (wrappers, anchors, tables, `<style>` blocks) and removes scripts, event handlers, iframes, and unsafe CSS. `escape` shows raw HTML as text. |
| `markdownPreviewKit.export.maxWidth` | `string` | `""` | Maximum exported content width (`1680px`, `80rem`, `none`, …). Empty uses the fluid 1680px default. |
| `markdownPreviewKit.export.theme` | `string` | `"light"` | Export color theme: `light`, `dark`, or `auto` (current VS Code theme at export time). Diagram colors are baked into the exported SVG. |

Exports also honor VS Code's standard `markdown.preview.breaks`, `markdown.preview.linkify`, `markdown.preview.typographer`, `markdown.preview.frontMatter`, `markdown.preview.fontFamily`, `markdown.preview.fontSize`, and `markdown.preview.lineHeight` settings. MPK contributes `markdown.preview.breaks: true` by default, so soft line breaks inside paragraphs/blockquotes render as separate lines like MPE; set it to `false` for CommonMark's space-joining behavior. Local `markdown.styles` files are read, sanitized, and inlined; remote stylesheet URLs are currently skipped.

---

## Exporting Markdown to HTML

Markdown documents can be exported to a standalone `.html` file in two modes. Use VS Code's built-in **Open Preview** / **Show Source** buttons to move between source and preview; MPK only adds **MPK: Export HTML…** to the preview title. The export button opens a picker for the mode. The Command Palette also lists the two modes directly, and the Markdown editor context menu exposes them as separate items.

| Command | ID | Behavior |
| --- | --- | --- |
| **Markdown: MPK: Export HTML…** | `markdownPreviewKit.markdown.exportHtml` | Toolbar picker for the two modes below. Offline is listed first. |
| **Markdown: MPK: Export HTML (Offline)** | `markdownPreviewKit.markdown.exportHtmlOffline` | Produces a fully self-contained document: inline GitHub Markdown styling, inline `preview.css`, sanitized inline PlantUML and Mermaid `<svg>` diagrams, and local/remote images embedded as `data:` URIs. No CDN, no diagram server, and no network needed to view it. |
| **Markdown: MPK: Export HTML (CDN Hosted)** | `markdownPreviewKit.markdown.exportHtmlCdn` | References pinned, SRI-verified jsDelivr assets for GitHub Markdown CSS, highlight.js, and KaTeX. PlantUML and Mermaid diagrams are still rendered offline and embedded as inline `<svg>`; images are embedded as `data:` URIs. Requires internet to view. |

**Notes:**
- PlantUML diagrams are rendered with the same offline TeaVM + pure-JS Graphviz engine as the preview, then sanitized with the same allowlist rules before being embedded. Export theme defaults to light; `markdownPreviewKit.export.theme` can select dark or auto.
- Author HTML is sanitized by default: wrappers, anchors, tables, task-list checkboxes, safe `<style>` blocks, and safe inline CSS are preserved; scripts, event handlers, iframes, `javascript:` URLs, and unsafe CSS are removed. Set `markdownPreviewKit.export.rawHtml` to `escape` for the previous behavior.
- Exported documents always use the MPE-compatible contract (`body[for="html-export"]`, `.markdown-preview`, `.crossnote`, `.puml`, `.mermaid`) so author CSS written for Markdown Preview Enhanced applies. Heading IDs match VS Code's preview slugifier, and in-document anchors work.
- Markdown tables are wrapped in a local-scroll frame: narrow tables fill the column (except the content-sized `github` style), wide tables scroll horizontally without making the page scroll, and only wide tables reserve/show the thin horizontal scrollbar on hover/focus. The `markdownPreviewKit.table.style` preset is baked into the exported markup so preview and HTML stay consistent.
- Diff fenced code blocks keep line-level add/remove coloring in exported HTML.
- Local `markdown.styles` files and author `<style>` blocks are sanitized and hoisted into `<head>`; they win the cascade over the built-in document styles. Remote stylesheet URLs are currently skipped.
- Mermaid diagrams are rendered to sanitized inline `<svg>` at export time in both modes, using the same bundled Mermaid engine and renderer configuration as the Markdown preview and standalone `.mmd` preview. `$...$` / `$$...$$` math renders through the pinned CDN scripts in CDN mode and stays as text in offline mode.
- Mermaid fences support local `!include ./diagram.mmd` (relative to the Markdown file, workspace-contained, nested, with cycle detection). This is a Markdown Preview Kit extension, not standard Mermaid: the preview and exporter expand it, but other Markdown renderers will not.
- Mermaid diagrams use the `markdownPreviewKit.mermaid.lightModeTheme` / `darkModeTheme` settings: `light` exports use the light-mode theme, `dark` exports use the dark-mode theme, and `auto` uses the theme for the current VS Code mode. Preview, standalone `.mmd`, and export share the same theme, fit, card, and error-card presentation.
- Images are embedded so the exported file never depends on sibling files: local paths are read from disk, and `http(s)` images are downloaded once at export time. Images over 10 MiB each, over the 25 MiB total budget, outside the workspace, or from private/loopback hosts are skipped with a warning. Remote fetching is best-effort and does not affect the exported file's offline behavior.
- Local `!include*` resolution follows the same workspace-containment rules as the live preview. Untitled or virtual documents export without local includes.
- Export asks for the destination first. If diagrams or raw HTML need rendering, a temporary branded **MPK: Preparing HTML Export…** tab shows progress and closes automatically; documents without diagrams/raw HTML export without opening it.
- The toolbar buttons always export the tab they appear on. When invoked from the Command Palette with a non-Markdown tab focused, the command asks you to open a Markdown file instead of guessing at a background document.

---

## Maintainer Workflow: Push vs. Release Routine

Daily pushes and GitHub Releases are **intentionally separated into two explicit steps** so ordinary commits and dependency checks never publish a release automatically.

### Step 1 — Daily Push / PR (`ci.yml` + Dependabot)
- **When it runs:** Every `push` and every `pull_request` targeting `main` (including scheduled Dependabot PRs for `@plantuml/core` and markdown plugin upgrades).
- **What it does:**
  1. Runs `npm run typecheck`, `npm run build` (including the post-build Strict-CSP & bundle-size gate), and `npm test` (including `test/engineSmoke.test.ts` against `examples/showcase.md`) on `ubuntu-latest`, `windows-latest`, and `macos-latest`.
  2. Packages a preview `.vsix` and uploads it as the `vsix-preview` GitHub Actions workflow artifact for manual inspection—**without creating any tag or GitHub Release**.
- **Handling `@plantuml/core` upgrades:** When Dependabot opens an upgrade PR, CI builds `viz-global-nowasm` against the new `@plantuml/core`, validates Strict-CSP & size ceilings, runs the full `examples/showcase.md` smoke suite, and lets you test the downloadable `vsix-preview` artifact before merging.

### Step 2 — Explicit Release (`release.yml`)
- **When it runs:** **Only** when you explicitly push a version tag (`v*.*.*`) or manually trigger `workflow_dispatch` in GitHub Actions (never automatically on `push` to `main`).
- **Release checklist:**
  1. Update `"version"` in `package.json` (`npm version <patch|minor|major> --no-git-tag-version`), commit, and push to `main`.
  2. Confirm `CI` is green (and optionally sanity-check the `vsix-preview` artifact).
  3. Trigger the release either via Git tag or GitHub UI:
     ```bash
     git tag -a v0.1.0 -m "Release v0.1.0"
     git push origin v0.1.0
     ```
     *(Or run **Actions → Release → Run workflow** via `workflow_dispatch`, which validates `package.json`, creates the `v<version>` tag if absent, and publishes.)*
  4. `release.yml` re-runs typecheck, build, CSP/size gates, and tests, then publishes `markdown-preview-kit-<version>.vsix` and `.sha256` to **GitHub Releases**.

---

## Local Development & Verification

```bash
npm install
npm run typecheck   # Checks extension host, browser preview, and test suites separately
npm run build       # Generates cached viz-global-nowasm, bundles dist/, and runs CSP/size gate
npm run watch       # Incremental rebuilds during development
npm test            # Runs Vitest unit + real engine smoke tests
npm run package     # Produces local .vsix package
```

### Live Isolated VS Code Testing
Use the **Run Extension (Isolated Dev Host)** configuration in `.vscode/launch.json` (`F5`), which passes `--disable-extensions` so only this extension and VS Code's built-in `markdown-language-features` run in the dev window—leaving your global VS Code profile and any existing PicoWeb-connected extensions untouched.

Open `examples/showcase.md` (or a standalone `.puml` file) in preview (`Ctrl+Shift+V` / `Cmd+Shift+V`), then check `Developer: Open Webview Developer Tools` to confirm:
- Markdown Preview Security remains on **Strict**.
- PlantUML diagrams render inside `.puml-preview` → `#shadow-root` → `.puml-viewer` → `.puml-viewport` → `.puml-stage` → inline `<svg>`, with the hover toolbar in the same shadow root.
- GitHub Alerts, task lists, footnotes, and emoji shortcodes render cleanly in both Light and Dark themes.
- Zero network requests occur on the **Network** tab.

Run **Markdown: MPK: Export HTML (Offline)** and open the generated file in a browser to confirm inline diagrams and zero network requests. Run **Markdown: MPK: Export HTML (CDN Hosted)** to confirm pinned CDN assets load with SRI while PlantUML diagrams remain inline and server-free.

---

## License

[MIT](LICENSE)
