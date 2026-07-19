import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escapeHtml, renderLeetCodeRichText, sanitizeLeetCodeHtml } from "../webview/html";

describe("workbench HTML safety", () => {
  it("escapes local note text", () => {
    assert.equal(escapeHtml(`<script>"x"</script>`), "&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
  });

  it("removes executable markup and unsafe attributes", () => {
    const result = sanitizeLeetCodeHtml(
      `<script>alert(1)</script><p onclick="alert(2)" style="position:fixed">Safe</p><a href="javascript:bad()">x</a>`,
      "leetcode.cn",
    );
    assert.doesNotMatch(result, /script|onclick|position:fixed|javascript:/i);
    assert.match(result, />Safe</);
  });

  it("rewrites relative LeetCode links and isolates external navigation", () => {
    const result = sanitizeLeetCodeHtml(`<a href="/problems/two-sum/">Two Sum</a>`, "leetcode.com");
    assert.match(result, /href="https:\/\/leetcode\.com\/problems\/two-sum\/"/);
    assert.match(result, /target="_blank"/);
    assert.match(result, /rel="noopener noreferrer"/);
  });

  it("renders LeetCode Markdown solutions locally", () => {
    const result = renderLeetCodeRichText(
      `[TOC]\n## 方法一\n\n**复杂度：** $$O(n)$$\n\n- 时间复杂度\n- 空间复杂度\n\n\`\`\`python\nreturn answer\n\`\`\``,
      "leetcode.cn",
    );
    assert.match(result, /<h2>方法一<\/h2>/);
    assert.match(result, /<strong>复杂度：<\/strong>/);
    assert.match(result, /<math[^>]*>[\s\S]*<mi>O<\/mi>/);
    assert.match(result, /<ul>[\s\S]*<li>时间复杂度<\/li>/);
    assert.match(result, /<pre><code class="language-python">return answer\s*<\/code><\/pre>/);
  });

  it("renders Markdown mixed with LeetCode HTML", () => {
    const result = renderLeetCodeRichText(
      `<div>已有 HTML</div>\n\n## Markdown 标题\n\n| 时间 | 空间 |\n| --- | --- |\n| O(n) | O(1) |`,
      "leetcode.cn",
    );
    assert.match(result, /<div>已有 HTML<\/div>/);
    assert.match(result, /<h2>Markdown 标题<\/h2>/);
    assert.match(result, /<table>[\s\S]*<td>O\(n\)<\/td>/);
  });

  it("sanitizes executable HTML produced from Markdown", () => {
    const result = renderLeetCodeRichText(
      `<img src="x" onerror="alert(1)"><script>alert(2)</script>[x](javascript:alert(3))`,
      "leetcode.cn",
    );
    assert.doesNotMatch(result, /onerror|script|javascript:/i);
  });

  it("renders LeetCode video UUIDs as stable playback cards", () => {
    const result = renderLeetCodeRichText(
      `# 视频题解\n![课程20221116.mp4](bd79faf3-8717-412c-85d7-a168f67292b2)`,
      "leetcode.cn",
      { solutionUrl: "https://leetcode.cn/problems/group-anagrams/solutions/1974666/example/" },
    );
    assert.match(result, /class="leetcode-video"/);
    assert.match(result, /在 LeetCode 播放/);
    assert.match(result, /href="https:\/\/leetcode\.cn\/problems\/group-anagrams\/solutions\/1974666\/example\/"/);
    assert.doesNotMatch(result, /<img[^>]+bd79faf3/);
  });

  it("applies LeetCode image width attributes without showing their source text", () => {
    const result = renderLeetCodeRichText(
      `[![课程封面](https://pic.leetcode.cn/course.png){:width=150}](https://leetcode.cn/leetbook/)`,
      "leetcode.cn",
    );
    assert.match(result, /<img[^>]+width="150">/);
    assert.doesNotMatch(result, /\{:\s*width/);
  });

  it("renders LeetCode angle-bracket image sequences as a scrollable gallery", () => {
    const result = renderLeetCodeRichText(
      `<![fig1](https://assets.leetcode.cn/1.PNG),![fig2](https://assets.leetcode.cn/2.PNG)>`,
      "leetcode.cn",
    );
    assert.match(result, /class="leetcode-gallery"/);
    assert.equal((result.match(/<img /g) ?? []).length, 2);
    assert.doesNotMatch(result, /&gt;|<p>>/);
  });

  it("groups LeetCode multi-language solutions into switchable tabs", () => {
    const result = renderLeetCodeRichText(
      `**代码**\n\n\`\`\`Python [sol1-Python3]\nreturn []\n\`\`\`\n\n\`\`\`Java [sol1-Java]\nreturn new int[0];\n\`\`\`\n\n\`\`\`C++ [sol1-C++]\nreturn {};\n\`\`\``,
      "leetcode.cn",
      { preferredLanguage: "java" },
    );
    assert.equal((result.match(/class="leetcode-code-tabs"/g) ?? []).length, 1);
    assert.equal((result.match(/role="tab"/g) ?? []).length, 3);
    assert.match(result, /class="leetcode-code-tab active"[^>]+data-code-language="java"/);
    assert.match(result, /class="leetcode-code-panel active"[^>]+data-code-language="java"/);
    assert.doesNotMatch(result, /class="leetcode-code-panel active"[^>]+data-code-language="python3"/);
  });

  it("keeps ordinary ungrouped code fences unchanged", () => {
    const result = renderLeetCodeRichText(
      `\`\`\`python\nfirst()\n\`\`\`\n\n\`\`\`java\nsecond();\n\`\`\``,
      "leetcode.cn",
    );
    assert.doesNotMatch(result, /leetcode-code-tabs/);
    assert.equal((result.match(/<pre>/g) ?? []).length, 2);
  });

  it("does not let an indented example fence swallow the following language group", () => {
    const result = renderLeetCodeRichText(
      `\`\`\`\nnums = [1, 2, 3]\n \`\`\`\n\n![image](https://pic.leetcode.cn/example.png)\n\n\`\`\`C++ [sol2-C++]\nreturn {};\n\`\`\`\n\n\`\`\`Java [sol2-Java]\nreturn new int[0];\n\`\`\`\n\n\`\`\`C [sol2-C]\nreturn;\n\`\`\``,
      "leetcode.cn",
      { preferredLanguage: "java" },
    );
    assert.equal((result.match(/class="leetcode-code-tabs"/g) ?? []).length, 1);
    assert.equal((result.match(/role="tab"/g) ?? []).length, 3);
    assert.match(result, /class="leetcode-code-panel active"[^>]+data-code-language="java"/);
    assert.match(result, /nums = \[1, 2, 3\]/);
  });

  it("renders LeetCode inline and display LaTeX as MathML", () => {
    const result = renderLeetCodeRichText(
      `行内公式 $O(n)$。\n\n$$\n\\textit{matrix}[\\textit{row}][\\textit{col}] \\xRightarrow[]{水平轴翻转} \\textit{matrix}[n - \\textit{row} - 1][\\textit{col}]\n$$`,
      "leetcode.cn",
    );
    assert.equal((result.match(/<math\b/g) ?? []).length, 2);
    assert.match(result, /class="katex katex-display"/);
    assert.match(result, /<mtext>水平轴翻转<\/mtext>/);
    assert.doesNotMatch(result, /<span class="math">/);
  });

  it("renders aligned matrix transformations as a single multiline formula", () => {
    const result = renderLeetCodeRichText(
      `$$\n\\begin{aligned}\n\\textit{matrix}[\\textit{row}][\\textit{col}] & \\xRightarrow[]{水平轴翻转} \\textit{matrix}[n - \\textit{row} - 1][\\textit{col}] \\\\\n&\\xRightarrow[]{主对角线翻转} \\textit{matrix}[\\textit{col}][n - \\textit{row} - 1]\n\\end{aligned}\n$$`,
      "leetcode.cn",
    );
    assert.equal((result.match(/class="katex katex-display"/g) ?? []).length, 1);
    assert.match(result, /<mtable\b/);
    assert.match(result, /<mtext>水平轴翻转<\/mtext>/);
    assert.match(result, /<mtext>主对角线翻转<\/mtext>/);
  });
});
