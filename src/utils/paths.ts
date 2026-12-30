import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Normalizes a user-supplied URL or local HTML path into a Playwright-navigable URL.
 */
export function normalizeTargetUrl(input: string): string {
  const trimmed = input.trim();
  if (/^(https?|file):\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^localhost(:\d+)?(\/|$)/i.test(trimmed) || /^127\.0\.0\.1(:\d+)?(\/|$)/.test(trimmed)) {
    return `http://${trimmed}`;
  }
  // Check if local file path exists
  const resolvedPath = path.resolve(trimmed);
  if (fs.existsSync(resolvedPath)) {
    return pathToFileURL(resolvedPath).href;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function slugify(input: string, maxLen = 40): string {
  return (
    input
      .replace(/^https?:\/\//i, "")
      .replace(/^file:\/\//i, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
      .slice(0, maxLen) || "audit"
  );
}

export function createOutputDir(prefix: string, explicitDir?: string): string {
  if (explicitDir) {
    const abs = path.resolve(explicitDir);
    fs.mkdirSync(abs, { recursive: true });
    return abs;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const abs = path.resolve(process.cwd(), ".critic-mcp", `${stamp}-${slugify(prefix, 28)}`);
  fs.mkdirSync(abs, { recursive: true });
  return abs;
}

export function isLikelyReportFile(target: string): boolean {
  const trimmed = target.trim();
  if (/^(https?|file):\/\//i.test(trimmed)) return false;
  const resolved = path.resolve(trimmed);
  return fs.existsSync(resolved) && resolved.toLowerCase().endsWith(".json");
}
