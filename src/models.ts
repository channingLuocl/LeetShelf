export type LeetCodeSite = "leetcode.com" | "leetcode.cn";

export type Difficulty = "Easy" | "Medium" | "Hard" | "Unknown";

export type ProblemStatus = "NOT_STARTED" | "TRIED" | "AC";

export interface ProblemContentCache {
  questionId?: string;
  codeSnippets?: Array<{ lang: string; langSlug: string; code: string }>;
  contentHtml: string;
  solutionHtml?: string;
  solutionCanSee: boolean;
  solutionTitle?: string;
  solutionUrl?: string;
  solutionSource?: "official-article" | "legacy";
  hints: string[];
  sampleTestCase?: string;
  exampleTestcases?: string;
  judgeType?: string;
  cachedAt: number;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
  createdAt: number;
}

export interface Problem {
  id: string;
  site: LeetCodeSite;
  frontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  status: ProblemStatus;
  tags: string[];
  folderIds: string[];
  note: string;
  solutionFiles: string[];
  selectedLanguage?: string;
  contentCache?: ProblemContentCache;
  updatedAt: number;
}

export interface AccountInfo {
  site: LeetCodeSite;
  username: string;
  lastSyncAt?: number;
}

export interface LeetShelfData {
  version: 1;
  folders: Folder[];
  problems: Record<string, Problem>;
  accounts: Partial<Record<LeetCodeSite, AccountInfo>>;
}

export interface RemoteProblem {
  site: LeetCodeSite;
  frontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  status?: ProblemStatus;
  tags: string[];
}

export function problemKey(site: LeetCodeSite, titleSlug: string): string {
  return `${site}:${titleSlug}`;
}
