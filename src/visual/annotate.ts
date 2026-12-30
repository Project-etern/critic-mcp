import fs from "node:fs";
import type { Browser } from "playwright";
import type { AuditIssue, ViewportConfig } from "../types.js";
import { escapeHtml, OBSIDIAN_THEME } from "./theme.js";

export interface AnnotateOptions {
  browser: Browser;
  rawScreenshotPath: string;
  outputPath: string;
  viewport: ViewportConfig;
  screenshotWidth: number;
  screenshotHeight: number;
  issues: AuditIssue[];
}

interface PlacedBadge {
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlaps(a: PlacedBadge, b: PlacedBadge): boolean {
  return !(
    a.x + a.w + 2 <= b.x ||
    b.x + b.w + 2 <= a.x ||
    a.y + a.h + 2 <= b.y ||
    b.y + b.h + 2 <= a.y
  );
}

/**
 * Renders crisp red (critical) and amber (warning) bounding-box markers, numbered callout pins,
 * and optional platform safe-zone guides onto a clean raw viewport screenshot without mutating
 * the audited page's DOM.
 */
export async function renderAnnotatedScreenshot(
  opts: AnnotateOptions,
): Promise<void> {
  const {
    browser,
    rawScreenshotPath,
    outputPath,
    viewport,
    screenshotWidth,
    screenshotHeight,
    issues,
  } = opts;

  const base64 = fs.readFileSync(rawScreenshotPath).toString("base64");
  const W = Math.max(1, Math.round(screenshotWidth));
  const H = Math.max(1, Math.round(screenshotHeight));
  const dpr = Math.min(viewport.deviceScaleFactor || 1, 2);

  // Compute safe-zone overlays (relative to initial viewport frame 0..viewport.height)
  const safeZoneHtml: string[] = [];
  if (viewport.safeZones) {
    const sz = viewport.safeZones;
    const vpH = Math.min(H, viewport.height);
    if (sz.top && sz.top > 0) {
      safeZoneHtml.push(`
        <div class="safe-zone sz-top" style="left:0;top:0;width:${W}px;height:${sz.top}px;">
          <span class="sz-label">${escapeHtml(sz.labels?.top ?? `TOP SAFE ZONE · ${sz.top}px`)}</span>
        </div>
      `);
    }
    if (sz.bottom && sz.bottom > 0 && vpH > sz.bottom) {
      safeZoneHtml.push(`
        <div class="safe-zone sz-bottom" style="left:0;top:${vpH - sz.bottom}px;width:${W}px;height:${sz.bottom}px;">
          <span class="sz-label">${escapeHtml(sz.labels?.bottom ?? `BOTTOM SAFE ZONE · ${sz.bottom}px`)}</span>
        </div>
      `);
    }
    if (sz.right && sz.right > 0 && W > sz.right) {
      const topOff = sz.top ?? 0;
      const botOff = sz.bottom ?? 0;
      const railH = Math.max(40, vpH - topOff - botOff);
      safeZoneHtml.push(`
        <div class="safe-zone sz-right" style="left:${W - sz.right}px;top:${topOff}px;width:${sz.right}px;height:${railH}px;">
          <span class="sz-label sz-label-vertical">${escapeHtml(sz.labels?.right ?? `RIGHT RAIL · ${sz.right}px`)}</span>
        </div>
      `);
    }
    if (sz.left && sz.left > 0 && W > sz.left) {
      const topOff = sz.top ?? 0;
      const botOff = sz.bottom ?? 0;
      const railH = Math.max(40, vpH - topOff - botOff);
      safeZoneHtml.push(`
        <div class="safe-zone sz-left" style="left:0;top:${topOff}px;width:${sz.left}px;height:${railH}px;">
          <span class="sz-label">${escapeHtml(sz.labels?.left ?? `LEFT SAFE · ${sz.left}px`)}</span>
        </div>
      `);
    }
  }

  // Place issue boxes & de-conflicted numbered badges
  const placedBadges: PlacedBadge[] = [];
  const markerHtml: string[] = [];

  for (const issue of issues) {
    // Only draw markers that fall inside captured screenshot height
    if (issue.rect.y > H + 10) continue;

    const isCrit = issue.severity === "critical";
    const stroke = isCrit ? OBSIDIAN_THEME.critical : OBSIDIAN_THEME.warning;
    const fill = isCrit ? "rgba(244, 63, 94, 0.16)" : "rgba(245, 158, 11, 0.15)";

    const rawX = issue.rect.x;
    const rawY = issue.rect.y;
    const rawW = Math.max(issue.rect.width, 8);
    const rawH = Math.max(issue.rect.height, 8);

    const overflowsRight = rawX + rawW > W + 1;
    const overflowsLeft = rawX < -1;

    const x = Math.max(0, Math.min(W - 6, rawX));
    const y = Math.max(0, Math.min(H - 6, rawY));
    const right = Math.min(W, Math.max(x + 6, rawX + rawW));
    const bottom = Math.min(H, Math.max(y + 6, rawY + rawH));
    const w = Math.max(6, right - x);
    const h = Math.max(6, bottom - y);

    // Secondary rect for collisions
    if (issue.secondaryRect && issue.secondaryRect.y <= H + 10) {
      const sr = issue.secondaryRect;
      const sx = Math.max(0, Math.min(W - 6, sr.x));
      const sy = Math.max(0, Math.min(H - 6, sr.y));
      const sw = Math.max(6, Math.min(W, sr.x + sr.width) - sx);
      const sh = Math.max(6, Math.min(H, sr.y + sr.height) - sy);
      markerHtml.push(`
        <div class="box box-secondary" style="left:${sx}px;top:${sy}px;width:${sw}px;height:${sh}px;border-color:${stroke};"></div>
      `);
    }

    const overflowClass = overflowsRight
      ? " box-overflow-right"
      : overflowsLeft
        ? " box-overflow-left"
        : "";

    markerHtml.push(`
      <div class="box${overflowClass}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-color:${stroke};background:${fill};"></div>
    `);

    // Badge placement with collision avoidance
    const badgeW = Math.max(24, issue.id.length * 8 + 12);
    const badgeH = 18;
    const candidates: Array<[number, number]> = [
      [Math.min(W - badgeW - 2, Math.max(2, x)), Math.max(2, y - badgeH - 2)],
      [Math.min(W - badgeW - 2, Math.max(2, x + 2)), Math.min(H - badgeH - 2, y + 2)],
      [Math.min(W - badgeW - 2, Math.max(2, right - badgeW)), Math.max(2, y - badgeH - 2)],
      [Math.min(W - badgeW - 2, Math.max(2, x)), Math.min(H - badgeH - 2, bottom + 2)],
    ];

    let chosen: PlacedBadge = {
      x: candidates[0]![0],
      y: candidates[0]![1],
      w: badgeW,
      h: badgeH,
    };

    let placed = false;
    for (const [cx, cy] of candidates) {
      const trial = { x: cx, y: cy, w: badgeW, h: badgeH };
      if (!placedBadges.some((p) => overlaps(p, trial))) {
        chosen = trial;
        placed = true;
        break;
      }
    }
    if (!placed) {
      // Shift downward until free
      let ny = chosen.y;
      for (let step = 0; step < 12; step++) {
        ny = Math.min(H - badgeH - 2, ny + badgeH + 3);
        const trial = { x: chosen.x, y: ny, w: badgeW, h: badgeH };
        if (!placedBadges.some((p) => overlaps(p, trial))) {
          chosen = trial;
          break;
        }
      }
    }
    placedBadges.push(chosen);

    markerHtml.push(`
      <div class="pin" style="left:${chosen.x}px;top:${chosen.y}px;background:${stroke};color:#FFFFFF;">
        ${escapeHtml(issue.id)}
      </div>
    `);
  }

  const passRibbon =
    issues.length === 0
      ? `<div class="pass-pill">✓ PASS · 0 BUGS</div>`
      : "";

  // When a page has real horizontal overflow, fullPage screenshot extends past viewport.width.
  // Draw an unmistakable vertical boundary line at viewport.width so overflow culprits jump off the screen!
  const overflowGuideHtml =
    W > viewport.width + 2
      ? `
        <div class="overflow-gutter" style="left:${viewport.width}px;top:0;width:${W - viewport.width}px;height:${H}px;">
          <span class="overflow-tag">OVERFLOW &gt; ${viewport.width}px (+${W - viewport.width}px)</span>
        </div>
      `
      : "";

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${W}px;
    height: ${H}px;
    overflow: hidden;
    background: ${OBSIDIAN_THEME.bg};
    font-family: ${OBSIDIAN_THEME.fontMono};
  }
  .stage {
    position: relative;
    width: ${W}px;
    height: ${H}px;
    overflow: hidden;
  }
  .base-img {
    position: absolute;
    inset: 0;
    width: ${W}px;
    height: ${H}px;
    display: block;
    object-fit: cover;
    object-position: top left;
  }
  .safe-zone {
    position: absolute;
    background: repeating-linear-gradient(
      -45deg,
      rgba(192, 132, 252, 0.14),
      rgba(192, 132, 252, 0.14) 8px,
      rgba(192, 132, 252, 0.04) 8px,
      rgba(192, 132, 252, 0.04) 16px
    );
    border: 1px dashed ${OBSIDIAN_THEME.safeZoneBorder};
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }
  .sz-label {
    font-size: ${W >= 900 ? 18 : 9}px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: #E9D5FF;
    background: rgba(5, 5, 8, 0.82);
    border: 1px solid rgba(192, 132, 252, 0.45);
    padding: ${W >= 900 ? "4px 10px" : "2px 6px"};
    border-radius: 4px;
    white-space: nowrap;
  }
  .sz-label-vertical {
    writing-mode: vertical-rl;
    transform: rotate(180deg);
  }
  .box {
    position: absolute;
    border: 2px solid;
    border-radius: 3px;
    pointer-events: none;
    box-shadow: 0 0 0 1px rgba(5, 5, 8, 0.7);
  }
  .box-secondary {
    border-style: dashed;
    background: rgba(244, 63, 94, 0.08);
  }
  .box-overflow-right {
    border-right-style: dashed;
    border-right-width: 3px;
  }
  .box-overflow-left {
    border-left-style: dashed;
    border-left-width: 3px;
  }
  .pin {
    position: absolute;
    height: 18px;
    min-width: 24px;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 800;
    line-height: 18px;
    text-align: center;
    letter-spacing: 0.04em;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(5, 5, 8, 0.85);
    z-index: 20;
  }
  .pass-pill {
    position: absolute;
    top: 10px;
    right: 10px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(5, 5, 8, 0.88);
    border: 1px solid ${OBSIDIAN_THEME.emeraldBorder};
    color: ${OBSIDIAN_THEME.emerald};
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
  }
  .overflow-gutter {
    position: absolute;
    border-left: 2px dashed ${OBSIDIAN_THEME.critical};
    background: repeating-linear-gradient(
      -45deg,
      rgba(244, 63, 94, 0.11),
      rgba(244, 63, 94, 0.11) 8px,
      rgba(244, 63, 94, 0.03) 8px,
      rgba(244, 63, 94, 0.03) 16px
    );
    pointer-events: none;
    z-index: 8;
  }
  .overflow-tag {
    position: absolute;
    top: 8px;
    left: 6px;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.05em;
    color: #FDA4AF;
    background: rgba(5, 5, 8, 0.9);
    border: 1px solid rgba(244, 63, 94, 0.5);
    padding: 2px 6px;
    border-radius: 4px;
    white-space: nowrap;
  }
</style>
</head>
<body>
  <div class="stage">
    <img class="base-img" src="data:image/png;base64,${base64}" />
    ${safeZoneHtml.join("\n")}
    ${overflowGuideHtml}
    ${markerHtml.join("\n")}
    ${passRibbon}
  </div>
</body>
</html>`;

  const context = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: dpr,
  });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.screenshot({
      path: outputPath,
      type: "png",
      clip: { x: 0, y: 0, width: W, height: H },
    });
  } finally {
    await context.close();
  }
}
