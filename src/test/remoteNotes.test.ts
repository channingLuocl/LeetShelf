import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { remoteNoteSummary } from "../notes/remoteNotes";

describe("remote note summaries", () => {
  it("uses the first non-empty Markdown line", () => {
    assert.equal(remoteNoteSummary("\n# 二分查找\n\n正文"), "二分查找");
  });

  it("uses a stable title for empty notes", () => {
    assert.equal(remoteNoteSummary(" \n "), "新建笔记");
  });

  it("limits summaries to sixty Unicode characters", () => {
    assert.equal(Array.from(remoteNoteSummary("题".repeat(80))).length, 60);
  });
});
