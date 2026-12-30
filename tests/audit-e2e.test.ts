import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditUrl } from "../src/audit/audit-url.js";
import { compareBeforeAfter } from "../src/compare/compare.js";

const DEMO_DIR = path.resolve(process.cwd(), "demo");

let server: http.Server;
let baseUrl = "";
let tmpDir = "";

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "critic-mcp-e2e-"));

  server = http.createServer((req, res) => {
    const cleanPath = (req.url || "/").split("?")[0]!;
    const filePath = path.join(DEMO_DIR, cleanPath.replace(/^\/+/, ""));
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === ".html"
        ? "text/html; charset=utf-8"
        : ext === ".svg"
          ? "image/svg+xml"
          : "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to start local test server");
  }
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("critic-mcp E2E audit_url & compare_before_after", () => {
  it("detects all core UI bugs on demo/broken.html with 0 LLM tokens", async () => {
    const outDir = path.join(tmpDir, "broken-audit");
    const report = await auditUrl({
      url: `${baseUrl}/broken.html`,
      viewports: ["mobile", "desktop", "telegram-mini-app"],
      outputDir: outDir,
    });

    expect(report.verdict).toBe("REVISE");
    expect(report.llmTokensUsed).toBe(0);
    expect(report.summary.critical).toBeGreaterThanOrEqual(8);

    const detectedRules = new Set(
      report.viewports.flatMap((vp) => vp.issues.map((i) => i.rule)),
    );

    expect(detectedRules.has("horizontal-overflow")).toBe(true);
    expect(detectedRules.has("element-overlap")).toBe(true);
    expect(detectedRules.has("text-clipping")).toBe(true);
    expect(detectedRules.has("viewport-escape")).toBe(true);
    expect(detectedRules.has("broken-image")).toBe(true);
    expect(detectedRules.has("small-touch-target")).toBe(true);
    expect(detectedRules.has("low-contrast")).toBe(true);
    expect(detectedRules.has("safe-zone-violation")).toBe(true);

    expect(fs.existsSync(report.artifacts.reportPath)).toBe(true);
    expect(fs.existsSync(report.artifacts.contactSheetPath)).toBe(true);
  }, 30000);

  it("scores 100/100 PASS with 0 issues on demo/fixed.html across mobile, desktop, and telegram-mini-app", async () => {
    const outDir = path.join(tmpDir, "fixed-audit");
    const report = await auditUrl({
      url: `${baseUrl}/fixed.html`,
      viewports: ["mobile", "desktop", "telegram-mini-app"],
      outputDir: outDir,
    });

    expect(report.verdict).toBe("PASS");
    expect(report.score).toBe(100);
    expect(report.summary.totalIssues).toBe(0);
    expect(report.llmTokensUsed).toBe(0);
    expect(fs.existsSync(report.artifacts.contactSheetPath)).toBe(true);
  }, 30000);

  it("compares Before vs After and produces REVISE → PASS visual proof", async () => {
    const outDir = path.join(tmpDir, "compare-audit");
    const cmp = await compareBeforeAfter({
      before: `${baseUrl}/broken.html`,
      after: `${baseUrl}/fixed.html`,
      viewports: ["mobile", "desktop"],
      outputDir: outDir,
    });

    expect(cmp.verdictTransition).toBe("REVISE → PASS");
    expect(cmp.improved).toBe(true);
    expect(cmp.summary.fixedCount).toBeGreaterThanOrEqual(10);
    expect(cmp.summary.remainingCount).toBe(0);
    expect(cmp.summary.introducedCount).toBe(0);
    expect(cmp.summary.afterScore).toBe(100);
    expect(cmp.llmTokensUsed).toBe(0);
    expect(fs.existsSync(cmp.artifacts.comparisonSheetPath)).toBe(true);
    expect(fs.existsSync(cmp.artifacts.compareReportPath)).toBe(true);
  }, 45000);

  it("does not false-positive on scrollable SPA feed cards passing behind a fixed bottom tab bar", async () => {
    const spaFile = path.join(tmpDir, "spa-bottom-nav.html");
    fs.writeFileSync(
      spaFile,
      `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; background: #050508; color: #F4F4F5; font-family: sans-serif; }
    #app { height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    main { flex: 1; overflow-y: auto; padding: 16px 16px 96px; display: flex; flex-direction: column; gap: 14px; }
    .card { background: #0D0E14; border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 16px; min-height: 220px; }
    .card button { margin-top: 12px; min-height: 44px; min-width: 120px; background: #F4F4F5; color: #09090B; border: none; border-radius: 8px; font-weight: 700; }
    nav.bottom-nav { position: fixed; left: 0; right: 0; bottom: 0; height: 60px; background: #0D0E14; border-top: 1px solid rgba(255,255,255,0.1); display: grid; grid-template-columns: repeat(4, 1fr); }
    nav.bottom-nav button { background: transparent; border: none; color: #E4E4E7; min-height: 44px; font-size: 12px; }
  </style>
</head>
<body>
  <div id="app">
    <main>
      <article class="card"><h2>Card 1</h2><button>Open 1</button></article>
      <article class="card"><h2>Card 2</h2><button>Open 2</button></article>
      <article class="card"><h2>Card 3</h2><button>Open 3</button></article>
      <article class="card"><h2>Card 4</h2><button>Open 4</button></article>
      <article class="card"><h2>Card 5</h2><button>Open 5</button></article>
    </main>
    <nav class="bottom-nav">
      <button>Feed</button><button>Jobs</button><button>Clients</button><button>Profile</button>
    </nav>
  </div>
</body>
</html>`,
      "utf8",
    );

    const report = await auditUrl({
      url: spaFile,
      viewports: ["mobile", "desktop"],
      outputDir: path.join(tmpDir, "spa-audit"),
      renderVisuals: false,
    });

    expect(report.verdict).toBe("PASS");
    expect(report.score).toBe(100);
    expect(report.summary.byRule["element-overlap"]).toBe(0);
  }, 30000);
});
