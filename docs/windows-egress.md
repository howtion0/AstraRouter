# Windows 提供板端专用 TLS 出口

板端 `127.0.0.1:18443` 由 Windows SSH 反向转发至 `api.deepseek.com:443`。它是固定目标的原始 TCP/TLS 通道，**不是 HTTP CONNECT 代理**。调用者必须继续使用 `api.deepseek.com` 的 SNI、HTTP Host 和证书校验，不能把普通 `https://127.0.0.1:18443` 当作 API 地址。

```text
板端 agent-worker → TLS（SNI api.deepseek.com）→ 127.0.0.1:18443
                       ↓ SSH 反向转发，经现有 WireGuard
Windows 自己的 ssh.exe → api.deepseek.com:443
```

不依赖 Mac 在线，不要求启动 Clash/Mihomo；不修改全局代理或默认路由，也不改变原来的 Windows `Proxy` 计划任务。只复用 Windows 现有 SSH 密钥；密钥未回传。

## 持续运行方式

- 任务计划：`AstraBoardProxyForward`，Windows 当前已登录用户的独立任务。
- 文件：`C:\ProgramData\AstraRouter\proxy-forward\`，仅 SYSTEM / Administrators 可读写。
- 入口：`run-board-proxy.ps1`；状态：`status.json`；错误：`ssh-error.log`。
- 反向转发：`-R 127.0.0.1:18443:api.deepseek.com:443`，SSH目标 `cat@10.88.0.2`。
- `BatchMode=yes`、`IdentitiesOnly=yes`、`ExitOnForwardFailure=yes`；连接超时8秒，SSH保活15秒/3次。
- 最多5次连接尝试，失败间隔15秒；不设置自动重启或开机触发。
- 复用已知主机名 `10.42.76.124` 的主机公钥作为 `HostKeyAlias`，与通过既有可信 SSH 查得的板卡 ED25519 指纹一致；`StrictHostKeyChecking=yes`，未绕过主机身份验证。

Windows SSH 注册/查看任务的会话退出后，计划任务及其子 SSH 仍独立运行。`status.json` 的心跳只证明进程存活，必须结合真实 TLS 请求验收。Windows 注销、睡眠、关机或 WireGuard 停止会中断链路；未配置、未验证整机重启恢复，不能据此承诺24小时可用。

## 查看、恢复、停止

在 Windows 管理员 PowerShell：

```powershell
Get-ScheduledTask -TaskName AstraBoardProxyForward
Get-Content -Raw C:\ProgramData\AstraRouter\proxy-forward\status.json
Get-Content C:\ProgramData\AstraRouter\proxy-forward\ssh-error.log -Tail 10
```

首次安装使用 `scripts/windows/install-board-proxy-task.ps1`，它拒绝覆盖同名任务。已有任务恢复前，确认 Windows 原有登录会话存在；仅启动本任务的 WireGuard 服务，再清除本任务停止标记并手动启动：

```powershell
Start-Service 'WireGuardTunnel$AstraWGTest'
Remove-Item C:\ProgramData\AstraRouter\proxy-forward\stop.flag -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName AstraBoardProxyForward
```

停止使用 `scripts/windows/stop-board-proxy.ps1`。它停止本任务，并核对 SSH PID、启动时间及专用转发参数后才清理子进程；不停止 WireGuard、其它 SSH 会话或原有代理。

## 无密钥验证

板端命令不带 Authorization，也不产生付费生成请求：

```sh
ss -ltn 'sport = :18443'
curl --noproxy '*' \
  --connect-to api.deepseek.com:443:127.0.0.1:18443 \
  --connect-timeout 5 --max-time 20 \
  -sS -o /dev/null -w 'HTTP=%{http_code} TLS_VERIFY=%{ssl_verify_result}\n' \
  https://api.deepseek.com/models
```

预期仅有 `127.0.0.1:18443` 监听，以及 `HTTP=401 TLS_VERIFY=0`。401意味着TLS与HTTP链路通过但没有提交API凭据，不代表大模型生成已经通过。

最初尝试将板端17897映射到 Windows现有7897代理。隔夜Windows重启后，WireGuard为Manual而停止、Mihomo无监听；恢复SSH转发后仍出现CONNECT aborted。现已停止17897并改成固定DeepSeek TLS转发。Windows原始代理任务与设置未改动。

## 本轮实测证据

[独立运行证据](evidence/integration/windows-egress.json)记录了两次已正常退出的管理SSH会话：Windows SSH子进程PID保持22024，supervisor保持6884，心跳从 `2026-11-28T04:37:59Z` 更新至 `04:38:49Z`；其连接为 Windows `10.88.0.1` → 板端 `10.88.0.2:22`。随后板端再次通过18443获得 HTTP401，TLS证书验证结果0，监听仍仅loopback。窗口内默认路由未变。

这证明 Mac 管理会话退出后任务仍在推进，未证明长时间稳定性或重启恢复。统一controller重启可能连带重启其WireGuard子进程；应先等待专用出口恢复并验证无鉴权401，再提交云模型请求。
