import fs from "node:fs";
import type { Browser } from "playwright";
import type { AuditReport, AuditIssue } from "../types.js";
import {
  CRITIC_LOGO_SVG,
  escapeHtml,
  OBSIDIAN_THEME,
  truncateText,
} from "./theme.js";

/**
 * Renders a compact Obsidian × Project contact sheet combining all audited viewports
 * and a scannable legend of detected bugs with pin IDs, CSS selectors, and fix hints.
 */
export async function renderContactSheet(
  browser: Browser,
  report: AuditReport,
  outputPath: string,
): Promise<void> {
  const sheetWidth = 1440;
  const isPass = report.verdict === "PASS";
  const verdictBg = isPass ? OBSIDIAN_THEME.emerald : OBSIDIAN_THEME.critical;
  const verdictText = isPass ? OBSIDIAN_THEME.emeraldText : "#FFFFFF";

  // Build viewport preview panels (proportional layout so mobile & desktop sit harmoniously)
  const vpCardsHtml = report.viewports
    .map((vp) => {
      const imgPath =
        vp.screenshots.annotated && fs.existsSync(vp.screenshots.annotated)
          ? vp.screenshots.annotated
          : vp.screenshots.raw;
      const b64 = fs.existsSync(imgPath)
        ? fs.readFileSync(imgPath).toString("base64")
        : "";

      const vpPass = vp.verdict === "PASS";
      const isNarrow = vp.viewport.width <= 600 || vp.viewport.height > vp.viewport.width;
      const flexBasis =
        report.viewports.length === 1
          ? "100%"
          : report.viewports.length === 2
            ? isNarrow
              ? "30%"
              : "68%"
            : isNarrow
              ? "24%"
              : "46%";

      return `
        <div class="vp-card" style="flex: 1 1 ${flexBasis};">
          <div class="vp-header">
            <div class="vp-title-wrap">
              <span class="vp-code">${escapeHtml(vp.viewport.shortCode)}</span>
              <span class="vp-name">${escapeHtml(vp.viewport.label)}</span>
            </div>
            <div class="vp-badges">
              <span class="vp-score">SCORE ${vp.score}</span>
              <span class="vp-verdict ${vpPass ? "is-pass" : "is-revise"}">
                ${vpPass ? "PASS" : `${vp.summary.totalIssues} ISSUE${vp.summary.totalIssues === 1 ? "" : "S"}`}
              </span>
            </div>
          </div>
          <div class="vp-frame">
            ${
              b64
                ? `<img class="vp-img" src="data:image/png;base64,${b64}" />`
                : `<div class="vp-empty">No screenshot captured</div>`
            }
          </div>
        </div>
      `;
    })
    .join("\n");

  // Flatten issues across viewports for compact legend (max 16 shown on sheet, full list in JSON)
  const allIssues: Array<{ viewport: string; issue: AuditIssue }> = [];
  for (const vp of report.viewports) {
    for (const issue of vp.issues) {
      allIssues.push({ viewport: vp.viewport.name, issue });
    }
  }
  const displayedIssues = allIssues.slice(0, 16);
  const hiddenCount = Math.max(0, allIssues.length - displayedIssues.length);

  const legendHtml =
    allIssues.length === 0
      ? `
        <div class="pass-banner">
          <div class="pass-dot"></div>
          <div>
            <div class="pass-banner-title">ALL DETERMINISTIC DOM X-RAY CHECKS PASSED</div>
            <div class="pass-banner-sub">0 collisions · 0 horizontal overflow · 0 clipped text · 0 broken images · WCAG AA &amp; touch targets verified</div>
          </div>
        </div>
      `
      : `
        <div class="legend-grid">
          ${displayedIssues
            .map(({ viewport, issue }) => {
              const isCrit = issue.severity === "critical";
              return `
                <div class="issue-row">
                  <div class="issue-top">
                    <span class="issue-pin ${isCrit ? "pin-crit" : "pin-warn"}">${escapeHtml(issue.id)}</span>
                    <span class="issue-rule">${escapeHtml(issue.rule)}</span>
                    <span class="issue-vp">${escapeHtml(viewport)}</span>
                    <span class="issue-title">${escapeHtml(truncateText(issue.title, 44))}</span>
                  </div>
                  <div class="issue-meta">
                    <code class="issue-sel">${escapeHtml(truncateText(issue.selector, 52))}</code>
                    <span class="issue-fix">${escapeHtml(truncateText(issue.recommendation, 84))}</span>
                  </div>
                </div>
              `;
            })
            .join("\n")}
        </div>
        ${
          hiddenCount > 0
            ? `<div class="more-note">+ ${hiddenCount} additional issue(s) recorded in report.json</div>`
            : ""
        }
      `;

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
    gap: 16px;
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
  .brand-name {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: ${OBSIDIAN_THEME.textPrimary};
  }
  .brand-sub {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    color: ${OBSIDIAN_THEME.textMuted};
    margin-left: 8px;
  }
  .url-chip {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 12px;
    color: ${OBSIDIAN_THEME.textSecondary};
    background: ${OBSIDIAN_THEME.recessed};
    border: 1px solid ${OBSIDIAN_THEME.border};
    padding: 5px 11px;
    border-radius: 7px;
    max-width: 440px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    padding: 4px 10px;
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
    color: ${OBSIDIAN_THEME.textPrimary};
  }
  .kpi-val.emerald { color: ${OBSIDIAN_THEME.emerald}; }
  .kpi-val.crit { color: ${OBSIDIAN_THEME.critical}; }
  .verdict-pill {
    padding: 9px 18px;
    border-radius: 9px;
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 0.08em;
    background: ${verdictBg};
    color: ${verdictText};
  }
  .vp-row {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    align-items: stretch;
  }
  .vp-card {
    background: ${OBSIDIAN_THEME.panel};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    min-width: 260px;
  }
  .vp-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    background: ${OBSIDIAN_THEME.elevated};
    border-bottom: 1px solid ${OBSIDIAN_THEME.border};
  }
  .vp-title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .vp-code {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 5px;
    background: ${OBSIDIAN_THEME.recessed};
    border: 1px solid ${OBSIDIAN_THEME.borderStrong};
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    font-weight: 700;
    color: ${OBSIDIAN_THEME.textPrimary};
  }
  .vp-name {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 12px;
    font-weight: 600;
    color: ${OBSIDIAN_THEME.textPrimary};
  }
  .vp-badges {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
  }
  .vp-score {
    color: ${OBSIDIAN_THEME.textSecondary};
  }
  .vp-verdict {
    padding: 2px 8px;
    border-radius: 999px;
    font-weight: 700;
    font-size: 10px;
    letter-spacing: 0.05em;
  }
  .vp-verdict.is-pass {
    background: ${OBSIDIAN_THEME.emeraldBg};
    color: ${OBSIDIAN_THEME.emerald};
    border: 1px solid ${OBSIDIAN_THEME.emeraldBorder};
  }
  .vp-verdict.is-revise {
    background: ${OBSIDIAN_THEME.criticalBg};
    color: ${OBSIDIAN_THEME.critical};
    border: 1px solid ${OBSIDIAN_THEME.criticalBorder};
  }
  .vp-frame {
    padding: 12px;
    background: ${OBSIDIAN_THEME.recessed};
    display: flex;
    justify-content: center;
    align-items: flex-start;
    flex: 1;
  }
  .vp-img {
    max-width: 100%;
    max-height: 640px;
    width: auto;
    height: auto;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: block;
  }
  .vp-empty {
    padding: 40px;
    color: ${OBSIDIAN_THEME.textMuted};
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 12px;
  }
  .section-label {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    color: ${OBSIDIAN_THEME.textMuted};
    margin-bottom: 10px;
  }
  .legend-panel {
    background: ${OBSIDIAN_THEME.panel};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 12px;
    padding: 16px 18px;
  }
  .legend-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .issue-row {
    background: ${OBSIDIAN_THEME.recessed};
    border: 1px solid ${OBSIDIAN_THEME.border};
    border-radius: 8px;
    padding: 9px 11px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .issue-top {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: nowrap;
    overflow: hidden;
  }
  .issue-pin {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 10px;
    font-weight: 800;
    padding: 2px 6px;
    border-radius: 4px;
    color: #FFFFFF;
    flex-shrink: 0;
  }
  .pin-crit { background: ${OBSIDIAN_THEME.critical}; }
  .pin-warn { background: ${OBSIDIAN_THEME.warning}; color: #09090B; }
  .issue-rule {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 10px;
    color: #C4B5FD;
    background: rgba(129, 140, 248, 0.14);
    border: 1px solid rgba(129, 140, 248, 0.3);
    padding: 1px 6px;
    border-radius: 4px;
    flex-shrink: 0;
  }
  .issue-vp {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 10px;
    color: ${OBSIDIAN_THEME.textMuted};
    flex-shrink: 0;
  }
  .issue-title {
    font-size: 12px;
    font-weight: 600;
    color: ${OBSIDIAN_THEME.textPrimary};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .issue-meta {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .issue-sel {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    color: #38BDF8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .issue-fix {
    font-size: 11px;
    color: ${OBSIDIAN_THEME.textSecondary};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .more-note {
    margin-top: 10px;
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 11px;
    color: ${OBSIDIAN_THEME.textMuted};
    text-align: right;
  }
  .pass-banner {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 16px;
    background: ${OBSIDIAN_THEME.emeraldBg};
    border: 1px solid ${OBSIDIAN_THEME.emeraldBorder};
    border-radius: 10px;
  }
  .pass-dot {
    width: 12px;
    height: 12px;
    border-radius: 999px;
    background: ${OBSIDIAN_THEME.emerald};
    flex-shrink: 0;
  }
  .pass-banner-title {
    font-family: ${OBSIDIAN_THEME.fontMono};
    font-size: 13px;
    font-weight: 700;
    color: ${OBSIDIAN_THEME.emerald};
    letter-spacing: 0.05em;
  }
  .pass-banner-sub {
    font-size: 12px;
    color: ${OBSIDIAN_THEME.textPrimary};
    margin-top: 2px;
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
          <span class="brand-name">Critic MCP</span>
          <span class="brand-sub">by Project</span>
        </div>
        <div class="url-chip">${escapeHtml(report.url)}</div>
      </div>
      <div class="kpis">
        <div class="kpi">
          <span class="kpi-label">SCORE</span>
          <span class="kpi-val ${isPass ? "emerald" : ""}">${report.score}/100</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">BUGS</span>
          <span class="kpi-val ${report.summary.critical > 0 ? "crit" : "emerald"}">${report.summary.critical}C / ${report.summary.warnings}W</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">LLM TOKENS</span>
          <span class="kpi-val emerald">0</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">TIME</span>
          <span class="kpi-val">${report.durationMs}ms</span>
        </div>
        <div class="verdict-pill">${report.verdict}</div>
      </div>
    </div>

    <div class="vp-row">
      ${vpCardsHtml}
    </div>

    <div class="legend-panel">
      <div class="section-label">DOM X-RAY DIAGNOSTICS · ${allIssues.length} ISSUE${allIssues.length === 1 ? "" : "S"} DETECTED</div>
      ${legendHtml}
    </div>

    <div class="footer">
      <span>critic-mcp v${escapeHtml(report.version)} · Deterministic Geometric &amp; Visual QA</span>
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
