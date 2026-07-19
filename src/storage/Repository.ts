import * as vscode from "vscode";
import {
  canMoveFolder,
  createEmptyData,
  createFolder as createFolderInData,
  deleteFolderTree,
  mergeData,
  normalizeData,
} from "../core/data";
import type {
  AccountInfo,
  Folder,
  LeetCodeSite,
  LeetShelfData,
  Problem,
  ProblemContentCache,
  RemoteProblem,
} from "../models";
import { problemKey } from "../models";

export class Repository {
  private data = createEmptyData();
  private readonly fileUri: vscode.Uri;
  private saveQueue: Promise<void> = Promise.resolve();

  constructor(private readonly context: vscode.ExtensionContext) {
    this.fileUri = vscode.Uri.joinPath(context.globalStorageUri, "leetshelf-data.json");
  }

  async initialize(): Promise<void> {
    await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
    try {
      const bytes = await vscode.workspace.fs.readFile(this.fileUri);
      this.data = normalizeData(JSON.parse(Buffer.from(bytes).toString("utf8")));
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError && error.code === "FileNotFound")) {
        const backupUri = vscode.Uri.joinPath(
          this.context.globalStorageUri,
          `leetshelf-data.corrupt-${Date.now()}.json`,
        );
        try {
          await vscode.workspace.fs.copy(this.fileUri, backupUri, { overwrite: false });
          vscode.window.showWarningMessage(
            `LeetShelf 数据文件无法读取，原文件已备份为 ${backupUri.path.split("/").pop()}。`,
          );
        } catch {
          console.error("LeetShelf failed to load or back up its data file", error);
        }
      }
      this.data = createEmptyData();
      await this.save();
    }
  }

  snapshot(): LeetShelfData {
    return structuredClone(this.data);
  }

  getFolders(parentId: string | null): Folder[] {
    return this.data.folders
      .filter((folder) => folder.parentId === parentId)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  }

  getFolder(folderId: string): Folder | undefined {
    return this.data.folders.find((folder) => folder.id === folderId);
  }

  getProblems(): Problem[] {
    return Object.values(this.data.problems).sort(compareProblems);
  }

  getProblem(problemId: string): Problem | undefined {
    return this.data.problems[problemId];
  }

  getProblemsForFolder(folderId: string): Problem[] {
    return this.getProblems().filter((problem) => problem.folderIds.includes(folderId));
  }

  getUnfiledProblems(): Problem[] {
    return this.getProblems().filter((problem) => problem.folderIds.length === 0);
  }

  getProblemsByStatus(status: Problem["status"]): Problem[] {
    return this.getProblems().filter((problem) => problem.status === status);
  }

  async createFolder(name: string, parentId: string | null): Promise<Folder> {
    const folder = createFolderInData(this.data, name, parentId);
    await this.save();
    return folder;
  }

  async renameFolder(folderId: string, name: string): Promise<void> {
    const folder = this.getFolder(folderId);
    if (!folder) {
      throw new Error("文件夹不存在");
    }
    folder.name = name.trim();
    await this.save();
  }

  async deleteFolder(folderId: string): Promise<void> {
    deleteFolderTree(this.data, folderId);
    await this.save();
  }

  async moveFolder(folderId: string, targetParentId: string | null): Promise<void> {
    if (!canMoveFolder(this.data, folderId, targetParentId)) {
      throw new Error("不能把文件夹移动到自身或其子文件夹中");
    }
    const folder = this.getFolder(folderId);
    if (!folder) {
      throw new Error("文件夹不存在");
    }
    folder.parentId = targetParentId;
    folder.order = this.getFolders(targetParentId).length;
    await this.save();
  }

  async upsertRemoteProblem(remote: RemoteProblem, folderIds?: string[]): Promise<Problem> {
    const problem = this.upsertRemoteProblemInMemory(remote, folderIds);
    await this.save();
    return problem;
  }

  async syncRemoteProblems(site: LeetCodeSite, remoteProblems: RemoteProblem[]): Promise<{
    accepted: number;
    tried: number;
  }> {
    for (const problem of Object.values(this.data.problems)) {
      if (problem.site === site) {
        problem.status = "NOT_STARTED";
      }
    }
    for (const remote of remoteProblems) {
      this.upsertRemoteProblemInMemory(remote);
    }
    await this.save();
    return {
      accepted: remoteProblems.filter((problem) => problem.status === "AC").length,
      tried: remoteProblems.filter((problem) => problem.status === "TRIED").length,
    };
  }

  async addProblemToFolders(problemId: string, folderIds: string[]): Promise<void> {
    const problem = this.requireProblem(problemId);
    const valid = folderIds.filter((folderId) => Boolean(this.getFolder(folderId)));
    problem.folderIds = [...new Set([...problem.folderIds, ...valid])];
    problem.updatedAt = Date.now();
    await this.save();
  }

  async removeProblemFromFolder(problemId: string, folderId: string): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.folderIds = problem.folderIds.filter((id) => id !== folderId);
    problem.updatedAt = Date.now();
    await this.save();
  }

  async moveProblemToFolder(problemId: string, folderId: string): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.folderIds = [folderId];
    problem.updatedAt = Date.now();
    await this.save();
  }

  async unfileProblem(problemId: string): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.folderIds = [];
    problem.updatedAt = Date.now();
    await this.save();
  }

  async recordSolutionFile(problemId: string, filePath: string): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.solutionFiles = [...new Set([...problem.solutionFiles, filePath])];
    problem.updatedAt = Date.now();
    await this.save();
  }

  async removeSolutionFile(problemId: string, filePath: string): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.solutionFiles = problem.solutionFiles.filter((item) => item !== filePath);
    problem.updatedAt = Date.now();
    await this.save();
  }

  async updateNote(problemId: string, note: string): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.note = note;
    problem.updatedAt = Date.now();
    await this.save();
  }

  async updateStatus(problemId: string, status: Problem["status"]): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.status = status;
    problem.updatedAt = Date.now();
    await this.save();
  }

  async updateSelectedLanguage(problemId: string, language: string): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.selectedLanguage = language;
    problem.updatedAt = Date.now();
    await this.save();
  }

  async updateProblemContent(
    problemId: string,
    cache: ProblemContentCache,
    metadata?: Pick<RemoteProblem, "title" | "difficulty" | "tags">,
  ): Promise<void> {
    const problem = this.requireProblem(problemId);
    problem.contentCache = cache;
    if (metadata) {
      problem.title = metadata.title || problem.title;
      problem.difficulty = metadata.difficulty;
      problem.tags = metadata.tags.length ? metadata.tags : problem.tags;
    }
    problem.updatedAt = Date.now();
    await this.save();
  }

  getAccount(site: LeetCodeSite): AccountInfo | undefined {
    return this.data.accounts[site];
  }

  getAccounts(): AccountInfo[] {
    return Object.values(this.data.accounts).filter((account): account is AccountInfo => Boolean(account));
  }

  async setAccount(account: AccountInfo): Promise<void> {
    this.data.accounts[account.site] = account;
    await this.save();
  }

  async removeAccount(site: LeetCodeSite): Promise<void> {
    delete this.data.accounts[site];
    await this.save();
  }

  async markSynced(site: LeetCodeSite, username: string): Promise<void> {
    this.data.accounts[site] = { site, username, lastSyncAt: Date.now() };
    await this.save();
  }

  async importData(raw: unknown, mode: "merge" | "replace"): Promise<void> {
    const imported = normalizeData(raw);
    this.data = mode === "replace" ? imported : mergeData(this.data, imported);
    await this.save();
  }

  private requireProblem(problemId: string): Problem {
    const problem = this.getProblem(problemId);
    if (!problem) {
      throw new Error("题目不存在");
    }
    return problem;
  }

  private upsertRemoteProblemInMemory(remote: RemoteProblem, folderIds?: string[]): Problem {
    const id = problemKey(remote.site, remote.titleSlug);
    const existing = this.data.problems[id];
    const validFolders = folderIds?.filter((folderId) => Boolean(this.getFolder(folderId))) ?? [];
    const problem: Problem = existing
      ? {
          ...existing,
          frontendId: remote.frontendId || existing.frontendId,
          title: remote.title || existing.title,
          difficulty: remote.difficulty,
          status: remote.status ?? existing.status,
          tags: remote.tags.length ? remote.tags : existing.tags,
          folderIds: folderIds
            ? [...new Set([...existing.folderIds, ...validFolders])]
            : existing.folderIds,
          updatedAt: Date.now(),
        }
      : {
          id,
          site: remote.site,
          frontendId: remote.frontendId,
          title: remote.title,
          titleSlug: remote.titleSlug,
          difficulty: remote.difficulty,
          status: remote.status ?? "NOT_STARTED",
          tags: remote.tags,
          folderIds: validFolders,
          note: "",
          solutionFiles: [],
          updatedAt: Date.now(),
        };
    this.data.problems[id] = problem;
    return problem;
  }

  private save(): Promise<void> {
    const content = Buffer.from(JSON.stringify(this.data, null, 2), "utf8");
    this.saveQueue = this.saveQueue.then(async () => {
      const temporary = vscode.Uri.joinPath(this.context.globalStorageUri, "leetshelf-data.tmp.json");
      await vscode.workspace.fs.writeFile(temporary, content);
      await vscode.workspace.fs.rename(temporary, this.fileUri, { overwrite: true });
    });
    return this.saveQueue;
  }
}

function compareProblems(a: Problem, b: Problem): number {
  const aNumber = Number(a.frontendId);
  const bNumber = Number(b.frontendId);
  if (Number.isFinite(aNumber) && Number.isFinite(bNumber)) {
    return aNumber - bNumber;
  }
  return a.frontendId.localeCompare(b.frontendId) || a.title.localeCompare(b.title);
}
