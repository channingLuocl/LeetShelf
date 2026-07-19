# LeetShelf

LeetShelf 是一个本地优先的 VS Code 刷题扩展。它把 LeetCode 题目、官方题解、远程笔记、代码编辑、样例运行和提交整合到一个工作台中，并允许你用自己的多层文件夹组织题目。

当前正式版本：**0.5.9**。

## 界面预览

![LeetShelf 题目目录、题目工作台与本地 Java 解法编辑器](docs/images/leetshelf-workbench.png)

## 功能概览

- **自定义题架**：多层文件夹、拖放排序、一题多文件夹，以及未归档、已通过、尝试过智能分组。
- **本地刷题工作台**：左侧题目与题解、右侧原生 VS Code 编辑器，支持样例运行和代码提交。
- **多语言解法**：TypeScript、JavaScript、Python 3、Java、C++、C、Go、Rust，一题可保留多份语言实现。
- **编辑辅助**：Java 语义补全、代码格式化、LeetCode 默认模板还原，以及解法文件安全删除。
- **官方题解阅读**：Markdown、LaTeX/MathML、代码语言切换、图片图集和视频原文入口。
- **远程笔记**：直接读取、创建、编辑和删除 LeetCode 中文站远程笔记，不创建本地笔记副本。
- **账号同步**：同步 `AC/TRIED` 状态，Cookie 仅存入 VS Code `SecretStorage`。
- **本地数据管理**：JSON 导出、合并导入和替换导入，便于迁移题目目录。

## 环境要求

- VS Code `1.96.0` 或更高版本。
- 能够访问 `leetcode.cn` 或 `leetcode.com`。
- 读取公开题目和公开题解通常无需登录；同步账号、远程笔记、运行和提交需要有效的 LeetCode 会话。
- Java 补全由扩展包中的 Red Hat Java Language Support 提供；首次启动需等待状态栏显示 `Java: Ready`。

## 安装

从仓库的 [`releases/`](releases/) 目录下载 `leetshelf-0.5.9.vsix`，然后在 VS Code 中执行：

1. 打开 Extensions 视图。
2. 点击右上角 `…`。
3. 选择 **Install from VSIX...**。
4. 选择 `leetshelf-0.5.9.vsix`。

也可以使用命令行：

```bash
code --install-extension leetshelf-0.5.9.vsix
```

安装或升级后执行一次 **Developer: Reload Window**。

## 开始使用

安装后点击 Activity Bar 中的书架图标：

1. 使用标题栏的文件夹按钮创建目录。
2. 点击 `+`，粘贴 LeetCode 题目链接。
3. 选择一个或多个所属文件夹。
4. 点击题目，在 VS Code 内打开“题目 / 官方题解 / 远程笔记”工作台。
5. 点击 **打开 / 创建本地解法**，直接使用 VS Code 编辑器写代码。
6. 如需访问 LeetCode 页面，可点击工作台中的 **浏览器打开**。

## 题目工作台

点击题目后会打开一个本地工作台：

- **题目**：显示题目正文和提示，内容会缓存到本机。
- **官方题解**：优先读取 LeetCode 中文站当前的官方题解文章并渲染为 Markdown 阅读页面，支持标题、列表、表格、引用、代码块、LaTeX 数学公式、图片尺寸和步骤图集；同一份题解的多语言代码使用标签页切换，并优先显示工作台当前语言；LeetCode 托管视频会显示为播放卡片并提供官方播放入口。页面会显示内容来源及原文入口。
- **远程笔记**：直接读取 LeetCode 中文站已有笔记；默认使用 Markdown 阅读视图，可切换到编辑视图，支持多篇笔记、新建、自动保存和远程删除，不把笔记正文写入 LeetShelf 本地数据库。
- **本地解法**：点击顶部按钮创建或打开解法文件，代码使用原生 VS Code 编辑器编辑。
- **语言切换**：使用右上角语言选择器创建并打开对应语言的文件；已有语言解法会保留，可随时切换。
- **删除解法**：点击解法标签右侧的 `×`。存在的文件会在确认后移到系统废纸篓，已经失效的路径会从列表中清理。
- **格式化代码**：工作台按钮和右侧编辑器标题栏按钮都会优先调用当前语言的 VS Code 格式化器；全局 `~/leetcode` 中的 Java 单文件没有可用格式化器时，会自动使用 LeetShelf 内置 Java 格式化器。结果不会自动保存，便于先检查修改。
- **还原默认模板**：用 LeetCode 当前题目、当前语言的初始代码替换本地解法；覆盖已有代码前必须确认，替换后仍可立即撤销且不会自动保存。
- **测试与提交**：修改默认样例后点击“运行样例”，或把当前选中语言的右侧代码直接提交到 LeetCode。

免费题目的正文和公开题解通常无需登录。受限题目或会员题解会根据当前导入的 LeetCode 登录状态决定是否可见。工作台顶部仍保留浏览器入口。

### 拖放

- 把文件夹拖到另一个文件夹上可以改变层级。
- 把题目拖到文件夹上时，可以选择“添加”或“移动”。
- “添加”会保留题目原来的其他文件夹。

## 连接 LeetCode 账号

LeetCode 没有面向个人扩展的 OAuth。第一版采用手动导入会话 Cookie：

1. 在浏览器中登录 `leetcode.com` 或 `leetcode.cn`。
2. 打开开发者工具。
3. 找到 **Application / 应用 → Cookies**。
4. 复制 `LEETCODE_SESSION` 的值。
5. 在 VS Code 命令面板执行 **LeetShelf: 登录 LeetCode**。
6. 选择站点并粘贴 Cookie。
7. 如果只同步题目状态或读取远程笔记，`csrftoken` 可以留空；要保存远程笔记、运行或提交代码则必须填写。

扩展会先调用 `userStatus` 验证会话。Cookie 不会进入题目数据库、导出文件、VS Code 设置或日志。

> `LEETCODE_SESSION` 等同于登录凭证。不要把它发送给第三方 API，也不要提交到 Git。

登录成功后执行 **LeetShelf: 同步账号**。同步会分页读取已通过和尝试过的题目，并自动将它们加入“未归档”分组，之后可以拖入自己的目录。

## 远程笔记

`leetcode.cn` 题目的“远程笔记”页签直接使用 LeetCode 当前账号的数据：

- 每次打开题目时从 LeetCode 拉取笔记。
- 支持一道题的多篇笔记。
- 输入停止约 1.2 秒后自动保存到 LeetCode。
- 新建笔记在首次输入内容时创建到 LeetCode。
- 删除操作会在确认后立即删除 LeetCode 远程笔记。
- 点击“刷新”可获取网页端的最新修改。

笔记正文不会写入 LeetShelf 数据文件。LeetCode 英文站目前没有中文站使用的这套笔记 GraphQL 接口，因此 `leetcode.com` 题目暂不支持远程笔记同步。

## 解法目录

默认在全局 `~/leetcode` 目录创建，不会写入当前项目：

```text
leetcode/
└── 0001-two-sum/
    ├── README.md
    ├── solution.ts
    ├── solution.py
    └── solution.cpp
```

可以修改：

```json
{
  "leetshelf.solutionRoot": "~/leetcode",
  "leetshelf.defaultLanguage": "java",
  "leetshelf.requestDelayMs": 300
}
```

支持 TypeScript、JavaScript、Python 3、Java、C++、C、Go 和 Rust。语言选择器默认显示 Java，但打开题目不会自动创建文件；只有点击“打开 / 创建本地解法”或主动切换语言时才会创建。每道题会记住当前语言，并将不同语言保存为独立文件；运行和提交自动使用当前选中的语言。扩展会优先读取 LeetCode 提供的代码模板；网络不可用时使用本地模板。

LeetShelf 扩展包会同时安装 Red Hat Java Language Support，使 `~/leetcode` 下的 Java 单文件具备代码补全、参数提示、错误诊断、悬浮文档和定义跳转。首次安装或升级后需重载 VS Code，并等待状态栏中的 Java 服务进入 Ready 状态。

即使把 `leetshelf.solutionRoot` 配置为相对路径，也会相对于用户主目录解析，不会把解法写进当前 VS Code 项目。
从旧版本升级时，如果扩展记录中已有同语言解法，首次打开会把现有内容复制到新的全局目录；原文件仍会保留，不会被删除。

## 本地数据

目录、题目、状态和解法路径保存在 VS Code 的扩展全局存储目录中。使用下面的命令进行可移植备份：

- **LeetShelf: 导出数据**
- **LeetShelf: 导入数据**

导出的 JSON 不包含登录 Cookie。

数据与凭证的保存位置、网络请求范围和删除行为详见 [隐私与安全说明](docs/PRIVACY.md)。

## 已知限制

- LeetShelf 使用 LeetCode 网站的非公开接口，站点接口变更后可能需要升级扩展。
- `leetcode.com` 暂不支持 `leetcode.cn` 使用的远程笔记接口。
- LeetCode 托管视频需要短期播放凭证，因此扩展提供官方文章播放入口，不在本地直接嵌入视频流。
- 非 Java 语言的格式化和语义补全依赖用户安装的对应 VS Code 语言扩展；Java 额外提供内置格式化后备方案。

## 开发

```bash
npm ci
npm test
npm run package
```

按 `F5` 可以在 Extension Development Host 中调试。

贡献和发布流程分别见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [docs/RELEASING.md](docs/RELEASING.md)。

## 说明

LeetShelf 使用 LeetCode 网站自身的非公开 GraphQL 接口，不受 LeetCode 官方支持。接口变化可能导致同步暂时失效。扩展只在用户操作时请求接口，并在分页之间保留请求间隔。

本项目与 LeetCode 没有隶属、赞助或官方合作关系。
