# Critic MCP (`ui-critic-mcp`)

[![npm version](https://img.shields.io/npm/v/ui-critic-mcp?color=34D399&label=npm)](https://www.npmjs.com/package/ui-critic-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-38BDF8.svg)](./LICENSE)

**Deterministic visual & geometric UI QA for AI coding agents — MCP server + standalone CLI. Zero LLM tokens.**

AI agents love saying *"Done! The UI looks clean"* while mobile has horizontal scroll, badges collide with headlines, buttons clip text, and contrast fails WCAG. **`ui-critic-mcp`** gives Cursor, Claude Code, Antigravity, Windsurf, and CI pipelines a ruthless headless-Chromium DOM X-Ray that pinpoints every layout bug with CSS selectors, pixel coordinates, and annotated screenshots — so your agent fixes the UI in a loop until **`PASS`**.

![Critic MCP Before vs After Comparison](https://raw.githubusercontent.com/Project-etern/critic-mcp/main/assets/demo/before-after.png)

---

## Why `critic-mcp`?

- **0 LLM tokens spent on detection:** Every check is pure deterministic geometry & computed styles inside Playwright Chromium (`~1.2s` for Mobile + Desktop).
- **Zero fluff, strict agent JSON:** Returns `verdict: "PASS" | "REVISE"`, `score: 0..100`, exact CSS selectors, bounding rects, and concrete CSS fixes — plus a compact annotated contact sheet PNG.
- **Built for modern viewports:** Defaults to **Mobile (`390×844`) + Desktop (`1440×900`)**, with first-class presets for **`telegram-mini-app` (`390×780`)** and **`shorts-9x16` (`1080×1920`)** complete with platform safe-zone overlays.
- **Built-in Before / After proof:** `compare_before_after` stitches a side-by-side visual diff sheet and counts exact closed bugs, remaining issues, and regressions.

---

## 30-Second Quickstart

### 1. Run as Standalone CLI

```bash
# Audit any local dev server, production URL, or local HTML file (zero setup)
npx -y ui-critic-mcp audit http://localhost:3000

# Audit with Telegram Mini App & Shorts 9:16 safe zones
npx -y ui-critic-mcp audit http://localhost:3000 -v mobile,desktop,telegram-mini-app

# Compare Before vs After (accepts URLs, HTML files, or saved report.json files)
npx -y ui-critic-mcp compare ./before.html ./after.html -o ./qa-diff
```

> First time using Playwright? If Chromium isn't installed yet (and Chrome/Edge isn't on your system), run `npx playwright install chromium` once.

Exit codes follow standard CI conventions: `0` on `PASS`, `1` on `REVISE`, `2` on runtime error.

### 2. Connect as MCP Server (Cursor / Claude Code / Antigravity / Windsurf)

Add `ui-critic-mcp` to your MCP config (`mcp.json` / `claude_desktop_config.json` / Antigravity MCP settings):

```json
{
  "mcpServers": {
    "critic": {
      "command": "npx",
      "args": ["-y", "ui-critic-mcp"]
    }
  }
}
```

Or point directly to a local clone:

```json
{
  "mcpServers": {
    "critic": {
      "command": "node",
      "args": ["/path/to/critic-mcp/dist/bin/critic-mcp.js"]
    }
  }
}
```

Then prompt your coding agent:

> *"Run `audit_url` on `http://localhost:3000`. Fix every reported CSS/layout bug and keep re-running until `verdict === 'PASS'`. Finish with `compare_before_after`."*

---

## Deterministic DOM X-Ray Rules (8 Detectors · 0 Tokens)

| Rule ID | What It Catches | Severity |
|---|---|---|
| `horizontal-overflow` | Real document horizontal scroll (`scrollWidth > innerWidth`) + exact culprit selector & pixel delta | `critical` |
| `element-overlap` | Real geometric collisions via `getBoundingClientRect` + tight `Range.getClientRects()` text boxes | `critical` / `warning` |
| `text-clipping` | Text clipped by `overflow: hidden/clip` or spilling out of buttons/cards (`scrollWidth > clientWidth`) | `critical` / `warning` |
| `viewport-escape` | Elements protruding past viewport edges (even when `body` hides scrollbars with `overflow-x: hidden`) | `critical` |
| `broken-image` | Failed `<img>` loads (`naturalWidth === 0`) and severe aspect-ratio stretching (`> 1.65×`) | `critical` / `warning` |
| `small-touch-target` | Mobile/touch interactive controls smaller than `44×44px` (with WCAG inline prose link exemption) | `critical` / `warning` |
| `low-contrast` | WCAG 2.1 contrast failures (`< 4.5:1` normal / `< 3.0:1` large) with alpha-composited ancestor backgrounds | `critical` / `warning` |
| `safe-zone-violation` | Foreground controls/text intruding into Telegram Mini App header/bottom bars or Shorts 9:16 HUD zones | `critical` |

---

## Built-In Viewport Presets

| Preset | Resolution | DPR | Safe Zones |
|---|---|---|---|
| `mobile` *(default)* | `390×844` | `2×` | — |
| `desktop` *(default)* | `1440×900` | `1×` | — |
| `telegram-mini-app` | `390×780` | `2×` | Top `56px` TG header · Bottom `34px` gesture/CTA bar |
| `shorts-9x16` | `1080×1920` | `1×` | Top `150px` · Bottom `420px` captions · Right `160px` action rail |
| `tablet` | `768×1024` | `2×` | — |
| Custom `WxH` | e.g. `375x667` or `iphone:375x667` | auto | Custom via JS/TS API |

---

## MCP Tools

### `audit_url`
Audits a URL or local HTML file across one or more viewports, saves annotated PNGs + compact `contact-sheet.png` + `report.json`, and returns strict JSON alongside the contact sheet image:

```json
{
  "tool": "critic-mcp",
  "verdict": "REVISE",
  "score": 2,
  "durationMs": 1204,
  "llmTokensUsed": 0,
  "summary": {
    "totalIssues": 15,
    "critical": 15,
    "warnings": 0,
    "viewportsAudited": 2,
    "viewportsPassed": 0
  },
  "viewports": [
    {
      "viewport": { "name": "mobile", "width": 390, "height": 844 },
      "issues": [
        {
          "id": "M3",
          "rule": "element-overlap",
          "severity": "critical",
          "selector": "#promo-badge",
          "secondarySelector": "#hero-heading",
          "rect": { "x": 36, "y": 90, "width": 114.7, "height": 28.5 },
          "recommendation": "Separate \"#promo-badge\" and \"#hero-heading\" using normal flex/grid flow..."
        }
      ]
    }
  ]
}
```

### `compare_before_after`
Accepts either two saved `report.json` paths OR two live URLs/HTML files. Computes exact `fixed`, `remaining`, and `introduced` issues, `scoreDelta`, and `verdictTransition` (`REVISE → PASS`), and renders `before-after.png`.

---

## Visual Output Gallery

### Contact Sheet (Mobile + Desktop X-Ray with Overflow Gutter)
![Contact Sheet Before](https://raw.githubusercontent.com/Project-etern/critic-mcp/main/assets/demo/contact-sheet-before.png)

### Telegram Mini App Safe-Zone Detection (`-v telegram-mini-app`)
![Telegram Mini App Safe Zone Audit](https://raw.githubusercontent.com/Project-etern/critic-mcp/main/assets/demo/tma-safe-zone.png)

---

## Development & Tests

```bash
npm install
npx playwright install chromium
npm run build
npm test
```

Runs unit tests (WCAG contrast math & presets), live Playwright E2E tests against `demo/broken.html` and `demo/fixed.html`, and an end-to-end MCP stdio client↔server integration test.

---

Built by **Project** · [YouTube](https://www.youtube.com/@Project-etern)
