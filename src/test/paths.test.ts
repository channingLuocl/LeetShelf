import assert from "node:assert/strict";
import * as path from "node:path";
import { describe, it } from "node:test";
import { solutionRootPath } from "../solutions/paths";

describe("solution root", () => {
  const home = path.resolve("/Users/tester");

  it("defaults to the global ~/leetcode directory", () => {
    assert.equal(solutionRootPath(undefined, home), path.join(home, "leetcode"));
    assert.equal(solutionRootPath("~/leetcode", home), path.join(home, "leetcode"));
  });

  it("keeps relative custom paths under the home directory", () => {
    assert.equal(solutionRootPath("solutions/leetcode", home), path.join(home, "solutions/leetcode"));
  });

  it("preserves absolute custom paths", () => {
    const absolute = path.resolve("/Volumes/code/leetcode");
    assert.equal(solutionRootPath(absolute, home), absolute);
  });
});
