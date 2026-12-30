import { describe, expect, it } from "vitest";
import { resolveViewports } from "../src/presets.js";
import {
  compositeOver,
  contrastRatio,
  parseCssColor,
  rgbaToHex,
} from "../src/utils/colors.js";

describe("WCAG color & contrast helpers", () => {
  it("parses rgb/rgba and hex strings", () => {
    expect(parseCssColor("rgb(5, 5, 8)")).toEqual({ r: 5, g: 5, b: 8, a: 1 });
    expect(parseCssColor("rgba(255, 255, 255, 0.5)")).toEqual({
      r: 255,
      g: 255,
      b: 255,
      a: 0.5,
    });
    expect(parseCssColor("#34D399")).toEqual({ r: 52, g: 211, b: 153, a: 1 });
    expect(parseCssColor("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it("computes accurate WCAG 2.1 contrast ratios", () => {
    const white = parseCssColor("#FFFFFF")!;
    const black = parseCssColor("#000000")!;
    expect(contrastRatio(white, black)).toBeCloseTo(21, 1);

    const obsidian = parseCssColor("#0D0E14")!;
    const brokenMuted = parseCssColor("#303344")!;
    expect(contrastRatio(brokenMuted, obsidian)).toBeLessThan(2.0);

    const fixedText = parseCssColor("#C4C4CC")!;
    expect(contrastRatio(fixedText, obsidian)).toBeGreaterThan(10.0);
  });

  it("composites translucent colors accurately", () => {
    const overlay = { r: 255, g: 255, b: 255, a: 0.5 };
    const bg = { r: 0, g: 0, b: 0, a: 1 };
    const out = compositeOver(overlay, bg);
    expect(rgbaToHex(out)).toBe("#808080");
  });
});

describe("Viewport preset resolver", () => {
  it("defaults to mobile (390x844) + desktop (1440x900)", () => {
    const vps = resolveViewports();
    expect(vps.map((v) => v.name)).toEqual(["mobile", "desktop"]);
    expect(vps[0]!.width).toBe(390);
    expect(vps[0]!.height).toBe(844);
    expect(vps[1]!.width).toBe(1440);
    expect(vps[1]!.height).toBe(900);
  });

  it("supports telegram-mini-app, shorts-9x16, and custom WxH strings", () => {
    const vps = resolveViewports([
      "telegram-mini-app",
      "shorts-9x16",
      "iphone-se:375x667",
    ]);
    expect(vps[0]!.width).toBe(390);
    expect(vps[0]!.height).toBe(780);
    expect(vps[0]!.safeZones?.top).toBe(56);

    expect(vps[1]!.width).toBe(1080);
    expect(vps[1]!.height).toBe(1920);
    expect(vps[1]!.safeZones?.bottom).toBe(420);
    expect(vps[1]!.safeZones?.right).toBe(160);

    expect(vps[2]!.name).toBe("iphone-se");
    expect(vps[2]!.width).toBe(375);
    expect(vps[2]!.height).toBe(667);
    expect(vps[2]!.isMobile).toBe(true);
  });
});
