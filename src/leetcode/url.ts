import type { LeetCodeSite } from "../models";

export interface ParsedProblemUrl {
  site: LeetCodeSite;
  titleSlug: string;
}

export function parseProblemUrl(value: string): ParsedProblemUrl | undefined {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return undefined;
  }

  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  if (hostname !== "leetcode.com" && hostname !== "leetcode.cn") {
    return undefined;
  }

  const match = url.pathname.match(/^\/problems\/([^/]+)/);
  if (!match?.[1]) {
    return undefined;
  }
  return { site: hostname, titleSlug: decodeURIComponent(match[1]) };
}

export function problemUrl(site: LeetCodeSite, titleSlug: string): string {
  return `https://${site}/problems/${encodeURIComponent(titleSlug)}/`;
}

export function officialSolutionUrl(
  site: LeetCodeSite,
  titleSlug: string,
  topicId: number,
  solutionSlug: string,
): string {
  return `https://${site}/problems/${encodeURIComponent(titleSlug)}/solutions/${topicId}/${encodeURIComponent(solutionSlug)}/`;
}
