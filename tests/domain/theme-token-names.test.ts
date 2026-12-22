import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A misspelt colour name falls back to the dark theme's colour, so the text looks fine at night and
 * disappears in the day theme. Every `var(--caelus-…)` must name a token that exists.
 */
const SRC = path.resolve(__dirname, "../../src");

/** Unknown names from before this test, in code this check did not change. Shrink it, never grow it. */
const KNOWN_GAPS = ["--caelus-hairline", "--caelus-rail-divider", "--caelus-surface-primary"];

function sources(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .filter((file) => /\.(css|tsx?)$/.test(file))
    .map((file) => readFileSync(path.join(SRC, file), "utf8"));
}

describe("theme token names", () => {
  it("uses no --caelus colour name that no theme defines", () => {
    const defined = new Set<string>();
    const used = new Set<string>();
    for (const text of sources()) {
      for (const m of text.matchAll(/(--caelus-[\w-]+)['"]?\]?\s*:/g)) defined.add(m[1]);
      for (const m of text.matchAll(/setProperty\(\s*['"`](--caelus-[\w-]+)/g)) defined.add(m[1]);
      for (const m of text.matchAll(/var\((--caelus-[\w-]+)/g)) used.add(m[1]);
    }
    expect([...used].filter((name) => !defined.has(name)).sort()).toEqual(KNOWN_GAPS);
  });
});
