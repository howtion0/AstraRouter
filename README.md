# AstraRouter

连接远方，照料身边。基于 LubanCat-3 / RK3576 的家庭软路由与边缘管家原型，灵感来自《银河铁道之夜》和《小王子》。

**当前是开发原型，不是开箱即用路由固件。板卡实测为 4GB RAM、Debian 12、Linux 6.1.99-rk3576。**

## 运行结构

所有已实现的 TypeScript 模块使用 **一个 Node.js 进程 + Worker Threads**。主线程管理生命周期与持久化唤醒队列；Router、NPU 监测、隧道状态各占一个线程，大 Agent 按需创建线程，完成后退出。线程不是权限隔离边界。

![AstraRouter 实际架构](docs/architecture.svg)

[打开可缩放 HTML 图](docs/architecture.html) · [下载 SVG](docs/architecture.svg)

转发报文不经过 Node、模型或线程消息；控制逻辑失败不能当作真实网络已通过。既有 RKLLM 与原生网络服务是独立进程，不重复加载模型。

## 目录入口

| 目录 | 责任 |
| --- | --- |
| [src/controller](src/controller) | 单进程宿主、监督、日志、API、调度、队列、内存监控、消息总线与网关 |
| [src/router](src/router) | 小型管理网页、配置校验、原生网络后端适配 |
| [src/npu-worker](src/npu-worker) | 小模型 Pi SDK 适配、skills、事件 loop、模型清单 |
| [src/agent-worker](src/agent-worker) | DeepSeek Pi SDK 调用与短生命周期线程 |
| [src/tailscaled](src/tailscaled) | 用户态 WireGuard 生命周期、状态与离线配置模板 |
| [src/csi-worker](src/csi-worker) | CSI / FTM 预检、候选驱动完整源码、ARM64 模块与采集验证 |
| [src/setup](src/setup) | 初始化入口说明；实际安装脚本在 scripts |

源码、构建入口与产物按模块归档：见 [归档索引](docs/ARCHIVE.md)、[复现指南](docs/REPRODUCING.md) 和 [上游导读](docs/UPSTREAM.md)。第三方快照保留来源、版本、哈希和许可证；模型权重按需下载。

## 开发与部署

Node 24+，TypeScript；SDK 固定 Pi 1.6.1。Mac 保存源码、下载依赖并推 Git；RK3576 的构建和测试才标为板端通过。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

板端从 Mac 接收 npm cache 后离线安装，再执行 `bash scripts/runtime-install.sh`。具体安装路径、原生后端和环境依赖见 [运行说明](docs/RUNTIME.md) 与 [Router](docs/router.md)。不要直接照搬开发机绝对路径部署到别人的设备。

- 管理界面默认仅 `127.0.0.1:18001`，通过 SSH 转发访问。
- 密钥只在板外部私有配置文件，不进入源码、Git 或日志。
- 新服务 RAM 高水位192MiB、上限320MiB、Swap上限0；CPU亲和性限制为两个逻辑核，CPUQuota=200%限制总CPU时间。这不包含既有 RKLLM 服务，整个板的剩余内存还要单独检查。
- 云升级最多每天6次、间隔至少10分钟；NPU生产端至少15分钟。输入有大小/过期检查，无自动 Shell 或网络配置工具。
- **模型只选一个下载，切勿全部下载。** 七个权重合计约11GB，文件大小不是推理内存。详见 [模型目录](src/npu-worker/models)。

## 验证边界

Router板端构建/配置/API测试通过；Pi SDK真实DeepSeek文本调用通过。小模型实际返回过文本，但完整skills决策出现15秒超时，正确回退为记录，**决策质量尚未通过**。统一进程验收与原始证据见 [VALIDATION](docs/VALIDATION.md)。

AX210 已枚举并绑定 iwlwifi；AP 已启动，真实手机 WPA2 握手与 DHCP 通过；修复出口后，小米手机在蜂窝关闭、绑定 Wi-Fi 源地址条件下，DNS 及真实 HTTPS 访问通过。CSI 已用候选驱动取得真实单帧（2 RX × 1 TX × 52 tone，已独立解码），但**同一驱动加载内连续采集未通过**：纯 monitor 同样只出 1 帧，单队列 MSI 初始化失败，完整 Intel backport 与内建无线栈冲突，原因尚未定位。AP 吞吐、连续 CSI、FTM 仍未验证。无需重编内核的 wireguard-go 已安装；板端与 Windows 模拟云端真实握手，Mac 经 Windows 访问板 SSH 和网页通过。公网云端、手机完整 VPN 和家庭子网转发尚未验证。不宣称 24 小时稳定性、重启后恢复或完整家庭自动化已验证。

要继续研究无线：直接使用 [CSI/FTM交接Prompt](docs/CSI-FTM-HANDOFF.md)。当前失败对照与已排除项见 [CSI 连续采集状态](docs/evidence/csi-review/CONTINUITY-STATUS.md)，驱动、collector 和单帧证据在 [csi-worker/native](src/csi-worker/native/)。

最新 Controller：Mac 和板端测试各 93 项通过；本地鉴权 API 与服务崩溃自动拉起已实测。证据见 [controller](docs/evidence/controller/)。2026-11-28 15:25 板子曾异常重启，原因未确认；随后 PCIe 接触松动，用户插回后 15:46 已重新枚举并恢复热点。不能将这次人工重探测当作自动开机恢复通过。
