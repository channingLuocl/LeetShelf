import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canMoveFolder, deleteFolderTree, mergeData, normalizeData } from "../core/data";
import type { LeetShelfData, Problem } from "../models";

describe("LeetShelf data model", () => {
  it("deletes a folder subtree but keeps its problems", () => {
    const data = fixture();
    deleteFolderTree(data, "root");
    assert.deepEqual(data.folders.map((folder) => folder.id), ["other"]);
    assert.deepEqual(data.problems["leetcode.com:two-sum"].folderIds, ["other"]);
  });

  it("prevents moving a folder into its descendant", () => {
    const data = fixture();
    assert.equal(canMoveFolder(data, "root", "child"), false);
    assert.equal(canMoveFolder(data, "child", "other"), true);
    assert.equal(canMoveFolder(data, "child", null), true);
  });

  it("merges folders and problem relationships without data loss", () => {
    const current = fixture();
    const imported = fixture();
    imported.problems["leetcode.com:two-sum"].tags.push("Imported");
    const merged = mergeData(current, imported);
    assert.equal(merged.folders.length, 6);
    assert.ok(merged.problems["leetcode.com:two-sum"].tags.includes("Imported"));
    assert.ok(merged.problems["leetcode.com:two-sum"].folderIds.length >= 2);
  });

  it("rejects unsupported import formats", () => {
    assert.throws(() => normalizeData({ version: 2, folders: [], problems: {} }));
  });

  it("preserves cached LeetCode starter templates", () => {
    const data = fixture();
    data.problems["leetcode.com:two-sum"].contentCache = {
      contentHtml: "",
      solutionCanSee: true,
      codeSnippets: [{ lang: "Java", langSlug: "java", code: "class Solution {}" }],
      hints: [],
      cachedAt: 1,
    };
    const normalized = normalizeData(data);
    assert.deepEqual(
      normalized.problems["leetcode.com:two-sum"].contentCache?.codeSnippets,
      [{ lang: "Java", langSlug: "java", code: "class Solution {}" }],
    );
  });
});

function fixture(): LeetShelfData {
  const problem: Problem = {
    id: "leetcode.com:two-sum",
    site: "leetcode.com",
    frontendId: "1",
    title: "Two Sum",
    titleSlug: "two-sum",
    difficulty: "Easy",
    status: "AC",
    tags: ["Array"],
    folderIds: ["child", "other"],
    note: "",
    solutionFiles: [],
    updatedAt: 1,
  };
  return {
    version: 1,
    folders: [
      { id: "root", name: "Root", parentId: null, order: 0, createdAt: 1 },
      { id: "child", name: "Child", parentId: "root", order: 0, createdAt: 1 },
      { id: "other", name: "Other", parentId: null, order: 1, createdAt: 1 },
    ],
    problems: { [problem.id]: problem },
    accounts: {},
  };
}
