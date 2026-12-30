import type { AuditReport, CompareReport } from "../types.js";

const useColor =
  process.stdout.isTTY !== false && process.env.NO_COLOR === undefined;

const c = {
  reset: useColor ? "\x1b[0m" : "",
  bold: useColor ? "\x1b[1m" : "",
  dim: useColor ? "\x1b[2m" : "",
  white: useColor ? "\x1b[97m" : "",
  cyan: useColor ? "\x1b[38;2;56;189;248m" : "",
  violet: useColor ? "\x1b[38;2;192;132;252m" : "",
  emerald: useColor ? "\x1b[38;2;52;211;153m" : "",
  rose: useColor ? "\x1b[38;2;244;63;94m" : "",
  amber: useColor ? "\x1b[38;2;245;158;11m" : "",
  muted: useColor ? "\x1b[38;2;113;113;122m" : "",
  bgEmerald: useColor ? "\x1b[48;2;52;211;153m\x1b[38;2;4;19;13m\x1b[1m" : "",
  bgRose: useColor ? "\x1b[48;2;244;63;94m\x1b[97m\x1b[1m" : "",
};

export function formatAuditReportTerminal(report: AuditReport): string {
  const lines: string[] = [];
  const isPass = report.verdict === "PASS";
  const badge = isPass
    ? `${c.bgEmerald} PASS ${c.reset}`
    : `${c.bgRose} REVISE ${c.reset}`;

  lines.push("");
  lines.push(
    `${c.bold}${c.white}[+] CRITIC MCP${c.reset} ${c.muted}by Project · v${report.version}${c.reset}  ${badge}  ${c.bold}Score ${isPass ? c.emerald : c.amber}${report.score}/100${c.reset}`,
  );
  lines.push(
    `${c.muted}Target:${c.reset} ${c.cyan}${report.url}${c.reset}  ${c.muted}│${c.reset}  ${c.emerald}0 LLM tokens${c.reset}  ${c.muted}│${c.reset}  ${report.durationMs}ms`,
  );
  lines.push(
    `${c.muted}${"─".repeat(78)}${c.reset}`,
  );

  for (const vp of report.viewports) {
    const vpBadge =
      vp.verdict === "PASS"
        ? `${c.emerald}PASS${c.reset}`
        : `${c.rose}REVISE${c.reset}`;
    lines.push(
      `  ${c.bold}${vp.viewport.label}${c.reset}  ${vpBadge}  ${c.muted}(score ${vp.score}/100 · ${vp.summary.critical} critical, ${vp.summary.warnings} warnings · ${vp.durationMs}ms)${c.reset}`,
    );

    if (vp.issues.length === 0) {
      lines.push(`    ${c.emerald}✓ Clean layout — 0 geometric, media, touch, or contrast issues${c.reset}`);
    } else {
      for (const issue of vp.issues) {
        const sevColor = issue.severity === "critical" ? c.rose : c.amber;
        const sevTag = issue.severity === "critical" ? "CRIT" : "WARN";
        lines.push(
          `    ${sevColor}${c.bold}${issue.id.padEnd(3)}${c.reset} ${sevColor}[${sevTag}]${c.reset} ${c.violet}${issue.rule}${c.reset} ${c.white}${issue.title}${c.reset}`,
        );
        lines.push(
          `        ${c.cyan}${issue.selector}${c.reset} ${c.muted}@ (${issue.rect.x}, ${issue.rect.y}, ${issue.rect.width}×${issue.rect.height})${c.reset}`,
        );
        lines.push(`        ${c.muted}Fix: ${issue.recommendation}${c.reset}`);
      }
    }
    lines.push("");
  }

  lines.push(`${c.muted}${"─".repeat(78)}${c.reset}`);
  if (report.artifacts.contactSheetPath) {
    lines.push(`${c.muted}Contact sheet:${c.reset} ${report.artifacts.contactSheetPath}`);
  }
  lines.push(`${c.muted}JSON report:  ${c.reset} ${report.artifacts.reportPath}`);
  lines.push("");

  return lines.join("\n");
}

export function formatCompareReportTerminal(report: CompareReport): string {
  const lines: string[] = [];
  const isPass = report.afterVerdict === "PASS";
  const badge = isPass
    ? `${c.bgEmerald} ${report.verdictTransition} ${c.reset}`
    : `${c.bgRose} ${report.verdictTransition} ${c.reset}`;
  const sign = report.summary.scoreDelta >= 0 ? "+" : "";

  lines.push("");
  lines.push(
    `${c.bold}${c.white}[+] CRITIC MCP · BEFORE / AFTER${c.reset} ${c.muted}by Project${c.reset}  ${badge}`,
  );
  lines.push(
    `${c.emerald}✓ ${report.summary.fixedCount} fixed${c.reset}  ${c.muted}│${c.reset}  ${report.summary.remainingCount} remaining  ${c.muted}│${c.reset}  ${report.summary.introducedCount} new  ${c.muted}│${c.reset}  Score ${report.summary.beforeScore} → ${c.bold}${report.summary.afterScore}${c.reset} (${sign}${report.summary.scoreDelta})  ${c.muted}│${c.reset}  ${c.emerald}0 LLM tokens${c.reset}`,
  );
  lines.push(`${c.muted}${"─".repeat(78)}${c.reset}`);

  for (const vp of report.viewports) {
    lines.push(
      `  ${c.bold}${vp.label}${c.reset}: ${vp.beforeIssues} → ${vp.afterIssues} issues  ${c.emerald}(${vp.fixedCount} fixed)${c.reset}  score ${vp.beforeScore} → ${vp.afterScore}`,
    );
  }

  if (report.fixed.length > 0) {
    lines.push("");
    lines.push(`  ${c.emerald}${c.bold}Fixed bugs:${c.reset}`);
    for (const item of report.fixed) {
      lines.push(
        `    ${c.emerald}✓${c.reset} [${item.viewport}] ${c.violet}${item.rule}${c.reset} ${c.cyan}${item.selector}${c.reset} — ${item.title}`,
      );
    }
  }

  if (report.remaining.length > 0) {
    lines.push("");
    lines.push(`  ${c.amber}${c.bold}Remaining bugs:${c.reset}`);
    for (const item of report.remaining) {
      lines.push(
        `    ${c.amber}•${c.reset} [${item.viewport}] ${c.violet}${item.rule}${c.reset} ${c.cyan}${item.selector}${c.reset} — ${item.title}`,
      );
    }
  }

  if (report.introduced.length > 0) {
    lines.push("");
    lines.push(`  ${c.rose}${c.bold}New regressions:${c.reset}`);
    for (const item of report.introduced) {
      lines.push(
        `    ${c.rose}!${c.reset} [${item.viewport}] ${c.violet}${item.rule}${c.reset} ${c.cyan}${item.selector}${c.reset} — ${item.title}`,
      );
    }
  }

  lines.push("");
  lines.push(`${c.muted}${"─".repeat(78)}${c.reset}`);
  lines.push(`${c.muted}Before/After sheet:${c.reset} ${report.artifacts.comparisonSheetPath}`);
  lines.push(`${c.muted}Compare JSON:      ${c.reset} ${report.artifacts.compareReportPath}`);
  lines.push("");

  return lines.join("\n");
}
