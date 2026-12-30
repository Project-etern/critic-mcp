import type {
  CustomViewportInput,
  PresetName,
  ViewportConfig,
  ViewportInput,
} from "./types.js";

export const VIEWPORT_PRESETS: Record<PresetName, ViewportConfig> = {
  mobile: {
    name: "mobile",
    label: "Mobile · 390×844",
    shortCode: "M",
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  desktop: {
    name: "desktop",
    label: "Desktop · 1440×900",
    shortCode: "D",
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
  "telegram-mini-app": {
    name: "telegram-mini-app",
    label: "Telegram Mini App · 390×780",
    shortCode: "T",
    width: 390,
    height: 780,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    safeZones: {
      top: 56,
      bottom: 34,
      labels: {
        top: "TG MINI APP HEADER (56px)",
        bottom: "TG GESTURE / CTA BAR (34px)",
      },
      strictAllVisible: true,
    },
  },
  "shorts-9x16": {
    name: "shorts-9x16",
    label: "Shorts 9:16 · 1080×1920",
    shortCode: "S",
    width: 1080,
    height: 1920,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    clipToViewport: true,
    safeZones: {
      top: 150,
      bottom: 420,
      right: 160,
      labels: {
        top: "SHORTS TOP BAR (150px)",
        bottom: "SHORTS CAPTIONS & AUDIO (420px)",
        right: "SHORTS ACTION RAIL (160px)",
      },
      strictAllVisible: true,
    },
  },
  tablet: {
    name: "tablet",
    label: "Tablet · 768×1024",
    shortCode: "B",
    width: 768,
    height: 1024,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

export const DEFAULT_VIEWPORTS: PresetName[] = ["mobile", "desktop"];

function makeShortCode(name: string, index: number, used: Set<string>): string {
  const firstLetter = (name.replace(/[^a-zA-Z0-9]/g, "")[0] || "V").toUpperCase();
  if (!used.has(firstLetter)) {
    used.add(firstLetter);
    return firstLetter;
  }
  const candidate = `${firstLetter}${index + 1}`;
  used.add(candidate);
  return candidate;
}

/**
 * Parses preset names ("mobile", "desktop", "telegram-mini-app", "shorts-9x16", "tablet"),
 * WxH shorthand strings ("375x667" or "iphone:375x667"), or custom ViewportConfig objects.
 */
export function resolveViewports(inputs?: ViewportInput[]): ViewportConfig[] {
  const list: ViewportInput[] =
    inputs && inputs.length > 0 ? inputs : DEFAULT_VIEWPORTS;

  const usedCodes = new Set<string>();
  const resolved: ViewportConfig[] = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i]!;
    if (typeof item === "string") {
      const normalized = item.trim().toLowerCase();
      if (normalized in VIEWPORT_PRESETS) {
        const preset = VIEWPORT_PRESETS[normalized as PresetName];
        const shortCode = usedCodes.has(preset.shortCode)
          ? makeShortCode(preset.name, i, usedCodes)
          : (usedCodes.add(preset.shortCode), preset.shortCode);
        resolved.push({ ...preset, shortCode });
        continue;
      }

      // Support shorthand: "name:WxH" or "WxH"
      const customMatch = normalized.match(/^(?:([a-z0-9_-]+):)?(\d{3,4})x(\d{3,4})$/);
      if (customMatch) {
        const customName = customMatch[1] || `${customMatch[2]}x${customMatch[3]}`;
        const width = Number(customMatch[2]);
        const height = Number(customMatch[3]);
        const isMobile = width <= 520;
        resolved.push({
          name: customName,
          label: `${customName} · ${width}×${height}`,
          shortCode: makeShortCode(customName, i, usedCodes),
          width,
          height,
          deviceScaleFactor: isMobile ? 2 : 1,
          isMobile,
          hasTouch: isMobile,
        });
        continue;
      }

      throw new Error(
        `Unknown viewport preset "${item}". Available presets: ${Object.keys(
          VIEWPORT_PRESETS,
        ).join(", ")} (or custom "WxH" / "name:WxH").`,
      );
    } else {
      const custom: CustomViewportInput = item;
      const isMobile = custom.isMobile ?? custom.width <= 520;
      resolved.push({
        name: custom.name,
        label: `${custom.name} · ${custom.width}×${custom.height}`,
        shortCode: makeShortCode(custom.name, i, usedCodes),
        width: custom.width,
        height: custom.height,
        deviceScaleFactor: custom.deviceScaleFactor ?? (isMobile ? 2 : 1),
        isMobile,
        hasTouch: custom.hasTouch ?? isMobile,
        safeZones: custom.safeZones,
        clipToViewport: custom.clipToViewport,
      });
    }
  }

  return resolved;
}
