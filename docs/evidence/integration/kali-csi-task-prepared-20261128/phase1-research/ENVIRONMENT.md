# 环境与资源核查（2026-11-28 实测）

## 本任务单元（Kali Pi）cgroup 限额

由 systemd 瞬态单元 `astrarouter-csi-20261128.service` 施加，已用 `/proc/self/cgroup` 与 cgroupfs 实测：

| 项 | 值 |
| --- | --- |
| memory.max | 402653184 B = 384 MiB |
| memory.current（核查时） | ≈333 MiB（接近上限） |
| memory.swap.max | 0（无交换） |
| cpu.max | 200000/100000 = 2 CPU |
| pids.max | 128 |

监控单元 `astrarouter-csi-20261128-monitor.service` 独立存在（MemoryMax=32M、Swap0、CPUQuota10%）。

## 宿主机级资源

- 物理内存 total≈7.6 GiB，MemAvailable≈3.0 GiB（核查时）；宿主机有 swap，但本单元 swap.max=0，不可用。
- 磁盘 `/home/howtion/tasks/astrarouter-csi-20261128` 所在分区：total 226G，可用 24 GiB，满足 >5 GiB 门槛。
- 第一阶段 1 GiB 源码/产物预算足够（IAX≈38 MiB + headers≈100 MiB 解压 + iwlwifi 子树≈20 MiB；工具链 652 MiB 已在旧任务目录，不计入本目录）。

## 编译工具链（已具备，无需再请求）

- 路径：`/home/howtion/tasks/lubancat-build-env-20261127/build/toolchain`
- `aarch64-none-linux-gnu-gcc` 10.3.1 20210621（GNU Toolchain for the A-profile Architecture 10.3-2021.07 / arm-10.29）
- 目标三元组 aarch64-none-linux-gnu，与板端编译器记录（ARM GNU 10.3-2021.07 / GCC 10.3.1 / binutils 2.36.1）一致。
- 大小 652 MiB。编译容器只读挂载到 `/opt/toolchain`（见 scripts/compile.sh），不改全局 PATH。

## 编译容器与镜像

- `scripts/compile.sh` 使用基础镜像 `ubuntu:22.04`（ID `sha256:86f1a8d7b38e...726f90`，amd64，已存在）。
- 容器配置：memory=896m、memory-swap=896m（即 swap0）、cpuset 0,1、pids-limit=128、--cap-drop ALL、--network none、非 privileged。
- 截至本次退出，未创建/未运行任何编译容器（docker ps 无 `astrarouter-csi-build-20261128`）。
- 旧容器 `lubancat-build-20261127` 的依赖在其可写层，不能视为新容器已安装（需按日志用 `--root` 离线安装验证过的 deb）。

## 网络出口（实测）

| 目标 | 方式 | 结果 |
| --- | --- | --- |
| api.deepseek.com | 经 HTTP(S)_PROXY=127.0.0.1:17898 | TLS 建立成功，返回 401（预期，证明代理存活） |
| github.com | 经同一代理 | `CONNECT tunnel failed, response 403`（代理仅放行 DeepSeek） |
| github.com | 直连（去代理） | `TLS connect error: unexpected eof`（无直连出口） |

结论：当前仅有 DeepSeek API 出口，**不能**自行下载任何源码/headers/依赖。所有大文件须由 Mac 下载后转入 `inputs/`。上一轮“无凭据 TLS 验证恢复”仅确认 DeepSeek 出口可用，不表示可下载依赖。

## 板端可达性

- `ping 10.42.76.124` 通（0.648 ms），板在线。
- 本机无直接 SSH 凭据/配置指向该板；headers 提取由协调者完成（或经既有 home-kali/home-win 跳板）。
- 未对板做任何写操作；仅 ping 只读确认可达。

## 本阶段实际执行边界

- 未下载任何大文件、未 git fetch、未编译、未创建编译容器、未改板网络/AP/驱动/固件。
- 仅做了只读核查并产出本目录文档与日志。
