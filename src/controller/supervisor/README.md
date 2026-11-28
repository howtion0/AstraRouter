# Worker supervisor

Controller 内的普通 TypeScript 模块；管理同一 Node 进程里的长期 Worker，不另起 Node 进程。按需运行、自然退出的云端任务由 controller 单独管理，不能注册到自动重启表。

接口：`new Supervisor({ onCriticalFailure, onMessage?, onStateChange?, env? })`，先 `register(name, { entry: URL, heapMb, critical, enabled? })`，再 `await start()`。`enable(name, boolean)` 幂等启停，`send(name, message)` 返回是否投递，`list()` 返回副本，`stopAll()` 永久关闭本实例。

Worker 通过 `{ type: 'ready' }` 报就绪，通过 `{ type: 'shutdown' }` 接收关闭请求。就绪不同于线程 online。环境变量复制时过滤凭据字段；这是减少意外泄漏，不是隔离恶意代码的安全边界。Worker 的 heap 配额不等于整个进程 RAM 上限；进程与原生子进程仍须由 systemd cgroup 限制。

非关键 Worker 意外退出最多重启 3 次，默认等待 1、2、4 秒；主动 disable 不重启。明确 disable 后再 enable 才重置重试预算。`router`、`tunnel` 强制为关键 Worker。关键异常调用 `onCriticalFailure` 一次并禁止新任务。

关闭最多等待 12 秒，再有界等待 `terminate()` 最多 1 秒。**任何 Worker 超时都调用 `onCriticalFailure`**，因为终止 JS 线程不能证明其原生子进程已清理。回调必须让父进程有界退出，并依赖 systemd `KillMode=control-group` 清理整个服务；本模块不会主动重启系统或操作独立的模型服务。

stdout/stderr 通过 `onMessage(name, { type: 'diagnostic', kind, summary })` 交给总线。每行最多缓存 8 KiB，超长整行丢弃；先使用 event-log 的 `redact` 再截取 800 字符。状态包含 `diagnosticErrors` 和 `diagnosticDroppedLines`。不直接向主进程 stdout 透传。

统一构建：`npx tsc -p src/controller/tsconfig.json`。测试入口 `src/controller/tests/supervisor.test.ts`，编译后 `node --test src/controller/dist/tests/supervisor.test.js`；真实 Worker fixture 位于本目录 `tests/fixture-worker.ts`，须由 controller 的递归 include 编译。
