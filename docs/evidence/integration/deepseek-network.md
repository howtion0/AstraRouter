# DeepSeek 统一服务连通性排查

日期：2026-11-28。均先使用无鉴权请求，未读取或输出密钥。

| 路径 | 实际结果 |
|---|---|
| 板系统 getent api.deepseek.com | 198.18.0.4（上联 Kali fake-IP） |
| 板直接 HTTPS | curl exit28，15秒 TCP 超时，HTTP000 |
| 板 curl --resolve 保留域名及TLS验证、使用当时真实地址 | curl exit28，15秒 TCP 超时，HTTP000 |
| 板向 1.1.1.1 查询 DNS | Node DNS ETIMEOUT |
| Kali localhost:7897 / 7890 / 7893 HTTP代理访问 DeepSeek | curl exit35，TLS unexpected EOF，HTTP000 |
| Kali direct 访问 DeepSeek，及7897访问百度 | 同样TLS EOF |
| Windows localhost:7897（verge-mihomo）访问 DeepSeek | HTTP401，TLS连接成功 |
| Windows direct 访问 DeepSeek | HTTP401，TLS连接成功 |

故障位于实验网络上联路径，独立于 API key 或提示词。HTTP401 是预期无鉴权结果，不能写成真实模型响应。修复仅增加 agent-worker 显式 loopback 代理传输，与 Windows 独立 SSH 转发配合；保留官方 API 域名、TLS 验证和短生命周期。

板端构建/测试见 deepseek-tests.log。最终端到端推理以 controller 真实队列结果为准，本排查不花费计费预算、不重置预算。

## 后续恢复：Windows 原始 TLS 转发

Windows 恢复上线后，原生直连官方 `/models` 返回 401，证书校验正常；Mihomo 没有运行。因此切换到独立 SSH 任务提供的板 `127.0.0.1:18443` → Windows `api.deepseek.com:443` 原始 TCP 转发，无需 HTTP 代理。

2026-11-28T04:37:28.301Z，通过 **实际 agent-worker 新 transport** 在板端发无鉴权 `/models` 请求，HTTP401、耗时485ms。固定目标域名/SNI/HTTP Host，保留 CA/主机名验证；没有读取密钥或消耗模型推理预算。机器证据 `deepseek-tls-forward-unauth.json`。板端8项测试通过，见更新的 `deepseek-tests.log`。

这确认网络及新的 scoped fetch 适配可用。真实 Pi SDK 付费推理与 controller 队列仍应由正常预算下的统一验收记录支持，不能用无鉴权401替代。
