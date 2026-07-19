import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatJudgeResult } from "../leetcode/LeetCodeClient";

describe("LeetCode judge result formatting", () => {
  it("reports a matching sample run as accepted", () => {
    const result = formatJudgeResult(
      {
        state: "SUCCESS",
        run_success: true,
        status_code: 10,
        status_runtime: "4 ms",
        code_answer: ["[0,1]"],
        input: "[2,7,11,15]\n9",
      },
      { code_answer: ["[0,1]"] },
      "run",
      "run-1",
    );
    assert.equal(result.success, true);
    assert.equal(result.status, "Accepted");
    assert.equal(result.output, "[0,1]");
    assert.equal(result.expected, "[0,1]");
  });

  it("detects custom-run output mismatches", () => {
    const result = formatJudgeResult(
      { run_success: true, status_code: 10, code_answer: ["[1,0]"] },
      { code_answer: ["[0,1]"] },
      "run",
      "run-2",
    );
    assert.equal(result.success, false);
    assert.equal(result.status, "Wrong Answer");
  });

  it("preserves compiler errors from submissions", () => {
    const result = formatJudgeResult(
      { run_success: false, status_code: 20, status_msg: "Compile Error", full_compile_error: "Unexpected token" },
      undefined,
      "submit",
      "submission-1",
    );
    assert.equal(result.success, false);
    assert.equal(result.status, "Compile Error");
    assert.equal(result.error, "Unexpected token");
    assert.equal(result.submissionId, "submission-1");
  });
});
