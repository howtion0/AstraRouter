# AstraRouter

<div align="center">
  <img src="docs/showcase/astrarouter-concept-hero.png" alt="AstraRouter B-612 产品概念设计" width="100%" />
  <h3>让 AI 像 Wi-Fi 一样，成为每个空间的基础设施。</h3>
  <p>面向家庭、小微企业、一人公司与高校实验室的边缘 AI 路由器和 TokenHub。</p>
  <p><a href="https://petanything.net/astra/">在线控制台</a> · <a href="docs/showcase/astrarouter-tokenhub.mp4">产品愿景视频</a> · <a href="#技术架构">技术架构</a> · <a href="#开发路线">开发路线</a></p>
  <img alt="RK3576" src="https://img.shields.io/badge/SoC-RK3576-2867B2" />
  <img alt="NPU" src="https://img.shields.io/badge/NPU-6%20TOPS-7357B8" />
  <img alt="AX210" src="https://img.shields.io/badge/Wi--Fi-Intel%20AX210-0A806C" />
  <img alt="Debian" src="https://img.shields.io/badge/OS-Debian%2012-A81D33" />
  <a href="LICENSE"><img alt="Apache 2.0" src="https://img.shields.io/badge/License-Apache%202.0-56657A" /></a>
</div>

## 为什么需要 TokenHub

上一代路由器让一条宽带连接整个家庭。随着 AI 从对话应用走进电脑、手机、IDE、智能硬件和 Agent，Token 正在成为一种日常计算资源。我们设想未来每个家庭、工作室和实验室都需要一个常在线的 AI 能力入口。

AstraRouter 将网络连接与模型调用管理放在同一台边缘设备中。管理者配置自己的模型服务，给不同人员、设备和应用分发独立的 AI 访问凭据。用量按访问凭据归集，预算、模型权限和服务状态集中管理；复杂任务可以调用云端模型，常规环境事件由板载低功耗计算处理。

| 使用场景 | TokenHub 的价值 |
| --- | --- |
| 家庭 | 全家共享合规的自有 AI 服务，成员独立额度、终端管理和账单查询 |
| 一人公司 | 将 IDE、自动化脚本、办公助手和常驻 Agent 统一接入，掌握每天的模型支出 |
| 小微企业 | 为团队及各业务应用分发可撤销 Key，按用途核算 Token 消耗 |
| 高校实验室 | 按课题组、实验成员、项目和程序分配访问权限，方便教学和实验成本管理 |

## 产品结构

<table>
<tr><td width="48%"><img src="docs/showcase/astrarouter-exploded-view.png" alt="AstraRouter 八层硬件拆解" width="100%" /></td><td valign="top"><h3>一个物理入口，连接网络与 AI</h3><p><strong>Wi-Fi 路由</strong> · DHCP、DNS、NAT 和家庭局域网</p><p><strong>TokenHub</strong> · 统一 API、模型接入、终端 Key、预算与账本</p><p><strong>边缘智能</strong> · RK3576 NPU 事件判断、按需 Pi Agent</p><p><strong>空间感知</strong> · AX210 Wi-Fi CSI 和运动变化检测</p><p><strong>Astra Cloud</strong> · WireGuard 加密回连、浏览器管理</p><p><strong>AstraVault</strong> · 本地隐私存储与未来存储扩展</p></td></tr>
</table>

产品工业设计致敬《小王子》的 B-612 星球和《银河铁道之夜》的远方连接。鼠尾草绿外壳、星冕结构与琥珀色点阵屏体现一台适合书房、客厅和工作室的常在线设备。

[56 秒产品概念影片](docs/showcase/astrarouter-preview.mp4) · [TokenHub 核心片段](docs/showcase/astrarouter-tokenhub.mp4) · [3D 打印结构工程](hardware/enclosure_3d_print/)

## TokenHub

```mermaid
flowchart LR
    A[电脑 / 手机 / IDE / Agent] -->|独立 Astra Key| B[统一 OpenAI-compatible API]
    B --> C[Sub2API 模型网关]
    C --> D[用户自有 DeepSeek API]
    C --> E[请求用量与额度账本]
    E --> F[TokenHub Web 管理台]
    G[RK3576 NPU] --> H[事件分级与 Pi Agent]
    H -. 规划接入 .-> B
    I[Controller] --> B
    I --> H
```

首个 TokenHub Demo 已在 RK3576 部署 [Sub2API](https://github.com/Wei-Shaw/sub2api) 模型网关，使用用户自有 DeepSeek API 实际打通统一入口、独立终端 Key、流式生成、请求用量与费用查询。Windows Pi CLI 通过 AstraRouter 分发的 Key 获得真实回复，并已在真实 AX210 Wi-Fi 上直连板端 TokenHub。两次实机请求累计 905 Token，网关内部计费 $0.000107568。用户可以通过 AstraRouter 的 Web 控制台管理上游账户、分发或撤销新 Key、配置内部额度和查看模型与终端的用量。上游 API 凭据由板端网关管理，终端持有独立的访问凭据。

目标是构建可复现、可移植的家庭与小团队 AI 入口。预算以网关自身的计费账本为准，价格与上游最终账单另行核对。正式版本将继续完善全局与成员级并发额度预占、加密 Vault、模型权限、审计和多模型策略。

- [TokenHub 源码与部署](src/tokenhub/)
- [上游 Sub2API 源码](https://github.com/Wei-Shaw/sub2api/tree/v0.2.32)
- [DeepSeek API 文档](https://api-docs.deepseek.com/)

## 技术架构

系统沿用三平面解耦架构，将原生网络报文处理、统一业务控制和 AI 推理分开。

```mermaid
flowchart TB
    S[Setup / systemd] --> R[Linux 路由数据面]
    S --> C[Controller · Node.js 主进程]
    C --> B[消息总线 / 队列 / 调度 / 日志 / 内存监控]
    B --> N[NPU Worker]
    B --> A[Agent Worker]
    B --> W[CSI Worker]
    B --> T[WireGuard Worker]
    B --> H[TokenHub Worker]
    H --> S2[Sub2API Go 服务]
    S2 --> P[PostgreSQL / Redis]
    S2 --> M[DeepSeek API]
    A --> M
    R --> D[家庭与小团队终端]
    W --> N
    N --> A
    T <--> Cloud[Astra Cloud / Web 控制台]
```

- **数据面**：Linux 原生网络组件负责 Wi-Fi AP、DHCP、DNS、NAT 与加密隧道，网络报文不需要经过 AI 模型调用。
- **控制面**：一个 Node.js 宿主使用 Worker Threads，管理模块生命周期、生产消费消息总线、任务队列、资源压力、日志和远程命令。TokenHub Worker 负责管理接口与运行状态，Sub2API 的 Go 后端和数据库独立运行，并配置资源预算。
- **AI 与感知面**：AX210 提供 CSI 采集能力，RK3576 NPU 执行结构化事件初筛，Pi SDK 按需调用 DeepSeek。长期路线将本地语言模型和模型路由进一步纳入 TokenHub。

[原始技术架构图](docs/architecture.svg) · [运行说明](docs/RUNTIME.md) · [源码与产物复现](docs/REPRODUCING.md)

## 实机演示

<p align="center">
  <a href="docs/showcase/astrarouter-live-csi-demo.mp4"><img src="docs/showcase/astrarouter-live-csi-demo.gif" width="430" alt="真实 CSI 连续采集与人物运动信号变化" /></a><br/>
  <a href="docs/showcase/astrarouter-live-csi-demo.mp4">15 秒实机演示 · MP4</a>
</p>

| 16,000+ | 0 | 2 × 1 × 52 | 单一 Node 宿主 |
| :---: | :---: | :---: | :---: |
| 连续 CSI 实验帧数 | 同实验驱动无效帧快照 | AP 模式 CSI 矩阵 | 业务线程统一调度 |

真实鲁班猫 3 配合 Intel AX210，在受控 AP 共存实验中连续采集 CSI，实时显示双天线子载波波形、热图和运动变化。固定无线客户端提供实验信号源，人体移动可引起可观测的信道变化。人体静止状态与安全预警模型仍在研发。

![AX210 连续 CSI 实测热图](src/csi-worker/visualization/output/csi-continuous-fw71.png)

## 工程进展

| 模块 | 当前实现与实测进展 |
| --- | --- |
| Router | 手机曾实际关联 WPA2 热点，经 DHCP、DNS、NAT 访问 HTTPS |
| CSI | 原厂内核窄移植、FW71、AP 共存连续采样与实时可视化实验 |
| Controller | 单 Node.js 多线程、有界消息总线、持久队列、资源监测和控制 API |
| NPU | 13 KiB RKNN 结构化事件分类器在真实 NPU 执行，实测忽略、记录和唤醒三类决策 |
| Pi Agent | Web 模拟复杂事件经真实 NPU 判断唤醒 Pi SDK，DeepSeek HTTP 200，结果回传 Web |
| Astra Cloud | 阿里云 WireGuard 真实握手、板端重启自动上线、账号绑定及远程网页控制 |
| TokenHub | ARM64 Sub2API、独立 Worker、Windows Pi CLI 直连 AX210 AP 真实流式调用，Web 发放/暂停/撤销 Key 与用量账本实测通过 |

[TokenHub 实机验收](src/tokenhub/VALIDATION.md) · [NPU 与 Pi Agent 实机验收](docs/evidence/integration/npu-rknn-20261223.md) · [公开云端联调记录](docs/evidence/integration/cloud-rk3576-20261223.md) · [CSI 实验记录](docs/evidence/csi-review/LIVE-MOTION-20261223.md)

## 硬件平台

![LubanCat 3 + AX210 3D 装配示意](docs/ax210-assembly.jpg)

| 部件 | 原型配置 |
| --- | --- |
| 主控 | EmbedFire LubanCat-3，Rockchip RK3576，ARM64 |
| AI 算力 | 6 TOPS NPU |
| 内存 | 本原型实测 3895 MiB RAM（4 GB 版） |
| 系统 | Debian 12 Lite，Linux 6.1.99-rk3576 |
| 无线 | Intel AX210 Wi-Fi 6E Mini PCIe 模块 |
| 存储与接口 | 原型系统 115 GiB 文件系统，千兆 Ethernet、USB、可扩展存储 |

[官方 LubanCat-RK3576 资料](https://doc.embedfire.com/linux/rk3576/quick_start/zh/latest/) · [交互式 3D 装配模型](hardware/ax210/) · [外壳打印文件](hardware/enclosure_3d_print/)

## 开发路线

| 阶段 | 重点 | 验收目标 |
| --- | --- | --- |
| 01 · TokenHub Demo（已验证） | Sub2API + DeepSeek、本地统一 API、访问 Key、Web 账本 | Windows Pi CLI 直连 AP 真实调用；Web 查询累计 905 Token 并验证 Key 发放和撤销 |
| 02 · 设备与团队 | 家庭成员、工作室成员、实验课题组身份；模型权限、总预算及每 Key 额度 | 权限隔离、撤销、预算边界及并发压力测试 |
| 03 · AI 分级路由 | Pi Agent 统一接入 TokenHub，端侧模型与云端按需协同 | 本地处理与云端调用账本关联，失败回退与资源监控 |
| 04 · 家庭与空间服务 | CSI 持续感知、网络管理、AstraVault、插件接口 | 真实环境覆盖、数据隐私与稳定性验证 |
| 05 · 产品化 | 配网、OTA、看门狗、外壳与认证、社区 SDK | 家庭和小团队试点、长期稳定性及独立复现 |

## 项目目录

| 路径 | 职责 |
| --- | --- |
| [src/setup](src/setup/) | 统一构建、部署与开机启动 |
| [src/controller](src/controller/) | 单 Node.js 宿主、监督、总线、调度、任务、网关、日志与资源管理 |
| [src/router](src/router/) | Linux 软路由、Wi-Fi、DHCP、DNS、NAT、网络管理 |
| [src/tokenhub](src/tokenhub/) | Sub2API 集成、API 分发、用量与权限管理、TokenHub Web |
| [src/npu-worker](src/npu-worker/) | NPU 本地判断、模型、Skills 与事件 Loop |
| [src/agent-worker](src/agent-worker/) | Pi SDK、DeepSeek 及按需 Agent |
| [src/csi-worker](src/csi-worker/) | AX210 驱动适配、原生采集、感知与可视化 |
| [src/tailscaled](src/tailscaled/) | WireGuard 隧道与板端云同步 |
| [cloud](cloud/) | 独立的云端控制与账号绑定接口 |
| [hardware](hardware/) | 3D 打印外壳和装配设计 |
| [docs](docs/) | 架构、第三方来源、实机证据和开发交接 |

## 开发与复现

Node.js 24+。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

在目标 RK3576 Debian 环境安装前，请阅读 [运行说明](docs/RUNTIME.md)、[板端网络](docs/NETWORK.md)、[TokenHub](src/tokenhub/) 和 [复现指南](docs/REPRODUCING.md)。板端模型按需选择下载，模型存储与运行时 RAM 分别计算。API Key、VPN 私钥等凭据应配置在私有环境中。

## 参赛与社区

**科霓朋特 Catnipent** · 2026 SPARK S 全球 AI 硬件创新大赛 · 个人与消费智能终端方向。

我们希望以开源的家庭与小团队 AI 基础设施，让设备、模型和应用围绕每个真实空间协同工作。欢迎开发者基于 AstraRouter 的模块接口、硬件和实验资料开展二次开发。

社区代码采用 [Apache-2.0](LICENSE)；Sub2API、Rockchip、Intel 等第三方项目及固件遵循各自的许可和来源说明。
