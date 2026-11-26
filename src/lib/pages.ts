/**
 * Page-range parsing shared by tools and tests.
 * Users type 1-based ranges such as "1-3, 5, 8-" or "last". We return 0-based indices.
 */

export class RangeError_ extends Error {}

/** Parse a comma-separated list of ranges into groups of 0-based page indices. */
export function parseRangeGroups(input: string, pageCount: number): number[][] {
  const text = input.trim();
  if (!text) throw new RangeError_("Enter at least one page or range, for example 1-3, 5.");
  const groups: number[][] = [];
  for (const raw of text.split(",")) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    const resolve = (token: string): number => {
      const t = token.trim();
      if (t === "last" || t === "end") return pageCount;
      if (!/^\d+$/.test(t)) throw new RangeError_(`"${raw.trim()}" is not a valid page or range.`);
      const n = Number(t);
      if (n < 1 || n > pageCount) {
        throw new RangeError_(`Page ${n} does not exist. This document has ${pageCount} page${pageCount === 1 ? "" : "s"}.`);
      }
      return n;
    };
    if (part.includes("-")) {
      const [a, b] = part.split("-", 2);
      const start = a.trim() === "" ? 1 : resolve(a);
      const end = b.trim() === "" ? pageCount : resolve(b);
      const group: number[] = [];
      if (start <= end) for (let i = start; i <= end; i++) group.push(i - 1);
      else for (let i = start; i >= end; i--) group.push(i - 1);
      groups.push(group);
    } else {
      groups.push([resolve(part) - 1]);
    }
  }
  if (groups.length === 0) throw new RangeError_("Enter at least one page or range, for example 1-3, 5.");
  return groups;
}

/** Flattened, order-preserving indices (duplicates kept). */
export function parseRanges(input: string, pageCount: number): number[] {
  return parseRangeGroups(input, pageCount).flat();
}

/** Unique sorted set of indices. */
export function parsePageSet(input: string, pageCount: number): Set<number> {
  return new Set(parseRanges(input, pageCount));
}

/** "Split every N pages" groups. */
export function chunkPages(pageCount: number, every: number): number[][] {
  if (!Number.isInteger(every) || every < 1) throw new RangeError_("Pages per file must be a whole number of 1 or more.");
  const groups: number[][] = [];
  for (let i = 0; i < pageCount; i += every) {
    groups.push(Array.from({ length: Math.min(every, pageCount - i) }, (_, k) => i + k));
  }
  return groups;
}

/** Human description of a group of 0-based indices, e.g. "1-3". */
export function describeGroup(group: number[]): string {
  if (group.length === 0) return "";
  const first = group[0] + 1;
  const last = group[group.length - 1] + 1;
  return group.length === 1 ? `${first}` : `${first}-${last}`;
}
