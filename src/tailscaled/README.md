# WireGuard 隧道模块

这里保留 AstraRouter 的隧道控制代码。目录名沿用 `tailscaled`，目前后端是 **wireguard-go + wireguard-tools**，没有运行 Tailscale 的 `tailscaled`，也尚未实现 Tailscale 的控制平面、自动发现与中继选择。

## 已部署与验证

2026-11-28 在 RK3576 / Debian 12 ARM64 / `6.1.99-rk3576` 上复核：

- `/usr/bin/wireguard-go`：Debian `0.0.20220316-1+b4`，用户态隧道；使用现有 TUN，不重编内核。
- `/usr/bin/wg`：`wireguard-tools` `1.0.20210914-1+b1`。
- `wg-astra` 地址 `10.88.0.2`，Windows 模拟中心节点 `10.88.0.1`；实际握手、隧道 ping 3/3 通过。
- 本目录已跟踪的控制源码、配置脚本和测试与板端逐文件 SHA256 一致。最新证据：[current-installation.json](evidence/current-installation.json)。旧 preflight 日志保留安装前状态，不代表当前未安装。
- 本次进程 RSS 约 6 MiB，仅为采样值；不是满负载预算。TypeScript 隧道 worker 在 Controller 的同一个 Node 进程中；原生 `wireguard-go` 是独立子进程。

2026-12-23 已验证真实阿里云公网 WireGuard、板端重启自动连接、网页注册绑定和控制回执。云端通过 HTTPS 网页呈现设备状态及实时 CSI 流，手机无需加入 VPN。手机完整 VPN、家庭子网转发、吞吐和长期稳定性仍待验收。当前代码不会自动改默认路由或开启家庭转发。

## 文件入口

| 文件 | 用途 |
| --- | --- |
| [backend.ts](backend.ts) | 创建/停止 `wg-astra`，管理原生进程，配置 peer，读取握手、流量和内存 |
| [worker.ts](worker.ts) | 同一 Node 内的 Worker Thread 接口与环境预检 |
| [plan.ts](plan.ts)、[cli.ts](cli.ts) | 校验离线配置、生成模板；生成不等于应用 |
| [PACKAGES.json](PACKAGES.json) | 固定 Debian ARM64 包来源、版本、大小与 SHA256 |
| [scripts/install.sh](scripts/install.sh) | 本目录安装入口，转交仓库统一的离线校验安装器 |
| [scripts/prepare-config.sh](scripts/prepare-config.sh) | 受限路径内生成私钥或渲染配置；私钥不得入 Git |
| [tests/](tests/) | 配置、worker 和 backend 测试 |

## 安装包为什么不在源码目录里

已下载的 ARM64 `.deb` 保存在本地仓库 `vendor/wireguard/`，实际程序安装在板端 `/usr/bin/`。二进制缓存被 Git 忽略，Git 保存可复现下载脚本与固定哈希；不把 ARM64 程序安装到 Mac，也不复制私钥到源码目录。

在 Mac 的仓库根目录下载或复核缓存：

```sh
python3 scripts/fetch-wireguard.py
scp -r vendor/wireguard astra-board:/home/cat/astra-wireguard-bundle
```

在板端仓库根目录先检查，再按需安装：

```sh
sudo sh src/tailscaled/scripts/install.sh --check /home/cat/astra-wireguard-bundle
sudo sh src/tailscaled/scripts/install.sh --apply /home/cat/astra-wireguard-bundle
```

当前板端已经安装，无需重复执行。此入口仅安装固定的两个包，不启用 VPN、不安装内核/DKMS、不修改全局网络。

## 只读查看

```sh
dpkg-query -W wireguard-go wireguard-tools
sudo wg show wg-astra latest-handshakes
sudo wg show wg-astra transfer
ip -brief address show wg-astra
ps -C wireguard-go -o pid,rss,etime,comm
```

不要公开 `wg showconf`、私钥文件或完整私有配置。模块由 `astra-runtime.service` 统一管理，不另启动第二套 `wg-quick` 服务争用同一接口。

云端设备同步和 CSI 帧流入口见 [cloud-sync.ts](cloud-sync.ts) 和 [csi-snapshot.ts](csi-snapshot.ts)。云端部署说明见 [cloud](../../cloud/README.md)。
