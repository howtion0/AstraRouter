# CSI / FTM worker

## 当前状态（2026-11-29）

Node worker 仍是**只读硬件与驱动预检**，不是采集器。它不会把 RSSI、连接列表或 `iw` 能力声明当作 CSI 矩阵，也不会把支持 FTM 的声明当作已测距离；`captureImplemented`、`framesReceived` 和 FTM 计数固定为零。真正的 CSI 采集只在 `native/` 的独立实验栈里，尚未接进 Controller。

`native/` 已完成并保留：

- 厂商 `6.1.99-rk3576` iwlwifi 子树、独立 CSI 补丁、受限构建脚本和真实 ARM64 `.ko`。
- generic-netlink 采集器 `csi-collect.aarch64`，以及不依赖硬件的重组/边界 C 测试。
- 板端受控加载后的真实 CSI 单帧：272 B header + 416 B payload，2 RX × 1 TX × 52 tone，已独立解码并绘图。

**但连续采集没有通过，问题也没有修复。** 同一次驱动加载只出现一帧；三次显式 `0→1` rearm 只有第一轮产生事件。纯 monitor（非 AP）对照同样只有一帧，因此不能归因于“AX210 同时当热点”。临时单队列 MSI 在 PNVM/INIT ucode 阶段超时，未进入采集；完整 Intel backport 又会与板内建 `cfg80211`/`mac80211` 注册同名类、Generic Netlink family 冲突。当前没有可部署的连续 CSI 方案。

所有试验都恢复了原厂 core/MVM、固件 `72.a764baac.0`、`amsdu_size=0` 和原热点；没有替换启动分区、持久模块配置或原厂固件。原始样本和有设备标识的日志留在私有诊断目录，Git 里只保留去标识证据。详细对照见 [连续采集状态](../../docs/evidence/csi-review/CONTINUITY-STATUS.md)；18 个单帧的总览图在 [csi-trial-overview.svg](visualization/output/csi-trial-overview.svg)。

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

- **持续 AP + 已连接设备上行 CSI：IAX 的官方功能最贴近需求。** 但其 AX CSI API 基于 Linux 5.15，不能直接给本板 6.1.99 安装。当前做法是把必要数据路径移植到匹配的厂商 iwlwifi 子树上；已能编译和出单帧，连续路径仍未打通。
- **FeitCSI：适合先研究独立 CSI/FTM 实验链路。** 官方支持 AX210 与 ARM，但仍需自定义 FeitCSI-iwlwifi。不能从 ARM 支持推导出本板内核兼容，也不能从 monitor/FTM 功能推导持续 AP 并发。官方程序构建目前包含 GTKmm 依赖，CLI 使用本身不意味着可省掉所有 GUI 构建依赖。
- 标准 iwlwifi 官方说明的 AP 支持是 2.4 GHz；5 GHz AP 受 LAR 限制。高流量 AP 目标必须以本板实际信道/驱动/吞吐测试为准。
- FTM 需要验证本端发起/响应能力、对端角色和实际测量成功。不能假设每台已连接手机都可充当 FTM responder；CSI 与 FTM 是两种不同的数据来源。

Node 预检不会安装 DKMS、切换 monitor 模式、改信道、加载替代模块或打断 router AP。`native/` 的加载/回滚脚本只用于显式维护窗口，必须先读脚本、保留有线管理通道和原模块/固件恢复方式。来源与固定版本见 [UPSTREAM.md](UPSTREAM.md)。
