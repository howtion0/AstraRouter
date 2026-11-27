# 用户态 WireGuard 后端

`src/tailscaled` 沿用原目录名，实际管理 **wireguard-go + wireguard-tools**，没有运行或复制 Tailscale。TypeScript 控制逻辑在统一 Node 的 tunnel Worker 线程；WireGuard 加解密由一个原生 Go 子进程承担，经 TUN 进入 Linux 网络栈。无需重编内核，不依赖 AX210。

## 本次已经实现和验证

2026-11-28，LubanCat-3 / RK3576 / Debian12 / Linux6.1.99-rk3576：

- 原厂 `CONFIG_TUN=m`、tun.ko 已加载。`CONFIG_WIREGUARD` 仍未启用，内核版本未改变。
- 在 Mac 下载并验证 Debian ARM64 go/tools 两包，传板离线安装；无内核、DKMS、编译器或额外 Node 守护进程。
- 双隔离 namespace：真实非零握手，3次ping零丢包，1MiB HTTP传输SHA256一致；主机接口与路由前后相同，临时key/process/namespace/socket已清理。
- Windows 模拟 hub `10.88.0.1`，板端 `10.88.0.2`：经 Kali NAT 主动连接，实际握手与SSH通过。
- Mac经Windows SSH跳板访问板VPN地址，再通过SSH本地转发访问管理页面：`/`与`/health`均HTTP200。
- 生产后端停止时移除自有接口/路由，重新启用后恢复握手；默认路由不变。

**边界：这是同一现场网络中的模拟云端，不是公网阿里云部署。Mac当前使用SSH中继，不是整台Mac加入三层VPN；手机端及家庭子网转发尚未开启。** 两个终端的既有默认路由、Windows Tailscale、板端 RKLLM 服务保持正常。

证据：[隔离测试](evidence/wireguard/isolated/result.json)、[Mac网页](evidence/wireguard/mac-web-via-windows.json)、[生命周期](evidence/wireguard/wireguard-lifecycle.json)、[Windows](evidence/windows-hub.log)。前两次未完整通过的测试及初次安装失败日志保留，不混作成功。

## 安装与来源

固定包版本与发布者SHA256见 [PACKAGES.json](../src/tailscaled/PACKAGES.json)：wireguard-go `0.0.20220316-1+b4`、wireguard-tools `1.0.20210914-1+b1`，来自 Debian bookworm main ARM64。仅依赖已存在的 libc6。

```sh
# Mac；下载到Git忽略的vendor/wireguard
python3 scripts/fetch-wireguard.py
ssh astra-board 'mkdir -p ~/AstraRouter/vendor/wireguard'
scp vendor/wireguard/* astra-board:AstraRouter/vendor/wireguard/
# 板端先只检查，再安装；--check不安装、不下载
sudo bash scripts/wireguard-offline-install.sh --check /home/cat/AstraRouter/vendor/wireguard
sudo bash scripts/wireguard-offline-install.sh --apply /home/cat/AstraRouter/vendor/wireguard
```

安装脚本验证恰好两包、包名/架构/哈希与依赖模拟；实际 `dpkg --install` 只读本地包。第一次使用apt的no-download本地包模拟失败，最终分为apt只模拟＋dpkg离线安装。发布者来源由既有Debian archive keyring验证InRelease，Packages内容SHA匹配签名索引，再对包哈希；自算传输哈希与发布者索引校验分开记录。版本固定不等于宣称最新上游版本。不会安装`wireguard`元包或推荐的内核/DKMS。

## 管理配置与启动

统一服务 `astra-runtime.service` 设置 `ASTRA_TUNNEL_MANAGED=true`，状态目录 `/var/lib/astra-router/tunnel`：

| 文件 | 用途 |
|---|---|
| `board.key` | 本地私钥，仅在本板生成，0600，不进入Git/日志 |
| `backend.json` | 0600；`{enabled:boolean, plan?:TunnelPlan}`，只含公钥及网络规划 |
| `status.json` | 定期状态，含原生PID、握手时间、RX/TX、RSS；没有私钥 |

使用 `src/tailscaled/scripts/prepare-config.sh generate-key /etc/wireguard/astra.key` 可独立生成本地key；交给托管后端时将它以0600安装为`board.key`。必须保留既有key，不要随意重生成导致对端公钥失效。公钥可用 `wg pubkey < board.key` 查询；不要输出私钥。

完整 plan 字段和校验见 `src/tailscaled/plan.ts`：固定endpoint、公钥、家庭私有子网、独立VPN /24、接口名、已知其它子网。托管后端额外固定接口名为`wg-astra`，拒绝接管已存在的接口，检查本机实际地址与VPN子网重叠，核对本地私钥与plan.boardPublicKey。

```json
{"enabled": false}
```

这是安全的停用配置。启用需要完整合法plan和匹配key，不提供真实endpoint/key的模板不会启动。配置可用原子重命名写入；Worker每10秒读取，变化时先清理旧实例再重建。失败最多重试3次，至少间隔60秒；修正配置后才重置次数。启动前MemAvailable必须至少1.5GiB。

当前实验配置将Windows `192.168.1.193:51876` 作为固定endpoint；hub地址`.1`、板`.2`、手机保留地址`.3`。手机公钥槽目前仅占位，不存在已部署的手机peer。生产时必须替换为真实手机公钥并配置hub。

后端使用 `wireguard-go -f wg-astra`，通过 `wg set ... private-key 文件路径` 配置，私钥不进argv或线程IPC。只添加hub/phone两个 /32 路由，MTU1280、保活25秒；不改变默认路由，不自动启IP forwarding、防火墙或NAT。Go子进程受统一service的320MiB RAM/Swap0及CPU亲和性限制，`GOMAXPROCS=1`为当前省资源起点，不能当作最大吞吐配置。

查询与停止：

```sh
sudo cat /var/lib/astra-router/tunnel/status.json
sudo wg show wg-astra latest-handshakes
sudo wg show wg-astra transfer
# 编辑backend.json为 {"enabled":false}，等待至多10秒
# 或停止整个项目（会同时停止Router/NPU线程）
sudo systemctl stop astra-runtime.service
```

不要对托管中的同名接口再执行wg-quick或手工删除。controller停止会通知线程清理；tunnel线程异常退出会重启整个unit，以清理原生子进程，单进程设计因此存在故障联动。

## Worker 协议

`ready`仅表示线程可接收消息，protocol=2。支持status、templates和shutdown；实际启停由私有配置文件决定，不接受任意Shell或路径执行。`status.ready`表示具备后端与TUN工具能力，`deployed`表示托管接口运行，`runtime.handshakeRecent`才表示近期握手；没有握手不能声称远端打通。`runtime.homeForwarding=false`明确本阶段未开放家庭转发。

所有TS依旧同一个Node进程。原生Go进程独立存在；RSS和cgroup含义不同，不相加。Windows详细部署、SSH转发及停止命令见 [Windows模拟hub](windows-hub.md)。

## 资源实测

隔离测试两Go进程采样峰RSS6.30/6.34MiB、PSS4.16/4.20MiB；整个含Python HTTP测试的cgroup峰36.32MiB，OOM0，最低MemAvailable2.387GiB。生产单peer空闲RSS约3.3MiB，持续大流量峰值尚未测试，不能由1MiB样本推算最大吞吐或保证长期低于50MiB。

隔离试验的临时cgroup未暴露cpu.max，使用CPU0亲和性约束；后续生产服务实测cpu.max存在，纠正了早期“内核不支持quota”的判断。生产限制CPU0–1并配置CPUQuota=200%；RAM上限及Swap0从cgroup查询验证。/proc/pressure/memory仍不存在，不宣称PSI监控生效。保留多个CPU给系统和原有模型，不表示8核CPU已经不够用。

## 后续家庭子网与公网部署

仍保留三层hub-and-spoke计划生成器：`node src/tailscaled/dist/cli.js PLAN.json /private/new-output` 生成Linux hub/board/phone模板与受限apply/remove防火墙脚本。该工具不启动网络。手机访问家庭设备原有内网IP，无需每台安装VPN；不支持二层广播/mDNS、Tailscale控制面、自动打洞或DERP。

真实部署需独立VPN网段，与家庭/云VPC/手机所在网络均不重叠；家庭LAN接口不能误选管理WAN。Linux hub/board转发脚本只允许手机/32到目标家庭子网及对应回包；选择masquerade时只SNAT此流量，不选则需家庭网关回程路由。需要明确启用IPv4 forwarding，脚本不会自动改全局sysctl。不要将这些Linux脚本直接用于当前Windows测试端。

阿里云安全组/UDP入口、手机真实配置、家中设备防火墙、断网重连、大流量吞吐和公网NAT环境仍需单独验收。本次没有自动开机验证；板端unit已有enable，Windows测试隧道设Manual，不能承诺两端重启后自动恢复。

官方来源（2026-11-28）：[WireGuard Go](https://git.zx2c4.com/wireguard-go/about/)、[Debian ARM64](https://packages.debian.org/bookworm/arm64/wireguard-go)、[WireGuard命令](https://www.wireguard.com/quickstart/)、[网络命名空间](https://www.wireguard.com/netns/)。第三方源码没有复制修改，自己的控制代码保留在此仓库。
