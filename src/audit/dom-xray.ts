import type { Page } from "playwright";
import type {
  Rect,
  RuleId,
  RuleThresholds,
  SafeZoneBands,
  Severity,
} from "../types.js";

export interface RawDetectedIssue {
  rule: RuleId;
  severity: Severity;
  title: string;
  message: string;
  selector: string;
  secondarySelector?: string;
  rect: Rect;
  secondaryRect?: Rect;
  belowFold: boolean;
  metrics?: Record<string, number | string | boolean>;
  recommendation: string;
}

export interface DomXrayResult {
  pageTitle: string;
  documentSize: {
    width: number;
    height: number;
    scrollWidth: number;
    scrollHeight: number;
  };
  issues: RawDetectedIssue[];
}

export interface DomXrayConfig {
  viewportWidth: number;
  viewportHeight: number;
  isTouchViewport: boolean;
  safeZones?: SafeZoneBands;
  enabledRules: RuleId[];
  minTouchTargetPx: number;
  minContrastNormal: number;
  minContrastLarge: number;
  minOverlapPx: number;
  checkSafeZones: boolean;
}

/**
 * Runs a fully deterministic, zero-LLM-token DOM X-Ray directly inside Chromium.
 * Inspects bounding boxes, overflow, clipping, viewport escapes, broken media,
 * touch target sizes, WCAG 2.1 contrast ratios, and viewport safe-zone intrusions.
 */
export async function runDomXray(
  page: Page,
  config: DomXrayConfig,
): Promise<DomXrayResult> {
  return await page.evaluate((cfg: DomXrayConfig): DomXrayResult => {
    const enabled = new Set<string>(cfg.enabledRules);
    const vpW = cfg.viewportWidth;
    const vpH = cfg.viewportHeight;
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;

    const round = (n: number) => Math.round(n * 10) / 10;

    const toDocRect = (r: DOMRect | Rect): Rect => ({
      x: round((("left" in r ? r.left : r.x) as number) + scrollX),
      y: round((("top" in r ? r.top : r.y) as number) + scrollY),
      width: round(r.width),
      height: round(r.height),
    });

    const escapeIdent = (id: string): string => {
      if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        return CSS.escape(id);
      }
      return id.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
    };

    const getSelector = (el: Element): string => {
      if (el.id) {
        return `#${escapeIdent(el.id)}`;
      }
      const testId = el.getAttribute("data-testid") || el.getAttribute("data-qa");
      if (testId) {
        return `${el.tagName.toLowerCase()}[data-testid="${testId}"]`;
      }

      const parts: string[] = [];
      let current: Element | null = el;
      let depth = 0;

      while (current && current.nodeType === 1 && depth < 4) {
        const tag = current.tagName.toLowerCase();
        if (tag === "html" || tag === "body") {
          parts.unshift(tag);
          break;
        }
        if (current.id) {
          parts.unshift(`#${escapeIdent(current.id)}`);
          break;
        }

        let part = tag;
        const classes = Array.from(current.classList)
          .filter((c) => c && !/^(hover|focus|active|js-)/.test(c) && c.length <= 32)
          .slice(0, 2);
        if (classes.length > 0) {
          part += "." + classes.map(escapeIdent).join(".");
        }

        const parent: Element | null = current.parentElement;
        if (parent) {
          const sameTagSiblings = Array.from(parent.children).filter(
            (child) => child.tagName === current!.tagName,
          );
          if (sameTagSiblings.length > 1) {
            const idx = sameTagSiblings.indexOf(current) + 1;
            part += `:nth-of-type(${idx})`;
          }
        }

        parts.unshift(part);
        current = parent;
        depth++;
      }

      return parts.join(" > ");
    };

    const parseColor = (
      val: string,
    ): { r: number; g: number; b: number; a: number } | null => {
      if (!val) return null;
      const t = val.trim().toLowerCase();
      if (t === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
      const m = t.match(
        /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/,
      );
      if (!m) return null;
      let a = 1;
      if (m[4] !== undefined) {
        a = m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
      }
      return {
        r: Math.min(255, Math.max(0, Number(m[1]))),
        g: Math.min(255, Math.max(0, Number(m[2]))),
        b: Math.min(255, Math.max(0, Number(m[3]))),
        a: Math.min(1, Math.max(0, a)),
      };
    };

    const compositeOver = (
      fg: { r: number; g: number; b: number; a: number },
      bg: { r: number; g: number; b: number; a: number },
    ) => {
      const outA = fg.a + bg.a * (1 - fg.a);
      if (outA <= 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / outA,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / outA,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / outA,
        a: outA,
      };
    };

    const luminance = (c: { r: number; g: number; b: number }): number => {
      const lin = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    };

    const calcContrast = (
      fg: { r: number; g: number; b: number; a: number },
      bg: { r: number; g: number; b: number; a: number },
    ): number => {
      const blended = fg.a < 1 ? compositeOver(fg, bg) : fg;
      const l1 = luminance(blended);
      const l2 = luminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const toHex = (c: { r: number; g: number; b: number }): string => {
      const h = (n: number) =>
        Math.round(Math.min(255, Math.max(0, n)))
          .toString(16)
          .padStart(2, "0");
      return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase();
    };

    const isVisuallyHidden = (el: Element, style: CSSStyleDeclaration, r: DOMRect): boolean => {
      if (style.display === "none" || style.visibility === "hidden") return true;
      if (parseFloat(style.opacity || "1") <= 0.05) return true;
      if (r.width < 1 || r.height < 1) return true;
      // Classic sr-only / visually-hidden pattern
      if (r.width <= 2 && r.height <= 2 && (style.overflow === "hidden" || style.clip === "rect(0px, 0px, 0px, 0px)")) {
        return true;
      }
      if (el.getAttribute("aria-hidden") === "true" && style.pointerEvents === "none") {
        return true;
      }
      return false;
    };

    const hasDirectText = (el: Element): string => {
      let txt = "";
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && node.textContent) {
          txt += node.textContent;
        }
      }
      return txt.replace(/\s+/g, " ").trim();
    };

    const getDirectTextRect = (el: Element): DOMRect | null => {
      const range = document.createRange();
      let minL = Infinity;
      let minT = Infinity;
      let maxR = -Infinity;
      let maxB = -Infinity;
      let found = false;

      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && node.textContent && node.textContent.trim().length > 0) {
          range.selectNodeContents(node);
          const rects = range.getClientRects();
          for (const rr of Array.from(rects)) {
            if (rr.width > 0.5 && rr.height > 0.5) {
              found = true;
              if (rr.left < minL) minL = rr.left;
              if (rr.top < minT) minT = rr.top;
              if (rr.right > maxR) maxR = rr.right;
              if (rr.bottom > maxB) maxB = rr.bottom;
            }
          }
        }
      }
      range.detach();
      if (!found) return null;
      return new DOMRect(minL, minT, maxR - minL, maxB - minT);
    };

    const isInteractive = (el: Element): boolean => {
      const tag = el.tagName.toLowerCase();
      if (tag === "button" || tag === "select" || tag === "textarea") return true;
      if (tag === "a" && el.hasAttribute("href")) return true;
      if (tag === "input" && (el as HTMLInputElement).type !== "hidden") return true;
      const role = el.getAttribute("role");
      if (role && ["button", "link", "tab", "checkbox", "switch", "menuitem"].includes(role)) {
        return true;
      }
      return false;
    };

    const isClippedHorizontallyByNonRootAncestor = (el: Element): boolean => {
      let cur = el.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = getComputedStyle(cur);
        if (
          st.overflowX === "hidden" ||
          st.overflowX === "clip" ||
          st.overflowX === "auto" ||
          st.overflowX === "scroll"
        ) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };

    const isInsideHorizontalScroller = (el: Element): boolean => {
      let cur = el.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = getComputedStyle(cur);
        if (st.overflowX === "auto" || st.overflowX === "scroll") {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };

    const isClippedInvisibleByAncestor = (el: Element, r: DOMRect): boolean => {
      let cur = el.parentElement;
      while (cur && cur !== document.documentElement) {
        const st = getComputedStyle(cur);
        const clipsX =
          st.overflowX === "hidden" ||
          st.overflowX === "clip" ||
          st.overflowX === "auto" ||
          st.overflowX === "scroll";
        const clipsY =
          st.overflowY === "hidden" ||
          st.overflowY === "clip" ||
          st.overflowY === "auto" ||
          st.overflowY === "scroll";
        if (clipsX || clipsY) {
          const pr = cur.getBoundingClientRect();
          if (clipsX && (r.right <= pr.left + 1 || r.left >= pr.right - 1)) {
            return true;
          }
          if (clipsY && (r.bottom <= pr.top + 1 || r.top >= pr.bottom - 1)) {
            return true;
          }
        }
        cur = cur.parentElement;
      }
      return false;
    };

    const getVerticalScrollContainer = (el: Element): Element | null => {
      let cur = el.parentElement;
      while (cur && cur !== document.documentElement) {
        const st = getComputedStyle(cur);
        if (
          (st.overflowY === "auto" ||
            st.overflowY === "scroll" ||
            st.overflowY === "overlay") &&
          cur.scrollHeight > cur.clientHeight + 12
        ) {
          return cur;
        }
        cur = cur.parentElement;
      }
      if (docScrollH > vpH + 12) {
        return document.scrollingElement || document.documentElement;
      }
      return null;
    };

    const getDockedFixedChrome = (
      el: Element,
    ): { container: Element; edge: "top" | "bottom"; rect: DOMRect } | null => {
      let cur: Element | null = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = getComputedStyle(cur);
        if (st.position === "fixed" || st.position === "sticky") {
          const r = cur.getBoundingClientRect();
          const tag = cur.tagName.toLowerCase();
          const role = (cur.getAttribute("role") || "").toLowerCase();
          const cls = typeof cur.className === "string" ? cur.className.toLowerCase() : "";
          const isChromeLike =
            tag === "nav" ||
            tag === "header" ||
            tag === "footer" ||
            role === "navigation" ||
            role === "banner" ||
            role === "contentinfo" ||
            /(nav|tabbar|toolbar|bottom-bar|appbar|header|footer)/.test(cls) ||
            r.width >= Math.min(vpW, 360) * 0.85;

          if (isChromeLike) {
            if (r.bottom >= vpH - 24 && r.top >= vpH * 0.5 && r.height <= 140) {
              return { container: cur, edge: "bottom", rect: r };
            }
            if (r.top <= 24 && r.bottom <= vpH * 0.35 && r.height <= 120) {
              return { container: cur, edge: "top", rect: r };
            }
          }
          return null;
        }
        cur = cur.parentElement;
      }
      return null;
    };

    const hasVisibleBoxDecoration = (st: CSSStyleDeclaration): boolean => {
      const bg = parseColor(st.backgroundColor);
      if (bg && bg.a > 0.05) return true;
      if (st.backgroundImage && st.backgroundImage !== "none") return true;
      const bw =
        parseFloat(st.borderTopWidth || "0") +
        parseFloat(st.borderRightWidth || "0") +
        parseFloat(st.borderBottomWidth || "0") +
        parseFloat(st.borderLeftWidth || "0");
      if (bw > 0) {
        const bc = parseColor(st.borderTopColor);
        if (bc && bc.a > 0.05) return true;
      }
      return false;
    };

    const getEffectiveBackground = (
      el: Element,
    ): { color: { r: number; g: number; b: number; a: number }; uncertain: boolean } => {
      const layers: { r: number; g: number; b: number; a: number }[] = [];
      let cur: Element | null = el;
      let uncertain = false;

      while (cur) {
        const st = getComputedStyle(cur);
        const bg = parseColor(st.backgroundColor);
        if (st.backgroundImage && st.backgroundImage !== "none") {
          // If an image/gradient sits above any opaque background, contrast cannot be guaranteed from solid bg alone
          if (!bg || bg.a < 0.85) {
            uncertain = true;
          }
        }
        if (bg && bg.a > 0.005) {
          layers.push(bg);
          if (bg.a >= 0.99) {
            break;
          }
        }
        cur = cur.parentElement;
      }

      // Base canvas color (browser default is white if html/body transparent)
      let acc = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        acc = compositeOver(layers[i]!, acc);
      }
      return { color: acc, uncertain };
    };

    const docEl = document.documentElement;
    const body = document.body;
    const docScrollW = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
    const docScrollH = Math.max(docEl.scrollHeight, body ? body.scrollHeight : 0);

    const issues: RawDetectedIssue[] = [];
    const ignoredTags = new Set([
      "SCRIPT",
      "STYLE",
      "NOSCRIPT",
      "META",
      "LINK",
      "HEAD",
      "TITLE",
      "BR",
      "WBR",
      "TEMPLATE",
      "SOURCE",
      "TRACK",
      "PATH",
      "CIRCLE",
      "RECT",
      "LINE",
      "POLYGON",
      "POLYLINE",
      "G",
      "DEFS",
      "STOP",
      "LINEARGRADIENT",
      "CLIPPATH",
    ]);

    interface InspectedNode {
      el: Element;
      tag: string;
      style: CSSStyleDeclaration;
      rect: DOMRect;
      docRect: Rect;
      selector: string;
      directText: string;
      interactive: boolean;
      hasBox: boolean;
      belowFold: boolean;
    }

    const allEls = Array.from(document.querySelectorAll("body *"));
    const nodes: InspectedNode[] = [];

    for (const el of allEls) {
      if (ignoredTags.has(el.tagName)) continue;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();

      // Always allow broken <img> check even if rendered size is 0x0
      if (el.tagName === "IMG") {
        if (style.display !== "none" && style.visibility !== "hidden") {
          nodes.push({
            el,
            tag: "img",
            style,
            rect,
            docRect: toDocRect(rect),
            selector: getSelector(el),
            directText: "",
            interactive: false,
            hasBox: true,
            belowFold: rect.top >= vpH,
          });
        }
        continue;
      }

      if (isVisuallyHidden(el, style, rect)) continue;

      nodes.push({
        el,
        tag: el.tagName.toLowerCase(),
        style,
        rect,
        docRect: toDocRect(rect),
        selector: getSelector(el),
        directText: hasDirectText(el),
        interactive: isInteractive(el),
        hasBox: hasVisibleBoxDecoration(style),
        belowFold: rect.top >= vpH,
      });
    }

    // -------------------------------------------------------------------------
    // 1. HORIZONTAL OVERFLOW (real horizontal scrollbar on document)
    // -------------------------------------------------------------------------
    const reportedOverflowEls = new Set<Element>();
    if (enabled.has("horizontal-overflow") && docScrollW > vpW + 1) {
      const overflowPx = Math.round(docScrollW - vpW);
      const candidates = nodes
        .filter((n) => {
          if (n.rect.width < 1 || n.rect.height < 1) return false;
          if (isClippedHorizontallyByNonRootAncestor(n.el)) return false;
          return n.rect.right > vpW + 1 || n.rect.left < -1;
        })
        .sort((a, b) => b.rect.right - a.rect.right);

      // Keep distinct root culprits (skip descendants of already flagged culprit unless strictly wider)
      const culprits: InspectedNode[] = [];
      for (const c of candidates) {
        const coveredByAncestor = culprits.some(
          (p) => p.el.contains(c.el) && c.rect.right <= p.rect.right + 2,
        );
        if (coveredByAncestor) continue;
        // If this node is an ancestor of an already chosen culprit and strictly contains it with exact same right edge, prefer the more specific child
        const coversChild = culprits.some(
          (ch) => c.el.contains(ch.el) && Math.abs(c.rect.right - ch.rect.right) <= 2,
        );
        if (coversChild) continue;
        culprits.push(c);
        if (culprits.length >= 4) break;
      }

      if (culprits.length === 0) {
        issues.push({
          rule: "horizontal-overflow",
          severity: "critical",
          title: `Horizontal scroll (+${overflowPx}px)`,
          message: `Document scrollWidth (${docScrollW}px) exceeds viewport width (${vpW}px) by ${overflowPx}px.`,
          selector: "html",
          rect: { x: 0, y: 0, width: vpW, height: Math.min(vpH, 120) },
          belowFold: false,
          metrics: { scrollWidth: docScrollW, viewportWidth: vpW, overflowPx },
          recommendation:
            "Audit wide fixed-width blocks, negative margins, or unclipped decorative elements causing horizontal scroll.",
        });
      } else {
        for (const c of culprits) {
          reportedOverflowEls.add(c.el);
          const elOverflowPx = Math.round(Math.max(c.rect.right - vpW, -c.rect.left));
          issues.push({
            rule: "horizontal-overflow",
            severity: "critical",
            title: `Horizontal overflow (+${elOverflowPx}px)`,
            message: `Element "${c.selector}" extends ${elOverflowPx}px past viewport edge (${vpW}px), triggering horizontal scroll (document scrollWidth=${docScrollW}px).`,
            selector: c.selector,
            rect: c.docRect,
            belowFold: c.belowFold,
            metrics: {
              elementRight: round(c.rect.right),
              elementWidth: round(c.rect.width),
              viewportWidth: vpW,
              overflowPx: elOverflowPx,
              documentScrollWidth: docScrollW,
            },
            recommendation: `Constrain "${c.selector}" with max-width: 100%, responsive width/flex-wrap, or wrap overflowing data inside an overflow-x: auto container.`,
          });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2. VIEWPORT ESCAPE (visible elements protruding off-screen even when body hides scroll)
    // -------------------------------------------------------------------------
    if (enabled.has("viewport-escape")) {
      const escapeCandidates = nodes.filter((n) => {
        if (reportedOverflowEls.has(n.el)) return false;
        if (Array.from(reportedOverflowEls).some((p) => p.contains(n.el))) return false;
        if (n.rect.width < 4 || n.rect.height < 4) return false;
        if (!n.interactive && !n.directText && !n.hasBox && n.tag !== "img") return false;
        if (isInsideHorizontalScroller(n.el)) return false;
        if (isClippedHorizontallyByNonRootAncestor(n.el)) return false;
        if (n.style.pointerEvents === "none" && !n.directText && !n.interactive) return false;

        const escapesRight = n.rect.right > vpW + 2;
        const escapesLeft = n.rect.left < -2;
        const escapesTop = scrollY === 0 && n.rect.top < -2 && n.rect.bottom > 2;
        return escapesRight || escapesLeft || escapesTop;
      });

      const reportedEscapes: InspectedNode[] = [];
      for (const n of escapeCandidates) {
        if (reportedEscapes.some((p) => p.el.contains(n.el) || n.el.contains(p.el))) continue;
        reportedEscapes.push(n);

        const edges: string[] = [];
        let maxDelta = 0;
        if (n.rect.right > vpW + 2) {
          const d = Math.round(n.rect.right - vpW);
          edges.push(`right (+${d}px)`);
          maxDelta = Math.max(maxDelta, d);
        }
        if (n.rect.left < -2) {
          const d = Math.round(-n.rect.left);
          edges.push(`left (-${d}px)`);
          maxDelta = Math.max(maxDelta, d);
        }
        if (scrollY === 0 && n.rect.top < -2 && n.rect.bottom > 2) {
          const d = Math.round(-n.rect.top);
          edges.push(`top (-${d}px)`);
          maxDelta = Math.max(maxDelta, d);
        }

        issues.push({
          rule: "viewport-escape",
          severity: "critical",
          title: `Viewport escape (${edges.join(", ")})`,
          message: `Element "${n.selector}" escapes the ${vpW}×${vpH} viewport on ${edges.join(" & ")} and gets cut off.`,
          selector: n.selector,
          rect: n.docRect,
          belowFold: n.belowFold,
          metrics: {
            escapePx: maxDelta,
            rectLeft: round(n.rect.left),
            rectRight: round(n.rect.right),
            viewportWidth: vpW,
          },
          recommendation: `Keep "${n.selector}" inside viewport bounds: fix negative offsets/transforms, right-anchored absolute positioning, or fixed pixel widths.`,
        });
        if (reportedEscapes.length >= 6) break;
      }
    }

    // -------------------------------------------------------------------------
    // 3. ELEMENT OVERLAP (real geometric collisions via getBoundingClientRect + text ranges)
    // -------------------------------------------------------------------------
    if (enabled.has("element-overlap")) {
      interface OverlapItem {
        node: InspectedNode;
        box: DOMRect;
        priority: number;
      }

      const overlapItems: OverlapItem[] = [];
      for (const n of nodes) {
        if (isClippedInvisibleByAncestor(n.el, n.rect)) continue;
        if (n.style.pointerEvents === "none" && !n.directText && !n.interactive) continue;

        const isMedia = n.tag === "img" || (n.tag === "svg" && n.rect.width >= 16 && n.rect.height >= 16);
        const isLeafInteractive = n.interactive;
        const isTextNode = n.directText.length > 0;

        if (!isLeafInteractive && !isTextNode && !isMedia) continue;

        // Avoid comparing huge layout wrappers that merely have whitespace text or contain interactive children
        if (!isLeafInteractive && !isMedia && n.el.children.length > 0 && n.directText.length < 2) {
          continue;
        }

        let box = n.rect;
        if (!isLeafInteractive && !isMedia && !n.hasBox && isTextNode) {
          const tight = getDirectTextRect(n.el);
          if (!tight || tight.width < 2 || tight.height < 2) continue;
          box = tight;
        }

        if (box.width < 4 || box.height < 4) continue;
        overlapItems.push({
          node: n,
          box,
          priority: (isLeafInteractive ? 2 : 0) + (isTextNode ? 2 : 0) + (n.hasBox ? 1 : 0),
        });
      }

      interface OverlapCandidate {
        a: OverlapItem;
        b: OverlapItem;
        ix: number;
        iy: number;
        area: number;
        ratio: number;
        intersection: Rect;
      }

      const foundOverlaps: OverlapCandidate[] = [];
      const seenPairs = new Set<string>();

      for (let i = 0; i < overlapItems.length; i++) {
        const A = overlapItems[i]!;
        for (let j = i + 1; j < overlapItems.length; j++) {
          const B = overlapItems[j]!;

          // Fast vertical/horizontal reject
          if (
            A.box.right <= B.box.left + cfg.minOverlapPx ||
            B.box.right <= A.box.left + cfg.minOverlapPx ||
            A.box.bottom <= B.box.top + cfg.minOverlapPx ||
            B.box.bottom <= A.box.top + cfg.minOverlapPx
          ) {
            continue;
          }

          // Ignore ancestor / descendant
          if (A.node.el.contains(B.node.el) || B.node.el.contains(A.node.el)) {
            continue;
          }

          // Ignore normal scrollable feed content passing underneath a docked fixed bottom navbar
          // (unless it remains trapped behind the bar even at maximum scroll).
          const chromeA = getDockedFixedChrome(A.node.el);
          const chromeB = getDockedFixedChrome(B.node.el);
          if ((chromeA?.edge === "bottom" && !chromeB) || (chromeB?.edge === "bottom" && !chromeA)) {
            const fixedChrome = chromeA?.edge === "bottom" ? chromeA : chromeB!;
            const flowItem = chromeA?.edge === "bottom" ? B : A;
            const scroller = getVerticalScrollContainer(flowItem.node.el);
            if (scroller) {
              const remainingScroll = Math.max(
                0,
                scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
              );
              const canScrollClear = flowItem.box.bottom - remainingScroll <= fixedChrome.rect.top + 4;
              if (canScrollClear) {
                continue;
              }
            }
          }

          // Ignore inline text spans sharing the exact same block parent with tiny line-height overlap
          if (
            A.node.el.parentElement === B.node.el.parentElement &&
            A.node.style.display === "inline" &&
            B.node.style.display === "inline"
          ) {
            const iyQuick = Math.min(A.box.bottom, B.box.bottom) - Math.max(A.box.top, B.box.top);
            if (iyQuick < 8) continue;
          }

          const left = Math.max(A.box.left, B.box.left);
          const top = Math.max(A.box.top, B.box.top);
          const right = Math.min(A.box.right, B.box.right);
          const bottom = Math.min(A.box.bottom, B.box.bottom);
          const ix = right - left;
          const iy = bottom - top;

          if (ix < cfg.minOverlapPx || iy < cfg.minOverlapPx) continue;

          const area = ix * iy;
          const areaA = A.box.width * A.box.height;
          const areaB = B.box.width * B.box.height;
          const minArea = Math.min(areaA, areaB);
          const ratio = minArea > 0 ? area / minArea : 0;

          const bothMeaningful =
            (A.node.interactive || A.node.directText.length > 0) &&
            (B.node.interactive || B.node.directText.length > 0);

          if (ratio < 0.08 && !(bothMeaningful && ix >= 8 && iy >= 8)) {
            continue;
          }

          const pairKey = [A.node.selector, B.node.selector].sort().join("::");
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);

          foundOverlaps.push({
            a: A,
            b: B,
            ix,
            iy,
            area,
            ratio,
            intersection: {
              x: round(left + scrollX),
              y: round(top + scrollY),
              width: round(ix),
              height: round(iy),
            },
          });
        }
      }

      // Sort by severity/area and deduplicate overlapping cascades on the same pair of containers
      foundOverlaps.sort((x, y) => y.area - x.area);
      const emittedOverlaps: OverlapCandidate[] = [];

      for (const ov of foundOverlaps) {
        const dup = emittedOverlaps.some(
          (prev) =>
            (prev.a.node.el.contains(ov.a.node.el) || ov.a.node.el.contains(prev.a.node.el)) &&
            (prev.b.node.el.contains(ov.b.node.el) || ov.b.node.el.contains(prev.b.node.el)),
        );
        if (dup) continue;
        emittedOverlaps.push(ov);

        const isCritical =
          ov.a.node.interactive ||
          ov.b.node.interactive ||
          (ov.a.node.directText.length > 0 && ov.b.node.directText.length > 0);

        issues.push({
          rule: "element-overlap",
          severity: isCritical ? "critical" : "warning",
          title: `Element collision (${Math.round(ov.ix)}×${Math.round(ov.iy)}px)`,
          message: `"${ov.a.node.selector}" collides with "${ov.b.node.selector}" over a ${Math.round(ov.ix)}×${Math.round(ov.iy)}px region (${Math.round(ov.ratio * 100)}% of smaller element).`,
          selector: ov.a.node.selector,
          secondarySelector: ov.b.node.selector,
          rect: toDocRect(ov.a.box),
          secondaryRect: toDocRect(ov.b.box),
          belowFold: ov.a.node.belowFold && ov.b.node.belowFold,
          metrics: {
            overlapWidth: Math.round(ov.ix),
            overlapHeight: Math.round(ov.iy),
            overlapPercent: Math.round(ov.ratio * 100),
            intersectionX: ov.intersection.x,
            intersectionY: ov.intersection.y,
          },
          recommendation: `Separate "${ov.a.node.selector}" and "${ov.b.node.selector}" using normal flex/grid flow, proper gap/margin, or non-overlapping absolute coordinates.`,
        });

        if (emittedOverlaps.length >= 10) break;
      }
    }

    // -------------------------------------------------------------------------
    // 4. TEXT CLIPPING / OVERFLOWING TEXT
    // -------------------------------------------------------------------------
    if (enabled.has("text-clipping")) {
      const clippedEls: Element[] = [];
      for (const n of nodes) {
        if (n.tag === "img" || n.tag === "svg" || n.tag === "input" || n.tag === "textarea") continue;
        const text = (n.el.textContent || "").replace(/\s+/g, " ").trim();
        if (!text) continue;

        const st = n.style;
        const ox = st.overflowX;
        const oy = st.overflowY;
        const clipsX = ox === "hidden" || ox === "clip";
        const clipsY = oy === "hidden" || oy === "clip";

        const cw = n.el.clientWidth;
        const ch = n.el.clientHeight;
        const sw = n.el.scrollWidth;
        const sh = n.el.scrollHeight;

        const horizOverflow = cw > 0 && sw > cw + 2;
        const vertOverflow = ch > 0 && sh > ch + 2;

        // Case A: Explicit overflow: hidden/clip cutting off text
        if ((clipsX && horizOverflow) || (clipsY && vertOverflow)) {
          // Allow intentional ellipsis on non-interactive non-heading utility labels unless it's a button/CTA/heading
          const hasEllipsis =
            st.textOverflow === "ellipsis" && st.whiteSpace === "nowrap" && !vertOverflow;
          const isImportantControl =
            n.interactive || /^h[1-6]$/.test(n.tag);
          if (hasEllipsis && !isImportantControl) {
            continue;
          }

          // Skip wrapper if a descendant already owns the clipping
          if (clippedEls.some((prev) => n.el.contains(prev))) continue;
          clippedEls.push(n.el);

          const dx = clipsX && horizOverflow ? Math.round(sw - cw) : 0;
          const dy = clipsY && vertOverflow ? Math.round(sh - ch) : 0;
          const axis = dx > 0 && dy > 0 ? "horizontally & vertically" : dx > 0 ? `horizontally (+${dx}px)` : `vertically (+${dy}px)`;

          issues.push({
            rule: "text-clipping",
            severity: hasEllipsis ? "warning" : "critical",
            title: `Clipped text (${dx > 0 ? `+${dx}px W` : `+${dy}px H`})`,
            message: `Text inside "${n.selector}" is clipped ${axis} (scroll=${sw}×${sh}px vs box=${cw}×${ch}px).`,
            selector: n.selector,
            rect: n.docRect,
            belowFold: n.belowFold,
            metrics: {
              scrollWidth: sw,
              clientWidth: cw,
              scrollHeight: sh,
              clientHeight: ch,
              clippedX: dx,
              clippedY: dy,
              ellipsis: hasEllipsis,
            },
            recommendation: `Remove rigid fixed height/width or overflow: hidden on "${n.selector}", allow text wrapping (white-space: normal; overflow-wrap: anywhere), or increase container bounds.`,
          });
          continue;
        }

        // Case B: Unclipped text bursting out of a styled box/button/badge
        if (
          n.directText.length > 0 &&
          ox === "visible" &&
          horizOverflow &&
          (n.interactive || n.hasBox) &&
          sw > cw + 4
        ) {
          if (clippedEls.some((prev) => n.el.contains(prev) || prev.contains(n.el))) continue;
          clippedEls.push(n.el);
          const dx = Math.round(sw - cw);
          issues.push({
            rule: "text-clipping",
            severity: "critical",
            title: `Text spills out of box (+${dx}px)`,
            message: `Text inside "${n.selector}" overflows its container width by ${dx}px (scrollWidth=${sw}px > clientWidth=${cw}px).`,
            selector: n.selector,
            rect: n.docRect,
            belowFold: n.belowFold,
            metrics: {
              scrollWidth: sw,
              clientWidth: cw,
              overflowX: dx,
            },
            recommendation: `Add overflow-wrap: anywhere, remove white-space: nowrap, or widen "${n.selector}" to fit its label cleanly.`,
          });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 5. BROKEN OR DISTORTED IMAGES
    // -------------------------------------------------------------------------
    if (enabled.has("broken-image")) {
      for (const n of nodes) {
        if (n.tag !== "img") continue;
        const img = n.el as HTMLImageElement;
        const src = img.getAttribute("src") || img.currentSrc || "(missing src)";

        if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
          const box: Rect =
            n.docRect.width >= 8 && n.docRect.height >= 8
              ? n.docRect
              : {
                  x: n.docRect.x,
                  y: n.docRect.y,
                  width: Math.max(n.docRect.width, 48),
                  height: Math.max(n.docRect.height, 48),
                };

          issues.push({
            rule: "broken-image",
            severity: "critical",
            title: "Broken image",
            message: `Image "${n.selector}" failed to load (src="${src}", naturalWidth=${img.naturalWidth}).`,
            selector: n.selector,
            rect: box,
            belowFold: n.belowFold,
            metrics: {
              src,
              complete: img.complete,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
            },
            recommendation: `Fix the asset URL/path for "${n.selector}" (src="${src}") and verify the server returns HTTP 200 with a valid image payload.`,
          });
          continue;
        }

        // Aspect ratio distortion check (only when object-fit is fill/unset)
        if (n.rect.width >= 24 && n.rect.height >= 24) {
          const fit = n.style.objectFit || "fill";
          if (fit === "fill") {
            const natRatio = img.naturalWidth / img.naturalHeight;
            const renRatio = n.rect.width / n.rect.height;
            const distortion = Math.max(natRatio / renRatio, renRatio / natRatio);
            if (distortion > 1.65) {
              issues.push({
                rule: "broken-image",
                severity: "warning",
                title: `Distorted image (${distortion.toFixed(1)}×)`,
                message: `Image "${n.selector}" is stretched ${distortion.toFixed(2)}× beyond its natural aspect ratio (${img.naturalWidth}×${img.naturalHeight} rendered at ${Math.round(n.rect.width)}×${Math.round(n.rect.height)}).`,
                selector: n.selector,
                rect: n.docRect,
                belowFold: n.belowFold,
                metrics: {
                  naturalWidth: img.naturalWidth,
                  naturalHeight: img.naturalHeight,
                  renderedWidth: Math.round(n.rect.width),
                  renderedHeight: Math.round(n.rect.height),
                  distortion: round(distortion),
                },
                recommendation: `Add object-fit: cover (or contain) and preserve natural aspect-ratio on "${n.selector}".`,
              });
            }
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 6. SMALL TOUCH TARGETS (< 44×44px on mobile/touch viewports)
    // -------------------------------------------------------------------------
    if (enabled.has("small-touch-target") && cfg.isTouchViewport) {
      const minTarget = cfg.minTouchTargetPx;
      const seenTouch = new Set<Element>();

      for (const n of nodes) {
        if (!n.interactive) continue;
        if ((n.el as HTMLButtonElement).disabled) continue;
        if (isClippedInvisibleByAncestor(n.el, n.rect)) continue;

        // WCAG 2.5.8 exception: inline text links inside flowing prose paragraphs
        if (
          n.tag === "a" &&
          n.style.display === "inline" &&
          n.el.closest("p, blockquote, dd, figcaption")
        ) {
          continue;
        }

        if (seenTouch.has(n.el)) continue;
        seenTouch.add(n.el);

        const w = round(n.rect.width);
        const h = round(n.rect.height);
        if (w < minTarget - 0.5 || h < minTarget - 0.5) {
          const minDim = Math.min(w, h);
          issues.push({
            rule: "small-touch-target",
            severity: minDim < 32 ? "critical" : "warning",
            title: `Small touch target (${Math.round(w)}×${Math.round(h)}px)`,
            message: `Interactive control "${n.selector}" is ${Math.round(w)}×${Math.round(h)}px, below the ${minTarget}×${minTarget}px touch target standard.`,
            selector: n.selector,
            rect: n.docRect,
            belowFold: n.belowFold,
            metrics: {
              width: w,
              height: h,
              requiredPx: minTarget,
            },
            recommendation: `Increase hit area of "${n.selector}" to at least min-width: ${minTarget}px; min-height: ${minTarget}px (via padding or sizing).`,
          });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 7. WCAG 2.1 COLOR CONTRAST
    // -------------------------------------------------------------------------
    if (enabled.has("low-contrast")) {
      let contrastCount = 0;
      for (const n of nodes) {
        if (!n.directText) continue;
        if ((n.el as HTMLButtonElement).disabled) continue;
        if (isClippedInvisibleByAncestor(n.el, n.rect)) continue;

        const fg = parseColor(n.style.color);
        if (!fg || fg.a < 0.05) continue;

        const bgResult = getEffectiveBackground(n.el);
        if (bgResult.uncertain) continue;

        // Incorporate element's own opacity into foreground alpha
        const opacity = parseFloat(n.style.opacity || "1");
        const effectiveFg = { ...fg, a: fg.a * opacity };
        const ratio = calcContrast(effectiveFg, bgResult.color);

        const fontSize = parseFloat(n.style.fontSize || "16");
        const fontWeight = parseInt(n.style.fontWeight || "400", 10) || 400;
        const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
        const required = isLarge ? cfg.minContrastLarge : cfg.minContrastNormal;

        if (ratio < required - 0.05) {
          const fgHex = toHex(compositeOver(effectiveFg, bgResult.color));
          const bgHex = toHex(bgResult.color);
          const ratioStr = ratio.toFixed(2);
          issues.push({
            rule: "low-contrast",
            severity: ratio < 3.0 ? "critical" : "warning",
            title: `Low WCAG contrast (${ratioStr}:1)`,
            message: `Text in "${n.selector}" has contrast ${ratioStr}:1 (${fgHex} on ${bgHex}), below WCAG AA minimum ${required}:1 for ${isLarge ? "large" : "normal"} text (${Math.round(fontSize)}px).`,
            selector: n.selector,
            rect: n.docRect,
            belowFold: n.belowFold,
            metrics: {
              contrastRatio: Number(ratioStr),
              requiredRatio: required,
              foreground: fgHex,
              background: bgHex,
              fontSizePx: round(fontSize),
              isLargeText: isLarge,
            },
            recommendation: `Raise text contrast on "${n.selector}" to >= ${required}:1 (e.g. lighten text above #A1A1AA on dark obsidian surfaces or darken card fill).`,
          });
          contrastCount++;
          if (contrastCount >= 12) break;
        }
      }
    }

    // -------------------------------------------------------------------------
    // 8. SAFE-ZONE VIOLATIONS (Telegram Mini App / Shorts 9:16 / custom safe bands)
    // -------------------------------------------------------------------------
    if (enabled.has("safe-zone-violation") && cfg.checkSafeZones && cfg.safeZones) {
      const sz = cfg.safeZones;
      const topLimit = sz.top ?? 0;
      const bottomLimit = sz.bottom ?? 0;
      const leftLimit = sz.left ?? 0;
      const rightLimit = sz.right ?? 0;
      const strictAll = sz.strictAllVisible ?? true;

      const reportedSafeZoneEls: Element[] = [];

      for (const n of nodes) {
        // Evaluate elements inside the initial viewport frame (or fixed/sticky overlays)
        const isFixedOrSticky =
          n.style.position === "fixed" || n.style.position === "sticky";
        if (!isFixedOrSticky && (n.rect.top >= vpH || n.rect.bottom <= 0)) continue;
        if (isClippedInvisibleByAncestor(n.el, n.rect)) continue;

        // Only evaluate meaningful foreground elements (text or interactive controls), not page wrappers
        const isForeground = n.interactive || n.directText.length > 0;
        if (!isForeground) continue;
        if (!strictAll && !isFixedOrSticky && !n.interactive) continue;

        // Skip huge background containers
        if (n.rect.width >= vpW * 0.92 && n.rect.height >= vpH * 0.5) continue;

        // Skip if parent interactive button already flagged
        if (reportedSafeZoneEls.some((p) => p.contains(n.el))) continue;

        const zonesHit: string[] = [];
        let maxIntrusion = 0;

        if (topLimit > 0 && n.rect.top < topLimit - 1 && n.rect.bottom > 0) {
          const px = Math.round(Math.min(topLimit, n.rect.bottom) - Math.max(0, n.rect.top));
          if (px >= 4) {
            zonesHit.push(`top safe zone (${sz.labels?.top ?? `${topLimit}px`})`);
            maxIntrusion = Math.max(maxIntrusion, px);
          }
        }
        if (bottomLimit > 0 && n.rect.bottom > vpH - bottomLimit + 1 && n.rect.top < vpH) {
          // On scrollable pages or internal scroll containers, only flag elements that remain
          // trapped in the bottom safe zone even after scrolling all the way down (or fixed/sticky bars).
          const scroller = getVerticalScrollContainer(n.el);
          let isTrappedAtBottom = isFixedOrSticky || scroller === null;
          if (!isTrappedAtBottom && scroller) {
            const remainingScroll = Math.max(
              0,
              scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
            );
            isTrappedAtBottom = n.rect.bottom - remainingScroll > vpH - bottomLimit + 1;
          }
          if (isTrappedAtBottom) {
            const px = Math.round(
              Math.min(vpH, n.rect.bottom) - Math.max(vpH - bottomLimit, n.rect.top),
            );
            if (px >= 4) {
              zonesHit.push(`bottom safe zone (${sz.labels?.bottom ?? `${bottomLimit}px`})`);
              maxIntrusion = Math.max(maxIntrusion, px);
            }
          }
        }
        if (leftLimit > 0 && n.rect.left < leftLimit - 1 && n.rect.right > 0) {
          const px = Math.round(Math.min(leftLimit, n.rect.right) - Math.max(0, n.rect.left));
          if (px >= 4) {
            zonesHit.push(`left safe zone (${sz.labels?.left ?? `${leftLimit}px`})`);
            maxIntrusion = Math.max(maxIntrusion, px);
          }
        }
        if (rightLimit > 0 && n.rect.right > vpW - rightLimit + 1 && n.rect.left < vpW) {
          const px = Math.round(
            Math.min(vpW, n.rect.right) - Math.max(vpW - rightLimit, n.rect.left),
          );
          if (px >= 4) {
            zonesHit.push(`right safe zone (${sz.labels?.right ?? `${rightLimit}px`})`);
            maxIntrusion = Math.max(maxIntrusion, px);
          }
        }

        if (zonesHit.length > 0) {
          reportedSafeZoneEls.push(n.el);
          issues.push({
            rule: "safe-zone-violation",
            severity: "critical",
            title: `Safe-zone intrusion (${maxIntrusion}px)`,
            message: `Element "${n.selector}" intrudes ${maxIntrusion}px into the ${zonesHit.join(" & ")} and will be obscured by platform UI chrome.`,
            selector: n.selector,
            rect: n.docRect,
            belowFold: false,
            metrics: {
              intrusionPx: maxIntrusion,
              zones: zonesHit.join(", "),
              safeTop: topLimit,
              safeBottom: bottomLimit,
              safeRight: rightLimit,
            },
            recommendation: `Inset "${n.selector}" clear of platform safe zones (add padding-top: ${topLimit}px / padding-bottom: ${bottomLimit}px / padding-right: ${rightLimit}px or env(safe-area-inset-*)).`,
          });
          if (reportedSafeZoneEls.length >= 10) break;
        }
      }
    }

    return {
      pageTitle: document.title || "",
      documentSize: {
        width: vpW,
        height: vpH,
        scrollWidth: docScrollW,
        scrollHeight: docScrollH,
      },
      issues,
    };
  }, config);
}

export function resolveEnabledRules(thresholds?: RuleThresholds): RuleId[] {
  const all: RuleId[] = [
    "horizontal-overflow",
    "element-overlap",
    "text-clipping",
    "viewport-escape",
    "broken-image",
    "small-touch-target",
    "low-contrast",
    "safe-zone-violation",
  ];
  let list = thresholds?.enabledRules && thresholds.enabledRules.length > 0
    ? all.filter((r) => thresholds.enabledRules!.includes(r))
    : [...all];

  if (thresholds?.disabledRules && thresholds.disabledRules.length > 0) {
    const disabled = new Set(thresholds.disabledRules);
    list = list.filter((r) => !disabled.has(r));
  }
  return list;
}
