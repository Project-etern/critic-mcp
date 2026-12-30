import { createHash } from "node:crypto";
import {
  ALL_RULES,
  type AuditIssue,
  type RuleId,
  type Verdict,
  type ViewportAuditResult,
} from "../types.js";
import type { RawDetectedIssue } from "./dom-xray.js";

export function emptyRuleCounts(): Record<RuleId, number> {
  return {
    "horizontal-overflow": 0,
    "element-overlap": 0,
    "text-clipping": 0,
    "viewport-escape": 0,
    "broken-image": 0,
    "small-touch-target": 0,
    "low-contrast": 0,
    "safe-zone-violation": 0,
  };
}

export function makeIssueFingerprint(
  viewportName: string,
  rule: RuleId,
  selector: string,
  secondarySelector?: string,
): string {
  const raw = [viewportName, rule, selector, secondarySelector ?? ""].join("|");
  return createHash("sha1").update(raw).digest("hex").slice(0, 12);
}

/**
 * Sorts issues deterministically (critical first, then top-to-bottom),
 * assigns crisp marker IDs (e.g. M1, M2, D1) and stable fingerprints.
 */
export function finalizeViewportIssues(
  rawIssues: RawDetectedIssue[],
  viewportName: string,
  shortCode: string,
): AuditIssue[] {
  const sorted = [...rawIssues].sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === "critical" ? -1 : 1;
    }
    if (Math.abs(a.rect.y - b.rect.y) > 8) {
      return a.rect.y - b.rect.y;
    }
    if (Math.abs(a.rect.x - b.rect.x) > 8) {
      return a.rect.x - b.rect.x;
    }
    return a.rule.localeCompare(b.rule);
  });

  return sorted.map((issue, idx) => ({
    ...issue,
    id: `${shortCode}${idx + 1}`,
    fingerprint: makeIssueFingerprint(
      viewportName,
      issue.rule,
      issue.selector,
      issue.secondarySelector,
    ),
  }));
}

export function computeScore(issues: Pick<AuditIssue, "severity">[]): number {
  let penalty = 0;
  for (const issue of issues) {
    penalty += issue.severity === "critical" ? 16 : 6;
  }
  return Math.max(0, Math.min(100, 100 - penalty));
}

export function computeVerdict(
  critical: number,
  warnings: number,
  failOn: "any" | "critical" = "any",
): Verdict {
  if (failOn === "critical") {
    return critical === 0 ? "PASS" : "REVISE";
  }
  return critical === 0 && warnings === 0 ? "PASS" : "REVISE";
}

export function summarizeIssues(issues: AuditIssue[]): {
  totalIssues: number;
  critical: number;
  warnings: number;
  byRule: Record<RuleId, number>;
} {
  const byRule = emptyRuleCounts();
  let critical = 0;
  let warnings = 0;

  for (const issue of issues) {
    byRule[issue.rule] = (byRule[issue.rule] ?? 0) + 1;
    if (issue.severity === "critical") critical++;
    else warnings++;
  }

  return {
    totalIssues: issues.length,
    critical,
    warnings,
    byRule,
  };
}

export function summarizeReport(
  viewports: ViewportAuditResult[],
  failOn: "any" | "critical",
): {
  verdict: Verdict;
  score: number;
  summary: {
    totalIssues: number;
    critical: number;
    warnings: number;
    byRule: Record<RuleId, number>;
    viewportsAudited: number;
    viewportsPassed: number;
  };
} {
  const byRule = emptyRuleCounts();
  let totalIssues = 0;
  let critical = 0;
  let warnings = 0;
  let scoreSum = 0;
  let viewportsPassed = 0;

  for (const vp of viewports) {
    totalIssues += vp.summary.totalIssues;
    critical += vp.summary.critical;
    warnings += vp.summary.warnings;
    scoreSum += vp.score;
    if (vp.verdict === "PASS") viewportsPassed++;
    for (const rule of ALL_RULES) {
      byRule[rule] += vp.summary.byRule[rule] ?? 0;
    }
  }

  const score =
    viewports.length > 0 ? Math.round(scoreSum / viewports.length) : 100;
  const verdict = computeVerdict(critical, warnings, failOn);

  return {
    verdict,
    score,
    summary: {
      totalIssues,
      critical,
      warnings,
      byRule,
      viewportsAudited: viewports.length,
      viewportsPassed,
    },
  };
}
