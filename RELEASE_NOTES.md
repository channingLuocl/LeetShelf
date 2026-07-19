# LeetShelf 0.5.9

发布日期：2026-07-17

这是 LeetShelf 的首个正式内部发布版本，覆盖从题目整理到本地编码、运行、提交、题解阅读和远程笔记同步的完整刷题流程。

## 主要能力

- 自定义多层题目文件夹、拖放组织和智能状态分组。
- LeetCode 风格的题目工作台与右侧原生代码编辑器。
- 一题多语言解法，默认 Java，解法统一保存在 `~/leetcode`。
- 样例运行、代码提交、结构化判题结果。
- 当前 LeetCode 中文站官方题解文章，支持 Markdown、LaTeX、矩阵、图片图集和多语言代码切换。
- LeetCode 中文站远程笔记双向同步。
- Java 代码补全与内置格式化后备方案。
- 默认模板还原、解法安全删除和 JSON 数据备份。

## 安装

```bash
code --install-extension releases/leetshelf-0.5.9.vsix
```

安装后执行 **Developer: Reload Window**。首次使用 Java 补全时，请等待状态栏显示 `Java: Ready`。

## 校验

发布安装包的 SHA-256 摘要记录在 `releases/SHA256SUMS`。

## 兼容性与限制

- 需要 VS Code `1.96.0+`。
- 依赖 LeetCode 非公开接口，不受 LeetCode 官方支持。
- `leetcode.com` 暂不支持中文站远程笔记接口。
- LeetCode 视频通过官方文章播放。

完整变更历史见 [CHANGELOG.md](CHANGELOG.md)。
