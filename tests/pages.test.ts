import { describe, expect, it } from "vitest";
import { chunkPages, parseRangeGroups, parseRanges } from "../src/lib/pages";

describe("page ranges", () => {
  it("parses lists, ranges, open ends and 'last'", () => {
    expect(parseRanges("1-3, 5", 10)).toEqual([0, 1, 2, 4]);
    expect(parseRanges("8-", 10)).toEqual([7, 8, 9]);
    expect(parseRanges("-2", 10)).toEqual([0, 1]);
    expect(parseRanges("last", 4)).toEqual([3]);
    expect(parseRanges("3-1", 4)).toEqual([2, 1, 0]);
    expect(parseRangeGroups("1-2,3", 3)).toEqual([[0, 1], [2]]);
  });
  it("rejects bad input with clear messages", () => {
    expect(() => parseRanges("", 3)).toThrow(/at least one/);
    expect(() => parseRanges("4", 3)).toThrow(/does not exist/);
    expect(() => parseRanges("a-b", 3)).toThrow(/not a valid/);
  });
  it("chunks", () => {
    expect(chunkPages(5, 2)).toEqual([[0, 1], [2, 3], [4]]);
    expect(() => chunkPages(5, 0)).toThrow();
  });
});
