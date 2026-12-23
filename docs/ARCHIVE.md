# 仓库归档索引

这份索引说明 2026-11-29 工作树里到底保存了什么、哪些只是第三方源码、哪些结论已经过实测，以及哪些内容故意不进 Git。它是归档说明，不是功能验收报告。

## 目录

| 路径 | 内容 |
| --- | --- |
| [src/controller](../src/controller/) | 单 Node 进程宿主、监督、API、队列、内存监控、消息总线 |
| [src/router](../src/router/) | 管理网页、配置校验、linux-router 适配、Wi-Fi/DHCP/NAT |
| [src/npu-worker](../src/npu-worker/) | 小模型 Pi SDK 适配、skills、模型清单、RKLLM 候选源码 |
| [src/agent-worker](../src/agent-worker/) | DeepSeek / Pi SDK 调用与短生命周期线程 |
| [src/tailscaled](../src/tailscaled/) | 用户态 WireGuard 生命周期、状态与离线配置模板 |
| [src/csi-worker](../src/csi-worker/) | CSI/FTM 只读预检；AX210 候选驱动、collector、单帧可视化和证据 |
| [src/setup](../src/setup/) | 统一构建/部署入口说明 |
| [docs](../docs/) | 架构、运行、网络、复现、上游来源和板端证据 |
| [scripts](../scripts/) | 安装、校验与受控运维脚本 |

## 已归档的源码和产物

- **自有代码**：TypeScript 模块、Bash 后端、systemd 单元、测试和板端脚本。
- **Pi SDK 1.6.1**：[upstream/pi-sdk](../src/agent-worker/upstream/pi-sdk/)，从实际 npm source map 还原的 220 个文件；运行仍用根目录锁定的依赖，不另装一份 SDK。
- **WireGuard**：[tailscaled/native](../src/tailscaled/native/)，Debian 精确源包、展开源码、packaging、许可证和 ARM64 `.deb`。
- **AX210 CSI**：[csi-worker/native](../src/csi-worker/native/)，厂商 6.1.99-rk3576 iwlwifi 子树、独立补丁、C 测试、构建脚本、ARM64 `.ko`、generic-netlink collector。
- **RKLLM 候选**：[npu-worker/native/rkllm-chat](../src/npu-worker/native/rkllm-chat/)，板端回传 C# 源码、补丁、受限构建产物和 MIT 许可；原工程 commit 未知，已如实标注。2026-11-29 又从板端补回未打补丁的完整原工程（含 Angular UI、Dockerfile、packaging）到 `original/`。
- **linux-router**：[router/upstream/linux-router](../src/router/upstream/linux-router/)，固定原文件、哈希和许可证。
- **硬件 3D**：[hardware/ax210](../hardware/ax210/)，用户提供的 LubanCat 3 + AX210 离线 Three.js 查看器、GLB、Blender 源文件和渲染；模型是装配示意，不是结构图。
- **概念展示与打印件**：[docs/showcase](showcase/)、[hardware/enclosure_3d_print](../hardware/enclosure_3d_print/)，包含成品概念图、视频、整机 GLB/Blender 源文件和 STL/3MF 切片资料。
- **CSI 最新复核**：[FW71 固件与连续采集](evidence/csi-review/FW71-VERIFICATION.md)、[长期使用反馈与日志复核](evidence/csi-review/LONG-RUN-20261223.md)，固定固件来源、129 个样本的实算校验和板端运行状态。
- **板端证据**：[docs/evidence](../docs/evidence/)，包含构建/测试日志、无线实验、PCIe 失联、控制器和网络验收记录。
- **板端私有缓存**：`~/Library/Caches/AstraRouter/board-20261129/`，26 个 CSI 试验窗口、18 个原始 `.csiraw`、11 个历史模块构建、固件和 Wi-Fi 配置。权限 `0700`，不进入 Git；清单见 [RAW-ARCHIVE](evidence/csi-review/RAW-ARCHIVE.md)。

第三方快照是只读参考或受记录补丁约束的构建输入，不能用文件数量夸大自研代码量。许可证和署名保留在各目录；自算 SHA256 只证明本地文件一致，不等于发布者签名或运行正确。

## 本次归档时的复核

2026-11-29 在 Mac 工作树执行：

```sh
npm test
python3 scripts/verify-source-snapshots.py
cc -O2 -Wall -Wextra -o /tmp/csi-reassembly-test \
  src/csi-worker/native/reviewed-20261128/tests/csi-reassembly-test.c
/tmp/csi-reassembly-test
```

结果：六个 TypeScript 模块构建通过，93 项测试全过；7 个源码/产物清单共 687 个条目通过 SHA256 和大小核对；CSI 重组/边界 C 测试 `PASS`。这些结果只覆盖对应代码和静态输入，不代表板端连续 CSI、AP 吞吐、FTM 或 24 小时稳定性通过。

## 当前无线状态

AX210 已枚举，AP 和手机 DHCP/DNS/HTTPS 曾实测通过。2026-12-01 的对照确认在本板驱动组合中 API 72 只出一帧，保持原厂 `iwlwifi.ko`（`rx_queues=9` MSI-X 多队列）并受控加载官方 `71.058653f6.0` 后，**同一次驱动加载内的连续多帧 CSI 与 AP 热点共存均已实测通过**（AP 共存 64 帧、HT20 48 帧、默认 `ps=2` AP 8s 16 帧）。2026-12-23 再次确认 129 个样本的哈希及解码，固件内部具体故障机制待进一步证实。

详见 [CSI 连续采集状态](evidence/csi-review/CONTINUITY-STATUS.md) 和 [native/STATUS.md](../src/csi-worker/native/reviewed-20261128/STATUS.md)。所有试验都恢复了原厂模块、固件和热点，尚未把实验产物写入持久开机配置。

## 故意不进入 Git

- `node_modules/`、各模块 `dist/`、`.runtime/`、`data/`、`logs/`：可再生或运行时数据。`docs/evidence/**/logs/` 下明确归档的板端证据日志是例外，由 `.gitignore` 逐目录放行。
- `vendor/`：Node 二进制、npm 缓存、完整 Pi 源码等大体积中转文件。
- 模型权重（`*.rkllm`、`*.rknn`）和固件 `.ucode`：许可、体积和运行内存都不适合放进仓库。
- `.env`、私钥、VPN/代理凭据、DeepSeek API key、Wi-Fi 密码。
- 原始 CSI 样本、完整内核转储和含设备标识的私有日志；仓库只保留去标识摘要、哈希和必要失败行。

需要这些私有输入时，按各模块 README 的来源、版本和 SHA256 重新取得，不要从公开仓库反推。

## 上游与复现

- [复现指南](REPRODUCING.md)：构建入口、六个模块的源码/产物对应表和原生组件边界。
- [上游导读](UPSTREAM.md)：固定版本、链接、许可证与快照范围。
- [验收规则](VALIDATION.md)：什么算通过、哪些只是历史基线。
- [CSI/FTM 交接 Prompt](CSI-FTM-HANDOFF.md)：继续研究时直接交给新会话的范围、约束和验收标准。
