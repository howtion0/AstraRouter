<div align="center">
  <img src="docs/showcase/astrarouter-concept-hero.png" alt="AstraRouter B-612 产品概念设计" width="100%" />
  <h1>AstraRouter</h1>
  <h3>让 AI 像 Wi-Fi 一样，成为每个空间的基础设施。</h3>
  <p>边缘 AI 路由器 · 家庭与小团队 TokenHub · 无感空间感知</p>
  <p><a href="https://petanything.net/astra/"><strong>在线控制台</strong></a> · <a href="docs/showcase/astrarouter-tokenhub.mp4">产品影片</a> · <a href="#实机验收">实机验收</a> · <a href="#技术架构">技术架构</a> · <a href="#开发路线">开发路线</a></p>
  <img alt="RK3576" src="https://img.shields.io/badge/SoC-RK3576-2867B2" />
  <img alt="NPU" src="https://img.shields.io/badge/NPU-6%20TOPS-7357B8" />
  <img alt="AX210" src="https://img.shields.io/badge/Wi--Fi-Intel%20AX210-0A806C" />
  <img alt="Debian" src="https://img.shields.io/badge/OS-Debian%2012-A81D33" />
  <img alt="Tests" src="https://img.shields.io/badge/Tests-95%20passed-2B8A6E" />
  <a href="LICENSE"><img alt="Apache 2.0" src="https://img.shields.io/badge/License-Apache%202.0-56657A" /></a>
</div>

## 一个空间，一个 TokenHub

过去，路由器让一条宽带连接整个家庭。未来，随着 AI 进入电脑、手机、IDE、智能硬件和 Agent，Token 也将成为每个空间的日常计算资源。

**AstraRouter 将网络连接、模型分发与边缘智能集成在一台常在线的设备中。** 配置自有模型 API，向成员和应用发放独立 Key，通过统一入口使用模型，集中查看消费、额度与服务状态。板载 NPU 负责轻量事件初筛，复杂任务由 Pi Agent 按需调用云端模型。

| 家庭 | 一人公司 | 小微企业 | 高校实验室 |
| :--- | :--- | :--- | :--- |
| 家庭终端与 AI 服务统一接入 | IDE、脚本、Agent 共享模型入口 | 团队及业务独立 Key、额度与账本 | 按课题、实验成员和程序分配访问权限 |

<table>
<tr><td width="49%"><img src="docs/showcase/astrarouter-exploded-view.png" alt="AstraRouter 产品硬件概念拆解" width="100%" /></td><td valign="top"><h3>从网络连接，到 AI 能力</h3><p><b>TokenHub</b> · 模型网关、Key 分发、用量和预算</p><p><b>Astra Edge</b> · RK3576 NPU 与 Pi Agent</p><p><b>Wi-Fi CSI</b> · 无线信道测量与空间变化感知</p><p><b>Astra Cloud</b> · WireGuard 回连、远程网页管理</p><p><b>Router</b> · AP、DHCP、DNS、NAT</p><p><b>AstraVault</b> · 本地隐私存储（规划）</p></td></tr>
</table>

工业设计致敬《小王子》的 B-612 星球和《银河铁道之夜》的远方连接。鼠尾草绿外壳、星冕结构与琥珀色点阵屏，让技术走入书房、客厅和工作室。

[56 秒产品概念影片](docs/showcase/astrarouter-preview.mp4) · [TokenHub 核心片段](docs/showcase/astrarouter-tokenhub.mp4) · [3D 打印结构工程](hardware/enclosure_3d_print/)

## 实机验收

**2026.12.24 · LubanCat-3 / RK3576 · 4 GB RAM**

| 1,488 | 894 | 501 ms | 474 μs |
| :---: | :---: | :---: | :---: |
| TokenHub 累计真实 Token | 本轮导出 CSI 帧数 | 云端 CSI 更新中位间隔 | NPU 实际唤醒分类耗时 |

<table>
<tr>
<td width="30%" align="center"><img src="docs/showcase/astrarouter-android-web.png" alt="ADB 实机验证：安卓通过 AstraRouter Wi-Fi 打开云端控制台" width="250" /><br/><b>Android · 真实手机</b><br/>关闭蜂窝数据，Wi-Fi 上网与模型 API 调用通过</td>
<td width="70%" valign="middle"><img src="docs/showcase/astrarouter-csi-live-validation.png" alt="AX210 实测 CSI 双天线 894 帧热图和时间变化" width="100%" /><br/><b>AX210 · 真实无线信道</b><br/>95.24 秒、双接收天线 × 52 子载波。采集过程中手机保持 AP 连接并访问公网。</td>
</tr>
</table>

| 链路 | 实机结果 |
| --- | --- |
| Android → Wi-Fi → 公网 | ADB 配网，DHCP 获取地址，关闭蜂窝数据后 HTTPS 200 |
| Android → TokenHub → DeepSeek | 独立 Key 返回 `ANDROID_TOKENHUB_OK`，67 Token |
| Windows Pi CLI → Wi-Fi → TokenHub | 直连板端流式生成，返回 `ASTRA_FULL_WIN_OK`，450 Token |
| Kali → Ethernet → TokenHub | 有线真实调用，返回 `KALI_TOKENHUB_OK` |
| CSI → 云端 Web | 驱动快照 1,096 帧、0 无效帧；SSE 连续到达 10 条 |
| CSI → NPU | 实际安静事件判断为忽略，NPU 硬件执行 194 μs |
| Web → NPU → Pi Agent → DeepSeek | 真实 NPU 唤醒，Pi SDK HTTP 200，结果回传 |
| Cloud → TokenHub | 注册、绑定、权限、密钥发放/停用/删除及用量读取通过 |
| Controller | 单 Node.js 多线程、资源预算、服务恢复，Mac 及板端测试通过 |

<p align="center">
  <a href="docs/showcase/astrarouter-live-csi-demo.mp4"><img src="docs/showcase/astrarouter-live-csi-demo.gif" width="430" alt="真实 CSI 连续采集与运动信道变化演示" /></a><br/>
  <a href="docs/showcase/astrarouter-live-csi-demo.mp4">15 秒 CSI 实机演示</a>
</p>

此前的连续 CSI 实验累计超过 16,000 帧。本轮使用连接至 AP 的安卓手机作为无线客户端，在受控驱动试验中采样，并在结束后恢复原厂驱动和常规热点。人体移动引起的信道变化已可观测，静止人体存在识别与准确率仍需独立验证。

[完整实机验收报告](docs/evidence/integration/full-demo-20261224.md) · [TokenHub 账本](src/tokenhub/VALIDATION.md) · [CSI 实验记录](docs/evidence/csi-review/LIVE-MOTION-20261223.md)

## TokenHub

![TokenHub 实机管理台：真实模型请求、费用、成员密钥用量](docs/showcase/astrarouter-tokenhub-live-dashboard.png)

*真实云端控制台截图 · 2026.12.24，来自板端实时账本。*

```mermaid
flowchart LR
    A[终端 / IDE / Agent] -->|独立 Astra Key| B[统一 OpenAI-compatible API]
    B --> C[Sub2API · ARM64]
    C --> D[自有 DeepSeek API]
    C --> E[请求用量与额度账本]
    E --> F[TokenHub Web 控制台]
    H[Pi Agent] -. 后续统一接入 .-> B
```

TokenHub 在 RK3576 上运行 [Sub2API v0.2.32](https://github.com/Wei-Shaw/sub2api/tree/v0.2.32)，使用原生 ARM64 Go 服务与 PostgreSQL、Redis。独立 Worker 通过 Controller 管理生命周期和 Web 接口，支持上游账户配置、终端 Key 发放与撤销、额度及模型用量查询。终端持有自己的访问凭据，上游模型凭据保存在板端私有配置中。

本轮账本累计 **5 次真实请求、1,488 Token、$0.000184836 网关内部计费**。Windows 与 Android 使用各自 Key 直接连接板端 AP。网关内部计费与上游最终账单需要另行核对。

[TokenHub 源码与部署](src/tokenhub/) · [DeepSeek API 文档](https://api-docs.deepseek.com/)

## 技术架构

```mermaid
flowchart TB
    subgraph External[终端与云端]
        D[电脑 · 手机 · IDE]
        Cloud[Astra Cloud · 浏览器控制台]
        M[DeepSeek API]
    end
    subgraph Board[RK3576 · Debian 12]
        S[Setup / systemd]
        R[Linux Router · AP / DHCP / DNS / NAT]
        S --> R
        S --> C[Controller · 单 Node.js 宿主]
        C --> B[消息总线 · 队列 · 调度 · 日志 · 内存监控]
        B <--> W[CSI Worker]
        B <--> N[NPU Worker]
        B <--> A[Pi Agent Worker]
        B <--> T[WireGuard Worker]
        B <--> H[TokenHub Worker]
        H --> S2[Sub2API Go 服务]
        S2 <--> P[(PostgreSQL / Redis)]
        R -->|AX210 信道数据| W
        W -->|事件摘要| B
        N -->|复杂事件唤醒| B
    end
    D <--> |Wi-Fi / Ethernet| R
    D -->|统一 API / 独立 Key| S2
    T <--> |加密回连| Cloud
    S2 --> M
    A --> M
```

- **网络数据面**负责原生转发、DHCP、DNS、NAT 与 WireGuard 隧道。
- **控制面**通过一个 Node.js 宿主与 Worker Threads 承载业务模块，统一处理生产消费消息、有界队列、监督重启、资源预算及远程命令。
- **AI 与感知面**将 CSI 摘要发送至 NPU 结构化事件分类器，按事件复杂度决策是否唤醒 Pi Agent。当前 Pi SDK 使用独立 DeepSeek 通路，下一阶段并入 TokenHub。

| 资源 | 本轮实机观测 |
| --- | ---: |
| 物理可见 RAM | 3,895 MiB |
| 验收结束可用 RAM | 约 2,310 MiB |
| Controller（单 Node 宿主） | 约 113 MiB / 上限 320 MiB |
| TokenHub 原生服务组 | 约 205 MiB / 上限 768 MiB |
| CSI 受控采集服务 | 约 17 MiB / 上限 128 MiB |

[技术架构图](docs/architecture.svg) · [运行说明](docs/RUNTIME.md) · [源码与产物复现](docs/REPRODUCING.md)

## 硬件平台

<table>
<tr><td width="45%"><img src="docs/ax210-assembly.jpg" alt="LubanCat 3 + AX210 装配示意" width="100%" /></td><td valign="top"><b>EmbedFire LubanCat-3</b><p>Rockchip RK3576 · ARM64 · 6 TOPS NPU</p><p>4 GB RAM · Debian 12 Lite · Linux 6.1.99-rk3576</p><p>Intel AX210 Wi-Fi 6E Mini PCIe</p><p>千兆 Ethernet · USB · 可扩展存储</p></td></tr>
</table>

[官方 LubanCat-RK3576 资料](https://doc.embedfire.com/linux/rk3576/quick_start/zh/latest/) · [交互式 3D 装配](hardware/ax210/) · [外壳打印文件](hardware/enclosure_3d_print/)

## 开发路线

| 阶段 | 目标 |
| --- | --- |
| ✅ 01 · TokenHub Demo | DeepSeek 统一 API、Windows 与 Android 直连、独立 Key、Web 账本 |
| 02 · 设备与团队 | 成员身份、模型权限、全局及每 Key 预算、并发额度预占 |
| 03 · AI 分级路由 | Pi Agent 接入 TokenHub，端侧与云端模型动态协同、账本关联 |
| 04 · 空间服务 | CSI 常态感知、网络管理、AstraVault、插件接口 |
| 05 · 产品化 | 开机配网、OTA、看门狗、工艺与社区 SDK |

## 项目目录

| 路径 | 职责 |
| --- | --- |
| [src/setup](src/setup/) | 统一构建、部署与开机启动 |
| [src/controller](src/controller/) | 监督、总线、调度、任务、网关、日志、资源监控 |
| [src/router](src/router/) | Linux 软路由、AP、DHCP、DNS、NAT |
| [src/tokenhub](src/tokenhub/) | Sub2API 集成、模型分发、用量与权限管理 |
| [src/npu-worker](src/npu-worker/) | NPU 分类器、本地模型、Skills 与事件 Loop |
| [src/agent-worker](src/agent-worker/) | Pi SDK、DeepSeek 与按需 Agent |
| [src/csi-worker](src/csi-worker/) | AX210 驱动适配、采集、可视化 |
| [src/tailscaled](src/tailscaled/) | WireGuard 与云同步 |
| [cloud](cloud/) | 独立云端控制、账号绑定及 Web |
| [hardware](hardware/) | 3D 打印与装配设计 |
| [docs](docs/) | 架构、第三方来源和实机证据 |

## 开发与复现

Node.js 24+。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

板端部署请参考 [运行说明](docs/RUNTIME.md)、[网络配置](docs/NETWORK.md)、[TokenHub](src/tokenhub/) 与 [复现指南](docs/REPRODUCING.md)。模型按设备内存和需求选择下载，API Key 与 VPN 私钥使用私有配置保存。

## 参赛与社区

<div align="center">
  <img src="docs/showcase/astrarouter-concept-galactic.png" alt="AstraRouter B-612 星球设计概念" width="100%" />
  <p><strong>科霓朋特 Catnipent · 2026 SPARK S 全球 AI 硬件创新大赛</strong></p>
  <p>个人与消费智能终端方向 · 为每个真实空间构建开放的 AI 基础设施。</p>
</div>

社区代码采用 [Apache-2.0](LICENSE)。Sub2API、Rockchip、Intel 等第三方项目与固件遵循各自的许可和来源说明。
