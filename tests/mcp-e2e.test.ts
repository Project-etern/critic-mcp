import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuditReport, CompareReport } from "../src/types.js";

let client: Client;
let transport: StdioClientTransport;
let tmpDir = "";

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "critic-mcp-stdio-"));
  const binPath = path.resolve(process.cwd(), "dist", "bin", "critic-mcp.js");

  transport = new StdioClientTransport({
    command: process.execPath,
    args: [binPath],
  });

  client = new Client(
    { name: "critic-mcp-test-client", version: "0.1.0" },
    { capabilities: {} },
  );

  await client.connect(transport);
}, 20000);

afterAll(async () => {
  await client.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("MCP stdio server integration", () => {
  it("exposes audit_url and compare_before_after tools", async () => {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name);
    expect(names).toContain("audit_url");
    expect(names).toContain("compare_before_after");
  });

  it("executes audit_url returning strict JSON + contact-sheet PNG", async () => {
    const brokenFile = path.resolve(process.cwd(), "demo", "broken.html");
    const outDir = path.join(tmpDir, "mcp-before");

    const res = await client.callTool({
      name: "audit_url",
      arguments: {
        url: brokenFile,
        viewports: ["mobile", "desktop"],
        outputDir: outDir,
      },
    });

    const content = res.content as Array<{
      type: string;
      text?: string;
      mimeType?: string;
      data?: string;
    }>;

    const textBlock = content.find((c) => c.type === "text");
    const imageBlock = content.find((c) => c.type === "image");

    expect(textBlock?.text).toBeTruthy();
    const parsed = JSON.parse(textBlock!.text!) as AuditReport;
    expect(parsed.verdict).toBe("REVISE");
    expect(parsed.llmTokensUsed).toBe(0);
    expect(parsed.summary.totalIssues).toBeGreaterThanOrEqual(10);

    expect(imageBlock?.mimeType).toBe("image/png");
    expect((imageBlock?.data?.length ?? 0)).toBeGreaterThan(1000);
  }, 30000);

  it("executes compare_before_after returning REVISE → PASS + before-after PNG", async () => {
    const brokenFile = path.resolve(process.cwd(), "demo", "broken.html");
    const fixedFile = path.resolve(process.cwd(), "demo", "fixed.html");
    const outDir = path.join(tmpDir, "mcp-compare");

    const res = await client.callTool({
      name: "compare_before_after",
      arguments: {
        before: brokenFile,
        after: fixedFile,
        viewports: ["mobile"],
        outputDir: outDir,
      },
    });

    const content = res.content as Array<{
      type: string;
      text?: string;
      mimeType?: string;
      data?: string;
    }>;

    const textBlock = content.find((c) => c.type === "text");
    const imageBlock = content.find((c) => c.type === "image");

    expect(textBlock?.text).toBeTruthy();
    const parsed = JSON.parse(textBlock!.text!) as CompareReport;
    expect(parsed.verdictTransition).toBe("REVISE → PASS");
    expect(parsed.summary.fixedCount).toBeGreaterThanOrEqual(6);
    expect(parsed.summary.remainingCount).toBe(0);

    expect(imageBlock?.mimeType).toBe("image/png");
    expect((imageBlock?.data?.length ?? 0)).toBeGreaterThan(1000);
  }, 45000);
});
