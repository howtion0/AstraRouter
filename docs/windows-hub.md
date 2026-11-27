# Windows 本地 WireGuard 中转实验

本轮用 Windows 模拟云端 endpoint，板卡主动接入。验证范围是：**Mac → Windows SSH 跳板 → WireGuard → RK3576 SSH / 管理网页**。这是 SSH relay 加 WireGuard 的局域网实验，不是 Mac 全三层 VPN、互联网云部署或公网 NAT 穿透验收。

## 只读盘点（2026-11-28）

- Windows 11 家庭版中文版，10.0.26200，AMD64；SSH 会话具有提升后的管理员 token。
- WLAN `192.168.1.193/24`，默认网关 `192.168.1.1`。以太网旧地址 `192.168.137.1/24` 当前断开。
- 原有 Tailscale、VMware VMnet1/8、WSL 虚拟网卡保留。未发现 WireGuard 安装、服务或 `wg.exe`；本次检测未找到 Pi/node 进程或相关 Pi/WireGuard/Astra 计划任务。
- IPv4 各接口原有 Forwarding 均为 Disabled。UDP 51876 盘点时无监听。

盘点不读取现有 VPN 配置、认证文件或进程命令行。

## 本次隔离配置

| 项目 | 设置 |
|---|---|
| Windows 测试接口 | `AstraWGTest`，`10.88.0.1/32` |
| 服务 | `WireGuardTunnel$AstraWGTest`，仅本任务 |
| Endpoint | `192.168.1.193:51876/UDP` |
| 板端 Peer | `10.88.0.2/32`，由板端主动连接 |
| Windows 防火墙 | 本地上述 IP/UDP 端口，仅允许 Kali `192.168.1.192`（板端流量经其 NAT） |
| 默认路由与转发 | 不变，不开启 Windows 网卡 IP forwarding |
| 私有文件 | `C:\ProgramData\AstraRouter\wireguard-test`，仅 SYSTEM / Administrators |
| 开机行为 | 隧道服务设为 Manual；不承诺重启自动恢复 |

Windows 通过 SSH 发起到 `10.88.0.2:22` 的连接，随后 Mac 使用 SSH `-L` 访问板端管理页面。Windows 自身产生这段流量，所以本实验不需要把它改成普通 IP 路由器。隧道不设置 `0.0.0.0/0`，不接管默认流量；现有 Tailscale、虚拟网卡及业务不作改动。

## 官方安装来源与校验

[官方 Windows 下载页](https://download.wireguard.com/windows-client/)提供 AMD64 1.1.1 MSI。本次由 Mac 下载原始 MSI 后传 Windows，安装前必须同时核对传输 SHA256、Windows Authenticode `Status=Valid` 和 WireGuard 发布者。自算 SHA256 只能证明文件一致，不是厂商发布的校验值。

- URL：`https://download.wireguard.com/windows-client/wireguard-amd64-1.1.1.msi`
- 本地计算 SHA256：`7bfed60ad61b785c914b38b61555a975488e1d3ec472dbfb2fcdf498fca75242`
- 官方文档访问日期：2026-11-28。

[WireGuard 企业部署文档](https://git.zx2c4.com/wireguard-windows/about/docs/enterprise.md)明确支持独立 tunnel service 和无 GUI 管理。脚本使用 `/installtunnelservice`、`/uninstalltunnelservice`；MSI 使用 `DO_NOT_LAUNCH=1 /qn /norestart`。安装如报告需要重启，停止并记录，不自行重启。

## 自有脚本与复现

- `scripts/windows/prepare-wireguard-test.ps1`：管理员检查、哈希/Authenticode校验、静默安装、限制目录ACL、Windows本地生成私钥，只返回公钥。
- `scripts/windows/start-wireguard-test.ps1 -BoardPublicKey <板端公钥>`：建立单独配置、窄范围 UDP 规则及独立隧道服务；拒绝覆盖同名已有服务、规则或被占用端口。
- `scripts/windows/stop-wireguard-test.ps1`：只移除本任务隧道及防火墙规则，保留私有文件以供恢复；不卸载共享的 WireGuard 软件，不动其它网络。

密钥不上传 Mac、不入 Git、日志或 README。只交换公钥。诊断只查询 `wg show AstraWGTest latest-handshakes` / `transfer` / `endpoints` 等非密钥字段，禁止使用会输出私钥的 `showconf` 或 `dump`。

## 验收边界

安装成功不等于隧道成功。后续必须检查：实际握手时间、双向计数、Windows 经 `10.88.0.2` 读取板端身份、Mac 通过 Windows 跳板打开板端管理页、原有 SSH 与默认路由未变。尚未完成的步骤不能标为通过。

若以后改成 Mac 自身通过 Windows 作三层转发，需单独设计受限路由、回程和接口级 forwarding。Microsoft 的 [Set-NetIPInterface 文档](https://learn.microsoft.com/en-us/powershell/module/nettcpip/set-netipinterface?view=windowsserver2025-ps)支持按接口设置 Forwarding；本轮不执行该设置。

## 已完成的安装结果

2026-11-28 本轮已执行官方 MSI 安装：Windows 计算的 SHA256 与 Mac 一致；Authenticode `Valid`，签名发布者 `WireGuard LLC`；MSI 返回0，安装版本1.1.1，无重启。私钥在 Windows 私有目录本地生成，未回传。安装结果与隧道验证分别记录如下。


## 已完成的 Windows 端隧道验收

原始证据：[安装与签名](evidence/windows-install.log)、[握手与TCP连接](evidence/windows-hub.log)。日志只含公钥和非敏感状态，未使用 `wg dump` / `showconf`。

- `WireGuardTunnel$AstraWGTest` 正在运行，StartType=Manual；地址 `10.88.0.1/32`、MTU1280。
- 已收到板端握手，样本 Unix 时间 `1795806140`；计数样本接收5476字节、发送4828字节。
- 观察到板端经 Kali NAT 的 endpoint `192.168.1.192:42922`。
- Windows `Test-NetConnection 10.88.0.2 -Port 22` 返回 `TcpTestSucceeded=true`，使用 AstraWGTest 接口，源地址 `10.88.0.1`。
- UDP规则仅匹配本地 `192.168.1.193:51876` 和远端 `192.168.1.192`。
- WLAN默认路由仍为 `192.168.1.1`；WLAN及测试接口IPv4 Forwarding仍为Disabled；Tailscale仍为Running。

首次脚本启动遇到 Windows GUI 子系统程序异步返回导致的退出码误判；检查发现隧道实际已启动，随后恢复本任务的窄防火墙规则、设为Manual并完成上述真实连接验证。脚本已改用 `Start-Process -Wait -PassThru` 获取实际退出码，没有为复测而卸载重装已正常运行的驱动。

Mac 经 Windows 跳板登录板端已通过，SSH 对端实际为 10.88.0.2、来源为 10.88.0.1；经该连接的管理网页 `/` 与 `/health` 均返回 HTTP200，见 [网页证据](evidence/wireguard/mac-web-via-windows.json)。这只证明本局域网实验，不代表公网端到端访问已经验证。

结束实验时，在Windows管理员PowerShell运行 `stop-wireguard-test.ps1`。该动作移除 `AstraWGTest` 隧道及专用UDP规则，保留仅本机管理员可读的私有配置；不会修改Tailscale或默认路由。目前保留两端隧道运行；Mac 的临时网页转发已在验收后关闭。
