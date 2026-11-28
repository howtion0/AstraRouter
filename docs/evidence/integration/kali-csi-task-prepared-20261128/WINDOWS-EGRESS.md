# Windows 持久 API 出口

已实际验证：Windows独立任务AstraKaliApiForward -> SSH反向隧道 -> Kali127.0.0.1:17898，转到Windows127.0.0.1:27898窄CONNECT服务；只允许api.deepseek.com:443。Kali curl TLS校验正常得到401；其他域名403。没有解密TLS、没有复制认证内容、没有更改全局网络。原板18443任务未改。

Windows工作目录 `C:\ProgramData\AstraRouter\kali-api-forward`，源码在仓库 `scripts/windows/` 下 kali-api-connect.py、run-kali-api-forward.ps1、install-kali-api-forward.ps1、stop-kali-api-forward.ps1。

查看：PowerShell `Get-ScheduledTask -TaskName AstraKaliApiForward`；查看工作目录status.json、proxy-status.json（仅PID/计数/时间，无请求内容）。
停止：PowerShell `powershell -NoProfile -ExecutionPolicy Bypass -File C:\ProgramData\AstraRouter\kali-api-forward\stop-kali-api-forward.ps1`。
恢复：确认旧任务已停，删除该目录stop.flag，然后 `Start-ScheduledTask -TaskName AstraKaliApiForward`。无需重装Task。五次SSH尝试耗尽会退出，不无限重试；无开机触发器，不承诺Windows注销/重启后恢复。

Pi仅通过自己systemd unit的HTTP_PROXY/HTTPS_PROXY使用17898，NO_PROXY=localhost,127.0.0.1。使用现有Pi内置EnvHttpProxyAgent，无自定义fetch注入。实际Pi PID270526在多次SSH断开重连中保持一致，真实模型流和工具调用增长，详情见windows-egress-verified.json。

WindowsTask当前被Pi使用，不能在Pi活动时清理。若Pi因缺输入退出、短期无后续请求，应停止此新任务；保留代码和注册任务便于需要时恢复，不能停止原板18443任务。
