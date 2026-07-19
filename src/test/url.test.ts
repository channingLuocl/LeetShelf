import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { officialSolutionUrl, parseProblemUrl, problemUrl } from "../leetcode/url";

describe("LeetCode URL parser", () => {
  it("parses international and Chinese problem URLs", () => {
    assert.deepEqual(parseProblemUrl("https://leetcode.com/problems/two-sum/description/"), {
      site: "leetcode.com",
      titleSlug: "two-sum",
    });
    assert.deepEqual(parseProblemUrl("https://leetcode.cn/problems/longest-palindrome/"), {
      site: "leetcode.cn",
      titleSlug: "longest-palindrome",
    });
  });

  it("rejects non-problem and non-LeetCode URLs", () => {
    assert.equal(parseProblemUrl("https://leetcode.cn/problemset/"), undefined);
    assert.equal(parseProblemUrl("https://example.com/problems/two-sum/"), undefined);
    assert.equal(parseProblemUrl("not a url"), undefined);
  });

  it("builds canonical problem URLs", () => {
    assert.equal(
      problemUrl("leetcode.cn", "two-sum"),
      "https://leetcode.cn/problems/two-sum/",
    );
  });

  it("builds the current official solution article URL", () => {
    assert.equal(
      officialSolutionUrl(
        "leetcode.cn",
        "two-sum",
        434597,
        "liang-shu-zhi-he-by-leetcode-solution",
      ),
      "https://leetcode.cn/problems/two-sum/solutions/434597/liang-shu-zhi-he-by-leetcode-solution/",
    );
  });
});
