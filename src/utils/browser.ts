import { chromium, type Browser } from "playwright";

/**
 * Launches headless Chromium via Playwright, falling back to installed Chrome/Edge
 * channels if bundled Chromium isn't downloaded yet, and emitting an actionable error otherwise.
 */
export async function launchAuditBrowser(): Promise<Browser> {
  const launchArgs = [
    "--disable-gpu",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--font-render-hinting=none",
  ];

  try {
    return await chromium.launch({ headless: true, args: launchArgs });
  } catch (primaryErr) {
    // Try system Chrome / Edge as seamless fallback for quick first runs
    for (const channel of ["chrome", "msedge"] as const) {
      try {
        return await chromium.launch({
          headless: true,
          channel,
          args: launchArgs,
        });
      } catch {
        // continue trying
      }
    }

    const msg =
      primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    throw new Error(
      `Failed to launch Chromium for critic-mcp.\n` +
        `Install Playwright Chromium with: npx playwright install chromium\n` +
        `Original error: ${msg}`,
    );
  }
}
