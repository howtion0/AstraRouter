# Memory monitor

Controller 内的只读模块，不新建 Worker，不执行任何 kill、清缓存、重启或模型服务控制。使用 `const monitor = new MemoryMonitor(); const sample = await monitor.sample()`；父 controller 根据 `sample.actions` 决定停止接收任务或暂停 agent/NPU。

默认阈值：

| 状态 | 条件 | 建议 |
| --- | --- | --- |
| warning | MemAvailable < 1.5 GiB，或本 Node 进程 RSS ≥ 220 MiB，或 PSI memory some avg10 ≥ 5% | stop_new_work |
| critical | MemAvailable < 1 GiB，或本 Node 进程 RSS ≥ 280 MiB，连续 2 次采样 | stop_new_work、stop_agent_npu |
| unknown | MemAvailable 或进程 RSS 无法有效读取 | stop_new_work |

从异常状态恢复需要连续 3 个完全健康的样本。critical 后仅回到 warning 区间仍保持 critical。首次健康采样直接 normal。并发 `sample()` 调用串行执行，保证迟滞计数顺序。

读取 `/proc/meminfo`、`/proc/pressure/memory`、本进程 RSS，以及 cgroup v2 `memory.current`、`memory.max`、`memory.events`。缺失值返回 null 和明确 issues，绝不以 0 冒充测量结果。板端缺少 PSI 或 cgroup 时单独标记 unavailable，仍按可读取的核心指标判断；这时没有验证 PSI。cgroup 的 `max` 用 `maxUnlimited: true` 表示，与读不到上限区分。

RSS 是整个 Node 进程的值，不能声称包含独立 `rkllm-chat` 服务；MemAvailable 则反映系统整体余量。cgroup 数据供观测，不把 cgroup.current 当作进程 RSS。内存高水位动作不会停止 router/tunnel，具体总线与启停策略由父 controller 实现。

统一构建：`npx tsc -p src/controller/tsconfig.json`。测试入口 `src/controller/tests/memory-monitor.test.ts`；编译后 `node --test src/controller/dist/tests/memory-monitor.test.js`。测试覆盖阈值迟滞、核心指标缺失、可选 PSI/cgroup 缺失、无限上限和并发采样顺序。
