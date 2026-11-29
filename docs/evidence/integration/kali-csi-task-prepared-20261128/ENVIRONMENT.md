# 环境与资源核查（2026-11-28，基线构建轮）

## 本任务单元（Kali Pi）cgroup 限额

systemd 瞬态单元 `astrarouter-csi-20261128.service` 施加，已实测：

| 项 | 值 |
| --- | --- |
| memory.max | 402653184 B = 384 MiB |
| memory.swap.max | 0（无交换） |
| cpu.max | 200000/100000 = 2 CPU |
| pids.max | 128 |

监控单元 `astrarouter-csi-20261128-monitor.service`（32M/Swap0/10%）全程 active，构建期间持续采样。

## 编译容器（本轮实际使用）

- 镜像：`sha256:3c48d13c630ffa42fe283d05b7a4cda5f5abbf016e421aaac8db579ebcda5885`（ubuntu 22.04 amd64，复用已停止的 lubancat-build-20261127 依赖快照）。
- 限额（协调者已短时验证并记于 `logs/container-limits-precompile.log`）：memory.max=939524096（896 MiB）、memory.swap.max=0、cpu.max=200000/100000（2 核）、cpuset.cpus.effective=0-1。
- 每次 `scripts/compile.sh` 重新走 preflight（内存/磁盘/PSI/换页）并要求监控 active；容器 --network none、--cap-drop ALL、非特权、工具链只读挂 `/opt/toolchain`、`-j1`。

## 容器内工具（构建所需已具备）

- make 4.3、host gcc 11.4.0、flex 2.6.4、bison 3.8.2。
- 交叉：`/opt/toolchain/bin/aarch64-none-linux-gnu-gcc` 10.3.1、ld 2.36.1（arm-10.29 2021.07），33 个工具二进制。
- 镜像不含 /task 挂载内容；未假设旧容器工具全量可用，按 command -v/运行错误核对（本轮 flex/bison/make/gcc 均在）。

## 宿主机级资源（构建前后实测）

- MemAvailable：构建前 ≈3.4 GiB（满足编译门槛 2432 MiB）；preflight 每次通过。
- 磁盘：任务分区可用 ≈24 GiB（满足 >5 GiB）；解包 headers 64 MiB + iwlwifi 4.3 MiB + 产物 ≈8.4 MiB，第一阶段 1 GiB 预算内。

## 网络出口（本轮不变）

- 仅 DeepSeek API（经 `127.0.0.1:17898`）可用；github.com 经代理 CONNECT 403、直连 TLS EOF。**本轮所有输入均由协调者转入 inputs/，未自行下载。**

## 板端

- `10.42.76.124` 可达（ping 通）；本轮未对板做任何写操作。headers 由协调者从板 /usr/src 转出。

## 执行边界

- 仅解包校验 + 无 CSI 厂商 iwlwifi 外部 Kbuild 基线；未加载、未安装、未改板。详见 STATUS.md 与 logs/。
