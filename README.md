# AstraRouter

> 连接远方，照料身边。 · By **Catnipent**

**一台兼具软路由、无线感知与边缘 AI 的家庭智能网关。** AstraRouter 以 RK3576 为核心，结合 Wi-Fi CSI、NPU 本地推理和 Pi Agent 云端协同，让家庭网络成为感知环境、处理事件和连接远方的基础设施。

[实机演示](#实机演示) · [技术亮点](#核心技术亮点) · [项目架构](#整体架构) · [产品与硬件](#产品愿景与概念设计) · [开发入口](#开发与测试)

<p align="center">
  <img alt="RK3576" src="https://img.shields.io/badge/SoC-RK3576-2867B2" />
  <img alt="AX210" src="https://img.shields.io/badge/Wi--Fi-Intel%20AX210-0A806C" />
  <img alt="Debian" src="https://img.shields.io/badge/OS-Debian%2012-A81D33" />
  <img alt="TypeScript" src="https://img.shields.io/badge/Runtime-TypeScript-3178C6" />
  <a href="LICENSE"><img alt="Apache 2.0" src="https://img.shields.io/badge/License-Apache%202.0-56657A" /></a>
</p>

## 实机演示

<p align="center">
  <a href="docs/showcase/astrarouter-live-csi-demo.mp4"><img src="docs/showcase/astrarouter-live-csi-demo.gif" width="320" alt="AX210 真实 CSI 采集、实时波形与手部运动演示" /></a><br/>
  <a href="docs/showcase/astrarouter-live-csi-demo.mp4"><strong>观看 15 秒实机演示（MP4）</strong></a>
</p>

真实 RK3576 板端连续采集 AX210 的 CSI 数据，Mac 实时显示两路天线的子载波幅度、信号热图和运动变化状态。视频中手部运动与实时界面可共同观测。

| 16,000+ | 0 | 2 × 1 × 52 | 1 个 |
| :---: | :---: | :---: | :---: |
| 单次实验连续 CSI 帧数 | 驱动无效帧（实测快照） | AP 模式 CSI 矩阵 | Node.js 业务进程 |

## 核心技术亮点

- **一张无线网卡，两类能力。** Intel AX210 同时提供家庭 Wi-Fi AP 和连续 CSI 采集，在真实连接手机的条件下完成实验验证。
- **无摄像头无线感知。** 以 CSI 子载波幅度变化构建实时信号、时序热图与运动变化检测，形成从射频到可视化的完整实验链路。
- **轻量级边缘智能。** RK3576 NPU 运行 Qwen2.5-1.5B，Pi SDK 接通本地 RKLLM 和云端 DeepSeek，将事件判断与按需唤醒集中在统一控制层。
- **面向家庭的智能网络基础设施。** 实现 Linux 软路由、DHCP、DNS、NAT、用户态 WireGuard 加密组网，以及模块化的生产消费消息总线、任务队列和资源监测。
- **硬件与软件一体化。** 支持可扩展 Worker、Skills、硬件外设与可复现构建，提供板卡装配模型及开源 3D 打印外壳设计。

## 实机验证成果

| 模块 | 已验证能力 |
| --- | --- |
| Router | 手机关联 WPA2 热点、DHCP、DNS、NAT、HTTPS 上网 |
| CSI Worker | 原厂内核窄移植、AX210 FW71、AP 共存持续采样、实时波形与热图 |
| Controller | 单 Node 进程 + Worker Threads、消息总线、调度、日志、持久队列和内存监视 |
| NPU Worker | Qwen2.5-1.5B RKLLM 推理服务、Pi SDK 接入、事件监测与 skills 加载 |
| Agent Worker | Pi SDK / DeepSeek 真实文本调用及既有队列唤醒链路 |
| Tunnel | wireguard-go 与 Windows 模拟云端真实加密握手和远程 SSH |
| Setup | 6 个 TypeScript 模块统一构建，93 项自动化测试通过 |

详细的实验配置、来源、复现步骤和验收记录收录在 [VALIDATION](docs/VALIDATION.md) 与 [实机证据](docs/evidence/)。社区原型采用 Apache-2.0 开源协议。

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
- 2026-12-01 板端 AP 共存窗口连续采到 64 帧，HT20 纯监听窗口连续采到 48 帧，均为真实 CSI。129 个历史样本的哈希及矩阵结构已经复核。
- 2026-12-23 增加 [实时运动感知实验台](src/csi-worker/live/)，通过 AX210 实机持续采集数据，展示子载波幅度、CSI 热图和静止基线下的运动分数。本轮实测网页收到超过 16,000 帧，同一采集试验的驱动统计观察到零无效帧。[实时实验快照](docs/evidence/csi-review/LIVE-MOTION-20261223.md)

[FW71 固件与实测复核](docs/evidence/csi-review/FW71-VERIFICATION.md) · [连续 CSI 矢量图](src/csi-worker/visualization/output/csi-continuous-fw71.svg) · [历史试验](src/csi-worker/visualization/README.md)

## 产品愿景与概念设计

商业版愿景将家用 TokenHub（账号与 API Key 的统一管理）、Wi-Fi CSI 空间感知和家庭边缘管家融为一体。以下为目标产品形态的概念设计。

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
