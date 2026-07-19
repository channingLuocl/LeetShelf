# 参与开发

## 本地环境

- Node.js 20 或更高版本。
- VS Code 1.96 或更高版本。

```bash
npm ci
npm test
```

按 `F5` 启动 Extension Development Host。提交变更前必须保证：

1. TypeScript 编译通过。
2. 自动化测试全部通过。
3. `npm run package` 能生成完整 VSIX。
4. 不提交 Cookie、账号数据、`~/leetcode` 解法或 VS Code 全局存储文件。

## 代码约定

- 保持 TypeScript 严格模式通过。
- 网络接口变更需要增加相应的解析或格式化回归测试。
- 覆盖、删除、提交和远程笔记写入等操作必须提供明确确认或状态反馈。
- 不把用户解法、远程笔记或登录凭证写入日志。

## 提交信息

使用简洁的祈使句描述变更，例如：

```text
fix: render aligned LeetCode formulas
feat: add Java formatter fallback
docs: publish 0.5.9 release guide
```
