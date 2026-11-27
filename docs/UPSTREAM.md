# 上游源码导读

第三方实现通过 npm lockfile 或原文件 SHA256 固定；本仓库不复制或修改上游源码。依赖包存放在忽略提交的 node_modules，代码导读链接可直接跳到原作者项目。

## Pi SDK 1.6.1

- 固定 release：[v1.6.1](https://github.com/earendil-works/pi/tree/v1.6.1)，远端 tag ref 为 `ef4a1cfcca62b77ad3558337ff3e1c7f6beeadfe`（不把 tag object 擅自标为 peeled commit）。npm 实际内容由 package-lock.json 的 integrity 固定。
- [Agent 源码](https://github.com/earendil-works/pi/tree/v1.6.1/packages/agent/src)：Agent 状态、单轮循环、streamFn 与工具调度。我们的两种模型都使用 Agent，但 tools=[]，finishTurn 返回 end。
- [AI 源码](https://github.com/earendil-works/pi/tree/v1.6.1/packages/ai/src)：模型元信息、provider 与 SSE 事件类型。
- [SDK 许可](https://github.com/earendil-works/pi/blob/v1.6.1/LICENSE)：MIT；保留原作者声明。
- `src/agent-worker/deepseek.ts` → 官方 DeepSeek provider → DeepSeek HTTPS API。
- `src/npu-worker/inference.ts` → Pi Agent streamFn → 我们的 RKLLM SSE 适配 → 本机 8080。现有服务不实现工具调用，适配层限制输入、输出与时间。

两个 worker 共用一套安装依赖；线程仍各有 V8 isolate 和堆，不能声称所有 JS 对象都共享。进程共享 RSS 以统一宿主实测为准。

## 网络后端

- linux-router：固定原文件、哈希、许可和适配说明见 [Router 上游说明](../src/router/UPSTREAM.md)。自己的 Bash wrapper 读取私有配置；原文件不修改、不入本仓库。
- WireGuard：[官方源码](https://www.wireguard.com/repositories/)，实现和限制见 [组网说明](tunnel.md)。业务目录仍叫 tailscaled，但不是复制或运行 Tailscale。
- 模型：[清单与按需选择说明](../src/npu-worker/models/README.md)。文件来源、原模型许可、转换权重再分发权限分别核实，不能由文件名推断全部已确认。

访问日期：2026-11-28（Asia/Taipei）。
