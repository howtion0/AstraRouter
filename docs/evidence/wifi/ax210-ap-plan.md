# AX210 热点实测边界

核查日期：2026-11-28。板卡官方 Debian 12，内核 `6.1.99-rk3576`。

板上已有 iw、rfkill、hostapd、dnsmasq-base、iptables 和 iwlwifi 模块；`cat` 用户 PATH 未含 `/usr/sbin`，不能据此判定软件缺失。无需安装完整 dnsmasq 系统服务。现有 Intel 固件 72 与模块匹配，未替换驱动或固件。

PCIe 枚举后为 Intel AX210 `8086:2725`，产生 `phy0/wlan0`。实际 `iw phy` 报告 AP 模式，2.4 GHz 信道 6 允许发起辐射；PHY 自主管理区域为 CN。5 GHz 具有 no-IR 限制，6 GHz 禁用。因此第一轮只测试 2.4 GHz / 信道 6 / WPA2，不能声称支持 5/6 GHz 热点或大流量性能。Intel 官方驱动资料也明确 iwlmvm 的 AP 支持限于 2.4 GHz：[iwlwifi 文档](https://wireless.docs.kernel.org/en/latest/en/users/drivers/iwlwifi.html)。

配置通过 AstraRouter 既有认证、CSRF API 保存并应用，原版 linux-router 由本项目 wrapper 调用；不修改第三方脚本。`eth0` 保留为管理和上游，热点选用独立 `wlan0` 与 `10.77.0.1/24`，不接管默认路由。首次后端退出码为 1，已自动停止并保存 disabled；增加私有、限长、隐藏密码的诊断日志以定位错误，未将失败记作通过。

缺失的 wireless-regdb 已由 Mac 下载，通过 Debian 官方 InRelease 签名、索引 SHA256 和包 SHA256 验证，再传板复核；详见 wireless-regdb-download.json。旧 apt 候选已经 404，使用新签名元数据确定版本。Regdb 不是目前已证实的失败原因；实际 PHY 已提供有效的自管理区域信息。

验收应分别记录：后端存活、hostapd AP-ENABLED、无线扫描收到 SSID、真实终端关联、DHCP 租约、NAT 上网。没有真实终端连接时，后两项保持未验证。AP 支持不代表当前厂商固件提供 CSI，也不代表 AP 与 CSI 并行已经实现。

## 已完成的板端修复和分项验收

- 缺少 xt_comment / REJECT 导致的退出已通过本项目 scoped wrapper 修复，上游原件未变；8 个 Router 测试通过。
- hostapd 报告 AP-ENABLED，真实 wlan0 AP 为 2.4 GHz ch6 / 20 MHz、无 HT。本轮是连接基线，不是高速性能验收。
- dnsmasq 因读取系统 resolv.conf 权限失败，改为本任务配置显式 DNS `10.42.76.1`。DNS 查询通过热点地址可得到答案，但进一步确认该上游返回 `198.18.0.0/15` fake-IP，应结合 Kali 代理出口验证，不能仅凭 rcode=0 判断完整上网正常。
- 用户手机已看到热点，完成 WPA2 四次握手并获 DHCPACK，地址 `10.77.0.190`；真实数据包命中 wlan0→eth0 和 MASQUERADE。
- 首次观察中回程计数为 0，手机确认无网；父协调者正在核查 Kali TUN / DOCKER-USER 转发路径。不会通过改 AP 驱动或整板重启掩盖上游故障。
- 快速 stop→apply 时出现一次 hostapd watchdog 退出，具体退出原因未独立确认；60 秒自动重试后的同一实例已稳定至少 4 分钟。不要将清理竞争猜测当作已证实根因。

`phone-dhcp-forwarding.log` 中客户端 MAC 已脱敏。私有热点密码仅保存在板 `/var/lib/astra-router/wifi-test-access.json`，不回传仓库。

后续只读核对：wireless-regdb 已由协调者安装并经 dpkg-query 确认同版本。热点运行后 global regdomain 为 CN，PHY self-managed 为 00，信道 6 仍允许发射；应保存分时快照，不能将最初 PHY CN 固定视为持续状态。

协调者在 Kali 为板地址 `10.42.76.124/32` 增加 eth0↔Mihomo 的专用转发规则后，手机回程计数由 0 增至 31，关联仍正常；但板端百度、腾讯、example.com 的 HTTPS 均返回 curl 35，Apple captive HTTP 返回 curl 52。原始结果见 `after-kali-forward.json`。截至这份快照，已验证 Wi-Fi、WPA2、DHCP、双向转发有计数，完整手机互联网访问仍未通过；剩余问题落在上游出口链路，不能把转发计数当作网页可用证明。

## 限定板地址的直连出口修复

Kali 的 NetworkManager 已有 `10.42.76.0/24` 共享 NAT，DOCKER-USER 也已有 eth0↔wlan0 放行。故新增唯一规则 `priority 8999 from 10.42.76.124/32 lookup main`，只让本板绕过失败的 Mihomo TUN 路径；不更改默认路由、全局代理、全局 DNS 或其他来源策略。添加前 priority 8999 为空。SSH 管理连接关闭后重连，规则仍在并指向实际 wlan0 上游。没有配置开机自动恢复。

修复后板直连 192.168.1.1、223.5.5.5、8.8.8.8、1.1.1.1 的 DNS 均正常返回真实地址；限定热点 DNS 改为 223.5.5.5。通过 authenticated API 停止热点、等待原生旧进程及 watchdog 清理 12 秒，再保存并启动，相同 SSID 和密码保留。新实例等待 15 秒仍为同一 PID。

最终板端通过热点 DNS 地址 10.77.0.1 获取 example.com 真实 A 记录，再以该地址执行保持主机名和证书校验的 HTTPS：HTTP 200，TLS verify 0。详见 `direct-egress-verified.json`。此前手机关联及 DHCP 已验证；重启热点之后的手机网页验收仍需重连/ADB 实测，不能用板端 curl 代替。

Kali 管理命令：`sudo /usr/local/sbin/astra-board-egress status`；重加本任务规则 `start`；仅移除本任务规则 `rollback`。源脚本为 `scripts/router-kali-direct-egress.sh`。规则的所有权标记保存在 Kali `/var/lib/astra-router-board-egress/owns-rule-8999`。回滚不动既有 NAT、防火墙或其他代理，可能恢复之前不可用的板端代理出口。

## 手机端最终验收与清理

2026-11-28 小米 MIX Flip 经 ADB 连接成功，IP10.77.0.105。蜂窝数据状态为0（原状态未修改），curl绑定Wi-Fi源地址分别访问Example与百度，HTTP200且TLS验证0；网关3次ping零丢包。见 `xiaomi-adb-network.json`。

确认本板priority8999直连策略有效后，已删除调试过程中新增的 `astrarouter-board-tun-20261128` 两条Mihomo方向规则；保留原共享网段eth0↔wlan0规则。清理后手机再次访问Example仍HTTP200/TLS验证0。没有重启板子或修改其它项目代理。
