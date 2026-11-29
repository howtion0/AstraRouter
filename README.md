# AstraRouter

> 连接远方，照料身边。

AstraRouter 是一个跑在 **LubanCat-3 / RK3576** 上的家庭软路由与边缘管家原型：网络数据面保持独立、尽量简单；本地小模型与云端大模型按需参与状态判断，但不接管转发报文。

**当前是开发原型，不是 OpenWrt/LuCI 的替代品，也不是开箱即用路由固件。** 板卡实测 4 GB RAM、Debian 12、Linux `6.1.99-rk3576`。

## 现在能做什么

| 方面 | 当前结果 | 边界 |
| --- | --- | --- |
| Router 数据面 | 手机 WPA2 握手、DHCP、DNS、NAT、HTTPS 实测通过 | AP 吞吐、长期稳定性和重启恢复未测 |
| 统一宿主 | 一个 Node 进程 + Worker Threads；Mac 当前 93 项、板端此前 93 项测试通过 | 不是 24 小时稳定性认证 |
| 本地小模型 | 既有 RKLLM 服务可返回文本；Pi SDK 适配已接通 | 完整 skills 决策 15 秒超时，回退为 `record` |
| 云端 Agent | DeepSeek 文本调用通过；Controller 的预算、鉴权、崩溃拉起已实测 | 没有自动工具执行，未验证完整云端链路 |
| WireGuard | 用户态 `wireguard-go` 已安装；与 Windows 模拟云端真实握手 | 公网云端、手机完整 VPN、家庭子网转发未验证 |
| AX210 / AP | AX210 已枚举；AP 与真实手机接入通过 | PCIe 曾接触松动；不能据此宣称自动恢复 |
| AX210 / CSI | 候选驱动取得真实单帧并完成独立解码 | **同一次驱动加载没有第二帧，连续采集未通过** |
| FTM | 未实现 | 没有距离或对端角色验收 |

## 整体架构

![AstraRouter 实际架构](docs/architecture.svg)

[打开可缩放 HTML 图](docs/architecture.html) · [下载 SVG](docs/architecture.svg)

所有已实现的 TypeScript 模块运行在 **一个 Node.js 进程 + Worker Threads** 中。主线程管理生命周期、持久化唤醒队列、API 和内存预算；Router、NPU 监测、隧道状态各占一个线程，大 Agent 按需创建线程，完成后退出。线程不是权限隔离边界。

转发报文不经过 Node、模型或线程消息；控制逻辑失败不能当作真实网络已通过。既有 RKLLM 和原生网络服务是独立进程，不重复加载模型。

## AX210 CSI：现在停在哪

![AX210 CSI 实验链路与当前停点](docs/csi-pipeline.svg)

这张图是 **2026-11-29 的实测状态**，不是目标架构：

- 候选驱动能在一次加载内取到 1 个 CSI header + 4 个 chunk，重组为 704 B 样本（272 B header + 416 B data），解码为 2 RX × 1 TX × 52 tone。
- 同一次加载内没有第二帧；三次 `0→1` rearm 只有第一轮出帧。纯 monitor 对照也只有 1 帧，所以不是“AP 角色特有”。
- 单队列 MSI 在 PNVM/INIT ucode 阶段 `-110`，未进入采集；完整 Intel backport 与内建 `cfg80211`/`mac80211` 存在同名注册冲突。
- 已排除逐帧固件 ACK 缺失、page/async 生命周期、PHY 初始化顺序和用户态绘图等候选原因；transport/固件侧仍未排除。

**验收门槛**：必须在同一次驱动加载中得到持续、可解码的多帧，并同时记录 AP 共存、真实流量和驱动计数。多个重载窗口各取一帧不能合并成“连续流”。详见 [CSI 连续采集状态](docs/evidence/csi-review/CONTINUITY-STATUS.md) 和 [板端原始样本归档](docs/evidence/csi-review/RAW-ARCHIVE.md)。

![18 个真实单帧的 CSI 总览](src/csi-worker/visualization/output/csi-trial-overview.png)

[PNG 大图](src/csi-worker/visualization/output/csi-trial-overview.png) · [SVG 矢量版](src/csi-worker/visualization/output/csi-trial-overview.svg)

把 26 个窗口里的 18 个单帧画在一起：上 11 行是 NOHT `2×1×52`，下 7 行是 HT `2×2×56`；每行都是一个独立窗口，不是时间序列。NOHT 的 52 个 tone 后 4 列是空位，不是补零。图和数据的生成方式见 [可视化说明](src/csi-worker/visualization/README.md)。

## 目录

| 目录 | 责任 |
| --- | --- |
| [src/controller](src/controller) | 单进程宿主、监督、日志、API、调度、队列、内存监控、消息总线与网关 |
| [src/router](src/router) | 管理网页、配置校验、linux-router 适配、Wi-Fi/DHCP/NAT |
| [src/npu-worker](src/npu-worker) | 小模型 Pi SDK 适配、skills、事件 loop、模型清单 |
| [src/agent-worker](src/agent-worker) | DeepSeek / Pi SDK 调用与短生命周期线程 |
| [src/tailscaled](src/tailscaled) | 用户态 WireGuard 生命周期、状态与离线配置模板 |
| [src/csi-worker](src/csi-worker) | CSI/FTM 只读预检；AX210 候选驱动、collector、单帧可视化和证据 |
| [src/setup](src/setup) | 统一构建/部署入口说明；实际安装脚本在 `scripts/` |
| [docs](docs/) | 架构、运行、网络、复现、上游来源和板端证据 |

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

当前最明确的缺口是 **CSI 连续采集**：单帧已经证明用户态链路可用，但同一次加载内的后续帧、transport/固件行为和 AP 共存仍未闭环。其次是 FTM、AP 吞吐/时延、24 小时稳定性和公网 WireGuard。

2026-11-28 15:25 板子曾异常重启，原因未确认；随后 PCIe 接触松动，用户插回后 15:46 重新枚举并恢复热点。这次人工重探测不能算自动开机恢复通过。

## 许可证

仓库暂无覆盖 AstraRouter 自有代码的统一 LICENSE 文件；第三方源码、Debian packaging、固件和模型分别沿用各自目录中的许可证、版权与再分发条件，不能把某一个组件的许可推广到全仓库。使用或再分发前先读对应目录的 `LICENSE`/`COPYING`/`SOURCES.json`。
