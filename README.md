# AstraRouter

连接远方，照料身边。基于 LubanCat-3 / RK3576 的家庭软路由与边缘管家原型，灵感来自《银河铁道之夜》和《小王子》。

**当前是开发原型，不是开箱即用路由固件。板卡实测为 4GB RAM、Debian 12、Linux 6.1.99-rk3576。**

## 运行结构

所有已实现的 TypeScript 模块使用 **一个 Node.js 进程 + Worker Threads**。主线程管理生命周期与持久化唤醒队列；Router、NPU 监测、隧道状态各占一个线程，大 Agent 按需创建线程，完成后退出。线程不是权限隔离边界。

```mermaid
flowchart TB
  systemd[systemd · 统一内存/CPU限制] --> runtime[一个 Node 进程]
  runtime --> router[Router 线程 · 本机管理网页]
  runtime --> npu[NPU loop 线程 · skills + 事件判断]
  runtime --> tunnel[WireGuard 状态线程]
  npu --> queue[有界持久化唤醒队列]
  queue --> agent[大 Agent 线程 · 按需创建]
  agent --> cloud[Pi SDK → DeepSeek]
  npu --> rkllm[既有原生 RKLLM 服务 → NPU]
  router --> native[原生 lnxrouter / hostapd / dnsmasq]
  tunnel -. 内核暂不支持 .-> wg[内核 WireGuard]
```

转发报文不经过 Node、模型或线程消息；控制逻辑失败不能当作真实网络已通过。既有 RKLLM 与原生网络服务是独立进程，不重复加载模型。

## 目录入口

| 目录 | 责任 |
| --- | --- |
| [src/controller](src/controller) | 单进程宿主、线程生命周期、云调用限额和持久化队列 |
| [src/router](src/router) | 小型管理网页、配置校验、原生网络后端适配 |
| [src/npu-worker](src/npu-worker) | 小模型 Pi SDK 适配、skills、事件 loop、模型清单 |
| [src/agent-worker](src/agent-worker) | DeepSeek Pi SDK 调用与短生命周期线程 |
| [src/tailscaled](src/tailscaled) | 低内存 WireGuard 方案的能力探测与离线配置模板 |
| [src/csi-worker](src/csi-worker) | CSI / FTM 预留；AX210尚未安装 |
| [src/setup](src/setup) | 初始化入口说明；实际安装脚本在 scripts |

第三方源码不复制进仓库：见 [上游导读](docs/UPSTREAM.md)。本项目自己的适配与控制代码仍可直接阅读。

## 开发与部署

Node 24+，TypeScript；SDK 固定 Pi 1.6.1。Mac 保存源码、下载依赖并推 Git；RK3576 的构建和测试才标为板端通过。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

板端从 Mac 接收 npm cache 后离线安装，再执行 `bash scripts/runtime-install.sh`。具体安装路径、原生后端和环境依赖见 [运行说明](docs/RUNTIME.md) 与 [Router](docs/router.md)。不要直接照搬开发机绝对路径部署到别人的设备。

- 管理界面默认仅 `127.0.0.1:18001`，通过 SSH 转发访问。
- 密钥只在板外部私有配置文件，不进入源码、Git 或日志。
- 新服务 RAM 高水位192MiB、上限320MiB、Swap上限0；CPU配额100%。这不包含既有 RKLLM 服务，整个板的剩余内存还要单独检查。
- 云升级最多每天6次、间隔至少10分钟；NPU生产端至少15分钟。输入有大小/过期检查，无自动 Shell 或网络配置工具。
- **模型只选一个下载，切勿全部下载。** 七个权重合计约11GB，文件大小不是推理内存。详见 [模型目录](src/npu-worker/models)。

## 验证边界

Router板端构建/配置/API测试通过；Pi SDK真实DeepSeek文本调用通过。小模型实际返回过文本，但完整skills决策出现15秒超时，正确回退为记录，**决策质量尚未通过**。统一进程验收与原始证据见 [VALIDATION](docs/VALIDATION.md)。

AX210未安装，AP吞吐、DHCP/NAT真实无线链路、CSI、FTM尚未验证。内核未启用WireGuard；只完成方案代码与离线模板，尚未云端部署或打通VPN。不宣称24小时稳定性、重启后恢复或完整家庭自动化已验证。

要继续研究无线：直接使用 [CSI/FTM交接Prompt](docs/CSI-FTM-HANDOFF.md)。
