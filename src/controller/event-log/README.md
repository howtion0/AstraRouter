# EventLog

`new EventLog(directory)` → `await init()`；`write({level,event,source,traceId,data})` 是非阻塞、有界入队。`await recent(limit)` 返回最多 200 条再次脱敏的结构化记录，`await close()` 排空已接受日志。`stats()` 给出 written/dropped/ioErrors/queued/fileBytes/closed。

统一字段 time、level、event、source，traceId 可选。递归敏感字段、Bearer、sk- 凭据、URL 用户密码等做脱敏；不调用对象 getter。深度、属性数、字符串长度有界。单行最多 8 KiB、内存队列最多 128 行，满时丢弃新日志并计数。单文件最多 512 KiB，保留当前文件与 3 份轮转，磁盘约 2 MiB 上限（本模块管理的文件）。外部改写日志不在容量保证内，recent 单文件最多读取 512 KiB。

日志 IO 失败记录计数，不把异常传播到主进程。它是诊断日志，非 fsync 审计账本；突然断电时可能丢最近日志。队列和预算使用另一模块的持久化事务。目录应由单 controller 实例独占，不支持多个进程共同轮转同一文件。
