# Astra Agent Worker

TypeScript + 实际 `@earendil-works/pi-agent-core` / `pi-ai` 1.6.1。
生产运行由统一controller按需创建Worker Thread，完成即退出；不再启动独立Node Agent进程。CLI仅用于人工诊断。
不读取现有 Pi 全局认证，不加载 coding-agent 的文件、Shell 或扩展工具。

## 在板上构建与测试

```sh
cd ~/AstraRouter
export PATH="$HOME/.local/opt/node-v24.22.3-linux-arm64/bin:$PATH"
node node_modules/typescript/bin/tsc -p src/agent-worker/tsconfig.json
node --env-file="$HOME/.config/astra-router/deepseek.env" src/agent-worker/dist/cli.js models
node --env-file="$HOME/.config/astra-router/deepseek.env" src/agent-worker/dist/cli.js smoke
```

凭据文件权限为 0600，位于仓库外。不要将密钥、完整环境、认证头或请求对象打印到日志。
`smoke` 请求至多 32 输出 tokens，无自动重试，45 秒超时，单轮无工具。
只有返回真实 `ASTRA_OK` 才退出 0。认证、余额、限流、网络、超时分别报告。
统一宿主的队列、限额与生命周期见docs/RUNTIME.md。早期独立CLI真实调用通过；统一线程复验遇到连接超时，网络连通仍需恢复。没有工具执行或24小时稳定性通过的声明。

## 实验网络的模块专用传输

默认直接访问官方 `https://api.deepseek.com`。当前优先使用 Windows 直连出口的 SSH **原始 TCP 转发**，在统一 service 中显式设置：

```ini
Environment=ASTRA_DEEPSEEK_TLS_FORWARD_PORT=18443
```

Windows 独立 SSH 任务把板 `127.0.0.1:18443` 转发到 Windows 所解析的 `api.deepseek.com:443`。本模块只改变该请求的连接地址，始终固定 TLS SNI、证书主机名及 HTTP Host 为 `api.deepseek.com`，保留正常 CA 验证和 `rejectUnauthorized:true`，不改全局 DNS。这是端到端 HTTPS 穿过 TCP 隧道，18443 **不是 HTTP CONNECT 代理**。

备用模式为 `ASTRA_DEEPSEEK_PROXY_URL=http://127.0.0.1:17897`，供另外部署的 CONNECT 转发使用。两个变量互斥，配置同时存在即拒绝；未配置则直连。代理 URL 只允许无凭据 IPv4 loopback 高端口，原始 TLS 转发只接受 1024–65535 的端口数字，目标固定 loopback。不会读取全局 HTTP_PROXY/HTTPS_PROXY。

两个适配器都只允许 DeepSeek 官方 API origin，拒绝重定向、限制请求体，SDK 接收 WHATWG Response 流，结束/超时后关闭本次连接。API key 不作为本地代理认证。只有 agent-worker 的 DeepSeek 请求使用此传输；NPU、router、WireGuard 流量不变。

Windows 转发任务由独立部署流程管理，不在本模块自动创建。它不需要 Mac 持续在线，但依赖 Windows、Windows 直连互联网及 SSH 转发正常运行；不等于未来独立产品或云端出口已经验收。2026-11-28 曾验证 Windows 原生直连 HTTP401/TLS正常。Windows 重启后 Mihomo 不在运行，因此当前路径不再依赖它。转发不可用时有界失败，不自动切换第三方模型服务。

此前板系统解析得到 Kali fake-IP 198.18.0.4 且 TCP 超时；指定当时的真实 IP 仍 TCP 超时，Kali 本地代理也 TLS EOF。无鉴权 HTTP401 只证明 TLS/HTTP 可达，不代表 API 认证或付费推理成功。最终统一队列结果由 controller 预算管理；本模块不重置预算、不重复补发失败事件。

依赖固定 `node-fetch@3.3.2`、`https-proxy-agent@9.1.0`，原始 TLS 模式使用 Node 自带 https/tls。单测覆盖配置互斥、loopback/目标限制、CONNECT 不包含 provider Authorization，以及原始转发固定 SNI、拒绝不可信证书且拒绝前不发送 HTTP 凭据。测试临时证书本地生成后删除，不连接外网或使用 API key。
