import { randomUUID } from "node:crypto";
import type { Folder, LeetShelfData, Problem } from "../models";

export function createEmptyData(): LeetShelfData {
  return { version: 1, folders: [], problems: {}, accounts: {} };
}

export function createFolder(
  data: LeetShelfData,
  name: string,
  parentId: string | null,
): Folder {
  const siblings = data.folders.filter((folder) => folder.parentId === parentId);
  const folder: Folder = {
    id: randomUUID(),
    name: name.trim(),
    parentId,
    order: siblings.length,
    createdAt: Date.now(),
  };
  data.folders.push(folder);
  return folder;
}

export function folderDescendantIds(data: LeetShelfData, folderId: string): Set<string> {
  const ids = new Set<string>([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of data.folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function deleteFolderTree(data: LeetShelfData, folderId: string): void {
  const deleted = folderDescendantIds(data, folderId);
  data.folders = data.folders.filter((folder) => !deleted.has(folder.id));
  for (const problem of Object.values(data.problems)) {
    problem.folderIds = problem.folderIds.filter((id) => !deleted.has(id));
  }
}

export function canMoveFolder(
  data: LeetShelfData,
  folderId: string,
  targetParentId: string | null,
): boolean {
  if (folderId === targetParentId) {
    return false;
  }
  return targetParentId === null || !folderDescendantIds(data, folderId).has(targetParentId);
}

export function normalizeData(input: unknown): LeetShelfData {
  if (!input || typeof input !== "object") {
    throw new Error("导入文件不是有效的 JSON 对象");
  }
  const candidate = input as Partial<LeetShelfData>;
  if (candidate.version !== 1 || !Array.isArray(candidate.folders)) {
    throw new Error("不支持的数据版本");
  }
  if (!candidate.problems || typeof candidate.problems !== "object") {
    throw new Error("导入文件缺少 problems 数据");
  }

  const data: LeetShelfData = {
    version: 1,
    folders: candidate.folders.filter(isFolder).map((folder) => ({ ...folder })),
    problems: {},
    accounts: candidate.accounts && typeof candidate.accounts === "object"
      ? { ...candidate.accounts }
      : {},
  };

  const folderIds = new Set(data.folders.map((folder) => folder.id));
  for (const [key, value] of Object.entries(candidate.problems)) {
    if (isProblem(value)) {
      data.problems[key] = {
        ...value,
        folderIds: value.folderIds.filter((id) => folderIds.has(id)),
        tags: [...new Set(value.tags)],
        solutionFiles: [...new Set(value.solutionFiles)],
      };
    }
  }
  return data;
}

export function mergeData(current: LeetShelfData, imported: LeetShelfData): LeetShelfData {
  const result = normalizeData(current);
  const folderIdMap = new Map<string, string>();

  for (const folder of imported.folders) {
    const conflict = result.folders.find((item) => item.id === folder.id);
    const newId = conflict ? randomUUID() : folder.id;
    folderIdMap.set(folder.id, newId);
  }

  for (const folder of imported.folders) {
    result.folders.push({
      ...folder,
      id: folderIdMap.get(folder.id)!,
      parentId: folder.parentId ? (folderIdMap.get(folder.parentId) ?? null) : null,
    });
  }

  for (const [key, problem] of Object.entries(imported.problems)) {
    const mappedFolders = problem.folderIds
      .map((id) => folderIdMap.get(id))
      .filter((id): id is string => Boolean(id));
    const existing = result.problems[key];
    result.problems[key] = existing
      ? {
          ...existing,
          ...problem,
          folderIds: [...new Set([...existing.folderIds, ...mappedFolders])],
          tags: [...new Set([...existing.tags, ...problem.tags])],
          solutionFiles: [...new Set([...existing.solutionFiles, ...problem.solutionFiles])],
          updatedAt: Math.max(existing.updatedAt, problem.updatedAt),
        }
      : { ...problem, folderIds: mappedFolders };
  }

  result.accounts = { ...result.accounts, ...imported.accounts };
  return result;
}

function isFolder(value: unknown): value is Folder {
  if (!value || typeof value !== "object") {
    return false;
  }
  const item = value as Folder;
  return typeof item.id === "string"
    && typeof item.name === "string"
    && (item.parentId === null || typeof item.parentId === "string")
    && typeof item.order === "number"
    && typeof item.createdAt === "number";
}

function isProblem(value: unknown): value is Problem {
  if (!value || typeof value !== "object") {
    return false;
  }
  const item = value as Problem;
  return typeof item.id === "string"
    && (item.site === "leetcode.com" || item.site === "leetcode.cn")
    && typeof item.frontendId === "string"
    && typeof item.title === "string"
    && typeof item.titleSlug === "string"
    && Array.isArray(item.tags)
    && Array.isArray(item.folderIds)
    && typeof item.note === "string"
    && Array.isArray(item.solutionFiles)
    && typeof item.updatedAt === "number";
}
