// Dark mode (2026-12-28): a light tint or coloured text used in the app must
// have its dark value in index.css (or its own dark: variant), or it shows as
// light text on a light box.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files: string[] = [];
const walk = (d: string) => readdirSync(d).forEach((f) => {
  const p = join(d, f);
  if (statSync(p).isDirectory()) walk(p);
  else if (/\.tsx?$/.test(f)) files.push(p);
});
walk("src");

describe("dark mode", () => {
  it("every light tint and coloured text has a dark value", () => {
    const css = readFileSync("src/index.css", "utf8");
    const colors = "slate|gray|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|brand";
    const re = new RegExp(`(?<![\\w:-])((?:hover:)?)(?:(bg)-(?:${colors})-(?:50|100|200)|(text)-(?:${colors})-(?:600|700|800|900))(?:/\\d+)?(?![\\w/-])`, "g");
    const missing = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(re)) {
        const cls = m[0].replace(/:/g, "\\:").replace(/\//g, "\\/");
        if (!css.includes(`.dark .${cls}${m[1] ? ":hover" : ""}:where`)) missing.add(m[0]);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("no dark:bg-ink-600+ (the ink scale is inverted: those are light)", () => {
    const bad = files.filter((f) => /dark:(hover:)?bg-ink-(600|700|800)\/(?!0)\d/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
