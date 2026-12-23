# 开发网络与恢复

记录日期：2026-11-28（UTC+08:00）。地址来自当前 DHCP/本地配置，后续可能变化。

## 2026-12-23 开发网络更新

Mac 和 Kali 连接同一个家庭 LAN，RK3576 仍通过 Kali 的 `eth0` 有线连接。板端 NetworkManager 的 `Wired connection 1` 增加了一个与家庭 LAN 同段的 `/32` 地址，保留原有 DHCP 地址及默认网关。Kali 通过指向板端的 `/32` 主机路由、`wlan0` 的单地址 proxy ARP 及仅允许开发 Mac 与板端之间转发的防火墙规则实现直接访问。

Mac 的 `ssh astra-board` 现为直接连接，`ssh astra-board-via-kali` 保留跳板入口。实际从板端 `SSH_CONNECTION` 确认源地址是 Mac 本机。本地连接配置及地址见私人开发交接记录。Kali 新增 `/etc/NetworkManager/dispatcher.d/91-astra-board-lan`，仅在指定有线和 WLAN 连接及原网段匹配时恢复上述规则。若 DHCP 地址或家庭网段改变，需要更新该局部配置。已实测实时应用及重新 SSH，整机重启恢复待验证。

## 2026-11-28 历史网络

```text
家庭 LAN 192.168.1.0/24
  ├─ Mac      192.168.1.194
  ├─ Windows  192.168.1.193
  └─ Kali     192.168.1.192 (wlan0)
               └─ eth0 10.42.76.1/24
                    └─ RK3576 eth0 10.42.76.124/24
```

板卡的唯一有线连接是当前管理与上网链路。它不是 Router 已验证的 LAN 端，不能为了演示 AP/DHCP 而重新配置或中断它。

## SSH 入口

Mac 与 Windows 都已添加独立别名，保留原有 `home-*` 设置：

```sh
ssh astra-kali
ssh astra-board
```

`astra-board` 经 `astra-kali` 跳转。前序验收已从 Mac、Windows、Kali 成功登录板卡；Mac 本次也重新登录核查。既有公钥被复用，未复制私钥。

查看既有模型接口可采用只绑定本机的隧道：

```sh
ssh -N -L 127.0.0.1:18080:127.0.0.1:8080 astra-board
```

在 Mac 访问 `http://127.0.0.1:18080/api/version`。隧道只用于管理访问；板端后台服务不能依赖 Mac 持久在线。

## Kali 共享连接

- NetworkManager profile：`rk3576-direct-20261127`
- UUID：`3c0b80dd-f8a2-4887-91e7-969655dc1567`
- `eth0` 地址：`10.42.76.1/24`，IPv4 `shared`，不抢占默认路由。
- 原 Windows 直连配置 `lubancat-share` 保留，未覆盖。
- NetworkManager 管理此专用网段的 DHCP、DNS 转发及 NAT。
- Docker 的 FORWARD 默认 DROP 还需要两条限定 `eth0↔wlan0`、网段 `10.42.76.0/24` 的 DOCKER-USER 规则；返回方向只允许 ESTABLISHED/RELATED。
- 专用 dispatcher：`/etc/NetworkManager/dispatcher.d/90-astra-direct`，连接 up/down 时补充/移除这两条规则。

需要恢复旧 Windows 网线布局时，先物理恢复接线，再在 Kali 执行：

```sh
sudo nmcli connection up lubancat-share
```

恢复板卡共享布局：

```sh
sudo nmcli connection up rk3576-direct-20261127
```

这会切换 Kali 有线口，请仅在明确切换接线时使用。没有全机重启验收；不承诺重启后所有组件自动恢复。Docker 单独重启后若重建防火墙链，也需要重新检查专用规则。

## 时间与联网验收

板卡原时钟停在 2025 年，导致 HTTPS 证书“尚未生效”；已按 Mac 时间校正。前序板端请求厂商 HTTPS 页面返回 HTTP 200。不能用关闭 TLS 校验来代替校时。

依赖、源码、工具下载由 Mac 完成，再经 SSH 传板并核对哈希。板端调试产生的源码修改回传 Mac，再推送 GitHub。
