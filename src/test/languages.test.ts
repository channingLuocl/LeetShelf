import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  languageFromFile,
  languageInfo,
  normalizeLanguage,
  solutionFileName,
} from "../solutions/languages";

describe("solution languages", () => {
  it("normalizes the Go configuration alias for the LeetCode API", () => {
    assert.equal(normalizeLanguage("go"), "golang");
    assert.equal(languageInfo("go").configurationValue, "go");
  });

  it("maps supported languages to stable solution filenames", () => {
    assert.equal(solutionFileName("typescript"), "solution.ts");
    assert.equal(solutionFileName("python3"), "solution.py");
    assert.equal(solutionFileName("cpp"), "solution.cpp");
    assert.equal(solutionFileName("golang"), "solution.go");
  });

  it("detects the API language from a local solution path", () => {
    assert.equal(languageFromFile("/tmp/0001-two-sum/solution.java"), "java");
    assert.equal(languageFromFile("/tmp/0001-two-sum/solution.RS"), "rust");
    assert.equal(languageFromFile("/tmp/0001-two-sum/README.md"), undefined);
  });
});
