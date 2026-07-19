# Changelog

## 0.5.9

- Include Red Hat Language Support for Java in the LeetShelf extension pack so global `~/leetcode` Java solutions receive completion, diagnostics, hover information, and navigation.

## 0.5.8

- Bundle a standalone Java formatter for solution files under the global `~/leetcode` directory.
- Continue to prefer the configured VS Code formatter, then fall back automatically when the Java extension does not register one for an out-of-workspace file.

## 0.5.7

- Add Format Code and Restore Default Template controls to the workbench and LeetShelf solution editor title bar.
- Formatting uses the active VS Code language formatter and leaves the result unsaved for review.
- Restoring fetches the current LeetCode starter snippet, requires confirmation before replacing existing code, and remains undoable.

## 0.5.6

- Render LeetCode inline and display LaTeX with KaTeX-generated native MathML.
- Support matrices, aligned equations, annotated arrows, Chinese formula labels, subscripts, and other official-editorial math constructs.

## 0.5.5

- Parse fenced code blocks line by line so CommonMark's allowed indentation cannot make an example block swallow the following multi-language solution group.
- Keep every method's language switcher consistent in official articles such as Rotate Array.

## 0.5.4

- Group each official solution's LeetCode multi-language code fences into a compact language switcher.
- Prefer the workbench's currently selected language and remember manual code-language switches across rerenders.

## 0.5.3

- Render LeetCode-hosted video UUIDs as clear playback cards instead of broken images.
- Support LeetCode's `{:width=...}` image sizing extension.
- Render angle-bracket image sequences as horizontally scrollable step galleries without stray markup.

## 0.5.2

- LeetCode.cn official solutions now resolve through `questionSolutionOfficialArticle` and load the current `solutionArticle` instead of the legacy embedded editorial.
- Added an explicit source banner and original-article link to the official solution tab.
- Existing cached Chinese editorials without source metadata are refreshed automatically once after upgrading.
- Legacy `question.solution.content` remains only as a fallback when no current official article is available.

## 0.5.1

- Added full GFM rendering for official solutions, including mixed HTML/Markdown, tables, lists, quotes, and fenced code blocks.
- Remote notes now open in a rendered Markdown reading view with an explicit Reading/Edit switch.
- Preview refreshes from the current editor contents while autosave continues to sync with LeetCode.cn.

## 0.5.0

- Replaced the local note editor with bidirectional LeetCode.cn remote notes.
- Added remote note listing, creation, switching, debounced autosave, refresh, and confirmed deletion.
- Remote note contents are no longer written to the LeetShelf local database.
- Added explicit authentication and CSRF feedback for remote note operations.
- LeetCode.com shows an unsupported message because it does not expose the LeetCode.cn note GraphQL schema.

## 0.4.2

- The workbench language selector now defaults to Java.
- Opening a problem no longer creates a solution file automatically; creation only happens after an explicit create/open action or language change.
- Existing files for the selected language still open automatically.

## 0.4.1

- Added a delete button to every local solution chip.
- Existing files are moved to the system trash after confirmation; stale missing-file records can be removed safely.
- Duplicate filenames now include their source directory and show the full path on hover.

## 0.4.0

- Added an upper-right workbench language selector for TypeScript, JavaScript, Python 3, Java, C++, C, Go, and Rust.
- Each problem remembers its selected language and keeps independent solution files for every language.
- Run and Submit now always use the current selected language and include unsaved editor contents.
- New solutions default to the global `~/leetcode` directory; relative custom paths are also resolved under the user home directory instead of the current workspace.
- Existing same-language solution contents are copied into the new global location on first open without deleting the original file.

## 0.3.0

- Added a LeetCode-like split workspace: problem workbench on the left and the native code editor on the right.
- Added editable default test cases, remote sample execution, judge polling, and structured results.
- Added authenticated submission with runtime, memory, passed-case, error, and submission-id feedback.
- The current unsaved editor contents are used when running or submitting.

## 0.2.0

- Added an in-VS Code problem workbench with problem, official solution, and notes tabs.
- Added locally cached problem content, hints, and available official solutions.
- Added autosaving local notes and quick access to local solution files.
- Problem row clicks now open the local workbench; browser navigation remains available as a secondary action.

## 0.1.1

- Fixed problem-row clicks failing with `Actual command not found` after the tree refreshed.

## 0.1.0

- Initial local-first LeetShelf MVP.
- Nested folders, multi-folder problem organization, and drag-and-drop.
- LeetCode.com and LeetCode.cn problem import.
- SecretStorage-based session handling and account status sync.
- Local solution scaffolding and JSON backup/restore.
