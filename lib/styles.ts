import type { Device, ReadingStyles, StyleColors, StyleLevel, StyleSet } from "./types";

export const LEVELS: StyleLevel[] = ["body", "h1", "h2", "h3", "h4", "h5", "h6"];
export const DEVICES: [Device, string, string][] = [
  ["desktop", "Desktop", "1024 px and up"],
  ["tablet", "Tablet", "768–1023 px"],
  ["mobile", "Mobile", "Under 768 px"],
];
export const LEVEL_NAMES: [StyleLevel, string][] = [
  ["h1", "Title (H1)"], ["h2", "Heading 2"], ["h3", "Heading 3"], ["h4", "Heading 4"], ["h5", "Heading 5"], ["h6", "Heading 6"], ["body", "Body text"],
];
export const COLORS: [keyof StyleColors, string, string][] = [
  ["heading", "Headings", "Title and Headings 2 to 5. Needs at least 4.5:1 on white."],
  ["text", "Body text", "Paragraphs, lists and tables. Needs at least 4.5:1 on white."],
  ["link", "Links", "Links are always underlined in SOPs, so colour is never the only signal. Needs at least 4.5:1."],
  ["muted", "Muted text", "Heading 6 and quoted text. Needs at least 4.5:1 on white."],
];
const set = (...v: [number, number][]) => Object.fromEntries(LEVELS.map((k, i) => [k, { size: v[i][0], line: v[i][1] }])) as StyleSet;
export const DEFAULT_STYLES: ReadingStyles = {
  desktop: set([16, 26], [32, 40], [24, 32], [20, 28], [18, 26], [16, 24], [16, 24]),
  tablet: set([16, 26], [30, 38], [23, 30], [19, 26], [18, 26], [16, 24], [16, 24]),
  mobile: set([16, 26], [28, 36], [22, 30], [18, 26], [17, 24], [16, 24], [16, 24]),
  colors: { heading: "#111827", text: "#374151", link: "#0070c9", muted: "#4b5563" },
};
export const HEX = /^#[0-9a-f]{6}$/i;
const MIN_CONTRAST = 4.5;

/** WCAG contrast ratio of a colour on white. */
export function contrast(hex: string) {
  const c = hex.slice(1).match(/../g)!.map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return Math.round((1.05 / (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05)) * 100) / 100;
}
export const passes = (hex: string) => contrast(hex) >= MIN_CONTRAST;
export const sizeRange = (h: StyleLevel): [number, number] => (h === "body" ? [14, 20] : [16, 40]);
export const lineRange = (h: StyleLevel, size: number): [number, number] => (h === "body" ? [Math.round(size * 1.4), size * 2] : [size + 4, size * 2]);

/** What's wrong with a set of reading styles, by field name: "desktop-h2-size", "c-link". */
export function checkStyles(s: ReadingStyles) {
  const e: Record<string, string> = {};
  for (const [d, dn] of DEVICES) {
    const x = s[d], k = (h: StyleLevel, f: string) => `${d}-${h}-${f}`;
    for (const [h, name] of LEVEL_NAMES) {
      const { size, line } = x[h], [lo, hi] = sizeRange(h);
      if (!Number.isInteger(size) || size < lo || size > hi) { e[k(h, "size")] = `${dn}, ${name}: use a whole number from ${lo} to ${hi}.`; continue; }
      const [a, b] = lineRange(h, size);
      if (!Number.isInteger(line) || line < a || line > b) e[k(h, "line")] = `${dn}, ${name}: line height must be a whole number from ${a} to ${b}.`;
    }
    const ok = (h: StyleLevel) => !e[k(h, "size")];
    if (ok("h1") && ok("h2") && x.h1.size <= x.h2.size) e[k("h1", "size")] = `${dn}: Title (H1) must be larger than Heading 2 (${x.h2.size} px).`;
    for (let i = 2; i < 6; i++) {
      const a = `h${i}` as StyleLevel, b = `h${i + 1}` as StyleLevel;
      if (ok(a) && ok(b) && x[b].size > x[a].size) e[k(b, "size")] = `${dn}: Heading ${i + 1} can't be larger than Heading ${i} (${x[a].size} px).`;
    }
    if (ok("body")) {
      for (const h of ["h2", "h3"] as const) if (ok(h) && x[h].size <= x.body.size) e[k(h, "size")] = `${dn}: Heading ${h[1]} must be larger than body text (${x.body.size} px).`;
      for (const h of ["h4", "h5", "h6"] as const) if (ok(h) && x[h].size < x.body.size) e[k(h, "size")] = `${dn}: Heading ${h[1]} can't be smaller than body text (${x.body.size} px).`;
    }
  }
  const dn = (d: Device) => DEVICES.find((x) => x[0] === d)![1];
  for (const [h, name] of LEVEL_NAMES) for (const [big, small] of [["desktop", "tablet"], ["tablet", "mobile"]] as [Device, Device][]) {
    const ks = `${small}-${h}-size`, bs = s[big][h].size;
    if (!e[ks] && !e[`${big}-${h}-size`] && s[small][h].size > bs) e[ks] = `${dn(small)}, ${name} can't be larger than on ${dn(big)} (${bs} px).`;
  }
  for (const [k, name] of COLORS) {
    const v = s.colors[k];
    if (!HEX.test(v)) e["c-" + k] = `${name}: use a 6-digit hex colour, like #374151.`;
    else if (!passes(v)) e["c-" + k] = `${name}: ${contrast(v)}:1 on white is too light. ${k === "heading" ? "Headings need" : "Text needs"} at least 4.5:1.`;
  }
  return e;
}

/** Keeps only the known numbers and colours, in a fixed order, so two sets compare fairly. */
export function normStyles(s: Partial<ReadingStyles> | null | undefined): ReadingStyles {
  const pick = (d: Device) => Object.fromEntries(LEVELS.map((h) => {
    const v = s?.[d]?.[h], def = DEFAULT_STYLES[d][h];
    return [h, { size: Number(v?.size ?? def.size), line: Number(v?.line ?? def.line) }];
  })) as StyleSet;
  const c = Object.fromEntries(COLORS.map(([k]) => [k, String(s?.colors?.[k] ?? DEFAULT_STYLES.colors[k]).toLowerCase()])) as StyleColors;
  return { desktop: pick("desktop"), tablet: pick("tablet"), mobile: pick("mobile"), colors: c };
}

/** The CSS variables styles/sop.css reads. Only call with styles that passed checkStyles. */
export function stylesCss(s: ReadingStyles) {
  const v: string[] = [];
  for (const [d] of DEVICES) for (const h of LEVELS) v.push(`--doc-${d[0]}-${h}:${s[d][h].size}px`, `--doc-${d[0]}-${h}-lh:${s[d][h].line}px`);
  for (const [k] of COLORS) v.push(`--doc-${k}:${s.colors[k]}`);
  return `:root:root{${v.join(";")}}`;
}
