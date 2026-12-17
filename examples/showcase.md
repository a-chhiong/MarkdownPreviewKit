# Markdown Preview Kit Showcase

Open this file in VS Code Markdown Preview (`Ctrl+Shift+V` / `Cmd+Shift+V`) to verify offline PlantUML rendering (Graphviz layout, `!theme`, local `!include` / `!includesub`, Shadow DOM isolation, error handling), Mermaid diagrams (inline), and GitHub Markdown extras (Alerts, Task Lists, Footnotes, Emoji).

---

## 1. Sequence Diagram (`plantuml` + Hyperlinks + UTF-8)

```plantuml
@startuml
title Markdown Preview Hydration Flow
autonumber

actor Author
participant "markdown-it\nPlugin" as Md
participant "Webview\nHydrator" as Web
participant "RenderQueue" as Queue

Author -> Md : Edit Markdown (UTF-8: 你好 / 🚀)
Md --> Web : Emit placeholder <div>
Web -> Queue : Enqueue job (WeakMap state check)
Queue --> Web : Sanitized <svg>
note right of Web
  Mounted inside Shadow DOM.
  [[https://plantuml.com PlantUML Docs]]
end note
@enduml
```

---

## 2. Graphviz Class Diagram (`puml` Alias)

Exercises `viz-global-nowasm.js` layout without WebAssembly.

```puml
@startuml
interface RenderJob {
  +el: HTMLElement
  +key: string
  +source: string
  +includes: Record<string, string>
}

class RenderQueue {
  -pendingByEl: Map<HTMLElement, RenderJob>
  -running: boolean
  +enqueue(job: RenderJob): void
}

class LruCache<K, V> {
  -maxEntries: number
  +get(key: K): V | undefined
  +set(key: K, value: V): void
}

class SvgSanitizer {
  +sanitizeAndMount(stage: HTMLElement, svg: string): void
}

RenderQueue --> RenderJob : processes
RenderQueue --> LruCache : caches SVGs
RenderQueue --> SvgSanitizer : mounts output
@enduml
```

---

## 3. Omitted `@startuml` / `@enduml`

Verifies implicit diagram wrapping when `@startuml` and `@enduml` are omitted.

```plantuml
Alice -> Bob : Hello without @startuml
Bob --> Alice : Rendered seamlessly!
```

---

## 4. Offline `!theme` Support

Explicit `!theme` directives take precedence over `defaultTheme` and automatic dark-mode fallback.

```plantuml
@startuml
!theme cerulean-outline

start
:Parse Markdown fence;
if (Cache hit in LruCache?) then (yes)
  :Mount cached SVG;
else (no)
  :Enqueue in RenderQueue;
  :Sanitize & mount SVG;
endif
stop
@enduml
```

---

## 5. Local `!include`

### Resolves `examples/shared.puml` safely within the workspace boundary and refreshes on edits to `shared.puml`.

```plantuml
@startuml
!include ./shared.puml

User -> Preview : Open showcase.md
Preview -> Host : Parse fenced block + !include
Host --> Preview : Base64 payload + includes map
Preview -> Engine : Render with scoped PLANTUML_FILE_LOADER
Engine --> Preview : Vector SVG
@enduml
```

### Resolves `examples/測試/sample.puml` safely within the workspace boundary and refreshes on edits to `sample.puml`.

```plantuml
@startuml
!include ./測試/sample.puml
@enduml
```

---

## 6. Local `!includesub` (`puml`)

Includes only the `!startsub ACTORS` and `!startsub FOOTER` sections from `examples/shared.puml`.

```puml
@startuml
!includesub ./shared.puml!ACTORS

User -> Preview : Toggle Light / Dark theme
Preview -> Engine : Re-hydrate with new ThemeMode
Engine --> Preview : Theme-matched SVG

!includesub ./shared.puml!FOOTER
@enduml
```

---

## 7. Shadow DOM `<defs>` & Style Isolation

Two diagrams on the same page using different `skinparam` palettes and gradients should never bleed styles into each other or into VS Code's Markdown preview.

```plantuml
@startuml
skinparam backgroundColor #FFF8E7
skinparam component {
  BackgroundColor #FFE082/#FFB300
  BorderColor #E65100
}
[Alpha Component] --> [Beta Service]
@enduml
```

```plantuml
@startuml
skinparam backgroundColor #E8F5E9
skinparam component {
  BackgroundColor #A5D6A7/#43A047
  BorderColor #1B5E20
}
[Gamma Worker] --> [Delta Store]
@enduml
```

---

## 8. Intentional Syntax Error Card

Malformed PlantUML should render an isolated, accessible error card via `textContent` without breaking any other diagrams on the page.

```plantuml
@startuml
this is not valid plantuml syntax -> -> ???
@enduml
```

---

## 9. GitHub Alerts (`markdownPreviewKit.github.alerts`)

> [!NOTE]
> Useful information that users should know, even when skimming content.

> [!TIP]
> Helpful advice for doing things better or more easily:
> - Supports nested lists, `inline code`, and **formatting** completely offline :bulb:
> - Adapts borders and inline SVGs cleanly across Light, Dark, and High-Contrast themes.

> [!IMPORTANT]
> Key prerequisite information users need to know to achieve their goal[^1].

> [!WARNING]
> Urgent info that needs immediate user attention to avoid subtle configuration issues.

> [!CAUTION]
> Advises about risks or destructive outcomes before running a command.

> Standard Markdown blockquotes without a `[!TYPE]` tag continue to render as ordinary blockquotes.

---

## 10. GitHub Task Lists (`markdownPreviewKit.github.taskLists`)

Unordered and nested task lists:

- [x] Offline PlantUML diagrams (`@plantuml/core` + `wasm2js` Graphviz) :rocket:
- [x] GitHub Alerts, Task Lists, Footnotes, and Emoji shortcodes :+1:
  - [ ] Toggle any `markdownPreviewKit.*` setting live without reloading VS Code

Ordered task list:

1. [x] Build extension and preview bundles under Strict CSP :tada:
2. [ ] Visually inspect `examples/showcase.md` in VS Code Markdown Preview

---

## 11. Emoji Shortcodes, Footnotes & Native GFM Coexistence

GitHub `:shortcode:` syntax expands inline (:rocket:, :sparkles:, :+1:, :checkered_flag:, :warning:), while ASCII emoticons like :) or :/ and URLs such as https://plantuml.com stay untouched[^kit].

Aligned GFM table alongside ~~legacy setup steps~~:

| Feature | Provider | Offline | Setting Key |
| :--- | :---: | :---: | :--- |
| PlantUML (`plantuml`, `puml`) | Markdown Preview Kit | :white_check_mark: | `markdownPreviewKit.plantuml.enabled` |
| Mermaid (`mermaid`, `.mmd`) | Markdown Preview Kit | :white_check_mark: | `markdownPreviewKit.mermaid.enabled` |
| Alerts (`NOTE`..`CAUTION`) | Markdown Preview Kit | :white_check_mark: | `markdownPreviewKit.github.alerts` |
| Task Lists (`- [ ]` / `- [x]`) | Markdown Preview Kit | :white_check_mark: | `markdownPreviewKit.github.taskLists` |
| Footnotes & Emoji | Markdown Preview Kit | :white_check_mark: | `markdownPreviewKit.github.footnotes` / `emoji` |
| Tables, Math | Markdown Preview Kit / VS Code Built-in | :white_check_mark: | Responsive table wrapper / native `markdown-language-features` |

### The MPK Capability Matrix (Wide, Aligned & Rich Cells)

This 9-column table exercises the responsive `mpk-table-wide` scroll frame, mixed column alignment, inline code, **bold**, *italic*, ~~strikethrough~~, [links](https://github.com/a-chhiong/MarkdownPreviewKit), `:emoji:` shortcodes, footnote references[^matrix], math $E = mc^2$, `<br>` line breaks, and escaped pipes (`a \| b`):

| Capability | Trigger / Syntax | Engine | Theme Controls | Offline | Preview | HTML Export | Setting(s) | Notes |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- | :--- |
| **PlantUML diagrams** | `plantuml` or `puml` fences<br>`@startuml … @enduml` | TeaVM + **Graphviz** (`wasm2js`) | `!theme`, `defaultTheme`, `autoDarkMode` | :white_check_mark: | Shadow DOM inline viewer with zoom / fit / pan | Sanitized inline `<svg>` | `markdownPreviewKit.plantuml.*` | Local `!include` / `!includesub` with CJK paths |
| **Mermaid diagrams** | `mermaid` fence<br>standalone `.mmd` file | Bundled **Mermaid** 12 | `lightModeTheme`, `darkModeTheme` (`vscode`, `forest`, …) | :white_check_mark: | Shadow DOM inline viewer + live theme switching | Sanitized inline `<svg>` | `markdownPreviewKit.mermaid.*` | `!include ./diagram.mmd`; shared preview/export engine |
| **GitHub Alerts** | `> [!NOTE]` … `> [!CAUTION]` | `@mdit/plugin-alert` | Inherits VS Code theme | :white_check_mark: | Colored callout cards | Preserved | `markdownPreviewKit.github.alerts` | Inline SVG Octicons, `aria-hidden="true"` |
| **Task lists** | `- [ ]` / `- [x]`<br>ordered `1. [x]` | `@mdit/plugin-tasklist` | VS Code checkbox palette | :white_check_mark: | Styled native checkboxes | Preserved | `markdownPreviewKit.github.taskLists` | Nested lists supported |
| **Footnotes & emoji** | `[^1]` + `[^1]: …`<br>`:rocket:` / `:+1:` | `@mdit/plugin-footnote` + `markdown-it-emoji` | Text colors only | :white_check_mark: | Back-reference links + Unicode emoji | Preserved | `markdownPreviewKit.github.footnotes` / `emoji` | Emoticons like `:)` stay untouched |
| **Responsive tables** | GFM pipe tables<br>> 4 columns = wide | MPK table wrapper | Inherits VS Code / export theme | :white_check_mark: | Local horizontal scroll on hover | Local scroll frame + print rules | Built-in (no toggle) | Escaped pipe: `a \| b`; sticky first column |
| **HTML export** | `MPK: Export HTML…`<br>*(Offline or CDN Hosted)* | Shared Markdown-it pipeline | `light`, `dark`, `auto` | :white_check_mark: | Preview & export share `preview.css` | Self-contained `.html` | `markdownPreviewKit.export.*` | MPE-compatible DOM (`.markdown-preview`, `.crossnote`, `.puml`, `.mermaid`) |
| **Math (VS Code)** | `$E = mc^2$` / `$$…$$` | KaTeX | Inherits theme | :white_check_mark: | Built-in VS Code math | CDN mode: pinned KaTeX<br>Offline: stays text | Native `markdown.math.*` | Coexists with MPK features |

```diff
- !include http://localhost:8080/plantuml/svg/...
+ ```plantuml (100% offline inside Shadow DOM)
```

---

## 12. Inline Mermaid Diagrams

Markdown Preview Kit renders `mermaid` fences in the preview with the bundled Mermaid engine and exports them to inline `<svg>` at export time, so the preview, standalone `.mmd` preview, and offline/CDN exports stay consistent and self-contained.

```mermaid
flowchart LR
  A[Markdown] --> B{Diagram type?}
  B -->|plantuml| C[PlantUML engine]
  B -->|mermaid| D[Mermaid engine]
  C --> E[Sanitized SVG]
  D --> E
  E --> F[Preview or exported HTML]
```

```mermaid
sequenceDiagram
  participant User
  participant Preview
  participant Exporter
  User->>Preview: Edit Markdown
  Preview->>Preview: Render Mermaid client-side
  User->>Exporter: Export HTML
  Exporter->>Exporter: Batch render to SVG
  Exporter-->>User: Self-contained .html
```

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Rendering: content changes
  Rendering --> Ready: SVG mounted
  Ready --> Rendering: theme changes
  Ready --> [*]
```

```mermaid
%%{init: {'gantt': {'useWidth': 900}}}%%
gantt
  title Export pipeline
  dateFormat YYYY-MM-DD
  axisFormat %b %d
  todayMarker off
  section Markdown
  Parse blocks :a1, 2026-01-01, 1d
  section Diagrams
  Render diagrams :a2, after a1, 2d
  section Output
  Write HTML :a3, after a2, 1d
```

```mermaid
pie title Diagram sources in this showcase
  "PlantUML" : 8
  "Mermaid" : 5
  "GitHub extras" : 3
```

---

## 13. Intentional Mermaid Syntax Error

Malformed Mermaid should render as an inline error card in exported HTML without breaking other diagrams.

```mermaid
graph TD
  A --> B
  this is not valid mermaid syntax ???
```

[^1]: Alerts use `@mdit/plugin-alert` with `deep: true` and accessible `aria-hidden="true"` inline Octicon SVGs.
[^kit]: Footnotes support multi-line text and `inline code`, jumping cleanly between bottom definitions and the reference via backref links.
[^matrix]: This wide table cell intentionally combines **bold**, *italic*, ~~strikethrough~~, `inline code`, [links](https://github.com/a-chhiong/MarkdownPreviewKit), :rocket:, and escaped pipes to verify rich inline rendering inside table cells.
