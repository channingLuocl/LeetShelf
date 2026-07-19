import * as vscode from "vscode";
import type { Folder, Problem, ProblemStatus } from "../models";
import type { Repository } from "../storage/Repository";

export type SmartGroup = "unfiled" | "accepted" | "tried";

export type TreeNode =
  | { type: "folder"; folder: Folder }
  | { type: "group"; group: SmartGroup }
  | { type: "problem"; problem: Problem; parentFolderId?: string };

const TREE_MIME = "application/vnd.code.tree.leetshelf";

export class LeetShelfTreeProvider
  implements vscode.TreeDataProvider<TreeNode>, vscode.TreeDragAndDropController<TreeNode> {
  readonly dropMimeTypes = [TREE_MIME];
  readonly dragMimeTypes = [TREE_MIME];

  private readonly changeEmitter = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  constructor(private readonly repository: Repository) {}

  refresh(): void {
    this.changeEmitter.fire(undefined);
  }

  getTreeItem(node: TreeNode): vscode.TreeItem {
    if (node.type === "folder") {
      const count = this.repository.getProblemsForFolder(node.folder.id).length;
      const item = new vscode.TreeItem(node.folder.name, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = `folder:${node.folder.id}`;
      item.contextValue = "leetshelf.folder";
      item.iconPath = new vscode.ThemeIcon("folder");
      item.description = count ? String(count) : undefined;
      item.tooltip = `${node.folder.name} · ${count} 道题`;
      return item;
    }

    if (node.type === "group") {
      const { label, icon, count } = this.groupPresentation(node.group);
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = `group:${node.group}`;
      item.contextValue = "leetshelf.group";
      item.iconPath = new vscode.ThemeIcon(icon);
      item.description = String(count);
      return item;
    }

    const item = new vscode.TreeItem(
      `${node.problem.frontendId}. ${node.problem.title}`,
      vscode.TreeItemCollapsibleState.None,
    );
    item.id = `problem:${node.parentFolderId ?? "smart"}:${node.problem.id}`;
    item.contextValue = "leetshelf.problem";
    item.description = `${difficultyLabel(node.problem.difficulty)} · ${statusLabel(node.problem.status)}`;
    item.iconPath = statusIcon(node.problem.status);
    item.tooltip = new vscode.MarkdownString([
      `**${node.problem.frontendId}. ${node.problem.title}**`,
      "",
      `${difficultyLabel(node.problem.difficulty)} · ${statusLabel(node.problem.status)} · ${node.problem.site}`,
      node.problem.tags.length ? `\n${node.problem.tags.join(" · ")}` : "",
    ].join("\n"));
    // No arguments are intentionally passed. VS Code caches custom tree-command
    // arguments and may dispose that cache after refresh; the command reads the
    // current TreeView selection instead.
    item.command = {
      command: "leetshelf.openSelectedProblem",
      title: "打开题目工作台",
    };
    return item;
  }

  getChildren(node?: TreeNode): TreeNode[] {
    if (!node) {
      return [
        { type: "group", group: "unfiled" },
        { type: "group", group: "accepted" },
        { type: "group", group: "tried" },
        ...this.repository.getFolders(null).map((folder) => ({ type: "folder" as const, folder })),
      ];
    }
    if (node.type === "folder") {
      return [
        ...this.repository.getFolders(node.folder.id).map((folder) => ({ type: "folder" as const, folder })),
        ...this.repository.getProblemsForFolder(node.folder.id).map((problem) => ({
          type: "problem" as const,
          problem,
          parentFolderId: node.folder.id,
        })),
      ];
    }
    if (node.type === "group") {
      return this.groupProblems(node.group).map((problem) => ({ type: "problem", problem }));
    }
    return [];
  }

  handleDrag(source: readonly TreeNode[], dataTransfer: vscode.DataTransfer): void {
    const payload = source
      .filter((node) => node.type === "problem" || node.type === "folder")
      .map((node) => node.type === "problem"
        ? { type: "problem", id: node.problem.id, parentFolderId: node.parentFolderId }
        : { type: "folder", id: node.folder.id });
    dataTransfer.set(TREE_MIME, new vscode.DataTransferItem(JSON.stringify(payload)));
  }

  async handleDrop(target: TreeNode | undefined, dataTransfer: vscode.DataTransfer): Promise<void> {
    const transferItem = dataTransfer.get(TREE_MIME);
    if (!transferItem) {
      return;
    }
    const payload = JSON.parse(await transferItem.asString()) as Array<{
      type: "problem" | "folder";
      id: string;
      parentFolderId?: string;
    }>;
    const targetFolderId: string | null | undefined = target?.type === "folder"
      ? target.folder.id
      : target?.type === "problem"
        ? target.parentFolderId
        : target?.type === "group" && target.group === "unfiled"
          ? null
          : target === undefined
            ? null
            : undefined;
    if (targetFolderId === undefined) {
      vscode.window.showInformationMessage("这里只接受文件夹，或把题目拖到“未归档”");
      return;
    }

    for (const item of payload) {
      if (item.type === "folder") {
        await this.repository.moveFolder(item.id, targetFolderId);
        continue;
      }
      if (targetFolderId === null) {
        await this.repository.unfileProblem(item.id);
        continue;
      }
      const action = await vscode.window.showQuickPick(
        [
          { label: "添加到文件夹", value: "add" as const, description: "保留题目现有的其他目录" },
          { label: "移动到文件夹", value: "move" as const, description: "从其他目录移除" },
        ],
        { title: "如何处理拖入的题目？" },
      );
      if (!action) {
        continue;
      }
      if (action.value === "add") {
        await this.repository.addProblemToFolders(item.id, [targetFolderId]);
      } else {
        await this.repository.moveProblemToFolder(item.id, targetFolderId);
      }
    }
    this.refresh();
  }

  private groupProblems(group: SmartGroup): Problem[] {
    if (group === "unfiled") {
      return this.repository.getUnfiledProblems();
    }
    return this.repository.getProblemsByStatus(group === "accepted" ? "AC" : "TRIED");
  }

  private groupPresentation(group: SmartGroup): { label: string; icon: string; count: number } {
    if (group === "unfiled") {
      return { label: "未归档", icon: "inbox", count: this.repository.getUnfiledProblems().length };
    }
    if (group === "accepted") {
      return { label: "已通过", icon: "pass-filled", count: this.repository.getProblemsByStatus("AC").length };
    }
    return { label: "尝试过", icon: "history", count: this.repository.getProblemsByStatus("TRIED").length };
  }
}

function difficultyLabel(difficulty: Problem["difficulty"]): string {
  return { Easy: "简单", Medium: "中等", Hard: "困难", Unknown: "未知" }[difficulty];
}

function statusLabel(status: ProblemStatus): string {
  return { NOT_STARTED: "未开始", TRIED: "尝试过", AC: "已通过" }[status];
}

function statusIcon(status: ProblemStatus): vscode.ThemeIcon {
  if (status === "AC") {
    return new vscode.ThemeIcon("pass-filled", new vscode.ThemeColor("testing.iconPassed"));
  }
  if (status === "TRIED") {
    return new vscode.ThemeIcon("history", new vscode.ThemeColor("testing.iconQueued"));
  }
  return new vscode.ThemeIcon("circle-outline");
}
