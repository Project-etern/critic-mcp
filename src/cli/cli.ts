import { auditUrl } from "../audit/audit-url.js";
import { compareBeforeAfter } from "../compare/compare.js";
import { runMcpStdioServer } from "../mcp/server.js";
import { VIEWPORT_PRESETS } from "../presets.js";
import type { RuleId } from "../types.js";
import { CRITIC_VERSION } from "../version.js";
import {
  formatAuditReportTerminal,
  formatCompareReportTerminal,
} from "./format.js";

const HELP_TEXT = `
ui-critic-mcp (Critic MCP) v${CRITIC_VERSION} — Deterministic visual & geometric UI QA for AI agents (by Project)

USAGE
  ui-critic-mcp                          Start MCP stdio server (for Cursor / Claude Code / Antigravity / Windsurf)
  ui-critic-mcp serve                    Explicitly start MCP stdio server
  ui-critic-mcp audit <url> [options]    Run DOM X-Ray audit & generate annotated contact sheet
  ui-critic-mcp compare <before> <after> Compare two report.json files or two live URLs
  ui-critic-mcp presets                  List built-in viewport presets

AUDIT OPTIONS
  -v, --viewports <list>   Comma-separated presets or WxH (default: mobile,desktop)
                           Presets: mobile, desktop, telegram-mini-app, shorts-9x16, tablet
  -o, --out <dir>          Output directory for PNGs & report.json
  --wait <ms>              Settle delay after load in ms (default: 250)
  --wait-for <selector>    Wait for a CSS selector before running X-Ray
  --viewport-only          Capture viewport only instead of full page
  --fail-on <any|critical> Verdict strictness (default: any)
  --min-touch <px>         Minimum mobile touch target size (default: 44)
  --disable <rules>        Comma-separated rules to disable
  --no-visuals             Skip annotated PNGs & contact sheet (fast JSON-only CI mode)
  --json                   Output strict JSON to stdout

COMPARE OPTIONS
  -v, --viewports <list>   Viewports when comparing live URLs
  -o, --out <dir>          Output directory for before-after.png & compare-report.json
  --before-label <text>    Label for before pane (default: BEFORE)
  --after-label <text>     Label for after pane (default: AFTER)
  --fail-on <any|critical> Verdict strictness (default: any)
  --json                   Output strict JSON to stdout

EXAMPLES
  npx ui-critic-mcp audit http://localhost:3000
  npx ui-critic-mcp audit http://localhost:3000 -v mobile,desktop,telegram-mini-app -o ./qa
  npx ui-critic-mcp compare ./demo/broken.html ./demo/fixed.html -o ./qa-diff
`.trim();

function parseFlagValue(
  argv: string[],
  index: number,
  flag: string,
): { value: string; nextIndex: number } {
  const next = argv[index + 1];
  if (!next || next.startsWith("-")) {
    throw new Error(`Missing value for flag ${flag}`);
  }
  return { value: next, nextIndex: index + 1 };
}

function parseList(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function runCli(argv: string[]): Promise<number> {
  if (argv.length === 0 || argv[0] === "serve" || argv[0] === "mcp") {
    await runMcpStdioServer();
    return 0;
  }

  const first = argv[0]!;
  if (first === "-h" || first === "--help" || first === "help") {
    process.stdout.write(`${HELP_TEXT}\n`);
    return 0;
  }

  if (first === "-V" || first === "--version" || first === "version") {
    process.stdout.write(`${CRITIC_VERSION}\n`);
    return 0;
  }

  if (first === "presets") {
    process.stdout.write("\nBuilt-in viewport presets:\n");
    for (const preset of Object.values(VIEWPORT_PRESETS)) {
      const sz = preset.safeZones
        ? ` · safe zones (top:${preset.safeZones.top ?? 0}, bottom:${preset.safeZones.bottom ?? 0}, right:${preset.safeZones.right ?? 0})`
        : "";
      process.stdout.write(
        `  ${preset.name.padEnd(20)} ${String(preset.width).padStart(4)}×${String(preset.height).padEnd(4)} dpr=${preset.deviceScaleFactor}${preset.isMobile ? " touch" : ""}${sz}\n`,
      );
    }
    process.stdout.write("\nCustom format also supported: 375x667 or iphone:375x667\n\n");
    return 0;
  }

  // Allow shorthand `critic-mcp http://localhost:3000` -> `audit`
  const isImplicitAudit =
    first !== "audit" &&
    first !== "compare" &&
    !first.startsWith("-") &&
    (/^https?:\/\//i.test(first) ||
      /^file:\/\//i.test(first) ||
      /^localhost(:\d+)?/i.test(first) ||
      first.endsWith(".html") ||
      first.endsWith(".htm"));

  const command = isImplicitAudit ? "audit" : first;
  const args = isImplicitAudit ? argv : argv.slice(1);

  if (command === "audit") {
    const positionals: string[] = [];
    let viewports: string[] | undefined;
    let outputDir: string | undefined;
    let waitMs: number | undefined;
    let waitForSelector: string | undefined;
    let fullPage = true;
    let failOn: "any" | "critical" = "any";
    let minTouchTargetPx: number | undefined;
    let disabledRules: RuleId[] | undefined;
    let renderVisuals = true;
    let jsonOnly = false;

    for (let i = 0; i < args.length; i++) {
      const tok = args[i]!;
      if (tok === "-v" || tok === "--viewports") {
        const res = parseFlagValue(args, i, tok);
        viewports = parseList(res.value);
        i = res.nextIndex;
      } else if (tok === "-o" || tok === "--out" || tok === "--output") {
        const res = parseFlagValue(args, i, tok);
        outputDir = res.value;
        i = res.nextIndex;
      } else if (tok === "--wait") {
        const res = parseFlagValue(args, i, tok);
        waitMs = Number(res.value);
        i = res.nextIndex;
      } else if (tok === "--wait-for") {
        const res = parseFlagValue(args, i, tok);
        waitForSelector = res.value;
        i = res.nextIndex;
      } else if (tok === "--viewport-only") {
        fullPage = false;
      } else if (tok === "--fail-on") {
        const res = parseFlagValue(args, i, tok);
        if (res.value !== "any" && res.value !== "critical") {
          throw new Error(`Invalid --fail-on value "${res.value}". Use "any" or "critical".`);
        }
        failOn = res.value;
        i = res.nextIndex;
      } else if (tok === "--min-touch") {
        const res = parseFlagValue(args, i, tok);
        minTouchTargetPx = Number(res.value);
        i = res.nextIndex;
      } else if (tok === "--disable") {
        const res = parseFlagValue(args, i, tok);
        disabledRules = parseList(res.value) as RuleId[];
        i = res.nextIndex;
      } else if (tok === "--no-visuals") {
        renderVisuals = false;
      } else if (tok === "--json") {
        jsonOnly = true;
      } else if (tok.startsWith("-")) {
        throw new Error(`Unknown option "${tok}". Run "critic-mcp --help" for usage.`);
      } else {
        positionals.push(tok);
      }
    }

    const url = positionals[0];
    if (!url) {
      throw new Error('Missing target URL. Example: critic-mcp audit http://localhost:3000');
    }

    const report = await auditUrl({
      url,
      viewports,
      outputDir,
      waitMs,
      waitForSelector,
      fullPage,
      failOn,
      renderVisuals,
      rules: {
        minTouchTargetPx,
        disabledRules,
      },
    });

    if (jsonOnly) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatAuditReportTerminal(report));
    }

    return report.verdict === "PASS" ? 0 : 1;
  }

  if (command === "compare") {
    const positionals: string[] = [];
    let viewports: string[] | undefined;
    let outputDir: string | undefined;
    let beforeLabel: string | undefined;
    let afterLabel: string | undefined;
    let failOn: "any" | "critical" = "any";
    let jsonOnly = false;

    for (let i = 0; i < args.length; i++) {
      const tok = args[i]!;
      if (tok === "-v" || tok === "--viewports") {
        const res = parseFlagValue(args, i, tok);
        viewports = parseList(res.value);
        i = res.nextIndex;
      } else if (tok === "-o" || tok === "--out" || tok === "--output") {
        const res = parseFlagValue(args, i, tok);
        outputDir = res.value;
        i = res.nextIndex;
      } else if (tok === "--before-label") {
        const res = parseFlagValue(args, i, tok);
        beforeLabel = res.value;
        i = res.nextIndex;
      } else if (tok === "--after-label") {
        const res = parseFlagValue(args, i, tok);
        afterLabel = res.value;
        i = res.nextIndex;
      } else if (tok === "--fail-on") {
        const res = parseFlagValue(args, i, tok);
        if (res.value !== "any" && res.value !== "critical") {
          throw new Error(`Invalid --fail-on value "${res.value}". Use "any" or "critical".`);
        }
        failOn = res.value;
        i = res.nextIndex;
      } else if (tok === "--json") {
        jsonOnly = true;
      } else if (tok.startsWith("-")) {
        throw new Error(`Unknown option "${tok}". Run "critic-mcp --help" for usage.`);
      } else {
        positionals.push(tok);
      }
    }

    const before = positionals[0];
    const after = positionals[1];
    if (!before || !after) {
      throw new Error(
        "Missing <before> and <after> arguments. Example: critic-mcp compare ./before/report.json ./after/report.json",
      );
    }

    const report = await compareBeforeAfter({
      before,
      after,
      viewports,
      outputDir,
      beforeLabel,
      afterLabel,
      failOn,
    });

    if (jsonOnly) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatCompareReportTerminal(report));
    }

    return report.afterVerdict === "PASS" ? 0 : 1;
  }

  throw new Error(`Unknown command "${command}". Run "critic-mcp --help" for usage.`);
}
