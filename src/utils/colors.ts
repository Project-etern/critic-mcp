export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * Parses CSS rgb()/rgba() strings produced by getComputedStyle.
 */
export function parseCssColor(value: string): RGBA | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "transparent") {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  // rgb(r, g, b) / rgba(r, g, b, a) / rgb(r g b / a)
  const match = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/,
  );
  if (match) {
    const r = Math.min(255, Math.max(0, Number(match[1])));
    const g = Math.min(255, Math.max(0, Number(match[2])));
    const b = Math.min(255, Math.max(0, Number(match[3])));
    let a = 1;
    if (match[4] !== undefined) {
      a = match[4].endsWith("%")
        ? Number(match[4].slice(0, -1)) / 100
        : Number(match[4]);
    }
    return { r, g, b, a: Math.min(1, Math.max(0, a)) };
  }

  // Hex fallback (#rgb, #rrggbb)
  const hex = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const digits = hex[1]!;
    if (digits.length === 3) {
      return {
        r: parseInt(digits[0]! + digits[0]!, 16),
        g: parseInt(digits[1]! + digits[1]!, 16),
        b: parseInt(digits[2]! + digits[2]!, 16),
        a: 1,
      };
    }
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: 1,
    };
  }

  return null;
}

/**
 * Porter-Duff source-over compositing of fg over opaque/semi-transparent bg.
 */
export function compositeOver(fg: RGBA, bg: RGBA): RGBA {
  const outA = fg.a + bg.a * (1 - fg.a);
  if (outA <= 0) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const r = (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / outA;
  const g = (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / outA;
  const b = (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / outA;
  return { r, g, b, a: outA };
}

/**
 * WCAG 2.1 relative luminance.
 */
export function relativeLuminance(color: Pick<RGBA, "r" | "g" | "b">): number {
  const toLinear = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * toLinear(color.r) +
    0.7152 * toLinear(color.g) +
    0.0722 * toLinear(color.b)
  );
}

/**
 * WCAG 2.1 contrast ratio between foreground and background (1.0 .. 21.0).
 */
export function contrastRatio(fg: RGBA, bg: RGBA): number {
  const blendedFg = fg.a < 1 ? compositeOver(fg, bg) : fg;
  const l1 = relativeLuminance(blendedFg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function rgbaToHex(c: Pick<RGBA, "r" | "g" | "b">): string {
  const hex = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`.toUpperCase();
}
