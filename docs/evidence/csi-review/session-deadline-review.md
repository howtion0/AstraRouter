# CSI 会话截止任务独立复核

日期：2026-11-28。只读审查候选源码，不编译、不加载模块、不操作 AP。范围为新增 `csi_session_expiry`、现有 partial expiry、debugfs enabled 路径以及 init/free/restart。

## 发现并已修正

初版 session/partial expiry 都先读取 `jiffies` 判断是否到期，再次读取 `jiffies` 计算 `deadline - jiffies`。两次读取之间可能跨过 deadline，使 unsigned 减法下溢并将任务排到远期，破坏预期截止。已向实现者报告；实现者改为获得 `mvm->mutex` 后单次取 `now = jiffies`，判断和相减都使用 now。独立重新读取确认两处已修复。

`enabled` read 的格式字符串仅有一个 `%u`，初版多传 `host_stops`；实现者也已移除多余参数。

## 生命周期与并发结论

- 两个 delayed work 在 mutex 初始化后初始化，使用 mvm 内嵌对象，没有单独释放的悬挂 work 指针。
- free 先在锁外移除受 debugfs proxy 保护的接口，等待当前操作退出，再在 mutex 内清软件 ENABLE、置 shutting_down、移除订阅；释放 mutex 后 `cancel_delayed_work_sync` 两个任务，再在锁内释放残片。未发现持 mvm mutex 同步等待需要该 mutex 的 work 所形成的锁环。
- debugfs write、会话 work、partial work、restart 共享 mvm mutex，配置更新和deadline判断串行化。旧 work 若已在等锁，重复成功 enable 更新 deadline 后，它读取的是新 deadline，只重排，不按旧时刻提前关闭新会话。
- 显式 disable/restart 使用非同步 cancel，避免在 mutex 内同步等待；同锁内的清 ENABLE 使已运行/等待的旧 work 不再做会话操作。free 的最终同步 cancel 负责回收。
- session expiry 先清软件 ENABLE，再尝试固件 stop，再 reset 残片；即使命令失败，后续 CSI 软件处理仍会拒绝 disabled 状态。

在所审查版本中，没有发现这次新增 work 的其他阻断级 UAF 或 mutex/cancel 死锁。此为静态代码复核，不等同 lockdep 压测、硬实时证明或固件行为验收。

## 必须保留的试验边界

1. 10 秒是工作队列调度 deadline，可能受调度和锁等待影响；不得宣称严格硬实时 10 秒上限。
2. 重复成功写 `enabled=1` 会刷新 deadline，是滑动会话窗口；受控试验不能持续续期来绕过截止。
3. `host_stops` 增加只证明 host 执行了软件停用/停止尝试。固件命令完成仍需检查 `last_rc=0`、`last_flags` 清 ENABLE、`requested_enabled=0`；错误直接回滚。
4. enable 返回失败会恢复旧 flags，且不会建立新 deadline。对于固件 timer/counter 均关的请求，若存在固件已处理但 ACK 丢失的歧义，单靠 host work 不足以保证固件停止。因此必须保留独立于 SSH 的既有 systemd 回滚，任何 enable/stop 错误立即结束试验并回滚，不无限重试。
5. 第一轮只关闭 counter，保留 firmware timer，避免一次改变两个条件；第二轮是否关闭 firmware timer由协调者按实际结果决定。没有修改 LAR、监管、AP 配置或加载第二套 core 的要求。

## 复核源码快照

缓存根：`~/Library/Caches/AstraRouter/sources/csi-candidate-reviewed-20261128/`，路径均为 `drivers/net/wireless/intel/iwlwifi/mvm/` 下文件。以下为修复后自算 SHA256，后续变更需重新核查，不是运行模块哈希：

| 文件 | SHA256 |
| --- | --- |
| `csi.c` | `a74c494d1d14e28a86b56dde1cd9e1ad34367bd77da1c07b117c106979307c31` |
| `csi-control.c` | `e29174c07747d2d352af24df31157d6f1855d83a1e6563cd4334a9a22fe578c9` |
| `mvm.h` | `98389bdf81e462a1c3f35ef865e3ce7c619951b2a5a592ee0ff4039fff69d196` |
