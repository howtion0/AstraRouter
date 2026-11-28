# CSI / FTM worker

当前实现是**只读硬件与驱动预检**，不是 CSI 采集器。不会把 RSSI、连接列表或 `iw` 能力声明当作 CSI 矩阵，不会把支持 FTM 的声明当作已测距离。所有采集计数固定为零；实际采集接口尚未实现。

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

## 本板路线

运行环境为 Debian 12 / ARM64 / `6.1.99-rk3576`。普通 iwlwifi 与 AX210 枚举成功仅证明基础无线链路；CSI 还依赖改过的驱动/固件和真实帧验证。蓝牙 USB 枚举不能替代 AX210 的 PCIe Wi-Fi 枚举。

- **持续 AP + 已连接设备上行 CSI：IAX 的官方功能最贴近需求。** 但其 AX CSI API 基于 Linux 5.15，不能直接给本板 6.1.99 安装。需检查其补丁与当前 iwlwifi/mac80211/cfg80211 API、固件命令、模块符号及配置差异，再做单独构建与受控替换。
- **FeitCSI：适合先研究独立 CSI/FTM 实验链路。** 官方支持 AX210 与 ARM，但仍需自定义 FeitCSI-iwlwifi。不能从 ARM 支持推导出本板内核兼容，也不能从 monitor/FTM 功能推导持续 AP 并发。官方程序构建目前包含 GTKmm 依赖，CLI 使用本身不意味着可省掉所有 GUI 构建依赖。
- 标准 iwlwifi 官方说明的 AP 支持是 2.4 GHz；5 GHz AP 受 LAR 限制。高流量 AP 目标必须以本板实际信道/驱动/吞吐测试为准。
- FTM 需要验证本端发起/响应能力、对端角色和实际测量成功。不能假设每台已连接手机都可充当 FTM responder；CSI 与 FTM 是两种不同的数据来源。

此模块不会安装 DKMS、切换 monitor 模式、改信道、加载替代模块或打断 router AP。任何后续驱动替换应由协调者与 AP 测试排期，并保留原模块/固件恢复方式。来源与固定版本见 [UPSTREAM.md](UPSTREAM.md)。
