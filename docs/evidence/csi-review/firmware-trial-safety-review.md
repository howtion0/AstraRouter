# CSI old72 固件 A/B 脚本独立复核

日期：2026-11-28。本复核者只读审查项目脚本、执行本地语法检查，没有运行板端命令、没有加载固件或模块。固件来源与固定 blob 的核验由另一份来源证据负责；这里检查试验和回滚流程。

## 范围

`src/csi-worker/native/reviewed-20261128/scripts/` 中：

- `fw-trial-load.sh`
- `fw-trial-activate.sh`
- `fw-trial-rollback.sh`
- `fwpath-set.py`
- `trial-capture.sh`

## 已核对的保护

1. 原模块、原固件只取 SHA256，不覆盖文件。旧固件复制到 root 所有的单次试验目录，目录权限 0700，文件 0600；固件文件 hash 必须匹配预期。
2. 修改 `firmware_class.path` 前保存原始读取字节。helper 校验格式，写入一次 NUL 结尾的值；原值为空时也实际写一个 NUL，不用无效的零字节 write。写后读取必须与预期值加换行完全一致。参数格式意外则失败，不猜测原值。
3. 停止统一 runtime 并检查 hostapd 不再运行，再卸载 MVM 和 core；没有强制卸载选项。核心加载后先核对 `72.daa05125.0`，立即恢复全局搜索路径，再换诊断 MVM 并再次检查实际版本。
4. 回滚先恢复搜索路径，再停止本任务服务及有严格 executable/cgroup 身份限制的 collector，卸 MVM/core，验证原文件 hash，重载原模块，并核对实际固件为 `72.a764baac.0`。最后才恢复原 runtime 并标记 restored。busy 或版本核验失败不标记成功。
5. activate 与 rollback 共用 transition.lock。rollback 先写请求标志，activate 在关键转换处检查，后续采集的 enable 操作也在锁内检查标志。避免已回滚后迟到的 activate 再加载候选。
6. collector 使用有界 TERM 等待，再次确认身份后才 KILL，再有界等待；无法确认退出时不继续卸载。不对其他进程名相似的任务发送信号。

## 审查发现

初版 activation 的 INT/TERM trap 只回滚、不退出，信号处理返回后存在继续执行后续加载命令的可能。初版 check_rollback 通过 exec 调用回滚，回滚成功的 0 退出码可能被上层误认为 activation 成功。实现者已改为统一 abort handler：清理 trap、关闭锁 fd、回滚后明确非零退出。

原 capture 将 EXIT/INT/TERM 共用只回滚的 trap，有同类信号后继续执行问题。实现者已拆分为信号导致 exit，EXIT handler 负责回滚并保留失败状态。

新增 capture enable 锁后，还必须在 EXIT handler 调用回滚前关闭 fd7：否则信号发生在持锁区时，回滚子进程继承该锁并在新的锁 fd 上等待自身，产生死锁。该项已报告实现者，最终实现状态见下方复查记录。

## 验收边界

- 本地 `bash -n` 通过只说明语法合法，不证明实际内核固件加载、参数恢复或 AP 恢复。
- 180 秒回滚 timer 会等待转换锁，因此不是严格 180 秒完成恢复的保证。部署必须核验独立 service 的运行上限、停止超时、KillMode=control-group 及 ExecStopPost 回滚；单靠 SSH trap 不足。
- 试验总阶段的最坏等待时间可能超过 timer；到期应如实中止，不为了获取数据跳过回滚。
- firmware lookup 是系统范围的短暂变更，即使只有私有目录中的一个目标文件，也不能称为完全没有全局状态变化。应尽快恢复并留读回证据。
- 上述保护没有证明连续 CSI、吞吐或固件兼容性。成功需要实际旧版本加载证据、真实 CSI 文件，以及回滚后的原版本和 AP/手机连通性证据。

## 最终复查记录

重新读取确认 capture cleanup 在调用 rollback 前关闭 fd7 与 fd8；上述三类控制流/锁问题已在所审查脚本中修复。本地四份 shell 的 bash -n 与 Python helper AST 语法解析通过。未发现其他阻断级脚本问题；仍须遵守部署和实际回滚验收边界。

以下为源码快照 SHA256，不是运行状态证明：

| 文件 | SHA256 |
| --- | --- |
| `fw-trial-load.sh` | `f16b71d4ab59f7fc38bf065baa9d6dc04270d606386a909c95577483df30fa78` |
| `fw-trial-activate.sh` | `fb825668e8b85f8d2545b4bbc16f227aa2568a90bd0ee70d9fe64af43337913b` |
| `fw-trial-rollback.sh` | `973af64b57e6c75e2ad15442c08088088c23be530383b422c715f2c6b29e8e9b` |
| `fwpath-set.py` | `ce93e0cd89d9c133b3a01f13d6bb93a8ff685270d1968416167aceaf98576deb` |
| `trial-capture.sh` | `51baac72801b02085a9d226287274ec54ddb32dbc186389be170fe3646b3ad43` |
