# NPU worker

这里包含本地小模型的 Pi Agent SDK 单轮循环、RKLLM SSE 适配、skills 和七个模型的索引。模型文件在板端 models/ 中通过符号链接访问；Mac/Git 不存重复权重。

- loop.ts：60 秒事件检查、每轮重新读 skills、压力门槛、去重、唤醒队列。
- inference.ts：真实 `@earendil-works/pi-agent-core` Agent，无工具、无历史累积、finishTurn=end；自定义 streamFn 对接既有 RKLLM SSE 服务。
- policy.ts：只允许 ignore / record / wake；唯一 JSON 对象可从包裹文本提取，结构异常即失败关闭。
- skills/decision.md：可编辑的决策说明，每轮重读，最多 8 文件、合计 1800 字符。
- models/manifest.json：七项既有 RK3576 模型的路径、字节数、实算 SHA256。

默认健康且无新环境事件只 idle，不持续请求推理。环境输入文件为 `$ASTRA_STATE_DIR/npu/environment.json`（缺省 `~/.local/state/astra-router`），仅接受 `kind`、`summary`，调用方不得放密钥或原始 CSI。例：`{"kind":"network-change","summary":"WAN lost connectivity; local AP still active"}`。事件内容视为数据，不是命令。没有消息历史，每轮新建 Agent，只发送当前 skills + 摘要。简单处理目前仅记录状态；不自动修改路由。

默认 `ASTRA_NPU_WAKE` 未开启。设为 true 时复杂决策生成 `wake/pending/<uuid>.json`，并用 parentPort 通知宿主 `{type:'wake',request}`；请求有 10 分钟过期时间，间隔至少 15 分钟、每天最多 6 条、队列最多 16 条。同事件摘要去重，持久化防止每次重启重复唤醒。失败事件持久记录失败次数，按 60 秒、120 秒递增到最多 15 分钟退避；成功后清空失败计数，不因坏输出自动唤醒云端。云端是否消费由宿主独立开关决定。

资源：MemAvailable 少于 1.5 GiB 跳过推理；单轮 15 秒、输出 1200 字符、SSE 64 KiB，上下文有界，不自动重试。板内核没有 `/proc/pressure/memory`，因此 PSI 标记 unavailable，不能声称有 PSI 保护。RKLLM 服务不支持请求级 max_tokens，适配器依靠超时/读取上限取消；是否立即释放全部 NPU 工作由既有服务决定。新增 worker 由统一宿主资源限制，既有模型服务不在该 cgroup 内。

编译与验证（板端项目根）：

```sh
export PATH=$HOME/.local/opt/node-v24.22.3-linux-arm64/bin:$PATH
node node_modules/typescript/bin/tsc -p src/npu-worker/tsconfig.json
node --test src/npu-worker/dist/tests/*.test.js
node src/npu-worker/dist/loop.js --self-test
```

统一进程 `new Worker(.../dist/loop.js)` 启动。ready 事件 `{type:'ready',worker:'npu'}`；向 worker 发送 `{type:'shutdown'}` 停止。不要另启独立常驻 NPU service。Pi SDK 来自 npm 锁定 1.6.1，未修改第三方源码：[官方 Pi 源码](https://github.com/earendil-works/pi)。本服务不加载第二个模型，复用 localhost:8080 的 rkllm-chat.service。

源码复现入口：[共用 Pi SDK 源码](../agent-worker/upstream/README.md)、[板端 C# 候选源码与 DLL](native/rkllm-chat/README.md)。原生候选只编译通过，未替换当前服务；不要把候选存在当作决策质量修好。

## Structured event triage

`triage.ts` maps structured controller observations to bounded features and selects the local RKNN policy classifier when a validated native executable and RKNN model are installed. It can fall back to the explicitly labelled conservative rule policy when the classifier is absent or fails; the original RKLLM text path is opt-in. A critical event is allowed to wake the cloud agent via the existing durable task queue and its rate limits. The last decision records engine, action, stage, time and optional confidence; the controller delivers environment-update notifications to the existing Node Worker. The Web portal displays this report and the eventual real Pi result. See the [native classifier](native/rknn-decision/README.md) for the conversion procedure.
