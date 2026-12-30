import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";
import { resolveViewports } from "../presets.js";
import type {
  AuditOptions,
  AuditReport,
  ConsoleFailure,
  ViewportAuditResult,
} from "../types.js";
import { launchAuditBrowser } from "../utils/browser.js";
import { createOutputDir, normalizeTargetUrl } from "../utils/paths.js";
import { CRITIC_VERSION } from "../version.js";
import { renderAnnotatedScreenshot } from "../visual/annotate.js";
import { renderContactSheet } from "../visual/contact-sheet.js";
import { resolveEnabledRules, runDomXray } from "./dom-xray.js";
import {
  computeScore,
  computeVerdict,
  finalizeViewportIssues,
  summarizeIssues,
  summarizeReport,
} from "./scoring.js";

/**
 * Reads exact pixel dimensions from a PNG file's IHDR header (bytes 16..24).
 */
function readPngDimensions(filePath: string): { width: number; height: number } {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(24);
    fs.readSync(fd, buf, 0, 24, 0);
    // PNG signature check
    if (buf.readUInt32BE(0) === 0x89504e47) {
      return {
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
      };
    }
    return { width: 0, height: 0 };
  } finally {
    fs.closeSync(fd);
  }
}

export interface InternalAuditRuntime {
  browser?: Browser;
}

/**
 * Main Critic MCP deterministic audit orchestrator.
 * Launches headless Chromium (or reuses a provided Browser), audits every requested viewport,
 * runs the zero-token DOM X-Ray, renders annotated screenshots + Obsidian contact sheet,
 * and saves strict JSON report to disk.
 */
export async function auditUrl(
  options: AuditOptions,
  runtime?: InternalAuditRuntime,
): Promise<AuditReport> {
  const totalStart = Date.now();
  const resolvedUrl = normalizeTargetUrl(options.url);
  const viewports = resolveViewports(options.viewports);
  const outputDir = createOutputDir(options.url, options.outputDir);
  const waitMs = options.waitMs ?? 250;
  const fullPageDefault = options.fullPage ?? true;
  const maxScreenshotHeight = options.maxScreenshotHeight ?? 3200;
  const timeoutMs = options.timeoutMs ?? 30000;
  const failOn = options.failOn ?? "any";
  const renderVisuals = options.renderVisuals ?? true;
  const enabledRules = resolveEnabledRules(options.rules);

  const ownsBrowser = !runtime?.browser;
  const browser = runtime?.browser ?? (await launchAuditBrowser());

  const viewportResults: ViewportAuditResult[] = [];
  const viewportScreenshots: Record<string, { raw: string; annotated: string }> = {};

  try {
    for (const vp of viewports) {
      const vpStart = Date.now();
      const diagnostics: ConsoleFailure[] = [];

      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.deviceScaleFactor,
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        reducedMotion: "reduce",
      });

      let xray;
      const rawPath = path.join(outputDir, `raw-${vp.name}.png`);
      const annotatedPath = path.join(outputDir, `annotated-${vp.name}.png`);
      let cssShotW = vp.width;
      let cssShotH = vp.height;

      try {
        const page = await context.newPage();

        page.on("pageerror", (err) => {
          diagnostics.push({
            type: "pageerror",
            message: err.message,
          });
        });

        page.on("console", (msg) => {
          if (msg.type() === "error") {
            diagnostics.push({
              type: "console-error",
              message: msg.text(),
            });
          }
        });

        page.on("requestfailed", (req) => {
          diagnostics.push({
            type: "request-failed",
            url: req.url(),
            message: req.failure()?.errorText ?? "Request failed",
          });
        });

        page.on("response", (res) => {
          if (res.status() >= 400) {
            diagnostics.push({
              type: "http-error",
              url: res.url(),
              status: res.status(),
              message: `HTTP ${res.status()} ${res.statusText()}`,
            });
          }
        });

        await page.goto(resolvedUrl, {
          waitUntil: "load",
          timeout: timeoutMs,
        });

        if (options.waitForSelector) {
          await page.waitForSelector(options.waitForSelector, {
            timeout: Math.min(timeoutMs, 10000),
          });
        }

        // Wait for fonts & image load settles (bounded to 1500ms so broken images don't stall)
        await page.evaluate(async () => {
          try {
            await Promise.race([
              document.fonts ? document.fonts.ready : Promise.resolve(),
              new Promise((r) => setTimeout(r, 1200)),
            ]);
          } catch {
            // ignore font API errors
          }
        });

        if (waitMs > 0) {
          await page.waitForTimeout(waitMs);
        }

        // Ensure scroll position is at top (0, 0) for consistent geometry & screenshots
        await page.evaluate(() => window.scrollTo(0, 0));

        // 1. Run deterministic zero-token DOM X-Ray
        xray = await runDomXray(page, {
          viewportWidth: vp.width,
          viewportHeight: vp.height,
          isTouchViewport: vp.hasTouch || vp.isMobile,
          safeZones: vp.safeZones,
          enabledRules,
          minTouchTargetPx: options.rules?.minTouchTargetPx ?? 44,
          minContrastNormal: options.rules?.minContrastNormal ?? 4.5,
          minContrastLarge: options.rules?.minContrastLarge ?? 3.0,
          minOverlapPx: options.rules?.minOverlapPx ?? 4,
          checkSafeZones: options.rules?.checkSafeZones ?? true,
        });

        // 2. Capture clean raw screenshot (without touching target page DOM)
        const shouldFullPage = fullPageDefault && !vp.clipToViewport;
        const desiredHeight = shouldFullPage
          ? Math.min(Math.max(vp.height, xray.documentSize.scrollHeight), maxScreenshotHeight)
          : vp.height;

        if (shouldFullPage && xray.documentSize.scrollHeight <= maxScreenshotHeight) {
          await page.screenshot({
            path: rawPath,
            type: "png",
            fullPage: true,
          });
        } else {
          await page.screenshot({
            path: rawPath,
            type: "png",
            clip: {
              x: 0,
              y: 0,
              width: vp.width,
              height: desiredHeight,
            },
          });
        }

        const pxDims = readPngDimensions(rawPath);
        if (pxDims.width > 0 && pxDims.height > 0) {
          cssShotW = Math.round(pxDims.width / (vp.deviceScaleFactor || 1));
          cssShotH = Math.round(pxDims.height / (vp.deviceScaleFactor || 1));
        } else {
          cssShotW = vp.width;
          cssShotH = desiredHeight;
        }
      } finally {
        await context.close();
      }

      const issues = finalizeViewportIssues(xray.issues, vp.name, vp.shortCode);
      const summary = summarizeIssues(issues);
      const score = computeScore(issues);
      const verdict = computeVerdict(summary.critical, summary.warnings, failOn);

      // 3. Render crisp annotated overlay screenshot
      if (renderVisuals) {
        await renderAnnotatedScreenshot({
          browser,
          rawScreenshotPath: rawPath,
          outputPath: annotatedPath,
          viewport: vp,
          screenshotWidth: cssShotW,
          screenshotHeight: cssShotH,
          issues,
        });
      }

      const vpResult: ViewportAuditResult = {
        viewport: vp,
        verdict,
        score,
        durationMs: Date.now() - vpStart,
        pageTitle: xray.pageTitle,
        documentSize: xray.documentSize,
        screenshotSize: { width: cssShotW, height: cssShotH },
        summary,
        issues,
        diagnostics,
        screenshots: {
          raw: rawPath,
          annotated: renderVisuals ? annotatedPath : rawPath,
        },
      };

      viewportResults.push(vpResult);
      viewportScreenshots[vp.name] = vpResult.screenshots;
    }

    const reportPath = path.join(outputDir, "report.json");
    const contactSheetPath = path.join(outputDir, "contact-sheet.png");
    const agg = summarizeReport(viewportResults, failOn);

    const report: AuditReport = {
      tool: "critic-mcp",
      version: CRITIC_VERSION,
      url: options.url,
      resolvedUrl,
      timestamp: new Date().toISOString(),
      verdict: agg.verdict,
      score: agg.score,
      durationMs: Date.now() - totalStart,
      llmTokensUsed: 0,
      failOn,
      summary: agg.summary,
      artifacts: {
        outputDir,
        reportPath,
        contactSheetPath: renderVisuals ? contactSheetPath : "",
        viewportScreenshots,
      },
      viewports: viewportResults,
    };

    if (renderVisuals) {
      await renderContactSheet(browser, report, contactSheetPath);
      report.durationMs = Date.now() - totalStart;
    }

    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
    return report;
  } finally {
    if (ownsBrowser) {
      await browser.close();
    }
  }
}
