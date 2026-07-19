import * as vscode from "vscode";
import type { Problem } from "../models";
import type { Repository } from "../storage/Repository";
import { LeetCodeClient, type LeetCodeCredentials } from "../leetcode/LeetCodeClient";
import { problemUrl } from "../leetcode/url";
import { languageFromFile, languageInfo, normalizeLanguage, solutionFileName } from "./languages";
import { formatWithBundledFormatter } from "./formatters";
import { solutionRootPath } from "./paths";

export interface LocalSolution {
  uri: vscode.Uri;
  language: string;
  code: string;
}

export class SolutionService {
  constructor(private readonly repository: Repository) {}

  async create(
    problem: Problem,
    credentials?: LeetCodeCredentials,
    selectedLanguage?: string,
  ): Promise<LocalSolution | undefined> {
    const language = normalizeLanguage(selectedLanguage ?? this.getDefaultLanguage());
    const info = languageInfo(language);
    const directory = this.solutionDirectory(problem);
    await vscode.workspace.fs.createDirectory(directory);

    const file = vscode.Uri.joinPath(directory, solutionFileName(language));
    if (!(await exists(file))) {
      const existing = await this.getSource(problem, language);
      let starter = existing?.code
        ?? problem.contentCache?.codeSnippets?.find((snippet) => snippet.langSlug === language)?.code
        ?? defaultTemplate(language, problem);
      if (!existing) {
        try {
          const details = await new LeetCodeClient(problem.site, credentials).getQuestion(problem.titleSlug);
          starter = details.codeSnippets.find((snippet) => snippet.langSlug === language)?.code
            ?? starter;
        } catch {
          // The local template is enough when LeetCode is temporarily unavailable.
        }
      }
      await vscode.workspace.fs.writeFile(file, Buffer.from(`${starter.trimEnd()}\n`, "utf8"));
    }

    const readme = vscode.Uri.joinPath(directory, "README.md");
    if (!(await exists(readme))) {
      const content = [
        `# ${problem.frontendId}. ${problem.title}`,
        "",
        `- 难度：${problem.difficulty}`,
        `- 链接：${problemUrl(problem.site, problem.titleSlug)}`,
        "",
        "## 解题思路",
        "",
        "",
        "## 复杂度",
        "",
        "- 时间复杂度：",
        "- 空间复杂度：",
        "",
      ].join("\n");
      await vscode.workspace.fs.writeFile(readme, Buffer.from(content, "utf8"));
    }

    await this.repository.recordSolutionFile(problem.id, file.fsPath);
    const document = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Two,
      preview: false,
      preserveFocus: false,
    });
    return { uri: file, language, code: document.getText() };
  }

  async format(problem: Problem, selectedLanguage?: string): Promise<LocalSolution> {
    const language = normalizeLanguage(selectedLanguage ?? this.getDefaultLanguage());
    const source = await this.getSource(problem, language);
    if (!source) {
      throw new Error("当前语言还没有本地解法，请先点击“打开 / 创建本地解法”");
    }
    const document = await vscode.workspace.openTextDocument(source.uri);
    const visibleEditor = vscode.window.visibleTextEditors.find(
      (editor) => editor.document.uri.fsPath === source.uri.fsPath,
    );
    const tabSize = typeof visibleEditor?.options.tabSize === "number" ? visibleEditor.options.tabSize : 4;
    const insertSpaces = typeof visibleEditor?.options.insertSpaces === "boolean"
      ? visibleEditor.options.insertSpaces
      : true;
    let edits = await vscode.commands.executeCommand<vscode.TextEdit[] | undefined>(
      "vscode.executeFormatDocumentProvider",
      source.uri,
      { tabSize, insertSpaces },
    );
    let usedBundledFormatter = false;
    if (!edits) {
      let formatted: string | undefined;
      try {
        formatted = await formatWithBundledFormatter(document.getText(), language, { tabSize, insertSpaces });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`内置 ${languageInfo(language).label} 格式化失败：${detail}`);
      }
      if (formatted === undefined) {
        throw new Error(`没有找到可用于 ${languageInfo(language).label} 的代码格式化器`);
      }
      usedBundledFormatter = true;
      edits = formatted === document.getText()
        ? []
        : [vscode.TextEdit.replace(
            new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)),
            formatted,
          )];
    }
    if (edits.length > 0) {
      const workspaceEdit = new vscode.WorkspaceEdit();
      workspaceEdit.set(source.uri, edits);
      if (!(await vscode.workspace.applyEdit(workspaceEdit))) {
        throw new Error("VS Code 没有成功应用格式化结果");
      }
    }
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Two,
      preview: false,
      preserveFocus: false,
    });
    vscode.window.showInformationMessage(
      edits.length > 0
        ? `已格式化 ${source.uri.path.split("/").pop()}${usedBundledFormatter ? "（LeetShelf 内置 Java 格式化器）" : ""}`
        : "代码已经是格式化状态",
    );
    return { uri: source.uri, language, code: document.getText() };
  }

  async restoreDefaultTemplate(
    problem: Problem,
    credentials?: LeetCodeCredentials,
    selectedLanguage?: string,
  ): Promise<LocalSolution | undefined> {
    const language = normalizeLanguage(selectedLanguage ?? this.getDefaultLanguage());
    const info = languageInfo(language);
    const cachedTemplate = problem.contentCache?.codeSnippets
      ?.find((snippet) => snippet.langSlug === language)?.code;
    let template = cachedTemplate;
    if (!template) {
      const details = await new LeetCodeClient(problem.site, credentials).getQuestion(problem.titleSlug);
      template = details.codeSnippets.find((snippet) => snippet.langSlug === language)?.code;
    }
    if (!template) {
      throw new Error(`LeetCode 没有提供 ${info.label} 的默认代码模板，未修改本地文件`);
    }

    const existing = await this.getSource(problem, language);
    if (existing) {
      const choice = await vscode.window.showWarningMessage(
        `将 ${existing.uri.path.split("/").pop()} 还原为 LeetCode ${info.label} 默认模板？`,
        {
          modal: true,
          detail: "当前编辑内容将被替换。还原后文件不会自动保存，可以立即使用“撤销”恢复。",
        },
        "还原默认模板",
      );
      if (choice !== "还原默认模板") {
        return undefined;
      }
    }

    const directory = this.solutionDirectory(problem);
    await vscode.workspace.fs.createDirectory(directory);
    const uri = existing?.uri ?? vscode.Uri.joinPath(directory, solutionFileName(language));
    const normalizedTemplate = `${template.trimEnd()}\n`;
    if (existing) {
      const document = await vscode.workspace.openTextDocument(uri);
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        uri,
        new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)),
        normalizedTemplate,
      );
      if (!(await vscode.workspace.applyEdit(edit))) {
        throw new Error("VS Code 没有成功还原默认模板");
      }
    } else {
      await vscode.workspace.fs.writeFile(uri, Buffer.from(normalizedTemplate, "utf8"));
      await this.repository.recordSolutionFile(problem.id, uri.fsPath);
    }
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Two,
      preview: false,
      preserveFocus: false,
    });
    vscode.window.showInformationMessage(
      existing ? `已还原 ${info.label} 默认模板，可使用“撤销”恢复` : `已创建 ${info.label} 默认模板`,
    );
    return { uri, language, code: document.getText() };
  }

  async getSource(problem: Problem, selectedLanguage?: string): Promise<LocalSolution | undefined> {
    const preferredLanguage = selectedLanguage ? normalizeLanguage(selectedLanguage) : undefined;
    const activePath = vscode.window.activeTextEditor?.document.uri.fsPath;
    const matchingFiles = preferredLanguage
      ? problem.solutionFiles.filter((file) => languageFromFile(file) === preferredLanguage)
      : problem.solutionFiles;
    const candidates = activePath && matchingFiles.includes(activePath)
      ? [activePath, ...matchingFiles.filter((file) => file !== activePath).reverse()]
      : [...matchingFiles].reverse();

    for (const filePath of candidates) {
      const uri = vscode.Uri.file(filePath);
      if (!(await exists(uri))) {
        continue;
      }
      const language = languageFromFile(filePath);
      if (!language) {
        continue;
      }
      const openDocument = vscode.workspace.textDocuments.find((document) => document.uri.fsPath === filePath);
      const document = openDocument ?? await vscode.workspace.openTextDocument(uri);
      return { uri, language, code: document.getText() };
    }
    return undefined;
  }

  getDefaultLanguage(): string {
    const configured = vscode.workspace.getConfiguration("leetshelf").get<string>("defaultLanguage", "java");
    return normalizeLanguage(configured);
  }

  private resolveSolutionRoot(): vscode.Uri {
    const configured = vscode.workspace.getConfiguration("leetshelf").get<string>("solutionRoot", "~/leetcode");
    return vscode.Uri.file(solutionRootPath(configured));
  }

  private solutionDirectory(problem: Problem): vscode.Uri {
    const directoryName = `${problem.frontendId.padStart(4, "0")}-${problem.titleSlug}`;
    return vscode.Uri.joinPath(this.resolveSolutionRoot(), directoryName);
  }
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

function defaultTemplate(language: string, problem: Problem): string {
  const heading = `${problem.frontendId}. ${problem.title}`;
  const comments: Record<string, string> = {
    python3: `# ${heading}\n\nclass Solution:\n    pass`,
    javascript: `// ${heading}\n\n/** Write your solution here. */`,
    typescript: `// ${heading}\n\n/** Write your solution here. */`,
    java: `// ${heading}\n\nclass Solution {\n}`,
    cpp: `// ${heading}\n\nclass Solution {\npublic:\n};`,
    c: `// ${heading}\n`,
    golang: `// ${heading}\n\npackage main`,
    rust: `// ${heading}\n\nimpl Solution {\n}`,
  };
  return comments[language] ?? comments.typescript;
}
