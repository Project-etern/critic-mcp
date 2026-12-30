/**
 * Obsidian × Project design tokens for Critic MCP visual reports.
 * Follows the Project ecosystem visual code without using ∞ in child headers.
 */
export const OBSIDIAN_THEME = {
  bg: "#050508",
  panel: "#0D0E14",
  recessed: "#08090D",
  elevated: "#12141E",
  border: "rgba(255, 255, 255, 0.09)",
  borderStrong: "rgba(255, 255, 255, 0.16)",
  prismatic:
    "linear-gradient(90deg, #38BDF8 0%, #818CF8 36%, #C084FC 68%, #34D399 100%)",
  textPrimary: "#F4F4F5",
  textSecondary: "#A1A1AA",
  textMuted: "#71717A",
  accentWhite: "#F4F4F5",
  accentWhiteText: "#09090B",
  emerald: "#34D399",
  emeraldText: "#04130D",
  emeraldBg: "rgba(52, 211, 153, 0.14)",
  emeraldBorder: "rgba(52, 211, 153, 0.45)",
  critical: "#F43F5E",
  criticalBg: "rgba(244, 63, 94, 0.16)",
  criticalBorder: "rgba(244, 63, 94, 0.55)",
  warning: "#F59E0B",
  warningBg: "rgba(245, 158, 11, 0.15)",
  warningBorder: "rgba(245, 158, 11, 0.5)",
  safeZone: "rgba(192, 132, 252, 0.22)",
  safeZoneBorder: "rgba(192, 132, 252, 0.72)",
  fontSans:
    "'Inter', 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif",
  fontMono:
    "'JetBrains Mono', 'Cascadia Code', 'Fira Code', Consolas, 'Courier New', monospace",
} as const;

/**
 * Minimal geometric optical-reticle mark for Critic MCP (child product of Project).
 * Intentionally distinct from Project's parent ∞ mark.
 */
export const CRITIC_LOGO_SVG = `
<svg width="26" height="26" viewBox="0 0 26 26" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="1" y="1" width="24" height="24" rx="6" fill="#12141E" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
  <path d="M7.5 10.5V7.5H10.5M15.5 7.5H18.5V10.5M18.5 15.5V18.5H15.5M10.5 18.5H7.5V15.5" stroke="#F4F4F5" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="13" cy="13" r="2.2" fill="#34D399"/>
</svg>
`.trim();

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function truncateText(str: string, max: number): string {
  if (str.length <= max) return str;
  return `${str.slice(0, max - 1)}…`;
}
