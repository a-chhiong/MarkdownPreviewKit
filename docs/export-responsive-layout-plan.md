# HTML Export Responsive Layout Plan (Desktop 1080p + Edge-to-Edge Mobile)

**Target:** `markdown-preview-kit` (`v0.2.1`)  
**Goal:** Eliminate wasted horizontal whitespace in exported `.html` documents on `1920×1080` desktop displays while delivering virtually zero horizontal outer margin/padding on mobile screens — with zero-config fluid CSS defaults (**Phase 1 / Option A**) plus an optional fine-tuning setting (**Phase 2 / Option B**).

---

## 1. Current Bottleneck

In [`src/export/htmlStyles.ts`](../src/export/htmlStyles.ts#L124-L143) and [`#L260-L262`](../src/export/htmlStyles.ts#L260-L262):
- `.mpk-export-page` and `.mpk-export-footer` hardcode `max-width: 1012px` (`52.7%` of a `1920px` display, leaving ~`454px` of empty margin per side).
- Mobile viewports (`<= 767px`) still enforce `0.75rem` (`12px`) page padding plus `0.75rem`–`1rem` inside `.mpk-plantuml` / `.mpk-mermaid` containers (`24–28px` lost per side).

---

## 2. Phase 1 — Fluid Zero-Config Default (Option A)

Update `EXPORT_BASE_CSS` in [`src/export/htmlStyles.ts`](../src/export/htmlStyles.ts#L88-L263) with pure CSS custom properties and `clamp()` (zero JavaScript, works identically in **Offline** and **CDN Hosted** exports):

```css
:root {
  --mpk-page-max-width: 1680px;
  --mpk-page-pad-inline: clamp(0.25rem, 5vw - 2rem, 4rem);
}

.mpk-export-page {
  width: 100%;
  max-width: var(--mpk-page-max-width);
  margin-inline: auto;
  padding-block: clamp(1rem, 2vw, 2rem) clamp(2rem, 3vw, 3rem);
  padding-inline: max(var(--mpk-page-pad-inline), env(safe-area-inset-left))
                  max(var(--mpk-page-pad-inline), env(safe-area-inset-right));
}

.mpk-export-footer {
  width: 100%;
  max-width: var(--mpk-page-max-width);
  margin-inline: auto;
  padding-block: 0 2rem;
  padding-inline: max(var(--mpk-page-pad-inline), env(safe-area-inset-left))
                  max(var(--mpk-page-pad-inline), env(safe-area-inset-right));
  color: var(--mpk-muted);
  font-size: 0.8rem;
}
```

### Viewport Behavior Across Screen Sizes

| Viewport | Device Class | Horizontal Padding (per side) | Usable Content Width | Screen Utilization |
| :--- | :--- | :--- | :--- | :--- |
| `375px` | Mobile (iPhone) | `4px` (`0.25rem`) | `367px` | **97.9%** |
| `430px` | Large Mobile | `4px` (`0.25rem`) | `422px` | **98.1%** |
| `640px` | Small Tablet | `4px` (`0.25rem`) | `632px` | **98.8%** |
| `768px` | Tablet | `6.4px` | `755px` | **98.3%** |
| `1280px` | Laptop | `32px` | `1216px` | **95.0%** |
| `1440px` | Desktop / MacBook | `40px` | `1360px` | **94.4%** |
| `1920px` | **1080p Target** | `64px` (capped by `max-width`) | **`1680px`** | **87.5%** |
| `2560px` | QHD / Ultrawide | Centered at `1680px` cap | `1680px` | Prevents overly wide prose lines |

### Mobile & Print Refinements
- **Mobile (`@media (max-width: 640px)`):**
  - Reduce `.mpk-plantuml` and `.mpk-mermaid` padding to `0.25rem` (`border-radius: 4px`) and `.markdown-body pre` horizontal padding to `0.5rem`, maximizing diagram/table width on phones.
  - Retain `env(safe-area-inset-left/right)` so notched devices in landscape remain clear.
- **Print (`@media print`):**
  - Set `.mpk-export-page` and `.mpk-export-footer` to `max-width: none; padding-inline: 0;`.
  - Add `break-inside: avoid;` on `.mpk-plantuml`, `.mpk-mermaid`, and `.markdown-alert`.

---

## 3. Phase 2 — Optional Fine-Tuning Setting (Option B)

Expose an optional VS Code setting `markdownPreviewKit.export.maxWidth` so users can tighten prose width (e.g. `1200px`) or expand to full-bleed (`1800px` / `none`) without touching code.

### Schema & Validation
- **Setting key:** `markdownPreviewKit.export.maxWidth`
- **Type:** `string` (default `""`, meaning use CSS default `1680px`; also accepts any valid CSS length or `"none"`).
- **Allowlist sanitization (CSP / CSS-injection safety):**
  - Validate against `/^(?:none|\d+(?:\.\d+)?(?:px|rem|em|vw|%|ch))$/i` in `src/config.ts`.
  - Any invalid or empty string safely falls back to `""` (never interpolated raw into `<style>`).

### Files to Update

| File | Change |
| :--- | :--- |
| [`package.json`](../package.json) | Add `markdownPreviewKit.export.maxWidth` under `contributes.configuration.properties`. |
| [`src/config.ts`](../src/config.ts) | Add `ExportSettings` (`maxWidth: string`) to `MarkdownPreviewKitConfig` & `DEFAULT_CONFIG`; normalize/validate with CSS length allowlist in `normalizeMarkdownPreviewKitConfig()` and read in `getMarkdownPreviewKitConfig()`. |
| [`src/export/htmlDocumentBuilder.ts`](../src/export/htmlDocumentBuilder.ts) | Add optional `pageMaxWidth?: string` to `BuildExportHtmlOptions`; when non-empty and valid, emit `:root { --mpk-page-max-width: ${pageMaxWidth}; }` after `EXPORT_BASE_CSS` in `buildExportHtml()`. |
| [`src/export/exportCommand.ts`](../src/export/exportCommand.ts) | Pass `pageMaxWidth: config.export.maxWidth` to `buildExportHtml()` in `exportMarkdownHtml()`. |

---

## 4. Verification Checklist

1. **Automated checks:**
   - `npm run typecheck` (host, preview, test tsconfigs)
   - `npm run build` (esbuild + `check-bundle.mjs` Strict-CSP & size ceilings)
   - `npm test` (including new unit tests for `markdownPreviewKit.export.maxWidth` allowlist validation and `buildExportHtml()` CSS override emission / rejection of unsafe strings)
2. **Manual / Visual checks (Offline & CDN Hosted exports):**
   - Re-export a wide diagram/table spec (`adc-subroutine.md` or `examples/showcase.md`).
   - Verify in browser DevTools responsive mode at `375×812`, `768×1024`, `1440×900`, `1920×1080`, and `2560×1440`:
     - Mobile (`375px`): `document.documentElement.scrollWidth <= window.innerWidth` (horizontal scrolling stays confined inside wide `.mpk-plantuml`, `.mpk-mermaid`, and `table` containers).
     - Desktop (`1920×1080`): content expands to `1680px` (`~87.5%`) with clean centered gutters.
     - Custom setting test: verify `markdownPreviewKit.export.maxWidth` = `"1200px"` and `"none"` update `--mpk-page-max-width` in exported HTML.
   - Print preview (`Cmd+P` / `Ctrl+P`): verify zero side padding and clean page breaks around diagram cards.
