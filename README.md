# AstraRouter

> 连接远方，照料身边。 · By **Catnipent**

AstraRouter 是一个跑在 **LubanCat-3 / RK3576** 上的家庭智能软路由与边缘管家项目：网络数据面保持独立、尽量简单；**家用 TokenHub 算力分发**、本地小模型与云端大模型按需参与状态判断与全屋协同，但不接管转发报文。

> **开源社区版 vs 商业版说明**：本 GitHub 仓库为 **AstraRouter 社区开源原型版（Apache-2.0）**，定位为开放试验场——允许极客与开发者自由魔改固件、接入遵循规范的小程序（Skills/Apps）与硬件外设，不承诺生产级稳定性；下方视频与概念图展示的为 **Catnipent 商业版（目标成品形态）**，聚焦工业级开箱即用体验、7×24 稳定性与质控交付。**当前板端仍处于开发原型阶段，不是 OpenWrt/LuCI 的替代品，也不是开箱即用路由固件。** 板卡实测 4 GB RAM、Debian 12、Linux `6.1.99-rk3576`。

## 商业版目标形态与概念演示（Concept Preview）

> 以下概念图、爆炸图与预览视频展示 **Catnipent AstraRouter 商业版** 的目标工业设计、**家用 TokenHub（账号反代分发 + API Key 流向追踪）** 与 **Wi-Fi CSI 无摄像头空间守护** 愿景；当前社区仓库开发板的真实进度与验收边界请以紧随其后的「现在能做什么」及 [VALIDATION](docs/VALIDATION.md) 为准。

<p align="center">
  <a href="docs/showcase/astrarouter-preview.mp4">
    <img src="docs/showcase/astrarouter-preview.gif" alt="AstraRouter Apple-Style Concept Video Preview" width="100%" />
  </a>
  <br />
  <sub>点击动图或下载观看：<a href="docs/showcase/astrarouter-preview.mp4">56.6s 完整概念视频（MP4）</a> · <a href="docs/showcase/astrarouter-tokenhub.mp4">11s 家用 TokenHub 核心片段（MP4）</a> · <a href="docs/showcase/astrarouter-features.mp4">38s 功能总篇（MP4）</a></sub>
</p>

| 《小王子》B-612 概念主视觉 | 苹果风八层精密拆解与正反微距 |
| --- | --- |
| ![AstraRouter Concept Hero](docs/showcase/astrarouter-concept-hero.png) | ![AstraRouter Exploded Architecture](docs/showcase/astrarouter-exploded-view.png) |

> **外壳 3D 打印套件**：可直出切片的毫米级 STL / 多色 `.3mf` 文件（含鼠尾草绿主壳、小王子星冕与鲁班猫 3 实装 M2.5 底盘）已同步开源至 [`hardware/enclosure_3d_print/`](hardware/enclosure_3d_print/)。

## 现在能做什么（社区版板端实测基线）

| 方面 | 当前结果 | 边界 |
| --- | --- | --- |
| Router 数据面 | 手机 WPA2 握手、DHCP、DNS、NAT、HTTPS 实测通过 | AP 吞吐、长期稳定性和重启恢复未测 |
| 统一宿主 | 一个 Node 进程 + Worker Threads；Mac 当前 93 项、板端此前 93 项测试通过 | 不是 24 小时稳定性认证 |
| 本地小模型 | 既有 RKLLM 服务可返回文本；Pi SDK 适配已接通 | 完整 skills 决策 15 秒超时，回退为 `record` |
| 云端 Agent | DeepSeek 文本调用通过；Controller 的预算、鉴权、崩溃拉起已实测 | 没有自动工具执行，未验证完整云端链路 |
| WireGuard | 用户态 `wireguard-go` 已安装；与 Windows 模拟云端真实握手 | 公网云端、手机完整 VPN、家庭子网转发未验证 |
| AX210 / AP | AX210 已枚举；AP 与真实手机接入通过 | PCIe 曾接触松动；不能据此宣称自动恢复 |
| AX210 / CSI | **同一次驱动加载连续多帧与 AP 热点共存实测打通**（`71.058653f6.0` 固件：AP 共存 64 帧、HT20 48 帧，`invalid=0`） | 尚未常驻接进 Node `csi-worker`；持续 CSI 下的 AP 吞吐/长稳待测 |
| 长期使用 | 用户反馈约两周运行无问题；2026-12-23 核心服务 `NRestarts=0`、无线收发错误/丢弃为 0 | 当前启动约 80 分钟，保留日志及板端时钟不足以独立证明完整两周。[日志复核](docs/evidence/csi-review/LONG-RUN-20261223.md) |
| FTM | 未实现 | 没有距离或对端角色验收 |

## 整体架构

![AstraRouter 实际架构](docs/architecture.svg)

[打开可缩放 HTML 图](docs/architecture.html) · [下载 SVG](docs/architecture.svg)

所有已实现的 TypeScript 模块运行在 **一个 Node.js 进程 + Worker Threads** 中。主线程管理生命周期、持久化唤醒队列、API 和内存预算；Router、NPU 监测、隧道状态各占一个线程，大 Agent 按需创建线程，完成后退出。线程不是权限隔离边界。

转发报文不经过 Node、模型或线程消息；控制逻辑失败不能当作真实网络已通过。既有 RKLLM 和原生网络服务是独立进程，不重复加载模型。

## 硬件与 3D 装配

![LubanCat 3 + AX210 3D 装配示意](docs/ax210-assembly.jpg)

[离线交互式 3D 查看器](hardware/ax210/) 可以旋转、切换装配面/主板面/接口视角，并模拟 AX210 插拔。模型是装配示意，不是机械结构图或加工图；尺寸、铜柱、散热器和天线净空仍以实物与厂商文档为准。

## AX210 CSI：同加载连续采集已打通与当前边界

![同一次驱动加载连续 CSI 与 2×2 单变量归因](src/csi-worker/visualization/output/csi-continuous-fw71.png)

[连续 CSI 大图（PNG）](src/csi-worker/visualization/output/csi-continuous-fw71.png) · [连续 CSI 矢量版（SVG）](src/csi-worker/visualization/output/csi-continuous-fw71.svg) · [历史链路诊断图](docs/csi-pipeline.svg)

2026-12-01 通过板端 **2×2 单变量对照试验** 定位并解决了前序 26 轮“每次加载只出一帧”的卡点：

- **固件版本对照**：API 72（含板载 `72.a764baac.0` 与旧版 `72.daa05125.0`）在本板组合下首帧后停止产生已知 CSI 通知，开启 `power_scheme=1` 后仍只有一帧。API 71 恢复连续采集；闭源微码内部故障机制仍待确认。
- **零内核重编修复**：在保持原厂 `iwlwifi.ko`（`rx_queues=9` MSI-X 多队列、`amsdu_size=0`）不变的前提下，切换至原厂支持范围内的官方正式分支固件 **`iwlwifi-ty-a0-gf-a0-71.ucode`（`71.058653f6.0`，`release/core68::058653f6`）**，窄移植候选 `iwlmvm.ko` 立即恢复同加载连续输出：
  - **AP 热点共存（`apfw71ps1`）**：`AstraRouter-Test` AP 在线关联客户端期间，单次加载直接打满采集器单轮上限 **64 帧**（`2×1×52` NOHT20，64 个唯一 SHA256）。
  - **HT20 纯监听（`fw71ps1b`）**：10.2 秒窗口内单次加载连续采集 **48 帧**（`2×2×56` MIMO2，`headers=48, chunks=192, rx_enqueued=240, rx_dispatched=240, invalid=0`）。
  - **默认节能模式对照（`iso20261201-fw71ps2`）**：`power_scheme=2` 下 8 秒 AP 窗口同样连续采集 **16 帧**（`invalid=0`），证实决定性因素是固件版本而非节能参数。
- **2026-12-23 复核**：129 个原始样本的 SHA256 和矩阵结构再次核对通过，API 71 官方固件来源已固定至 `8b07c1fb1d8de4259611a0cccaeda893d792cd91`。当前板子已恢复原厂固件和 AP；常驻 CSI Worker 尚待集成。[FW71 复核与下载](docs/evidence/csi-review/FW71-VERIFICATION.md) · [原始样本归档](docs/evidence/csi-review/RAW-ARCHIVE.md)

![18 个历史单帧试验总览](src/csi-worker/visualization/output/csi-trial-overview.png)

[历史单帧总览 PNG](src/csi-worker/visualization/output/csi-trial-overview.png) · [SVG 矢量版](src/csi-worker/visualization/output/csi-trial-overview.svg)

上图保留 2026-11-28—29 在 `72.ucode` 下的 26 个历史实验窗口归档（上 11 行 NOHT `2×1×52`，下 7 行 HT `2×2×56`，每行一个独立窗口）。生成方式与数据校验见 [可视化说明](src/csi-worker/visualization/README.md)。

## 目录

| 目录 | 责任 |
| --- | --- |
| [src/controller](src/controller) | 单进程宿主、监督、日志、API、调度、队列、内存监控、消息总线与网关 |
| [src/router](src/router) | 管理网页、配置校验、linux-router 适配、Wi-Fi/DHCP/NAT |
| [src/npu-worker](src/npu-worker) | 小模型 Pi SDK 适配、skills、事件 loop、模型清单 |
| [src/agent-worker](src/agent-worker) | DeepSeek / Pi SDK 调用与短生命周期线程 |
| [src/tailscaled](src/tailscaled) | 用户态 WireGuard 生命周期、状态与离线配置模板 |
| [src/csi-worker](src/csi-worker) | CSI/FTM 只读预检；AX210 候选驱动、原生 collector、连续 CSI 可视化与证据 |
| [src/setup](src/setup) | 统一构建/部署入口说明；实际安装脚本在 `scripts/` |
| [docs](docs/) | 架构、运行、网络、复现、上游来源和板端证据 |
| [hardware/ax210](hardware/ax210/) | LubanCat 3 + AX210 3D 装配、离线查看器、Blender 源文件和渲染 |
| [hardware/enclosure_3d_print](hardware/enclosure_3d_print/) | 小王子主题外壳 3D 打印分件 STL、多色 `.3mf` 切片工程与实装底座 |
| [docs/showcase](docs/showcase/) | Apple 风成品概念视频、家用 TokenHub 演示片段、概念主图与八层爆炸图 |

源码、构建入口与产物按模块归档。先读 [归档索引](docs/ARCHIVE.md)、[复现指南](docs/REPRODUCING.md) 和 [上游导读](docs/UPSTREAM.md)。第三方快照保留来源、版本、哈希和许可证；模型权重按需下载，不塞进 Git。

## 开发与测试

需要 Node 24+ 和锁定的 npm 依赖：

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

这会构建六个 TypeScript 模块并运行 93 项测试，不会启动热点、模型或 VPN。生成文件在各模块 `dist/`，是可再生产物，不进 Git。

板端是实际运行环境，Mac 只做编辑、下载和 Git 中转。板端安装入口：

```sh
bash scripts/runtime-install.sh
```

执行前先读 [运行说明](docs/RUNTIME.md)、[Router](docs/router.md) 和 `src/setup/README.md`。安装会改变本机服务；不要直接照搬开发机的绝对路径、接口名或网段到另一台设备。

## 运行边界

- 管理界面默认只监听 `127.0.0.1:18001`，通过 SSH 转发访问。
- 密钥、Wi-Fi 密码、VPN 私钥和云 API key 只放在板外私有配置，不进入源码、Git 或日志。
- 新服务 `MemoryHigh=192MiB`、`MemoryMax=320MiB`、`Swap=0`，CPU 限制为两个逻辑核、`CPUQuota=200%`；不含既有 RKLLM 服务，整板余量要单独看。
- **模型只选一个下载，切勿全部下载。** 七个权重合计约 11 GB；文件大小不是推理内存。见 [模型目录](src/npu-worker/models)。
- CSI/FTM 仍是实验功能。不要在没有维护窗口、自动回滚和有线上网通道的情况下加载候选模块。

## 证据与继续研究

- 验收规则、历史基线和“什么不算通过”：[VALIDATION](docs/VALIDATION.md)
- 板端原始日志和失败记录：[docs/evidence](docs/evidence/)
- CSI 交接 Prompt（范围、约束、验收标准）：[CSI-FTM-HANDOFF](docs/CSI-FTM-HANDOFF.md)
- 源码快照与可复现性：[ARCHIVE](docs/ARCHIVE.md) · [REPRODUCING](docs/REPRODUCING.md) · [UPSTREAM](docs/UPSTREAM.md)

当前下一阶段重点是把已验证的 **`71.ucode` + 候选 `iwlmvm.ko` 连续 CSI 采集流** 受控接入 Node 侧 `src/csi-worker`（有界环形缓冲与事件触发），并补齐持续 CSI 下的 AP 吞吐/时延对照、FTM、24 小时稳定性和公网远控闭环。

2026-11-28 15:25 板子曾异常重启，原因未确认；随后 PCIe 接触松动，用户插回后 15:46 重新枚举并恢复热点。这次人工重探测不能算自动开机恢复通过。

## 许可证

Apache-2.0 license
