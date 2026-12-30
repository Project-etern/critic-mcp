import fs from "node:fs";
import type { Browser } from "playwright";
import type { CompareReport } from "../types.js";
import {
  CRITIC_LOGO_SVG,
  escapeHtml,
  OBSIDIAN_THEME,
  truncateText,
} from "./theme.js";

/**
 * Renders an Obsidian × Project side-by-side Before / After comparison sheet
 * highlighting closed bugs, score delta, and verdict transition.
 */
export async function renderBeforeAfterSheet(
  browser: Browser,
  report: CompareReport,
  outputPath: string,
): Promise<void> {
  const sheetWidth = 1440;
  const afterPass = report.afterVerdict === "PASS";
  const deltaPrefix = report.summary.scoreDelta >= 0 ? "+" : "";

  const viewportRowsHtml = report.viewports
    .map((vp) => {
      const beforeB64 =
        vp.beforeScreenshot && fs.existsSync(vp.beforeScreenshot)
          ? fs.readFileSync(vp.beforeScreenshot).toString("base64")
          : "";
      const afterB64 =
        vp.afterScreenshot && fs.existsSync(vp.afterScreenshot)
          ? fs.readFileSync(vp.afterScreenshot).toString("base64")
          : "";

      return `
        <div class="compare-block">
          <div class="compare-block-head">
            <span class="vp-title">${escapeHtml(vp.label)}</span>
            <div class="vp-deltas">
              <span class="pill pill-fixed">✓ ${vp.fixedCount} FIXED</span>
              ${
                vp.remainingCount > 0
                  ? `<span class="pill pill-rem">${vp.remainingCount} REMAINING</span>`
                  : ""
              }
              ${
                vp.introducedCount > 0
                  ? `<span class="pill pill-new">+${vp.introducedCount} NEW</span>`
                  : ""
              }
              <span class="pill pill-score">SCORE ${vp.beforeScore} → ${vp.afterScore}</span>
            </div>
          </div>

          <div class="side-by-side">
            <div class="pane pane-before">
              <div class="pane-head">
                <span class="pane-label">${escapeHtml(report.beforeLabel)}</span>
                <span class="pane-badge ${vp.beforeVerdict === "PASS" ? "b-pass" : "b-revise"}">
                  ${vp.beforeVerdict} · ${vp.beforeIssues} BUG${vp.beforeIssues === 1 ? "" : "S"}
                </span>
              </div>
              <div class="pane-frame">
                ${
                  beforeB64
                    ? `<img class="pane-img" src="data:image/png;base64,${beforeB64}" />`
                    : `<div class="pane-empty">No before screenshot</div>`
                }
              </div>
            </div>

            <div class="arrow-col">
              <div class="arrow-badge">→</div>
            </div>

            <div class="pane pane-after">
              <div class="pane-head">
                <span class="pane-label">${escapeHtml(report.afterLabel)}</span>
                <span class="pane-badge ${vp.afterVerdict === "PASS" ? "b-pass" : "b-revise"}">
                  ${vp.afterVerdict} · ${vp.afterIssues} BUG${vp.afterIssues === 1 ? "" : "S"}
                </span>
              </div>
              <div class="pane-frame">
                ${
                  afterB64
                    ? `<img class="pane-img" src="data:image/png;base64,${afterB64}" />`
                    : `<div class="pane-empty">No after screenshot</div>`
                }
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join("\n");

  const fixedChipsHtml = report.fixed
    .slice(0, 16)
    .map(
      (item) => `
      <div class="delta-item is-fixed">
        <span class="delta-tag tag-fixed">FIXED</span>
        <span class="delta-vp">${escapeHtml(item.viewport)}</span>
        <span class="delta-rule">${escapeHtml(item.rule)}</span>
        <code class="delta-sel">${escapeHtml(truncateText(item.selector, 44))}</code>
      </div>
    `,
    )
    .join("\n");
  const extraFixedCount = Math.max(0, report.fixed.length - 16);

  const remainingChipsHtml = report.remaining
    .slice(0, 6)
    .map(
      (item) => `
      <div class="delta-item is-rem">
        <span class="delta-tag tag-rem">OPEN</span>
        <span class="delta-vp">${escapeHtml(item.viewport)}</span>
        <span class="delta-rule">${escapeHtml(item.rule)}</span>
        <code class="delta-sel">${escapeHtml(truncateText(item.selector, 44))}</code>
      </div>
    `,
    )
    .join("\n");

  const introducedChipsHtml = report.introduced
    .slice(0, 6)
    .map(
      (item) => `
      <div class="delta-item is-new">
        <span class="delta-tag tag-new">NEW</span>
        <span class="delta-vp">${escapeHtml(item.viewport)}</span>
        <span class="delta-rule">${escapeHtml(item.rule)}</span>
        <code class="delta-sel">${escapeHtml(truncateText(item.selector, 44))}</code>
      </div>
    `,
    )
    .join("\n");

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${sheetWidth}px;
    background: ${OBSIDIAN_THEME.bg};
    color: ${OBSIDIAN_THEME.textPrimary};
    font-family: ${OBSIDIAN_THEME.fontSans};
    -webkit-font-smoothing: antialiased;
  }
  .prism-line {
    height: 3px;
    width: 100%;
    background: ${OBSIDIAN_THEME.prismatic};
  }
  .wrap {
    padding: 22px 26px 24px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    background: ${OBSIDIAN_THEME.panel};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 12px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-title {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .brand-sub {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    color: ${OBSIDIAN_THEME.textMuted};
    margin-left: 8px;
  }
  .mode-chip {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: #38BDF8;
    background: rgba(56, 189, 248, 0.12);
    border: 1px solid rgba(56, 189, 248, 0.35);
    padding: 4px 10px;
    border-radius: 6px;
  }
  .kpis {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .kpi {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    padding: 4px 11px;
    background: ${OBSIDIAN_THEME.recessed};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 8px;
  }
  .kpi-label {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 9px;
    letter-spacing: 0.08em;
    color: ${OBSIDIAN_THEME.textMuted};
  }
  .kpi-val {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 13px;
    font-weight: 700;
  }
  .emerald { color: ${OBSIDIAN_THEME.emerald}; }
  .crit { color: ${OBSIDIAN_THEME.critical}; }
  .warn { color: ${OBSIDIAN_THEME.warning}; }
  .transition-pill {
    padding: 9px 16px;
    border-radius: 9px;
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.06em;
    background: ${afterPass ? OBSIDIAN_THEME.emerald : OBSIDIAN_THEME.warning};
    color: ${afterPass ? OBSIDIAN_THEME.emeraldText : "#09090B"};
  }
  .compare-block {
    background: ${OBSIDIAN_THEME.panel};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 12px;
    overflow: hidden;
  }
  .compare-block-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 11px 16px;
    background: ${OBSIDIAN_THEME.elevated};
    border-bottom: 1px solid ${OBSIDIAN_THEME.border};
  }
  .vp-title {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 13px;
    font-weight: 700;
  }
  .vp-deltas {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pill {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 10px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 999px;
    letter-spacing: 0.04em;
  }
  .pill-fixed {
    background: ${OBSIDIAN_THEME.emeraldBg};
    color: ${OBSIDIAN_THEME.emerald};
    border: 1px solid ${OBSIDIAN_THEME.emeraldBorder};
  }
  .pill-rem {
    background: ${OBSIDIAN_THEME.warningBg};
    color: ${OBSIDIAN_THEME.warning};
    border: 1px solid ${OBSIDIAN_THEME.warningBorder};
  }
  .pill-new {
    background: ${OBSIDIAN_THEME.criticalBg};
    color: ${OBSIDIAN_THEME.critical};
    border: 1px solid ${OBSIDIAN_THEME.criticalBorder};
  }
  .pill-score {
    background: ${OBSIDIAN_THEME.recessed};
    color: ${OBSIDIAN_THEME.textPrimary};
    border: 1px solid ${OBSIDIAN_THEME.border};
  }
  .side-by-side {
    display: grid;
    grid-template-columns: 1fr 42px 1fr;
    gap: 0;
    padding: 14px;
    align-items: stretch;
  }
  .pane {
    background: ${OBSIDIAN_THEME.recessed};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 10px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .pane-before { border-color: rgba(244, 63, 94, 0.28); }
  .pane-after { border-color: rgba(52, 211, 153, 0.32); }
  .pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    background: rgba(255, 255, 255, 0.02);
    border-bottom: 1px solid ${OBSIDIAN_THEME.border};
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
  }
  .pane-label {
    font-weight: 700;
    letter-spacing: 0.06em;
    color: ${OBSIDIAN_THEME.textSecondary};
  }
  .pane-badge {
    padding: 2px 7px;
    border-radius: 4px;
    font-weight: 700;
    font-size: 10px;
  }
  .b-pass {
    background: ${OBSIDIAN_THEME.emeraldBg};
    color: ${OBSIDIAN_THEME.emerald};
  }
  .b-revise {
    background: ${OBSIDIAN_THEME.criticalBg};
    color: ${OBSIDIAN_THEME.critical};
  }
  .pane-frame {
    padding: 10px;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    flex: 1;
  }
  .pane-img {
    max-width: 100%;
    max-height: 540px;
    width: auto;
    height: auto;
    border-radius: 6px;
    display: block;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  .pane-empty {
    padding: 40px;
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 12px;
    color: ${OBSIDIAN_THEME.textMuted};
  }
  .arrow-col {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .arrow-badge {
    width: 30px;
    height: 30px;
    border-radius: 999px;
    background: ${OBSIDIAN_THEME.elevated};
    border: 1px solid ${OBSIDIAN_THEME.borderStrong};
    color: ${OBSIDIAN_THEME.emerald};
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 16px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .delta-panel {
    background: ${OBSIDIAN_THEME.panel};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 12px;
    padding: 15px 18px;
  }
  .section-label {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    color: ${OBSIDIAN_THEME.textMuted};
    margin-bottom: 10px;
  }
  .delta-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .delta-item {
    display: flex;
    align-items: center;
    gap: 8px;
    background: ${OBSIDIAN_THEME.recessed};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 7px;
    padding: 7px 10px;
    overflow: hidden;
  }
  .delta-tag {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 9px;
    font-weight: 800;
    padding: 2px 6px;
    border-radius: 4px;
    flex-shrink: 0;
  }
  .tag-fixed {
    background: ${OBSIDIAN_THEME.emerald};
    color: ${OBSIDIAN_THEME.emeraldText};
  }
  .tag-rem {
    background: ${OBSIDIAN_THEME.warning};
    color: #09090B;
  }
  .tag-new {
    background: ${OBSIDIAN_THEME.critical};
    color: #FFFFFF;
  }
  .delta-vp {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 10px;
    color: ${OBSIDIAN_THEME.textMuted};
    flex-shrink: 0;
  }
  .delta-rule {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 10px;
    color: #C4B5FD;
    flex-shrink: 0;
  }
  .delta-sel {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    color: ${OBSIDIAN_THEME.textPrimary};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .footer {
    display: flex;
    justify-content: space-between;
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    color: ${OBSIDIAN_THEME.textMuted};
    padding: 0 4px;
  }
</style>
</head>
<body>
  <div class="prism-line"></div>
  <div class="wrap">
    <div class="topbar">
      <div class="brand">
        ${CRITIC_LOGO_SVG}
        <div>
          <span class="brand-title">Critic MCP</span>
          <span class="brand-sub">by Project</span>
        </div>
        <span class="mode-chip">BEFORE / AFTER DIFF</span>
      </div>
      <div class="kpis">
        <div class="kpi">
          <span class="kpi-label">BUGS FIXED</span>
          <span class="kpi-val emerald">${report.summary.fixedCount}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">REMAINING</span>
          <span class="kpi-val ${report.summary.remainingCount > 0 ? "warn" : "emerald"}">${report.summary.remainingCount}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">SCORE</span>
          <span class="kpi-val emerald">${report.summary.beforeScore} → ${report.summary.afterScore} (${deltaPrefix}${report.summary.scoreDelta})</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">LLM TOKENS</span>
          <span class="kpi-val emerald">0</span>
        </div>
        <div class="transition-pill">${escapeHtml(report.verdictTransition)}</div>
      </div>
    </div>

    ${viewportRowsHtml}

    <div class="delta-panel">
      <div class="section-label">RESOLUTION CHANGELOG · ${report.summary.fixedCount} CLOSED · ${report.summary.remainingCount} REMAINING · ${report.summary.introducedCount} REGRESSIONS</div>
      <div class="delta-grid">
        ${fixedChipsHtml}
        ${remainingChipsHtml}
        ${introducedChipsHtml}
      </div>
      ${
        extraFixedCount > 0
          ? `<div style="margin-top:8px;font-family:${OBSIDIAN_THEME.fontMono};font-size:11px;color:${OBSIDIAN_THEME.textMuted};text-align:right;">+ ${extraFixedCount} more fixed issue(s) in compare-report.json</div>`
          : ""
      }
    </div>

    <div class="footer">
      <span>critic-mcp v${escapeHtml(report.version)} · Automated Visual Repair Proof</span>
      <span>${escapeHtml(report.timestamp)} · Built by Project</span>
    </div>
  </div>
</body>
</html>`;

  const context = await browser.newContext({
    viewport: { width: sheetWidth, height: 900 },
    deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const fullH = await page.evaluate(() =>
      Math.ceil(document.documentElement.scrollHeight),
    );
    await page.setViewportSize({ width: sheetWidth, height: Math.max(400, fullH) });
    await page.screenshot({
      path: outputPath,
      type: "png",
      fullPage: true,
    });
  } finally {
    await context.close();
  }
}
