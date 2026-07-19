import * as vscode from "vscode";
import { registerCommands } from "./commands/registerCommands";
import { AuthService } from "./leetcode/AuthService";
import { SolutionService } from "./solutions/SolutionService";
import { Repository } from "./storage/Repository";
import { LeetShelfTreeProvider } from "./tree/LeetShelfTreeProvider";
import { ProblemWorkbench } from "./webview/ProblemWorkbench";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const repository = new Repository(context);
  await repository.initialize();

  const auth = new AuthService(context.secrets);
  const tree = new LeetShelfTreeProvider(repository);
  const solutions = new SolutionService(repository);
  const workbench = new ProblemWorkbench(repository, auth, solutions, () => tree.refresh());

  const treeView = vscode.window.createTreeView("leetshelf.explorer", {
    treeDataProvider: tree,
    dragAndDropController: tree,
    canSelectMany: true,
    showCollapseAll: true,
  });
  const updateSolutionEditorContext = async (editor = vscode.window.activeTextEditor): Promise<void> => {
    const filePath = editor?.document.uri.fsPath;
    const isSolutionEditor = Boolean(filePath && repository.getProblems().some(
      (problem) => problem.solutionFiles.includes(filePath),
    ));
    await vscode.commands.executeCommand("setContext", "leetshelf.solutionEditor", isSolutionEditor);
  };

  context.subscriptions.push(
    treeView,
    workbench,
    vscode.commands.registerCommand("leetshelf.openSelectedProblem", async () => {
      const selected = treeView.selection[0];
      if (treeView.selection.length === 1 && selected?.type === "problem") {
        await workbench.show(repository.getProblem(selected.problem.id) ?? selected.problem);
      }
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => void updateSolutionEditorContext(editor)),
    ...registerCommands(context, { repository, auth, tree, solutions, workbench }),
  );
  await updateSolutionEditorContext();
}

export function deactivate(): void {}
