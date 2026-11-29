# Pi SDK 源码导读

`pi-sdk/` 保存两个实际使用的 npm 1.6.1 包所附 source map 中的 TypeScript `sourcesContent`，没有修改上游实现。`SOURCES.json` 记录 npm tarball URL、lockfile integrity 和每个还原文件的 SHA256；保留上游 MIT LICENSE。不是另安装一份运行依赖，也不是完整 Pi monorepo 的副本。

- `pi-sdk/pi-agent-core/src/`：Agent 状态与循环。
- `pi-sdk/pi-ai/src/`：模型接口、各 provider、流式事件。
- NPU 和 DeepSeek 共用根 `node_modules` 中由 `package-lock.json` 锁定的同一套包；源码副本只供阅读。
- 实际构建：仓库根运行 `npm ci --ignore-scripts --no-audit --no-fund`、`npm test`，不在这些上游子目录单独安装依赖。
- 如要开发 Pi 本身，使用 [官方 v1.6.1 完整源码](https://github.com/earendil-works/pi/tree/v1.6.1)，遵循其 monorepo 构建说明。这些 package.json 保留工作区脚本，不是独立 SDK 构建工程。

此快照来源于实际安装包，原始源码路径和 npm 完整性信息都在清单中；不将可移动 tag 猜作已经验证的 peeled commit。

复核已还原源码与 npm 原包：在根目录运行 `python3 scripts/verify-pi-source.py`。下载仅缓存到忽略 Git 的 vendor/pi-source，先核验 lockfile SHA512，再逐文件比对 source map 原文。
