# Astra Agent Worker

TypeScript + 实际 `@earendil-works/pi-agent-core` / `pi-ai` 1.6.1。
当前提供独立的有限次 DeepSeek 调用和验收 CLI；未启动额外常驻 Agent。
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
本验证不代表 NPU/云模型自动切换、工具执行、常驻看护已完成。
