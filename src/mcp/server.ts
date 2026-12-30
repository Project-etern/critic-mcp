import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { auditUrl } from "../audit/audit-url.js";
import { compareBeforeAfter } from "../compare/compare.js";
import type { RuleId } from "../types.js";
import { CRITIC_VERSION } from "../version.js";

const RULE_ENUM = z.enum([
  "horizontal-overflow",
  "element-overlap",
  "text-clipping",
  "viewport-escape",
  "broken-image",
  "small-touch-target",
  "low-contrast",
  "safe-zone-violation",
]);

export function createCriticMcpServer(): McpServer {
  const server = new McpServer(
    {
      name: "critic-mcp",
      version: CRITIC_VERSION,
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  server.registerTool(
    "audit_url",
    {
      title: "Audit URL (DOM X-Ray + Visual QA)",
      description:
        "Deterministic, zero-LLM-token visual and geometric UI audit on a local or production URL (or local HTML file). " +
        "Checks element overlaps (getBoundingClientRect), horizontal overflow, clipped text, viewport escapes, broken/distorted images, " +
        "touch targets (<44px), WCAG 2.1 contrast, and platform safe-zones (telegram-mini-app, shorts-9x16). " +
        "Returns strict JSON (verdict: PASS | REVISE, score, CSS selectors, coordinates, fix recommendations) plus a compact annotated contact sheet image. " +
        "Fix reported bugs and re-run until verdict === PASS.",
      inputSchema: {
        url: z
          .string()
          .min(1)
          .describe("Target http(s):// URL, localhost:port URL, or local HTML file path."),
        viewports: z
          .array(z.string())
          .optional()
          .describe(
            'Viewports to audit. Presets: "mobile" (390x844), "desktop" (1440x900), "telegram-mini-app" (390x780), "shorts-9x16" (1080x1920), "tablet" (768x1024), or custom "WxH" / "name:WxH". Defaults to ["mobile", "desktop"].',
          ),
        outputDir: z
          .string()
          .optional()
          .describe("Optional directory path for saving screenshots, contact-sheet.png, and report.json."),
        waitMs: z
          .number()
          .int()
          .min(0)
          .max(15000)
          .optional()
          .describe("Optional post-load settle delay in milliseconds (default: 250)."),
        waitForSelector: z
          .string()
          .optional()
          .describe("Optional CSS selector to wait for before running the DOM X-Ray."),
        fullPage: z
          .boolean()
          .optional()
          .describe("Capture full-page screenshot (capped at 3200px height). Default: true."),
        failOn: z
          .enum(["any", "critical"])
          .optional()
          .describe('Verdict strictness: "any" (default) requires 0 issues for PASS; "critical" allows warnings.'),
        minTouchTargetPx: z
          .number()
          .int()
          .min(16)
          .max(80)
          .optional()
          .describe("Minimum mobile/touch target size in CSS pixels (default: 44)."),
        disabledRules: z
          .array(RULE_ENUM)
          .optional()
          .describe("Optional list of rule IDs to skip."),
        includeImage: z
          .boolean()
          .optional()
          .describe("Attach the annotated contact-sheet.png as an image block (default: true)."),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      const report = await auditUrl({
        url: args.url,
        viewports: args.viewports,
        outputDir: args.outputDir,
        waitMs: args.waitMs,
        waitForSelector: args.waitForSelector,
        fullPage: args.fullPage,
        failOn: args.failOn,
        rules: {
          minTouchTargetPx: args.minTouchTargetPx,
          disabledRules: args.disabledRules as RuleId[] | undefined,
        },
        renderVisuals: true,
      });

      const content: Array<
        | { type: "text"; text: string }
        | { type: "image"; data: string; mimeType: string }
      > = [
        {
          type: "text",
          text: JSON.stringify(report, null, 2),
        },
      ];

      if (
        args.includeImage !== false &&
        report.artifacts.contactSheetPath &&
        fs.existsSync(report.artifacts.contactSheetPath)
      ) {
        content.push({
          type: "image",
          data: fs.readFileSync(report.artifacts.contactSheetPath).toString("base64"),
          mimeType: "image/png",
        });
      }

      return { content };
    },
  );

  server.registerTool(
    "compare_before_after",
    {
      title: "Compare Before / After QA",
      description:
        "Stitches a side-by-side Before / After visual QA sheet and calculates exact fixed bugs, remaining bugs, regressions, score delta, and verdict transition (e.g. REVISE → PASS). " +
        "Accepts either saved critic-mcp report.json file paths OR two live URLs/HTML paths.",
      inputSchema: {
        before: z
          .string()
          .min(1)
          .describe("Path to a previous report.json OR a URL/HTML file representing the Before state."),
        after: z
          .string()
          .min(1)
          .describe("Path to an updated report.json OR a URL/HTML file representing the After state."),
        viewports: z
          .array(z.string())
          .optional()
          .describe("Viewports to audit when passing live URLs (defaults to mobile + desktop or matches before report)."),
        outputDir: z
          .string()
          .optional()
          .describe("Optional directory for saving before-after.png and compare-report.json."),
        beforeLabel: z
          .string()
          .optional()
          .describe('Optional label for the left pane (default: "BEFORE").'),
        afterLabel: z
          .string()
          .optional()
          .describe('Optional label for the right pane (default: "AFTER").'),
        failOn: z
          .enum(["any", "critical"])
          .optional()
          .describe('Verdict strictness when auditing live URLs (default: "any").'),
        includeImage: z
          .boolean()
          .optional()
          .describe("Attach before-after.png as an image block (default: true)."),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      const report = await compareBeforeAfter({
        before: args.before,
        after: args.after,
        viewports: args.viewports,
        outputDir: args.outputDir,
        beforeLabel: args.beforeLabel,
        afterLabel: args.afterLabel,
        failOn: args.failOn,
      });

      const content: Array<
        | { type: "text"; text: string }
        | { type: "image"; data: string; mimeType: string }
      > = [
        {
          type: "text",
          text: JSON.stringify(report, null, 2),
        },
      ];

      if (
        args.includeImage !== false &&
        report.artifacts.comparisonSheetPath &&
        fs.existsSync(report.artifacts.comparisonSheetPath)
      ) {
        content.push({
          type: "image",
          data: fs
            .readFileSync(report.artifacts.comparisonSheetPath)
            .toString("base64"),
          mimeType: "image/png",
        });
      }

      return { content };
    },
  );

  return server;
}

export async function runMcpStdioServer(): Promise<void> {
  const server = createCriticMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
