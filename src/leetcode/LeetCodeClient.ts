import * as https from "node:https";
import type { Difficulty, LeetCodeSite, ProblemStatus, RemoteProblem } from "../models";
import { remoteNoteSummary, type RemoteNote } from "../notes/remoteNotes";
import { officialSolutionUrl } from "./url";

export interface LeetCodeCredentials {
  session: string;
  csrf?: string;
}

export interface QuestionDetails extends RemoteProblem {
  questionId: string;
  codeSnippets: Array<{ lang: string; langSlug: string; code: string }>;
  contentHtml: string;
  solutionHtml?: string;
  solutionCanSee: boolean;
  solutionTitle?: string;
  solutionUrl?: string;
  solutionSource: "official-article" | "legacy";
  hints: string[];
  sampleTestCase: string;
  exampleTestcases: string;
  judgeType: string;
}

export interface JudgeRequest {
  titleSlug: string;
  questionId: string;
  language: string;
  code: string;
}

export interface RunCodeRequest extends JudgeRequest {
  testInput: string;
  judgeType?: string;
}

export interface JudgeResult {
  success: boolean;
  status: string;
  runtime?: string;
  memory?: string;
  input?: string;
  output?: string;
  expected?: string;
  stdout?: string;
  error?: string;
  passed?: number;
  total?: number;
  submissionId?: string;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

interface UserStatusResponse {
  userStatus: {
    isSignedIn: boolean;
    username: string;
    realName?: string | null;
  } | null;
}

interface QuestionResponse {
  question: {
    questionId: string;
    questionFrontendId: string;
    title: string;
    translatedTitle?: string | null;
    titleSlug: string;
    difficulty: Difficulty;
    topicTags: Array<{ name: string; translatedName?: string | null; slug: string }>;
    codeSnippets?: Array<{ lang: string; langSlug: string; code: string }> | null;
    content?: string | null;
    translatedContent?: string | null;
    hints?: string[] | null;
    solution?: { title?: string | null; canSeeDetail: boolean; content?: string | null } | null;
    sampleTestCase?: string | null;
    exampleTestcases?: string | null;
    judgeType?: string | null;
  } | null;
}

interface OfficialSolutionReferenceResponse {
  questionSolutionOfficialArticle: {
    solutionSlug: string;
    solutionTopicId: number;
  } | null;
}

interface SolutionArticleResponse {
  solutionArticle: {
    slug: string;
    status: string;
    title: string;
    content: string;
  } | null;
}

interface QuestionListResponse {
  questionList: {
    totalNum: number;
    data: Array<{
      questionFrontendId: string;
      title: string;
      titleSlug: string;
      difficulty: Difficulty;
      status?: string | null;
    }>;
  };
}

interface CnQuestionListResponse {
  problemsetQuestionList: {
    total: number;
    hasMore: boolean;
    questions: Array<{
      frontendQuestionId: string;
      title: string;
      titleCn?: string | null;
      titleSlug: string;
      difficulty: string;
      status?: string | null;
      topicTags?: Array<{ name: string; nameTranslated?: string | null }>;
    }>;
  };
}

interface QuestionNotesResponse {
  noteOneTargetCommonNote: {
    count: number;
    userNotes: Array<{
      id: string;
      content: string;
      summary: string;
      updatedAt: string;
    }>;
  };
}

interface NoteMutationResponse {
  noteCreateCommonNote?: { ok: boolean; note?: Omit<RemoteNote, "summary"> | null } | null;
  noteUpdateUserNote?: { ok: boolean; note?: Omit<RemoteNote, "summary"> | null } | null;
  noteDeleteUserNote?: { ok: boolean } | null;
}

const USER_STATUS_QUERY = `
  query globalData {
    userStatus {
      isSignedIn
      username
      realName
    }
  }
`;

const QUESTION_QUERY = `
  query questionData($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      questionId
      questionFrontendId
      title
      translatedTitle
      titleSlug
      difficulty
      topicTags { name translatedName slug }
      codeSnippets { lang langSlug code }
      content
      translatedContent
      hints
      solution { title canSeeDetail content }
      sampleTestCase
      exampleTestcases
      judgeType
    }
  }
`;

const OFFICIAL_SOLUTION_REFERENCE_QUERY = `
  query questionSolutionOfficialArticle($questionSlug: String!) {
    questionSolutionOfficialArticle(questionSlug: $questionSlug) {
      solutionSlug
      solutionTopicId
    }
  }
`;

const SOLUTION_ARTICLE_QUERY = `
  query solutionArticle($slug: String!) {
    solutionArticle(slug: $slug) {
      slug
      status
      title
      content
    }
  }
`;

const QUESTION_LIST_QUERY = `
  query problemsetQuestionList(
    $categorySlug: String
    $limit: Int
    $skip: Int
    $filters: QuestionListFilterInput
  ) {
    questionList(
      categorySlug: $categorySlug
      limit: $limit
      skip: $skip
      filters: $filters
    ) {
      totalNum
      data {
        questionFrontendId
        title
        titleSlug
        difficulty
        status
      }
    }
  }
`;

const CN_QUESTION_LIST_QUERY = `
  query problemsetQuestionList(
    $categorySlug: String
    $limit: Int
    $skip: Int
    $filters: QuestionListFilterInput
  ) {
    problemsetQuestionList(
      categorySlug: $categorySlug
      limit: $limit
      skip: $skip
      filters: $filters
    ) {
      total
      hasMore
      questions {
        frontendQuestionId
        title
        titleCn
        titleSlug
        difficulty
        status
        topicTags { name nameTranslated }
      }
    }
  }
`;

const QUESTION_NOTES_QUERY = `
  query noteOneTargetCommonNote(
    $noteType: NoteCommonTypeEnum!
    $targetId: String!
    $limit: Int = 10
    $skip: Int = 0
  ) {
    noteOneTargetCommonNote(
      noteType: $noteType
      targetId: $targetId
      limit: $limit
      skip: $skip
    ) {
      count
      userNotes { id content summary updatedAt }
    }
  }
`;

const CREATE_QUESTION_NOTE_MUTATION = `
  mutation noteCreateCommonNote(
    $content: String!
    $noteType: NoteCommonTypeEnum!
    $targetId: String!
    $summary: String!
  ) {
    noteCreateCommonNote(
      content: $content
      noteType: $noteType
      targetId: $targetId
      summary: $summary
    ) {
      ok
      note { id content updatedAt }
    }
  }
`;

const UPDATE_QUESTION_NOTE_MUTATION = `
  mutation noteUpdateUserNote($content: String!, $noteId: ID!, $summary: String!) {
    noteUpdateUserNote(content: $content, noteId: $noteId, summary: $summary) {
      ok
      note { id content updatedAt }
    }
  }
`;

const DELETE_QUESTION_NOTE_MUTATION = `
  mutation noteDeleteUserNote($noteId: ID!) {
    noteDeleteUserNote(noteId: $noteId) { ok }
  }
`;

export class LeetCodeClient {
  constructor(
    private readonly site: LeetCodeSite,
    private readonly credentials?: LeetCodeCredentials,
  ) {}

  async validateSession(): Promise<string> {
    if (!this.credentials?.session) {
      throw new Error("缺少 LEETCODE_SESSION");
    }
    const data = await this.query<UserStatusResponse>(USER_STATUS_QUERY, {});
    if (!data.userStatus?.isSignedIn || !data.userStatus.username) {
      throw new Error("登录凭证无效或已经过期");
    }
    return data.userStatus.username;
  }

  async getQuestion(titleSlug: string): Promise<QuestionDetails> {
    const data = await this.query<QuestionResponse>(QUESTION_QUERY, { titleSlug });
    const question = data.question;
    if (!question) {
      throw new Error("没有找到这道题目");
    }
    const officialSolution = this.site === "leetcode.cn"
      ? await this.getOfficialSolutionArticle(titleSlug).catch(() => undefined)
      : undefined;
    return {
      site: this.site,
      questionId: question.questionId,
      frontendId: question.questionFrontendId,
      title: this.site === "leetcode.cn" && question.translatedTitle
        ? question.translatedTitle
        : question.title,
      titleSlug: question.titleSlug,
      difficulty: normalizeDifficulty(question.difficulty),
      tags: question.topicTags.map((tag) => (
        this.site === "leetcode.cn" && tag.translatedName ? tag.translatedName : tag.name
      )),
      codeSnippets: question.codeSnippets ?? [],
      contentHtml: this.site === "leetcode.cn" && question.translatedContent
        ? question.translatedContent
        : question.content ?? "",
      solutionHtml: officialSolution?.content ?? question.solution?.content ?? undefined,
      solutionCanSee: officialSolution ? true : question.solution?.canSeeDetail ?? false,
      solutionTitle: officialSolution?.title ?? question.solution?.title ?? undefined,
      solutionUrl: officialSolution?.url,
      solutionSource: officialSolution ? "official-article" : "legacy",
      hints: question.hints ?? [],
      sampleTestCase: question.sampleTestCase ?? "",
      exampleTestcases: question.exampleTestcases ?? question.sampleTestCase ?? "",
      judgeType: question.judgeType ?? "small",
    };
  }

  private async getOfficialSolutionArticle(titleSlug: string): Promise<{
    title: string;
    content: string;
    url: string;
  } | undefined> {
    const referenceData = await this.query<OfficialSolutionReferenceResponse>(
      OFFICIAL_SOLUTION_REFERENCE_QUERY,
      { questionSlug: titleSlug },
    );
    const reference = referenceData.questionSolutionOfficialArticle;
    if (!reference?.solutionSlug || !reference.solutionTopicId) {
      return undefined;
    }
    const articleData = await this.query<SolutionArticleResponse>(SOLUTION_ARTICLE_QUERY, {
      slug: reference.solutionSlug,
    });
    const article = articleData.solutionArticle;
    if (!article?.content || article.status !== "PUBLISHED") {
      return undefined;
    }
    return {
      title: article.title,
      content: article.content,
      url: officialSolutionUrl(
        this.site,
        titleSlug,
        reference.solutionTopicId,
        reference.solutionSlug,
      ),
    };
  }

  async runCode(request: RunCodeRequest): Promise<JudgeResult> {
    this.requireJudgeCredentials();
    const task = await this.postRest<{
      error?: string;
      interpret_id?: string | number;
      interpret_expected_id?: string | number;
    }>(`/problems/${encodeURIComponent(request.titleSlug)}/interpret_solution/`, {
      lang: request.language,
      question_id: request.questionId,
      typed_code: request.code,
      data_input: request.testInput,
      judge_type: request.judgeType ?? "small",
      test_mode: false,
    }, request.titleSlug);
    if (task.error) {
      throw new Error(task.error);
    }
    if (task.interpret_id === undefined) {
      throw new Error("LeetCode 没有返回运行任务编号");
    }
    const [actual, expected] = await Promise.all([
      this.pollJudge(task.interpret_id),
      task.interpret_expected_id === undefined
        ? Promise.resolve(undefined)
        : this.pollJudge(task.interpret_expected_id),
    ]);
    return formatJudgeResult(actual, expected, "run", String(task.interpret_id));
  }

  async submitCode(request: JudgeRequest): Promise<JudgeResult> {
    this.requireJudgeCredentials();
    const task = await this.postRest<{ error?: string; submission_id?: string | number }>(
      `/problems/${encodeURIComponent(request.titleSlug)}/submit/`,
      {
        lang: request.language,
        question_id: request.questionId,
        typed_code: request.code,
        judge_type: "large",
        test_mode: false,
        questionSlug: request.titleSlug,
      },
      request.titleSlug,
    );
    if (task.error) {
      throw new Error(task.error);
    }
    if (task.submission_id === undefined) {
      throw new Error("LeetCode 没有返回提交任务编号");
    }
    const result = await this.pollJudge(task.submission_id);
    return formatJudgeResult(result, undefined, "submit", String(task.submission_id));
  }

  async getQuestionNotes(questionId: string): Promise<RemoteNote[]> {
    this.requireRemoteNotesCredentials(false);
    const notes: RemoteNote[] = [];
    const limit = 10;
    let skip = 0;
    let total = Number.POSITIVE_INFINITY;
    while (skip < total) {
      const data = await this.query<QuestionNotesResponse>(QUESTION_NOTES_QUERY, {
        noteType: "COMMON_QUESTION",
        targetId: questionId,
        limit,
        skip,
      });
      const page = data.noteOneTargetCommonNote;
      total = page.count;
      notes.push(...page.userNotes.map((note) => ({
        id: String(note.id),
        content: note.content ?? "",
        summary: note.summary || remoteNoteSummary(note.content ?? ""),
        updatedAt: note.updatedAt,
      })));
      skip += page.userNotes.length;
      if (page.userNotes.length === 0) {
        break;
      }
    }
    return notes.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async createQuestionNote(questionId: string, content = ""): Promise<RemoteNote> {
    this.requireRemoteNotesCredentials(true);
    const summary = remoteNoteSummary(content);
    const data = await this.query<NoteMutationResponse>(CREATE_QUESTION_NOTE_MUTATION, {
      content,
      noteType: "COMMON_QUESTION",
      targetId: questionId,
      summary,
    });
    const result = data.noteCreateCommonNote;
    if (!result?.ok || !result.note) {
      throw new Error("LeetCode 没有成功创建远程笔记");
    }
    return { ...result.note, id: String(result.note.id), summary };
  }

  async updateQuestionNote(noteId: string, content: string): Promise<RemoteNote> {
    this.requireRemoteNotesCredentials(true);
    const summary = remoteNoteSummary(content);
    const data = await this.query<NoteMutationResponse>(UPDATE_QUESTION_NOTE_MUTATION, {
      content,
      noteId,
      summary,
    });
    const result = data.noteUpdateUserNote;
    if (!result?.ok || !result.note) {
      throw new Error("LeetCode 没有成功保存远程笔记");
    }
    return { ...result.note, id: String(result.note.id), summary };
  }

  async deleteQuestionNote(noteId: string): Promise<void> {
    this.requireRemoteNotesCredentials(true);
    const data = await this.query<NoteMutationResponse>(DELETE_QUESTION_NOTE_MUTATION, { noteId });
    if (!data.noteDeleteUserNote?.ok) {
      throw new Error("LeetCode 没有成功删除远程笔记");
    }
  }

  async getProblemsByStatus(
    filterStatus: "AC" | "TRIED",
    delayMs: number,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<RemoteProblem[]> {
    if (!this.credentials?.session) {
      throw new Error("请先登录 LeetCode");
    }

    const result: RemoteProblem[] = [];
    const limit = 100;
    let skip = 0;
    let total = Number.POSITIVE_INFINITY;

    while (skip < total) {
      const variables = {
        categorySlug: "",
        limit,
        skip,
        filters: { status: this.site === "leetcode.com" && filterStatus === "TRIED" ? "NOT_AC" : filterStatus },
      };
      let loaded = 0;
      if (this.site === "leetcode.cn") {
        const data = await this.query<CnQuestionListResponse>(CN_QUESTION_LIST_QUERY, variables);
        const page = data.problemsetQuestionList;
        total = page.total;
        loaded = page.questions.length;
        for (const question of page.questions) {
          result.push({
            site: this.site,
            frontendId: question.frontendQuestionId,
            title: question.titleCn || question.title,
            titleSlug: question.titleSlug,
            difficulty: normalizeDifficulty(question.difficulty),
            status: filterStatus,
            tags: (question.topicTags ?? []).map((tag) => tag.nameTranslated || tag.name),
          });
        }
      } else {
        const data = await this.query<QuestionListResponse>(QUESTION_LIST_QUERY, variables);
        const page = data.questionList;
        total = page.totalNum;
        loaded = page.data.length;
        for (const question of page.data) {
          result.push({
            site: this.site,
            frontendId: question.questionFrontendId,
            title: question.title,
            titleSlug: question.titleSlug,
            difficulty: normalizeDifficulty(question.difficulty),
            status: filterStatus,
            tags: [],
          });
        }
      }
      skip += loaded;
      onProgress?.(Math.min(skip, total), total);
      if (loaded === 0 || skip >= total) {
        break;
      }
      await delay(delayMs);
    }
    return result;
  }

  private async query<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const body = JSON.stringify({ query, variables });
    const response = await requestJson<GraphQLResponse<T>>(
      `https://${this.site}/graphql/`,
      "POST",
      this.headers(body),
      body,
    );
    if (response.errors?.length) {
      throw new Error(response.errors.map((error) => error.message).join("; "));
    }
    if (!response.data) {
      throw new Error("LeetCode 返回了空数据");
    }
    return response.data;
  }

  private async postRest<T>(path: string, payload: Record<string, unknown>, titleSlug: string): Promise<T> {
    const body = JSON.stringify(payload);
    return requestJson<T>(
      `https://${this.site}${path}`,
      "POST",
      this.headers(body, titleSlug),
      body,
    );
  }

  private async pollJudge(id: string | number): Promise<Record<string, unknown>> {
    for (let attempt = 0; attempt < 90; attempt += 1) {
      const result = await requestJson<Record<string, unknown>>(
        `https://${this.site}/submissions/detail/${encodeURIComponent(String(id))}/check/`,
        "GET",
        this.headers(undefined),
      );
      if (result.state === "SUCCESS") {
        return result;
      }
      if (typeof result.error === "string" && result.error) {
        throw new Error(result.error);
      }
      await delay(attempt < 5 ? 500 : 1000);
    }
    throw new Error("LeetCode 判题超时，请稍后查看提交记录");
  }

  private requireJudgeCredentials(): void {
    if (!this.credentials?.session) {
      throw new Error("运行和提交需要先登录 LeetCode");
    }
    if (!this.credentials.csrf) {
      throw new Error("运行和提交需要 csrftoken，请重新执行“LeetShelf: 登录 LeetCode”并填写 csrftoken");
    }
  }

  private requireRemoteNotesCredentials(write: boolean): void {
    if (this.site !== "leetcode.cn") {
      throw new Error("LeetCode 英文站目前不提供中文站的远程笔记接口");
    }
    if (!this.credentials?.session) {
      throw new Error("远程笔记需要先登录 LeetCode");
    }
    if (write && !this.credentials.csrf) {
      throw new Error("保存远程笔记需要 csrftoken，请重新执行“LeetShelf: 登录 LeetCode”并填写 csrftoken");
    }
  }

  private headers(body?: string, titleSlug?: string): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "User-Agent": "LeetShelf-VSCode/0.3",
      "Referer": titleSlug
        ? `https://${this.site}/problems/${encodeURIComponent(titleSlug)}/`
        : `https://${this.site}/`,
      "Origin": `https://${this.site}`,
    };
    if (body !== undefined) {
      headers["Content-Length"] = String(Buffer.byteLength(body));
    }
    if (this.credentials?.session) {
      const cookies = [`LEETCODE_SESSION=${this.credentials.session}`];
      if (this.credentials.csrf) {
        cookies.push(`csrftoken=${this.credentials.csrf}`);
        headers["X-CSRFToken"] = this.credentials.csrf;
      }
      headers.Cookie = cookies.join("; ");
    }
    return headers;
  }
}

function requestJson<T>(
  url: string,
  method: "GET" | "POST",
  headers: Record<string, string>,
  body?: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = https.request(url, { method, headers, timeout: 30_000 }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
          const hint = response.statusCode === 401 || response.statusCode === 403
            ? "登录已过期、CSRF 凭证缺失，或请求被 LeetCode 拒绝"
            : response.statusCode === 429
              ? "请求过于频繁，请稍后重试"
              : `LeetCode 请求失败 (${response.statusCode ?? "unknown"})`;
          reject(new Error(hint));
          return;
        }
        try {
          resolve(JSON.parse(text) as T);
        } catch {
          reject(new Error("无法解析 LeetCode 返回的数据"));
        }
      });
    });
    request.on("timeout", () => request.destroy(new Error("LeetCode 请求超时")));
    request.on("error", reject);
    if (body !== undefined) {
      request.write(body);
    }
    request.end();
  });
}

export function formatJudgeResult(
  actual: Record<string, unknown>,
  expectedResult: Record<string, unknown> | undefined,
  mode: "run" | "submit",
  id: string,
): JudgeResult {
  const statusCode = numberValue(actual.status_code);
  const outputValue = actual.code_answer ?? actual.code_output;
  const expectedValue = expectedResult?.code_answer
    ?? expectedResult?.code_output
    ?? actual.expected_output;
  const output = displayValue(outputValue);
  const expected = displayValue(expectedValue);
  const comparable = mode === "run" && output !== undefined && expected !== undefined;
  const serverSuccess = actual.run_success !== false && statusCode === 10;
  const success = serverSuccess && (!comparable || normalizeOutput(output) === normalizeOutput(expected));
  const error = firstText(
    actual.full_compile_error,
    actual.compile_error,
    actual.runtime_error,
    actual.internal_error,
  );
  return {
    success,
    status: success
      ? "Accepted"
      : comparable && serverSuccess
        ? "Wrong Answer"
        : textValue(actual.status_msg) ?? statusName(statusCode) ?? "执行失败",
    runtime: textValue(actual.status_runtime ?? actual.runtime),
    memory: textValue(actual.status_memory ?? actual.memory),
    input: displayValue(actual.input ?? actual.last_testcase),
    output,
    expected,
    stdout: displayValue(actual.std_output),
    error,
    passed: numberValue(actual.total_correct),
    total: numberValue(actual.total_testcases),
    submissionId: id,
  };
}

function displayValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => displayValue(item) ?? "").join("\n");
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function firstText(...values: unknown[]): string | undefined {
  for (const value of values) {
    const text = displayValue(value);
    if (text) return text;
  }
  return undefined;
}

function normalizeOutput(value: string): string {
  return value.replace(/\r\n/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
}

function statusName(code: number | undefined): string | undefined {
  return {
    10: "Accepted",
    11: "Wrong Answer",
    12: "Memory Limit Exceeded",
    13: "Output Limit Exceeded",
    14: "Time Limit Exceeded",
    15: "Runtime Error",
    20: "Compile Error",
    21: "Unknown Error",
  }[code ?? -1];
}

function normalizeDifficulty(value: string): Difficulty {
  const normalized = value.toLowerCase();
  if (normalized === "easy") return "Easy";
  if (normalized === "medium") return "Medium";
  if (normalized === "hard") return "Hard";
  return "Unknown";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
