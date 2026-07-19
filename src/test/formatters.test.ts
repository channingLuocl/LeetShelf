import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatWithBundledFormatter } from "../solutions/formatters";

describe("bundled solution formatters", () => {
  it("formats standalone Java without a VS Code provider", async () => {
    const result = await formatWithBundledFormatter(
      "class Solution {\npublic int answer(int x){if(x>0){return x;}return 0;}\n}\n",
      "java",
      { tabSize: 4, insertSpaces: true },
    );
    assert.match(result ?? "", /public int answer\(int x\) \{\n {8}if \(x > 0\) \{/);
    assert.match(result ?? "", /\n {12}return x;\n/);
  });

  it("does not claim unsupported languages", async () => {
    assert.equal(
      await formatWithBundledFormatter("print('x')", "python3", { tabSize: 4, insertSpaces: true }),
      undefined,
    );
  });
});
