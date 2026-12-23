# AstraRouter CSI / FTM 接力文档

更新于 2026-12-23。项目目标是在 LubanCat-3 上运行家庭软路由与 AI 管家，单张 AX210 保持 AP 在线，同时采集受控家庭设备的 CSI，后续增加 FTM。接力人员应优先阅读 [最新实测复核](evidence/csi-review/FW71-VERIFICATION.md)、[连续采集诊断](evidence/csi-review/CONTINUITY-STATUS.md)、[系统架构](PROJECT.md) 和 [复现说明](REPRODUCING.md)。

## 设备与开发环境

- LubanCat-3 / RK3576，ARM64，Debian 12，厂商 Linux `6.1.99-rk3576`；真实 RAM 4 GB（3988672 KiB）。12 月 23 日 MemAvailable 2497280 KiB，无 Swap。
- AX210HMW 已实际安装，PCI `8086:2725`，无线 `wlan0`；热点目前为信道 6 / NOHT20。
- `CONFIG_CFG80211=y`、`CONFIG_MAC80211=y`，`CONFIG_IWLWIFI=m`、`CONFIG_IWLMVM=m`，完整 backport 直接加载存在同名 sysfs 类与 Generic Netlink 冲突。匹配名的 headers 位于 `/usr/src/linux-headers-6.1.99-rk3576`。
- Mac 用于编辑、下载与 Git，Kali 与板端用于编译和实机验证。源码仓库 `howtion0/AstraRouter`，板端源码 `/home/cat/AstraRouter`、实际部署 `/opt/astra-router`。SSH 地址以本地现有 SSH 配置与新连通性为准，当前 Mac 已能使用 `ssh astra-board` 直接登录。
- 统一 TypeScript 宿主为一个 Node.js 进程及 Worker Threads，既有 RKLLM 是独立服务。CSI 原生采集目前为独立实验程序，Node `csi-worker` 仍只负责预检。

## 当前已完成与待验收

| 项目 | 状态 |
| --- | --- |
| AX210 PCIe / AP / 手机 DHCP、DNS、HTTPS | 历史真实终端验收通过 |
| 原生连续 CSI | API 71 同一次加载 AP 64 帧、HT20 monitor 48 帧、默认节能 AP 16 帧 |
| 固件对照 | API 72 两种节能设置仍单帧，API 71 连续结果可复核；具体闭源微码内部机制未确认 |
| CSI 样本与可视化 | 私有原始样本 129 个已重新解码并逐一核对哈希，Git 中为去标识矩阵、日志和热力图 |
| 运行环境 | 各试验回滚至原厂 `72.a764baac.0` 与原 AP；12 月 23 日重新核实 `astra-runtime active` |
| Node CSI 常驻、与 NPU/消息总线集成 | 待完成 |
| CSI 与 AP 吞吐/延迟对照、长时间稳定性 | 待完成 |
| FTM 发起/响应、真实距离测量 | 待完成 |

用户反馈实际运行约两周无问题。12 月 23 日当前启动约 80 分钟、核心服务重启计数均为 0、当前无线收发错误为 0，板端时钟错误且历史日志不完整。[长期使用反馈与日志复核](evidence/csi-review/LONG-RUN-20261223.md)

## 复现所需的固定输入

- 厂商内核参考源码 `1eb5e0460564d8092d039e1ea817a7be35900ffd`，IAX `20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21`。
- 原厂 `iwlwifi.ko` 与候选 `iwlmvm.ko`，后者 SHA256 `68d0a530d50d8cc371a0c77e764ad28b25add2488dbcb2d0ade695248a22b4bb`。保留 MSI-X 9 队列与 `amsdu_size=0`。
- 官方 `iwlwifi-ty-a0-gf-a0-71.ucode`，内部 `71.058653f6.0`；固定 Linux firmware commit `8b07c1fb1d8de4259611a0cccaeda893d792cd91`。SHA256 `a4a0c77a84f9bb279c5b4e83a8949073f4a93f248fcfff90ff2147ac658eba95`。[下载及哈希复核](evidence/csi-review/FW71-VERIFICATION.md)
- 原生源码及 `.ko` 在 `src/csi-worker/native/reviewed-20261128/`，用户态 C collector、Python decoder 在 `src/csi-worker/native/collector/`。API 71 复现实验须按实际固件请求文件名与内部版本核验，现有 `fw-trial-*.sh` 对应较早的 API 72 对照。
- 原始数据只保存在私有 Mac 缓存 `~/Library/Caches/AstraRouter/board-20261201/` 与板端 `/var/lib/astra-csi-trial.*`。Git 中样本哈希单和去标识可视化足以追溯结果。

## 接下来

1. 重新核查现有板端连接、固件、模块、内存、运行服务与时钟（最近板端时钟偏离实际日期）。
2. 以 12 月 1 日已验收组合整理明确的 API 71 加载、启停与回滚脚本。先保留有线 SSH，复用候选模块和固件哈希，确保试验失败能恢复原厂状态。
3. 在受控 AP 采集窗口中接入 Node Worker。使用固定长度缓冲、限速与状态消息，验证样本数量、丢帧与内存峰值，保持网络转发独立。
4. 以同一信道、相同真实负载比较 CSI 关闭和开启，记录 iperf3 吞吐、p95/p99 时延、重传、掉线、CPU、内存、温度与实际帧率。FTM 独立验证本端及对端角色和测量成功率。
5. 准确记录源码、固定依赖、产物哈希与真实试验结果，同步 Mac 与 GitHub。凭据、原始 MAC、私有配置和大型模型权重留在本地私有存储。

现阶段无需再尝试旧 API 72 的 rearm、AMSDU、纯监听或单队列 MSI 等已记录对照。若需改内核或启动配置，应先完成实际变更设计与恢复路径，并与用户确认维护窗口。
