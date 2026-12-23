# CSI / FTM worker

## 当前状态（2026-12-01）

Node worker 仍是**只读硬件与驱动预检**，尚未常驻接入原生连续采集器；它不会把 RSSI、连接列表或 `iw` 能力声明当作 CSI 矩阵，也不会把支持 FTM 的声明当作已测距离，`captureImplemented`、`framesReceived` 和 FTM 计数在 Node 侧仍固定为零。

`native/` 原生实验栈已在 RK3576 板端**实机打通同一次驱动加载内的连续多帧 CSI 采集与 AP 热点共存**：

- 厂商 `6.1.99-rk3576` iwlwifi 子树、独立 CSI 补丁、受限构建脚本和真实 ARM64 `.ko`；generic-netlink 采集器 `csi-collect.aarch64` 与边界 C 测试。
- 2026-12-01 的固件与节能参数对照确认：在已测试的 AX210/驱动组合中，API 72 只出一帧，API 71 可以连续出帧。固件版本是已验证的修复条件，固件内部具体故障机制尚未确认。
- 在不重编内核、不修改原厂 `iwlwifi.ko`（保持 `rx_queues=9` MSI-X 多队列与 `amsdu_size=0`）的前提下，切换至官方正式分支固件 **`iwlwifi-ty-a0-gf-a0-71.ucode`（`71.058653f6.0`，`release/core68::058653f6`）** 后，候选 `iwlmvm.ko` 在 **AP 共存（单次加载打满 64 帧，`2×1×52`）** 与 **HT20 纯监听（10.2s 单次加载 48 帧，`2×2×56`）** 下均连续零错输出并完成全部独立解码。

所有实机试验后均已自动恢复原厂 core/MVM、固件 `72.a764baac.0`、`amsdu_size=0` 和原热点，尚未写入持久开机配置。详细对照见 [连续采集状态](../../docs/evidence/csi-review/CONTINUITY-STATUS.md)；连续帧时序热力图见 [csi-continuous-fw71.svg](visualization/output/csi-continuous-fw71.svg)，前序 18 个单帧总览保留在 [csi-trial-overview.svg](visualization/output/csi-trial-overview.svg)。

## Node 预检 Worker

与主程序共用一个 Node 进程，通过 Worker thread 接入，无额外端口、轮询计时器或 Node 守护。`iw phy` 为有 3 秒超时、64 KiB 输出上限的只读子进程。调用者可主动刷新状态；shutdown 取消正在运行的查询。

```sh
./node_modules/.bin/tsc -p src/csi-worker/tsconfig.json
node --test src/csi-worker/dist/tests/*.test.js
node src/csi-worker/dist/cli.js preflight
```

Worker 入口：`src/csi-worker/dist/worker.js`。

| 消息 | 返回 |
| --- | --- |
| 启动 | `ready`, `module: "csi"`, `role: "diagnostics"`, `captureImplemented: false` |
| `{type:"status",id}` 或 `{type:"preflight",id}` | `{type:"status",id,data}` |
| `{type:"shutdown",id}` | `{type:"shutdown",id,ok:true}`，结束线程 |
| 采集、FTM 等尚未实现的命令 | `error: csi_ftm_capture_not_implemented` |

状态依次区分：未枚举 Intel 无线 PCI 设备、尚无无线 PHY、缺少 iw 工具、后端尚未验证。PCI 地址和驱动来自 sysfs；内核配置从当前 headers 的 `.config` 读取，缺失显示 unknown。`advertised` 是所有 PHY 的能力摘要，不能用于选择射频或证明 AP/CSI/FTM 同时可用。仅检查 FeitCSI 可执行文件存在也不代表配套驱动已安装。

## 原生实验组件

见 [native/README.md](native/README.md)。边界如下：

- `native/reviewed-20261128/` 是可复现的候选源码、补丁、测试、构建与真实 ARM64 产物，不是完整内核 SDK，也不是已验收功能。
- `native/collector/` 只保存不透明 header/data；解析和绘图在用户态，不从文件存在推断 CSI 已通过。
- 控制入口是 `/sys/kernel/debug/iwl-csi/phy*/`，独立于未启用的 `MAC80211_DEBUGFS`；默认关闭、root-only、有 count/timeout 上限。
- 模块能加载、能出第一帧，都不等于连续采集、AP 共存、FTM 或稳定性通过。

## 本板路线

运行环境为 Debian 12 / ARM64 / `6.1.99-rk3576`。普通 iwlwifi 与 AX210 枚举成功仅证明基础无线链路；CSI 还依赖改过的驱动/固件和真实帧验证。蓝牙 USB 枚举不能替代 AX210 的 PCIe Wi-Fi 枚举。

- **持续 AP + 已连接设备上行 CSI：IAX 的官方功能最贴近需求。** 该项目的 AX CSI API 基于 Linux 5.15。本板使用厂商 6.1.99 子树的窄移植加官方 API 71 固件，原生连续采集已实测通过。软件集成与长期性能验证仍待完成。[固件来源与复核](../../docs/evidence/csi-review/FW71-VERIFICATION.md)
- **FeitCSI：适合先研究独立 CSI/FTM 实验链路。** 官方支持 AX210 与 ARM，但仍需自定义 FeitCSI-iwlwifi。不能从 ARM 支持推导出本板内核兼容，也不能从 monitor/FTM 功能推导持续 AP 并发。官方程序构建目前包含 GTKmm 依赖，CLI 使用本身不意味着可省掉所有 GUI 构建依赖。
- 标准 iwlwifi 官方说明的 AP 支持是 2.4 GHz；5 GHz AP 受 LAR 限制。高流量 AP 目标必须以本板实际信道/驱动/吞吐测试为准。
- FTM 需要验证本端发起/响应能力、对端角色和实际测量成功。不能假设每台已连接手机都可充当 FTM responder；CSI 与 FTM 是两种不同的数据来源。

Node 预检不会安装 DKMS、切换 monitor 模式、改信道、加载替代模块或打断 router AP。`native/` 的加载/回滚脚本只用于显式维护窗口，必须先读脚本、保留有线管理通道和原模块/固件恢复方式。来源与固定版本见 [UPSTREAM.md](UPSTREAM.md)。
