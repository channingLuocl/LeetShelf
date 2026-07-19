import * as path from "node:path";
import * as vscode from "vscode";
import type { Folder, LeetCodeSite, Problem } from "../models";
import { AuthService } from "../leetcode/AuthService";
import { LeetCodeClient } from "../leetcode/LeetCodeClient";
import { parseProblemUrl, problemUrl } from "../leetcode/url";
import { SolutionService } from "../solutions/SolutionService";
import { languageFromFile } from "../solutions/languages";
import type { Repository } from "../storage/Repository";
import type { LeetShelfTreeProvider, TreeNode } from "../tree/LeetShelfTreeProvider";
import type { ProblemWorkbench } from "../webview/ProblemWorkbench";

interface Dependencies {
  repository: Repository;
  auth: AuthService;
  tree: LeetShelfTreeProvider;
  solutions: SolutionService;
  workbench: ProblemWorkbench;
}

export function registerCommands(
  context: vscode.ExtensionContext,
  dependencies: Dependencies,
): vscode.Disposable[] {
  const { repository, auth, tree, solutions, workbench } = dependencies;

  return [
    safeCommand("leetshelf.refresh", async () => tree.refresh()),

    safeCommand("leetshelf.formatSolution", async () => {
      const target = activeSolutionTarget(repository);
      await solutions.format(target.problem, target.language);
    }),

    safeCommand("leetshelf.resetSolution", async () => {
      const target = activeSolutionTarget(repository);
      const restored = await solutions.restoreDefaultTemplate(
        target.problem,
        await auth.getCredentials(target.problem.site),
        target.language,
      );
      if (restored) {
        tree.refresh();
        workbench.refreshProblem(target.problem.id);
      }
    }),

    safeCommand("leetshelf.createFolder", async (node?: TreeNode) => {
      const parentId = node?.type === "folder" ? node.folder.id : null;
      const name = await vscode.window.showInputBox({
        title: parentId ? `在“${node!.type === "folder" ? node!.folder.name : ""}”中新建文件夹` : "新建 LeetShelf 文件夹",
        prompt: "文件夹名称",
        validateInput: (value) => value.trim() ? undefined : "名称不能为空",
        ignoreFocusOut: true,
      });
      if (!name) {
        return;
      }
      await repository.createFolder(name, parentId);
      tree.refresh();
    }),

    safeCommand("leetshelf.renameFolder", async (node?: TreeNode) => {
      const folder = await resolveFolder(repository, node);
      if (!folder) {
        return;
      }
      const name = await vscode.window.showInputBox({
        title: "重命名文件夹",
        value: folder.name,
        validateInput: (value) => value.trim() ? undefined : "名称不能为空",
        ignoreFocusOut: true,
      });
      if (!name || name.trim() === folder.name) {
        return;
      }
      await repository.renameFolder(folder.id, name);
      tree.refresh();
    }),

    safeCommand("leetshelf.deleteFolder", async (node?: TreeNode) => {
      const folder = await resolveFolder(repository, node);
      if (!folder) {
        return;
      }
      const confirmation = await vscode.window.showWarningMessage(
        `删除“${folder.name}”及其所有子文件夹？题目本身不会删除。`,
        { modal: true },
        "删除",
      );
      if (confirmation !== "删除") {
        return;
      }
      await repository.deleteFolder(folder.id);
      tree.refresh();
    }),

    safeCommand("leetshelf.addProblem", async () => {
      const input = await vscode.window.showInputBox({
        title: "从 LeetCode URL 添加题目",
        placeHolder: "https://leetcode.cn/problems/two-sum/",
        prompt: "支持 leetcode.com 和 leetcode.cn",
        ignoreFocusOut: true,
        validateInput: (value) => parseProblemUrl(value) ? undefined : "请输入有效的 LeetCode 题目链接",
      });
      if (!input) {
        return;
      }
      const parsed = parseProblemUrl(input)!;
      const remote = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "正在读取 LeetCode 题目…" },
        () => new LeetCodeClient(parsed.site).getQuestion(parsed.titleSlug),
      );
      const folderIds = await pickFolders(repository, []);
      if (folderIds === undefined) {
        return;
      }
      const problem = await repository.upsertRemoteProblem(remote, folderIds);
      tree.refresh();
      vscode.window.showInformationMessage(`已添加：${problem.frontendId}. ${problem.title}`);
    }),

    safeCommand("leetshelf.addToFolder", async (node?: TreeNode) => {
      const problem = await resolveProblem(repository, node);
      if (!problem) {
        return;
      }
      const folderIds = await pickFolders(repository, problem.folderIds);
      if (!folderIds?.length) {
        return;
      }
      await repository.addProblemToFolders(problem.id, folderIds);
      tree.refresh();
    }),

    safeCommand("leetshelf.removeFromFolder", async (node?: TreeNode) => {
      const problem = await resolveProblem(repository, node);
      if (!problem) {
        return;
      }
      let folderId = node?.type === "problem" ? node.parentFolderId : undefined;
      if (!folderId) {
        const currentFolders = repository.snapshot().folders.filter((folder) => problem.folderIds.includes(folder.id));
        const picked = await vscode.window.showQuickPick(
          currentFolders.map((folder) => ({ label: folderPath(repository, folder), folder })),
          { title: "选择要移除的文件夹" },
        );
        folderId = picked?.folder.id;
      }
      if (!folderId) {
        vscode.window.showInformationMessage("这道题当前不属于任何普通文件夹");
        return;
      }
      await repository.removeProblemFromFolder(problem.id, folderId);
      tree.refresh();
    }),

    safeCommand("leetshelf.openProblem", async (node?: TreeNode) => {
      const problem = await resolveProblem(repository, node);
      if (problem) {
        await workbench.show(problem);
      }
    }),

    safeCommand("leetshelf.openInBrowser", async (node?: TreeNode) => {
      const problem = await resolveProblem(repository, node);
      if (problem) {
        await vscode.env.openExternal(vscode.Uri.parse(problemUrl(problem.site, problem.titleSlug)));
      }
    }),

    safeCommand("leetshelf.createSolution", async (node?: TreeNode) => {
      const problem = await resolveProblem(repository, node);
      if (!problem) {
        return;
      }
      await solutions.create(
        problem,
        await auth.getCredentials(problem.site),
        problem.selectedLanguage,
      );
      tree.refresh();
    }),

    safeCommand("leetshelf.login", async () => {
      const site = await pickSite("选择要登录的 LeetCode 站点");
      if (!site) {
        return;
      }
      const openHelp = await vscode.window.showInformationMessage(
        `请从 ${site} 的开发者工具 → Application/应用 → Cookies 中复制 LEETCODE_SESSION。凭证只保存在 VS Code SecretStorage。`,
        "打开登录页",
        "继续输入",
      );
      if (!openHelp) {
        return;
      }
      if (openHelp === "打开登录页") {
        await vscode.env.openExternal(vscode.Uri.parse(`https://${site}/accounts/login/`));
      }
      const session = await vscode.window.showInputBox({
        title: `${site} · 输入 LEETCODE_SESSION`,
        password: true,
        prompt: "不会写入 JSON、设置或日志",
        ignoreFocusOut: true,
        validateInput: (value) => value.trim() ? undefined : "Cookie 不能为空",
      });
      if (!session) {
        return;
      }
      const csrf = await vscode.window.showInputBox({
        title: `${site} · 输入 csrftoken`,
        password: true,
        prompt: "同步通常不需要；运行样例和提交代码时必须填写",
        ignoreFocusOut: true,
      });
      const username = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `正在验证 ${site} 登录…` },
        () => auth.login(site, session, csrf),
      );
      await repository.setAccount({ site, username });
      tree.refresh();
      vscode.window.showInformationMessage(`LeetShelf 已连接 ${site}：${username}`);
    }),

    safeCommand("leetshelf.logout", async () => {
      const account = await pickAccount(repository, "选择要退出的账号");
      if (!account) {
        return;
      }
      await auth.logout(account.site);
      await repository.removeAccount(account.site);
      vscode.window.showInformationMessage(`已移除 ${account.site} 的本地登录凭证`);
    }),

    safeCommand("leetshelf.sync", async () => {
      const account = await pickAccount(repository, "选择要同步的账号");
      if (!account) {
        const login = await vscode.window.showInformationMessage("请先登录 LeetCode", "立即登录");
        if (login === "立即登录") {
          await vscode.commands.executeCommand("leetshelf.login");
        }
        return;
      }
      const credentials = await auth.getCredentials(account.site);
      if (!credentials) {
        throw new Error(`${account.site} 的登录凭证不存在，请重新登录`);
      }
      const delayMs = vscode.workspace.getConfiguration("leetshelf").get<number>("requestDelayMs", 300);
      const client = new LeetCodeClient(account.site, credentials);
      const remoteProblems = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `同步 ${account.site} · ${account.username}`,
          cancellable: false,
        },
        async (progress) => {
          const username = await client.validateSession();
          progress.report({ message: "读取已通过题目…" });
          const accepted = await client.getProblemsByStatus("AC", delayMs, (loaded, total) => {
            progress.report({ message: `已通过 ${loaded}/${total}` });
          });
          progress.report({ message: "读取尝试过的题目…" });
          const tried = await client.getProblemsByStatus("TRIED", delayMs, (loaded, total) => {
            progress.report({ message: `尝试过 ${loaded}/${total}` });
          });
          await repository.markSynced(account.site, username);
          return [...accepted, ...tried];
        },
      );
      const counts = await repository.syncRemoteProblems(account.site, remoteProblems);
      tree.refresh();
      vscode.window.showInformationMessage(`同步完成：${counts.accepted} 道已通过，${counts.tried} 道尝试过`);
    }),

    safeCommand("leetshelf.exportData", async () => {
      const workspace = vscode.workspace.workspaceFolders?.[0]?.uri;
      const defaultUri = workspace
        ? vscode.Uri.joinPath(workspace, "leetshelf-backup.json")
        : vscode.Uri.file(path.join(context.globalStorageUri.fsPath, "leetshelf-backup.json"));
      const destination = await vscode.window.showSaveDialog({
        title: "导出 LeetShelf 数据",
        defaultUri,
        filters: { JSON: ["json"] },
      });
      if (!destination) {
        return;
      }
      const content = Buffer.from(JSON.stringify(repository.snapshot(), null, 2), "utf8");
      await vscode.workspace.fs.writeFile(destination, content);
      vscode.window.showInformationMessage("LeetShelf 数据已导出（不包含登录 Cookie）");
    }),

    safeCommand("leetshelf.importData", async () => {
      const selection = await vscode.window.showOpenDialog({
        title: "导入 LeetShelf 数据",
        canSelectMany: false,
        canSelectFiles: true,
        canSelectFolders: false,
        filters: { JSON: ["json"] },
      });
      if (!selection?.[0]) {
        return;
      }
      const bytes = await vscode.workspace.fs.readFile(selection[0]);
      const raw = JSON.parse(Buffer.from(bytes).toString("utf8")) as unknown;
      const mode = await vscode.window.showQuickPick(
        [
          { label: "合并", value: "merge" as const, description: "保留现有数据并导入新内容" },
          { label: "替换", value: "replace" as const, description: "用备份完全替换当前题架" },
        ],
        { title: "如何导入数据？" },
      );
      if (!mode) {
        return;
      }
      if (mode.value === "replace") {
        const confirmation = await vscode.window.showWarningMessage(
          "替换会删除当前的目录和题目数据，登录 Cookie 不受影响。",
          { modal: true },
          "继续替换",
        );
        if (confirmation !== "继续替换") {
          return;
        }
      }
      await repository.importData(raw, mode.value);
      tree.refresh();
      vscode.window.showInformationMessage("LeetShelf 数据导入完成");
    }),
  ];
}

function safeCommand(command: string, handler: (...args: any[]) => Promise<void>): vscode.Disposable {
  return vscode.commands.registerCommand(command, async (...args: any[]) => {
    try {
      await handler(...args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`LeetShelf：${message}`);
    }
  });
}

function activeSolutionTarget(repository: Repository): { problem: Problem; language: string } {
  const filePath = vscode.window.activeTextEditor?.document.uri.fsPath;
  if (!filePath) {
    throw new Error("请先打开一个 LeetShelf 解法文件");
  }
  const problem = repository.getProblems().find((item) => item.solutionFiles.includes(filePath));
  const language = languageFromFile(filePath);
  if (!problem || !language) {
    throw new Error("当前编辑器不是 LeetShelf 解法文件");
  }
  return { problem, language };
}

async function resolveFolder(repository: Repository, node?: TreeNode): Promise<Folder | undefined> {
  if (node?.type === "folder") {
    return node.folder;
  }
  const picked = await vscode.window.showQuickPick(
    repository.snapshot().folders.map((folder) => ({ label: folderPath(repository, folder), folder })),
    { title: "选择文件夹" },
  );
  return picked?.folder;
}

async function resolveProblem(repository: Repository, node?: TreeNode): Promise<Problem | undefined> {
  if (node?.type === "problem") {
    return repository.getProblem(node.problem.id);
  }
  const picked = await vscode.window.showQuickPick(
    repository.getProblems().map((problem) => ({
      label: `${problem.frontendId}. ${problem.title}`,
      description: problem.site,
      problem,
    })),
    { title: "选择题目", matchOnDescription: true },
  );
  return picked?.problem;
}

async function pickFolders(
  repository: Repository,
  selectedFolderIds: string[],
): Promise<string[] | undefined> {
  const folders = repository.snapshot().folders;
  if (folders.length === 0) {
    const create = await vscode.window.showInformationMessage("还没有普通文件夹，题目将放入“未归档”。", "继续");
    return create === "继续" ? [] : undefined;
  }
  const selected = await vscode.window.showQuickPick(
    folders.map((folder) => ({
      label: folderPath(repository, folder),
      picked: selectedFolderIds.includes(folder.id),
      folderId: folder.id,
    })),
    {
      title: "选择题目所属文件夹（可多选）",
      canPickMany: true,
      matchOnDescription: true,
    },
  );
  return selected?.map((item) => item.folderId);
}

function folderPath(repository: Repository, folder: Folder): string {
  const names = [folder.name];
  let parentId = folder.parentId;
  const visited = new Set<string>([folder.id]);
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = repository.getFolder(parentId);
    if (!parent) {
      break;
    }
    names.unshift(parent.name);
    parentId = parent.parentId;
  }
  return names.join(" / ");
}

async function pickSite(title: string): Promise<LeetCodeSite | undefined> {
  const selected = await vscode.window.showQuickPick(
    [
      { label: "LeetCode 中国站", description: "leetcode.cn", site: "leetcode.cn" as const },
      { label: "LeetCode 国际站", description: "leetcode.com", site: "leetcode.com" as const },
    ],
    { title },
  );
  return selected?.site;
}

async function pickAccount(repository: Repository, title: string) {
  const accounts = repository.getAccounts();
  if (accounts.length === 1) {
    return accounts[0];
  }
  const selected = await vscode.window.showQuickPick(
    accounts.map((account) => ({
      label: account.username,
      description: account.site,
      account,
    })),
    { title },
  );
  return selected?.account;
}
