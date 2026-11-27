# AstraRouter 私有子网访问

本模块沿用目录名 `src/tailscaled`，实际实现是 **内核 WireGuard 的只读检测与离线配置生成 Worker**，没有运行或复制 Tailscale。它在 controller 的同一个 Node 进程中运行一个线程，不新增 Node 守护进程；数据转发计划由 Linux 内核完成。

用户已决定本阶段先完成本地代码及 Git 同步，云端部署以后进行。当前没有建立远程访问隧道，也没有修改板卡默认路由、网络接口、防火墙或 SSH。

## 拓扑与访问方式

```text
手机 WireGuard 客户端
       │ 加密 UDP，固定公网 endpoint
       ▼
云服务器 / WireGuard hub
       │ 加密 UDP，板卡主动连接并保活
       ▼
RK3576 / WireGuard 子网路由端
       │ 受限转发；必要时仅对远程手机地址做 SNAT
       ▼
家中设备原有内网 IP：HTTP(S)、SSH 等
```

这是三层 hub-and-spoke 子网路由。手机访问 `http://设备内网IP` 或 `ssh 用户@设备内网IP`，不需要在每台家庭设备上安装 VPN。没有二层桥接、广播或 mDNS 自动发现；没有自动 NAT 打洞、DERP、账号控制面或 Tailscale 的 ACL 功能。公网 hub 是所有远程访问流量的中转点，其带宽和链路延迟影响速度；不能承诺所有网络下均能连通 UDP。

`vpnSubnet` 使用一个与家庭、云 VPC、手机所处网络均不重叠的私有 `/24`：hub `.1`、板卡 `.2`、手机 `.3`。目前只支持一台板卡、一部手机和一个家庭子网、IPv4。手机 VPN AllowedIPs 仅包含这三个隧道地址及家庭子网，不接管手机全网流量。家庭终端自己的防火墙与登录认证仍然生效。

## 板端实测

2026-11-28，`ssh astra-board`，内核 `6.1.99-rk3576`：

- headers `.config` 明确 `# CONFIG_WIREGUARD is not set`。
- `modprobe -n wireguard` 报模块不存在。
- 没有 `wg` 工具。
- 因此本内核不能直接启用此方案，安装 `wireguard-tools` 本身不能补齐内核能力。当前 `ready:false` 是预期诊断结果，不是隧道通过。

未来需要与厂商内核、配置及版本匹配的 WireGuard 和密码学依赖支持，经独立构建/启动验收后才可部署。此任务没有安装模块、替换内核、重启或切换用户态替代方案。不能以离线模板测试代替真实握手/流量测试。

## Worker 接口

入口 `src/tailscaled/worker.ts`，独立构建入口对应 `src/tailscaled/dist/worker.js`。父进程使用 `new Worker(...)`。

| 方向 | 消息 |
|---|---|
| Worker → controller | `{type:"ready",module:"tailscaled",backend:"kernel-wireguard",protocol:1}` |
| 请求 → 响应 | `{type:"status",id}` → `{type:"status",id,data}` |
| 请求 → 响应 | `{type:"templates",id,plan}` → `{type:"templates",id,data:{文件名:文本}}` |
| 请求 → 响应 | `{type:"shutdown",id}` → `{type:"shutdown",id,ok:true}` 后退出线程 |
| 失败 | `{type:"error",id,error:不含原始输入的说明}` |

`ready` 消息只表示线程可接受请求；`status.data.ready` 表示检测到了内核支持和工具；`status.data.deployed` 本版本始终为 `false`，不能据此推断已有其他 VPN 的运行状态。status 不输出 WireGuard 密钥或运行配置；最多运行一次有 3 秒超时的 `modprobe -n` 模拟查询，不加载模块。没有自动轮询。线程隔离不等于安全隔离，只有可信 controller 可以提交消息。

## 离线生成

`plan.ts` 严格检查字段、IPv4 私网 CIDR、规范网络地址、重叠网段、接口名称、固定 endpoint、端口及 3 个独立的 32 字节公钥。拒绝 IPv6、默认路由、额外字段和注入字符。`otherLocalSubnets` 填写其他已知网络（云 VPC、上联、手机所在地等）；不要再次填写家庭目标网段自身。校验只能覆盖提供的信息，不能自动发现未来手机所在网段。冲突时应重新规划地址，不用更宽 AllowedIPs 绕过。

示例形状（公钥占位符必须换成真实**公钥**；不是可直接部署配置）：

```json
{
  "endpoint": "vpn.example.com:51820",
  "homeSubnet": "10.77.0.0/24",
  "vpnSubnet": "10.88.0.0/24",
  "lanInterface": "wlan0",
  "interfaceName": "wg-astra",
  "hubPublicKey": "HUB_PUBLIC_KEY",
  "boardPublicKey": "BOARD_PUBLIC_KEY",
  "phonePublicKey": "PHONE_PUBLIC_KEY",
  "masquerade": true,
  "otherLocalSubnets": ["192.168.1.0/24"]
}
```

地址只是示例；真实 LAN 及接口应由 router 模块最终配置决定，尤其不能把板卡当前管理上联误当作家庭 LAN。

1. Linux hub 和板卡各自用 `scripts/prepare-config.sh generate-key /etc/wireguard/astra.key` 生成密钥；手机用其 WireGuard 客户端生成。只交换 `.pub` / 公钥，私钥留在产生它的设备。脚本依赖已安装 `wg`、使用 `umask 077`，拒绝覆盖已有文件，且不会启动网络。
2. 把三端公钥及规划写入仓库以外的 `PLAN.json`。从项目根目录执行：
   ```sh
   node node_modules/typescript/bin/tsc -p src/tailscaled/tsconfig.json
   node src/tailscaled/dist/cli.js /private/path/PLAN.json /private/path/new-output
   ```
   CLI 要求全新绝对输出目录，拒绝输出到当前项目目录内。输出 `hub.conf.in`、`board.conf.in`、`phone.conf.in` 与两份受限防火墙脚本。所有配置仍是占位私钥，不会连网。
3. 各 Linux 端使用自己的私钥渲染：
   ```sh
   sudo sh prepare-config.sh render board.conf.in /etc/wireguard/astra.key /etc/wireguard/wg-astra.conf
   ```
   hub 选择自己的 `hub.conf.in`。必须确认本地私钥推导出的公钥与计划一致。手机将模板中的 Interface 私钥替换为手机本地密钥，或在客户端手工填写对应 Peer、Address、AllowedIPs；不把完整手机配置/二维码放入 Git 或日志。

## 以后实际部署时的边界

本轮不执行以下网络动作。部署前必须确认内核及工具、真实接口和地址、原有防火墙及云安全组。hub 开放规划的 UDP 端口（示例 51820），无需给整个家庭开放公网 TCP 端口。

生成的防火墙脚本只有显式 `apply` / `remove` 才执行；无参数只显示用法退出。规则有 `astra-wg-hub` / `astra-wg-board` 注释，可重复执行；不清空其他规则，不修改 FORWARD 默认策略。脚本要求已明确启用 `net.ipv4.ip_forward=1`，自己不改 sysctl。部署时保留 SSH 管理路径和回滚通道，按需先启用 forwarding，再执行相关 `sh ROLE-firewall.sh apply`、`wg-quick up wg-astra`；停止时 `wg-quick down wg-astra`、`sh ROLE-firewall.sh remove`。默认不添加开机自动服务，也不自动恢复 sysctl，因为可能有其他路由服务依赖它。

- hub 仅转发手机隧道 `/32` 到家庭网段和板卡隧道 IP；只允许对应已建立回包。
- 板卡仅转发手机 `/32` 到指定 LAN/家庭子网；板卡自身额外允许手机访问 TCP 22、80、443。其它端口需要后续明确修改规则，不能默认开放任意本机服务。
- `masquerade:true` 仅对手机 `/32` → 家庭子网、指定 LAN 做 MASQUERADE；家庭设备看到的来源是板卡 LAN 地址，因此通常不需要修改家庭网关回程路由。
- `masquerade:false` 保留手机来源 IP，但家庭设备使用的网关必须能将手机隧道地址路由回板卡。缺回程路由时请求可能到达、回包却丢失。
- 云上其它安全组、主机 nftables 规则、Docker chains 仍可能阻断；模板不证明其兼容性。不要盲目同时使用 iptables-legacy 和 nft 后端。失败时按握手、路由、FORWARD、NAT、终端防火墙逐层验证。

## 验证与后续验收

```sh
node node_modules/typescript/bin/tsc -p src/tailscaled/tsconfig.json
node --test src/tailscaled/dist/tests/*.test.js
```

本地/板端记录见 `src/tailscaled/evidence/board-validation.log`：配置拒绝规则、拆分路由、受限 NAT、hub 转发和 Worker 协议。真实隧道验收尚未执行：必须记录三端握手、手机经公网访问家庭设备网页/SSH、手机默认互联网流量未改道、当前管理 SSH 不受影响、断网重连，以及停止后自有规则清理。流量测试前后记录 RAM、CPU、吞吐及延迟；目前没有可声称的 WireGuard 稳态内存占用数据。

## 官方参考

访问日期 2026-11-28：

- [WireGuard Quick Start](https://www.wireguard.com/quickstart/)：内核接口、wg 工具、密钥与 NAT 保活。25 秒是此示例的保活设置，仍需依实际网络验证。
- [WireGuard Linux 网络集成说明](https://www.wireguard.com/netns/)：接口、UDP socket 与路由。

没有复制或修改第三方源码；仓库仅包含 AstraRouter 自己的校验、Worker 和配置生成脚本。
