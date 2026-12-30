export type RuleId =
  | "horizontal-overflow"
  | "element-overlap"
  | "text-clipping"
  | "viewport-escape"
  | "broken-image"
  | "small-touch-target"
  | "low-contrast"
  | "safe-zone-violation";

export type Severity = "critical" | "warning";

export type Verdict = "PASS" | "REVISE";

export type PresetName =
  | "mobile"
  | "desktop"
  | "telegram-mini-app"
  | "shorts-9x16"
  | "tablet";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SafeZoneBands {
  /** Top unsafe inset in CSS pixels (e.g., Telegram header, iOS notch, Shorts top UI). */
  top?: number;
  /** Bottom unsafe inset in CSS pixels (e.g., home indicator, Shorts captions/CTA). */
  bottom?: number;
  /** Left unsafe inset in CSS pixels. */
  left?: number;
  /** Right unsafe inset in CSS pixels (e.g., Shorts like/share vertical rail). */
  right?: number;
  /** Human-readable labels shown on annotated overlays. */
  labels?: {
    top?: string;
    bottom?: string;
    left?: string;
    right?: string;
  };
  /**
   * When true, only elements with position fixed/sticky or interactive elements
   * inside the unsafe zone are flagged; when false, all visible text & interactive
   * elements inside the initial viewport safe zone are flagged.
   */
  strictAllVisible?: boolean;
}

export interface ViewportConfig {
  name: string;
  label: string;
  shortCode: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
  safeZones?: SafeZoneBands;
  /** When true, screenshots capture only the exact frame (ideal for 9:16 video frames). */
  clipToViewport?: boolean;
}

export interface CustomViewportInput {
  name: string;
  width: number;
  height: number;
  deviceScaleFactor?: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  safeZones?: SafeZoneBands;
  clipToViewport?: boolean;
}

export type ViewportInput = PresetName | string | CustomViewportInput;

export interface RuleThresholds {
  /** Minimum touch target dimension in CSS px on mobile/touch viewports (default: 44). */
  minTouchTargetPx?: number;
  /** Minimum WCAG AA contrast ratio for normal text (default: 4.5). */
  minContrastNormal?: number;
  /** Minimum WCAG AA contrast ratio for large text (default: 3.0). */
  minContrastLarge?: number;
  /** Minimum overlap dimension in CSS px to report collision (default: 4). */
  minOverlapPx?: number;
  /** Enable only specific rules (if omitted, all rules enabled). */
  enabledRules?: RuleId[];
  /** Disable specific rules. */
  disabledRules?: RuleId[];
  /** Check safe zones when preset defines them (default: true). */
  checkSafeZones?: boolean;
}

export interface AuditOptions {
  url: string;
  viewports?: ViewportInput[];
  outputDir?: string;
  waitMs?: number;
  waitForSelector?: string;
  fullPage?: boolean;
  /** Max fullPage screenshot height in CSS px (default: 3200). */
  maxScreenshotHeight?: number;
  /** Timeout for page navigation in ms (default: 30000). */
  timeoutMs?: number;
  /** Verdict strictness: "any" fails on critical OR warning (default); "critical" fails only on critical. */
  failOn?: "any" | "critical";
  rules?: RuleThresholds;
  /** Generate visual annotated PNGs & contact sheet (default: true). */
  renderVisuals?: boolean;
}

export interface AuditIssue {
  /** Short marker ID matching the pin drawn on the annotated screenshot (e.g. M1, D1). */
  id: string;
  /** Stable deterministic fingerprint for before/after diffing. */
  fingerprint: string;
  rule: RuleId;
  severity: Severity;
  title: string;
  message: string;
  selector: string;
  secondarySelector?: string;
  rect: Rect;
  secondaryRect?: Rect;
  /** Whether the issue falls below the initial fold. */
  belowFold: boolean;
  metrics?: Record<string, number | string | boolean>;
  recommendation: string;
}

export interface ConsoleFailure {
  type: "pageerror" | "console-error" | "request-failed" | "http-error";
  message: string;
  url?: string;
  status?: number;
}

export interface ViewportAuditResult {
  viewport: ViewportConfig;
  verdict: Verdict;
  score: number;
  durationMs: number;
  pageTitle: string;
  documentSize: {
    width: number;
    height: number;
    scrollWidth: number;
    scrollHeight: number;
  };
  screenshotSize: {
    width: number;
    height: number;
  };
  summary: {
    totalIssues: number;
    critical: number;
    warnings: number;
    byRule: Record<RuleId, number>;
  };
  issues: AuditIssue[];
  diagnostics: ConsoleFailure[];
  screenshots: {
    raw: string;
    annotated: string;
  };
}

export interface AuditReport {
  tool: "critic-mcp";
  version: string;
  url: string;
  resolvedUrl: string;
  timestamp: string;
  verdict: Verdict;
  score: number;
  durationMs: number;
  llmTokensUsed: 0;
  failOn: "any" | "critical";
  summary: {
    totalIssues: number;
    critical: number;
    warnings: number;
    byRule: Record<RuleId, number>;
    viewportsAudited: number;
    viewportsPassed: number;
  };
  artifacts: {
    outputDir: string;
    reportPath: string;
    contactSheetPath: string;
    viewportScreenshots: Record<string, { raw: string; annotated: string }>;
  };
  viewports: ViewportAuditResult[];
}

export interface CompareOptions {
  /** Existing report.json path OR live URL for "before" state. */
  before: string;
  /** Existing report.json path OR live URL for "after" state. */
  after: string;
  viewports?: ViewportInput[];
  outputDir?: string;
  waitMs?: number;
  fullPage?: boolean;
  failOn?: "any" | "critical";
  rules?: RuleThresholds;
  beforeLabel?: string;
  afterLabel?: string;
}

export interface IssueDeltaItem {
  viewport: string;
  rule: RuleId;
  severity: Severity;
  title: string;
  selector: string;
  fingerprint: string;
  beforeId?: string;
  afterId?: string;
}

export interface ViewportComparison {
  viewportName: string;
  label: string;
  beforeScore: number;
  afterScore: number;
  scoreDelta: number;
  beforeIssues: number;
  afterIssues: number;
  fixedCount: number;
  remainingCount: number;
  introducedCount: number;
  beforeScreenshot: string;
  afterScreenshot: string;
  beforeVerdict: Verdict;
  afterVerdict: Verdict;
}

export interface CompareReport {
  tool: "critic-mcp";
  version: string;
  timestamp: string;
  durationMs: number;
  llmTokensUsed: 0;
  beforeLabel: string;
  afterLabel: string;
  beforeUrl: string;
  afterUrl: string;
  beforeVerdict: Verdict;
  afterVerdict: Verdict;
  verdictTransition: string;
  improved: boolean;
  summary: {
    beforeTotal: number;
    afterTotal: number;
    beforeCritical: number;
    afterCritical: number;
    beforeWarnings: number;
    afterWarnings: number;
    beforeScore: number;
    afterScore: number;
    scoreDelta: number;
    fixedCount: number;
    remainingCount: number;
    introducedCount: number;
  };
  fixed: IssueDeltaItem[];
  remaining: IssueDeltaItem[];
  introduced: IssueDeltaItem[];
  viewports: ViewportComparison[];
  artifacts: {
    outputDir: string;
    compareReportPath: string;
    comparisonSheetPath: string;
    beforeReportPath: string;
    afterReportPath: string;
  };
}

export const ALL_RULES: readonly RuleId[] = [
  "horizontal-overflow",
  "element-overlap",
  "text-clipping",
  "viewport-escape",
  "broken-image",
  "small-touch-target",
  "low-contrast",
  "safe-zone-violation",
] as const;
