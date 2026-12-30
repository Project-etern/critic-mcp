import fs from "node:fs";
import path from "node:path";
import { auditUrl } from "../audit/audit-url.js";
import type {
  AuditIssue,
  AuditReport,
  CompareOptions,
  CompareReport,
  IssueDeltaItem,
  ViewportComparison,
} from "../types.js";
import { launchAuditBrowser } from "../utils/browser.js";
import { createOutputDir, isLikelyReportFile } from "../utils/paths.js";
import { CRITIC_VERSION } from "../version.js";
import { renderBeforeAfterSheet } from "../visual/before-after.js";

function loadAuditReport(filePath: string): AuditReport {
  const abs = path.resolve(filePath);
  const raw = fs.readFileSync(abs, "utf8");
  const parsed = JSON.parse(raw) as AuditReport;
  if (!parsed || parsed.tool !== "critic-mcp" || !Array.isArray(parsed.viewports)) {
    throw new Error(`Invalid critic-mcp report file: ${abs}`);
  }
  return parsed;
}

function diffIssues(
  viewportName: string,
  beforeIssues: AuditIssue[],
  afterIssues: AuditIssue[],
): {
  fixed: IssueDeltaItem[];
  remaining: IssueDeltaItem[];
  introduced: IssueDeltaItem[];
} {
  const afterByFp = new Map<string, AuditIssue[]>();
  for (const item of afterIssues) {
    const arr = afterByFp.get(item.fingerprint) ?? [];
    arr.push(item);
    afterByFp.set(item.fingerprint, arr);
  }

  const matchedAfter = new Set<AuditIssue>();
  const fixed: IssueDeltaItem[] = [];
  const remaining: IssueDeltaItem[] = [];

  for (const b of beforeIssues) {
    const exactList = afterByFp.get(b.fingerprint);
    const match = exactList?.find((a) => !matchedAfter.has(a));
    if (match) {
      matchedAfter.add(match);
      remaining.push({
        viewport: viewportName,
        rule: match.rule,
        severity: match.severity,
        title: match.title,
        selector: match.selector,
        fingerprint: match.fingerprint,
        beforeId: b.id,
        afterId: match.id,
      });
    } else {
      fixed.push({
        viewport: viewportName,
        rule: b.rule,
        severity: b.severity,
        title: b.title,
        selector: b.selector,
        fingerprint: b.fingerprint,
        beforeId: b.id,
      });
    }
  }

  const introduced: IssueDeltaItem[] = [];
  for (const a of afterIssues) {
    if (!matchedAfter.has(a)) {
      introduced.push({
        viewport: viewportName,
        rule: a.rule,
        severity: a.severity,
        title: a.title,
        selector: a.selector,
        fingerprint: a.fingerprint,
        afterId: a.id,
      });
    }
  }

  return { fixed, remaining, introduced };
}

/**
 * Compares a Before state against an After state — accepting either previously saved
 * critic-mcp `report.json` files OR live URLs/local HTML files (which are audited automatically) —
 * computes fixed/remaining/new bugs, and renders an Obsidian Before/After comparison sheet.
 */
export async function compareBeforeAfter(
  options: CompareOptions,
): Promise<CompareReport> {
  const start = Date.now();
  const outputDir = createOutputDir("compare", options.outputDir);
  const beforeLabel = options.beforeLabel ?? "BEFORE";
  const afterLabel = options.afterLabel ?? "AFTER";

  const browser = await launchAuditBrowser();
  try {
    let beforeReport: AuditReport;
    let afterReport: AuditReport;

    if (isLikelyReportFile(options.before)) {
      beforeReport = loadAuditReport(options.before);
    } else {
      beforeReport = await auditUrl(
        {
          url: options.before,
          viewports: options.viewports,
          outputDir: path.join(outputDir, "before"),
          waitMs: options.waitMs,
          fullPage: options.fullPage,
          failOn: options.failOn,
          rules: options.rules,
          renderVisuals: true,
        },
        { browser },
      );
    }

    if (isLikelyReportFile(options.after)) {
      afterReport = loadAuditReport(options.after);
    } else {
      // Match before viewports if none explicitly specified
      const effectiveViewports =
        options.viewports ?? beforeReport.viewports.map((v) => v.viewport.name);
      afterReport = await auditUrl(
        {
          url: options.after,
          viewports: effectiveViewports,
          outputDir: path.join(outputDir, "after"),
          waitMs: options.waitMs,
          fullPage: options.fullPage,
          failOn: options.failOn,
          rules: options.rules,
          renderVisuals: true,
        },
        { browser },
      );
    }

    const fixed: IssueDeltaItem[] = [];
    const remaining: IssueDeltaItem[] = [];
    const introduced: IssueDeltaItem[] = [];
    const viewports: ViewportComparison[] = [];

    const allViewportNames = Array.from(
      new Set([
        ...beforeReport.viewports.map((v) => v.viewport.name),
        ...afterReport.viewports.map((v) => v.viewport.name),
      ]),
    );

    for (const vpName of allViewportNames) {
      const bVp = beforeReport.viewports.find((v) => v.viewport.name === vpName);
      const aVp = afterReport.viewports.find((v) => v.viewport.name === vpName);

      const delta = diffIssues(vpName, bVp?.issues ?? [], aVp?.issues ?? []);
      fixed.push(...delta.fixed);
      remaining.push(...delta.remaining);
      introduced.push(...delta.introduced);

      viewports.push({
        viewportName: vpName,
        label: aVp?.viewport.label ?? bVp?.viewport.label ?? vpName,
        beforeScore: bVp?.score ?? 0,
        afterScore: aVp?.score ?? 0,
        scoreDelta: (aVp?.score ?? 0) - (bVp?.score ?? 0),
        beforeIssues: bVp?.summary.totalIssues ?? 0,
        afterIssues: aVp?.summary.totalIssues ?? 0,
        fixedCount: delta.fixed.length,
        remainingCount: delta.remaining.length,
        introducedCount: delta.introduced.length,
        beforeScreenshot:
          bVp?.screenshots.annotated || bVp?.screenshots.raw || "",
        afterScreenshot:
          aVp?.screenshots.annotated || aVp?.screenshots.raw || "",
        beforeVerdict: bVp?.verdict ?? "REVISE",
        afterVerdict: aVp?.verdict ?? "REVISE",
      });
    }

    const compareReportPath = path.join(outputDir, "compare-report.json");
    const comparisonSheetPath = path.join(outputDir, "before-after.png");
    const scoreDelta = afterReport.score - beforeReport.score;
    const verdictTransition = `${beforeReport.verdict} → ${afterReport.verdict}`;

    const report: CompareReport = {
      tool: "critic-mcp",
      version: CRITIC_VERSION,
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - start,
      llmTokensUsed: 0,
      beforeLabel,
      afterLabel,
      beforeUrl: beforeReport.url,
      afterUrl: afterReport.url,
      beforeVerdict: beforeReport.verdict,
      afterVerdict: afterReport.verdict,
      verdictTransition,
      improved:
        afterReport.summary.totalIssues < beforeReport.summary.totalIssues ||
        scoreDelta > 0 ||
        (beforeReport.verdict === "REVISE" && afterReport.verdict === "PASS"),
      summary: {
        beforeTotal: beforeReport.summary.totalIssues,
        afterTotal: afterReport.summary.totalIssues,
        beforeCritical: beforeReport.summary.critical,
        afterCritical: afterReport.summary.critical,
        beforeWarnings: beforeReport.summary.warnings,
        afterWarnings: afterReport.summary.warnings,
        beforeScore: beforeReport.score,
        afterScore: afterReport.score,
        scoreDelta,
        fixedCount: fixed.length,
        remainingCount: remaining.length,
        introducedCount: introduced.length,
      },
      fixed,
      remaining,
      introduced,
      viewports,
      artifacts: {
        outputDir,
        compareReportPath,
        comparisonSheetPath,
        beforeReportPath: beforeReport.artifacts.reportPath,
        afterReportPath: afterReport.artifacts.reportPath,
      },
    };

    await renderBeforeAfterSheet(browser, report, comparisonSheetPath);
    report.durationMs = Date.now() - start;

    fs.writeFileSync(compareReportPath, JSON.stringify(report, null, 2), "utf8");
    return report;
  } finally {
    await browser.close();
  }
}
