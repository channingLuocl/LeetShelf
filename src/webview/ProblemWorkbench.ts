import { randomBytes } from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import type { Problem, ProblemContentCache } from "../models";
import type { AuthService } from "../leetcode/AuthService";
import { LeetCodeClient } from "../leetcode/LeetCodeClient";
import { problemUrl } from "../leetcode/url";
import type { RemoteNote } from "../notes/remoteNotes";
import type { SolutionService } from "../solutions/SolutionService";
import { languageFromFile, normalizeLanguage, SUPPORTED_LANGUAGES } from "../solutions/languages";
import type { Repository } from "../storage/Repository";
import { escapeHtml, renderLeetCodeRichText, sanitizeLeetCodeHtml } from "./html";

interface WorkbenchPanel {
  panel: vscode.WebviewPanel;
  problemId: string;
  judgeBusy: boolean;
  remoteNotes: WorkbenchNote[];
  selectedRemoteNoteId?: string;
  notesLoading: boolean;
  notesError?: string;
  noteSaveQueue: Promise<void>;
  draftReplacements: Map<string, string>;
}

interface WorkbenchNote extends RemoteNote {
  isDraft?: boolean;
}

type WorkbenchMessage =
  | { type: "openSolution" }
  | { type: "openFile"; index: number }
  | { type: "deleteFile"; index: number }
  | { type: "formatSolution" }
  | { type: "resetSolution" }
  | { type: "openBrowser" }
  | { type: "openOfficialSolution" }
  | { type: "refresh" }
  | { type: "refreshRemoteNotes" }
  | { type: "selectRemoteNote"; noteId: string }
  | { type: "createRemoteNote" }
  | { type: "saveRemoteNote"; noteId: string; content: string }
  | { type: "deleteRemoteNote"; noteId: string }
  | { type: "renderRemoteNotePreview"; content: string }
  | { type: "selectLanguage"; language: string }
  | { type: "runCode"; testInput: string }
  | { type: "submitCode" };

const CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export class ProblemWorkbench implements vscode.Disposable {
  private readonly panels = new Map<string, WorkbenchPanel>();

  constructor(
    private readonly repository: Repository,
    private readonly auth: AuthService,
    private readonly solutions: SolutionService,
    private readonly onProblemChanged: () => void,
  ) {}

  async show(problem: Problem): Promise<void> {
    const existing = this.panels.get(problem.id);
    if (existing) {
      existing.panel.reveal(vscode.ViewColumn.One, true);
      await this.loadContent(existing, false);
      await existing.noteSaveQueue;
      await this.loadRemoteNotes(existing);
      await this.openExistingSolutionInRight(problem);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "leetshelf.problemWorkbench",
      `${problem.frontendId}. ${problem.title}`,
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    const entry: WorkbenchPanel = {
      panel,
      problemId: problem.id,
      judgeBusy: false,
      remoteNotes: [],
      notesLoading: true,
      noteSaveQueue: Promise.resolve(),
      draftReplacements: new Map(),
    };
    this.panels.set(problem.id, entry);
    panel.webview.html = this.render(problem, !problem.contentCache);

    panel.onDidDispose(() => this.panels.delete(problem.id));
    panel.webview.onDidReceiveMessage(async (message: WorkbenchMessage) => {
      try {
        await this.handleMessage(entry, message);
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        vscode.window.showErrorMessage(`LeetShelf：${text}`);
      }
    });

    await this.loadContent(entry, false);
    await this.loadRemoteNotes(entry);
    await this.openExistingSolutionInRight(this.repository.getProblem(problem.id) ?? problem);
  }

  dispose(): void {
    for (const entry of this.panels.values()) {
      entry.panel.dispose();
    }
    this.panels.clear();
  }

  refreshProblem(problemId: string): void {
    const entry = this.panels.get(problemId);
    const problem = this.repository.getProblem(problemId);
    if (entry && problem) {
      entry.panel.webview.html = this.render(problem);
    }
  }

  private async handleMessage(entry: WorkbenchPanel, message: WorkbenchMessage): Promise<void> {
    const problem = this.repository.getProblem(entry.problemId);
    if (!problem) {
      throw new Error("题目已不存在");
    }
    if (message.type === "saveRemoteNote") {
      const note = entry.remoteNotes.find((item) => item.id === message.noteId);
      if (note) {
        note.content = message.content;
      }
      const task = entry.noteSaveQueue
        .catch(() => undefined)
        .then(() => this.saveRemoteNote(entry, problem, message.noteId, message.content));
      entry.noteSaveQueue = task.catch(() => undefined);
      await task;
      return;
    }
    await entry.noteSaveQueue;
    if (message.type === "renderRemoteNotePreview") {
      await entry.panel.webview.postMessage({
        type: "remoteNotePreview",
        html: renderLeetCodeRichText(message.content, problem.site),
      });
      return;
    }
    if (message.type === "refreshRemoteNotes") {
      await this.loadRemoteNotes(entry);
      return;
    }
    if (message.type === "selectRemoteNote") {
      if (entry.remoteNotes.some((note) => note.id === message.noteId)) {
        entry.selectedRemoteNoteId = message.noteId;
        entry.panel.webview.html = this.render(problem);
      }
      return;
    }
    if (message.type === "createRemoteNote") {
      this.createRemoteNoteDraft(entry, problem);
      return;
    }
    if (message.type === "deleteRemoteNote") {
      await this.deleteRemoteNote(entry, problem, message.noteId);
      return;
    }
    if (message.type === "openSolution") {
      const language = normalizeLanguage(problem.selectedLanguage ?? this.solutions.getDefaultLanguage());
      await this.solutions.create(problem, await this.auth.getCredentials(problem.site), language);
      this.onProblemChanged();
      entry.panel.webview.html = this.render(this.repository.getProblem(problem.id) ?? problem);
      return;
    }
    if (message.type === "openFile") {
      const filePath = problem.solutionFiles[message.index];
      if (!filePath) {
        throw new Error("解法文件不存在");
      }
      const language = languageFromFile(filePath);
      if (language) {
        await this.repository.updateSelectedLanguage(problem.id, language);
      }
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
      await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Two, preview: false });
      entry.panel.webview.html = this.render(this.repository.getProblem(problem.id) ?? problem);
      return;
    }
    if (message.type === "deleteFile") {
      await this.deleteSolutionFile(entry, problem, message.index);
      return;
    }
    if (message.type === "formatSolution") {
      const language = normalizeLanguage(problem.selectedLanguage ?? this.solutions.getDefaultLanguage());
      await this.solutions.format(problem, language);
      return;
    }
    if (message.type === "resetSolution") {
      const language = normalizeLanguage(problem.selectedLanguage ?? this.solutions.getDefaultLanguage());
      const restored = await this.solutions.restoreDefaultTemplate(
        problem,
        await this.auth.getCredentials(problem.site),
        language,
      );
      if (restored) {
        this.onProblemChanged();
        entry.panel.webview.html = this.render(this.repository.getProblem(problem.id) ?? problem);
      }
      return;
    }
    if (message.type === "openBrowser") {
      await vscode.env.openExternal(vscode.Uri.parse(problemUrl(problem.site, problem.titleSlug)));
      return;
    }
    if (message.type === "openOfficialSolution") {
      const url = problem.contentCache?.solutionUrl;
      if (!url) {
        throw new Error("当前题解没有可打开的官方文章链接");
      }
      await vscode.env.openExternal(vscode.Uri.parse(url));
      return;
    }
    if (message.type === "refresh") {
      await this.loadContent(entry, true);
      return;
    }
    if (message.type === "selectLanguage") {
      const language = normalizeLanguage(message.language);
      await this.repository.updateSelectedLanguage(problem.id, language);
      const updated = this.repository.getProblem(problem.id)!;
      await this.solutions.create(updated, await this.auth.getCredentials(problem.site), language);
      this.onProblemChanged();
      entry.panel.webview.html = this.render(this.repository.getProblem(problem.id) ?? updated);
      return;
    }
    if (message.type === "runCode") {
      await this.judge(entry, "run", message.testInput);
      return;
    }
    if (message.type === "submitCode") {
      await this.judge(entry, "submit");
    }
  }

  private async openExistingSolutionInRight(problem: Problem): Promise<void> {
    const language = normalizeLanguage(problem.selectedLanguage ?? this.solutions.getDefaultLanguage());
    const source = await this.solutions.getSource(problem, language);
    if (source) {
      const document = await vscode.workspace.openTextDocument(source.uri);
      await vscode.window.showTextDocument(document, {
        viewColumn: vscode.ViewColumn.Two,
        preview: false,
        preserveFocus: false,
      });
    }
  }

  private async loadRemoteNotes(entry: WorkbenchPanel): Promise<void> {
    const problem = this.repository.getProblem(entry.problemId);
    if (!problem) {
      return;
    }
    entry.notesLoading = true;
    entry.notesError = undefined;
    entry.panel.webview.html = this.render(problem);
    if (problem.site !== "leetcode.cn") {
      entry.notesLoading = false;
      entry.notesError = "LeetCode 英文站目前没有中文站使用的远程笔记接口";
      entry.panel.webview.html = this.render(problem);
      return;
    }
    const questionId = problem.contentCache?.questionId;
    if (!questionId) {
      entry.notesLoading = false;
      entry.notesError = "缺少题目编号，请先刷新题目内容";
      entry.panel.webview.html = this.render(problem);
      return;
    }
    try {
      const credentials = await this.auth.getCredentials(problem.site);
      entry.remoteNotes = await new LeetCodeClient(problem.site, credentials).getQuestionNotes(questionId);
      if (!entry.remoteNotes.some((note) => note.id === entry.selectedRemoteNoteId)) {
        entry.selectedRemoteNoteId = entry.remoteNotes[0]?.id;
      }
    } catch (error) {
      entry.notesError = error instanceof Error ? error.message : String(error);
    } finally {
      entry.notesLoading = false;
      entry.panel.webview.html = this.render(problem);
    }
  }

  private createRemoteNoteDraft(entry: WorkbenchPanel, problem: Problem): void {
    if (problem.site !== "leetcode.cn") {
      throw new Error("LeetCode 英文站目前不支持远程笔记同步");
    }
    const draft: WorkbenchNote = {
      id: `draft:${randomBytes(8).toString("hex")}`,
      content: "",
      summary: "新建笔记",
      updatedAt: new Date().toISOString(),
      isDraft: true,
    };
    entry.remoteNotes = [draft, ...entry.remoteNotes];
    entry.selectedRemoteNoteId = draft.id;
    entry.notesError = undefined;
    entry.panel.webview.html = this.render(problem);
  }

  private async saveRemoteNote(
    entry: WorkbenchPanel,
    problem: Problem,
    requestedNoteId: string,
    content: string,
  ): Promise<void> {
    const questionId = problem.contentCache?.questionId;
    if (!questionId) {
      throw new Error("缺少题目编号，请先刷新题目内容");
    }
    const replacementId = entry.draftReplacements.get(requestedNoteId);
    const noteId = replacementId ?? requestedNoteId;
    const note = entry.remoteNotes.find((item) => item.id === noteId);
    if (!note && !requestedNoteId.startsWith("draft:")) {
      throw new Error("要保存的远程笔记已不存在，请刷新笔记列表");
    }
    try {
      const credentials = await this.auth.getCredentials(problem.site);
      const client = new LeetCodeClient(problem.site, credentials);
      const shouldCreate = !replacementId && (note?.isDraft || requestedNoteId.startsWith("draft:"));
      const saved = shouldCreate
        ? await client.createQuestionNote(questionId, content)
        : await client.updateQuestionNote(noteId, content);
      if (shouldCreate && requestedNoteId.startsWith("draft:")) {
        entry.draftReplacements.set(requestedNoteId, saved.id);
      }
      const replacedId = note?.id ?? requestedNoteId;
      const index = entry.remoteNotes.findIndex((item) => item.id === replacedId);
      if (index >= 0) {
        entry.remoteNotes[index] = saved;
      } else {
        const existingIndex = entry.remoteNotes.findIndex((item) => item.id === saved.id);
        if (existingIndex >= 0) {
          entry.remoteNotes[existingIndex] = saved;
        }
      }
      if (entry.selectedRemoteNoteId === requestedNoteId || entry.selectedRemoteNoteId === replacedId) {
        entry.selectedRemoteNoteId = saved.id;
      }
      await entry.panel.webview.postMessage({
        type: "remoteNoteSaved",
        noteId: requestedNoteId,
        savedNoteId: saved.id,
        savedAt: saved.updatedAt,
        summary: saved.summary,
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      await entry.panel.webview.postMessage({ type: "remoteNoteError", noteId: requestedNoteId, error: text });
      throw error;
    }
  }

  private async deleteRemoteNote(
    entry: WorkbenchPanel,
    problem: Problem,
    requestedNoteId: string,
  ): Promise<void> {
    const noteId = entry.draftReplacements.get(requestedNoteId) ?? requestedNoteId;
    const note = entry.remoteNotes.find((item) => item.id === noteId)
      ?? entry.remoteNotes.find((item) => item.id === requestedNoteId);
    if (!note) {
      throw new Error("远程笔记已不存在");
    }
    if (!note.isDraft) {
      const choice = await vscode.window.showWarningMessage(
        `删除 LeetCode 远程笔记“${note.summary}”？`,
        { modal: true, detail: "删除会立即同步到 LeetCode，且无法从 LeetShelf 恢复。" },
        "删除远程笔记",
      );
      if (choice !== "删除远程笔记") {
        return;
      }
      const credentials = await this.auth.getCredentials(problem.site);
      await new LeetCodeClient(problem.site, credentials).deleteQuestionNote(note.id);
    }
    entry.remoteNotes = entry.remoteNotes.filter((item) => item.id !== note.id);
    entry.draftReplacements.delete(requestedNoteId);
    if (entry.selectedRemoteNoteId === note.id || entry.selectedRemoteNoteId === requestedNoteId) {
      entry.selectedRemoteNoteId = entry.remoteNotes[0]?.id;
    }
    entry.panel.webview.html = this.render(problem);
  }

  private async deleteSolutionFile(
    entry: WorkbenchPanel,
    problem: Problem,
    index: number,
  ): Promise<void> {
    const filePath = problem.solutionFiles[index];
    if (!filePath) {
      throw new Error("解法文件记录不存在");
    }
    const uri = vscode.Uri.file(filePath);
    let fileExists = true;
    try {
      await vscode.workspace.fs.stat(uri);
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") {
        fileExists = false;
      } else {
        throw error;
      }
    }

    const action = fileExists ? "移到废纸篓" : "移除失效记录";
    const hasUnsavedChanges = vscode.workspace.textDocuments.some(
      (document) => document.uri.fsPath === filePath && document.isDirty,
    );
    const choice = await vscode.window.showWarningMessage(
      fileExists ? `删除解法文件“${path.basename(filePath)}”？` : `解法文件“${path.basename(filePath)}”已不存在，是否清理这条记录？`,
      {
        modal: true,
        detail: fileExists
          ? `${filePath}\n${hasUnsavedChanges ? "此文件有未保存修改，未保存的内容无法从废纸篓恢复。" : "文件会被移到系统废纸篓，可以恢复。"}`
          : filePath,
      },
      action,
    );
    if (choice !== action) {
      return;
    }

    if (fileExists) {
      try {
        await vscode.workspace.fs.delete(uri, { recursive: false, useTrash: true });
      } catch (error) {
        if (!(error instanceof vscode.FileSystemError && error.code === "FileNotFound")) {
          throw error;
        }
      }
    }
    await this.repository.removeSolutionFile(problem.id, filePath);
    this.onProblemChanged();
    const updated = this.repository.getProblem(problem.id) ?? problem;
    entry.panel.webview.html = this.render(updated);
    vscode.window.showInformationMessage(
      fileExists ? `已将 ${path.basename(filePath)} 移到废纸篓` : "已清理失效的解法文件记录",
    );
  }

  private async judge(entry: WorkbenchPanel, mode: "run" | "submit", testInput?: string): Promise<void> {
    if (entry.judgeBusy) {
      return;
    }
    entry.judgeBusy = true;
    await entry.panel.webview.postMessage({ type: "judgeStarted", mode });
    try {
      const problem = this.repository.getProblem(entry.problemId);
      if (!problem) {
        throw new Error("题目已不存在");
      }
      const selectedLanguage = normalizeLanguage(problem.selectedLanguage ?? this.solutions.getDefaultLanguage());
      const source = await this.solutions.getSource(problem, selectedLanguage);
      if (!source) {
        throw new Error("没有找到可运行的本地解法，请先点击“打开 / 创建本地解法”");
      }
      const cache = problem.contentCache;
      if (!cache?.questionId) {
        throw new Error("缺少判题信息，请先点击“刷新内容”");
      }
      const credentials = await this.auth.getCredentials(problem.site);
      const client = new LeetCodeClient(problem.site, credentials);
      const result = mode === "run"
        ? await client.runCode({
            titleSlug: problem.titleSlug,
            questionId: cache.questionId,
            language: source.language,
            code: source.code,
            testInput: testInput?.trim() || cache.sampleTestCase || cache.exampleTestcases || "",
            judgeType: cache.judgeType,
          })
        : await client.submitCode({
            titleSlug: problem.titleSlug,
            questionId: cache.questionId,
            language: source.language,
            code: source.code,
          });
      if (mode === "submit") {
        await this.repository.updateStatus(problem.id, result.success ? "AC" : "TRIED");
        this.onProblemChanged();
      }
      await entry.panel.webview.postMessage({ type: "judgeResult", mode, result });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      await entry.panel.webview.postMessage({ type: "judgeError", mode, error: text });
    } finally {
      entry.judgeBusy = false;
    }
  }

  private async loadContent(entry: WorkbenchPanel, force: boolean): Promise<void> {
    const problem = this.repository.getProblem(entry.problemId);
    if (!problem) {
      return;
    }
    const solutionCacheIsCurrent = problem.site !== "leetcode.cn"
      || problem.contentCache?.solutionSource !== undefined;
    const fresh = problem.contentCache?.questionId
      && solutionCacheIsCurrent
      && Date.now() - problem.contentCache.cachedAt < CACHE_MAX_AGE_MS;
    if (!force && fresh) {
      return;
    }
    entry.panel.webview.html = this.render(problem, true);
    try {
      const credentials = await this.auth.getCredentials(problem.site);
      const details = await new LeetCodeClient(problem.site, credentials).getQuestion(problem.titleSlug);
      const cache: ProblemContentCache = {
        questionId: details.questionId,
        codeSnippets: details.codeSnippets,
        contentHtml: details.contentHtml,
        solutionHtml: details.solutionHtml,
        solutionCanSee: details.solutionCanSee,
        solutionTitle: details.solutionTitle,
        solutionUrl: details.solutionUrl,
        solutionSource: details.solutionSource,
        hints: details.hints,
        sampleTestCase: details.sampleTestCase,
        exampleTestcases: details.exampleTestcases,
        judgeType: details.judgeType,
        cachedAt: Date.now(),
      };
      await this.repository.updateProblemContent(problem.id, cache, details);
      const updated = this.repository.getProblem(problem.id)!;
      entry.panel.title = `${updated.frontendId}. ${updated.title}`;
      entry.panel.webview.html = this.render(updated);
      this.onProblemChanged();
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      entry.panel.webview.html = this.render(problem, false, text);
    }
  }

  private render(problem: Problem, loading = false, error?: string): string {
    const nonce = randomBytes(16).toString("hex");
    const cache = problem.contentCache;
    const selectedLanguage = normalizeLanguage(problem.selectedLanguage ?? this.solutions.getDefaultLanguage());
    const hasSelectedSolution = problem.solutionFiles.some(
      (file) => languageFromFile(file) === selectedLanguage,
    );
    const content = cache?.contentHtml
      ? sanitizeLeetCodeHtml(cache.contentHtml, problem.site)
      : emptyState("还没有缓存题目正文。连接网络后点击“刷新内容”。");
    const solutionBody = cache?.solutionHtml
      ? renderLeetCodeRichText(cache.solutionHtml, problem.site, {
          solutionUrl: cache.solutionUrl,
          preferredLanguage: selectedLanguage,
        })
      : emptyState(cache?.solutionCanSee === false
        ? "这道题的官方题解当前不可见，可能需要登录或会员权限。你仍可以在笔记中保存自己的题解。"
        : "暂未获取到官方题解。");
    const solutionSource = cache?.solutionSource === "official-article"
      ? `<div class="solution-source">
          <span>来源：LeetCode 官方题解文章${cache.solutionTitle ? ` · ${escapeHtml(cache.solutionTitle)}` : ""}</span>
          <button data-action="openOfficialSolution">浏览器查看原文</button>
        </div>`
      : cache?.solutionSource === "legacy"
        ? `<div class="solution-source legacy"><span>来源：LeetCode 旧版内置题解（未找到新版官方文章时的回退内容）</span></div>`
        : "";
    const solution = `${solutionSource}${solutionBody}`;
    const hints = cache?.hints.length
      ? `<details class="hints"><summary>提示（${cache.hints.length}）</summary><ol>${cache.hints
          .map((hint) => `<li>${sanitizeLeetCodeHtml(hint, problem.site)}</li>`)
          .join("")}</ol></details>`
      : "";
    const fileNameCounts = new Map<string, number>();
    for (const file of problem.solutionFiles) {
      const name = path.basename(file);
      fileNameCounts.set(name, (fileNameCounts.get(name) ?? 0) + 1);
    }
    const files = problem.solutionFiles.length
      ? problem.solutionFiles.map((file, index) => {
          const name = path.basename(file);
          const location = path.basename(path.dirname(path.dirname(file)));
          const label = (fileNameCounts.get(name) ?? 0) > 1 ? `${name} · ${location}` : name;
          const escapedPath = escapeHtml(file);
          return `<span class="file-entry">
            <button class="file${languageFromFile(file) === selectedLanguage ? " selected" : ""}" data-action="openFile" data-index="${index}" title="${escapedPath}">&lt;/&gt; ${escapeHtml(label)}</button>
            <button class="delete-file" data-action="deleteFile" data-index="${index}" title="删除 ${escapedPath}" aria-label="删除 ${escapeHtml(name)}">×</button>
          </span>`;
        }).join("")
      : `<span class="muted">还没有本地解法文件</span>`;
    const defaultTestInput = cache?.exampleTestcases || cache?.sampleTestCase || "";
    const languageOptions = SUPPORTED_LANGUAGES.map((language) => (
      `<option value="${language.id}"${language.id === selectedLanguage ? " selected" : ""}>${escapeHtml(language.label)}</option>`
    )).join("");
    const remoteNotes = this.renderRemoteNotes(problem);

    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <title>${escapeHtml(problem.title)}</title>
  <style>${styles()}</style>
</head>
<body>
  <header>
    <div class="heading">
      <h1>${escapeHtml(problem.frontendId)}. ${escapeHtml(problem.title)}</h1>
      <div class="meta">
        <span class="pill ${problem.difficulty.toLowerCase()}">${difficultyLabel(problem.difficulty)}</span>
        <span class="pill">${statusLabel(problem.status)}</span>
        <span>${escapeHtml(problem.site)}</span>
      </div>
      <div class="tags">${problem.tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join("")}</div>
    </div>
    <div class="actions">
      <label class="language-picker">
        <span>语言</span>
        <select id="language-select">${languageOptions}</select>
      </label>
      <button class="primary" data-action="openSolution">打开 / 创建本地解法</button>
      <button data-action="formatSolution"${hasSelectedSolution ? "" : " disabled"} title="使用 VS Code 格式化当前语言解法">格式化代码</button>
      <button data-action="resetSolution" title="用 LeetCode 当前语言的默认代码覆盖本地解法">还原默认模板</button>
      <button data-action="openBrowser">浏览器打开</button>
      <button data-action="refresh">刷新内容</button>
    </div>
  </header>

  <div class="solution-files">${files}</div>
  ${loading ? `<div class="banner loading">正在从 LeetCode 更新内容…</div>` : ""}
  ${error ? `<div class="banner error">更新失败：${escapeHtml(error)}。正在显示本地缓存。</div>` : ""}

  <nav class="tabs">
    <button class="tab active" data-tab="problem">题目</button>
    <button class="tab" data-tab="solution">官方题解</button>
    <button class="tab" data-tab="notes">远程笔记</button>
  </nav>

  <section class="judge-box">
    <div class="judge-heading">
      <div>
        <strong>测试与提交</strong>
        <span class="muted">使用右侧当前解法文件</span>
      </div>
      <div class="judge-actions">
        <button class="judge-button" data-action="runCode">▶ 运行样例</button>
        <button class="judge-button submit" data-action="submitCode">提交</button>
      </div>
    </div>
    <label for="test-input">测试用例</label>
    <textarea id="test-input" class="test-input" spellcheck="false" placeholder="每个参数占一行">${escapeHtml(defaultTestInput)}</textarea>
    <div id="judge-result" class="judge-result muted">运行或提交后，结果会显示在这里。</div>
  </section>

  <main>
    <section id="problem" class="page active content">${content}${hints}</section>
    <section id="solution" class="page content">${solution}</section>
    <section id="notes" class="page notes">${remoteNotes}</section>
  </main>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const priorState = vscode.getState() || {};
    const updateState = (patch) => vscode.setState({ ...vscode.getState(), ...patch });
    const activateTab = (tabId) => {
      const tab = document.querySelector('[data-tab="' + tabId + '"]');
      const page = document.getElementById(tabId);
      if (!tab || !page) return;
      document.querySelectorAll('.tab').forEach((item) => item.classList.remove('active'));
      document.querySelectorAll('.page').forEach((item) => item.classList.remove('active'));
      tab.classList.add('active');
      page.classList.add('active');
    };
    for (const tab of document.querySelectorAll('[data-tab]')) {
      tab.addEventListener('click', () => {
        activateTab(tab.dataset.tab);
        updateState({ activeTab: tab.dataset.tab });
      });
    }
    activateTab(typeof priorState.activeTab === 'string' ? priorState.activeTab : 'problem');
    const note = document.getElementById('remote-note');
    const notePreview = document.getElementById('remote-note-preview');
    const status = document.getElementById('save-status');
    const testInput = document.getElementById('test-input');
    const languageSelect = document.getElementById('language-select');
    let noteDirty = false;
    let noteTimer;
    const saveRemoteNote = () => {
      if (!note || !noteDirty) return;
      noteDirty = false;
      if (status) status.textContent = '正在同步到 LeetCode…';
      vscode.postMessage({ type: 'saveRemoteNote', noteId: note.dataset.noteId, content: note.value });
    };
    const setNoteMode = (mode) => {
      if (!note || !notePreview) return;
      const editing = mode === 'edit';
      note.hidden = !editing;
      notePreview.hidden = editing;
      document.querySelectorAll('[data-note-mode]').forEach((button) => {
        button.classList.toggle('active', button.dataset.noteMode === mode);
      });
      updateState({ noteMode: mode });
      if (editing) note.focus();
    };
    for (const button of document.querySelectorAll('[data-note-mode]')) {
      button.addEventListener('click', () => {
        const mode = button.dataset.noteMode;
        if (mode === 'preview' && note) {
          saveRemoteNote();
          notePreview.innerHTML = '<div class="muted">正在渲染 Markdown…</div>';
          vscode.postMessage({ type: 'renderRemoteNotePreview', content: note.value });
        }
        setNoteMode(mode);
      });
    }
    if (note) {
      const initialNoteMode = note.dataset.draft === 'true'
        ? 'edit'
        : priorState.noteMode === 'edit' ? 'edit' : 'preview';
      setNoteMode(initialNoteMode);
    }
    for (const action of document.querySelectorAll('[data-action]')) {
      action.addEventListener('click', () => {
        const type = action.dataset.action;
        if (type !== 'deleteRemoteNote') saveRemoteNote();
        const message = type === 'openFile' || type === 'deleteFile'
          ? { type, index: Number(action.dataset.index) }
          : type === 'runCode'
            ? { type, testInput: testInput.value }
          : type === 'selectRemoteNote' || type === 'deleteRemoteNote'
            ? { type, noteId: action.dataset.noteId }
          : { type };
        vscode.postMessage(message);
      });
    }
    languageSelect.addEventListener('change', () => {
      saveRemoteNote();
      languageSelect.disabled = true;
      vscode.postMessage({ type: 'selectLanguage', language: languageSelect.value });
    });
    if (typeof priorState.testInput === 'string') {
      testInput.value = priorState.testInput;
    }
    const activateCodeLanguage = (language, persist) => {
      let changed = false;
      document.querySelectorAll('.leetcode-code-tabs').forEach((group) => {
        const tabs = [...group.querySelectorAll('.leetcode-code-tab')];
        const panels = [...group.querySelectorAll('.leetcode-code-panel')];
        const selected = tabs.find((tab) => tab.dataset.codeLanguage === language);
        if (!selected) return;
        changed = true;
        tabs.forEach((tab) => {
          const active = tab === selected;
          tab.classList.toggle('active', active);
          tab.setAttribute('aria-selected', String(active));
          tab.tabIndex = active ? 0 : -1;
        });
        panels.forEach((panel) => panel.classList.toggle('active', panel.dataset.codeLanguage === language));
      });
      if (changed && persist) updateState({ officialSolutionLanguage: language });
    };
    if (typeof priorState.officialSolutionLanguage === 'string') {
      activateCodeLanguage(priorState.officialSolutionLanguage, false);
    }
    for (const codeTab of document.querySelectorAll('.leetcode-code-tab')) {
      const activate = () => activateCodeLanguage(codeTab.dataset.codeLanguage, true);
      codeTab.addEventListener('click', activate);
      codeTab.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activate();
        }
      });
    }
    testInput.addEventListener('input', () => updateState({ testInput: testInput.value }));
    if (note) {
      note.addEventListener('input', () => {
        noteDirty = true;
        if (status) status.textContent = '等待同步…';
        clearTimeout(noteTimer);
        noteTimer = setTimeout(saveRemoteNote, 1200);
      });
    }
    window.addEventListener('message', (event) => {
      if (event.data.type === 'remoteNoteSaved' && status) {
        if (!noteDirty) status.textContent = '已同步到 LeetCode';
        if (note && note.dataset.noteId === event.data.noteId) {
          note.dataset.noteId = event.data.savedNoteId;
        }
        const noteItem = document.querySelector('.remote-note-item[data-note-id="' + event.data.noteId + '"]');
        if (noteItem) {
          noteItem.dataset.noteId = event.data.savedNoteId;
          const summary = noteItem.querySelector('strong');
          const updatedAt = noteItem.querySelector('span');
          if (summary) summary.textContent = event.data.summary;
          if (updatedAt) updatedAt.textContent = new Date(event.data.savedAt).toLocaleString('zh-CN', { hour12: false });
        }
        const deleteButton = document.querySelector('[data-action="deleteRemoteNote"]');
        if (deleteButton && deleteButton.dataset.noteId === event.data.noteId) {
          deleteButton.dataset.noteId = event.data.savedNoteId;
        }
      }
      if (event.data.type === 'remoteNoteError' && status) {
        noteDirty = true;
        status.textContent = '同步失败：' + event.data.error;
      }
      if (event.data.type === 'remoteNotePreview' && notePreview) {
        notePreview.innerHTML = event.data.html;
      }
      if (event.data.type === 'judgeStarted') {
        setJudgeBusy(true);
        showJudgeStatus(event.data.mode === 'run' ? '正在运行样例…' : '正在提交并等待判题…', 'running');
      }
      if (event.data.type === 'judgeResult') {
        setJudgeBusy(false);
        renderJudgeResult(event.data.result, event.data.mode);
      }
      if (event.data.type === 'judgeError') {
        setJudgeBusy(false);
        showJudgeStatus(event.data.error, 'failed');
      }
    });
    function setJudgeBusy(busy) {
      document.querySelectorAll('.judge-button').forEach((button) => button.disabled = busy);
    }
    function showJudgeStatus(message, kind) {
      const result = document.getElementById('judge-result');
      result.className = 'judge-result ' + kind;
      result.textContent = message;
    }
    function renderJudgeResult(data, mode) {
      const root = document.getElementById('judge-result');
      root.className = 'judge-result ' + (data.success ? 'accepted' : 'failed');
      root.replaceChildren();
      const title = document.createElement('h3');
      title.textContent = (data.success ? '✓ ' : '✕ ') + data.status;
      root.appendChild(title);
      if (data.passed !== undefined && data.total !== undefined) {
        appendResult(root, '通过用例', data.passed + ' / ' + data.total, false);
      }
      appendResult(root, '运行时间', data.runtime, false);
      appendResult(root, '内存消耗', data.memory, false);
      appendResult(root, '输入', data.input, true);
      appendResult(root, '输出', data.output, true);
      appendResult(root, '预期结果', data.expected, true);
      appendResult(root, '标准输出', data.stdout, true);
      appendResult(root, '错误信息', data.error, true);
      if (mode === 'submit' && data.submissionId) {
        appendResult(root, '提交编号', data.submissionId, false);
      }
    }
    function appendResult(root, label, value, block) {
      if (value === undefined || value === null || value === '') return;
      const row = document.createElement('div');
      row.className = 'result-row';
      const name = document.createElement('strong');
      name.textContent = label;
      row.appendChild(name);
      const content = document.createElement(block ? 'pre' : 'span');
      content.textContent = String(value);
      row.appendChild(content);
      root.appendChild(row);
    }
  </script>
</body>
</html>`;
  }

  private renderRemoteNotes(problem: Problem): string {
    const entry = this.panels.get(problem.id);
    if (!entry) {
      return emptyState("正在初始化 LeetCode 远程笔记…");
    }
    const supported = problem.site === "leetcode.cn";
    const selected = entry.remoteNotes.find((note) => note.id === entry.selectedRemoteNoteId);
    const noteList = entry.remoteNotes.map((note) => (
      `<button class="remote-note-item${note.id === selected?.id ? " selected" : ""}" data-action="selectRemoteNote" data-note-id="${escapeHtml(note.id)}">
        <strong>${escapeHtml(note.summary || "新建笔记")}</strong>
        <span>${note.isDraft ? "尚未创建" : escapeHtml(formatRemoteNoteTime(note.updatedAt))}</span>
      </button>`
    )).join("");
    const stateMessage = entry.notesLoading
      ? `<div class="remote-note-state muted">正在从 LeetCode 读取笔记…</div>`
      : entry.notesError
        ? `<div class="banner error remote-note-error">${escapeHtml(entry.notesError)}</div>`
        : "";
    const editor = selected
      ? `<div id="remote-note-preview" class="content remote-note-preview">${renderLeetCodeRichText(selected.content, problem.site) || emptyState("这篇笔记还没有内容。")}</div>
        <textarea id="remote-note" class="note-editor" data-note-id="${escapeHtml(selected.id)}" data-draft="${selected.isDraft ? "true" : "false"}" spellcheck="false" placeholder="使用 Markdown 记录解题思路；内容会直接同步到 LeetCode。" hidden>${escapeHtml(selected.content)}</textarea>`
      : `<div class="empty remote-note-empty">${supported ? "这道题还没有远程笔记，点击“新建笔记”开始。" : "LeetCode 英文站目前不支持这套远程笔记接口。"}</div>`;

    return `<div class="note-toolbar">
      <div class="note-title">
        <strong>LeetCode 远程笔记</strong>
        <span id="save-status" class="muted">${selected?.isDraft ? "输入后创建到 LeetCode" : "修改后自动同步"}</span>
      </div>
      <div class="note-actions">
        <span class="note-mode-switch"${selected ? "" : " hidden"}>
          <button class="active" data-note-mode="preview">阅读</button>
          <button data-note-mode="edit">编辑</button>
        </span>
        <button data-action="refreshRemoteNotes"${supported ? "" : " disabled"}>刷新</button>
        <button data-action="createRemoteNote"${supported && !entry.notesLoading ? "" : " disabled"}>＋ 新建笔记</button>
        <button class="danger" data-action="deleteRemoteNote" data-note-id="${escapeHtml(selected?.id ?? "")}"${selected ? "" : " disabled"}>删除</button>
      </div>
    </div>
    ${stateMessage}
    <div class="remote-note-workspace">
      <aside class="remote-note-list">${noteList || `<span class="muted">暂无远程笔记</span>`}</aside>
      <div class="remote-note-editor">${editor}</div>
    </div>`;
  }
}

function emptyState(message: string): string {
  return `<div class="empty">${escapeHtml(message)}</div>`;
}

function difficultyLabel(value: Problem["difficulty"]): string {
  return { Easy: "简单", Medium: "中等", Hard: "困难", Unknown: "未知" }[value];
}

function statusLabel(value: Problem["status"]): string {
  return { NOT_STARTED: "未开始", TRIED: "尝试过", AC: "已通过" }[value];
}

function formatRemoteNoteTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
}

function styles(): string {
  return `
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body { margin: 0 auto; max-width: 1080px; padding: 28px 36px 56px; color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); line-height: 1.65; }
    header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 20px; }
    h1 { margin: 0 0 8px; font-size: 26px; line-height: 1.3; }
    .meta, .tags, .actions, .solution-files { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .meta { color: var(--vscode-descriptionForeground); }
    .tags { margin-top: 10px; }
    .tags span, .pill { border: 1px solid var(--vscode-panel-border); border-radius: 999px; padding: 2px 9px; font-size: 12px; }
    .pill.easy { color: var(--vscode-testing-iconPassed); }
    .pill.medium { color: var(--vscode-editorWarning-foreground); }
    .pill.hard { color: var(--vscode-errorForeground); }
    button { border: 1px solid var(--vscode-button-border, transparent); border-radius: 4px; padding: 6px 11px; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); cursor: pointer; font: inherit; }
    button:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    button:disabled:hover { background: var(--vscode-button-secondaryBackground); }
    button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
    button.primary:hover { background: var(--vscode-button-hoverBackground); }
    .actions { justify-content: flex-end; }
    .language-picker { display: flex; align-items: center; gap: 6px; color: var(--vscode-descriptionForeground); font-size: 12px; }
    select { min-width: 112px; border: 1px solid var(--vscode-dropdown-border, var(--vscode-panel-border)); border-radius: 4px; padding: 5px 26px 5px 8px; color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); font: inherit; outline: none; }
    select:focus { border-color: var(--vscode-focusBorder); }
    .solution-files { min-height: 34px; padding: 12px 0 4px; }
    .file-entry { display: inline-flex; align-items: stretch; }
    .file-entry .file { border-radius: 4px 0 0 4px; padding: 3px 8px; }
    .file.selected { border-color: var(--vscode-focusBorder); color: var(--vscode-textLink-foreground); }
    .delete-file { border-left: 0; border-radius: 0 4px 4px 0; padding: 3px 7px; color: var(--vscode-descriptionForeground); }
    .delete-file:hover, .delete-file:focus { color: var(--vscode-errorForeground); background: var(--vscode-inputValidation-errorBackground); }
    .tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--vscode-panel-border); margin-top: 18px; }
    .tab { border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; padding: 10px 16px; color: var(--vscode-foreground); }
    .tab.active { border-bottom-color: var(--vscode-focusBorder); color: var(--vscode-textLink-foreground); }
    .page { display: none; padding: 24px 4px; }
    .page.active { display: block; }
    .content img { max-width: 100%; height: auto; }
    .content .leetcode-gallery { display: flex; gap: 14px; margin: 18px 0; padding: 10px; overflow-x: auto; scroll-snap-type: x mandatory; border: 1px solid var(--vscode-panel-border); border-radius: 8px; background: var(--vscode-sideBar-background); }
    .content .leetcode-gallery img { flex: 0 0 auto; width: min(720px, 82vw); max-height: 560px; object-fit: contain; scroll-snap-align: start; border-radius: 5px; background: var(--vscode-editor-background); }
    .content .leetcode-video { display: flex; align-items: center; gap: 14px; max-width: 720px; margin: 16px 0; padding: 16px; border: 1px solid var(--vscode-panel-border); border-radius: 8px; background: var(--vscode-sideBar-background); }
    .content .leetcode-video-icon { display: grid; flex: 0 0 46px; width: 46px; height: 46px; place-items: center; border-radius: 50%; color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
    .content .leetcode-video-copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 3px; }
    .content .leetcode-video-copy strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .content .leetcode-video-copy span { color: var(--vscode-descriptionForeground); }
    .content .leetcode-video > a { flex: 0 0 auto; }
    .content .leetcode-code-tabs { margin: 16px 0; overflow: hidden; border: 1px solid var(--vscode-panel-border); border-radius: 7px; background: var(--vscode-textCodeBlock-background); }
    .content .leetcode-code-tab-list { display: flex; gap: 2px; overflow-x: auto; border-bottom: 1px solid var(--vscode-panel-border); padding: 5px 7px 0; background: var(--vscode-sideBar-background); }
    .content .leetcode-code-tab { flex: 0 0 auto; border-bottom: 2px solid transparent; padding: 6px 10px 7px; color: var(--vscode-descriptionForeground); cursor: pointer; user-select: none; }
    .content .leetcode-code-tab:hover { color: var(--vscode-foreground); }
    .content .leetcode-code-tab:focus-visible { border-radius: 3px; outline: 1px solid var(--vscode-focusBorder); outline-offset: -2px; }
    .content .leetcode-code-tab.active { border-bottom-color: var(--vscode-focusBorder); color: var(--vscode-textLink-foreground); }
    .content .leetcode-code-panel { display: none; }
    .content .leetcode-code-panel.active { display: block; }
    .content .leetcode-code-tabs pre { margin: 0; border: 0; border-radius: 0; }
    .content pre { overflow: auto; border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 14px; background: var(--vscode-textCodeBlock-background); }
    .content code { font-family: var(--vscode-editor-font-family); background: var(--vscode-textCodeBlock-background); padding: 1px 4px; border-radius: 3px; }
    .content pre code { padding: 0; }
    .content table { border-collapse: collapse; max-width: 100%; }
    .content th, .content td { border: 1px solid var(--vscode-panel-border); padding: 6px 10px; }
    .content a { color: var(--vscode-textLink-foreground); }
    .content h2, .content h3, .content h4 { margin-top: 1.6em; line-height: 1.35; }
    .content hr { border: 0; border-top: 1px solid var(--vscode-panel-border); margin: 26px 0; }
    .content blockquote { margin-left: 0; border-left: 3px solid var(--vscode-textBlockQuote-border); padding: 4px 14px; color: var(--vscode-descriptionForeground); background: var(--vscode-textBlockQuote-background); }
    .solution-source { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 18px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 9px 12px; color: var(--vscode-descriptionForeground); background: var(--vscode-sideBar-background); }
    .solution-source button { flex: 0 0 auto; padding: 4px 9px; }
    .solution-source.legacy { border-style: dashed; }
    .content .katex { color: var(--vscode-editor-foreground); font-family: "Times New Roman", "STIX Two Math", serif; font-size: 1.08em; }
    .content .katex-display { display: block; max-width: 100%; margin: 18px 0; overflow-x: auto; overflow-y: hidden; padding: 8px 4px; text-align: center; }
    .content .katex-display math { margin: 0 auto; }
    .hints { margin-top: 28px; border-top: 1px solid var(--vscode-panel-border); padding-top: 12px; }
    .hints summary { cursor: pointer; font-weight: 600; }
    .empty { padding: 32px; border: 1px dashed var(--vscode-panel-border); border-radius: 8px; color: var(--vscode-descriptionForeground); text-align: center; }
    .notes { height: calc(100vh - 245px); min-height: 420px; }
    .note-toolbar, .note-title, .note-actions { display: flex; align-items: center; gap: 8px; }
    .note-toolbar { justify-content: space-between; margin-bottom: 10px; }
    .note-title { align-items: baseline; }
    .note-actions button { padding: 4px 9px; }
    .note-mode-switch { display: inline-flex; }
    .note-mode-switch button { border-radius: 0; }
    .note-mode-switch button:first-child { border-radius: 4px 0 0 4px; }
    .note-mode-switch button:last-child { margin-left: -1px; border-radius: 0 4px 4px 0; }
    .note-mode-switch button.active { border-color: var(--vscode-focusBorder); color: var(--vscode-textLink-foreground); background: var(--vscode-list-activeSelectionBackground); }
    button:disabled { opacity: .5; cursor: not-allowed; }
    button.danger { color: var(--vscode-errorForeground); }
    .remote-note-state, .remote-note-error { margin: 8px 0; }
    .remote-note-workspace { display: flex; height: calc(100% - 42px); min-height: 340px; overflow: hidden; border: 1px solid var(--vscode-panel-border); border-radius: 7px; }
    .remote-note-list { display: flex; width: 210px; flex: 0 0 210px; flex-direction: column; gap: 5px; overflow-y: auto; border-right: 1px solid var(--vscode-panel-border); padding: 8px; background: var(--vscode-sideBar-background); }
    .remote-note-item { display: flex; flex-direction: column; align-items: stretch; gap: 2px; border-color: transparent; padding: 8px; text-align: left; background: transparent; }
    .remote-note-item strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
    .remote-note-item span { color: var(--vscode-descriptionForeground); font-size: 11px; }
    .remote-note-item.selected { border-color: var(--vscode-focusBorder); background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
    .remote-note-editor { flex: 1; min-width: 0; padding: 10px; overflow: hidden; }
    .remote-note-editor .note-editor { height: 100%; }
    .remote-note-preview { height: 100%; overflow: auto; padding: 2px 8px 18px; }
    .remote-note-empty { height: 100%; display: grid; place-items: center; }
    textarea { width: 100%; resize: vertical; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 6px; padding: 12px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); font: 13px/1.55 var(--vscode-editor-font-family); outline: none; }
    textarea:focus { border-color: var(--vscode-focusBorder); }
    .note-editor { resize: none; font-size: 14px; line-height: 1.65; }
    .judge-box { margin: 18px 0 0; border: 1px solid var(--vscode-panel-border); border-radius: 7px; padding: 12px; background: var(--vscode-sideBar-background); }
    .judge-heading, .judge-actions { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .judge-heading > div:first-child { display: flex; gap: 8px; align-items: baseline; }
    .judge-box label { display: block; margin: 10px 0 5px; font-size: 12px; color: var(--vscode-descriptionForeground); }
    .test-input { min-height: 92px; max-height: 220px; }
    .judge-actions .submit { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
    .judge-button:disabled { opacity: .55; cursor: wait; }
    .judge-result { margin-top: 10px; border-radius: 5px; padding: 10px; background: var(--vscode-editor-background); border: 1px solid transparent; }
    .judge-result.running { color: var(--vscode-descriptionForeground); }
    .judge-result.accepted { border-color: var(--vscode-testing-iconPassed); }
    .judge-result.failed { border-color: var(--vscode-testing-iconFailed); }
    .judge-result h3 { margin: 0 0 8px; color: var(--vscode-foreground); }
    .judge-result.accepted h3 { color: var(--vscode-testing-iconPassed); }
    .judge-result.failed h3 { color: var(--vscode-testing-iconFailed); }
    .result-row { display: grid; grid-template-columns: 82px 1fr; gap: 8px; margin-top: 6px; }
    .result-row pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--vscode-editor-font-family); }
    .banner { margin-top: 12px; border-radius: 4px; padding: 7px 10px; }
    .banner.loading { color: var(--vscode-descriptionForeground); background: var(--vscode-editorWidget-background); }
    .banner.error { color: var(--vscode-errorForeground); background: var(--vscode-inputValidation-errorBackground); border: 1px solid var(--vscode-inputValidation-errorBorder); }
    .muted { color: var(--vscode-descriptionForeground); }
    @media (max-width: 720px) { body { padding: 20px; } header { flex-direction: column; } .actions { justify-content: flex-start; } .remote-note-list { width: 150px; flex-basis: 150px; } }
  `;
}
