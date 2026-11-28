# TaskQueue

`new TaskQueue(stateDir)`，随后 `await init()`。使用兼容原 NPU 写法的 `wake/pending/<uuid>.json`、`processing`、`results` 和 `cloud-budget.json`。不自动执行任何模型请求。

- `enqueue(input)` 校验新请求，返回 `{id,status,duplicate}`；已有 ID 返回已记录状态。pending+processing 上限 16，满时错误 statusCode=429。
- `claim()` 验证有效期/内容/文件名一致性，原子移动一条 pending 到 processing；当前已有 processing 时返回 undefined。内部互斥防止并发重复领取。
- `release(id)` 仅在**尚未扣预算、尚未外部执行**时供调度器退回 pending；原 ID 保留。模块本身不推断外部调用是否发生，调用者必须遵守此边界。
- `finish(id,result)` 先落结果再移除 processing。completed 表示执行已结束，不代表模型业务成功；结果中的失败状态保留。结果脱敏，过大时标记截断。
- `cancel(id)` 只取消 pending；processing 报 statusCode=409。终态重复取消不重复动作。
- `list()` 最多返回 96 条状态摘要，不暴露原始 context；包含 pending/processing 与最多64份结果。
- `reserveBudget(now?)` 独立于 claim：只在有实际任务后调用，成功先持久化扣费再允许外部请求。6次/UTC日、10分钟冷却。磁盘/JSON/日期/字段损坏返回 false，不重置账本。不要因请求失败回补预算。

init 对遗留 processing 写 interrupted/retry:false，不重试，不计业务成功；如果结果已存在，则保留结果并清理相同 processing（处理结果落盘后的崩溃窗口）。文件先写随机临时文件并 fsync，再发布并 fsync 目录；处理文件不会采用跟随符号链接的读取。仅管理符合 UUID 文件名的本任务文件，不清理任意其他文件。

results 最多64个，按mtime淘汰。幂等保证覆盖仍保留的 pending/processing/results ID；已淘汰 ID 不在永久去重账本中。生产者应始终生成新 UUID，不复用过往 ID。单 controller 所有者；内部锁不用于协调多个 controller 进程。外部 NPU 生产者须继续采用完整文件原子 rename 发布，不边写边修改已提交文件。

测试覆盖并发领取、重启恢复、结果落盘崩溃窗口、非法/过期/符号链接文件、16条容量、64份保留、取消/释放与持久预算。
