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
