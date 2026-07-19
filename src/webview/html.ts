import type { LeetCodeSite } from "../models";
import { marked } from "marked";
import markedKatex from "marked-katex-extension";

marked.use(markedKatex({
  nonStandard: true,
  output: "mathml",
  strict: "ignore",
  throwOnError: false,
  trust: false,
}));

export interface LeetCodeRichTextOptions {
  solutionUrl?: string;
  preferredLanguage?: string;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function sanitizeLeetCodeHtml(value: string, site: LeetCodeSite): string {
  let html = value || "";
  html = html.replace(
    /<\s*(script|style|iframe|object|embed|form|svg)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    "",
  );
  html = html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta)\b[^>]*\/?\s*>/gi, "");
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  html = html.replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  html = html.replace(/\s+(href|src)\s*=\s*(["'])\s*javascript:[\s\S]*?\2/gi, " $1=\"#\"");
  html = html.replace(/\s+(href|src)\s*=\s*(["'])\/([^"']*)\2/gi, ` $1=$2https://${site}/$3$2`);
  html = html.replace(/<a\b([^>]*)>/gi, (_match, attributes: string) => {
    const withoutTarget = attributes.replace(/\s+target\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    const withoutRel = withoutTarget.replace(/\s+rel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    return `<a${withoutRel} target="_blank" rel="noopener noreferrer">`;
  });
  return html;
}

export function renderLeetCodeRichText(
  value: string,
  site: LeetCodeSite,
  options: LeetCodeRichTextOptions = {},
): string {
  const normalized = normalizeLeetCodeMarkdown(value, options);
  const rendered = (marked.parse(normalized, {
    async: false,
    breaks: true,
    gfm: true,
  }) as string)
    .replace(
      /<span class="katex">(?=<math\b[^>]*\bdisplay="block")/g,
      '<span class="katex katex-display">',
    )
    .replace(
      /<img\b([^>]*)>\s*\{:\s*width\s*=\s*(\d{1,4})(?:px)?\s*\}/gi,
      (_match, attributes: string, requestedWidth: string) => {
        const width = Math.min(1200, Math.max(24, Number(requestedWidth)));
        const withoutWidth = attributes.replace(/\s+width\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
        return `<img${withoutWidth} width="${width}">`;
      },
    );
  return sanitizeLeetCodeHtml(rendered, site);
}

function normalizeLeetCodeMarkdown(value: string, options: LeetCodeRichTextOptions): string {
  const withoutToc = value.replace(/^\s*\[TOC\]\s*$/gim, "");
  const withGalleries = withoutToc.replace(/^<(!\[[^\n]+)>\s*$/gm, (match, contents: string) => {
    const images = [...contents.matchAll(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g)];
    if (images.length < 2) {
      return match;
    }
    return `<div class="leetcode-gallery" role="group" aria-label="题解步骤图">${images
      .map((image) => `<img src="${escapeHtml(image[2])}" alt="${escapeHtml(image[1])}">`)
      .join("")}</div>`;
  });

  const withVideos = withGalleries.replace(
    /!\[([^\]]*)\]\(([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi,
    (_match, title: string) => {
      const label = title.trim() || "LeetCode 视频题解";
      const openLink = options.solutionUrl
        ? `<a href="${escapeHtml(options.solutionUrl)}">在 LeetCode 播放</a>`
        : "";
      return `<div class="leetcode-video">
        <span class="leetcode-video-icon" aria-hidden="true">▶</span>
        <span class="leetcode-video-copy"><strong>${escapeHtml(label)}</strong><span>视频由 LeetCode 托管，请在官方文章中播放。</span></span>
        ${openLink}
      </div>`;
    },
  );
  return renderLeetCodeCodeTabs(withVideos, options.preferredLanguage);
}

interface LeetCodeCodeBlock {
  language: string;
  label: string;
  group: string;
  code: string;
  start: number;
  end: number;
}

function renderLeetCodeCodeTabs(value: string, preferredLanguage?: string): string {
  const blocks = findLeetCodeCodeBlocks(value);
  const groups: LeetCodeCodeBlock[][] = [];
  for (let index = 0; index < blocks.length;) {
    const group = [blocks[index]];
    let next = index + 1;
    while (next < blocks.length
      && blocks[next].group === group[0].group
      && /^\s*$/.test(value.slice(group[group.length - 1].end, blocks[next].start))) {
      group.push(blocks[next]);
      next += 1;
    }
    if (group.length >= 2 && new Set(group.map((block) => block.language)).size >= 2) {
      groups.push(group);
    }
    index = next;
  }
  if (groups.length === 0) {
    return value;
  }

  let result = "";
  let cursor = 0;
  for (const group of groups) {
    result += value.slice(cursor, group[0].start);
    result += renderCodeTabGroup(group, preferredLanguage);
    cursor = group[group.length - 1].end;
  }
  return result + value.slice(cursor);
}

function findLeetCodeCodeBlocks(value: string): LeetCodeCodeBlock[] {
  const lines = value.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length;
  }

  const blocks: LeetCodeCodeBlock[] = [];
  for (let index = 0; index < lines.length;) {
    const line = lines[index].replace(/\r?\n$/, "");
    const opening = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!opening) {
      index += 1;
      continue;
    }
    const marker = opening[1];
    const markerCharacter = marker[0];
    const closingPattern = new RegExp(`^ {0,3}${markerCharacter}{${marker.length},}[ \\t]*$`);
    let closingIndex = index + 1;
    while (closingIndex < lines.length
      && !closingPattern.test(lines[closingIndex].replace(/\r?\n$/, ""))) {
      closingIndex += 1;
    }
    if (closingIndex >= lines.length) {
      break;
    }

    const parsed = parseLeetCodeCodeInfo(opening[2].trim());
    if (parsed) {
      blocks.push({
        ...parsed,
        code: lines.slice(index + 1, closingIndex).join("").replace(/\r?\n$/, ""),
        start: offsets[index],
        end: offsets[closingIndex] + lines[closingIndex].length,
      });
    }
    index = closingIndex + 1;
  }
  return blocks;
}

function parseLeetCodeCodeInfo(value: string): Omit<LeetCodeCodeBlock, "code" | "start" | "end"> | undefined {
  const info = value.match(/^(\S+)(?:\s+\[([^\]]+)\])?$/);
  const annotation = info?.[2];
  const separator = annotation?.lastIndexOf("-") ?? -1;
  if (!info || !annotation || separator <= 0 || separator === annotation.length - 1) {
    return undefined;
  }
  const language = normalizeCodeLanguage(annotation.slice(separator + 1) || info[1]);
  return {
    language,
    label: codeLanguageLabel(language, info[1]),
    group: annotation.slice(0, separator),
  };
}

function renderCodeTabGroup(blocks: LeetCodeCodeBlock[], preferredLanguage?: string): string {
  const preferred = normalizeCodeLanguage(preferredLanguage ?? "");
  const activeLanguage = blocks.some((block) => block.language === preferred)
    ? preferred
    : blocks[0].language;
  return `<div class="leetcode-code-tabs" data-code-group="${escapeHtml(blocks[0].group)}">
    <div class="leetcode-code-tab-list" role="tablist" aria-label="代码语言">${blocks.map((block) => (
      `<span class="leetcode-code-tab${block.language === activeLanguage ? " active" : ""}" role="tab" tabindex="${block.language === activeLanguage ? "0" : "-1"}" aria-selected="${block.language === activeLanguage ? "true" : "false"}" data-code-language="${escapeHtml(block.language)}">${escapeHtml(block.label)}</span>`
    )).join("")}</div>
    ${blocks.map((block) => (
      `<div class="leetcode-code-panel${block.language === activeLanguage ? " active" : ""}" role="tabpanel" data-code-language="${escapeHtml(block.language)}"><pre><code class="language-${escapeHtml(block.language)}">${escapeHtml(block.code)}\n</code></pre></div>`
    )).join("")}
  </div>\n`;
}

function normalizeCodeLanguage(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/[\s_-]+/g, "");
  const aliases: Record<string, string> = {
    py: "python3",
    python: "python3",
    python3: "python3",
    js: "javascript",
    javascript: "javascript",
    ts: "typescript",
    typescript: "typescript",
    cplusplus: "cpp",
    "c++": "cpp",
    cpp: "cpp",
    "c#": "csharp",
    csharp: "csharp",
    golang: "golang",
    go: "golang",
  };
  return aliases[normalized] ?? (normalized.replace(/[^a-z0-9]/g, "") || "text");
}

function codeLanguageLabel(language: string, fallback: string): string {
  const labels: Record<string, string> = {
    python3: "Python 3",
    java: "Java",
    csharp: "C#",
    cpp: "C++",
    c: "C",
    golang: "Go",
    javascript: "JavaScript",
    typescript: "TypeScript",
    kotlin: "Kotlin",
    rust: "Rust",
    swift: "Swift",
    php: "PHP",
    ruby: "Ruby",
  };
  return labels[language] ?? fallback;
}
