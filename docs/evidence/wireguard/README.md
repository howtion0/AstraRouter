# WireGuard 用户态验收证据

隔离基线由 `scripts/wireguard-netns-proof.py` 执行。此目录保存脱敏结构化结果，不含私钥、完整 wg 配置或 `wg show dump`。

测试使用两组随机命名 Linux 网络 namespace、其中直接创建的 veth、两份临时私钥、两个 `wireguard-go -f` 原生进程。每个 Go 进程 `GOMAXPROCS=1`。只有 namespace 内存在测试路由：外层链路 192.0.2.0/30，隧道 10.250.76.0/30。主机默认路由与防火墙不修改。

在板上运行（先完成离线包安装；root；本命令不是开机服务）：

```sh
sudo systemd-run --unit=astra-wg-proof-TIMESTAMP --wait --pipe \
  -p MemoryMax=192M -p MemorySwapMax=0 -p CPUQuota=100% \
  -p CPUAffinity=0 -p TasksMax=64 -p RuntimeMaxSec=110 \
  /usr/bin/python3 /home/cat/AstraRouter/scripts/wireguard-netns-proof.py \
  --run --output /home/cat/AstraRouter/docs/evidence/wireguard/isolated
```

脚本拒绝没有资源上限的直接运行；初始 MemAvailable 必须至少 1.5 GiB。监测到持续低于 1 GiB 或可用时的 memory PSI some avg10 > 20 时结束本任务进程。此板没有 PSI 接口，结果写 null，不伪造压力值。文件传输限制 1 MiB，超时和整体时长有界。

通过条件：真实非零 WireGuard 握手时间、双端非零 RX/TX、ping 成功、传输前后 SHA256 一致；清理后两个 namespace、自己的 Go/HTTP 进程不存在；主机 IPv4/IPv6 路由及接口清单前后一致。结果还记录两 Go 进程 RSS/PSS 采样峰值和整体 cgroup memory.peak/events。

本基线只证明板端用户态加解密、TUN 和局部通信；不等价公网中转、跨主机、家庭子网或大吞吐验收。1 MiB 样本不能用来宣称长时间稳态内存或最大性能。

## 2026-11-28 板端最终结果

`isolated/result.json` 与 `isolated-console.log` 为完整通过记录，退出码 0。两端实际握手、ping 3/3、1 MiB 文件 SHA256 一致；传输用时 0.636 秒，仅作有界验证，不作为最大吞吐指标。

15 次资源采样中，两个 Go 进程 RSS 峰值分别约 6.30 / 6.34 MiB，PSS 峰值约 4.16 / 4.20 MiB。包含测试 Python、HTTP 进程的整体 cgroup memory.peak 为 38,088,704 字节（约 36.32 MiB），OOM 事件为 0；最低系统 MemAvailable 约 2.39 GiB。这是短时受控试验，不能外推生产高并发或稳态内存。

`memory.max=201326592` 和 `memory.swap.max=0` 实际生效。当时临时测试 cgroup 未暴露 cpu.max（不能据此推断整个内核不支持；后续生产 service 已观察到 cpu.max），因此该次不能把 systemd 接受 CPUQuota 属性说成配额生效；本测试改用实际 `cpuAffinity:[0]` 将整个测试进程树限制在一个逻辑 CPU。主机接口与路由前后完全一致，任务 namespace 和进程全部退出。

保留历史失败：`isolated-attempt1-console.log` 在 CPU 配额接口预检失败，未创建 namespace；`isolated-attempt2-monitor-incomplete.log` 的通信虽通过，但监控线程因缺 PSI 接口异常，不能作为完整验收。修正后的第三次才是本段通过结论。没有把旧失败改写为通过。

离线安装脚本在模拟阶段仅使用 `apt-get -s --no-install-recommends`（模拟本身不下载）；真正安装使用 `dpkg --install` 两个经校验的显式本地文件，因此不获取网络依赖。原先 `-s --no-download` 组合与本地文件导致 apt exit100，父任务保留原始失败日志；最终安装记录为 `offline-install.log`。仅安装 wireguard-go 和 wireguard-tools，没有内核、DKMS 或 wireguard 元包。
