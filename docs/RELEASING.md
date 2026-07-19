# 发布流程

以下流程用于生成可追踪的 LeetShelf 正式版本。

## 1. 更新版本资料

- 更新 `package.json` 与 `package-lock.json` 中的版本号。
- 更新 `CHANGELOG.md` 和 `RELEASE_NOTES.md`。
- 检查 README 中的安装包文件名与当前版本一致。

## 2. 验证和构建

```bash
npm ci
npm run verify
unzip -t leetshelf-<version>.vsix
```

还需要从最终 VSIX 解压后验证内置 Java 格式化器，避免运行时依赖遗漏。

## 3. 生成发布目录

```bash
mkdir -p releases
cp leetshelf-<version>.vsix releases/
shasum -a 256 releases/leetshelf-<version>.vsix > releases/SHA256SUMS
```

## 4. 提交与标记

```bash
git add .
git commit -m "release: v<version>"
git tag -a v<version> -m "LeetShelf v<version>"
git push origin main
git push origin v<version>
```

发布前不得提交 `node_modules/`、`dist/`、Cookie、VS Code 全局存储或用户解法目录。
