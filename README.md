# AstraRouter

> 连接远方，照料身边。 · By **Catnipent**

**一台兼具软路由、无线感知与边缘 AI 的家庭智能网关。** AstraRouter 以 RK3576 为核心，结合 Wi-Fi CSI、NPU 本地推理和 Pi Agent 云端协同，让家庭网络成为感知环境、处理事件和连接远方的基础设施。

[项目架构](#整体架构) · [当前实测](#当前实测进度) · [CSI 实时实验台](#csi-无线感知) · [产品与硬件](#产品愿景与概念设计) · [开发入口](#开发与测试)

当前仓库为 Apache-2.0 社区原型，面向开发者与研究者，可扩展 Skills、功能模块和硬件外设。商业版概念设计展示未来产品目标。板端实测配置为 LubanCat-3、RK3576、4 GB RAM、Debian 12 Lite、Linux `6.1.99-rk3576` 和 Intel AX210。

## 当前实测进度

| 模块 | 已实现或实测 | 下一步 |
| --- | --- | --- |
| Router | Wi-Fi AP、WPA2、DHCP、DNS、NAT；真实手机 HTTPS 联网曾通过 | 自动配网、持续吞吐测试、透明代理 |
| Controller | 单 Node 宿主、Worker 生命周期、生产消费消息总线、调度、持久任务队列、日志、内存监视 | 完整故障恢复与资源联调 |
| CSI | FW71 下 AP 与连续多帧 CSI 共存；实时采集、波形、热图及运动变化实验台 | 常驻采集接入、人体运动准确率、长稳与网络性能 |
| NPU Worker | RKLLM 单模型服务与 Pi SDK 适配、skills、失败兜底 | 稳定决策与真实事件驱动 |
| Agent Worker | Pi SDK / DeepSeek 文本调用、按需唤醒、云调用预算 | 可靠网络出口、可执行工具和完整闭环 |
| Tunnel | wireguard-go，Windows 模拟云端握手与 SSH 访问 | 公网云端及家庭子网访问 |
| Setup | 六个 TypeScript 模块的构建、测试和部署入口 | 通用离线安装与首次开机配置 |

Mac 最新全量 93 项 TypeScript 测试通过。实机证据和各模块的验收边界见 [VALIDATION](docs/VALIDATION.md)，历史连续运行反馈见 [日志复核](docs/evidence/csi-review/LONG-RUN-20261223.md)。

## 整体架构

![AstraRouter 实际架构](docs/architecture.svg)

[打开可缩放 HTML 图](docs/architecture.html) · [下载 SVG](docs/architecture.svg)

业务模块运行于一个 Node.js 进程，Controller 主线程负责生命周期、消息总线、调度、持久队列、日志与内存预算。Router、NPU、隧道管理和 CSI 预检分别使用 Worker Threads。云端 Agent 按需创建线程，任务完成后退出。

网络报文由 Linux 内核及原生路由组件转发。RKLLM 以单独的原生服务使用板载 NPU，保持一份模型常驻。

## 硬件与 3D 装配

![LubanCat 3 + AX210 3D 装配示意](docs/ax210-assembly.jpg)

[离线交互式 3D 查看器](hardware/ax210/) 可以旋转、切换装配面/主板面/接口视角，并模拟 AX210 插拔。模型是装配示意，不是机械结构图或加工图；尺寸、铜柱、散热器和天线净空仍以实物与厂商文档为准。

## CSI 无线感知

![AX210 连续 CSI 实测热图](src/csi-worker/visualization/output/csi-continuous-fw71.png)

**一张 AX210 同时提供 Wi-Fi AP 和 CSI 感知。** 当人体移动穿过无线传播路径，接收端估计的各子载波幅度和相位会发生变化。固定 Wi-Fi 客户端可作为实验信号源；常在线 IoT 设备也可承担这个角色。

- 在 RK3576 的原厂内核上保留 stock `iwlwifi.ko` 与 9 个 MSI-X RX 队列，使用窄移植 `iwlmvm.ko` 和官方 API 71 固件 `71.058653f6.0`。
- 2026-12-01 板端 AP 共存窗口连续采到 64 帧，HT20 纯监听窗口连续采到 48 帧，均为真实 CSI。原始 API 72 条件仅出一帧，129 个历史样本的哈希及矩阵结构已经复核。
- 2026-12-23 增加 [实时运动感知实验台](src/csi-worker/live/)，通过 AX210 实机持续采集数据，展示子载波幅度、CSI 热图和静止基线下的运动分数。本轮实测网页收到超过 11,000 帧，并观察到驱动无效帧为零。[实时实验快照](docs/evidence/csi-review/LIVE-MOTION-20261223.md) 目前人体存在、活动分类与长期准确率仍需受控验证。

[FW71 固件与实测复核](docs/evidence/csi-review/FW71-VERIFICATION.md) · [连续 CSI 矢量图](src/csi-worker/visualization/output/csi-continuous-fw71.svg) · [历史试验](src/csi-worker/visualization/README.md)

## 产品愿景与概念设计

商业版设计愿景包含家用 TokenHub（账号与 API Key 的统一管理）、Wi-Fi CSI 空间感知和开箱即用的家庭边缘管家。视频和效果图展示目标产品形态。

<p align="center">
  <a href="docs/showcase/astrarouter-preview.mp4">
    <img src="docs/showcase/astrarouter-preview.gif" alt="AstraRouter Concept Video Preview" width="100%" />
  </a>
  <br />
  <sub>点击动图或下载观看：<a href="docs/showcase/astrarouter-preview.mp4">56.6s 完整概念视频（MP4）</a> · <a href="docs/showcase/astrarouter-tokenhub.mp4">11s 家用 TokenHub 核心片段（MP4）</a> · <a href="docs/showcase/astrarouter-features.mp4">38s 功能总篇（MP4）</a></sub>
</p>

| 《小王子》B-612 概念主视觉 | 八层拆解与细节展示 |
| --- | --- |
| ![AstraRouter Concept Hero](docs/showcase/astrarouter-concept-hero.png) | ![AstraRouter Exploded Architecture](docs/showcase/astrarouter-exploded-view.png) |

**外壳 3D 打印套件**包含 STL、多色 `.3mf` 切片工程与鲁班猫 3 实装底座，见 [`hardware/enclosure_3d_print/`](hardware/enclosure_3d_print/)。

## 目录

| 目录 | 责任 |
| --- | --- |
| [src/controller](src/controller) | 单进程宿主、监督、日志、API、调度、队列、内存监控、消息总线与网关 |
| [src/router](src/router) | 管理网页、配置校验、linux-router 适配、Wi-Fi/DHCP/NAT |
| [src/npu-worker](src/npu-worker) | 小模型 Pi SDK 适配、skills、事件 loop、模型清单 |
| [src/agent-worker](src/agent-worker) | DeepSeek / Pi SDK 调用与短生命周期线程 |
| [src/tailscaled](src/tailscaled) | 用户态 WireGuard 生命周期、状态与离线配置模板 |
| [src/csi-worker](src/csi-worker) | AX210 驱动、CSI 预检、原生 collector、实时观测网页与实验记录 |
| [src/setup](src/setup) | 统一构建/部署入口说明；实际安装脚本在 `scripts/` |
| [docs](docs/) | 架构、运行、网络、复现、上游来源和板端证据 |
| [hardware/ax210](hardware/ax210/) | LubanCat 3 + AX210 3D 装配、离线查看器、Blender 源文件和渲染 |
| [hardware/enclosure_3d_print](hardware/enclosure_3d_print/) | 小王子主题外壳 3D 打印分件 STL、多色 `.3mf` 切片工程与实装底座 |
| [docs/showcase](docs/showcase/) | 产品概念视频、家用 TokenHub 演示片段、概念主图与八层爆炸图 |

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

## 运行与复现

- [运行说明](docs/RUNTIME.md) · [网络连接](docs/NETWORK.md) · [源码复现与依赖](docs/REPRODUCING.md) · [上游来源](docs/UPSTREAM.md)
- [CSI 交接](docs/CSI-FTM-HANDOFF.md) · [验证证据](docs/evidence/) · [源码与产物归档](docs/ARCHIVE.md)
- 板端核心服务使用 320 MiB RAM 上限和 2 核 CPU 配额，独立 RKLLM 服务另计。模型按需选择一个下载，详见 [模型清单](src/npu-worker/models/)。
- 管理界面默认监听板端 `127.0.0.1:18001`。密码、VPN 私钥和 API Key 由环境私有配置提供。CSI 候选驱动实验需要有线管理通道和自动回滚。

## 许可证

[Apache-2.0](LICENSE)。归档的第三方源码和固件遵循各自的许可证及来源说明。
